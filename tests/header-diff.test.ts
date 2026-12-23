/**
 * HeaderVane — Header Diff Tests
 * Tests the pure diff utilities for comparing two ScanReport objects.
 */

import { describe, it, expect } from 'vitest';
import {
  computeHeaderDiff,
  computeScoreDeltas,
  diffHeaders,
  diffCspDirectives,
  filterDiffs,
  getClassificationClass,
  getClassificationLabel,
  buildDiffAiPrompt,
  buildDiffMarkdown,
  generateDiffFilename,
  type HeaderDiffRow,
  CORE_SECURITY_HEADERS,
  RECON_HEADERS,
} from '../src/client/utils/headerDiff';
import type { ScanReport } from '../src/worker/types';

// ============================================================================
// Test Helpers
// ============================================================================

function createMockReport(overrides: Partial<ScanReport> = {}): ScanReport {
  const baseReport: ScanReport = {
    scannedUrl: 'https://prod.example.com',
    finalUrl: 'https://prod.example.com',
    scannedAt: new Date('2026-12-14T10:30:00Z').toISOString(),
    durationMs: 150,
    grade: 'B',
    score: 72,
    criticalScore: 58,
    hardeningScore: 10,
    penalties: 5,
    waf: { detected: false, provider: null, reason: null, status: null },
    safeNextStep: 'Add missing HSTS header with max-age=300 (Stage 1).',
    findings: [
      {
        id: 'hsts',
        title: 'HSTS (Strict-Transport-Security)',
        category: 'critical',
        severity: 'critical',
        points: 0,
        maxPoints: 15,
        summary: 'Missing HSTS header',
        observed: null,
      },
      {
        id: 'csp',
        title: 'Content-Security-Policy Quality',
        category: 'critical',
        severity: 'warn',
        points: 8,
        maxPoints: 25,
        summary: 'Decorative CSP: script-src allows unsafe-inline',
        observed: "script-src 'self' 'unsafe-inline'",
      },
      {
        id: 'x-frame-options',
        title: 'Clickjacking Protection (X-Frame-Options)',
        category: 'critical',
        severity: 'pass',
        points: 10,
        maxPoints: 10,
        summary: 'X-Frame-Options: DENY present',
        observed: 'DENY',
      },
      {
        id: 'x-content-type-options',
        title: 'MIME Sniffing Protection (X-Content-Type-Options)',
        category: 'critical',
        severity: 'pass',
        points: 10,
        maxPoints: 10,
        summary: 'X-Content-Type-Options: nosniff present',
        observed: 'nosniff',
      },
      {
        id: 'referrer-policy',
        title: 'Referrer-Policy',
        category: 'critical',
        severity: 'pass',
        points: 10,
        maxPoints: 10,
        summary: 'Referrer-Policy: strict-origin-when-cross-origin',
        observed: 'strict-origin-when-cross-origin',
      },
      {
        id: 'cookies',
        title: 'Cookie Security Flags',
        category: 'critical',
        severity: 'warn',
        points: 5,
        maxPoints: 10,
        summary: '1 cookie missing Secure flag',
        observed: 'session=abc; HttpOnly; SameSite=Lax',
      },
      {
        id: 'permissions-policy',
        title: 'Permissions-Policy',
        category: 'hardening',
        severity: 'critical',
        points: 0,
        maxPoints: 5,
        summary: 'Missing Permissions-Policy header',
        observed: null,
      },
      {
        id: 'coop',
        title: 'Cross-Origin-Opener-Policy',
        category: 'hardening',
        severity: 'critical',
        points: 0,
        maxPoints: 5,
        summary: 'Missing COOP header',
        observed: null,
      },
      {
        id: 'corp',
        title: 'Cross-Origin-Resource-Policy',
        category: 'hardening',
        severity: 'critical',
        points: 0,
        maxPoints: 5,
        summary: 'Missing CORP header',
        observed: null,
      },
      {
        id: 'coep',
        title: 'Cross-Origin-Embedder-Policy',
        category: 'hardening',
        severity: 'critical',
        points: 0,
        maxPoints: 5,
        summary: 'Missing COEP header',
        observed: null,
      },
      {
        id: 'x-powered-by',
        title: 'Clean Server Footprint (X-Powered-By)',
        category: 'hardening',
        severity: 'pass',
        points: 5,
        maxPoints: 5,
        summary: 'No X-Powered-By header',
        observed: null,
      },
    ],
    csp: {
      present: true,
      reportOnlyOnly: false,
      isDecorative: true,
      directives: {
        'script-src': ["'self'", "'unsafe-inline'"],
        'style-src': ["'self'"],
      },
      issues: ['script-src allows unsafe-inline (decorative CSP)'],
      score: 8,
      maxScore: 25,
    },
    metaTraps: [
      {
        header: 'Content-Security-Policy',
        value: "default-src 'self'",
        reason: 'Browsers ignore CSP in <meta> tags — move to HTTP header',
        severity: 'critical',
      },
    ],
    duplicateHeaders: [
      { header: 'X-Frame-Options', count: 2 },
    ],
    redirects: [
      {
        url: 'https://prod.example.com',
        status: 200,
        location: null,
        headers: [],
        hasHsts: false,
        setsCookieOverHttp: false,
      },
    ],
    cookies: [
      {
        name: 'session',
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        hasSecurePrefix: false,
        issues: ['Missing Secure flag'],
      },
    ],
    fingerprints: {
      infoLeaks: [{ header: 'X-Powered-By', value: 'Express' }],
      proxyClues: [{ header: 'Server', value: 'nginx' }],
      cacheControlHint: 'Cache-Control: max-age=3600',
      corsWarning: null,
    },
    rawHeaders: [
      ['content-type', 'text/html'],
      ['x-frame-options', 'DENY'],
      ['x-content-type-options', 'nosniff'],
      ['referrer-policy', 'strict-origin-when-cross-origin'],
      ['x-powered-by', 'Express'],
      ['server', 'nginx'],
    ],
  };

  return { ...baseReport, ...overrides };
}

