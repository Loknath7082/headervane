/**
 * Maps machine error codes from `/api/scan` into human, actionable UI copy.
 * Pure functions only — safe to unit-test in a Node environment.
 */

import type { ScanErrorCode } from '../../worker/types';

export type ClientErrorCode = ScanErrorCode | 'NETWORK_ERROR';

export interface ScanUiError {
  code: ClientErrorCode;
  title: string;
  message: string;
  /** Raw server text, surfaced only when it adds information. */
  detail: string | null;
  retryAfterSeconds: number | null;
}

function retryHint(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null || retryAfterSeconds <= 0) return '';
  if (retryAfterSeconds === 1) return ' Try again in 1 second.';
  return ` Try again in ${retryAfterSeconds} seconds.`;
}

export function describeScanError(
  code: ClientErrorCode,
  serverMessage: string | null,
  retryAfterSeconds: number | null
): ScanUiError {
  switch (code) {
    case 'SSRF_BLOCKED':
      return {
        code,
        title: 'Target blocked by SSRF protection',
        message:
          'HeaderVane only scans public http(s) targets on ports 80 and 443. Private, loopback, link-local, and cloud-metadata addresses are refused on the initial URL and on every redirect hop.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    case 'INVALID_URL':
      return {
        code,
        title: 'That URL cannot be scanned',
        message:
          'Enter a bare domain like example.com or a full http(s) URL. HeaderVane upgrades bare domains to https:// automatically.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    case 'RATE_LIMITED':
      return {
        code,
        title: 'Rate limit reached',
        message: `This edge allows 10 live scans per minute per IP.${retryHint(
          retryAfterSeconds
        )}`,
        detail: serverMessage,
        retryAfterSeconds,
      };

    case 'TIMEOUT':
      return {
        code,
        title: 'Target timed out',
        message:
          'The target did not respond within the 8-second edge budget. It may be slow, offline, or dropping requests from Cloudflare.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    case 'TOO_MANY_REDIRECTS':
      return {
        code,
        title: 'Redirect chain too long',
        message:
          'HeaderVane follows at most 6 redirect hops so a chain cannot be used to smuggle a request to an internal address. Shorten the redirect chain and re-scan.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    case 'UPSTREAM_ERROR':
      return {
        code,
        title: 'Target could not be reached',
        message:
          'The edge could not complete the request. The host may be down, blocking automated clients, or serving an invalid TLS response.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    case 'NETWORK_ERROR':
      return {
        code,
        title: 'Could not reach HeaderVane',
        message:
          'The scan request never reached the edge. Check your connection and try again.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };

    default:
      return {
        code,
        title: 'Scan failed',
        message: 'An unexpected error interrupted the scan. Try again.',
        detail: serverMessage,
        retryAfterSeconds: null,
      };
  }
}

/** Instant client-side feedback for input that can never be a valid target. */
export function invalidUrlError(): ScanUiError {
  return {
    code: 'INVALID_URL',
    title: 'Enter a valid target URL',
    message:
      'Use a bare domain like example.com, or a full https:// URL. Spaces, credentials, and non-HTTP schemes are not scannable.',
    detail: null,
    retryAfterSeconds: null,
  };
}
