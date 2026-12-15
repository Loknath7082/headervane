/**
 * Client-side URL shaping for the scan input.
 * Kept dependency-free so it can be unit-tested without a DOM.
 *
 * Mirrors the worker contract in `src/worker/ssrf.ts`:
 * bare hosts are upgraded to `https://`, explicit schemes are never rewritten.
 */

const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const HAS_WHITESPACE = /\s/;

/** Trim input and prepend `https://` only when no scheme was supplied. */
export function normalizeUserUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) return '';
  if (HAS_SCHEME.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Parse a user-supplied target into a scannable http(s) URL.
 * Returns `null` for empty, malformed, credential-bearing, or non-HTTP input.
 *
 * Rejects raw whitespace explicitly: browsers happily percent-encode a space
 * inside a hostname (`https://not a url` becomes `https://not%20a%20url/`), so
 * relying on the URL parser alone would send obvious typos to the edge.
 */
export function parseUserUrl(rawInput: string): URL | null {
  const normalized = normalizeUserUrl(rawInput);
  if (normalized.length === 0) return null;
  if (HAS_WHITESPACE.test(normalized)) return null;

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.hostname.length === 0) return null;
  if (parsed.hostname.includes('%')) return null;
  if (parsed.username.length > 0 || parsed.password.length > 0) return null;

  return parsed;
}
