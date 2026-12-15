import type { ReactNode } from 'react';
import type { ScanReport } from '../../worker/types';
import { FindingCard } from './FindingCard';
import { FixWorkbench } from './FixWorkbench';
import {
  AlertIcon,
  CheckIcon,
  CodeIcon,
  ShieldIcon,
  TrapIcon,
} from './Icons';

export interface ReportDevViewProps {
  report: ScanReport;
}

function Section({
  id,
  title,
  description,
  count,
  children,
}: {
  id: string;
  title: string;
  description: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="text-sm font-semibold tracking-tight text-ink">
          {title}
        </h2>
        <span className="badge badge-neutral">
          {count} {count === 1 ? 'item' : 'items'}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted">{description}</p>
      <div className="grid gap-2.5">{children}</div>
    </section>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="card flex items-center gap-2.5 border-l-2 border-l-pass/50">
      <CheckIcon className="h-4 w-4 shrink-0 text-pass" />
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

export function ReportDevView({ report }: ReportDevViewProps) {
  const criticalFindings = report.findings.filter(
    (finding) => finding.category === 'critical'
  );
  const hardeningFindings = report.findings.filter(
    (finding) => finding.category === 'hardening'
  );
  const trapFindings = report.findings.filter(
    (finding) => finding.category === 'trap'
  );

  const csp = report.csp;
  const cspDirectives = Object.entries(csp.directives);

  return (
    <div className="space-y-6">
      <section aria-labelledby="safe-next-step" className="card-elevated">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn/12 text-warn">
            <AlertIcon className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Safe next step</p>
            <h2
              id="safe-next-step"
              className="mt-1 text-sm leading-relaxed font-medium text-ink"
            >
              {report.safeNextStep}
            </h2>
          </div>
        </div>
      </section>

      <Section
        id="critical-headers"
        title="Critical security headers"
        description="The 85-point core. Each card shows the exact points earned against the rubric and what the target actually returned."
        count={criticalFindings.length}
      >
        {criticalFindings.map((finding) => (
          <FindingCard key={finding.id} finding={finding} />
        ))}
      </Section>

      <Section
        id="hardening-bonus"
        title="Hardening bonus"
        description="The 15-point bonus. Missing items never fail a static site — they are upside, not a penalty."
        count={hardeningFindings.length}
      >
        {hardeningFindings.map((finding) => (
          <FindingCard key={finding.id} finding={finding} />
        ))}
      </Section>

      <section aria-labelledby="csp-quality" className="card">
        <div className="flex flex-wrap items-center gap-2">
          <CodeIcon className="h-4 w-4 text-muted" />
          <h2 id="csp-quality" className="text-sm font-semibold text-ink">
            CSP quality &amp; bypass
          </h2>
          <span className="metric ml-auto text-xs text-muted">
            {csp.score} / 25
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <span className={csp.present ? 'badge badge-pass' : 'badge badge-critical'}>
            {csp.present ? 'Present' : 'Missing'}
          </span>
          {csp.reportOnlyOnly ? (
            <span className="badge badge-warn">Report-Only only</span>
          ) : null}
          {csp.isDecorative ? (
            <span className="badge badge-critical">Decorative CSP</span>
          ) : null}
          {csp.present && !csp.isDecorative && !csp.reportOnlyOnly ? (
            <span className="badge badge-pass">Enforced &amp; clean</span>
          ) : null}
        </div>

        {csp.isDecorative ? (
          <p className="mt-2.5 rounded-md border border-critical/40 bg-critical/10 p-2.5 text-xs leading-relaxed text-ink">
            <strong className="font-semibold">Decorative CSP:</strong>{' '}
            <code className="mono">script-src</code> or{' '}
            <code className="mono">default-src</code> still allows{' '}
            <code className="mono">&apos;unsafe-inline&apos;</code>,{' '}
            <code className="mono">&apos;unsafe-eval&apos;</code>, or{' '}
            <code className="mono">*</code>. The header looks present but cannot
            stop script injection.
          </p>
        ) : null}

        {cspDirectives.length > 0 ? (
          <div className="mt-3">
            <p className="eyebrow">Parsed directives</p>
            <ul className="mt-1.5 grid gap-1">
              {cspDirectives.map(([directive, values]) => (
                <li
                  key={directive}
                  className="mono grid gap-1 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-[11px] sm:grid-cols-[11rem_1fr] sm:items-baseline sm:gap-2"
                >
                  <span className="text-muted">{directive}</span>
                  <span className="break-words text-ink">
                    {values.length > 0 ? values.join(' ') : '(no value)'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {csp.issues.length > 0 ? (
          <div className="mt-3">
            <p className="eyebrow">Analyzer notes</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted">
              {csp.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <Section
        id="meta-traps"
        title="<meta http-equiv> traps"
        description="Browsers ignore these security directives in <meta> tags. They look like protection but score zero and leave the site exposed."
        count={report.metaTraps.length}
      >
        {report.metaTraps.length === 0 ? (
          <EmptyState label="No ignored <meta> header traps found." />
        ) : (
          report.metaTraps.map((trap) => (
            <article
              key={`${trap.header}-${trap.value}`}
              className="card border-l-2 border-l-critical/60"
            >
              <div className="flex flex-wrap items-center gap-2">
                <TrapIcon className="h-4 w-4 text-critical" />
                <h3 className="mono text-xs font-semibold break-all text-ink">
                  &lt;meta http-equiv=&quot;{trap.header}&quot;&gt;
                </h3>
                <span
                  className={
                    trap.severity === 'critical'
                      ? 'badge badge-critical ml-auto'
                      : 'badge badge-warn ml-auto'
                  }
                >
                  {trap.severity === 'critical' ? 'Ignored' : 'Warning'}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {trap.reason}
              </p>
              <p className="code-block mt-2 text-ink/90">{trap.value}</p>
            </article>
          ))
        )}
      </Section>

      <Section
        id="conflicts"
        title="Duplicate &amp; conflicting headers"
        description="Repeated or clashing header sources make behavior unpredictable. These penalties are already applied to the score."
        count={report.duplicateHeaders.length + trapFindings.length}
      >
        {report.duplicateHeaders.length === 0 && trapFindings.length === 0 ? (
          <EmptyState label="No duplicate or conflicting headers detected." />
        ) : null}

        {report.duplicateHeaders.map((duplicate) => (
          <article
            key={duplicate.header}
            className="card flex flex-wrap items-center gap-2 border-l-2 border-l-critical/60"
          >
            <ShieldIcon className="h-4 w-4 text-critical" />
            <h3 className="mono text-xs font-semibold break-all text-ink">
              {duplicate.header}
            </h3>
            <span className="badge badge-critical ml-auto">
              {duplicate.count} copies
            </span>
          </article>
        ))}

        {trapFindings.map((finding) => (
          <FindingCard key={finding.id} finding={finding} />
        ))}
      </Section>

      <FixWorkbench report={report} />
    </div>
  );
}
