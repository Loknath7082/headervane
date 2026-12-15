import type { FormEvent } from 'react';
import type { ScanUiError } from '../utils/errors';
import {
  AlertIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  SpinnerIcon,
  XCircleIcon,
} from './Icons';

export interface ScanHeroProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onRescan: () => void;
  isLoading: boolean;
  hasReport: boolean;
  error: ScanUiError | null;
}

export function ScanHero({
  value,
  onChange,
  onSubmit,
  onRescan,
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
    <section aria-labelledby="hero-title" className="hero-glow pt-10 pb-2 sm:pt-16">
      <p className="eyebrow">SSRF-safe · Zero-log · Live edge response</p>

      <h1
        id="hero-title"
        className="mt-3 max-w-3xl text-[2rem] leading-[1.1] font-semibold sm:text-[2.9rem]"
      >
        See what your <span className="text-accent">headers</span> actually say.
      </h1>

      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">
        Score HTTP security headers against a transparent 100-point rubric,
        expose decorative CSP and <code className="mono text-[13px]">&lt;meta&gt;</code>{' '}
        traps, and inspect the same recon data a reviewer would pull.
      </p>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="mt-7"
        aria-describedby="url-hint"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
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
              className="input"
              placeholder="example.com"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              aria-invalid={invalid}
              aria-describedby={error ? 'url-hint scan-error' : 'url-hint'}
              disabled={isLoading}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary min-h-11 px-5"
            disabled={isLoading}
            aria-busy={isLoading}
          >
            {isLoading ? (
              <SpinnerIcon className="h-4 w-4" />
            ) : (
              <SearchIcon className="h-4 w-4" />
            )}
            {isLoading ? 'Scanning…' : 'Scan Target'}
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p id="url-hint" className="flex items-center gap-1.5 text-xs text-muted">
            <ShieldIcon className="h-3.5 w-3.5 text-pass" />
            Bare domains are upgraded to https:// automatically.
          </p>
          <p className="text-xs text-muted">
            Public http(s) targets only · ports 80/443 · max 6 redirects.
          </p>
        </div>

        {hasReport ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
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
            className="mt-4 rounded-lg border border-critical/40 bg-critical/10 p-3.5 sm:p-4"
          >
            <div className="flex items-start gap-2.5">
              {error.code === 'RATE_LIMITED' ? (
                <AlertIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-warn" />
              ) : (
                <XCircleIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-critical" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{error.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {error.message}
                </p>
                {error.detail && error.detail !== error.message ? (
                  <p className="mt-1.5 text-xs text-muted">
                    Server response: <span className="mono">{error.detail}</span>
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
    </section>
  );
}
