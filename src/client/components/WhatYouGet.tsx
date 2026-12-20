/**
 * "What You Get" proof cards shown on the Home / Header Scanner view before
 * a scan result is displayed. Three tactile cards explain the live edge audit,
 * stack-ready fix configs, and before/after grade verification.
 */
export function WhatYouGet() {
  return (
    <section
      aria-labelledby="what-you-get-title"
      className="mt-16 pb-2 sm:mt-20"
      data-testid="what-you-get"
    >
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <p className="text-xs font-semibold tracking-[0.12em] text-cobalt uppercase">
          WHAT YOU GET
        </p>
        <h2
          id="what-you-get-title"
          className="mt-3 text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl"
        >
          Real edge diagnostics, zero guesswork.
        </h2>
        <p className="mt-3 text-[15px] text-muted sm:text-base">
          Raw HTTP evidence, copy-paste stack configs, and instant grade
          verification.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* 01 — Live Edge */}
        <article className="card-3d card-3d-interactive flex min-w-0 flex-col rounded-2xl p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="metric text-xs font-semibold tracking-[0.08em] text-muted">
              01
            </span>
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-muted">
              Live Edge
            </span>
          </div>
          <h3 className="mt-4 text-lg font-bold">Expose silent header gaps</h3>
          <div
            className="mt-2.5 h-[3px] w-7 rounded-full bg-cobalt"
            aria-hidden="true"
          />
          <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted">
            See the exact HTTP/2 headers the edge returns, with missing HSTS,
            loose CSP, and silent gaps flagged inline.
          </p>

          <div
            className="mt-5 overflow-hidden rounded-xl border border-white/15 bg-[#0B0F17] p-3.5 font-mono text-[12.5px] leading-relaxed text-slate-100"
            aria-hidden="true"
          >
            <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              HTTP/2 200 · response
            </p>
            <div className="space-y-1.5">
              <p className="flex gap-2">
                <span className="shrink-0 text-critical">✗</span>{' '}
                <span className="min-w-0 break-words">
                  Strict-Transport-Security: missing
                </span>
              </p>
              <p className="flex gap-2">
                <span className="shrink-0 text-amber-300">!</span>{' '}
                <span className="min-w-0 break-words">
                  Content-Security-Policy: &apos;unsafe-inline&apos;
                </span>
              </p>
              <p className="flex gap-2">
                <span className="shrink-0 text-emerald-400">✓</span>{' '}
                <span className="min-w-0 break-words">
                  X-Content-Type-Options: nosniff
                </span>
              </p>
            </div>
          </div>
        </article>

        {/* 02 — 6 Stacks */}
        <article className="card-3d card-3d-interactive flex min-w-0 flex-col rounded-2xl p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="metric text-xs font-semibold tracking-[0.08em] text-muted">
              02
            </span>
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-muted">
              6 Stacks
            </span>
          </div>
          <h3 className="mt-4 text-lg font-bold">Copy-paste stack fixes</h3>
          <div
            className="mt-2.5 h-[3px] w-7 rounded-full bg-cobalt"
            aria-hidden="true"
          />
          <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted">
            Ship-ready configs for Cloudflare, Next.js, Vercel, Nginx, Apache,
            and Caddy.
          </p>

          <div
            className="mt-5 overflow-hidden rounded-xl border border-white/15 bg-[#0B0F17] p-3.5 font-mono text-[12.5px] leading-relaxed text-slate-100"
            aria-hidden="true"
          >
            <p className="mb-2 text-[10px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
              next.config.ts
            </p>
            <div className="space-y-1">
              <p className="break-words">{'headers: ['}</p>
              <p className="break-words">
                {"  { key: 'Strict-Transport-Security',"}
              </p>
              <p className="break-words">
                {"    value: 'max-age=63072000' },"}
              </p>
              <p className="break-words">
                {"  { key: 'X-Frame-Options', value: 'DENY' },"}
              </p>
              <p className="break-words">{']'}</p>
            </div>
          </div>
        </article>

        {/* 03 — Safe Rollout */}
        <article className="card-3d card-3d-interactive flex min-w-0 flex-col rounded-2xl p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="metric text-xs font-semibold tracking-[0.08em] text-muted">
              03
            </span>
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-muted">
              Safe Rollout
            </span>
          </div>
          <h3 className="mt-4 text-lg font-bold">Verify before shipping</h3>
          <div
            className="mt-2.5 h-[3px] w-7 rounded-full bg-cobalt"
            aria-hidden="true"
          />
          <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted">
            Re-scan the live edge to confirm your fix landed and watch the grade
            jump.
          </p>

          <div className="mt-5 rounded-xl border border-line bg-canvas p-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-critical/35 bg-critical/10 px-2 py-2.5 text-center">
                <p className="metric text-[11px] leading-tight font-semibold text-critical sm:text-xs">
                  Before: D · 42
                </p>
              </div>
              <div className="rounded-lg border border-pass/35 bg-pass/10 px-2 py-2.5 text-center">
                <p className="metric text-[11px] leading-tight font-semibold text-pass sm:text-xs">
                  After: A+ · 100
                </p>
              </div>
            </div>
            <div className="mt-2.5 flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-pass/35 bg-pass/10 px-3 py-1 text-[11px] font-semibold text-pass">
                <span aria-hidden="true">✓</span>
                <span>Verified live at edge</span>
              </span>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
