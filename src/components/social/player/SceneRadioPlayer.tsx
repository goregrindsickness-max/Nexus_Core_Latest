import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Radio } from 'lucide-react';
import {
  useSceneRadioPlayer,
  extractBandNameFromTrack,
  getRoleAccentTheme,
  type SceneRadioPlayerProps,
} from './useSceneRadioPlayer';
import { SceneRadioDock } from './SceneRadioDock';
import { SceneRadioSheet } from './SceneRadioSheet';

export { extractBandNameFromTrack, getRoleAccentTheme, type SceneRadioPlayerProps };

export const SceneRadioPlayer: React.FC<SceneRadioPlayerProps> = (props) => {
  const radio = useSceneRadioPlayer(props);
  const videoSlotRef = useRef<HTMLDivElement | null>(null);
  const [videoSlotRect, setVideoSlotRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  // Align permanent offscreen #youtube-radio-player host flush inside the inline video slot when Clip is visible
  useEffect(() => {
    if (!(radio.showSceneRadio && radio.isRadioExpanded && radio.showVideo)) {
      setVideoSlotRect(null);
      return;
    }

    const measure = () => {
      const el = videoSlotRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setVideoSlotRect({
          top: Math.round(rect.top),
          left: Math.round(rect.left),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const settleTimer = window.setTimeout(measure, 260);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && videoSlotRef.current) {
      observer = new ResizeObserver(measure);
      observer.observe(videoSlotRef.current);
    }

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [radio.showSceneRadio, radio.isRadioExpanded, radio.showVideo]);

  const isVideoMountedInline = Boolean(
    radio.showSceneRadio && radio.isRadioExpanded && radio.showVideo && videoSlotRect
  );

  return (
    <>
      {/*
        PERMANENT ROOT YOUTUBE HOST ELEMENT
        Never unmounted so audio continues smoothly across expand/collapse and portal switches.
        When Clip is active inside the expanded sheet, aligns flush to the inline videoSlotRef rect.
        Otherwise parks offscreen at 200x200 so YouTube does not throttle 0x0 iframe audio.
      */}
      <div
        data-scene-radio="true"
        aria-hidden={!isVideoMountedInline}
        style={
          isVideoMountedInline && videoSlotRect
            ? {
                top: `${videoSlotRect.top}px`,
                left: `${videoSlotRect.left}px`,
                width: `${videoSlotRect.width}px`,
                height: `${videoSlotRect.height}px`,
              }
            : undefined
        }
        className={
          isVideoMountedInline
            ? 'fixed z-[9999] rounded-2xl overflow-hidden bg-black pointer-events-auto'
            : 'fixed left-[-9999px] top-[-9999px] w-[200px] h-[200px] opacity-0 pointer-events-none'
        }
      >
        <div
          id="youtube-radio-player"
          data-scene-radio="true"
          className="w-full h-full bg-black pointer-events-auto"
        />
      </div>

      {/* Pause Toast */}
      <AnimatePresence>
        {radio.pauseToastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16 }}
            className={`fixed bottom-20 sm:bottom-24 left-1/2 -translate-x-1/2 z-[100000] pointer-events-none px-4 py-2 rounded-full bg-[#090a0f]/95 border ${radio.theme.border} text-zinc-100 text-xs font-medium shadow-xl flex items-center gap-2 backdrop-blur-xl`}
          >
            <Radio className={`w-3.5 h-3.5 ${radio.theme.text} shrink-0`} />
            <span>{radio.pauseToastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Exclusively render EITHER Expanded Sheet OR Collapsed Dock/Mini-Pill — never both */}
      <AnimatePresence mode="wait">
        {radio.showSceneRadio && radio.isRadioExpanded ? (
          <SceneRadioSheet
            key="scene-radio-sheet-shell"
            theme={radio.theme}
            isPlaying={radio.sceneRadioPlaying}
            selectedRadioGenre={radio.selectedRadioGenre}
            stationName={radio.activeStation?.name || 'Scene Radio'}
            playlistVideos={radio.playlistVideos}
            currentVideoIndex={radio.currentVideoIndex}
            currentTrack={radio.currentTrack}
            parsedArtistName={radio.parsedArtistName}
            youtubeWatchUrl={radio.youtubeWatchUrl}
            isLoadingPlaylist={radio.isLoadingPlaylist}
            radioPlayerError={radio.radioPlayerError}
            showVideo={radio.showVideo}
            searchPlaylistQuery={radio.searchPlaylistQuery}
            matchedBandProfile={radio.matchedBandProfile}
            isFollowingMatched={radio.isFollowingMatched}
            currentTime={radio.currentTime}
            duration={radio.duration}
            radioVolume={radio.radioVolume}
            isShuffle={radio.isShuffle}
            isNativeAndroid={radio.isNativeAndroid}
            videoSlotRef={videoSlotRef}
            onCloseSheet={() => {
              radio.setShowVideo(false);
              radio.setIsRadioExpanded(false);
            }}
            onToggleVideo={() => radio.setShowVideo((prev) => !prev)}
            onSelectGenre={radio.handleSelectGenre}
            onTogglePlayPause={radio.togglePlayPause}
            onNextSong={radio.handleNextSong}
            onPrevSong={radio.handlePrevSong}
            onToggleShuffle={radio.toggleShuffleMode}
            onSeekStart={() => radio.setIsScrubbing(true)}
            onSeekEnd={() => radio.setIsScrubbing(false)}
            onSeek={radio.handleSeek}
            onVolumeChange={radio.handleRadioVolumeChange}
            onToggleMute={radio.handleToggleMute}
            onSearchChange={radio.setSearchPlaylistQuery}
            onSelectTrack={radio.handleSelectSpecificTrack}
            onShareTrack={() => radio.handleShareTrackPost(radio.currentTrack)}
            onToggleFollowMatched={radio.handleToggleFollowMatched}
            onOpenMatchedProfile={radio.handleOpenMatchedProfile}
            onTuckToMiniPill={radio.handleTuckToMiniPill}
            onHideRadio={radio.handleHideRadio}
            onRequestBatteryExemption={radio.requestBatteryExemption}
          />
        ) : radio.showSceneRadio ? (
          <SceneRadioDock
            key="scene-radio-dock-shell"
            isAutoTucked={radio.isAutoTucked}
            isSocialPortal={radio.isSocialPortal}
            traysHiddenOnMobile={radio.traysHiddenOnMobile}
            isPlaying={radio.sceneRadioPlaying}
            stationName={radio.activeStation?.name || 'Scene Radio'}
            currentTrack={radio.currentTrack}
            hasTracks={radio.playlistVideos.length > 0}
            currentTime={radio.currentTime}
            duration={radio.duration}
            radioVolume={radio.radioVolume}
            theme={radio.theme}
            onTogglePlayPause={radio.togglePlayPause}
            onNextSong={radio.handleNextSong}
            onExpandSheet={() => radio.setIsRadioExpanded(true)}
            onRestoreFromPill={radio.handleRestoreFromPill}
            onVolumeChange={radio.handleRadioVolumeChange}
            onToggleMute={radio.handleToggleMute}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
};