function createReportWithHeaders(headers: Array<[string, string]>, overrides: Partial<ScanReport> = {}): ScanReport {
  return createMockReport({
    rawHeaders: headers,
    ...overrides,
  });
}

// ============================================================================
// Tests
// ============================================================================

describe('Header Diff — computeScoreDeltas', () => {
  it('computes correct deltas when target exceeds baseline', () => {
    const baseline = createMockReport({ score: 70, criticalScore: 55, hardeningScore: 8, grade: 'C' });
    const target = createMockReport({ score: 85, criticalScore: 70, hardeningScore: 12, grade: 'A' });

    const deltas = computeScoreDeltas(baseline, target);

    expect(deltas.overallDelta).toBe(15);
    expect(deltas.criticalDelta).toBe(15);
    expect(deltas.hardeningDelta).toBe(4);
    expect(deltas.redirectHopDelta).toBe(0);
    expect(deltas.baselineHold).toBe(false);
    expect(deltas.targetHold).toBe(false);
  });

  it('computes correct deltas when target regresses', () => {
    const baseline = createMockReport({ score: 85, criticalScore: 70, hardeningScore: 12, grade: 'A' });
    const target = createMockReport({ score: 70, criticalScore: 55, hardeningScore: 8, grade: 'C' });

    const deltas = computeScoreDeltas(baseline, target);

    expect(deltas.overallDelta).toBe(-15);
    expect(deltas.criticalDelta).toBe(-15);
    expect(deltas.hardeningDelta).toBe(-4);
  });

  it('handles redirect hop delta correctly', () => {
    const baseline = createMockReport({
      redirects: [
        { url: 'https://a.com', status: 301, location: 'https://b.com', headers: [], hasHsts: false, setsCookieOverHttp: false },
        { url: 'https://b.com', status: 200, location: null, headers: [], hasHsts: false, setsCookieOverHttp: false },
      ],
    });
    const target = createMockReport({
      redirects: [
        { url: 'https://a.com', status: 200, location: null, headers: [], hasHsts: false, setsCookieOverHttp: false },
      ],
    });

    const deltas = computeScoreDeltas(baseline, target);
    // baseline has 1 hop (2 responses - 1), target has 0 hops
    expect(deltas.redirectHopDelta).toBe(-1);
  });

  it('detects HOLD grade on baseline', () => {
    const baseline = createMockReport({ grade: 'HOLD', waf: { detected: true, provider: 'Cloudflare', reason: 'challenge', status: 403 } });
    const target = createMockReport({ grade: 'B' });

    const deltas = computeScoreDeltas(baseline, target);

    expect(deltas.baselineHold).toBe(true);
    expect(deltas.targetHold).toBe(false);
  });

  it('detects HOLD grade on target', () => {
    const baseline = createMockReport({ grade: 'B' });
    const target = createMockReport({ grade: 'HOLD', waf: { detected: true, provider: 'Cloudflare', reason: 'challenge', status: 403 } });

    const deltas = computeScoreDeltas(baseline, target);

    expect(deltas.baselineHold).toBe(false);
    expect(deltas.targetHold).toBe(true);
  });

  it('detects HOLD on both', () => {
    const baseline = createMockReport({ grade: 'HOLD', waf: { detected: true, provider: 'Cloudflare', reason: 'challenge', status: 403 } });
    const target = createMockReport({ grade: 'HOLD', waf: { detected: true, provider: 'Akamai', reason: 'challenge', status: 403 } });

    const deltas = computeScoreDeltas(baseline, target);

    expect(deltas.baselineHold).toBe(true);
    expect(deltas.targetHold).toBe(true);
  });
});

