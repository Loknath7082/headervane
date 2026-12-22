/**
 * HeaderVane — SSRF Protection Engine
 * Validates initial URL + EVERY redirect hop against strict allowlist/blocklist
 * Zero-log: never logs URLs, hostnames, IPs, or headers
 */

import type { SsrfValidationResult } from './types';

// ============================================================================
// Constants
// ============================================================================

const ALLOWED_PROTOCOLS = ['http:', 'https:'] as const;
const ALLOWED_PORTS = new Set(['', '80', '443']);

const BLOCKED_HOSTNAMES = new Set<string>([
  'localhost',
  'metadata',
  'metadata.google.internal',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
];

// Private/Loopback/Link-local/CGNAT/Reserved IPv4 ranges (CIDR)
const BLOCKED_IPV4_RANGES: Array<{ start: number; end: number }> = [
  { start: ipToInt('0.0.0.0'), end: ipToInt('0.255.255.255') },           // 0.0.0.0/8
  { start: ipToInt('10.0.0.0'), end: ipToInt('10.255.255.255') },          // 10.0.0.0/8
  { start: ipToInt('100.64.0.0'), end: ipToInt('100.127.255.255') },       // 100.64.0.0/10
  { start: ipToInt('127.0.0.0'), end: ipToInt('127.255.255.255') },        // 127.0.0.0/8
  { start: ipToInt('169.254.0.0'), end: ipToInt('169.254.255.255') },      // 169.254.0.0/16
  { start: ipToInt('172.16.0.0'), end: ipToInt('172.31.255.255') },        // 172.16.0.0/12
  { start: ipToInt('192.168.0.0'), end: ipToInt('192.168.255.255') },      // 192.168.0.0/16
  { start: ipToInt('224.0.0.0'), end: ipToInt('239.255.255.255') },        // 224.0.0.0/4 (multicast)
  { start: ipToInt('240.0.0.0'), end: ipToInt('255.255.255.255') },        // 240.0.0.0/4 (reserved)
];

// IPv6 blocked prefixes
const BLOCKED_IPV6_PREFIXES = [
  '::',           // unspecified
  '::1',          // loopback
  'fc00:',        // ULA (fc00::/7)
  'fd00:',        // ULA (fc00::/7)
  'fe80:',        // link-local (fe80::/10)
  'ff',           // multicast (ff00::/8) - any address starting with ff
];

// IPv4-mapped IPv6 prefix
const IPV4_MAPPED_PREFIX = '::ffff:';

// ============================================================================
// Helpers
// ============================================================================

function ipToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function parseIpv4MaybeMapped(hostname: string): string | null {
  // Check for IPv4-mapped IPv6: ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (hostname.startsWith(IPV4_MAPPED_PREFIX)) {
    const mapped = hostname.slice(IPV4_MAPPED_PREFIX.length);
    // Could be dotted decimal or hex
    if (mapped.includes('.')) {
      return mapped;
    }
    // Hex notation: 7f000001 or 7f00:1
    if (mapped.includes(':')) {
      const parts = mapped.split(':');
      if (parts.length === 2) {
        const high = parseInt(parts[0] ?? '0', 16);
        const low = parseInt(parts[1] ?? '0', 16);
        return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
      }
    } else if (mapped.length === 8) {
      // Full hex: 7f000001
      const num = parseInt(mapped, 16);
      return `${(num >> 24) & 0xff}.${(num >> 16) & 0xff}.${(num >> 8) & 0xff}.${num & 0xff}`;
    }
  }
  return null;
}

