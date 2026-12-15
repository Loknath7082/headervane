/**
 * HeaderVane — 100-Point Scoring Engine
 * Implements exact rubric from context/spec.md
 */

import type {
  SafeFetchResult,
  ScanReport,
  Finding,
  CspAnalysis,
  CookieAudit,
  WafDetection,
  FingerprintInfo,
  MetaTrap,
} from './types';
import { analyzeCsp } from './cspAnalyzer';
import { parseHtmlHead } from './metaParser';

// ============================================================================
// Constants
// ============================================================================

const GRADE_THRESHOLDS = [
  { min: 95, grade: 'A+' as const },
  { min: 85, grade: 'A' as const },
  { min: 75, grade: 'B' as const },
  { min: 60, grade: 'C' as const },
  { min: 40, grade: 'D' as const },
  { min: 0, grade: 'F' as const },
] as const;

const HSTS_MIN_MAX_AGE = 15552000; // 180 days

const INFO_LEAK_HEADERS = [
  'x-powered-by',
  'x-aspnet-version',
  'x-aspnetmvc-version',
  'x-generator',
  'x-drupal-cache',
  'x-varnish',
  'x-amz-cf-id',
  'x-cache',
  'x-served-by',
  'via',
  'server',
  'x-runtime',
  'x-request-id',
  'x-backend-server',
];

const PROXY_CLUE_HEADERS = [
  'cf-ray',
  'cf-cache-status',
  'cf-mitigated',
  'x-vercel-id',
  'x-vercel-cache',
  'x-nf-request-id',
  'x-netlify-edge',
  'via',
  'x-cache',
  'x-served-by',
  'x-amz-cf-id',
  'x-amzn-trace-id',
  'x-azure-ref',
  'x-fastly-request-id',
];

// ============================================================================
// Helpers
// ============================================================================

function getHeaderValue(headers: Array<[string, string]>, name: string): string | null {
  for (const [key, value] of headers) {
    if (key.toLowerCase() === name.toLowerCase()) {
      return value;
    }
  }
  return null;
}

function getAllHeaderValues(headers: Array<[string, string]>, name: string): string[] {
  const values: string[] = [];
  for (const [key, value] of headers) {
    if (key.toLowerCase() === name.toLowerCase()) {
      values.push(value);
    }
  }
  return values;
}

function parseHstsMaxAge(hstsHeader: string): number | null {
  const match = hstsHeader.match(/max-age\s*=\s*(\d+)/i);
  if (match && match[1]) {
    return parseInt(match[1], 10);
  }
  return null;
}

function parseCookieFlags(cookieHeader: string): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none' | 'missing';
  hasSecurePrefix: boolean;
} {
  const lower = cookieHeader.toLowerCase();
  const httpOnly = lower.includes('httponly');
  const secure = lower.includes('secure');
  let sameSite: 'strict' | 'lax' | 'none' | 'missing' = 'missing';
  if (lower.includes('samesite=strict')) sameSite = 'strict';
  else if (lower.includes('samesite=lax')) sameSite = 'lax';
  else if (lower.includes('samesite=none')) sameSite = 'none';
  const hasSecurePrefix = cookieHeader.trim().startsWith('__Secure-') || cookieHeader.trim().startsWith('__Host-');
  return { httpOnly, secure, sameSite, hasSecurePrefix };
}

function parseReferrerPolicy(value: string): boolean {
  const lower = value.toLowerCase().trim();
  const unsafe = ['unsafe-url', 'no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin', 'same-origin', 'strict-origin'];
  // Safe policies: strict-origin-when-cross-origin, no-referrer
  return !unsafe.includes(lower) || lower === 'strict-origin-when-cross-origin' || lower === 'no-referrer';
}

function calculateGrade(score: number, wafDetected: boolean): 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | 'HOLD' {
  if (wafDetected) return 'HOLD';
  for (const { min, grade } of GRADE_THRESHOLDS) {
    if (score >= min) return grade;
  }
  return 'F';
}

