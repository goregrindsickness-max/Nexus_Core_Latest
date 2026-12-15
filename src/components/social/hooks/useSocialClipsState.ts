import { useState, useEffect } from 'react';
import { getSupabase } from '../../../supabase';
import {
  reviveClipsArray,
  clipsMediaStore,
  isGhostOrDeletedClip,
  markClipDeleted,
  purgeGhostClipsFromStorage,
  normalizeClipsApiResponse,
  getLikedClipIds,
  isUUID,
} from '../utils/clipsPersistenceService';
import { authFetch, getSupabaseAccessToken } from '../../../utils/apiConfig';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { SILHOUETTE_BAND_SVG, SILHOUETTE_USER_SVG } from '../../../utils/imageFallbacks';

const CLIPS_STALE_TIME_MS = 10 * 60 * 1000;
let lastClipsFetchAt = 0;

const FULL_CLIPS_SELECT =
  'id, user_id, profile_id, video_url, caption, title, description, thumbnail_url, song_title, band_name, band_id, workspace_type, likes_count, comments_count, shares_count, views_count, tags, breakdown_drop_sec, trim_start_sec, trim_end_sec, pinned_attachment, created_at';
const CORE_CLIPS_SELECT = 'id, user_id, video_url, caption, song_title, band_name, created_at';

export interface UseSocialClipsStateParams {
  triggerNotification?: (msg: string) => void;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
}

