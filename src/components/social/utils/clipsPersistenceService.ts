import localforage from 'localforage';
import { getSupabase } from '../../../supabase';
import { ensureProfileRowExists, getPersistentUserUuid } from './postSyncUtils';
import { SILHOUETTE_BAND_SVG, SILHOUETTE_USER_SVG } from '../../../utils/imageFallbacks';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';

export interface PersistedClip {
  id: any;
  creator: string;
  role: string;
  avatar: string;
  caption: string;
  title?: string;
  videoUrl: string;
  video_url?: string;
  likes: number;
  likes_count?: number;
  comments: number;
  comments_count?: number;
  shares: number;
  shares_count?: number;
  reposts: number;
  views: number;
  views_count?: number;
  audio: string;
  hasLiked: boolean;
  isFollowed?: boolean;
  thumbnailUrl?: string;
  thumbnail_url?: string;
  created_at?: string;
  user_id?: string;
  profile_id?: string;
  bandName?: string;
  band_name?: string;
  band_id?: string | null;
  workspace_type?: string | null;
  songTitle?: string;
  song_title?: string;
  tags?: string[];
  username?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  breakdownDropSec?: number | null;
  pinnedAttachment?: any;
  comments_list?: any[];
  liked_by?: string[];
}

// Dedicated IndexedDB store for high-capacity binary video files and blobs
export const clipsMediaStore = localforage.createInstance({
  name: 'NexusCore_Offline_DB',
  storeName: 'clips_media_store',
});

// Default scene video streams for seeded demo clips only
export const SCENE_PERFORMANCE_VIDEOS = [
  'https://www.youtube.com/watch?v=Vrrr4B029Q8',
  'https://www.youtube.com/watch?v=jQ26iMGJbW4',
  'https://www.youtube.com/watch?v=sUNAHriFXj0',
  'https://www.youtube.com/watch?v=qs6xYfN2YLY',
];

const DEFAULT_DEMO_CLIP_IDS = new Set(['c1', 'c2', 'c3']);

export function normalizeClipsApiResponse(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.clips)) return data.clips;
  return [];
}

export interface ClipIdentityScope {
  isBandWorkspace: boolean;
  bandId: string | null;
  workspaceType: string;
  creatorName: string;
  bandName: string;
  avatarUrl: string;
  roleBadge: string;
}

export function resolveClipIdentityScope(
  userProfile?: any,
  activeBand?: any,
  portalRole?: string,
  overrideBandName?: string
): ClipIdentityScope {
  const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
  const bandId = isBandWorkspace ? String(activeBand.id) : null;
  const workspaceType = isBandWorkspace ? 'band' : String(portalRole || userProfile?.account_type || 'personal');

  if (isBandWorkspace && activeBand) {
    const bandName = String(overrideBandName || activeBand.name || userProfile?.band_name || 'Scene Band').trim();
    const avatarUrl =
      activeBand.avatar_url ||
      activeBand.logo_url ||
      activeBand.avatar ||
      SILHOUETTE_BAND_SVG;
    return {
      isBandWorkspace: true,
      bandId,
      workspaceType: 'band',
      creatorName: bandName,
      bandName,
      avatarUrl,
      roleBadge: 'Band',
    };
  }

  const creatorName = String(
    userProfile?.full_name || userProfile?.username || userProfile?.name || 'Anonymous'
  ).trim();
  const bandName = String(
    overrideBandName || userProfile?.band_name || creatorName || 'Scene Band'
  ).trim();
  const avatarUrl = userProfile?.avatar_url || userProfile?.avatar || SILHOUETTE_USER_SVG;
  const roleBadge = String(
    userProfile?.role_badge || userProfile?.account_type || (portalRole === 'promoter' ? 'Promoter' : portalRole === 'label' ? 'Label' : 'Operator')
  );

  return {
    isBandWorkspace: false,
    bandId: null,
    workspaceType,
    creatorName,
    bandName,
    avatarUrl,
    roleBadge,
  };
}

