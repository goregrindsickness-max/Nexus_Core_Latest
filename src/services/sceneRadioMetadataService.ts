/**
 * Scene Radio Metadata Service
 * 
 * Provides resilient, multi-tier song & playlist metadata resolution that works
 * across Web Preview, Production Cloud, and Standalone Mobile APK (Android/iOS WebView/Capacitor).
 * 
 * Strategy:
 * 1. Persistent client storage (localStorage / memory cache)
 * 2. Backend playlist cache (/api/playlist/:playlistId)
 * 3. Direct client-side oEmbed / noembed resolver (CORS-friendly, no Node backend required)
 * 4. Local fallback catalog (FRONTEND_FALLBACK_PLAYLISTS)
 */

import { FRONTEND_FALLBACK_PLAYLISTS } from '../data/socialFeedMockData';
import { authFetch } from '../utils/apiConfig';

export interface RadioTrackMeta {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  audioUrl?: string;
}

const LEGACY_LOCAL_STORAGE_KEY_PREFIX = 'nexus_radio_cache_';
const LOCAL_STORAGE_KEY_PREFIX = 'nexus_radio_cache_v2_';
const MEMORY_CACHE = new Map<string, RadioTrackMeta>();

// Load initial in-memory cache from localStorage and purge stale v1 playlist caches
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    const legacyKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            const list: RadioTrackMeta[] = JSON.parse(raw);
            if (Array.isArray(list)) {
              list.forEach(t => {
                if (t.videoId && t.title && !t.title.startsWith('Track ')) {
                  MEMORY_CACHE.set(t.videoId, t);
                }
              });
            }
          }
        } catch {
          // ignore parsing error
        }
      } else if (key.startsWith(LEGACY_LOCAL_STORAGE_KEY_PREFIX)) {
        legacyKeys.push(key);
      }
    }
    legacyKeys.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  }
} catch {
  // ignore storage errors
}

// Clean and normalize song titles from YouTube video titles
export function parseArtistAndTitle(rawTitle: string, defaultAuthor: string = 'Scene Artist'): { title: string; author: string } {
  if (!rawTitle) return { title: 'Scene Track', author: defaultAuthor };

  let title = rawTitle.trim();
  let author = defaultAuthor;

  // Remove common YouTube noise suffixes
  title = title.replace(/\s*[\(\[]\s*(official\s*(music\s*)?video|audio|lyric\s*video|stream|full\s*album|hd|4k|visualizer|hq)\s*[\)\]]/gi, '').trim();

  // If formatted as "Artist - Title" or "Artist — Title" or "Artist : Title"
  const splitMatch = title.match(/^([^-—:–]+)\s*[-—:–]\s*(.+)$/);
  if (splitMatch) {
    author = splitMatch[1].trim();
    title = splitMatch[2].trim();
  }

  return { title, author };
}

function isPlaceholderTitle(title?: string | null): boolean {
  const t = String(title || '').trim();
  if (!t) return true;
  if (/^track\s+\d+$/i.test(t) || t.startsWith('Track ')) return true;
  const lower = t.toLowerCase();
  return lower === 'unknown track' || lower === 'loading track...' || lower === 'scene track';
}

