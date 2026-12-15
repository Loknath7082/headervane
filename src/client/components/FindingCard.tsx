import type { Finding } from '../../worker/types';
import { formatPoints, severityTone, type Tone } from '../utils/score';
import { AlertIcon, CheckIcon, XCircleIcon } from './Icons';

const TONE_ICON = {
  pass: CheckIcon,
  warn: AlertIcon,
  critical: XCircleIcon,
} as const;

const TONE_TEXT: Record<Tone, string> = {
  pass: 'text-pass',
  warn: 'text-warn',
  critical: 'text-critical',
};

const TONE_BADGE: Record<Tone, string> = {
  pass: 'badge badge-pass',
  warn: 'badge badge-warn',
  critical: 'badge badge-critical',
};

const TONE_EDGE: Record<Tone, string> = {
  pass: 'border-l-pass/50',
  warn: 'border-l-warn/60',
  critical: 'border-l-critical/60',
};

const SEVERITY_LABEL = {
  pass: 'Pass',
  warn: 'Needs work',
  critical: 'Missing',
} as const;

export interface FindingCardProps {
  finding: Finding;
}

export function FindingCard({ finding }: FindingCardProps) {
  const tone = severityTone(finding.severity);
  const StatusIcon = TONE_ICON[tone];

  return (
    <article
      className={`card card-hover border-l-2 ${TONE_EDGE[tone]}`}
      aria-label={finding.title}
    >
      <div className="flex items-start gap-2.5">
        <StatusIcon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE_TEXT[tone]}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-sm font-semibold text-ink">{finding.title}</h3>
            <span className={TONE_BADGE[tone]}>{SEVERITY_LABEL[tone]}</span>
            <span className="metric ml-auto text-xs text-muted">
              {formatPoints(finding.points, finding.maxPoints)}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            {finding.summary}
          </p>

          {finding.observed ? (
            <p className="code-block mt-2 text-ink/90">{finding.observed}</p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
