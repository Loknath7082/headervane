/**
 * HeaderVane — Multi-Route Scanner (Client-Side UI)
 * Batch scan 2–5 routes on the same domain via /api/scan.
 * Sequential scanning with live progress, graceful rate-limit handling,
 * and drift analysis exports.
 */

import { useState, useCallback, useRef } from 'react';
import { performScan } from '../utils/api';
import { parseUserUrl } from '../utils/url';
import { invalidUrlError } from '../utils/errors';
import {
  analyzeMultiRoute,
  buildMultiRouteAiPrompt,
  buildMultiRouteMarkdown,
  generateMultiRouteFilename,
  validateRoutePaths,
  DEFAULT_ROUTES,
  QUICK_ADD_ROUTES,
  type RouteScanOutcome,
  type MultiRouteSummary,
  CORE_SECURITY_HEADERS_MULTI,
} from '../utils/multiRoute';
import { downloadBlob, copyToClipboard } from '../utils/exporters';
import {
  PlusIcon,
  MinusIcon,
  CopyIcon,
  DownloadIcon,
  AlertIcon,
  CheckIcon,
  XIcon,
  PlayIcon,
  PauseIcon,
  RouteIcon,
  ServerIcon,
  CodeIcon,
  ExternalLinkIcon,
} from './Icons';
import { HoverFillButton } from './HoverFillButton';

// Type guard for successful scan outcome
function isScanSuccess(outcome: RouteScanOutcome): outcome is { ok: true; path: string; report: import('../../worker/types').ScanReport } {
  return outcome.ok === true;
}

// Type guard for failed scan outcome
function isScanFailure(outcome: RouteScanOutcome): outcome is { ok: false; path: string; error: { code: string; message: string; retryAfterSeconds?: number } } {
  return outcome.ok === false;
}