export function getCanonicalYoutubeThumb(videoId?: string | null): string {
  const id = String(videoId || '').trim();
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

export function isMatchingYoutubeThumb(thumbUrl?: string | null, videoId?: string | null): boolean {
  const url = String(thumbUrl || '').trim();
  const id = String(videoId || '').trim();
  if (!url) return false;
  if (!id) return true;
  // If it's a YouTube thumbnail URL, make sure it actually references this video's ID
  if (url.includes('ytimg.com/vi/') || url.includes('img.youtube.com/vi/')) {
    return url.includes(`/vi/${id}/`);
  }
  return true;
}

// Direct client-side oEmbed fetch (works in Android WebView & APK)
export async function fetchDirectVideoOEmbed(videoId: string): Promise<RadioTrackMeta | null> {
  if (!videoId) return null;

  // Check memory cache first
  const cached = MEMORY_CACHE.get(videoId);
  if (cached && !isPlaceholderTitle(cached.title) && cached.author !== 'Unknown Artist') {
    return {
      ...cached,
      thumbnailUrl: isMatchingYoutubeThumb(cached.thumbnailUrl, videoId)
        ? cached.thumbnailUrl
        : getCanonicalYoutubeThumb(videoId),
    };
  }

  // 1. Try server proxy route /api/oembed (avoids browser 401/403/CORS network errors)
  try {
    const res = await authFetch(`/api/oembed?videoId=${encodeURIComponent(videoId)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && !isPlaceholderTitle(data.title)) {
        const { title, author } = parseArtistAndTitle(data.title, data.author || 'Scene Artist');
        const rawThumb = data.thumbnailUrl;
        const track: RadioTrackMeta = {
          videoId,
          title: title || data.title,
          author: author || data.author || 'Scene Artist',
          thumbnailUrl: isMatchingYoutubeThumb(rawThumb, videoId)
            ? rawThumb
            : getCanonicalYoutubeThumb(videoId),
        };
        MEMORY_CACHE.set(videoId, track);
        return track;
      }
    }
  } catch (_) {}

  // 2. Try noembed.com fallback
  try {
    const url = `https://noembed.com/embed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      if (data && data.title) {
        const { title, author } = parseArtistAndTitle(data.title, data.author_name || 'Scene Artist');
        const track: RadioTrackMeta = {
          videoId,
          title: title || data.title,
          author: author || data.author_name || 'Scene Artist',
          thumbnailUrl: isMatchingYoutubeThumb(data.thumbnail_url, videoId)
            ? data.thumbnail_url
            : getCanonicalYoutubeThumb(videoId),
        };
        MEMORY_CACHE.set(videoId, track);
        return track;
      }
    }
  } catch (_) {}

  return null;
}

/**
 * Synchronously reads already-cached playlist tracks from localStorage so
 * All Mix can immediately shuffle from the full cached pool on app mount.
 */
export function getCachedPlaylistTracksSync(playlistId: string): RadioTrackMeta[] {
  if (!playlistId || typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY_PREFIX + playlistId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is RadioTrackMeta => Boolean(t?.videoId));
  } catch {
    return [];
  }
}

// Fetch entire playlist tracks using multi-tier fallback
export async function getPlaylistTracksResilient(playlistId: string): Promise<RadioTrackMeta[]> {
  if (!playlistId) return [];

  const expectedMinCount = (FRONTEND_FALLBACK_PLAYLISTS[playlistId] || []).length;

  // Tier 1: Check LocalStorage / Cached Tracks for this playlist (must be at least expectedMinCount or >= 30)
  let localList: RadioTrackMeta[] = [];
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY_PREFIX + playlistId);
    if (raw) {
      localList = JSON.parse(raw);
    }
  } catch {
    // ignore
  }

  const hasPlaceholders = localList.some(t => isPlaceholderTitle(t?.title));
  if (localList.length >= Math.max(expectedMinCount, 10) && !hasPlaceholders) {
    localList.forEach(t => {
      if (t.videoId) MEMORY_CACHE.set(t.videoId, t);
    });
    return localList;
  }

  // Seed memory cache with any already-resolved entries from local cache
  localList.forEach(t => {
    if (t.videoId && !isPlaceholderTitle(t.title)) {
      MEMORY_CACHE.set(t.videoId, t);
    }
  });

  // Tier 2: Try local backend route /api/playlist/:playlistId (if running on web preview / Cloud Run)
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const response = await authFetch(`/api/playlist/${playlistId}`, { signal: controller.signal });
    clearTimeout(timeout);

    if (response.ok) {
      const json = await response.json();
      const rawTracks = Array.isArray(json?.tracks)
        ? json.tracks
        : Array.isArray(json?.videos)
        ? json.videos
        : [];
      if (rawTracks.length >= Math.max(expectedMinCount, 1)) {
        const mergedById = new Map<string, RadioTrackMeta>();
        for (const t of localList) {
          if (t?.videoId) mergedById.set(t.videoId, t);
        }
        const serverTracks: RadioTrackMeta[] = rawTracks.map((st: RadioTrackMeta) => {
          const prev = mergedById.get(st.videoId);
          const useServerTitle = !isPlaceholderTitle(st.title);
          const title = useServerTitle ? st.title : (prev?.title || st.title);
          const author = (useServerTitle && st.author && st.author !== 'Unknown Artist')
            ? st.author
            : (prev?.author && prev.author !== 'Unknown Artist' ? prev.author : st.author || 'Scene Artist');
          const thumbCandidate = st.thumbnailUrl || prev?.thumbnailUrl;
          return {
            ...st,
            title,
            author,
            thumbnailUrl: isMatchingYoutubeThumb(thumbCandidate, st.videoId)
              ? (thumbCandidate as string)
              : getCanonicalYoutubeThumb(st.videoId),
          };
        });
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY_PREFIX + playlistId, JSON.stringify(serverTracks));
        } catch {}
        serverTracks.forEach(t => {
          if (t.videoId && !isPlaceholderTitle(t.title)) MEMORY_CACHE.set(t.videoId, t);
        });
        return serverTracks;
      }
    }
  } catch {
    // On APK when backend is unreachable, fall through to local cache or seed catalog
  }

  if (localList.length >= Math.max(expectedMinCount, 10)) {
    return localList;
  }

  // Tier 3: Fallback to seed catalog
  const fallbackList: RadioTrackMeta[] = FRONTEND_FALLBACK_PLAYLISTS[playlistId] || [
    { videoId: 'IJ-xt1eyk40', title: 'Metal Scene Radio', author: 'Scene Radio', thumbnailUrl: 'https://i.ytimg.com/vi/IJ-xt1eyk40/hqdefault.jpg' }
  ];

  try {
    localStorage.setItem(LOCAL_STORAGE_KEY_PREFIX + playlistId, JSON.stringify(fallbackList));
  } catch {}

  return fallbackList;
}

