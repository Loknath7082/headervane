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
      <div className="mx-auto w-full max-w-6xl px-4 py-3 sm:px-6">
        {/* Row 1: Brand + Rubric + Theme Toggle */}
        <div className="flex items-center justify-between gap-3 mb-3 sm:mb-0 sm:flex-row">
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

          <div className="flex shrink-0 items-center gap-1.5" aria-label="Primary actions">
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
          </div>
        </div>

        {/* Row 2: Horizontally scrollable pill nav (mobile) / inline (desktop) */}
        <nav
          className="flex overflow-x-auto gap-1.5 pb-2 -mx-4 px-4 sm:overflow-visible sm:pb-0 sm:mx-0 sm:px-0"
          aria-label="App view"
          role="navigation"
        >
          <div
            className="segmented flex whitespace-nowrap"
            role="group"
            aria-label="App view"
          >
            <button
              type="button"
              className={`segment ${view === 'scanner' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('scanner')}
              aria-pressed={view === 'scanner'}
              data-testid="scanner-tab"
            >
              <ShieldIcon className="h-3.5 w-3.5" />
              Header Scanner
            </button>
            <button
              type="button"
              className={`segment ${view === 'multi-route' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('multi-route')}
              aria-pressed={view === 'multi-route'}
              data-testid="multi-route-tab"
            >
              <RouteIcon className="h-3.5 w-3.5" />
              Multi-Route
            </button>
            <button
              type="button"
              className={`segment ${view === 'header-diff' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('header-diff')}
              aria-pressed={view === 'header-diff'}
              data-testid="header-diff-tab"
            >
              <SwapIcon className="h-3.5 w-3.5" />
              Header Diff
            </button>
            <button
              type="button"
              className={`segment ${view === 'csp-studio' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('csp-studio')}
              aria-pressed={view === 'csp-studio'}
              data-testid="csp-studio-tab"
            >
              <CodeIcon className="h-3.5 w-3.5" />
              CSP Studio
            </button>
            <button
              type="button"
              className={`segment ${view === 'ci-api' ? '[aria-pressed="true"]' : ''}`}
              onClick={() => onViewChange('ci-api')}
              aria-pressed={view === 'ci-api'}
              data-testid="ci-api-tab"
            >
              <ServerIcon className="h-3.5 w-3.5" />
              CI / API
            </button>
          </div>
        </nav>
      </div>
    </header>
  );
}
