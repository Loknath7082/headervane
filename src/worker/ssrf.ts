/**
 * HeaderVane — SSRF Protection Engine
 * Validates initial URL + EVERY redirect hop against strict allowlist/blocklist
 * Zero-log: never logs URLs, hostnames, IPs, or headers
 */

import type { SsrfValidationResult } from "./types";

const ALLOWED_PROTOCOLS = ["http:", "https:"] as const;
const ALLOWED_PORTS = new Set(["80", "443"]);

const BLOCKED_HOSTNAMES = new Set<string>([
	"localhost",
	"metadata",
	"metadata.google.internal",
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
	".localhost",
	".local",
	".localdomain",
	".internal",
	".home.arpa",
];

// Private/Loopback/Link-local/CGNAT/Reserved IPv4 ranges (CIDR)
const BLOCKED_IPV4_RANGES: Array<{ start: number; end: number }> = [
	{ start: ipToInt("0.0.0.0"), end: ipToInt("0.255.255.255") }, // 0.0.0.0/8
	{ start: ipToInt("10.0.0.0"), end: ipToInt("10.255.255.255") }, // 10.0.0.0/8
	{ start: ipToInt("100.64.0.0"), end: ipToInt("100.127.255.255") }, // 100.64.0.0/10
	{ start: ipToInt("127.0.0.0"), end: ipToInt("127.255.255.255") }, // 127.0.0.0/8
	{ start: ipToInt("169.254.0.0"), end: ipToInt("169.254.255.255") }, // 169.254.0.0/16
	{ start: ipToInt("172.16.0.0"), end: ipToInt("172.31.255.255") }, // 172.16.0.0/12
	{ start: ipToInt("192.168.0.0"), end: ipToInt("192.168.255.255") }, // 192.168.0.0/16
	{ start: ipToInt("224.0.0.0"), end: ipToInt("239.255.255.255") }, // 224.0.0.0/4 (multicast)
	{ start: ipToInt("240.0.0.0"), end: ipToInt("255.255.255.255") }, // 240.0.0.0/4 (reserved)
];

// IPv6 blocked prefixes
const BLOCKED_IPV6_PREFIXES = [
	"::", // unspecified
	"::1", // loopback
	"fc00:", // ULA (fc00::/7)
	"fd00:", // ULA (fc00::/7)
	"fe80:", // link-local (fe80::/10)
	"ff", // multicast (ff00::/8) - any address starting with ff
];

function ipToInt(ip: string): number {
	return (
		ip.split(".").reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0
	);
}

function isIpv4Address(hostname: string): boolean {
	return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

function isIpv6Address(hostname: string): boolean {
	return hostname.includes(":") && !hostname.startsWith("[");
}

function normalizeIpv6(hostname: string): string {
	// Remove brackets if present
	return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

function ipv4InBlockedRange(ip: string): boolean {
	const intIp = ipToInt(ip);
	return BLOCKED_IPV4_RANGES.some(
		(range) => intIp >= range.start && intIp <= range.end,
	);
}

function parseIpv6Groups(hostname: string): number[] | null {
	let normalized = normalizeIpv6(hostname);
	if (!normalized.includes(":")) return null;

	// Strip IPv6 zone identifier if present
	const zoneIndex = normalized.indexOf("%");
	if (zoneIndex !== -1) {
		normalized = normalized.slice(0, zoneIndex);
	}

	const parsePart = (part: string, allowIpv4Tail: boolean): number[] | null => {
		if (part === "") return [];
		const tokens = part.split(":");
		const values: number[] = [];
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i]!;
			if (token === "") return null;
			if (token.includes(".")) {
				if (!allowIpv4Tail || i !== tokens.length - 1) return null;
				if (!isIpv4Address(token)) return null;
				const [a = 0, b = 0, c = 0, d = 0] = token.split(".").map(Number);
				if ([a, b, c, d].some((octet) => octet < 0 || octet > 255)) {
					return null;
				}
				values.push((a << 8) | b, (c << 8) | d);
			} else {
				if (!/^[0-9a-f]{1,4}$/i.test(token)) return null;
				values.push(parseInt(token, 16));
			}
		}
		return values;
	};

	const halves = normalized.split("::");
	if (halves.length > 2) return null;

	if (halves.length === 2) {
		const left = parsePart(halves[0]!, false);
		const right = parsePart(halves[1]!, true);
		if (!left || !right) return null;
		const missing = 8 - (left.length + right.length);
		if (missing < 1) return null;
		return [...left, ...new Array<number>(missing).fill(0), ...right];
	}

	const full = parsePart(normalized, true);
	if (!full || full.length !== 8) return null;
	return full;
}

export function isBlockedIpv6(hostname: string): boolean {
	// Expand/normalize full-form, compressed, and leading-zero IPv6 addresses
	// into 8 16-bit groups before checking mapped IPv4 and blocked ranges.
	const groups = parseIpv6Groups(hostname);
	if (groups) {
		const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] =
			groups;

		// IPv4-mapped IPv6 (::ffff:0:0/96): evaluate the embedded IPv4 address.
		if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
			const mapped = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;
			return ipv4InBlockedRange(mapped);
		}

		// Unspecified, loopback, and deprecated IPv4-compatible (::/96).
		if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
			return true;
		}

		// Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8).
		if ((g0 & 0xfe00) === 0xfc00) return true;
		if ((g0 & 0xffc0) === 0xfe80) return true;
		if ((g0 & 0xff00) === 0xff00) return true;

		return false;
	}

	// Fallback for unparseable colon-containing hostnames: keep prefix blocking.
	const normalized = normalizeIpv6(hostname);
	return BLOCKED_IPV6_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isObfuscatedIpv4(hostname: string): boolean {
	// Decimal notation: 2130706433 (127.0.0.1)
	if (/^\d+$/.test(hostname)) {
		const num = Number(hostname);
		if (num >= 0 && num <= 0xffffffff) {
			const ip = `${(num >>> 24) & 0xff}.${(num >>> 16) & 0xff}.${(num >>> 8) & 0xff}.${num & 0xff}`;
			return ipv4InBlockedRange(ip);
		}
	}

	// Hex notation: 0x7f000001
	if (/^0x[0-9a-fA-F]+$/.test(hostname)) {
		const num = parseInt(hostname, 16);
		if (num >= 0 && num <= 0xffffffff) {
			const ip = `${(num >>> 24) & 0xff}.${(num >>> 16) & 0xff}.${(num >>> 8) & 0xff}.${num & 0xff}`;
			return ipv4InBlockedRange(ip);
		}
	}

	// Octal notation: 0177.0.0.1
	if (/^0[0-7]+(\.[0-7]+){3}$/.test(hostname)) {
		const parts = hostname.split(".").map((p) => parseInt(p, 8));
		if (parts.every((p) => p >= 0 && p <= 255)) {
			const ip = parts.join(".");
			return ipv4InBlockedRange(ip);
		}
	}

	// Short-form: 127.1 (expands to 127.0.0.1)
	if (/^\d+(\.\d+){1,3}$/.test(hostname) && !isIpv4Address(hostname)) {
		const parts = hostname.split(".").map(Number);
		if (parts.length === 2) {
			// a.b -> a.0.0.b
			const ip = `${parts[0]}.0.0.${parts[1]}`;
			return ipv4InBlockedRange(ip);
		}
		if (parts.length === 3) {
			// a.b.c -> a.b.0.c
			const ip = `${parts[0]}.${parts[1]}.0.${parts[2]}`;
			return ipv4InBlockedRange(ip);
		}
	}

	return false;
}

