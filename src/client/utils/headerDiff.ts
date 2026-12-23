/**
 * HeaderVane — Header Diff / Drift Comparator (Pure Utilities)
 * 100% client-side, compares two ScanReport objects for header drift analysis.
 * Reuses existing /api/scan endpoint — no backend changes.
 */

import type { ScanReport, CspAnalysis } from '../../worker/types';

// ============================================================================
// Types
// ============================================================================

/** Classification of a header/directive change between two reports */
export type DiffClassification =
  | 'improved'      // A -> B: security posture improved (Emerald)
  | 'regressed'     // A -> B: security posture worsened (Crimson)
  | 'changed'       // A -> B: value changed but not clearly better/worse (Amber)
  | 'added'         // Header present in B, missing in A
  | 'removed'       // Header present in A, missing in B
  | 'same';         // Identical values

/** Core security headers we compare */
export const CORE_SECURITY_HEADERS = [
  'Content-Security-Policy',
  'Content-Security-Policy-Report-Only',
  'Strict-Transport-Security',
  'X-Frame-Options',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Permissions-Policy',
  'Cross-Origin-Opener-Policy',
  'Cross-Origin-Resource-Policy',
  'Cross-Origin-Embedder-Policy',
  'X-XSS-Protection',
] as const;

/** Key reconnaissance headers we compare */
export const RECON_HEADERS = [
  'Server',
  'X-Powered-By',
  'Cache-Control',
  'Access-Control-Allow-Origin',
] as const;

/** All headers we track for diffing */
export const ALL_TRACKED_HEADERS = [...CORE_SECURITY_HEADERS, ...RECON_HEADERS] as const;

/** Single header diff row */
export interface HeaderDiffRow {
  header: string;
  classification: DiffClassification;
  baselineValue: string | null;  // Target A value
  targetValue: string | null;    // Target B value
  isCoreSecurity: boolean;
  // For security headers: explains why it's improved/regressed
  reason: string;
}

/** CSP directive-level diff */
export interface CspDirectiveDiff {
  directive: string;
  classification: DiffClassification;
  baselineValues: string[];
  targetValues: string[];
  baselineMode: 'enforce' | 'report-only' | 'missing';
  targetMode: 'enforce' | 'report-only' | 'missing';
}

/** Score & grade deltas */
export interface ScoreDeltas {
  overallDelta: number;           // B - A
  criticalDelta: number;          // B.criticalScore - A.criticalScore (out of 85)
  hardeningDelta: number;         // B.hardeningScore - A.hardeningScore (out of 15)
  redirectHopDelta: number;       // B.redirects.length - A.redirects.length
  baselineHold: boolean;          // A.grade === 'HOLD'
  targetHold: boolean;            // B.grade === 'HOLD'
}

/** Complete diff result */
export interface HeaderDiffResult {
  baseline: ScanReport;           // Target A (Production)
  target: ScanReport;             // Target B (Staging)
  scoreDeltas: ScoreDeltas;
  headerDiffs: HeaderDiffRow[];
  cspDirectiveDiffs: CspDirectiveDiff[];
  generatedAt: string;
}

/** AI Prompt options for diff */
export interface DiffAiPromptOptions {
  stack?: 'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy';
  cspMode?: 'report-only' | 'enforce';
  hstsStage?: 1 | 2 | 3;
}

// ============================================================================
// Helpers
// ============================================================================

/** Extract header value from rawHeaders array */
function getHeaderValue(report: ScanReport, headerName: string): string | null {
  const found = report.rawHeaders.find(
    ([name]) => name.toLowerCase() === headerName.toLowerCase()
  );
  return found ? found[1] : null;
}

/** Normalize header value for comparison (case-insensitive for some) */
function normalizeForCompare(headerName: string, value: string): string {
  // For headers like X-Frame-Options, CSP directives, treat case-insensitively
  if (
    headerName === 'X-Frame-Options' ||
    headerName === 'X-Content-Type-Options' ||
    headerName === 'X-XSS-Protection' ||
    headerName.startsWith('Content-Security-Policy')
  ) {
    return value.trim().toLowerCase();
  }
  // Referrer-Policy, Permissions-Policy, COOP, CORP, COEP - normalize keywords
  if (
    headerName === 'Referrer-Policy' ||
    headerName === 'Permissions-Policy' ||
    headerName === 'Cross-Origin-Opener-Policy' ||
    headerName === 'Cross-Origin-Resource-Policy' ||
    headerName === 'Cross-Origin-Embedder-Policy'
  ) {
    return value.trim().toLowerCase();
  }
  // HSTS - normalize directives
  if (headerName === 'Strict-Transport-Security') {
    return value.trim().toLowerCase();
  }
  return value.trim();
}

