/**
 * HeaderVane — Stack-Specific Safe Rollout Fix Generators
 * Pure functions only — safe to unit-test in a Node environment.
 */

import type { ScanReport, Finding } from '../../worker/types';

export type StackTarget =
  | 'cloudflare'
  | 'nextjs'
  | 'vercel'
  | 'nginx'
  | 'apache'
  | 'caddy';

export type CspMode = 'report-only' | 'enforce';

export type HstsStage = 1 | 2 | 3;

export interface FixGeneratorOptions {
  /** Target platform/stack */
  stack: StackTarget;
  /** CSP mode: 'report-only' (default, safe) or 'enforce' (production) */
  cspMode: CspMode;
  /** HSTS rollout stage: 1=300s (test), 2=604800s (staging), 3=31536000s (production) */
  hstsStage: HstsStage;
  /** The scan report to base fixes on */
  report: ScanReport;
}

export interface GeneratedFix {
  /** Stack identifier */
  stack: StackTarget;
  /** Human-readable stack name */
  stackName: string;
  /** Configuration file name */
  fileName: string;
  /** Generated configuration content */
  content: string;
  /** Warnings/caveats for the user */
  warnings: string[];
}

/** HSTS max-age values for each stage (in seconds) */
const HSTS_MAX_AGE_BY_STAGE: Record<HstsStage, number> = {
  1: 300, // 5 minutes — safe test
  2: 604800, // 7 days — staging/canary
  3: 31536000, // 1 year — production
};

/** HSTS includeSubDomains and preload only for stage 3 */
function getHstsDirectives(stage: HstsStage): string {
  const maxAge = HSTS_MAX_AGE_BY_STAGE[stage];
  let directives = `max-age=${maxAge}`;
  if (stage >= 2) directives += '; includeSubDomains';
  if (stage === 3) directives += '; preload';
  return directives;
}

/** Build CSP header name based on mode */
function getCspHeaderName(mode: CspMode): string {
  return mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
}

/** Extract missing/weak headers from the report that need fixing */
function getHeadersNeedingFix(report: ScanReport): {
  weakCritical: Finding[];
  metaTraps: string[];
  deprecatedHeaders: string[];
} {
  const weakCritical = report.findings.filter(
    (f) => f.category === 'critical' && f.severity === 'warn'
  );

  const metaTraps = report.metaTraps.map((t) => `${t.header}: ${t.reason}`);
  const deprecatedHeaders = report.findings
    .filter((f) => f.id.includes('x-xss-protection') || f.observed?.includes('X-XSS-Protection'))
    .map((f) => f.title);

  return { weakCritical, metaTraps, deprecatedHeaders };
}

/** Build a recommended CSP policy based on the scanned site's CSP analysis */
function buildRecommendedCsp(report: ScanReport, _mode: CspMode): string {
  const csp = report.csp;
  const directives: string[] = [];

  // Start with a secure baseline
  directives.push("default-src 'self'");
  directives.push("script-src 'self'");
  directives.push("style-src 'self' 'unsafe-inline'"); // Allow inline styles for Tailwind/etc
  directives.push("img-src 'self' data:");
  directives.push("font-src 'self'");
  directives.push("connect-src 'self'");
  directives.push("frame-ancestors 'none'");
  directives.push("base-uri 'self'");
  directives.push("form-action 'self'");
  directives.push("object-src 'none'");

  // If the site has a CSP, try to preserve legitimate directives that are safe
  if (csp.present && csp.directives) {
    for (const [directive, values] of Object.entries(csp.directives)) {
      // Skip directives we already set with secure defaults
      const skipDirectives = [
        'default-src',
        'script-src',
        'style-src',
        'img-src',
        'font-src',
        'connect-src',
        'frame-ancestors',
        'base-uri',
        'form-action',
        'object-src',
      ];
      if (skipDirectives.includes(directive)) continue;

      // Only add if values don't contain unsafe patterns
      const hasUnsafe = values.some(
        (v) => v.includes("'unsafe-inline'") || v.includes("'unsafe-eval'") || v === '*'
      );
      if (!hasUnsafe && values.length > 0) {
        directives.push(`${directive} ${values.join(' ')}`);
      }
    }
  }

  return directives.join('; ');
}

