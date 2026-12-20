/**
 * HeaderVane — Header Diff / Drift Comparator (Client-Side UI)
 * Side-by-side comparison of two scan targets (e.g., Production vs Staging).
 * 100% client-side, reuses existing /api/scan endpoint.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { performScan, type ScanOutcome } from '../utils/api';
import { parseUserUrl } from '../utils/url';
import { invalidUrlError } from '../utils/errors';
import {
  computeHeaderDiff,
  filterDiffs,
  getClassificationClass,
  getClassificationLabel,
  buildDiffAiPrompt,
  buildDiffMarkdown,
  generateDiffFilename,
  type HeaderDiffResult,
  type HeaderDiffRow,
} from '../utils/headerDiff';
import { downloadBlob, copyToClipboard } from '../utils/exporters';
import {
  ShieldIcon,
  SwapIcon,
  CopyIcon,
  CheckIcon,
  DownloadIcon,
  AlertIcon,
  FilterIcon,
  ServerIcon,
  CodeIcon,
} from './Icons';
import { HoverFillButton } from './HoverFillButton';
import { formatTimestamp } from '../utils/score';

export function HeaderDiff() {
  // Target A (Baseline / Production)
  const [inputA, setInputA] = useState('');
  const [reportA, setReportA] = useState<ScanOutcome | null>(null);
  const [isLoadingA, setIsLoadingA] = useState(false);
  const [localErrorA, setLocalErrorA] = useState<ReturnType<typeof invalidUrlError> | null>(null);

  // Target B (Compare / Staging)
  const [inputB, setInputB] = useState('');
  const [reportB, setReportB] = useState<ScanOutcome | null>(null);
  const [isLoadingB, setIsLoadingB] = useState(false);
  const [localErrorB, setLocalErrorB] = useState<ReturnType<typeof invalidUrlError> | null>(null);

  // Diff result
  const [diffResult, setDiffResult] = useState<HeaderDiffResult | null>(null);
  const [isDiffComputing, setIsDiffComputing] = useState(false);

  // UI state
  const [filter, setFilter] = useState<'all' | 'drift' | 'regressions' | 'improvements' | 'matching'>('drift');
  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const [aiStack, setAiStack] = useState<'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy'>('cloudflare');
  const [aiCspMode, setAiCspMode] = useState<'report-only' | 'enforce'>('report-only');
  const [aiHstsStage, setAiHstsStage] = useState<1 | 2 | 3>(1);

  const abortControllerRefA = useRef<AbortController | null>(null);
  const abortControllerRefB = useRef<AbortController | null>(null);

  // Scan Target A
  const handleScanA = useCallback(async (rawInput: string) => {
    const parsed = parseUserUrl(rawInput);
    if (parsed === null) {
      setLocalErrorA(invalidUrlError());
      return;
    }
    const target = parsed.href;
    setInputA(target);
    setLocalErrorA(null);
    setIsLoadingA(true);
    abortControllerRefA.current = new AbortController();

    const outcome = await performScan(target, abortControllerRefA.current.signal);
    setReportA(outcome);
    setIsLoadingA(false);
  }, []);

  // Scan Target B
  const handleScanB = useCallback(async (rawInput: string) => {
    const parsed = parseUserUrl(rawInput);
    if (parsed === null) {
      setLocalErrorB(invalidUrlError());
      return;
    }
    const target = parsed.href;
    setInputB(target);
    setLocalErrorB(null);
    setIsLoadingB(true);
    abortControllerRefB.current = new AbortController();

    const outcome = await performScan(target, abortControllerRefB.current.signal);
    setReportB(outcome);
    setIsLoadingB(false);
  }, []);

  // Swap inputs and reports
  const handleSwap = useCallback(() => {
    const tempInput = inputA;
    setInputA(inputB);
    setInputB(tempInput);

    setReportA(reportB);
    setReportB(reportA);
    setLocalErrorA(localErrorB);
    setLocalErrorB(localErrorA);
    setDiffResult(null);
  }, [inputA, inputB, reportA, reportB, localErrorA, localErrorB]);

  // Compare targets - compute diff. Scans both targets first if reports
  // aren't already loaded, then computes the diff. Auto-compare (the
  // useEffect below) still runs when both reports are already available.
  // The button is enabled whenever both inputs contain non-empty valid URLs
  // and nothing is scanning or computing (Fix: Compare Targets disabled deadlock).
  const handleCompare = useCallback(async () => {
    const parsedA = parseUserUrl(inputA);
    const parsedB = parseUserUrl(inputB);
    if (!parsedA || !parsedB || isLoadingA || isLoadingB || isDiffComputing) return;

    setIsDiffComputing(true);
    try {
      // Use existing reports if available; otherwise scan both targets.
      const outcomeA = reportA?.ok ? reportA : await performScan(parsedA.href);
      const outcomeB = reportB?.ok ? reportB : await performScan(parsedB.href);

      if (!outcomeA.ok || !outcomeB.ok) {
        if (!reportA?.ok) setReportA(outcomeA);
        if (!reportB?.ok) setReportB(outcomeB);
        return;
      }

      setReportA(outcomeA);
      setReportB(outcomeB);

      // Small delay to show loading state
      await new Promise(r => setTimeout(r, 50));
      const diff = computeHeaderDiff(outcomeA.report, outcomeB.report);
      setDiffResult(diff);
    } finally {
      setIsDiffComputing(false);
    }
  }, [reportA, reportB, inputA, inputB, isLoadingA, isLoadingB, isDiffComputing]);

  // Auto-compare when both reports are ready
  useEffect(() => {
    if (reportA?.ok && reportB?.ok && !diffResult) {
      handleCompare();
    }
  }, [reportA, reportB, diffResult, handleCompare]);

  // Rescan handlers
  const handleRescanA = useCallback(() => {
    handleScanA(inputA.trim() || (reportA?.ok ? reportA.report.scannedUrl : ''));
  }, [inputA, reportA, handleScanA]);

  const handleRescanB = useCallback(() => {
    handleScanB(inputB.trim() || (reportB?.ok ? reportB.report.scannedUrl : ''));
  }, [inputB, reportB, handleScanB]);

  // Export handlers
  const handleCopyAiPrompt = useCallback(async () => {
    if (!diffResult) return;
    const prompt = buildDiffAiPrompt(diffResult, { stack: aiStack, cspMode: aiCspMode, hstsStage: aiHstsStage });
    const success = await copyToClipboard(prompt);
    if (success) {
      setCopiedItem('ai-prompt');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [diffResult, aiStack, aiCspMode, aiHstsStage]);

  const handleDownloadMarkdown = useCallback(() => {
    if (!diffResult) return;
    const markdown = buildDiffMarkdown(diffResult);
    const filename = generateDiffFilename(diffResult);
    downloadBlob(markdown, filename, 'text/markdown');
  }, [diffResult]);

  // Filter pills
  const FILTERS = [
    { value: 'all', label: 'All', icon: null },
    { value: 'drift', label: 'Drift Only', icon: FilterIcon },
    { value: 'regressions', label: 'Regressions', icon: AlertIcon },
    { value: 'improvements', label: 'Improvements', icon: ShieldIcon },
    { value: 'matching', label: 'Matching', icon: CheckIcon },
  ] as const;

  const isHoldA = reportA?.ok === true && reportA.report.grade === 'HOLD';
  const isHoldB = reportB?.ok === true && reportB.report.grade === 'HOLD';

  return (
    <div className="pb-8" role="region" aria-label="Header Diff">
      {/* Header */}
      <div className="mx-auto mb-6 max-w-4xl pt-8 sm:pt-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">Header Diff</h1>
            <p className="mt-2 text-[15px] text-muted sm:text-base">
              Compare security headers between two targets (e.g., Production vs Staging) to detect drift.
            </p>
          </div>
          {diffResult && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm h-10"
                onClick={handleDownloadMarkdown}
                aria-label="Download Header Drift Markdown report"
              >
                <DownloadIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Export .md</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm h-10"
                onClick={() => setShowAiPrompt(true)}
                aria-haspopup="dialog"
                disabled={isHoldA || isHoldB}
              >
                <CopyIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Copy Diff for AI</span>
                <span className="sm:hidden">AI Prompt</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-4xl space-y-6">
      {/* Dual Target Input Form */}
      <section className="card-3d mx-auto max-w-4xl space-y-5 rounded-2xl p-6 sm:p-7" aria-labelledby="targets-heading">
        <h3 id="targets-heading" className="eyebrow">Targets</h3>

        <div className="grid items-end gap-4 md:grid-cols-[1fr_auto_1fr]">
          {/* Target A */}
          <TargetInput
            label="Target A (Baseline / Production)"
            badge="A"
            value={inputA}
            onChange={setInputA}
            onSubmit={handleScanA}
            onRescan={handleRescanA}
            isLoading={isLoadingA}
            error={localErrorA}
            report={reportA}
            disabled={isLoadingB}
          />

          {/* Swap Button */}
          <button
            type="button"
            className="mx-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-hairline bg-subtle text-muted transition hover:border-cobalt hover:text-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:cursor-not-allowed disabled:opacity-50"
            onClick={handleSwap}
            aria-label="Swap Target A and Target B"
            title="Swap targets"
            disabled={isLoadingA || isLoadingB}
          >
            <SwapIcon className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Swap A ↔ B</span>
          </button>

          {/* Target B */}
          <TargetInput
            label="Target B (Compare / Staging)"
            badge="B"
            value={inputB}
            onChange={setInputB}
            onSubmit={handleScanB}
            onRescan={handleRescanB}
            isLoading={isLoadingB}
            error={localErrorB}
            report={reportB}
            disabled={isLoadingA}
          />
        </div>

        {/* Compare CTA */}
        <div className="flex justify-center pt-2">
          <HoverFillButton
            variant="solid"
            withArrow={!isDiffComputing}
            className="h-11 w-full sm:w-auto"
            onClick={handleCompare}
            disabled={!(
              inputA.trim() &&
              inputB.trim() &&
              parseUserUrl(inputA) &&
              parseUserUrl(inputB)
            ) || isLoadingA || isLoadingB || isDiffComputing}
            aria-busy={isDiffComputing}
          >
            {isDiffComputing ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="M12 3a9 9 0 1 0 9 9" />
                </svg>
                Comparing…
              </>
            ) : (
              <>
                <ShieldIcon className="h-4 w-4" aria-hidden="true" />
                Compare Targets
              </>
            )}
          </HoverFillButton>
        </div>

        {/* Per-target error messages */}
        {(localErrorA || (reportA && !reportA.ok)) && (
          <TargetError error={localErrorA ?? (reportA && !reportA.ok ? reportA.error : invalidUrlError())} label="Target A" />
        )}
        {(localErrorB || (reportB && !reportB.ok)) && (
          <TargetError error={localErrorB ?? (reportB && !reportB.ok ? reportB.error : invalidUrlError())} label="Target B" />
        )}
      </section>

      {/* Diff Results */}
      {diffResult && (
        <>
          {/* Executive Delta Summary */}
          <ExecutiveSummary diff={diffResult} />

          {/* WAF Hold Banner */}
          {(isHoldA || isHoldB) && reportA?.ok && reportB?.ok && (
            <WafHoldBanner
              baselineHold={isHoldA}
              targetHold={isHoldB}
              baselineWaf={reportA.report.waf}
              targetWaf={reportB.report.waf}
            />
          )}

          {/* Filterable Drift Breakdown */}
          <DriftBreakdown
            diff={diffResult}
            filter={filter}
            onFilterChange={setFilter}
            filters={FILTERS}
          />

          {/* CSP Directive Diff */}
          <CspDirectiveDiffSection diff={diffResult} />
        </>
      )}
      </div>

      {/* AI Prompt Modal */}
      {showAiPrompt && diffResult && (
        <AiPromptModal
          diff={diffResult}
          stack={aiStack}
          cspMode={aiCspMode}
          hstsStage={aiHstsStage}
          onClose={() => setShowAiPrompt(false)}
          onStackChange={setAiStack}
          onCspModeChange={setAiCspMode}
          onHstsStageChange={setAiHstsStage}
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

interface TargetInputProps {
  label: string;
  badge: 'A' | 'B';
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onRescan: () => void;
  isLoading: boolean;
  error: ReturnType<typeof invalidUrlError> | null;
  report: ScanOutcome | null;
  disabled: boolean;
}

function TargetInput({
  label,
  badge,
  value,
  onChange,
  onSubmit,
  onRescan,
  isLoading,
  error,
  report,
  disabled,
}: TargetInputProps) {
  const reportData = report !== null && report.ok === true ? report.report : null;
  const hasReport = reportData !== null;
  const isHold = hasReport && reportData.grade === 'HOLD';

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isLoading && !disabled) {
      onSubmit(value);
    }
  };

  return (
    <div className={`space-y-3 ${disabled ? 'opacity-50' : ''}`}>
      <label htmlFor={`target-${label.toLowerCase().replace(/\s+/g, '-')}`} className="block">
        <div className="mb-1.5 flex items-center gap-2 text-sm font-medium">
          <span
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold ${
              badge === 'A' ? 'bg-ink text-canvas' : 'bg-cobalt text-white dark:bg-accent-solid'
            }`}
            aria-hidden="true"
          >
            {badge}
          </span>
          {label}
        </div>
        <div className="relative">
          <input
            id={`target-${label.toLowerCase().replace(/\s+/g, '-')}`}
            type="url"
            className="input w-full pr-10"
            value={value}
            onChange={e => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="example.com or https://example.com"
            disabled={isLoading || disabled}
            aria-invalid={error !== null}
            aria-describedby={error ? `${label}-error` : hasReport ? `${label}-status` : undefined}
            autoComplete="off"
          />
          {isLoading ? (
            <svg className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M12 3a9 9 0 1 0 9 9" />
            </svg>
          ) : reportData ? (
            <GradeBadge grade={reportData.grade} className="absolute right-3 top-1/2 -translate-y-1/2" />
          ) : null}
        </div>
        {error && (
          <p id={`${label}-error`} className="mt-1.5 text-xs text-critical" role="alert">
            {error.title}: {error.message}
          </p>
        )}
        {hasReport && !error && reportData && (
          <p id={`${label}-status`} className="mt-1.5 text-xs text-muted flex items-center gap-1.5">
            <span className="mono">{formatTimestamp(reportData.scannedAt)}</span>
            <span className="metric">{reportData.durationMs} ms</span>
            {isHold && <span className="badge badge-warn">HOLD</span>}
          </p>
        )}
      </label>

      {hasReport && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary btn-sm flex-1"
            onClick={onRescan}
            disabled={isLoading || disabled}
            aria-label={`Re-scan ${label}`}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            Re-scan
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (reportData) copyToClipboard(reportData.scannedUrl);
            }}
            aria-label={`Copy ${label} URL`}
            title="Copy URL"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

function GradeBadge({ grade, className }: { grade: string; className?: string }) {
  const tones: Record<string, 'pass' | 'warn' | 'critical'> = {
    'A+': 'pass', 'A': 'pass', 'B': 'warn', 'C': 'warn', 'D': 'critical', 'F': 'critical', 'HOLD': 'warn',
  };
  const tone = tones[grade] ?? 'warn';
  const toneClass = tone === 'pass' ? 'bg-pass' : tone === 'warn' ? 'bg-warn' : 'bg-critical';

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${toneClass} text-white ${className ?? ''}`}>
      {grade}
    </span>
  );
}

