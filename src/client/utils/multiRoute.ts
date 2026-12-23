/**
 * HeaderVane — Multi-Route Scanner Pure Utilities
 * 100% client-side, reuses existing /api/scan endpoint.
 * No backend changes required.
 */

import type { ScanReport } from '../../worker/types';

// ============================================================================
// Types
// ============================================================================

/** Individual route scan result (success or error) */
export type RouteScanOutcome =
  | { ok: true; path: string; report: ScanReport }
  | { ok: false; path: string; error: { code: string; message: string; retryAfterSeconds?: number } };

/** Core security headers for consistency matrix */
export const CORE_SECURITY_HEADERS_MULTI = [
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
] as const;

/** Header consistency status across routes */
export type HeaderConsistencyStatus = 'consistent' | 'drifting' | 'partial' | 'missing';

/** Single header consistency row */
export interface HeaderConsistencyRow {
  header: string;
  status: HeaderConsistencyStatus;
  /** Map of path -> header value (null if missing) */
  valuesByPath: Map<string, string | null>;
  /** Paths where header is present and "positive" */
  passingPaths: string[];
  /** Paths where header is missing or weak */
  failingPaths: string[];
}

/** Route drift alert */
export interface RouteDriftAlert {
  header: string;
  /** Path where header is present/strong */
  strongPath: string;
  /** Paths where header is missing/weak */
  weakPaths: string[];
  severity: 'critical' | 'warn';
  message: string;
}

/** Per-route summary for the matrix table */
export interface RouteSummary {
  path: string;
  grade: ScanReport['grade'];
  score: number;
  criticalScore: number;
  hardeningScore: number;
  durationMs: number;
  status: 'pending' | 'scanning' | 'complete' | 'error';
  error?: { code: string; message: string; retryAfterSeconds?: number };
  /** Pass/Warn/Fail per core header */
  headerStatus: Map<string, 'pass' | 'warn' | 'fail' | 'missing'>;
}

/** Complete multi-route analysis summary */
export interface MultiRouteSummary {
  baseUrl: string;
  routes: RouteSummary[];
  /** Only successful scans */
  successfulReports: Array<{ path: string; report: ScanReport }>;
  /** Errors */
  failedRoutes: Array<{ path: string; error: { code: string; message: string; retryAfterSeconds?: number } }>;
  averageScore: number;
  worstRoute: RouteSummary | null;
  bestRoute: RouteSummary | null;
  holdCount: number;
  failedCount: number;
  headerConsistency: HeaderConsistencyRow[];
  driftAlerts: RouteDriftAlert[];
  scannedAt: string;
}

// ============================================================================
// Path Normalization & Validation
// ============================================================================

/** Normalize and validate a relative route path */
export function normalizeRoutePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) return '';
  // Auto-prepend / if missing
  if (!trimmed.startsWith('/')) return `/${trimmed}`;
  return trimmed;
}

/** Validate route paths: reject full URLs, external origins, enforce max 5 */
export function validateRoutePaths(
  baseUrl: string,
  rawPaths: string[]
): { valid: string[]; errors: string[] } {
  const valid: string[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  try {
    new URL(baseUrl); // Validate base URL format

    for (const raw of rawPaths) {
      const trimmed = raw.trim();
      if (trimmed.length === 0) continue;

      // Reject protocol-relative URLs (//example.com) in path inputs
      if (trimmed.startsWith('//')) {
        errors.push(`"${raw}" appears to be a protocol-relative URL — enter only a relative path (e.g., /login)`);
        continue;
      }

      // Reject full URLs / external origins in path inputs (check BEFORE normalization)
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        errors.push(`"${raw}" appears to be a full URL — enter only a relative path (e.g., /login)`);
        continue;
      }

      const normalized = normalizeRoutePath(trimmed);
      if (normalized.length === 0) continue;

      // Deduplicate
      if (seen.has(normalized)) continue;
      seen.add(normalized);

      valid.push(normalized);
    }

    // Enforce max 5 routes
    if (valid.length > 5) {
      errors.push(`Maximum 5 routes allowed (got ${valid.length}). Remove some paths.`);
      return { valid: valid.slice(0, 5), errors };
    }

    // Enforce minimum 2 routes
    if (valid.length < 2) {
      errors.push('At least 2 routes are required for multi-route scan.');
    }
  } catch {
    errors.push('Invalid base URL — cannot validate routes.');
  }

  return { valid, errors };
}

