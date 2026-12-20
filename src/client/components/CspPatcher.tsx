/**
 * HeaderVane — Client-Side Console CSP Violation Patcher Component
 * 100% local, zero network calls.
 */

import { useState, useCallback, useMemo } from 'react';
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  ShieldIcon,
  XCircleIcon,
  FilterIcon,
  TerminalIcon,
  PlusIcon,
} from './Icons';
import {
  parseConsoleCspErrors,
  generatePatches,
  type ParsedViolations,
  type CspViolation,
  type PatchSuggestion,
  SAMPLE_CONSOLE_ERRORS,
} from '../utils/cspPatcher';
import { copyToClipboard } from '../utils/exporters';
import type { CspPolicy } from '../utils/cspBuilder';
import { HoverFillButton } from './HoverFillButton';

interface CspPatcherProps {
  onPatchesReady: (patches: PatchSuggestion[]) => void;
  builderPolicy?: CspPolicy; // For "Apply to Builder" preview
}

export function CspPatcher({ onPatchesReady, builderPolicy }: CspPatcherProps) {
  const [input, setInput] = useState('');
  const [parsed, setParsed] = useState<ParsedViolations | null>(null);
  const [showSample, setShowSample] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [expandedViolations, setExpandedViolations] = useState<Set<string>>(new Set());

  const patches = useMemo(() => {
    if (!parsed) return [];
    return generatePatches(parsed.violations);
  }, [parsed]);

  // Notify parent when patches change
  // Using a ref-like pattern via useEffect would be better, but for simplicity:
  // The parent can read patches from this component's state if needed
  // Or we call onPatchesReady on parse

  const handleParse = useCallback(() => {
    if (!input.trim()) {
      setParsed(null);
      onPatchesReady([]);
      return;
    }
    const result = parseConsoleCspErrors(input);
    setParsed(result);
    onPatchesReady(generatePatches(result.violations));
  }, [input, onPatchesReady]);

  const handleLoadSample = useCallback(() => {
    setInput(SAMPLE_CONSOLE_ERRORS);
    setShowSample(true);
    const result = parseConsoleCspErrors(SAMPLE_CONSOLE_ERRORS);
    setParsed(result);
    onPatchesReady(generatePatches(result.violations));
  }, [onPatchesReady]);

  const handleClear = useCallback(() => {
    setInput('');
    setParsed(null);
    setShowSample(false);
    onPatchesReady([]);
  }, [onPatchesReady]);

  const handleCopyPatch = useCallback(async (patch: { directive: string; origin: string; inlineAdvice: string | undefined; isInline?: boolean; reason?: string }) => {
    const text = `${patch.directive} ${patch.origin}${patch.inlineAdvice ? ` (${patch.inlineAdvice})` : ''}`;
    const success = await copyToClipboard(text);
    if (success) {
      setCopied(patch.directive + ':' + patch.origin);
      setTimeout(() => setCopied(null), 2000);
    }
  }, []);

  const handleApplyToBuilder = useCallback(() => {
    // This will be handled by the parent studio component
    // We just fire an event that the parent listens to
    window.dispatchEvent(new CustomEvent('csp-studio:apply-patches', { detail: patches }));
  }, [patches]);

  const toggleExpand = useCallback((key: string) => {
    setExpandedViolations((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  return (
    <div
      className="card-3d min-w-0 space-y-6 rounded-2xl p-5 sm:p-6"
      role="region"
      aria-label="CSP Violation Patcher"
    >
      {/* Header */}
      <div>
        <h2
          id="patcher-heading"
          className="flex items-start gap-2 text-lg font-bold tracking-[-0.01em]"
        >
          <TerminalIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">Console CSP Violation Patcher</span>
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Paste Chrome/Edge/Firefox/Safari console CSP errors. 100% local — zero network calls.{' '}
          <span className="badge badge-pass ml-1 align-middle">Zero-Log Privacy</span>
        </p>
      </div>

      {/* Input Area */}
      <section aria-labelledby="input-heading" className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 id="input-heading" className="eyebrow">Console Errors</h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLoadSample}
              disabled={showSample}
            >
              <TerminalIcon className="h-3.5 w-3.5" />
              Load Sample Errors
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleClear}
              disabled={!input.trim()}
            >
              <XCircleIcon className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        <textarea
          className="input min-h-[180px] resize-y font-mono text-[12px]"
          placeholder={!showSample
            ? 'Paste one or more CSP console error lines here…\n\nExample:\nRefused to load the script \'https://apis.google.com/js/platform.js\' because it violates the following Content Security Policy directive: "script-src \'self\'".'
            : 'Sample loaded — edit or clear to add your own errors.'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-describedby="input-hint"
          spellCheck={false}
        />
        <p id="input-hint" className="mt-1 text-xs leading-relaxed text-muted">
          Supports Chrome, Edge, Firefox, Safari formats. Multi-line paste OK.
          Extension noise (chrome-extension://, moz-extension://, etc.) is auto-filtered.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <HoverFillButton
            variant="solid"
            withArrow={false}
            className="h-11"
            onClick={handleParse}
            disabled={!input.trim()}
          >
            <ShieldIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Analyze & Patch
          </HoverFillButton>
          {parsed && (
            <span className="min-w-0 text-sm text-muted">
              {parsed.violations.length} actionable violation(s)
              {parsed.filteredCount > 0 && (
                <>
                  {' · '}
                  <span className="badge badge-neutral max-w-full whitespace-normal text-left">
                    <FilterIcon className="h-2.5 w-2.5 shrink-0" />
                    {parsed.filteredCount} extension noise filtered
                  </span>
                </>
              )}
            </span>
          )}
        </div>
      </section>

      {/* Summary */}
      {parsed && (
        <section aria-labelledby="summary-heading" className="card min-w-0">
          <h3 id="summary-heading" className="eyebrow mb-2">Analysis Summary</h3>
          <p className="break-words text-sm leading-relaxed text-muted">{parsed.summary}</p>
          {parsed.extensionNoise.length > 0 && (
            <details className="mt-3" open>
              <summary className="flex cursor-pointer items-center gap-1.5 text-sm text-warn">
                <FilterIcon className="h-3.5 w-3.5 shrink-0" />
                Filtered Browser Extension Noise ({parsed.extensionNoise.length})
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {parsed.extensionNoise.map((v, i) => (
                  <li key={i} className="mono break-all">{v.blockedUrl}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* Violations List */}
      {parsed && parsed.violations.length > 0 && (
        <section aria-labelledby="violations-heading" className="min-w-0">
          <h3 id="violations-heading" className="eyebrow mb-3">Actionable Violations</h3>
          <div className="space-y-2" role="list">
            {parsed.violations.map((violation, index) => (
              <ViolationCard
                key={index}
                violation={violation}
                isExpanded={expandedViolations.has(`${violation.directive}:${violation.blockedOrigin}`)}
                onToggleExpand={toggleExpand}
                onCopy={handleCopyPatch}
              />
            ))}
          </div>
        </section>
      )}

      {/* No violations state */}
      {parsed && parsed.violations.length === 0 && input.trim() && (
        <section className="card min-w-0 py-8 text-center">
          <ShieldIcon className="mx-auto mb-3 h-10 w-10 text-pass" />
          <h3 className="mb-1 font-medium">No Actionable Violations Found</h3>
          <p className="text-sm leading-relaxed text-muted">
            {parsed.filteredCount > 0
              ? `All ${parsed.filteredCount} violations were browser extension noise — safe to ignore.`
              : 'The pasted text did not contain recognizable CSP violations.'}
          </p>
        </section>
      )}

      {/* Patches / Suggestions */}
      {patches.length > 0 && (
        <section aria-labelledby="patches-heading" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 id="patches-heading" className="eyebrow">Minimal Safe Patches</h3>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleApplyToBuilder}
              disabled={!builderPolicy}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Apply All to Builder ({patches.length})
            </button>
          </div>

          <div className="space-y-2" role="list">
            {patches.map((patch, index) => (
              <PatchCard
                key={index}
                patch={patch}
                onCopy={handleCopyPatch}
                copied={copied === patch.directive + ':' + patch.origin}
              />
            ))}
          </div>
        </section>
      )}

      {/* Empty state */}
      {!input.trim() && (
        <section className="card min-w-0 py-10 text-center">
          <TerminalIcon className="mx-auto mb-3 h-12 w-12 text-line-strong" />
          <h3 className="mb-1 font-medium">Paste Console Errors to Begin</h3>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted">
            Copy CSP violation lines from your browser DevTools Console (Chrome, Edge, Firefox, Safari)
            and paste them above. The patcher will extract violated directives, blocked origins, and
            suggest minimal safe fixes — filtering out browser extension noise automatically.
          </p>
          <button
            type="button"
            className="btn btn-secondary mt-4"
            onClick={handleLoadSample}
          >
            <TerminalIcon className="h-3.5 w-3.5" />
            Try with Sample Errors
          </button>
        </section>
      )}
    </div>
  );
}

// ============================================================================
// Sub-components
// ============================================================================

interface ViolationCardProps {
  violation: CspViolation;
  isExpanded: boolean;
  onToggleExpand: (key: string) => void;
  onCopy: (patch: { directive: string; origin: string; inlineAdvice: string | undefined; isInline?: boolean; reason?: string }) => void;
}

function ViolationCard({ violation, isExpanded, onToggleExpand, onCopy }: ViolationCardProps) {
  const key = `${violation.directive}:${violation.blockedOrigin}`;

  return (
    <div className="card card-hover min-w-0" role="listitem">
      <button
        type="button"
        className="flex w-full min-w-0 items-start gap-3 p-0 text-left"
        onClick={() => onToggleExpand(key)}
        aria-expanded={isExpanded}
      >
        <div className="min-w-0 flex-1 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono badge badge-critical text-[11px] font-medium">
              {violation.directive}
            </span>
            <span className="mono min-w-0 flex-1 break-all text-[11px] text-muted">
              {violation.blockedOrigin}
            </span>
            {violation.isInline && (
              <span className="badge badge-warn flex items-center gap-1">
                <AlertIcon className="h-2.5 w-2.5" />
                Inline {violation.inlineType}
              </span>
            )}
            <span className="badge badge-neutral">{violation.browser}</span>
          </div>

          {isExpanded && (
            <div className="mt-3 pt-3 border-t border-line space-y-2">
              <div className="flex items-start gap-2 text-xs text-muted">
                <span className="mono shrink-0">Raw:</span>
                <span className="mono min-w-0 flex-1 break-all">{violation.rawLine}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopy({ directive: violation.directive, origin: violation.blockedOrigin, inlineAdvice: violation.inlineAdvice });
                  }}
                  aria-label="Copy violation details"
                >
                  <CopyIcon className="h-3 w-3" />
                </button>
              </div>

              {violation.isInline && violation.inlineAdvice && (
                <div className="flex items-start gap-2 rounded bg-elevated p-2 text-xs">
                  <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                  <div className="min-w-0">
                    <span className="font-medium text-warn">Inline violation — do NOT add 'unsafe-inline'</span>
                    <p className="mt-1 break-words text-muted">{violation.inlineAdvice}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center px-3">
          <svg className={`h-4 w-4 text-muted transition-transform ${isExpanded ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </div>
      </button>
    </div>
  );
}

interface PatchCardProps {
  patch: PatchSuggestion;
  onCopy: (patch: { directive: string; origin: string; inlineAdvice: string | undefined; isInline?: boolean; reason?: string }) => void;
  copied: boolean;
}

function PatchCard({ patch, onCopy, copied }: PatchCardProps) {
  return (
    <div className="card card-hover min-w-0" role="listitem">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="mono badge badge-pass shrink-0 text-[11px] font-medium">
            {patch.directive}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mono min-w-0 break-all text-[11px]">{patch.origin}</span>
              {patch.isInline && (
                <span className="badge badge-warn flex items-center gap-1">
                  <AlertIcon className="h-2.5 w-2.5" />
                  Inline
                </span>
              )}
            </div>
            <p className="mt-0.5 break-words text-xs text-muted">{patch.reason}</p>
            {patch.inlineAdvice && (
              <p className="mt-1 flex items-start gap-1 text-xs text-warn">
                <AlertIcon className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="min-w-0 break-words">{patch.inlineAdvice}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onCopy(patch)}
            aria-label={copied ? 'Copied' : 'Copy patch'}
          >
            {copied ? (
              <CheckIcon className="h-3.5 w-3.5 text-pass" />
            ) : (
              <CopyIcon className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}