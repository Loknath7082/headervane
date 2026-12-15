/**
 * HeaderVane — Client utility tests (M5 Part A core UI).
 * Pure functions only: no DOM, no fetch, no React.
 */

import { describe, it, expect } from 'vitest';
import { normalizeUserUrl, parseUserUrl } from '../src/client/utils/url';
import {
  formatDuration,
  formatPoints,
  gradeLabel,
  gradeTone,
  percent,
  severityTone,
} from '../src/client/utils/score';
import { describeScanError, invalidUrlError } from '../src/client/utils/errors';
import { isTheme, THEME_STORAGE_KEY } from '../src/client/utils/theme';

describe('client normalizeUserUrl', () => {
  it('trims whitespace and upgrades bare domains to https', () => {
    expect(normalizeUserUrl('  example.com  ')).toBe('https://example.com');
    expect(normalizeUserUrl('example.com/path?x=1')).toBe(
      'https://example.com/path?x=1'
    );
  });

  it('preserves an explicit scheme', () => {
    expect(normalizeUserUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeUserUrl('https://example.com')).toBe('https://example.com');
  });

  it('never rewrites non-HTTP schemes', () => {
    expect(normalizeUserUrl('file:///etc/passwd')).toBe('file:///etc/passwd');
    expect(normalizeUserUrl('javascript:alert(1)')).toBe('javascript:alert(1)');
  });

  it('returns an empty string for empty input', () => {
    expect(normalizeUserUrl('')).toBe('');
    expect(normalizeUserUrl('   ')).toBe('');
  });
});

describe('client parseUserUrl', () => {
  it('parses bare domains into https URLs', () => {
    const parsed = parseUserUrl('example.com');
    expect(parsed).not.toBeNull();
    expect(parsed?.href).toBe('https://example.com/');
    expect(parsed?.protocol).toBe('https:');
  });

  it('rejects empty or whitespace-only input', () => {
    expect(parseUserUrl('')).toBeNull();
    expect(parseUserUrl('   ')).toBeNull();
  });

  it('rejects non-http(s) protocols', () => {
    expect(parseUserUrl('file:///etc/passwd')).toBeNull();
    expect(parseUserUrl('ftp://example.com')).toBeNull();
    expect(parseUserUrl('javascript:alert(1)')).toBeNull();
    expect(parseUserUrl('data:text/html,hi')).toBeNull();
  });

  it('rejects embedded credentials', () => {
    expect(parseUserUrl('https://user:pass@example.com')).toBeNull();
    expect(parseUserUrl('https://user@example.com')).toBeNull();
  });

  it('rejects malformed input', () => {
    expect(parseUserUrl('not a url')).toBeNull();
    expect(parseUserUrl('https://')).toBeNull();
  });

  it('rejects raw whitespace instead of letting the URL parser encode it', () => {
    // Browsers turn `https://not a url` into `https://not%20a%20url/`.
    expect(parseUserUrl('example .com')).toBeNull();
    expect(parseUserUrl('https://example.com/a b')).toBeNull();
    expect(parseUserUrl('example.com\t/path')).toBeNull();
  });

  it('keeps legitimate hosts that contain no whitespace', () => {
    expect(parseUserUrl('https://sub.example.co.uk/path?q=1')?.hostname).toBe(
      'sub.example.co.uk'
    );
    expect(parseUserUrl('http://127.0.0.1:8080')?.hostname).toBe('127.0.0.1');
    expect(parseUserUrl('https://[::1]/')?.hostname).toBe('[::1]');
  });
});

describe('client grade helpers', () => {
  it('maps grades onto the locked status tones', () => {
    expect(gradeTone('A+')).toBe('pass');
    expect(gradeTone('A')).toBe('pass');
    expect(gradeTone('B')).toBe('warn');
    expect(gradeTone('C')).toBe('warn');
    expect(gradeTone('D')).toBe('critical');
    expect(gradeTone('F')).toBe('critical');
    expect(gradeTone('HOLD')).toBe('warn');
  });

  it('labels every grade', () => {
    const grades = ['A+', 'A', 'B', 'C', 'D', 'F', 'HOLD'] as const;
    for (const grade of grades) {
      expect(gradeLabel(grade)).not.toBe('Unknown');
    }
  });

  it('passes severity through as a tone', () => {
    expect(severityTone('pass')).toBe('pass');
    expect(severityTone('warn')).toBe('warn');
    expect(severityTone('critical')).toBe('critical');
  });
});

