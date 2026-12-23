/**
 * HeaderVane — Shared TypeScript types & Zod schemas
 * Zero-log privacy: no URLs, domains, IPs, or headers in types
 */

// Cloudflare Workers environment bindings
export interface Env {
  ASSETS: Fetcher;
  RATE_LIMIT_WINDOW_MS: string;
  RATE_LIMIT_MAX_REQUESTS: string;
  RATE_LIMIT_SALT?: string;
  FETCH_TIMEOUT_MS: string;
  MAX_REDIRECT_HOPS: string;
  MAX_HTML_READ_BYTES: string;
  FETCH_IMPL?: typeof fetch;
}



export type ScanErrorCode =
  | 'INVALID_URL'
  | 'SSRF_BLOCKED'
  | 'TOO_MANY_REDIRECTS'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'RATE_LIMITED';

export type SsrfValidationResult =
  | { ok: true; url: URL }
  | { ok: false; code: 'INVALID_URL' | 'SSRF_BLOCKED'; reason: string };

export interface RedirectHop {
  url: string;
  status: number;
  location: string | null;
  headers: Array<[string, string]>;
  hasHsts: boolean;
  setsCookieOverHttp: boolean;
}

export interface SafeFetchResult {
  finalUrl: string;
  finalStatus: number;
  finalHeaders: Array<[string, string]>;
  hops: RedirectHop[];
  htmlHeadSnippet: string | null;
  contentType: string | null;
  durationMs: number;
  errorCode?: ScanErrorCode;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export interface ScanRequest {
  url: string;
}

export interface ScanResponse {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  categories: Record<string, { score: number; max: number; findings: string[] }>;
  error?: ScanErrorCode;
}

// ============================================================================
// M3: Deep Analyzers & 100-Point Scoring Engine Types
// ============================================================================

/** Meta http-equiv trap finding */
export interface MetaTrap {
  header: string;
  value: string;
  reason: string;
  severity: 'critical' | 'warn';
}

/** CSP Analysis result */
export interface CspAnalysis {
  present: boolean;
  reportOnlyOnly: boolean;
  isDecorative: boolean;
  directives: Record<string, string[]>;
  issues: string[];
  score: number;
  maxScore: 25;
}

/** Cookie audit result */
export interface CookieAudit {
  name: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'strict' | 'lax' | 'none' | 'missing';
  hasSecurePrefix: boolean;
  issues: string[];
}

/** WAF Detection result */
export interface WafDetection {
  detected: boolean;
  provider: string | null;
  reason: string | null;
  status: number | null;
}

/** Individual finding in the scan report */
export interface Finding {
  id: string;
  title: string;
  category: 'critical' | 'hardening' | 'trap' | 'info';
  severity: 'pass' | 'warn' | 'critical';
  points: number;
  maxPoints: number;
  summary: string;
  observed: string | null;
}

/** Fingerprint information */
export interface FingerprintInfo {
  infoLeaks: Array<{ header: string; value: string }>;
  proxyClues: Array<{ header: string; value: string }>;
  cacheControlHint: string | null;
  corsWarning: string | null;
}

/** Complete scan report */
export interface ScanReport {
  scannedUrl: string;
  finalUrl: string;
  scannedAt: string;
  durationMs: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | 'HOLD';
  score: number;
  criticalScore: number;
  hardeningScore: number;
  penalties: number;
  waf: WafDetection;
  safeNextStep: string;
  findings: Finding[];
  csp: CspAnalysis;
  metaTraps: MetaTrap[];
  duplicateHeaders: Array<{ header: string; count: number }>;
  redirects: RedirectHop[];
  cookies: CookieAudit[];
  fingerprints: FingerprintInfo;
  rawHeaders: Array<[string, string]>;
}