describe('Header Diff — diffHeaders', () => {
  it('classifies added security header as improved', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['strict-transport-security', 'max-age=31536000; includeSubDomains'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const hstsDiff = diffs.find(d => d.header === 'Strict-Transport-Security');

    expect(hstsDiff).toBeDefined();
    expect(hstsDiff!.classification).toBe('improved');
    expect(hstsDiff!.baselineValue).toBeNull();
    expect(hstsDiff!.targetValue).toBe('max-age=31536000; includeSubDomains');
  });

  it('classifies removed security header as regressed', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-frame-options', 'DENY'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const xfoDiff = diffs.find(d => d.header === 'X-Frame-Options');

    expect(xfoDiff).toBeDefined();
    expect(xfoDiff!.classification).toBe('regressed');
    expect(xfoDiff!.baselineValue).toBe('DENY');
    expect(xfoDiff!.targetValue).toBeNull();
  });

  it('classifies strengthened CSP as improved', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy', "script-src 'self' 'unsafe-inline'"],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy', "script-src 'self'"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspDiff = diffs.find(d => d.header === 'Content-Security-Policy');

    expect(cspDiff).toBeDefined();
    expect(cspDiff!.classification).toBe('improved');
  });

  it('classifies weakened CSP as regressed', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy', "script-src 'self'"],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy', "script-src 'self' 'unsafe-inline'"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspDiff = diffs.find(d => d.header === 'Content-Security-Policy');

    expect(cspDiff).toBeDefined();
    expect(cspDiff!.classification).toBe('regressed');
  });

  it('classifies identical headers as same', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-content-type-options', 'nosniff'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-content-type-options', 'nosniff'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const xctoDiff = diffs.find(d => d.header === 'X-Content-Type-Options');

    expect(xctoDiff).toBeDefined();
    expect(xctoDiff!.classification).toBe('same');
  });

  it('handles case-insensitive comparison for security headers', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-frame-options', 'deny'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-frame-options', 'DENY'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const xfoDiff = diffs.find(d => d.header === 'X-Frame-Options');

    expect(xfoDiff!.classification).toBe('same');
  });

  it('classifies recon header changes as changed', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['server', 'nginx'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['server', 'apache'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const serverDiff = diffs.find(d => d.header === 'Server');

    expect(serverDiff).toBeDefined();
    expect(serverDiff!.classification).toBe('changed');
    expect(serverDiff!.isCoreSecurity).toBe(false);
  });

  it('classifies added recon header as added', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-powered-by', 'Express'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const xpbDiff = diffs.find(d => d.header === 'X-Powered-By');

    expect(xpbDiff).toBeDefined();
    expect(xpbDiff!.classification).toBe('added');
    expect(xpbDiff!.isCoreSecurity).toBe(false);
  });

  it('includes all core security headers in diff', () => {
    const baseline = createReportWithHeaders([['content-type', 'text/html']]);
    const target = createReportWithHeaders([['content-type', 'text/html']]);

    const diffs = diffHeaders(baseline, target);

    for (const header of CORE_SECURITY_HEADERS) {
      const found = diffs.find(d => d.header === header);
      expect(found).toBeDefined();
      expect(found!.isCoreSecurity).toBe(true);
    }
  });

  it('includes all recon headers in diff', () => {
    const baseline = createReportWithHeaders([['content-type', 'text/html']]);
    const target = createReportWithHeaders([['content-type', 'text/html']]);

    const diffs = diffHeaders(baseline, target);

    for (const header of RECON_HEADERS) {
      const found = diffs.find(d => d.header === header);
      expect(found).toBeDefined();
      expect(found!.isCoreSecurity).toBe(false);
    }
  });

  it('handles X-XSS-Protection deprecated header correctly', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['x-xss-protection', '1; mode=block'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const xxssDiff = diffs.find(d => d.header === 'X-XSS-Protection');

    expect(xxssDiff).toBeDefined();
    // Removing deprecated header should be "removed" not "regressed" since it's not protective
    expect(xxssDiff!.classification).toBe('removed');
  });
});

