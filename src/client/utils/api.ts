/**
 * Thin same-origin client for `/api/scan`.
 * Zero-CORS by architecture: the API and the bundle share one Worker origin.
 */

import type { ScanErrorCode, ScanReport } from '../../worker/types';
import { describeScanError, type ScanUiError } from './errors';
import { normalizeUserUrl } from './url';

export type ScanOutcome =
  | { ok: true; report: ScanReport }
  | { ok: false; error: ScanUiError };

const SCAN_ERROR_CODES: readonly ScanErrorCode[] = [
  'INVALID_URL',
  'SSRF_BLOCKED',
  'TOO_MANY_REDIRECTS',
  'TIMEOUT',
  'UPSTREAM_ERROR',
  'RATE_LIMITED',
];

function isScanErrorCode(value: unknown): value is ScanErrorCode {
  return (
    typeof value === 'string' &&
    (SCAN_ERROR_CODES as readonly string[]).includes(value)
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null;
  return value as Record<string, unknown>;
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null;
  const seconds = Number.parseInt(value, 10);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds;
}

/** POST a live scan and normalise every failure mode into `ScanUiError`. */
export async function performScan(
  rawUrl: string,
  signal?: AbortSignal
): Promise<ScanOutcome> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: normalizeUserUrl(rawUrl) }),
  };
  if (signal) {
    init.signal = signal;
  }

  let response: Response;
  try {
    response = await fetch('/api/scan', init);
  } catch {
    return {
      ok: false,
      error: describeScanError('NETWORK_ERROR', null, null),
    };
  }

  // Verify Content-Type is JSON before parsing
  const contentType = response.headers.get('Content-Type');
  if (!contentType || !contentType.includes('application/json')) {
    return {
      ok: false,
      error: describeScanError(
        'UPSTREAM_ERROR',
        'Server responded with non-JSON content',
        null
      ),
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const record = asRecord(payload);

  if (!response.ok || record?.['ok'] === false) {
    const fallbackCode: ScanErrorCode =
      response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR';
    const rawCode = record?.['code'];
    const code = isScanErrorCode(rawCode) ? rawCode : fallbackCode;
    const rawMessage = record?.['message'];
    const message = typeof rawMessage === 'string' ? rawMessage : null;

    return {
      ok: false,
      error: describeScanError(
        code,
        message,
        parseRetryAfter(response.headers.get('Retry-After'))
      ),
    };
  }

  const report = asRecord(record?.['report']);
  if (report === null) {
    return {
      ok: false,
      error: describeScanError(
        'UPSTREAM_ERROR',
        'The scan response was missing a report payload.',
        null
      ),
    };
  }

  return { ok: true, report: report as unknown as ScanReport };
}
