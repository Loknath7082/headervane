import type { ScanReport } from '../../worker/types';
import {
  generateVaptMarkdown,
  generateJsonExport,
  generateExportFilename,
  downloadBlob,
  copyToClipboard,
  generateShareUrl,
  generateAiPrompt,
} from '../utils/exporters';
import {
  CopyIcon,
  CheckIcon,
  CodeIcon,
  DownloadIcon,
  LinkIcon,
} from './Icons';
import { useState, useCallback } from 'react';

export interface ReportActionsProps {
  report: ScanReport;
}

export function ReportActions({ report }: ReportActionsProps) {
  const isHold = report.grade === 'HOLD';
  const [copiedItem, setCopiedItem] = useState<string | null>(null);
  const [showAiPrompt, setShowAiPrompt] = useState(false);
  const [aiStack, setAiStack] = useState<'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy'>('cloudflare');
  const [aiCspMode, setAiCspMode] = useState<'report-only' | 'enforce'>('report-only');
  const [aiHstsStage, setAiHstsStage] = useState<1 | 2 | 3>(1);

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

  const handleCopyAiPrompt = useCallback(async () => {
    const prompt = generateAiPrompt(report, { stack: aiStack, cspMode: aiCspMode, hstsStage: aiHstsStage });
    const success = await copyToClipboard(prompt);
    if (success) {
      setCopiedItem('ai-prompt');
      setTimeout(() => setCopiedItem(null), 2000);
    }
  }, [report, aiStack, aiCspMode, aiHstsStage]);

  const STACK_OPTIONS = [
    { value: 'cloudflare', label: 'Cloudflare (_headers)' },
    { value: 'nextjs', label: 'Next.js (next.config.ts)' },
    { value: 'vercel', label: 'Vercel (vercel.json)' },
    { value: 'nginx', label: 'Nginx (nginx.conf)' },
    { value: 'apache', label: 'Apache (.htaccess)' },
    { value: 'caddy', label: 'Caddy (Caddyfile)' },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Report actions">
      {/* Copy for AI / Agent */}
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={() => setShowAiPrompt(true)}
        aria-haspopup="dialog"
        disabled={isHold}
      >
        <CodeIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Copy for AI / Agent</span>
        <span className="sm:hidden">AI Prompt</span>
      </button>

      {/* Export VAPT Markdown */}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={handleDownloadVapt}
        aria-label="Download VAPT Markdown report"
        disabled={isHold}
      >
        <DownloadIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">VAPT Markdown</span>
        <span className="sm:hidden">.md</span>
      </button>

      {/* Export JSON */}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={handleDownloadJson}
        aria-label="Download JSON report"
      >
        <DownloadIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">JSON</span>
      </button>

      {/* Copy Share Link */}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={handleCopyShareLink}
        aria-label="Copy shareable scan link"
      >
        <LinkIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Share Link</span>
        <span className="sm:hidden">Share</span>
      </button>
      {copiedItem === 'share-link' && (
        <span className="flex items-center text-xs text-pass" aria-live="polite">
          <CheckIcon className="h-3 w-3 mr-1" />
          Link Copied
        </span>
      )}

      {/* HOLD notice */}
      {isHold && (
        <span className="badge badge-warn ml-auto" aria-live="polite">
          Grading on hold — WAF challenge
        </span>
      )}

      {/* AI Prompt Modal */}
      {showAiPrompt && (
        <AiPromptModal
          report={report}
          stack={aiStack}
          cspMode={aiCspMode}
          hstsStage={aiHstsStage}
          onClose={() => setShowAiPrompt(false)}
          onStackChange={setAiStack}
          onCspModeChange={setAiCspMode}
          onHstsStageChange={setAiHstsStage}
          onCopy={handleCopyAiPrompt}
          copied={copiedItem === 'ai-prompt'}
          stackOptions={STACK_OPTIONS}
        />
      )}
    </div>
  );
}

function AiPromptModal({
  report,
  stack,
  cspMode,
  hstsStage,
  onClose,
  onStackChange,
  onCspModeChange,
  onHstsStageChange,
  onCopy,
  copied,
  stackOptions,
}: {
  report: ScanReport;
  stack: 'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy';
  cspMode: 'report-only' | 'enforce';
  hstsStage: 1 | 2 | 3;
  onClose: () => void;
  onStackChange: (v: 'cloudflare' | 'nextjs' | 'vercel' | 'nginx' | 'apache' | 'caddy') => void;
  onCspModeChange: (v: 'report-only' | 'enforce') => void;
  onHstsStageChange: (v: 1 | 2 | 3) => void;
  onCopy: () => Promise<void>;
  copied: boolean;
  stackOptions: Array<{ value: string; label: string }>;
}) {
  const prompt = generateAiPrompt(report, { stack, cspMode, hstsStage });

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
              Copy for AI / Agent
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
                onChange={(e) => onStackChange(e.target.value as typeof stack)}
                className="input input-search py-1.5 px-2 text-xs min-w-[140px]"
              >
                {stackOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs">
              <span className="text-muted">CSP:</span>
              <select
                value={cspMode}
                onChange={(e) => onCspModeChange(e.target.value as typeof cspMode)}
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
                onChange={(e) => onHstsStageChange(Number(e.target.value) as typeof hstsStage)}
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