export function isClipOwnedByActiveIdentity(
  clip: any,
  userProfile?: any,
  activeBand?: any,
  portalRole?: string
): boolean {
  if (!clip) return false;

  const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
  const clipBandId = clip.band_id ? String(clip.band_id).trim().toLowerCase() : '';
  const activeBandId = activeBand?.id ? String(activeBand.id).trim().toLowerCase() : '';

  if (isBandWorkspace && activeBandId && clipBandId && clipBandId === activeBandId) {
    return true;
  }

  const userIds = new Set(
    [userProfile?.id, userProfile?.user_id]
      .filter((v) => typeof v === 'string' || typeof v === 'number')
      .map((v) => String(v).trim().toLowerCase())
      .filter(Boolean)
  );

  const clipOwnerIds = [clip.user_id, clip.profile_id, clip.creator_id]
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map((v) => String(v).trim().toLowerCase())
    .filter(Boolean);

  if (clipOwnerIds.some((id) => userIds.has(id))) {
    return true;
  }

  return false;
}

function getLikedClipsStorageKey(userId?: string): string {
  const cleanUser = String(userId || 'anon').trim().toLowerCase() || 'anon';
  return `nexus_liked_clips_${cleanUser}`;
}

export function getLikedClipIds(userId?: string): Set<string> {
  const result = new Set<string>();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(getLikedClipsStorageKey(userId));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (id !== null && id !== undefined) {
              result.add(String(id).trim().toLowerCase());
            }
          });
        }
      }
    }
  } catch (_) {}
  return result;
}

export function setClipLikedState(userId: string | undefined, clipId: any, liked: boolean): void {
  if (clipId === null || clipId === undefined) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const key = getLikedClipsStorageKey(userId);
      const current = getLikedClipIds(userId);
      const normId = String(clipId).trim().toLowerCase();
      if (liked) {
        current.add(normId);
      } else {
        current.delete(normId);
      }
      localStorage.setItem(key, JSON.stringify(Array.from(current)));
    }
  } catch (_) {}
}

/**
 * Stores a video file or blob in IndexedDB so it survives browser restarts, reloads, and offline mode.
 * Uses .slice() to ensure standard Structured Clone compatibility across Safari and WebKit.
 */
export async function saveClipMediaBlob(clipId: string | number, fileOrBlob: File | Blob): Promise<void> {
  if (!fileOrBlob || !clipId) return;
  try {
    const idStr = String(clipId).trim();
    const key = `clip_media_${idStr.toLowerCase()}`;
    const cleanBlob = fileOrBlob instanceof Blob
      ? fileOrBlob.slice(0, fileOrBlob.size, fileOrBlob.type || 'video/mp4')
      : fileOrBlob;

    await clipsMediaStore.setItem(key, cleanBlob);
  } catch (err) {
    console.warn(`[ClipsPersistence] Failed to store blob in IndexedDB for clip "${clipId}":`, err);
  }
}

/**
 * Retrieves a saved video blob from IndexedDB.
 */
export async function getClipMediaBlob(clipId: string | number): Promise<Blob | null> {
  if (!clipId) return null;
  try {
    const idStr = String(clipId).trim();
    let blob = await clipsMediaStore.getItem<Blob>(`clip_media_${idStr.toLowerCase()}`);
    if (!blob) blob = await clipsMediaStore.getItem<Blob>(`clip_media_${idStr}`);
    if (!blob) blob = await clipsMediaStore.getItem<Blob>(idStr.toLowerCase());
    if (!blob) blob = await clipsMediaStore.getItem<Blob>(idStr);
    return blob || null;
  } catch (err) {
    console.warn(`[ClipsPersistence] Error reading blob for clip "${clipId}":`, err);
    return null;
  }
}

export const DELETED_CLIPS_STORAGE_KEY = 'nexus_deleted_clips';

export const KNOWN_GHOST_CLIP_IDS = new Set<string>([
  'f64469f8-0340-4b31-acb5-f8b4a9d7e487',
  '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
]);

export function getDeletedClipIds(): Set<string> {
  const result = new Set<string>(Array.from(KNOWN_GHOST_CLIP_IDS));
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(DELETED_CLIPS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((id: any) => {
            if (id) result.add(String(id).toLowerCase().trim());
          });
        }
      }
    }
  } catch (_) {}
  return result;
}

export function markClipDeleted(clipId: string | number): void {
  if (!clipId) return;
  try {
    const idStr = String(clipId).toLowerCase().trim();
    const current = getDeletedClipIds();
    current.add(idStr);
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(DELETED_CLIPS_STORAGE_KEY, JSON.stringify(Array.from(current)));
    }
    purgeGhostClipsFromStorage();
  } catch (_) {}
}

