import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let message = 'Something went wrong. Please reload the page.';
    if (error.message.includes('Quota exceeded')) {
      message = 'Google Cloud daily free quota was reached. Your local ledger is safe and quota resets tomorrow.';
    } else if (error.message.includes('Missing or insufficient permissions')) {
      message = 'You do not have permission to access this cloud backup.';
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App error boundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-neutral-50 dark:bg-[#0f0f10] text-[#121212] dark:text-white">
          <div className="max-w-md w-full rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 space-y-4">
            <h1 className="text-lg font-bold">AutoLedger India encountered an error</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold cursor-pointer"
            >
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
