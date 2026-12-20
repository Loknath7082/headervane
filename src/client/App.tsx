import { useCallback, useEffect, useRef, useState } from 'react';
import { Footer } from './components/Footer';
import { AppHeader, type AppView } from './components/AppHeader';
import { ModeToggle, type ReportMode } from './components/ModeToggle';
import { ReportDevView } from './components/ReportDevView';
import { ReportReconView } from './components/ReportReconView';
import { ReportActions } from './components/ReportActions';
import { RubricModal } from './components/RubricModal';
import { ScanHero } from './components/ScanHero';
import { ScoreSummary } from './components/ScoreSummary';
import { WafBanner } from './components/WafBanner';
import { CspStudio } from './components/CspStudio';
import { HeaderDiff } from './components/HeaderDiff';
import { MultiRouteScanner } from './components/MultiRouteScanner';
import { CiApiWorkbench } from './components/CiApiWorkbench';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WhatYouGet } from './components/WhatYouGet';
import { useScan } from './hooks/useScan';
import { useTheme } from './hooks/useTheme';
import { invalidUrlError, type ScanUiError } from './utils/errors';
import { parseUserUrl } from './utils/url';

/** Shareable deep link: `/?url=example.com` prefills and scans once on load. */
const DEEP_LINK_PARAM = 'url';
/** Tab sync query param: `/?tab=multi-route|header-diff|csp-studio|ci-api` (scanner is default, omits ?tab=) */
const TAB_PARAM = 'tab';

const VALID_TABS: AppView[] = ['multi-route', 'header-diff', 'csp-studio', 'ci-api'];