function TargetError({ error, label }: { error: ReturnType<typeof invalidUrlError>; label: string }) {
  return (
    <div className="card-elevated border-critical/30 p-3" role="alert">
      <div className="flex items-start gap-2">
        <AlertIcon className="h-4 w-4 text-critical shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="font-medium text-critical">{label} — {error.title}</p>
          <p className="text-sm text-muted mt-0.5">{error.message}</p>
          {error.detail && <p className="text-xs text-muted mt-1 mono break-all">{error.detail}</p>}
          {error.retryAfterSeconds && (
            <p className="text-xs text-warn mt-1">Retry after {error.retryAfterSeconds} seconds.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// Executive Summary
interface ExecutiveSummaryProps {
  diff: HeaderDiffResult;
}

function ExecutiveSummary({ diff }: ExecutiveSummaryProps) {
  const { baseline, target, scoreDeltas } = diff;
  const isHoldA = baseline.grade === 'HOLD';
  const isHoldB = target.grade === 'HOLD';

  const toneA = getGradeTone(baseline.grade);
  const toneB = getGradeTone(target.grade);

  return (
    <section className="card" aria-label="Executive delta summary">
      <h3 className="eyebrow mb-3">Executive Delta Summary</h3>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Baseline Grade */}
        <GradeCard
          label="Baseline (A)"
          sublabel="Production"
          grade={baseline.grade}
          score={baseline.score}
          tone={toneA}
          isHold={isHoldA}
        />

        {/* Target Grade */}
        <GradeCard
          label="Target (B)"
          sublabel="Staging"
          grade={target.grade}
          score={target.score}
          tone={toneB}
          isHold={isHoldB}
        />

        {/* Overall Delta */}
        <DeltaCard
          label="Overall Score Delta"
          value={scoreDeltas.overallDelta}
          max={100}
          tone={scoreDeltas.overallDelta >= 0 ? 'pass' : 'critical'}
        />

        {/* Critical Delta */}
        <DeltaCard
          label="Critical Security Delta"
          value={scoreDeltas.criticalDelta}
          max={85}
          tone={scoreDeltas.criticalDelta >= 0 ? 'pass' : 'critical'}
        />

        {/* Hardening Delta */}
        <DeltaCard
          label="Hardening Bonus Delta"
          value={scoreDeltas.hardeningDelta}
          max={15}
          tone={scoreDeltas.hardeningDelta >= 0 ? 'pass' : 'critical'}
        />

        {/* Redirect Hop Delta */}
        <DeltaCard
          label="Redirect Hop Delta"
          value={scoreDeltas.redirectHopDelta}
          tone={scoreDeltas.redirectHopDelta <= 0 ? 'pass' : 'warn'}
        />
      </div>

      {(isHoldA || isHoldB) && (
        <div className="mt-3 p-3 rounded-md bg-warn/10 border border-warn/30">
          <div className="flex items-center gap-2 text-warn">
            <AlertIcon className="h-4 w-4" />
            <span className="text-sm font-medium">
              {isHoldA && isHoldB ? 'Both targets' : isHoldA ? 'Baseline (A)' : 'Target (B)'}
              {' '}returned a WAF/bot challenge (Grade: HOLD). Scores reflect the WAF, not the origin application.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

function getGradeTone(grade: string): 'pass' | 'warn' | 'critical' {
  switch (grade) {
    case 'A+':
    case 'A':
      return 'pass';
    case 'B':
    case 'C':
    case 'HOLD':
      return 'warn';
    default:
      return 'critical';
  }
}

interface GradeCardProps {
  label: string;
  sublabel: string;
  grade: string;
  score: number;
  tone: 'pass' | 'warn' | 'critical';
  isHold: boolean;
}

function GradeCard({ label, sublabel, grade, score, tone, isHold }: GradeCardProps) {
  const toneClasses = {
    pass: 'border-pass/35 bg-pass/8 text-pass',
    warn: 'border-warn/35 bg-warn/8 text-warn',
    critical: 'border-critical/35 bg-critical/8 text-critical',
  };

  return (
    <div className={`flex flex-col items-center justify-center rounded-lg border px-4 py-3 ${toneClasses[tone]}`}>
      <span className="text-[10px] font-semibold tracking-widest text-muted uppercase">{label}</span>
      <span className="text-[10px] text-muted">{sublabel}</span>
      <span className={`metric font-semibold ${isHold ? 'text-2xl' : 'text-4xl'} mt-1`} aria-label={`Grade ${grade}`}>
        {grade}
      </span>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="metric text-lg font-semibold">{score}</span>
        <span className="text-sm text-muted">/ 100</span>
      </div>
      {isHold && <span className="mt-1 badge badge-warn">HOLD</span>}
    </div>
  );
}

interface DeltaCardProps {
  label: string;
  value: number;
  max?: number;
  tone: 'pass' | 'warn' | 'critical';
}

function DeltaCard({ label, value, max, tone }: DeltaCardProps) {
  const toneClasses = {
    pass: 'text-pass',
    warn: 'text-warn',
    critical: 'text-critical',
  };

  const bgClasses = {
    pass: 'bg-pass/10 border-pass/30',
    warn: 'bg-warn/10 border-warn/30',
    critical: 'bg-critical/10 border-critical/30',
  };

  return (
    <div className={`flex flex-col items-center justify-center rounded-lg border px-4 py-3 ${bgClasses[tone]}`}>
      <span className="text-[10px] font-semibold tracking-widest text-muted uppercase">{label}</span>
      <span className={`metric font-semibold text-3xl mt-1 ${toneClasses[tone]}`}>
        {value >= 0 ? '+' : ''}{value}
      </span>
      {max !== undefined && (
        <span className="text-xs text-muted mt-0.5">/ {max}</span>
      )}
    </div>
  );
}

// WAF Hold Banner
interface WafHoldBannerProps {
  baselineHold: boolean;
  targetHold: boolean;
  baselineWaf: { detected: boolean; provider: string | null; reason: string | null; status: number | null };
  targetWaf: { detected: boolean; provider: string | null; reason: string | null; status: number | null };
}

function WafHoldBanner({ baselineHold, targetHold, baselineWaf, targetWaf }: WafHoldBannerProps) {
  return (
    <div className="card-elevated border-warn/30 bg-warn/5" role="alert" aria-live="polite">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <AlertIcon className="h-5 w-5 text-warn shrink-0" />
          <div>
            <p className="font-medium text-warn">WAF / Bot Challenge Detected</p>
            <p className="text-sm text-muted">
              {baselineHold && targetHold
                ? 'Both targets returned challenge pages — grades are on HOLD.'
                : baselineHold
                ? 'Baseline (Production) returned a challenge page — grade is on HOLD.'
                : 'Target (Staging) returned a challenge page — grade is on HOLD.'}
              Scores reflect the WAF response, not your application headers.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {baselineHold && (
            <span className="badge badge-warn flex items-center gap-1">
              <ServerIcon className="h-2.5 w-2.5" />
              Baseline: {baselineWaf.provider ?? 'Unknown'} (HTTP {baselineWaf.status ?? '—'})
            </span>
          )}
          {targetHold && (
            <span className="badge badge-warn flex items-center gap-1">
              <CodeIcon className="h-2.5 w-2.5" />
              Target: {targetWaf.provider ?? 'Unknown'} (HTTP {targetWaf.status ?? '—'})
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// Drift Breakdown
interface DriftBreakdownProps {
  diff: HeaderDiffResult;
  filter: 'all' | 'drift' | 'regressions' | 'improvements' | 'matching';
  onFilterChange: (filter: 'all' | 'drift' | 'regressions' | 'improvements' | 'matching') => void;
  filters: readonly { value: 'all' | 'drift' | 'regressions' | 'improvements' | 'matching'; label: string; icon: React.ComponentType<{ className?: string }> | null }[];
}

function DriftBreakdown({ diff, filter, onFilterChange, filters }: DriftBreakdownProps) {
  const filteredRows = filterDiffs(diff.headerDiffs, filter);
  const coreRows = filteredRows.filter(r => r.isCoreSecurity);
  const reconRows = filteredRows.filter(r => !r.isCoreSecurity);

  return (
    <section className="card" aria-label="Header drift breakdown">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <h3 className="eyebrow">Header Drift Breakdown</h3>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter drift view">
          {filters.map(f => (
            <button
              key={f.value}
              type="button"
              className={`btn btn-sm ${filter === f.value ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => onFilterChange(f.value)}
              aria-pressed={filter === f.value}
            >
              {f.icon && <f.icon className="h-3 w-3" />}
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {coreRows.length > 0 && (
        <div className="mb-6">
          <h4 className="text-xs font-semibold tracking-widest text-muted uppercase mb-3">Core Security Headers</h4>
          <HeaderDiffTable rows={coreRows} />
        </div>
      )}

      {reconRows.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold tracking-widest text-muted uppercase mb-3">Reconnaissance Headers</h4>
          <HeaderDiffTable rows={reconRows} />
        </div>
      )}

      {filteredRows.length === 0 && (
        <div className="text-center py-8 text-muted">
          <FilterIcon className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No headers match the current filter.</p>
        </div>
      )}
    </section>
  );
}

interface HeaderDiffTableProps {
  rows: HeaderDiffRow[];
}

function HeaderDiffTable({ rows }: HeaderDiffTableProps) {
  return (
    <div className="table-wrap">
      <table className="data-table" role="table">
        <thead>
          <tr>
            <th scope="col" style={{ width: '200px' }}>Header</th>
            <th scope="col">Baseline (A)</th>
            <th scope="col">Target (B)</th>
            <th scope="col" style={{ width: '140px' }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${row.header}-${i}`} className={row.classification === 'same' ? 'opacity-60' : ''}>
              <td className="font-medium mono text-sm">{row.header}</td>
              <td className="mono text-sm break-all">
                {row.baselineValue ? (
                  <code className="bg-canvas/50 px-1.5 py-0.5 rounded">{row.baselineValue}</code>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td className="mono text-sm break-all">
                {row.targetValue ? (
                  <code className="bg-canvas/50 px-1.5 py-0.5 rounded">{row.targetValue}</code>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td>
                <span className={`badge ${getClassificationClass(row.classification)}`}>
                  {getClassificationLabel(row.classification)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// CSP Directive Diff Section
interface CspDirectiveDiffSectionProps {
  diff: HeaderDiffResult;
}

function CspDirectiveDiffSection({ diff }: CspDirectiveDiffSectionProps) {
  const cspDiffs = diff.cspDirectiveDiffs.filter(d => d.classification !== 'same');

  if (cspDiffs.length === 0 && diff.cspDirectiveDiffs.length > 0) {
    return (
      <section className="card" aria-label="CSP directive diff">
        <h3 className="eyebrow mb-3">CSP Directive Drift</h3>
        <div className="text-center py-8 text-muted">
          <CodeIcon className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No CSP directive drift detected. Both targets have identical CSP directives.</p>
        </div>
      </section>
    );
  }

  if (cspDiffs.length === 0) {
    return null;
  }

  return (
    <section className="card" aria-label="CSP directive diff">
      <h3 className="eyebrow mb-3">CSP Directive Drift</h3>
      <p className="text-sm text-muted mb-4">
        Baseline CSP Mode: <code className="mono bg-canvas/50 px-1.5 py-0.5 rounded">{diff.cspDirectiveDiffs[0]?.baselineMode ?? 'missing'}</code>{' '}
        | Target CSP Mode: <code className="mono bg-canvas/50 px-1.5 py-0.5 rounded">{diff.cspDirectiveDiffs[0]?.targetMode ?? 'missing'}</code>
      </p>
      <div className="table-wrap">
        <table className="data-table" role="table">
          <thead>
            <tr>
              <th scope="col" style={{ width: '160px' }}>Directive</th>
              <th scope="col">Baseline (A)</th>
              <th scope="col">Target (B)</th>
              <th scope="col" style={{ width: '140px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {cspDiffs.map((d, i) => (
              <tr key={`${d.directive}-${i}`}>
                <td className="font-medium mono text-sm">{d.directive}</td>
                <td className="mono text-sm break-all">
                  {d.baselineValues.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {d.baselineValues.map((v, idx) => (
                        <code key={idx} className="bg-canvas/50 px-1.5 py-0.5 rounded text-[11px]">{v}</code>
                      ))}
                    </div>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="mono text-sm break-all">
                  {d.targetValues.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {d.targetValues.map((v, idx) => (
                        <code key={idx} className="bg-canvas/50 px-1.5 py-0.5 rounded text-[11px]">{v}</code>
                      ))}
                    </div>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td>
                  <span className={`badge ${getClassificationClass(d.classification)}`}>
                    {getClassificationLabel(d.classification)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// AI Prompt Modal
interface AiPromptModalProps {
  diff: HeaderDiffResult;
  stack: 'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy';
  cspMode: 'report-only' | 'enforce';
  hstsStage: 1 | 2 | 3;
  onClose: () => void;
  onStackChange: (v: 'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy') => void;
  onCspModeChange: (v: 'report-only' | 'enforce') => void;
  onHstsStageChange: (v: 1 | 2 | 3) => void;
  onCopy: () => Promise<void>;
  copied: boolean;
}

function AiPromptModal({
  diff,
  stack,
  cspMode,
  hstsStage,
  onClose,
  onStackChange,
  onCspModeChange,
  onHstsStageChange,
  onCopy,
  copied,
}: AiPromptModalProps) {
  const prompt = buildDiffAiPrompt(diff, { stack, cspMode, hstsStage });

  const STACK_OPTIONS = [
    { value: 'cloudflare', label: 'Cloudflare (_headers)' },
    { value: 'nextjs', label: 'Next.js (next.config.ts)' },
    { value: 'vercel', label: 'Vercel (vercel.json)' },
    { value: 'nginx', label: 'Nginx (nginx.conf)' },
    { value: 'apache', label: 'Apache (.htaccess)' },
    { value: 'caddy', label: 'Caddy (Caddyfile)' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="modal w-full max-w-4xl max-h-[90vh] flex flex-col"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-prompt-title"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Structured prompt for coding agents</p>
            <h2 id="ai-prompt-title" className="mt-1 text-base font-semibold">
              Copy Diff for AI / Agent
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
          {/* Options */}
          <div className="flex flex-wrap items-center gap-2 mb-3 p-3 rounded-md border border-line bg-surface">
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-muted">Stack:</span>
              <select
                value={stack}
                onChange={e => onStackChange(e.target.value as typeof stack)}
                className="input input-search py-1.5 px-2 text-xs min-w-[140px]"
              >
                {STACK_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-muted">CSP:</span>
              <select
                value={cspMode}
                onChange={e => onCspModeChange(e.target.value as typeof cspMode)}
                className="input input-search py-1.5 px-2 text-xs min-w-[160px]"
              >
                <option value="report-only">Report-Only (Safe)</option>
                <option value="enforce">Enforce</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-muted">HSTS:</span>
              <select
                value={hstsStage}
                onChange={e => onHstsStageChange(Number(e.target.value) as typeof hstsStage)}
                className="input input-search py-1.5 px-2 text-xs min-w-[180px]"
              >
                <option value={1}>Stage 1 — 300s (Test)</option>
                <option value={2}>Stage 2 — 7d (Staging)</option>
                <option value={3}>Stage 3 — 1yr + preload (Prod)</option>
              </select>
            </label>
            <span className="mono text-[10px] text-muted ml-auto">
              ~{Math.ceil(prompt.length / 4)} tokens
            </span>
          </div>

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

// ============================================================================
// Missing Icons - need to add SwapIcon to Icons.tsx
// ============================================================================
// Note: SwapIcon needs to be added to Icons.tsx