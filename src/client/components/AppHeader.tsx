import { BookIcon, BrandMark, MoonIcon, SunIcon, CodeIcon, ShieldIcon, SwapIcon, RouteIcon, ServerIcon } from './Icons';
import type { Theme } from '../utils/theme';

export type AppView = 'scanner' | 'multi-route' | 'header-diff' | 'csp-studio' | 'ci-api';

export interface AppHeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  onOpenRubric: () => void;
  view: AppView;
  onViewChange: (view: AppView) => void;
}

export function AppHeader({
  theme,
  onToggleTheme,
  onOpenRubric,
  view,
  onViewChange,
}: AppHeaderProps) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <a
          href="/"
          className="flex min-w-0 items-center gap-2.5 rounded-lg"
          aria-label="HeaderVane home"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
            <BrandMark className="h-4.5 w-4.5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold tracking-tight">
              HeaderVane
            </span>
            <span className="hidden text-[11px] leading-tight text-muted sm:block">
              Security header debugger
            </span>
          </span>
        </a>

        <nav className="flex shrink-0 items-center gap-1.5" aria-label="Primary">
          {/* View Switcher */}
          <div className="segmented" role="group" aria-label="App view">
            <button
              type="button"
              className={`segment ${view === 'scanner' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('scanner')}
              aria-pressed={view === 'scanner'}
            >
              <ShieldIcon className="h-3.5 w-3.5" />
              Header Scanner
            </button>
            <button
              type="button"
              className={`segment ${view === 'multi-route' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('multi-route')}
              aria-pressed={view === 'multi-route'}
            >
              <RouteIcon className="h-3.5 w-3.5" />
              Multi-Route
            </button>
            <button
              type="button"
              className={`segment ${view === 'header-diff' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('header-diff')}
              aria-pressed={view === 'header-diff'}
            >
              <SwapIcon className="h-3.5 w-3.5" />
              Header Diff
            </button>
            <button
              type="button"
              className={`segment ${view === 'csp-studio' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('csp-studio')}
              aria-pressed={view === 'csp-studio'}
            >
              <CodeIcon className="h-3.5 w-3.5" />
              CSP Studio
            </button>
            <button
              type="button"
              className={`segment ${view === 'ci-api' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('ci-api')}
              aria-pressed={view === 'ci-api'}
            >
              <ServerIcon className="h-3.5 w-3.5" />
              CI / API
            </button>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenRubric}
            aria-haspopup="dialog"
          >
            <BookIcon className="h-4 w-4" />
            <span className="hidden sm:inline">How scoring works</span>
            <span className="sm:hidden">Rubric</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleTheme}
            aria-label={`Switch to ${nextTheme} mode`}
            aria-pressed={theme === 'light'}
            title={`Switch to ${nextTheme} mode`}
          >
            {theme === 'dark' ? (
              <SunIcon className="h-4.5 w-4.5" />
            ) : (
              <MoonIcon className="h-4.5 w-4.5" />
            )}
          </button>
        </nav>
      </div>
    </header>
  );
}