function isBlockedHostname(hostname: string): boolean {
	// Normalize case and strip trailing FQDN dots (e.g., "LOCALHOST." / "home.arpa.")
	const lower = hostname.toLowerCase().replace(/\.+$/, "");

	// Exact matches
	if (BLOCKED_HOSTNAMES.has(lower)) return true;

	// Suffix matches (for *.localhost, *.local, *.internal, *.home.arpa)
	for (const suffix of BLOCKED_HOSTNAME_SUFFIXES) {
		if (lower.endsWith(suffix)) return true;
	}

	// Label matches (for *.internal, *.local, *.localhost anywhere in hostname)
	// e.g., internal.example, local.test, localhost.app should all be blocked
	const blockedLabels = ["internal", "local", "localhost"];
	const labels = lower.split(".");
	for (const label of labels) {
		if (blockedLabels.includes(label)) return true;
	}

	// Special case: home.arpa (TLD)
	if (lower === "home.arpa" || lower.endsWith(".home.arpa")) return true;

	// Metadata subdomains (metadata.azure.com, metadata.google.internal, etc.)
	if (lower.startsWith("metadata.")) return true;

	return false;
}

/**
 * Normalize a user-provided URL input.
 * - Prepends `https://` for bare domains (e.g., `example.com`)
 * - NEVER rewrites explicit non-HTTP schemes (file://, ftp://, javascript:, etc.)
 */
