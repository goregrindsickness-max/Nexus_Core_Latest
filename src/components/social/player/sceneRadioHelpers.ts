import {
  normalizeScopeId,
  readScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

export const ALL_MIX_GENRE_KEY = 'all' as const;
export const PILL_DRAG_THRESHOLD_PX = 6;
export const SHEET_DISMISS_DRAG_DISTANCE_PX = 100;
export const SHEET_DISMISS_VELOCITY_PX_PER_MS = 0.55;
export const PILL_DISMISS_HIT_RADIUS_PX = 68;
export const AUTO_SKIP_COUNTDOWN_SECONDS = 4;
export const PILL_POSITION_STORAGE_KEY = 'nexus_scene_radio_pill_pos_v1';
export const LAST_TRACK_STORAGE_KEY = 'nexus_scene_radio_last_track_v1';
export const RADIO_METRICS_STORAGE_KEY = 'nexus_scene_radio_metrics_v1';
export const RADIO_LIKES_STORAGE_KEY = 'nexus_scene_radio_likes_v1';
export const SCENE_RADIO_RESTORE_EVENT = 'nexus_restore_scene_radio';
export const SCENE_RADIO_VISIBILITY_EVENT = 'nexus_scene_radio_visibility_changed';
export const BAND_BOTTOM_NAV_SELECTOR = '[data-band-bottom-nav="true"]';

export interface PillPosition {
  x: number;
  y: number;
}

export interface ElementSize {
  width: number;
  height: number;
}

export interface ViewportBounds {
  width: number;
  height: number;
  safeTop?: number;
  safeBottom?: number;
  safeLeft?: number;
  safeRight?: number;
}

export interface PlaylistDescriptor {
  name: string;
  playlistId: string;
  tagline?: string;
}

export interface BaseRadioTrack {
  videoId: string;
  title: string;
  author?: string;
  thumbnailUrl?: string;
  audioUrl?: string;
  genreKey?: string;
  playlistId?: string;
}

export function isDragMovementExceeded(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx: number = PILL_DRAG_THRESHOLD_PX
): boolean {
  const dx = currentX - startX;
  const dy = currentY - startY;
  return Math.hypot(dx, dy) >= thresholdPx;
}

export function clampPillPosition(
  pos: PillPosition,
  elementSize: ElementSize,
  viewport: ViewportBounds
): PillPosition {
  const safeTop = Math.max(0, viewport.safeTop ?? 12);
  const safeBottom = Math.max(0, viewport.safeBottom ?? 12);
  const safeLeft = Math.max(0, viewport.safeLeft ?? 8);
  const safeRight = Math.max(0, viewport.safeRight ?? 8);

  const width = Math.max(0, elementSize.width);
  const height = Math.max(0, elementSize.height);

  const maxX = Math.max(safeLeft, viewport.width - width - safeRight);
  const maxY = Math.max(safeTop, viewport.height - height - safeBottom);

  const rawX = Number.isFinite(pos.x) ? pos.x : safeLeft;
  const rawY = Number.isFinite(pos.y) ? pos.y : maxY;

  return {
    x: Math.round(Math.min(Math.max(rawX, safeLeft), maxX)),
    y: Math.round(Math.min(Math.max(rawY, safeTop), maxY)),
  };
}

function resolveStorageScope(userId?: string | null): string | null {
  return userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId();
}

export function readSavedPillPosition(userId?: string | null): PillPosition | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const scopeId = resolveStorageScope(userId);
    const raw = scopeId
      ? readScopedStorageItem(PILL_POSITION_STORAGE_KEY, scopeId)
      : localStorage.getItem(PILL_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // Ignore malformed or blocked storage reads
  }
  return null;
}

export function writeSavedPillPosition(pos: PillPosition, userId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const serialized = JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) });
    const scopeId = resolveStorageScope(userId);
    if (scopeId) {
      writeScopedStorageItem(PILL_POSITION_STORAGE_KEY, scopeId, serialized);
    } else {
      localStorage.setItem(PILL_POSITION_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore quota or blocked storage writes
  }
}

