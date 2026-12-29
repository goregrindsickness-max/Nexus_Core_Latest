import { getSupabase } from '../../../supabase';
import { uploadStoryMediaToStorage } from '../../../services/storageService';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';
import { isUploadSizeLimitError } from '../../../lib/uploadGuard';
import {
  DEFAULT_STORY_TEXT_STYLE,
  normalizeStoryHexColor,
  normalizeStoryPresetBg,
  normalizeStoryTextAlign,
  normalizeStoryTextEffects,
  normalizeStoryTextStyle,
  StoryTextAlign,
  StoryTextEffects,
} from './storyStyleUtils';

export interface StoryItem {
  id: string;
  name?: string;
  user?: string;
  username?: string;
  avatar?: string;
  media_url?: string;
  mediaUrl?: string;
  image?: string | null;
  video?: string | null;
  caption?: string | null;
  music?: string | null;
  textOverlay?: string | null;
  textoverlay?: string | null;
  textStyle?: string;
  textstyle?: string;
  textColorHex?: string;
  textcolorhex?: string;
  textSize?: number;
  textsize?: number;
  textX?: number;
  textx?: number;
  textY?: number;
  texty?: number;
  textAlign?: StoryTextAlign;
  textEffects?: StoryTextEffects;
  presetBg?: string;
  border?: string;
  stickers?: any[];
  stickerScale?: number;
  stickerscale?: number;
  stickerX?: number;
  stickerx?: number;
  stickerY?: number;
  stickery?: number;
  timestamp?: string;
  created_at?: string;
  expires_at?: string;
  profile_id?: string;
  user_id?: string;
  interactiveData?: {
    tag?: string;
    feeling?: string;
    filter?: string;
    link?: string;
    showTimestamp?: boolean;
    textAlign?: StoryTextAlign;
    textEffects?: StoryTextEffects;
    presetBg?: string;
    poll?: {
      question: string;
      option1: string;
      option2: string;
    };
  };
  [key: string]: any;
}

const STORAGE_BUCKET = 'photo-pit';
const STORY_SELECT_COLUMNS =
  'id, profile_id, media_url, caption, username, avatar, image, video, music, textoverlay, textstyle, textcolorhex, textsize, textx, texty, border, stickers, stickerscale, stickerx, stickery, interactive_data, expires_at, created_at';
const STORY_SELECT_COLUMNS_FALLBACK =
  'id, profile_id, media_url, caption, username, avatar, image, video, music, textoverlay, textstyle, textcolorhex, textsize, textx, texty, border, stickers, stickerscale, stickerx, stickery, created_at';

