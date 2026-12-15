import type { WafDetection } from '../../worker/types';
import { AlertIcon } from './Icons';

export interface WafBannerProps {
  waf: WafDetection;
}

export function WafBanner({ waf }: WafBannerProps) {
  return (
    <div
      role="status"
      className="rounded-lg border border-warn/45 bg-warn/10 p-4"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn/15 text-warn">
          <AlertIcon className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-ink">
              WAF / bot challenge detected — grading on hold
            </h2>
            <span className="badge badge-warn">HOLD</span>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            The target returned a challenge or block page instead of its real
            response. Any header score would describe the WAF, not your site, so
            HeaderVane pauses grading instead of reporting a misleading grade.
          </p>
          <dl className="mono mt-3 grid gap-1 text-xs text-muted sm:grid-cols-3 sm:gap-3">
            <div>
              <dt className="text-[10px] tracking-widest uppercase">Provider</dt>
              <dd className="text-ink">{waf.provider ?? 'Unknown'}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-widest uppercase">HTTP status</dt>
              <dd className="text-ink">{waf.status ?? '—'}</dd>
            </div>
            <div className="sm:col-span-1">
              <dt className="text-[10px] tracking-widest uppercase">Signal</dt>
              <dd className="break-words text-ink">{waf.reason ?? '—'}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