export function readLastPlayedTrackId(userId?: string | null): string | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const scopeId = resolveStorageScope(userId);
    const raw = scopeId
      ? readScopedStorageItem(LAST_TRACK_STORAGE_KEY, scopeId)
      : localStorage.getItem(LAST_TRACK_STORAGE_KEY);
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeLastPlayedTrackId(videoId: string, userId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const cleanId = String(videoId || '').trim();
  if (!cleanId) return;
  try {
    const scopeId = resolveStorageScope(userId);
    if (scopeId) {
      writeScopedStorageItem(LAST_TRACK_STORAGE_KEY, scopeId, cleanId);
    } else {
      localStorage.setItem(LAST_TRACK_STORAGE_KEY, cleanId);
    }
  } catch {
    // Ignore quota or blocked storage writes
  }
}

/**
 * Unbiased Fisher-Yates shuffle returning a new array.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

/**
 * Builds a shuffled queue that rotates across distinct genreKey/playlist buckets
 * so consecutive tracks avoid unnecessary same-playlist clustering.
 */
export function rotateTracksAcrossPlaylists<T extends { genreKey?: string }>(
  tracks: readonly T[],
  rng: () => number = Math.random
): T[] {
  if (tracks.length <= 1) return [...tracks];

  const buckets = new Map<string, T[]>();
  for (const track of tracks) {
    const key = track.genreKey || '__default__';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(track);
  }

  for (const [key, list] of buckets.entries()) {
    buckets.set(key, fisherYatesShuffle(list, rng));
  }

  const output: T[] = [];
  let lastKey: string | null = null;

  while (output.length < tracks.length) {
    const activeEntries = Array.from(buckets.entries()).filter(([, list]) => list.length > 0);
    if (activeEntries.length === 0) break;

    const differentKeyEntries = activeEntries.filter(([key]) => key !== lastKey);
    const candidates = differentKeyEntries.length > 0 ? differentKeyEntries : activeEntries;

    // Weight selection toward larger remaining buckets while keeping randomness
    const maxLen = Math.max(...candidates.map(([, list]) => list.length));
    const largest = candidates.filter(([, list]) => list.length === maxLen);
    const pickPool =
      candidates.length > 1 && maxLen > 1 && largest.length < candidates.length
        ? largest
        : candidates;

    const pickedIdx = Math.floor(rng() * pickPool.length);
    const [pickedKey, pickedList] = pickPool[pickedIdx];
    const nextTrack = pickedList.pop()!;
    output.push(nextTrack);
    lastKey = pickedKey;
  }

  return output;
}

/**
 * Ensures index 0 does not match lastPlayedVideoId when more than one unique track exists.
 */
export function applyAntiRepeatOpeningSeed<T extends { videoId: string; genreKey?: string }>(
  tracks: readonly T[],
  lastPlayedVideoId?: string | null
): T[] {
  if (!lastPlayedVideoId || tracks.length <= 1) return [...tracks];
  if (tracks[0]?.videoId !== lastPlayedVideoId) return [...tracks];

  const result = [...tracks];
  // Prefer a swap target that differs in both videoId and neighbor genreKey when possible
  let swapIdx = result.findIndex(
    (t, idx) =>
      idx > 0 &&
      t.videoId !== lastPlayedVideoId &&
      t.genreKey !== result[1]?.genreKey
  );
  if (swapIdx === -1) {
    swapIdx = result.findIndex((t, idx) => idx > 0 && t.videoId !== lastPlayedVideoId);
  }
  if (swapIdx > 0) {
    const temp = result[0];
    result[0] = result[swapIdx];
    result[swapIdx] = temp;
  }
  return result;
}

export function buildCombinedRadioPool<T extends BaseRadioTrack>(
  playlists: Record<string, PlaylistDescriptor>,
  fallbackPlaylists: Record<string, T[]>,
  extraTracksByPlaylistId?: Record<string, T[]>
): T[] {
  const combined: T[] = [];
  const seenVideoIds = new Set<string>();

  for (const [genreKey, station] of Object.entries(playlists)) {
    const sourceTracks = [
      ...(extraTracksByPlaylistId?.[station.playlistId] || []),
      ...(fallbackPlaylists[station.playlistId] || []),
    ];
    for (const track of sourceTracks) {
      if (!track?.videoId || seenVideoIds.has(track.videoId)) continue;
      seenVideoIds.add(track.videoId);
      combined.push({
        ...track,
        genreKey,
        playlistId: station.playlistId,
      });
    }
  }

  return combined;
}

