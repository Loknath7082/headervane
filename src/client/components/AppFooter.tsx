import { ShieldIcon } from './Icons';

export function AppFooter() {
  return (
    <footer className="mt-14 border-t border-line">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:justify-between">
          <div className="max-w-md">
            <div className="flex items-center gap-2">
              <ShieldIcon className="h-4 w-4 text-pass" />
              <span className="badge badge-pass">Zero-Log</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Scanned URLs, domains, headers, and client IPs are never logged in
              plaintext. Rate limiting uses a short-lived hashed key, and there is
              no scan-history wall.
            </p>
          </div>

          <div className="max-w-md sm:text-right">
            <p className="text-xs font-semibold text-ink">Responsible use</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Only scan domains you own or have written permission to test. A scan
              is a normal GET request from the Cloudflare edge — you are
              responsible for how you use the results.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[11px] text-muted">
          <span className="mono">HeaderVane v1.0.0</span>
          <span>Privacy-first security header debugging</span>
        </div>
      </div>
    </footer>
  );
}
