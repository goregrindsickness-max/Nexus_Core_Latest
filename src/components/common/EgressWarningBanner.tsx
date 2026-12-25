import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  dismissEgressCircuitBreakerBanner,
  getEgressCircuitBreakerSnapshot,
  subscribeEgressCircuitBreaker,
  type EgressBreakerSnapshot,
} from '../../lib/egressCircuitBreaker';
import { isClientAdmin } from '../../utils/apiConfig';

export interface EgressWarningBannerProps {
  userProfile?: any;
}

export const EgressWarningBanner: React.FC<EgressWarningBannerProps> = ({ userProfile }) => {
  const isAdminViewer = isClientAdmin(userProfile);
  const [snapshot, setSnapshot] = useState<EgressBreakerSnapshot>(() =>
    getEgressCircuitBreakerSnapshot()
  );

  useEffect(() => {
    if (!isAdminViewer) return;

    const sync = (next?: EgressBreakerSnapshot) => {
      setSnapshot(next || getEgressCircuitBreakerSnapshot());
    };

    const unsubscribe = subscribeEgressCircuitBreaker(sync);
    const onWindowEvent = (e: Event) => {
      const detail = (e as CustomEvent<EgressBreakerSnapshot>)?.detail;
      sync(detail);
    };
    window.addEventListener('nexus_egress_breaker_changed', onWindowEvent);

    return () => {
      unsubscribe();
      window.removeEventListener('nexus_egress_breaker_changed', onWindowEvent);
    };
  }, [isAdminViewer]);

  // Tick remaining cooldown every second while banner is visible
  useEffect(() => {
    if (!isAdminViewer || !snapshot.showBanner || !snapshot.isTripped) return;
    const timer = setInterval(() => {
      setSnapshot(getEgressCircuitBreakerSnapshot());
    }, 1000);
    return () => clearInterval(timer);
  }, [isAdminViewer, snapshot.showBanner, snapshot.isTripped]);

  if (!isAdminViewer || !snapshot.showBanner || !snapshot.isTripped) {
    return null;
  }

  const remainingSec = Math.max(1, Math.ceil(snapshot.cooldownRemainingMs / 1000));
  const detailText =
    snapshot.trippedReason === 'quota'
      ? `Supabase quota restricted · retry in ${remainingSec}s`
      : snapshot.trippedReason === 'bytes'
      ? `${(snapshot.bytesInWindow / (1024 * 1024)).toFixed(1)} MB/60s · ${remainingSec}s cooldown`
      : `${snapshot.requestsInWindow} req/60s · ${remainingSec}s cooldown`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[9998] w-[calc(100%-2rem)] max-w-md pointer-events-none"
    >
      <div className="pointer-events-auto flex items-center justify-between gap-2.5 rounded-lg border border-amber-500/40 bg-zinc-950/95 px-3 py-2 text-amber-200 shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0 leading-tight">
            <p className="text-[11px] font-mono font-semibold tracking-wide text-amber-100 truncate">
              {snapshot.bannerMessage}
            </p>
            <p className="text-[10px] font-mono text-amber-300/80">
              {detailText}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => dismissEgressCircuitBreakerBanner()}
          aria-label="Dismiss API traffic warning"
          className="rounded p-1 text-amber-300/80 hover:bg-amber-500/20 hover:text-amber-100 transition-colors shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
