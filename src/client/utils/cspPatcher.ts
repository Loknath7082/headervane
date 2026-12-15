/**
 * HeaderVane — Client-Side Console CSP Violation Patcher
 * 100% local, zero network calls.
 * Parses Chrome/Edge/Firefox/Safari CSP console errors.
 * Filters browser extension noise.
 * Suggests minimal safe patches.
 */

// ============================================================================
// Types
// ============================================================================

/** Parsed CSP violation from console */
export interface CspViolation {
  /** The violated directive (e.g., 'script-src', 'style-src') */
  directive: string;
  /** The blocked origin/URL (scheme + host) */
  blockedOrigin: string;
  /** Full blocked URL if available */
  blockedUrl?: string;
  /** Raw console line */
  rawLine: string;
  /** Browser that generated this format */
  browser: 'chrome' | 'firefox' | 'safari' | 'unknown';
  /** Whether this is inline script/style violation */
  isInline: boolean;
  /** For inline: 'script' | 'style' | 'eval' */
  inlineType: 'script' | 'style' | 'eval' | undefined;
  /** For inline: suggested nonce/hash */
  inlineAdvice: string | undefined;
}

/** Parsed result with summary */
export interface ParsedViolations {
  violations: CspViolation[];
  extensionNoise: CspViolation[];
  filteredCount: number;
  summary: string;
}

/** Patch suggestion for the builder */
export interface PatchSuggestion {
  directive: string;
  origin: string;
  reason: string;
  isInline: boolean;
  inlineAdvice: string | undefined;
}

/** Sample console errors for testing */
export const SAMPLE_CONSOLE_ERRORS = `Refused to load the script 'https://apis.google.com/js/platform.js' because it violates the following Content Security Policy directive: "script-src 'self'". Note that 'script-src-elem' was not explicitly set, so 'script-src' is used as a fallback.

Refused to apply inline style because it violates the following Content Security Policy directive: "style-src 'self'". Either the 'unsafe-inline' keyword, a hash ('sha256-...'), or a nonce ('nonce-...') is required to enable inline execution.

Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'self'". Either the 'unsafe-inline' keyword, a hash ('sha256-...'), or a nonce ('nonce-...') is required to enable inline execution.

[Report Only] Refused to connect to 'https://www.google-analytics.com/collect' because it violates the following Content Security Policy directive: "connect-src 'self'".

Refused to frame 'https://www.youtube.com/embed/xyz' because it violates the following Content Security Policy directive: "frame-src 'self'".

Refused to load the script 'chrome-extension://abcdefghijklmnop/extension.js' because it violates the following Content Security Policy directive: "script-src 'self'".

Refused to apply inline style because it violates the following Content Security Policy directive: "style-src 'self'". moz-extension://xyz123/content.css

[Report Only] Refused to execute inline script because it violates the following Content Security Policy directive: "script-src 'self'". safari-web-extension://com.example.extension/script.js`;

// ============================================================================
// Regex Patterns for Each Browser
// ============================================================================

const CHROME_PATTERN = /Refused to (load the script|apply inline style|execute inline script|connect to|frame|load the image|load the font|load the style sheet) ['"]([^'"]+)['"] because it violates the following Content Security Policy directive: ["']([^"']+)["']/gi;

// Firefox format: "Content Security Policy: The page's settings blocked the loading of a resource at "URL" ("directive")"
const FIREFOX_PATTERN = /Content Security Policy: (?:The page's settings|The page's settings) blocked the loading of a resource at ["']([^"']+)["']\s*\(["']([^"']+)["']\)/gi;

// Safari Report Only format
const SAFARI_PATTERN = /\[Report Only\] Refused to (load the script|apply inline style|execute inline script|connect to|frame) ['"]([^'"]+)['"] because it violates the following Content Security Policy directive: ["']([^"']+)["']/gi;

// Extension URL patterns
const EXTENSION_PROTOCOLS = [
  'chrome-extension://',
  'moz-extension://',
  'safari-extension://',
  'safari-web-extension://',
  'ms-browser-extension://',
  'edge-extension://',
];

// ============================================================================
// Helpers
// ============================================================================

function isExtensionUrl(url: string): boolean {
  return EXTENSION_PROTOCOLS.some((proto) => url.startsWith(proto));
}

function extractOrigin(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    // If not a full URL, return as-is (could be a keyword like 'self')
    return url;
  }
}

function extractDirective(cspDirective: string): string {
  // CSP directive might be "script-src 'self'" — extract just the directive name
  const match = cspDirective.match(/^([a-z-]+)/i);
  const directive = match && match[1] ? match[1].toLowerCase() : cspDirective.trim().split(' ')[0];
  return directive ?? 'unknown';
}

