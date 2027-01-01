import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModalStore } from '../../../store/useModalStore';
import { SCENE_RADIO_KNOWN_BANDS } from '../../../data/sceneRadioKnownBands';
import { communityBandManager } from '../../../lib/communityBands';
import {
  fetchLiveNexusRadioCatalog,
  isFullBandMasterAudioUrl,
} from '../../../services/nexusRadioCatalogService';
import { persistentAudioService } from '../../../services/persistentAudioService';
import {
  readStoredCart,
  writeStoredCart,
} from '../../../services/shopCommerceService';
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
  formatCurrencyPrice,
  getNexusRadioMetricKey,
  getTrackFormatOptions,
  isFormatInStock,
  resolveNexusPurchaseAction,
  type NexusRadioPurchasableFormat,
  type NexusRadioTrack,
} from './nexusRadioTypes';
import { countVerifiedBandsInCatalog } from './nexusRadioFallback';
import {
  NEXUS_RADIO_SCENE_GENRE_ALL,
  filterNexusRadioTracksBySceneOrGenre,
} from '../../../utils/sceneCategories';

export interface UseNexusRadioPlayerOptions {
  isActiveMode: boolean;
  userId?: string | null;
  volume: number;
  triggerNotification?: (msg: string) => void;
  initialCatalog?: NexusRadioTrack[];
}

export function formatAudioPlaybackError(err: unknown, mediaError?: MediaError | null): string {
  if (mediaError) {
    switch (mediaError.code) {
      case 1:
        return 'Playback was aborted before audio finished loading.';
      case 2:
        return 'Network error while streaming master audio. Check connection and retry.';
      case 3:
        return 'Audio decoding failed — unsupported or corrupted master file.';
      case 4:
        return 'Audio source unavailable or unsupported format in this WebView.';
      default:
        break;
    }
  }
  const name = String((err as any)?.name || '');
  const message = String((err as any)?.message || '');
  if (name === 'NotAllowedError' || /notallowederror|user gesture|autoplay/i.test(message)) {
    return 'Playback blocked by browser autoplay policy — tap Play again to start audio.';
  }
  if (name === 'NotSupportedError') {
    return 'This audio format is not supported by the current player.';
  }
  if (name === 'AbortError') {
    return 'Audio loading interrupted. Tap Play to retry.';
  }
  return message || 'Unable to play this master audio stream. Tap Retry or skip track.';
}

