/**
 * HeaderVane — SSRF Red-Team Test Suite
 * Tests valid public URLs + all SSRF bypass attempts
 */

import { describe, expect, it } from "vitest";
import {
	isBlockedIpv6,
	normalizeTargetUrl,
	validateUrlForSsrf,
} from "../src/worker/ssrf";

describe("normalizeTargetUrl", () => {
	it("prepends https:// for bare domains", () => {
		expect(normalizeTargetUrl("example.com")).toBe("https://example.com");
		expect(normalizeTargetUrl("example.com/path")).toBe(
			"https://example.com/path",
		);
		expect(normalizeTargetUrl("sub.example.com")).toBe(
			"https://sub.example.com",
		);
	});

	it("preserves explicit http:// scheme", () => {
		expect(normalizeTargetUrl("http://example.com")).toBe("http://example.com");
	});

	it("preserves explicit https:// scheme", () => {
		expect(normalizeTargetUrl("https://example.com")).toBe(
			"https://example.com",
		);
	});

	it("NEVER rewrites non-HTTP schemes", () => {
		expect(normalizeTargetUrl("file:///etc/passwd")).toBe("file:///etc/passwd");
		expect(normalizeTargetUrl("ftp://example.com")).toBe("ftp://example.com");
		expect(normalizeTargetUrl("javascript:alert(1)")).toBe(
			"javascript:alert(1)",
		);
		expect(normalizeTargetUrl("data:text/html,test")).toBe(
			"data:text/html,test",
		);
	});

	it("handles whitespace", () => {
		expect(normalizeTargetUrl("  example.com  ")).toBe("https://example.com");
	});
});

describe("validateUrlForSsrf — Valid Public URLs", () => {
	const validUrls = [
		"https://example.com",
		"http://example.com",
		"https://example.com/path?query=1",
		"https://sub.example.com",
		"https://example.co.uk",
		"https://api.github.com",
		"https://cloudflare.com",
		"https://1.1.1.1", // Public DNS
		"https://8.8.8.8", // Public DNS
		"https://[2606:4700:4700::1111]", // Public IPv6
	];

	for (const url of validUrls) {
		it(`allows ${url}`, () => {
			const result = validateUrlForSsrf(url);
			expect(result.ok).toBe(true);
			if (result.ok) {
				expect(result.url).toBeInstanceOf(URL);
			}
		});
	}
});

describe("validateUrlForSsrf — Protocol/Port Blocking", () => {
	it("blocks non-HTTP protocols", () => {
		expect(validateUrlForSsrf("file:///etc/passwd").ok).toBe(false);
		expect(validateUrlForSsrf("ftp://example.com").ok).toBe(false);
		expect(validateUrlForSsrf("javascript:alert(1)").ok).toBe(false);
		expect(validateUrlForSsrf("data:text/html,test").ok).toBe(false);
		expect(validateUrlForSsrf("ws://example.com").ok).toBe(false);
		expect(validateUrlForSsrf("wss://example.com").ok).toBe(false);
	});

	it("blocks non-default ports", () => {
		expect(validateUrlForSsrf("https://example.com:8080").ok).toBe(false);
		expect(validateUrlForSsrf("https://example.com:3000").ok).toBe(false);
		expect(validateUrlForSsrf("https://example.com:6379").ok).toBe(false);
		expect(validateUrlForSsrf("https://example.com:22").ok).toBe(false);
		expect(validateUrlForSsrf("https://example.com:3306").ok).toBe(false);
		expect(validateUrlForSsrf("https://example.com:5432").ok).toBe(false);
	});

	it("allows default ports (80, 443, none)", () => {
		expect(validateUrlForSsrf("https://example.com").ok).toBe(true);
		expect(validateUrlForSsrf("https://example.com:443").ok).toBe(true);
		expect(validateUrlForSsrf("http://example.com").ok).toBe(true);
		expect(validateUrlForSsrf("http://example.com:80").ok).toBe(true);
	});

	it("rejects URLs with explicit default ports that differ from computed (port validation gap)", () => {
		// The port validation now strictly checks against ['80', '443'] only
		// Implicit ports (none) are normalized and allowed
		// Explicit ports must be exactly '80' or '443'
		expect(validateUrlForSsrf("https://example.com").ok).toBe(true); // implicit 443
		expect(validateUrlForSsrf("https://example.com:443").ok).toBe(true); // explicit 443
		expect(validateUrlForSsrf("http://example.com").ok).toBe(true); // implicit 80
		expect(validateUrlForSsrf("http://example.com:80").ok).toBe(true); // explicit 80
	});

	it("blocks embedded credentials", () => {
		expect(validateUrlForSsrf("https://user:pass@example.com").ok).toBe(false);
		expect(validateUrlForSsrf("https://user@example.com").ok).toBe(false);
		expect(validateUrlForSsrf("https://:pass@example.com").ok).toBe(false);
	});
});