/** Quick-add route chips */
export const QUICK_ADD_ROUTES = ['/dashboard', '/admin', '/pricing', '/docs'] as const;

/** Default pre-filled routes */
export const DEFAULT_ROUTES = ['/', '/login', '/api/health'] as const;

// ============================================================================
// Header Analysis Helpers
// ============================================================================

/** Extract header value from rawHeaders array */
function getHeaderValue(report: ScanReport, headerName: string): string | null {
  const found = report.rawHeaders.find(
    ([name]) => name.toLowerCase() === headerName.toLowerCase()
  );
  return found ? found[1] : null;
}

/** Normalize header value for comparison */
function normalizeHeaderValue(headerName: string, value: string): string {
  if (
    headerName === 'X-Frame-Options' ||
    headerName === 'X-Content-Type-Options' ||
    headerName === 'X-XSS-Protection' ||
    headerName.startsWith('Content-Security-Policy')
  ) {
    return value.trim().toLowerCase();
  }
  if (
    headerName === 'Referrer-Policy' ||
    headerName === 'Permissions-Policy' ||
    headerName === 'Cross-Origin-Opener-Policy' ||
    headerName === 'Cross-Origin-Resource-Policy' ||
    headerName === 'Cross-Origin-Embedder-Policy'
  ) {
    return value.trim().toLowerCase();
  }
  if (headerName === 'Strict-Transport-Security') {
    return value.trim().toLowerCase();
  }
  return value.trim();
}

