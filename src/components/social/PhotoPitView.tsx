import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Search, 
  Folder, 
  Plus, 
  X, 
  FileUp, 
  Image as ImageIcon, 
  Trash2, 
  Briefcase, 
  Radio, 
  EyeOff, 
  Copy, 
  CheckCircle2, 
  Sparkles, 
  ArrowRight,
  Layers,
  Info,
  RefreshCw,
  Upload,
  Database,
  ShieldCheck,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronDown,
  Camera,
  Heart,
  Maximize2,
  Minimize2,
  Tag,
  MapPin,
  Calendar,
  Music,
  ExternalLink
} from 'lucide-react';
import { usePinchZoom } from '../../hooks/usePinchZoom';
import { getSupabase, testPhotoPitStorageConnection } from '../../supabase';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import { socialFeedStore, profileStore } from '../../utils/indexedDB';
import { getDeletedPostIdsLocal, addDeletedPostIdLocal } from './utils/feedCacheUtils';
import { normalizeImageUrl, cleanDeletedPhotoFromStores, purgeStaleIndexedDBPhotos } from '../../utils/photoPitSyncUtils';
import {
  loadSavedPhotoPitFolders,
  persistPhotoPitFolders,
  normalizeFolderName,
  arePhotoPitFoldersEqual,
  isSystemPhotoPitFolder,
  pruneEmptyGhostFolders,
  purgeDeletedFolderFromAllCaches,
  copyPhotoPitItemsToCreativePortfolio,
  MOCK_FOLDERS_TO_REMOVE,
  resolvePhotoPitScope,
  isPostInPhotoPitVault,
  getDeletedFoldersStorageKey,
  readDeletedPhotoPitFolders,
  recordDeletedPhotoPitFolder,
  unrecordDeletedPhotoPitFolder,
} from './utils/photoPitAlbums';
import { GENERAL_IMAGE_MAX_DIMENSION, guardAndPrepareUpload, isUploadSizeLimitError } from '../../lib/uploadGuard';
import { PHOTO_PIT_FALLBACK_SVG, SILHOUETTE_USER_SVG } from '../../utils/imageFallbacks';
import { authFetch, getSupabaseAccessToken } from '../../utils/apiConfig';

export const loadSavedFolders = loadSavedPhotoPitFolders;

interface PhotoPitViewProps {
  userProfile?: any;
  setUserProfile?: (profile: any) => void;
  activeBand?: any;
  bands?: any[];
  liveEvents?: any[];
  feed?: any[];
  setFeed?: React.Dispatch<React.SetStateAction<any[]>>;
  triggerNotification?: (msg: string) => void;
  profileFullLegalName?: string;
  profileAvatarUrl?: string;
  portalRole?: string;
  syncPostToSupabase?: (post: any, directUserId?: string) => Promise<any> | any;
  uploadBase64ToStorage?: (base64: string, bucket: string, userId: string, filename: string) => Promise<string | null>;
  compressImageInSocialFeed?: (base64: string, maxWidth?: number, maxHeight?: number, quality?: number) => Promise<string>;
  triggerPictureViewer?: (data: any) => void;
  handleReaction?: (postId: string, type: string) => void;
  handleReportSubmit?: (reportData: any) => void;
  setActiveTab?: (tab: any) => void;
}

const DEFAULT_FOLDERS = [
  'All Photos',
  'Profile Pics',
  'Cover Images',
];

const extractSupabaseStorageLocation = (url?: string | null): { bucket: string; objectPath: string } | null => {
  if (!url || typeof url !== 'string') return null;
  const marker = '/storage/v1/object/public/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const after = url.slice(idx + marker.length).split('?')[0];
  const slashIdx = after.indexOf('/');
  if (slashIdx <= 0) return null;
  const bucket = decodeURIComponent(after.slice(0, slashIdx));
  const objectPath = decodeURIComponent(after.slice(slashIdx + 1));
  if (!bucket || !objectPath) return null;
  return { bucket, objectPath };
};

const isHardcodedPlaceholder = (imgUrl?: string, title?: string, id?: string) => {
  if (!imgUrl || typeof imgUrl !== 'string') return true;
  const lowerUrl = imgUrl.toLowerCase();
  const lowerTitle = (title || '').toLowerCase();
  const lowerId = (id || '').toLowerCase();

  // 1. Brutal CMYK Silk-screen Index Concept
  if (
    lowerUrl.includes('1541701494587') ||
    lowerTitle.includes('brutal cmyk') ||
    lowerId === 'gal-1' ||
    lowerId.includes('brutal_cmyk')
  ) {
    return true;
  }

  // 2. Live Concert Stage Lighting Vector Matrix
  if (
    lowerUrl.includes('1514525253161') ||
    lowerTitle.includes('live concert stage lighting') ||
    lowerId === 'gal-2' ||
    lowerId.includes('live_concert')
  ) {
    return true;
  }

  // 3. Guitarist / Gothic placeholder stock images
  if (
    lowerUrl.includes('1511671782779') ||
    lowerUrl.includes('1498038432885') ||
    lowerTitle.includes('gothic album design') ||
    lowerId === 'gal-3' ||
    lowerId.includes('gothic_album')
  ) {
    return true;
  }

  if (lowerUrl.includes('1618005182384')) {
    return true;
  }

  return false;
};

const isActualImageUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim().toLowerCase().split('?')[0];

  // Exclude audio/video platforms and files
  if (
    clean.includes('bandcamp.com') ||
    clean.includes('youtube.com') ||
    clean.includes('youtu.be') ||
    clean.includes('vimeo.com') ||
    clean.endsWith('.mp3') ||
    clean.endsWith('.wav') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.m4a') ||
    clean.endsWith('.flac') ||
    clean.endsWith('.aac') ||
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.avi') ||
    clean.endsWith('.mkv')
  ) {
    return false;
  }

  // Check if it's a standard image format, or starts with base64 image prefix,
  // or is an unsplash / supabase storage image that does not contain audio/video
  const isImageExt =
    clean.endsWith('.jpg') ||
    clean.endsWith('.jpeg') ||
    clean.endsWith('.png') ||
    clean.endsWith('.webp') ||
    clean.endsWith('.gif') ||
    clean.endsWith('.svg') ||
    clean.endsWith('.bmp');

  const isBase64 = url.trim().startsWith('data:image/');
  const isStorageUrl = url.includes('/storage/v1/object/public/');
  const isUnsplash = url.includes('images.unsplash.com');

  return isImageExt || isBase64 || isStorageUrl || isUnsplash;
};

// Subcomponent for interactive pinch-to-zoom lightbox stage in PhotoPit
const PhotoPitLightboxStage: React.FC<{
  imageUrl: string;
  onClose: () => void;
}> = ({ imageUrl, onClose }) => {
  const {
    scale,
    reset,
    zoomIn,
    zoomOut,
    containerProps,
    imageStyle,
  } = usePinchZoom({ minScale: 1, maxScale: 4 });

  useEffect(() => {
    reset();
  }, [imageUrl, reset]);

  return (
    <div 
      className="flex-1 bg-black flex items-center justify-center relative overflow-hidden min-h-[300px] md:min-h-[500px] select-none"
      {...containerProps}
    >
      {/* Zoom Controls Bar */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1 bg-black/70 backdrop-blur-md border border-zinc-800 rounded-xl p-1 shadow-lg pointer-events-auto">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); zoomOut(0.5); }}
          className="p-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          title="Zoom Out (-)"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[10px] font-mono font-bold text-zinc-300 px-1 min-w-[32px] text-center select-none">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); zoomIn(0.5); }}
          className="p-1.5 text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          title="Zoom In (+)"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {scale > 1.05 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); reset(); }}
            className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
            title="Reset Zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 left-4 z-20 w-9 h-9 rounded-full bg-black/60 border border-zinc-800 text-white flex items-center justify-center hover:bg-black/80 transition-all cursor-pointer shadow-lg pointer-events-auto"
        title="Close Photo Pit Lightbox"
      >
        <X className="w-4 h-4" />
      </button>

      <img
        src={imageUrl}
        alt="Photo Pit View"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className={`max-w-full max-h-[80vh] object-contain select-none animate-fade-in ${
          scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
        }`}
        style={imageStyle}
        draggable={false}
      />
    </div>
  );
};

