/**
 * HeaderVane — CSP Studio (Combined View)
 * Integrates CSP Builder + Console Violation Patcher
 * Communicates via custom events for patch application
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { CspBuilder } from './CspBuilder';
import { CspPatcher } from './CspPatcher';
import { createInitialPolicy, type CspPolicy } from '../utils/cspBuilder';
import type { PatchSuggestion } from '../utils/cspPatcher';

export function CspStudio() {
  const [policy, setPolicy] = useState<CspPolicy>(() => createInitialPolicy());
  const [patches, setPatches] = useState<PatchSuggestion[]>([]);
  // patches state is used to trigger re-render when patches are ready
  void patches;
  const patchesAppliedRef = useRef(false);

  // Listen for "Apply to Builder" event from Patcher
  useEffect(() => {
    const handleApplyPatches = (event: CustomEvent<PatchSuggestion[]>) => {
      const newPatches = event.detail;
      if (newPatches.length === 0) return;

      let newPolicy = policy;
      for (const patch of newPatches) {
        if (!patch.isInline) {
          // Add origin to policy
          const directive = patch.directive as import('../utils/cspBuilder').CspDirective;
          if (newPolicy.directives.has(directive)) {
            const set = new Set(newPolicy.directives.get(directive)!);
            set.add(patch.origin);
            newPolicy = {
              ...newPolicy,
              directives: new Map(newPolicy.directives).set(directive, set),
            };
          }
        }
      }

      setPolicy(newPolicy);
      patchesAppliedRef.current = true;

      // Notify user
      setTimeout(() => {
        patchesAppliedRef.current = false;
      }, 3000);
    };

    window.addEventListener('csp-studio:apply-patches', handleApplyPatches as EventListener);
    return () => window.removeEventListener('csp-studio:apply-patches', handleApplyPatches as EventListener);
  }, [policy]);

  const handlePolicyChange = useCallback((newPolicy: CspPolicy) => {
    setPolicy(newPolicy);
  }, []);

  const handlePatchesReady = useCallback((newPatches: PatchSuggestion[]) => {
    setPatches(newPatches);
  }, []);

  return (
    <div className="pb-8" role="region" aria-label="CSP Studio">
      {/* Header */}
      <div className="mb-6 pt-8 sm:pt-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">CSP Studio</h1>
            <p className="mt-2 text-[15px] text-muted sm:text-base">
              Build strict Content-Security-Policy headers with curated presets and patch console violations locally.
            </p>
          </div>
          {patchesAppliedRef.current && (
            <div className="badge badge-pass flex shrink-0 items-center gap-1.5 animate-pulse">
              <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M12 3a9 9 0 1 0 9 9" />
              </svg>
              Patches applied to builder
            </div>
          )}
        </div>
      </div>

      {/* Two-column layout on desktop, stacked on mobile */}
      <div className="grid items-start gap-8 lg:grid-cols-[1.25fr_0.95fr]">
        {/* CSP Builder */}
        <section aria-labelledby="builder-heading" className="min-w-0">
          <CspBuilder policy={policy} onPolicyChange={handlePolicyChange} />
        </section>

        {/* Console Violation Patcher */}
        <section aria-labelledby="patcher-heading" className="min-w-0 lg:sticky lg:top-24">
          <CspPatcher onPatchesReady={handlePatchesReady} builderPolicy={policy} />
        </section>
      </div>

      {/* Quick reference */}
      <details className="card-3d mt-8 rounded-2xl p-5 sm:p-6">
        <summary className="cursor-pointer flex items-center gap-2">
          <span className="eyebrow">Quick Reference</span>
          <svg className="h-4 w-4 ml-auto" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <QuickRefItem
            title="Strict Baseline"
            items={[
              "default-src 'self'",
              "script-src 'self'",
              "style-src 'self'",
              "img-src 'self' data:",
              "connect-src 'self'",
              "font-src 'self'",
              "frame-src 'none'",
              "object-src 'none'",
              "base-uri 'self'",
              "frame-ancestors 'none'",
              "form-action 'self'",
            ]}
          />
          <QuickRefItem
            title="6 Curated Presets"
            items={[
              "Strict Static / SPA",
              "Next.js / Modern React",
              "Stripe Checkout & Elements",
              "Google Analytics / Tag Manager",
              "Cloudflare Turnstile",
              "YouTube Privacy-Enhanced Embeds",
            ]}
          />
          <QuickRefItem
            title="Strength Meter"
            items={[
              "Strong (Emerald) — no dangerous patterns",
              "Moderate (Amber) — some external origins",
              "Decorative/Weak (Crimson) — unsafe-inline, *, http://, or unsafe-eval",
            ]}
          />
          <QuickRefItem
            title="Patcher Features"
            items={[
              "Parses Chrome, Edge, Firefox, Safari console errors",
              "Filters chrome-extension://, moz-extension://, safari-extension:// noise",
              "Inline violations → nonce/hash advice (not unsafe-inline)",
              "External origins → exact scheme+host added to builder",
              "100% local — zero network calls",
            ]}
          />
        </div>
      </details>
    </div>
  );
}

function QuickRefItem({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="p-3 bg-canvas/50 rounded-lg">
      <h4 className="font-medium text-sm mb-2">{title}</h4>
      <ul className="space-y-1 text-xs text-muted">
        {items.map((item, i) => (
          <li key={i} className="mono flex items-center gap-1.5">
            <span className="text-line-strong">•</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}