/** Check if two header values are semantically equivalent */
function headersEqual(headerName: string, valA: string, valB: string): boolean {
  return normalizeForCompare(headerName, valA) === normalizeForCompare(headerName, valB);
}

/** Classify a security header change */
function classifySecurityHeaderChange(
  header: string,
  valA: string | null,
  valB: string | null
): { classification: DiffClassification; reason: string } {
  // Both missing
  if (valA === null && valB === null) {
    return { classification: 'same', reason: '' };
  }

  // Added
  if (valA === null && valB !== null) {
    // Check if the added header is a "good" security header
    const isGoodAddition = isPositiveSecurityHeader(header, valB);
    return {
      classification: isGoodAddition ? 'improved' : 'added',
      reason: isGoodAddition ? `Added protective header: ${valB}` : `Header added: ${valB}`,
    };
  }

  // Removed
  if (valA !== null && valB === null) {
    const wasProtective = isPositiveSecurityHeader(header, valA);
    return {
      classification: wasProtective ? 'regressed' : 'removed',
      reason: wasProtective ? `Removed protective header: ${valA}` : `Header removed: ${valA}`,
    };
  }

  // Both present - compare
  if (valA !== null && valB !== null) {
    if (headersEqual(header, valA, valB)) {
      return { classification: 'same', reason: '' };
    }

    // Specific logic per header
    return classifySecurityHeaderValueChange(header, valA!, valB!);
  }

  return { classification: 'same', reason: '' };
}

/** Check if a header+value combination is a positive security control */
function isPositiveSecurityHeader(header: string, value: string): boolean {
  const normalized = normalizeForCompare(header, value);

  switch (header) {
    case 'Content-Security-Policy':
      // CSP is positive if not decorative (has no unsafe-inline/eval/* in script-src)
      return !normalized.includes("'unsafe-inline'") &&
             !normalized.includes("'unsafe-eval'") &&
             !normalized.includes(' *');

    case 'Content-Security-Policy-Report-Only':
      // Report-Only is a step toward enforcement, but still must not be decorative
      // Check for unsafe-inline, unsafe-eval, or * in script-src
      return !normalized.includes("'unsafe-inline'") &&
             !normalized.includes("'unsafe-eval'") &&
             !normalized.includes(' *');

    case 'Strict-Transport-Security':
      // HSTS with reasonable max-age
      return normalized.includes('max-age=') && !normalized.includes('max-age=0');

    case 'X-Frame-Options':
      return normalized === 'deny' || normalized === 'sameorigin';

    case 'X-Content-Type-Options':
      return normalized === 'nosniff';

    case 'Referrer-Policy': {
      // Good policies
      const goodPolicies = [
        'strict-origin-when-cross-origin',
        'strict-origin',
        'origin-when-cross-origin',
        'origin',
        'same-origin',
        'no-referrer',
      ];
      return goodPolicies.some(p => normalized.includes(p));
    }

    case 'Permissions-Policy':
      // Any restrictive policy is better than none
      return !normalized.includes('*') && normalized.length > 0;

    case 'Cross-Origin-Opener-Policy':
      return normalized === 'same-origin' || normalized === 'same-origin-allow-popups';

    case 'Cross-Origin-Resource-Policy':
      return normalized === 'same-origin' || normalized === 'same-site';

    case 'Cross-Origin-Embedder-Policy':
      return normalized === 'require-corp';

    case 'X-XSS-Protection':
      // Deprecated - presence is not positive
      return false;

    default:
      return false;
  }
}

