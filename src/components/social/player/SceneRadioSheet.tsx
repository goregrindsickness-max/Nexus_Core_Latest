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
} from 'lucide-react';
import { RADIO_PLAYLISTS } from '../../../data/socialFeedMockData';
import { SceneRadioQueue } from './SceneRadioQueue';
import { ALL_MIX_GENRE_KEY } from './sceneRadioHelpers';
import { NexusRadioPanel, type NexusRadioPanelProps } from './NexusRadioPanel';
import type { RadioPlayerMode } from './nexusRadioTypes';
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
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const genreStripRef = useRef<HTMLDivElement | null>(null);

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

      {/* Expanded Bottom Sheet (replaces docked footer — zero duplicate controls) */}
      <motion.section
        key="scene-radio-expanded-sheet"
        role="dialog"
        aria-label={activeMode === 'nexus_radio' ? 'Nexus Radio Player' : 'Scene Radio Player'}
        data-radio-mode={activeMode}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 32, stiffness: 360 }}
        className={`fixed inset-x-0 bottom-0 z-[9998] mx-auto w-full max-w-3xl max-h-[86dvh] rounded-t-3xl bg-[#090a0f] border-t border-x ${
          activeMode === 'nexus_radio' ? 'border-emerald-500/35' : theme.border
        } shadow-[0_-16px_60px_rgba(0,0,0,0.92)] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]`}
      >
        {/* Drag affordance + clean two-row sheet header */}
        <div
          className={`px-3 sm:px-4 pt-1.5 pb-1.5 border-b shrink-0 ${
            activeMode === 'nexus_radio'
              ? 'border-emerald-500/20 bg-[#0b1015]/80'
              : 'border-zinc-800/80'
          }`}
        >
          <div className="w-9 h-1 rounded-full bg-zinc-700/80 mx-auto mb-1.5" />

          {/* Row 1: Dedicated full-width Video Vault | Nexus Radio switcher */}
          {showNexusRadioTab && onSelectMode && (
            <div
              role="tablist"
              aria-label="Radio playback mode"
              className="grid grid-cols-2 gap-1 w-full p-0.5 rounded-xl bg-zinc-900/95 border border-zinc-800 mb-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'video_vault'}
                onClick={() => onSelectMode('video_vault')}
                className={`w-full h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center ${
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
                className={`w-full h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center ${
                  activeMode === 'nexus_radio'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 shadow-xs'
                    : 'text-zinc-400 hover:text-emerald-200'
                }`}
              >
                Nexus Radio
              </button>
            </div>
          )}

          {/* Row 2: Active station status + Clip, Tuck, Overflow, Minimize */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <span
                className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                  (activeMode === 'nexus_radio' ? nexusRadioProps?.isPlaying : isPlaying)
                    ? activeMode === 'nexus_radio'
                      ? 'bg-emerald-400'
                      : theme.dotBg
                    : 'bg-zinc-600'
                }`}
                style={
                  (activeMode === 'nexus_radio' ? nexusRadioProps?.isPlaying : isPlaying)
                    ? {
                        boxShadow: `0 0 8px ${
                          activeMode === 'nexus_radio' ? '#10b981' : theme.dotGlowHex
                        }`,
                      }
                    : undefined
                }
              />

              {activeMode === 'nexus_radio' ? (
                <span className="text-xs font-medium text-emerald-300 truncate">
                  Verified Audio Console
                </span>
              ) : (
                <>
                  <span className="hidden sm:inline text-xs font-semibold text-zinc-100 whitespace-nowrap">
                    Scene Radio
                  </span>
                  <span aria-hidden="true" className="hidden sm:inline text-zinc-600">
                    ·
                  </span>
                  <span className={`text-xs font-semibold sm:font-medium ${theme.text} truncate`}>
                    {stationName}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* Video Clip inline toggle (Video Vault mode only) */}
              {activeMode === 'video_vault' && (
                <button
                  type="button"
                  onClick={onToggleVideo}
                  aria-pressed={showVideo}
                  className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    showVideo
                      ? theme.activeBadge
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Video className={`w-3.5 h-3.5 ${theme.text} shrink-0`} />
                  <span>{showVideo ? 'Hide' : 'Clip'}</span>
                </button>
              )}

              {/* Dedicated Tuck to Mini-Pill button */}
              <button
                type="button"
                onClick={onTuckToMiniPill}
                aria-label="Tuck Scene Radio to Mini-Pill"
                title="Tuck to Mini-Pill"
                className={`h-8 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 ${
                  activeMode === 'nexus_radio' ? 'hover:border-emerald-500/45' : theme.hoverBorder
                } hover:text-white text-zinc-300 text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0`}
              >
                <Minimize2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeMode === 'nexus_radio' ? 'text-emerald-400' : theme.text
                  }`}
                />
                <span className="sm:hidden">Tuck</span>
                <span className="hidden sm:inline">Mini-Pill</span>
              </button>

              {/* Single ⋯ overflow menu */}
              <div ref={menuContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="More Scene Radio actions"
                  aria-expanded={menuOpen}
                  className="min-w-[34px] min-h-[34px] sm:min-w-[38px] sm:min-h-[38px] rounded-lg flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl bg-[#11131b] border border-zinc-800 shadow-[0_16px_40px_rgba(0,0,0,0.92)] p-1.5 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!currentTrack}
                      onClick={() => {
                        setMenuOpen(false);
                        onShareTrack();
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
                        className="w-full min-h-[40px] px-3 py-2 mt-1 border-t border-zinc-800/80 rounded-xl text-left text-xs font-medium text-emerald-300 hover:bg-emerald-950/40 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Battery className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Keep-Alive Battery</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Single Collapse Button */}
              <button
                type="button"
                onClick={onCloseSheet}
                aria-label="Collapse Scene Radio sheet"
                className="min-w-[34px] min-h-[34px] sm:min-w-[38px] sm:min-h-[38px] rounded-lg flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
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

        {/* Dynamic Active-First Station Channel Switcher */}
        <div
          ref={genreStripRef}
          className="px-3.5 py-1.5 border-b border-zinc-800/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
        >
          {orderedGenres.map((genreKey) => {
            const isActive = selectedRadioGenre === genreKey;
            return (
              <button
                key={`sheet-station-${genreKey}`}
                type="button"
                onClick={() => onSelectGenre(genreKey)}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors border cursor-pointer ${
                  isActive
                    ? `${theme.primaryBg} ${theme.border}`
                    : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700'
                }`}
              >
                {genreKey === ALL_MIX_GENRE_KEY
                  ? 'All Mix'
                  : RADIO_PLAYLISTS[genreKey].name}
              </button>
            );
          })}
        </div>

        {/* Now Playing, Inline Artist / Follow / Like / Share, Scrub Bar & Compact Transport */}
        <div className="px-3.5 py-2 space-y-1.5 shrink-0 bg-[#0d0f17]/70">
          {/* Active track info + inline Artist Profile / Follow / Like / Share */}
          <div className="flex items-start gap-2.5">
            <div className="w-11 h-11 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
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
                <Disc className={`w-4 h-4 ${theme.text}`} />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-xs sm:text-sm font-semibold text-white truncate leading-tight">
                {currentTrack?.title || 'Loading station tracks...'}
              </h3>
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                <p className="text-[11px] text-zinc-400 truncate">
                  {parsedArtistName || currentTrack?.author || stationName}
                </p>
                {playCount > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-zinc-500 shrink-0">
                    · {playCount} {playCount === 1 ? 'play' : 'plays'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                {matchedBandProfile ? (
                  <>
                    <button
                      type="button"
                      onClick={onOpenMatchedProfile}
                      className="h-7 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[11px] font-medium text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <User className={`w-3 h-3 ${theme.text} shrink-0`} />
                      <span className="truncate max-w-[120px]">{matchedBandProfile.name}</span>
                    </button>

                    <button
                      type="button"
                      onClick={onToggleFollowMatched}
                      className={`h-7 px-2 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                        isFollowingMatched
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : `${theme.softBg} ${theme.softBorder}`
                      }`}
                    >
                      {isFollowingMatched ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400 shrink-0" />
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
                  <span className="h-7 px-2 rounded-lg bg-zinc-900/80 border border-zinc-800/80 text-[11px] font-medium text-zinc-300 inline-flex items-center gap-1 max-w-[155px]">
                    <User className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span className="truncate">{parsedArtistName}</span>
                  </span>
                ) : null}

                {/* Like / Heart toggle with count */}
                {onToggleLike && (
                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={onToggleLike}
                    aria-label={isLiked ? 'Unlike track' : 'Like track'}
                    aria-pressed={isLiked}
                    className={`h-7 px-2 rounded-lg border text-[11px] font-medium disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors ${
                      isLiked
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-zinc-900/80 border-zinc-800 text-zinc-300 hover:text-rose-200 hover:border-rose-500/40'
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
                  className={`h-7 px-2 rounded-lg border text-[11px] font-medium ${theme.softBg} ${theme.softBorder} disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors`}
                >
                  <Share2 className={`w-3 h-3 ${theme.textBright} shrink-0`} />
                  <span>Share</span>
                </button>
              </div>
            </div>
          </div>

          {/* Contextual playback error recovery OR Scrub Bar (h-8 touch target) */}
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

          {/* Compact Primary Transport Row: Shuffle, Prev, Play/Pause, Next */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1 flex-1 justify-center sm:justify-start">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                aria-pressed={isShuffle}
                className={`min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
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
                className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onTogglePlayPause}
                disabled={playlistVideos.length === 0}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 cursor-pointer mx-1 ${theme.playButton}`}
              >
                {isPlaying ? (
                  <Pause className={`w-4 h-4 ${theme.playIcon}`} />
                ) : (
                  <Play className={`w-4 h-4 ml-0.5 ${theme.playIcon}`} />
                )}
              </button>

              <button
                type="button"
                onClick={onNextSong}
                disabled={playlistVideos.length === 0}
                aria-label="Next track"
                className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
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
