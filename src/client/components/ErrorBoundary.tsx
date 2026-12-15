import { Component, ReactNode } from 'react';
import { AlertIcon } from './Icons';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Log error code only (zero-log privacy)
    console.error('[ErrorBoundary]', error.name, error.message);
    if (import.meta.env.DEV) {
      console.error(errorInfo.componentStack);
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="card card-elevated border-critical/30 p-6 text-center" role="alert">
          <AlertIcon className="h-10 w-10 text-critical mx-auto mb-3 shrink-0" />
          <h3 className="text-lg font-semibold mb-2">Something went wrong</h3>
          <p className="text-sm text-muted mb-4 max-w-md mx-auto">
            This view encountered an error and couldn't render. Your other tabs are unaffected.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              className="btn btn-primary"
              onClick={this.handleRetry}
            >
              <RefreshIcon className="h-3.5 w-3.5" />
              Try Again
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </button>
          </div>
          {import.meta.env.DEV && this.state.error && (
            <details className="mt-4 text-left">
              <summary className="text-xs text-muted cursor-pointer">Error details (dev only)</summary>
              <pre className="mt-2 mono text-[10px] text-critical/80 whitespace-pre-wrap break-all">
                {this.state.error.name}: {this.state.error.message}
              </pre>
            </details>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

// Lazy import icons to avoid circular deps
const RefreshIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </svg>
);