export function isGhostOrDeletedClip(clip: any): boolean {
  if (!clip) return true;
  const deletedSet = getDeletedClipIds();
  const idStr = String(clip.id || '').toLowerCase().trim();
  if (idStr && deletedSet.has(idStr)) return true;

  const bandOrCreator = String(clip.bandName || clip.band_name || clip.creator || clip.username || '').toLowerCase().trim();
  const caption = String(clip.caption || clip.title || '').toLowerCase().trim();
  const vidUrl = String(clip.videoUrl || clip.video_url || '').toLowerCase().trim();
  const audio = String(clip.audio || clip.songTitle || '').toLowerCase().trim();

  const isVE = bandOrCreator.includes('virulent excision') || caption.includes('virulent excision');
  const isDevourmentEmbed = vidUrl.includes('jq26imgjbw4') || vidUrl.includes('devourment') || audio.includes('devourment') || audio.includes('pious impiety');

  if (isVE && isDevourmentEmbed) {
    return true;
  }

  return false;
}

export function purgeGhostClipsFromStorage(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem('nexus_saved_clips');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter(c => !isGhostOrDeletedClip(c));
          localStorage.setItem('nexus_saved_clips', JSON.stringify(cleaned));
        }
      }
    }
    Array.from(KNOWN_GHOST_CLIP_IDS).forEach((id) => {
      clipsMediaStore.removeItem(`clip_media_${id}`).catch(() => {});
      clipsMediaStore.removeItem(id).catch(() => {});
    });
  } catch (_) {}
}

export async function resolveClipVideoPlaybackUrl(clipId: string | number, currentUrl: string): Promise<string> {
  const idStr = String(clipId || '').trim();

  if (isGhostOrDeletedClip({ id: clipId })) {
    return '';
  }

  if (
    currentUrl &&
    (currentUrl.startsWith('http://') || currentUrl.startsWith('https://') || currentUrl.startsWith('/uploads/')) &&
    !currentUrl.startsWith('blob:')
  ) {
    return currentUrl;
  }

  try {
    const localBlob = await getClipMediaBlob(clipId);
    if (localBlob && localBlob.size > 0) {
      return URL.createObjectURL(localBlob);
    }
  } catch (e) {
    console.warn(`[ClipsPersistence] Could not revive blob for clip "${clipId}":`, e);
  }

  // Only provide seeded demo fallbacks for explicit demo clips; never hijack user uploads with unrelated YouTube URLs.
  if (DEFAULT_DEMO_CLIP_IDS.has(idStr.toLowerCase())) {
    const charCodeSum = idStr.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return SCENE_PERFORMANCE_VIDEOS[charCodeSum % SCENE_PERFORMANCE_VIDEOS.length] || '';
  }

  if (!currentUrl || currentUrl.startsWith('blob:') || currentUrl.startsWith('data:image')) {
    return '';
  }

  return currentUrl;
}

/**
 * Generates a capped thumbnail Blob (<= 720px, WebP with JPEG fallback) from a video File or Blob.
 */
export function generateVideoThumbnailBlob(file: File | Blob): Promise<Blob | null> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let tempUrl = '';

    const finish = (result: Blob | null) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (tempUrl) {
        try { URL.revokeObjectURL(tempUrl); } catch (_) {}
      }
      resolve(result);
    };

    try {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      tempUrl = URL.createObjectURL(file);
      video.src = tempUrl;

      video.onloadeddata = () => {
        try {
          video.currentTime = Math.min(1.0, (video.duration || 2) / 2);
        } catch (_) {
          finish(null);
        }
      };

      video.onseeked = () => {
        try {
          let width = video.videoWidth || 480;
          let height = video.videoHeight || 854;
          const maxDim = 720;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.max(1, Math.round((height * maxDim) / width));
              width = maxDim;
            } else {
              width = Math.max(1, Math.round((width * maxDim) / height));
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(null);
            return;
          }
          ctx.drawImage(video, 0, 0, width, height);
          if (typeof canvas.toBlob === 'function') {
            canvas.toBlob(
              (webpBlob) => {
                if (webpBlob && webpBlob.size > 0) {
                  finish(webpBlob);
                } else {
                  canvas.toBlob((jpgBlob) => finish(jpgBlob && jpgBlob.size > 0 ? jpgBlob : null), 'image/jpeg', 0.8);
                }
              },
              'image/webp',
              0.8
            );
          } else {
            finish(null);
          }
        } catch (_) {
          finish(null);
        }
      };

      video.onerror = () => finish(null);
      timer = setTimeout(() => finish(null), 3500);
    } catch (_) {
      finish(null);
    }
  });
}

