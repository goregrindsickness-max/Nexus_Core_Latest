import React, { ErrorInfo } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  canAttemptChunkReload,
  isChunkLoadError,
  recoverFromChunkLoadError,
} from '../utils/lazyWithRetry';

export class ErrorBoundary extends React.Component<any, any> {
  constructor(props: any) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      isRecoveringChunk: false,
    };
  }

  public static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      error,
      isRecoveringChunk: isChunkLoadError(error) && canAttemptChunkReload(),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    if (isChunkLoadError(error)) {
      recoverFromChunkLoadError(error)
        .then((reloaded) => {
          if (!reloaded) {
            this.setState({ isRecoveringChunk: false });
          }
        })
        .catch(() => {
          this.setState({ isRecoveringChunk: false });
        });
    }
  }

  public render() {
    if (this.state.hasError) {
      if (this.state.isRecoveringChunk) {
        return (
          <div className="bg-[#090a0f] border border-cyan-500/35 rounded-xl p-4 flex flex-col items-center justify-center h-full min-h-[120px] text-center shrink-0">
            <div className="w-5 h-5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin mb-2" />
            <div className="text-[10px] font-mono font-bold text-cyan-300 uppercase tracking-widest leading-tight">
              REFRESHING LATEST BUILD…
            </div>
          </div>
        );
      }
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div className="bg-[#000000] border border-red-500/40 rounded-xl p-4 flex flex-col items-center justify-center h-full min-h-[120px] text-center shrink-0">
          <AlertTriangle className="w-5 h-5 text-red-500 mb-2 shrink-0" />
          <div className="text-[10px] font-mono font-black text-red-400 uppercase tracking-widest leading-tight">RENDER ERROR</div>
          <div className="text-[9px] font-mono text-zinc-400 mt-1 truncate max-w-[200px]">{this.state.error?.message || 'Unknown render exception'}</div>
        </div>
      );
    }

    return this.props.children;
  }
}
