/**
 * HeaderVane — API Client Tests
 * Tests the performScan function and error handling.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { performScan } from '../src/client/utils/api';

const originalFetch = global.fetch;

function restoreFetch() {
  global.fetch = originalFetch;
}

describe('API Client — performScan', () => {
  beforeEach(() => {
    restoreFetch();
  });

  afterEach(() => {
    restoreFetch();
  });

  it('returns report on successful scan with JSON content-type', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({
        ok: true,
        report: {
          scannedUrl: 'https://example.com',
          finalUrl: 'https://example.com',
          scannedAt: new Date().toISOString(),
          durationMs: 100,
          grade: 'A',
          score: 90,
          criticalScore: 75,
          hardeningScore: 10,
          penalties: 0,
          waf: { detected: false, provider: null, reason: null, status: null },
          safeNextStep: 'All good',
          findings: [],
          csp: { present: true, reportOnlyOnly: false, isDecorative: false, directives: {}, issues: [], score: 25, maxScore: 25 },
          metaTraps: [],
          duplicateHeaders: [],
          redirects: [{ url: 'https://example.com', status: 200, location: null, headers: [], hasHsts: false, setsCookieOverHttp: false }],
          cookies: [],
          fingerprints: { infoLeaks: [], proxyClues: [], cacheControlHint: null, corsWarning: null },
          rawHeaders: [],
        },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.report.grade).toBe('A');
      expect(result.report.score).toBe(90);
    }
  });

  it('rejects non-JSON content-type', async () => {
    global.fetch = vi.fn(async () => {
      return new Response('<html>Not JSON</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UPSTREAM_ERROR');
      expect(result.error.detail).toContain('non-JSON');
    }
  });

  it('rejects missing content-type header', async () => {
    global.fetch = vi.fn(async () => {
      return new Response('{}', {
        status: 200,
        headers: {},
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UPSTREAM_ERROR');
      expect(result.error.detail).toContain('non-JSON');
    }
  });

  it('handles JSON parse error gracefully', async () => {
    global.fetch = vi.fn(async () => {
      return new Response('not valid json', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UPSTREAM_ERROR');
    }
  });

  it('handles API error response with ok=false', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'INVALID_URL', message: 'Invalid URL' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('invalid');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_URL');
    }
  });

  it('handles rate limiting with Retry-After', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'RATE_LIMITED', message: 'Rate limited' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '30' },
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('RATE_LIMITED');
      expect(result.error.retryAfterSeconds).toBe(30);
    }
  });

  it('handles network error', async () => {
    global.fetch = vi.fn(async () => {
      throw new Error('Network error');
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NETWORK_ERROR');
    }
  });

  it('handles SSRF blocked response', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'SSRF_BLOCKED', message: 'Blocked' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('http://localhost');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('SSRF_BLOCKED');
    }
  });

  it('handles timeout error', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'TIMEOUT', message: 'Timeout' }), {
        status: 408,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('https://slow.example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TIMEOUT');
    }
  });

  it('handles too many redirects', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'TOO_MANY_REDIRECTS', message: 'Too many redirects' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('https://redirect.example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TOO_MANY_REDIRECTS');
    }
  });

  it('handles upstream error fallback', async () => {
    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ ok: false, code: 'UNKNOWN_CODE', message: 'Server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const result = await performScan('https://example.com');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('UPSTREAM_ERROR');
    }
  });

  it('handles abort signal by returning NETWORK_ERROR', async () => {
    let abortReject: ((reason: Error) => void) | null = null;
    const abortPromise = new Promise<Response>((_resolve, reject) => {
      abortReject = reject;
    });

    global.fetch = vi.fn(async (_url, init) => {
      const signal = init?.signal;
      if (signal) {
        signal.addEventListener('abort', () => {
          if (abortReject) abortReject(new DOMException('Aborted', 'AbortError'));
        });
      }
      return abortPromise;
    });

    const controller = new AbortController();
    const promise = performScan('https://example.com', controller.signal);
    
    // Abort immediately
    controller.abort();

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('NETWORK_ERROR');
    }
  });
});