/**
 * Generates a capped 720px JPEG/WebP data URI thumbnail from a video file or blob.
 */
export function generateVideoThumbnail(file: File | Blob): Promise<string> {
  return generateVideoThumbnailBlob(file).then((blob) => {
    if (!blob) return '';
    return new Promise<string>((resolve) => {
      try {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      } catch (_) {
        resolve('');
      }
    });
  });
}

export async function reviveClipsArray(clips: PersistedClip[]): Promise<PersistedClip[]> {
  if (!Array.isArray(clips) || clips.length === 0) return [];

  const validClips = clips.filter(c => !isGhostOrDeletedClip(c));
  const revived = await Promise.all(
    validClips.map(async (clip) => {
      const rawUrl = clip.videoUrl || clip.video_url || '';
      if (!rawUrl || rawUrl.startsWith('blob:') || rawUrl.startsWith('idb:') || rawUrl.startsWith('data:image')) {
        const resolvedUrl = await resolveClipVideoPlaybackUrl(clip.id, rawUrl);
        return {
          ...clip,
          videoUrl: resolvedUrl,
          video_url: resolvedUrl,
        };
      }
      return clip;
    })
  );

  return revived;
}

const viewedClipsSessionCache = new Map<string, number>();

export async function trackRealClipView(
  clipId: string | number,
  currentViews: number,
  onUpdate?: (newViews: number) => void
): Promise<number> {
  const idStr = String(clipId);
  const now = Date.now();
  const lastViewTime = viewedClipsSessionCache.get(idStr) || 0;

  if (now - lastViewTime < 20000) {
    return currentViews;
  }
  viewedClipsSessionCache.set(idStr, now);

  const nextViews = (currentViews || 0) + 1;
  if (onUpdate) onUpdate(nextViews);

  try {
    const raw = localStorage.getItem('nexus_saved_clips');
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const updated = list.map((c: any) => (c.id === clipId ? { ...c, views: nextViews, views_count: nextViews } : c));
        localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
      }
    }
  } catch (_) {}

  return nextViews;
}

/**
 * Aggregates metrics for the creator/band clips dashboard strictly scoped to active identity.
 */
export function calculateClipsDashboardStats(
  clips: PersistedClip[],
  currentUserId?: string,
  userProfile?: any,
  activeBand?: any,
  portalRole?: string
) {
  const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
  const userClips = clips.filter((c) => isClipOwnedByActiveIdentity(c, userProfile || (currentUserId ? { id: currentUserId } : undefined), activeBand, portalRole));

  const targetList =
    userClips.length > 0
      ? userClips
      : !currentUserId && !isBandWorkspace && !userProfile?.id
        ? clips
        : [];

  const totalViews = targetList.reduce((acc, c) => acc + (Number(c.views) || Number((c as any).views_count) || 0), 0);
  const totalLikes = targetList.reduce((acc, c) => acc + (Number(c.likes) || Number((c as any).likes_count) || 0), 0);
  const totalComments = targetList.reduce((acc, c) => acc + (Number(c.comments) || Number((c as any).comments_count) || 0), 0);
  const totalShares = targetList.reduce((acc, c) => acc + (Number(c.shares) || Number((c as any).shares_count) || 0), 0);
  const totalInteractions = totalLikes + totalComments + totalShares;

  const avgEngagementRate = totalViews > 0 ? ((totalInteractions / totalViews) * 100).toFixed(1) : '0.0';

  const completionRate = totalViews > 0
    ? Math.min(98.5, Math.max(45.0, 68 + (Number(avgEngagementRate) * 1.5))).toFixed(1)
    : '0.0';

  return {
    totalViews,
    totalLikes,
    totalComments,
    totalShares,
    avgEngagementRate: `${avgEngagementRate}%`,
    completionRate: `${completionRate}%`,
    clipsCount: targetList.length,
    userClipsCount: userClips.length,
    activeClips: targetList,
  };
}

export function isUUID(str: any): boolean {
  return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim());
}

