import { useEffect, useRef, useState } from 'react';
import { BookIcon, BrandMark, CloseIcon, MenuIcon, MoonIcon, SunIcon } from './Icons';
import { HoverFillButton } from './HoverFillButton';
import type { Theme } from '../utils/theme';

export type AppView = 'scanner' | 'multi-route' | 'header-diff' | 'csp-studio' | 'ci-api';

export interface AppHeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  onOpenRubric: () => void;
  view: AppView;
  onViewChange: (view: AppView) => void;
}

interface NavTab {
  view: AppView;
  label: string;
  testId: string;
}

export const NAV_TABS: readonly NavTab[] = [
  { view: 'scanner', label: 'Scanner', testId: 'scanner-tab' },
  { view: 'multi-route', label: 'Multi-Route', testId: 'multi-route-tab' },
  { view: 'header-diff', label: 'Header Diff', testId: 'header-diff-tab' },
  { view: 'csp-studio', label: 'CSP Studio', testId: 'csp-studio-tab' },
  { view: 'ci-api', label: 'CI / API', testId: 'ci-api-tab' },
];

const MOBILE_NAV_ID = 'mobile-nav';

const TAB_BASE =
  'inline-flex items-center rounded-full px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas';

/* Clean neutral pill for the active tab — no brand colour flooded into nav. */
const TAB_ACTIVE =
  'bg-slate-900/[0.08] dark:bg-white/[0.16] ring-1 ring-slate-900/15 dark:ring-white/25 font-semibold text-ink';

const TAB_IDLE = 'text-muted hover:text-cobalt';

export function AppHeader({
  theme,
  onToggleTheme,
  onOpenRubric,
  view,
  onViewChange,
}: AppHeaderProps) {
  const nextTheme = theme === 'dark' ? 'light' : 'dark';
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Escape closes the mobile panel and returns focus to the toggle.
  useEffect(() => {
    if (!mobileOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        toggleRef.current?.focus();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target === null) return;
      if (headerRef.current && !headerRef.current.contains(target)) {
        setMobileOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [mobileOpen]);

  // A collapsed panel must never linger after the viewport grows to desktop.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const handleChange = () => {
      if (query.matches) setMobileOpen(false);
    };
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  // Any view change (header, footer, deep link) closes the mobile panel.
  useEffect(() => {
    setMobileOpen(false);
  }, [view]);

  const selectView = (next: AppView) => {
    onViewChange(next);
    setMobileOpen(false);
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur"
    >
      <div className="mx-auto flex h-[68px] w-full max-w-7xl items-center gap-3 px-4 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-4">
        {/* Left — brand mark + wordmark (no sub-label) */}
        <a
          href="/"
          className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          aria-label="HeaderVane home"
          data-testid="brand-home"
        >
          <BrandMark className="h-9 w-9" glyphClassName="h-5 w-5" />
          <span className="truncate text-[17px] font-semibold tracking-tight">
            HeaderVane
          </span>
        </a>

        {/* Center — desktop tab row */}
        <nav
          aria-label="App view"
          className="hidden items-center justify-center gap-1 lg:flex"
        >
          {NAV_TABS.map((tab) => {
            const active = view === tab.view;
            return (
              <button
                key={tab.view}
                type="button"
                data-testid={tab.testId}
                aria-pressed={active}
                aria-current={active ? 'page' : undefined}
                onClick={() => selectView(tab.view)}
                className={`${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right — theme toggle, rubric pill, mobile menu trigger */}
        <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:ml-0 lg:justify-self-end">
          <button
            type="button"
            className="btn btn-secondary btn-icon h-10 w-10"
            onClick={onToggleTheme}
            aria-label={`Switch to ${nextTheme} mode`}
            aria-pressed={theme === 'light'}
            title={`Switch to ${nextTheme} mode`}
            data-testid="theme-toggle"
          >
            {theme === 'dark' ? (
              <SunIcon className="h-4.5 w-4.5" />
            ) : (
              <MoonIcon className="h-4.5 w-4.5" />
            )}
          </button>

          <HoverFillButton
            variant="solid"
            className="hidden lg:inline-flex h-10 px-3 sm:px-4"
            onClick={onOpenRubric}
            aria-haspopup="dialog"
            aria-label="Scoring Rubric"
            title="Scoring Rubric"
            data-testid="rubric-button"
          >
            <BookIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Scoring Rubric</span>
          </HoverFillButton>

          <button
            ref={toggleRef}
            type="button"
            className="btn btn-secondary btn-icon h-10 w-10 lg:hidden"
            onClick={() => setMobileOpen((open) => !open)}
            aria-expanded={mobileOpen}
            aria-controls={MOBILE_NAV_ID}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            data-testid="nav-toggle"
          >
            {mobileOpen ? (
              <CloseIcon className="h-5 w-5" />
            ) : (
              <MenuIcon className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile — stacked full-width nav items */}
      {mobileOpen ? (
        <div
          id={MOBILE_NAV_ID}
          className="absolute inset-x-0 top-full border-b border-line bg-canvas shadow-[0_24px_48px_-24px_rgba(2,6,23,0.45)] lg:hidden"
        >
          <nav
            aria-label="Mobile app view"
            className="mx-auto w-full max-w-7xl px-4 pt-2 pb-4 sm:px-6"
          >
            <ul className="grid gap-1">
              {NAV_TABS.map((tab) => {
                const active = view === tab.view;
                return (
                  <li key={tab.view}>
                    <button
                      type="button"
                      data-testid={`mobile-${tab.testId}`}
                      aria-pressed={active}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => selectView(tab.view)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
                        active
                          ? `bg-slate-900/[0.08] dark:bg-white/[0.16] ring-1 ring-slate-900/15 dark:ring-white/25 font-semibold text-ink`
                          : 'text-muted hover:bg-subtle hover:text-cobalt'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {active ? (
                        <span className="text-[11px] font-semibold tracking-wider text-cobalt uppercase">
                          Active
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>

            <HoverFillButton
              variant="outline"
              className="mt-2 w-full"
              onClick={() => {
                setMobileOpen(false);
                onOpenRubric();
              }}
              aria-haspopup="dialog"
              data-testid="mobile-rubric-button"
            >
              <BookIcon className="h-4 w-4" />
              Scoring Rubric
            </HoverFillButton>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