export function buildSceneRadioQueue<T extends BaseRadioTrack>(
  selection: string,
  playlists: Record<string, PlaylistDescriptor>,
  fallbackPlaylists: Record<string, T[]>,
  options: {
    lastPlayedVideoId?: string | null;
    rng?: () => number;
    extraTracksByPlaylistId?: Record<string, T[]>;
  } = {}
): T[] {
  const rng = options.rng ?? Math.random;

  if (selection !== ALL_MIX_GENRE_KEY && playlists[selection]) {
    const station = playlists[selection];
    const sourceTracks =
      options.extraTracksByPlaylistId?.[station.playlistId]?.length
        ? options.extraTracksByPlaylistId[station.playlistId]
        : fallbackPlaylists[station.playlistId] || [];

    const tagged = sourceTracks.map((t) => ({
      ...t,
      genreKey: selection,
      playlistId: station.playlistId,
    }));
    const shuffled = fisherYatesShuffle(tagged, rng);
    return applyAntiRepeatOpeningSeed(shuffled, options.lastPlayedVideoId);
  }

  const combined = buildCombinedRadioPool(
    playlists,
    fallbackPlaylists,
    options.extraTracksByPlaylistId
  );
  const rotated = rotateTracksAcrossPlaylists(combined, rng);
  return applyAntiRepeatOpeningSeed(rotated, options.lastPlayedVideoId);
}

/**
 * Picks a random next track index while avoiding both the current index and
 * same-playlist clustering when alternative playlists are available.
 */
export function pickNextRotatedTrackIndex<T extends { genreKey?: string }>(
  tracks: readonly T[],
  currentIndex: number,
  rng: () => number = Math.random
): number {
  if (tracks.length <= 1) return 0;

  const currentGenre = tracks[currentIndex]?.genreKey;
  const candidateIndices: number[] = [];
  const differentGenreIndices: number[] = [];

  for (let i = 0; i < tracks.length; i++) {
    if (i === currentIndex) continue;
    candidateIndices.push(i);
    if (currentGenre && tracks[i]?.genreKey && tracks[i].genreKey !== currentGenre) {
      differentGenreIndices.push(i);
    }
  }

  const pool = differentGenreIndices.length > 0 ? differentGenreIndices : candidateIndices;
  return pool[Math.floor(rng() * pool.length)];
}

export function normalizeArtistLookupKey(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Finds an exact case-insensitive / normalized match for an artist name inside
 * local/cached band records (handling optional leading "The ").
 */
export function findLocalBandMatch<T extends { name?: string; band_name?: string }>(
  artistName: string | null | undefined,
  bands: readonly T[]
): T | null {
  const targetRaw = String(artistName || '').trim().toLowerCase();
  const targetNorm = normalizeArtistLookupKey(artistName);
  if (!targetRaw || targetNorm.length < 2 || !Array.isArray(bands) || bands.length === 0) {
    return null;
  }

  for (const band of bands) {
    const candidates = [band?.name, band?.band_name];
    for (const raw of candidates) {
      const candidateRaw = String(raw || '').trim().toLowerCase();
      if (!candidateRaw) continue;
      if (candidateRaw === targetRaw) return band;
      const candidateNorm = normalizeArtistLookupKey(candidateRaw);
      if (candidateNorm.length >= 2 && candidateNorm === targetNorm) {
        return band;
      }
    }
  }
  return null;
}

export function formatYoutubeEmbedError(errorCode?: number): string {
  if (errorCode === 101 || errorCode === 150) {
    return 'Restricted or age-gated on YouTube';
  }
  if (errorCode === 100) {
    return 'Track unavailable on YouTube';
  }
  if (errorCode === 2 || errorCode === 5) {
    return 'YouTube playback error';
  }
  return 'Restricted track on YouTube';
}

export type TrackMetricSource = 'video_vault' | 'nexus_radio';

export interface TrackMetricEntry {
  plays: number;
  likes: number;
  lastPlayedAt?: number;
  title?: string;
  author?: string;
  genreKey?: string;
  source?: TrackMetricSource;
  bandId?: string;
  releaseId?: string;
  releaseTitle?: string;
}

export type TrackMetricsMap = Record<string, TrackMetricEntry>;
export type TrackLikesMap = Record<string, boolean>;

export function readTrackLikesMap(userId?: string | null): TrackLikesMap {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const scopeId = resolveStorageScope(userId);
    const raw = scopeId
      ? readScopedStorageItem(RADIO_LIKES_STORAGE_KEY, scopeId)
      : localStorage.getItem(RADIO_LIKES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const cleaned: TrackLikesMap = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (k && v === true) cleaned[k] = true;
      }
      return cleaned;
    }
  } catch {
    // Ignore blocked or malformed storage
  }
  return {};
}

