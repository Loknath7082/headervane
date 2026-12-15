/**
 * HeaderVane — Interactive Safe CSP Builder Component
 * Uses Obsidian & Neon Rose design system.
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
      {/* Header with mode toggle and copy */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">Interactive Safe CSP Builder</h2>
          <p className="text-sm text-muted mt-1">
            Start from a strict baseline. Add curated presets or custom origins. Defaults to{' '}
            <code className="mono text-xs bg-elevated px-1.5 py-0.5 rounded">
              Content-Security-Policy-Report-Only
            </code>
            {' '}for safe rollout.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Toggle */}
          <div className="flex items-center gap-2" role="group" aria-label="CSP Mode">
            <span className="text-xs text-muted">Mode:</span>
            <div className="segmented">
              <button
                type="button"
                className={`segment ${policy.mode === 'report-only' ? '[aria-pressed="true"]' : ''} whitespace-nowrap`}
                onClick={() => handleModeChange('report-only')}
                aria-pressed={policy.mode === 'report-only'}
              >
                <ShieldIcon className="h-3.5 w-3.5" />
                Report-Only
              </button>
              <button
                type="button"
                className={`segment ${policy.mode === 'enforce' ? '[aria-pressed="true"]' : ''} whitespace-nowrap`}
                onClick={() => handleModeChange('enforce')}
                aria-pressed={policy.mode === 'enforce'}
              >
                <ShieldIcon className="h-3.5 w-3.5" />
                Enforce
              </button>
            </div>
          </div>

          {/* Copy Button */}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleCopy}
            aria-label={copied ? 'Copied to clipboard' : 'Copy CSP header'}
          >
            {copied ? (
              <>
                <CheckIcon className="h-3.5 w-3.5" />
                Copied
              </>
            ) : (
              <>
                <CopyIcon className="h-3.5 w-3.5" />
                Copy Header
              </>
            )}
          </button>
        </div>
      </div>

      {/* Strength Meter */}
      <StrengthMeter strength={strength} />

      {/* 6 Curated Presets */}
      <section aria-labelledby="presets-heading">
        <h3 id="presets-heading" className="eyebrow mb-3">
          Curated Presets (Last Verified: Dec 2026)
        </h3>
        <div className="flex flex-wrap gap-3" role="list">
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
        <div className="flex items-center justify-between mb-3">
          <h3 id="custom-heading" className="eyebrow">
            Custom Directive Origins
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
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
      <section aria-labelledby="output-heading">
        <h3 id="output-heading" className="eyebrow mb-2">Live CSP Header</h3>
        <div className="code-block relative">
          <div className="flex items-center justify-between mb-2">
            <span className="mono text-xs text-muted">{headerName}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon"
              onClick={handleCopy}
              aria-label="Copy full header"
            >
              <CopyIcon className="h-3.5 w-3.5" />
            </button>
          </div>
          <pre className="mono text-[11px] whitespace-pre-wrap break-all">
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

  return (
    <div className="card card-hover" role="region" aria-label="CSP Strength Meter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className={`badge ${colorClass} flex items-center gap-1.5`}>
            {strength.label === 'Strong' && <CheckCircleIcon className="h-3 w-3" />}
            {strength.label === 'Moderate' && <AlertIcon className="h-3 w-3" />}
            {strength.label === 'Decorative / Weak' && <XCircleIcon className="h-3 w-3" />}
            <span>CSP Strength: {strength.label}</span>
          </div>
        </div>

        <details className="w-full sm:w-auto">
          <summary className="cursor-pointer text-sm text-muted flex items-center gap-1.5">
            <span>Why this rating?</span>
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </summary>
          <ul className="mt-3 space-y-1.5 text-sm text-muted">
            {strength.reasons.map((reason, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mono text-[10px] mt-0.5">•</span>
                <span>{reason}</span>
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
  const directiveCount = Object.values(preset.adds).flat().length;

  return (
    <button
      type="button"
      role="listitem"
      className={`card card-hover flex flex-col gap-2 ${isActive ? 'border-accent/50 bg-accent/5' : ''}`}
      onClick={() => onToggle(preset.id, !isActive)}
      aria-pressed={isActive}
      style={{ minWidth: '220px', flex: '1 1 220px' }}
    >
      <div className="flex flex-col gap-1.5">
        {/* Title row - full width, no truncation */}
        <h4 className="font-medium whitespace-nowrap">{preset.name}</h4>

        {/* Metadata row */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            {isActive && (
              <span className="badge badge-pass shrink-0 whitespace-nowrap">Active</span>
            )}
            <span className="mono text-[10px] text-muted">Last Verified: {preset.lastVerified}</span>
            <span className="mono text-[11px] text-muted">{directiveCount} origin(s)</span>
          </div>
        </div>

        {/* Description */}
        <p className="text-xs text-muted line-clamp-2">{preset.description}</p>
        {preset.warning && (
          <p className="text-xs text-warn flex items-center gap-1">
            <AlertIcon className="h-3 w-3 shrink-0" />
            <span>{preset.warning}</span>
          </p>
        )}

        {/* Adds to directives */}
        <div className="flex items-center gap-1.5 pt-1 border-t border-line">
          <span className="text-[10px] text-muted shrink-0">Adds to:</span>
          <div className="flex flex-wrap gap-1">
            {Object.entries(preset.adds)
              .filter(([, origins]) => origins.length > 0)
              .map(([directive]) => (
                <span key={directive} className="mono text-[10px] badge badge-neutral">
                  {directive}
                </span>
              ))}
          </div>
        </div>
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
        <div className="flex flex-wrap gap-1.5 ml-[128px] sm:ml-0">
          {origins.map((o, i) => (
            <span
              key={`${directive}-${i}`}
              className={`badge ${
                o.source === 'baseline' ? 'badge-neutral' : o.source === 'preset' ? 'badge-pass' : 'badge-warn'
              } flex items-center gap-1`}
            >
              <span className="mono text-[10px]">{o.value}</span>
              <span className="text-[9px] uppercase">{o.source}</span>
              {o.source === 'custom' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon p-0.5"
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
        <p className="text-xs text-muted ml-[128px] sm:ml-0">
          Baseline only — add presets or custom origins to extend.
        </p>
      )}
    </div>
  );
}