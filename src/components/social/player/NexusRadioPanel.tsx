import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Heart,
  User,
  Disc3,
  Search,
  X,
  Volume2,
  VolumeX,
  Radio,
  BadgeCheck,
  Music2,
} from 'lucide-react';
import { formatRadioTime, type RoleAccentTheme } from './useSceneRadioPlayer';
import type { NexusRadioTrack } from './nexusRadioTypes';

export interface NexusRadioPanelProps {
  theme: RoleAccentTheme;
  tracks: NexusRadioTrack[];
  currentIndex: number;
  currentTrack: NexusRadioTrack | null;
  isPlaying: boolean;
  isShuffle: boolean;
  searchQuery: string;
  currentTime: number;
  duration: number;
  radioVolume: number;
  isLiked: boolean;
  likeCount: number;
  playCount: number;
  usingOfflineFallback?: boolean;
  onSearchChange: (val: string) => void;
  onSelectTrack: (track: NexusRadioTrack) => void;
  onTogglePlayPause: () => void;
  onNextTrack: () => void;
  onPrevTrack: () => void;
  onToggleShuffle: () => void;
  onSeekStart: () => void;
  onSeekEnd: () => void;
  onSeek: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onViewBand: (track?: NexusRadioTrack | null) => void;
  onGoToRelease: (track?: NexusRadioTrack | null) => void;
}

const VinylArtworkFallback: React.FC<{ size?: 'lg' | 'sm'; isSpinning?: boolean }> = ({
  size = 'lg',
  isSpinning = false,
}) => {
  const isLarge = size === 'lg';
  return (
    <div
      className="w-full h-full relative flex items-center justify-center bg-gradient-to-br from-[#101824] via-[#0c1118] to-[#080a0f]"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 80 80"
        className={`${isLarge ? 'w-14 h-14' : 'w-5 h-5'} text-emerald-400/80 ${
          isSpinning ? 'animate-[spin_9s_linear_infinite]' : ''
        }`}
        fill="none"
      >
        <circle cx="40" cy="40" r="35" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.5" />
        <circle cx="40" cy="40" r="27" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
        <circle cx="40" cy="40" r="19" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
        <circle cx="40" cy="40" r="11" fill="#10b981" fillOpacity="0.22" stroke="#34d399" strokeWidth="1.5" />
        <circle cx="40" cy="40" r="3" fill="#090a0f" />
      </svg>
    </div>
  );
};

interface QueueTrackArtworkProps {
  artworkUrl: string;
  alt: string;
  isActive: boolean;
  isPlaying: boolean;
}