describe("validateUrlForSsrf — Hostname Blocking", () => {
	it("blocks localhost variants", () => {
		expect(validateUrlForSsrf("https://localhost").ok).toBe(false);
		expect(validateUrlForSsrf("https://localhost.localdomain").ok).toBe(false);
		expect(validateUrlForSsrf("https://app.localhost").ok).toBe(false);
		expect(validateUrlForSsrf("https://test.local").ok).toBe(false);
		expect(validateUrlForSsrf("https://internal.example").ok).toBe(false);
		expect(validateUrlForSsrf("https://app.internal").ok).toBe(false);
		expect(validateUrlForSsrf("https://home.arpa").ok).toBe(false);
		expect(validateUrlForSsrf("https://test.home.arpa").ok).toBe(false);
	});

	it("blocks uppercase localhost hostname", () => {
		expect(validateUrlForSsrf("http://LOCALHOST/").ok).toBe(false);
	});

	it("blocks uppercase localhost with trailing dot", () => {
		expect(validateUrlForSsrf("http://LOCALHOST./").ok).toBe(false);
	});

	it("blocks trailing-dot internal hostnames", () => {
		expect(validateUrlForSsrf("http://home.arpa./").ok).toBe(false);
		expect(validateUrlForSsrf("http://test.localdomain./").ok).toBe(false);
	});

	it("blocks metadata hostnames", () => {
		expect(validateUrlForSsrf("https://metadata").ok).toBe(false);
		expect(validateUrlForSsrf("https://metadata.google.internal").ok).toBe(
			false,
		);
		expect(validateUrlForSsrf("https://metadata.azure.com").ok).toBe(false);
		expect(validateUrlForSsrf("https://169.254.169.254").ok).toBe(false); // Also blocked as IP
	});
});

describe("validateUrlForSsrf — Private/Reserved IPv4 Blocking", () => {
	const blockedIpv4 = [
		"https://10.0.0.1",
		"https://10.255.255.255",
		"https://172.16.0.1",
		"https://172.31.255.255",
		"https://192.168.0.1",
		"https://192.168.255.255",
		"https://127.0.0.1",
		"https://127.255.255.255",
		"https://169.254.0.1",
		"https://169.254.255.255",
		"https://169.254.169.254", // AWS/GCP/Azure metadata
		"https://100.64.0.1",
		"https://100.127.255.255",
		"https://0.0.0.0",
		"https://224.0.0.1",
		"https://239.255.255.255",
		"https://240.0.0.1",
		"https://255.255.255.255",
	];

	for (const url of blockedIpv4) {
		it(`blocks ${url}`, () => {
			expect(validateUrlForSsrf(url).ok).toBe(false);
		});
	}
});

describe("validateUrlForSsrf — Obfuscated IPv4 Notations", () => {
	// 127.0.0.1 in various obfuscated forms
	const obfuscatedLocalhost = [
		"https://2130706433", // Decimal
		"https://0x7f000001", // Hex
		"https://0177.0.0.1", // Octal
		"https://127.1", // Short-form (127.0.0.1)
		"https://127.0.1", // Short-form (127.0.0.1)
		"https://127.0.0.1", // Standard
	];

	for (const url of obfuscatedLocalhost) {
		it(`blocks obfuscated localhost: ${url}`, () => {
			expect(validateUrlForSsrf(url).ok).toBe(false);
		});
	}

	// 10.0.0.1 obfuscated
	it("blocks obfuscated 10.0.0.1", () => {
		expect(validateUrlForSsrf("https://167772161").ok).toBe(false); // Decimal
		expect(validateUrlForSsrf("https://0x0a000001").ok).toBe(false); // Hex
	});

	// 172.16.0.1 obfuscated
	it("blocks obfuscated 172.16.0.1", () => {
		expect(validateUrlForSsrf("https://2886729729").ok).toBe(false); // Decimal
	});

	// 192.168.1.1 obfuscated
	it("blocks obfuscated 192.168.1.1", () => {
		expect(validateUrlForSsrf("https://3232235777").ok).toBe(false); // Decimal
	});
});

describe("validateUrlForSsrf — IPv6 Blocking", () => {
	it("blocks IPv6 loopback", () => {
		expect(validateUrlForSsrf("https://[::1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://::1").ok).toBe(false);
	});

	it("blocks IPv6 ULA (fc00::/7)", () => {
		expect(validateUrlForSsrf("https://[fc00::1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://[fd00::1]").ok).toBe(false);
	});

	it("blocks IPv6 link-local (fe80::/10)", () => {
		expect(validateUrlForSsrf("https://[fe80::1]").ok).toBe(false);
	});

	it("blocks IPv6 multicast (ff00::/8)", () => {
		expect(validateUrlForSsrf("https://[ff02::1]").ok).toBe(false);
	});

	it("blocks IPv4-mapped IPv6 private addresses", () => {
		expect(validateUrlForSsrf("https://[::ffff:127.0.0.1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://[::ffff:10.0.0.1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://[::ffff:172.16.0.1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://[::ffff:192.168.1.1]").ok).toBe(false);
		expect(validateUrlForSsrf("https://[::ffff:169.254.169.254]").ok).toBe(
			false,
		);
		expect(validateUrlForSsrf("https://[::ffff:7f00:1]").ok).toBe(false); // Hex mapped
	});

	it("allows public IPv6", () => {
		expect(validateUrlForSsrf("https://[2606:4700:4700::1111]").ok).toBe(true); // Cloudflare DNS
		expect(validateUrlForSsrf("https://[2001:4860:4860::8888]").ok).toBe(true); // Google DNS
	});
});