export const PhotoPitView: React.FC<PhotoPitViewProps> = ({
  userProfile,
  setUserProfile,
  activeBand,
  bands = [],
  liveEvents = [],
  feed = [],
  setFeed,
  triggerNotification,
  profileFullLegalName,
  profileAvatarUrl,
  portalRole,
  syncPostToSupabase,
  uploadBase64ToStorage,
  compressImageInSocialFeed,
  triggerPictureViewer,
  handleReaction,
  handleReportSubmit,
  setActiveTab,
}) => {
  const currentUserId = userProfile?.id || userProfile?.uuid || userProfile?.user_id || '';

  const vaultScope = useMemo(
    () => resolvePhotoPitScope(userProfile, portalRole, activeBand),
    [
      userProfile?.id,
      userProfile?.uuid,
      userProfile?.user_id,
      userProfile?.creative_id,
      userProfile?.registered_creative_id,
      userProfile?.promoter_id,
      userProfile?.label_id,
      userProfile?.band_id,
      userProfile?.bandId,
      userProfile?.band_name,
      portalRole,
      activeBand?.id,
      activeBand?.band_id,
      activeBand?.name,
      activeBand?.band_name,
    ]
  );

  const {
    scopeKey,
    workspaceType,
    isBandWorkspace,
    isCreativeWorkspace,
    isPromoterWorkspace,
    activeBandId,
    activeBandName,
  } = vaultScope;

  const [selectedFolder, setSelectedFolder] = useState('All Photos');
  const [foldersList, setFoldersList] = useState<string[]>(() =>
    loadSavedFolders(userProfile, portalRole, activeBand)
  );
  const [folderToDelete, setFolderToDelete] = useState<string | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<any | null>(null);
  const [showFolderCreator, setShowFolderCreator] = useState(false);
  const [isFoldersExpanded, setIsFoldersExpanded] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [gallerySearchQuery, setGallerySearchQuery] = useState('');
  const [galleryLimit, setGalleryLimit] = useState(24);
  const [dbUserPosts, setDbUserPosts] = useState<any[]>([]);
  const [hasHydratedPosts, setHasHydratedPosts] = useState<boolean>(false);
  const sessionCreatedFoldersRef = useRef<Set<string>>(new Set());
  const prunedGhostSyncKeyRef = useRef<string>('');
  const [brokenImageUrls, setBrokenImageUrls] = useState<Set<string>>(() => new Set());
  const [gridFitMode, setGridFitMode] = useState<'cover' | 'contain'>(() => {
    try {
      return localStorage.getItem('nexus_photopit_fit_mode') === 'contain' ? 'contain' : 'cover';
    } catch {
      return 'cover';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('nexus_photopit_fit_mode', gridFitMode);
    } catch {}
  }, [gridFitMode]);

  const syncedProfileFoldersKey = useMemo(
    () =>
      JSON.stringify([
        userProfile?.photo_folders || [],
        userProfile?.creative_metadata?.photo_folders || [],
        activeBand?.photo_folders || [],
      ]),
    [userProfile?.photo_folders, userProfile?.creative_metadata?.photo_folders, activeBand?.photo_folders]
  );

  // Re-scope folders & folder selection cleanly when switching between Personal / Industry Pro / Bands
  useEffect(() => {
    setHasHydratedPosts(false);
    prunedGhostSyncKeyRef.current = '';
    setFoldersList(loadSavedFolders(userProfile, portalRole, activeBand));
    setSelectedFolder('All Photos');
    setSelectedGalleryItem(null);
    setBrokenImageUrls(new Set());
  }, [scopeKey]);

  // Merge newly hydrated cloud photo_folders without resurrecting deleted or empty ghost folders
  useEffect(() => {
    const deletedSet = new Set(readDeletedPhotoPitFolders(scopeKey, currentUserId));
    const hydrated = loadSavedFolders(userProfile, portalRole, activeBand);
    setFoldersList((prev) => {
      const filteredPrev = prev.filter(
        (f) => !deletedSet.has(normalizeFolderName(f).toLowerCase())
      );
      const merged = [...filteredPrev];
      let changed = filteredPrev.length !== prev.length;
      hydrated.forEach((f) => {
        const lower = normalizeFolderName(f).toLowerCase();
        if (!lower || deletedSet.has(lower)) return;
        // Only auto-merge system folders or session-created folders before posts finish hydrating;
        // non-empty custom folders are synced cleanly from actual posts once hydrated.
        if (!isSystemPhotoPitFolder(f) && !sessionCreatedFoldersRef.current.has(lower)) {
          return;
        }
        if (!merged.some((existing) => normalizeFolderName(existing).toLowerCase() === lower)) {
          merged.push(f);
          changed = true;
        }
      });
      return changed ? merged : prev;
    });
  }, [syncedProfileFoldersKey, scopeKey, currentUserId]);

  // Helper to persist folder modifications scoped to current workspace/band and surface any sync error
  const saveFolders = async (updatedList: string[]): Promise<{ folders: string[]; syncError: string | null }> => {
    let capturedSyncError: string | null = null;
    const finalFolders = await persistPhotoPitFolders(
      updatedList,
      userProfile,
      portalRole,
      setUserProfile,
      activeBand,
      (errMsg) => {
        capturedSyncError = errMsg;
        triggerNotification?.(`⚠️ ${errMsg}`);
      }
    );
    setFoldersList(finalFolders);
    return { folders: finalFolders, syncError: capturedSyncError };
  };

  // Verify post belongs to the active workspace / band vault without cross-band or personal bleed
  const isUserPhotoPost = useCallback(
    (post: any): boolean =>
      isPostInPhotoPitVault(post, {
        currentUserId,
        portalRole,
        activeBand,
        userProfile,
      }),
    [currentUserId, portalRole, activeBand?.id, activeBand?.band_id, activeBand?.name, activeBand?.band_name, userProfile?.id, userProfile?.uuid, userProfile?.user_id]
  );

  // Fetch photos strictly for active identity/band using stable primitives + cachedSupabaseQuery
  useEffect(() => {
    let isMounted = true;
    const fetchUserMediaPosts = async () => {
      if (!currentUserId) return;
      const combinedUserPosts: any[] = [];
      const seenIds = new Set<string>();
      const seenUrls = new Set<string>();
      const deletedPostIds = new Set<string>(getDeletedPostIdsLocal());

      // 1. Supabase query (coalesced via cachedSupabaseQuery; includes `data` JSONB for folder/band/tag persistence)
      const supabase = getSupabase();
      let dbDataList: any[] = [];
      if (supabase) {
        try {
          const cacheKey = `photopit:posts:${scopeKey}:${currentUserId}`;
          const { data, error } = await cachedSupabaseQuery(
            cacheKey,
            async () => {
              const creativeEntityId = isCreativeWorkspace
                ? String(userProfile?.creative_id || userProfile?.registered_creative_id || '').trim()
                : '';
              const profileIds = Array.from(
                new Set(
                  [
                    currentUserId,
                    isBandWorkspace && activeBandId ? activeBandId : '',
                    creativeEntityId,
                  ].filter(Boolean)
                )
              );

              let query = supabase
                .from('nexus_posts')
                .select('id, profile_id, workspace_type, content, media_url, reactions, data, created_at');

              query = profileIds.length > 1
                ? query.in('profile_id', profileIds)
                : query.eq('profile_id', profileIds[0]);

              return await query
                .not('media_url', 'is', null)
                .order('created_at', { ascending: false })
                .limit(200);
            },
            45_000
          );

          if (error) {
            console.warn('[PhotoPitView] Supabase posts query error:', error);
            if (isMounted) {
              triggerNotification?.(`⚠️ Photo Pit cloud sync warning: ${error.message}`);
            }
          } else if (Array.isArray(data)) {
            dbDataList = data;
            data
              .filter((row: any) => !String(row.id).startsWith('mock_') && !deletedPostIds.has(String(row.id)))
              .forEach((row: any) => {
                let postObj: Record<string, any> = {};
                try {
                  postObj = typeof row.data === 'string' ? JSON.parse(row.data) : row.data || {};
                } catch {
                  postObj = {};
                }
                const media = row.media_url || postObj.image || postObj.media_url;
                const postId = String(row.id || postObj.id);
                const normalizedRow = {
                  ...postObj,
                  id: postId,
                  profile_id: row.profile_id || postObj.profile_id || currentUserId,
                  user_id: postObj.user_id || row.profile_id || currentUserId,
                  workspace_type: postObj.workspace_type || postObj.workspaceType || row.workspace_type,
                  band_id: postObj.band_id || postObj.bandId || row.band_id,
                  media_url: media,
                  image: media,
                  images: postObj.images || (media ? [media] : []),
                  content: row.content || postObj.content || '',
                  gallery_folder: postObj.gallery_folder || postObj.folder || row.gallery_folder || 'All Photos',
                  tagged_band: postObj.tagged_band || postObj.taggedBand || '',
                  tagged_band_id: postObj.tagged_band_id || postObj.taggedBandId || '',
                  tagged_venue: postObj.tagged_venue || postObj.taggedVenue || '',
                  tagged_event: postObj.tagged_event || postObj.taggedEvent || '',
                  timestamp: row.created_at || postObj.timestamp || new Date().toISOString(),
                  reactions: row.reactions || postObj.reactions,
                  author: {
                    id: postObj.author?.id || row.profile_id || currentUserId,
                    name:
                      postObj.author?.name ||
                      (isBandWorkspace && activeBandName ? activeBandName : userProfile?.name) ||
                      'Nexus Member',
                    avatar:
                      postObj.author?.avatar ||
                      (isBandWorkspace ? activeBand?.logo_url || activeBand?.avatar_url : userProfile?.avatar_url || userProfile?.avatar) ||
                      '',
                    role: postObj.author?.role || (isBandWorkspace ? '💀 Artist' : userProfile?.role) || 'Fan Listener',
                    isYou: true,
                  },
                };

                if (!isPostInPhotoPitVault(normalizedRow, { currentUserId, portalRole, activeBand, userProfile })) {
                  return;
                }

                if (postId) seenIds.add(postId);
                const norm = normalizeImageUrl(media);
                if (norm) seenUrls.add(norm);
                combinedUserPosts.push(normalizedRow);
              });
          }
        } catch (err: any) {
          console.warn('[PhotoPitView] Error querying user posts from Supabase:', err);
        }
      }

      // Background cleanup of stale IndexedDB records if Supabase returned records
      if (dbDataList.length > 0) {
        const authIds = dbDataList.map((r: any) => String(r.id));
        const authUrls = dbDataList.map((r: any) => r.media_url || r.image).filter(Boolean);
        purgeStaleIndexedDBPhotos(currentUserId, authIds, authUrls).catch(() => {});
      }

      // 2. Scan IndexedDB socialFeedStore & scoped localStorage cache
      try {
        const scopedLocalRaw = localStorage.getItem(`nexus_dbUserPosts_${scopeKey}`);
        if (scopedLocalRaw) {
          const parsedLocal = JSON.parse(scopedLocalRaw);
          if (Array.isArray(parsedLocal)) {
            parsedLocal.forEach((post: any) => {
              if (!post) return;
              const postId = String(post.id || post.data?.id || '');
              if (deletedPostIds.has(postId) || seenIds.has(postId)) return;
              if (!isPostInPhotoPitVault(post, { currentUserId, portalRole, activeBand, userProfile })) return;
              const media = post.media_url || post.image || (post.images && post.images[0]);
              const norm = normalizeImageUrl(media);
              if (media && (!norm || !seenUrls.has(norm))) {
                seenIds.add(postId || norm);
                if (norm) seenUrls.add(norm);
                combinedUserPosts.push(post);
              }
            });
          }
        }
      } catch (_) {}

      try {
        const feedKeys = await socialFeedStore.keys();
        for (const fk of feedKeys) {
          const cachedFeed = await socialFeedStore.getItem<any[]>(fk);
          if (Array.isArray(cachedFeed)) {
            cachedFeed.forEach((post: any) => {
              if (!post) return;
              const postId = String(post.id || post.data?.id || '');
              if (deletedPostIds.has(postId) || seenIds.has(postId)) return;

              if (isPostInPhotoPitVault(post, { currentUserId, portalRole, activeBand, userProfile })) {
                const media = post.media_url || post.image || (post.images && post.images[0]);
                const norm = normalizeImageUrl(media);
                if (media && (!norm || !seenUrls.has(norm))) {
                  seenIds.add(postId || norm);
                  if (norm) seenUrls.add(norm);

                  combinedUserPosts.push({
                    ...post,
                    id: postId || `idb_${Date.now()}_${Math.random()}`,
                    profile_id: post.profile_id || post.data?.profile_id || currentUserId,
                    user_id: post.user_id || post.data?.user_id || currentUserId,
                    media_url: media,
                    image: media,
                    images: post.images || [media],
                    gallery_folder: post.gallery_folder || post.folder || post.data?.gallery_folder || 'All Photos',
                    tagged_band: post.tagged_band || post.data?.tagged_band || '',
                    tagged_venue: post.tagged_venue || post.data?.tagged_venue || '',
                    tagged_event: post.tagged_event || post.data?.tagged_event || '',
                    timestamp: post.timestamp || new Date().toISOString(),
                    author: {
                      id: post.author?.id || currentUserId,
                      name: post.author?.name || (isBandWorkspace && activeBandName ? activeBandName : userProfile?.name) || 'Nexus Member',
                      avatar: post.author?.avatar || userProfile?.avatar_url || userProfile?.avatar || '',
                      role: post.author?.role || userProfile?.role || 'Fan Listener',
                      isYou: true,
                    },
                  });
                }
              }
            });
          }
        }
      } catch (idbErr) {
        console.warn('[PhotoPitView] IndexedDB socialFeedStore fetch notice:', idbErr);
      }

      if (isMounted) {
        setDbUserPosts(combinedUserPosts);
        setHasHydratedPosts(true);
      }
    };
    fetchUserMediaPosts();
    return () => {
      isMounted = false;
    };
  }, [currentUserId, activeBandId, portalRole, scopeKey]);

  // Combine workspace-scoped posts from feed & database
  const allUserPosts = useMemo(() => {
    const map = new Map<string, any>();

    const hasValidImage = (post: any): boolean => {
      if (!post) return false;
      const imagesList =
        post.images && post.images.length > 0
          ? post.images
          : post.image
            ? [post.image]
            : post.media_url
              ? [post.media_url]
              : [];
      return imagesList.some(isActualImageUrl);
    };

    dbUserPosts.forEach((p) => {
      if (p.id && isUserPhotoPost(p) && hasValidImage(p)) {
        map.set(p.id, p);
      }
    });
    (feed || []).forEach((p) => {
      if (isUserPhotoPost(p) && p.id && hasValidImage(p)) {
        map.set(p.id, { ...map.get(p.id), ...p });
      }
    });
    return Array.from(map.values());
  }, [dbUserPosts, feed, isUserPhotoPost]);

  // Sync folders dynamically from user's own items (scoped to active workspace/band)
  useEffect(() => {
    if (allUserPosts && allUserPosts.length > 0) {
      const deletedSet = new Set(readDeletedPhotoPitFolders(scopeKey, currentUserId));

      const feedFolders = allUserPosts
        .map((item: any) => normalizeFolderName(item.gallery_folder || item.folder))
        .filter((f): f is string => {
          if (!f || typeof f !== 'string' || !f.trim()) return false;
          const lower = f.toLowerCase();
          if (MOCK_FOLDERS_TO_REMOVE.has(lower)) return false;
          if (deletedSet.has(lower)) return false;
          return true;
        });

      if (feedFolders.length > 0) {
        const updated = [...foldersList];
        let changed = false;
        feedFolders.forEach((f) => {
          if (!updated.some((existing) => existing.toLowerCase() === f.toLowerCase())) {
            updated.push(f);
            changed = true;
          }
        });
        if (changed) {
          saveFolders(updated);
        }
      }
    }
  }, [allUserPosts, foldersList, scopeKey, currentUserId]);

  // Upload drawer state (supports single batch uploads + optional Band / Venue / Event tags)
  const [pendingPhotos, setPendingPhotos] = useState<string[]>([]);
  const [postToFeed, setPostToFeed] = useState<boolean>(false); // Quiet vault upload by default to avoid flooding feed
  const [isSubmittingPhotos, setIsSubmittingPhotos] = useState<boolean>(false);
  const [pendingFolder, setPendingFolder] = useState('Profile Pics');
  const [pendingCaption, setPendingCaption] = useState('');
  const [pendingTaggedBand, setPendingTaggedBand] = useState('');
  const [pendingTaggedVenue, setPendingTaggedVenue] = useState('');
  const [pendingTaggedEvent, setPendingTaggedEvent] = useState('');

  // Album Duplication to Creative Workspace state
  const [albumToDuplicate, setAlbumToDuplicate] = useState<string | null>(null);
  const [targetDuplicateFolder, setTargetDuplicateFolder] = useState<string>('');
  const [duplicateBroadcastFeed, setDuplicateBroadcastFeed] = useState<boolean>(false);
  const [isDuplicating, setIsDuplicating] = useState<boolean>(false);

  // Lightbox / Manage modal state
  const [selectedGalleryItem, setSelectedGalleryItem] = useState<any | null>(null);
  const [manageTaggedBand, setManageTaggedBand] = useState('');
  const [manageTaggedVenue, setManageTaggedVenue] = useState('');
  const [manageTaggedEvent, setManageTaggedEvent] = useState('');
  const [isSavingTags, setIsSavingTags] = useState(false);
  const [isLikingManagedPhoto, setIsLikingManagedPhoto] = useState(false);
  const [likedManagedPhotoMap, setLikedManagedPhotoMap] = useState<Record<string, boolean>>({});
  const replacePhotoInputRef = useRef<HTMLInputElement>(null);
  const [isReplacingPhoto, setIsReplacingPhoto] = useState<boolean>(false);

  useEffect(() => {
    if (selectedGalleryItem) {
      setManageTaggedBand(selectedGalleryItem.taggedBand || '');
      setManageTaggedVenue(selectedGalleryItem.taggedVenue || '');
      setManageTaggedEvent(selectedGalleryItem.taggedEvent || '');
    }
  }, [selectedGalleryItem?.id]);

  // Storage Diagnostics Modal State
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState<boolean>(false);
  const [diagnosticsResult, setDiagnosticsResult] = useState<any | null>(null);
  const [isRunningDiagnostics, setIsRunningDiagnostics] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  const handleRunStorageDiagnostics = async () => {
    setIsRunningDiagnostics(true);
    setDiagnosticsResult(null);
    try {
      const result = await testPhotoPitStorageConnection();
      setDiagnosticsResult(result);
    } catch (e: any) {
      setDiagnosticsResult({
        success: false,
        bucketExists: false,
        canWrite: false,
        publicUrlAccessible: false,
        testedBucket: 'photo-pit',
        errorMessage: e?.message || String(e),
        diagnostics: [`❌ Exception: ${e?.message || e}`]
      });
    } finally {
      setIsRunningDiagnostics(false);
    }
  };

  // Collect all images strictly owned by this user's UUID
  const galleryItems = useMemo(() => {
    const acc: any[] = [];
    const seenUrls = new Set<string>();
    const seenImageIds = new Set<string>();
    const seenCombos = new Set<string>();

    const cleanUrlForDedupe = (u: string) => {
      if (!u || typeof u !== 'string') return '';
      return normalizeImageUrl(u);
    };

    allUserPosts.forEach((post: any) => {
      const rawImages = post.images && post.images.length > 0
        ? post.images
        : (post.image ? [post.image] : (post.media_url ? [post.media_url] : []));

      const postImages = rawImages.filter(isActualImageUrl);

      if (postImages.length > 0) {
        postImages.forEach((img: string, idx: number) => {
          if (!img || typeof img !== 'string' || !img.trim()) return;
          if (isHardcodedPlaceholder(img, post.content, post.id)) return;
          const normalized = cleanUrlForDedupe(img);
          if (normalized && brokenImageUrls.has(normalized)) return;
          const comboKey = `${post.id}_img_${idx}`;

          if (seenCombos.has(comboKey) || (normalized && seenUrls.has(normalized)) || seenUrls.has(img)) {
            return;
          }
          seenCombos.add(comboKey);
          if (normalized) seenUrls.add(normalized);
          seenUrls.add(img);

          let rawFolder = normalizeFolderName(post.gallery_folder || post.folder);
          if (!rawFolder || MOCK_FOLDERS_TO_REMOVE.has(rawFolder.toLowerCase())) {
            rawFolder = 'All Photos';
          }
          const assignedFolder = rawFolder;
          let itemId = `${post.id}-img`;
          if (seenImageIds.has(itemId)) {
            let count = 1;
            while (seenImageIds.has(`${itemId}_${count}`)) count++;
            itemId = `${itemId}_${count}`;
          }
          seenImageIds.add(itemId);

          acc.push({
            id: itemId,
            url: img,
            authorName: post.author?.name || (isBandWorkspace && activeBandName ? activeBandName : userProfile?.name) || 'Nexus Member',
            authorAvatar:
              post.author?.avatar ||
              (isBandWorkspace
                ? activeBand?.logo_url || activeBand?.avatar_url
                : userProfile?.avatar_url || userProfile?.avatar) ||
              '',
            authorRole: post.author?.role || (isBandWorkspace ? '💀 Artist' : userProfile?.role) || 'Fan Listener',
            content: post.content || '',
            timestamp: post.timestamp || 'Just now',
            folder: assignedFolder,
            bandId: post.band_id || post.bandId || post.data?.band_id || '',
            workspaceType: post.workspace_type || post.data?.workspace_type || '',
            taggedBand: post.tagged_band || post.taggedBand || post.data?.tagged_band || '',
            taggedVenue: post.tagged_venue || post.taggedVenue || post.data?.tagged_venue || '',
            taggedEvent: post.tagged_event || post.taggedEvent || post.data?.tagged_event || '',
            post,
          });
        });
      }
    });

    // Include strictly workspace-matched active Profile/Band Avatar and Cover Banner
    const activeAvatar = isBandWorkspace
      ? activeBand?.logo_url || activeBand?.avatar_url || activeBand?.avatar || userProfile?.band_logo || userProfile?.bandLogo
      : isCreativeWorkspace
        ? userProfile?.creative_avatar || userProfile?.avatar_url || userProfile?.avatar
        : isPromoterWorkspace
          ? userProfile?.promoter_logo || userProfile?.avatar_url || userProfile?.avatar
          : userProfile?.avatar_url || userProfile?.avatar;

    const activeAvatarOwnerName = isBandWorkspace
      ? activeBandName || 'Band Profile'
      : userProfile?.name || 'Nexus Member';

    if (
      activeAvatar &&
      typeof activeAvatar === 'string' &&
      activeAvatar.trim() &&
      !activeAvatar.startsWith('data:') &&
      !isHardcodedPlaceholder(activeAvatar, 'Current Profile Picture')
    ) {
      const normAvatar = cleanUrlForDedupe(activeAvatar);
      if (!seenUrls.has(normAvatar) && !seenUrls.has(activeAvatar)) {
        if (normAvatar) seenUrls.add(normAvatar);
        seenUrls.add(activeAvatar);
        let avatarId = `profile_avatar_${scopeKey}`;
        if (seenImageIds.has(avatarId)) avatarId = `${avatarId}_${Date.now()}`;
        seenImageIds.add(avatarId);
        acc.push({
          id: avatarId,
          url: activeAvatar,
          authorName: activeAvatarOwnerName,
          authorAvatar: activeAvatar,
          authorRole: isBandWorkspace ? '💀 Artist' : userProfile?.role || 'Fan Listener',
          content: isBandWorkspace ? `${activeAvatarOwnerName} Logo / Avatar` : 'Current Profile Picture',
          timestamp: 'Active',
          folder: 'Profile Pics',
          bandId: isBandWorkspace ? activeBandId : '',
          workspaceType,
          taggedBand: isBandWorkspace ? activeBandName : '',
          isSyntheticProfileAsset: true,
          post: {
            id: avatarId,
            profile_id: currentUserId,
            user_id: currentUserId,
            band_id: isBandWorkspace ? activeBandId : undefined,
            workspace_type: workspaceType,
            content: isBandWorkspace ? `${activeAvatarOwnerName} Logo / Avatar` : 'Current Profile Picture',
            gallery_folder: 'Profile Pics',
            image: activeAvatar,
          },
        });
      }
    }

    const activeCover = isBandWorkspace
      ? activeBand?.cover_url || activeBand?.banner_url || userProfile?.band_cover
      : isCreativeWorkspace
        ? userProfile?.creative_banner || userProfile?.banner_url || userProfile?.cover_url
        : isPromoterWorkspace
          ? userProfile?.promoter_cover_image || userProfile?.banner_url || userProfile?.cover_url
          : userProfile?.banner_url || userProfile?.cover_url || userProfile?.banner;

    if (
      activeCover &&
      typeof activeCover === 'string' &&
      activeCover.trim() &&
      !activeCover.startsWith('data:') &&
      !isHardcodedPlaceholder(activeCover, 'Current Cover Banner')
    ) {
      const normCover = cleanUrlForDedupe(activeCover);
      if (!seenUrls.has(normCover) && !seenUrls.has(activeCover)) {
        if (normCover) seenUrls.add(normCover);
        seenUrls.add(activeCover);
        let coverId = `profile_cover_${scopeKey}`;
        if (seenImageIds.has(coverId)) coverId = `${coverId}_${Date.now()}`;
        seenImageIds.add(coverId);
        acc.push({
          id: coverId,
          url: activeCover,
          authorName: activeAvatarOwnerName,
          authorAvatar: activeAvatar || '',
          authorRole: isBandWorkspace ? '💀 Artist' : userProfile?.role || 'Fan Listener',
          content: isBandWorkspace ? `${activeAvatarOwnerName} Cover Banner` : 'Current Cover Banner',
          timestamp: 'Active',
          folder: 'Cover Images',
          bandId: isBandWorkspace ? activeBandId : '',
          workspaceType,
          taggedBand: isBandWorkspace ? activeBandName : '',
          isSyntheticProfileAsset: true,
          post: {
            id: coverId,
            profile_id: currentUserId,
            user_id: currentUserId,
            band_id: isBandWorkspace ? activeBandId : undefined,
            workspace_type: workspaceType,
            content: isBandWorkspace ? `${activeAvatarOwnerName} Cover Banner` : 'Current Cover Banner',
            gallery_folder: 'Cover Images',
            image: activeCover,
          },
        });
      }
    }

    return acc;
  }, [allUserPosts, userProfile, currentUserId, activeBand, scopeKey, isBandWorkspace, isCreativeWorkspace, isPromoterWorkspace, activeBandId, activeBandName, workspaceType, brokenImageUrls]);

  // Prune any empty ghost custom folders once posts have hydrated (never re-insert 0-file folders on mount/fallback)
  useEffect(() => {
    if (!hasHydratedPosts) return;
    const { folders: cleanedFolders, pruned } = pruneEmptyGhostFolders(
      foldersList,
      galleryItems,
      sessionCreatedFoldersRef.current
    );
    if (pruned.length === 0) return;

    const pruneSig = `${scopeKey}::${pruned.map((f) => f.toLowerCase()).sort().join('|')}`;
    if (prunedGhostSyncKeyRef.current === pruneSig) return;
    prunedGhostSyncKeyRef.current = pruneSig;

    setFoldersList(cleanedFolders);
    if (pruned.some((f) => arePhotoPitFoldersEqual(f, selectedFolder))) {
      setSelectedFolder('All Photos');
    }

    // Purge pruned empty ghost folders from local caches & Supabase so they never resurrect on reload
    Promise.all(
      pruned.map((ghostName) => purgeDeletedFolderFromAllCaches(ghostName, vaultScope, currentUserId))
    )
      .then(() =>
        persistPhotoPitFolders(cleanedFolders, userProfile, portalRole, setUserProfile, activeBand)
      )
      .catch(() => {});
  }, [hasHydratedPosts, foldersList, galleryItems, scopeKey, currentUserId, selectedFolder]);

  // Calculate photo counts per folder
  const folderCounts = foldersList.reduce((acc: Record<string, number>, folder) => {
    if (folder.toLowerCase() === 'all photos') {
      acc[folder] = galleryItems.length;
    } else {
      acc[folder] = galleryItems.filter((item: any) => item.folder && arePhotoPitFoldersEqual(item.folder, folder)).length;
    }
    return acc;
  }, {});

  // Helper to get latest preview image for a folder
  const getLatestImageForFolder = (folder: string) => {
    const items = folder.toLowerCase() === 'all photos'
      ? galleryItems
      : galleryItems.filter((item: any) => item.folder && item.folder.toLowerCase() === folder.toLowerCase());
    return items[0]?.url || null;
  };

  // Filter items based on active folder selection and search query (caption, author, folder, or tags)
  const folderItems = selectedFolder.toLowerCase() === 'all photos'
    ? galleryItems
    : galleryItems.filter((item: any) => item.folder && item.folder.toLowerCase() === selectedFolder.toLowerCase());

  const queryLower = gallerySearchQuery.trim().toLowerCase();
  const filteredItems = queryLower
    ? folderItems.filter((item: any) =>
        (item.authorName || '').toLowerCase().includes(queryLower) ||
        (item.content || '').toLowerCase().includes(queryLower) ||
        (item.folder || '').toLowerCase().includes(queryLower) ||
        (item.taggedBand || '').toLowerCase().includes(queryLower) ||
        (item.taggedVenue || '').toLowerCase().includes(queryLower) ||
        (item.taggedEvent || '').toLowerCase().includes(queryLower)
      )
    : folderItems;

  // Slice for memory conservation
  const paginatedItems = filteredItems.slice(0, galleryLimit);

  // Handle initial photo selection for upload workflow (supports single or multi-files)
  const handleImageUploadInit = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const files = inputEl.files;
    if (!files || files.length === 0) return;

    const fileList = Array.from(files);
    // Reset input immediately so re-selecting the exact same file works every time
    inputEl.value = '';

    const compressedList: string[] = [];
    const errors: string[] = [];

    await Promise.allSettled(
      fileList.map(async (file) => {
        try {
          const guard = await guardAndPrepareUpload(file, {
            bucketName: 'photo-pit',
            pathOrToken: file.name,
            maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
          });
          if (!guard.ok) {
            errors.push(guard.errorMessage || `${file.name} failed validation`);
            return;
          }
          const blobPayload = guard.payload instanceof Blob ? guard.payload : file;
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (event) => resolve(String(event.target?.result || ''));
            reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
            reader.readAsDataURL(blobPayload);
          });
          if (dataUrl) {
            compressedList.push(dataUrl);
          } else {
            errors.push(`${file.name} produced empty data`);
          }
        } catch (err: any) {
          errors.push(err?.message || `Failed preparing ${file.name}`);
        }
      })
    );

    if (compressedList.length > 0) {
      setPendingPhotos(compressedList);
      setPendingFolder(selectedFolder !== 'All Photos' ? selectedFolder : 'Profile Pics');
      setPendingCaption('');
      setPendingTaggedBand(isBandWorkspace ? activeBandName : '');
      setPendingTaggedVenue('');
      setPendingTaggedEvent('');
      if (errors.length > 0) {
        triggerNotification?.(`⚠️ ${errors.length} photo(s) skipped: ${errors[0]}`);
      }
    } else if (errors.length > 0) {
      triggerNotification?.(`⚠️ Upload rejected: ${errors[0]}`);
    }
  };

  // Submit newly organized photos
  const submitGalleryPost = async () => {
    if (pendingPhotos.length === 0) return;
    setIsSubmittingPhotos(true);

    try {
      const userProfileId = currentUserId || userProfile?.id || userProfile?.uuid || 'guest';
      const uploadedUrls: string[] = [];

      for (let i = 0; i < pendingPhotos.length; i++) {
        const photo = pendingPhotos[i];
        let finalImage = photo;
        if (photo.startsWith('data:')) {
          if (!uploadBase64ToStorage) {
            triggerNotification?.('⚠️ Cloud storage uploader is unavailable. Cannot save photo.');
            setIsSubmittingPhotos(false);
            return;
          }
          try {
            const publicUrl = await uploadBase64ToStorage(
              photo,
              'photo-pit',
              userProfileId,
              `gallery-post-${Date.now()}`
            );
            if (!publicUrl || publicUrl.startsWith('data:')) {
              throw new Error('Photo upload did not return a remote URL.');
            }
            finalImage = publicUrl;
          } catch (e: any) {
            if (!isUploadSizeLimitError(e)) {
              triggerNotification?.(e?.message || '⚠️ Failed to upload photo to storage. Please try again.');
            }
            setIsSubmittingPhotos(false);
            return;
          }
        }
        uploadedUrls.push(finalImage);
      }

      const authorName =
        isBandWorkspace && activeBandName
          ? activeBandName
          : `${userProfile?.console_handle || userProfile?.name || 'NexusMember'} (${userProfile?.full_name || profileFullLegalName || userProfile?.name || 'Nexus Member'})`;
      const authorAvatar = isBandWorkspace
        ? activeBand?.logo_url || activeBand?.avatar_url || profileAvatarUrl || SILHOUETTE_USER_SVG
        : profileAvatarUrl || userProfile?.avatar || userProfile?.avatar_url || SILHOUETTE_USER_SVG;
      const effectiveWorkspace = workspaceType;
      const authorRole = isBandWorkspace
        ? '💀 Artist'
        : portalRole === 'creative'
          ? 'Creative Pro'
          : portalRole === 'promoter'
            ? 'Promoter Pro'
            : portalRole === 'label'
              ? 'Record Label'
              : userProfile?.role || 'Fan Listener';
      const userLocation = userProfile?.location || userProfile?.city || '';

      const cleanTaggedBand = pendingTaggedBand.trim();
      const cleanTaggedVenue = pendingTaggedVenue.trim();
      const cleanTaggedEvent = pendingTaggedEvent.trim();
      const matchedTaggedBandObj = cleanTaggedBand
        ? (bands || []).find((b: any) => String(b?.name || b?.band_name || '').toLowerCase() === cleanTaggedBand.toLowerCase())
        : null;
      const resolvedTaggedBandId = matchedTaggedBandObj?.id || (isBandWorkspace && (!cleanTaggedBand || cleanTaggedBand.toLowerCase() === activeBandName.toLowerCase()) ? activeBandId : undefined);

      const createdPostObjs: any[] = [];
      let anySyncFailed = false;

      // Create individual distinct entries for each uploaded image to ensure they are accessible in the gallery
      for (let i = 0; i < uploadedUrls.length; i++) {
        const imgUrl = uploadedUrls[i];
        const postUuid =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : 'f' + Date.now().toString(16) + '-4000-8000-8000-' + Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0');

        const newPost: any = {
          id: postUuid,
          profile_id: userProfileId,
          user_id: userProfileId,
          workspace_type: effectiveWorkspace,
          band_id: isBandWorkspace && activeBandId ? activeBandId : undefined,
          bandId: isBandWorkspace && activeBandId ? activeBandId : undefined,
          author: {
            id: userProfileId,
            name: authorName,
            avatar: authorAvatar,
            role: authorRole,
            workspace_type: effectiveWorkspace,
            band_id: isBandWorkspace && activeBandId ? activeBandId : undefined,
            isYou: true,
          },
          location: userLocation,
          content:
            pendingCaption ||
            (postToFeed
              ? `Shared a new memory in the "${pendingFolder}" folder.`
              : `Vault memory in "${pendingFolder}"`),
          timestamp: new Date().toISOString(),
          timeAgo: 'Just now',
          comments: [],
          image: imgUrl,
          images: [imgUrl],
          media_url: imgUrl,
          gallery_folder: pendingFolder,
          tagged_band: cleanTaggedBand || undefined,
          tagged_band_id: resolvedTaggedBandId || undefined,
          tagged_venue: cleanTaggedVenue || undefined,
          tagged_event: cleanTaggedEvent || undefined,
          is_gallery_only: !postToFeed,
          post_to_feed: postToFeed,
          hidden_from_feed: !postToFeed,
          gallery_only: !postToFeed,
          reactions: [{ type: 'flame', count: 0, active: false }],
        };

        let syncedId: string | null = null;
        if (syncPostToSupabase) {
          syncedId = await syncPostToSupabase(newPost, userProfileId);
          if (!syncedId) {
            anySyncFailed = true;
          }
        }

        const finalPostObj = {
          ...newPost,
          id: syncedId || postUuid,
        };
        createdPostObjs.push(finalPostObj);
      }

      if (currentUserId) {
        invalidateSupabaseQueryCache(`photopit:posts:${scopeKey}:${currentUserId}`);
      }

      // If user enabled Post to Feed, also prepend to the live social feed
      if (postToFeed && setFeed) {
        setFeed((prev) => {
          const ids = new Set(createdPostObjs.map((p) => p.id));
          const filtered = prev.filter((p) => !ids.has(p.id));
          return [...createdPostObjs, ...filtered];
        });
      }

      // Always add to dbUserPosts so it immediately displays in Photo Pit
      setDbUserPosts((prev) => {
        const ids = new Set(createdPostObjs.map((p) => p.id));
        const filtered = prev.filter((p) => !ids.has(p.id));
        const next = [...createdPostObjs, ...filtered];
        try {
          localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
        } catch {}
        return next;
      });

      // Ensure the target folder is preserved in folder list
      if (!foldersList.includes(pendingFolder)) {
        await saveFolders([...foldersList, pendingFolder]);
      }

      if (anySyncFailed) {
        triggerNotification?.('⚠️ Photo uploaded to storage, but post metadata sync reported a warning.');
      }

      setPendingPhotos([]);
      setPendingCaption('');
      setPendingTaggedBand('');
      setPendingTaggedVenue('');
      setPendingTaggedEvent('');
    } catch (err: any) {
      console.error('Failed to submit photo pit items:', err);
      triggerNotification?.(`⚠️ Error uploading photos: ${err?.message || 'Please try again.'}`);
    } finally {
      setIsSubmittingPhotos(false);
    }
  };

  // Duplicate Album to Creative Workspace Portfolio Handler
  const handleDuplicateAlbumToCreative = async () => {
    if (!albumToDuplicate) return;
    setIsDuplicating(true);

    try {
      const sourceFolder = albumToDuplicate;
      const targetFolder = normalizeFolderName(targetDuplicateFolder) || sourceFolder;

      // Find all photos belonging to the source folder
      const sourcePhotos = galleryItems.filter((item: any) => {
        if (sourceFolder === 'All Photos') return true;
        return arePhotoPitFoldersEqual(item.folder, sourceFolder);
      });

      if (sourcePhotos.length === 0) {
        triggerNotification?.(`⚠️ No photos found in "${sourceFolder}" to copy.`);
        setIsDuplicating(false);
        return;
      }

      const creativeName =
        userProfile?.creative_metadata?.business_name ||
        (userProfile as any)?.creative_name ||
        (userProfile as any)?.creative_business_name ||
        userProfile?.name ||
        'Creative Studio';
      const creativeAvatar =
        userProfile?.creative_avatar ||
        userProfile?.creative_metadata?.creative_avatar ||
        profileAvatarUrl ||
        userProfile?.avatar ||
        userProfile?.avatar_url ||
        '';

      const result = await copyPhotoPitItemsToCreativePortfolio({
        sourcePhotos: sourcePhotos.map((item: any) => ({
          url: item.url,
          content: item.content,
          folder: item.folder,
          timestamp: item.timestamp,
        })),
        sourceFolder,
        targetFolder,
        userProfile,
        currentUserId,
        creativeName,
        creativeAvatar,
        duplicateBroadcastFeed,
      });

      if (!result.ok) {
        triggerNotification?.(`⚠️ ${result.errorMessage || 'Failed to copy photos to Creative Portfolio.'}`);
        return;
      }

      // Sync React userProfile state so switching straight to Creative Workspace → PORTFOLIO reflects new slides immediately
      if (setUserProfile && userProfile) {
        const existingCreativeFolders: string[] = Array.isArray(userProfile?.creative_metadata?.photo_folders)
          ? [...userProfile.creative_metadata.photo_folders]
          : ['All Photos', 'Profile Pics', 'Cover Images'];
        if (!existingCreativeFolders.some((f) => arePhotoPitFoldersEqual(f, targetFolder))) {
          existingCreativeFolders.push(targetFolder);
        }
        setUserProfile({
          ...userProfile,
          creative_id: result.creativeId || userProfile.creative_id,
          creative_metadata: {
            ...(userProfile.creative_metadata || {}),
            gallery_items: result.galleryItems,
            photo_folders: existingCreativeFolders,
          },
        });
      }

      // If user is currently in creative workspace portal, update live Photo Pit views too
      if (portalRole === 'creative' && result.duplicatedPosts.length > 0) {
        if (!foldersList.some((f) => arePhotoPitFoldersEqual(f, targetFolder))) {
          sessionCreatedFoldersRef.current.add(targetFolder.toLowerCase());
          saveFolders([...foldersList, targetFolder]);
        }
        setDbUserPosts((prev) => [...result.duplicatedPosts, ...prev]);
      }

      setAlbumToDuplicate(null);

      // Only show success toast after confirming non-zero inserted rows (or accurate already-exists status)
      if (result.insertedCount > 0) {
        const dupNote =
          result.alreadyExistingCount > 0
            ? ` (${result.alreadyExistingCount} already in Portfolio)`
            : '';
        const capNote =
          result.skippedCapacityCount > 0
            ? ` (${result.skippedCapacityCount} skipped at 24-slide cap)`
            : '';
        triggerNotification?.(
          `✅ Copied ${result.insertedCount} photo${result.insertedCount === 1 ? '' : 's'} to your Creative Portfolio${dupNote}${capNote}.`
        );
      } else if (result.alreadyExistingCount > 0) {
        triggerNotification?.(
          `All ${result.alreadyExistingCount} photo${result.alreadyExistingCount === 1 ? '' : 's'} from "${sourceFolder}" are already in your Creative Portfolio.`
        );
      } else {
        triggerNotification?.('⚠️ No photos were added to your Creative Portfolio.');
      }
    } catch (err: any) {
      console.error('Failed to copy album to Creative Workspace Portfolio:', err);
      triggerNotification?.(`⚠️ Error copying album to Creative Portfolio: ${err?.message || 'Please retry.'}`);
    } finally {
      setIsDuplicating(false);
    }
  };

  // Delete folder function (tombstone-first, purges all scoped + legacy caches, matches Supabase PK id, surfaces errors)
  const handleDeleteFolder = async (folderName: string) => {
    const normalizedTarget = normalizeFolderName(folderName);
    if (!normalizedTarget || normalizedTarget.toLowerCase() === 'all photos') {
      triggerNotification?.("⚠️ 'All Photos' is the global vault and cannot be deleted.");
      setFolderToDelete(null);
      return;
    }

    const targetLower = normalizedTarget.toLowerCase();
    sessionCreatedFoldersRef.current.delete(targetLower);

    // 1. Record tombstone & purge deleted folder from ALL scoped + legacy localStorage & IndexedDB caches FIRST
    await purgeDeletedFolderFromAllCaches(normalizedTarget, vaultScope, currentUserId);

    // 2. Optimistically remove from local state and close dialog
    const updated = foldersList.filter(
      (f) => normalizeFolderName(f).toLowerCase() !== targetLower
    );
    setFoldersList(updated);
    if (normalizeFolderName(selectedFolder).toLowerCase() === targetLower) {
      setSelectedFolder('All Photos');
    }
    setFolderToDelete(null);

    // 3. Reassign any posts still tagged with this deleted folder back to 'All Photos' so they cannot resurrect it
    const matchingPosts = allUserPosts.filter(
      (p: any) => normalizeFolderName(p.gallery_folder || p.folder).toLowerCase() === targetLower
    );

    if (matchingPosts.length > 0) {
      const matchingIds = new Set(matchingPosts.map((p: any) => String(p.id)));
      setDbUserPosts((prev) => {
        const next = prev.map((p) =>
          matchingIds.has(String(p.id))
            ? { ...p, gallery_folder: 'All Photos', folder: 'All Photos' }
            : p
        );
        try {
          localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
        } catch (_) {}
        return next;
      });
      if (setFeed) {
        setFeed((prev) =>
          prev.map((p) =>
            matchingIds.has(String(p.id))
              ? { ...p, gallery_folder: 'All Photos', folder: 'All Photos' }
              : p
          )
        );
      }

      const supabase = getSupabase();
      if (supabase && currentUserId) {
        for (const mp of matchingPosts) {
          if (!mp?.id || String(mp.id).startsWith('profile_') || String(mp.id).startsWith('idb_')) continue;
          const nextData = {
            ...(mp.data && typeof mp.data === 'object' ? mp.data : mp),
            gallery_folder: 'All Photos',
            folder: 'All Photos',
          };
          try {
            const { error: postUpdErr } = await supabase
              .from('nexus_posts')
              .update({ data: nextData })
              .eq('id', mp.id);
            if (postUpdErr) {
              console.warn('[handleDeleteFolder] Could not reassign post folder in Supabase:', postUpdErr);
            }
          } catch (_) {}
        }
      }
    }

    // 4. Persist updated folder list to Supabase + localStorage + IndexedDB and surface any error toast
    const { syncError } = await saveFolders(updated);
    if (!syncError) {
      triggerNotification?.(`Deleted folder "${normalizedTarget}".`);
    }
  };

  // Delete individual photo function (ownership enforced + Supabase Storage cleanup)
  const handleDeletePhoto = async (targetItem: any) => {
    if (!targetItem) return;

    const targetUrl = targetItem.url;
    const parentPost = targetItem.post;

    if (parentPost) {
      if (!targetItem.isSyntheticProfileAsset && !isUserPhotoPost(parentPost)) {
        triggerNotification?.('⛔ You can only delete photos owned by the active vault.');
        setPhotoToDelete(null);
        return;
      }

      const parentPostId = parentPost.id;

      // Clean from IndexedDB stores and localStorage caches
      try {
        await cleanDeletedPhotoFromStores(targetUrl, parentPostId);
      } catch (cleanErr) {
        console.warn('[handleDeletePhoto] Store cleaning error:', cleanErr);
      }

      const parentImages: string[] =
        Array.isArray(parentPost.images) && parentPost.images.length > 0
          ? parentPost.images
          : parentPost.image
            ? [parentPost.image]
            : parentPost.media_url
              ? [parentPost.media_url]
              : [];

      const remainingImages = parentImages.filter((img) => img !== targetUrl);
      const supabase = getSupabase();
      const ownerProfileId =
        parentPost.profile_id && activeBandId && parentPost.profile_id === activeBandId
          ? activeBandId
          : currentUserId;

      if (remainingImages.length > 0) {
        if (setFeed) {
          setFeed((prev) =>
            prev.map((p) => {
              if (p.id === parentPostId) {
                return {
                  ...p,
                  image: remainingImages[0],
                  images: remainingImages,
                  media_url: remainingImages[0],
                };
              }
              return p;
            })
          );
        }
        setDbUserPosts((prev) => {
          const next = prev.map((p) =>
            p.id === parentPostId
              ? { ...p, image: remainingImages[0], images: remainingImages, media_url: remainingImages[0] }
              : p
          );
          try {
            localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
          } catch {}
          return next;
        });

        if (supabase && parentPostId && ownerProfileId && !targetItem.isSyntheticProfileAsset) {
          try {
            const updatedPostData = {
              ...parentPost,
              image: remainingImages[0],
              images: remainingImages,
              media_url: remainingImages[0],
            };
            const { error: updErr } = await supabase
              .from('nexus_posts')
              .update({
                data: updatedPostData,
                media_url: remainingImages[0],
              })
              .eq('id', parentPostId)
              .eq('profile_id', ownerProfileId);
            if (updErr) {
              triggerNotification?.(`⚠️ Failed updating photo album in cloud: ${updErr.message}`);
            }
          } catch (e: any) {
            triggerNotification?.(`⚠️ Cloud update failed: ${e?.message || 'Unknown error'}`);
          }
        }
      } else {
        if (setFeed) {
          setFeed((prev) => prev.filter((p) => p.id !== parentPostId));
        }
        setDbUserPosts((prev) => {
          const next = prev.filter((p) => p.id !== parentPostId);
          try {
            localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
          } catch {}
          return next;
        });

        if (supabase && parentPostId && ownerProfileId && !targetItem.isSyntheticProfileAsset) {
          try {
            const { error: delErr } = await supabase
              .from('nexus_posts')
              .delete()
              .eq('id', parentPostId)
              .eq('profile_id', ownerProfileId);
            if (delErr) {
              triggerNotification?.(`⚠️ Failed deleting post from database: ${delErr.message}`);
            }
          } catch (e: any) {
            triggerNotification?.(`⚠️ Database delete failed: ${e?.message || 'Unknown error'}`);
          }
        }
      }

      // Remove uploaded asset from Supabase Storage (photo-pit bucket or matched storage bucket)
      if (supabase && targetUrl) {
        const storageLoc = extractSupabaseStorageLocation(targetUrl);
        if (storageLoc && (storageLoc.bucket === 'photo-pit' || !targetItem.isSyntheticProfileAsset)) {
          try {
            const { error: storageErr } = await supabase.storage
              .from(storageLoc.bucket)
              .remove([storageLoc.objectPath]);
            if (storageErr) {
              console.warn('[handleDeletePhoto] Storage remove warning:', storageErr.message);
            }
          } catch (stErr) {
            console.warn('[handleDeletePhoto] Storage cleanup exception:', stErr);
          }
        }
      }
    } else {
      try {
        await cleanDeletedPhotoFromStores(targetUrl);
      } catch (_) {}
    }

    if (currentUserId) {
      invalidateSupabaseQueryCache(`photopit:posts:${scopeKey}:${currentUserId}`);
    }

    // Clean workspace-appropriate avatar/cover fields ONLY if deleting an active avatar/banner
    if (userProfile && setUserProfile) {
      const normTarget = normalizeImageUrl(targetUrl);
      const avatarField = isBandWorkspace
        ? activeBand?.logo_url || activeBand?.avatar_url
        : userProfile.avatar_url || userProfile.avatar;
      const isAvatar = Boolean(avatarField && normalizeImageUrl(avatarField) === normTarget);

      const coverField = isBandWorkspace
        ? activeBand?.cover_url || activeBand?.banner_url
        : isCreativeWorkspace
          ? userProfile.creative_banner || userProfile.banner_url
          : isPromoterWorkspace
            ? userProfile.promoter_cover_image || userProfile.banner_url
            : userProfile.banner_url || userProfile.cover_url || userProfile.banner;
      const isCover = Boolean(coverField && normalizeImageUrl(coverField) === normTarget);

      if ((isAvatar || isCover) && !isBandWorkspace) {
        const updatedProf = { ...userProfile };
        if (isAvatar && !isCreativeWorkspace && !isPromoterWorkspace) {
          if (updatedProf.avatar_url) updatedProf.avatar_url = '';
          if (updatedProf.avatar) updatedProf.avatar = '';
        }
        if (isCover) {
          if (isCreativeWorkspace) {
            updatedProf.creative_banner = '';
          } else if (isPromoterWorkspace) {
            updatedProf.promoter_cover_image = '';
          } else {
            if (updatedProf.banner_url) updatedProf.banner_url = '';
            if (updatedProf.cover_url) updatedProf.cover_url = '';
            if (updatedProf.banner) updatedProf.banner = '';
          }
        }

        setUserProfile(updatedProf);
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProf));

        const userId = userProfile.id || userProfile.uuid || userProfile.user_id;
        try {
          await profileStore.setItem('nexus_core_user_profile', updatedProf);
          if (userId) {
            await profileStore.setItem(`nexus_core_${userId}_profile`, updatedProf);
          }
        } catch (dbErr) {
          console.warn('[handleDeletePhoto] Failed to sync profile update to IndexedDB:', dbErr);
        }

        const supabase = getSupabase();
        if (supabase) {
          try {
            if (!isCreativeWorkspace && !isPromoterWorkspace && (userProfile.id || userProfile.user_id)) {
              const profilePayload: any = {};
              if (isAvatar) profilePayload.avatar_url = null;
              if (isCover) profilePayload.banner_url = null;
              if (Object.keys(profilePayload).length > 0) {
                const keyField = userProfile.id ? 'id' : 'user_id';
                await supabase.from('profiles').update(profilePayload).eq(keyField, userProfile.id || userProfile.user_id);
              }
            }

            // Only update `creatives` when actively editing a Creative workspace asset
            if (isCreativeWorkspace) {
              const creativeId = userProfile.creative_id || userProfile.registered_creative_id;
              if (creativeId) {
                const creativePayload: any = {};
                if (isAvatar) creativePayload.avatar_url = null;
                if (isCover) {
                  creativePayload.cover_url = null;
                  creativePayload.creative_banner = null;
                }
                if (Object.keys(creativePayload).length > 0) {
                  await supabase.from('creatives').update(creativePayload).eq('id', creativeId);
                }
              }
            }
          } catch (supaErr: any) {
            triggerNotification?.(`⚠️ Profile cleanup warning: ${supaErr?.message || 'sync deferred'}`);
          }
        }
      } else if ((isAvatar || isCover) && isBandWorkspace && activeBandId) {
        const supabase = getSupabase();
        if (supabase) {
          try {
            const bandPayload: any = {};
            if (isAvatar) bandPayload.logo_url = null;
            if (isCover) bandPayload.cover_url = null;
            await supabase.from('bands').update(bandPayload).eq('id', activeBandId);
          } catch (bandErr: any) {
            triggerNotification?.(`⚠️ Band asset cleanup warning: ${bandErr?.message || 'sync deferred'}`);
          }
        }
      }
    }

    if (selectedGalleryItem && selectedGalleryItem.id === targetItem.id) {
      setSelectedGalleryItem(null);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nexus_photos_updated', {
          detail: { deletedUrl: targetUrl, parentPostId: parentPost?.id },
        })
      );
    }

    setPhotoToDelete(null);
  };

  // Replace / Re-upload a photo on an existing post (strict guardAndPrepareUpload + no raw base64 fallback)
  const handleReplacePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedGalleryItem) return;

    if (selectedGalleryItem.post && !selectedGalleryItem.isSyntheticProfileAsset && !isUserPhotoPost(selectedGalleryItem.post)) {
      triggerNotification?.('⛔ You can only replace photos owned by the active vault.');
      if (replacePhotoInputRef.current) replacePhotoInputRef.current.value = '';
      return;
    }

    setIsReplacingPhoto(true);

    try {
      const guard = await guardAndPrepareUpload(file, {
        bucketName: 'photo-pit',
        pathOrToken: file.name,
        maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
      });

      if (!guard.ok) {
        triggerNotification?.(`⚠️ ${guard.errorMessage || 'Replacement photo exceeds 5 MB upload limit.'}`);
        return;
      }

      const blobPayload = guard.payload instanceof Blob ? guard.payload : file;
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed reading compressed photo.'));
        reader.readAsDataURL(blobPayload);
      });

      if (!base64 || !uploadBase64ToStorage) {
        triggerNotification?.('⚠️ Cloud storage uploader is unavailable. Cannot replace photo.');
        return;
      }

      const userProfileId = currentUserId || userProfile?.id || userProfile?.uuid || 'guest';
      let newImageUrl = '';
      try {
        const publicUrl = await uploadBase64ToStorage(
          base64,
          'photo-pit',
          userProfileId,
          `replaced-photo-${Date.now()}`
        );
        if (publicUrl && !publicUrl.startsWith('data:')) {
          newImageUrl = publicUrl;
        }
      } catch (uploadErr: any) {
        if (!isUploadSizeLimitError(uploadErr)) {
          triggerNotification?.(`⚠️ Storage upload failed: ${uploadErr?.message || 'Permission or network error'}`);
        }
        return;
      }

      if (!newImageUrl || (!newImageUrl.startsWith('http://') && !newImageUrl.startsWith('https://'))) {
        triggerNotification?.('⚠️ Replacement aborted: Cloud Storage did not return a valid URL.');
        return;
      }

      const targetPost = selectedGalleryItem.post;
      const parentPostId = targetPost?.id;
      const oldUrl = selectedGalleryItem.url;

      if (parentPostId) {
        if (setFeed) {
          setFeed((prev) =>
            prev.map((p) => {
              if (p.id === parentPostId) {
                const currImages = p.images && p.images.length > 0 ? p.images : p.image ? [p.image] : [p.media_url];
                const updatedImages = currImages.map((img: string) => (img === oldUrl ? newImageUrl : img));
                return {
                  ...p,
                  image: p.image === oldUrl ? newImageUrl : p.image || newImageUrl,
                  media_url: p.media_url === oldUrl ? newImageUrl : p.media_url || newImageUrl,
                  images: updatedImages,
                };
              }
              return p;
            })
          );
        }

        setDbUserPosts((prev) => {
          const next = prev.map((p) => {
            if (p.id === parentPostId) {
              const currImages = p.images && p.images.length > 0 ? p.images : p.image ? [p.image] : [p.media_url];
              const updatedImages = currImages.map((img: string) => (img === oldUrl ? newImageUrl : img));
              return {
                ...p,
                image: p.image === oldUrl ? newImageUrl : p.image || newImageUrl,
                media_url: p.media_url === oldUrl ? newImageUrl : p.media_url || newImageUrl,
                images: updatedImages,
              };
            }
            return p;
          });
          try {
            localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
          } catch {}
          return next;
        });

        const supabase = getSupabase();
        const ownerProfileId =
          targetPost.profile_id && activeBandId && targetPost.profile_id === activeBandId
            ? activeBandId
            : currentUserId;
        if (supabase && ownerProfileId && !selectedGalleryItem.isSyntheticProfileAsset) {
          const updatedData = {
            ...targetPost,
            image: targetPost.image === oldUrl ? newImageUrl : targetPost.image || newImageUrl,
            media_url: targetPost.media_url === oldUrl ? newImageUrl : targetPost.media_url || newImageUrl,
            images: (targetPost.images || [targetPost.image || targetPost.media_url]).map((img: string) =>
              img === oldUrl ? newImageUrl : img
            ),
          };
          const { error: updErr } = await supabase
            .from('nexus_posts')
            .update({
              data: updatedData,
              media_url: newImageUrl,
            })
            .eq('id', parentPostId)
            .eq('profile_id', ownerProfileId);
          if (updErr) {
            triggerNotification?.(`⚠️ Photo uploaded, but metadata update failed: ${updErr.message}`);
          }
        }

        try {
          const cacheKeys = [
            'nexus_feed',
            'nexus_feed_posts',
            'nexus_social_feed_cache',
            'nexus_social_feed_v2',
            `nexus_dbUserPosts_${scopeKey}`,
          ];
          cacheKeys.forEach((key) => {
            const raw = localStorage.getItem(key);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) {
                const updated = parsed.map((p: any) => {
                  if (p && (p.id === parentPostId || p.data?.id === parentPostId)) {
                    const currImages = p.images && p.images.length > 0 ? p.images : p.image ? [p.image] : [p.media_url];
                    const updatedImages = (currImages || []).map((img: string) => (img === oldUrl ? newImageUrl : img));
                    return {
                      ...p,
                      image: p.image === oldUrl ? newImageUrl : p.image || newImageUrl,
                      media_url: p.media_url === oldUrl ? newImageUrl : p.media_url || newImageUrl,
                      images: updatedImages,
                      data: p.data
                        ? {
                            ...p.data,
                            image: p.data.image === oldUrl ? newImageUrl : p.data.image || newImageUrl,
                            media_url: p.data.media_url === oldUrl ? newImageUrl : p.data.media_url || newImageUrl,
                            images: updatedImages,
                          }
                        : undefined,
                    };
                  }
                  return p;
                });
                localStorage.setItem(key, JSON.stringify(updated));
              }
            }
          });

          const idbKeys = await socialFeedStore.keys();
          for (const ik of idbKeys) {
            const cachedList = await socialFeedStore.getItem<any[]>(ik);
            if (Array.isArray(cachedList)) {
              const updatedList = cachedList.map((p: any) => {
                if (p && (p.id === parentPostId || p.data?.id === parentPostId)) {
                  const currImages = p.images && p.images.length > 0 ? p.images : p.image ? [p.image] : [p.media_url];
                  const updatedImages = (currImages || []).map((img: string) => (img === oldUrl ? newImageUrl : img));
                  return {
                    ...p,
                    image: p.image === oldUrl ? newImageUrl : p.image || newImageUrl,
                    media_url: p.media_url === oldUrl ? newImageUrl : p.media_url || newImageUrl,
                    images: updatedImages,
                  };
                }
                return p;
              });
              await socialFeedStore.setItem(ik, updatedList);
            }
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('nexus_photos_updated', {
                detail: { parentPostId, oldUrl, newImageUrl },
              })
            );
          }
        } catch (cacheErr) {
          console.warn('[handleReplacePhotoFile] Local cache update notice:', cacheErr);
        }
      }

      if (currentUserId) {
        invalidateSupabaseQueryCache(`photopit:posts:${scopeKey}:${currentUserId}`);
      }

      setSelectedGalleryItem((prev: any) => (prev ? { ...prev, url: newImageUrl } : null));
      triggerNotification?.('Photo replaced in cloud vault.');
    } catch (err: any) {
      console.error('[handleReplacePhotoFile] Error replacing photo:', err);
      triggerNotification?.(`❌ Error replacing photo: ${err?.message || 'Please try again.'}`);
    } finally {
      setIsReplacingPhoto(false);
      if (replacePhotoInputRef.current) {
        replacePhotoInputRef.current.value = '';
      }
    }
  };

  // Persist Band / Venue / Event tag edits on an existing gallery item
  const handleSaveManageTags = async () => {
    if (!selectedGalleryItem) return;
    const parentPost = selectedGalleryItem.post;
    const parentPostId = parentPost?.id;
    const nextBand = manageTaggedBand.trim();
    const nextVenue = manageTaggedVenue.trim();
    const nextEvent = manageTaggedEvent.trim();

    setIsSavingTags(true);
    try {
      const matchedBand = nextBand
        ? (bands || []).find((b: any) => String(b?.name || b?.band_name || '').toLowerCase() === nextBand.toLowerCase())
        : null;
      const nextBandTagId = matchedBand?.id || '';

      if (parentPostId && !selectedGalleryItem.isSyntheticProfileAsset) {
        const supabase = getSupabase();
        const ownerProfileId =
          parentPost.profile_id && activeBandId && parentPost.profile_id === activeBandId
            ? activeBandId
            : currentUserId;
        if (supabase && ownerProfileId) {
          const updatedData = {
            ...parentPost,
            tagged_band: nextBand || undefined,
            tagged_band_id: nextBandTagId || undefined,
            tagged_venue: nextVenue || undefined,
            tagged_event: nextEvent || undefined,
          };
          const { error } = await supabase
            .from('nexus_posts')
            .update({ data: updatedData })
            .eq('id', parentPostId)
            .eq('profile_id', ownerProfileId);
          if (error) {
            triggerNotification?.(`⚠️ Failed saving tags: ${error.message}`);
            return;
          }
        }

        const patchPost = (p: any) =>
          p.id === parentPostId
            ? {
                ...p,
                tagged_band: nextBand || undefined,
                tagged_band_id: nextBandTagId || undefined,
                tagged_venue: nextVenue || undefined,
                tagged_event: nextEvent || undefined,
                data: p.data
                  ? {
                      ...p.data,
                      tagged_band: nextBand || undefined,
                      tagged_band_id: nextBandTagId || undefined,
                      tagged_venue: nextVenue || undefined,
                      tagged_event: nextEvent || undefined,
                    }
                  : undefined,
              }
            : p;

        if (setFeed) setFeed((prev) => prev.map(patchPost));
        setDbUserPosts((prev) => {
          const next = prev.map(patchPost);
          try {
            localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(next));
          } catch {}
          return next;
        });
        if (currentUserId) {
          invalidateSupabaseQueryCache(`photopit:posts:${scopeKey}:${currentUserId}`);
        }
      }

      setSelectedGalleryItem((prev: any) =>
        prev
          ? {
              ...prev,
              taggedBand: nextBand,
              taggedVenue: nextVenue,
              taggedEvent: nextEvent,
            }
          : null
      );
      triggerNotification?.('Photo tags updated.');
    } finally {
      setIsSavingTags(false);
    }
  };

  // Add custom folder
  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = normalizeFolderName(newFolderName);
    if (!trimmed) return;
    if ((foldersList || []).some((f) => normalizeFolderName(f).toLowerCase() === trimmed.toLowerCase())) {
      triggerNotification?.('⚠️ This folder already exists!');
      return;
    }
    unrecordDeletedPhotoPitFolder(scopeKey, trimmed, currentUserId);
    sessionCreatedFoldersRef.current.add(trimmed.toLowerCase());
    const updated = [...foldersList, trimmed];
    setSelectedFolder(trimmed);
    setNewFolderName('');
    setShowFolderCreator(false);
    await saveFolders(updated);
  };

  // Full re-sync of Photo Pit & Profile Card gallery with Supabase database
  const [isResyncingProfile, setIsResyncingProfile] = useState<boolean>(false);
  const handleFullResyncWithProfile = async () => {
    setIsResyncingProfile(true);
    try {
      const supabase = getSupabase();
      const userProfileId = currentUserId || userProfile?.id || userProfile?.uuid || 'guest';

      if (supabase && userProfileId && userProfileId !== 'guest') {
        invalidateSupabaseQueryCache(`photopit:posts:${scopeKey}:${userProfileId}`);
        const creativeEntityId = isCreativeWorkspace
          ? String(userProfile?.creative_id || userProfile?.registered_creative_id || '').trim()
          : '';
        const profileIds = Array.from(
          new Set(
            [
              userProfileId,
              isBandWorkspace && activeBandId ? activeBandId : '',
              creativeEntityId,
            ].filter(Boolean)
          )
        );

        let query = supabase
          .from('nexus_posts')
          .select('id, profile_id, workspace_type, content, media_url, reactions, data, created_at');

        query = profileIds.length > 1
          ? query.in('profile_id', profileIds)
          : query.eq('profile_id', profileIds[0]);

        const { data: dbData, error: dbErr } = await query
          .not('media_url', 'is', null)
          .order('created_at', { ascending: false })
          .limit(200);

        if (dbErr) {
          triggerNotification?.(`⚠️ Cloud re-sync error: ${dbErr.message}`);
        } else if (Array.isArray(dbData)) {
          const freshPosts = dbData
            .map((row: any) => {
              let pObj: Record<string, any> = {};
              try {
                pObj = typeof row.data === 'string' ? JSON.parse(row.data) : row.data || {};
              } catch {
                pObj = {};
              }
              return {
                ...pObj,
                ...row,
                data: pObj,
                id: row.id,
                profile_id: row.profile_id,
                user_id: pObj.user_id || row.profile_id,
                workspace_type: pObj.workspace_type || pObj.workspaceType || row.workspace_type,
                band_id: pObj.band_id || pObj.bandId || row.band_id,
                media_url: row.media_url || pObj.media_url || pObj.image,
                image: row.media_url || pObj.image || pObj.media_url,
                gallery_folder: pObj.gallery_folder || pObj.folder || row.gallery_folder || 'All Photos',
                tagged_band: pObj.tagged_band || pObj.taggedBand || '',
                tagged_venue: pObj.tagged_venue || pObj.taggedVenue || '',
                tagged_event: pObj.tagged_event || pObj.taggedEvent || '',
              };
            })
            .filter((post: any) =>
              isPostInPhotoPitVault(post, { currentUserId: userProfileId, portalRole, activeBand, userProfile })
            );

          setDbUserPosts(freshPosts);
          if (setFeed) {
            setFeed((prev) => {
              const otherPosts = prev.filter((p) => {
                const pId = p.profile_id || p.user_id || p.data?.profile_id || p.data?.user_id;
                return pId !== userProfileId;
              });
              return [...freshPosts, ...otherPosts];
            });
          }

          localStorage.setItem(`nexus_dbUserPosts_${scopeKey}`, JSON.stringify(freshPosts));

          const freshIds = freshPosts.map((p) => String(p.id));
          const freshUrls = freshPosts.map((p) => p.media_url || p.image).filter(Boolean);
          await purgeStaleIndexedDBPhotos(userProfileId, freshIds, freshUrls);
        }
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_photos_updated'));
      }
    } catch (err) {
      console.warn('[handleFullResyncWithProfile] Sync error:', err);
      triggerNotification?.('⚠️ Sync completed with local cache.');
    } finally {
      setIsResyncingProfile(false);
    }
  };

  const heroBackdropPhotos = useMemo(
    () =>
      galleryItems
        .map((item: any) => item?.url)
        .filter((url: unknown): url is string => typeof url === 'string' && url.length > 0)
        .slice(0, 3),
    [galleryItems]
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-5 pb-32 sm:pb-24 animate-in fade-in duration-300">
      {/* Centered Cyberpunk Obsidian Photo Pit Header (matches Storefront Shop header) */}
      <div className="relative overflow-hidden rounded-2xl bg-[#09090b] border border-zinc-800/90 px-4 py-6 sm:px-8 sm:py-7 mb-5 text-center shadow-[0_0_32px_rgba(168,85,247,0.12)]">
        {/* Subtle Vault Aura + Cyberpunk Grid & Dual-Neon Wash */}
        {heroBackdropPhotos.length > 0 && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 grid ${
              heroBackdropPhotos.length === 1
                ? 'grid-cols-1'
                : heroBackdropPhotos.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-3'
            } gap-0 opacity-15 blur-2xl scale-110 saturate-125`}
          >
            {heroBackdropPhotos.map((src, bIdx) => (
              <img
                key={`pit_hero_bg_${bIdx}`}
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ))}
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.16),transparent_62%),radial-gradient(ellipse_at_bottom,rgba(0,255,204,0.09),transparent_65%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(0,255,204,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(168,85,247,0.035)_1px,transparent_1px)] bg-[size:24px_24px]"
        />

        {/* HUD Corner Reticle Brackets */}
        <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#00ffcc]/75" />
        <span aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#A855F7]/75" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#A855F7]/75" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#00ffcc]/75" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="h-px w-24 mb-3 bg-gradient-to-r from-transparent via-[#00ffcc]/80 to-transparent" />

          <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-[0.06em] text-white inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 drop-shadow-[0_0_14px_rgba(168,85,247,0.35)]">
            <Camera className="w-6 h-6 text-[#00ffcc] shrink-0 drop-shadow-[0_0_8px_rgba(0,255,204,0.55)]" />
            <span>PHOTO</span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#00ffcc] via-purple-400 to-[#A855F7]">
              PIT
            </span>
          </h2>

          <p className="text-xs text-zinc-400 mt-2 max-w-lg mx-auto leading-relaxed">
            Live media vault for press shots, flyers, and artwork ·{' '}
            <span className="font-mono text-[#00ffcc] font-bold tabular-nums">
              {galleryItems.length} Asset{galleryItems.length === 1 ? '' : 's'}
            </span>
          </p>

          <div className="h-px w-48 sm:w-64 my-4 bg-gradient-to-r from-transparent via-zinc-700/80 to-transparent" />

          {/* Centered Search & Upload Bar */}
          <div className="w-full max-w-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#00ffcc]/70 pointer-events-none" />
              <input
                type="text"
                placeholder="Search vault photos..."
                value={gallerySearchQuery}
                onChange={(e) => setGallerySearchQuery(e.target.value)}
                className="w-full bg-[#121216]/90 border border-zinc-800 focus:border-[#00ffcc]/60 rounded-xl pl-9 pr-8 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#00ffcc]/20 transition-all text-left"
              />
              {gallerySearchQuery && (
                <button
                  type="button"
                  onClick={() => setGallerySearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <label className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 border border-[#00ffcc]/40 shadow-[0_0_18px_rgba(168,85,247,0.35)] transition-all cursor-pointer whitespace-nowrap shrink-0">
              <Plus className="w-3.5 h-3.5 text-[#00ffcc]" />
              <span>Add Photos</span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleImageUploadInit}
                className="sr-only"
              />
            </label>
          </div>

          {/* Centered Quick-Filter Folder Buttons */}
          <div className="mt-4 w-full flex items-center justify-start sm:justify-center gap-2 overflow-x-auto sm:flex-wrap scrollbar-none pb-0.5">
            {foldersList.map((folder, idx) => {
              const count = folderCounts[folder] || 0;
              const isActive = selectedFolder.toLowerCase() === folder.toLowerCase();
              return (
                <button
                  key={`pit_chip_${folder}_${idx}`}
                  type="button"
                  onClick={() => setSelectedFolder(folder)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.18)]'
                      : 'bg-[#121216]/90 border-zinc-800 text-zinc-300 hover:border-[#00ffcc]/50 hover:text-white'
                  }`}
                >
                  <span className="truncate max-w-[140px]">{folder}</span>
                  <span
                    className={`text-[10px] ${
                      isActive ? 'text-[#00ffcc]' : 'text-zinc-500'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Folder Navigation Breadcrumbs */}
      {selectedFolder !== 'All Photos' && (
        <div className="mb-6 flex flex-wrap items-center justify-between bg-zinc-950/40 border border-zinc-900 p-3 rounded-2xl gap-2">
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => setSelectedFolder('All Photos')}
              className="text-zinc-500 hover:text-white transition-colors uppercase font-bold"
            >
              Folders Directory
            </button>
            <span className="text-zinc-700">/</span>
            <span className="text-rose-400 font-extrabold uppercase">{selectedFolder}</span>
            <span className="text-[10px] bg-zinc-900 text-zinc-400 px-2 py-0.5 rounded-full font-mono">
              {filteredItems.length} photos
            </span>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Duplicate to Creative Workspace Action */}
            <button
              type="button"
              onClick={() => {
                setAlbumToDuplicate(selectedFolder);
                setTargetDuplicateFolder(selectedFolder);
              }}
              className="flex items-center gap-1.5 text-[10px] font-black uppercase text-fuchsia-300 hover:text-white bg-fuchsia-950/50 hover:bg-fuchsia-900/70 border border-fuchsia-700/50 px-3 py-1 rounded-xl transition-all cursor-pointer shadow-sm"
              title="Duplicate this album to your Creative Workspace portfolio"
            >
              <Copy className="w-3 h-3 text-fuchsia-400" />
              <span>Copy to Creative Workspace</span>
            </button>
            
            <button
              type="button"
              onClick={() => setFolderToDelete(selectedFolder)}
              className="flex items-center gap-1.5 text-[10px] font-black uppercase text-rose-400 hover:text-white bg-rose-950/40 hover:bg-rose-900/60 border border-rose-900/60 px-2.5 py-1 rounded-xl transition-all cursor-pointer"
            >
              <Trash2 className="w-3 h-3 text-rose-500" />
              <span>Delete Folder</span>
            </button>
            <button
              onClick={() => setSelectedFolder('All Photos')}
              className="text-[10px] font-black uppercase text-zinc-400 hover:text-white transition-colors cursor-pointer ml-1"
            >
              ← Back to Folders
            </button>
          </div>
        </div>
      )}

      {/* FOLDER SELECTION GRID (Collapsed by default when viewing All Photos) */}
      {selectedFolder === 'All Photos' && (
        <div className="mb-6 space-y-3 animate-in fade-in duration-300">
          <div className="flex items-center justify-between gap-2 bg-zinc-950/60 border border-zinc-900 rounded-2xl px-3 sm:px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setIsFoldersExpanded((prev) => !prev)}
              aria-expanded={isFoldersExpanded}
              className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-black uppercase tracking-wide sm:tracking-widest text-zinc-300 hover:text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Folder className="w-4 h-4 text-rose-500 shrink-0" />
              <span>Memory Folders</span>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 shrink-0">
                {foldersList.length}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-200 ${
                  isFoldersExpanded ? 'rotate-180 text-rose-400' : ''
                }`}
              />
            </button>

            {/* Create Custom Folder Toggle */}
            <button
              type="button"
              onClick={() => {
                setIsFoldersExpanded(true);
                setShowFolderCreator((prev) => !prev);
              }}
              className="text-[10px] font-black uppercase text-rose-400 hover:text-rose-300 flex items-center gap-1 transition-colors shrink-0 cursor-pointer whitespace-nowrap px-2 py-1 rounded-lg bg-rose-950/30 border border-rose-900/40 sm:bg-transparent sm:border-transparent sm:p-0"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">New Folder</span>
            </button>
          </div>

          {isFoldersExpanded && (
            <div className="space-y-4 pt-1">
              {/* Inline Folder Creator Form */}
              {showFolderCreator && (
                <form
                  onSubmit={handleCreateFolderSubmit}
                  className="bg-zinc-950/80 border border-zinc-900 p-4 rounded-2xl flex flex-col sm:flex-row gap-3 items-stretch sm:items-center animate-in slide-in-from-top duration-205"
                >
                  <div className="flex-1">
                    <label className="block text-[8px] font-mono text-zinc-500 uppercase tracking-widest mb-1">New Album Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Seattle Concert June 26, Backstage Tour..."
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      className="w-full bg-zinc-900 border border-zinc-850 focus:border-rose-900 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none"
                      required
                      maxLength={40}
                    />
                  </div>
                  <div className="flex gap-2 self-end w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setShowFolderCreator(false)}
                      className="flex-1 sm:flex-initial px-4 py-2 bg-zinc-900 hover:bg-zinc-850 text-zinc-400 rounded-xl text-xs uppercase font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="flex-1 sm:flex-initial px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs uppercase font-black tracking-wider transition-colors"
                    >
                      Create & View
                    </button>
                  </div>
                </form>
              )}

              {/* Grid of Folder Directories */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {foldersList.map((folder, fIdx) => {
              const latestImg = getLatestImageForFolder(folder);
              const count = folderCounts[folder] || 0;
              const isRoot = folder === 'All Photos';

              return (
                <div
                  key={`pit_folder_card_${folder}_${fIdx}`}
                  onClick={() => setSelectedFolder(folder)}
                  className={`group relative h-28 rounded-2xl border cursor-pointer overflow-hidden transition-all duration-300 hover:-translate-y-0.5 ${
                    selectedFolder === folder
                      ? 'border-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.15)] bg-zinc-900/60'
                      : 'border-zinc-900 hover:border-rose-900/50 bg-zinc-950/40'
                  }`}
                >
                  {latestImg ? (
                    <>
                      <img src={latestImg} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover opacity-20 group-hover:scale-105 group-hover:opacity-35 transition-all duration-500" />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#07090d] via-[#07090d]/85 to-transparent" />
                    </>
                  ) : (
                    <div className="absolute inset-0 bg-[#07090d]/40 flex items-center justify-center text-zinc-800">
                      <Folder className="w-10 h-10 stroke-[1px]" />
                    </div>
                  )}

                  <div className="absolute inset-0 p-3 flex flex-col justify-between z-10">
                    <div className="flex items-start justify-between">
                      <Folder className={`w-5 h-5 ${selectedFolder === folder ? 'text-rose-500' : 'text-zinc-650 group-hover:text-rose-400'} transition-colors`} />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-mono font-bold text-zinc-400 bg-zinc-950/75 border border-zinc-900 px-2 py-0.5 rounded-full">
                          {count} file{count !== 1 && 's'}
                        </span>
                        {!isRoot && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAlbumToDuplicate(folder);
                                setTargetDuplicateFolder(folder);
                              }}
                              className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-1 bg-fuchsia-950/90 hover:bg-fuchsia-600 text-fuchsia-400 hover:text-white border border-fuchsia-800/50 rounded-lg text-xs cursor-pointer"
                              title={`Duplicate "${folder}" to Creative Workspace`}
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFolderToDelete(folder);
                              }}
                              className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-1 bg-rose-950/80 hover:bg-rose-600 text-rose-400 hover:text-white border border-rose-800/50 rounded-lg text-xs cursor-pointer"
                              title={`Delete folder "${folder}"`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <h4 className="text-[11px] font-black uppercase text-zinc-100 truncate group-hover:text-white transition-colors">{folder}</h4>
                      <span className="text-[8px] font-mono text-zinc-550 uppercase tracking-widest block">
                        {isRoot ? 'Global Vault' : 'Categorized'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Thumbnail Grid */}
      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed border-zinc-900 rounded-2xl bg-zinc-950/10">
          <div className="w-12 h-12 rounded-full bg-zinc-950/60 border border-zinc-900 flex items-center justify-center text-zinc-500 mb-3">
            <ImageIcon className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-white uppercase tracking-wider">No Images Found</h4>
          <p className="text-xs text-zinc-550 max-w-xs mt-1">
            {selectedFolder === 'All Photos'
              ? 'No photos uploaded yet in the vault.'
              : `This folder ("${selectedFolder}") is currently empty.`} Upload a photo to fill it up!
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Grid Display Toolbar: Asset Count, Active Scope Indicator & Fill/Fit Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-2.5">
            <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest">
              {selectedFolder === 'All Photos'
                ? `Displaying All vault images (${filteredItems.length})`
                : `${selectedFolder} (${filteredItems.length})`}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleFullResyncWithProfile}
                disabled={isResyncingProfile}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#090a0f] border border-zinc-800 hover:border-[#00ffcc]/50 text-[10px] font-mono uppercase text-zinc-400 hover:text-[#00ffcc] transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh vault from cloud"
              >
                <RefreshCw className={`w-3 h-3 ${isResyncingProfile ? 'animate-spin text-[#00ffcc]' : ''}`} />
                <span className="hidden sm:inline">Sync</span>
              </button>

              <div
                className="inline-flex items-center rounded-lg bg-[#090a0f] border border-zinc-800 p-0.5"
                role="group"
                aria-label="Grid image framing"
              >
                <button
                  type="button"
                  onClick={() => setGridFitMode('cover')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-mono font-bold uppercase transition-colors cursor-pointer ${
                    gridFitMode === 'cover'
                      ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/40'
                      : 'text-zinc-500 hover:text-zinc-200 border border-transparent'
                  }`}
                  title="Fill square tiles (crop edges)"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Fill</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGridFitMode('contain')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-mono font-bold uppercase transition-colors cursor-pointer ${
                    gridFitMode === 'contain'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/50'
                      : 'text-zinc-500 hover:text-zinc-200 border border-transparent'
                  }`}
                  title="Fit entire logo/flyer inside frame"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>Fit</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {paginatedItems.map((item: any, idx: number) => (
              <div
                key={item.id ? `pit_img_cell_${item.id}_${idx}` : `pit_img_idx_${idx}`}
                onClick={() => {
                  if (triggerPictureViewer) {
                    const lightboxItems = filteredItems.map((fi: any) => ({
                      photoId: fi.id || `gallery_${encodeURIComponent(fi.url.slice(-30))}`,
                      profileId: fi.post?.profile_id || currentUserId,
                      username: fi.authorName || 'User',
                      imageUrl: fi.url,
                      avatarUrl: fi.authorAvatar,
                      title: `Gallery Photo (${fi.folder || 'Vault'})`,
                      caption: fi.content || undefined,
                      createdAt: fi.timestamp || undefined,
                      folder: fi.folder || undefined,
                      bandId: fi.bandId || undefined,
                      taggedBand: fi.taggedBand || undefined,
                      taggedVenue: fi.taggedVenue || undefined,
                      taggedEvent: fi.taggedEvent || undefined,
                    }));
                    triggerPictureViewer({
                      ...lightboxItems[idx],
                      items: lightboxItems,
                      initialIndex: idx,
                      onReportPhoto: (reportedItem: any, reason: string) => {
                        if (handleReportSubmit) {
                          handleReportSubmit({
                            targetType: 'photo_pit_asset',
                            targetId: reportedItem.photoId,
                            reason,
                            imageUrl: reportedItem.imageUrl,
                          });
                        } else {
                          triggerNotification?.('Violation report submitted for moderator review.');
                        }
                      },
                    });
                  }
                }}
                className="group relative aspect-square bg-[#090a0f] border border-zinc-900 hover:border-[#00ffcc]/50 ring-1 ring-inset ring-white/[0.06] rounded-xl overflow-hidden cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_4px_18px_rgba(0,255,204,0.12)]"
              >
                <img
                  src={item.url}
                  alt={item.content || 'Photo Pit asset'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    const normBroken = normalizeImageUrl(item.url);
                    if (normBroken && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                      setBrokenImageUrls((prev) => {
                        if (prev.has(normBroken)) return prev;
                        const next = new Set(prev);
                        next.add(normBroken);
                        return next;
                      });
                    } else {
                      e.currentTarget.src = PHOTO_PIT_FALLBACK_SVG;
                    }
                  }}
                  className={`w-full h-full transition-transform duration-500 ${
                    gridFitMode === 'contain'
                      ? 'object-contain p-1.5 bg-[#090a0f]'
                      : 'object-cover group-hover:scale-105 group-hover:brightness-110'
                  }`}
                />

                {selectedFolder === 'All Photos' && item.folder && (
                  <span className="absolute top-2 right-2 text-[8px] font-mono font-bold bg-black/75 backdrop-blur-sm text-zinc-200 border border-white/10 px-2 py-0.5 rounded-full z-10 uppercase truncate max-w-[92px]">
                    {item.folder}
                  </span>
                )}

                {/* Touch-accessible top-left action pill bar (always visible on mobile, hover on desktop) */}
                <div className="absolute top-2 left-2 z-20 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedGalleryItem(item);
                    }}
                    className="px-2 py-1 bg-black/85 backdrop-blur-md hover:bg-zinc-900 text-[#00ffcc] hover:text-white border border-[#00ffcc]/40 rounded-full text-[9px] font-mono font-bold uppercase cursor-pointer shadow-md"
                    title="Manage photo, tags, replace, or delete"
                  >
                    Manage
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhotoToDelete(item);
                    }}
                    className="p-1.5 bg-rose-950/90 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/60 rounded-full cursor-pointer shadow-md"
                    title="Delete photo"
                    aria-label="Delete photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {/* Scene Tag / Caption Strip */}
                {(item.taggedBand || item.taggedVenue || item.taggedEvent) && (
                  <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1 z-10 pointer-events-none sm:group-hover:opacity-0 transition-opacity">
                    {item.taggedBand && (
                      <span className="px-1.5 py-0.5 rounded bg-black/80 border border-purple-500/40 text-[8px] font-mono text-purple-300 truncate max-w-[110px]">
                        {item.taggedBand}
                      </span>
                    )}
                    {item.taggedEvent && (
                      <span className="px-1.5 py-0.5 rounded bg-black/80 border border-[#00ffcc]/40 text-[8px] font-mono text-[#00ffcc] truncate max-w-[110px]">
                        {item.taggedEvent}
                      </span>
                    )}
                  </div>
                )}

                <div className="hidden sm:flex absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/65 to-transparent p-2.5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex-col justify-end gap-1 pointer-events-none">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold text-white truncate font-display">{item.authorName}</span>
                  </div>
                  <span className="text-[8px] font-mono text-zinc-400 truncate">{item.timestamp}</span>
                </div>
              </div>
            ))}
          </div>

          {filteredItems.length > galleryLimit && (
            <div className="flex justify-center pt-4">
              <button
                type="button"
                onClick={() => setGalleryLimit((prev) => prev + 12)}
                className="px-6 py-2.5 bg-zinc-900 hover:bg-zinc-850 hover:text-white border border-zinc-850 rounded-xl text-xs font-black uppercase tracking-widest text-zinc-400 transition-all cursor-pointer"
              >
                Show More Photos ({filteredItems.length - galleryLimit} remaining)
              </button>
            </div>
          )}
        </div>
      )}

      {/* PHOTO UPLOAD CAPTION & FOLDER SPECIFIER DIALOG (Supports multi-upload & quiet vault toggle) */}
      <AnimatePresence>
        {pendingPhotos.length > 0 && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => !isSubmittingPhotos && setPendingPhotos([])} />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-xl bg-[#07090d] border border-zinc-900 rounded-3xl p-5 shadow-2xl z-20 space-y-4 animate-in duration-200 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-rose-950/60 border border-rose-900/60 flex items-center justify-center text-rose-500">
                    <FileUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase text-white">
                      File Photo Pit Uploads
                    </h3>
                    <span className="text-[9px] font-mono text-zinc-500 block">
                      {pendingPhotos.length} image{pendingPhotos.length > 1 ? 's' : ''} queued for storage
                    </span>
                  </div>
                </div>
                {!isSubmittingPhotos && (
                  <button onClick={() => setPendingPhotos([])} className="text-zinc-500 hover:text-white p-1 rounded-lg hover:bg-zinc-900">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Photos Preview Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider">Images Selected ({pendingPhotos.length})</label>
                  {pendingPhotos.length > 1 && (
                    <span className="text-[9px] text-zinc-500 font-mono">Scroll to view all</span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2 max-h-36 overflow-y-auto p-1 bg-zinc-950/80 rounded-2xl border border-zinc-900">
                  {pendingPhotos.map((photo, idx) => (
                    <div key={`pending-photo-${idx}`} className="relative aspect-square bg-zinc-900 rounded-xl overflow-hidden border border-zinc-850 group">
                      <img src={photo} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      {!isSubmittingPhotos && (
                        <button
                          type="button"
                          onClick={() => setPendingPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-1 right-1 w-5 h-5 bg-rose-950/90 text-rose-400 hover:text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity border border-rose-800"
                          title="Remove image"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                      <span className="absolute bottom-1 left-1 bg-black/80 font-mono text-[7px] text-zinc-300 px-1 py-0.2 rounded">
                        #{idx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {/* Target Album Selection */}
                <div>
                  <label className="block text-[9px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Target Photo Pit Album</label>
                  <div className="flex gap-2">
                    <select
                      value={pendingFolder}
                      onChange={(e) => setPendingFolder(e.target.value)}
                      disabled={isSubmittingPhotos}
                      className="flex-1 bg-zinc-900 border border-zinc-850 focus:border-rose-900 rounded-xl px-3 py-2 text-xs text-white focus:outline-none cursor-pointer"
                    >
                      {foldersList.filter((f) => f !== 'All Photos').map((f, fIdx) => (
                        <option key={`folder-opt-${f}-${fIdx}`} value={f}>{f}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Caption / Context Notes */}
                <div>
                  <label className="block text-[9px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Caption / Album Notes (Optional)</label>
                  <textarea
                    placeholder="e.g. Vintage logo marks, band identity archives, tour artwork..."
                    value={pendingCaption}
                    onChange={(e) => setPendingCaption(e.target.value)}
                    disabled={isSubmittingPhotos}
                    className="w-full bg-zinc-900 border border-zinc-850 focus:border-rose-900 rounded-xl p-2.5 text-xs text-white placeholder-zinc-600 h-16 resize-none focus:outline-none"
                  />
                </div>

                {/* Optional Scene Tags: Band / Venue / Event */}
                <div className="p-3 rounded-2xl bg-[#090a0f] border border-zinc-800/90 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[9px] font-mono font-bold uppercase tracking-wider text-[#00ffcc]">
                    <Tag className="w-3 h-3" />
                    <span>Optional Band / Venue / Event Tags</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="relative">
                      <Music className="w-3 h-3 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        list="photopit-band-suggestions"
                        placeholder="Tag Band..."
                        value={pendingTaggedBand}
                        onChange={(e) => setPendingTaggedBand(e.target.value)}
                        disabled={isSubmittingPhotos}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-purple-500/60 rounded-xl pl-7 pr-2.5 py-2 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                    </div>
                    <div className="relative">
                      <MapPin className="w-3 h-3 text-[#00ffcc] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Tag Venue..."
                        value={pendingTaggedVenue}
                        onChange={(e) => setPendingTaggedVenue(e.target.value)}
                        disabled={isSubmittingPhotos}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-[#00ffcc]/60 rounded-xl pl-7 pr-2.5 py-2 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                    </div>
                    <div className="relative">
                      <Calendar className="w-3 h-3 text-amber-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        list="photopit-event-suggestions"
                        placeholder="Tag Event / Show..."
                        value={pendingTaggedEvent}
                        onChange={(e) => setPendingTaggedEvent(e.target.value)}
                        disabled={isSubmittingPhotos}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-amber-500/60 rounded-xl pl-7 pr-2.5 py-2 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <datalist id="photopit-band-suggestions">
                    {activeBandName && <option value={activeBandName} />}
                    {(bands || []).slice(0, 20).map((b: any, bIdx: number) => (
                      <option key={`band-opt-${bIdx}`} value={b?.name || b?.band_name || ''} />
                    ))}
                  </datalist>
                  <datalist id="photopit-event-suggestions">
                    {(liveEvents || []).slice(0, 20).map((ev: any, eIdx: number) => (
                      <option key={`ev-opt-${eIdx}`} value={ev?.show_name || ev?.title || ev?.name || ''} />
                    ))}
                  </datalist>
                </div>

                {/* FEED BROADCAST TOGGLE (Quiet vault vs Post to feed) */}
                <div className={`p-3.5 rounded-2xl border transition-all ${
                  postToFeed
                    ? 'bg-rose-950/20 border-rose-800/60'
                    : 'bg-zinc-950/60 border-zinc-850'
                }`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {postToFeed ? (
                          <Radio className="w-4 h-4 text-rose-500 shrink-0 animate-pulse" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-zinc-400 shrink-0" />
                        )}
                        <span className={`text-xs font-black uppercase tracking-wide ${postToFeed ? 'text-rose-400' : 'text-zinc-300'}`}>
                          {postToFeed ? 'Broadcast to Main Feed' : 'Quiet Vault Upload (Recommended for Archives)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-normal pl-6">
                        {postToFeed
                          ? 'Each uploaded image will create a public post on your followers’ timelines.'
                          : 'Images will be quietly filed into your Photo Pit gallery without generating public feed posts.'}
                      </p>
                    </div>

                    {/* Toggle Switch */}
                    <button
                      type="button"
                      disabled={isSubmittingPhotos}
                      onClick={() => setPostToFeed((prev) => !prev)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none mt-0.5 ${
                        postToFeed ? 'bg-rose-600' : 'bg-zinc-800'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          postToFeed ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-900 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmittingPhotos}
                  onClick={() => setPendingPhotos([])}
                  className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-850 text-zinc-400 rounded-xl text-xs uppercase font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingPhotos || pendingPhotos.length === 0}
                  onClick={submitGalleryPost}
                  className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs uppercase font-black tracking-widest transition-all cursor-pointer shadow-lg shadow-rose-950/50 flex items-center gap-2 disabled:opacity-50"
                >
                  {isSubmittingPhotos ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Saving {pendingPhotos.length} Photo{pendingPhotos.length > 1 ? 's' : ''}...</span>
                    </>
                  ) : (
                    <>
                      <FileUp className="w-3.5 h-3.5" />
                      <span>{postToFeed ? 'Upload & Broadcast' : `Save ${pendingPhotos.length} to Vault`}</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DUPLICATE ALBUM TO CREATIVE WORKSPACE MODAL */}
      <AnimatePresence>
        {albumToDuplicate && (
          <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => !isDuplicating && setAlbumToDuplicate(null)} />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#07090d] border border-fuchsia-800/60 rounded-3xl p-5 shadow-2xl z-20 space-y-4 animate-in duration-200"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-fuchsia-950/70 border border-fuchsia-700/60 flex items-center justify-center text-fuchsia-400">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase text-white">
                      Duplicate Album to Creative Workspace
                    </h3>
                    <span className="text-[9px] font-mono text-fuchsia-400/80 block">
                      Sync portfolio gallery to your Creative Specialist hub
                    </span>
                  </div>
                </div>
                {!isDuplicating && (
                  <button onClick={() => setAlbumToDuplicate(null)} className="text-zinc-500 hover:text-white p-1 rounded-lg hover:bg-zinc-900">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Album info summary */}
              <div className="bg-zinc-950/70 border border-zinc-900 p-3.5 rounded-2xl space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-mono text-[10px] uppercase">Source Album:</span>
                  <span className="text-white font-bold uppercase bg-zinc-900 px-2 py-0.5 rounded-lg border border-zinc-800">
                    {albumToDuplicate}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-mono text-[10px] uppercase">Total Photos:</span>
                  <span className="text-fuchsia-400 font-mono font-bold">
                    {galleryItems.filter((i: any) => albumToDuplicate === 'All Photos' || (i.folder || '').toLowerCase() === albumToDuplicate.toLowerCase()).length} photos
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-mono text-[10px] uppercase">Target Workspace:</span>
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Creative Specialist Portfolio
                  </span>
                </div>
              </div>

              {/* Target Folder Name Customization */}
              <div className="space-y-1.5">
                <label className="block text-[9px] font-mono text-zinc-400 uppercase tracking-wider">
                  Target Album Name in Creative Workspace
                </label>
                <input
                  type="text"
                  value={targetDuplicateFolder}
                  onChange={(e) => setTargetDuplicateFolder(e.target.value)}
                  disabled={isDuplicating}
                  placeholder="e.g. Logos & Branding Archive, Graphic Design Portfolio..."
                  className="w-full bg-zinc-900 border border-zinc-850 focus:border-fuchsia-700 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none"
                  maxLength={50}
                />
              </div>

              {/* Feed broadcast toggle for duplicate */}
              <div className={`p-3 rounded-2xl border transition-all ${
                duplicateBroadcastFeed ? 'bg-fuchsia-950/20 border-fuchsia-800/60' : 'bg-zinc-950/50 border-zinc-850'
              }`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="text-xs font-black uppercase text-zinc-300 block">
                      Post Duplicated Photos to Feed?
                    </span>
                    <span className="text-[10px] text-zinc-500 block">
                      {duplicateBroadcastFeed ? 'Will announce newly copied photos in the feed.' : 'Quiet vault copy (does not spam timeline).'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isDuplicating}
                    onClick={() => setDuplicateBroadcastFeed((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      duplicateBroadcastFeed ? 'bg-fuchsia-600' : 'bg-zinc-800'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                        duplicateBroadcastFeed ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-900 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isDuplicating}
                  onClick={() => setAlbumToDuplicate(null)}
                  className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-850 text-zinc-400 rounded-xl text-xs uppercase font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDuplicating}
                  onClick={handleDuplicateAlbumToCreative}
                  className="px-6 py-2.5 bg-fuchsia-600 hover:bg-fuchsia-500 text-white rounded-xl text-xs uppercase font-black tracking-widest transition-all cursor-pointer shadow-lg shadow-fuchsia-950/50 flex items-center gap-2 disabled:opacity-50"
                >
                  {isDuplicating ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Duplicating Album...</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate to Creative Hub</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Lightbox / Memory Card Detail Drawer */}
      <AnimatePresence>
        {selectedGalleryItem && (
          <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
            <div
              onClick={() => setSelectedGalleryItem(null)}
              className="absolute inset-0 bg-black/90 backdrop-blur-md"
            />

            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="relative w-full max-w-4xl bg-[#07090d] border border-zinc-900 rounded-3xl overflow-hidden shadow-2xl flex flex-col md:flex-row z-10 max-h-[90vh]"
            >
              <PhotoPitLightboxStage
                imageUrl={selectedGalleryItem.url}
                onClose={() => setSelectedGalleryItem(null)}
              />

              <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-zinc-900 p-5 flex flex-col justify-between bg-zinc-950/60 overflow-y-auto">
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center font-bold text-rose-500 overflow-hidden text-xs shrink-0">
                      {selectedGalleryItem.authorAvatar ? (
                        <img src={selectedGalleryItem.authorAvatar} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        selectedGalleryItem.authorName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="overflow-hidden">
                      <h4 className="text-xs font-black text-white truncate font-display">{selectedGalleryItem.authorName}</h4>
                      <span className="text-[8px] font-mono text-zinc-550 block truncate uppercase mt-0.5">{selectedGalleryItem.authorRole}</span>
                    </div>
                  </div>

                  <div className="space-y-2 bg-zinc-900/20 p-3 rounded-xl border border-zinc-900">
                    <span className="text-[8px] font-mono text-zinc-500 uppercase tracking-wider block">CAPTION / CONTEXT</span>
                    <p className="text-xs text-zinc-300 leading-relaxed font-medium">
                      {selectedGalleryItem.content || 'Memory captured during a performance event.'}
                    </p>
                    <div className="flex justify-between items-center pt-2 text-[9px] font-mono text-zinc-500">
                      <span>Uploaded:</span>
                      <span>{selectedGalleryItem.timestamp}</span>
                    </div>
                    <div className="flex justify-between items-center text-[9px] font-mono text-zinc-500">
                      <span>Folder Directory:</span>
                      <span className="text-rose-400 font-bold uppercase">{selectedGalleryItem.folder}</span>
                    </div>
                  </div>

                  <div className="bg-[#051109] border border-emerald-950/80 p-3 rounded-xl space-y-1.5">
                    <span className="text-[8px] font-mono text-emerald-400 font-extrabold uppercase tracking-widest block">MEMORY SAVER HEALTH</span>
                    <div className="flex justify-between text-[10px] font-mono text-emerald-300">
                      <span>Optimization:</span>
                      <span>1600px max • WebP optimized</span>
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-emerald-300">
                      <span>Storage Guard:</span>
                      <span>5 MB max • Cloud Vault</span>
                    </div>
                  </div>

                  {/* Optional Band / Venue / Event Tags Editor */}
                  <div className="bg-[#090a0f] border border-zinc-800/90 p-3 rounded-xl space-y-2">
                    <span className="text-[8px] font-mono text-[#00ffcc] font-bold uppercase tracking-widest flex items-center gap-1">
                      <Tag className="w-3 h-3" />
                      <span>Scene Tags (Band / Venue / Event)</span>
                    </span>
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        list="photopit-band-suggestions"
                        placeholder="Band name..."
                        value={manageTaggedBand}
                        onChange={(e) => setManageTaggedBand(e.target.value)}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-purple-500/60 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Venue name..."
                        value={manageTaggedVenue}
                        onChange={(e) => setManageTaggedVenue(e.target.value)}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-[#00ffcc]/60 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        list="photopit-event-suggestions"
                        placeholder="Event / show..."
                        value={manageTaggedEvent}
                        onChange={(e) => setManageTaggedEvent(e.target.value)}
                        className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-amber-500/60 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder-zinc-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isSavingTags || selectedGalleryItem.isSyntheticProfileAsset}
                      onClick={handleSaveManageTags}
                      className="w-full py-1.5 rounded-lg bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {isSavingTags ? 'Saving Tags...' : 'Save Scene Tags'}
                    </button>
                  </div>
                </div>

                {/* Hidden File Input for replacing image */}
                <input
                  ref={replacePhotoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleReplacePhotoFile}
                  className="sr-only"
                />

                <div className="pt-5 border-t border-zinc-900 mt-6 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isReplacingPhoto}
                      onClick={() => replacePhotoInputRef.current?.click()}
                      className="flex-1 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-800/60 text-amber-300 hover:text-white rounded-xl py-2.5 px-3 text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                      title="Upload a new photo to replace this image while keeping caption and folder"
                    >
                      {isReplacingPhoto ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{isReplacingPhoto ? 'Uploading...' : 'Replace Image'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoToDelete(selectedGalleryItem);
                      }}
                      className="bg-rose-950/60 hover:bg-rose-900/80 border border-rose-900/80 text-rose-300 hover:text-white rounded-xl px-3 py-2.5 text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      title="Delete photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isLikingManagedPhoto}
                      onClick={async () => {
                        const targetId = selectedGalleryItem.id;
                        const postId = selectedGalleryItem.post?.id;
                        setIsLikingManagedPhoto(true);
                        try {
                          if (handleReaction && postId && !selectedGalleryItem.isSyntheticProfileAsset) {
                            handleReaction(postId, 'flame');
                          }
                          const token = await getSupabaseAccessToken();
                          if (token && targetId) {
                            await authFetch(`/api/avatar-interactions/${encodeURIComponent(targetId)}/react`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ reactionType: 'heart', emoji: '❤️' }),
                            });
                          }
                          setLikedManagedPhotoMap((prev) => ({
                            ...prev,
                            [targetId]: !prev[targetId],
                          }));
                        } catch (_) {
                        } finally {
                          setIsLikingManagedPhoto(false);
                        }
                      }}
                      className={`flex-1 border rounded-xl py-2.5 text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        likedManagedPhotoMap[selectedGalleryItem.id]
                          ? 'bg-purple-950/60 border-purple-500 text-purple-200'
                          : 'bg-zinc-900 hover:bg-zinc-850 border-zinc-800 text-white'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${likedManagedPhotoMap[selectedGalleryItem.id] ? 'fill-purple-400 text-purple-400' : 'text-[#00ffcc]'}`} />
                      <span>{likedManagedPhotoMap[selectedGalleryItem.id] ? 'Liked' : 'Like'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const current = selectedGalleryItem;
                        setSelectedGalleryItem(null);
                        if (current?.post?.post_to_feed && setActiveTab) {
                          setActiveTab('feed');
                        } else if (triggerPictureViewer && current) {
                          const idx = filteredItems.findIndex((fi: any) => fi.id === current.id);
                          const lightboxItems = filteredItems.map((fi: any) => ({
                            photoId: fi.id,
                            profileId: fi.post?.profile_id || currentUserId,
                            username: fi.authorName || 'User',
                            imageUrl: fi.url,
                            avatarUrl: fi.authorAvatar,
                            title: `Gallery Photo (${fi.folder || 'Vault'})`,
                            caption: fi.content || undefined,
                            createdAt: fi.timestamp || undefined,
                            folder: fi.folder || undefined,
                            bandId: fi.bandId || undefined,
                            taggedBand: fi.taggedBand || undefined,
                            taggedVenue: fi.taggedVenue || undefined,
                            taggedEvent: fi.taggedEvent || undefined,
                          }));
                          triggerPictureViewer({
                            ...(lightboxItems[idx >= 0 ? idx : 0] || {
                              photoId: current.id,
                              username: current.authorName || 'User',
                              imageUrl: current.url,
                              avatarUrl: current.authorAvatar,
                              title: `Gallery Photo (${current.folder || 'Vault'})`,
                              caption: current.content || undefined,
                            }),
                            items: lightboxItems.length > 0 ? lightboxItems : undefined,
                            initialIndex: idx >= 0 ? idx : 0,
                          });
                        }
                      }}
                      className="flex-1 bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 text-white rounded-xl py-2.5 text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{selectedGalleryItem.post?.post_to_feed ? 'Open in Feed' : 'Open Lightbox'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Folder Confirmation Dialog */}
      <AnimatePresence>
        {folderToDelete && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => setFolderToDelete(null)} />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-sm bg-[#07090d] border border-rose-900/60 rounded-3xl p-5 shadow-2xl z-20 space-y-4"
            >
              <div className="flex items-center gap-3 text-rose-500 border-b border-zinc-900 pb-3">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-sm font-black uppercase tracking-wider text-white">Delete Photo Folder</h3>
              </div>

              <p className="text-xs text-zinc-300 leading-relaxed font-medium">
                Are you sure you want to delete <strong className="text-rose-400">"{folderToDelete}"</strong>?
                The folder will be removed, but all photos inside will remain safely accessible in your <strong className="text-white">All Photos</strong> global vault.
              </p>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFolderToDelete(null)}
                  className="px-4 py-2 bg-zinc-900 hover:bg-zinc-850 text-zinc-400 rounded-xl text-xs uppercase font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(folderToDelete)}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs uppercase font-black tracking-widest transition-colors cursor-pointer"
                >
                  Delete Folder
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Delete Photo Confirmation Dialog */}
      <AnimatePresence>
        {photoToDelete && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => setPhotoToDelete(null)} />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-sm bg-[#07090d] border border-rose-900/60 rounded-3xl p-5 shadow-2xl z-20 space-y-4"
            >
              <div className="flex items-center gap-3 text-rose-500 border-b border-zinc-900 pb-3">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-sm font-black uppercase tracking-wider text-white">Delete Photo</h3>
              </div>

              {photoToDelete.url && (
                <div className="w-full h-32 bg-black rounded-xl border border-zinc-850 overflow-hidden relative">
                  <img src={photoToDelete.url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                </div>
              )}

              <p className="text-xs text-zinc-300 leading-relaxed font-medium">
                Are you sure you want to permanently delete this photo? This will remove it from <strong className="text-rose-400">{photoToDelete.folder || 'Vault'}</strong> and from your feed.
              </p>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPhotoToDelete(null)}
                  className="px-4 py-2 bg-zinc-900 hover:bg-zinc-850 text-zinc-400 rounded-xl text-xs uppercase font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(photoToDelete)}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs uppercase font-black tracking-widest transition-colors cursor-pointer"
                >
                  Delete Photo
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Storage Diagnostics Modal */}
      <AnimatePresence>
        {showDiagnosticsModal && (
          <div className="fixed inset-0 z-[140] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => setShowDiagnosticsModal(false)} />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#07090d] border border-zinc-800 rounded-3xl p-6 shadow-2xl z-20 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2.5">
                  <Database className="w-5 h-5 text-rose-500" />
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-white">photo-pit Storage Health</h3>
                    <p className="text-[10px] text-zinc-400 font-mono">Live Supabase Storage connection test</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDiagnosticsModal(false)}
                  className="text-zinc-500 hover:text-white p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Status Header */}
              {isRunningDiagnostics ? (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <RefreshCw className="w-7 h-7 text-rose-500 animate-spin" />
                  <span className="text-xs font-mono text-zinc-300">Testing connection to "photo-pit" bucket...</span>
                </div>
              ) : diagnosticsResult ? (
                <div className="space-y-4">
                  <div className={`p-3.5 rounded-2xl border ${diagnosticsResult.success ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300' : 'bg-amber-950/30 border-amber-800/60 text-amber-300'} flex items-start gap-3`}>
                    {diagnosticsResult.success ? (
                      <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="text-xs space-y-1">
                      <div className="font-bold uppercase tracking-wider">
                        {diagnosticsResult.success ? 'Storage Connection Healthy!' : 'Storage Upload Blocked by Supabase'}
                      </div>
                      <div className="text-[11px] text-zinc-300">
                        {diagnosticsResult.success
                          ? 'The photo-pit bucket is public, readable, and accepting image uploads normally.'
                          : diagnosticsResult.errorMessage || 'Storage permissions / Row Level Security policies require setup in Supabase.'}
                      </div>
                    </div>
                  </div>

                  {/* Diagnostic Logs */}
                  <div className="bg-black/80 border border-zinc-900 rounded-xl p-3 font-mono text-[11px] space-y-1.5 text-zinc-300">
                    <div className="text-[9px] uppercase tracking-widest text-zinc-500 font-bold mb-1">Diagnostic Details:</div>
                    {diagnosticsResult.diagnostics?.map((line: string, i: number) => (
                      <div key={`diag-line-${i}`} className="leading-relaxed">{line}</div>
                    ))}
                  </div>

                  {/* SQL Fix Helper if blocked */}
                  {!diagnosticsResult.success && (
                    <div className="space-y-2 pt-2 border-t border-zinc-900">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-rose-400 font-bold">1-Click SQL Fix for Supabase:</span>
                        <button
                          type="button"
                          onClick={() => {
                            const sql = `-- 1. Ensure photo-pit bucket exists and is public
INSERT INTO storage.buckets (id, name, public)
VALUES ('photo-pit', 'photo-pit', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 2. Allow public and authenticated uploads & reads
DROP POLICY IF EXISTS "Public and Authenticated Upload photo-pit" ON storage.objects;
CREATE POLICY "Public and Authenticated Upload photo-pit"
ON storage.objects FOR ALL
USING (bucket_id = 'photo-pit')
WITH CHECK (bucket_id = 'photo-pit');`;
                            navigator.clipboard.writeText(sql);
                            setCopiedSql(true);
                            setTimeout(() => setCopiedSql(false), 3000);
                          }}
                          className="flex items-center gap-1 text-[10px] font-mono uppercase bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 hover:text-white px-2.5 py-1 rounded-lg border border-rose-900/80 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedSql ? 'Copied!' : 'Copy SQL'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        Paste and run this in your <strong>Supabase Dashboard → SQL Editor</strong> to enable instant public uploads and fix storage permissions.
                      </p>
                      <pre className="bg-black border border-zinc-850 p-2.5 rounded-lg text-[10px] font-mono text-zinc-400 overflow-x-auto whitespace-pre">
{`-- 1. Ensure photo-pit bucket exists & is public
INSERT INTO storage.buckets (id, name, public)
VALUES ('photo-pit', 'photo-pit', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 2. Allow uploads & access
DROP POLICY IF EXISTS "Public photo-pit" ON storage.objects;
CREATE POLICY "Public photo-pit" ON storage.objects FOR ALL
USING (bucket_id = 'photo-pit') WITH CHECK (bucket_id = 'photo-pit');`}
                      </pre>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="pt-3 flex justify-between gap-2 border-t border-zinc-900">
                <button
                  type="button"
                  onClick={handleRunStorageDiagnostics}
                  disabled={isRunningDiagnostics}
                  className="px-4 py-2 bg-zinc-900 hover:bg-zinc-850 text-white rounded-xl text-xs uppercase font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRunningDiagnostics ? 'animate-spin' : ''}`} />
                  <span>Re-test Connection</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDiagnosticsModal(false)}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs uppercase font-black tracking-widest transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PhotoPitView;
