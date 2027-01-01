import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Radio,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ExternalLink,
  SlidersHorizontal,
} from 'lucide-react';
import {
  useSceneRadioPlayer,
  extractBandNameFromTrack,
  getRoleAccentTheme,
  type RadioTrack,
  type SceneRadioPlayerProps,
} from './useSceneRadioPlayer';
import { useNexusRadioPlayer } from './useNexusRadioPlayer';
import {
  readSavedRadioMode,
  shouldShowNexusRadioTab,
  writeSavedRadioMode,
  type RadioPlayerMode,
} from './nexusRadioTypes';
import { SceneRadioDock } from './SceneRadioDock';
import { SceneRadioSheet } from './SceneRadioSheet';

export { extractBandNameFromTrack, getRoleAccentTheme, type SceneRadioPlayerProps };

export const SceneRadioPlayer: React.FC<SceneRadioPlayerProps> = (props) => {
  const radio = useSceneRadioPlayer(props);
  const videoSlotRef = useRef<HTMLDivElement | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const [videoOverlayVisible, setVideoOverlayVisible] = useState(false);
  const [nativeYtControls, setNativeYtControls] = useState(false);
  const [videoSlotRect, setVideoSlotRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);

  const [activeMode, setActiveMode] = useState<RadioPlayerMode>(() =>
    readSavedRadioMode(radio.effectiveUserId)
  );

  // Reload saved mode preference when authenticated user changes
  useEffect(() => {
    setActiveMode(readSavedRadioMode(radio.effectiveUserId));
  }, [radio.effectiveUserId]);

  const nexusRadio = useNexusRadioPlayer({
    isActiveMode: activeMode === 'nexus_radio',
    userId: radio.effectiveUserId,
    volume: radio.radioVolume,
    triggerNotification: props.triggerNotification,
  });

  const showNexusRadioTab = useMemo(
    () =>
      shouldShowNexusRadioTab({
        verifiedBandCount: nexusRadio.verifiedBandCount,
        userHandle: radio.effectiveUserHandle,
      }),
    [nexusRadio.verifiedBandCount, radio.effectiveUserHandle]
  );

  const effectiveMode: RadioPlayerMode =
    showNexusRadioTab && activeMode === 'nexus_radio' ? 'nexus_radio' : 'video_vault';

  const handleSelectMode = useCallback(
    (nextMode: RadioPlayerMode) => {
      if (nextMode === 'nexus_radio' && !showNexusRadioTab) return;
      if (nextMode === effectiveMode) return;

      if (nextMode === 'nexus_radio') {
        radio.pauseVideoVault();
        radio.setShowVideo(false);
      } else {
        nexusRadio.pausePlayback();
      }

      setActiveMode(nextMode);
      writeSavedRadioMode(nextMode, radio.effectiveUserId);
    },
    [effectiveMode, showNexusRadioTab, radio, nexusRadio]
  );

  const clearOverlayTimer = () => {
    if (overlayTimerRef.current !== null) {
      window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
  };

  const revealVideoOverlayTemporarily = () => {
    setVideoOverlayVisible(true);
    clearOverlayTimer();
    if (radio.sceneRadioPlaying) {
      overlayTimerRef.current = window.setTimeout(() => {
        setVideoOverlayVisible(false);
        overlayTimerRef.current = null;
      }, 2600);
    }
  };

  useEffect(() => {
    return () => clearOverlayTimer();
  }, []);

  // Align permanent offscreen #youtube-radio-player host flush inside the inline video slot when Clip is visible
  useEffect(() => {
    if (
      effectiveMode !== 'video_vault' ||
      !(radio.showSceneRadio && radio.isRadioExpanded && radio.showVideo)
    ) {
      setVideoSlotRect(null);
      setVideoOverlayVisible(false);
      setNativeYtControls(false);
      clearOverlayTimer();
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
  }, [effectiveMode, radio.showSceneRadio, radio.isRadioExpanded, radio.showVideo]);

  useEffect(() => {
    if (!radio.sceneRadioPlaying) {
      clearOverlayTimer();
    } else if (videoOverlayVisible) {
      clearOverlayTimer();
      overlayTimerRef.current = window.setTimeout(() => {
        setVideoOverlayVisible(false);
        overlayTimerRef.current = null;
      }, 2200);
    }
  }, [radio.sceneRadioPlaying]);

  const isVideoMountedInline = Boolean(
    effectiveMode === 'video_vault' &&
      radio.showSceneRadio &&
      radio.isRadioExpanded &&
      radio.showVideo &&
      videoSlotRect
  );
  const showCompactOverlayControls =
    !nativeYtControls && (!radio.sceneRadioPlaying || videoOverlayVisible);

  // Build dock view model for whichever mode is active (shared pill & dock chrome)
  const dockTrack: RadioTrack | null =
    effectiveMode === 'nexus_radio'
      ? nexusRadio.currentTrack
        ? {
            videoId: nexusRadio.currentTrack.id,
            title: `${nexusRadio.currentTrack.bandName} — ${nexusRadio.currentTrack.title}`,
            author: nexusRadio.currentTrack.bandName,
            thumbnailUrl: nexusRadio.currentTrack.artworkUrl || undefined,
          }
        : null
      : radio.currentTrack;

  const dockStationName =
    effectiveMode === 'nexus_radio'
      ? `Nexus Radio${nexusRadio.currentTrack?.releaseTitle ? ` · ${nexusRadio.currentTrack.releaseTitle}` : ''}`
      : radio.activeStation?.name || 'Scene Radio';

  const handleHideRadioAll = useCallback(() => {
    nexusRadio.pausePlayback();
    radio.handleHideRadio();
  }, [nexusRadio, radio]);

  return (
    <>
      {/*
        PERMANENT NATIVE HTML5 AUDIO HOST FOR NEXUS RADIO
        Never unmounted so verified band audio persists smoothly across expand/collapse and portal switches.
      */}
      <audio
        ref={nexusRadio.audioRef}
        preload="metadata"
        playsInline
        data-nexus-radio-audio="true"
        onTimeUpdate={nexusRadio.handleAudioTimeUpdate}
        onLoadedMetadata={nexusRadio.handleAudioLoadedMetadata}
        onEnded={nexusRadio.handleAudioEnded}
        onError={nexusRadio.handleAudioError}
        className="hidden"
      />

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
          className={`w-full h-full bg-black ${
            isVideoMountedInline && !nativeYtControls ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        />

        {/* Compact Obsidian Tap-Shield Overlay (replaces oversized YouTube touch chrome & wires Prev/Next to app queue) */}
        {isVideoMountedInline && (
          <>
            {!nativeYtControls && (
              <div
                data-video-overlay-shield="true"
                onClick={() => {
                  if (showCompactOverlayControls && radio.sceneRadioPlaying) {
                    setVideoOverlayVisible(false);
                    clearOverlayTimer();
                  } else {
                    revealVideoOverlayTemporarily();
                  }
                }}
                className={`absolute inset-0 flex items-center justify-center transition-colors ${
                  showCompactOverlayControls ? 'bg-black/35' : 'bg-transparent'
                }`}
              >
                {showCompactOverlayControls && (
                  <div
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-full bg-[#090a0f]/80 border border-zinc-700/70 backdrop-blur-md shadow-lg"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        radio.handlePrevSong();
                        revealVideoOverlayTemporarily();
                      }}
                      aria-label="Previous video track"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-100 hover:bg-zinc-800/90 active:scale-95 transition cursor-pointer"
                    >
                      <SkipBack className="w-4 h-4 fill-current" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        radio.togglePlayPause();
                        revealVideoOverlayTemporarily();
                      }}
                      aria-label={radio.sceneRadioPlaying ? 'Pause video' : 'Play video'}
                      className={`w-9 h-9 rounded-full ${radio.theme.playButton} flex items-center justify-center active:scale-95 transition cursor-pointer shadow-md`}
                    >
                      {radio.sceneRadioPlaying ? (
                        <Pause className={`w-4 h-4 ${radio.theme.playIcon}`} />
                      ) : (
                        <Play className={`w-4 h-4 ${radio.theme.playIcon} ml-0.5`} />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        radio.handleNextSong();
                        revealVideoOverlayTemporarily();
                      }}
                      aria-label="Next video track"
                      className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-100 hover:bg-zinc-800/90 active:scale-95 transition cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Minimal bottom-right utility pill: toggle native YT iframe controls & open on YouTube */}
            <div
              className="absolute bottom-1.5 right-1.5 flex items-center gap-1 z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  setNativeYtControls((prev) => !prev);
                  clearOverlayTimer();
                  setVideoOverlayVisible(false);
                }}
                aria-pressed={nativeYtControls}
                aria-label={
                  nativeYtControls ? 'Use compact app video controls' : 'Use native YouTube controls'
                }
                title={nativeYtControls ? 'Switch back to compact controls' : 'Enable native YouTube controls'}
                className={`h-6 px-2 rounded-md border text-[10px] font-medium flex items-center gap-1 backdrop-blur-md transition cursor-pointer ${
                  nativeYtControls
                    ? radio.theme.activeBadge
                    : 'bg-[#090a0f]/75 border-zinc-700/70 text-zinc-200 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                <span>{nativeYtControls ? 'App UI' : 'YT'}</span>
              </button>

              {radio.youtubeWatchUrl && (
                <a
                  href={radio.youtubeWatchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open video on YouTube"
                  title="Open on YouTube"
                  className="h-6 w-6 rounded-md bg-[#090a0f]/75 border border-zinc-700/70 text-zinc-200 hover:text-white flex items-center justify-center backdrop-blur-md transition"
                >
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </div>
          </>
        )}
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

      {/* Exclusively render EITHER Expanded Sheet OR Collapsed Dock/Mini-Pill — never both.
          Auto-hides while Clips view is active and restores automatically when leaving Clips. */}
      <AnimatePresence mode="wait">
        {radio.showSceneRadio && !radio.isHiddenForClips && radio.isRadioExpanded ? (
          <SceneRadioSheet
            key="scene-radio-sheet-shell"
            theme={radio.theme}
            activeMode={effectiveMode}
            showNexusRadioTab={showNexusRadioTab}
            onSelectMode={handleSelectMode}
            nexusRadioProps={{
              theme: radio.theme,
              tracks: nexusRadio.tracks,
              isLoadingCatalog: nexusRadio.isLoadingCatalog,
              currentIndex: nexusRadio.currentIndex,
              currentTrack: nexusRadio.currentTrack,
              isPlaying: nexusRadio.isPlaying,
              isShuffle: nexusRadio.isShuffle,
              searchQuery: nexusRadio.searchQuery,
              availableBands: nexusRadio.availableBands,
              selectedBandFilter: nexusRadio.selectedBandFilter,
              selectedSceneGenreFilter: nexusRadio.selectedSceneGenreFilter,
              currentTime: nexusRadio.currentTime,
              duration: nexusRadio.duration,
              radioVolume: radio.radioVolume,
              isLiked: nexusRadio.isLiked,
              likeCount: nexusRadio.likeCount,
              playCount: nexusRadio.playCount,
              playbackError: nexusRadio.playbackError,
              usingOfflineFallback: nexusRadio.usingOfflineFallback,
              onSearchChange: nexusRadio.setSearchQuery,
              onSelectBandFilter: nexusRadio.setSelectedBandFilter,
              onSelectSceneGenreFilter: nexusRadio.setSelectedSceneGenreFilter,
              onPlayBand: nexusRadio.handlePlayBand,
              onSelectTrack: nexusRadio.handleSelectTrack,
              onTogglePlayPause: nexusRadio.togglePlayPause,
              onRetryPlayback: nexusRadio.retryPlayback,
              onNextTrack: nexusRadio.handleNextTrack,
              onPrevTrack: nexusRadio.handlePrevTrack,
              onToggleShuffle: nexusRadio.toggleShuffle,
              onSeekStart: () => nexusRadio.setIsScrubbing(true),
              onSeekEnd: () => nexusRadio.setIsScrubbing(false),
              onSeek: nexusRadio.handleSeek,
              onVolumeChange: radio.handleRadioVolumeChange,
              onToggleMute: radio.handleToggleMute,
              onToggleLike: nexusRadio.handleToggleLike,
              onViewBand: nexusRadio.handleViewBand,
              onGoToRelease: nexusRadio.handleGoToRelease,
              onBuyTrack: nexusRadio.handleBuyTrack,
              onShareTrack: (trk) => {
                const target = trk || nexusRadio.currentTrack;
                if (!target) return;
                radio.handleShareTrackPost({
                  videoId: target.id,
                  title: `${target.bandName} — ${target.title}`,
                  author: target.bandName,
                  thumbnailUrl: target.artworkUrl,
                  audioUrl: target.audioUrl,
                });
              },
            }}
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
            autoSkipCountdown={radio.autoSkipCountdown}
            showVideo={radio.showVideo}
            searchPlaylistQuery={radio.searchPlaylistQuery}
            matchedBandProfile={radio.matchedBandProfile}
            isFollowingMatched={radio.isFollowingMatched}
            isLiked={radio.isCurrentTrackLiked}
            likeCount={radio.currentTrackLikeCount}
            playCount={radio.currentTrackPlayCount}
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
            onToggleLike={radio.handleToggleLikeTrack}
            onToggleFollowMatched={radio.handleToggleFollowMatched}
            onOpenMatchedProfile={radio.handleOpenMatchedProfile}
            onOpenOnYoutube={radio.handleOpenRestrictedOnYoutube}
            onTuckToMiniPill={radio.handleTuckToMiniPill}
            onHideRadio={handleHideRadioAll}
            onRequestBatteryExemption={radio.requestBatteryExemption}
          />
        ) : radio.showSceneRadio && !radio.isHiddenForClips ? (
          <SceneRadioDock
            key="scene-radio-dock-shell"
            activeMode={effectiveMode}
            hiddenForClips={radio.isHiddenForClips}
            isAutoTucked={radio.isAutoTucked}
            isSocialPortal={radio.isSocialPortal}
            traysHiddenOnMobile={radio.traysHiddenOnMobile}
            isPlaying={
              effectiveMode === 'nexus_radio' ? nexusRadio.isPlaying : radio.sceneRadioPlaying
            }
            stationName={dockStationName}
            currentTrack={dockTrack}
            hasTracks={
              effectiveMode === 'nexus_radio'
                ? nexusRadio.tracks.length > 0
                : radio.playlistVideos.length > 0
            }
            currentTime={
              effectiveMode === 'nexus_radio' ? nexusRadio.currentTime : radio.currentTime
            }
            duration={
              effectiveMode === 'nexus_radio' ? nexusRadio.duration : radio.duration
            }
            radioVolume={radio.radioVolume}
            theme={radio.theme}
            userId={radio.effectiveUserId}
            isLiked={
              effectiveMode === 'nexus_radio' ? nexusRadio.isLiked : radio.isCurrentTrackLiked
            }
            onToggleLike={
              effectiveMode === 'nexus_radio'
                ? nexusRadio.handleToggleLike
                : radio.handleToggleLikeTrack
            }
            onTogglePlayPause={
              effectiveMode === 'nexus_radio'
                ? nexusRadio.togglePlayPause
                : radio.togglePlayPause
            }
            onNextSong={
              effectiveMode === 'nexus_radio' ? nexusRadio.handleNextTrack : radio.handleNextSong
            }
            onExpandSheet={() => radio.setIsRadioExpanded(true)}
            onRestoreFromPill={radio.handleRestoreFromPill}
            onDismiss={handleHideRadioAll}
            onVolumeChange={radio.handleRadioVolumeChange}
            onToggleMute={radio.handleToggleMute}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
};
