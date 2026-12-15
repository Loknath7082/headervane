import type { ScanReport } from '../../worker/types';
import {
  formatDuration,
  formatTimestamp,
  gradeLabel,
  gradeTone,
  percent,
  type Tone,
} from '../utils/score';

export interface ScoreSummaryProps {
  report: ScanReport;
}

const TONE_TEXT: Record<Tone, string> = {
  pass: 'text-pass',
  warn: 'text-warn',
  critical: 'text-critical',
};

const TONE_BG: Record<Tone, string> = {
  pass: 'bg-pass',
  warn: 'bg-warn',
  critical: 'bg-critical',
};

const TONE_RING: Record<Tone, string> = {
  pass: 'border-pass/35 bg-pass/8',
  warn: 'border-warn/35 bg-warn/8',
  critical: 'border-critical/35 bg-critical/8',
};

function ScoreBar({
  label,
  value,
  max,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  tone: Tone;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className="metric text-xs text-muted">
          <span className="text-ink">{value}</span> / {max}
        </span>
      </div>
      <div
        className="bar mt-1.5"
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div
          className={`bar-fill ${TONE_BG[tone]}`}
          style={{ width: `${percent(value, max)}%` }}
        />
      </div>
    </div>
  );
}

export function ScoreSummary({ report }: ScoreSummaryProps) {
  const tone = gradeTone(report.grade);
  const isHold = report.grade === 'HOLD';
  const hardeningTone: Tone = report.hardeningScore >= 15 ? 'pass' : 'warn';
  const redirectCount = Math.max(0, report.redirects.length - 1);

  return (
    <section aria-label="Scan summary" className="card">
      <div className="flex flex-wrap items-center gap-5 sm:gap-7">
        <div
          className={`flex min-w-[6.5rem] flex-col items-center justify-center rounded-lg border px-4 py-3 ${TONE_RING[tone]}`}
        >
          <span
            className={`metric font-semibold ${TONE_TEXT[tone]} ${
              isHold ? 'text-2xl' : 'text-5xl'
            }`}
            aria-label={`Grade ${report.grade}`}
          >
            {report.grade}
          </span>
          <span className="mt-1 text-[11px] font-medium tracking-wide text-muted uppercase">
            {gradeLabel(report.grade)}
          </span>
        </div>

        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="metric text-3xl font-semibold">
              {report.score}
            </span>
            <span className="text-sm text-muted">/ 100</span>
            <span className="badge badge-neutral ml-auto">Live scan</span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <ScoreBar
              label="Critical Security"
              value={report.criticalScore}
              max={85}
              tone="pass"
            />
            <ScoreBar
              label="Hardening Bonus"
              value={report.hardeningScore}
              max={15}
              tone={hardeningTone}
            />
          </div>

          {report.penalties > 0 ? (
            <p className="mt-2.5 flex items-center gap-1.5 text-xs text-critical">
              <span className="metric font-semibold">-{report.penalties}</span>
              penalty applied for traps or conflicting headers.
            </p>
          ) : null}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 sm:grid-cols-4">
        <div className="col-span-2 min-w-0 sm:col-span-4">
          <dt className="text-[10px] font-semibold tracking-widest text-muted uppercase">
            Final URL
          </dt>
          <dd className="mono mt-0.5 text-xs break-all text-ink">
            {report.finalUrl}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-widest text-muted uppercase">
            Response time
          </dt>
          <dd className="metric mt-0.5 text-xs text-ink">
            {formatDuration(report.durationMs)}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-semibold tracking-widest text-muted uppercase">
            Redirect hops
          </dt>
          <dd className="metric mt-0.5 text-xs text-ink">{redirectCount}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[10px] font-semibold tracking-widest text-muted uppercase">
            Scanned at
          </dt>
          <dd className="metric mt-0.5 text-xs text-ink">
            {formatTimestamp(report.scannedAt)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
