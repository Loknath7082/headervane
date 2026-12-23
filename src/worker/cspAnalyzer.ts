/**
 * HeaderVane — CSP Deep Analyzer & Quality Evaluator
 * Parses CSP directives, detects bypasses, evaluates "Decorative CSP" quality.
 */

import type { CspAnalysis } from './types';

// ============================================================================
// Constants
// ============================================================================

// Directives that control script execution
const SCRIPT_EXECUTION_DIRECTIVES = ['script-src', 'default-src'] as const;

// Hardening directives that should be present
const HARDENING_DIRECTIVES = [
  'object-src',
  'base-uri',
  'frame-ancestors',
] as const;

// Unsafe tokens that indicate decorative/weak CSP
const UNSAFE_SCRIPT_TOKENS = ["'unsafe-inline'", "'unsafe-eval'", '*'] as const;
const UNSAFE_STYLE_TOKENS = ["'unsafe-inline'", '*'] as const;

// ============================================================================
// Helpers
// ============================================================================

/**
 * Parse a CSP header value into directive map
 */
function parseCspHeader(headerValue: string): Record<string, string[]> {
  const directives: Record<string, string[]> = {};

  // Split by semicolon, respecting quoted strings
  const parts = headerValue.split(';');

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const spaceIndex = trimmed.indexOf(' ');
    if (spaceIndex === -1) {
      // Directive with no value (e.g., "upgrade-insecure-requests")
      directives[trimmed.toLowerCase()] = [];
    } else {
      const directive = trimmed.slice(0, spaceIndex).toLowerCase();
      const value = trimmed.slice(spaceIndex + 1).trim();
      const values = value.split(/\s+/).filter((v) => v.length > 0);
      directives[directive] = values;
    }
  }

  return directives;
}

/**
 * Check if directive values contain unsafe tokens for script execution
 */
function hasUnsafeScriptTokens(values: string[]): boolean {
  return values.some((v) => UNSAFE_SCRIPT_TOKENS.includes(v as typeof UNSAFE_SCRIPT_TOKENS[number]));
}

/**
 * Check if directive values contain unsafe tokens for style
 */
function hasUnsafeStyleTokens(values: string[]): boolean {
  return values.some((v) => UNSAFE_STYLE_TOKENS.includes(v as typeof UNSAFE_STYLE_TOKENS[number]));
}

/**
 * Get effective values for a directive (falls back to default-src)
 */
function getEffectiveValues(
  directives: Record<string, string[]>,
  directive: string
): string[] {
  const values = directives[directive];
  if (values && values.length > 0) {
    return values;
  }
  // Fallback to default-src
  return directives['default-src'] || [];
}

/**
 * Check if CSP has hardening directive with restrictive values
 */
function hasRestrictiveDirective(
  directives: Record<string, string[]>,
  directive: string
): boolean {
  const values = directives[directive];
  if (!values || values.length === 0) return false;

  // Check for 'none' or specific origins (not '*', not unsafe)
  // For script execution directives, data: and blob: are NOT restrictive
  // as they can bypass CSP via data: URI injection
  const isScriptDirective = directive === 'script-src' || directive === 'default-src';

  return values.some(
    (v) =>
      v === "'none'" ||
      v.startsWith("'self'") ||
      v.startsWith('https:') ||
      v.startsWith('http:') ||
      (!isScriptDirective && (v.startsWith('data:') || v.startsWith('blob:'))) ||
      v.startsWith('filesystem:') ||
      v.startsWith('mediastream:') ||
      v.match(/^https?:\/\/[^/]+\/?$/) // specific origin
  );
}

// ============================================================================
// Public API
// ============================================================================

export interface ParsedCsp {
  directives: Record<string, string[]>;
  isReportOnly: boolean;
}

/**
 * Parse all CSP headers (enforced and report-only)
 */
export function parseAllCspHeaders(headers: Array<[string, string]>): {
  enforced: ParsedCsp[];
  reportOnly: ParsedCsp[];
} {
  const enforced: ParsedCsp[] = [];
  const reportOnly: ParsedCsp[] = [];

  for (const [name, value] of headers) {
    const lowerName = name.toLowerCase();
    if (lowerName === 'content-security-policy') {
      enforced.push({ directives: parseCspHeader(value), isReportOnly: false });
    } else if (lowerName === 'content-security-policy-report-only') {
      reportOnly.push({ directives: parseCspHeader(value), isReportOnly: true });
    }
  }

  return { enforced, reportOnly };
}

/**
 * Analyze CSP quality and compute score per rubric
 * - Strong enforced CSP (no unsafe-inline/eval/* in script): 25/25
 * - Report-Only only (no enforced CSP): 12/25
 * - Decorative CSP (enforced but unsafe-inline/eval/* in script): 8/25
 * - Missing: 0/25
 */
