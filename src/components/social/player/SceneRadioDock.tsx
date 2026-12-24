import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Play,
  Pause,
  SkipForward,
  ChevronUp,
  Disc,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  formatRadioTime,
  type RadioTrack,
  type RoleAccentTheme,
} from './useSceneRadioPlayer';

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
  onTogglePlayPause: () => void;
  onNextSong: () => void;
  onExpandSheet: () => void;
  onRestoreFromPill: () => void;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onToggleMute: () => void;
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
  onTogglePlayPause,
  onNextSong,
  onExpandSheet,
  onRestoreFromPill,
  onVolumeChange,
  onToggleMute,
}) => {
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

  const trackTitle = hasTracks
    ? currentTrack?.title || 'Loading track...'
    : stationName || 'Scene Radio';

  if (isAutoTucked) {
    // Positioned bottom-left so it never collides with right-anchored FloatingChatHead / FloatingCartBubble.
    // On non-Social portals, sits safely above AppNavigationBar (~64px + 12px bottom offset).
    const verticalClearance = isSocialPortal
      ? 'bottom-[calc(0.9rem+env(safe-area-inset-bottom))]'
      : 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]';

    return (
      <motion.div
        key="scene-radio-tucked-pill"
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 20, opacity: 0 }}
        transition={{ duration: 0.18 }}
        className={`fixed ${verticalClearance} left-3 sm:left-5 z-[9995] max-w-[240px] sm:max-w-[290px] rounded-full bg-[#090a0f]/95 backdrop-blur-xl border ${theme.border} shadow-[0_8px_28px_rgba(0,0,0,0.85)] flex items-center gap-1.5 pl-1.5 pr-2 py-1`}
      >
        {/* Inline Play / Pause */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePlayPause();
          }}
          aria-label={isPlaying ? 'Pause Scene Radio' : 'Play Scene Radio'}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer ${theme.playButton}`}
        >
          {isPlaying ? (
            <Pause className={`w-3.5 h-3.5 ${theme.playIcon}`} />
          ) : (
            <Play className={`w-3.5 h-3.5 ml-0.5 ${theme.playIcon}`} />
          )}
        </button>

        {/* Track info + Expand */}
        <button
          type="button"
          onClick={onRestoreFromPill}
          aria-label="Expand Scene Radio"
          className="flex-1 min-w-0 flex items-center gap-2 py-1 pr-1 text-left cursor-pointer group"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isPlaying ? theme.dotBg : 'bg-zinc-600'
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
      </motion.div>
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
      className={`fixed ${
        isSocialPortal
          ? 'bottom-0 pb-[env(safe-area-inset-bottom)]'
          : 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))]'
      } left-0 right-0 z-[9990] w-full bg-[#090a0f]/95 backdrop-blur-xl border-t ${theme.border} shadow-[0_-6px_28px_rgba(0,0,0,0.85)] transition-all duration-200 ${
        traysHiddenOnMobile
          ? 'pointer-events-none opacity-0 translate-y-16'
          : 'opacity-100 translate-y-0'
      }`}
    >
      {/* Thin top progress indicator */}
      <div className="w-full h-[2px] bg-zinc-900 overflow-hidden">
        <div
          className={`h-full bg-gradient-to-r ${theme.progressFromTo} transition-[width] duration-300`}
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
          <div className={`w-10 h-10 rounded-lg bg-zinc-900 border border-zinc-800 ${theme.hoverBorder} flex items-center justify-center shrink-0 overflow-hidden transition-colors`}>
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

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isPlaying ? theme.dotBg : 'bg-zinc-600'
                }`}
              />
              <span className={`text-[11px] font-medium ${theme.text} truncate`}>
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
            style={{ accentColor: theme.accentHex }}
          />
        </div>

        {/* Right mobile targets: Play/Pause, Next, Expand */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {/* Target 2: Play / Pause */}
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pause Scene Radio' : 'Play Scene Radio'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
          >
            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-95 ${theme.playButton}`}
            >
              {isPlaying ? (
                <Pause className={`w-4 h-4 ${theme.playIcon}`} />
              ) : (
                <Play className={`w-4 h-4 ml-0.5 ${theme.playIcon}`} />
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
