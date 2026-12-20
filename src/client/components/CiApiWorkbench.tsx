/**
 * HeaderVane — CI / API Workbench (v1.2)
 *
 * 100% client-side interactive workbench for generating CI/CD integration snippets
 * and exploring the free JSON API with a live playground.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CopyIcon,
  DownloadIcon,
  CheckIcon,
  AlertIcon,
  ExternalLinkIcon,
  TerminalIcon,
  ServerIcon,
  CodeIcon,
  PlayIcon,
  ShieldIcon,
} from './Icons';
import { TerminalIcon as TerminalIconAlias } from './Icons';
import { HoverFillButton } from './HoverFillButton';
import {
  generateAllSnippets,
  type CiGeneratorOptions,
  MIN_SCORE_OPTIONS,
  type MinScoreOption,
} from '../utils/ciGenerators';
import { parseUserUrl } from '../utils/url';
import { performScan, type ScanOutcome } from '../utils/api';
import type { ScanReport } from '../../worker/types';

type SnippetTab = 'github-actions' | 'curl' | 'fetch';
type PlaygroundStatus = 'idle' | 'loading' | 'success' | 'error';

interface PlaygroundResult {
  status: PlaygroundStatus;
  data?: ScanReport;
  error?: string;
  retryAfter?: number | null;
}

export function CiApiWorkbench() {
  // --- Config State ---
  const [targetUrl, setTargetUrl] = useState('https://example.com');
  const [minScore, setMinScore] = useState<MinScoreOption>(MIN_SCORE_OPTIONS[1]); // A: 85+
  const [failOnWafHold, setFailOnWafHold] = useState(false);
  const [apiBaseUrl, setApiBaseUrl] = useState('');

  // --- UI State ---
  const [activeTab, setActiveTab] = useState<SnippetTab>('github-actions');
  const [playgroundResult, setPlaygroundResult] = useState<PlaygroundResult>({ status: 'idle' });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  // Refs for auto-copy toast timeout
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize apiBaseUrl from window.location on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const origin = window.location.origin;
      setApiBaseUrl(origin);
    }
  }, []);

  // Validate target URL on change
  useEffect(() => {
    const parsed = parseUserUrl(targetUrl);
    setUrlError(parsed === null && targetUrl.length > 0 ? 'Invalid URL — must be http(s) without credentials or whitespace' : null);
  }, [targetUrl]);

  // Get current generator options
  const options: CiGeneratorOptions = {
    targetUrl,
    minScore: minScore.score,
    failOnWafHold,
    apiBaseUrl: apiBaseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
  };

  // Generate all snippets
  const snippets = generateAllSnippets(options);

  // Find current snippet
  const currentSnippet = snippets.find((s) => {
    if (activeTab === 'github-actions') return s.filename === 'headervane-check.yml';
    if (activeTab === 'curl') return s.filename === 'headervane-curl-gate.sh';
    return s.filename === 'headervane-scan.ts';
  });

  // Copy to clipboard
  const handleCopy = useCallback((content: string, id: string) => {
    navigator.clipboard.writeText(content).then(() => {
      setCopiedId(id);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => setCopiedId(null), 2000);
    });
  }, []);

  // Download as file
  const handleDownload = useCallback((content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  // Run live playground test
  const handleRunPlayground = useCallback(async () => {
    const parsed = parseUserUrl(targetUrl);
    if (parsed === null) {
      setPlaygroundResult({ status: 'error', error: 'Invalid target URL' });
      return;
    }

    setPlaygroundResult({ status: 'loading' });

    const outcome: ScanOutcome = await performScan(parsed.href);

    if (outcome.ok) {
      setPlaygroundResult({ status: 'success', data: outcome.report });
    } else {
      setPlaygroundResult({
        status: 'error',
        error: outcome.error.message,
        retryAfter: outcome.error.retryAfterSeconds ?? null,
      });
    }
  }, [targetUrl]);

  // Format JSON for display
  const formatJson = (obj: unknown): string => {
    try {
      return JSON.stringify(obj, null, 2);
    } catch {
      return String(obj);
    }
  };

  // Get grade badge class
  const getGradeClass = (grade: string): string => {
    if (grade === 'A+' || grade === 'A') return 'badge-pass';
    if (grade === 'B' || grade === 'C' || grade === 'HOLD') return 'badge-warn';
    return 'badge-critical';
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* ===== Page Header ===== */}
      <header className="pt-8 sm:pt-10 mb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.02em]">
          CI / API Integration
        </h1>
        <p className="text-[15px] sm:text-base text-muted mt-1.5">
          Automate security header checks in GitHub Actions or call the free
          zero-auth JSON API directly.
        </p>
      </header>

      {/* ===== Interactive Config Card ===== */}
      <section className="card-3d rounded-2xl p-6 space-y-5" aria-labelledby="config-heading">
        <h2 id="config-heading" className="text-lg font-semibold flex items-center gap-2">
          <ShieldIcon className="h-5 w-5 text-accent" />
          Configuration
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Target URL */}
          <div>
            <label htmlFor="ci-target-url" className="block text-sm font-medium text-muted mb-1.5">
              Target URL
            </label>
            <input
              id="ci-target-url"
              type="url"
              className={`input h-11 ${urlError ? 'aria-invalid="true"' : ''}`}
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://example.com"
              aria-describedby={urlError ? 'url-error' : 'url-hint'}
              aria-invalid={urlError !== null}
            />
            {urlError && (
              <p id="url-error" className="mt-1 text-sm text-critical" role="alert">{urlError}</p>
            )}
            {!urlError && (
              <p id="url-hint" className="mt-1 text-sm text-muted">
                The URL to scan. Deep links (?url=...) also populate this field.
              </p>
            )}
          </div>

          {/* Min Score Threshold */}
          <div>
            <label htmlFor="ci-min-score" className="block text-sm font-medium text-muted mb-1.5">
              Minimum Grade / Score
            </label>
            <select
              id="ci-min-score"
              className="input h-11"
              value={minScore.score}
              onChange={(e) => {
                const score = Number(e.target.value);
                const opt = MIN_SCORE_OPTIONS.find((o) => o.score === score);
                if (opt) setMinScore(opt);
              }}
            >
              {MIN_SCORE_OPTIONS.map((opt) => (
                <option key={opt.score} value={opt.score}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Fail on WAF Hold */}
          <div className="mt-4 pt-3.5 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="input h-4 w-4 accent-accent border-line rounded"
                checked={failOnWafHold}
                onChange={(e) => setFailOnWafHold(e.target.checked)}
                id="ci-fail-waf"
              />
              <span className="text-sm font-medium">Fail CI on WAF <code className="mono">HOLD</code></span>
            </label>
            <button
              type="button"
              className="btn btn-ghost btn-sm h-8 px-2 text-muted hover:text-ink"
              aria-label="Prevents transient bot challenges from breaking deploys"
            >
              <AlertIcon className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* API Base URL (hidden, auto-detected) */}
          <input
            type="hidden"
            id="ci-api-base"
            value={apiBaseUrl || (typeof window !== 'undefined' ? window.location.origin : '')}
            onChange={(e) => setApiBaseUrl(e.target.value)}
          />
        </div>
      </section>

      {/* ===== Generated Snippets ===== */}
      <section className="card-3d rounded-2xl p-6 space-y-5" aria-labelledby="snippets-heading">
        <div className="flex items-center justify-between">
          <h2 id="snippets-heading" className="text-lg font-semibold flex items-center gap-2">
            <CodeIcon className="h-5 w-5 text-accent" />
            Generated Snippets
          </h2>
          <div className="rounded-full border border-hairline bg-subtle p-1" role="tablist" aria-label="Snippet format">
            <button
              role="tab"
              aria-selected={activeTab === 'github-actions'}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                activeTab === 'github-actions'
                  ? 'bg-ink text-canvas shadow-sm'
                  : 'text-muted hover:text-ink hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
              onClick={() => setActiveTab('github-actions')}
            >
              <TerminalIcon className="h-3.5 w-3.5 shrink-0" />
              GitHub Actions
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'curl'}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                activeTab === 'curl'
                  ? 'bg-ink text-canvas shadow-sm'
                  : 'text-muted hover:text-ink hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
              onClick={() => setActiveTab('curl')}
            >
              <TerminalIconAlias className="h-3.5 w-3.5 shrink-0" />
              curl + jq
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'fetch'}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                activeTab === 'fetch'
                  ? 'bg-ink text-canvas shadow-sm'
                  : 'text-muted hover:text-ink hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
              onClick={() => setActiveTab('fetch')}
            >
              <CodeIcon className="h-3.5 w-3.5 shrink-0" />
              Node / TS
            </button>
          </div>
        </div>

        {currentSnippet && (
          <div className="space-y-3" role="tabpanel" aria-labelledby="snippets-heading">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted mono">{currentSnippet.filename}</span>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm flex items-center gap-1.5"
                  onClick={() => handleCopy(currentSnippet.content, currentSnippet.filename)}
                  aria-label={copiedId === currentSnippet.filename ? 'Copied!' : 'Copy to clipboard'}
                >
                  {copiedId === currentSnippet.filename ? (
                    <CheckIcon className="h-3.5 w-3.5 text-pass" />
                  ) : (
                    <CopyIcon className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedId === currentSnippet.filename ? 'Copied!' : 'Copy'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm flex items-center gap-1.5"
                  onClick={() => handleDownload(currentSnippet.content, currentSnippet.filename)}
                  aria-label={`Download ${currentSnippet.filename}`}
                >
                  <DownloadIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </button>
              </div>
            </div>

            <pre className="bg-[#0B0F17] text-slate-100 border border-white/15 rounded-xl font-mono text-[13px] p-3 max-h-[380px] overflow-y-auto" role="code" data-testid="snippet-code-block">{currentSnippet.content.trim()}</pre>

            {/* GitHub Actions specific hint */}
            {activeTab === 'github-actions' && (
              <p className="text-sm text-muted flex items-center gap-1.5">
                <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
                Save as <code className="mono">.github/workflows/headervane-check.yml</code> in your repo.
                Runs on PR, manual dispatch, and weekly (Mondays 06:00 UTC).
              </p>
            )}

            {/* curl specific hint */}
            {activeTab === 'curl' && (
              <p className="text-sm text-muted flex items-center gap-1.5">
                <TerminalIcon className="h-3.5 w-3.5 shrink-0" />
                Requires <code className="mono">jq</code>. Exits 1 if score &lt; {minScore.score} ({minScore.grade}).
                {failOnWafHold && ' Also fails on WAF HOLD grade.'}
              </p>
            )}

            {/* Node/TS specific hint */}
            {activeTab === 'fetch' && (
              <p className="text-sm text-muted flex items-center gap-1.5">
                <CodeIcon className="h-3.5 w-3.5 shrink-0" />
                Minimal <code className="mono">fetch()</code> POST example. Add to your CI script or Node job.
              </p>
            )}
          </div>
        )}
      </section>

      {/* ===== Free JSON API Reference & Live Playground ===== */}
      <section className="card-3d rounded-2xl p-6 space-y-6" aria-labelledby="api-heading">
        <h2 id="api-heading" className="text-lg font-semibold flex items-center gap-2">
          <ServerIcon className="h-5 w-5 text-accent" />
          Free JSON API Reference &amp; Live Playground
        </h2>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* API Documentation */}
          <div className="space-y-4">
            <h3 className="font-medium text-sm uppercase tracking-wide text-muted">Endpoints</h3>

            <div className="space-y-3">
              {/* POST /api/scan */}
              <div className="card-elevated p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge badge-pass mono">POST</span>
                  <code className="mono text-sm">/api/scan</code>
                </div>
                <p className="text-sm text-muted">Scan a target URL and return the full HeaderVane report.</p>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Request Body:</p>
                  <pre className="bg-[#0B0F17] text-slate-100 border border-white/15 rounded-xl font-mono text-[13px] p-3 text-xs"><code>{JSON.stringify({ url: 'https://example.com' }, null, 2)}</code></pre>
                  <p className="font-medium">Response (200):</p>
                  <pre className="bg-[#0B0F17] text-slate-100 border border-white/15 rounded-xl font-mono text-[13px] p-3 text-xs"><code>{JSON.stringify({
                    ok: true,
                    report: {
                      grade: 'A',
                      score: 90,
                      scannedUrl: 'https://example.com/',
                      timestamp: '2026-12-15T...',
                      waf: { detected: false },
                      findings: [],
                    },
                  }, null, 2)}</code></pre>
                </div>
              </div>

              {/* GET /api/scan?url=... */}
              <div className="card-elevated p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge badge-neutral mono">GET</span>
                  <code className="mono text-sm">/api/scan?url=...</code>
                </div>
                <p className="text-sm text-muted">Same scan via query parameter (for curl/scripts without JSON body).</p>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">Example:</p>
                  <pre className="bg-[#0B0F17] text-slate-100 border border-white/15 rounded-xl font-mono text-[13px] p-3 text-xs"><code>curl "https://headervane.loklabs.workers.dev/api/scan?url=https%3A%2F%2Fexample.com"</code></pre>
                </div>
              </div>
            </div>

            {/* Rate Limits & Privacy */}
            <div className="space-y-3">
              <h3 className="font-medium text-sm uppercase tracking-wide text-muted">Rate Limits &amp; Privacy</h3>

              <div className="card-elevated p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="badge badge-warn mono">10 req / 60s</span>
                  <span className="text-sm text-muted">Per IP, sliding window</span>
                </div>
                <p className="text-sm text-muted">
                  Exceeding the limit returns <code className="mono">429 Too Many Requests</code> with a
                  <code className="mono">Retry-After</code> header (seconds until next window).
                </p>
              </div>

              <div className="card-elevated p-4 space-y-2 border-pass/30">
                <div className="flex items-center gap-2">
                  <ShieldIcon className="h-4 w-4 text-pass" />
                  <span className="font-medium text-sm">Zero-Log Privacy Guarantee</span>
                </div>
                <ul className="text-sm text-muted space-y-1 list-disc list-inside">
                  <li>No scanned URLs, domains, headers, or client IPs are logged.</li>
                  <li>Only anonymized error codes: <code className="mono">SSRF_BLOCKED</code>, <code className="mono">TIMEOUT</code>, <code className="mono">RATE_LIMITED</code>, <code className="mono">UPSTREAM_ERROR</code>.</li>
                  <li>No public "Recent Scans" wall — your scans stay private.</li>
                </ul>
              </div>
            </div>

            {/* Error Codes */}
            <div className="space-y-3">
              <h3 className="font-medium text-sm uppercase tracking-wide text-muted">Standard Error Codes (<code className="mono">ScanErrorCode</code>)</h3>
              <div className="card-elevated p-4">
                <table className="data-table text-sm">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Meaning</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><code className="mono">SSRF_BLOCKED</code></td>
                      <td>Target blocked by SSRF protection (private IP, metadata endpoint, etc.)</td>
                    </tr>
                    <tr>
                      <td><code className="mono">TIMEOUT</code></td>
                      <td>Upstream request exceeded 8-second total timeout</td>
                    </tr>
                    <tr>
                      <td><code className="mono">RATE_LIMITED</code></td>
                      <td>Per-IP limit exceeded; check <code className="mono">Retry-After</code> header</td>
                    </tr>
                    <tr>
                      <td><code className="mono">UPSTREAM_ERROR</code></td>
                      <td>Target unreachable, DNS failure, or non-HTTP response</td>
                    </tr>
                    <tr>
                      <td><code className="mono">INVALID_URL</code></td>
                      <td>Client-side validation failed (non-http(s), credentials, whitespace)</td>
                    </tr>
                    <tr>
                      <td><code className="mono">TOO_MANY_REDIRECTS</code></td>
                      <td>Redirect chain exceeded 6 hops</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Live Playground */}
          <div className="space-y-4">
            <h3 className="font-medium text-sm uppercase tracking-wide text-muted">Live Playground</h3>

            <div className="card-elevated p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-muted">Test the API against your configured Target URL:</span>
                <HoverFillButton
                  variant="solid"
                  onClick={handleRunPlayground}
                  disabled={playgroundResult.status === 'loading' || urlError !== null}
                  aria-busy={playgroundResult.status === 'loading'}
                >
                  {playgroundResult.status === 'loading' ? (
                    <>
                      <PlayIcon className="h-3.5 w-3.5 animate-spin" />
                      Running…
                    </>
                  ) : (
                    <>
                      <PlayIcon className="h-3.5 w-3.5" />
                      Run Live Test Call
                    </>
                  )}
                </HoverFillButton>
              </div>

              {playgroundResult.status === 'success' && playgroundResult.data && (
                <div className="space-y-3" role="region" aria-label="Live API response">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className={`badge mono ${getGradeClass(playgroundResult.data.grade)}`}>
                      Grade: {playgroundResult.data.grade}
                    </span>
                    <span className="badge badge-neutral mono">
                      Score: {playgroundResult.data.score}/100
                    </span>
                    {playgroundResult.data.waf?.detected && (
                      <span className="badge badge-warn mono">WAF: HOLD</span>
                    )}
                    <span className="badge badge-neutral mono text-xs">
                      {new Date(playgroundResult.data.scannedAt).toLocaleString()}
                    </span>
                  </div>

                  <details className="group">
                    <summary className="cursor-pointer text-sm font-medium text-muted flex items-center gap-1.5">
                      <CodeIcon className="h-3.5 w-3.5" />
                      View full JSON response
                      <span className="group-open:rotate-90 transition-transform">▸</span>
                    </summary>
                    <pre className="bg-[#0B0F17] text-slate-100 border border-white/15 rounded-xl font-mono text-[13px] p-3 text-xs mt-2 overflow-x-auto">
                      <code>{formatJson(playgroundResult.data)}</code>
                    </pre>
                  </details>
                </div>
              )}

              {playgroundResult.status === 'error' && (
                <div className="space-y-2 p-3 rounded-lg bg-critical/10 border border-critical/30" role="alert">
                  <div className="flex items-center gap-2 text-critical">
                    <AlertIcon className="h-4 w-4 shrink-0" />
                    <span className="font-medium">Request Failed</span>
                  </div>
                  <p className="text-sm text-muted">{playgroundResult.error}</p>
                  {playgroundResult.retryAfter !== null && playgroundResult.retryAfter !== undefined && (
                    <p className="text-sm text-muted">
                      Retry after: <code className="mono">{playgroundResult.retryAfter}s</code>
                    </p>
                  )}
                </div>
              )}

              {playgroundResult.status === 'idle' && (
                <p className="text-sm text-muted text-center py-4">
                  Click "Run Live Test Call" to execute a real scan against <code className="mono">{targetUrl}</code>.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}