/** Generate Cloudflare _headers format */
function generateCloudflareHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '# HeaderVane Safe Rollout Config — Cloudflare _headers',
    `# Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    `# Grade: ${report.grade} (${report.score}/100)`,
    `# CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    `# HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    '',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('# ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('# A misconfigured CSP will break scripts, styles, and resources on your site.');
    lines.push('');
  }
  if (options.hstsStage === 3) {
    lines.push('# ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('# This is irreversible without browser vendor intervention. Ensure all subdomains support HTTPS.');
    lines.push('');
  }
  if (metaTraps.length > 0) {
    lines.push('# ⚠️ NOTE: The following <meta http-equiv> traps were detected and are IGNORED by browsers:');
    for (const trap of metaTraps) lines.push(`#   - ${trap}`);
    lines.push('# Fix these by moving the directives to actual HTTP response headers.');
    lines.push('');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('# ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`#   - ${h}`);
    lines.push('');
  }

  // CSP
  lines.push(`  ${cspHeaderName}: ${recommendedCsp}`);

  // HSTS
  lines.push(`  Strict-Transport-Security: ${hstsValue}`);

  // X-Frame-Options
  lines.push(`  X-Frame-Options: DENY`);

  // X-Content-Type-Options
  lines.push(`  X-Content-Type-Options: nosniff`);

  // Referrer-Policy
  lines.push(`  Referrer-Policy: strict-origin-when-cross-origin`);

  // Permissions-Policy (hardening)
  lines.push(
    `  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()`
  );

  // Cross-Origin Isolation (hardening)
  lines.push(`  Cross-Origin-Opener-Policy: same-origin`);
  lines.push(`  Cross-Origin-Resource-Policy: same-origin`);
  lines.push(`  Cross-Origin-Embedder-Policy: require-corp`);

  // Remove info-leak headers (Cloudflare doesn't support header removal in _headers, but we note it)
  lines.push(`  # X-Powered-By: (remove at origin — Cloudflare _headers cannot unset)`);
  lines.push(`  # Server: (remove at origin — Cloudflare _headers cannot unset)`);

  // Duplicate header handling note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`# ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`#   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`# Ensure only one source sets each header.`);
  }

  return {
    stack: 'cloudflare',
    stackName: 'Cloudflare (_headers)',
    fileName: '_headers',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Generate Next.js next.config.ts headers format */
function generateNextjsHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '/**',
    ' * HeaderVane Safe Rollout Config — Next.js next.config.ts',
    ` * Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    ` * Grade: ${report.grade} (${report.score}/100)`,
    ` * CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    ` * HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    ' */',
    '',
    'import type { NextConfig } from "next";',
    '',
    'const nextConfig: NextConfig = {',
    '  async headers() {',
    '    return [',
    '      {',
    '        source: "/:path*",',
    '        headers: [',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('          // ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('          // A misconfigured CSP will break scripts, styles, and resources on your site.');
  }
  if (options.hstsStage === 3) {
    lines.push('          // ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('          // This is irreversible without browser vendor intervention.');
  }
  if (metaTraps.length > 0) {
    lines.push('          // ⚠️ NOTE: <meta http-equiv> traps detected (ignored by browsers):');
    for (const trap of metaTraps) lines.push(`          //   - ${trap}`);
    lines.push('          // Fix by moving directives to actual HTTP response headers.');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('          // ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`          //   - ${h}`);
  }

  // CSP
  lines.push(`          { key: "${cspHeaderName}", value: "${recommendedCsp.replace(/"/g, '\\"')}" },`);

  // HSTS
  lines.push(`          { key: "Strict-Transport-Security", value: "${hstsValue}" },`);

  // X-Frame-Options
  lines.push(`          { key: "X-Frame-Options", value: "DENY" },`);

  // X-Content-Type-Options
  lines.push(`          { key: "X-Content-Type-Options", value: "nosniff" },`);

  // Referrer-Policy
  lines.push(`          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },`);

  // Permissions-Policy
  lines.push(
    `          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()" },`
  );

  // Cross-Origin Isolation
  lines.push(`          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },`);
  lines.push(`          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },`);
  lines.push(`          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },`);

  // Note about removing info-leak headers
  lines.push(`          // Note: X-Powered-By, Server — remove at origin (Next.js: disable poweredByHeader)`);
  lines.push(`          // Next.js: add poweredByHeader: false to nextConfig to remove X-Powered-By`);

  // Duplicate header note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`          // ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`          //   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`          // Ensure only one source sets each header.`);
  }

  lines.push('        ],');
  lines.push('      },');
  lines.push('    ];');
  lines.push('  },');
  lines.push('  // Disable X-Powered-By header (info leak)');
  lines.push('  poweredByHeader: false,');
  lines.push('};');
  lines.push('');
  lines.push('export default nextConfig;');

  return {
    stack: 'nextjs',
    stackName: 'Next.js (next.config.ts)',
    fileName: 'next.config.ts',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Generate Vercel vercel.json headers format */
function generateVercelHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '{',
    '  // HeaderVane Safe Rollout Config — Vercel vercel.json',
    `  // Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    `  // Grade: ${report.grade} (${report.score}/100)`,
    `  // CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    `  // HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    '  "headers": [',
    '    {',
    '      "source": "/(.*)",',
    '      "headers": [',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('        // ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('        // A misconfigured CSP will break scripts, styles, and resources on your site.');
  }
  if (options.hstsStage === 3) {
    lines.push('        // ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('        // This is irreversible without browser vendor intervention.');
  }
  if (metaTraps.length > 0) {
    lines.push('        // ⚠️ NOTE: <meta http-equiv> traps detected (ignored by browsers):');
    for (const trap of metaTraps) lines.push(`        //   - ${trap}`);
    lines.push('        // Fix by moving directives to actual HTTP response headers.');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('        // ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`        //   - ${h}`);
  }

  // CSP
  lines.push(
    `        { "key": "${cspHeaderName}", "value": "${recommendedCsp.replace(/"/g, '\\"')}" },`
  );

  // HSTS
  lines.push(`        { "key": "Strict-Transport-Security", "value": "${hstsValue}" },`);

  // X-Frame-Options
  lines.push(`        { "key": "X-Frame-Options", "value": "DENY" },`);

  // X-Content-Type-Options
  lines.push(`        { "key": "X-Content-Type-Options", "value": "nosniff" },`);

  // Referrer-Policy
  lines.push(`        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },`);

  // Permissions-Policy
  lines.push(
    `        { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()" },`
  );

  // Cross-Origin Isolation
  lines.push(`        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },`);
  lines.push(`        { "key": "Cross-Origin-Resource-Policy", "value": "same-origin" },`);
  lines.push(`        { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" },`);

  // Note about removing info-leak headers
  lines.push(`        // Note: X-Powered-By, Server — remove at origin`);

  // Duplicate header note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`        // ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`        //   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`        // Ensure only one source sets each header.`);
  }

  lines.push('      ]');
  lines.push('    }');
  lines.push('  ]');
  lines.push('}');

  return {
    stack: 'vercel',
    stackName: 'Vercel (vercel.json)',
    fileName: 'vercel.json',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Generate Nginx nginx.conf format */
function generateNginxHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '# HeaderVane Safe Rollout Config — Nginx nginx.conf',
    `# Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    `# Grade: ${report.grade} (${report.score}/100)`,
    `# CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    `# HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    '',
    '# Add inside a server {} or location {} block:',
    '',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('# ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('# A misconfigured CSP will break scripts, styles, and resources on your site.');
    lines.push('');
  }
  if (options.hstsStage === 3) {
    lines.push('# ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('# This is irreversible without browser vendor intervention. Ensure all subdomains support HTTPS.');
    lines.push('');
  }
  if (metaTraps.length > 0) {
    lines.push('# ⚠️ NOTE: The following <meta http-equiv> traps were detected and are IGNORED by browsers:');
    for (const trap of metaTraps) lines.push(`#   - ${trap}`);
    lines.push('# Fix these by moving the directives to actual HTTP response headers.');
    lines.push('');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('# ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`#   - ${h}`);
    lines.push('');
  }

  // CSP — use add_header with always flag
  lines.push(`add_header ${cspHeaderName} "${recommendedCsp.replace(/"/g, '\\"')}" always;`);

  // HSTS
  lines.push(`add_header Strict-Transport-Security "${hstsValue}" always;`);

  // X-Frame-Options
  lines.push(`add_header X-Frame-Options "DENY" always;`);

  // X-Content-Type-Options
  lines.push(`add_header X-Content-Type-Options "nosniff" always;`);

  // Referrer-Policy
  lines.push(`add_header Referrer-Policy "strict-origin-when-cross-origin" always;`);

  // Permissions-Policy
  lines.push(
    `add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()" always;`
  );

  // Cross-Origin Isolation
  lines.push(`add_header Cross-Origin-Opener-Policy "same-origin" always;`);
  lines.push(`add_header Cross-Origin-Resource-Policy "same-origin" always;`);
  lines.push(`add_header Cross-Origin-Embedder-Policy "require-corp" always;`);

  // Remove info-leak headers
  lines.push(`# Remove info-leak headers:`);
  lines.push(`more_clear_headers "X-Powered-By";  # Requires headers-more-nginx-module`);
  lines.push(`more_clear_headers "Server";       # Requires headers-more-nginx-module`);
  lines.push(`# Or in nginx.conf: server_tokens off;  # Hides version in Server header`);

  // Duplicate header note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`# ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`#   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`# Ensure only one source sets each header.`);
  }

  return {
    stack: 'nginx',
    stackName: 'Nginx (nginx.conf)',
    fileName: 'nginx.conf',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Generate Apache .htaccess format */
function generateApacheHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '# HeaderVane Safe Rollout Config — Apache .htaccess',
    `# Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    `# Grade: ${report.grade} (${report.score}/100)`,
    `# CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    `# HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    '',
    '<IfModule mod_headers.c>',
    '',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('  # ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('  # A misconfigured CSP will break scripts, styles, and resources on your site.');
    lines.push('');
  }
  if (options.hstsStage === 3) {
    lines.push('  # ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('  # This is irreversible without browser vendor intervention. Ensure all subdomains support HTTPS.');
    lines.push('');
  }
  if (metaTraps.length > 0) {
    lines.push('  # ⚠️ NOTE: The following <meta http-equiv> traps were detected and are IGNORED by browsers:');
    for (const trap of metaTraps) lines.push(`  #   - ${trap}`);
    lines.push('  # Fix these by moving the directives to actual HTTP response headers.');
    lines.push('');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('  # ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`  #   - ${h}`);
    lines.push('');
  }

  // CSP
  lines.push(`  Header always set ${cspHeaderName} "${recommendedCsp.replace(/"/g, '\\"')}"`);

  // HSTS
  lines.push(`  Header always set Strict-Transport-Security "${hstsValue}"`);

  // X-Frame-Options
  lines.push(`  Header always set X-Frame-Options "DENY"`);

  // X-Content-Type-Options
  lines.push(`  Header always set X-Content-Type-Options "nosniff"`);

  // Referrer-Policy
  lines.push(`  Header always set Referrer-Policy "strict-origin-when-cross-origin"`);

  // Permissions-Policy
  lines.push(
    `  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()"`
  );

  // Cross-Origin Isolation
  lines.push(`  Header always set Cross-Origin-Opener-Policy "same-origin"`);
  lines.push(`  Header always set Cross-Origin-Resource-Policy "same-origin"`);
  lines.push(`  Header always set Cross-Origin-Embedder-Policy "require-corp"`);

  // Remove info-leak headers
  lines.push(`  # Remove info-leak headers:`);
  lines.push(`  Header unset X-Powered-By`);
  lines.push(`  Header unset Server`);
  lines.push(`  # In httpd.conf: ServerTokens Prod; ServerSignature Off`);

  // Duplicate header note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`  # ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`  #   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`  # Ensure only one source sets each header.`);
  }

  lines.push('');
  lines.push('</IfModule>');

  return {
    stack: 'apache',
    stackName: 'Apache (.htaccess)',
    fileName: '.htaccess',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Generate Caddy Caddyfile format */
function generateCaddyHeaders(report: ScanReport, options: FixGeneratorOptions): GeneratedFix {
  const { metaTraps, deprecatedHeaders } = getHeadersNeedingFix(report);
  const cspHeaderName = getCspHeaderName(options.cspMode);
  const hstsValue = getHstsDirectives(options.hstsStage);
  const recommendedCsp = buildRecommendedCsp(report, options.cspMode);

  const lines: string[] = [
    '# HeaderVane Safe Rollout Config — Caddy Caddyfile',
    `# Generated for ${report.scannedUrl} on ${new Date().toISOString()}`,
    `# Grade: ${report.grade} (${report.score}/100)`,
    `# CSP Mode: ${options.cspMode === 'report-only' ? 'Report-Only (Safe Default)' : 'Enforce'}`,
    `# HSTS Stage: ${options.hstsStage} (${HSTS_MAX_AGE_BY_STAGE[options.hstsStage]}s)`,
    '',
    '# Add inside your site block:',
    '',
  ];

  // Add warnings as comments
  if (options.cspMode === 'enforce') {
    lines.push('# ⚠️ CAUTION: CSP is set to ENFORCE mode. Test thoroughly in Report-Only first!');
    lines.push('# A misconfigured CSP will break scripts, styles, and resources on your site.');
    lines.push('');
  }
  if (options.hstsStage === 3) {
    lines.push('# ⚠️ CAUTION: HSTS Stage 3 includes `includeSubDomains; preload`.');
    lines.push('# This is irreversible without browser vendor intervention. Ensure all subdomains support HTTPS.');
    lines.push('');
  }
  if (metaTraps.length > 0) {
    lines.push('# ⚠️ NOTE: The following <meta http-equiv> traps were detected and are IGNORED by browsers:');
    for (const trap of metaTraps) lines.push(`#   - ${trap}`);
    lines.push('# Fix these by moving the directives to actual HTTP response headers.');
    lines.push('');
  }
  if (deprecatedHeaders.length > 0) {
    lines.push('# ⚠️ NOTE: Deprecated headers detected (should be removed):');
    for (const h of deprecatedHeaders) lines.push(`#   - ${h}`);
    lines.push('');
  }

  // Caddy uses header directive
  lines.push(`header {`);
  lines.push(`  ${cspHeaderName} "${recommendedCsp.replace(/"/g, '\\"')}"`);
  lines.push(`  Strict-Transport-Security "${hstsValue}"`);
  lines.push(`  X-Frame-Options "DENY"`);
  lines.push(`  X-Content-Type-Options "nosniff"`);
  lines.push(`  Referrer-Policy "strict-origin-when-cross-origin"`);
  lines.push(
    `  Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), accelerometer=(), gyroscope=(), magnetometer=()"`
  );
  lines.push(`  Cross-Origin-Opener-Policy "same-origin"`);
  lines.push(`  Cross-Origin-Resource-Policy "same-origin"`);
  lines.push(`  Cross-Origin-Embedder-Policy "require-corp"`);
  lines.push(`  # Remove info-leak headers:`);
  lines.push(`  -X-Powered-By`);
  lines.push(`  -Server`);
  lines.push(`}`);

  // Duplicate header note
  if (report.duplicateHeaders.length > 0) {
    lines.push(`# ⚠️ NOTE: Duplicate headers detected on target:`);
    for (const dup of report.duplicateHeaders) {
      lines.push(`#   - ${dup.header} (${dup.count} copies)`);
    }
    lines.push(`# Ensure only one source sets each header.`);
  }

  return {
    stack: 'caddy',
    stackName: 'Caddy (Caddyfile)',
    fileName: 'Caddyfile',
    content: lines.join('\n'),
    warnings: [
      options.cspMode === 'enforce'
        ? 'CSP Enforce mode may break site functionality — test in Report-Only first'
        : null,
      options.hstsStage === 3
        ? 'HSTS Stage 3 (preload) is irreversible — ensure all subdomains support HTTPS'
        : null,
      metaTraps.length > 0 ? 'Meta http-equiv traps detected — move to HTTP headers' : null,
      deprecatedHeaders.length > 0 ? 'Deprecated X-XSS-Protection header detected — remove it' : null,
      report.duplicateHeaders.length > 0
        ? 'Duplicate headers detected — ensure single source per header'
        : null,
      report.grade === 'HOLD'
        ? 'WAF/bot challenge detected — grading on hold; fix WAF config before deploying fixes'
        : null,
    ].filter(Boolean) as string[],
  };
}

/** Main entry point: generate fix for a specific stack */
export function generateFixForStack(options: FixGeneratorOptions): GeneratedFix {
  const { report } = options;
  switch (options.stack) {
    case 'cloudflare':
      return generateCloudflareHeaders(report, options);
    case 'nextjs':
      return generateNextjsHeaders(report, options);
    case 'vercel':
      return generateVercelHeaders(report, options);
    case 'nginx':
      return generateNginxHeaders(report, options);
    case 'apache':
      return generateApacheHeaders(report, options);
    case 'caddy':
      return generateCaddyHeaders(report, options);
    default:
      throw new Error(`Unknown stack: ${(options as FixGeneratorOptions).stack}`);
  }
}

/** Generate fixes for all 6 stacks */
export function generateAllFixes(report: ScanReport, options: Omit<FixGeneratorOptions, 'stack'>): GeneratedFix[] {
  const stacks: StackTarget[] = ['cloudflare', 'nextjs', 'vercel', 'nginx', 'apache', 'caddy'];
  return stacks.map((stack) => generateFixForStack({ ...options, stack, report }));
}

/** Get default safe options */
export function getDefaultFixOptions(): Omit<FixGeneratorOptions, 'stack' | 'report'> {
  return {
    cspMode: 'report-only',
    hstsStage: 1,
  };
}

/** Stack metadata for UI */
export const STACK_META: Record<StackTarget, { name: string; fileName: string; description: string }> = {
  cloudflare: {
    name: 'Cloudflare (_headers)',
    fileName: '_headers',
    description: 'Cloudflare Pages / Workers static header rules',
  },
  nextjs: {
    name: 'Next.js (next.config.ts)',
    fileName: 'next.config.ts',
    description: 'Next.js async headers() configuration',
  },
  vercel: {
    name: 'Vercel (vercel.json)',
    fileName: 'vercel.json',
    description: 'Vercel project header configuration',
  },
  nginx: {
    name: 'Nginx (nginx.conf)',
    fileName: 'nginx.conf',
    description: 'Nginx add_header directives (requires headers-more for removal)',
  },
  apache: {
    name: 'Apache (.htaccess)',
    fileName: '.htaccess',
    description: 'Apache mod_headers Header directives',
  },
  caddy: {
    name: 'Caddy (Caddyfile)',
    fileName: 'Caddyfile',
    description: 'Caddy header directive block',
  },
};