/** Classify value change for a specific security header */
function classifySecurityHeaderValueChange(
  header: string,
  valA: string,
  valB: string
): { classification: DiffClassification; reason: string } {
  // normA/normB computed but not used directly; kept for potential future use
  // const normA = normalizeForCompare(header, valA);
  // const normB = normalizeForCompare(header, valB);

  const wasPositive = isPositiveSecurityHeader(header, valA);
  const isPositive = isPositiveSecurityHeader(header, valB);

  // If both are positive but different, it's a change (amber)
  if (wasPositive && isPositive) {
    return { classification: 'changed', reason: `Changed from "${valA}" to "${valB}"` };
  }

  // Improved: was negative/weak, now positive/strong
  if (!wasPositive && isPositive) {
    return { classification: 'improved', reason: `Strengthened: "${valA}" → "${valB}"` };
  }

  // Regressed: was positive, now negative/weak
  if (wasPositive && !isPositive) {
    return { classification: 'regressed', reason: `Weakened: "${valA}" → "${valB}"` };
  }

  // Both negative/neutral - just changed
  return { classification: 'changed', reason: `Changed: "${valA}" → "${valB}"` };
}

/** Classify a recon header change (always "changed" or added/removed) */
function classifyReconHeaderChange(
  _header: string,
  valA: string | null,
  valB: string | null
): { classification: DiffClassification; reason: string } {
  if (valA === null && valB === null) return { classification: 'same', reason: '' };
  if (valA === null && valB !== null) return { classification: 'added', reason: `New header: ${valB}` };
  if (valA !== null && valB === null) return { classification: 'removed', reason: `Header removed: ${valA}` };
  if (valA !== valB) return { classification: 'changed', reason: `Changed: "${valA}" → "${valB}"` };
  return { classification: 'same', reason: '' };
}

/** Parse CSP directives from CspAnalysis */
function parseCspDirectives(csp: CspAnalysis, _mode: 'enforce' | 'report-only' | 'missing'): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  if (csp.present && Object.keys(csp.directives).length > 0) {
    for (const [dir, values] of Object.entries(csp.directives)) {
      directives.set(dir, values);
    }
  }
  return directives;
}

/** Get CSP mode from report */
function getCspMode(report: ScanReport): 'enforce' | 'report-only' | 'missing' {
  if (!report.csp.present) return 'missing';
  if (report.csp.reportOnlyOnly) return 'report-only';
  return 'enforce';
}

// ============================================================================
// Public API
// ============================================================================

/** Compute score and grade deltas between two reports */
export function computeScoreDeltas(baseline: ScanReport, target: ScanReport): ScoreDeltas {
  return {
    overallDelta: target.score - baseline.score,
    criticalDelta: target.criticalScore - baseline.criticalScore,
    hardeningDelta: target.hardeningScore - baseline.hardeningScore,
    redirectHopDelta: (target.redirects.length - 1) - (baseline.redirects.length - 1),
    baselineHold: baseline.grade === 'HOLD',
    targetHold: target.grade === 'HOLD',
  };
}

/** Compare all tracked headers between two reports */
export function diffHeaders(baseline: ScanReport, target: ScanReport): HeaderDiffRow[] {
  const rows: HeaderDiffRow[] = [];

  // Core security headers
  for (const header of CORE_SECURITY_HEADERS) {
    const valA = getHeaderValue(baseline, header);
    const valB = getHeaderValue(target, header);
    const { classification, reason } = classifySecurityHeaderChange(header, valA, valB);
    rows.push({
      header,
      classification,
      baselineValue: valA,
      targetValue: valB,
      isCoreSecurity: true,
      reason,
    });
  }

  // Recon headers
  for (const header of RECON_HEADERS) {
    const valA = getHeaderValue(baseline, header);
    const valB = getHeaderValue(target, header);
    const { classification, reason } = classifyReconHeaderChange(header, valA, valB);
    rows.push({
      header,
      classification,
      baselineValue: valA,
      targetValue: valB,
      isCoreSecurity: false,
      reason,
    });
  }

  return rows;
}

