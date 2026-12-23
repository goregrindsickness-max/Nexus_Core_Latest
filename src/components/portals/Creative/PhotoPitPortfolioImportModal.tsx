import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Folder,
  Check,
  CheckSquare,
  Square,
  Search,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Layers,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { getSupabase, generateUUID } from '../../../supabase';
import { socialFeedStore } from '../../../utils/indexedDB';
import { normalizeImageUrl } from '../../../utils/photoPitSyncUtils';
import { getDeletedPostIdsLocal } from '../../social/utils/feedCacheUtils';
import {
  isLegacyAutoArchivedAsset,
  normalizeFolderName,
  MOCK_FOLDERS_TO_REMOVE,
  readDeletedPhotoPitFolders,
  detectWorkspaceFromMediaUrl,
} from '../../social/utils/photoPitAlbums';

export interface ImportedPortfolioSlide {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  mediaType: 'image';
  year: string;
  genre: string;
  microGenre: string;
  fileFrame: string;
  source_photo_pit_post_id?: string;
  source_photo_pit_folder?: string;
  source_photo_pit_workspace?: string;
}

interface PhotoPitPortfolioImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: any;
  existingGalleryItems: any[];
  maxPortfolioSlides?: number;
  onImportSlides: (slides: ImportedPortfolioSlide[]) => Promise<void> | void;
}

interface PhotoPitImportCandidate {
  key: string;
  postId: string;
  imageUrl: string;
  normalizedUrl: string;
  folder: string;
  folderKey: string;
  workspaceKey: 'industry_pro' | 'creative' | 'band' | 'promoter' | 'label';
  workspaceLabel: string;
  caption: string;
  suggestedTitle: string;
  fileFrame: string;
  year: string;
  timestamp: string;
}

interface FolderBucket {
  folderKey: string;
  folderName: string;
  workspaceKey: PhotoPitImportCandidate['workspaceKey'];
  workspaceLabel: string;
  count: number;
  importableCount: number;
}

const GENERIC_CAPTIONS = new Set([
  'uploaded photo',
  'photo pit upload',
  'current profile picture',
  'current cover banner',
  'archived profile photo',
  'archived cover photo',
  'image',
  'photo',
]);

function isRemoteImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (/\.(mp4|webm|mov|m4v|mp3|wav|ogg|m4a)(\?|$)/i.test(lower)) return false;
  if (lower.includes('unsplash.com')) return false;
  return true;
}

function extractCleanFilenameFromUrl(url: string): { fileFrame: string; titleFromFile: string } {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const rawSegment = decodeURIComponent(segments[segments.length - 1] || '');
    const cleanFile = rawSegment.split('?')[0].trim() || 'photo_pit_asset';
    const withoutExt = cleanFile.replace(/\.[a-z0-9]{2,5}$/i, '');
    // Strip common upload prefixes (timestamps, uuid fragments, gallery-post-123456)
    const stripped = withoutExt
      .replace(/^(gallery-post|photo-pit|creative-asset|upload|img|image|file)[-_]?\d+[-_]?/i, '')
      .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[-_]?/i, '')
      .replace(/^\d{10,14}[-_]?/, '')
      .replace(/[-_]+/g, ' ')
      .trim();

    if (!stripped || /^\d+$/.test(stripped)) {
      return { fileFrame: cleanFile, titleFromFile: '' };
    }

    const titleCased = stripped
      .split(/\s+/)
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ')
      .slice(0, 64);

    return { fileFrame: cleanFile, titleFromFile: titleCased };
  } catch {
    return { fileFrame: 'photo_pit_asset', titleFromFile: '' };
  }
}

