import type { FormEvent } from 'react';
import type { ScanUiError } from '../utils/errors';
import { HoverFillButton } from './HoverFillButton';
import {
  AlertIcon,
  RefreshIcon,
  SpinnerIcon,
  XCircleIcon,
} from './Icons';

/** One-click live sample targets shown beneath the command bar. */
export const SAMPLE_TARGETS = [
  'headervane.loklabs.workers.dev',
  'github.com',
  'stripe.com',
] as const;

export interface ScanHeroProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onRescan: () => void;
  onSelectSample: (target: string) => void;
  isLoading: boolean;
  hasReport: boolean;
  error: ScanUiError | null;
}

export function ScanHero({
  value,
  onChange,
  onSubmit,
  onRescan,
  onSelectSample,
  isLoading,
  hasReport,
  error,
}: ScanHeroProps) {
  const invalid = error?.code === 'INVALID_URL';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <section aria-labelledby="hero-title" className="hero-glow">
      <div className="mx-auto max-w-3xl pt-10 text-center sm:pt-14">
        <p className="inline-flex max-w-full items-center justify-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[11px] sm:text-xs tracking-[0.08em] sm:tracking-[0.12em] text-muted uppercase shadow-sm whitespace-nowrap">
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-cobalt"
            aria-hidden="true"
          />
          <span className="min-w-0 whitespace-nowrap">
            LIVE EDGE · ZERO-LOG · FREE API
          </span>
        </p>

        <h1
          id="hero-title"
          className="mt-5 text-4xl leading-[1.06] font-extrabold tracking-[-0.03em] sm:text-5xl lg:text-[58px]"
        >
          <span className="block">See what your</span>
          <span className="block text-cobalt">headers actually say.</span>
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
          Audit HTTP security headers on a transparent 100-point rubric, catch
          broken CSP policies, and ship stack-ready fixes in seconds.
        </p>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mx-auto mt-8 max-w-2xl"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:p-2 sm:rounded-2xl sm:border sm:border-hairline sm:bg-surface sm:shadow-md">
            <label htmlFor="target-url" className="sr-only">
              Target URL to scan
            </label>
            <input
              id="target-url"
              name="url"
              type="url"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              className={`h-12 w-full min-w-0 shrink-0 rounded-xl border border-line bg-surface px-4 text-[15px] font-medium text-ink placeholder:text-muted focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-none sm:border-0 sm:bg-transparent sm:flex-1 ${
                invalid ? 'ring-1 ring-critical' : ''
              }`}
              placeholder="Enter domain (e.g. stripe.com)"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              aria-invalid={invalid}
              aria-describedby={error ? 'scan-error' : undefined}
              disabled={isLoading}
            />

            <HoverFillButton
              type="submit"
              variant="solid"
              withArrow={!isLoading}
              className="h-12 w-full sm:w-auto shrink-0 px-7 text-[15px]"
              disabled={isLoading}
              aria-busy={isLoading}
            >
              {isLoading ? (
                <>
                  <SpinnerIcon className="h-4 w-4" />
                  Scanning…
                </>
              ) : (
                'Scan Target'
              )}
            </HoverFillButton>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[13px]">
            <span className="text-muted">Try live:</span>
            {SAMPLE_TARGETS.map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => onSelectSample(target)}
                disabled={isLoading}
                className="rounded-full min-h-[44px] sm:min-h-auto border border-line bg-surface px-3.5 py-1.5 font-mono text-xs font-medium transition hover:border-cobalt hover:text-cobalt focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55"
              >
                {target}
              </button>
            ))}
          </div>

          {hasReport ? (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onRescan}
                disabled={isLoading}
              >
                <RefreshIcon className="h-3.5 w-3.5" />
                Re-scan Live
              </button>
              <span className="text-xs text-muted">
                No cache — every re-scan fetches the current edge response.
              </span>
            </div>
          ) : null}

          <p className="sr-only" role="status" aria-live="polite">
            {isLoading ? 'Scanning target now' : ''}
          </p>

          {error ? (
            <div
              id="scan-error"
              role="alert"
              className="mt-4 rounded-lg border border-critical/40 bg-critical/10 p-3.5 text-left sm:p-4"
            >
              <div className="flex items-start gap-2.5">
                {error.code === 'RATE_LIMITED' ? (
                  <AlertIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-warn" />
                ) : (
                  <XCircleIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-critical" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {error.title}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    {error.message}
                  </p>
                  {error.detail && error.detail !== error.message ? (
                    <p className="mt-1.5 text-xs text-muted">
                      Server response:{' '}
                      <span className="mono">{error.detail}</span>
                    </p>
                  ) : null}
                  <p className="mono mt-2 text-[11px] tracking-wide text-muted">
                    {error.code}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </form>
      </div>
    </section>
  );
}
