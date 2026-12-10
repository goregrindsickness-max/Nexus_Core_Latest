import React, { useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

export interface CloudSyncBadgeProps {
  accent?: 'yellow' | 'emerald' | 'fuchsia' | 'orange';
  isOffline?: boolean;
  onToggleOfflineSim?: () => void;
  className?: string;
}

const ACCENT_STYLES: Record<NonNullable<CloudSyncBadgeProps['accent']>, {
  container: string;
  dot: string;
  icon: string;
}> = {
  yellow: {
    container: 'border-yellow-500/25 bg-yellow-950/20 text-yellow-400 hover:bg-yellow-950/35 shadow-[0_0_12px_rgba(234,179,8,0.15)]',
    dot: 'bg-yellow-400 shadow-[0_0_8px_#facc15]',
    icon: 'text-yellow-400',
  },
  emerald: {
    container: 'border-emerald-900 bg-[#0a3a2e]/40 text-emerald-400 hover:bg-[#0a3a2e]/60 shadow-[0_0_12px_rgba(16,185,129,0.15)]',
    dot: 'bg-emerald-400 shadow-[0_0_8px_#34d399]',
    icon: 'text-emerald-400',
  },
  fuchsia: {
    container: 'border-fuchsia-500/25 bg-fuchsia-950/20 text-fuchsia-400 hover:bg-fuchsia-950/35 shadow-[0_0_12px_rgba(217,70,239,0.15)]',
    dot: 'bg-fuchsia-500 shadow-[0_0_8px_#d946ef]',
    icon: 'text-fuchsia-400',
  },
  orange: {
    container: 'border-orange-500/25 bg-orange-950/20 text-orange-400 hover:bg-orange-950/35 shadow-[0_0_12px_rgba(249,115,22,0.15)]',
    dot: 'bg-orange-500 shadow-[0_0_8px_#f97316]',
    icon: 'text-orange-400',
  },
};

export const CloudSyncBadge: React.FC<CloudSyncBadgeProps> = ({
  accent = 'yellow',
  isOffline = false,
  onToggleOfflineSim,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!expanded) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [expanded]);

  const theme = isOffline
    ? {
        container: 'border-amber-900 bg-amber-950/40 text-amber-400 hover:bg-amber-950/60 shadow-[0_0_12px_rgba(245,158,11,0.2)]',
        dot: 'bg-amber-400 shadow-[0_0_8px_#fbbf24]',
        icon: 'text-amber-400 animate-pulse',
      }
    : ACCENT_STYLES[accent];

  const statusText = isOffline ? 'SIMULATE OFFLINE' : 'LIVE CLOUD SYNC';

  return (
    <div ref={wrapperRef} className={`inline-flex items-center shrink-0 ${className}`}>
      <div
        className={`inline-flex items-center rounded-xl border transition-all duration-200 select-none font-mono ${theme.container}`}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${statusText}` : `Expand ${statusText}`}
          title={statusText}
          className="relative flex items-center justify-center w-7 h-7 cursor-pointer shrink-0 focus:outline-none"
        >
          {isOffline ? (
            <CloudOff className={`w-3.5 h-3.5 ${theme.icon}`} />
          ) : (
            <Cloud className={`w-3.5 h-3.5 ${theme.icon}`} />
          )}
          <span
            className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full animate-pulse ${theme.dot}`}
          />
        </button>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 'auto', opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="overflow-hidden flex items-center"
            >
              {onToggleOfflineSim ? (
                <button
                  type="button"
                  onClick={() => onToggleOfflineSim()}
                  title="Click to toggle offline mode simulation"
                  className="pr-2.5 pl-0.5 py-1 text-[8px] sm:text-[8.5px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer hover:underline focus:outline-none"
                >
                  {statusText}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="pr-2.5 pl-0.5 py-1 text-[8px] sm:text-[8.5px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer focus:outline-none"
                >
                  {statusText}
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default CloudSyncBadge;
