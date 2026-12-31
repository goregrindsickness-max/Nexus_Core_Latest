import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  ChevronDown,
  MoreHorizontal,
  Video,
  Share2,
  ExternalLink,
  Minimize2,
  EyeOff,
  Battery,
  User,
  UserPlus,
  Check,
  Disc,
  AlertTriangle,
  Volume2,
  VolumeX,
  Heart,
  ShoppingBag,
} from 'lucide-react';
import { RADIO_PLAYLISTS } from '../../../data/socialFeedMockData';
import { SceneRadioQueue } from './SceneRadioQueue';
import { ALL_MIX_GENRE_KEY, shouldCollapseSheetOnDrag } from './sceneRadioHelpers';
import { NexusRadioPanel, type NexusRadioPanelProps } from './NexusRadioPanel';
import { stripLeadingArtistPrefix, type RadioPlayerMode } from './nexusRadioTypes';
import {
  formatRadioTime,
  type MatchedBandProfile,
  type RadioGenreKey,
  type RadioGenreSelection,
  type RadioTrack,
  type RoleAccentTheme,
} from './useSceneRadioPlayer';

export interface SceneRadioSheetProps {
  theme: RoleAccentTheme;
  isPlaying: boolean;
  selectedRadioGenre: RadioGenreSelection;
  stationName: string;
  playlistVideos: RadioTrack[];
  currentVideoIndex: number;
  currentTrack: RadioTrack | null;
  parsedArtistName: string | null;
  youtubeWatchUrl: string | null;
  isLoadingPlaylist: boolean;
  radioPlayerError: string | null;
  autoSkipCountdown?: number | null;
  showVideo: boolean;
  searchPlaylistQuery: string;
  matchedBandProfile: MatchedBandProfile | null;
  isFollowingMatched: boolean;
  isLiked?: boolean;
  likeCount?: number;
  playCount?: number;
  currentTime: number;
  duration: number;
  radioVolume: number;
  isShuffle: boolean;
  isNativeAndroid: boolean;
  videoSlotRef: React.RefObject<HTMLDivElement | null>;
  onCloseSheet: () => void;
  onToggleVideo: () => void;
  onSelectGenre: (genre: RadioGenreSelection) => void;
  onTogglePlayPause: () => void;
  onNextSong: () => void;
  onPrevSong: () => void;
  onToggleShuffle: () => void;
  onSeekStart: () => void;
  onSeekEnd: () => void;
  onSeek: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleMute: () => void;
  onSearchChange: (val: string) => void;
  onSelectTrack: (track: RadioTrack & { originalIndex: number }) => void;
  onShareTrack: () => void;
  onToggleLike?: () => void;
  onToggleFollowMatched: () => void;
  onOpenMatchedProfile: () => void;
  onOpenOnYoutube?: () => void;
  onTuckToMiniPill: () => void;
  onHideRadio: () => void;
  onRequestBatteryExemption: () => void;
  activeMode?: RadioPlayerMode;
  showNexusRadioTab?: boolean;
  onSelectMode?: (mode: RadioPlayerMode) => void;
  nexusRadioProps?: NexusRadioPanelProps;
}