export function normalizeTargetUrl(rawInput: string): string {
	const trimmed = rawInput.trim();

	// If it already has a scheme, return as-is (will be validated later)
	if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
		return trimmed;
	}

	// Bare domain or path - prepend https://
	return `https://${trimmed}`;
}

/**
 * Validate a URL against SSRF protection rules.
 * Returns { ok: true, url } if valid, or { ok: false, code, reason } if blocked.
 */
export function validateUrlForSsrf(rawInput: string): SsrfValidationResult {
	let parsed: URL;

	try {
		parsed = new URL(rawInput);
	} catch {
		return { ok: false, code: "INVALID_URL", reason: "Malformed URL" };
	}

	// Protocol allowlist
	if (
		!ALLOWED_PROTOCOLS.includes(
			parsed.protocol as (typeof ALLOWED_PROTOCOLS)[number],
		)
	) {
		return {
			ok: false,
			code: "SSRF_BLOCKED",
			reason: `Protocol ${parsed.protocol} not allowed`,
		};
	}

	// Port allowlist (only default ports)
	const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
	if (!ALLOWED_PORTS.has(port)) {
		return {
			ok: false,
			code: "SSRF_BLOCKED",
			reason: `Port ${port} not allowed`,
		};
	}

	// Embedded credentials
	if (parsed.username || parsed.password) {
		return {
			ok: false,
			code: "SSRF_BLOCKED",
			reason: "Embedded credentials not allowed",
		};
	}

	const hostname = parsed.hostname;

	// Blocked hostnames (localhost, metadata, etc.)
	if (isBlockedHostname(hostname)) {
		return { ok: false, code: "SSRF_BLOCKED", reason: "Hostname blocked" };
	}

	// IPv4 address checks
	if (isIpv4Address(hostname)) {
		if (ipv4InBlockedRange(hostname)) {
			return {
				ok: false,
				code: "SSRF_BLOCKED",
				reason: "Private/reserved IPv4 blocked",
			};
		}
	}

	// IPv6 address checks (including IPv4-mapped)
	if (isIpv6Address(hostname) || hostname.startsWith("[")) {
		if (isBlockedIpv6(hostname)) {
			return {
				ok: false,
				code: "SSRF_BLOCKED",
				reason: "Private/reserved IPv6 blocked",
			};
		}
	}

	// Obfuscated IPv4 notations (decimal, hex, octal, short-form)
	if (isObfuscatedIpv4(hostname)) {
		return {
			ok: false,
			code: "SSRF_BLOCKED",
			reason: "Obfuscated private IPv4 blocked",
		};
	}

	return { ok: true, url: parsed };
}