function parseInlineAdvice(line: string, type: 'script' | 'style' | 'eval'): string | undefined {
  // Extract nonce suggestion first (preferred over hash)
  const nonceMatch = line.match(/nonce \('nonce-([^')]+)'\)/i);
  if (nonceMatch) return `Add nonce: 'nonce-${nonceMatch[1]}'`;

  // Extract hash suggestion
  const hashMatch = line.match(/hash \('sha\d+-([^')]+)'\)/i);
  if (hashMatch) return `Add hash: 'sha256-${hashMatch[1]}'`;

  // Generic advice
  if (type === 'script') return 'Use a nonce (preferred) or hash for this inline script';
  if (type === 'style') return 'Use a nonce or hash for this inline style';
  if (type === 'eval') return 'Avoid eval(); refactor to use Function constructor or static code';

  return undefined;
}

// ============================================================================
// Main Parser
// ============================================================================

export function parseConsoleCspErrors(input: string): ParsedViolations {
  const violations: CspViolation[] = [];
  const extensionNoise: CspViolation[] = [];

  // Normalize line endings
  const lines = input.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

  for (const line of lines) {
    const parsed = parseSingleLine(line);
    if (parsed) {
      if (isExtensionUrl(parsed.blockedUrl ?? parsed.blockedOrigin)) {
        extensionNoise.push(parsed);
      } else {
        violations.push(parsed);
      }
    }
  }

  // Deduplicate by directive + origin
  const uniqueViolations = deduplicateViolations(violations);
  const uniqueNoise = deduplicateViolations(extensionNoise);

  const summary = generateSummary(uniqueViolations, uniqueNoise);

  return {
    violations: uniqueViolations,
    extensionNoise: uniqueNoise,
    filteredCount: uniqueNoise.length,
    summary,
  };
}

function parseSingleLine(line: string): CspViolation | null {
  // First, check if the line contains an extension URL (for noise filtering)
  const extensionUrlMatch = line.match(/(chrome-extension|moz-extension|safari-extension|safari-web-extension|ms-browser-extension|edge-extension):\/\/[^\s]+/i);
  if (extensionUrlMatch && extensionUrlMatch[0]) {
    // This is likely extension noise - create a violation for it
    const matchedUrl = extensionUrlMatch[0];
    const parts = matchedUrl.split('://');
    const protocol = parts[0] ?? 'unknown';
    const host = parts[1]?.split('/')[0] ?? 'unknown';
    return {
      directive: 'unknown',
      blockedOrigin: `${protocol}://${host}`,
      blockedUrl: matchedUrl,
      rawLine: line,
      browser: 'unknown',
      isInline: false,
      inlineType: undefined,
      inlineAdvice: undefined,
    };
  }

  // Try Safari pattern (Report Only) - must come before Chrome to avoid matching Report Only lines
  const safariMatches = [...line.matchAll(SAFARI_PATTERN)];
  if (safariMatches.length > 0) {
    for (const m of safariMatches) {
      const action = m[1] ?? 'generic';
      const blockedUrl = m[2] ?? '';
      const directive = m[3] ?? '';
      return buildViolation(line, blockedUrl, directive, 'safari', action);
    }
  }

  // Try Chrome pattern
  const chromeMatches = [...line.matchAll(CHROME_PATTERN)];
  if (chromeMatches.length > 0) {
    for (const m of chromeMatches) {
      const action = m[1] ?? 'generic';
      const blockedUrl = m[2] ?? '';
      const directive = m[3] ?? '';
      return buildViolation(line, blockedUrl, directive, 'chrome', action);
    }
  }

  // Try Firefox pattern
  const firefoxMatches = [...line.matchAll(FIREFOX_PATTERN)];
  if (firefoxMatches.length > 0) {
    for (const m of firefoxMatches) {
      const blockedUrl = m[1] ?? '';
      const directive = m[2] ?? '';
      return buildViolation(line, blockedUrl, directive, 'firefox', 'generic');
    }
  }

  // Try to extract from generic inline violation messages
  if (line.includes('unsafe-inline') || line.includes('hash') || line.includes('nonce')) {
    const directiveMatch = line.match(/directive: ["']([^"']+)["']/i);
    if (directiveMatch && directiveMatch[1]) {
      const directive = directiveMatch[1];
      const isScript = line.includes('script');
      const isStyle = line.includes('style');
      const isEval = line.includes('eval');
      const inlineType: 'script' | 'style' | 'eval' = isScript ? 'script' : isStyle ? 'style' : isEval ? 'eval' : 'script';
      return {
        directive: extractDirective(directive),
        blockedOrigin: 'inline',
        rawLine: line,
        browser: 'unknown',
        isInline: true,
        inlineType,
        inlineAdvice: parseInlineAdvice(line, inlineType),
      };
    }
  }

  return null;
}

