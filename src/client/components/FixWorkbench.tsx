import { useState, useCallback } from 'react';
import type { ScanReport } from '../../worker/types';
import {
  generateFixForStack,
  generateAllFixes,
  type FixGeneratorOptions,
  type StackTarget,
  STACK_META,
} from '../utils/fixGenerators';
import {
  generateAiPrompt,
  generateVaptMarkdown,
  generateJsonExport,
  generateExportFilename,
  downloadBlob,
  copyToClipboard,
  generateShareUrl,
  type AiPromptOptions,
} from '../utils/exporters';
import {
  CopyIcon,
  CheckIcon,
  AlertIcon,
  CodeIcon,
  XCircleIcon,
} from './Icons';

export interface FixWorkbenchProps {
  report: ScanReport;
}

const STACKS: StackTarget[] = ['cloudflare', 'nextjs', 'vercel', 'nginx', 'apache', 'caddy'];

const HSTS_STAGE_LABELS: Record<1 | 2 | 3, { label: string; description: string }> = {
  1: { label: 'Stage 1 — 300s (5 min)', description: 'Safe Test — easy to rollback' },
  2: { label: 'Stage 2 — 604800s (7 days)', description: 'Staging/Canary — includeSubDomains' },
  3: { label: 'Stage 3 — 31536000s (1 year)', description: 'Production — includeSubDomains + preload (irreversible)' },
};

const CSP_MODES = [
  { value: 'report-only', label: 'Report-Only (Safe Default)', description: 'Content-Security-Policy-Report-Only — monitors violations without blocking' },
  { value: 'enforce', label: 'Enforce (Production)', description: 'Content-Security-Policy — blocks violations. Test in Report-Only first!' },
];