describe('Header Diff — diffCspDirectives', () => {
  it('detects added CSP directive', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 20,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
          'style-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const styleSrcDiff = diffs.find(d => d.directive === 'style-src');

    expect(styleSrcDiff).toBeDefined();
    expect(styleSrcDiff!.classification).toBe('added');
    expect(styleSrcDiff!.baselineValues).toEqual([]);
    expect(styleSrcDiff!.targetValues).toEqual(["'self'"]);
  });

  it('detects removed CSP directive', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
          'style-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 20,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const styleSrcDiff = diffs.find(d => d.directive === 'style-src');

    expect(styleSrcDiff).toBeDefined();
    expect(styleSrcDiff!.classification).toBe('removed');
  });

  it('detects changed CSP directive values', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: true,
        directives: {
          'script-src': ["'self'", "'unsafe-inline'"],
        },
        issues: [],
        score: 8,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const scriptSrcDiff = diffs.find(d => d.directive === 'script-src');

    expect(scriptSrcDiff).toBeDefined();
    expect(scriptSrcDiff!.classification).toBe('improved');
  });

  it('detects CSP mode drift (enforce vs report-only)', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: true, // Report-Only only
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false, // Enforce
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);

    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs[0]!.baselineMode).toBe('report-only');
    expect(diffs[0]!.targetMode).toBe('enforce');
  });

  it('detects missing CSP on one side', () => {
    const baseline = createMockReport({
      csp: {
        present: false,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {},
        issues: [],
        score: 0,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const scriptSrcDiff = diffs.find(d => d.directive === 'script-src');

    expect(scriptSrcDiff).toBeDefined();
    expect(scriptSrcDiff!.classification).toBe('added');
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs[0]!.baselineMode).toBe('missing');
    expect(diffs[0]!.targetMode).toBe('enforce');
  });

  it('classifies unsafe-inline removal as improved for script-src', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: true,
        directives: {
          'script-src': ["'self'", "'unsafe-inline'"],
        },
        issues: [],
        score: 8,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const scriptSrcDiff = diffs.find(d => d.directive === 'script-src');

    expect(scriptSrcDiff!.classification).toBe('improved');
  });

  it('classifies unsafe-inline addition as regressed for script-src', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: {
          'script-src': ["'self'"],
        },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: true,
        directives: {
          'script-src': ["'self'", "'unsafe-inline'"],
        },
        issues: [],
        score: 8,
        maxScore: 25,
      },
    });

    const diffs = diffCspDirectives(baseline, target);
    const scriptSrcDiff = diffs.find(d => d.directive === 'script-src');

    expect(scriptSrcDiff!.classification).toBe('regressed');
  });
});

