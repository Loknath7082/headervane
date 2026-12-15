/**
 * HeaderVane — Interactive Safe CSP Builder (Pure Utilities)
 * 100% client-side, zero network calls.
 * Strict baseline + 6 curated presets + custom origin editor + strength meter.
 */

// ============================================================================
// Types
// ============================================================================

/** CSP directive names we manage */
export type CspDirective =
  | 'default-src'
  | 'script-src'
  | 'style-src'
  | 'img-src'
  | 'connect-src'
  | 'font-src'
  | 'frame-src'
  | 'object-src'
  | 'base-uri'
  | 'frame-ancestors'
  | 'form-action';

/** Complete CSP policy state */
export interface CspPolicy {
  directives: Map<CspDirective, Set<string>>;
  presets: Set<string>; // preset IDs that are active
  customOrigins: Map<CspDirective, Set<string>>; // user-added origins per directive
  mode: 'report-only' | 'enforce';
}

/** Preset definition */
export interface CspPreset {
  id: string;
  name: string;
  description: string;
  lastVerified: string; // e.g., "Dec 2026"
  adds: Record<CspDirective, string[]>;
  warning?: string;
}

/** Strength meter result */
export interface CspStrength {
  level: 'strong' | 'moderate' | 'weak';
  label: 'Strong' | 'Moderate' | 'Decorative / Weak';
  color: 'pass' | 'warn' | 'critical';
  reasons: string[];
}

/** Directive groups for UI */
export const DIRECTIVE_GROUPS: Record<string, CspDirective[]> = {
  'Script & Style': ['script-src', 'style-src'],
  'Resources': ['img-src', 'font-src', 'connect-src'],
  'Frames & Navigation': ['frame-src', 'frame-ancestors', 'form-action', 'base-uri'],
  'Hardening': ['default-src', 'object-src'],
};

// ============================================================================
// Strict Baseline (immutable foundation)
// ============================================================================

const STRICT_BASELINE: Readonly<Record<CspDirective, readonly string[]>> = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'font-src': ["'self'"],
  'frame-src': ["'none'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'frame-ancestors': ["'none'"],
  'form-action': ["'self'"],
};

// ============================================================================
// 6 Curated Presets (v1.2 — Last Verified: Dec 2026)
// ============================================================================

export const CSP_PRESETS: readonly CspPreset[] = [
  {
    id: 'strict-static',
    name: 'Strict Static / SPA',
    description: 'Self-only baseline — no external origins. Best for static sites and SPAs with no third-party scripts.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': [],
      'style-src': [],
      'img-src': [],
      'connect-src': [],
      'font-src': [],
      'frame-src': [],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
  },
  {
    id: 'nextjs-react',
    name: 'Next.js / Modern React',
    description: 'Allows inline styles (required by React/Next.js CSS-in-JS) and eval for dev tools. Production should use nonce/hash.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': ["'unsafe-eval'"],
      'style-src': ["'unsafe-inline'"],
      'img-src': [],
      'connect-src': [],
      'font-src': [],
      'frame-src': [],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
    warning: 'Adds \'unsafe-eval\' and \'unsafe-inline\' for styles — weakens CSP. Use nonces/hashes in production.',
  },
  {
    id: 'stripe',
    name: 'Stripe Checkout & Elements',
    description: 'Required origins for Stripe.js, Checkout, and Elements. Does NOT include unsafe-inline.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': ['https://js.stripe.com', 'https://hooks.stripe.com'],
      'style-src': [],
      'img-src': ['https://js.stripe.com', 'https://hooks.stripe.com'],
      'connect-src': ['https://api.stripe.com', 'https://m.stripe.network', 'https://js.stripe.com', 'https://hooks.stripe.com'],
      'font-src': [],
      'frame-src': ['https://js.stripe.com', 'https://hooks.stripe.com'],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
  },
  {
    id: 'google-analytics',
    name: 'Google Analytics / Tag Manager',
    description: 'GTM container + GA4 measurement. Uses strict origins — no unsafe-inline.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': ['https://www.googletagmanager.com', 'https://www.google-analytics.com'],
      'style-src': [],
      'img-src': ['https://www.google-analytics.com', 'https://stats.g.doubleclick.net', 'https://region1.google-analytics.com'],
      'connect-src': ['https://www.google-analytics.com', 'https://region1.google-analytics.com', 'https://analytics.google.com'],
      'font-src': [],
      'frame-src': [],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
  },
  {
    id: 'cloudflare-turnstile',
    name: 'Cloudflare Turnstile',
    description: 'Turnstile challenge widget and verification endpoint.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': ['https://challenges.cloudflare.com'],
      'style-src': [],
      'img-src': ['https://challenges.cloudflare.com'],
      'connect-src': ['https://challenges.cloudflare.com'],
      'font-src': [],
      'frame-src': ['https://challenges.cloudflare.com'],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
  },
  {
    id: 'youtube-embed',
    name: 'YouTube Privacy-Enhanced Embeds',
    description: 'www.youtube-nocookie.com for privacy-enhanced embeds. Thumbnail domain included.',
    lastVerified: 'Dec 2026',
    adds: {
      'default-src': [],
      'script-src': ['https://www.youtube-nocookie.com'],
      'style-src': [],
      'img-src': ['https://i.ytimg.com'],
      'connect-src': [],
      'font-src': [],
      'frame-src': ['https://www.youtube-nocookie.com'],
      'object-src': [],
      'base-uri': [],
      'frame-ancestors': [],
      'form-action': [],
    },
  },
];