export function writeTrackLikesMap(likes: TrackLikesMap, userId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const serialized = JSON.stringify(likes);
    const scopeId = resolveStorageScope(userId);
    if (scopeId) {
      writeScopedStorageItem(RADIO_LIKES_STORAGE_KEY, scopeId, serialized);
    } else {
      localStorage.setItem(RADIO_LIKES_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore quota or blocked storage
  }
}

export function readTrackMetricsMap(): TrackMetricsMap {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(RADIO_METRICS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as TrackMetricsMap;
    }
  } catch {
    // Ignore blocked or malformed storage
  }
  return {};
}

export function writeTrackMetricsMap(metrics: TrackMetricsMap): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(RADIO_METRICS_STORAGE_KEY, JSON.stringify(metrics));
  } catch {
    // Ignore quota or blocked storage
  }
}

export function getTrackMetrics(
  videoId?: string | null,
  metricsMap?: TrackMetricsMap
): { plays: number; likes: number } {
  if (!videoId) return { plays: 0, likes: 0 };
  const map = metricsMap ?? readTrackMetricsMap();
  const entry = map[videoId];
  return {
    plays: Math.max(0, Number(entry?.plays || 0)),
    likes: Math.max(0, Number(entry?.likes || 0)),
  };
}

export interface TrackMetricDescriptor {
  videoId: string;
  title?: string;
  author?: string;
  genreKey?: string;
  source?: TrackMetricSource;
  bandId?: string;
  releaseId?: string;
  releaseTitle?: string;
}

/**
 * Increments a track's play counter (for both direct and random/All Mix plays)
 * and persists lightweight track metadata for future band/label popularity dashboards.
 */
export function recordTrackPlay(
  track: TrackMetricDescriptor,
  timestamp: number = Date.now()
): TrackMetricsMap {
  const map = readTrackMetricsMap();
  if (!track?.videoId) return map;
  const prev = map[track.videoId] || { plays: 0, likes: 0 };
  map[track.videoId] = {
    plays: Math.max(0, Number(prev.plays || 0)) + 1,
    likes: Math.max(0, Number(prev.likes || 0)),
    lastPlayedAt: timestamp,
    title: track.title || prev.title,
    author: track.author || prev.author,
    genreKey: track.genreKey || prev.genreKey,
    source: track.source || prev.source || 'video_vault',
    ...(track.bandId || prev.bandId ? { bandId: track.bandId || prev.bandId } : {}),
    ...(track.releaseId || prev.releaseId ? { releaseId: track.releaseId || prev.releaseId } : {}),
    ...(track.releaseTitle || prev.releaseTitle
      ? { releaseTitle: track.releaseTitle || prev.releaseTitle }
      : {}),
  };
  writeTrackMetricsMap(map);
  return map;
}

/**
 * Toggles the current user's like/heart on a track with account-scoped isolation,
 * updating the aggregate track like count in parallel.
 */