describe('Header Diff — filterDiffs', () => {
  const mockDiffs: HeaderDiffRow[] = [
    { header: 'HSTS', classification: 'improved', baselineValue: null, targetValue: 'max-age=31536000', isCoreSecurity: true, reason: 'Added protective header' },
    { header: 'X-Frame-Options', classification: 'regressed', baselineValue: 'DENY', targetValue: null, isCoreSecurity: true, reason: 'Removed protective header' },
    { header: 'CSP', classification: 'changed', baselineValue: "script-src 'self'", targetValue: "script-src 'self' 'unsafe-inline'", isCoreSecurity: true, reason: 'Changed' },
    { header: 'Server', classification: 'added', baselineValue: null, targetValue: 'nginx', isCoreSecurity: false, reason: 'New header' },
    { header: 'X-Powered-By', classification: 'removed', baselineValue: 'Express', targetValue: null, isCoreSecurity: false, reason: 'Header removed' },
    { header: 'X-Content-Type-Options', classification: 'same', baselineValue: 'nosniff', targetValue: 'nosniff', isCoreSecurity: true, reason: '' },
  ];

  it('returns all rows for "all" filter', () => {
    const filtered = filterDiffs(mockDiffs, 'all');
    expect(filtered).toHaveLength(6);
  });

  it('returns only drift rows for "drift" filter', () => {
    const filtered = filterDiffs(mockDiffs, 'drift');
    expect(filtered).toHaveLength(5);
    expect(filtered.every(d => d.classification !== 'same')).toBe(true);
  });

  it('returns only regressions for "regressions" filter', () => {
    const filtered = filterDiffs(mockDiffs, 'regressions');
    expect(filtered).toHaveLength(2);
    expect(filtered.every(d => d.classification === 'regressed' || d.classification === 'removed')).toBe(true);
  });

  it('returns only improvements for "improvements" filter', () => {
    const filtered = filterDiffs(mockDiffs, 'improvements');
    expect(filtered).toHaveLength(2);
    expect(filtered.every(d => d.classification === 'improved' || d.classification === 'added')).toBe(true);
  });

  it('returns only matching for "matching" filter', () => {
    const filtered = filterDiffs(mockDiffs, 'matching');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.classification).toBe('same');
  });
});

describe('Header Diff — Classification Helpers', () => {
  it('returns correct CSS class for each classification', () => {
    expect(getClassificationClass('improved')).toBe('badge-pass');
    expect(getClassificationClass('regressed')).toBe('badge-critical');
    expect(getClassificationClass('changed')).toBe('badge-warn');
    expect(getClassificationClass('added')).toBe('badge-pass');
    expect(getClassificationClass('removed')).toBe('badge-critical');
    expect(getClassificationClass('same')).toBe('badge-neutral');
  });

  it('returns correct label for each classification', () => {
    expect(getClassificationLabel('improved')).toBe('Improved');
    expect(getClassificationLabel('regressed')).toBe('Regressed');
    expect(getClassificationLabel('changed')).toBe('Changed');
    expect(getClassificationLabel('added')).toBe('Added');
    expect(getClassificationLabel('removed')).toBe('Removed');
    expect(getClassificationLabel('same')).toBe('Matching');
  });
});

describe('Header Diff — buildDiffAiPrompt', () => {
  it('generates structured AI prompt with all sections', () => {
    const baseline = createMockReport({
      scannedUrl: 'https://prod.example.com',
      finalUrl: 'https://prod.example.com',
      grade: 'B',
      score: 72,
      criticalScore: 58,
      hardeningScore: 10,
    });
    const target = createMockReport({
      scannedUrl: 'https://staging.example.com',
      finalUrl: 'https://staging.example.com',
      grade: 'A',
      score: 90,
      criticalScore: 75,
      hardeningScore: 15,
    });

    const diff = computeHeaderDiff(baseline, target);
    const prompt = buildDiffAiPrompt(diff, { stack: 'cloudflare', cspMode: 'report-only', hstsStage: 1 });

    expect(prompt).toContain('# HeaderVane — Header Drift Fix Prompt');
    expect(prompt).toContain('Baseline (Target A - Production)');
    expect(prompt).toContain('Target (Target B - Staging)');
    expect(prompt).toContain('Score Deltas (B - A)');
    expect(prompt).toContain('Regressions / Removals (Fix These First)');
    expect(prompt).toContain('Improvements / Additions (Target B is Better Here)');
    expect(prompt).toContain('CSP Directive Drift');
    expect(prompt).toContain('Selected Stack & Safe Rollout Constraints');
    expect(prompt).toContain('Verification Checklist');
    expect(prompt).toContain('Cloudflare (_headers)');
    expect(prompt).toContain('Report-Only (Safe Default)');
    expect(prompt).toContain('Stage 1 — 300s (5 min, Safe Test)');
  });

  it('includes WAF hold notice when baseline is HOLD', () => {
    const baseline = createMockReport({
      grade: 'HOLD',
      waf: { detected: true, provider: 'Cloudflare', reason: 'challenge', status: 403 },
    });
    const target = createMockReport({ grade: 'B' });

    const diff = computeHeaderDiff(baseline, target);
    const prompt = buildDiffAiPrompt(diff);

    expect(prompt).toContain('WAF Hold: YES');
    expect(prompt).toContain('Cloudflare');
  });

  it('includes WAF hold notice when target is HOLD', () => {
    const baseline = createMockReport({ grade: 'B' });
    const target = createMockReport({
      grade: 'HOLD',
      waf: { detected: true, provider: 'Akamai', reason: 'challenge', status: 403 },
    });

    const diff = computeHeaderDiff(baseline, target);
    const prompt = buildDiffAiPrompt(diff);

    expect(prompt).toContain('WAF Hold: YES');
    expect(prompt).toContain('Akamai');
  });
});