function buildViolation(
  rawLine: string,
  blockedUrl: string,
  directive: string,
  browser: 'chrome' | 'firefox' | 'safari' | 'unknown',
  action: string
): CspViolation {
  const isInline = action.includes('inline');
  let inlineType: 'script' | 'style' | 'eval' = 'script';
  if (action.includes('style')) inlineType = 'style';
  else if (action.includes('eval')) inlineType = 'eval';

  const origin = extractOrigin(blockedUrl);
  const dir = extractDirective(directive);

  return {
    directive: dir,
    blockedOrigin: origin,
    blockedUrl: blockedUrl,
    rawLine,
    browser,
    isInline,
    inlineType: isInline ? inlineType : undefined,
    inlineAdvice: isInline ? parseInlineAdvice(rawLine, inlineType) : undefined,
  };
}

function deduplicateViolations(violations: CspViolation[]): CspViolation[] {
  const seen = new Set<string>();
  return violations.filter((v) => {
    const key = `${v.directive}:${v.blockedOrigin}:${v.isInline ? 'inline' : ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function generateSummary(violations: CspViolation[], extensionNoise: CspViolation[]): string {
  const parts: string[] = [];

  if (violations.length > 0) {
    const byDirective = new Map<string, number>();
    for (const v of violations) {
      byDirective.set(v.directive, (byDirective.get(v.directive) ?? 0) + 1);
    }
    const directiveSummary = Array.from(byDirective.entries())
      .map(([dir, count]) => `${count} ${dir}`)
      .join(', ');
    parts.push(`${violations.length} actionable violation(s): ${directiveSummary}`);
  }

  if (extensionNoise.length > 0) {
    parts.push(`Filtered ${extensionNoise.length} browser extension noise error(s) — safe to ignore`);
  }

  if (parts.length === 0) {
    return 'No CSP violations detected in the provided text.';
  }

  return parts.join(' · ');
}

// ============================================================================
// Patch Suggestion Generator
// ============================================================================

export function generatePatches(violations: CspViolation[]): PatchSuggestion[] {
  const patches: PatchSuggestion[] = [];
  const seen = new Set<string>();

  for (const v of violations) {
    if (v.isInline) {
      // Inline violations: suggest nonce/hash, NOT unsafe-inline
      const key = `${v.directive}:inline:${v.inlineType}`;
      if (!seen.has(key)) {
        seen.add(key);
        patches.push({
          directive: v.directive,
          origin: 'inline',
          reason: `Inline ${v.inlineType} violation — use nonce/hash instead of 'unsafe-inline'`,
          isInline: true,
          inlineAdvice: v.inlineAdvice,
        });
      }
    } else {
      // External origin: add the exact origin to the directive
      const key = `${v.directive}:${v.blockedOrigin}`;
      if (!seen.has(key)) {
        seen.add(key);
        patches.push({
          directive: v.directive,
          origin: v.blockedOrigin,
          reason: `Blocked ${v.directive} request to ${v.blockedOrigin}`,
          isInline: false,
          inlineAdvice: undefined,
        });
      }
    }
  }

  return patches;
}

// ============================================================================
// Apply patches to CSP Builder policy (imported from cspBuilder)
// ============================================================================

// This function will be imported by the component to merge patches
export type { CspPolicy } from './cspBuilder';

export function applyPatchesToBuilder(
  policy: import('./cspBuilder').CspPolicy,
  patches: PatchSuggestion[]
): import('./cspBuilder').CspPolicy {
  let newPolicy = policy;

  for (const patch of patches) {
    if (patch.isInline) {
      // For inline, we don't auto-add unsafe-inline — just note it
      // The builder UI will show the advice
      continue;
    }
    // Add the origin to the appropriate directive
    newPolicy = addOriginToPolicy(newPolicy, patch.directive as import('./cspBuilder').CspDirective, patch.origin);
  }

  return newPolicy;
}

function addOriginToPolicy(
  policy: import('./cspBuilder').CspPolicy,
  directive: import('./cspBuilder').CspDirective,
  origin: string
): import('./cspBuilder').CspPolicy {
  // We need to import addCustomOrigin but it's in the same workspace
  // For now, implement inline to avoid circular dependency
  const newPolicy = clonePolicyForPatcher(policy);
  const set = newPolicy.directives.get(directive) ?? new Set();
  set.add(origin);
  newPolicy.directives.set(directive, set);
  return newPolicy;
}

function clonePolicyForPatcher(policy: import('./cspBuilder').CspPolicy): import('./cspBuilder').CspPolicy {
  const directives = new Map<import('./cspBuilder').CspDirective, Set<string>>();
  for (const [k, v] of policy.directives) {
    directives.set(k, new Set(v));
  }
  const customOrigins = new Map<import('./cspBuilder').CspDirective, Set<string>>();
  for (const [k, v] of policy.customOrigins) {
    customOrigins.set(k, new Set(v));
  }
  return {
    directives,
    presets: new Set(policy.presets),
    customOrigins,
    mode: policy.mode,
  };
}