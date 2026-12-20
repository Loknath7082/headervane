import { useState } from 'react';
import type { ReactNode } from 'react';
import { BrandMark, ShieldIcon } from './Icons';
import { LegalModal, type LegalDoc } from './LegalModal';
import type { AppView } from './AppHeader';

export interface FooterProps {
  view: AppView;
  onViewChange: (view: AppView) => void;
  onOpenRubric: () => void;
}

const TOOLS: ReadonlyArray<{ view: AppView; label: string }> = [
  { view: 'scanner', label: 'Scanner' },
  { view: 'multi-route', label: 'Multi-Route' },
  { view: 'header-diff', label: 'Header Diff' },
  { view: 'csp-studio', label: 'CSP Studio' },
  { view: 'ci-api', label: 'CI / API' },
];

const RESOURCES: ReadonlyArray<{
  label: string;
  action: 'rubric' | AppView;
}> = [
  { label: 'Scoring Rubric', action: 'rubric' },
  { label: 'JSON API Docs', action: 'ci-api' },
  { label: 'CSP Presets', action: 'csp-studio' },
];

const LEGAL: ReadonlyArray<{ doc: LegalDoc; label: string }> = [
  { doc: 'privacy', label: 'Privacy & Zero-Log Policy' },
  { doc: 'responsible', label: 'Responsible Use' },
];

const FOOTER_LINK =
  'w-fit min-h-[44px] sm:min-h-auto rounded text-left text-sm text-muted transition-colors hover:text-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas';

function FooterHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 inline-block border-b-2 border-cobalt pb-1 text-xs font-semibold tracking-[0.12em] text-ink uppercase">
      {children}
    </h2>
  );
}

/**
 * Single shared link-only footer rendered once in the root shell for every
 * view. Long policy prose lives in LegalModal, never in the footer itself.
 */
export function Footer({ view, onViewChange, onOpenRubric }: FooterProps) {
  const [legalDoc, setLegalDoc] = useState<LegalDoc | null>(null);

  const handleResource = (action: (typeof RESOURCES)[number]['action']) => {
    if (action === 'rubric') {
      onOpenRubric();
      return;
    }
    onViewChange(action);
  };

  return (
    <footer className="mt-14 border-t border-line bg-footerbg">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <div className="grid grid-cols-2 gap-10 py-12 md:grid-cols-4">
          {/* Col 1 — brand */}
          <div className="col-span-2 md:col-span-1">
            <a
              href="/"
              className="flex w-fit items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-footerbg"
              aria-label="HeaderVane home"
            >
              <BrandMark className="h-9 w-9" glyphClassName="h-5 w-5" />
              <span className="text-[17px] font-semibold tracking-tight">
                HeaderVane
              </span>
            </a>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
              Privacy-first HTTP security header debugger.
            </p>
            <span className="badge badge-pass mt-3">
              <ShieldIcon className="h-3 w-3" />
              Zero-Log Edge
            </span>
          </div>

          {/* Col 2 — tools */}
          <nav aria-label="Tools">
            <FooterHeading>Tools</FooterHeading>
            <ul className="grid gap-2.5">
              {TOOLS.map((tool) => {
                const active = view === tool.view;
                return (
                  <li key={tool.view}>
                    <button
                      type="button"
                      onClick={() => onViewChange(tool.view)}
                      aria-current={active ? 'page' : undefined}
                      className={`${FOOTER_LINK} ${active ? 'font-semibold text-cobalt' : ''}`}
                    >
                      {tool.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Col 3 — resources */}
          <nav aria-label="Resources">
            <FooterHeading>Resources</FooterHeading>
            <ul className="grid gap-2.5">
              {RESOURCES.map((resource) => (
                <li key={resource.label}>
                  <button
                    type="button"
                    onClick={() => handleResource(resource.action)}
                    aria-haspopup={
                      resource.action === 'rubric' ? 'dialog' : undefined
                    }
                    className={FOOTER_LINK}
                  >
                    {resource.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          {/* Col 4 — legal */}
          <nav aria-label="Legal">
            <FooterHeading>Legal</FooterHeading>
            <ul className="grid gap-2.5">
              {LEGAL.map((entry) => (
                <li key={entry.doc}>
                  <button
                    type="button"
                    onClick={() => setLegalDoc(entry.doc)}
                    aria-haspopup="dialog"
                    className={FOOTER_LINK}
                  >
                    {entry.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        {/* Minimal bottom bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-4">
          <span className="mono text-xs text-muted">
            © 2026 HeaderVane · v1.2.4
          </span>
          <span className="text-xs text-muted">Built by LokLabs</span>
        </div>
      </div>

      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </footer>
  );
}