// In-memory cache to enforce a 10-minute staleTime and eliminate storage egress drain
const STALE_TIME_MS = 10 * 60 * 1000;
let cachedStories: StoryItem[] | null = null;
let lastStoriesFetch = 0;
let inFlightStoriesPromise: Promise<StoryItem[]> | null = null;

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const LEGACY_MOCK_STORY_IDS = new Set(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']);

/**
 * Verify that a story is a genuine, non-expired (24h) user/band story rather than
 * a hardcoded mock, expired record, or test probe/placeholder.
 * Supports media stories as well as text/caption/poll-only stories.
 */
export function isGenuineActiveStory(raw: any): boolean {
  if (!raw || typeof raw !== 'object') return false;

  const idStr = String(raw.id || '').trim().toLowerCase();
  if (
    idStr &&
    (LEGACY_MOCK_STORY_IDS.has(idStr) ||
      idStr.startsWith('mock_') ||
      idStr.startsWith('dummy_') ||
      idStr.startsWith('test_') ||
      idStr.startsWith('test-'))
  ) {
    return false;
  }

  const authorRaw = String(raw.name || raw.user || raw.username || raw.author || '').trim().toLowerCase();
  if (
    !authorRaw ||
    authorRaw === 'band story' ||
    authorRaw === 'testband' ||
    authorRaw === 'test band' ||
    authorRaw === 'test scene band' ||
    authorRaw === 'test_scene_band' ||
    authorRaw.includes('test_probe') ||
    authorRaw.includes('testband') ||
    authorRaw.includes('test scene band') ||
    authorRaw.startsWith('dummy') ||
    authorRaw.startsWith('placeholder')
  ) {
    return false;
  }

  const hasContent = Boolean(
    raw.media_url ||
      raw.mediaUrl ||
      raw.image ||
      raw.video ||
      raw.video_url ||
      raw.caption ||
      raw.textOverlay ||
      raw.textoverlay ||
      raw.presetBg ||
      raw.interactiveData?.presetBg ||
      raw.interactive_data?.presetBg ||
      raw.interactiveData?.poll ||
      raw.interactive_data?.poll
  );
  if (!hasContent) return false;

  const now = Date.now();
  if (raw.expires_at) {
    const expiresMs = Date.parse(String(raw.expires_at));
    if (!Number.isNaN(expiresMs) && expiresMs <= now) {
      return false;
    }
  }

  const createdRaw = raw.created_at || raw.timestamp;
  if (!createdRaw) return false;
  const createdMs = Date.parse(String(createdRaw));
  if (Number.isNaN(createdMs) || now - createdMs > STORY_TTL_MS) {
    return false;
  }

  return true;
}

/**
 * Standardize and clean any raw story object from DB or LocalStorage
 */
export function normalizeStory(raw: any, idx = 0): StoryItem {
  const id = raw.id || `story_${Date.now()}_${idx}`;
  const authorName = raw.name || raw.user || raw.username || raw.author || 'Member';

  const rawMedia = raw.media_url || raw.mediaUrl || raw.image || raw.video || raw.video_url || '';
  const safeMedia = typeof rawMedia === 'string' && !rawMedia.startsWith('data:') ? rawMedia : '';
  const isVideo =
    !!raw.video ||
    !!raw.video_url ||
    (typeof safeMedia === 'string' &&
      (/\.(mp4|webm|mov|mkv|m4v)(\?.*)?$/i.test(safeMedia) || safeMedia.includes('video/mp4')));

  const rawAvatar = raw.avatar || raw.user_avatar || raw.avatar_url;
  const avatar =
    rawAvatar && typeof rawAvatar === 'string' && (rawAvatar.startsWith('http') || rawAvatar.startsWith('/'))
      ? rawAvatar
      : undefined;

  const video = isVideo ? (raw.video || raw.video_url || safeMedia) : null;
  const image = isVideo ? null : (raw.image || raw.media_url || raw.mediaUrl || (safeMedia && !isVideo ? safeMedia : null));
  const cleanVideo = typeof video === 'string' && !video.startsWith('data:') ? video : null;
  const cleanImage = typeof image === 'string' && !image.startsWith('data:') ? image : null;
  const mediaUrl = cleanVideo || cleanImage || safeMedia || '';

  const rawInteractive = raw.interactiveData || raw.interactive_data || {};
  const normalizedTextStyle = normalizeStoryTextStyle(raw.textStyle || raw.textstyle || DEFAULT_STORY_TEXT_STYLE);
  const normalizedTextAlign = normalizeStoryTextAlign(
    raw.textAlign || raw.textalign || rawInteractive.textAlign
  );
  const normalizedTextEffects = normalizeStoryTextEffects(
    raw.textEffects || raw.texteffects || rawInteractive.textEffects
  );
  const normalizedColorHex = normalizeStoryHexColor(
    raw.textColorHex || raw.textcolorhex || raw.textColor || raw.textcolor || '#ffffff'
  );
  const normalizedPresetBg = normalizeStoryPresetBg(
    raw.presetBg || raw.presetbg || rawInteractive.presetBg
  );
  const mergedInteractiveData =
    raw.interactiveData || raw.interactive_data || normalizedPresetBg || normalizedTextAlign || normalizedTextEffects
      ? {
          ...rawInteractive,
          textAlign: normalizedTextAlign,
          textEffects: normalizedTextEffects,
          ...(normalizedPresetBg ? { presetBg: normalizedPresetBg } : {}),
        }
      : undefined;

  return {
    ...raw,
    id,
    name: authorName,
    user: authorName,
    username: authorName,
    avatar,
    media_url: mediaUrl,
    mediaUrl,
    image: cleanImage,
    video: cleanVideo,
    caption: raw.caption || raw.description || null,
    music: raw.music || raw.musicTrack || null,
    textOverlay: raw.textOverlay || raw.textoverlay || null,
    textoverlay: raw.textOverlay || raw.textoverlay || null,
    textStyle: normalizedTextStyle,
    textstyle: normalizedTextStyle,
    textAlign: normalizedTextAlign,
    textEffects: normalizedTextEffects,
    presetBg: normalizedPresetBg,
    textColorHex: normalizedColorHex,
    textcolorhex: normalizedColorHex,
    textSize: raw.textSize ?? raw.textsize ?? 16,
    textsize: raw.textSize ?? raw.textsize ?? 16,
    textX: raw.textX ?? raw.textx ?? 50,
    textx: raw.textX ?? raw.textx ?? 50,
    textY: raw.textY ?? raw.texty ?? 50,
    texty: raw.textY ?? raw.texty ?? 50,
    border: raw.border || 'none',
    stickers: Array.isArray(raw.stickers) ? raw.stickers : [],
    stickerScale: raw.stickerScale ?? raw.stickerscale ?? 1.0,
    stickerscale: raw.stickerScale ?? raw.stickerscale ?? 1.0,
    stickerX: raw.stickerX ?? raw.stickerx ?? 50,
    stickerx: raw.stickerX ?? raw.stickerx ?? 50,
    stickerY: raw.stickerY ?? raw.stickery ?? 30,
    stickery: raw.stickerY ?? raw.stickery ?? 30,
    interactiveData: mergedInteractiveData,
    timestamp: raw.timestamp || raw.created_at || new Date().toISOString(),
    created_at: raw.created_at || raw.timestamp || new Date().toISOString(),
    expires_at: raw.expires_at || new Date((Date.parse(String(raw.created_at || raw.timestamp || Date.now())) || Date.now()) + STORY_TTL_MS).toISOString(),
    profile_id: raw.profile_id || raw.user_id || undefined,
  };
}

/**
 * Fetch authoritative stories from public.nexus_stories in a SINGLE scoped query
 * with explicit columns, expiry filter, and 50-row cap.
 */
export async function fetchAuthoritativeStories(force = false): Promise<StoryItem[]> {
  const now = Date.now();
  if (!force && cachedStories && now - lastStoriesFetch < STALE_TIME_MS) {
    return cachedStories.filter(isGenuineActiveStory);
  }
  if (inFlightStoriesPromise && !force) {
    return inFlightStoriesPromise;
  }

  inFlightStoriesPromise = (async () => {
    const storiesMap = new Map<string, StoryItem>();
    const nowIso = new Date().toISOString();
    const cutoffIso = new Date(Date.now() - STORY_TTL_MS).toISOString();

    const client = getSupabase();
    if (client) {
      try {
        let queryRes: { data: any[] | null; error: any } = await client
          .from('nexus_stories')
          .select(STORY_SELECT_COLUMNS)
          .gt('expires_at', nowIso)
          .order('created_at', { ascending: false })
          .limit(50);

        if (queryRes.error && /column|does not exist|schema cache/i.test(String(queryRes.error.message || ''))) {
          queryRes = await client
            .from('nexus_stories')
            .select(STORY_SELECT_COLUMNS_FALLBACK)
            .gte('created_at', cutoffIso)
            .order('created_at', { ascending: false })
            .limit(50);
        }

        if (!queryRes.error && Array.isArray(queryRes.data)) {
          queryRes.data.forEach((s: any, idx: number) => {
            if (!isGenuineActiveStory(s)) return;
            const norm = normalizeStory(s, idx);
            if (norm.id) storiesMap.set(norm.id, norm);
          });
        }
      } catch (err) {
        console.warn('[StoriesService] nexus_stories table fetch error:', err);
      }
    }

    const result = Array.from(storiesMap.values()).sort((a, b) => {
      const ta = Date.parse(String(a.created_at || a.timestamp || 0)) || 0;
      const tb = Date.parse(String(b.created_at || b.timestamp || 0)) || 0;
      return tb - ta;
    });

    cachedStories = result;
    lastStoriesFetch = Date.now();
    inFlightStoriesPromise = null;
    return result;
  })();

  return inFlightStoriesPromise;
}

/**
 * Upload a media binary or base64 data to Supabase Storage photo-pit/stories.
 * NEVER returns a base64 data: URI fallback.
 */
export async function uploadMediaToCloudStorage(
  media: File | Blob | string,
  userId = 'artist',
  type: 'image' | 'video' = 'image'
): Promise<string> {
  if (!media) return '';
  if (typeof media === 'string' && (media.startsWith('http://') || media.startsWith('https://'))) {
    return media;
  }

  // 1. Try storageService dedicated helper
  try {
    const uploaded = await uploadStoryMediaToStorage(media, userId, type);
    if (uploaded && (uploaded.startsWith('http://') || uploaded.startsWith('https://'))) {
      return uploaded;
    }
  } catch (e) {
    if (isUploadSizeLimitError(e)) throw e;
    console.warn('[StoriesService] uploadStoryMediaToStorage failed, trying direct upload:', e);
  }

  // 2. Try direct Supabase photo-pit upload
  const client = getSupabase();
  if (client) {
    try {
      const ext = type === 'video' ? 'mp4' : 'webp';
      const fileName = `stories/${userId}_${Date.now()}.${ext}`;
      let binaryData: any = media;
      let contentType = type === 'video' ? 'video/mp4' : 'image/webp';

      if (typeof media === 'string' && media.startsWith('data:')) {
        const parts = media.split(',');
        const mime = parts[0].match(/:(.*?);/)?.[1] || contentType;
        const bstr = atob(parts[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        binaryData = new Blob([u8arr], { type: mime });
        contentType = mime;
      } else if (media instanceof File && media.type) {
        contentType = media.type;
      }

      const { data, error } = await client.storage.from(STORAGE_BUCKET).upload(fileName, binaryData, {
        contentType,
        cacheControl: '31536000',
        upsert: true,
      });

      if (isUploadSizeLimitError(error)) {
        throw error;
      }

      if (!error && data) {
        const { data: pub } = client.storage.from(STORAGE_BUCKET).getPublicUrl(fileName);
        if (pub?.publicUrl) {
          return pub.publicUrl;
        }
      }
    } catch (e) {
      if (isUploadSizeLimitError(e)) throw e;
      console.warn('[StoriesService] Direct photo-pit storage upload error:', e);
    }
  }

  // 3. Try authenticated /api/upload endpoint
  if (typeof media === 'string' && media.startsWith('data:')) {
    try {
      if (await getSupabaseAccessToken()) {
        const res = await authFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64Data: media,
            bucket: STORAGE_BUCKET,
            userId,
            fileNameToken: `story_${type}`,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.publicUrl && /^https?:\/\//i.test(json.publicUrl)) return json.publicUrl;
        }
      }
    } catch (e) {
      console.warn('[StoriesService] /api/upload failed:', e);
    }
  }

  throw new Error('Story media upload to cloud storage failed. Base64 data URIs are not permitted.');
}

/**
 * Publish a new story directly to Supabase public.nexus_stories (no base64, no manifest/API fan-out).
 */
export async function publishStoryAuthoritative(
  newStory: StoryItem,
  mediaFileOrBlob?: File | Blob | null,
  userProfile?: any
): Promise<StoryItem> {
  const client = getSupabase();
  let mediaUrl = newStory.media_url || newStory.image || newStory.video || '';
  const isVideo =
    !!newStory.video ||
    (mediaFileOrBlob && mediaFileOrBlob.type.startsWith('video/')) ||
    (typeof mediaUrl === 'string' && (mediaUrl.endsWith('.mp4') || mediaUrl.includes('video/mp4')));

  // Ensure any binary or data: media is uploaded to cloud storage
  if (mediaFileOrBlob) {
    mediaUrl = await uploadMediaToCloudStorage(
      mediaFileOrBlob,
      userProfile?.id || 'artist',
      isVideo ? 'video' : 'image'
    );
  } else if (mediaUrl && mediaUrl.startsWith('data:')) {
    mediaUrl = await uploadMediaToCloudStorage(
      mediaUrl,
      userProfile?.id || 'artist',
      isVideo ? 'video' : 'image'
    );
  }

  if (mediaUrl && mediaUrl.startsWith('data:')) {
    throw new Error('Cannot publish story with inline base64 data URL.');
  }

  const createdAt = newStory.created_at || new Date().toISOString();
  const expiresAt = newStory.expires_at || new Date(Date.now() + STORY_TTL_MS).toISOString();
  const safeAvatar =
    typeof newStory.avatar === 'string' && !newStory.avatar.startsWith('data:') ? newStory.avatar : undefined;

  const normalizedAlign = normalizeStoryTextAlign(
    newStory.textAlign || newStory.interactiveData?.textAlign
  );
  const normalizedTextEffects = normalizeStoryTextEffects(
    newStory.textEffects || newStory.interactiveData?.textEffects
  );
  const normalizedColorHex = normalizeStoryHexColor(
    newStory.textColorHex || newStory.textcolorhex || '#ffffff'
  );
  const normalizedPreset = normalizeStoryPresetBg(
    newStory.presetBg || newStory.interactiveData?.presetBg
  );
  const normalizedStyle = normalizeStoryTextStyle(newStory.textStyle || newStory.textstyle);
  const enrichedInteractiveData = {
    ...(newStory.interactiveData || {}),
    textAlign: normalizedAlign,
    textEffects: normalizedTextEffects,
    ...(normalizedPreset ? { presetBg: normalizedPreset } : {}),
  };

  const finalStory: StoryItem = {
    ...newStory,
    avatar: safeAvatar,
    media_url: mediaUrl || '',
    mediaUrl: mediaUrl || '',
    image: isVideo ? null : mediaUrl || null,
    video: isVideo ? mediaUrl || null : null,
    textStyle: normalizedStyle,
    textstyle: normalizedStyle,
    textColorHex: normalizedColorHex,
    textcolorhex: normalizedColorHex,
    textAlign: normalizedAlign,
    textEffects: normalizedTextEffects,
    presetBg: normalizedPreset,
    interactiveData: enrichedInteractiveData,
    created_at: createdAt,
    timestamp: createdAt,
    expires_at: expiresAt,
    profile_id: userProfile?.id || newStory.profile_id,
  };

  if (client && finalStory.profile_id) {
    const payload: Record<string, any> = {
      id: finalStory.id && finalStory.id.includes('-') ? finalStory.id : undefined,
      profile_id: finalStory.profile_id,
      media_url: finalStory.media_url || '',
      caption: finalStory.caption || null,
      username: finalStory.username || finalStory.name || null,
      avatar: finalStory.avatar || null,
      image: finalStory.image || null,
      video: finalStory.video || null,
      music: finalStory.music || null,
      textoverlay: finalStory.textOverlay || null,
      textstyle: finalStory.textStyle || DEFAULT_STORY_TEXT_STYLE,
      textcolorhex: finalStory.textColorHex || '#ffffff',
      textsize: finalStory.textSize || 16,
      textx: finalStory.textX || 50,
      texty: finalStory.textY || 50,
      border: finalStory.border || 'none',
      stickers: finalStory.stickers || [],
      stickerscale: finalStory.stickerScale || 1.0,
      stickerx: finalStory.stickerX || 50,
      stickery: finalStory.stickerY || 30,
      interactive_data: finalStory.interactiveData || null,
      expires_at: expiresAt,
      created_at: createdAt,
    };

    const { error: insertErr } = await client.from('nexus_stories').insert([payload]);
    if (insertErr && /column|does not exist|schema cache/i.test(String(insertErr.message || ''))) {
      delete payload.interactive_data;
      delete payload.expires_at;
      const { error: retryErr } = await client.from('nexus_stories').insert([payload]);
      if (retryErr) {
        console.error('[StoriesService] nexus_stories insert failed after fallback:', retryErr);
        throw new Error(
          `Could not publish story to cloud (${retryErr.message || retryErr.code || 'database error'}).`
        );
      }
    } else if (insertErr) {
      console.error('[StoriesService] nexus_stories insert failed:', insertErr);
      throw new Error(
        `Could not publish story to cloud (${insertErr.message || insertErr.code || 'database error'}).`
      );
    }
  }

  // Update LocalStorage cache (only genuine active stories with non-data URLs)
  try {
    const raw = localStorage.getItem('nexus_pit_stories_v2');
    const existing: StoryItem[] = raw ? JSON.parse(raw) : [];
    const merged = [finalStory, ...existing.filter((s) => s.id !== finalStory.id && isGenuineActiveStory(s))];
    localStorage.setItem('nexus_pit_stories_v2', JSON.stringify(merged));
  } catch (_) {}

  cachedStories = null;
  lastStoriesFetch = 0;

  return finalStory;
}

/**
 * Retained for compatibility: returns authoritative stories without extra network fan-out.
 */
export async function syncLocalStoriesToCloud(): Promise<StoryItem[]> {
  return fetchAuthoritativeStories(false);
}
