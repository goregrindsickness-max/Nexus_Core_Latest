import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  PlayCircle,
  Music,
  Heart,
  MessageSquare,
  Share2,
  Trash2,
  Sparkles,
  Eye,
  RefreshCw,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Loader2,
  AlertCircle,
  Bookmark,
  Flame,
  Gauge,
  Zap,
  Ticket,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useModalStore } from '../../../store/useModalStore';
import { requestPauseSceneRadio } from '../utils/mediaPlaybackCoordinator';
import { isProfileFollowedGlobally, saveFollowStateGlobally } from '../../../utils/followSyncService';
import { ClipPinnedAttachmentInput } from '../modals/UploadClipModal';
import {
  resolveClipVideoPlaybackUrl,
  trackRealClipView,
  SCENE_PERFORMANCE_VIDEOS,
  isGhostOrDeletedClip,
  markClipDeleted,
  isClipOwnedByActiveIdentity,
} from '../utils/clipsPersistenceService';
import { extractYouTubeId } from '../utils/postSyncUtils';
import { PHOTO_PIT_FALLBACK_SVG } from '../../../utils/imageFallbacks';
import {
  ClipItem,
  formatSeconds,
  getCreatorInitials,
} from './clipsTypesAndData';

export interface SingleClipPlayerCardProps {
  clip: ClipItem;
  index: number;
  isActive: boolean;
  isAdjacent: boolean;
  isMuted: boolean;
  playbackRate: number;
  isBookmarked: boolean;
  isRsvped: boolean;
  isPinnedDismissed: boolean;
  onToggleDismissPinned: (clipId: any) => void;
  resolvedAvatarUrl?: string;
  defaultClips: ClipItem[];
  onToggleMute: () => void;
  onForceMute: () => void;
  onCyclePlaybackRate: () => void;
  onToggleBookmark: (clipId: any) => void;
  onOpenPinnedAttachment: (clip: ClipItem) => void;
  onSelectTagFilter: (tag: string) => void;
  onSelectAudioFilter: (audioName: string) => void;
  onTimeUpdateSec?: (sec: number) => void;
  seekRequest?: { clipId: any; seconds: number; nonce: number } | null;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  onSelectProfile?: (userPayload: any) => void;
  handleLikeClip: (clipId: any, forceLike?: boolean) => void;
  setActiveClipComments: (clipId: any) => void;
  setActiveClipShare: (clipId: any) => void;
  setActiveClipMetrics: (clipId: any) => void;
  deleteClip?: (id: any) => Promise<void>;
  setClips: React.Dispatch<React.SetStateAction<ClipItem[]>>;
  onEditClipTags?: (clip: ClipItem) => void;
}