function readDeepLinkTarget(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(DEEP_LINK_PARAM);
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function readInitialTab(): AppView {
  if (typeof window === 'undefined') return 'scanner';
  const tab = new URLSearchParams(window.location.search).get(TAB_PARAM);
  if (tab && VALID_TABS.includes(tab as AppView)) {
    return tab as AppView;
  }
  return 'scanner';
}

function setTabInUrl(tab: AppView) {
  if (typeof window === 'undefined') return;
  const next = new URL(window.location.href);
  if (tab === 'scanner') {
    next.searchParams.delete(TAB_PARAM);
  } else {
    next.searchParams.set(TAB_PARAM, tab);
  }
  window.history.replaceState({ tab }, '', next);
}

function App() {
  const { theme, toggleTheme } = useTheme();
  const { report, error: scanError, isLoading, scan, clearError } = useScan();

  const [input, setInput] = useState('');
  const [localError, setLocalError] = useState<ScanUiError | null>(null);
  const [mode, setMode] = useState<ReportMode>('dev');
  const [rubricOpen, setRubricOpen] = useState(false);
  const [view, setView] = useState<AppView>(() => readInitialTab());

  const bootstrappedRef = useRef(false);
  const isPopstateRef = useRef(false);

  // Client-side validation outranks a stale server error from a previous scan.
  const error = localError ?? scanError;
  const isHold = report !== null && report.grade === 'HOLD';

  const runScan = useCallback(
    (rawInput: string) => {
      const parsed = parseUserUrl(rawInput);
      if (parsed === null) {
        setLocalError(invalidUrlError());
        return;
      }

      const target = parsed.href;
      setInput(target);
      setLocalError(null);
      clearError();
      void scan(target);
    },
    [clearError, scan]
  );

  // Handle navigation from MultiRouteScanner to Scanner
  useEffect(() => {
    const handleNavigate = (event: CustomEvent<string>) => {
      const target = event.detail;
      setView('scanner');
      runScan(target);
    };
    window.addEventListener('multi-route:navigate-to-scanner', handleNavigate as EventListener);
    return () => window.removeEventListener('multi-route:navigate-to-scanner', handleNavigate as EventListener);
  }, [runScan]);

  // Bootstrap: handle deep link ?url=... and initial tab from ?tab=...
  useEffect(() => {
    // Guarded by a ref so React StrictMode's double-invoked effect cannot fire
    // two scans (and burn a rate-limit slot) for a single page load.
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    const deepLink = readDeepLinkTarget();
    if (deepLink !== null) {
      // Deep links ALWAYS open Header Scanner (even if ?tab= was set)
      setView('scanner');
      setTabInUrl('scanner');
      runScan(deepLink);
      return;
    }

    // No deep link — restore tab from ?tab= (or default to scanner)
    const initialTab = readInitialTab();
    if (initialTab !== 'scanner') {
      setView(initialTab);
    }
  }, [runScan]);

  // Sync view -> URL (pushState for user clicks, replaceState for popstate)
  useEffect(() => {
    if (isPopstateRef.current) {
      isPopstateRef.current = false;
      return;
    }
    setTabInUrl(view);
  }, [view]);

  // Listen for browser Back/Forward (popstate)
  useEffect(() => {
    const handlePopstate = (event: PopStateEvent) => {
      if (event.state?.tab && VALID_TABS.includes(event.state.tab)) {
        isPopstateRef.current = true;
        setView(event.state.tab);
      }
    };
    window.addEventListener('popstate', handlePopstate);
    return () => window.removeEventListener('popstate', handlePopstate);
  }, []);

  // Update deep link URL when report changes (scanner tab only)
  useEffect(() => {
    if (report === null || typeof window === 'undefined') return;
    // Only update deep-link URL when on scanner tab to avoid fighting with tab sync
    if (view !== 'scanner') return;
    const next = new URL(window.location.href);
    next.searchParams.set(DEEP_LINK_PARAM, report.scannedUrl);
    window.history.replaceState(null, '', next);
  }, [report, view]);

  const handleChange = useCallback((value: string) => {
    setInput(value);
    setLocalError(null);
  }, []);

  const handleSubmit = useCallback(() => {
    runScan(input);
  }, [input, runScan]);

  const handleRescan = useCallback(() => {
    runScan(input.trim().length > 0 ? input : (report?.scannedUrl ?? ''));
  }, [input, report, runScan]);

  const openRubric = useCallback(() => setRubricOpen(true), []);
  const closeRubric = useCallback(() => setRubricOpen(false), []);

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        Skip to scan results
      </a>

      <AppHeader
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenRubric={openRubric}
        view={view}
        onViewChange={setView}
      />

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 scroll-mt-20 px-4 sm:px-6"
      >
        {view === 'scanner' ? (
          <ErrorBoundary>
            <> 
              <ScanHero
                value={input}
                onChange={handleChange}
                onSubmit={handleSubmit}
                onRescan={handleRescan}
                onSelectSample={runScan}
                isLoading={isLoading}
                hasReport={report !== null}
                error={error}
              />

              {report === null ? (
                <WhatYouGet />
              ) : isHold ? (
                <div className="mt-6">
                  <WafBanner waf={report.waf} />
                </div>
              ) : (
                <div className="mt-6 space-y-5 pb-4">
                  <ScoreSummary report={report} />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="eyebrow">Scan report</h2>
                    <ModeToggle mode={mode} onChange={setMode} />
                  </div>

                  <ReportActions report={report} />

                  {mode === 'dev' ? (
                    <ReportDevView report={report} />
                  ) : (
                    <ReportReconView report={report} />
                  )}
                </div>
              )}
            </>
          </ErrorBoundary>
        ) : view === 'multi-route' ? (
          <ErrorBoundary>
            <MultiRouteScanner />
          </ErrorBoundary>
        ) : view === 'header-diff' ? (
          <ErrorBoundary>
            <HeaderDiff />
          </ErrorBoundary>
        ) : view === 'csp-studio' ? (
          <ErrorBoundary>
            <CspStudio />
          </ErrorBoundary>
        ) : (
          <ErrorBoundary>
            <CiApiWorkbench />
          </ErrorBoundary>
        )}
      </main>

      <Footer view={view} onViewChange={setView} onOpenRubric={openRubric} />

      <RubricModal open={rubricOpen} onClose={closeRubric} />
    </div>
  );
}

export default App;