export function useSocialClipsState({
  triggerNotification,
  userProfile,
}: UseSocialClipsStateParams) {
  const [clips, setClips] = useState<{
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
    trimStartSec?: number;
    trimEndSec?: number;
    breakdownDropSec?: number | null;
    pinnedAttachment?: {
      type: 'show' | 'merch';
      title: string;
      subtitle: string;
      price: string;
      itemId?: string;
      id?: string;
      ctaLabel?: string;
    } | null;
    comments_list?: any[];
    liked_by?: string[];
  }[]>(() => {
    try {
      purgeGhostClipsFromStorage();
      const saved = localStorage.getItem('nexus_saved_clips');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sanitized = parsed.filter((c) => !isGhostOrDeletedClip(c));
          localStorage.setItem('nexus_saved_clips', JSON.stringify(sanitized));
          return sanitized;
        }
      }
    } catch (_) {}
    return [];
  });

  const [showUploadClipModal, setShowUploadClipModal] = useState(false);
  const [newClipCaption, setNewClipCaption] = useState('');
  const [newClipVideoUrl, setNewClipVideoUrl] = useState('');
  const [selectedClipFile, setSelectedClipFile] = useState<File | null>(null);
  const [newClipTitle, setNewClipTitle] = useState('');
  const [isUploadingClip, setIsUploadingClip] = useState(false);
  const [selectedClipThumbnailFile, setSelectedClipThumbnailFile] = useState<File | null>(null);
  const [newClipThumbnailUrl, setNewClipThumbnailUrl] = useState('');
  const [clipDuration, setClipDuration] = useState<number>(15);

  const [newClipSongTitle, setNewClipSongTitle] = useState('');
  const [newClipBandName, setNewClipBandName] = useState('');
  const [newClipTags, setNewClipTags] = useState('');

  const [showClipsAnalyticsModal, setShowClipsAnalyticsModal] = useState(false);
  const [showMyClipsModal, setShowMyClipsModal] = useState(false);
  const [activeClipComments, setActiveClipComments] = useState<any | null>(null);
  const [activeClipShare, setActiveClipShare] = useState<any | null>(null);
  const [activeClipMetrics, setActiveClipMetrics] = useState<any | null>(null);
  const [newClipCommentText, setNewClipCommentText] = useState('');

  const deleteClip = async (clipId: string | number) => {
    const idStr = String(clipId).trim();
    markClipDeleted(idStr);
    invalidateSupabaseQueryCache('social_clips_');

    setClips((prev) => {
      const updated = prev.filter(
        (c) => String(c.id).trim().toLowerCase() !== idStr.toLowerCase() && !isGhostOrDeletedClip(c)
      );
      try {
        localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    try {
      await clipsMediaStore.removeItem(`clip_media_${idStr.toLowerCase()}`);
      await clipsMediaStore.removeItem(`clip_media_${idStr}`);
      await clipsMediaStore.removeItem(idStr.toLowerCase());
      await clipsMediaStore.removeItem(idStr);
    } catch (_) {}

    const supabaseClient = getSupabase();
    if (supabaseClient) {
      try {
        let activeUid = isUUID(userProfile?.id) ? String(userProfile.id) : '';
        if (!activeUid) {
          try {
            const { data: sess } = await supabaseClient.auth.getSession();
            if (isUUID(sess?.session?.user?.id)) {
              activeUid = sess.session.user.id;
            }
          } catch (_) {}
        }

        if (activeUid) {
          await supabaseClient.from('clips').delete().eq('id', clipId).eq('user_id', activeUid);
          const backupId = idStr.startsWith('clip_') ? idStr : `clip_${idStr}`;
          await supabaseClient
            .from('nexus_posts')
            .delete()
            .eq('id', backupId)
            .eq('user_id', activeUid);
        }
      } catch (err) {
        console.error('Failed to delete clip from database:', err);
      }
    }

    try {
      if (await getSupabaseAccessToken()) {
        const res = await authFetch(`/api/clips/${encodeURIComponent(idStr)}`, { method: 'DELETE' });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          if (errBody?.error) {
            triggerNotification?.(errBody.error);
          }
        }
      }
    } catch (_) {}
  };

  useEffect(() => {
    let isMounted = true;

    const initLocalClips = async () => {
      try {
        purgeGhostClipsFromStorage();
        const saved = localStorage.getItem('nexus_saved_clips');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const sanitized = parsed.filter((c) => !isGhostOrDeletedClip(c));
            const revived = await reviveClipsArray(sanitized);
            if (isMounted) {
              setClips(revived.filter((c) => !isGhostOrDeletedClip(c)));
            }
          }
        }
      } catch (_) {}
    };
    initLocalClips();

    const fetchClips = async (force = false) => {
      if (!force && lastClipsFetchAt > 0 && Date.now() - lastClipsFetchAt < CLIPS_STALE_TIME_MS) {
        return;
      }
      lastClipsFetchAt = Date.now();

      let apiClips: any[] = [];
      try {
        const aRes = await authFetch('/api/clips');
        if (aRes.ok) {
          const aData = await aRes.json();
          apiClips = normalizeClipsApiResponse(aData).filter((c: any) => !isGhostOrDeletedClip(c));
        }
      } catch (_) {}

      const supabaseClient = getSupabase();

      try {
        const mergedRawMap = new Map<string, any>();
        const mergeSourceRecord = (raw: any) => {
          if (!raw || !raw.id || isGhostOrDeletedClip(raw)) return;
          const cleanId = String(raw.id).replace(/^clip_post_/, '').replace(/^clip_/, '');
          const key = cleanId.toLowerCase();
          const prev = mergedRawMap.get(key) || {};
          mergedRawMap.set(key, {
            ...prev,
            ...raw,
            id: cleanId,
            likes_count: Math.max(Number(prev.likes_count ?? prev.likes ?? 0), Number(raw.likes_count ?? raw.likes ?? 0)),
            comments_count: Math.max(Number(prev.comments_count ?? prev.comments ?? 0), Number(raw.comments_count ?? raw.comments ?? 0)),
            shares_count: Math.max(Number(prev.shares_count ?? prev.shares ?? 0), Number(raw.shares_count ?? raw.shares ?? 0)),
            views_count: Math.max(Number(prev.views_count ?? prev.views ?? 0), Number(raw.views_count ?? raw.views ?? 0)),
            pinnedAttachment: raw.pinnedAttachment ?? raw.pinned_attachment ?? prev.pinnedAttachment ?? prev.pinned_attachment,
            breakdownDropSec: raw.breakdownDropSec ?? raw.breakdown_drop_sec ?? prev.breakdownDropSec ?? prev.breakdown_drop_sec,
            trimStartSec: raw.trimStartSec ?? raw.trim_start_sec ?? prev.trimStartSec ?? prev.trim_start_sec,
            trimEndSec: raw.trimEndSec ?? raw.trim_end_sec ?? prev.trimEndSec ?? prev.trim_end_sec,
            band_id: raw.band_id ?? prev.band_id ?? null,
            workspace_type: raw.workspace_type ?? prev.workspace_type ?? null,
            comments_list:
              Array.isArray(raw.comments_list) && raw.comments_list.length >= (Array.isArray(prev.comments_list) ? prev.comments_list.length : 0)
                ? raw.comments_list
                : prev.comments_list,
          });
        };

        if (supabaseClient) {
          try {
            if (force) invalidateSupabaseQueryCache('social_clips_');
            const { data: cData, error: cErr } = await cachedSupabaseQuery(
              'social_clips_rows_v2',
              async () => {
                const fullRes = await supabaseClient
                  .from('clips')
                  .select(FULL_CLIPS_SELECT)
                  .order('created_at', { ascending: false })
                  .limit(40);
                if (!fullRes.error) return fullRes;
                // Fallback if optional schema columns do not exist yet
                return await supabaseClient
                  .from('clips')
                  .select(CORE_CLIPS_SELECT)
                  .order('created_at', { ascending: false })
                  .limit(40);
              },
              60_000
            );
            if (!cErr && Array.isArray(cData)) {
              cData.forEach(mergeSourceRecord);
            }
          } catch (_) {}

          // Hydrate rich JSONB clip backup rows from nexus_posts
          try {
            const { data: postClipsData, error: postClipsErr } = await cachedSupabaseQuery(
              'social_clips_posts_backup_v1',
              async () =>
                await supabaseClient
                  .from('nexus_posts')
                  .select('id, user_id, profile_id, media_url, data, created_at')
                  .like('id', 'clip_%')
                  .order('created_at', { ascending: false })
                  .limit(40),
              60_000
            );
            if (!postClipsErr && Array.isArray(postClipsData)) {
              postClipsData.forEach((row: any) => {
                const d = row?.data && typeof row.data === 'object' ? row.data : {};
                mergeSourceRecord({
                  ...d,
                  id: String(row.id).replace(/^clip_post_/, '').replace(/^clip_/, ''),
                  user_id: row.user_id || row.profile_id || d.user_id,
                  profile_id: row.profile_id || row.user_id || d.profile_id,
                  video_url: d.video_url || d.videoUrl || row.media_url,
                  created_at: row.created_at || d.created_at,
                });
              });
            }
          } catch (_) {}
        }

        if (apiClips.length > 0) {
          apiClips.forEach(mergeSourceRecord);
        }

        const dbClips = Array.from(mergedRawMap.values()).sort(
          (a: any, b: any) =>
            new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
        );

        if (dbClips.length > 0) {
          const userIds = Array.from(
            new Set(dbClips.map((c: any) => c.user_id || c.profile_id).filter(Boolean))
          );
          const profilesMap: { [key: string]: any } = {};

          if (userIds.length > 0 && supabaseClient) {
            const cleanUserIds = userIds.filter((id) => isUUID(String(id)));
            if (cleanUserIds.length > 0) {
              const profileCacheKey = `social_clips_profiles_${cleanUserIds.slice().sort().join(',')}`;
              const { data: profiles } = await cachedSupabaseQuery(
                profileCacheKey,
                async () =>
                  await supabaseClient
                    .from('profiles')
                    .select('id, full_name, console_handle, avatar_url, account_type, role')
                    .in('id', cleanUserIds),
                60_000
              );

              if (profiles) {
                profiles.forEach((p: any) => {
                  profilesMap[p.id] = p;
                });
              }
            }
          }

          const currentUserId = userProfile?.id ? String(userProfile.id).trim().toLowerCase() : '';
          const likedIds = getLikedClipIds(userProfile?.id);

          const mappedClips = dbClips
            .map((clip: any) => {
              const userId = clip.user_id || clip.profile_id;
              const creatorProfile = profilesMap[userId];
              const isBandClip = Boolean(clip.band_id || clip.workspace_type === 'band');

              const creatorName =
                clip.creator ||
                (isBandClip ? clip.band_name || clip.bandName : '') ||
                clip.username ||
                (creatorProfile ? creatorProfile.name || creatorProfile.full_name : '') ||
                clip.band_name ||
                'Anonymous Creator';

              const creatorAvatar =
                clip.avatar ||
                clip.avatar_url ||
                creatorProfile?.avatar_url ||
                (isBandClip ? SILHOUETTE_BAND_SVG : SILHOUETTE_USER_SVG);

              const role =
                clip.role ||
                (isBandClip
                  ? 'Band'
                  : creatorProfile
                    ? creatorProfile.role || creatorProfile.account_type || 'Operator'
                    : clip.band_name
                      ? 'Band'
                      : 'Operator');

              const rawVideoUrl = clip.video_url || clip.videoUrl || clip.url || '';
              const caption = clip.caption || clip.description || clip.title || '';
              const songTitle = clip.song_title || clip.songTitle || 'Original Audio';
              const bandName = clip.band_name || clip.bandName || creatorName;
              const likedByList = Array.isArray(clip.liked_by)
                ? clip.liked_by.map((x: any) => String(x).toLowerCase())
                : [];
              const hasLiked =
                likedIds.has(String(clip.id).trim().toLowerCase()) ||
                (currentUserId ? likedByList.includes(currentUserId) : false);

              return {
                id: clip.id,
                creator: creatorName,
                role,
                avatar: creatorAvatar,
                caption,
                title: clip.title || caption || 'Live Clip',
                videoUrl: rawVideoUrl,
                video_url: rawVideoUrl,
                thumbnailUrl: clip.thumbnail_url || clip.thumbnailUrl || '',
                thumbnail_url: clip.thumbnail_url || clip.thumbnailUrl || '',
                likes: Number(clip.likes_count ?? clip.likes ?? 0),
                likes_count: Number(clip.likes_count ?? clip.likes ?? 0),
                comments: Number(clip.comments_count ?? clip.comments ?? 0),
                comments_count: Number(clip.comments_count ?? clip.comments ?? 0),
                shares: Number(clip.shares_count ?? clip.shares ?? 0),
                shares_count: Number(clip.shares_count ?? clip.shares ?? 0),
                reposts: Number(clip.reposts ?? 0),
                views: Number(clip.views_count ?? clip.views ?? 0),
                views_count: Number(clip.views_count ?? clip.views ?? 0),
                audio: clip.audio || (songTitle ? `${bandName} - ${songTitle}` : `Original Audio - ${creatorName}`),
                songTitle,
                bandName,
                band_name: bandName,
                band_id: clip.band_id ?? null,
                workspace_type: clip.workspace_type ?? null,
                tags: Array.isArray(clip.tags) && clip.tags.length > 0 ? clip.tags : ['SLAM', 'LIVE'],
                trimStartSec: clip.trimStartSec ?? clip.trim_start_sec,
                trimEndSec: clip.trimEndSec ?? clip.trim_end_sec,
                breakdownDropSec: clip.breakdownDropSec ?? clip.breakdown_drop_sec ?? null,
                pinnedAttachment: clip.pinnedAttachment ?? clip.pinned_attachment ?? null,
                comments_list: Array.isArray(clip.comments_list) ? clip.comments_list : undefined,
                liked_by: Array.isArray(clip.liked_by) ? clip.liked_by : undefined,
                hasLiked,
                created_at: clip.created_at,
                user_id: userId,
                profile_id: clip.profile_id || userId,
              };
            })
            .filter((c) => !isGhostOrDeletedClip(c));

          const revivedMapped = await reviveClipsArray(mappedClips);

          if (isMounted) {
            setClips((prev) => {
              let localCached: any[] = [];
              try {
                const raw = localStorage.getItem('nexus_saved_clips');
                if (raw) {
                  const parsed = JSON.parse(raw);
                  if (Array.isArray(parsed)) {
                    localCached = parsed.filter((c) => !isGhostOrDeletedClip(c));
                  }
                }
              } catch (_) {}

              const existingClips = [...prev, ...localCached].filter((c) => !isGhostOrDeletedClip(c));
              const existingMap = new Map<string, any>();
              existingClips.forEach((c) => {
                if (c && c.id && !isGhostOrDeletedClip(c)) {
                  existingMap.set(String(c.id).toLowerCase(), c);
                }
              });

              const dbIds = new Set(revivedMapped.map((c) => String(c.id).toLowerCase()));

              const mergedDbClips = revivedMapped
                .filter((c) => !isGhostOrDeletedClip(c))
                .map((dbClip) => {
                  const local = existingMap.get(String(dbClip.id).toLowerCase());
                  if (!local) return dbClip;
                  return {
                    ...dbClip,
                    hasLiked: dbClip.hasLiked || Boolean(local.hasLiked),
                    likes: Math.max(Number(local.likes) || 0, Number(dbClip.likes) || 0),
                    likes_count: Math.max(Number(local.likes_count) || 0, Number(dbClip.likes_count) || 0),
                    views: Math.max(Number(local.views) || 0, Number(dbClip.views) || 0),
                    views_count: Math.max(Number(local.views_count) || 0, Number(dbClip.views_count) || 0),
                    comments: Math.max(Number(local.comments) || 0, Number(dbClip.comments) || 0),
                    comments_count: Math.max(Number(local.comments_count) || 0, Number(dbClip.comments_count) || 0),
                    shares: Math.max(Number(local.shares) || 0, Number(dbClip.shares) || 0),
                    shares_count: Math.max(Number(local.shares_count) || 0, Number(dbClip.shares_count) || 0),
                    trimStartSec: dbClip.trimStartSec ?? local.trimStartSec,
                    trimEndSec: dbClip.trimEndSec ?? local.trimEndSec,
                    breakdownDropSec: dbClip.breakdownDropSec ?? local.breakdownDropSec,
                    pinnedAttachment: dbClip.pinnedAttachment ?? local.pinnedAttachment,
                    band_id: dbClip.band_id ?? local.band_id ?? null,
                    workspace_type: dbClip.workspace_type ?? local.workspace_type ?? null,
                    comments_list:
                      Array.isArray(dbClip.comments_list) && dbClip.comments_list.length >= (Array.isArray(local.comments_list) ? local.comments_list.length : 0)
                        ? dbClip.comments_list
                        : local.comments_list,
                    videoUrl:
                      dbClip.videoUrl && !dbClip.videoUrl.startsWith('blob:') && dbClip.videoUrl.startsWith('http')
                        ? dbClip.videoUrl
                        : local?.videoUrl && !local.videoUrl.startsWith('blob:')
                          ? local.videoUrl
                          : dbClip.videoUrl,
                    video_url:
                      dbClip.video_url && !dbClip.video_url.startsWith('blob:') && dbClip.video_url.startsWith('http')
                        ? dbClip.video_url
                        : local?.video_url && !local.video_url.startsWith('blob:')
                          ? local.video_url
                          : dbClip.video_url,
                  };
                });

              const localOnly: any[] = [];
              const seenLocal = new Set<string>();
              existingClips.forEach((c) => {
                const cId = String(c?.id || '').toLowerCase();
                if (cId && !dbIds.has(cId) && !seenLocal.has(cId) && !isGhostOrDeletedClip(c)) {
                  seenLocal.add(cId);
                  localOnly.push(c);
                }
              });

              const merged = [...mergedDbClips, ...localOnly].filter((c) => !isGhostOrDeletedClip(c));
              try {
                localStorage.setItem('nexus_saved_clips', JSON.stringify(merged));
              } catch (_) {}
              return merged;
            });
          }
        }
      } catch (err) {
        console.error('Failed to fetch clips from Supabase:', err);
      }
    };
    fetchClips(false);

    let channel: any = null;
    let clipsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleClipsRefresh = () => {
      if (clipsRefreshTimer) clearTimeout(clipsRefreshTimer);
      clipsRefreshTimer = setTimeout(() => {
        clipsRefreshTimer = null;
        if (!isMounted || (typeof document !== 'undefined' && document.hidden)) return;
        fetchClips(false);
      }, 3000);
    };

    const client = getSupabase();
    if (client) {
      try {
        channel = client
          .channel('public:clips:appwide')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'clips' }, scheduleClipsRefresh)
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'clips' }, scheduleClipsRefresh)
          .subscribe();
      } catch (_) {}
    }

    return () => {
      isMounted = false;
      if (clipsRefreshTimer) {
        clearTimeout(clipsRefreshTimer);
        clipsRefreshTimer = null;
      }
      if (channel && client) {
        try {
          client.removeChannel(channel);
        } catch (_) {}
      }
    };
  }, [userProfile?.id]);

  return {
    clips,
    setClips,
    showUploadClipModal,
    setShowUploadClipModal,
    newClipCaption,
    setNewClipCaption,
    newClipVideoUrl,
    setNewClipVideoUrl,
    selectedClipFile,
    setSelectedClipFile,
    newClipTitle,
    setNewClipTitle,
    isUploadingClip,
    setIsUploadingClip,
    selectedClipThumbnailFile,
    setSelectedClipThumbnailFile,
    newClipThumbnailUrl,
    setNewClipThumbnailUrl,
    clipDuration,
    setClipDuration,
    newClipSongTitle,
    setNewClipSongTitle,
    newClipBandName,
    setNewClipBandName,
    newClipTags,
    setNewClipTags,
    showClipsAnalyticsModal,
    setShowClipsAnalyticsModal,
    showMyClipsModal,
    setShowMyClipsModal,
    activeClipComments,
    setActiveClipComments,
    activeClipShare,
    setActiveClipShare,
    activeClipMetrics,
    setActiveClipMetrics,
    newClipCommentText,
    setNewClipCommentText,
    deleteClip,
  };
}