export function generateClipUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch (_) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Resolves a valid UUID satisfying the clips.user_id foreign key constraint
 * without falling back to a hardcoded user account ID.
 */
export async function resolveValidClipUserId(supabaseClient: any, userProfile: any): Promise<string> {
  if (supabaseClient) {
    try {
      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (sessionData?.session?.user?.id && isUUID(sessionData.session.user.id)) {
        return sessionData.session.user.id;
      }
    } catch (_) {}

    const candidateId = userProfile?.id || userProfile?.user_id;
    if (isUUID(candidateId)) {
      try {
        const { data: verifiedProf } = await supabaseClient
          .from('profiles')
          .select('id')
          .eq('id', candidateId)
          .maybeSingle();
        if (verifiedProf?.id) {
          return verifiedProf.id;
        }
      } catch (_) {}
      return candidateId;
    }

    if (userProfile?.email) {
      try {
        const { data: prof } = await supabaseClient
          .from('profiles')
          .select('id')
          .ilike('email', userProfile.email.trim())
          .maybeSingle();
        if (prof?.id && isUUID(prof.id)) {
          return prof.id;
        }
      } catch (_) {}
    }
  }

  const profileId = userProfile?.id || userProfile?.user_id;
  if (isUUID(profileId)) return profileId;

  try {
    const stored = localStorage.getItem('nexus_core_user_profile');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (isUUID(parsed?.id)) return parsed.id;
      if (isUUID(parsed?.user_id)) return parsed.user_id;
    }
  } catch (_) {}

  const uniqueUserUuid = getPersistentUserUuid(userProfile?.id, userProfile);
  if (supabaseClient) {
    try {
      await ensureProfileRowExists(supabaseClient, uniqueUserUuid, userProfile);
    } catch (_) {}
  }
  return uniqueUserUuid;
}

/**
 * Persists clip edits, likes, comments, and rich metadata across Supabase (`clips` + `nexus_posts` JSONB) and `/api/clips/sync`.
 */
export async function syncClipMetadataToBackend(
  clipId: string | number,
  clipData: any,
  supabaseClient?: any
): Promise<void> {
  if (!clipId || !clipData) return;
  const idStr = String(clipId).trim();
  const backupPostId = idStr.startsWith('clip_') ? idStr : `clip_${idStr}`;
  const cleanClipData = {
    ...clipData,
    id: idStr,
    video_url: clipData.video_url || clipData.videoUrl || '',
    videoUrl: clipData.videoUrl || clipData.video_url || '',
    thumbnail_url: clipData.thumbnail_url || clipData.thumbnailUrl || '',
    thumbnailUrl: clipData.thumbnailUrl || clipData.thumbnail_url || '',
    likes_count: Number(clipData.likes_count ?? clipData.likes ?? 0),
    comments_count: Number(clipData.comments_count ?? clipData.comments ?? 0),
    shares_count: Number(clipData.shares_count ?? clipData.shares ?? 0),
    views_count: Number(clipData.views_count ?? clipData.views ?? 0),
  };

  if (supabaseClient && isUUID(idStr)) {
    try {
      const safeOwnerId = cleanClipData.user_id || cleanClipData.profile_id;
      if (isUUID(safeOwnerId)) {
        await supabaseClient.from('nexus_posts').upsert(
          [
            {
              id: backupPostId,
              user_id: safeOwnerId,
              profile_id: safeOwnerId,
              media_url: cleanClipData.video_url || null,
              created_at: cleanClipData.created_at || new Date().toISOString(),
              data: { ...cleanClipData, is_clip: true },
            },
          ],
          { onConflict: 'id' }
        );
      }
    } catch (_) {}
  }

  try {
    if (await getSupabaseAccessToken()) {
      await authFetch('/api/clips/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clipId: idStr,
          clip: cleanClipData,
        }),
      });
    }
  } catch (_) {}
}

export const IS_CLIPS_MANIFEST_ENABLED = false;

export async function fetchClipsManifest(): Promise<any[]> {
  if (!IS_CLIPS_MANIFEST_ENABLED) {
    return [];
  }
  const client = getSupabase();
  if (!client) return [];
  try {
    const { data, error } = await client.storage.from('clips').download('clips_manifest.json');
    if (error || !data) return [];
    const text = await data.text();
    return JSON.parse(text);
  } catch (_) {
    return [];
  }
}