// ============================================================================
// Initial State
// ============================================================================

export function createInitialPolicy(): CspPolicy {
  const directives = new Map<CspDirective, Set<string>>();
  for (const [dir, values] of Object.entries(STRICT_BASELINE)) {
    directives.set(dir as CspDirective, new Set(values));
  }
  return {
    directives,
    presets: new Set(['strict-static']), // Strict Static is the default baseline
    customOrigins: new Map(),
    mode: 'report-only',
  };
}

// ============================================================================
// Preset Operations
// ============================================================================

export function applyPreset(policy: CspPolicy, presetId: string, enable: boolean): CspPolicy {
  const preset = CSP_PRESETS.find((p) => p.id === presetId);
  if (!preset) return policy;

  const newPolicy = clonePolicy(policy);

  if (enable) {
    newPolicy.presets.add(presetId);
    for (const [directive, origins] of Object.entries(preset.adds)) {
      const dir = directive as CspDirective;
      const set = newPolicy.directives.get(dir) ?? new Set();
      for (const origin of origins) {
        set.add(origin);
      }
      newPolicy.directives.set(dir, set);
    }
  } else {
    newPolicy.presets.delete(presetId);
    // Rebuild from baseline + all other active presets
    rebuildFromBaselineAndPresets(newPolicy);
  }

  return newPolicy;
}

function rebuildFromBaselineAndPresets(policy: CspPolicy): void {
  // Reset to baseline
  for (const [dir, values] of Object.entries(STRICT_BASELINE)) {
    policy.directives.set(dir as CspDirective, new Set(values));
  }
  policy.customOrigins.clear();

  // Re-apply all active presets
  for (const presetId of policy.presets) {
    const preset = CSP_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      for (const [directive, origins] of Object.entries(preset.adds)) {
        const dir = directive as CspDirective;
        const set = policy.directives.get(dir) ?? new Set();
        for (const origin of origins) {
          set.add(origin);
        }
        policy.directives.set(dir, set);
      }
    }
  }

  // Re-apply custom origins
  for (const [directive, origins] of policy.customOrigins) {
    const set = policy.directives.get(directive) ?? new Set();
    for (const origin of origins) {
      set.add(origin);
    }
    policy.directives.set(directive, set);
  }
}

