import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModalStore } from '../../../store/useModalStore';
import { SCENE_RADIO_KNOWN_BANDS } from '../../../data/sceneRadioKnownBands';
import { communityBandManager } from '../../../lib/communityBands';
import {
  findLocalBandMatch,
  getTrackMetrics,
  readTrackLikesMap,
  readTrackMetricsMap,
  recordTrackPlay,
  toggleTrackLike,
  type TrackLikesMap,
  type TrackMetricsMap,
} from './sceneRadioHelpers';
import {
  getNexusRadioMetricKey,
  type NexusRadioTrack,
} from './nexusRadioTypes';
import {
  NEXUS_RADIO_DEV_PREVIEW_CATALOG,
  countVerifiedBandsInCatalog,
} from './nexusRadioFallback';

export interface UseNexusRadioPlayerOptions {
  isActiveMode: boolean;
  userId?: string | null;
  volume: number;
  triggerNotification?: (msg: string) => void;
  initialCatalog?: NexusRadioTrack[];
}

export function useNexusRadioPlayer({
  isActiveMode,
  userId,
  volume,
  triggerNotification,
  initialCatalog = NEXUS_RADIO_DEV_PREVIEW_CATALOG,
}: UseNexusRadioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tracks] = useState<NexusRadioTrack[]>(initialCatalog);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(
    initialCatalog[0]?.durationSec ?? 0
  );
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [usingOfflineFallback, setUsingOfflineFallback] = useState<boolean>(
    !initialCatalog[0]?.audioUrl
  );

  const [likedTracks, setLikedTracks] = useState<TrackLikesMap>(() =>
    readTrackLikesMap(userId)
  );
  const [trackMetrics, setTrackMetrics] = useState<TrackMetricsMap>(() =>
    readTrackMetricsMap()
  );

  const lastCountedPlayIdRef = useRef<string | null>(null);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const isScrubbingRef = useRef<boolean>(isScrubbing);
  const currentIndexRef = useRef<number>(currentIndex);
  const isShuffleRef = useRef<boolean>(isShuffle);
  const tracksRef = useRef<NexusRadioTrack[]>(tracks);
  const usingOfflineFallbackRef = useRef<boolean>(usingOfflineFallback);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isScrubbingRef.current = isScrubbing;
  }, [isScrubbing]);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    isShuffleRef.current = isShuffle;
  }, [isShuffle]);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  useEffect(() => {
    usingOfflineFallbackRef.current = usingOfflineFallback;
  }, [usingOfflineFallback]);

  useEffect(() => {
    setLikedTracks(readTrackLikesMap(userId));
    setTrackMetrics(readTrackMetricsMap());
  }, [userId]);

  const currentTrack = tracks[currentIndex] || null;
  const verifiedBandCount = useMemo(
    () => countVerifiedBandsInCatalog(tracks),
    [tracks]
  );

  const metricKey = currentTrack ? getNexusRadioMetricKey(currentTrack.id) : null;
  const isCurrentTrackLiked = Boolean(metricKey && likedTracks[metricKey]);
  const currentTrackStats = getTrackMetrics(metricKey, trackMetrics);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(1, Number(volume) / 100));
    audio.volume = clamped;
    audio.muted = clamped === 0;
  }, [volume]);

  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const key = getNexusRadioMetricKey(currentTrack.id);
    if (lastCountedPlayIdRef.current === key) return;
    lastCountedPlayIdRef.current = key;
    setTrackMetrics(
      recordTrackPlay({
        videoId: key,
        title: currentTrack.title,
        author: currentTrack.bandName,
        genreKey: currentTrack.genreKey,
        source: 'nexus_radio',
        bandId: currentTrack.bandId,
        releaseId: currentTrack.releaseId,
        releaseTitle: currentTrack.releaseTitle,
      })
    );
  }, [isPlaying, currentTrack]);

  const advanceTrack = useCallback((direction: 1 | -1) => {
    const list = tracksRef.current;
    if (list.length === 0) return;

    lastCountedPlayIdRef.current = null;
    setCurrentTime(0);

    if (list.length === 1) {
      setCurrentIndex(0);
      setDuration(list[0].durationSec || 0);
      return;
    }

    let nextIdx: number;
    if (direction === 1 && isShuffleRef.current) {
      const candidates = list
        .map((_, idx) => idx)
        .filter((idx) => idx !== currentIndexRef.current);
      nextIdx = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
    } else {
      nextIdx = (currentIndexRef.current + direction + list.length) % list.length;
    }

    setCurrentIndex(nextIdx);
    setDuration(list[nextIdx]?.durationSec || 0);
  }, []);

  const handleNextTrack = useCallback(() => {
    advanceTrack(1);
  }, [advanceTrack]);

  const handlePrevTrack = useCallback(() => {
    if (currentTime > 3) {
      setCurrentTime(0);
      const audio = audioRef.current;
      if (audio && !usingOfflineFallbackRef.current) {
        try {
          audio.currentTime = 0;
        } catch {
          // ignore
        }
      }
      return;
    }
    advanceTrack(-1);
  }, [advanceTrack, currentTime]);

  const handleSelectTrack = useCallback((track: NexusRadioTrack) => {
    const idx = tracksRef.current.findIndex((t) => t.id === track.id);
    if (idx === -1) return;
    lastCountedPlayIdRef.current = null;
    setCurrentIndex(idx);
    setCurrentTime(0);
    setDuration(track.durationSec || 0);
    setIsPlaying(true);
  }, []);

  const pausePlayback = useCallback(() => {
    setIsPlaying(false);
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      try {
        audio.pause();
      } catch {
        // ignore
      }
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    if (tracksRef.current.length === 0) return;
    setIsPlaying((prev) => !prev);
  }, []);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const nextSec = Number(e.target.value);
    if (!Number.isFinite(nextSec)) return;
    setCurrentTime(nextSec);
    const audio = audioRef.current;
    if (audio && !usingOfflineFallbackRef.current && Number.isFinite(audio.duration) && audio.duration > 0) {
      try {
        audio.currentTime = Math.max(0, Math.min(audio.duration, nextSec));
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    const track = tracks[currentIndex];
    const audio = audioRef.current;
    if (!track) return;

    setDuration(track.durationSec || 0);
    setCurrentTime(0);

    const hasRemoteAudio = Boolean(track.audioUrl && track.audioUrl.trim().length > 0);
    if (!hasRemoteAudio || !audio) {
      setUsingOfflineFallback(true);
      if (audio && !audio.paused) {
        try {
          audio.pause();
          audio.removeAttribute('src');
        } catch {
          // ignore
        }
      }
      return;
    }

    setUsingOfflineFallback(false);
    try {
      if (audio.src !== track.audioUrl) {
        audio.src = track.audioUrl;
        audio.load();
      }
      if (isPlayingRef.current) {
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setUsingOfflineFallback(true);
          });
        }
      }
    } catch {
      setUsingOfflineFallback(true);
    }
  }, [currentIndex, tracks]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || usingOfflineFallback) return;
    try {
      if (isPlaying) {
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setUsingOfflineFallback(true);
          });
        }
      } else if (!audio.paused) {
        audio.pause();
      }
    } catch {
      setUsingOfflineFallback(true);
    }
  }, [isPlaying, usingOfflineFallback]);

  useEffect(() => {
    if (!isPlaying || !usingOfflineFallback || !currentTrack) return;
    const totalSec = Math.max(1, duration || currentTrack.durationSec || 180);

    const interval = window.setInterval(() => {
      if (isScrubbingRef.current) return;
      setCurrentTime((prev) => {
        const next = prev + 0.5;
        if (next >= totalSec) {
          window.setTimeout(() => advanceTrack(1), 0);
          return 0;
        }
        return next;
      });
    }, 500);

    return () => window.clearInterval(interval);
  }, [isPlaying, usingOfflineFallback, currentTrack, duration, advanceTrack]);

  const handleAudioTimeUpdate = useCallback(() => {
    if (isScrubbingRef.current || usingOfflineFallbackRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(audio.currentTime || 0);
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
  }, []);

  const handleAudioLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
  }, []);

  const handleAudioEnded = useCallback(() => {
    lastCountedPlayIdRef.current = null;
    advanceTrack(1);
  }, [advanceTrack]);

  const handleAudioError = useCallback(() => {
    setUsingOfflineFallback(true);
  }, []);

  useEffect(() => {
    if (!isActiveMode || !currentTrack) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      const ms = navigator.mediaSession;
      if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
        ms.metadata = new window.MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.bandName,
          album: currentTrack.releaseTitle,
          artwork: currentTrack.artworkUrl
            ? [{ src: currentTrack.artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
            : [],
        });
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      ms.setActionHandler?.('play', () => setIsPlaying(true));
      ms.setActionHandler?.('pause', () => pausePlayback());
      ms.setActionHandler?.('nexttrack', () => handleNextTrack());
      ms.setActionHandler?.('previoustrack', () => handlePrevTrack());
      ms.setActionHandler?.('seekto', (details: any) => {
        if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          setCurrentTime(details.seekTime);
          if (audioRef.current && !usingOfflineFallbackRef.current) {
            try {
              audioRef.current.currentTime = details.seekTime;
            } catch {
              // ignore
            }
          }
        }
      });
    } catch {
      // MediaSession not supported in this runtime
    }
  }, [
    isActiveMode,
    currentTrack,
    isPlaying,
    pausePlayback,
    handleNextTrack,
    handlePrevTrack,
  ]);

  const handleToggleLike = useCallback(() => {
    if (!currentTrack) return;
    const key = getNexusRadioMetricKey(currentTrack.id);
    const res = toggleTrackLike(
      {
        videoId: key,
        title: currentTrack.title,
        author: currentTrack.bandName,
        genreKey: currentTrack.genreKey,
        source: 'nexus_radio',
        bandId: currentTrack.bandId,
        releaseId: currentTrack.releaseId,
        releaseTitle: currentTrack.releaseTitle,
      },
      userId
    );
    setLikedTracks(res.likes);
    setTrackMetrics(res.metrics);
  }, [currentTrack, userId]);

  const buildBandProfilePayload = useCallback((track: NexusRadioTrack) => {
    const cachedBand =
      findLocalBandMatch(track.bandName, communityBandManager.getAll()) ||
      findLocalBandMatch(track.bandName, SCENE_RADIO_KNOWN_BANDS);
    const matched: any = cachedBand || {};

    return {
      id: `db-band-${matched.id || track.bandId}`,
      raw_id: matched.id || track.bandId,
      band_id: matched.id || track.bandId,
      name: matched.name || matched.band_name || track.bandName,
      role: 'Band',
      category: 'bands',
      genre: matched.genre || track.genreKey,
      location: [matched.city, matched.state_province || matched.state, matched.country]
        .filter(Boolean)
        .join(', '),
      desc: matched.bio || `${track.bandName} on Nexus Radio`,
      avatar: matched.logo_url || track.artworkUrl || '',
      image: matched.logo_url || track.artworkUrl || '',
      banner: matched.cover_url || '',
      isBandProfile: true,
      isRealBand: true,
    };
  }, []);

  const handleViewBand = useCallback(
    (track?: NexusRadioTrack | null) => {
      const target = track || currentTrack;
      if (!target) return;
      const profile = buildBandProfilePayload(target);
      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: { profile },
        })
      );
      useModalStore.getState().openPublicProfile({ profile });
    },
    [currentTrack, buildBandProfilePayload]
  );

  const handleGoToRelease = useCallback(
    (track?: NexusRadioTrack | null) => {
      const target = track || currentTrack;
      if (!target) return;
      const profile = {
        ...buildBandProfilePayload(target),
        initialTab: 'discography',
        targetReleaseId: target.releaseId,
        targetReleaseTitle: target.releaseTitle,
      };
      window.dispatchEvent(
        new CustomEvent('openPublicProfile', {
          detail: {
            profile,
            releaseId: target.releaseId,
            releaseTitle: target.releaseTitle,
          },
        })
      );
      useModalStore.getState().openPublicProfile({
        profile,
        releaseId: target.releaseId,
        releaseTitle: target.releaseTitle,
      });
      triggerNotification?.(`Opening ${target.bandName} — ${target.releaseTitle}`);
    },
    [currentTrack, buildBandProfilePayload, triggerNotification]
  );

  return {
    audioRef,
    tracks,
    currentIndex,
    currentTrack,
    verifiedBandCount,
    isPlaying,
    isShuffle,
    searchQuery,
    setSearchQuery,
    currentTime,
    duration,
    isScrubbing,
    setIsScrubbing,
    usingOfflineFallback,
    isLiked: isCurrentTrackLiked,
    likeCount: currentTrackStats.likes,
    playCount: currentTrackStats.plays,
    togglePlayPause,
    pausePlayback,
    toggleShuffle: () => setIsShuffle((prev) => !prev),
    handleNextTrack,
    handlePrevTrack,
    handleSelectTrack,
    handleSeek,
    handleToggleLike,
    handleViewBand,
    handleGoToRelease,
    handleAudioTimeUpdate,
    handleAudioLoadedMetadata,
    handleAudioEnded,
    handleAudioError,
  };
}
