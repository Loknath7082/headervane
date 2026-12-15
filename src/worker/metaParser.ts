/**
 * HeaderVane — HTML <head> <meta http-equiv> Parser
 * Lightweight regex-based parser, zero heavy DOM dependencies.
 * Detects AI <meta> traps (HSTS, XFO, CSP frame-ancestors/report-uri in <meta>).
 */

import type { MetaTrap } from './types';

// ============================================================================
// Constants
// ============================================================================

const WAF_CHALLENGE_TITLE_PATTERNS = [
  /just a moment/i,
  /attention required/i,
  /access denied/i,
  /bot verification/i,
  /checking your browser/i,
  /please wait/i,
  /challenge/i,
  /ddos protection/i,
  /cloudflare/i,
  /akamai/i,
];

// Match meta tags with http-equiv first, then content (handles both single and double quotes, flexible spacing)
const META_HTTP_EQUIV_PATTERN = /<meta\s+[^>]*http-equiv\s*=\s*(["'])([^"']+)\1[^>]*content\s*=\s*(["'])([\s\S]*?)\3[^>]*>/gi;
// Match meta tags with content first, then http-equiv (handles both single and double quotes, flexible spacing)
const META_CONTENT_FIRST_PATTERN = /<meta\s+[^>]*content\s*=\s*(["'])([\s\S]*?)\1[^>]*http-equiv\s*=\s*(["'])([^"']+)\3[^>]*>/gi;

const TITLE_PATTERN = /<title[^>]*>([^<]*)<\/title>/i;

// ============================================================================
// Public API
// ============================================================================

export interface MetaParseResult {
  title: string | null;
  metaHttpEquiv: Array<{ header: string; value: string }>;
  metaTraps: MetaTrap[];
  wafChallengeDetected: boolean;
  wafTitle: string | null;
  metaCspValues: string[];
}

/**
 * Parse HTML head snippet for <meta http-equiv> tags and <title>
 * @param htmlHeadSnippet - Raw HTML from stream (up to </head> or 64KB)
 * @returns Parsed meta tags, traps, and WAF challenge detection
 */
export function parseHtmlHead(htmlHeadSnippet: string | null): MetaParseResult {
  const result: MetaParseResult = {
    title: null,
    metaHttpEquiv: [],
    metaTraps: [],
    wafChallengeDetected: false,
    wafTitle: null,
    metaCspValues: [],
  };

  if (!htmlHeadSnippet) {
    return result;
  }

  // Extract <title>
  const titleMatch = htmlHeadSnippet.match(TITLE_PATTERN);
  if (titleMatch && titleMatch[1]) {
    const title = titleMatch[1].trim();
    result.title = title;

    // Check for WAF challenge patterns in title
    const lowerTitle = title.toLowerCase();
    for (const pattern of WAF_CHALLENGE_TITLE_PATTERNS) {
      if (pattern.test(lowerTitle)) {
        result.wafChallengeDetected = true;
        result.wafTitle = title;
        break;
      }
    }
  }

  // Extract <meta http-equiv="..." content="..."> tags (attribute order variations)
  const metaTags: Array<{ header: string; value: string }> = [];

  // Pattern 1: http-equiv first, then content
  let match: RegExpExecArray | null;
  while ((match = META_HTTP_EQUIV_PATTERN.exec(htmlHeadSnippet)) !== null) {
    const header = match[2]?.toLowerCase().trim() ?? '';
    const value = match[4]?.trim() ?? '';
    if (header && value) {
      metaTags.push({ header, value });
    }
  }

  // Pattern 2: content first, then http-equiv (handle both orders)
  while ((match = META_CONTENT_FIRST_PATTERN.exec(htmlHeadSnippet)) !== null) {
    const value = match[2]?.trim() ?? '';
    const header = match[4]?.toLowerCase().trim() ?? '';
    if (header && value) {
      // Avoid duplicates
      if (!metaTags.some((m) => m.header === header && m.value === value)) {
        metaTags.push({ header, value });
      }
    }
  }

  result.metaHttpEquiv = metaTags;

  // Detect AI <meta> traps
  for (const { header, value } of metaTags) {
    switch (header) {
      case 'strict-transport-security':
        // HSTS in <meta> is ignored by browsers
        result.metaTraps.push({
          header,
          value,
          reason: 'HSTS in <meta http-equiv> is ignored by browsers. Must be set via HTTP header.',
          severity: 'critical',
        });
        break;

      case 'x-frame-options':
        // X-Frame-Options in <meta> is ignored by browsers
        result.metaTraps.push({
          header,
          value,
          reason: 'X-Frame-Options in <meta http-equiv> is ignored by browsers. Must be set via HTTP header or CSP frame-ancestors.',
          severity: 'critical',
        });
        break;

      case 'content-security-policy': {
        // CSP in <meta> is partially supported but frame-ancestors and report-uri are ignored
        const cspLower = value.toLowerCase();
        if (cspLower.includes('frame-ancestors') || cspLower.includes('report-uri') || cspLower.includes('report-to')) {
          result.metaTraps.push({
            header,
            value,
            reason: 'CSP frame-ancestors, report-uri, and report-to directives are ignored in <meta http-equiv>. Use HTTP header for these directives.',
            severity: cspLower.includes('frame-ancestors') ? 'critical' : 'warn',
          });
        }
        // Store meta CSP values for clash detection with HTTP header CSP
        result.metaCspValues.push(value);
        break;
      }

      case 'x-content-type-options':
        // nosniff in <meta> is ignored by browsers
        result.metaTraps.push({
          header,
          value,
          reason: 'X-Content-Type-Options in <meta http-equiv> is ignored by browsers. Must be set via HTTP header.',
          severity: 'warn',
        });
        break;
    }
  }

  return result;
}