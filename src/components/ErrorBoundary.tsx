import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080808] text-[#F8F5ED] flex items-center justify-center p-6">
          <div className="panel-obsidian max-w-lg w-full rounded-2xl p-8 text-center">
            <AlertTriangle className="w-10 h-10 text-[#F5D47A] mx-auto mb-4" />
            <h1 className="font-display text-2xl font-semibold mb-2">Something interrupted this view</h1>
            <p className="text-sm text-[#A6A09A] mb-6 leading-relaxed break-words">
              {this.state.message.startsWith('{')
                ? 'A database permission or connection check blocked this action. Please sign in with an authorized account or refresh.'
                : this.state.message}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Platform
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
