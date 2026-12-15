import type { RedirectHop, ScanReport } from '../../worker/types';
import {
  AlertIcon,
  CheckIcon,
  CodeIcon,
  CookieIcon,
  RouteIcon,
  ServerIcon,
  XCircleIcon,
} from './Icons';
import { RawHeadersInspector } from './RawHeadersInspector';

export interface ReportReconViewProps {
  report: ScanReport;
}

function Flag({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? 'badge badge-pass' : 'badge badge-critical'}>
      {ok ? (
        <CheckIcon className="h-3 w-3" />
      ) : (
        <XCircleIcon className="h-3 w-3" />
      )}
      {label}
    </span>
  );
}

function HopCard({ hop, index }: { hop: RedirectHop; index: number }) {
  return (
    <article className="card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mono text-[11px] text-muted">#{index + 1}</span>
        <span
          className={
            hop.status >= 300 && hop.status < 400
              ? 'badge badge-warn'
              : hop.status >= 400
                ? 'badge badge-critical'
                : 'badge badge-pass'
          }
        >
          HTTP {hop.status}
        </span>
        {hop.hasHsts ? (
          <span className="badge badge-pass">HSTS</span>
        ) : (
          <span className="badge badge-neutral">No HSTS</span>
        )}
        {hop.setsCookieOverHttp ? (
          <span className="badge badge-critical ml-auto">Cookie over HTTP</span>
        ) : null}
      </div>
      <p className="mono mt-2 text-[11px] break-all text-ink">{hop.url}</p>
      {hop.location ? (
        <p className="mono mt-1 text-[11px] break-all text-muted">
          Location: <span className="text-ink">{hop.location}</span>
        </p>
      ) : null}
    </article>
  );
}