/** Check if a header+value is a positive security control */
function isPositiveSecurityHeader(header: string, value: string): boolean {
  const normalized = normalizeHeaderValue(header, value);

  switch (header) {
    case 'Content-Security-Policy':
      return !normalized.includes("'unsafe-inline'") &&
             !normalized.includes("'unsafe-eval'") &&
             !normalized.includes(' *');

    case 'Content-Security-Policy-Report-Only':
      return true;

    case 'Strict-Transport-Security':
      return normalized.includes('max-age=') && !normalized.includes('max-age=0');

    case 'X-Frame-Options':
      return normalized === 'deny' || normalized === 'sameorigin';

    case 'X-Content-Type-Options':
      return normalized === 'nosniff';

    case 'Referrer-Policy': {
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
      return !normalized.includes('*') && normalized.length > 0;

    case 'Cross-Origin-Opener-Policy':
      return normalized === 'same-origin' || normalized === 'same-origin-allow-popups';

    case 'Cross-Origin-Resource-Policy':
      return normalized === 'same-origin' || normalized === 'same-site';

    case 'Cross-Origin-Embedder-Policy':
      return normalized === 'require-corp';

    case 'X-XSS-Protection':
      return false;

    default:
      return false;
  }
}

/** Determine pass/warn/fail for a single header on a single route */
function getHeaderStatus(report: ScanReport, header: string): 'pass' | 'warn' | 'fail' | 'missing' {
  const value = getHeaderValue(report, header);
  if (value === null) return 'missing';

  // Special handling for CSP
  if (header === 'Content-Security-Policy' || header === 'Content-Security-Policy-Report-Only') {
    const normalized = normalizeHeaderValue(header, value);
    if (normalized.includes("'unsafe-inline'") || normalized.includes("'unsafe-eval'") || normalized.includes(' *')) {
      return 'fail';
    }
    if (!report.csp.present) return 'missing';
    if (report.csp.isDecorative) return 'fail';
    if (report.csp.reportOnlyOnly) return 'warn'; // Report-Only is a step toward enforce
    return 'pass';
  }

  // HSTS
  if (header === 'Strict-Transport-Security') {
    const normalized = normalizeHeaderValue(header, value);
    if (!normalized.includes('max-age=')) return 'fail';
    const maxAgeMatch = normalized.match(/max-age=(\d+)/);
    if (maxAgeMatch && maxAgeMatch[1]) {
      const maxAge = parseInt(maxAgeMatch[1], 10);
      if (maxAge >= 15552000) return 'pass'; // 180 days
      if (maxAge >= 300) return 'warn'; // At least 5 min
    }
    return 'fail';
  }

  // X-Frame-Options
  if (header === 'X-Frame-Options') {
    const normalized = normalizeHeaderValue(header, value);
    return (normalized === 'deny' || normalized === 'sameorigin') ? 'pass' : 'fail';
  }

  // X-Content-Type-Options
  if (header === 'X-Content-Type-Options') {
    return normalizeHeaderValue(header, value) === 'nosniff' ? 'pass' : 'fail';
  }

  // Referrer-Policy
  if (header === 'Referrer-Policy') {
    const normalized = normalizeHeaderValue(header, value);
    const goodPolicies = [
      'strict-origin-when-cross-origin',
      'strict-origin',
      'origin-when-cross-origin',
      'origin',
      'same-origin',
      'no-referrer',
    ];
    return goodPolicies.some(p => normalized.includes(p)) ? 'pass' : 'warn';
  }

  // Permissions-Policy
  if (header === 'Permissions-Policy') {
    const normalized = normalizeHeaderValue(header, value);
    return (!normalized.includes('*') && normalized.length > 0) ? 'pass' : 'warn';
  }

  // COOP/CORP/COEP
  if (header === 'Cross-Origin-Opener-Policy') {
    const normalized = normalizeHeaderValue(header, value);
    return (normalized === 'same-origin' || normalized === 'same-origin-allow-popups') ? 'pass' : 'warn';
  }
  if (header === 'Cross-Origin-Resource-Policy') {
    const normalized = normalizeHeaderValue(header, value);
    return (normalized === 'same-origin' || normalized === 'same-site') ? 'pass' : 'warn';
  }
  if (header === 'Cross-Origin-Embedder-Policy') {
    return normalizeHeaderValue(header, value) === 'require-corp' ? 'pass' : 'warn';
  }

  return 'pass';
}

// ============================================================================
// Route Drift & Summary Engine
// ============================================================================

/** Build header consistency matrix across all successful routes */
export function buildHeaderConsistencyMatrix(
  successfulReports: Array<{ path: string; report: ScanReport }>
): HeaderConsistencyRow[] {
  if (successfulReports.length === 0) return [];

  const rows: HeaderConsistencyRow[] = [];

  for (const header of CORE_SECURITY_HEADERS_MULTI) {
    const valuesByPath = new Map<string, string | null>();
    const passingPaths: string[] = [];
    const failingPaths: string[] = [];

    for (const { path, report } of successfulReports) {
      const value = getHeaderValue(report, header);
      valuesByPath.set(path, value);

      if (value !== null && isPositiveSecurityHeader(header, value)) {
        passingPaths.push(path);
      } else {
        failingPaths.push(path);
      }
    }

    // Determine status
    let status: HeaderConsistencyStatus;
    if (passingPaths.length === successfulReports.length) {
      status = 'consistent';
    } else if (passingPaths.length === 0) {
      status = 'missing';
    } else if (failingPaths.length === successfulReports.length) {
      status = 'drifting'; // All have it but all weak
    } else {
      status = 'partial'; // Mixed
    }

    rows.push({
      header,
      status,
      valuesByPath,
      passingPaths,
      failingPaths,
    });
  }

  return rows;
}

/** Detect route drift alerts */
export function detectRouteDriftAlerts(
  successfulReports: Array<{ path: string; report: ScanReport }>
): RouteDriftAlert[] {
  const alerts: RouteDriftAlert[] = [];

  for (const header of CORE_SECURITY_HEADERS_MULTI) {
    const pathsWithValue: Array<{ path: string; value: string; isPositive: boolean }> = [];

    for (const { path, report } of successfulReports) {
      const value = getHeaderValue(report, header);
      if (value !== null) {
        pathsWithValue.push({
          path,
          value,
          isPositive: isPositiveSecurityHeader(header, value),
        });
      }
    }

    // Find paths where header is strong
    const strongPaths = pathsWithValue.filter(p => p.isPositive).map(p => p.path);
    const weakPaths = pathsWithValue.filter(p => !p.isPositive).map(p => p.path);

    // Also check paths where header is completely missing
    const allPaths = successfulReports.map(r => r.path);
    const missingPaths = allPaths.filter(p => !pathsWithValue.some(v => v.path === p));

    if (strongPaths.length > 0 && (weakPaths.length > 0 || missingPaths.length > 0)) {
      const allWeak = [...weakPaths, ...missingPaths];
      const severity = header === 'Content-Security-Policy' || header === 'Strict-Transport-Security' || header === 'X-Frame-Options' ? 'critical' : 'warn';

      let message = '';
      if (weakPaths.length > 0 && missingPaths.length > 0) {
        message = `${header} is strong on ${strongPaths.join(', ')} but weak on ${weakPaths.join(', ')} and missing on ${missingPaths.join(', ')}`;
      } else if (weakPaths.length > 0) {
        message = `${header} is strong on ${strongPaths.join(', ')} but weak on ${weakPaths.join(', ')}`;
      } else {
        message = `${header} is strong on ${strongPaths.join(', ')} but missing on ${missingPaths.join(', ')}`;
      }

      alerts.push({
        header,
        strongPath: strongPaths.join(', '),
        weakPaths: allWeak,
        severity,
        message,
      });
    }
  }

  return alerts;
}

/** Analyze multi-route scan outcomes into a complete summary */
export function analyzeMultiRoute(
  baseUrl: string,
  outcomes: RouteScanOutcome[]
): MultiRouteSummary {
  const successfulReports = outcomes
    .filter((o): o is { ok: true; path: string; report: ScanReport } => o.ok)
    .map(o => ({ path: o.path, report: o.report }));

  const failedRoutes = outcomes
    .filter((o): o is { ok: false; path: string; error: { code: string; message: string; retryAfterSeconds?: number } } => !o.ok)
    .map(o => ({ path: o.path, error: o.error }));

  // Build route summaries
  const routes: RouteSummary[] = outcomes.map(o => {
    if (o.ok) {
      const { report } = o;
      const headerStatus = new Map<string, 'pass' | 'warn' | 'fail' | 'missing'>();
      for (const header of CORE_SECURITY_HEADERS_MULTI) {
        headerStatus.set(header, getHeaderStatus(report, header));
      }
      return {
        path: o.path,
        grade: report.grade,
        score: report.score,
        criticalScore: report.criticalScore,
        hardeningScore: report.hardeningScore,
        durationMs: report.durationMs,
        status: 'complete' as const,
        headerStatus,
      };
    } else {
      return {
        path: o.path,
        grade: 'F' as const,
        score: 0,
        criticalScore: 0,
        hardeningScore: 0,
        durationMs: 0,
        status: 'error' as const,
        error: o.error,
        headerStatus: new Map(),
      };
    }
  });

  // Compute stats
  const scores = successfulReports.map(r => r.report.score);
  const averageScore = scores.length > 0
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : 0;

  const worstRoute = routes
    .filter(r => r.status === 'complete')
    .sort((a, b) => a.score - b.score)[0] ?? null;

  const bestRoute = routes
    .filter(r => r.status === 'complete')
    .sort((a, b) => b.score - a.score)[0] ?? null;

  const holdCount = successfulReports.filter(r => r.report.grade === 'HOLD').length;
  const failedCount = failedRoutes.length;

  const headerConsistency = buildHeaderConsistencyMatrix(successfulReports);
  const driftAlerts = detectRouteDriftAlerts(successfulReports);

  return {
    baseUrl,
    routes,
    successfulReports,
    failedRoutes,
    averageScore,
    worstRoute,
    bestRoute,
    holdCount,
    failedCount,
    headerConsistency,
    driftAlerts,
    scannedAt: new Date().toISOString(),
  };
}

// ============================================================================
// Exporters
// ============================================================================

/** Build structured AI prompt for multi-route drift */
export function buildMultiRouteAiPrompt(summary: MultiRouteSummary): string {
  const { baseUrl, routes, successfulReports, failedRoutes, averageScore, holdCount, failedCount, headerConsistency, driftAlerts, scannedAt } = summary;

  const dateStr = new Date(scannedAt).toLocaleString();

  const lines = [
    '# HeaderVane — Multi-Route Header Drift Fix Prompt',
    '',
    `**Base Domain:** ${baseUrl}`,
    `**Routes Scanned:** ${routes.map(r => r.path).join(', ')}`,
    `**Scan Date:** ${dateStr}`,
    `**Average Score:** ${averageScore}/100`,
    `**Routes Completed:** ${successfulReports.length}/${routes.length}`,
    `**WAF Holds:** ${holdCount}`,
    `**Failed Routes:** ${failedCount}`,
    '',
    '---',
    '',
    '## Route Score Summary',
    '',
    routes
      .filter(r => r.status === 'complete')
      .map(r => `- **${r.path}**: ${r.grade} (${r.score}/100, Critical: ${r.criticalScore}/85, Hardening: ${r.hardeningScore}/15, ${r.durationMs}ms)${r.grade === 'HOLD' ? ' ⚠️ HOLD (WAF)' : ''}`)
      .join('\n'),
    '',
    failedRoutes.length > 0
      ? [
          '',
          '## Failed Routes',
          '',
          failedRoutes.map(r => `- **${r.path}**: ${r.error.code} — ${r.error.message}${r.error.retryAfterSeconds ? ` (retry after ${r.error.retryAfterSeconds}s)` : ''}`).join('\n'),
        ].join('\n')
      : '',
    '',
    '---',
    '',
    '## Header Consistency Matrix',
    '',
    headerConsistency.map(row => {
      const statusIcon = row.status === 'consistent' ? '✅' : row.status === 'partial' ? '⚠️' : row.status === 'drifting' ? '🟡' : '❌';
      const paths = Array.from(row.valuesByPath.entries())
        .map(([path, value]) => `${path}: ${value ?? 'MISSING'}`)
        .join('; ');
      return `- ${statusIcon} **${row.header}** (${row.status}): ${paths}`;
    }).join('\n'),
    '',
    '---',
    '',
    '## 🔴 Route Drift Alerts (Action Required)',
    '',
    driftAlerts.length > 0
      ? driftAlerts.map(alert => {
          const icon = alert.severity === 'critical' ? '🔴' : '🟡';
          return `- ${icon} **${alert.header}**: ${alert.message}`;
        }).join('\n')
      : 'No drift detected — all routes have consistent security headers.',
    '',
    '---',
    '',
    '## 🎯 Recommended Fix Strategy',
    '',
    '1. **Identify the "golden route"** — Typically `/` or the route with the highest score. Use its headers as the baseline.',
    '',
    '2. **Unify edge/server rules** — Ensure your CDN, web server, or framework applies the same security headers to ALL routes. Common causes of drift:',
    '   - Middleware only running on certain paths',
    '   - API routes handled by different framework (e.g., Next.js API vs App Router)',
    '   - Static file serving bypassing security header middleware',
    '   - Auth routes (/login, /admin) having different CSP requirements',
    '',
    '3. **Fix CSP per-route if needed** — If `/login` needs `unsafe-inline` for auth scripts but `/` doesn\'t, use route-specific CSP nonces/hashes instead of weakening the global policy.',
    '',
    '4. **Apply HSTS globally** — HSTS should be set at the domain level, not per-route.',
    '',
    '5. **Test after changes** — Re-run multi-route scan to verify all routes now match.',
    '',
    '---',
    '',
    '*Generated by HeaderVane Multi-Route Scanner — Privacy-first HTTP Security Header Debugger*',
    `*Base: ${baseUrl} | Scanned: ${dateStr}*`,
  ];

  return lines.filter(l => l !== '').join('\n');
}

/** Build downloadable Markdown report for multi-route scan */
export function buildMultiRouteMarkdown(summary: MultiRouteSummary): string {
  const { baseUrl, routes, successfulReports, failedRoutes, averageScore, worstRoute, bestRoute, holdCount, failedCount, headerConsistency, driftAlerts, scannedAt } = summary;

  const host = new URL(baseUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const dateStr = new Date(scannedAt).toLocaleString();

  const lines = [
    `# HeaderVane Multi-Route Scan Report — ${host}`,
    '',
    `**Generated:** ${dateStr}`,
    `**Base Domain:** ${baseUrl}`,
    `**Routes:** ${routes.map(r => r.path).join(', ')}`,
    `**Average Score:** ${averageScore}/100`,
    `**Routes Completed:** ${successfulReports.length}/${routes.length}`,
    `**WAF Holds:** ${holdCount}`,
    `**Failed Routes:** ${failedCount}`,
    '',
    '---',
    '',
    '## Executive Summary',
    '',
    `Scanned **${routes.length} routes** on **${host}**. **${successfulReports.length} completed** successfully, **${failedCount} failed**.`,
    '',
    `**Average Grade:** ${averageScore >= 95 ? 'A+' : averageScore >= 85 ? 'A' : averageScore >= 75 ? 'B' : averageScore >= 60 ? 'C' : averageScore >= 40 ? 'D' : 'F'} (${averageScore}/100)`,
    '',
    worstRoute ? `**Worst Route:** ${worstRoute.path} — ${worstRoute.grade} (${worstRoute.score}/100)` : '',
    bestRoute ? `**Best Route:** ${bestRoute.path} — ${bestRoute.grade} (${bestRoute.score}/100)` : '',
    '',
    holdCount > 0 ? `⚠️ **${holdCount} route(s) returned WAF/bot challenges (Grade: HOLD).** Scores reflect the WAF, not the origin application.` : '',
    failedCount > 0 ? `⚠️ **${failedCount} route(s) failed to scan.** See Failed Routes section below.` : '',
    '',
    '---',
    '',
    '## Route Score Table',
    '',
    '| Route | Grade | Score | Critical (/85) | Hardening (/15) | Response Time | Status |',
    '|-------|-------|-------|----------------|-----------------|---------------|--------|',
    ...routes.map(r => {
      if (r.status === 'complete') {
        return `| ${r.path} | ${r.grade} | ${r.score} | ${r.criticalScore} | ${r.hardeningScore} | ${r.durationMs} ms | ✅ Complete |`;
      } else {
        return `| ${r.path} | — | — | — | — | — | ❌ ${r.error?.code ?? 'Error'} |`;
      }
    }),
    '',
    '---',
    '',
    '## Header Consistency Matrix',
    '',
    '| Header | Status | Route Values |',
    '|--------|--------|--------------|',
    ...headerConsistency.map(row => {
      const statusLabels: Record<HeaderConsistencyStatus, string> = {
        consistent: '✅ Consistent',
        partial: '⚠️ Partial',
        drifting: '🟡 Drifting',
        missing: '❌ Missing',
      };
      const values = Array.from(row.valuesByPath.entries())
        .map(([path, value]) => `${path}: \`${value ?? '—'}\``)
        .join('<br>');
      return `| ${row.header} | ${statusLabels[row.status]} | ${values} |`;
    }),
    '',
    '---',
    '',
    '## 🔴 Route Drift Alerts',
    '',
    driftAlerts.length > 0
      ? driftAlerts.map(alert => {
          const icon = alert.severity === 'critical' ? '🔴' : '🟡';
          return `### ${icon} ${alert.header}\n\n- **Strong on:** ${alert.strongPath}\n- **Weak/Missing on:** ${alert.weakPaths.join(', ')}\n- **Severity:** ${alert.severity}\n- **Details:** ${alert.message}\n`;
        }).join('\n')
      : 'No drift detected — all routes have consistent security headers.',
    '',
    '---',
    '',
    failedRoutes.length > 0
      ? [
          '## Failed Routes',
          '',
          '| Route | Error Code | Message | Retry After |',
          '|-------|------------|---------|-------------|',
          ...failedRoutes.map(r => `| ${r.path} | ${r.error.code} | ${r.error.message} | ${r.error.retryAfterSeconds ?? '—'}s |`),
          '',
          '---',
          '',
        ].join('\n')
      : '',
    '## Recommendations',
    '',
    '1. **Identify the "golden route"** — Typically `/` or the route with the highest score. Use its headers as the baseline for all routes.',
    '',
    '2. **Unify edge/server rules** — Ensure your CDN, web server, or framework applies the same security headers to ALL routes. Common causes of drift:',
    '   - Middleware only running on certain paths',
    '   - API routes handled by different framework (e.g., Next.js API vs App Router)',
    '   - Static file serving bypassing security header middleware',
    '   - Auth routes (/login, /admin) having different CSP requirements',
    '',
    '3. **Fix CSP per-route if needed** — If `/login` needs `unsafe-inline` for auth scripts but `/` doesn\'t, use route-specific CSP nonces/hashes instead of weakening the global policy.',
    '',
    '4. **Apply HSTS globally** — HSTS should be set at the domain level, not per-route.',
    '',
    '5. **Test after changes** — Re-run multi-route scan to verify all routes now match.',
    '',
    '---',
    '',
    '*Generated by HeaderVane — Privacy-first HTTP Security Header Debugger*',
    `*Responsible use: Only scan domains you own or have written permission to test.*`,
  ];

  return lines.filter(l => l !== '').join('\n');
}

/** Generate filename for multi-route export */
export function generateMultiRouteFilename(baseUrl: string, extension: 'md' = 'md'): string {
  const host = new URL(baseUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
  const dateStr = new Date().toISOString().split('T')[0];
  return `headervane-routes-${host}-${dateStr}.${extension}`;
}