// Client-side batch enricher for any list of video IDs (from YouTube getPlaylist())
export async function enrichTrackBatchDirect(
  playlistId: string,
  videoIds: string[],
  currentTracks: RadioTrackMeta[],
  onUpdate?: (updated: RadioTrackMeta[]) => void,
  options?: { priorityVideoId?: string; shouldAbort?: () => boolean }
): Promise<RadioTrackMeta[]> {
  if (!videoIds || videoIds.length === 0) return currentTracks;

  // Build a map of existing tracks
  const trackMap = new Map<string, RadioTrackMeta>();
  currentTracks.forEach(t => {
    if (t.videoId) {
      trackMap.set(t.videoId, {
        ...t,
        thumbnailUrl: isMatchingYoutubeThumb(t.thumbnailUrl, t.videoId)
          ? t.thumbnailUrl
          : getCanonicalYoutubeThumb(t.videoId),
      });
    }
  });

  // Check which video IDs need enrichment (no hard 36-track cap!)
  const missingIds: string[] = [];
  videoIds.forEach((id, index) => {
    const existing = trackMap.get(id);
    const cached = MEMORY_CACHE.get(id);

    if (cached && !isPlaceholderTitle(cached.title) && cached.author !== 'Unknown Artist') {
      trackMap.set(id, {
        ...cached,
        thumbnailUrl: isMatchingYoutubeThumb(cached.thumbnailUrl, id)
          ? cached.thumbnailUrl
          : getCanonicalYoutubeThumb(id),
      });
    } else if (!existing || isPlaceholderTitle(existing.title) || existing.author === 'Unknown Artist') {
      missingIds.push(id);
      if (!existing) {
        trackMap.set(id, {
          videoId: id,
          title: `Track ${index + 1}`,
          author: 'Unknown Artist',
          thumbnailUrl: getCanonicalYoutubeThumb(id),
        });
      }
    }
  });

  // Move priorityVideoId (currently playing track, e.g. Track 57) to the very front
  const priorityId = options?.priorityVideoId;
  if (priorityId) {
    const pIdx = missingIds.indexOf(priorityId);
    if (pIdx > 0) {
      missingIds.splice(pIdx, 1);
      missingIds.unshift(priorityId);
    }
  }

  const buildOrderedList = () =>
    videoIds.map((id, idx) =>
      trackMap.get(id) || {
        videoId: id,
        title: `Track ${idx + 1}`,
        author: 'Unknown Artist',
        thumbnailUrl: getCanonicalYoutubeThumb(id),
      }
    );

  // Resolve ALL missing IDs in parallel chunks of 6 so tracks > 36 are never stuck as "Track 57"
  if (missingIds.length > 0) {
    const batchSize = 6;
    for (let i = 0; i < missingIds.length; i += batchSize) {
      if (options?.shouldAbort?.()) break;
      const chunk = missingIds.slice(i, i + batchSize);
      const results = await Promise.allSettled(chunk.map(id => fetchDirectVideoOEmbed(id)));
      if (options?.shouldAbort?.()) break;

      let anyUpdated = false;
      results.forEach((res) => {
        if (res.status === 'fulfilled' && res.value && !isPlaceholderTitle(res.value.title)) {
          const track = res.value;
          trackMap.set(track.videoId, track);
          MEMORY_CACHE.set(track.videoId, track);
          anyUpdated = true;
        }
      });

      if (anyUpdated && onUpdate && !options?.shouldAbort?.()) {
        const currentList = buildOrderedList();
        onUpdate(currentList);
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY_PREFIX + playlistId, JSON.stringify(currentList));
        } catch {}
      }
    }
  }

  const finalList = buildOrderedList();
  if (!options?.shouldAbort?.()) {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY_PREFIX + playlistId, JSON.stringify(finalList));
    } catch {}
  }

  return finalList;
}