function buildSuggestedTitle(
  caption: string,
  url: string,
  folderName: string,
  fallbackIndex: number
): { title: string; fileFrame: string } {
  const { fileFrame, titleFromFile } = extractCleanFilenameFromUrl(url);
  const cleanCaption = String(caption || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    cleanCaption &&
    !GENERIC_CAPTIONS.has(cleanCaption.toLowerCase()) &&
    !/^showcase work from /i.test(cleanCaption)
  ) {
    const firstLine = cleanCaption.split(/[\r\n]+/)[0].trim();
    if (firstLine) {
      return {
        title: firstLine.length > 64 ? `${firstLine.slice(0, 61).trim()}...` : firstLine,
        fileFrame,
      };
    }
  }

  if (titleFromFile) {
    return { title: titleFromFile, fileFrame };
  }

  const baseLabel =
    folderName && folderName.toLowerCase() !== 'all photos' ? folderName : 'Portfolio Piece';
  return { title: `${baseLabel} #${fallbackIndex}`, fileFrame };
}

function resolveWorkspaceBucket(
  post: any,
  mediaUrl: string,
  creativeIds: Set<string>,
  bandIds: Set<string>,
  promoterIds: Set<string>,
  labelIds: Set<string>
): { key: PhotoPitImportCandidate['workspaceKey']; label: string } {
  const rawWs = String(
    post?.workspace_type ||
      post?.workspaceType ||
      post?.data?.workspace_type ||
      post?.data?.workspaceType ||
      ''
  )
    .toLowerCase()
    .trim();

  const pProfileId = String(post?.profile_id || post?.data?.profile_id || '').trim();
  const pBandId = String(post?.band_id || post?.bandId || post?.data?.band_id || post?.data?.bandId || '').trim();
  const inferredUrlWs = detectWorkspaceFromMediaUrl(mediaUrl);

  if (
    rawWs === 'creative' ||
    rawWs === 'designer' ||
    inferredUrlWs === 'creative' ||
    (pProfileId && creativeIds.has(pProfileId))
  ) {
    return { key: 'creative', label: 'Creative' };
  }
  if (
    rawWs === 'band' ||
    inferredUrlWs === 'band' ||
    Boolean(pBandId) ||
    (pProfileId && bandIds.has(pProfileId))
  ) {
    return { key: 'band', label: 'Band' };
  }
  if (
    rawWs === 'promoter' ||
    inferredUrlWs === 'promoter' ||
    (pProfileId && promoterIds.has(pProfileId))
  ) {
    return { key: 'promoter', label: 'Promoter' };
  }
  if (
    rawWs === 'label' ||
    inferredUrlWs === 'label' ||
    (pProfileId && labelIds.has(pProfileId))
  ) {
    return { key: 'label', label: 'Label' };
  }
  return { key: 'industry_pro', label: 'Industry Pro' };
}

function extractYearFromTimestamp(ts: unknown): string {
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) {
      const yr = parsed.getFullYear();
      if (yr >= 1990 && yr <= 2100) return String(yr);
    }
  }
  return String(new Date().getFullYear());
}