describe('Header Diff — buildDiffMarkdown', () => {
  it('generates complete markdown report', () => {
    const baseline = createMockReport({
      scannedUrl: 'https://prod.example.com',
      finalUrl: 'https://prod.example.com',
      grade: 'B',
      score: 72,
    });
    const target = createMockReport({
      scannedUrl: 'https://staging.example.com',
      finalUrl: 'https://staging.example.com',
      grade: 'A',
      score: 90,
    });

    const diff = computeHeaderDiff(baseline, target);
    const markdown = buildDiffMarkdown(diff);

    expect(markdown).toContain('# HeaderVane Header Drift Report');
    expect(markdown).toContain('Executive Summary');
    expect(markdown).toContain('Overall Score Delta');
    expect(markdown).toContain('Header Drift Breakdown');
    expect(markdown).toContain('Regressions / Removals');
    expect(markdown).toContain('Improvements / Additions');
    expect(markdown).toContain('CSP Directive Drift');
    expect(markdown).toContain('Recommendations');
    expect(markdown).toContain('prod.example.com');
    expect(markdown).toContain('staging.example.com');
  });

  it('includes WAF warning when baseline is HOLD', () => {
    const baseline = createMockReport({
      grade: 'HOLD',
      waf: { detected: true, provider: 'Cloudflare', reason: 'challenge', status: 403 },
    });
    const target = createMockReport({ grade: 'B' });

    const diff = computeHeaderDiff(baseline, target);
    const markdown = buildDiffMarkdown(diff);

    expect(markdown).toContain('HOLD (WAF Challenge)');
    expect(markdown).toContain('scores reflect the WAF, not the origin');
  });

  it('includes proper markdown table formatting', () => {
    // Create reports with actual differences to trigger the 3-column tables
    const baseline = createMockReport({
      rawHeaders: [
        ['content-type', 'text/html'],
        ['strict-transport-security', 'max-age=31536000'],
        ['x-frame-options', 'DENY'],
      ],
    });
    const target = createMockReport({
      rawHeaders: [
        ['content-type', 'text/html'],
        ['strict-transport-security', 'max-age=31536000; includeSubDomains; preload'],
        ['x-frame-options', 'SAMEORIGIN'],
        ['permissions-policy', 'camera=(), microphone=()'],
      ],
    });

    const diff = computeHeaderDiff(baseline, target);
    const markdown = buildDiffMarkdown(diff);

    // The markdown should contain tables with header comparisons
    expect(markdown).toContain('| Header | Baseline (A) | Target (B) |');
    expect(markdown).toContain('|--------|--------------|------------|');
  });
});