describe('client percent', () => {
  it('computes whole percentages', () => {
    expect(percent(85, 85)).toBe(100);
    expect(percent(0, 85)).toBe(0);
    expect(percent(42, 85)).toBe(49);
  });

  it('clamps out-of-range and invalid input', () => {
    expect(percent(140, 85)).toBe(100);
    expect(percent(-10, 85)).toBe(0);
    expect(percent(10, 0)).toBe(0);
    expect(percent(Number.NaN, 85)).toBe(0);
  });
});

describe('client formatDuration', () => {
  it('formats sub-second timings as milliseconds', () => {
    expect(formatDuration(0)).toBe('0 ms');
    expect(formatDuration(249.6)).toBe('250 ms');
  });

  it('formats second-scale timings with two decimals', () => {
    expect(formatDuration(1000)).toBe('1.00 s');
    expect(formatDuration(8240)).toBe('8.24 s');
  });

  it('returns a dash for invalid input', () => {
    expect(formatDuration(-1)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
  });
});

describe('client formatPoints', () => {
  it('shows awarded points against the rubric maximum', () => {
    expect(formatPoints(15, 15)).toBe('+15 / 15');
    expect(formatPoints(0, 25)).toBe('0 / 25');
  });

  it('shows penalties without a maximum', () => {
    expect(formatPoints(-10, 0)).toBe('-10 penalty');
  });
});

describe('client describeScanError', () => {
  it('explains SSRF blocks without leaking the blocked target', () => {
    const error = describeScanError('SSRF_BLOCKED', 'blocked', null);
    expect(error.code).toBe('SSRF_BLOCKED');
    expect(error.title).toMatch(/SSRF/i);
    expect(error.message).toContain('ports 80 and 443');
    expect(error.message).not.toContain('blocked');
    expect(error.retryAfterSeconds).toBeNull();
  });

  it('surfaces Retry-After for rate limiting', () => {
    const error = describeScanError('RATE_LIMITED', null, 42);
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.retryAfterSeconds).toBe(42);
    expect(error.message).toContain('Try again in 42 seconds.');
  });

  it('uses singular phrasing for a one-second retry', () => {
    const error = describeScanError('RATE_LIMITED', null, 1);
    expect(error.message).toContain('Try again in 1 second.');
  });

  it('omits the retry hint when no Retry-After was sent', () => {
    const error = describeScanError('RATE_LIMITED', null, null);
    expect(error.message).not.toContain('Try again');
  });

  it('covers timeout, redirect, upstream, and network failures', () => {
    expect(describeScanError('TIMEOUT', null, null).title).toMatch(/timed out/i);
    expect(describeScanError('TOO_MANY_REDIRECTS', null, null).title).toMatch(
      /redirect/i
    );
    expect(describeScanError('UPSTREAM_ERROR', null, null).title).toMatch(
      /could not be reached/i
    );
    expect(describeScanError('NETWORK_ERROR', null, null).title).toMatch(
      /HeaderVane/i
    );
  });

  it('maps an unknown code to a safe generic message', () => {
    const error = describeScanError('INVALID_URL', null, null);
    expect(error.code).toBe('INVALID_URL');
    expect(error.title).toContain('URL');
  });

  it('provides an instant client-side invalid URL error', () => {
    const error = invalidUrlError();
    expect(error.code).toBe('INVALID_URL');
    expect(error.detail).toBeNull();
    expect(error.message).toContain('https://');
  });
});

describe('client theme helpers', () => {
  it('only accepts the two supported themes', () => {
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('light')).toBe(true);
    expect(isTheme('system')).toBe(false);
    expect(isTheme(null)).toBe(false);
    expect(isTheme(1)).toBe(false);
  });

  it('uses a namespaced storage key', () => {
    expect(THEME_STORAGE_KEY).toBe('headervane-theme');
  });
});