/** Compare CSP directives between two reports */
export function diffCspDirectives(baseline: ScanReport, target: ScanReport): CspDirectiveDiff[] {
  const baselineDirectives = parseCspDirectives(baseline.csp, getCspMode(baseline));
  const targetDirectives = parseCspDirectives(target.csp, getCspMode(target));
  const baselineMode = getCspMode(baseline);
  const targetMode = getCspMode(target);

  const allDirectives = new Set([...baselineDirectives.keys(), ...targetDirectives.keys()]);
  const diffs: CspDirectiveDiff[] = [];

  for (const directive of Array.from(allDirectives).sort()) {
    const baselineValues = baselineDirectives.get(directive) ?? [];
    const targetValues = targetDirectives.get(directive) ?? [];

    let classification: DiffClassification;

    if (baselineValues.length === 0 && targetValues.length === 0) {
      classification = 'same';
    } else if (baselineValues.length === 0) {
      classification = 'added';
    } else if (targetValues.length === 0) {
      classification = 'removed';
    } else {
      // Compare sorted arrays
      const sortedA = [...baselineValues].sort().join('|');
      const sortedB = [...targetValues].sort().join('|');
      if (sortedA === sortedB) {
        classification = 'same';
      } else {
        // Check if change is improvement/regression for security-critical directives
        const isSecurityCritical = ['script-src', 'style-src', 'frame-ancestors', 'object-src', 'base-uri'].includes(directive);
        if (isSecurityCritical) {
          const aHasUnsafe = baselineValues.some(v => v.includes("'unsafe-inline'") || v.includes("'unsafe-eval'") || v === '*');
          const bHasUnsafe = targetValues.some(v => v.includes("'unsafe-inline'") || v.includes("'unsafe-eval'") || v === '*');
          if (aHasUnsafe && !bHasUnsafe) classification = 'improved';
          else if (!aHasUnsafe && bHasUnsafe) classification = 'regressed';
          else classification = 'changed';
        } else {
          classification = 'changed';
        }
      }
    }

    diffs.push({
      directive,
      classification,
      baselineValues,
      targetValues,
      baselineMode,
      targetMode,
    });
  }

  return diffs;
}

/** Main entry point: compute full diff between two ScanReports */
export function computeHeaderDiff(baseline: ScanReport, target: ScanReport): HeaderDiffResult {
  return {
    baseline,
    target,
    scoreDeltas: computeScoreDeltas(baseline, target),
    headerDiffs: diffHeaders(baseline, target),
    cspDirectiveDiffs: diffCspDirectives(baseline, target),
    generatedAt: new Date().toISOString(),
  };
}

/** Filter diff rows by classification */
export function filterDiffs(
  diffs: HeaderDiffRow[],
  filter: 'all' | 'drift' | 'regressions' | 'improvements' | 'matching'
): HeaderDiffRow[] {
  switch (filter) {
    case 'drift':
      return diffs.filter(d => d.classification !== 'same');
    case 'regressions':
      return diffs.filter(d => d.classification === 'regressed' || d.classification === 'removed');
    case 'improvements':
      return diffs.filter(d => d.classification === 'improved' || d.classification === 'added');
    case 'matching':
      return diffs.filter(d => d.classification === 'same');
    default:
      return diffs;
  }
}

/** Get CSS class for classification badge */
export function getClassificationClass(classification: DiffClassification): string {
  switch (classification) {
    case 'improved': return 'badge-pass';
    case 'regressed': return 'badge-critical';
    case 'changed': return 'badge-warn';
    case 'added': return 'badge-pass';
    case 'removed': return 'badge-critical';
    case 'same': return 'badge-neutral';
  }
}

/** Get human label for classification */
export function getClassificationLabel(classification: DiffClassification): string {
  switch (classification) {
    case 'improved': return 'Improved';
    case 'regressed': return 'Regressed';
    case 'changed': return 'Changed';
    case 'added': return 'Added';
    case 'removed': return 'Removed';
    case 'same': return 'Matching';
  }
}

