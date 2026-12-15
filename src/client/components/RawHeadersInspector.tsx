import { useEffect, useMemo, useState } from 'react';
import { CheckIcon, CopyIcon, SearchIcon } from './Icons';

export interface RawHeadersInspectorProps {
  headers: Array<[string, string]>;
}

export function RawHeadersInspector({ headers }: RawHeadersInspectorProps) {
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return headers;
    return headers.filter(
      ([name, value]) =>
        name.toLowerCase().includes(needle) ||
        value.toLowerCase().includes(needle)
    );
  }, [headers, query]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    const text = filtered.map(([name, value]) => `${name}: ${value}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted" />
          <label htmlFor="header-search" className="sr-only">
            Filter response headers
          </label>
          <input
            id="header-search"
            type="search"
            className="input input-search py-2 text-sm"
            placeholder="Filter headers…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="mono text-[11px] text-muted">
            {filtered.length} / {headers.length}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              void handleCopy();
            }}
            disabled={filtered.length === 0}
          >
            {copied ? (
              <CheckIcon className="h-3.5 w-3.5 text-pass" />
            ) : (
              <CopyIcon className="h-3.5 w-3.5" />
            )}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copied ? 'Headers copied to clipboard' : ''}
          </span>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="mt-3 rounded-md border border-line bg-canvas p-3 text-xs text-muted">
          No headers match “{query}”.
        </p>
      ) : (
        <ul className="mt-3 max-h-80 overflow-y-auto rounded-md border border-line bg-canvas">
          {filtered.map(([name, value], index) => (
            <li
              key={`${name}-${index}`}
              className="grid gap-0.5 border-b border-line px-2.5 py-1.5 last:border-b-0 sm:grid-cols-[13rem_1fr] sm:gap-2"
            >
              <span className="mono text-[11px] break-all text-muted">
                {name}
              </span>
              <span className="mono text-[11px] break-all text-ink">
                {value}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