export function useNexusRadioPlayer({
  isActiveMode,
  userId,
  volume,
  triggerNotification,
  initialCatalog,
}: UseNexusRadioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tracks, setTracks] = useState<NexusRadioTrack[]>(() =>
    Array.isArray(initialCatalog) ? initialCatalog : []
  );
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(
    !Array.isArray(initialCatalog)
  );
  const [liveVerifiedBandCount, setLiveVerifiedBandCount] = useState<number>(0);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedBandFilter, setSelectedBandFilter] = useState<string>('all');
  const [selectedSceneGenreFilter, setSelectedSceneGenreFilter] = useState<string>(
    NEXUS_RADIO_SCENE_GENRE_ALL
  );
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(
    initialCatalog?.[0]?.durationSec ?? 0
  );
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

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
  const isActiveModeRef = useRef<boolean>(isActiveMode);
  const selectedBandFilterRef = useRef<string>(selectedBandFilter);
  const activeQueueTracksRef = useRef<NexusRadioTrack[]>(tracks);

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
    isActiveModeRef.current = isActiveMode;
  }, [isActiveMode]);

  useEffect(() => {
    selectedBandFilterRef.current = selectedBandFilter;
  }, [selectedBandFilter]);

  useEffect(() => {
    setLikedTracks(readTrackLikesMap(userId));
    setTrackMetrics(readTrackMetricsMap());
  }, [userId]);

  // Hydrate live full band-uploaded masters from Supabase via shared nexusRadioCatalogService
  const refreshLiveCatalog = useCallback(async (forceRefresh = false) => {
    if (Array.isArray(initialCatalog)) return;
    setIsLoadingCatalog(true);
    try {
      const result = await fetchLiveNexusRadioCatalog({ forceRefresh });
      setTracks(result.tracks);
      setLiveVerifiedBandCount(result.verifiedBandCount);
      setCurrentIndex((prev) =>
        result.tracks.length === 0 ? 0 : Math.min(prev, result.tracks.length - 1)
      );
      if (result.tracks.length > 0) {
        setDuration((prev) => (prev > 0 ? prev : result.tracks[0].durationSec || 0));
      }
    } catch (err) {
      console.warn('[NexusRadio] Failed to hydrate live catalog:', err);
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [initialCatalog]);

  useEffect(() => {
    if (Array.isArray(initialCatalog)) return;
    void refreshLiveCatalog(false);

    const handleCatalogUpdated = () => {
      void refreshLiveCatalog(true);
    };
    window.addEventListener('nexus_band_tracks_updated', handleCatalogUpdated);
    window.addEventListener('nexus_band_discography_updated', handleCatalogUpdated);
    return () => {
      window.removeEventListener('nexus_band_tracks_updated', handleCatalogUpdated);
      window.removeEventListener('nexus_band_discography_updated', handleCatalogUpdated);
    };
  }, [initialCatalog, refreshLiveCatalog]);

  const availableBands = useMemo(() => {
    const map = new Map<string, { bandName: string; bandId: string; count: number }>();
    for (const track of tracks) {
      const name = String(track.bandName || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          bandName: name,
          bandId: track.bandId || key,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.bandName.localeCompare(b.bandName)
    );
  }, [tracks]);

  useEffect(() => {
    if (selectedBandFilter === 'all') return;
    const stillExists = availableBands.some(
      (b) => b.bandName.toLowerCase() === selectedBandFilter.toLowerCase()
    );
    if (!stillExists) {
      setSelectedBandFilter('all');
    }
  }, [availableBands, selectedBandFilter]);

  const activeQueueTracks = useMemo(() => {
    const bySceneOrGenre = filterNexusRadioTracksBySceneOrGenre(
      tracks,
      selectedSceneGenreFilter
    );
    if (selectedBandFilter === 'all') return bySceneOrGenre;
    const target = selectedBandFilter.toLowerCase();
    return bySceneOrGenre.filter(
      (t) => String(t.bandName || '').trim().toLowerCase() === target
    );
  }, [tracks, selectedBandFilter, selectedSceneGenreFilter]);

  useEffect(() => {
    activeQueueTracksRef.current = activeQueueTracks;
  }, [activeQueueTracks]);

  const currentTrack = tracks[currentIndex] || null;
  const verifiedBandCount = useMemo(
    () => Math.max(liveVerifiedBandCount, countVerifiedBandsInCatalog(tracks)),
    [liveVerifiedBandCount, tracks]
  );

  const metricKey = currentTrack ? getNexusRadioMetricKey(currentTrack.id) : null;
  const isCurrentTrackLiked = Boolean(metricKey && likedTracks[metricKey]);
  const currentTrackStats = getTrackMetrics(metricKey, trackMetrics);

  // Sync volume & mute to native <audio> element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(1, Number(volume) / 100));
    audio.volume = clamped;
    audio.muted = clamped === 0;
  }, [volume]);

  // Sync Android BackgroundAudioService + OS MediaSession metadata
  const syncNativeBackgroundMetadata = useCallback(
    (track: NexusRadioTrack | null, action: 'start' | 'update' | 'pause' | 'stop') => {
      if (!track) {
        if (action === 'stop' || action === 'pause') {
          persistentAudioService.notifyNativeBridge(action);
        }
        return;
      }
      const payload = {
        id: track.id,
        title: track.title,
        artist: track.bandName,
        album: track.releaseTitle,
        genre: track.genreKey || 'Nexus Radio',
        artworkUrl: track.artworkUrl || '/icon-512.png',
        audioUrl: track.audioUrl,
        duration: track.durationSec,
      };
      persistentAudioService.updateMediaSessionMetadata(payload);
      persistentAudioService.notifyNativeBridge(action, payload);
    },
    []
  );

  /**
   * Synchronously starts playback of a track directly inside the user gesture call stack
   * (setting audio.src if changed before calling audio.play()) so Android WebView and
   * mobile Safari/Chrome preserve gesture activation.
   */
  const playTrackSynchronously = useCallback(
    (track: NexusRadioTrack | null) => {
      const audio = audioRef.current;
      if (!track) {
        setIsPlaying(false);
        return;
      }
      if (!isFullBandMasterAudioUrl(track.audioUrl, false)) {
        const msg = `No playable master audio URL linked for "${track.title}".`;
        console.warn('[NexusRadio] Playback blocked — missing audioUrl:', track.id, track.title);
        setPlaybackError(msg);
        setIsPlaying(false);
        syncNativeBackgroundMetadata(track, 'pause');
        return;
      }
      if (!audio) {
        const msg = 'Audio playback element is not ready. Please retry.';
        console.warn('[NexusRadio]', msg);
        setPlaybackError(msg);
        setIsPlaying(false);
        return;
      }

      setPlaybackError(null);
      try {
        if (audio.src !== track.audioUrl) {
          audio.src = track.audioUrl;
          audio.load();
        }
        const clampedVol = Math.max(0, Math.min(1, Number(volume) / 100));
        audio.volume = clampedVol;
        audio.muted = clampedVol === 0;

        setIsPlaying(true);
        syncNativeBackgroundMetadata(track, 'start');

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err: unknown) => {
            const msg = formatAudioPlaybackError(err, audio.error);
            console.warn('[NexusRadio] audio.play() rejected:', err, {
              trackId: track.id,
              audioUrl: track.audioUrl,
            });
            setPlaybackError(msg);
            setIsPlaying(false);
            syncNativeBackgroundMetadata(track, 'pause');
          });
        }
      } catch (err: unknown) {
        const msg = formatAudioPlaybackError(err, audio.error);
        console.warn('[NexusRadio] Synchronous audio.play() exception:', err);
        setPlaybackError(msg);
        setIsPlaying(false);
        syncNativeBackgroundMetadata(track, 'pause');
      }
    },
    [volume, syncNativeBackgroundMetadata]
  );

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

  const advanceTrack = useCallback(
    (direction: 1 | -1, shouldAutoPlay?: boolean) => {
      const fullList = tracksRef.current;
      if (fullList.length === 0) return;

      const queuePool =
        selectedBandFilterRef.current !== 'all' && activeQueueTracksRef.current.length > 0
          ? activeQueueTracksRef.current
          : fullList;

      const currentTrackObj = fullList[currentIndexRef.current] || null;
      const currentPoolIdx = currentTrackObj
        ? queuePool.findIndex((t) => t.id === currentTrackObj.id)
        : -1;

      lastCountedPlayIdRef.current = null;
      setCurrentTime(0);
      setPlaybackError(null);

      let nextPoolIdx: number;
      if (queuePool.length === 1) {
        nextPoolIdx = 0;
      } else if (direction === 1 && isShuffleRef.current) {
        const candidates = queuePool
          .map((_, idx) => idx)
          .filter((idx) => idx !== currentPoolIdx);
        nextPoolIdx = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
      } else if (currentPoolIdx === -1) {
        nextPoolIdx = direction === 1 ? 0 : queuePool.length - 1;
      } else {
        nextPoolIdx = (currentPoolIdx + direction + queuePool.length) % queuePool.length;
      }

      const nextTrack = queuePool[nextPoolIdx];
      const nextFullIdx = nextTrack
        ? fullList.findIndex((t) => t.id === nextTrack.id)
        : -1;
      setCurrentIndex(nextFullIdx >= 0 ? nextFullIdx : 0);
      setDuration(nextTrack?.durationSec || 0);

      const wantPlay = shouldAutoPlay !== undefined ? shouldAutoPlay : isPlayingRef.current;
      if (wantPlay && nextTrack) {
        playTrackSynchronously(nextTrack);
      } else if (audioRef.current && nextTrack?.audioUrl) {
        try {
          if (audioRef.current.src !== nextTrack.audioUrl) {
            audioRef.current.src = nextTrack.audioUrl;
            audioRef.current.load();
          }
        } catch {
          // ignore preload errors while paused
        }
      }
    },
    [playTrackSynchronously]
  );

  const handleNextTrack = useCallback(() => {
    advanceTrack(1);
  }, [advanceTrack]);

  const handlePrevTrack = useCallback(() => {
    if (currentTime > 3) {
      setCurrentTime(0);
      const audio = audioRef.current;
      if (audio) {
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

  const handleSelectTrack = useCallback(
    (track: NexusRadioTrack) => {
      const idx = tracksRef.current.findIndex((t) => t.id === track.id);
      if (idx === -1) return;
      lastCountedPlayIdRef.current = null;
      setCurrentIndex(idx);
      setCurrentTime(0);
      setDuration(track.durationSec || 0);
      playTrackSynchronously(track);
    },
    [playTrackSynchronously]
  );

  const handlePlayBand = useCallback(
    (bandName: string) => {
      const normalized = String(bandName || '').trim();
      if (!normalized) return;
      const targetLower = normalized.toLowerCase();
      const bandTracks = tracksRef.current.filter(
        (t) => String(t.bandName || '').trim().toLowerCase() === targetLower
      );
      setSelectedBandFilter(normalized);
      selectedBandFilterRef.current = normalized;
      activeQueueTracksRef.current = bandTracks;
      if (bandTracks.length === 0) return;
      const firstTrack = bandTracks[0];
      const fullIdx = tracksRef.current.findIndex((t) => t.id === firstTrack.id);
      lastCountedPlayIdRef.current = null;
      setCurrentIndex(fullIdx >= 0 ? fullIdx : 0);
      setCurrentTime(0);
      setDuration(firstTrack.durationSec || 0);
      playTrackSynchronously(firstTrack);
    },
    [playTrackSynchronously]
  );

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
    if (isActiveModeRef.current) {
      syncNativeBackgroundMetadata(tracksRef.current[currentIndexRef.current] || null, 'pause');
    }
  }, [syncNativeBackgroundMetadata]);

  const togglePlayPause = useCallback(() => {
    const list = tracksRef.current;
    if (list.length === 0) return;
    if (isPlayingRef.current) {
      pausePlayback();
      return;
    }
    const target = list[currentIndexRef.current] || list[0];
    playTrackSynchronously(target);
  }, [pausePlayback, playTrackSynchronously]);

  const retryPlayback = useCallback(() => {
    const target = tracksRef.current[currentIndexRef.current] || tracksRef.current[0] || null;
    if (!target) {
      void refreshLiveCatalog(true);
      return;
    }
    playTrackSynchronously(target);
  }, [playTrackSynchronously, refreshLiveCatalog]);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const nextSec = Number(e.target.value);
    if (!Number.isFinite(nextSec)) return;
    setCurrentTime(nextSec);
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      try {
        audio.currentTime = Math.max(0, Math.min(audio.duration, nextSec));
        persistentAudioService.updateMediaSessionPosition(audio.currentTime, audio.duration);
      } catch {
        // ignore
      }
    }
  }, []);

  // Preload metadata of current track when catalog updates while paused
  useEffect(() => {
    const track = tracks[currentIndex];
    const audio = audioRef.current;
    if (!track || !audio) return;
    setDuration(track.durationSec || 0);
    if (!isPlayingRef.current && isFullBandMasterAudioUrl(track.audioUrl, false)) {
      if (audio.src !== track.audioUrl) {
        try {
          audio.src = track.audioUrl;
        } catch {
          // ignore
        }
      }
    }
  }, [currentIndex, tracks]);

  const handleAudioTimeUpdate = useCallback(() => {
    if (isScrubbingRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;
    const cur = audio.currentTime || 0;
    const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    setCurrentTime(cur);
    if (dur > 0) {
      setDuration(dur);
      if (isActiveModeRef.current) {
        persistentAudioService.updateMediaSessionPosition(cur, dur);
      }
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
    advanceTrack(1, true);
  }, [advanceTrack]);

  const handleAudioError = useCallback(() => {
    const audio = audioRef.current;
    const activeTrack = tracksRef.current[currentIndexRef.current];
    const msg = formatAudioPlaybackError(null, audio?.error || null);
    console.warn('[NexusRadio] <audio> element error:', {
      code: audio?.error?.code,
      message: audio?.error?.message,
      trackId: activeTrack?.id,
      audioUrl: activeTrack?.audioUrl,
    });
    setPlaybackError(msg);
    setIsPlaying(false);
    syncNativeBackgroundMetadata(activeTrack || null, 'pause');
  }, [syncNativeBackgroundMetadata]);

  // Register Android BackgroundAudioService + MediaSession lockscreen action callbacks while active
  useEffect(() => {
    if (!isActiveMode) return;

    persistentAudioService.setCallbacks({
      onPlay: () => {
        const target = tracksRef.current[currentIndexRef.current] || tracksRef.current[0];
        if (target) playTrackSynchronously(target);
      },
      onPause: () => pausePlayback(),
      onNext: () => advanceTrack(1, true),
      onPrevious: () => handlePrevTrack(),
    });

    if (currentTrack) {
      syncNativeBackgroundMetadata(currentTrack, isPlaying ? 'update' : 'pause');
    }

    const handleNativeInterruption = (e: Event) => {
      if (!isActiveModeRef.current) return;
      const action = (e as CustomEvent)?.detail?.action;
      if (action === 'pause') pausePlayback();
      else if (action === 'resume' || action === 'play') {
        const target = tracksRef.current[currentIndexRef.current] || tracksRef.current[0];
        if (target) playTrackSynchronously(target);
      } else if (action === 'next') {
        advanceTrack(1, true);
      } else if (action === 'previous') {
        handlePrevTrack();
      }
    };

    window.addEventListener('nexus_native_audio_interruption', handleNativeInterruption);
    return () => {
      window.removeEventListener('nexus_native_audio_interruption', handleNativeInterruption);
    };
  }, [
    isActiveMode,
    currentTrack,
    isPlaying,
    playTrackSynchronously,
    pausePlayback,
    advanceTrack,
    handlePrevTrack,
    syncNativeBackgroundMetadata,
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
      bandcamp_url: matched.bandcamp || matched.bandcamp_url || track.bandcampUrl || '',
      isBandProfile: true,
      isRealBand: true,
    };
  }, []);

  const handleViewBand = useCallback(
    (track?: NexusRadioTrack | null) => {
      const target = track || currentTrack;
      if (!target) return;
      const profile = buildBandProfilePayload(target);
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
      useModalStore.getState().openPublicProfile({
        profile,
        initialTab: 'discography',
        releaseId: target.releaseId,
        releaseTitle: target.releaseTitle,
        targetReleaseId: target.releaseId,
        targetReleaseTitle: target.releaseTitle,
      });
      triggerNotification?.(`Opening ${target.bandName} — ${target.releaseTitle}`);
    },
    [currentTrack, buildBandProfilePayload, triggerNotification]
  );

  const handleBuyTrack = useCallback(
    (track?: NexusRadioTrack | null, selectedFormat?: NexusRadioPurchasableFormat | null) => {
      const target = track || currentTrack;
      if (!target) return;
      const action = resolveNexusPurchaseAction(target);
      if (action.kind !== 'in_app_buy' && !selectedFormat) {
        handleGoToRelease(target);
        return;
      }

      const formatOptions = getTrackFormatOptions(target);
      const chosenFormat =
        selectedFormat ||
        formatOptions.find((f) => isFormatInStock(f)) ||
        formatOptions[0] ||
        null;

      if (chosenFormat && !isFormatInStock(chosenFormat)) {
        triggerNotification?.(`${chosenFormat.format} is currently sold out.`);
        return;
      }

      const resolvedFormatName =
        chosenFormat?.format ||
        (action.kind === 'in_app_buy' ? action.formatLabel : 'Digital');
      const resolvedScope =
        chosenFormat?.scope ||
        (action.kind === 'in_app_buy' ? action.scope : 'release');
      const resolvedVariantLabel =
        chosenFormat?.label && chosenFormat.label !== target.title
          ? `${resolvedFormatName} — ${chosenFormat.label}`
          : resolvedFormatName;
      const resolvedPrice =
        chosenFormat && Number.isFinite(Number(chosenFormat.price)) && Number(chosenFormat.price) > 0
          ? Number(chosenFormat.price)
          : action.kind === 'in_app_buy'
            ? action.price
            : 0;

      if (resolvedPrice <= 0) {
        handleGoToRelease(target);
        return;
      }

      const isDigital =
        resolvedFormatName.toLowerCase().includes('digital') ||
        chosenFormat?.shipping_class === 'digital';
      const itemName =
        resolvedScope === 'track'
          ? target.title
          : target.releaseTitle || target.title;
      const baseProductId =
        resolvedScope === 'track'
          ? `track_${target.id}`
          : target.storefrontItemId || `release_${target.releaseId || target.id}`;
      const sizeKey = chosenFormat?.id
        ? `${resolvedVariantLabel}`
        : resolvedFormatName;

      const cartPayload = {
        id: chosenFormat?.id ? `${baseProductId}_${chosenFormat.id}` : baseProductId,
        productId: baseProductId,
        name: itemName,
        price: resolvedPrice,
        currency: 'USD',
        image: target.artworkUrl || '/icon-512.png',
        bandName: target.bandName,
        bandId: target.bandId,
        band_id: target.bandId,
        quantity: 1,
        size: sizeKey,
        variant: resolvedVariantLabel,
        variantId: chosenFormat?.id,
        category: isDigital ? 'Digital Music' : 'Physical Media',
        subcategory: resolvedFormatName,
        shippingClass: chosenFormat?.shipping_class || (isDigital ? 'digital' : undefined),
        shippingPrice: isDigital ? 0 : undefined,
        releaseId: target.releaseId || undefined,
        scope: resolvedScope,
      };

      // Dispatch to UniversalSocialFeed's live cart state; also persist to shared cart storage as fallback
      const event = new CustomEvent('nexus_radio_add_to_cart', {
        detail: { item: cartPayload, variant: resolvedVariantLabel, openCart: true },
        cancelable: true,
      });
      const handled = !window.dispatchEvent(event);

      if (!handled) {
        try {
          const existing = readStoredCart();
          const idx = existing.findIndex(
            (line: any) =>
              line.productId === cartPayload.productId && line.size === cartPayload.size
          );
          const next =
            idx >= 0
              ? existing.map((line: any, i: number) =>
                  i === idx ? { ...line, quantity: (line.quantity || 1) + 1 } : line
                )
              : [...existing, cartPayload];
          writeStoredCart(next);
        } catch {
          // ignore storage errors
        }
      }

      triggerNotification?.(
        `Added "${cartPayload.name}" (${resolvedVariantLabel} · ${formatCurrencyPrice(resolvedPrice)}) to Cart`
      );
    },
    [currentTrack, handleGoToRelease, triggerNotification]
  );

  return {
    audioRef,
    tracks,
    isLoadingCatalog,
    currentIndex,
    currentTrack,
    verifiedBandCount,
    isPlaying,
    isShuffle,
    searchQuery,
    setSearchQuery,
    selectedBandFilter,
    setSelectedBandFilter,
    selectedSceneGenreFilter,
    setSelectedSceneGenreFilter,
    availableBands,
    activeQueueTracks,
    currentTime,
    duration,
    isScrubbing,
    setIsScrubbing,
    playbackError,
    usingOfflineFallback: false,
    isLiked: isCurrentTrackLiked,
    likeCount: currentTrackStats.likes,
    playCount: currentTrackStats.plays,
    togglePlayPause,
    pausePlayback,
    retryPlayback,
    refreshLiveCatalog,
    toggleShuffle: () => setIsShuffle((prev) => !prev),
    handleNextTrack,
    handlePrevTrack,
    handleSelectTrack,
    handlePlayBand,
    handleSeek,
    handleToggleLike,
    handleViewBand,
    handleGoToRelease,
    handleBuyTrack,
    handleAudioTimeUpdate,
    handleAudioLoadedMetadata,
    handleAudioEnded,
    handleAudioError,
  };
}
