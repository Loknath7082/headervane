/**
 * HeaderVane — Interactive Safe CSP Builder Component
 * Monochrome Ink + Cobalt design system.
 */

import { useState, useCallback, useMemo } from 'react';
import {
  CheckIcon,
  AlertIcon,
  CopyIcon,
  CheckCircleIcon,
  ShieldIcon,
  XCircleIcon,
  PlusIcon,
  MinusIcon,
} from './Icons';
import {
  type CspPolicy,
  type CspPreset,
  type CspDirective,
  CSP_PRESETS,
  DIRECTIVE_GROUPS,
  applyPreset,
  addCustomOrigin,
  removeCustomOrigin,
  serializeCsp,
  getHeaderName,
  evaluateStrength,
  getOriginsForDirective,
  type CspStrength,
  type OriginValidation,
  validateOrigin,
} from '../utils/cspBuilder';
import { copyToClipboard } from '../utils/exporters';
import { HoverFillButton } from './HoverFillButton';

interface CspBuilderProps {
  policy: CspPolicy;
  onPolicyChange: (policy: CspPolicy) => void;
}

export function CspBuilder({ policy, onPolicyChange }: CspBuilderProps) {
  const [customOriginInputs, setCustomOriginInputs] = useState<Record<string, string>>({});
  const [validationResults, setValidationResults] = useState<Record<string, OriginValidation>>({});
  const [copied, setCopied] = useState(false);
  const [showAllDirectives, setShowAllDirectives] = useState(false);

  const strength = useMemo(() => evaluateStrength(policy), [policy]);
  const cspString = useMemo(() => serializeCsp(policy), [policy]);
  const headerName = getHeaderName(policy);

  // --- Preset handling ---
  const handlePresetToggle = useCallback(
    (presetId: string, enabled: boolean) => {
      const newPolicy = applyPreset(policy, presetId, enabled);
      onPolicyChange(newPolicy);
    },
    [policy, onPolicyChange]
  );

  // --- Custom origin handling ---
  const handleCustomOriginChange = useCallback(
    (directive: CspDirective, value: string) => {
      setCustomOriginInputs((prev) => ({ ...prev, [directive]: value }));
      const validation = validateOrigin(directive, value);
      setValidationResults((prev) => ({ ...prev, [directive]: validation }));
    },
    []
  );

  const handleAddCustomOrigin = useCallback(
    (directive: CspDirective) => {
      const value = customOriginInputs[directive]?.trim();
      if (!value) return;
      const validation = validateOrigin(directive, value);
      if (!validation.valid) return;

      const newPolicy = addCustomOrigin(policy, directive, value);
      onPolicyChange(newPolicy);
      setCustomOriginInputs((prev) => ({ ...prev, [directive]: '' }));
      setValidationResults((prev) => ({ ...prev, [directive]: { valid: true } }));
    },
    [policy, customOriginInputs, onPolicyChange]
  );

  const handleRemoveCustomOrigin = useCallback(
    (directive: CspDirective, origin: string) => {
      const newPolicy = removeCustomOrigin(policy, directive, origin);
      onPolicyChange(newPolicy);
    },
    [policy, onPolicyChange]
  );

  // --- Copy header ---
  const handleCopy = useCallback(async () => {
    const fullHeader = `${headerName}: ${cspString}`;
    const success = await copyToClipboard(fullHeader);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [headerName, cspString]);

  // --- Mode toggle ---
  const handleModeChange = useCallback(
    (mode: 'report-only' | 'enforce') => {
      onPolicyChange({ ...policy, mode });
    },
    [policy, onPolicyChange]
  );

  // --- Render ---
  const activePresetIds = Array.from(policy.presets);

  return (
    <div className="space-y-6" role="region" aria-label="CSP Builder">
      {/* Top Builder Card */}
      <section className="card-3d rounded-2xl p-5 sm:p-6" aria-labelledby="builder-title">
        <div className="space-y-4">
          <div className="min-w-0">
            <h2 id="builder-title" className="text-lg font-bold tracking-[-0.01em]">
              Safe CSP Builder
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Start from a strict baseline. Add curated presets or custom origins. Defaults to{' '}
              <code className="mono break-words rounded bg-elevated px-1.5 py-0.5 text-xs">
                Content-Security-Policy-Report-Only
              </code>{' '}
              for safe rollout.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Mode Toggle */}
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="CSP Mode">
              <span className="text-xs text-muted">Mode:</span>
              <div className="segmented">
                <button
                  type="button"
                  className={`segment whitespace-nowrap ${
                    policy.mode === 'report-only' ? 'bg-ink text-canvas' : ''
                  }`}
                  onClick={() => handleModeChange('report-only')}
                  aria-pressed={policy.mode === 'report-only'}
                >
                  <ShieldIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Report-Only
                </button>
                <button
                  type="button"
                  className={`segment whitespace-nowrap ${
                    policy.mode === 'enforce' ? 'bg-ink text-canvas' : ''
                  }`}
                  onClick={() => handleModeChange('enforce')}
                  aria-pressed={policy.mode === 'enforce'}
                >
                  <ShieldIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Enforce
                </button>
              </div>
            </div>

            {/* Copy Button */}
            <HoverFillButton
              variant="outline"
              withArrow={false}
              className="h-9"
              onClick={handleCopy}
              aria-label={copied ? 'Copied to clipboard' : 'Copy CSP header'}
            >
              {copied ? (
                <>
                  <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <CopyIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Header
                </>
              )}
            </HoverFillButton>
          </div>
        </div>

        {/* CSP Strength bar below */}
        <StrengthMeter strength={strength} />
      </section>

      {/* 6 Curated Presets */}
      <section aria-labelledby="presets-heading">
        <h3 id="presets-heading" className="eyebrow mb-3">
          Curated Presets
        </h3>
        <div className="grid gap-3.5 sm:grid-cols-2" role="list">
          {CSP_PRESETS.map((preset) => (
            <PresetCard
              key={preset.id}
              preset={preset}
              isActive={activePresetIds.includes(preset.id)}
              onToggle={handlePresetToggle}
            />
          ))}
        </div>
      </section>

      {/* Custom Origin Editor */}
      <section aria-labelledby="custom-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 id="custom-heading" className="eyebrow">
            Custom Directive Origins
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm h-9"
            onClick={() => setShowAllDirectives(!showAllDirectives)}
            aria-expanded={showAllDirectives}
          >
            {showAllDirectives ? 'Show Less' : 'Show All Directives'}
          </button>
        </div>

        <div className="space-y-4">
          {Object.entries(DIRECTIVE_GROUPS).map(([groupName, directives]) => (
            <DirectiveGroup
              key={groupName}
              groupName={groupName}
              directives={directives}
              policy={policy}
              customOriginInputs={customOriginInputs}
              validationResults={validationResults}
              onInputChange={handleCustomOriginChange}
              onAdd={handleAddCustomOrigin}
              onRemove={handleRemoveCustomOrigin}
              showAll={showAllDirectives}
            />
          ))}
        </div>
      </section>

      {/* Live CSP Output */}
      <section aria-labelledby="output-heading" className="card-3d rounded-2xl p-5 sm:p-6">
        <h3 id="output-heading" className="eyebrow mb-3">Live CSP Header</h3>
        <div className="rounded-xl border border-white/15 bg-[#0B0F17] p-3.5 text-slate-100 sm:p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="mono min-w-0 break-all text-xs text-slate-400">{headerName}</span>
            <button
              type="button"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 text-slate-300 transition hover:border-cobalt hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
              onClick={handleCopy}
              aria-label="Copy full header"
            >
              <CopyIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <pre className="mono whitespace-pre-wrap break-all text-[11px] leading-relaxed text-slate-100">
            <code>{cspString || '<em class="text-muted">No directives (should not happen)</em>'}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// Sub-components
// ============================================================================

interface StrengthMeterProps {
  strength: CspStrength;
}

function StrengthMeter({ strength }: StrengthMeterProps) {
  const colorClass = `badge-${strength.color}`;
  const fillPercent =
    strength.level === 'strong' ? 100 : strength.level === 'moderate' ? 62 : 26;
  const fillClass =
    strength.level === 'strong'
      ? 'bg-pass'
      : strength.level === 'moderate'
        ? 'bg-warn'
        : 'bg-critical';

  return (
    <div
      className="mt-5 border-t border-line pt-4"
      role="region"
      aria-label="CSP Strength Meter"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className={`badge ${colorClass} flex shrink-0 items-center gap-1.5`}>
            {strength.label === 'Strong' && <CheckCircleIcon className="h-3 w-3" />}
            {strength.label === 'Moderate' && <AlertIcon className="h-3 w-3" />}
            {strength.label === 'Decorative / Weak' && <XCircleIcon className="h-3 w-3" />}
            <span>CSP Strength: {strength.label}</span>
          </div>
          <div
            className="bar h-1.5 w-full min-w-0 sm:w-44"
            role="progressbar"
            aria-label="CSP strength"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fillPercent}
          >
            <div
              className={`bar-fill ${fillClass}`}
              style={{ width: `${fillPercent}%` }}
            />
          </div>
        </div>

        <details className="w-full min-w-0 sm:w-auto sm:shrink-0">
          <summary className="flex cursor-pointer items-center gap-1.5 text-sm text-muted">
            <span>Why this rating?</span>
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </summary>
          <ul className="mt-3 space-y-1.5 text-sm text-muted">
            {strength.reasons.map((reason, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mono mt-0.5 text-[10px]">•</span>
                <span className="min-w-0 break-words">{reason}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}

interface PresetCardProps {
  preset: CspPreset;
  isActive: boolean;
  onToggle: (id: string, enabled: boolean) => void;
}

function PresetCard({ preset, isActive, onToggle }: PresetCardProps) {
  const directiveEntries = Object.entries(preset.adds).filter(
    ([, origins]) => origins.length > 0
  );
  const directiveCount = Object.values(preset.adds).flat().length;

  return (
    <button
      type="button"
      role="listitem"
      className={`card card-hover flex w-full min-w-0 flex-col gap-2.5 text-left ${
        isActive
          ? 'border-cobalt bg-blue-500/[0.08] ring-1 ring-cobalt/40 dark:bg-blue-500/[0.15]'
          : ''
      }`}
      onClick={() => onToggle(preset.id, !isActive)}
      aria-pressed={isActive}
    >
      {/* Title row — wraps freely, never clipped */}
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 flex-1 break-words text-[15px] font-bold leading-snug">
          {preset.name}
        </h4>
        {isActive && (
          <span className="badge shrink-0 border-cobalt bg-accent-solid text-white">
            ACTIVE
          </span>
        )}
      </div>

      {/* Full description — no truncation */}
      <p className="break-words text-sm leading-relaxed text-muted">
        {preset.description}
      </p>

      {preset.warning && (
        <p className="flex items-start gap-1.5 text-xs text-warn">
          <AlertIcon className="mt-0.5 h-3 w-3 shrink-0" />
          <span className="min-w-0 break-words">{preset.warning}</span>
        </p>
      )}

      <div className="mt-auto space-y-2 pt-1">
        <p className="text-xs text-muted">
          Verified {preset.lastVerified} · {directiveCount} origin(s)
        </p>

        {directiveEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <span className="shrink-0 text-[10px] text-muted">Adds to:</span>
            <div className="flex min-w-0 flex-wrap gap-1">
              {directiveEntries.map(([directive]) => (
                <span key={directive} className="badge badge-neutral mono text-[10px]">
                  {directive}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </button>
  );
}

interface DirectiveGroupProps {
  groupName: string;
  directives: CspDirective[];
  policy: CspPolicy;
  customOriginInputs: Record<string, string>;
  validationResults: Record<string, OriginValidation>;
  onInputChange: (directive: CspDirective, value: string) => void;
  onAdd: (directive: CspDirective) => void;
  onRemove: (directive: CspDirective, origin: string) => void;
  showAll: boolean;
}

function DirectiveGroup({
  groupName,
  directives,
  policy,
  customOriginInputs,
  validationResults,
  onInputChange,
  onAdd,
  onRemove,
  showAll,
}: DirectiveGroupProps) {
  // Filter directives: show all if showAll, otherwise only those with custom origins or non-baseline values
  const visibleDirectives = showAll
    ? directives
    : directives.filter((d) => {
        const origins = getOriginsForDirective(policy, d);
        return origins.some((o) => o.source === 'custom' || o.source === 'preset');
      });

  if (visibleDirectives.length === 0 && !showAll) return null;

  return (
    <div className="card">
      <h4 className="eyebrow mb-3">{groupName}</h4>
      <div className="space-y-3" role="group" aria-label={`${groupName} directives`}>
        {visibleDirectives.map((directive) => (
          <DirectiveEditor
            key={directive}
            directive={directive}
            policy={policy}
            inputValue={customOriginInputs[directive] ?? ''}
            validation={validationResults[directive]}
            onInputChange={onInputChange}
            onAdd={onAdd}
            onRemove={onRemove}
          />
        ))}
      </div>
    </div>
  );
}

interface DirectiveEditorProps {
  directive: CspDirective;
  policy: CspPolicy;
  inputValue: string;
  validation: OriginValidation | undefined;
  onInputChange: (directive: CspDirective, value: string) => void;
  onAdd: (directive: CspDirective) => void;
  onRemove: (directive: CspDirective, origin: string) => void;
}

function DirectiveEditor({
  directive,
  policy,
  inputValue,
  validation,
  onInputChange,
  onAdd,
  onRemove,
}: DirectiveEditorProps) {
  const origins = getOriginsForDirective(policy, directive);
  const hasCustomOrPreset = origins.some((o) => o.source !== 'baseline');
  const isInvalid = validation?.valid === false;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <label htmlFor={`csp-${directive}`} className="mono text-[11px] font-medium min-w-[120px]">
          {directive}
        </label>

        <input
          id={`csp-${directive}`}
          type="text"
          className="input input-search flex-1 min-w-[200px]"
          placeholder="https://example.com or 'nonce-...'"
          value={inputValue}
          onChange={(e) => onInputChange(directive, e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onAdd(directive)}
          aria-invalid={isInvalid}
          aria-describedby={validation?.error ? `${directive}-error` : validation?.warning ? `${directive}-warn` : undefined}
        />

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onAdd(directive)}
          disabled={!inputValue.trim() || isInvalid}
        >
          <PlusIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Validation messages */}
      {validation?.error && (
        <p id={`${directive}-error`} className="text-xs text-critical" role="alert">
          <XCircleIcon className="h-3 w-3 inline" />
          {validation.error}
        </p>
      )}
      {validation?.warning && !validation.error && (
        <p id={`${directive}-warn`} className="text-xs text-warn" role="status">
          <AlertIcon className="h-3 w-3 inline" />
          {validation.warning}
        </p>
      )}

      {/* Current origins */}
      {origins.length > 0 && (
        <div className="flex flex-wrap gap-1.5 sm:ml-[128px]">
          {origins.map((o, i) => (
            <span
              key={`${directive}-${i}`}
              className={`badge ${
                o.source === 'baseline' ? 'badge-neutral' : o.source === 'preset' ? 'badge-pass' : 'badge-warn'
              } flex max-w-full min-w-0 items-center gap-1`}
            >
              <span className="mono min-w-0 break-all whitespace-normal text-[10px]">{o.value}</span>
              <span className="shrink-0 text-[9px] uppercase">{o.source}</span>
              {o.source === 'custom' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon shrink-0 p-0.5"
                  onClick={() => onRemove(directive, o.value)}
                  aria-label={`Remove ${o.value} from ${directive}`}
                >
                  <MinusIcon className="h-2.5 w-2.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {!hasCustomOrPreset && origins.length > 0 && (
        <p className="text-xs text-muted sm:ml-[128px]">
          Baseline only — add presets or custom origins to extend.
        </p>
      )}
    </div>
  );
}