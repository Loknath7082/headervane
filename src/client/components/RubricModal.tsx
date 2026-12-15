import { useEffect, useRef } from 'react';
import { CloseIcon, ShieldIcon } from './Icons';

export interface RubricModalProps {
  open: boolean;
  onClose: () => void;
}

function RubricRow({
  label,
  points,
  criteria,
}: {
  label: string;
  points: string;
  criteria: string;
}) {
  return (
    <li className="grid gap-1 rounded-md border border-line bg-surface px-3 py-2.5 sm:grid-cols-[1fr_4.5rem] sm:items-start sm:gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-ink">{label}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
          {criteria}
        </p>
      </div>
      <span className="metric text-xs font-semibold text-ink sm:text-right">
        {points}
      </span>
    </li>
  );
}

const GRADES: Array<{ range: string; grade: string }> = [
  { range: '95–100', grade: 'A+' },
  { range: '85–94', grade: 'A' },
  { range: '75–84', grade: 'B' },
  { range: '60–74', grade: 'C' },
  { range: '40–59', grade: 'D' },
  { range: '0–39', grade: 'F' },
];

export function RubricModal({ open, onClose }: RubricModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="rubric-title"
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
          <p className="eyebrow">Transparent scoring</p>
          <h2 id="rubric-title" className="mt-1 text-base font-semibold">
            The 100-point HeaderVane rubric
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            85 points critical + 15 points hardening bonus − penalties. No hidden
            weights, no vendor scoring.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon shrink-0"
          onClick={onClose}
          aria-label="Close rubric"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="modal-body">
        <section aria-labelledby="rubric-critical">
          <div className="flex items-baseline justify-between gap-2">
            <h3
              id="rubric-critical"
              className="flex items-center gap-1.5 text-sm font-semibold text-ink"
            >
              <ShieldIcon className="h-4 w-4 text-muted" />
              Critical security
            </h3>
            <span className="metric text-xs font-semibold text-ink">85 pts</span>
          </div>

          <ul className="mt-2 grid gap-2">
            <RubricRow
              label="HTTPS &amp; redirect hygiene"
              points="15 pts"
              criteria="HTTPS served with a clean HTTP→HTTPS redirect. 0 if served over HTTP; −5 for redirect hops that leak cookies over HTTP or drop HSTS."
            />
            <RubricRow
              label="Content-Security-Policy quality"
              points="25 pts"
              criteria="Enforced without 'unsafe-inline', 'unsafe-eval', or * in script execution = 25. Report-Only only = 12. Decorative CSP ('unsafe-inline' / *) = 8. Missing = 0."
            />
            <RubricRow
              label="HSTS (Strict-Transport-Security)"
              points="15 pts"
              criteria="max-age ≥ 15552000 (180 days) = 15. Short max-age = 8. Placed in a <meta> tag = 0 plus a trap warning. Missing = 0."
            />
            <RubricRow
              label="Clickjacking protection"
              points="10 pts"
              criteria="CSP frame-ancestors, or X-Frame-Options: DENY / SAMEORIGIN = 10. In a <meta> tag = 0 plus a trap warning. Missing = 0."
            />
            <RubricRow
              label="MIME sniffing"
              points="10 pts"
              criteria="X-Content-Type-Options: nosniff present = 10. Missing or any other value = 0."
            />
            <RubricRow
              label="Cookies + Referrer-Policy"
              points="10 pts"
              criteria="Safe Referrer-Policy and all cookies carry HttpOnly, Secure, and SameSite = 10. −5 per category failure, floor 0."
            />
          </ul>
        </section>

        <section aria-labelledby="rubric-hardening" className="mt-5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="rubric-hardening" className="text-sm font-semibold text-ink">
              Hardening bonus
            </h3>
            <span className="metric text-xs font-semibold text-ink">15 pts</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Upside only. Missing bonus items never unfairly fail a static site.
          </p>

          <ul className="mt-2 grid gap-2">
            <RubricRow
              label="Permissions-Policy present &amp; restrictive"
              points="+5"
              criteria="A non-empty Permissions-Policy that disables unused powerful features."
            />
            <RubricRow
              label="Cross-origin isolation"
              points="+5"
              criteria="At least one valid COOP, CORP, or COEP header."
            />
            <RubricRow
              label="Clean server footprint"
              points="+5"
              criteria="No X-Powered-By, no X-AspNet-Version, and no versioned Server header."
            />
          </ul>
        </section>

        <section aria-labelledby="rubric-penalties" className="mt-5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="rubric-penalties" className="text-sm font-semibold text-ink">
              Special penalties &amp; overrides
            </h3>
            <span className="badge badge-critical">Deducted</span>
          </div>

          <ul className="mt-2 grid gap-2">
            <RubricRow
              label="Deprecated X-XSS-Protection: 1; mode=block"
              points="−5"
              criteria="The legacy header is deprecated and can introduce XSS risks. Use 0 or remove it."
            />
            <RubricRow
              label="Duplicate or conflicting headers"
              points="−10"
              criteria="Multiple CSP / HSTS / X-Frame-Options headers, or an HTTP header clashing with a <meta http-equiv> copy."
            />
            <RubricRow
              label="WAF / bot challenge detected"
              points="HOLD"
              criteria="cf-mitigated: challenge, or a 403 / 503 challenge page. Grading is paused and a warning banner is shown instead of a misleading grade."
            />
          </ul>
        </section>

        <section aria-labelledby="rubric-grades" className="mt-5">
          <h3 id="rubric-grades" className="text-sm font-semibold text-ink">
            Grade scale
          </h3>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {GRADES.map(({ range, grade }) => (
              <li
                key={grade}
                className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1"
              >
                <span className="metric text-xs font-semibold text-ink">
                  {grade}
                </span>
                <span className="mono text-[10px] text-muted">{range}</span>
              </li>
            ))}
          </ul>

          <p className="mt-4 rounded-md border border-line bg-canvas px-3 py-2.5 text-[11px] leading-relaxed text-muted">
            Final score ={' '}
            <code className="mono text-ink">
              min(100, max(0, critical + hardening − penalties))
            </code>
            . Grades are always calculated from observed response headers — never
            from cached or inferred data.
          </p>
        </section>
      </div>
    </dialog>
  );
}
