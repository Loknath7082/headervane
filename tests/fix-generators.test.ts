/**
 * HeaderVane — Fix Generator Tests
 * Tests all 6 stack generators, safe rollout defaults, and output validation.
 */

import { describe, it, expect } from 'vitest';
import {
  generateFixForStack,
  generateAllFixes,
  getDefaultFixOptions,
  STACK_META,
} from '../src/client/utils/fixGenerators';
import type { ScanReport } from '../src/worker/types';

function createMockReport(overrides: Partial<ScanReport> = {}): ScanReport {
  const baseReport: ScanReport = {
    scannedUrl: 'https://example.com',
    finalUrl: 'https://example.com',
    scannedAt: new Date().toISOString(),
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
        url: 'https://example.com',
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

describe('Fix Generators — Defaults', () => {
  const report = createMockReport();

  it('getDefaultFixOptions returns safe defaults', () => {
    const defaults = getDefaultFixOptions();
    expect(defaults.cspMode).toBe('report-only');
    expect(defaults.hstsStage).toBe(1);
  });

  it('all 6 stacks generate non-empty content', () => {
    const fixes = generateAllFixes(report, { ...getDefaultFixOptions(), report });
    expect(fixes).toHaveLength(6);
    for (const fix of fixes) {
      expect(fix.content).toBeTruthy();
      expect(fix.content.length).toBeGreaterThan(100);
      expect(fix.fileName).toBe(STACK_META[fix.stack].fileName);
      expect(fix.stackName).toBe(STACK_META[fix.stack].name);
    }
  });
});

describe('Fix Generators — CSP Mode', () => {
  const report = createMockReport();

  it('defaults to Report-Only CSP header', () => {
    const fix = generateFixForStack({
      stack: 'cloudflare',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('Content-Security-Policy-Report-Only');
    // Should not have the enforce header as an actual header line (may appear in meta trap comments)
    expect(fix.content).not.toContain('Content-Security-Policy: default-src');
    expect(fix.content).not.toContain('Content-Security-Policy: script-src');
  });

  it('Enforce mode uses Content-Security-Policy header', () => {
    const fix = generateFixForStack({
      stack: 'cloudflare',
      cspMode: 'enforce',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('Content-Security-Policy:');
    expect(fix.content).not.toContain('Content-Security-Policy-Report-Only');
  });

  it('Enforce mode includes caution warning', () => {
    const fix = generateFixForStack({
      stack: 'nginx',
      cspMode: 'enforce',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('⚠️ CAUTION: CSP is set to ENFORCE mode');
  });

  it('Report-Only mode does not include enforce caution', () => {
    const fix = generateFixForStack({
      stack: 'nginx',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).not.toContain('⚠️ CAUTION: CSP is set to ENFORCE mode');
  });
});

describe('Fix Generators — HSTS Stages', () => {
  const report = createMockReport();

  it('Stage 1 uses max-age=300', () => {
    const fix = generateFixForStack({
      stack: 'apache',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('max-age=300');
    expect(fix.content).not.toContain('includeSubDomains');
    expect(fix.content).not.toContain('preload');
  });

  it('Stage 2 uses max-age=604800 with includeSubDomains', () => {
    const fix = generateFixForStack({
      stack: 'apache',
      cspMode: 'report-only',
      hstsStage: 2,
      report,
    });
    expect(fix.content).toContain('max-age=604800');
    expect(fix.content).toContain('includeSubDomains');
    expect(fix.content).not.toContain('preload');
  });

  it('Stage 3 uses max-age=31536000 with includeSubDomains and preload', () => {
    const fix = generateFixForStack({
      stack: 'apache',
      cspMode: 'report-only',
      hstsStage: 3,
      report,
    });
    expect(fix.content).toContain('max-age=31536000');
    expect(fix.content).toContain('includeSubDomains');
    expect(fix.content).toContain('preload');
  });

  it('Stage 3 includes irreversible warning', () => {
    const fix = generateFixForStack({
      stack: 'vercel',
      cspMode: 'report-only',
      hstsStage: 3,
      report,
    });
    expect(fix.content).toContain('irreversible');
    expect(fix.content).toContain('preload');
  });
});

describe('Fix Generators — Meta Traps', () => {
  it('includes meta trap warnings when present', () => {
    const report = createMockReport();
    const fix = generateFixForStack({
      stack: 'caddy',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('<meta http-equiv>');
    expect(fix.content).toContain('Content-Security-Policy');
    expect(fix.content).toContain('Browsers ignore');
  });

  it('no meta trap warnings when none present', () => {
    const report = createMockReport({ metaTraps: [] });
    const fix = generateFixForStack({
      stack: 'caddy',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).not.toContain('<meta http-equiv>');
  });
});

describe('Fix Generators — Deprecated X-XSS-Protection', () => {
  it('includes deprecation warning when X-XSS-Protection detected', () => {
    const report = createMockReport({
      findings: [
        ...createMockReport().findings,
        {
          id: 'x-xss-protection',
          title: 'Deprecated X-XSS-Protection',
          category: 'critical',
          severity: 'warn',
          points: 0,
          maxPoints: 0,
          summary: 'Deprecated X-XSS-Protection: 1; mode=block header present',
          observed: 'X-XSS-Protection: 1; mode=block',
        },
      ],
    });
    const fix = generateFixForStack({
      stack: 'nextjs',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('X-XSS-Protection');
    expect(fix.content).toContain('Deprecated');
  });
});

describe('Fix Generators — Duplicate Headers', () => {
  it('includes duplicate header warnings', () => {
    const report = createMockReport();
    const fix = generateFixForStack({
      stack: 'vercel',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('Duplicate headers detected');
    expect(fix.content).toContain('X-Frame-Options');
    expect(fix.content).toContain('2 copies');
  });
});

describe('Fix Generators — Stack-Specific Format', () => {
  const report = createMockReport();

  it('Cloudflare uses _headers format with indentation', () => {
    const fix = generateFixForStack({ stack: 'cloudflare', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('_headers');
    expect(fix.content).toContain('  Content-Security-Policy-Report-Only:');
    expect(fix.content).toContain('  Strict-Transport-Security:');
  });

  it('Next.js uses async headers() with key/value objects', () => {
    const fix = generateFixForStack({ stack: 'nextjs', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('next.config.ts');
    expect(fix.content).toContain('async headers()');
    expect(fix.content).toContain('key:');
    expect(fix.content).toContain('value:');
    expect(fix.content).toContain('poweredByHeader: false');
  });

  it('Vercel uses JSON headers array', () => {
    const fix = generateFixForStack({ stack: 'vercel', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('vercel.json');
    expect(fix.content).toContain('"headers":');
    expect(fix.content).toContain('"source": "/(.*)"');
    expect(fix.content).toContain('"key":');
    expect(fix.content).toContain('"value":');
  });

  it('Nginx uses add_header with always flag', () => {
    const fix = generateFixForStack({ stack: 'nginx', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('nginx.conf');
    expect(fix.content).toContain('add_header');
    expect(fix.content).toContain('always;');
    expect(fix.content).toContain('more_clear_headers');
  });

  it('Apache uses Header always set in IfModule', () => {
    const fix = generateFixForStack({ stack: 'apache', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('.htaccess');
    expect(fix.content).toContain('<IfModule mod_headers.c>');
    expect(fix.content).toContain('Header always set');
    expect(fix.content).toContain('Header unset');
  });

  it('Caddy uses header block with -prefix for removal', () => {
    const fix = generateFixForStack({ stack: 'caddy', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.fileName).toBe('Caddyfile');
    expect(fix.content).toContain('header {');
    expect(fix.content).toContain('-X-Powered-By');
    expect(fix.content).toContain('-Server');
  });
});

describe('Fix Generators — WAF HOLD Grade', () => {
  it('generates configs but includes WAF notice for HOLD grade', () => {
    const report = createMockReport({
      grade: 'HOLD',
      waf: { detected: true, provider: 'Cloudflare', reason: 'cf-mitigated: challenge', status: 403 },
    });
    const fix = generateFixForStack({
      stack: 'cloudflare',
      cspMode: 'report-only',
      hstsStage: 1,
      report,
    });
    expect(fix.content).toContain('Grade: HOLD');
    expect(fix.warnings.some((w) => w.includes('WAF') || w.includes('challenge'))).toBe(true);
  });
});

describe('Fix Generators — CSP Quality', () => {
  it('includes CSP analyzer notes when present', () => {
    const report = createMockReport();
    const fix = generateFixForStack({ stack: 'cloudflare', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.content).toContain('script-src');
    expect(fix.content).toContain('unsafe-inline');
  });

  it('recommended CSP includes secure baseline directives', () => {
    const report = createMockReport();
    const fix = generateFixForStack({ stack: 'cloudflare', cspMode: 'report-only', hstsStage: 1, report });
    expect(fix.content).toContain("default-src 'self'");
    expect(fix.content).toContain("script-src 'self'");
    expect(fix.content).toContain("frame-ancestors 'none'");
    expect(fix.content).toContain("object-src 'none'");
  });
});