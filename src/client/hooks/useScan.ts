import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScanReport } from '../../worker/types';
import { performScan } from '../utils/api';
import type { ScanUiError } from '../utils/errors';

export interface UseScanResult {
  report: ScanReport | null;
  error: ScanUiError | null;
  isLoading: boolean;
  scan: (url: string) => Promise<void>;
  clearError: () => void;
}

export function useScan(): UseScanResult {
  const [report, setReport] = useState<ScanReport | null>(null);
  const [error, setError] = useState<ScanUiError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // Deliberately no abort() here. React StrictMode's dev-only double-invoke
      // (mount → cleanup → mount) would abort the scan the first effect started,
      // leaving the UI stuck on "Scanning…" forever. In-flight scans already die
      // on timeout, and the mountedRef guard drops late results after unmount.
      mountedRef.current = false;
    };
  }, []);

  const scan = useCallback(async (url: string): Promise<void> => {
    // A new scan supersedes the previous one; its response must never land.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);

    const outcome = await performScan(url, controller.signal);

    if (controller.signal.aborted || !mountedRef.current) return;

    if (outcome.ok) {
      setReport(outcome.report);
      setError(null);
    } else {
      setError(outcome.error);
    }
    setIsLoading(false);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return { report, error, isLoading, scan, clearError };
}