export const SceneRadioSheet: React.FC<SceneRadioSheetProps> = ({
  theme,
  isPlaying,
  selectedRadioGenre,
  stationName,
  playlistVideos,
  currentVideoIndex,
  currentTrack,
  parsedArtistName,
  youtubeWatchUrl,
  isLoadingPlaylist,
  radioPlayerError,
  autoSkipCountdown = null,
  showVideo,
  searchPlaylistQuery,
  matchedBandProfile,
  isFollowingMatched,
  isLiked = false,
  likeCount = 0,
  playCount = 0,
  currentTime,
  duration,
  radioVolume,
  isShuffle,
  isNativeAndroid,
  videoSlotRef,
  onCloseSheet,
  onToggleVideo,
  onSelectGenre,
  onTogglePlayPause,
  onNextSong,
  onPrevSong,
  onToggleShuffle,
  onSeekStart,
  onSeekEnd,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onSearchChange,
  onSelectTrack,
  onShareTrack,
  onToggleLike,
  onToggleFollowMatched,
  onOpenMatchedProfile,
  onOpenOnYoutube,
  onTuckToMiniPill,
  onHideRadio,
  onRequestBatteryExemption,
  activeMode = 'video_vault',
  showNexusRadioTab = false,
  onSelectMode,
  nexusRadioProps,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const genreStripRef = useRef<HTMLDivElement | null>(null);
  const sheetDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    source: 'pointer' | 'touch';
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
  }>({
    active: false,
    pointerId: null,
    source: 'pointer',
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
  });

  const isInteractiveHeaderTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(el.closest('button, a, input, select, textarea, [role="tab"], [role="menuitem"]'));
  };

  const beginSheetDrag = (clientY: number, source: 'pointer' | 'touch', pointerId: number | null) => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    sheetDragRef.current = {
      active: true,
      pointerId,
      source,
      startY: clientY,
      lastY: clientY,
      lastTime: now,
      velocityY: 0,
    };
    setIsDraggingSheet(true);
  };

  const updateSheetDrag = (clientY: number) => {
    const st = sheetDragRef.current;
    if (!st.active) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.max(1, now - st.lastTime);
    const dySinceLast = clientY - st.lastY;
    st.velocityY = dySinceLast / dt;
    st.lastY = clientY;
    st.lastTime = now;
    const totalDelta = Math.max(0, clientY - st.startY);
    setDragOffsetY(totalDelta);
  };

  const endSheetDrag = (clientY?: number) => {
    const st = sheetDragRef.current;
    if (!st.active) return;
    const finalY = typeof clientY === 'number' ? clientY : st.lastY;
    const totalDelta = Math.max(0, finalY - st.startY);
    const velocityY = st.velocityY;
    st.active = false;
    st.pointerId = null;
    setIsDraggingSheet(false);
    if (shouldCollapseSheetOnDrag(totalDelta, velocityY)) {
      setDragOffsetY(0);
      onCloseSheet();
    } else {
      setDragOffsetY(0);
    }
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isInteractiveHeaderTarget(e.target)) return;
    beginSheetDrag(e.clientY, 'pointer', e.pointerId);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = sheetDragRef.current;
    if (!st.active || st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
    updateSheetDrag(e.clientY);
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = sheetDragRef.current;
    if (!st.active || st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore release errors
    }
    endSheetDrag(e.clientY);
  };

  const handleHeaderTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (sheetDragRef.current.active) return;
    if (isInteractiveHeaderTarget(e.target)) return;
    const touch = e.touches[0];
    if (!touch) return;
    beginSheetDrag(touch.clientY, 'touch', null);
  };

  const handleHeaderTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = sheetDragRef.current;
    if (!st.active || st.source !== 'touch') return;
    const touch = e.touches[0];
    if (!touch) return;
    updateSheetDrag(touch.clientY);
  };

  const handleHeaderTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = sheetDragRef.current;
    if (!st.active || st.source !== 'touch') return;
    const touch = e.changedTouches[0];
    endSheetDrag(touch?.clientY);
  };

  // Dynamically pin active channel to index 0 while preserving relative order of remaining channels
  const orderedGenres = useMemo<RadioGenreSelection[]>(() => {
    const allKeys: RadioGenreSelection[] = [
      ALL_MIX_GENRE_KEY,
      ...(Object.keys(RADIO_PLAYLISTS) as RadioGenreKey[]),
    ];
    return [selectedRadioGenre, ...allKeys.filter((key) => key !== selectedRadioGenre)];
  }, [selectedRadioGenre]);

  useEffect(() => {
    const strip = genreStripRef.current;
    if (!strip) return;
    if (typeof strip.scrollTo === 'function') {
      strip.scrollTo({ left: 0, behavior: 'smooth' });
    } else {
      strip.scrollLeft = 0;
    }
  }, [selectedRadioGenre]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (menuContainerRef.current && target && !menuContainerRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [menuOpen]);

  const rawThumb = currentTrack?.thumbnailUrl || '';
  const thumbMatchesTrack =
    !rawThumb ||
    !currentTrack?.videoId ||
    (!rawThumb.includes('ytimg.com/vi/') && !rawThumb.includes('img.youtube.com/vi/')) ||
    rawThumb.includes(`/vi/${currentTrack.videoId}/`);
  const thumb = currentTrack?.videoId
    ? (rawThumb && thumbMatchesTrack
        ? rawThumb
        : `https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg`)
    : null;
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
  }, [currentTrack?.videoId, thumb]);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const activeArtistLabel = parsedArtistName || currentTrack?.author || stationName;
  const cleanedNowPlayingTitle = currentTrack?.title
    ? stripLeadingArtistPrefix(currentTrack.title, parsedArtistName || currentTrack.author) ||
      currentTrack.title
    : 'Loading station tracks...';

  const matchedBandcampUrl = String(
    (matchedBandProfile as any)?.bandcamp || (matchedBandProfile as any)?.bandcamp_url || ''
  ).trim();
  const hasMatchedBandcamp = /^https?:\/\//i.test(matchedBandcampUrl);
  const effectiveIsPlaying =
    activeMode === 'nexus_radio' ? Boolean(nexusRadioProps?.isPlaying) : isPlaying;

  return (
    <>
      {/* Scrim backdrop */}
      <motion.div
        key="scene-radio-sheet-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onCloseSheet}
        className="fixed inset-0 z-[9996] bg-black/65 backdrop-blur-xs"
      />

      {/* Expanded Bottom Sheet — taller spacious Obsidian 2.0 mobile chrome */}
      <motion.section
        key="scene-radio-expanded-sheet"
        role="dialog"
        aria-label={activeMode === 'nexus_radio' ? 'Nexus Radio Player' : 'Scene Radio Player'}
        data-radio-mode={activeMode}
        data-sheet-dragging={isDraggingSheet ? 'true' : 'false'}
        initial={{ y: '100%' }}
        animate={{ y: dragOffsetY }}
        exit={{ y: '100%' }}
        transition={
          isDraggingSheet
            ? { duration: 0 }
            : { type: 'spring', damping: 32, stiffness: 360 }
        }
        className={`fixed inset-x-0 bottom-0 z-[9998] mx-auto w-full max-w-3xl max-h-[90dvh] rounded-t-3xl bg-[#090a0f] border-t border-x ${
          activeMode === 'nexus_radio' ? 'border-purple-500/40' : theme.border
        } shadow-[0_-16px_60px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]`}
      >
        {/* Spacious Mobile Header: Drag handle (swipe-down to minimize) -> Row 1 (Switcher + Distinct Window Controls) -> Row 2 (Uncramped Active Mix + Overflow Menu) */}
        <div
          data-sheet-drag-handle="true"
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
          onTouchCancel={() => endSheetDrag()}
          style={{ touchAction: 'none' }}
          className={`px-3.5 sm:px-4 pt-2 pb-2 border-b shrink-0 space-y-2 select-none ${
            isDraggingSheet ? 'cursor-grabbing' : 'cursor-grab'
          } ${
            activeMode === 'nexus_radio'
              ? 'border-purple-500/25 bg-[#0a0a0d]'
              : 'border-white/[0.08] bg-[#0a0a0d]'
          }`}
        >
          <div
            aria-hidden="true"
            className="py-1 flex items-center justify-center"
          >
            <div className={`w-10 h-1 rounded-full transition-colors ${isDraggingSheet ? 'bg-zinc-400' : 'bg-zinc-700/80'}`} />
          </div>

          {/* Row 1: Prominent Video Vault / Nexus Radio Switcher + Dedicated 38-40px Tuck & Minimize Window Controls */}
          <div className="flex items-center justify-between gap-2">
            {showNexusRadioTab && onSelectMode ? (
              <div
                role="tablist"
                aria-label="Radio playback mode"
                className="grid grid-cols-2 gap-1 flex-1 p-1 rounded-xl bg-[#111116] border border-white/[0.08]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'video_vault'}
                  onClick={() => onSelectMode('video_vault')}
                  className={`w-full min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center ${
                    activeMode === 'video_vault'
                      ? `${theme.primaryBg}`
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  Video Vault
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'nexus_radio'}
                  onClick={() => onSelectMode('nexus_radio')}
                  className={`w-full min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center ${
                    activeMode === 'nexus_radio'
                      ? 'bg-purple-600/30 text-purple-100 border border-purple-400/50 shadow-xs'
                      : 'text-zinc-400 hover:text-purple-200'
                  }`}
                >
                  Nexus Radio
                </button>
              </div>
            ) : (
              <span className="text-xs font-semibold text-zinc-100 tracking-wide uppercase">
                Scene Radio
              </span>
            )}

            {/* Distinct 38-40px window controls (Tuck + Minimize chevron) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onTuckToMiniPill}
                aria-label="Tuck Scene Radio to Mini-Pill"
                title="Tuck to Mini-Pill"
                className={`min-h-[38px] min-w-[38px] px-2.5 rounded-xl border border-white/[0.08] bg-[#111116] ${
                  activeMode === 'nexus_radio' ? 'hover:border-purple-400/50' : theme.hoverBorder
                } hover:text-white text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0`}
              >
                <Minimize2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeMode === 'nexus_radio' ? 'text-purple-400' : theme.text
                  }`}
                />
                <span className="sm:hidden">Tuck</span>
                <span className="hidden sm:inline">Mini-Pill</span>
              </button>

              <button
                type="button"
                onClick={onCloseSheet}
                aria-label="Collapse Scene Radio sheet"
                title="Minimize player"
                className="w-10 h-10 min-w-[38px] min-h-[38px] rounded-xl border border-white/[0.08] bg-[#111116] flex items-center justify-center text-zinc-200 hover:text-white hover:border-zinc-600 transition-colors cursor-pointer shrink-0"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: Dedicated uncramped active mix indicator (● All Mix · <Genre>) + right-aligned ••• menu */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                  effectiveIsPlaying
                    ? activeMode === 'nexus_radio'
                      ? 'bg-purple-400'
                      : theme.dotBg
                    : 'bg-zinc-600'
                }`}
                style={
                  effectiveIsPlaying
                    ? {
                        boxShadow: `0 0 8px ${
                          activeMode === 'nexus_radio' ? '#a855f7' : theme.dotGlowHex
                        }`,
                      }
                    : undefined
                }
              />

              {activeMode === 'nexus_radio' ? (
                <span className="text-xs font-semibold text-purple-200 truncate">
                  Nexus Radio · Verified Full Masters
                </span>
              ) : (
                <span className={`text-xs font-semibold ${theme.text} truncate`}>
                  {stationName}
                </span>
              )}
            </div>

            {/* Single ••• overflow menu on the right of the active mix row */}
            <div ref={menuContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="More Scene Radio actions"
                aria-expanded={menuOpen}
                className="min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-[#111116] border border-transparent hover:border-white/[0.08] transition-colors cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl bg-[#111116] border border-white/[0.1] shadow-[0_16px_40px_rgba(0,0,0,0.92)] p-1.5 z-50"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={activeMode === 'nexus_radio' ? !nexusRadioProps?.currentTrack : !currentTrack}
                    onClick={() => {
                      setMenuOpen(false);
                      if (activeMode === 'nexus_radio') {
                        nexusRadioProps?.onShareTrack?.(nexusRadioProps.currentTrack);
                      } else {
                        onShareTrack();
                      }
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-zinc-800/80 disabled:opacity-40 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Share2 className={`w-4 h-4 ${theme.text} shrink-0`} />
                    <span>Share to Feed</span>
                  </button>

                  {activeMode === 'video_vault' && youtubeWatchUrl && (
                    <a
                      role="menuitem"
                      href={youtubeWatchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMenuOpen(false)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-200 hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                    >
                      <ExternalLink className={`w-4 h-4 ${theme.text} shrink-0`} />
                      <span>Open on YouTube</span>
                    </a>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onHideRadio();
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium text-rose-300 hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>Hide Radio</span>
                  </button>

                  {isNativeAndroid && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onRequestBatteryExemption();
                      }}
                      className="w-full min-h-[40px] px-3 py-2 mt-1 border-t border-white/[0.08] rounded-xl text-left text-xs font-medium text-purple-300 hover:bg-purple-950/40 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Battery className="w-4 h-4 text-purple-400 shrink-0" />
                      <span>Keep-Alive Battery</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {activeMode === 'nexus_radio' && nexusRadioProps ? (
          <NexusRadioPanel {...nexusRadioProps} />
        ) : (
          <>
            {/* Inline Video Clip Slot at the top of the expanded sheet (never overlaps controls) */}
            {showVideo && (
              <div className="px-3.5 pt-2 shrink-0">
                <div
                  ref={videoSlotRef}
                  className={`w-full h-[170px] sm:h-[210px] rounded-2xl bg-black border ${theme.border} overflow-hidden`}
                />
              </div>
            )}

            {/* Dynamic Active-First Station Channel Switcher with thumb-friendly height + right-edge scroll fade mask */}
            <div className="relative border-b border-white/[0.06] shrink-0 bg-[#090a0f]">
              <div
                ref={genreStripRef}
                className="px-3.5 pr-12 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar"
              >
                {orderedGenres.map((genreKey) => {
                  const isActive = selectedRadioGenre === genreKey;
                  return (
                    <button
                      key={`sheet-station-${genreKey}`}
                      type="button"
                      onClick={() => onSelectGenre(genreKey)}
                      className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors border cursor-pointer ${
                        isActive
                          ? `${theme.primaryBg} ${theme.border}`
                          : 'bg-[#111116] border-white/[0.08] text-zinc-400 hover:text-zinc-100 hover:border-zinc-700'
                      }`}
                    >
                      {genreKey === ALL_MIX_GENRE_KEY
                        ? 'All Mix'
                        : RADIO_PLAYLISTS[genreKey].name}
                    </button>
                  );
                })}
              </div>
              {/* Subtle right-edge fade mask hinting horizontal scroll */}
              <div
                aria-hidden="true"
                data-genre-fade-mask="true"
                className="pointer-events-none absolute right-0 inset-y-0 w-10 bg-gradient-to-l from-[#090a0f] via-[#090a0f]/80 to-transparent"
              />
            </div>

            {/* Now Playing, Inline Artist / Clip / Like / Share / Buy, Scrub Bar & Transport */}
            <div className="px-3.5 py-2.5 space-y-2 shrink-0 bg-[#0d0d11]">
              <div className="flex items-start gap-2.5">
                <div className="w-12 h-12 rounded-xl bg-[#111116] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                  {thumb && !thumbFailed ? (
                    <img
                      key={currentTrack?.videoId || thumb}
                      referrerPolicy="no-referrer"
                      src={thumb}
                      alt={cleanedNowPlayingTitle}
                      onError={() => setThumbFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Disc className={`w-4 h-4 ${theme.text}`} />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <h3
                    title={currentTrack?.title}
                    className="text-sm font-semibold text-white truncate leading-tight"
                  >
                    {cleanedNowPlayingTitle}
                  </h3>
                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                    <p className="text-xs text-zinc-400 truncate">
                      {activeArtistLabel}
                    </p>
                    {playCount > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                        · {playCount} {playCount === 1 ? 'play' : 'plays'}
                      </span>
                    )}
                  </div>

                  {/* Now Playing Action Row: Artist, Follow, Clip, Like, Share, Buy */}
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    {matchedBandProfile ? (
                      <>
                        <button
                          type="button"
                          onClick={onOpenMatchedProfile}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#111116] hover:bg-zinc-800 border border-white/[0.1] text-[11px] font-medium text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <User className={`w-3 h-3 ${theme.text} shrink-0`} />
                          <span className="truncate max-w-[120px]">{matchedBandProfile.name}</span>
                        </button>

                        <button
                          type="button"
                          onClick={onToggleFollowMatched}
                          className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                            isFollowingMatched
                              ? 'bg-purple-500/15 border-purple-500/40 text-purple-200'
                              : `${theme.softBg} ${theme.softBorder}`
                          }`}
                        >
                          {isFollowingMatched ? (
                            <>
                              <Check className="w-3 h-3 text-purple-300 shrink-0" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className={`w-3 h-3 ${theme.textBright} shrink-0`} />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      </>
                    ) : parsedArtistName ? (
                      <span className="min-h-[30px] px-2.5 rounded-lg bg-[#111116] border border-white/[0.08] text-[11px] font-medium text-zinc-300 inline-flex items-center gap-1 max-w-[155px]">
                        <User className="w-3 h-3 text-zinc-500 shrink-0" />
                        <span className="truncate">{parsedArtistName}</span>
                      </span>
                    ) : null}

                    {/* Video Clip toggle moved into Now Playing action row */}
                    <button
                      type="button"
                      onClick={onToggleVideo}
                      aria-pressed={showVideo}
                      className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        showVideo
                          ? theme.activeBadge
                          : 'bg-[#111116] border-white/[0.08] text-zinc-300 hover:text-white'
                      }`}
                    >
                      <Video className={`w-3 h-3 ${theme.text} shrink-0`} />
                      <span>{showVideo ? 'Hide' : 'Clip'}</span>
                    </button>

                    {/* Like / Heart toggle with count */}
                    {onToggleLike && (
                      <button
                        type="button"
                        disabled={!currentTrack}
                        onClick={onToggleLike}
                        aria-label={isLiked ? 'Unlike track' : 'Like track'}
                        aria-pressed={isLiked}
                        className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors ${
                          isLiked
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            : 'bg-[#111116] border-white/[0.08] text-zinc-300 hover:text-rose-200 hover:border-rose-500/40'
                        }`}
                      >
                        <Heart className={`w-3 h-3 shrink-0 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                        <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
                      </button>
                    )}

                    {/* Direct one-tap Share to Feed button */}
                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={onShareTrack}
                      aria-label="Share current track to feed"
                      className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium ${theme.softBg} ${theme.softBorder} disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors`}
                    >
                      <Share2 className={`w-3 h-3 ${theme.textBright} shrink-0`} />
                      <span>Share</span>
                    </button>

                    {/* Contextual Buy action if matched band has Bandcamp or profile merch/catalog */}
                    {hasMatchedBandcamp ? (
                      <a
                        href={matchedBandcampUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[30px] px-2.5 rounded-lg bg-purple-600 hover:bg-purple-500 border border-purple-400/50 text-[11px] font-semibold text-white flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                      >
                        <ShoppingBag className="w-3 h-3 shrink-0" />
                        <span>Buy</span>
                      </a>
                    ) : matchedBandProfile ? (
                      <button
                        type="button"
                        onClick={onOpenMatchedProfile}
                        className="min-h-[30px] px-2.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-400/40 text-[11px] font-semibold text-purple-200 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                      >
                        <ShoppingBag className="w-3 h-3 shrink-0" />
                        <span>Buy</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Contextual playback error recovery OR Scrub Bar */}
              {radioPlayerError ? (
                <div className="px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0">
                      <span className="block truncate font-medium">{radioPlayerError}</span>
                      {autoSkipCountdown !== null && autoSkipCountdown > 0 && (
                        <span className="block text-[11px] text-rose-300/90 tabular-nums">
                          Skipping in {autoSkipCountdown}s
                        </span>
                      )}
                    </div>
                  </div>
                  {youtubeWatchUrl && (
                    <a
                      href={youtubeWatchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onOpenOnYoutube?.()}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap ${theme.solidButton}`}
                    >
                      <span>Open on YouTube</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ) : (
                <div>
                  <div className="relative w-full h-6 flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={duration > 0 ? duration : 100}
                      step={0.1}
                      value={currentTime}
                      aria-label="Seek track position"
                      onMouseDown={onSeekStart}
                      onMouseUp={onSeekEnd}
                      onTouchStart={onSeekStart}
                      onTouchEnd={onSeekEnd}
                      onChange={onSeek}
                      className={`w-full h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none ${theme.sliderThumb} [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:active:scale-110 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white`}
                      style={{
                        accentColor: theme.scrubberStartHex || theme.accentHex,
                        background: `linear-gradient(to right, ${theme.scrubberStartHex || theme.accentHex} 0%, ${theme.accentSecondaryHex} ${progressPct}%, #27272a ${progressPct}%, #27272a 100%)`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400 leading-none">
                    <span className={theme.textBright}>{formatRadioTime(currentTime)}</span>
                    <span>{formatRadioTime(duration)}</span>
                  </div>
                </div>
              )}

              {/* Primary Transport Row with distinct active Play/Pause visual shift */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 flex-1 justify-center sm:justify-start">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                    aria-pressed={isShuffle}
                    className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      isShuffle
                        ? `border ${theme.activeBadge}`
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900 border border-transparent'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onPrevSong}
                    disabled={playlistVideos.length === 0}
                    aria-label="Previous track"
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePlayPause}
                    disabled={playlistVideos.length === 0}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    aria-pressed={isPlaying}
                    data-playback-state={isPlaying ? 'playing' : 'paused'}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 disabled:opacity-40 cursor-pointer mx-1 ${
                      isPlaying
                        ? `bg-[#171226] ${theme.textBright} border-2 ${theme.border} ring-2 ${theme.ring}`
                        : theme.playButton
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className={`w-4 h-4 ml-0.5 ${theme.playIcon}`} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onNextSong}
                    disabled={playlistVideos.length === 0}
                    aria-label="Next track"
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                {/* Desktop volume slider */}
                <div className="hidden sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={radioVolume > 0 ? 'Mute' : 'Unmute'}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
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
                    aria-label="Volume"
                    className={`w-24 h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none ${theme.sliderThumb} [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white`}
                    style={{
                      accentColor: theme.scrubberStartHex || theme.accentHex,
                      background: `linear-gradient(to right, ${theme.scrubberStartHex || theme.accentHex} 0%, ${theme.accentSecondaryHex} ${radioVolume}%, #27272a ${radioVolume}%, #27272a 100%)`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Queue Panel */}
            <SceneRadioQueue
              tracks={playlistVideos}
              currentVideoIndex={currentVideoIndex}
              isPlaying={isPlaying}
              isLoading={isLoadingPlaylist}
              searchQuery={searchPlaylistQuery}
              onSearchChange={onSearchChange}
              onSelectTrack={onSelectTrack}
              theme={theme}
            />
          </>
        )}
      </motion.section>
    </>
  );
};