function clonePolicy(policy: CspPolicy): CspPolicy {
  const directives = new Map<CspDirective, Set<string>>();
  for (const [k, v] of policy.directives) {
    directives.set(k, new Set(v));
  }
  const customOrigins = new Map<CspDirective, Set<string>>();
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

// ============================================================================
// Custom Origin Operations
// ============================================================================

/** Validation result for a custom origin */
export interface OriginValidation {
  valid: boolean;
  warning?: string;
  error?: string;
}

/** Validate a single origin value for a directive */
export function validateOrigin(directive: CspDirective, value: string): OriginValidation {
  const trimmed = value.trim();
  if (!trimmed) return { valid: false, error: 'Empty value' };

  // Protocol check
  if (trimmed.startsWith('http://') && !trimmed.startsWith('http://localhost')) {
    return { valid: false, error: 'Insecure http:// origin — use https://' };
  }

  // Dangerous wildcards
  if (trimmed === '*' || trimmed === "'unsafe-inline'" || trimmed === "'unsafe-eval'") {
    let warning = '';
    if (trimmed === "'unsafe-inline'" && directive === 'script-src') {
      warning = '⚠️ \'unsafe-inline\' in script-src defeats CSP — use nonce/hash instead';
    } else if (trimmed === "'unsafe-eval'") {
      warning = '⚠️ \'unsafe-eval\' allows arbitrary code execution';
    } else if (trimmed === '*') {
      warning = '⚠️ Wildcard (*) allows any origin — defeats CSP purpose';
    }
    return { valid: true, warning };
  }

  // Nonce/hash format check
  if (trimmed.startsWith("'nonce-") || trimmed.startsWith("'sha") || trimmed.startsWith("'sha256-") || trimmed.startsWith("'sha384-") || trimmed.startsWith("'sha512-")) {
    return { valid: true };
  }

  // Keywords
  if (["'self'", "'none'", "'strict-dynamic'", "'report-sample'"].includes(trimmed)) {
    return { valid: true };
  }

  // Host-based origin (https://host or https://host:port)
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { valid: false, error: 'Only http/https protocols allowed' };
    }
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]') {
      // Allow localhost for dev
      return { valid: true };
    }
    // Basic hostname validation
    if (!url.hostname || url.hostname.includes('..')) {
      return { valid: false, error: 'Invalid hostname' };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Invalid origin format (use https://host or keyword)' };
  }
}

export function addCustomOrigin(policy: CspPolicy, directive: CspDirective, origin: string): CspPolicy {
  const validation = validateOrigin(directive, origin);
  if (!validation.valid) return policy;

  const newPolicy = clonePolicy(policy);
  const set = newPolicy.customOrigins.get(directive) ?? new Set();
  set.add(origin.trim());
  newPolicy.customOrigins.set(directive, set);

  // Also add to main directives
  const mainSet = newPolicy.directives.get(directive) ?? new Set();
  mainSet.add(origin.trim());
  newPolicy.directives.set(directive, mainSet);

  return newPolicy;
}

export function removeCustomOrigin(policy: CspPolicy, directive: CspDirective, origin: string): CspPolicy {
  const newPolicy = clonePolicy(policy);
  const set = newPolicy.customOrigins.get(directive);
  if (set) {
    set.delete(origin);
    if (set.size === 0) {
      newPolicy.customOrigins.delete(directive);
    }
  }
  // Rebuild from baseline + presets + remaining custom
  rebuildFromBaselineAndPresets(newPolicy);
  return newPolicy;
}

// ============================================================================
// CSP String Serialization
// ============================================================================

export function serializeCsp(policy: CspPolicy): string {
  const parts: string[] = [];
  const directiveOrder: CspDirective[] = [
    'default-src',
    'script-src',
    'style-src',
    'img-src',
    'connect-src',
    'font-src',
    'frame-src',
    'object-src',
    'base-uri',
    'frame-ancestors',
    'form-action',
  ];

  for (const dir of directiveOrder) {
    const values = policy.directives.get(dir);
    if (values && values.size > 0) {
      const sorted = Array.from(values).sort();
      parts.push(`${dir} ${sorted.join(' ')}`);
    }
  }

  return parts.join('; ');
}

export function getHeaderName(policy: CspPolicy): string {
  return policy.mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
}