export function FixWorkbench({ report }: FixWorkbenchProps) {
  const isHold = report.grade === 'HOLD';
  const [activeStack, setActiveStack] = useState<StackTarget>('cloudflare');
  const [cspMode, setCspMode] = useState<'report-only' | 'enforce'>('report-only');
  const [hstsStage, setHstsStage] = useState<1 | 2 | 3>(1);
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const [showAiPrompt, setShowAiPrompt] = useState(false);

  const options: FixGeneratorOptions = {
    stack: activeStack,
    cspMode,
    hstsStage,
    report,
  };

  const currentFix = generateFixForStack(options);
  const allFixes = generateAllFixes(report, { cspMode, hstsStage, report });

  const handleCopyConfig = useCallback(async () => {
    const success = await copyToClipboard(currentFix.content);
    if (success) {
      setCopiedItem(currentFix.fileName);
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [currentFix.content, currentFix.fileName]);

  const handleCopyAiPrompt = useCallback(async () => {
    const aiOptions: AiPromptOptions = { stack: activeStack, cspMode, hstsStage };
    const prompt = generateAiPrompt(report, aiOptions);
    const success = await copyToClipboard(prompt);
    if (success) {
      setCopiedItem('ai-prompt');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [activeStack, cspMode, hstsStage, report]);

  const handleDownloadVapt = useCallback(() => {
    const markdown = generateVaptMarkdown(report);
    const filename = generateExportFilename(report, 'md');
    downloadBlob(markdown, filename, 'text/markdown');
  }, [report]);

  const handleDownloadJson = useCallback(() => {
    const json = generateJsonExport(report);
    const filename = generateExportFilename(report, 'json');
    downloadBlob(json, filename, 'application/json');
  }, [report]);

  const handleCopyShareLink = useCallback(async () => {
    const url = generateShareUrl(report);
    const success = await copyToClipboard(url);
    if (success) {
      setCopiedItem('share-link');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [report]);

  const handleCopyAllFixes = useCallback(async () => {
    const combined = allFixes.map((f) => `=== ${f.fileName} ===\n${f.content}`).join('\n\n');
    const success = await copyToClipboard(combined);
    if (success) {
      setCopiedItem('all-fixes');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [allFixes]);

  const hasWarnings =
    cspMode === 'enforce' ||
    hstsStage === 3 ||
    report.metaTraps.length > 0 ||
    report.findings.some((f) => f.observed?.includes('X-XSS-Protection')) ||
    report.duplicateHeaders.length > 0;

  const warnings: string[] = [];
  if (cspMode === 'enforce') {
    warnings.push('⚠️ CSP Enforce mode: Test thoroughly in Report-Only first. A misconfigured CSP will break scripts, styles, and resources.');
  }
  if (hstsStage === 3) {
    warnings.push('⚠️ HSTS Stage 3 (preload) is irreversible without browser vendor intervention. Ensure ALL subdomains support HTTPS.');
  }
  if (report.metaTraps.length > 0) {
    warnings.push('⚠️ <meta http-equiv> traps detected — browsers ignore these. Move directives to actual HTTP response headers.');
  }
  if (report.findings.some((f) => f.observed?.includes('X-XSS-Protection'))) {
    warnings.push('⚠️ Deprecated X-XSS-Protection header detected — remove it (use 0 or delete).');
  }
  if (report.duplicateHeaders.length > 0) {
    warnings.push('⚠️ Duplicate/conflicting headers detected — ensure only one source sets each header.');
  }

  return (
    <div className="space-y-6">
      {/* WAF Hold Notice */}
      {isHold && (
        <div className="card-elevated border-l-2 border-l-warn/60" role="alert">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn/15 text-warn">
              <AlertIcon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-ink">WAF Challenge Detected — Fix Workbench Limited</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                The target returned a WAF/bot challenge ({report.waf.provider ?? 'Unknown'}, HTTP {report.waf.status ?? '—'}).
                The headers below describe the challenge response, not your application. Fix the WAF configuration or scan a non-WAF
                endpoint first for accurate fix generation.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Safe Rollout Controls */}
      <section className="card" aria-labelledby="rollout-controls">
        <h2 id="rollout-controls" className="text-sm font-semibold text-ink">
          Safe Rollout Controls
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Defaults are safe for production. Adjust only after testing in staging.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {/* CSP Mode */}
          <fieldset className="border border-line rounded-lg p-3">
            <legend className="text-xs font-semibold text-muted uppercase tracking-wide">CSP Mode</legend>
            <div className="mt-2 space-y-2">
              {CSP_MODES.map((mode) => (
                <label
                  key={mode.value}
                  className={`flex items-start gap-2 cursor-pointer ${
                    cspMode === mode.value ? 'text-ink' : 'text-muted'
                  }`}
                >
                  <input
                    type="radio"
                    name="csp-mode"
                    value={mode.value}
                    checked={cspMode === mode.value}
                    onChange={() => setCspMode(mode.value as 'report-only' | 'enforce')}
                    className="mt-1 h-3.5 w-3.5 accent-accent border-line bg-surface text-accent focus:ring-accent"
                  />
                  <div>
                    <span className="block text-xs font-medium">{mode.label}</span>
                    <span className="block text-[10px] text-muted">{mode.description}</span>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>

          {/* HSTS Stage */}
          <fieldset className="border border-line rounded-lg p-3">
            <legend className="text-xs font-semibold text-muted uppercase tracking-wide">HSTS Rollout Stage</legend>
            <div className="mt-2 space-y-2">
              {([1, 2, 3] as const).map((stage) => (
                <label
                  key={stage}
                  className={`flex items-start gap-2 cursor-pointer ${
                    hstsStage === stage ? 'text-ink' : 'text-muted'
                  }`}
                >
                  <input
                    type="radio"
                    name="hsts-stage"
                    value={stage}
                    checked={hstsStage === stage}
                    onChange={() => setHstsStage(stage)}
                    className="mt-1 h-3.5 w-3.5 accent-accent border-line bg-surface text-accent focus:ring-accent"
                  />
                  <div>
                    <span className="block text-xs font-medium">{HSTS_STAGE_LABELS[stage].label}</span>
                    <span className="block text-[10px] text-muted">{HSTS_STAGE_LABELS[stage].description}</span>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {/* Warnings */}
        {hasWarnings && (
          <div className="mt-4 rounded-md border border-warn/40 bg-warn/10 p-3" role="alert">
            <div className="flex items-start gap-2">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <div className="min-w-0 text-xs leading-relaxed text-ink">
                {warnings.map((w, i) => (
                  <p key={i} className={i > 0 ? 'mt-1.5' : ''}>
                    {w}
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Stack Tabs */}
      <section className="card" aria-labelledby="stack-tabs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="stack-tabs" className="text-sm font-semibold text-ink">
            Stack-Specific Config
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleCopyAllFixes}
              aria-label="Copy all stack configs"
            >
              <CopyIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy All</span>
            </button>
            {copiedItem === 'all-fixes' && (
              <span className="text-xs text-pass">Copied all 6 configs</span>
            )}
          </div>
        </div>

        {/* Tab List */}
        <div
          className="mt-3 border-b border-line"
          role="tablist"
          aria-label="Stack configuration tabs"
        >
          <nav className="flex gap-1 overflow-x-auto pb-1" aria-label="Stack tabs">
            {STACKS.map((stack) => (
              <button
                key={stack}
                role="tab"
                aria-selected={activeStack === stack}
                aria-controls={`panel-${stack}`}
                id={`tab-${stack}`}
                onClick={() => setActiveStack(stack)}
                className={`segment whitespace-nowrap ${
                  activeStack === stack ? '' : 'bg-transparent'
                }`}
              >
                {STACK_META[stack].name}
              </button>
            ))}
          </nav>
        </div>

        {/* Tab Panels */}
        <div className="mt-4" role="tabpanel" id={`panel-${activeStack}`} aria-labelledby={`tab-${activeStack}`}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wide">
              {STACK_META[activeStack].name}
            </h3>
            <span className="mono text-[10px] text-muted ml-auto sm:ml-0">
              {STACK_META[activeStack].fileName}
            </span>
          </div>

          <div className="mt-3 relative">
            <pre className="code-block max-h-96 overflow-auto">
              <code className="mono text-[11px]">{currentFix.content}</code>
            </pre>
            <button
              type="button"
              className="btn btn-secondary btn-sm absolute top-2 right-2"
              onClick={handleCopyConfig}
              aria-label={`Copy ${STACK_META[activeStack].fileName} config`}
            >
              {copiedItem === currentFix.fileName ? (
                <>
                  <CheckIcon className="h-3.5 w-3.5 text-pass" />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon className="h-3.5 w-3.5" />
                  Copy Config
                </>
              )}
            </button>
          </div>

          {currentFix.warnings.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {currentFix.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-warn">
                  <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Export Actions */}
      <section className="card" aria-labelledby="export-actions">
        <h2 id="export-actions" className="text-sm font-semibold text-ink">
          Export & Share
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Download reports, copy AI prompts, or share the scan link.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {/* Copy for AI / Agent */}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAiPrompt(true)}
            aria-haspopup="dialog"
          >
            <CodeIcon className="h-4 w-4" />
            Copy for AI / Agent
          </button>

          {/* Export VAPT Markdown */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadVapt}
            aria-label="Download VAPT Markdown report"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export VAPT Markdown</span>
            <span className="sm:hidden">VAPT .md</span>
          </button>

          {/* Export JSON */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadJson}
            aria-label="Download JSON report"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export JSON</span>
            <span className="sm:hidden">JSON</span>
          </button>

          {/* Copy Share Link */}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleCopyShareLink}
            aria-label="Copy shareable scan link"
          >
            <LinkIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Copy Share Link</span>
            <span className="sm:hidden">Share</span>
          </button>
          {copiedItem === 'share-link' && (
            <span className="flex items-center text-xs text-pass">Link Copied</span>
          )}
        </div>

        {/* AI Prompt Modal */}
        {showAiPrompt && (
          <AiPromptModal
            report={report}
            stack={activeStack}
            cspMode={cspMode}
            hstsStage={hstsStage}
            onClose={() => setShowAiPrompt(false)}
            onCopy={handleCopyAiPrompt}
            copied={copiedItem === 'ai-prompt'}
          />
        )}
      </section>
    </div>
  );
}

/** AI Prompt Modal Component */
function AiPromptModal({
  report,
  stack,
  cspMode,
  hstsStage,
  onClose,
  onCopy,
  copied,
}: {
  report: ScanReport;
  stack: StackTarget;
  cspMode: 'report-only' | 'enforce';
  hstsStage: 1 | 2 | 3;
  onClose: () => void;
  onCopy: () => Promise<void>;
  copied: boolean;
}) {
  const aiOptions = { stack, cspMode, hstsStage };
  const prompt = generateAiPrompt(report, aiOptions);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="modal w-full max-w-4xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-prompt-title"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Structured prompt for coding agents</p>
            <h2 id="ai-prompt-title" className="mt-1 text-base font-semibold">
              Copy for AI / Agent — {STACK_META[stack].name}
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
            <XCircleIcon className="h-4 w-4" />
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

          <div className="mt-3 border-t border-line pt-3 flex flex-wrap items-center gap-2">
            <span className="mono text-[10px] text-muted">
              ~{Math.ceil(prompt.length / 4)} tokens
            </span>
            <span className="ml-auto text-[10px] text-muted">
              CSP: {cspMode === 'report-only' ? 'Report-Only' : 'Enforce'} · HSTS: Stage {hstsStage}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Missing Icons - add to Icons.tsx */
export function DownloadIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

export function LinkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" focusable="false">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}