export const SingleClipPlayerCard: React.FC<SingleClipPlayerCardProps> = ({
  clip,
  index,
  isActive,
  isMuted,
  playbackRate,
  isBookmarked,
  isRsvped,
  isPinnedDismissed,
  onToggleDismissPinned,
  resolvedAvatarUrl,
  defaultClips,
  onToggleMute,
  onForceMute,
  onCyclePlaybackRate,
  onToggleBookmark,
  onOpenPinnedAttachment,
  onSelectTagFilter,
  onSelectAudioFilter,
  onTimeUpdateSec,
  seekRequest,
  userProfile,
  activeBand,
  portalRole,
  onSelectProfile,
  handleLikeClip,
  setActiveClipComments,
  setActiveClipShare,
  setActiveClipMetrics,
  deleteClip,
  setClips,
  onEditClipTags,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [hasError, setHasError] = useState<boolean>(false);
  const [avatarLoadError, setAvatarLoadError] = useState<boolean>(false);
  const [currentSrc, setCurrentSrc] = useState<string>(clip.videoUrl || (clip as any).video_url || '');
  const [progress, setProgress] = useState<number>(0);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [playPauseAnim, setPlayPauseAnim] = useState<'play' | 'pause' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [doubleTapBursts, setDoubleTapBursts] = useState<{ id: number; x: number; y: number }[]>([]);
  const animTimeoutRef = useRef<any>(null);
  const singleTapTimerRef = useRef<any>(null);
  const lastTapTimeRef = useRef<number>(0);

  const ytId = extractYouTubeId(currentSrc);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [clip.id, resolvedAvatarUrl]);

  useEffect(() => {
    const rawUrl = clip.videoUrl || (clip as any).video_url || '';
    if (rawUrl) {
      setCurrentSrc(rawUrl);
      setHasError(false);
    }
  }, [clip.videoUrl, (clip as any).video_url]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, isActive]);

  useEffect(() => {
    if (
      seekRequest &&
      String(seekRequest.clipId) === String(clip.id) &&
      videoRef.current &&
      Number.isFinite(seekRequest.seconds)
    ) {
      try {
        videoRef.current.currentTime = Math.max(0, seekRequest.seconds);
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      } catch (_) {}
    }
  }, [seekRequest, clip.id]);

  // Pause SceneRadioPlayer when a YouTube clip becomes active and track view
  useEffect(() => {
    if (isActive && ytId) {
      requestPauseSceneRadio('clips_video_play');
      trackRealClipView(clip.id, clip.views, (newViews) => {
        setClips((prev) =>
          prev.map((c) =>
            c.id === clip.id ? { ...c, views: newViews, views_count: newViews } : c
          )
        );
      });
    }
  }, [isActive, ytId, clip.id]);

  // Autoplay / Pause management based on viewport intersection
  useEffect(() => {
    const video = videoRef.current;
    if (!video || ytId) return;

    if (isActive) {
      video.muted = isMuted;
      video.playbackRate = playbackRate;
      if (typeof clip.trimStartSec === 'number' && clip.trimStartSec > 0) {
        if (video.currentTime < clip.trimStartSec) {
          video.currentTime = clip.trimStartSec;
        }
      }
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsPlaying(true);
            setIsBuffering(false);
            setHasError(false);
            if (!video.muted && !isMuted) {
              requestPauseSceneRadio('clips_video_play');
            }
            trackRealClipView(clip.id, clip.views, (newViews) => {
              setClips((prev) =>
                prev.map((c) =>
                  c.id === clip.id ? { ...c, views: newViews, views_count: newViews } : c
                )
              );
            });
          })
          .catch(() => {
            if (!video.muted) {
              video.muted = true;
              onForceMute();
              video
                .play()
                .then(() => setIsPlaying(true))
                .catch(() => setIsPlaying(false));
            } else {
              setIsPlaying(false);
            }
          });
      }
    } else {
      video.pause();
      setIsPlaying(false);
    }
  }, [isActive, isMuted, currentSrc, clip.id, ytId]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
      if (isActive && !isMuted && !videoRef.current.paused) {
        requestPauseSceneRadio('clips_video_play');
      }
    }
  }, [isMuted, isActive]);

  const spawnBurstAt = (x: number, y: number) => {
    const burstId = Date.now() + Math.random();
    setDoubleTapBursts((prev) => [...prev, { id: burstId, x, y }]);
    setTimeout(() => {
      setDoubleTapBursts((prev) => prev.filter((b) => b.id !== burstId));
    }, 900);
  };

  const executeTogglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;

    if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);

    if (video.paused) {
      video.muted = isMuted;
      video
        .play()
        .then(() => {
          setIsPlaying(true);
          setPlayPauseAnim('play');
          if (!video.muted && !isMuted) {
            requestPauseSceneRadio('clips_video_play');
          }
          animTimeoutRef.current = setTimeout(() => setPlayPauseAnim(null), 650);
        })
        .catch(() => {});
    } else {
      video.pause();
      setIsPlaying(false);
      setPlayPauseAnim('pause');
      animTimeoutRef.current = setTimeout(() => setPlayPauseAnim(null), 650);
    }
  };

  const handleSurfaceTap = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const now = Date.now();
    const delta = now - lastTapTimeRef.current;

    if (delta > 0 && delta < 260) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      spawnBurstAt(e.clientX - rect.left, e.clientY - rect.top);
      if (!clip.hasLiked) {
        handleLikeClip(clip.id, true);
      }
      lastTapTimeRef.current = 0;
      return;
    }

    lastTapTimeRef.current = now;
    singleTapTimerRef.current = setTimeout(() => {
      executeTogglePlayPause();
      singleTapTimerRef.current = null;
    }, 240);
  };

  const handleScrubTimeline = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video || !video.duration || !Number.isFinite(video.duration)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * video.duration;
    video.currentTime = nextTime;
    setCurrentTimeSec(nextTime);
    setProgress(ratio * 100);
  };

  const handleJumpToBreakdown = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof clip.breakdownDropSec !== 'number') return;
    spawnBurstAt(180, 260);
    if (videoRef.current) {
      videoRef.current.currentTime = clip.breakdownDropSec;
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
      setCurrentTimeSec(clip.breakdownDropSec);
      if (videoRef.current.duration > 0) {
        setProgress((clip.breakdownDropSec / videoRef.current.duration) * 100);
      }
    }
  };

  const handleVideoError = async () => {
    setIsBuffering(false);
    try {
      let fallback = await resolveClipVideoPlaybackUrl(clip.id, currentSrc);
      if (!fallback || fallback === currentSrc || fallback.startsWith('blob:')) {
        const safeIdx = Math.abs(index) % SCENE_PERFORMANCE_VIDEOS.length;
        fallback = SCENE_PERFORMANCE_VIDEOS[safeIdx] || '';
      }

      const bandName = String(clip.band_name || clip.creator || clip.bandName || '').toLowerCase();
      if (bandName.includes('virulent') && fallback.includes('jQ26iMGJbW4')) {
        fallback = '';
      }

      if (fallback) {
        setCurrentSrc(fallback);
        setHasError(false);
        if (videoRef.current) {
          videoRef.current.src = fallback;
          videoRef.current.load();
          if (isActive) {
            videoRef.current.play().catch(() => {});
          }
        }
      } else {
        setHasError(true);
      }
    } catch {
      setHasError(true);
    }
  };

  const isOwner = isClipOwnedByActiveIdentity(clip, userProfile, activeBand, portalRole);

  const resolvedPinned: ClipPinnedAttachmentInput | undefined =
    clip.pinnedAttachment ||
    defaultClips.find((d) => String(d.id) === String(clip.id))?.pinnedAttachment;

  const resolvedBreakdownSec: number | undefined =
    typeof clip.breakdownDropSec === 'number'
      ? clip.breakdownDropSec
      : defaultClips.find((d) => String(d.id) === String(clip.id))?.breakdownDropSec;

  const effectiveDurationForMarker = durationSec > 0 ? durationSec : 24;
  const breakdownMarkerPct =
    typeof resolvedBreakdownSec === 'number'
      ? Math.max(4, Math.min(96, (resolvedBreakdownSec / effectiveDurationForMarker) * 100))
      : null;

  const ambientBackdropUrl =
    clip.thumbnailUrl ||
    (clip as any).thumbnail_url ||
    (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '') ||
    resolvedAvatarUrl ||
    '';

  return (
    <div
      className="h-full w-full shrink-0 snap-start snap-always relative flex items-center justify-center bg-[#090a0f] border-b border-zinc-900 group select-none overflow-hidden"
      data-clip-index={index}
    >
      {/* Video Content Container */}
      <div
        className="absolute inset-0 flex items-center justify-center bg-black overflow-hidden cursor-pointer"
        onClick={handleSurfaceTap}
      >
        {ambientBackdropUrl && (
          <div
            className="absolute inset-0 bg-cover bg-center scale-125 blur-2xl opacity-35 pointer-events-none"
            style={{ backgroundImage: `url('${ambientBackdropUrl}')` }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/95 pointer-events-none" />

        {ytId ? (
          <div className="relative w-full h-full flex items-center justify-center pb-14 overflow-hidden pointer-events-auto">
            {isActive ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&mute=${
                  isMuted ? 1 : 0
                }&loop=1&playlist=${ytId}&controls=1&modestbranding=1&rel=0&playsinline=1&enablejsapi=1`}
                className="w-full aspect-video max-h-[62%] object-cover rounded-lg shadow-[0_0_40px_rgba(0,0,0,0.85)] border border-[#00ffcc]/20"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                title={clip.title || clip.caption || 'Clip'}
              />
            ) : (
              <div className="relative w-full aspect-video max-h-[62%] rounded-lg overflow-hidden border border-white/10 bg-zinc-950 flex items-center justify-center">
                <img
                  src={clip.thumbnailUrl || (clip as any).thumbnail_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`}
                  alt={clip.title || clip.caption || 'Clip poster'}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover opacity-80"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                  <PlayCircle className="w-12 h-12 text-[#00ffcc] drop-shadow-[0_0_16px_rgba(0,255,204,0.6)]" />
                </div>
              </div>
            )}
          </div>
        ) : currentSrc && !currentSrc.match(/\.(jpg|jpeg|png|webp|gif|svg)$/i) ? (
          <>
            <video
              ref={videoRef}
              src={currentSrc}
              poster={clip.thumbnailUrl || (clip as any).thumbnail_url || undefined}
              className="w-full h-full object-contain sm:object-cover pb-12"
              loop
              playsInline
              preload={isActive ? 'metadata' : 'none'}
              onWaiting={() => setIsBuffering(true)}
              onLoadedMetadata={() => {
                const v = videoRef.current;
                if (v && Number.isFinite(v.duration)) {
                  setDurationSec(v.duration);
                  if (typeof clip.trimStartSec === 'number' && clip.trimStartSec > 0) {
                    v.currentTime = clip.trimStartSec;
                  }
                }
              }}
              onPlaying={() => {
                setIsBuffering(false);
                setIsPlaying(true);
                setHasError(false);
              }}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (v && v.duration > 0) {
                  if (
                    typeof clip.trimEndSec === 'number' &&
                    clip.trimEndSec > (clip.trimStartSec || 0) &&
                    v.currentTime >= clip.trimEndSec
                  ) {
                    v.currentTime = clip.trimStartSec || 0;
                  }
                  setCurrentTimeSec(v.currentTime);
                  setDurationSec(v.duration);
                  setProgress((v.currentTime / v.duration) * 100);
                  if (isActive && onTimeUpdateSec) {
                    onTimeUpdateSec(Math.floor(v.currentTime));
                  }
                }
              }}
              onError={handleVideoError}
            />
          </>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center bg-gradient-to-br from-[#090a0f] via-zinc-950 to-black">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-40 mix-blend-overlay"
              style={{
                backgroundImage: `url('${
                  currentSrc || ambientBackdropUrl || PHOTO_PIT_FALLBACK_SVG
                }')`,
              }}
            />
            <PlayCircle className="w-16 h-16 text-[#00ffcc]/80 drop-shadow-[0_0_20px_rgba(0,255,204,0.5)]" />
          </div>
        )}

        {/* Double-Tap Floating Reaction Bursts */}
        <AnimatePresence>
          {doubleTapBursts.map((b) => (
            <motion.div
              key={b.id}
              initial={{ scale: 0.3, opacity: 1, y: 0, rotate: -12 }}
              animate={{ scale: 1.45, opacity: 0, y: -70, rotate: 8 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.75, ease: 'easeOut' }}
              style={{ left: b.x - 28, top: b.y - 28 }}
              className="absolute z-40 pointer-events-none flex flex-col items-center"
            >
              <div className="w-14 h-14 rounded-full bg-rose-600/30 backdrop-blur-sm border border-rose-400/50 flex items-center justify-center shadow-[0_0_30px_rgba(244,63,94,0.8)]">
                <Flame className="w-8 h-8 text-rose-400 fill-rose-500" />
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest text-rose-300 mt-1 drop-shadow">
                🤘 Brutal!
              </span>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Buffering Spinner */}
        {isBuffering && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 pointer-events-none">
            <Loader2 className="w-10 h-10 text-rose-500 animate-spin drop-shadow-md" />
          </div>
        )}

        {/* Play / Pause Tap Feedback Icon Animation */}
        <AnimatePresence>
          {playPauseAnim && (
            <motion.div
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1.1, opacity: 1 }}
              exit={{ scale: 1.3, opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
            >
              <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-2xl">
                {playPauseAnim === 'play' ? (
                  <Play className="w-8 h-8 text-white fill-white ml-1" />
                ) : (
                  <Pause className="w-8 h-8 text-white fill-white" />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Playback Error Overlay */}
        {hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-4 text-center z-20 space-y-3">
            <AlertCircle className="w-10 h-10 text-rose-500" />
            <p className="text-xs text-zinc-300 max-w-[260px]">Stream connection interrupted.</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleVideoError();
              }}
              className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold uppercase transition-all shadow-lg cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Clip</span>
            </button>
          </div>
        )}

        {/* Top-Left Owner Studio Controls */}
        {isOwner && (
          <div className="absolute top-3 left-3 z-40 flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onEditClipTags) onEditClipTags(clip);
              }}
              className="px-2.5 py-1.5 rounded-full bg-black/65 hover:bg-zinc-900 backdrop-blur-md border border-white/15 hover:border-rose-500/50 text-zinc-200 hover:text-white transition-all flex items-center gap-1 cursor-pointer shadow"
              title="Edit clip details, breakdown & pinned item"
            >
              <Sparkles className="w-3 h-3 text-rose-400" />
              <span className="text-[10px] font-bold">Edit</span>
            </button>

            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  setTimeout(() => setConfirmDelete(false), 4000);
                  return;
                }
                setConfirmDelete(false);
                markClipDeleted(clip.id);
                if (deleteClip) {
                  await deleteClip(clip.id);
                } else {
                  setClips((prev) => {
                    const updated = prev.filter(
                      (c) =>
                        String(c.id).toLowerCase() !== String(clip.id).toLowerCase() &&
                        !isGhostOrDeletedClip(c)
                    );
                    try {
                      localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
                    } catch (_) {}
                    return updated;
                  });
                }
              }}
              className={`px-2.5 py-1.5 rounded-full backdrop-blur-md border transition-all flex items-center gap-1 cursor-pointer shadow ${
                confirmDelete
                  ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                  : 'bg-black/65 hover:bg-rose-950/80 border-white/15 hover:border-rose-500/50 text-zinc-300 hover:text-rose-300'
              }`}
              title={confirmDelete ? 'Click again to confirm deletion' : 'Delete clip'}
            >
              <Trash2 className="w-3 h-3" />
              {confirmDelete && <span className="text-[10px] font-bold">Confirm?</span>}
            </button>
          </div>
        )}

        {/* Top-Right HUD Controls: Breakdown Jump + Playback Speed + Sound Toggle */}
        <div className="absolute top-3 right-3 z-40 flex items-center gap-1.5">
          {typeof resolvedBreakdownSec === 'number' && (
            <button
              type="button"
              onClick={handleJumpToBreakdown}
              className="px-2.5 py-1.5 rounded-full bg-amber-500/20 hover:bg-amber-500/35 backdrop-blur-md border border-amber-400/45 text-amber-200 hover:text-white transition-all shadow flex items-center gap-1 cursor-pointer"
              title={`Jump to Breakdown Drop (${formatSeconds(resolvedBreakdownSec)})`}
            >
              <Zap className="w-3 h-3 text-amber-400 fill-amber-400" />
              <span className="text-[10px] font-mono font-bold tabular-nums">
                {formatSeconds(resolvedBreakdownSec)}
              </span>
            </button>
          )}

          {!ytId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCyclePlaybackRate();
              }}
              className="px-2 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/15 text-zinc-200 hover:text-white transition-all shadow flex items-center gap-1 cursor-pointer"
              title="Playback Speed"
            >
              <Gauge className="w-3 h-3 text-cyan-400" />
              <span className="text-[10px] font-mono font-bold tabular-nums">{playbackRate}x</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute();
            }}
            className="px-2.5 py-1.5 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/15 text-white transition-all shadow flex items-center gap-1 cursor-pointer"
            title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {isMuted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                <span className="text-[10px] font-mono font-bold text-rose-300">Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[10px] font-mono font-bold text-emerald-300">Sound</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Bottom Content Overlay */}
      <div className="absolute bottom-0 left-0 right-0 px-3.5 pb-5 pt-14 bg-gradient-to-t from-black/95 via-black/70 to-transparent flex items-end justify-between pointer-events-none z-20">
        <div className="flex-1 max-w-[78%] pr-2.5 pointer-events-auto">
          <AnimatePresence initial={false}>
            {resolvedPinned && !isPinnedDismissed && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenPinnedAttachment({ ...clip, pinnedAttachment: resolvedPinned });
                }}
                className="mb-2 py-1.5 pl-2 pr-1.5 rounded-xl bg-black/80 hover:bg-black/95 backdrop-blur-md border border-white/15 hover:border-rose-500/45 inline-flex items-center gap-2 max-w-full cursor-pointer transition-all shadow-lg group/pin"
              >
                <div
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                    resolvedPinned.type === 'show'
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                      : 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                  }`}
                >
                  {resolvedPinned.type === 'show' ? (
                    <Ticket className="w-3.5 h-3.5" />
                  ) : (
                    <ShoppingBag className="w-3.5 h-3.5" />
                  )}
                </div>

                <div className="min-w-0 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-white truncate max-w-[135px] sm:max-w-[175px]">
                    {resolvedPinned.title}
                  </span>
                  {resolvedPinned.price && (
                    <span className="text-[10px] font-mono font-bold tabular-nums text-emerald-400 shrink-0">
                      {resolvedPinned.price}
                    </span>
                  )}
                </div>

                <span
                  className={`px-2 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider shrink-0 transition-colors ${
                    resolvedPinned.type === 'show' && isRsvped
                      ? 'bg-emerald-500/25 border border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-600 group-hover/pin:bg-rose-500 text-white'
                  }`}
                >
                  {resolvedPinned.type === 'show' && isRsvped
                    ? '✓ Going'
                    : resolvedPinned.type === 'show'
                    ? 'RSVP'
                    : 'Shop'}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleDismissPinned(clip.id);
                  }}
                  className="w-5 h-5 rounded-md hover:bg-white/15 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  title="Dismiss pinned card"
                  aria-label="Dismiss pinned card"
                >
                  <X className="w-3 h-3" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Creator Profile Row */}
          <div
            className="flex items-center gap-2 mb-1.5 cursor-pointer group/prof"
            onClick={() => {
              const creatorId =
                (clip as any).creator_id || clip.user_id || (clip as any).profile_id;
              const isYouClip = Boolean(
                (userProfile?.id && creatorId && creatorId === userProfile.id) ||
                  (userProfile?.name &&
                    userProfile.name.toLowerCase() !== 'user' &&
                    clip.creator &&
                    clip.creator.toLowerCase() === userProfile.name.toLowerCase())
              );
              const profilePayload = {
                id: creatorId,
                name: clip.creator,
                avatar: resolvedAvatarUrl || clip?.avatar,
                role: clip?.role || 'Member',
                isYou: isYouClip,
              };
              if (onSelectProfile) {
                onSelectProfile(profilePayload);
              } else {
                useModalStore.getState().openPublicProfile(profilePayload);
              }
            }}
          >
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-rose-950 via-zinc-900 to-zinc-950 border-2 border-rose-500 overflow-hidden flex items-center justify-center shadow-[0_0_10px_rgba(244,63,94,0.45)] shrink-0 group-hover/prof:scale-105 transition-transform">
              {resolvedAvatarUrl && !avatarLoadError ? (
                <img
                  src={resolvedAvatarUrl}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                  alt={clip.creator}
                  onError={() => setAvatarLoadError(true)}
                />
              ) : (
                <span className="text-[11px] font-black tracking-tight text-rose-200 select-none">
                  {getCreatorInitials(clip.creator)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-sm text-white drop-shadow-md group-hover/prof:underline truncate">
                {clip.creator}
              </span>
              <span className="text-[10px] font-bold uppercase text-rose-400 tracking-wide shrink-0">
                · {(clip?.role || 'Band').replace(/^💀\s*/, '')}
              </span>
            </div>

            {(() => {
              const clipTarget = {
                name: clip.creator,
                id: (clip as any).creator_id || clip.user_id || clip.profile_id,
                band_name: clip.bandName || clip.band_name,
              };
              const isFollowed = isProfileFollowedGlobally(clipTarget);
              return (
                <button
                  type="button"
                  className={`text-[10px] border px-2.5 py-0.5 rounded-full font-bold uppercase transition-all shrink-0 cursor-pointer ${
                    isFollowed
                      ? 'bg-white text-black border-white'
                      : 'border-white/40 hover:bg-white hover:text-black text-white'
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const nextState = !isFollowed;
                    saveFollowStateGlobally(clipTarget, nextState);
                    if (setClips) {
                      setClips((prev) =>
                        prev.map((c) => (c.id === clip.id ? { ...c, isFollowed: nextState } : c))
                      );
                    }
                  }}
                >
                  {isFollowed ? 'Followed' : 'Follow'}
                </button>
              );
            })()}

            {resolvedPinned && isPinnedDismissed && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDismissPinned(clip.id);
                  onOpenPinnedAttachment({ ...clip, pinnedAttachment: resolvedPinned });
                }}
                className="px-2 py-0.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                title={`View pinned ${resolvedPinned.type}: ${resolvedPinned.title}`}
              >
                {resolvedPinned.type === 'show' ? (
                  <Ticket className="w-3 h-3" />
                ) : (
                  <ShoppingBag className="w-3 h-3" />
                )}
                <span>{resolvedPinned.type === 'show' ? 'Tickets' : 'Merch'}</span>
              </button>
            )}
          </div>

          {/* Caption + Clean Inline Filterable Hashtags */}
          <p className="text-xs sm:text-[13px] text-zinc-100 drop-shadow-md leading-snug line-clamp-2">
            <span>
              {clip.caption ? clip.caption.replace(/#\w+/g, '').trim() : clip.title || 'Live Clip'}
            </span>
            {clip.tags && Array.isArray(clip.tags) && clip.tags.length > 0 && (
              <span className="ml-1.5 inline-flex flex-wrap gap-1.5">
                {clip.tags.slice(0, 3).map((tag: string, tIdx: number) => {
                  const clean = tag.replace(/^#/, '').trim();
                  return (
                    <button
                      key={`tag-${tIdx}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTagFilter(clean.toUpperCase());
                      }}
                      className="text-[11px] font-mono font-bold text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
                      title={`Filter clips by #${clean}`}
                    >
                      #{clean}
                    </button>
                  );
                })}
              </span>
            )}
          </p>

          {/* Compact Single-Line Footer */}
          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-300 min-w-0">
            <button
              type="button"
              onClick={() =>
                onSelectAudioFilter(clip.audio || `${clip.creator} - Original Audio`)
              }
              className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-200 hover:text-white truncate max-w-[58%] cursor-pointer"
              title="Inspect or filter by this audio"
            >
              <Music className="w-3 h-3 text-rose-400 shrink-0" />
              <span className="truncate">{clip.audio || `${clip.creator} - Original Audio`}</span>
            </button>

            <span className="text-zinc-600 shrink-0" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              className="text-[11px] font-medium text-zinc-300 flex items-center gap-1 cursor-pointer hover:text-white shrink-0 group/metrics"
              onClick={() => setActiveClipMetrics(clip.id)}
            >
              <Eye className="w-3 h-3 text-zinc-400" />
              <span className="group-hover/metrics:underline tabular-nums">
                {(clip.views || (clip as any).views_count || 0).toLocaleString()}
              </span>
              <span className="text-zinc-400">· Insights</span>
            </button>

            {durationSec > 0 && (
              <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0 hidden sm:inline">
                · {formatSeconds(currentTimeSec)}/{formatSeconds(durationSec)}
              </span>
            )}
          </div>
        </div>

        {/* Right Action Rail */}
        <div className="flex flex-col items-center gap-2.5 pb-0.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => handleLikeClip(clip.id)}
            className="flex flex-col items-center gap-0.5 group/btn cursor-pointer"
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center border backdrop-blur-md group-hover/btn:scale-105 transition-all ${
                clip.hasLiked
                  ? 'bg-rose-500/25 border-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.4)]'
                  : 'bg-black/60 border-zinc-700/80 hover:border-zinc-500'
              }`}
            >
              <Heart
                className={`w-4 h-4 transition-colors ${
                  clip.hasLiked
                    ? 'text-rose-500 fill-rose-500'
                    : 'text-white group-hover/btn:text-rose-500'
                }`}
              />
            </div>
            <span className="text-[10px] font-bold text-white drop-shadow-md tabular-nums">
              {(clip.likes || (clip as any).likes_count || 0).toLocaleString()}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveClipComments(clip.id)}
            className="flex flex-col items-center gap-0.5 group/btn cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-black/60 flex items-center justify-center border border-zinc-700/80 backdrop-blur-md group-hover/btn:border-cyan-400 group-hover/btn:bg-zinc-800 transition-all group-hover/btn:scale-105">
              <MessageSquare className="w-4 h-4 text-white group-hover/btn:text-cyan-400 transition-colors" />
            </div>
            <span className="text-[10px] font-bold text-white drop-shadow-md tabular-nums">
              {(clip.comments || (clip as any).comments_count || 0).toLocaleString()}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onToggleBookmark(clip.id)}
            className="flex flex-col items-center gap-0.5 group/btn cursor-pointer"
            title={isBookmarked ? 'Saved to Bookmarks' : 'Save Clip'}
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center border backdrop-blur-md group-hover/btn:scale-105 transition-all ${
                isBookmarked
                  ? 'bg-amber-500/25 border-amber-400 text-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                  : 'bg-black/60 border-zinc-700/80 hover:border-amber-400/60 text-white'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-amber-400 text-amber-400' : ''}`} />
            </div>
            <span className="text-[10px] font-bold text-white drop-shadow-md">
              {isBookmarked ? 'Saved' : 'Save'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveClipShare(clip.id)}
            className="flex flex-col items-center gap-0.5 group/btn cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-black/60 flex items-center justify-center border border-zinc-700/80 backdrop-blur-md group-hover/btn:border-cyan-400 group-hover/btn:bg-zinc-800 transition-all group-hover/btn:scale-105">
              <Share2 className="w-4 h-4 text-white group-hover/btn:text-cyan-400 transition-colors" />
            </div>
            <span className="text-[10px] font-bold text-white drop-shadow-md tabular-nums">
              {(clip.shares || (clip as any).shares_count || 0).toLocaleString()}
            </span>
          </button>
        </div>
      </div>

      {/* Interactive Scrubbable Bottom Video Progress Bar with Breakdown Drop Marker */}
      <div
        onClick={handleScrubTimeline}
        className="absolute bottom-0 left-0 right-0 h-2 hover:h-3 bg-zinc-900/80 z-30 cursor-pointer transition-all group/scrub flex items-end"
        title="Click to scrub clip timeline"
      >
        {breakdownMarkerPct !== null && (
          <div
            style={{ left: `${breakdownMarkerPct}%` }}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex flex-col items-center pointer-events-none"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-black shadow-[0_0_10px_#fbbf24]" />
          </div>
        )}

        <div
          className="h-full bg-gradient-to-r from-rose-600 via-rose-500 to-amber-400 transition-all duration-75 shadow-[0_0_8px_#f43f5e] relative"
          style={{ width: `${progress}%` }}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-white shadow opacity-0 group-hover/scrub:opacity-100 absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 transition-opacity" />
        </div>
      </div>
    </div>
  );
};