/** Build AI prompt for fixing header drift */
export function buildDiffAiPrompt(diff: HeaderDiffResult, options: DiffAiPromptOptions = {}): string {
  const { stack = 'cloudflare', cspMode = 'report-only', hstsStage = 1 } = options;
  const { baseline, target, scoreDeltas, headerDiffs, cspDirectiveDiffs } = diff;

  const STACK_DISPLAY: Record<string, string> = {
    cloudflare: 'Cloudflare (_headers)',
    nextjs: 'Next.js (next.config.ts)',
    vercel: 'Vercel (vercel.json)',
    nginx: 'Nginx (nginx.conf)',
    apache: 'Apache (.htaccess)',
    caddy: 'Caddy (Caddyfile)',
  };

  const HSTS_STAGE_LABELS: Record<number, string> = {
    1: 'Stage 1 — 300s (5 min, Safe Test)',
    2: 'Stage 2 — 604800s (7 days, Staging/Canary)',
    3: 'Stage 3 — 31536000s (1 year + includeSubDomains + preload, Production)',
  };

  const regressions = headerDiffs.filter(d => d.classification === 'regressed' || d.classification === 'removed');
  const improvements = headerDiffs.filter(d => d.classification === 'improved' || d.classification === 'added');
  const cspDrift = cspDirectiveDiffs.filter(d => d.classification !== 'same');

  const lines = [
    '# HeaderVane — Header Drift Fix Prompt',
    '',
    `**Baseline (Target A - Production):** ${baseline.scannedUrl}`,
    `  Final URL: ${baseline.finalUrl}`,
    `  Grade: ${baseline.grade} (${baseline.score}/100, Critical: ${baseline.criticalScore}/85, Hardening: ${baseline.hardeningScore}/15)`,
    `  WAF Hold: ${baseline.grade === 'HOLD' ? 'YES — ' + (baseline.waf.provider ?? 'Unknown') : 'No'}`,
    '',
    `**Target (Target B - Staging):** ${target.scannedUrl}`,
    `  Final URL: ${target.finalUrl}`,
    `  Grade: ${target.grade} (${target.score}/100, Critical: ${target.criticalScore}/85, Hardening: ${target.hardeningScore}/15)`,
    `  WAF Hold: ${target.grade === 'HOLD' ? 'YES — ' + (target.waf.provider ?? 'Unknown') : 'No'}`,
    '',
    '## Score Deltas (B - A)',
    `  Overall: ${scoreDeltas.overallDelta >= 0 ? '+' : ''}${scoreDeltas.overallDelta}`,
    `  Critical Security: ${scoreDeltas.criticalDelta >= 0 ? '+' : ''}${scoreDeltas.criticalDelta} / 85`,
    `  Hardening Bonus: ${scoreDeltas.hardeningDelta >= 0 ? '+' : ''}${scoreDeltas.hardeningDelta} / 15`,
    `  Redirect Hops: ${scoreDeltas.redirectHopDelta >= 0 ? '+' : ''}${scoreDeltas.redirectHopDelta}`,
    '',
    '---',
    '',
    '## 🔴 Regressions / Removals (Fix These First)',
    regressions.length > 0
      ? regressions.map(r => `- **${r.header}**: ${r.reason ?? `Baseline: ${r.baselineValue} → Target: ${r.targetValue}`}`).join('\n')
      : 'None detected.',
    '',
    '## 🟢 Improvements / Additions (Target B is Better Here)',
    improvements.length > 0
      ? improvements.map(r => `- **${r.header}**: ${r.reason ?? `Baseline: ${r.baselineValue} → Target: ${r.targetValue}`}`).join('\n')
      : 'None detected.',
    '',
    '## 📋 CSP Directive Drift',
    cspDrift.length > 0
      ? cspDrift.map(d => `- **${d.directive}**: ${d.classification} (A: ${d.baselineValues.join(' ') || '—'} → B: ${d.targetValues.join(' ') || '—'}) [A mode: ${d.baselineMode}, B mode: ${d.targetMode}]`).join('\n')
      : 'No CSP directive drift detected.',
    '',
    '---',
    '',
    '## 🎯 Selected Stack & Safe Rollout Constraints',
    `**Stack:** ${STACK_DISPLAY[stack]}`,
    `**CSP Mode:** ${cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce (Production)'}`,
    `**HSTS Rollout:** ${HSTS_STAGE_LABELS[hstsStage]}`,
    '',
    '---',
    '',
    '## ✅ Verification Checklist for the Coding Agent',
    'Fix the regressions above so Target B (Staging) matches or exceeds Target A (Production) security posture:',
    '',
    '1. **Compare each regressed header** — Apply the missing/weaker headers from Target A to Target B.',
    '2. **CSP directive drift** — Ensure Target B\'s CSP is at least as restrictive as Target A\'s.',
    '3. **HSTS staging** — Respect the selected HSTS stage; do not jump to preload without confirming all subdomains.',
    '4. **No duplicate headers** — Ensure only one source sets each security header.',
    '5. **Remove deprecated headers** — Delete `X-XSS-Protection: 1; mode=block` if present.',
    '6. **Test on staging first** — Deploy to staging and run HeaderVane scan before promoting to production.',
    '7. **Verify no WAF interference** — Both targets should be scanned without WAF challenges (Grade HOLD).',
    '8. **Document the drift fix** — Note the date, which headers were aligned, and any CSP violations discovered.',
    '',
    '---',
    '',
    '*Generated by HeaderVane — Privacy-first HTTP Security Header Debugger*',
    `*Baseline: ${baseline.scannedUrl} | Target: ${target.scannedUrl}*`,
  ];

  return lines.join('\n');
}