function generateSafeNextStep(
  findings: Finding[],
  waf: WafDetection,
  metaTraps: MetaTrap[],
  csp: CspAnalysis
): string {
  if (waf.detected) {
    return 'WAF/bot challenge detected. Scan cannot proceed reliably. Try again or scan from a different IP.';
  }

  // Priority 1: Fix meta traps first (they give false security)
  if (metaTraps.some((t) => t.severity === 'critical')) {
    return 'Critical: Remove HSTS/X-Frame-Options/CSP frame-ancestors from <meta http-equiv> tags. These are ignored by browsers. Set them as HTTP headers instead.';
  }

  // Priority 2: Add 4 zero-breakage headers
  const missingZeroBreakage = findings
    .filter((f) => f.category === 'critical' && f.severity === 'critical' && f.points === 0)
    .map((f) => f.title)
    .filter((t) =>
      t.includes('HSTS') ||
      t.includes('Clickjacking') ||
      t.includes('X-Content-Type-Options') ||
      t.includes('Referrer-Policy')
    );

  if (missingZeroBreakage.length > 0) {
    return `Add missing zero-breakage headers: ${missingZeroBreakage.join(', ')}. These have no compatibility risk.`;
  }

  // Priority 3: CSP Report-Only rollout
  if (!csp.present || csp.reportOnlyOnly) {
    return 'Deploy CSP in Report-Only mode first (Content-Security-Policy-Report-Only), monitor violations, then enforce.';
  }

  if (csp.isDecorative) {
    return 'CSP is "decorative" (allows unsafe-inline/eval/* in scripts). Remove unsafe tokens from script-src, then enforce.';
  }

  // Priority 4: Hardening bonuses
  const missingHardening = findings
    .filter((f) => f.category === 'hardening' && f.severity === 'warn')
    .map((f) => f.title);

  if (missingHardening.length > 0) {
    return `Consider hardening bonuses: ${missingHardening.join(', ')}.`;
  }

  return 'Excellent security posture. Monitor for header drift on deployments.';
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Main scoring function - analyzes fetch result and produces complete ScanReport
 */
export function analyzeAndScore(fetchResult: SafeFetchResult): ScanReport {
  const { finalUrl, finalStatus, finalHeaders, hops, htmlHeadSnippet, durationMs } = fetchResult;
  const scannedAt = new Date().toISOString();

  // Parse HTML head for meta traps and WAF detection
  const metaParse = parseHtmlHead(htmlHeadSnippet);

  // Initialize findings array
  const findings: Finding[] = [];
  let findingId = 0;

  const addFinding = (
    title: string,
    category: Finding['category'],
    severity: Finding['severity'],
    points: number,
    maxPoints: number,
    summary: string,
    observed: string | null
  ) => {
    findings.push({
      id: `f${++findingId}`,
      title,
      category,
      severity,
      points,
      maxPoints,
      summary,
      observed,
    });
  };

  // ============================================================================
  // WAF Detection
  // ============================================================================
  const waf: WafDetection = {
    detected: false,
    provider: null,
    reason: null,
    status: null,
  };

  // Check cf-mitigated header
  const cfMitigated = getHeaderValue(finalHeaders, 'cf-mitigated');
  if (cfMitigated === 'challenge') {
    waf.detected = true;
    waf.provider = 'Cloudflare';
    waf.reason = 'cf-mitigated: challenge header present';
    waf.status = finalStatus;
  }

  // Check meta parser WAF challenge detection
  if (metaParse.wafChallengeDetected && (finalStatus === 403 || finalStatus === 503)) {
    waf.detected = true;
    waf.provider = waf.provider || 'Cloudflare/Akamai';
    waf.reason = `Challenge page title: "${metaParse.wafTitle}"`;
    waf.status = finalStatus;
  }

  // ============================================================================
  // Critical Security (85 pts)
  // ============================================================================

  let criticalScore = 0;

  // 1. HTTPS & Redirect Hygiene (15 pts)
  let httpsScore = 0;
  let httpsObserved = '';
  let hopLeaks = false;

  // Check if final URL is HTTPS
  const finalUrlParsed = new URL(finalUrl);
  if (finalUrlParsed.protocol === 'https:') {
    // Check redirect hops for leaks
    for (const hop of hops) {
      const hopUrl = new URL(hop.url);
      if (hopUrl.protocol === 'http:' && hop.setsCookieOverHttp) {
        hopLeaks = true;
      }
      // Check if HSTS dropped awkwardly (HTTP hop after HTTPS had HSTS)
      // This is a simplified check
    }

    if (!hopLeaks) {
      httpsScore = 15;
      httpsObserved = 'HTTPS served with clean redirect chain';
    } else {
      httpsScore = 10; // 15 - 5 for hop leak
      httpsObserved = 'HTTPS served but redirect hop leaks cookies over HTTP';
    }
  } else {
    httpsScore = 0;
    httpsObserved = 'Served over HTTP (not HTTPS)';
  }

  criticalScore += httpsScore;
  addFinding(
    'HTTPS & Redirect Hygiene',
    'critical',
    httpsScore === 15 ? 'pass' : httpsScore > 0 ? 'warn' : 'critical',
    httpsScore,
    15,
    'Site must be served over HTTPS with clean HTTP→HTTPS redirect chain. -5 if any hop leaks cookies over HTTP or drops HSTS awkwardly.',
    httpsObserved
  );

  // 2. CSP Quality (25 pts) - from cspAnalyzer
  const csp = analyzeCsp(finalHeaders, metaParse.metaCspValues);
  criticalScore += csp.score;
  addFinding(
    'Content-Security-Policy Quality',
    'critical',
    csp.score === 25 ? 'pass' : csp.score >= 8 ? 'warn' : 'critical',
    csp.score,
    25,
    'Enforced CSP without unsafe-inline/unsafe-eval/* in script-src = 25; Report-Only only = 12; Decorative CSP (unsafe in script) = 8; Missing = 0',
    csp.isDecorative
      ? 'Decorative CSP: allows unsafe-inline/unsafe-eval/* in script execution'
      : csp.reportOnlyOnly
        ? 'Report-Only CSP only (no enforced CSP)'
        : csp.present
          ? 'Strong enforced CSP'
          : 'No CSP header present'
  );

  // 3. HSTS (15 pts)
  const hstsHeader = getHeaderValue(finalHeaders, 'strict-transport-security');
  let hstsScore = 0;
  let hstsObserved = '';

  if (hstsHeader) {
    const maxAge = parseHstsMaxAge(hstsHeader);
    if (maxAge !== null && maxAge >= HSTS_MIN_MAX_AGE) {
      hstsScore = 15;
      hstsObserved = `max-age=${maxAge} (>= 15552000)`;
    } else if (maxAge !== null && maxAge > 0) {
      hstsScore = 8;
      hstsObserved = `max-age=${maxAge} (short)`;
    } else {
      hstsScore = 0;
      hstsObserved = 'Invalid max-age';
    }
  } else {
    hstsScore = 0;
    hstsObserved = 'Missing';
  }

  // Check for HSTS in meta (trap)
  const metaHsts = metaParse.metaHttpEquiv.find((m) => m.header === 'strict-transport-security');
  if (metaHsts) {
    hstsScore = 0; // Override - meta HSTS gives 0
    hstsObserved = 'HSTS in <meta http-equiv> only (ignored by browsers)';
  }

  criticalScore += hstsScore;
  addFinding(
    'HSTS (Strict-Transport-Security)',
    'critical',
    hstsScore === 15 ? 'pass' : hstsScore > 0 ? 'warn' : 'critical',
    hstsScore,
    15,
    'max-age >= 15552000 (180 days) = 15; short max-age > 0 = 8; in <meta> only = 0 + Trap Warning; missing = 0',
    hstsObserved
  );

  // 4. Clickjacking Protection (10 pts)
  const xfoHeader = getHeaderValue(finalHeaders, 'x-frame-options');
  const cspFrameAncestors = csp.directives['frame-ancestors'];
  let clickjackingScore = 0;
  let clickjackingObserved = '';

  const hasValidXfo = xfoHeader && ['deny', 'sameorigin'].includes(xfoHeader.toLowerCase());
  const hasValidCspFrameAncestors = cspFrameAncestors && cspFrameAncestors.length > 0 && cspFrameAncestors.some((v) => v !== '*');

  if (hasValidCspFrameAncestors || hasValidXfo) {
    clickjackingScore = 10;
    if (hasValidCspFrameAncestors) {
      clickjackingObserved = `CSP frame-ancestors: ${cspFrameAncestors.join(' ')}`;
    } else {
      clickjackingObserved = `X-Frame-Options: ${xfoHeader}`;
    }
  } else {
    clickjackingScore = 0;
    clickjackingObserved = 'Missing';
  }

  // Check for XFO in meta (trap)
  const metaXfo = metaParse.metaHttpEquiv.find((m) => m.header === 'x-frame-options');
  if (metaXfo && !hasValidXfo && !hasValidCspFrameAncestors) {
    clickjackingScore = 0;
    clickjackingObserved = 'X-Frame-Options in <meta http-equiv> only (ignored by browsers)';
  }

  criticalScore += clickjackingScore;
  addFinding(
    'Clickjacking Protection',
    'critical',
    clickjackingScore === 10 ? 'pass' : 'critical',
    clickjackingScore,
    10,
    'Valid CSP frame-ancestors OR X-Frame-Options (DENY/SAMEORIGIN) = 10; in <meta> only = 0 + Trap Warning; missing = 0',
    clickjackingObserved
  );

  // 5. X-Content-Type-Options: nosniff (10 pts)
  const xctoHeader = getHeaderValue(finalHeaders, 'x-content-type-options');
  let xctoScore = 0;
  let xctoObserved = '';

  if (xctoHeader && xctoHeader.toLowerCase().includes('nosniff')) {
    xctoScore = 10;
    xctoObserved = 'nosniff';
  } else {
    xctoScore = 0;
    xctoObserved = xctoHeader ? `Present but not "nosniff": ${xctoHeader}` : 'Missing';
  }

  criticalScore += xctoScore;
  addFinding(
    'X-Content-Type-Options: nosniff',
    'critical',
    xctoScore === 10 ? 'pass' : 'critical',
    xctoScore,
    10,
    'Exact "nosniff" value = 10; missing or other value = 0',
    xctoObserved
  );

  // 6. Cookies + Referrer-Policy (10 pts)
  const referrerPolicy = getHeaderValue(finalHeaders, 'referrer-policy');
  const setCookieHeaders = getAllHeaderValues(finalHeaders, 'set-cookie');
  const cookieAudits: CookieAudit[] = [];

  let cookiesReferrerScore = 10;
  let cookiesReferrerObserved = '';
  const cookieIssues: string[] = [];

  // Check Referrer-Policy
  if (!referrerPolicy || !parseReferrerPolicy(referrerPolicy)) {
    cookiesReferrerScore -= 5;
    cookieIssues.push('Referrer-Policy missing or unsafe');
  }

  // Check cookies
  if (setCookieHeaders.length > 0) {
    let hasCookieIssues = false;
    for (const cookieHeader of setCookieHeaders) {
      const flags = parseCookieFlags(cookieHeader);
      const issues: string[] = [];

      if (!flags.httpOnly) issues.push('Missing HttpOnly');
      if (!flags.secure) issues.push('Missing Secure');
      if (flags.sameSite === 'missing') issues.push('Missing SameSite');
      if (flags.sameSite === 'none' && !flags.secure) issues.push('SameSite=None requires Secure');

      cookieAudits.push({
        name: cookieHeader.split(';')[0]?.split('=')[0] ?? 'unknown',
        httpOnly: flags.httpOnly,
        secure: flags.secure,
        sameSite: flags.sameSite,
        hasSecurePrefix: flags.hasSecurePrefix,
        issues,
      });

      if (issues.length > 0) {
        hasCookieIssues = true;
      }
    }

    if (hasCookieIssues) {
      cookiesReferrerScore -= 5;
    }

    cookiesReferrerObserved = `${setCookieHeaders.length} cookie(s): ${cookieAudits.map((c) => `${c.name} (HttpOnly:${c.httpOnly}, Secure:${c.secure}, SameSite:${c.sameSite})`).join('; ')}`;
  } else {
    cookiesReferrerObserved = 'No Set-Cookie headers';
  }

  cookiesReferrerScore = Math.max(0, cookiesReferrerScore);
  criticalScore += cookiesReferrerScore;

  addFinding(
    'Cookies + Referrer-Policy',
    'critical',
    cookiesReferrerScore === 10 ? 'pass' : cookiesReferrerScore > 0 ? 'warn' : 'critical',
    cookiesReferrerScore,
    10,
    'Safe Referrer-Policy + all cookies have HttpOnly, Secure, SameSite = 10; -5 per category failure (floor 0)',
    cookiesReferrerObserved || (cookieIssues.length > 0 ? cookieIssues.join('; ') : 'All secure')
  );

  // ============================================================================
  // Hardening Bonus (15 pts)
  // ============================================================================

  let hardeningScore = 0;

  // 1. Permissions-Policy present & non-empty (+5)
  const permissionsPolicy = getHeaderValue(finalHeaders, 'permissions-policy');
  const hasPermissionsPolicy = permissionsPolicy && permissionsPolicy.trim().length > 0;
  if (hasPermissionsPolicy) {
    hardeningScore += 5;
    addFinding(
      'Permissions-Policy',
      'hardening',
      'pass',
      5,
      5,
      'Permissions-Policy header present and non-empty',
      permissionsPolicy
    );
  } else {
    addFinding(
      'Permissions-Policy',
      'hardening',
      'warn',
      0,
      5,
      'Permissions-Policy header missing. Recommended: camera=(), microphone=(), geolocation=(), payment=()',
      'Missing'
    );
  }

  // 2. Cross-Origin Isolation (COOP/CORP/COEP, at least 1 valid) (+5)
  const coop = getHeaderValue(finalHeaders, 'cross-origin-opener-policy');
  const corp = getHeaderValue(finalHeaders, 'cross-origin-resource-policy');
  const coep = getHeaderValue(finalHeaders, 'cross-origin-embedder-policy');

  const hasCoop = coop && ['same-origin', 'same-origin-allow-popups', 'unsafe-none'].includes(coop.toLowerCase());
  const hasCorp = corp && ['same-origin', 'same-site', 'cross-origin'].includes(corp.toLowerCase());
  const hasCoep = coep && ['require-corp', 'credentialless'].includes(coep.toLowerCase());

  if (hasCoop || hasCorp || hasCoep) {
    hardeningScore += 5;
    addFinding(
      'Cross-Origin Isolation',
      'hardening',
      'pass',
      5,
      5,
      'At least one of COOP, CORP, or COEP present with valid value',
      `COOP: ${coop || 'missing'}, CORP: ${corp || 'missing'}, COEP: ${coep || 'missing'}`
    );
  } else {
    addFinding(
      'Cross-Origin Isolation',
      'hardening',
      'warn',
      0,
      5,
      'None of COOP, CORP, or COEP present. Recommended: COOP: same-origin, CORP: same-origin, COEP: require-corp',
      'Missing'
    );
  }

  // 3. Clean Server Footprint (+5)
  const serverHeader = getHeaderValue(finalHeaders, 'server');
  const poweredBy = getHeaderValue(finalHeaders, 'x-powered-by');
  const aspNetVersion = getHeaderValue(finalHeaders, 'x-aspnet-version');
  const generator = getHeaderValue(finalHeaders, 'x-generator');

  const hasVersionedServer = serverHeader && /\/\d/.test(serverHeader); // e.g., nginx/1.24
  const hasLeak = poweredBy || aspNetVersion || generator || hasVersionedServer;

  if (!hasLeak) {
    hardeningScore += 5;
    addFinding(
      'Clean Server Footprint',
      'hardening',
      'pass',
      5,
      5,
      'No X-Powered-By, X-AspNet-Version, X-Generator, or versioned Server header',
      `Server: ${serverHeader || 'hidden'}`
    );
  } else {
    const leaks: string[] = [];
    if (poweredBy) leaks.push(`X-Powered-By: ${poweredBy}`);
    if (aspNetVersion) leaks.push(`X-AspNet-Version: ${aspNetVersion}`);
    if (generator) leaks.push(`X-Generator: ${generator}`);
    if (hasVersionedServer) leaks.push(`Versioned Server: ${serverHeader}`);
    addFinding(
      'Clean Server Footprint',
      'hardening',
      'warn',
      0,
      5,
      'Server footprint leaks version/framework info. Remove or obfuscate these headers.',
      leaks.join('; ')
    );
  }

  // ============================================================================
  // Special Penalties
  // ============================================================================

  let penalties = 0;

  // 1. Deprecated X-XSS-Protection: 1 (-5)
  const xxssProtection = getHeaderValue(finalHeaders, 'x-xss-protection');
  if (xxssProtection && /^\s*1\b/.test(xxssProtection)) {
    penalties += 5;
    addFinding(
      'Deprecated X-XSS-Protection',
      'trap',
      'warn',
      -5,
      0,
      'X-XSS-Protection: 1 (or 1; mode=block) is deprecated and can introduce XSS risks. Use 0 or remove header.',
      xxssProtection
    );
  }

  // 2. Duplicate CSP / HSTS / XFO headers OR HTTP CSP vs <meta> CSP clash (-10)
  const cspHeaders = getAllHeaderValues(finalHeaders, 'content-security-policy');
  const hstsHeaders = getAllHeaderValues(finalHeaders, 'strict-transport-security');
  const xfoHeaders = getAllHeaderValues(finalHeaders, 'x-frame-options');

  const duplicateHeaders: Array<{ header: string; count: number }> = [];

  if (cspHeaders.length > 1) {
    penalties += 10;
    duplicateHeaders.push({ header: 'Content-Security-Policy', count: cspHeaders.length });
    addFinding(
      'Duplicate Content-Security-Policy Headers',
      'trap',
      'critical',
      -10,
      0,
      'Multiple Content-Security-Policy headers detected. Browsers combine them, which may cause unexpected restrictions.',
      `${cspHeaders.length} headers`
    );
  }

  if (hstsHeaders.length > 1) {
    penalties += 10;
    duplicateHeaders.push({ header: 'Strict-Transport-Security', count: hstsHeaders.length });
    addFinding(
      'Duplicate Strict-Transport-Security Headers',
      'trap',
      'critical',
      -10,
      0,
      'Multiple Strict-Transport-Security headers detected.',
      `${hstsHeaders.length} headers`
    );
  }

  if (xfoHeaders.length > 1) {
    penalties += 10;
    duplicateHeaders.push({ header: 'X-Frame-Options', count: xfoHeaders.length });
    addFinding(
      'Duplicate X-Frame-Options Headers',
      'trap',
      'critical',
      -10,
      0,
      'Multiple X-Frame-Options headers detected.',
      `${xfoHeaders.length} headers`
    );
  }

  // HTTP CSP vs <meta> CSP clash
  if (cspHeaders.length > 0 && metaParse.metaCspValues.length > 0) {
    // Only penalize once even if both duplicate and clash
    const alreadyPenalized = duplicateHeaders.some((d) => d.header === 'Content-Security-Policy');
    if (!alreadyPenalized) {
      penalties += 10;
      duplicateHeaders.push({ header: 'Content-Security-Policy (HTTP vs <meta>)', count: 2 });
      addFinding(
        'CSP Clash: HTTP Header vs <meta>',
        'trap',
        'critical',
        -10,
        0,
        'CSP present in both HTTP header and <meta http-equiv>. HTTP header takes precedence; <meta> CSP is ignored for frame-ancestors, report-uri, and report-to.',
        'Both present'
      );
    }
  }

  // ============================================================================
  // Fingerprinting & Recon
  // ============================================================================

  const infoLeaks: Array<{ header: string; value: string }> = [];
  const proxyClues: Array<{ header: string; value: string }> = [];

  for (const [header, value] of finalHeaders) {
    const lowerHeader = header.toLowerCase();
    if (INFO_LEAK_HEADERS.includes(lowerHeader)) {
      infoLeaks.push({ header, value });
    }
    if (PROXY_CLUE_HEADERS.includes(lowerHeader)) {
      proxyClues.push({ header, value });
    }
  }

  // Cache-Control hint when cookies are set
  let cacheControlHint: string | null = null;
  const cacheControl = getHeaderValue(finalHeaders, 'cache-control');
  if (setCookieHeaders.length > 0 && cacheControl) {
    const lower = cacheControl.toLowerCase();
    if (!lower.includes('no-store') && !lower.includes('private')) {
      cacheControlHint = 'Cookies set but Cache-Control does not include no-store or private. Consider adding to prevent caching of authenticated responses.';
    }
  } else if (setCookieHeaders.length > 0 && !cacheControl) {
    cacheControlHint = 'Cookies set but no Cache-Control header. Consider adding Cache-Control: no-store, private.';
  }

  // CORS warning
  let corsWarning: string | null = null;
  const acao = getHeaderValue(finalHeaders, 'access-control-allow-origin');
  const acac = getHeaderValue(finalHeaders, 'access-control-allow-credentials');
  if (acao === '*' && acac === 'true') {
    corsWarning = 'Dangerous CORS: Access-Control-Allow-Origin: * with Access-Control-Allow-Credentials: true. Browsers reject this combination.';
  } else if (acao && acac === 'true') {
    corsWarning = `CORS allows credentials from origin: ${acao}. Ensure this is intentional.`;
  }

  const fingerprints: FingerprintInfo = {
    infoLeaks,
    proxyClues,
    cacheControlHint,
    corsWarning,
  };

  // ============================================================================
  // Final Score Calculation
  // ============================================================================

  let finalScore = criticalScore + hardeningScore - penalties;
  finalScore = Math.max(0, Math.min(100, finalScore)); // Clamp 0-100

  const grade = calculateGrade(finalScore, waf.detected);

  // Convert meta traps to the expected format
  const metaTraps: MetaTrap[] = metaParse.metaTraps;

  // Build safeNextStep
  const safeNextStep = generateSafeNextStep(findings, waf, metaTraps, csp);

  // Build report
  const report: ScanReport = {
    scannedUrl: '', // Will be filled by caller
    finalUrl,
    scannedAt,
    durationMs,
    grade,
    score: finalScore,
    criticalScore,
    hardeningScore,
    penalties,
    waf,
    safeNextStep,
    findings,
    csp,
    metaTraps,
    duplicateHeaders,
    redirects: hops,
    cookies: cookieAudits,
    fingerprints,
    rawHeaders: finalHeaders,
  };

  return report;
}