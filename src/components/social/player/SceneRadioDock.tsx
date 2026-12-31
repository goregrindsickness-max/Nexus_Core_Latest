import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Play,
  Pause,
  SkipForward,
  ChevronUp,
  Disc,
  Volume2,
  VolumeX,
  Heart,
  X,
} from 'lucide-react';
import {
  formatRadioTime,
  type RadioTrack,
  type RoleAccentTheme,
} from './useSceneRadioPlayer';
import {
  clampPillPosition,
  getMountedBottomNavClearancePx,
  isDragMovementExceeded,
  isPillOverDismissZone,
  readSavedPillPosition,
  writeSavedPillPosition,
  type PillPosition,
} from './sceneRadioHelpers';
import type { RadioPlayerMode } from './nexusRadioTypes';

export interface SceneRadioDockProps {
  isAutoTucked: boolean;
  isSocialPortal: boolean;
  traysHiddenOnMobile: boolean;
  isPlaying: boolean;
  stationName: string;
  currentTrack: RadioTrack | null;
  hasTracks: boolean;
  currentTime: number;
  duration: number;
  radioVolume: number;
  theme: RoleAccentTheme;
  userId?: string | null;
  isLiked?: boolean;
  activeMode?: RadioPlayerMode;
  hiddenForClips?: boolean;
  onToggleLike?: () => void;
  onTogglePlayPause: () => void;
  onNextSong: () => void;
  onExpandSheet: () => void;
  onRestoreFromPill: () => void;
  onDismiss?: () => void;
  hasBottomNavOverride?: boolean;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleMute: () => void;
}

function getPillSafeViewport(options: { bottomNavClearancePx?: number; allowDismissEdge?: boolean } = {}) {
  const width = typeof window !== 'undefined' ? window.innerWidth : 390;
  const height = typeof window !== 'undefined' ? window.innerHeight : 844;
  const bottomNavPx = Math.max(0, options.bottomNavClearancePx ?? 0);
  // While actively dragging, relax safeBottom right down to the safe edge so the user can drop onto the Dismiss zone.
  const safeBottom = options.allowDismissEdge
    ? 8
    : bottomNavPx > 0
      ? bottomNavPx + 8
      : 10;
  return {
    width,
    height,
    safeTop: 12,
    safeBottom,
    safeLeft: 8,
    safeRight: 8,
  };
}