export function analyzeCsp(
  headers: Array<[string, string]>,
  metaCspValues: string[] = []
): CspAnalysis {
  const { enforced, reportOnly } = parseAllCspHeaders(headers);

  const analysis: CspAnalysis = {
    present: false,
    reportOnlyOnly: false,
    isDecorative: false,
    directives: {},
    issues: [],
    score: 0,
    maxScore: 25,
  };

  // Merge all enforced CSP directives (multiple headers = combined)
  const mergedEnforcedDirectives: Record<string, string[]> = {};
  for (const csp of enforced) {
    for (const [directive, values] of Object.entries(csp.directives)) {
      if (!mergedEnforcedDirectives[directive]) {
        mergedEnforcedDirectives[directive] = [];
      }
      mergedEnforcedDirectives[directive].push(...values);
    }
  }

  // Merge all report-only CSP directives
  const mergedReportOnlyDirectives: Record<string, string[]> = {};
  for (const csp of reportOnly) {
    for (const [directive, values] of Object.entries(csp.directives)) {
      if (!mergedReportOnlyDirectives[directive]) {
        mergedReportOnlyDirectives[directive] = [];
      }
      mergedReportOnlyDirectives[directive].push(...values);
    }
  }

  // Also parse meta CSP values for clash detection (but don't score them)
  const metaDirectives: Record<string, string[]> = {};
  for (const metaCsp of metaCspValues) {
    const parsed = parseCspHeader(metaCsp);
    for (const [directive, values] of Object.entries(parsed)) {
      if (!metaDirectives[directive]) {
        metaDirectives[directive] = [];
      }
      metaDirectives[directive].push(...values);
    }
  }

  // Combine all directives for analysis output
  const allDirectives = { ...mergedEnforcedDirectives, ...mergedReportOnlyDirectives };
  analysis.directives = allDirectives;
  analysis.present = enforced.length > 0 || reportOnly.length > 0;

  // Check for duplicate enforced CSP headers
  if (enforced.length > 1) {
    analysis.issues.push(`Multiple Content-Security-Policy headers detected (${enforced.length}). Browsers combine them, which may cause unexpected restrictions.`);
  }

  // Check for HTTP header vs <meta> CSP clash
  if (enforced.length > 0 && metaCspValues.length > 0) {
    analysis.issues.push('CSP present in both HTTP header and <meta http-equiv>. HTTP header takes precedence; <meta> CSP is ignored for frame-ancestors, report-uri, and report-to.');
  }

  // No enforced CSP at all
  if (enforced.length === 0) {
    if (reportOnly.length > 0) {
      analysis.reportOnlyOnly = true;
      analysis.score = 12; // Report-Only only
      analysis.issues.push('Only Content-Security-Policy-Report-Only header present. No enforced CSP.');
    } else {
      analysis.score = 0; // Missing
      analysis.issues.push('No Content-Security-Policy header present.');
    }
    return analysis;
  }

  // We have at least one enforced CSP - analyze quality
  analysis.present = true;

  // Check for decorative CSP (unsafe-inline, unsafe-eval, or * in script-src/default-src)
  let isDecorative = false;
  for (const directive of SCRIPT_EXECUTION_DIRECTIVES) {
    const values = getEffectiveValues(mergedEnforcedDirectives, directive);
    if (hasUnsafeScriptTokens(values)) {
      isDecorative = true;
      const unsafeFound = values.filter((v) => UNSAFE_SCRIPT_TOKENS.includes(v as typeof UNSAFE_SCRIPT_TOKENS[number]));
      analysis.issues.push(
        `CSP ${directive} contains unsafe tokens: ${unsafeFound.join(', ')}. This makes the CSP "decorative" — it provides a false sense of security.`
      );
      break;
    }
  }

  // Check for missing hardening directives
  for (const directive of HARDENING_DIRECTIVES) {
    if (!hasRestrictiveDirective(mergedEnforcedDirectives, directive)) {
      analysis.issues.push(`Missing or weak hardening directive: ${directive}. Recommended: ${directive} 'none' or specific origins.`);
    }
  }

  // Check for unsafe style tokens in style-src
  const styleValues = getEffectiveValues(mergedEnforcedDirectives, 'style-src');
  if (hasUnsafeStyleTokens(styleValues)) {
    const unsafeFound = styleValues.filter((v) => UNSAFE_STYLE_TOKENS.includes(v as typeof UNSAFE_STYLE_TOKENS[number]));
    analysis.issues.push(
      `CSP style-src contains unsafe tokens: ${unsafeFound.join(', ')}. Consider removing 'unsafe-inline' from styles.`
    );
  }

  // Check for upgrade-insecure-requests
  if (!mergedEnforcedDirectives['upgrade-insecure-requests']?.length) {
    analysis.issues.push('Missing upgrade-insecure-requests directive. Recommended for HTTPS sites.');
  }

  // Assign score based on rubric
  if (isDecorative) {
    analysis.isDecorative = true;
    analysis.score = 8; // Decorative CSP
  } else {
    analysis.score = 25; // Strong enforced CSP
  }

  return analysis;
}