export function toggleTrackLike(
  track: TrackMetricDescriptor,
  userId?: string | null
): {
  liked: boolean;
  likes: TrackLikesMap;
  metrics: TrackMetricsMap;
  entry: TrackMetricEntry;
} {
  const likes = readTrackLikesMap(userId);
  const metrics = readTrackMetricsMap();
  if (!track?.videoId) {
    return {
      liked: false,
      likes,
      metrics,
      entry: { plays: 0, likes: 0 },
    };
  }

  const nextLiked = !likes[track.videoId];
  if (nextLiked) {
    likes[track.videoId] = true;
  } else {
    delete likes[track.videoId];
  }
  writeTrackLikesMap(likes, userId);

  const prev = metrics[track.videoId] || { plays: 0, likes: 0 };
  const nextLikesCount = Math.max(0, Number(prev.likes || 0) + (nextLiked ? 1 : -1));
  const entry: TrackMetricEntry = {
    plays: Math.max(0, Number(prev.plays || 0)),
    likes: nextLikesCount,
    lastPlayedAt: prev.lastPlayedAt,
    title: track.title || prev.title,
    author: track.author || prev.author,
    genreKey: track.genreKey || prev.genreKey,
    source: track.source || prev.source || 'video_vault',
    ...(track.bandId || prev.bandId ? { bandId: track.bandId || prev.bandId } : {}),
    ...(track.releaseId || prev.releaseId ? { releaseId: track.releaseId || prev.releaseId } : {}),
    ...(track.releaseTitle || prev.releaseTitle
      ? { releaseTitle: track.releaseTitle || prev.releaseTitle }
      : {}),
  };
  metrics[track.videoId] = entry;
  writeTrackMetricsMap(metrics);

  return { liked: nextLiked, likes, metrics, entry };
}

export const CLIPS_VIEW_VISIBILITY_EVENT = 'nexus_clips_view_visibility';

export interface SceneRadioClipsSuppressionInput {
  activeTab?: string | null;
  socialSubTab?: string | null;
  isClipsActive?: boolean;
}

/**
 * Returns true when the user is actively viewing the Clips view so the
 * floating Scene Radio pill/dock auto-hides instead of overlapping clip
 * metadata or competing with clip audio.
 */
export function shouldHideSceneRadioForClips({
  activeTab,
  socialSubTab,
  isClipsActive = false,
}: SceneRadioClipsSuppressionInput): boolean {
  if (isClipsActive) return true;
  const normalizedTab = String(activeTab || '').trim().toLowerCase();
  const normalizedSubTab = String(socialSubTab || '').trim().toLowerCase();
  if (normalizedTab === 'clips' || normalizedTab === 'reels') return true;
  if (normalizedSubTab === 'clips' || normalizedSubTab === 'reels') return true;
  return false;
}

/**
 * Determines whether a vertical swipe/drag on the expanded Scene Radio sheet header
 * should collapse it back to the default bottom bar.
 */
export function shouldCollapseSheetOnDrag(deltaY: number, velocityY: number = 0): boolean {
  if (!Number.isFinite(deltaY) || deltaY <= 0) return false;
  if (deltaY >= SHEET_DISMISS_DRAG_DISTANCE_PX) return true;
  if (deltaY >= 36 && Number.isFinite(velocityY) && velocityY >= SHEET_DISMISS_VELOCITY_PX_PER_MS) {
    return true;
  }
  return false;
}

/**
 * Returns the bottom clearance (px) occupied by the mounted Band bottom navigation dock,
 * or 0 when no bottom nav is currently mounted (e.g. Promoter, Creative, Label, or Feed).
 */
export function getMountedBottomNavClearancePx(): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0;
  try {
    const navEl = document.querySelector(BAND_BOTTOM_NAV_SELECTOR) as HTMLElement | null;
    if (!navEl) return 0;
    const rect = navEl.getBoundingClientRect();
    if (!rect || rect.height <= 0) return 0;
    if (typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(navEl);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return 0;
      }
    }
    const occupied = window.innerHeight - rect.top;
    return occupied > 0 ? Math.round(occupied) : 0;
  } catch {
    return 0;
  }
}

/**
 * Hit-tests whether the dragged floating pill overlaps the bottom-center circular Dismiss drop zone.
 */
export function isPillOverDismissZone(
  pillCenterX: number,
  pillCenterY: number,
  viewportWidth: number,
  viewportHeight: number,
  dismissCenterBottomOffsetPx: number = 48,
  hitRadiusPx: number = PILL_DISMISS_HIT_RADIUS_PX
): boolean {
  const zoneCenterX = viewportWidth / 2;
  const zoneCenterY = viewportHeight - dismissCenterBottomOffsetPx;
  return Math.hypot(pillCenterX - zoneCenterX, pillCenterY - zoneCenterY) <= hitRadiusPx;
}

