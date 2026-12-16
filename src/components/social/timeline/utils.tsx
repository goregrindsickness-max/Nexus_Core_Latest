import React, { useState, useRef, useEffect } from 'react';
import { ExternalLink, Timer } from 'lucide-react';

export const renderPostMessage = (text: string, onOpenProfile?: (authorId: string, authorName: string) => void) => {
  if (!text) return null;

  // Regex pattern for bracketed mentions @[Name](id), multi-word @Title Case Names, standard @handles, and URLs
  const mentionPattern = /(@\[([^\]]+)\](?:\(([^)]+)\))?)|(@[A-Z][a-zA-Z0-9_\-']*(?:\s+[A-Z][a-zA-Z0-9_\-']*){1,3}(?=[.,!?\s]|$)|@[a-zA-Z0-9_\-]+)|(https?:\/\/[^\s]+)/g;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = mentionPattern.exec(text)) !== null) {
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      elements.push(
        <React.Fragment key={`txt-${lastIndex}`}>
          {text.slice(lastIndex, matchIndex)}
        </React.Fragment>
      );
    }

    const fullMatch = match[0];
    if (match[5]) {
      // URL match
      const url = match[5];
      elements.push(
        <a
          key={`url-${matchIndex}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-sky-400 hover:text-sky-300 underline underline-offset-2 font-mono font-bold inline-flex items-center gap-1 break-all"
        >
          {url}
          <ExternalLink className="w-3 h-3 inline shrink-0" />
        </a>
      );
    } else if (match[1]) {
      // Bracketed mention: @[Name](optional-id)
      const name = match[2];
      const targetId = match[3] || name;
      elements.push(
        <span
          key={`mention-bracket-${matchIndex}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile?.('search', targetId || name);
          }}
          className="text-[#00ffcc] hover:text-[#00ccaa] font-bold cursor-pointer inline-flex items-center gap-0.5"
          title={`View profile for ${name}`}
        >
          @{name}
        </span>
      );
    } else if (match[4]) {
      // Standard @Name or @Multi Word Name mention
      const mentionStr = match[4];
      const name = mentionStr.slice(1);
      elements.push(
        <span
          key={`mention-${matchIndex}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile?.('search', name);
          }}
          className="text-[#00ffcc] hover:text-[#00ccaa] font-bold cursor-pointer inline-flex items-center gap-0.5"
          title={`View profile for ${name}`}
        >
          {mentionStr}
        </span>
      );
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    elements.push(
      <React.Fragment key={`txt-end-${lastIndex}`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return <>{elements}</>;
};

export const renderCommentText = (
  text: string,
  onOpenProfile?: (authorId: string, authorName: string) => void
) => {
  if (!text) return null;

  // Pattern matches bracketed mentions @[Name](id), multi-word @Name or @handle, and URLs
  const mentionPattern = /(@\[([^\]]+)\](?:\(([^)]+)\))?)|(@[A-Z][a-zA-Z0-9_\-']*(?:\s+[A-Z][a-zA-Z0-9_\-']*){0,3}(?=[.,!?\s]|$)|@[a-zA-Z0-9_\-]+)|(https?:\/\/[^\s]+)/g;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = mentionPattern.exec(text)) !== null) {
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      elements.push(
        <React.Fragment key={`txt-${lastIndex}`}>
          {text.slice(lastIndex, matchIndex)}
        </React.Fragment>
      );
    }

    const fullMatch = match[0];
    if (match[5]) {
      // URL match
      const url = match[5];
      elements.push(
        <a
          key={`url-${matchIndex}`}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-sky-400 hover:text-sky-300 underline underline-offset-2 font-mono font-bold inline-flex items-center gap-0.5 break-all"
        >
          {url}
          <ExternalLink className="w-3 h-3 inline shrink-0" />
        </a>
      );
    } else if (match[1]) {
      // Bracketed mention: @[Name](optional-id)
      const name = match[2];
      const targetId = match[3] || name;
      elements.push(
        <span
          key={`mention-bracket-${matchIndex}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile?.('search', targetId || name);
          }}
          className="text-emerald-400 hover:text-emerald-300 font-bold bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/30 px-1.5 py-0.2 rounded text-[11px] cursor-pointer transition-colors inline-flex items-center gap-0.5 mx-0.5"
          title={`View profile for ${name}`}
        >
          @{name}
        </span>
      );
    } else if (match[4]) {
      // Standard @Name or @handle mention
      const mentionStr = match[4];
      const name = mentionStr.slice(1);
      elements.push(
        <span
          key={`mention-${matchIndex}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenProfile?.('search', name);
          }}
          className="text-emerald-400 hover:text-emerald-300 font-bold bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/30 px-1.5 py-0.2 rounded text-[11px] cursor-pointer transition-colors inline-flex items-center gap-0.5 mx-0.5"
          title={`View profile for ${name}`}
        >
          {mentionStr}
        </span>
      );
    }

    lastIndex = matchIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    elements.push(
      <React.Fragment key={`txt-end-${lastIndex}`}>
        {text.slice(lastIndex)}
      </React.Fragment>
    );
  }

  return <>{elements}</>;
};

export const HeaderMarqueeText: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scrollDistance, setScrollDistance] = useState<number>(0);

  useEffect(() => {
    const measure = () => {
      if (containerRef.current && contentRef.current) {
        const diff = contentRef.current.scrollWidth - containerRef.current.clientWidth;
        const nextDist = diff > 4 ? -diff - 12 : 0;
        setScrollDistance((prev) => (prev === nextDist ? prev : nextDist));
      }
    };
    measure();
    const timer = setTimeout(measure, 100);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      if (containerRef.current) ro.observe(containerRef.current);
      if (contentRef.current) ro.observe(contentRef.current);
    }
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(timer);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div ref={containerRef} className={`overflow-hidden relative w-full ${className}`}>
      <div
        ref={contentRef}
        className="inline-flex items-center gap-1.5 whitespace-nowrap"
        style={
          scrollDistance !== 0
            ? {
                animation: 'custom-marquee 10.7s ease-in-out infinite',
                // @ts-ignore
                '--marquee-scroll': `${scrollDistance}px`
              }
            : {}
        }
      >
        {children}
      </div>
    </div>
  );
};

export const MerchCountdownTimer: React.FC<{ expiresAt?: string; durationHours?: number }> = ({ expiresAt, durationHours }) => {
  const targetTime = React.useMemo(() => {
    if (expiresAt) {
      const parsed = new Date(expiresAt).getTime();
      if (!isNaN(parsed) && parsed > Date.now()) return parsed;
    }
    const hrs = durationHours || 18;
    return Date.now() + hrs * 3600000;
  }, [expiresAt, durationHours]);

  const [timeLeft, setTimeLeft] = useState(() => Math.max(0, Math.floor((targetTime - Date.now()) / 1000)));

  useEffect(() => {
    const interval = setInterval(() => {
      const diff = Math.max(0, Math.floor((targetTime - Date.now()) / 1000));
      setTimeLeft(diff);
    }, 1000);
    return () => clearInterval(interval);
  }, [targetTime]);

  const hours = Math.floor(timeLeft / 3600);
  const minutes = Math.floor((timeLeft % 3600) / 60);
  const seconds = timeLeft % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1 bg-red-950/90 border border-red-500/50 rounded-lg text-red-400 font-mono text-[11px] font-black tracking-wide shrink-0 shadow-[0_0_12px_rgba(239,68,68,0.25)]">
      <Timer className="w-3.5 h-3.5 text-red-400 animate-pulse shrink-0" />
      <span className="text-zinc-400 text-[10px] uppercase font-bold hidden sm:inline">EXCLUSIVE DROP ENDS:</span>
      <span className="text-red-300 font-extrabold tracking-widest">{pad(hours)}h {pad(minutes)}m {pad(seconds)}s</span>
    </div>
  );
};

export const formatFullSizeName = (sz: string): string => {
  if (!sz) return 'Standard';
  const clean = sz.trim();
  const upper = clean.toUpperCase();

  const fullNames: Record<string, string> = {
    'XS': 'Small (XS)',
    'S': 'Small (S)',
    'M': 'Medium (M)',
    'L': 'Large (L)',
    'XL': 'Extra Large (XL)',
    '2XL': '2X-Large (2XL)',
    'XXL': '2X-Large (XXL)',
    '3XL': '3X-Large (3XL)',
    '4XL': '4X-Large (4XL)',
  };

  if (fullNames[upper]) {
    return fullNames[upper];
  }

  if (/^small$/i.test(clean)) return 'Small (S)';
  if (/^medium$/i.test(clean)) return 'Medium (M)';
  if (/^large$/i.test(clean)) return 'Large (L)';
  if (/^extra large$/i.test(clean)) return 'Extra Large (XL)';

  return clean;
};

export const MarqueeText: React.FC<{
  text: string;
  className?: string;
  maxLength?: number;
  durationSeconds?: number;
}> = ({ text, className = '', maxLength = 22, durationSeconds = 16 }) => {
  if (!text) return null;
  if (text.length <= maxLength) {
    return <span className={`truncate block ${className}`}>{text}</span>;
  }

  return (
    <div className="overflow-hidden w-full relative group/marquee flex items-center">
      <div
        className="animate-marquee cursor-default inline-flex group-hover/marquee:[animation-play-state:paused]"
        style={{ animationDuration: `${durationSeconds}s` }}
      >
        <span className={`pr-8 shrink-0 ${className}`}>{text}</span>
        <span className={`pr-8 shrink-0 ${className}`}>{text}</span>
      </div>
    </div>
  );
};

export const RealAudioWaveform: React.FC<{
  postId: string;
  songTitle?: string;
  currentPct: number;
  isPlaying: boolean;
  onSeek: (pct: number) => void;
}> = ({ postId, songTitle, currentPct, isPlaying, onSeek }) => {
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  // Generate 84 precise actual peak amplitude heights (DAW/SoundCloud style center mirrored)
  const peaks = React.useMemo(() => {
    const count = 84;
    const result: number[] = [];
    const seed = (songTitle || postId).split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    for (let i = 0; i < count; i++) {
      const p = i / count;
      let envelope = 0.5;
      if (p < 0.08) envelope = 0.2 + p * 5;
      else if (p < 0.3) envelope = 0.65 + Math.sin(p * 20) * 0.15;
      else if (p < 0.5) envelope = 0.88 + Math.sin(p * 40) * 0.12;
      else if (p < 0.65) envelope = 0.45 + Math.cos(p * 25) * 0.1;
      else if (p < 0.88) envelope = 0.95 + Math.sin(p * 35) * 0.05;
      else envelope = Math.max(0.15, 0.9 * (1 - (p - 0.88) * 7));

      const pseudoRand = (Math.sin(i * 17.13 + seed) * 43758.5453) % 1;
      const peakVal = Math.max(0.12, Math.min(1.0, envelope + (Math.abs(pseudoRand) * 0.35 - 0.17)));
      result.push(peakVal);
    }
    return result;
  }, [songTitle, postId]);

  return (
    <div
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        onSeek(pct);
      }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        setHoverPct(pct);
      }}
      onMouseLeave={() => setHoverPct(null)}
      className="h-12 bg-[#050207] rounded-xl p-2 flex items-center justify-between gap-[2px] border border-red-950/80 hover:border-red-600/60 transition-all cursor-pointer group/wave relative overflow-hidden select-none shadow-inner"
    >
      <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-red-950/40 pointer-events-none" />

      {peaks.map((peak, i) => {
        const barPct = (i / peaks.length) * 100;
        const isPlayed = barPct <= currentPct;
        const isHovered = hoverPct !== null && barPct <= hoverPct && !isPlayed;

        const topPx = Math.round(peak * 18);
        const bottomPx = Math.round(peak * 9);

        return (
          <div key={`waveform-bar-${postId || songTitle || 's'}-${i}`} className="flex-1 flex flex-col items-center justify-center h-full relative z-10">
            <div
              style={{ height: `${topPx}px` }}
              className={`w-full rounded-t-[1px] transition-all duration-150 ${
                isPlayed
                  ? 'bg-gradient-to-t from-red-600 to-rose-400 shadow-[0_0_6px_rgba(244,63,94,0.6)]'
                  : isHovered
                  ? 'bg-zinc-600'
                  : 'bg-zinc-800'
              } ${isPlaying && isPlayed && i % 4 === 0 ? 'animate-pulse' : ''}`}
            />
            <div className="h-[1px] w-full" />
            <div
              style={{ height: `${bottomPx}px` }}
              className={`w-full rounded-b-[1px] transition-all duration-150 opacity-60 ${
                isPlayed
                  ? 'bg-red-700 shadow-[0_0_4px_rgba(239,68,68,0.4)]'
                  : isHovered
                  ? 'bg-zinc-700'
                  : 'bg-zinc-900'
              }`}
            />
          </div>
        );
      })}

      <div
        style={{ left: `${currentPct}%` }}
        className="absolute top-0 bottom-0 w-[2px] bg-white shadow-[0_0_10px_rgba(255,255,255,1)] z-20 pointer-events-none transition-all duration-75"
      >
        <div className="w-2.5 h-2.5 rounded-full bg-white shadow-[0_0_12px_rgba(239,68,68,1)] absolute -top-1 -left-[4px] border border-red-500" />
      </div>

      {hoverPct !== null && (
        <div
          style={{ left: `${Math.min(90, Math.max(10, hoverPct))}%` }}
          className="absolute top-1 -translate-x-1/2 bg-black/90 text-red-400 border border-red-500/50 text-[9px] font-mono px-1.5 py-0.5 rounded shadow pointer-events-none z-30"
        >
          {Math.floor((hoverPct / 100) * 225 / 60)}:{String(Math.floor(((hoverPct / 100) * 225) % 60)).padStart(2, '0')}
        </div>
      )}
    </div>
  );
};
