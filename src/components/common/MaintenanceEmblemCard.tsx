import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  EgressBreakerSnapshot,
  getEgressCircuitBreakerSnapshot,
  subscribeEgressCircuitBreaker,
} from '../../lib/egressCircuitBreaker';

// TODO: toggle off post-egress reset
export const FORCE_MAINTENANCE_BANNER = false;

export const MAINTENANCE_CARD_COPY = {
  badge: 'SYSTEM MAINTENANCE',
  title: 'Backend Maintenance in Progress',
  body: "Nexus Core is currently undergoing scheduled backend maintenance. Some features and sign-ins are temporarily unavailable. We'll be back online as soon as possible—thanks for your patience.",
} as const;

export interface ShouldShowMaintenanceCardParams {
  forceBanner?: boolean;
  breakerSnapshot?: EgressBreakerSnapshot;
  isOnline?: boolean;
  logoFailed?: boolean;
}

export function shouldShowMaintenanceCard(params: ShouldShowMaintenanceCardParams): boolean {
  const forceBanner = params.forceBanner ?? FORCE_MAINTENANCE_BANNER;
  if (forceBanner) return true;

  const snap = params.breakerSnapshot ?? getEgressCircuitBreakerSnapshot();
  const isOnline =
    params.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  if (snap?.isTripped || snap?.trippedReason === 'quota') {
    return true;
  }

  if (params.logoFailed && (!isOnline || Boolean(snap?.isTripped))) {
    return true;
  }

  return false;
}

export function useMaintenanceCardState(
  logoFailed: boolean,
  forceBanner: boolean = FORCE_MAINTENANCE_BANNER
): { showMaintenance: boolean; breakerSnapshot: EgressBreakerSnapshot } {
  const [breakerSnapshot, setBreakerSnapshot] = useState<EgressBreakerSnapshot>(() =>
    getEgressCircuitBreakerSnapshot()
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const syncBreaker = (next?: EgressBreakerSnapshot) => {
      setBreakerSnapshot(next || getEgressCircuitBreakerSnapshot());
    };
    const unsubscribe = subscribeEgressCircuitBreaker(syncBreaker);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, []);

  const showMaintenance = shouldShowMaintenanceCard({
    forceBanner,
    breakerSnapshot,
    isOnline,
    logoFailed,
  });

  return { showMaintenance, breakerSnapshot };
}

export const NexusBracketsSvgFallback: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg
    viewBox="0 0 200 200"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Nexus Core Emblem"
    role="img"
  >
    <path
      d="M52 28H28V172H52"
      stroke="#39ff14"
      strokeWidth="8"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
    <path
      d="M148 28H172V172H148"
      stroke="#39ff14"
      strokeWidth="8"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
    <path
      d="M72 138V62L128 138V62"
      stroke="#00ffcc"
      strokeWidth="10"
      strokeLinecap="square"
      strokeLinejoin="miter"
    />
    <circle cx="28" cy="100" r="5" fill="#39ff14" />
    <circle cx="172" cy="100" r="5" fill="#39ff14" />
  </svg>
);

export interface MaintenanceEmblemCardProps {
  variant?: 'splash' | 'landing';
  breakerSnapshot?: EgressBreakerSnapshot;
}

export const MaintenanceEmblemCard: React.FC<MaintenanceEmblemCardProps> = ({
  variant = 'splash',
  breakerSnapshot,
}) => {
  const isQuota = breakerSnapshot?.trippedReason === 'quota';
  const heightClass =
    variant === 'landing'
      ? 'h-[230px] sm:h-[270px] max-w-[380px] sm:max-w-[420px] px-5 py-5'
      : 'h-[164px] sm:h-[200px] max-w-[340px] sm:max-w-[380px] px-4 py-3.5';

  const borderClass = isQuota
    ? 'border-amber-500/45 shadow-[0_18px_45px_-20px_rgba(245,158,11,0.35),0_0_24px_rgba(57,255,20,0.08)]'
    : 'border-[#39ff14]/40 shadow-[0_18px_45px_-20px_rgba(57,255,20,0.28)]';

  const badgeClass = isQuota
    ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
    : 'bg-[#39ff14]/10 border-[#39ff14]/35 text-[#39ff14]';

  const iconClass = isQuota ? 'text-amber-400' : 'text-[#39ff14]';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="maintenance-emblem-card"
      className={`relative z-10 w-full ${heightClass} overflow-hidden rounded-2xl bg-[#090c12]/95 border ${borderClass} backdrop-blur-xl flex flex-col items-center justify-center text-center gap-2 sm:gap-2.5`}
    >
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold tracking-widest uppercase ${badgeClass}`}
      >
        <ShieldAlert className={`w-3 h-3 shrink-0 ${iconClass}`} />
        <span>{MAINTENANCE_CARD_COPY.badge}</span>
      </div>

      <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-white leading-snug">
        {MAINTENANCE_CARD_COPY.title}
      </h2>

      <p className="text-[11px] sm:text-xs text-zinc-300/90 leading-relaxed max-w-[320px]">
        {MAINTENANCE_CARD_COPY.body}
      </p>
    </div>
  );
};