describe('Header Diff — generateDiffFilename', () => {
  it('generates filename with both hosts and date', () => {
    const baseline = createMockReport({
      finalUrl: 'https://prod.example.com/path',
      scannedAt: '2026-12-14T10:30:00Z',
    });
    const target = createMockReport({
      finalUrl: 'https://staging.example.com/path',
      scannedAt: '2026-12-14T10:30:00Z',
    });

    const diff = computeHeaderDiff(baseline, target);
    const filename = generateDiffFilename(diff);

    // generatedAt is set to current time in computeHeaderDiff, so check format
    expect(filename).toMatch(/^headervane-diff-prod\.example\.com-vs-staging\.example\.com-\d{4}-\d{2}-\d{2}\.md$/);
  });

  it('sanitizes special characters in hostnames', () => {
    const baseline = createMockReport({
      finalUrl: 'https://prod_ex-ample.com',
      scannedAt: '2026-12-14T10:30:00Z',
    });
    const target = createMockReport({
      finalUrl: 'https://staging.example.com',
      scannedAt: '2026-12-14T10:30:00Z',
    });

    const diff = computeHeaderDiff(baseline, target);
    const filename = generateDiffFilename(diff);

    expect(filename).toMatch(/^headervane-diff-prod_ex-ample\.com-vs-staging\.example\.com-\d{4}-\d{2}-\d{2}\.md$/);
  });
});

describe('Header Diff — computeHeaderDiff (Integration)', () => {
  it('produces complete diff result with all sections', () => {
    const baseline = createMockReport({
      scannedUrl: 'https://prod.example.com',
      finalUrl: 'https://prod.example.com',
      grade: 'B',
      score: 72,
      criticalScore: 58,
      hardeningScore: 10,
      rawHeaders: [
        ['content-type', 'text/html'],
        ['strict-transport-security', 'max-age=31536000'],
        ['x-frame-options', 'DENY'],
        ['content-security-policy', "script-src 'self'"],
        ['server', 'nginx'],
      ],
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: { 'script-src': ["'self'"] },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });
    const target = createMockReport({
      scannedUrl: 'https://staging.example.com',
      finalUrl: 'https://staging.example.com',
      grade: 'A',
      score: 90,
      criticalScore: 75,
      hardeningScore: 15,
      rawHeaders: [
        ['content-type', 'text/html'],
        ['strict-transport-security', 'max-age=31536000; includeSubDomains; preload'],
        ['x-frame-options', 'DENY'],
        ['content-security-policy', "script-src 'self'; style-src 'self'"],
        ['permissions-policy', 'camera=(), microphone=()'],
        ['server', 'nginx'],
      ],
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: { 'script-src': ["'self'"], 'style-src': ["'self'"] },
        issues: [],
        score: 25,
        maxScore: 25,
      },
    });

    const diff = computeHeaderDiff(baseline, target);

    expect(diff.baseline).toBe(baseline);
    expect(diff.target).toBe(target);
    expect(diff.scoreDeltas.overallDelta).toBe(18);
    expect(diff.scoreDeltas.criticalDelta).toBe(17);
    expect(diff.scoreDeltas.hardeningDelta).toBe(5);
    expect(diff.headerDiffs.length).toBeGreaterThan(0);
    expect(diff.cspDirectiveDiffs.length).toBeGreaterThan(0);
    expect(diff.generatedAt).toBeDefined();
  });

  it('handles missing headers on both sides', () => {
    const baseline = createMockReport({
      rawHeaders: [['content-type', 'text/html']],
      csp: { present: false, reportOnlyOnly: false, isDecorative: false, directives: {}, issues: [], score: 0, maxScore: 25 },
    });
    const target = createMockReport({
      rawHeaders: [['content-type', 'text/html']],
      csp: { present: false, reportOnlyOnly: false, isDecorative: false, directives: {}, issues: [], score: 0, maxScore: 25 },
    });

    const diff = computeHeaderDiff(baseline, target);

    // All headers should be "same" (both missing)
    const allSame = diff.headerDiffs.every(d => d.classification === 'same');
    expect(allSame).toBe(true);

    // CSP directives should all be missing
    const allCspMissing = diff.cspDirectiveDiffs.every(d => d.classification === 'same' && d.baselineMode === 'missing' && d.targetMode === 'missing');
    expect(allCspMissing).toBe(true);
  });
});