export function MultiRouteScanner() {
  // Base URL
  const [baseInput, setBaseInput] = useState('');
  const [baseError, setBaseError] = useState<ReturnType<typeof invalidUrlError> | null>(null);
  const [baseUrl, setBaseUrl] = useState<string | null>(null);

  // Route paths (2-5)
  const [routePaths, setRoutePaths] = useState<string[]>([...DEFAULT_ROUTES]);
  const [routeErrors, setRouteErrors] = useState<string[]>([]);

  // Scan state
  const [outcomes, setOutcomes] = useState<RouteScanOutcome[]>([]);
  const [currentScanIndex, setCurrentScanIndex] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [isCancelled, setIsCancelled] = useState(false);
  const [summary, setSummary] = useState<MultiRouteSummary | null>(null);

  // UI state
  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Validate base URL
  const validateBaseUrl = useCallback((raw: string): string | null => {
    const parsed = parseUserUrl(raw);
    if (parsed === null) {
      setBaseError(invalidUrlError());
      return null;
    }
    setBaseError(null);
    return parsed.href;
  }, []);

  // Handle base URL change
  const handleBaseChange = useCallback((value: string) => {
    setBaseInput(value);
    const parsed = validateBaseUrl(value);
    if (parsed) {
      setBaseUrl(parsed);
    } else {
      setBaseUrl(null);
    }
  }, [validateBaseUrl]);

  // Handle base URL submit
  const handleBaseSubmit = useCallback(() => {
    const parsed = validateBaseUrl(baseInput);
    if (parsed) {
      setBaseUrl(parsed);
    }
  }, [baseInput, validateBaseUrl]);

  // Update route path
  const updateRoutePath = useCallback((index: number, value: string) => {
    const newPaths = [...routePaths];
    newPaths[index] = value;
    setRoutePaths(newPaths);
  }, [routePaths]);

  // Quick add route
  const quickAddRoute = useCallback((path: string) => {
    if (routePaths.length >= 5) return;
    if (routePaths.includes(path)) return;
    const currentBase = baseUrl ?? '';
    const { valid, errors } = validateRoutePaths(currentBase, [...routePaths, path]);
    setRoutePaths(valid);
    setRouteErrors(errors);
  }, [routePaths, baseUrl]);

  // Append a blank custom route row (empty paths are ignored by validation)
  const addCustomRoute = useCallback(() => {
    setRoutePaths(prev => (prev.length >= 5 ? prev : [...prev, '']));
  }, []);

  // Remove route
  const removeRoute = useCallback((index: number) => {
    if (routePaths.length <= 2) return;
    const newPaths = routePaths.filter((_, i) => i !== index);
    const currentBase = baseUrl ?? '';
    const { valid, errors } = validateRoutePaths(currentBase, newPaths);
    setRoutePaths(valid);
    setRouteErrors(errors);
  }, [routePaths, baseUrl]);

  // Validate all routes (with side effects - updates route paths & errors)
  const validateRoutes = useCallback((): boolean => {
    if (!baseUrl) {
      setBaseError(invalidUrlError());
      return false;
    }
    const { valid, errors } = validateRoutePaths(baseUrl, routePaths);
    setRoutePaths(valid);
    setRouteErrors(errors);
    return errors.length === 0 && valid.length >= 2;
  }, [baseUrl, routePaths]);

  // Pure validation for render-time checks (no side effects)
  const checkRoutesValid = useCallback((): boolean => {
    if (!baseUrl) return false;
    const { valid, errors } = validateRoutePaths(baseUrl, routePaths);
    return errors.length === 0 && valid.length >= 2;
  }, [baseUrl, routePaths]);

  // Scan a single route
  const scanRoute = useCallback(async (base: string, path: string, signal: AbortSignal): Promise<RouteScanOutcome> => {
    const target = new URL(path, base).href;
    const outcome = await performScan(target, signal);
    if (outcome.ok) {
      return { ok: true, path, report: outcome.report };
    } else {
      const errorObj: { code: string; message: string; retryAfterSeconds?: number } = {
        code: outcome.error.code,
        message: outcome.error.message,
      };
      if (outcome.error.retryAfterSeconds !== null && outcome.error.retryAfterSeconds !== undefined) {
        errorObj.retryAfterSeconds = outcome.error.retryAfterSeconds;
      }
      return {
        ok: false,
        path,
        error: errorObj,
      };
    }
  }, []);

  // Start scanning all routes sequentially
  const handleScan = useCallback(async () => {
    if (!validateRoutes()) return;
    const currentBaseUrl = baseUrl;
    if (!currentBaseUrl) return;

    setIsScanning(true);
    setIsCancelled(false);
    setCurrentScanIndex(0);
    abortControllerRef.current = new AbortController();

    // Initialize outcomes with pending status
    const initialOutcomes: RouteScanOutcome[] = routePaths.map(path => ({
      ok: false,
      path,
      error: { code: 'PENDING', message: 'Pending' },
    }));
    setOutcomes(initialOutcomes);

    const results: RouteScanOutcome[] = [];

    for (let i = 0; i < routePaths.length; i++) {
      if (isCancelled || abortControllerRef.current?.signal.aborted) break;

      setCurrentScanIndex(i);
      // Update current route to "scanning"
      setOutcomes(prev => prev.map((o, idx) => {
        if (idx === i) return { ...o, error: { code: 'SCANNING', message: 'Scanning…' } };
        return o;
      }));

      const path = routePaths[i];
      if (!path) continue;
      const result = await scanRoute(currentBaseUrl, path, abortControllerRef.current.signal);
      results.push(result);

      // Update outcome
      setOutcomes(prev => prev.map((o, idx) => idx === i ? result : o));

      // Check for rate limit - stop remaining routes
      if (isScanFailure(result) && result.error.code === 'RATE_LIMITED') {
        setIsCancelled(true);
        // Mark remaining as cancelled
        setOutcomes(prev => prev.map((o, idx) => {
          if (idx > i && isScanFailure(o) && o.error.code === 'PENDING') {
            return { ...o, error: { code: 'CANCELLED', message: 'Stopped due to rate limit' } };
          }
          return o;
        }));
        break;
      }
    }

    // Compute summary
    const finalSummary = analyzeMultiRoute(currentBaseUrl, results);
    setSummary(finalSummary);
    setIsScanning(false);
  }, [baseUrl, routePaths, validateRoutes, scanRoute, isCancelled]);

  // Cancel scanning
  const handleCancel = useCallback(() => {
    setIsCancelled(true);
    abortControllerRef.current?.abort();
    setIsScanning(false);
  }, []);

  // Rescan all
  const handleRescan = useCallback(() => {
    handleScan();
  }, [handleScan]);

  // Export handlers
  const handleCopyAiPrompt = useCallback(async () => {
    if (!summary) return;
    const prompt = buildMultiRouteAiPrompt(summary);
    const success = await copyToClipboard(prompt);
    if (success) {
      setCopiedItem('ai-prompt');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [summary]);

  const handleDownloadMarkdown = useCallback(() => {
    if (!summary) return;
    const markdown = buildMultiRouteMarkdown(summary);
    const filename = generateMultiRouteFilename(baseUrl ?? '', 'md');
    downloadBlob(markdown, filename, 'text/markdown');
  }, [summary, baseUrl]);

  // Navigate to single route in Scanner view
  const navigateToRoute = useCallback((path: string) => {
    if (!baseUrl) return;
    const target = new URL(path, baseUrl).href;
    // Emit custom event for App.tsx to handle
    window.dispatchEvent(new CustomEvent('multi-route:navigate-to-scanner', { detail: target }));
  }, [baseUrl]);

  return (
    <div className="pb-8" role="region" aria-label="Multi-Route Scanner">
      {/* Header */}
      <div className="mx-auto mb-6 max-w-4xl pt-8 sm:pt-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">Multi-Route Scanner</h1>
            <p className="mt-2 text-[15px] text-muted sm:text-base">
              Scan 2–5 routes on the same domain to detect header drift. Sequential, rate-limit aware.
            </p>
          </div>
          {summary && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm h-10"
                onClick={handleDownloadMarkdown}
                aria-label="Download Multi-Route Markdown report"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Export .md</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm h-10"
                onClick={() => setShowAiPrompt(true)}
                aria-haspopup="dialog"
                disabled={summary.holdCount > 0 && summary.successfulReports.length === 0}
              >
                <CopyIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Copy for AI</span>
                <span className="sm:hidden">AI Prompt</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-4xl space-y-6">
      {/* Base URL + Routes Form */}
      <section className="card-3d mx-auto max-w-4xl space-y-5 rounded-2xl p-6 sm:p-7" aria-labelledby="multi-route-form-heading">
        <h3 id="multi-route-form-heading" className="eyebrow">Scan Configuration</h3>

        {/* Base URL */}
        <div className="space-y-2">
          <label htmlFor="multi-base-url" className="block">
            <div className="flex items-center gap-1.5 text-sm font-medium mb-1.5">
              <ServerIcon className="h-3.5 w-3.5 text-muted" />
              Base Domain
            </div>
            <div className="relative">
              <input
                id="multi-base-url"
                type="url"
                className="input w-full pr-10"
                value={baseInput}
                onChange={e => handleBaseChange(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleBaseSubmit()}
                placeholder="example.com or https://example.com"
                disabled={isScanning}
                aria-invalid={baseError !== null}
                aria-describedby={baseError ? 'base-error' : baseUrl ? 'base-status' : undefined}
                autoComplete="off"
              />
              {isScanning && currentScanIndex === 0 && (
                <svg className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="M12 3a9 9 0 1 0 9 9" />
                </svg>
              )}
            </div>
            {baseError && (
              <p id="base-error" className="mt-1.5 text-xs text-critical" role="alert">
                {baseError.title}: {baseError.message}
              </p>
            )}
            {baseUrl && !baseError && (
              <p id="base-status" className="mt-1.5 text-xs text-muted mono">
                Base: {baseUrl}
              </p>
            )}
          </label>
        </div>

        {/* Route Paths */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <RouteIcon className="h-3.5 w-3.5 text-muted" />
            Route Paths ({routePaths.length}/5)
          </div>

          <div className="space-y-2" role="list" aria-label="Route paths">
            {routePaths.map((path, idx) => (
              <div key={idx} className="flex items-center gap-2" role="listitem">
                <label htmlFor={`route-${idx}`} className="sr-only">Route {idx + 1}</label>
                <span className="text-muted mono text-sm shrink-0 w-6 text-right">{idx + 1}.</span>
                <input
                  id={`route-${idx}`}
                  type="text"
                  className="input h-11 flex-1 min-w-0"
                  value={path}
                  onChange={e => updateRoutePath(idx, e.target.value)}
                  placeholder="/path"
                  disabled={isScanning}
                  autoComplete="off"
                />
                {routePaths.length > 2 && (
                  <button
                    type="button"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-hairline bg-subtle text-muted transition hover:border-cobalt hover:text-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => removeRoute(idx)}
                    disabled={isScanning || routePaths.length <= 2}
                    aria-label={`Remove route ${path}`}
                  >
                    <MinusIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Quick-add suggestion pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">Quick add:</span>
            {QUICK_ADD_ROUTES.map(q => {
              const alreadyAdded = routePaths.includes(q);
              return (
                <button
                  key={q}
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-hairline bg-subtle px-3 py-1 font-mono text-xs font-medium transition hover:border-cobalt hover:text-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => quickAddRoute(q)}
                  disabled={isScanning || routePaths.length >= 5 || alreadyAdded}
                  aria-label={`Add ${q} route`}
                >
                  <PlusIcon className="h-3 w-3 shrink-0" />
                  {q}
                </button>
              );
            })}
          </div>

          {routePaths.length < 5 && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-hairline bg-transparent px-3 py-2 text-xs font-medium text-muted transition hover:border-cobalt hover:text-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50"
              onClick={addCustomRoute}
              disabled={isScanning}
            >
              + Add custom route
            </button>
          )}

          {routeErrors.length > 0 && (
            <div className="rounded-xl border border-critical/30 bg-critical/5 p-3" role="alert">
              <div className="flex items-start gap-2">
                <AlertIcon className="h-4 w-4 text-critical shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-medium text-critical">Route validation errors</p>
                  <ul className="text-sm text-muted mt-1 list-disc list-inside space-y-0.5">
                    {routeErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Scan CTA */}
          <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <HoverFillButton
              variant="solid"
              withArrow={!isScanning}
              className="h-11 w-full sm:w-auto"
              onClick={handleScan}
              disabled={isScanning || !checkRoutesValid()}
              aria-busy={isScanning}
            >
              {isScanning ? (
                <>
                  <PauseIcon className="h-4 w-4" aria-hidden="true" />
                  Scanning {currentScanIndex + 1} of {routePaths.length}…
                </>
              ) : (
                <>
                  <PlayIcon className="h-4 w-4" aria-hidden="true" />
                  Scan Routes
                </>
              )}
            </HoverFillButton>
            {isScanning && (
              <button
                type="button"
                className="btn btn-secondary h-11 w-full sm:w-auto"
                onClick={handleCancel}
              >
                <XIcon className="h-4 w-4" />
                Cancel
              </button>
            )}
            {!isScanning && summary && (
              <button
                type="button"
                className="btn btn-secondary h-11 w-full sm:w-auto"
                onClick={handleRescan}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
                Re-scan All
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live Progress */}
      {isScanning && (
        <section className="card" aria-label="Scan progress">
          <h3 className="eyebrow mb-3">Live Progress</h3>
          <div className="space-y-2">
            {routePaths.map((path, idx) => {
              const outcome = outcomes[idx];
              const isCurrent = idx === currentScanIndex && !isCancelled;
              const status = outcome && isScanFailure(outcome) ? outcome.error.code : outcome && isScanSuccess(outcome) ? 'COMPLETE' : 'PENDING';
              return (
                <div key={idx} className="flex items-center gap-3 p-2 rounded-lg bg-canvas/50 transition-colors">
                  <span className="w-8 text-right mono text-sm text-muted">{idx + 1}.</span>
                  <span className="flex-1 min-w-0 mono text-sm truncate">{path}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {status === 'PENDING' && (
                      <span className="text-muted text-xs">Pending</span>
                    )}
                    {status === 'SCANNING' && (
                      <>
                        <svg className="h-3.5 w-3.5 animate-spin text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M12 3a9 9 0 1 0 9 9" /></svg>
                        <span className="text-xs text-accent">Scanning…</span>
                      </>
                    )}
                    {status === 'COMPLETE' && outcome && isScanSuccess(outcome) && (
                      <>
                        <span className={`badge ${['A+', 'A'].includes(outcome.report.grade) ? 'badge-pass' : ['B', 'C'].includes(outcome.report.grade) ? 'badge-warn' : outcome.report.grade === 'HOLD' ? 'badge-warn' : 'badge-critical'}`}>
                          {outcome.report.grade}
                        </span>
                        <span className="text-xs text-muted mono">{outcome.report.score}/100</span>
                      </>
                    )}
                    {status !== 'PENDING' && status !== 'SCANNING' && status !== 'COMPLETE' && !outcome && (
                      <span className="badge badge-critical text-xs">Error</span>
                    )}
                    {status !== 'PENDING' && status !== 'SCANNING' && outcome && isScanFailure(outcome) && (
                      <span className="badge badge-critical text-xs">{outcome.error.code}</span>
                    )}
                    {status === 'CANCELLED' && (
                      <span className="text-muted text-xs">Cancelled (rate limited)</span>
                    )}
                  </div>
                  {isCurrent && <span className="badge badge-pass text-[10px]">Current</span>}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Results Dashboard */}
      {summary && !isScanning && (
        <>
          {/* Summary Cards */}
          <section className="card" aria-label="Scan summary">
            <h3 className="eyebrow mb-3">Summary</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <SummaryCard
                label="Average Score"
                value={summary.averageScore}
                max={100}
                sublabel="/ 100"
                tone={summary.averageScore >= 85 ? 'pass' : summary.averageScore >= 60 ? 'warn' : 'critical'}
              />
              <SummaryCard
                label="Worst Route"
                value={summary.worstRoute ? `${summary.worstRoute.path} (${summary.worstRoute.grade})` : '—'}
                sublabel={summary.worstRoute ? `${summary.worstRoute.score}/100` : '—'}
                tone={summary.worstRoute && ['D', 'F'].includes(summary.worstRoute.grade) ? 'critical' : summary.worstRoute && summary.worstRoute.grade === 'HOLD' ? 'warn' : 'pass'}
              />
              <SummaryCard
                label="Best Route"
                value={summary.bestRoute ? `${summary.bestRoute.path} (${summary.bestRoute.grade})` : '—'}
                sublabel={summary.bestRoute ? `${summary.bestRoute.score}/100` : '—'}
                tone={summary.bestRoute && ['A+', 'A'].includes(summary.bestRoute.grade) ? 'pass' : 'warn'}
              />
              <SummaryCard
                label="Consistent Headers"
                value={summary.headerConsistency.filter(h => h.status === 'consistent').length}
                max={CORE_SECURITY_HEADERS_MULTI.length}
                sublabel={CORE_SECURITY_HEADERS_MULTI.length.toString()}
                tone="pass"
              />
              <SummaryCard
                label="Drifting Headers"
                value={summary.headerConsistency.filter(h => h.status === 'drifting' || h.status === 'partial').length}
                max={CORE_SECURITY_HEADERS_MULTI.length}
                sublabel={CORE_SECURITY_HEADERS_MULTI.length.toString()}
                tone={summary.driftAlerts.some(a => a.severity === 'critical') ? 'critical' : summary.driftAlerts.length > 0 ? 'warn' : 'pass'}
              />
            </div>

            {summary.holdCount > 0 && (
              <div className="mt-3 p-3 rounded-md bg-warn/10 border border-warn/30">
                <div className="flex items-center gap-2 text-warn">
                  <AlertIcon className="h-4 w-4" />
                  <span className="text-sm font-medium">
                    {summary.holdCount} route(s) returned WAF/bot challenge (Grade: HOLD).
                    Scores reflect the WAF, not the origin application.
                  </span>
                </div>
              </div>
            )}

            {summary.failedCount > 0 && (
              <div className="mt-3 p-3 rounded-md bg-critical/10 border border-critical/30">
                <div className="flex items-center gap-2 text-critical">
                  <AlertIcon className="h-4 w-4" />
                  <span className="text-sm font-medium">
                    {summary.failedCount} route(s) failed to scan. Check the route table below for details.
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Route Matrix Table */}
          <section className="card" aria-label="Route-by-route matrix">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
              <h3 className="eyebrow">Route-by-Route Matrix</h3>
              <p className="text-xs text-muted">
                Click a route to inspect in Header Scanner
              </p>
            </div>

            <div className="table-wrap">
              <table className="data-table" role="table">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '140px' }}>Route</th>
                    <th scope="col" style={{ width: '70px' }}>Grade</th>
                    <th scope="col" style={{ width: '70px' }}>Score</th>
                    <th scope="col" style={{ width: '90px' }}>Critical</th>
                    <th scope="col" style={{ width: '90px' }}>Hardening</th>
                    <th scope="col" style={{ width: '100px' }}>Response</th>
                    {CORE_SECURITY_HEADERS_MULTI.map(h => (
                      <th key={h} scope="col" style={{ width: '40px' }} className="text-center" title={h}>
                        <span className="mono text-[10px]">{h.replace('Content-Security-Policy', 'CSP').replace('Strict-Transport-Security', 'HSTS').replace('X-Frame-Options', 'XFO').replace('X-Content-Type-Options', 'XCTO').replace('Referrer-Policy', 'RP').replace('Permissions-Policy', 'PP').replace('Cross-Origin-Opener-Policy', 'COOP').replace('Cross-Origin-Resource-Policy', 'CORP').replace('Cross-Origin-Embedder-Policy', 'COEP')}</span>
                      </th>
                    ))}
                    <th scope="col" style={{ width: '50px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.routes.map((route, idx) => (
                    <tr key={`${route.path}-${idx}`} className={route.status === 'error' ? 'opacity-60' : ''}>
                      <td className="font-medium mono text-sm">
                        <CodeIcon className="h-3.5 w-3.5 inline-block mr-1" />
                        {route.path}
                      </td>
                      <td>
                        {route.status === 'complete' && (
                          <span className={`badge ${['A+', 'A'].includes(route.grade) ? 'badge-pass' : ['B', 'C'].includes(route.grade) ? 'badge-warn' : route.grade === 'HOLD' ? 'badge-warn' : 'badge-critical'}`}>
                            {route.grade}
                          </span>
                        )}
                        {route.status === 'error' && <span className="badge badge-critical">Error</span>}
                        {route.status === 'pending' && <span className="text-muted">—</span>}
                        {route.status === 'scanning' && <span className="text-accent animate-pulse">…</span>}
                      </td>
                      <td className="mono text-sm">
                        {route.status === 'complete' ? `${route.score}` : '—'}
                      </td>
                      <td className="mono text-sm">
                        {route.status === 'complete' ? `${route.criticalScore}/85` : '—'}
                      </td>
                      <td className="mono text-sm">
                        {route.status === 'complete' ? `${route.hardeningScore}/15` : '—'}
                      </td>
                      <td className="mono text-sm">
                        {route.status === 'complete' ? `${route.durationMs} ms` : '—'}
                      </td>
                      {CORE_SECURITY_HEADERS_MULTI.map(header => (
                        <td key={header} className="text-center">
                          {route.status === 'complete' && route.headerStatus.has(header) && (
                            <StatusDot status={route.headerStatus.get(header)!} />
                          )}
                        </td>
                      ))}
                      <td>
                        {route.status === 'complete' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon btn-sm"
                            onClick={() => navigateToRoute(route.path)}
                            aria-label={`Inspect ${route.path} in Header Scanner`}
                            title="Inspect in Header Scanner"
                          >
                            <ExternalLinkIcon className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {route.status === 'error' && 'error' in route && route.error && (
                          <span className="text-critical text-xs mono" title={`${route.error.code}: ${route.error.message}`}>
                            {route.error.code}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Drift Alerts */}
          {summary.driftAlerts.length > 0 && (
            <section className="card" aria-label="Drift alerts">
              <h3 className="eyebrow mb-3">Drift Alerts</h3>
              <div className="space-y-3">
                {summary.driftAlerts.map((alert, idx) => (
                  <div key={idx} className={`p-3 rounded-lg border ${alert.severity === 'critical' ? 'border-critical/30 bg-critical/5' : 'border-warn/30 bg-warn/5'}`}>
                    <div className="flex items-start gap-2">
                      {alert.severity === 'critical' ? (
                        <AlertIcon className="h-4 w-4 text-critical shrink-0 mt-0.5" />
                      ) : (
                        <span className="text-warn shrink-0 mt-1">⚠</span>
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-sm">{alert.header}</p>
                        <p className="text-xs text-muted mt-0.5">{alert.message}</p>
                        <p className="text-xs text-muted mt-1 mono">
                          Strong: {alert.strongPath} → Weak/Missing: {alert.weakPaths.join(', ')}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Header Consistency Matrix (Expandable) */}
          <details className="card">
            <summary className="cursor-pointer flex items-center gap-2">
              <span className="eyebrow">Header Consistency Matrix</span>
              <span className="text-sm text-muted">({summary.headerConsistency.filter(h => h.status === 'consistent').length}/{CORE_SECURITY_HEADERS_MULTI.length} consistent)</span>
              <svg className="h-4 w-4 ml-auto" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </summary>
            <div className="mt-4 overflow-x-auto">
              <table className="data-table" role="table">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '220px' }}>Header</th>
                    <th scope="col" style={{ width: '120px' }}>Status</th>
                    {summary.routes.filter(r => r.status === 'complete').map(r => (
                      <th key={r.path} scope="col" className="mono text-[11px]">{r.path}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.headerConsistency.map((row, idx) => (
                    <tr key={`${row.header}-${idx}`}>
                      <td className="font-medium mono text-sm">{row.header}</td>
                      <td>
                        <span className={`badge ${row.status === 'consistent' ? 'badge-pass' : row.status === 'partial' ? 'badge-warn' : row.status === 'drifting' ? 'badge-warn' : 'badge-critical'}`}>
                          {row.status === 'consistent' ? '✅ Consistent' : row.status === 'partial' ? '⚠️ Partial' : row.status === 'drifting' ? '🟡 Drifting' : '❌ Missing'}
                        </span>
                      </td>
                      {summary.routes.filter(r => r.status === 'complete').map(r => (
                        <td key={r.path} className="mono text-[11px] break-all">
                          {row.valuesByPath.get(r.path) ? (
                            <code className="bg-canvas/50 px-1 py-0.5 rounded text-[10px]">{row.valuesByPath.get(r.path)!}</code>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
      </div>

      {/* AI Prompt Modal */}
      {showAiPrompt && summary && (
        <AiPromptModal
          prompt={buildMultiRouteAiPrompt(summary)}
          onClose={() => setShowAiPrompt(false)}
          onCopy={handleCopyAiPrompt}
          copied={copiedItem === 'ai-prompt'}
        />
      )}
    </div>
  );
}

// ============================================================================
// Sub-components
// ============================================================================

interface SummaryCardProps {
  label: string;
  value: string | number;
  max?: number;
  sublabel: string;
  tone: 'pass' | 'warn' | 'critical';
}

function SummaryCard({ label, value, max, sublabel, tone }: SummaryCardProps) {
  const toneClasses = {
    pass: 'border-pass/35 bg-pass/8 text-pass',
    warn: 'border-warn/35 bg-warn/8 text-warn',
    critical: 'border-critical/35 bg-critical/8 text-critical',
  };

  return (
    <div className={`flex flex-col items-center justify-center rounded-lg border px-4 py-3 ${toneClasses[tone]}`}>
      <span className="text-[10px] font-semibold tracking-widest text-muted uppercase">{label}</span>
      <span className="metric font-semibold text-3xl mt-1">
        {typeof value === 'number' && max ? `${value}` : value}
      </span>
      {max !== undefined && typeof value === 'number' && (
        <span className="text-xs text-muted mt-0.5">/ {max}</span>
      )}
      <span className="text-xs text-muted mt-0.5">{sublabel}</span>
    </div>
  );
}

interface StatusDotProps {
  status: 'pass' | 'warn' | 'fail' | 'missing';
}

function StatusDot({ status }: StatusDotProps) {
  const colors = {
    pass: 'bg-pass',
    warn: 'bg-warn',
    fail: 'bg-critical',
    missing: 'bg-muted',
  };
  const labels = {
    pass: 'Pass',
    warn: 'Warn',
    fail: 'Fail',
    missing: 'Missing',
  };
  return (
    <span
      className={`inline-block w-2 h-2 rounded-full ${colors[status]}`}
      title={labels[status]}
      aria-label={labels[status]}
    />
  );
}

interface AiPromptModalProps {
  prompt: string;
  onClose: () => void;
  onCopy: () => Promise<void>;
  copied: boolean;
}

function AiPromptModal({ prompt, onClose, onCopy, copied }: AiPromptModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="modal w-full max-w-4xl max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="multi-route-ai-prompt-title"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Structured prompt for coding agents</p>
            <h2 id="multi-route-ai-prompt-title" className="mt-1 text-base font-semibold">
              Copy Multi-Route Drift for AI / Agent
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Paste into Cursor, OpenCode, Claude Code, Copilot, or any AI coding assistant.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon shrink-0"
            onClick={onClose}
            aria-label="Close prompt"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true" focusable="false">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="modal-body flex flex-col min-h-0">
          <div className="relative flex-1 min-h-0">
            <pre className="code-block h-full overflow-auto">
              <code className="mono text-[11px] whitespace-pre-wrap">{prompt}</code>
            </pre>
            <button
              type="button"
              className="btn btn-primary btn-sm absolute bottom-2 right-2"
              onClick={onCopy}
              disabled={copied}
            >
              {copied ? (
                <>
                  <CheckIcon className="h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon className="h-3.5 w-3.5" />
                  Copy Prompt
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}