export function ReportReconView({ report }: ReportReconViewProps) {
  const { fingerprints } = report;
  const redirectCount = Math.max(0, report.redirects.length - 1);

  return (
    <div className="space-y-6">
      <section aria-labelledby="redirect-chain">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="redirect-chain"
            className="flex items-center gap-1.5 text-sm font-semibold text-ink"
          >
            <RouteIcon className="h-4 w-4 text-muted" />
            Redirect chain
          </h2>
          <span className="badge badge-neutral">
            {redirectCount} {redirectCount === 1 ? 'redirect' : 'redirects'}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Every hop was SSRF-validated before it was followed. Hop-level leaks
          are flagged inline.
        </p>

        <div className="mt-2.5 grid gap-2.5">
          {report.redirects.map((hop, index) => (
            <HopCard key={`${hop.url}-${index}`} hop={hop} index={index} />
          ))}
        </div>
      </section>

      <section aria-labelledby="cookie-flags">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="cookie-flags"
            className="flex items-center gap-1.5 text-sm font-semibold text-ink"
          >
            <CookieIcon className="h-4 w-4 text-muted" />
            Set-Cookie flags
          </h2>
          <span className="badge badge-neutral">
            {report.cookies.length}{' '}
            {report.cookies.length === 1 ? 'cookie' : 'cookies'}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Each cookie is checked for <code className="mono">HttpOnly</code>,{' '}
          <code className="mono">Secure</code>, and{' '}
          <code className="mono">SameSite</code>.
        </p>

        {report.cookies.length === 0 ? (
          <div className="card mt-2.5 flex items-center gap-2.5 border-l-2 border-l-pass/50">
            <CheckIcon className="h-4 w-4 shrink-0 text-pass" />
            <p className="text-xs text-muted">
              No Set-Cookie headers on the final response.
            </p>
          </div>
        ) : (
          <div className="table-wrap mt-2.5">
            <table className="data-table">
              <caption className="sr-only">
                Cookie security flag breakdown
              </caption>
              <thead>
                <tr>
                  <th scope="col">Cookie</th>
                  <th scope="col">HttpOnly</th>
                  <th scope="col">Secure</th>
                  <th scope="col">SameSite</th>
                  <th scope="col">Issues</th>
                </tr>
              </thead>
              <tbody>
                {report.cookies.map((cookie, index) => (
                  <tr key={`${cookie.name}-${index}`}>
                    <td className="mono text-[11px] break-all text-ink">
                      {cookie.name}
                      {cookie.hasSecurePrefix ? (
                        <span className="badge badge-pass mt-1 block w-fit">
                          Secure prefix
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <Flag ok={cookie.httpOnly} label={cookie.httpOnly ? 'Yes' : 'No'} />
                    </td>
                    <td>
                      <Flag ok={cookie.secure} label={cookie.secure ? 'Yes' : 'No'} />
                    </td>
                    <td>
                      <span
                        className={
                          cookie.sameSite === 'missing' || cookie.sameSite === 'none'
                            ? 'badge badge-warn'
                            : 'badge badge-pass'
                        }
                      >
                        {cookie.sameSite}
                      </span>
                    </td>
                    <td className="text-[11px] text-muted">
                      {cookie.issues.length > 0
                        ? cookie.issues.join(' · ')
                        : 'None'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="fingerprints">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="fingerprints"
            className="flex items-center gap-1.5 text-sm font-semibold text-ink"
          >
            <ServerIcon className="h-4 w-4 text-muted" />
            Server, proxy &amp; CDN fingerprints
          </h2>
          <span className="badge badge-neutral">
            {fingerprints.infoLeaks.length + fingerprints.proxyClues.length}{' '}
            signals
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Info-leak headers expose stack versions. Proxy clues reveal the edge,
          CDN, or hosting provider in front of the origin.
        </p>

        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          <div className="card">
            <div className="flex items-center gap-1.5">
              <AlertIcon className="h-3.5 w-3.5 text-warn" />
              <h3 className="text-xs font-semibold text-ink">Info leaks</h3>
            </div>
            {fingerprints.infoLeaks.length === 0 ? (
              <p className="mt-2 text-xs text-muted">
                No version or framework leaks detected.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {fingerprints.infoLeaks.map((leak) => (
                  <li key={`${leak.header}-${leak.value}`} className="mono text-[11px] break-all">
                    <span className="text-muted">{leak.header}: </span>
                    <span className="text-ink">{leak.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="flex items-center gap-1.5">
              <ServerIcon className="h-3.5 w-3.5 text-muted" />
              <h3 className="text-xs font-semibold text-ink">Proxy / CDN clues</h3>
            </div>
            {fingerprints.proxyClues.length === 0 ? (
              <p className="mt-2 text-xs text-muted">
                No proxy or CDN fingerprints in the response.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {fingerprints.proxyClues.map((clue) => (
                  <li key={`${clue.header}-${clue.value}`} className="mono text-[11px] break-all">
                    <span className="text-muted">{clue.header}: </span>
                    <span className="text-ink">{clue.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {fingerprints.cacheControlHint ? (
          <div className="card mt-2.5 border-l-2 border-l-warn/60">
            <h3 className="text-xs font-semibold text-ink">
              Cache-Control hint
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {fingerprints.cacheControlHint}
            </p>
          </div>
        ) : null}

        {fingerprints.corsWarning ? (
          <div className="card mt-2.5 border-l-2 border-l-warn/60">
            <h3 className="text-xs font-semibold text-ink">CORS hint</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {fingerprints.corsWarning}
            </p>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="raw-headers" className="card">
        <div className="flex flex-wrap items-center gap-2">
          <CodeIcon className="h-4 w-4 text-muted" />
          <h2 id="raw-headers" className="text-sm font-semibold text-ink">
            Raw response headers
          </h2>
          <span className="badge badge-neutral ml-auto">
            {report.rawHeaders.length}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          The unmodified header set returned by the target. Nothing is cached or
          logged on the edge.
        </p>
        <div className="mt-3">
          <RawHeadersInspector headers={report.rawHeaders} />
        </div>
      </section>
    </div>
  );
}