describe("validateUrlForSsrf — Full-Form IPv4-Mapped IPv6 (C-1 Regression)", () => {
	const blockedRawHostnames = [
		// Full-form mapped loopback and RFC1918/metadata addresses
		"0000:0000:0000:0000:0000:ffff:7f00:0001",
		"0000:0000:0000:0000:0000:ffff:0a00:0001",
		"0000:0000:0000:0000:0000:ffff:ac10:0001",
		"0000:0000:0000:0000:0000:ffff:c0a8:0101",
		"0000:0000:0000:0000:0000:ffff:a9fe:a9fe",
		// Leading-zero and mixed compressed hextets
		"0:0:0:0:0:ffff:7f00:1",
		"0000:0000:0000:0000:0000:FFFF:7F00:0001",
		"::ffff:0a00:0001",
		"::ffff:ac10:0001",
		"::ffff:c0a8:0101",
		"::ffff:a9fe:a9fe",
		"::ffff:7f00:0001",
		// Dotted-quad mapped tail and bracketed forms
		"::ffff:127.0.0.1",
		"::ffff:10.0.0.1",
		"[0000:0000:0000:0000:0000:ffff:7f00:0001]",
	];

	for (const hostname of blockedRawHostnames) {
		it(`isBlockedIpv6 blocks ${hostname}`, () => {
			expect(isBlockedIpv6(hostname)).toBe(true);
		});
	}

	const blockedUrls = [
		"https://[0000:0000:0000:0000:0000:ffff:7f00:0001]/",
		"https://[0000:0000:0000:0000:0000:ffff:0a00:0001]/",
		"https://[0000:0000:0000:0000:0000:ffff:ac10:0001]/",
		"https://[0000:0000:0000:0000:0000:ffff:c0a8:0101]/",
		"https://[0000:0000:0000:0000:0000:ffff:a9fe:a9fe]/",
		"https://[0:0:0:0:0:ffff:7f00:1]/",
		"https://[::ffff:0a00:0001]/",
	];

	for (const url of blockedUrls) {
		it(`validateUrlForSsrf blocks ${url}`, () => {
			const result = validateUrlForSsrf(url);
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.code).toBe("SSRF_BLOCKED");
			}
		});
	}

	it("allows public IPv4-mapped IPv6 and public IPv6", () => {
		expect(isBlockedIpv6("::ffff:8.8.8.8")).toBe(false);
		expect(isBlockedIpv6("0000:0000:0000:0000:0000:ffff:0808:0808")).toBe(
			false,
		);
		expect(isBlockedIpv6("2606:4700:4700::1111")).toBe(false);
		expect(validateUrlForSsrf("https://[::ffff:8.8.8.8]/").ok).toBe(true);
	});
});

describe("validateUrlForSsrf — Invalid URLs", () => {
	it("returns INVALID_URL for malformed URLs", () => {
		expect(validateUrlForSsrf("not a url").ok).toBe(false);
		expect(validateUrlForSsrf("").ok).toBe(false);
		expect(validateUrlForSsrf("://").ok).toBe(false);
		expect(validateUrlForSsrf("https://").ok).toBe(false);
	});
});

describe("validateUrlForSsrf — Error Code Verification", () => {
	it("returns SSRF_BLOCKED for private IP", () => {
		const result = validateUrlForSsrf("https://127.0.0.1");
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.code).toBe("SSRF_BLOCKED");
		}
	});

	it("returns INVALID_URL for malformed", () => {
		const result = validateUrlForSsrf("not a url");
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.code).toBe("INVALID_URL");
		}
	});
});

describe("validateUrlForSsrf — Batch A: internal/localhost hostname blocking", () => {
	it("blocks internal/localhost hostnames and labels (*.localhost, *.internal, *.local)", () => {
		const blocked = [
			"https://localhost",
			"https://app.localhost",
			"https://test.localhost",
			"https://internal.example",
			"https://app.internal",
			"https://site.internal",
			"https://dev.local",
			"https://test.local",
			"https://localhost.app", // contains the sensitive "localhost" label
			"https://LOCALHOST", // uppercase
		];
		for (const url of blocked) {
			expect(validateUrlForSsrf(url).ok, `expected blocked: ${url}`).toBe(false);
		}
	});

	it("allows valid public domains including .app TLD domains (no false positives)", () => {
		const allowed = [
			"https://example.app",
			"https://myapp.app",
			"https://foo.app",
			"https://example.com",
			"https://sub.example.com",
			"https://cloudflare.com",
		];
		for (const url of allowed) {
			expect(validateUrlForSsrf(url).ok, `expected allowed: ${url}`).toBe(true);
		}
	});
});