describe('Header Diff — Edge Cases', () => {
  it('handles Referrer-Policy variations correctly', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['referrer-policy', 'no-referrer'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['referrer-policy', 'strict-origin-when-cross-origin'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const rpDiff = diffs.find(d => d.header === 'Referrer-Policy');

    // Both are good policies, so should be "changed" not "improved/regressed"
    expect(rpDiff!.classification).toBe('changed');
  });

  it('handles Permissions-Policy correctly', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['permissions-policy', 'camera=(), microphone=(), geolocation=()'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const ppDiff = diffs.find(d => d.header === 'Permissions-Policy');

    expect(ppDiff!.classification).toBe('improved');
  });

  it('handles Cross-Origin headers correctly', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['cross-origin-opener-policy', 'same-origin'],
      ['cross-origin-resource-policy', 'same-origin'],
      ['cross-origin-embedder-policy', 'require-corp'],
    ]);

    const diffs = diffHeaders(baseline, target);

    const coopDiff = diffs.find(d => d.header === 'Cross-Origin-Opener-Policy');
    const corpDiff = diffs.find(d => d.header === 'Cross-Origin-Resource-Policy');
    const coepDiff = diffs.find(d => d.header === 'Cross-Origin-Embedder-Policy');

    expect(coopDiff!.classification).toBe('improved');
    expect(corpDiff!.classification).toBe('improved');
    expect(coepDiff!.classification).toBe('improved');
  });

  it('handles CSP Report-Only vs Enforce correctly', () => {
    const baseline = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: true,
        isDecorative: false,
        directives: { 'script-src': ["'self'"] },
        issues: [],
        score: 12,
        maxScore: 25,
      },
      rawHeaders: [['content-type', 'text/html'], ['content-security-policy-report-only', "script-src 'self'"]],
    });
    const target = createMockReport({
      csp: {
        present: true,
        reportOnlyOnly: false,
        isDecorative: false,
        directives: { 'script-src': ["'self'"] },
        issues: [],
        score: 25,
        maxScore: 25,
      },
      rawHeaders: [['content-type', 'text/html'], ['content-security-policy', "script-src 'self'"]],
    });

    const diffs = diffHeaders(baseline, target);
    const cspEnforceDiff = diffs.find(d => d.header === 'Content-Security-Policy');
    const cspReportOnlyDiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    expect(cspEnforceDiff!.classification).toBe('improved');
    // Removing CSP-Report-Only is classified as regressed because it's a protective header
    // (the diff engine treats headers independently and doesn't know it was replaced by Enforce)
    expect(cspReportOnlyDiff!.classification).toBe('regressed');
  });

  it('classifies CSP-Report-Only with unsafe-inline as NOT positive (decorative)', () => {
    // CSP-Report-Only with unsafe-inline should not be considered a positive security header
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy-report-only', "script-src 'self' 'unsafe-inline'"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspRODiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    // Adding a decorative CSP-Report-Only should be 'added' not 'improved'
    expect(cspRODiff).toBeDefined();
    expect(cspRODiff!.classification).toBe('added');
    expect(cspRODiff!.reason).toContain('Header added');
  });

  it('classifies CSP-Report-Only with unsafe-eval as NOT positive (decorative)', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy-report-only', "script-src 'self' 'unsafe-eval'"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspRODiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    expect(cspRODiff!.classification).toBe('added');
  });

  it('classifies CSP-Report-Only with * in script-src as NOT positive (decorative)', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy-report-only', "script-src *"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspRODiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    expect(cspRODiff!.classification).toBe('added');
  });

  it('classifies clean CSP-Report-Only as improved (positive)', () => {
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy-report-only', "script-src 'self'; object-src 'none'"],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspRODiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    // Clean CSP-Report-Only should be considered positive
    expect(cspRODiff!.classification).toBe('improved');
  });

  it('classifies removing decorative CSP-Report-Only as removed (not regressed)', () => {
    // Removing a decorative CSP-Report-Only should not be a regression
    const baseline = createReportWithHeaders([
      ['content-type', 'text/html'],
      ['content-security-policy-report-only', "script-src 'self' 'unsafe-inline'"],
    ]);
    const target = createReportWithHeaders([
      ['content-type', 'text/html'],
    ]);

    const diffs = diffHeaders(baseline, target);
    const cspRODiff = diffs.find(d => d.header === 'Content-Security-Policy-Report-Only');

    expect(cspRODiff!.classification).toBe('removed');
  });
});