/** Build downloadable Markdown report for header drift */
export function buildDiffMarkdown(diff: HeaderDiffResult): string {
  const { baseline, target, scoreDeltas, headerDiffs, cspDirectiveDiffs, generatedAt } = diff;

  const hostA = new URL(baseline.finalUrl).hostname;
  const hostB = new URL(target.finalUrl).hostname;

  const regressions = headerDiffs.filter(d => d.classification === 'regressed' || d.classification === 'removed');
  const improvements = headerDiffs.filter(d => d.classification === 'improved' || d.classification === 'added');
  const changes = headerDiffs.filter(d => d.classification === 'changed');
  const matching = headerDiffs.filter(d => d.classification === 'same');

  const cspDrift = cspDirectiveDiffs.filter(d => d.classification !== 'same');

  const lines = [
    `# HeaderVane Header Drift Report — ${hostA} vs ${hostB}`,
    '',
    `**Generated:** ${new Date(generatedAt).toLocaleString()}`,
    `**Baseline (Target A - Production):** ${baseline.scannedUrl}`,
    `  - Final URL: ${baseline.finalUrl}`,
    `  - Grade: ${baseline.grade === 'HOLD' ? 'HOLD (WAF Challenge)' : baseline.grade} (${baseline.score}/100)`,
    `  - Critical: ${baseline.criticalScore}/85 | Hardening: ${baseline.hardeningScore}/15 | Penalties: -${baseline.penalties}`,
    `  - WAF: ${baseline.waf.detected ? `Detected (${baseline.waf.provider ?? 'Unknown'}, HTTP ${baseline.waf.status ?? '—'})` : 'Not detected'}`,
    '',
    `**Target (Target B - Staging):** ${target.scannedUrl}`,
    `  - Final URL: ${target.finalUrl}`,
    `  - Grade: ${target.grade === 'HOLD' ? 'HOLD (WAF Challenge)' : target.grade} (${target.score}/100)`,
    `  - Critical: ${target.criticalScore}/85 | Hardening: ${target.hardeningScore}/15 | Penalties: -${target.penalties}`,
    `  - WAF: ${target.waf.detected ? `Detected (${target.waf.provider ?? 'Unknown'}, HTTP ${target.waf.status ?? '—'})` : 'Not detected'}`,
    '',
    '---',
    '',
    '## Executive Summary',
    '',
    `**Overall Score Delta:** ${scoreDeltas.overallDelta >= 0 ? '+' : ''}${scoreDeltas.overallDelta} (Target B ${scoreDeltas.overallDelta >= 0 ? 'matches or exceeds' : 'falls below'} Target A)`,
    `**Critical Security Delta:** ${scoreDeltas.criticalDelta >= 0 ? '+' : ''}${scoreDeltas.criticalDelta} / 85`,
    `**Hardening Bonus Delta:** ${scoreDeltas.hardeningDelta >= 0 ? '+' : ''}${scoreDeltas.hardeningDelta} / 15`,
    `**Redirect Hop Delta:** ${scoreDeltas.redirectHopDelta >= 0 ? '+' : ''}${scoreDeltas.redirectHopDelta}`,
    '',
    baseline.grade === 'HOLD' ? '⚠️ **Baseline (Target A) grade is HOLD due to WAF challenge — scores reflect the WAF, not the origin.**' : '',
    target.grade === 'HOLD' ? '⚠️ **Target (Target B) grade is HOLD due to WAF challenge — scores reflect the WAF, not the origin.**' : '',
    '',
    '---',
    '',
    '## Header Drift Breakdown',
    '',
    '### 🔴 Regressions / Removals (Target B Weaker)',
    '',
    regressions.length > 0
      ? [
          '| Header | Baseline (A) | Target (B) | Impact |',
          '|--------|--------------|------------|--------|',
          ...regressions.map(r => {
            const impact = r.classification === 'regressed' ? 'Security Weakened' : 'Header Removed';
            return `| ${r.header} | \`${r.baselineValue ?? '—'}\` | \`${r.targetValue ?? '—'}\` | ${impact} |`;
          }),
        ].join('\n')
      : 'None detected. Target B has no security regressions versus Target A.',
    '',
    '### 🟢 Improvements / Additions (Target B Stronger)',
    '',
    improvements.length > 0
      ? [
          '| Header | Baseline (A) | Target (B) | Impact |',
          '|--------|--------------|------------|--------|',
          ...improvements.map(r => {
            const impact = r.classification === 'improved' ? 'Security Strengthened' : 'Header Added';
            return `| ${r.header} | \`${r.baselineValue ?? '—'}\` | \`${r.targetValue ?? '—'}\` | ${impact} |`;
          }),
        ].join('\n')
      : 'None detected.',
    '',
    '### 🟡 Changed (Value Differs, Unclear Impact)',
    '',
    changes.length > 0
      ? [
          '| Header | Baseline (A) | Target (B) |',
          '|--------|--------------|------------|',
          ...changes.map(r => `| ${r.header} | \`${r.baselineValue}\` | \`${r.targetValue}\` |`),
        ].join('\n')
      : 'None detected.',
    '',
    '### ✅ Matching (Identical Values)',
    '',
    matching.length > 0
      ? [
          '| Header | Value |',
          '|--------|-------|',
          ...matching.map(r => `| ${r.header} | \`${r.baselineValue}\` |`),
        ].join('\n')
      : 'None.',
    '',
    '---',
    '',
    '## CSP Directive Drift',
    '',
    `**Baseline CSP Mode:** ${cspDirectiveDiffs[0]?.baselineMode ?? 'missing'} | **Target CSP Mode:** ${cspDirectiveDiffs[0]?.targetMode ?? 'missing'}`,
    '',
    cspDrift.length > 0
      ? [
          '| Directive | Baseline (A) | Target (B) | Classification |',
          '|-----------|--------------|------------|----------------|',
          ...cspDrift.map(d => {
            const aVals = d.baselineValues.join(' ') || '—';
            const bVals = d.targetValues.join(' ') || '—';
            return `| ${d.directive} | \`${aVals}\` | \`${bVals}\` | ${d.classification} |`;
          }),
        ].join('\n')
      : 'No CSP directive drift detected.',
    '',
    '---',
    '',
    '## Recommendations',
    '',
    '1. **Prioritize fixing regressions** — Each regressed/removed header in Target B represents a security gap versus production.',
    '2. **Align CSP directives** — Ensure staging CSP is at least as restrictive as production.',
    '3. **Verify WAF status** — If either target shows HOLD, resolve WAF configuration before comparing application headers.',
    '4. **Test before promoting** — After fixing drift on staging, run a fresh HeaderVane scan before deploying to production.',
    '5. **Use the AI Prompt** — Click "Copy Diff for AI" to get a structured fix prompt for your stack.',
    '',
    '---',
    '',
    '*Generated by HeaderVane — Privacy-first HTTP Security Header Debugger*',
    `*Responsible use: Only scan domains you own or have written permission to test.*`,
  ];

  return lines.filter(l => l !== '').join('\n');
}

/** Generate filename for diff export */
export function generateDiffFilename(diff: HeaderDiffResult, extension: 'md' = 'md'): string {
  const hostA = new URL(diff.baseline.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const hostB = new URL(diff.target.finalUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const dateStr = new Date(diff.generatedAt).toISOString().split('T')[0];
  return `headervane-diff-${hostA}-vs-${hostB}-${dateStr}.${extension}`;
}