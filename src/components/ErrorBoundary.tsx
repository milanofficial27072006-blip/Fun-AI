import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(display);
      if (parsed && typeof parsed.error === 'string') {
        display = parsed.error;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: display };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('FUN AI ErrorBoundary caught:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FFFFFF] p-6 text-[#000000] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]">
          <div className="w-full max-w-md rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] p-6 text-center dark:border-[#262626] dark:bg-[#141414]">
            <div className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-md border border-[#E5E5E5] bg-[#FFFFFF] text-[#000000] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#F5F5F5]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-base font-semibold">Something went wrong in FUN AI</h1>
            <p className="mt-2 text-sm text-[#404040] dark:text-[#A3A3A3]">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#171717] px-4 py-2 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5]"
            >
              <RotateCcw className="h-4 w-4" />
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
