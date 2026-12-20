import { useEffect, useRef } from 'react';
import { CloseIcon, ShieldIcon } from './Icons';

export type LegalDoc = 'privacy' | 'responsible';

interface LegalContent {
  eyebrow: string;
  title: string;
  summary: string;
  points: readonly string[];
  footnote: string;
}

const LEGAL_DOCS: Record<LegalDoc, LegalContent> = {
  privacy: {
    eyebrow: 'Zero-log privacy',
    title: 'Privacy & Zero-Log Policy',
    summary:
      'HeaderVane is a diagnostic instrument, not a data collector. There is no account, no scan-history wall, and no third-party tracking of scan data.',
    points: [
      'Scanned URLs, target domains, response headers, and client IPs are never logged in plaintext.',
      'Rate limiting uses a short-lived hashed key that cannot be reversed back into an IP address.',
      'Only anonymized error codes are ever emitted: SSRF_BLOCKED, TIMEOUT, RATE_LIMITED, UPSTREAM_ERROR.',
      'Reports live in your browser for the current session — nothing is stored server-side.',
      'Every scan is a fresh GET from the Cloudflare edge. There is no cached or inferred report data.',
    ],
    footnote:
      'The only outbound requests are the scan you asked for and cookie-free Cloudflare Web Analytics for aggregate page views.',
  },
  responsible: {
    eyebrow: 'Responsible use',
    title: 'Responsible Use',
    summary:
      'HeaderVane performs an ordinary HTTP GET. It does not probe ports, fuzz paths, or attempt exploitation.',
    points: [
      'Only scan domains you own or have explicit written permission to test.',
      'A scan is a normal GET request from the Cloudflare edge — you are responsible for how you use the results.',
      'SSRF protections block private, loopback, link-local, metadata, and IPv6-mapped targets on the initial URL and on every redirect hop (max 6).',
      'Findings are observations, not a certification. Confirm every fix against the live edge response.',
      'Reports are guidance; you own the rollout decision for every header you change.',
    ],
    footnote: 'If you are unsure whether you may scan a host, ask the owner first.',
  },
};

export interface LegalModalProps {
  doc: LegalDoc | null;
  onClose: () => void;
}

export function LegalModal({ doc, onClose }: LegalModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (doc !== null && !dialog.open) {
      dialog.showModal();
    } else if (doc === null && dialog.open) {
      dialog.close();
    }
  }, [doc]);

  const content = LEGAL_DOCS[doc ?? 'privacy'];

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="legal-title"
      aria-describedby="legal-summary"
      onClose={onClose}
      onCancel={(event) => {
        // Let state drive the close so every dismissal path stays in sync.
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5">
            <ShieldIcon className="h-3.5 w-3.5 text-pass" />
            {content.eyebrow}
          </p>
          <h2 id="legal-title" className="mt-1 text-base font-semibold">
            {content.title}
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon shrink-0"
          onClick={onClose}
          aria-label={`Close ${content.title}`}
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="modal-body">
        <p id="legal-summary" className="text-sm leading-relaxed text-ink">
          {content.summary}
        </p>

        <ul className="mt-4 grid gap-2">
          {content.points.map((point) => (
            <li
              key={point}
              className="flex items-start gap-2.5 rounded-md border border-line bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted"
            >
              <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt" />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        <p className="mt-4 rounded-md border border-line bg-canvas px-3 py-2.5 text-[11px] leading-relaxed text-muted">
          {content.footnote}
        </p>
      </div>
    </dialog>
  );
}