function isIpv4Address(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

function isIpv6Address(hostname: string): boolean {
  return hostname.includes(':') && !hostname.startsWith('[');
}

function normalizeIpv6(hostname: string): string {
  // Remove brackets if present
  return hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

function ipv4InBlockedRange(ip: string): boolean {
  const intIp = ipToInt(ip);
  return BLOCKED_IPV4_RANGES.some((range) => intIp >= range.start && intIp <= range.end);
}

function isBlockedIpv6(hostname: string): boolean {
  const normalized = normalizeIpv6(hostname);
  
  // Check IPv4-mapped IPv6 first
  const mappedIpv4 = parseIpv4MaybeMapped(normalized);
  if (mappedIpv4 !== null) {
    return ipv4InBlockedRange(mappedIpv4);
  }
  
  // Check direct IPv6 prefixes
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
    const parts = hostname.split('.').map((p) => parseInt(p, 8));
    if (parts.every((p) => p >= 0 && p <= 255)) {
      const ip = parts.join('.');
      return ipv4InBlockedRange(ip);
    }
  }
  
  // Short-form: 127.1 (expands to 127.0.0.1)
  if (/^\d+(\.\d+){1,3}$/.test(hostname) && !isIpv4Address(hostname)) {
    const parts = hostname.split('.').map(Number);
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
  const lower = hostname.toLowerCase().replace(/\.+$/, '');
  
  // Exact matches
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  
  // Suffix matches (for *.localhost, *.local, *.internal, *.home.arpa)
  for (const suffix of BLOCKED_HOSTNAME_SUFFIXES) {
    if (lower.endsWith(suffix)) return true;
  }
  
  // Label matches (for *.internal, *.local, *.localhost anywhere in hostname)
  // e.g., internal.example, local.test, localhost.app should all be blocked
  const blockedLabels = ['internal', 'local', 'localhost'];
  const labels = lower.split('.');
  for (const label of labels) {
    if (blockedLabels.includes(label)) return true;
  }
  
  // Special case: home.arpa (TLD)
  if (lower === 'home.arpa' || lower.endsWith('.home.arpa')) return true;
  
  // Metadata subdomains (metadata.azure.com, metadata.google.internal, etc.)
  if (lower.startsWith('metadata.')) return true;
  
  return false;
}

// ============================================================================
// Public API
// ============================================================================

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
    return { ok: false, code: 'INVALID_URL', reason: 'Malformed URL' };
  }
  
  // Protocol allowlist
  if (!ALLOWED_PROTOCOLS.includes(parsed.protocol as typeof ALLOWED_PROTOCOLS[number])) {
    return { ok: false, code: 'SSRF_BLOCKED', reason: `Protocol ${parsed.protocol} not allowed` };
  }
  
  // Port allowlist (only default ports)
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  if (!ALLOWED_PORTS.has(port)) {
    return { ok: false, code: 'SSRF_BLOCKED', reason: `Port ${port} not allowed` };
  }
  
  // Embedded credentials
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'SSRF_BLOCKED', reason: 'Embedded credentials not allowed' };
  }
  
  const hostname = parsed.hostname;
  
  // Blocked hostnames (localhost, metadata, etc.)
  if (isBlockedHostname(hostname)) {
    return { ok: false, code: 'SSRF_BLOCKED', reason: 'Hostname blocked' };
  }
  
  // IPv4 address checks
  if (isIpv4Address(hostname)) {
    if (ipv4InBlockedRange(hostname)) {
      return { ok: false, code: 'SSRF_BLOCKED', reason: 'Private/reserved IPv4 blocked' };
    }
  }
  
  // IPv6 address checks (including IPv4-mapped)
  if (isIpv6Address(hostname) || hostname.startsWith('[')) {
    if (isBlockedIpv6(hostname)) {
      return { ok: false, code: 'SSRF_BLOCKED', reason: 'Private/reserved IPv6 blocked' };
    }
  }
  
  // Obfuscated IPv4 notations (decimal, hex, octal, short-form)
  if (isObfuscatedIpv4(hostname)) {
    return { ok: false, code: 'SSRF_BLOCKED', reason: 'Obfuscated private IPv4 blocked' };
  }
  
  return { ok: true, url: parsed };
}