export const SceneRadioDock: React.FC<SceneRadioDockProps> = ({
  isAutoTucked,
  isSocialPortal,
  traysHiddenOnMobile,
  isPlaying,
  stationName,
  currentTrack,
  hasTracks,
  currentTime,
  duration,
  radioVolume,
  theme,
  userId,
  isLiked = false,
  activeMode = 'video_vault',
  hiddenForClips = false,
  onToggleLike,
  onTogglePlayPause,
  onNextSong,
  onExpandSheet,
  onRestoreFromPill,
  onDismiss,
  hasBottomNavOverride,
  onVolumeChange,
  onToggleMute,
}) => {
  const isNexusAudioMode = activeMode === 'nexus_radio';
  const rawThumb = currentTrack?.thumbnailUrl || '';
  const thumbMatchesTrack =
    !rawThumb ||
    !currentTrack?.videoId ||
    (!rawThumb.includes('ytimg.com/vi/') && !rawThumb.includes('img.youtube.com/vi/')) ||
    rawThumb.includes(`/vi/${currentTrack.videoId}/`);
  const thumb = isNexusAudioMode
    ? rawThumb || null
    : currentTrack?.videoId
    ? (rawThumb && thumbMatchesTrack
        ? rawThumb
        : `https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg`)
    : null;
  const [thumbFailed, setThumbFailed] = useState(false);

  const pillRef = useRef<HTMLDivElement | null>(null);
  const [pillPos, setPillPos] = useState<PillPosition | null>(() => readSavedPillPosition(userId));
  const [isDragging, setIsDragging] = useState(false);
  const [isOverDismissZone, setIsOverDismissZone] = useState(false);
  const [bottomNavClearancePx, setBottomNavClearancePx] = useState<number>(() =>
    hasBottomNavOverride !== undefined
      ? hasBottomNavOverride
        ? 84
        : 0
      : getMountedBottomNavClearancePx()
  );
  const hasMountedBottomNav =
    hasBottomNavOverride !== undefined ? hasBottomNavOverride : bottomNavClearancePx > 0;

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    hasDragged: boolean;
    suppressClick: boolean;
    overDismiss: boolean;
  } | null>(null);

  // Measure whether the Band bottom navigation dock is actually mounted so non-feed workspaces sit flush at bottom-0
  const measureBottomNav = useCallback(() => {
    if (hasBottomNavOverride !== undefined) {
      setBottomNavClearancePx(hasBottomNavOverride ? 84 : 0);
      return;
    }
    setBottomNavClearancePx(getMountedBottomNavClearancePx());
  }, [hasBottomNavOverride]);

  useEffect(() => {
    measureBottomNav();
    if (typeof window === 'undefined' || hasBottomNavOverride !== undefined) return;
    const rafId = window.requestAnimationFrame(measureBottomNav);
    const timerId = window.setTimeout(measureBottomNav, 120);
    window.addEventListener('resize', measureBottomNav);
    window.addEventListener('orientationchange', measureBottomNav);
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver(() => {
        measureBottomNav();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', measureBottomNav);
      window.removeEventListener('orientationchange', measureBottomNav);
      observer?.disconnect();
    };
  }, [isSocialPortal, isAutoTucked, measureBottomNav, hasBottomNavOverride]);

  // Re-read saved pill position when account scope changes
  useEffect(() => {
    setPillPos(readSavedPillPosition(userId));
  }, [userId]);

  const clampCurrentPill = useCallback(
    (persist: boolean) => {
      setPillPos((prev) => {
        if (!prev) return prev;
        const rect = pillRef.current?.getBoundingClientRect();
        const size = {
          width: rect && rect.width > 0 ? rect.width : 240,
          height: rect && rect.height > 0 ? rect.height : 48,
        };
        const clamped = clampPillPosition(
          prev,
          size,
          getPillSafeViewport({ bottomNavClearancePx })
        );
        if (persist && (clamped.x !== prev.x || clamped.y !== prev.y)) {
          writeSavedPillPosition(clamped, userId);
        }
        return clamped;
      });
    },
    [bottomNavClearancePx, userId]
  );

  // Clamp saved/current pill position inside viewport on mount, nav change, resize & orientationchange
  useEffect(() => {
    if (!isAutoTucked) return;
    clampCurrentPill(false);

    const handleResize = () => clampCurrentPill(true);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [isAutoTucked, clampCurrentPill]);

  const getDismissZoneCenterBottomOffsetPx = () =>
    hasMountedBottomNav && bottomNavClearancePx > 0 ? bottomNavClearancePx + 36 : 48;

  const handlePillPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = pillRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width || 240,
      height: rect.height || 48,
      hasDragged: false,
      suppressClick: false,
      overDismiss: false,
    };
  };

  const handlePillPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    if (!state.hasDragged) {
      if (!isDragMovementExceeded(state.startX, state.startY, e.clientX, e.clientY)) {
        return;
      }
      state.hasDragged = true;
      state.suppressClick = true;
      setIsDragging(true);
      try {
        pillRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic/unsupported environments
      }
    }

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    const viewport = getPillSafeViewport({
      bottomNavClearancePx,
      allowDismissEdge: Boolean(onDismiss),
    });
    const nextPos = clampPillPosition(
      { x: state.originX + dx, y: state.originY + dy },
      { width: state.width, height: state.height },
      viewport
    );
    setPillPos(nextPos);

    if (onDismiss) {
      const over = isPillOverDismissZone(
        nextPos.x + state.width / 2,
        nextPos.y + state.height / 2,
        viewport.width,
        viewport.height,
        getDismissZoneCenterBottomOffsetPx()
      );
      state.overDismiss = over;
      setIsOverDismissZone(over);
    }
  };

  const finishPillDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    if (state.hasDragged) {
      try {
        pillRef.current?.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore release failures
      }
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      const dragViewport = getPillSafeViewport({
        bottomNavClearancePx,
        allowDismissEdge: Boolean(onDismiss),
      });
      const droppedPos = clampPillPosition(
        { x: state.originX + dx, y: state.originY + dy },
        { width: state.width, height: state.height },
        dragViewport
      );
      const shouldDismiss =
        Boolean(onDismiss) &&
        (state.overDismiss ||
          isPillOverDismissZone(
            droppedPos.x + state.width / 2,
            droppedPos.y + state.height / 2,
            dragViewport.width,
            dragViewport.height,
            getDismissZoneCenterBottomOffsetPx()
          ));

      setIsDragging(false);
      setIsOverDismissZone(false);

      if (shouldDismiss) {
        dragRef.current = null;
        // Restore a clean resting position next time the user re-opens Scene Radio
        setPillPos(null);
        onDismiss?.();
        return;
      }

      const settledPos = clampPillPosition(
        droppedPos,
        { width: state.width, height: state.height },
        getPillSafeViewport({ bottomNavClearancePx })
      );
      setPillPos(settledPos);
      writeSavedPillPosition(settledPos, userId);

      // Keep suppressClick active across the immediate post-pointerup synthetic click event
      window.setTimeout(() => {
        if (dragRef.current === state) {
          dragRef.current = null;
        }
      }, 0);
      return;
    }

    dragRef.current = null;
  };

  const handlePillClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current?.suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = null;
    }
  };

  useEffect(() => {
    setThumbFailed(false);
  }, [currentTrack?.videoId, thumb]);

  const trackTitle = hasTracks
    ? currentTrack?.title || 'Loading track...'
    : stationName || 'Scene Radio';

  if (hiddenForClips) {
    return null;
  }

  if (isAutoTucked) {
    // Defaults to bottom-left so it never collides with right-anchored FloatingChatHead / FloatingCartBubble.
    // Only clears the bottom nav dock when AppNavigationBar is actually mounted.
    const verticalClearance = hasMountedBottomNav
      ? ''
      : 'bottom-[calc(0.75rem+env(safe-area-inset-bottom))]';

    const restingStyle: React.CSSProperties = pillPos
      ? {
          left: `${pillPos.x}px`,
          top: `${pillPos.y}px`,
          touchAction: 'none',
        }
      : hasMountedBottomNav
        ? {
            bottom: `calc(${bottomNavClearancePx + 8}px + env(safe-area-inset-bottom))`,
            touchAction: 'none',
          }
        : {
            touchAction: 'none',
          };

    const positionClasses = pillPos ? '' : `${verticalClearance} left-3 sm:left-5`;
    const dismissBottomStyle: React.CSSProperties =
      hasMountedBottomNav && bottomNavClearancePx > 0
        ? { bottom: `calc(${bottomNavClearancePx + 12}px + env(safe-area-inset-bottom))` }
        : { bottom: 'calc(1.25rem + env(safe-area-inset-bottom))' };

    return (
      <>
        {isDragging && onDismiss && (
          <div
            data-scene-radio-dismiss-zone="true"
            data-dismiss-active={isOverDismissZone ? 'true' : 'false'}
            aria-label="Drop here to dismiss Scene Radio"
            style={dismissBottomStyle}
            className="fixed left-1/2 -translate-x-1/2 z-[9994] pointer-events-none flex flex-col items-center gap-1.5"
          >
            <div
              className={`w-14 h-14 rounded-full border-2 flex items-center justify-center transition-all duration-150 backdrop-blur-xl ${
                isOverDismissZone
                  ? 'scale-110 bg-rose-600/90 border-rose-300 text-white shadow-[0_0_28px_rgba(244,63,94,0.55)]'
                  : 'bg-[#090a0f]/90 border-zinc-600/80 text-zinc-200 shadow-[0_8px_28px_rgba(0,0,0,0.85)]'
              }`}
            >
              <X className="w-6 h-6" />
            </div>
            <span
              className={`text-[10px] font-semibold tracking-wide px-2 py-0.5 rounded-full bg-[#090a0f]/85 border transition-colors ${
                isOverDismissZone
                  ? 'border-rose-400/60 text-rose-200'
                  : 'border-white/[0.08] text-zinc-300'
              }`}
            >
              {isOverDismissZone ? 'Release to Dismiss' : 'Dismiss'}
            </span>
          </div>
        )}

        <motion.div
          ref={pillRef}
          key="scene-radio-tucked-pill"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 20, opacity: 0 }}
          transition={{ duration: 0.18 }}
          onPointerDown={handlePillPointerDown}
          onPointerMove={handlePillPointerMove}
          onPointerUp={finishPillDrag}
          onPointerCancel={finishPillDrag}
          onClickCapture={handlePillClickCapture}
          data-scene-radio-pill="true"
          data-radio-mode={activeMode}
          data-dragging={isDragging ? 'true' : 'false'}
          data-has-bottom-nav={hasMountedBottomNav ? 'true' : 'false'}
          style={restingStyle}
          className={`fixed ${positionClasses} z-[9995] max-w-[260px] sm:max-w-[300px] rounded-full bg-[#090a0f]/95 backdrop-blur-xl border ${
            isOverDismissZone
              ? 'border-rose-400/80 shadow-[0_0_24px_rgba(244,63,94,0.45)]'
              : isNexusAudioMode
                ? 'border-emerald-500/40'
                : theme.border
          } shadow-[0_8px_28px_rgba(0,0,0,0.85)] flex items-center gap-1.5 pl-1.5 pr-1.5 py-1 select-none touch-none ${
            isDragging ? 'cursor-grabbing scale-[1.02]' : 'cursor-grab'
          }`}
        >
        {/* Inline Play / Pause */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePlayPause();
          }}
          aria-label={isPlaying ? 'Pause Scene Radio' : 'Play Scene Radio'}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer ${
            isNexusAudioMode
              ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-[#05080a] shadow-md shadow-emerald-950/60'
              : theme.playButton
          }`}
        >
          {isPlaying ? (
            <Pause className={`w-3.5 h-3.5 ${isNexusAudioMode ? 'fill-current' : theme.playIcon}`} />
          ) : (
            <Play className={`w-3.5 h-3.5 ml-0.5 ${isNexusAudioMode ? 'fill-current' : theme.playIcon}`} />
          )}
        </button>

        {/* Track info + Expand */}
        <button
          type="button"
          onClick={onRestoreFromPill}
          aria-label="Expand Scene Radio"
          className="flex-1 min-w-0 flex items-center gap-2 py-1 pr-0.5 text-left cursor-pointer group"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isPlaying ? (isNexusAudioMode ? 'bg-emerald-400' : theme.dotBg) : 'bg-zinc-600'
            }`}
          />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-zinc-100 truncate leading-tight">
              {trackTitle}
            </p>
            <p className="text-[10px] text-zinc-400 truncate leading-tight">
              {stationName}
            </p>
          </div>
          <ChevronUp className={`w-4 h-4 text-zinc-400 ${theme.hoverText} shrink-0 transition-colors`} />
        </button>

        {/* Inline Like / Heart */}
        {onToggleLike && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike();
            }}
            disabled={!hasTracks}
            aria-label={isLiked ? 'Unlike track' : 'Like track'}
            aria-pressed={isLiked}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 ${
              isLiked
                ? 'text-rose-400 bg-rose-500/15'
                : 'text-zinc-400 hover:text-rose-300 hover:bg-zinc-800/80'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-400' : ''}`} />
          </button>
        )}

        {/* Inline Skip */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNextSong();
          }}
          disabled={!hasTracks}
          aria-label="Next track"
          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-zinc-300 hover:text-white hover:bg-zinc-800/80 disabled:opacity-35 transition-colors cursor-pointer"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </motion.div>
      </>
    );
  }

  const progressPct =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : isPlaying
      ? 100
      : 0;

  return (
    <motion.div
      key="scene-radio-docked-bar"
      initial={{ y: 72, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 72, opacity: 0 }}
      transition={{ duration: 0.18 }}
      data-radio-mode={activeMode}
      data-scene-radio-bar="true"
      data-has-bottom-nav={hasMountedBottomNav ? 'true' : 'false'}
      style={
        hasMountedBottomNav && bottomNavClearancePx > 0
          ? { bottom: `calc(${bottomNavClearancePx}px + env(safe-area-inset-bottom))` }
          : undefined
      }
      className={`fixed ${
        hasMountedBottomNav
          ? ''
          : 'bottom-0 pb-[env(safe-area-inset-bottom)]'
      } left-0 right-0 z-[9990] w-full bg-[#090a0f]/95 backdrop-blur-xl border-t ${
        isNexusAudioMode ? 'border-emerald-500/35' : theme.border
      } shadow-[0_-6px_28px_rgba(0,0,0,0.85)] transition-all duration-200 ${
        traysHiddenOnMobile
          ? 'pointer-events-none opacity-0 translate-y-16'
          : 'opacity-100 translate-y-0'
      }`}
    >
      {/* Thin top progress indicator */}
      <div className="w-full h-[2px] bg-zinc-900 overflow-hidden">
        <div
          className={`h-full bg-gradient-to-r ${
            isNexusAudioMode ? 'from-emerald-500 via-teal-400 to-emerald-400' : theme.progressFromTo
          } transition-[width] duration-300`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Collapsed Mobile Mini-Bar: 4 clear targets only (Track Info, Play/Pause, Next, Expand) */}
      <div className="w-full max-w-6xl mx-auto h-[60px] px-3 sm:px-5 flex items-center justify-between gap-2 select-none">
        {/* Target 1: Artwork / Title / Station tap area -> Expands Sheet */}
        <button
          type="button"
          onClick={onExpandSheet}
          aria-label="Open Scene Radio player and queue"
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-1.5 cursor-pointer group"
        >
          <div
            className={`w-10 h-10 rounded-lg bg-zinc-900 border ${
              isNexusAudioMode ? 'border-emerald-500/30' : `border-zinc-800 ${theme.hoverBorder}`
            } flex items-center justify-center shrink-0 overflow-hidden transition-colors`}
          >
            {thumb && !thumbFailed ? (
              <img
                key={currentTrack?.videoId || thumb}
                referrerPolicy="no-referrer"
                src={thumb}
                alt={currentTrack?.title || 'Track artwork'}
                onError={() => setThumbFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Disc className={`w-4 h-4 ${isNexusAudioMode ? 'text-emerald-400' : theme.text}`} />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isPlaying ? (isNexusAudioMode ? 'bg-emerald-400' : theme.dotBg) : 'bg-zinc-600'
                }`}
              />
              <span
                className={`text-[11px] font-medium ${
                  isNexusAudioMode ? 'text-emerald-300' : theme.text
                } truncate`}
              >
                {stationName}
                {duration > 0 && (
                  <span className="hidden sm:inline text-zinc-500 font-mono tabular-nums ml-1.5">
                    · {formatRadioTime(currentTime)} / {formatRadioTime(duration)}
                  </span>
                )}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-semibold text-zinc-100 truncate leading-snug">
              {trackTitle}
            </p>
          </div>
        </button>

        {/* Desktop-only volume control (never shown on narrow mobile viewports) */}
        <div className="hidden md:flex items-center gap-2 pr-2 mr-1 border-r border-zinc-800/80 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={radioVolume > 0 ? 'Mute Scene Radio' : 'Unmute Scene Radio'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
          >
            {radioVolume > 0 ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className={`w-4 h-4 ${theme.text}`} />
            )}
          </button>
          <input
            type="range"
            min="0"
            max="100"
            value={radioVolume}
            onChange={onVolumeChange}
            aria-label="Scene Radio volume"
            className="w-20 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
            style={{ accentColor: theme.scrubberStartHex || theme.accentHex }}
          />
        </div>

        {/* Right mobile targets: Like, Play/Pause, Next, Expand */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {onToggleLike && (
            <button
              type="button"
              onClick={onToggleLike}
              disabled={!hasTracks}
              aria-label={isLiked ? 'Unlike track' : 'Like track'}
              aria-pressed={isLiked}
              className={`min-w-[38px] min-h-[44px] rounded-xl flex items-center justify-center disabled:opacity-35 transition-colors cursor-pointer ${
                isLiked
                  ? 'text-rose-400 hover:bg-rose-500/15'
                  : 'text-zinc-400 hover:text-rose-300 hover:bg-zinc-900/80'
              }`}
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-rose-400' : ''}`} />
            </button>
          )}

          {/* Target 2: Play / Pause */}
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pause Scene Radio' : 'Play Scene Radio'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-95 ${
                isNexusAudioMode
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-[#05080a] shadow-md shadow-emerald-950/60'
                  : theme.playButton
              }`}
            >
              {isPlaying ? (
                <Pause className={`w-4 h-4 ${isNexusAudioMode ? 'fill-current' : theme.playIcon}`} />
              ) : (
                <Play className={`w-4 h-4 ml-0.5 ${isNexusAudioMode ? 'fill-current' : theme.playIcon}`} />
              )}
            </span>
          </button>

          {/* Target 3: Next */}
          <button
            type="button"
            onClick={onNextSong}
            disabled={!hasTracks}
            aria-label="Next track"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900/80 disabled:opacity-35 transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          {/* Target 4: Expand chevron */}
          <button
            type="button"
            onClick={onExpandSheet}
            aria-label="Expand Scene Radio sheet"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900/80 transition-colors cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
        </div>
      </div>
    </motion.div>
  );
};