export const PhotoPitPortfolioImportModal: React.FC<PhotoPitPortfolioImportModalProps> = ({
  isOpen,
  onClose,
  userProfile,
  existingGalleryItems,
  maxPortfolioSlides = 24,
  onImportSlides,
}) => {
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<PhotoPitImportCandidate[]>([]);
  const [extraFolderBuckets, setExtraFolderBuckets] = useState<FolderBucket[]>([]);
  const [activeFolderKey, setActiveFolderKey] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [isImporting, setIsImporting] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const existingNormalizedUrls = useMemo(() => {
    const set = new Set<string>();
    (existingGalleryItems || []).forEach((item: any) => {
      const rawUrl = item?.imageUrl || item?.image_url || '';
      if (typeof rawUrl === 'string' && rawUrl.trim()) {
        set.add(rawUrl.trim());
        const norm = normalizeImageUrl(rawUrl);
        if (norm) set.add(norm);
      }
    });
    return set;
  }, [existingGalleryItems]);

  const remainingSlots = Math.max(0, maxPortfolioSlides - (existingGalleryItems?.length || 0));

  useEffect(() => {
    if (!isOpen) return;
    setSelectedKeys(new Set());
    setSearchQuery('');
    setActiveFolderKey('ALL');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const loadCrossWorkspacePhotoPit = async () => {
      const userId = String(
        userProfile?.id || userProfile?.uuid || userProfile?.user_id || ''
      ).trim();
      if (!userId || userId === 'guest') {
        setCandidates([]);
        setExtraFolderBuckets([]);
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        const upAny = (userProfile as any) || {};
        const creativeIds = new Set<string>(
          [
            upAny.creative_id,
            upAny.registered_creative_id,
            upAny.creative_metadata?.id,
            upAny.creative_metadata?.creative_id,
          ]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        );
        const bandIds = new Set<string>(
          [upAny.band_id, upAny.bandId].map((v) => String(v || '').trim()).filter(Boolean)
        );
        const promoterIds = new Set<string>(
          [upAny.promoter_id, upAny.registered_promoter_id]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        );
        const labelIds = new Set<string>(
          [upAny.label_id, upAny.registered_label_id]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        );

        const supabase = getSupabase();
        const deletedPostIds = new Set<string>(getDeletedPostIdsLocal());
        const deletedPersonalFolders = new Set(
          readDeletedPhotoPitFolders(`personal_${userId}`, userId)
        );
        const primaryCreativeId = Array.from(creativeIds)[0] || '';
        const deletedCreativeFolders = new Set(
          readDeletedPhotoPitFolders(
            primaryCreativeId ? `creative_${primaryCreativeId}` : `creative_${userId}`,
            userId
          )
        );

        const rawPosts: any[] = [];
        const seenPostIds = new Set<string>();
        let dbPhotoFolders: string[] = Array.isArray(upAny.photo_folders)
          ? [...upAny.photo_folders]
          : [];
        let dbCreativePhotoFolders: string[] = Array.isArray(upAny.creative_metadata?.photo_folders)
          ? [...upAny.creative_metadata.photo_folders]
          : [];

        if (supabase) {
          // 1. Discover any additional owned entity IDs (bands / creatives) and fresh photo_folders from Supabase
          try {
            const [{ data: profRow }, { data: ownedBands }, { data: ownedCreatives }] =
              await Promise.all([
                supabase
                  .from('profiles')
                  .select('photo_folders, creative_id, creative_metadata, band_id, promoter_id, label_id')
                  .eq('id', userId)
                  .maybeSingle(),
                supabase
                  .from('bands')
                  .select('id')
                  .or(`creator_id.eq.${userId},user_id.eq.${userId}`)
                  .limit(20),
                supabase
                  .from('creatives')
                  .select('id')
                  .or(`creator_id.eq.${userId},user_id.eq.${userId}`)
                  .limit(10),
              ]);

            if (profRow) {
              if (Array.isArray((profRow as any).photo_folders)) {
                dbPhotoFolders = (profRow as any).photo_folders;
              }
              if (Array.isArray((profRow as any).creative_metadata?.photo_folders)) {
                dbCreativePhotoFolders = (profRow as any).creative_metadata.photo_folders;
              }
              if ((profRow as any).creative_id) creativeIds.add(String((profRow as any).creative_id).trim());
              if ((profRow as any).band_id) bandIds.add(String((profRow as any).band_id).trim());
              if ((profRow as any).promoter_id) promoterIds.add(String((profRow as any).promoter_id).trim());
              if ((profRow as any).label_id) labelIds.add(String((profRow as any).label_id).trim());
            }
            if (Array.isArray(ownedBands)) {
              ownedBands.forEach((b: any) => {
                if (b?.id) bandIds.add(String(b.id).trim());
              });
            }
            if (Array.isArray(ownedCreatives)) {
              ownedCreatives.forEach((c: any) => {
                if (c?.id) creativeIds.add(String(c.id).trim());
              });
            }
          } catch (_) {}

          // 2. Query ALL Photo Pit posts owned by this user across every workspace
          const allOwnedProfileIds = Array.from(
            new Set<string>([
              userId,
              ...Array.from(creativeIds),
              ...Array.from(bandIds),
              ...Array.from(promoterIds),
              ...Array.from(labelIds),
            ].filter(Boolean))
          );

          const { data: postRows, error: postsErr } = await supabase
            .from('nexus_posts')
            .select('id, profile_id, workspace_type, content, media_url, data, created_at')
            .in('profile_id', allOwnedProfileIds)
            .not('media_url', 'is', null)
            .order('created_at', { ascending: false })
            .limit(400);

          if (postsErr) {
            if (!cancelled) {
              setLoadError(`Could not load Photo Pit from cloud: ${postsErr.message}`);
            }
          } else if (Array.isArray(postRows)) {
            postRows.forEach((row: any) => {
              const postId = String(row?.id || '');
              if (!postId || postId.startsWith('mock_') || deletedPostIds.has(postId)) return;
              let postObj: Record<string, any> = {};
              try {
                postObj = typeof row.data === 'string' ? JSON.parse(row.data) : row.data || {};
              } catch {
                postObj = {};
              }
              const merged = {
                ...postObj,
                id: postId,
                profile_id: row.profile_id || postObj.profile_id || userId,
                user_id: postObj.user_id || row.profile_id || userId,
                workspace_type: postObj.workspace_type || postObj.workspaceType || row.workspace_type,
                content: row.content || postObj.content || '',
                media_url: row.media_url || postObj.media_url || postObj.image || '',
                image: row.media_url || postObj.image || postObj.media_url || '',
                images:
                  Array.isArray(postObj.images) && postObj.images.length > 0
                    ? postObj.images
                    : row.media_url
                      ? [row.media_url]
                      : [],
                gallery_folder:
                  postObj.gallery_folder || postObj.folder || row.gallery_folder || 'All Photos',
                timestamp: row.created_at || postObj.timestamp || '',
              };
              if (isLegacyAutoArchivedAsset(merged)) return;
              seenPostIds.add(postId);
              rawPosts.push(merged);
            });
          }
        }

        // 3. Merge any user-owned locally cached Photo Pit posts (scoped localStorage + IndexedDB)
        const ownedIdSet = new Set<string>([
          userId,
          ...Array.from(creativeIds),
          ...Array.from(bandIds),
          ...Array.from(promoterIds),
          ...Array.from(labelIds),
        ]);

        const isOwnedPost = (p: any): boolean => {
          if (!p || typeof p !== 'object') return false;
          const ids = [
            p.profile_id,
            p.user_id,
            p.author?.id,
            p.data?.profile_id,
            p.data?.user_id,
            p.data?.author?.id,
          ]
            .map((v) => String(v || '').trim())
            .filter(Boolean);
          return ids.some((id) => ownedIdSet.has(id));
        };

        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!k || !k.startsWith('nexus_dbUserPosts_')) continue;
              const raw = localStorage.getItem(k);
              if (!raw) continue;
              const parsed = JSON.parse(raw);
              if (!Array.isArray(parsed)) continue;
              parsed.forEach((p: any) => {
                const pid = String(p?.id || '');
                if (!pid || pid.startsWith('mock_') || deletedPostIds.has(pid) || seenPostIds.has(pid)) return;
                if (!isOwnedPost(p) || isLegacyAutoArchivedAsset(p)) return;
                seenPostIds.add(pid);
                rawPosts.push(p);
              });
            }
          }
        } catch (_) {}

        try {
          const idbKeys = await socialFeedStore.keys();
          for (const fk of idbKeys) {
            const cachedFeed = await socialFeedStore.getItem<any[]>(fk);
            if (!Array.isArray(cachedFeed)) continue;
            cachedFeed.forEach((p: any) => {
              const pid = String(p?.id || '');
              if (!pid || pid.startsWith('mock_') || deletedPostIds.has(pid) || seenPostIds.has(pid)) return;
              if (!isOwnedPost(p) || isLegacyAutoArchivedAsset(p)) return;
              seenPostIds.add(pid);
              rawPosts.push(p);
            });
          }
        } catch (_) {}

        // 4. Flatten into deduplicated Photo Pit image candidates
        const builtCandidates: PhotoPitImportCandidate[] = [];
        const seenNormalizedUrls = new Set<string>();
        let indexCounter = 0;

        rawPosts.forEach((post) => {
          const urls: string[] = [];
          if (Array.isArray(post.images) && post.images.length > 0) {
            post.images.forEach((u: any) => {
              if (isRemoteImageUrl(u)) urls.push(u.trim());
            });
          }
          if (urls.length === 0) {
            const single = post.media_url || post.image;
            if (isRemoteImageUrl(single)) urls.push(single.trim());
          }
          if (urls.length === 0) return;

          const rawFolder = normalizeFolderName(
            post.gallery_folder || post.folder || post.data?.gallery_folder || post.data?.folder
          );
          const cleanFolder =
            rawFolder && !MOCK_FOLDERS_TO_REMOVE.has(rawFolder.toLowerCase())
              ? rawFolder
              : 'All Photos';
          const caption = String(post.content || post.data?.content || '').trim();
          const timestamp = String(post.timestamp || post.created_at || '');
          const year = extractYearFromTimestamp(timestamp);

          urls.forEach((url, imgIdx) => {
            const normUrl = normalizeImageUrl(url) || url;
            if (seenNormalizedUrls.has(normUrl)) return;
            seenNormalizedUrls.add(normUrl);

            const ws = resolveWorkspaceBucket(
              post,
              url,
              creativeIds,
              bandIds,
              promoterIds,
              labelIds
            );

            // Respect deleted folder tombstones: if folder was deleted, place under 'All Photos'
            const folderLower = cleanFolder.toLowerCase();
            const isDeletedFolder =
              (ws.key === 'industry_pro' && deletedPersonalFolders.has(folderLower)) ||
              (ws.key === 'creative' && deletedCreativeFolders.has(folderLower));
            const effectiveFolder = isDeletedFolder ? 'All Photos' : cleanFolder;

            indexCounter += 1;
            const { title, fileFrame } = buildSuggestedTitle(
              caption,
              url,
              effectiveFolder,
              indexCounter
            );
            const folderKey = `${ws.key}::${effectiveFolder.toLowerCase()}`;

            builtCandidates.push({
              key: `${post.id}::${imgIdx}::${normUrl}`,
              postId: String(post.id),
              imageUrl: url,
              normalizedUrl: normUrl,
              folder: effectiveFolder,
              folderKey,
              workspaceKey: ws.key,
              workspaceLabel: ws.label,
              caption,
              suggestedTitle: title,
              fileFrame,
              year,
              timestamp,
            });
          });
        });

        // Record declared custom folders from Industry Pro & Creative so empty folders are visible too if needed
        const declaredExtras: FolderBucket[] = [];
        const addDeclared = (
          list: string[],
          wsKey: PhotoPitImportCandidate['workspaceKey'],
          wsLabel: string,
          deletedSet: Set<string>
        ) => {
          list.forEach((f) => {
            const norm = normalizeFolderName(f);
            if (!norm) return;
            const low = norm.toLowerCase();
            if (
              low === 'all photos' ||
              low === 'profile pics' ||
              low === 'cover images' ||
              MOCK_FOLDERS_TO_REMOVE.has(low) ||
              deletedSet.has(low)
            ) {
              return;
            }
            const folderKey = `${wsKey}::${low}`;
            if (!declaredExtras.some((b) => b.folderKey === folderKey)) {
              declaredExtras.push({
                folderKey,
                folderName: norm,
                workspaceKey: wsKey,
                workspaceLabel: wsLabel,
                count: 0,
                importableCount: 0,
              });
            }
          });
        };

        addDeclared(dbPhotoFolders, 'industry_pro', 'Industry Pro', deletedPersonalFolders);
        addDeclared(dbCreativePhotoFolders, 'creative', 'Creative', deletedCreativeFolders);

        if (!cancelled) {
          setCandidates(builtCandidates);
          setExtraFolderBuckets(declaredExtras);
        }
      } catch (err: any) {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load your Photo Pit albums.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadCrossWorkspacePhotoPit();
    return () => {
      cancelled = true;
    };
  }, [isOpen, userProfile?.id, refreshNonce]);

  const isAlreadyInPortfolio = (item: PhotoPitImportCandidate): boolean =>
    existingNormalizedUrls.has(item.imageUrl) || existingNormalizedUrls.has(item.normalizedUrl);

  // Build folder list grouped by workspace + folder name, surfacing custom folders with photos first
  const folderBuckets = useMemo<FolderBucket[]>(() => {
    const map = new Map<string, FolderBucket>();

    candidates.forEach((item) => {
      const existing = map.get(item.folderKey);
      const importable = !isAlreadyInPortfolio(item);
      if (existing) {
        existing.count += 1;
        if (importable) existing.importableCount += 1;
      } else {
        map.set(item.folderKey, {
          folderKey: item.folderKey,
          folderName: item.folder,
          workspaceKey: item.workspaceKey,
          workspaceLabel: item.workspaceLabel,
          count: 1,
          importableCount: importable ? 1 : 0,
        });
      }
    });

    extraFolderBuckets.forEach((extra) => {
      if (!map.has(extra.folderKey)) {
        map.set(extra.folderKey, { ...extra });
      }
    });

    const isSystem = (name: string) => {
      const low = name.toLowerCase();
      return low === 'all photos' || low === 'profile pics' || low === 'cover images';
    };

    return Array.from(map.values()).sort((a, b) => {
      // Non-empty custom folders first (e.g. "Logo's I've Designed/ Revamped")
      const aHasPhotos = a.count > 0 ? 1 : 0;
      const bHasPhotos = b.count > 0 ? 1 : 0;
      if (aHasPhotos !== bHasPhotos) return bHasPhotos - aHasPhotos;

      const aCustom = isSystem(a.folderName) ? 0 : 1;
      const bCustom = isSystem(b.folderName) ? 0 : 1;
      if (aCustom !== bCustom) return bCustom - aCustom;

      if (a.count !== b.count) return b.count - a.count;
      return a.folderName.localeCompare(b.folderName);
    });
  }, [candidates, extraFolderBuckets, existingNormalizedUrls]);

  const visibleCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((item) => {
      if (activeFolderKey !== 'ALL' && item.folderKey !== activeFolderKey) return false;
      if (!q) return true;
      return (
        item.suggestedTitle.toLowerCase().includes(q) ||
        item.caption.toLowerCase().includes(q) ||
        item.folder.toLowerCase().includes(q) ||
        item.workspaceLabel.toLowerCase().includes(q)
      );
    });
  }, [candidates, activeFolderKey, searchQuery]);

  const visibleImportableCandidates = useMemo(
    () => visibleCandidates.filter((item) => !isAlreadyInPortfolio(item)),
    [visibleCandidates, existingNormalizedUrls]
  );

  const allVisibleSelected =
    visibleImportableCandidates.length > 0 &&
    visibleImportableCandidates.every((item) => selectedKeys.has(item.key));

  const toggleSelectItem = (item: PhotoPitImportCandidate) => {
    if (isAlreadyInPortfolio(item)) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(item.key)) {
        next.delete(item.key);
      } else {
        if (next.size >= remainingSlots) return prev;
        next.add(item.key);
      }
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    if (visibleImportableCandidates.length === 0) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleImportableCandidates.forEach((item) => next.delete(item.key));
        return next;
      }
      for (const item of visibleImportableCandidates) {
        if (next.size >= remainingSlots) break;
        next.add(item.key);
      }
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (selectedKeys.size === 0 || isImporting) return;
    setIsImporting(true);
    try {
      const chosen = candidates.filter(
        (c) => selectedKeys.has(c.key) && !isAlreadyInPortfolio(c)
      );
      const dedupeBatch = new Set<string>();
      const newSlides: ImportedPortfolioSlide[] = [];

      for (const item of chosen) {
        if (dedupeBatch.has(item.normalizedUrl)) continue;
        dedupeBatch.add(item.normalizedUrl);
        newSlides.push({
          id: generateUUID(),
          title: item.suggestedTitle,
          subtitle: '',
          imageUrl: item.imageUrl,
          mediaType: 'image',
          year: item.year,
          genre: '',
          microGenre: '',
          fileFrame: item.fileFrame,
          source_photo_pit_post_id: item.postId,
          source_photo_pit_folder: item.folder,
          source_photo_pit_workspace: item.workspaceLabel,
        });
      }

      if (newSlides.length > 0) {
        await onImportSlides(newSlides);
      }
      onClose();
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  const activeBucket = folderBuckets.find((b) => b.folderKey === activeFolderKey) || null;
  const totalImportableAll = candidates.filter((c) => !isAlreadyInPortfolio(c)).length;

  return (
    <div
      className="fixed inset-0 z-[1000008] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88dvh] bg-[#090a0f] border border-pink-500/35 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-800/90 flex items-center justify-between gap-3 shrink-0 bg-[#0d0f17]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-pink-950/60 border border-pink-500/40 text-pink-400 shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider font-mono text-white truncate">
                Import from Photo Pit
              </h3>
              <p className="text-[10.5px] text-zinc-400 truncate">
                Duplicate existing photos from your Industry Pro &amp; Creative albums without re-uploading. Originals stay untouched.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              disabled={isLoading}
              title="Refresh Photo Pit albums"
              className="p-2 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-pink-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Import from Photo Pit modal"
              className="p-2 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Folder Filter Strip + Search */}
        <div className="px-4 sm:px-5 py-3 border-b border-zinc-800/80 space-y-2.5 shrink-0 bg-[#090a0f]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by folder name, caption, or workspace..."
                className="w-full bg-zinc-950 border border-zinc-800 focus:border-pink-500 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none font-mono"
              />
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <span className="text-[10px] font-mono text-zinc-400 tabular-nums">
                {remainingSlots} slot{remainingSlots === 1 ? '' : 's'} left ({existingGalleryItems.length}/{maxPortfolioSlides})
              </span>
              {visibleImportableCandidates.length > 0 && remainingSlots > 0 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAllVisible}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-900 border border-pink-500/35 text-pink-300 text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {allVisibleSelected ? (
                    <>
                      <CheckSquare className="w-3.5 h-3.5 text-pink-400" />
                      Deselect All
                    </>
                  ) : (
                    <>
                      <Square className="w-3.5 h-3.5 text-pink-400" />
                      Select All ({Math.min(visibleImportableCandidates.length, remainingSlots)})
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Cross-Workspace Folder Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            <button
              type="button"
              onClick={() => setActiveFolderKey('ALL')}
              className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 shrink-0 border transition-all cursor-pointer ${
                activeFolderKey === 'ALL'
                  ? 'bg-pink-600/20 border-pink-500/60 text-pink-200 shadow-[0_0_12px_rgba(236,72,153,0.2)]'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
              }`}
            >
              <Layers className="w-3 h-3 text-pink-400" />
              <span>All Owned Photos</span>
              <span className="text-[9px] text-zinc-400 tabular-nums">({candidates.length})</span>
            </button>

            {folderBuckets.map((bucket) => {
              const isActive = activeFolderKey === bucket.folderKey;
              return (
                <button
                  key={bucket.folderKey}
                  type="button"
                  onClick={() => setActiveFolderKey(bucket.folderKey)}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono font-bold flex items-center gap-1.5 shrink-0 border transition-all cursor-pointer ${
                    isActive
                      ? 'bg-pink-600/20 border-pink-500/60 text-pink-100 shadow-[0_0_12px_rgba(236,72,153,0.2)]'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  <Folder className={`w-3 h-3 shrink-0 ${isActive ? 'text-pink-400' : 'text-fuchsia-400/80'}`} />
                  <span className="max-w-[180px] truncate">{bucket.folderName}</span>
                  <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[8.5px] uppercase tracking-wider text-zinc-400">
                    {bucket.workspaceLabel}
                  </span>
                  <span className="text-[9px] text-zinc-500 tabular-nums">({bucket.count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body: Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
          {loadError && (
            <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 text-rose-200 text-xs font-mono flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          {remainingSlots <= 0 && (
            <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/40 text-amber-200 text-xs font-mono flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Your Portfolio has reached the {maxPortfolioSlides}-slide maximum. Remove an existing slide first to import more.
              </span>
            </div>
          )}

          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center text-center gap-2.5">
              <RefreshCw className="w-6 h-6 text-pink-400 animate-spin" />
              <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">
                Scanning your Photo Pit albums across workspaces...
              </p>
            </div>
          ) : visibleCandidates.length === 0 ? (
            <div className="py-14 px-4 text-center bg-zinc-950/70 border border-dashed border-zinc-800 rounded-2xl space-y-2">
              <ImageIcon className="w-7 h-7 text-zinc-600 mx-auto" />
              <p className="text-xs font-mono uppercase tracking-wider text-zinc-300">
                {activeBucket
                  ? `No photos found in "${activeBucket.folderName}" (${activeBucket.workspaceLabel})`
                  : 'No Photo Pit images found'}
              </p>
              <p className="text-[11px] text-zinc-500 max-w-md mx-auto">
                Upload images in your Industry Pro or Creative Photo Pit first, or clear your folder/search filter above.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 px-0.5">
                <span>
                  Showing <strong className="text-zinc-200">{visibleCandidates.length}</strong> photo
                  {visibleCandidates.length === 1 ? '' : 's'}
                  {activeBucket ? ` in "${activeBucket.folderName}" (${activeBucket.workspaceLabel})` : ''}
                </span>
                <span>
                  {totalImportableAll} available to import
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {visibleCandidates.map((item) => {
                  const alreadyAdded = isAlreadyInPortfolio(item);
                  const isSelected = selectedKeys.has(item.key);
                  const atCap = !isSelected && selectedKeys.size >= remainingSlots;
                  const disabled = alreadyAdded || atCap;

                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleSelectItem(item)}
                      className={`group text-left rounded-xl overflow-hidden border transition-all flex flex-col bg-zinc-950 ${
                        alreadyAdded
                          ? 'border-emerald-500/30 opacity-65 cursor-not-allowed'
                          : isSelected
                            ? 'border-pink-500 ring-2 ring-pink-500/35 shadow-[0_0_18px_rgba(236,72,153,0.28)] cursor-pointer'
                            : atCap
                              ? 'border-zinc-800/70 opacity-50 cursor-not-allowed'
                              : 'border-zinc-800 hover:border-pink-500/45 cursor-pointer'
                      }`}
                    >
                      <div className="relative aspect-square w-full bg-black overflow-hidden">
                        <img
                          src={item.imageUrl}
                          alt={item.suggestedTitle}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover transition-transform duration-300 ${
                            isSelected ? 'scale-[1.03]' : 'group-hover:scale-[1.03]'
                          }`}
                        />

                        {/* Workspace badge */}
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-zinc-700/80 text-[8.5px] font-mono font-bold uppercase tracking-wider text-zinc-200 backdrop-blur-sm">
                          {item.workspaceLabel}
                        </span>

                        {/* Selection / Already-in-Portfolio indicator */}
                        {alreadyAdded ? (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[8.5px] font-mono font-black uppercase tracking-wider flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> In Portfolio
                          </span>
                        ) : (
                          <span
                            className={`absolute top-2 right-2 w-6 h-6 rounded-lg flex items-center justify-center border transition-all ${
                              isSelected
                                ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 border-pink-300 text-white shadow-[0_0_10px_rgba(236,72,153,0.6)]'
                                : 'bg-black/75 border-zinc-600 text-transparent group-hover:border-pink-400'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>

                      <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between bg-[#0b0d14]">
                        <div className="text-[11px] font-mono font-bold text-white truncate" title={item.suggestedTitle}>
                          {item.suggestedTitle}
                        </div>
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-zinc-500">
                          <span className="truncate">{item.folder}</span>
                          <span className="shrink-0 tabular-nums">{item.year}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-800/90 bg-[#0d0f17] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-[10.5px] font-mono text-zinc-400">
            {selectedKeys.size > 0 ? (
              <span className="text-pink-300 font-bold">
                {selectedKeys.size} image{selectedKeys.size === 1 ? '' : 's'} selected — titles auto-filled, editable anytime in Portfolio.
              </span>
            ) : (
              <span>Select one or more photos to duplicate into your Creative Portfolio.</span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedKeys.size === 0 || isImporting || remainingSlots <= 0}
              onClick={handleConfirmImport}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-mono font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_18px_rgba(236,72,153,0.35)] transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isImporting
                ? 'Importing...'
                : `Import ${selectedKeys.size > 0 ? selectedKeys.size : ''} to Portfolio`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PhotoPitPortfolioImportModal;