const QueueTrackArtwork: React.FC<QueueTrackArtworkProps> = ({
  artworkUrl,
  alt,
  isActive,
  isPlaying,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [artworkUrl]);

  if (!artworkUrl || failed) {
    return <VinylArtworkFallback size="sm" isSpinning={isActive && isPlaying} />;
  }

  return (
    <img
      src={artworkUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
};

export const NexusRadioPanel: React.FC<NexusRadioPanelProps> = ({
  theme,
  tracks,
  currentIndex,
  currentTrack,
  isPlaying,
  isShuffle,
  searchQuery,
  currentTime,
  duration,
  radioVolume,
  isLiked,
  likeCount,
  playCount,
  usingOfflineFallback = false,
  onSearchChange,
  onSelectTrack,
  onTogglePlayPause,
  onNextTrack,
  onPrevTrack,
  onToggleShuffle,
  onSeekStart,
  onSeekEnd,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onViewBand,
  onGoToRelease,
}) => {
  const [heroArtFailed, setHeroArtFailed] = useState(false);

  useEffect(() => {
    setHeroArtFailed(false);
  }, [currentTrack?.id, currentTrack?.artworkUrl]);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tracks
      .map((track, idx) => ({ track, originalIndex: idx }))
      .filter(({ track }) => {
        if (!q) return true;
        return (
          track.title.toLowerCase().includes(q) ||
          track.bandName.toLowerCase().includes(q) ||
          track.releaseTitle.toLowerCase().includes(q) ||
          track.genreKey.toLowerCase().includes(q)
        );
      });
  }, [tracks, searchQuery]);

  const effectiveDuration = duration > 0 ? duration : currentTrack?.durationSec || 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  return (
    <div
      data-nexus-radio-panel="true"
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-gradient-to-b from-[#0b1116] via-[#090c11] to-[#090a0f]"
    >
      {/* Square Artwork Stage + Track / Release Info + Actions + Native Transport */}
      <div className="px-3.5 py-2.5 space-y-2 shrink-0 border-b border-emerald-500/15 bg-[#0c1118]/80">
        <div className="flex items-start gap-3">
          {/* Square Album / Release Artwork Frame with subtle ambient accent glow */}
          <div className="relative shrink-0">
            <div
              aria-hidden="true"
              className="absolute -inset-1 rounded-2xl blur-md opacity-45 pointer-events-none"
              style={{
                background: `radial-gradient(circle at 35% 35%, rgba(16, 185, 129, 0.45), ${theme.accentHex}33 65%, transparent 100%)`,
              }}
            />
            <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-[#090a0f] border border-emerald-400/25 overflow-hidden shadow-lg">
              {currentTrack?.artworkUrl && !heroArtFailed ? (
                <img
                  key={currentTrack.id}
                  src={currentTrack.artworkUrl}
                  alt={`${currentTrack.releaseTitle} cover artwork`}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroArtFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <VinylArtworkFallback size="lg" isSpinning={isPlaying} />
              )}
            </div>
          </div>

          {/* Track, Band, Release Metadata & Actions */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/90 leading-tight min-w-0">
              <Radio className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="font-medium truncate">
                {currentTrack?.genreKey || 'Verified Band Audio'}
              </span>
              {currentTrack?.verified && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-emerald-300 shrink-0">
                    <BadgeCheck className="w-3 h-3 text-emerald-400" />
                    <span>Verified</span>
                  </span>
                </>
              )}
              {usingOfflineFallback && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">
                    ·
                  </span>
                  <span className="text-zinc-400 shrink-0">Preview</span>
                </>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-semibold text-white truncate leading-snug mt-0.5">
              {currentTrack?.title || 'Select a Nexus Radio track'}
            </h3>

            <div className="flex items-center gap-1.5 text-xs text-zinc-300 mt-0.5 min-w-0">
              <span className="font-medium text-zinc-200 truncate">
                {currentTrack?.bandName || 'Nexus Artist'}
              </span>
              {currentTrack?.releaseTitle && (
                <>
                  <span aria-hidden="true" className="text-zinc-600 shrink-0">
                    ·
                  </span>
                  <span className="text-zinc-400 truncate">
                    {currentTrack.releaseTitle}
                  </span>
                </>
              )}
            </div>

            {playCount > 0 && (
              <p className="text-[10px] font-mono tabular-nums text-zinc-500 mt-0.5">
                {playCount} {playCount === 1 ? 'play' : 'plays'}
              </p>
            )}

            {/* Compact Release & Band Action Controls */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => onViewBand(currentTrack)}
                className="h-7 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[11px] font-medium text-zinc-100 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>View Band</span>
              </button>

              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => onGoToRelease(currentTrack)}
                className="h-7 px-2.5 rounded-lg bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-medium text-emerald-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Disc3 className="w-3 h-3 text-emerald-400 shrink-0" />
                <span>Go to Release</span>
              </button>

              <button
                type="button"
                disabled={!currentTrack}
                onClick={onToggleLike}
                aria-label={isLiked ? 'Unlike track' : 'Like track'}
                aria-pressed={isLiked}
                className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isLiked
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-zinc-900/90 border-zinc-800 text-zinc-300 hover:text-rose-200 hover:border-rose-500/40'
                }`}
              >
                <Heart
                  className={`w-3 h-3 shrink-0 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`}
                />
                <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Native Audio Scrub Bar & Elapsed / Duration Timers */}
        <div>
          <div className="relative w-full h-6 flex items-center">
            <input
              type="range"
              min={0}
              max={effectiveDuration > 0 ? effectiveDuration : 100}
              step={0.5}
              value={Math.min(currentTime, effectiveDuration || 100)}
              aria-label="Seek Nexus Radio track position"
              onMouseDown={onSeekStart}
              onMouseUp={onSeekEnd}
              onTouchStart={onSeekStart}
              onTouchEnd={onSeekEnd}
              onChange={onSeek}
              className="w-full h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-emerald-400 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:active:scale-110 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-emerald-400 [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
              style={{
                accentColor: '#10b981',
                background: `linear-gradient(to right, #10b981 0%, #34d399 ${progressPct}%, #27272a ${progressPct}%, #27272a 100%)`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400 leading-none">
            <span className="text-emerald-300">{formatRadioTime(currentTime)}</span>
            <span>{formatRadioTime(effectiveDuration)}</span>
          </div>
        </div>

        {/* Native Audio Transport Row */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1 flex-1 justify-center sm:justify-start">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={isShuffle ? 'Disable shuffle' : 'Enable shuffle'}
              aria-pressed={isShuffle}
              className={`min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                isShuffle
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/40'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900 border border-transparent'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrevTrack}
              disabled={tracks.length === 0}
              aria-label="Previous track"
              className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePlayPause}
              disabled={tracks.length === 0}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-10 h-10 rounded-full flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 cursor-pointer mx-1 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-[#05080a] shadow-lg shadow-emerald-950/60"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 ml-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNextTrack}
              disabled={tracks.length === 0}
              aria-label="Next track"
              className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Desktop Volume Slider */}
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
                <VolumeX className="w-4 h-4 text-emerald-400" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="100"
              value={radioVolume}
              onChange={onVolumeChange}
              aria-label="Volume"
              className="w-24 h-1.5 bg-zinc-800 rounded-full appearance-none cursor-pointer focus:outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-emerald-400 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-emerald-400 [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white"
              style={{
                accentColor: '#10b981',
                background: `linear-gradient(to right, #10b981 0%, #34d399 ${radioVolume}%, #27272a ${radioVolume}%, #27272a 100%)`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Verified Queue Header + Search */}
      <div className="px-3.5 pt-2 pb-1.5 space-y-1.5 shrink-0 border-b border-zinc-800/70">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-zinc-300 tracking-wide uppercase">
            Verified Queue
          </span>
          <span className="text-[11px] font-mono tabular-nums text-zinc-400">
            {tracks.length > 0 ? `${Math.min(currentIndex + 1, tracks.length)} / ${tracks.length}` : '0 / 0'}
          </span>
        </div>

        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter verified tracks, bands, or releases..."
            aria-label="Filter Nexus Radio queue"
            className="w-full h-8 bg-zinc-900/90 border border-zinc-800 focus:border-emerald-400/50 rounded-lg pl-8 pr-8 text-xs text-white placeholder-zinc-500 outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear Nexus Radio queue search"
              className="absolute right-1.5 w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Compact Verified Queue Rows */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5 custom-scrollbar">
        {filteredTracks.length === 0 ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-zinc-500">
            <Music2 className="w-5 h-5" />
            <span className="text-xs">No matching verified tracks</span>
          </div>
        ) : (
          filteredTracks.map(({ track, originalIndex }) => {
            const isActive = originalIndex === currentIndex;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track)}
                className={`w-full min-h-[44px] px-2 py-1.5 rounded-lg flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/12 border border-emerald-400/35'
                    : 'border border-transparent hover:bg-zinc-900/70'
                }`}
              >
                <div className="w-8 h-8 rounded-md bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0">
                  <QueueTrackArtwork
                    artworkUrl={track.artworkUrl}
                    alt={`${track.releaseTitle} cover`}
                    isActive={isActive}
                    isPlaying={isPlaying}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[11px] font-semibold truncate leading-tight ${
                      isActive ? 'text-emerald-300' : 'text-zinc-100'
                    }`}
                  >
                    {track.title}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate leading-tight mt-0.5">
                    {track.bandName} · {track.releaseTitle}
                  </p>
                </div>

                <span className="text-[10px] font-mono tabular-nums text-zinc-500 shrink-0 pl-1">
                  {formatRadioTime(track.durationSec)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