// Save single track metadata update
export function persistSingleTrackMeta(playlistId: string, track: RadioTrackMeta): void {
  if (!track || !track.videoId || !track.title || track.title.startsWith('Track ')) return;

  MEMORY_CACHE.set(track.videoId, track);

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY_PREFIX + playlistId);
    let list: RadioTrackMeta[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(t => t.videoId === track.videoId);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...track };
    } else {
      list.push(track);
    }
    localStorage.setItem(LOCAL_STORAGE_KEY_PREFIX + playlistId, JSON.stringify(list));
  } catch {}
}

const STREAM_URL_CACHE = new Map<string, string>();

/**
 * Resolves a direct native HTML5 / Android MediaPlayer compatible audio stream URL (.m4a / .mp3)
 * for a Scene Radio track so the native media player can play real audio in the background
 * even when the app is minimized, screen-locked, or closed.
 */
export async function resolveNativeAudioStreamUrl(track: {
  videoId?: string;
  title?: string;
  author?: string;
  audioUrl?: string;
}): Promise<string | null> {
  if (!track) return null;
  if (track.audioUrl && track.audioUrl.startsWith('http')) {
    return track.audioUrl;
  }

  const cacheKey = track.videoId || `${track.author || ''}_${track.title || ''}`;
  if (cacheKey && STREAM_URL_CACHE.has(cacheKey)) {
    return STREAM_URL_CACHE.get(cacheKey) || null;
  }

  try {
    if (cacheKey && typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(`nexus_radio_stream_${cacheKey}`);
      if (saved && saved.startsWith('http')) {
        STREAM_URL_CACHE.set(cacheKey, saved);
        return saved;
      }
    }
  } catch {}

  const rawTitle = (track.title || '').trim();
  const rawAuthor = (track.author || '').trim();
  if (!rawTitle || rawTitle.startsWith('Track ') || rawTitle === 'Scene Track') {
    return null;
  }

  const parsed = parseArtistAndTitle(rawTitle, rawAuthor);
  const cleanTitle = parsed.title
    .replace(/\[.*?\]|\(.*?\)/g, '')
    .replace(/\b(official|video|music|audio|lyric|hd|4k|hq|live|uncut|version|remastered)\b/gi, '')
    .trim();
  const cleanArtist = parsed.author
    .replace(/\b(official|records|entertainment|music|vevo|topic)\b/gi, '')
    .replace(/[-–—]/g, ' ')
    .trim();

  const queries = [
    `${cleanArtist} ${cleanTitle}`.trim(),
    cleanTitle,
    cleanArtist !== 'Scene Artist' && cleanArtist !== 'Unknown Artist' ? cleanArtist : ''
  ].filter(q => q.length >= 2);

  for (const query of queries) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=3`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const hit = (data?.results || []).find((r: any) => typeof r?.previewUrl === 'string' && r.previewUrl.startsWith('http'));
        if (hit && hit.previewUrl) {
          if (cacheKey) {
            STREAM_URL_CACHE.set(cacheKey, hit.previewUrl);
            try {
              window.localStorage?.setItem(`nexus_radio_stream_${cacheKey}`, hit.previewUrl);
            } catch {}
          }
          return hit.previewUrl;
        }
      }
    } catch {}
  }

  return null;
}