// ============================================================================
// Live Strength Meter
// ============================================================================

export function evaluateStrength(policy: CspPolicy): CspStrength {
  const reasons: string[] = [];
  let score = 100;

  // Check for dangerous values
  for (const [directive, values] of policy.directives) {
    for (const value of values) {
      if (value === '*') {
        score -= 45;
        reasons.push(`Wildcard (*) in ${directive} allows any origin`);
      } else if (value === "'unsafe-inline'" && directive === 'script-src') {
        score -= 50;
        reasons.push("'unsafe-inline' in script-src defeats XSS protection");
      } else if (value === "'unsafe-eval'") {
        score -= 45;
        reasons.push("'unsafe-eval' allows arbitrary code execution");
      } else if (value.startsWith('http://') && !value.startsWith('http://localhost')) {
        score -= 35;
        reasons.push(`Insecure http:// origin in ${directive}`);
      }
    }
  }

  // Check frame-ancestors
  const frameAncestors = policy.directives.get('frame-ancestors');
  if (frameAncestors && frameAncestors.has("'none'")) {
    // Good
  } else if (frameAncestors && frameAncestors.size > 0) {
    score -= 10;
    reasons.push('frame-ancestors not set to \'none\' — clickjacking risk');
  }

  // Check object-src
  const objectSrc = policy.directives.get('object-src');
  if (objectSrc && objectSrc.has("'none'")) {
    // Good
  } else {
    score -= 5;
    reasons.push('object-src not set to \'none\' — plugin risk');
  }

  // Count external origins (non-self, non-keyword)
  let externalOrigins = 0;
  for (const [, values] of policy.directives) {
    for (const v of values) {
      if (v.startsWith('https://') || v.startsWith('http://')) {
        externalOrigins++;
      }
    }
  }

  if (externalOrigins > 10) {
    score -= 10;
    reasons.push(`${externalOrigins} external origins — large attack surface`);
  } else if (externalOrigins > 5) {
    score -= 5;
    reasons.push(`${externalOrigins} external origins — moderate attack surface`);
  }

  // Deduplicate reasons
  const uniqueReasons = [...new Set(reasons)];

  if (score >= 80) {
    return { level: 'strong', label: 'Strong', color: 'pass', reasons: uniqueReasons.length ? uniqueReasons : ['No dangerous patterns detected', 'Strict baseline enforced', 'Minimal external origins'] };
  } else if (score >= 60) {
    return { level: 'moderate', label: 'Moderate', color: 'warn', reasons: uniqueReasons.length ? uniqueReasons : ['Some external origins present', 'Consider tightening'] };
  } else {
    return { level: 'weak', label: 'Decorative / Weak', color: 'critical', reasons: uniqueReasons.length ? uniqueReasons : ['CSP provides minimal protection'] };
  }
}

// ============================================================================
// Utility: Get origins for a directive (for UI display)
// ============================================================================

export function getOriginsForDirective(policy: CspPolicy, directive: CspDirective): { value: string; source: 'baseline' | 'preset' | 'custom' }[] {
  const results: { value: string; source: 'baseline' | 'preset' | 'custom' }[] = [];
  const values = policy.directives.get(directive);
  if (!values) return results;

  const baselineValues = STRICT_BASELINE[directive] ?? [];
  const customValues = policy.customOrigins.get(directive) ?? new Set();

  // Find which presets contribute to this directive
  const presetSources = new Set<string>();
  for (const presetId of policy.presets) {
    const preset = CSP_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      const adds = preset.adds[directive] ?? [];
      for (const a of adds) presetSources.add(a);
    }
  }

  for (const value of Array.from(values).sort()) {
    if (baselineValues.includes(value)) {
      results.push({ value, source: 'baseline' });
    } else if (customValues.has(value)) {
      results.push({ value, source: 'custom' });
    } else if (presetSources.has(value)) {
      results.push({ value, source: 'preset' });
    } else {
      results.push({ value, source: 'preset' });
    }
  }

  return results;
}