import {
  getSupabase,
  executeWithSchemaResilience,
  formatCreativePayload,
  invalidateCreativeProfileCache,
} from '../../../supabase';
import { profileStore, socialFeedStore } from '../../../utils/indexedDB';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { normalizeImageUrl } from '../../../utils/photoPitSyncUtils';
import { readScopedStorageItem, writeScopedStorageItem } from '../../../utils/scopedStorage';

export const CREATIVE_PORTFOLIO_UPDATED_EVENT = 'nexus_creative_portfolio_updated';

export const normalizeFolderName = (f?: string): string => {
  if (!f) return '';
  const cleaned = String(f)
    .replace(/[\u2018\u2019\u2032\u0060]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'profile photos') return 'Profile Pics';
  if (lower === 'cover photos') return 'Cover Images';
  return cleaned;
};

export const arePhotoPitFoldersEqual = (a?: string, b?: string): boolean => {
  const na = normalizeFolderName(a).toLowerCase();
  const nb = normalizeFolderName(b).toLowerCase();
  return Boolean(na && nb && na === nb);
};

export const isSystemPhotoPitFolder = (name?: string): boolean => {
  const lower = normalizeFolderName(name).toLowerCase();
  return lower === 'all photos' || lower === 'profile pics' || lower === 'cover images';
};

/**
 * Removes empty custom folders (0 matching items) unless explicitly created in the active session.
 * System folders ('All Photos', 'Profile Pics', 'Cover Images') are always preserved.
 */
export const pruneEmptyGhostFolders = (
  folders: string[],
  items: Array<{ folder?: string; gallery_folder?: string }>,
  sessionCreatedFolders?: Set<string> | string[]
): { folders: string[]; pruned: string[] } => {
  const allowedSession = new Set<string>(
    Array.from(sessionCreatedFolders || [])
      .map((f) => normalizeFolderName(f).toLowerCase())
      .filter(Boolean)
  );
  const populatedFolderKeys = new Set<string>();
  (items || []).forEach((item) => {
    const norm = normalizeFolderName(item?.folder || item?.gallery_folder).toLowerCase();
    if (norm && norm !== 'all photos') {
      populatedFolderKeys.add(norm);
    }
  });

  const kept: string[] = [];
  const pruned: string[] = [];
  (folders || []).forEach((raw) => {
    const norm = normalizeFolderName(raw);
    if (!norm) return;
    const lower = norm.toLowerCase();
    if (kept.some((existing) => existing.toLowerCase() === lower)) return;
    if (isSystemPhotoPitFolder(norm) || populatedFolderKeys.has(lower) || allowedSession.has(lower)) {
      kept.push(norm);
    } else {
      pruned.push(norm);
    }
  });

  const ordered = [
    'All Photos',
    'Profile Pics',
    'Cover Images',
    ...kept.filter((f) => !isSystemPhotoPitFolder(f)),
  ];
  return { folders: ordered, pruned };
};

/**
 * Purges a deleted folder from all scoped + legacy localStorage folder caches and
 * reassigns any cached posts tagged with that folder to 'All Photos' across localStorage and IndexedDB.
 */
export const purgeDeletedFolderFromAllCaches = async (
  folderName: string,
  scope: PhotoPitVaultScope,
  userId?: string
): Promise<void> => {
  const normalized = normalizeFolderName(folderName);
  if (!normalized || isSystemPhotoPitFolder(normalized)) return;
  const targetLower = normalized.toLowerCase();

  // 1. Record tombstone across active scope + legacy keys
  recordDeletedPhotoPitFolder(scope.scopeKey, normalized, userId || scope.userId);

  // 2. Strip from ALL localStorage photo_folders caches (scoped + legacy)
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const keysToCheck: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('nexus_photo_folders_') || k.startsWith('nexus_band_photo_folders_'))) {
          keysToCheck.push(k);
        }
      }
      keysToCheck.forEach((k) => {
        try {
          const raw = localStorage.getItem(k);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) return;
          const filtered = parsed.filter(
            (entry: any) => normalizeFolderName(String(entry || '')).toLowerCase() !== targetLower
          );
          if (filtered.length !== parsed.length) {
            localStorage.setItem(k, JSON.stringify(filtered));
          }
        } catch (_) {}
      });

      // Reassign cached posts in scoped & legacy nexus_dbUserPosts* keys
      const postCacheKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k === 'nexus_dbUserPosts' || k.startsWith('nexus_dbUserPosts_'))) {
          postCacheKeys.push(k);
        }
      }
      postCacheKeys.forEach((pk) => {
        try {
          const raw = localStorage.getItem(pk);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) return;
          let changed = false;
          const next = parsed.map((p: any) => {
            if (!p || typeof p !== 'object') return p;
            const pFolder = normalizeFolderName(p.gallery_folder || p.folder || p.data?.gallery_folder || p.data?.folder).toLowerCase();
            if (pFolder !== targetLower) return p;
            changed = true;
            return {
              ...p,
              gallery_folder: 'All Photos',
              folder: 'All Photos',
              ...(p.data && typeof p.data === 'object'
                ? { data: { ...p.data, gallery_folder: 'All Photos', folder: 'All Photos' } }
                : {}),
            };
          });
          if (changed) {
            localStorage.setItem(pk, JSON.stringify(next));
          }
        } catch (_) {}
      });

      // Strip from cached nexus_core_user_profile
      const profRaw = localStorage.getItem('nexus_core_user_profile');
      if (profRaw) {
        try {
          const prof = JSON.parse(profRaw);
          if (prof && typeof prof === 'object') {
            let profChanged = false;
            if (Array.isArray(prof.photo_folders)) {
              const nextPf = prof.photo_folders.filter(
                (f: any) => normalizeFolderName(String(f || '')).toLowerCase() !== targetLower
              );
              if (nextPf.length !== prof.photo_folders.length) {
                prof.photo_folders = nextPf;
                profChanged = true;
              }
            }
            if (Array.isArray(prof.creative_metadata?.photo_folders)) {
              const nextCf = prof.creative_metadata.photo_folders.filter(
                (f: any) => normalizeFolderName(String(f || '')).toLowerCase() !== targetLower
              );
              if (nextCf.length !== prof.creative_metadata.photo_folders.length) {
                prof.creative_metadata = { ...prof.creative_metadata, photo_folders: nextCf };
                profChanged = true;
              }
            }
            if (profChanged) {
              localStorage.setItem('nexus_core_user_profile', JSON.stringify(prof));
            }
          }
        } catch (_) {}
      }
    }
  } catch (_) {}

  // 3. Reassign cached posts in IndexedDB socialFeedStore so remount never resurrects the folder
  try {
    const feedKeys = await socialFeedStore.keys();
    for (const fk of feedKeys) {
      const cached = await socialFeedStore.getItem<any[]>(fk);
      if (!Array.isArray(cached)) continue;
      let changed = false;
      const next = cached.map((p: any) => {
        if (!p || typeof p !== 'object') return p;
        const pFolder = normalizeFolderName(p.gallery_folder || p.folder || p.data?.gallery_folder || p.data?.folder).toLowerCase();
        if (pFolder !== targetLower) return p;
        changed = true;
        return {
          ...p,
          gallery_folder: 'All Photos',
          folder: 'All Photos',
          ...(p.data && typeof p.data === 'object'
            ? { data: { ...p.data, gallery_folder: 'All Photos', folder: 'All Photos' } }
            : {}),
        };
      });
      if (changed) {
        await socialFeedStore.setItem(fk, next);
      }
    }
  } catch (_) {}
};

export const MOCK_FOLDERS_TO_REMOVE = new Set([
  'stage & barricade',
  'mosh pit action',
  'backstage passes',
  'green room & gear',
  'crowd portraits',
  'analog 35mm rolls',
  'diy warehouse shows',
  'vintage cassettes & vinyl',
  'band promo & portraits',
  'soundcheck & pedals',
  'riot shots',
  'tour van life',
  'soundboard / foh',
  'merch table setup',
]);

export interface PhotoPitVaultScope {
  userId: string;
  scopeKey: string;
  workspaceType: 'band' | 'creative' | 'promoter' | 'label' | 'personal';
  isBandWorkspace: boolean;
  isCreativeWorkspace: boolean;
  isPromoterWorkspace: boolean;
  isLabelWorkspace: boolean;
  activeBandId: string;
  activeBandName: string;
}

export const isLegacyAutoArchivedAsset = (post: any): boolean => {
  if (!post || typeof post !== 'object') return false;
  if (post.is_archived_asset === true || post.data?.is_archived_asset === true) {
    return true;
  }
  const content = String(post.content || post.data?.content || '').trim().toLowerCase();
  return content === 'archived profile photo' || content === 'archived cover photo';
};

export const detectWorkspaceFromMediaUrl = (
  url?: string | null
): 'band' | 'creative' | 'promoter' | 'label' | null => {
  if (!url || typeof url !== 'string') return null;
  const lower = url.toLowerCase();
  if (/\/creative-(avatar|banner|cover|logo)[_.-]/.test(lower)) return 'creative';
  if (/\/promoter-(avatar|banner|cover|logo)[_.-]/.test(lower)) return 'promoter';
  if (/\/label-(avatar|banner|cover|logo)[_.-]/.test(lower)) return 'label';
  if (/\/band-(avatar|banner|cover|logo)[_.-]/.test(lower)) return 'band';
  return null;
};

export const resolvePhotoPitScope = (
  userProfile?: any,
  portalRole?: string,
  activeBand?: any
): PhotoPitVaultScope => {
  const userId = String(userProfile?.id || userProfile?.uuid || userProfile?.user_id || 'guest').trim() || 'guest';
  const role = String(portalRole || userProfile?.portalRole || userProfile?.active_workspace || '').toLowerCase().trim();

  const isBandWorkspace = role
    ? role === 'band' || role.includes('band') || role.includes('artist')
    : Boolean(activeBand?.id);

  // Industry Pro is a personal profile (distinct from Creative Studio workspaces)
  const isCreativeWorkspace =
    !isBandWorkspace &&
    (role === 'creative' || role.includes('creative') || role.includes('designer'));
  const isPromoterWorkspace = !isBandWorkspace && !isCreativeWorkspace && role.includes('promoter');
  const isLabelWorkspace = !isBandWorkspace && !isCreativeWorkspace && !isPromoterWorkspace && role.includes('label');

  const activeBandId = isBandWorkspace
    ? String(activeBand?.id || activeBand?.band_id || userProfile?.band_id || userProfile?.bandId || '').trim()
    : '';
  const activeBandName = isBandWorkspace
    ? String(activeBand?.name || activeBand?.band_name || userProfile?.band_name || '').trim()
    : '';

  let workspaceType: PhotoPitVaultScope['workspaceType'] = 'personal';
  let scopeKey = `personal_${userId}`;

  if (isBandWorkspace) {
    workspaceType = 'band';
    scopeKey = activeBandId ? `band_${activeBandId}` : `band_${userId}`;
  } else if (isCreativeWorkspace) {
    workspaceType = 'creative';
    const creativeId = String(userProfile?.creative_id || userProfile?.registered_creative_id || '').trim();
    scopeKey = creativeId ? `creative_${creativeId}` : `creative_${userId}`;
  } else if (isPromoterWorkspace) {
    workspaceType = 'promoter';
    const promoterId = String(userProfile?.promoter_id || '').trim();
    scopeKey = promoterId ? `promoter_${promoterId}` : `promoter_${userId}`;
  } else if (isLabelWorkspace) {
    workspaceType = 'label';
    const labelId = String(userProfile?.label_id || '').trim();
    scopeKey = labelId ? `label_${labelId}` : `label_${userId}`;
  }

  return {
    userId,
    scopeKey,
    workspaceType,
    isBandWorkspace,
    isCreativeWorkspace,
    isPromoterWorkspace,
    isLabelWorkspace,
    activeBandId,
    activeBandName,
  };
};

export const getDeletedFoldersStorageKey = (scopeKey: string): string =>
  `nexus_deleted_folders_${scopeKey || 'guest'}`;

export const readDeletedPhotoPitFolders = (scopeKey: string, userId?: string): string[] => {
  const keys = new Set<string>([getDeletedFoldersStorageKey(scopeKey)]);
  if (userId && scopeKey === `personal_${userId}`) {
    keys.add(`nexus_deleted_folders_${userId}`);
  }
  const out = new Set<string>();
  keys.forEach((k) => {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((entry) => {
          const norm = normalizeFolderName(String(entry || '')).toLowerCase();
          if (norm) out.add(norm);
        });
      }
    } catch (_) {}
  });
  return Array.from(out);
};

export const recordDeletedPhotoPitFolder = (
  scopeKey: string,
  folderName: string,
  userId?: string
): void => {
  const normalized = normalizeFolderName(folderName);
  if (!normalized) return;
  const lower = normalized.toLowerCase();
  const keys = [getDeletedFoldersStorageKey(scopeKey)];
  if (userId && scopeKey === `personal_${userId}`) {
    keys.push(`nexus_deleted_folders_${userId}`);
  }
  keys.forEach((k) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(k) || '[]');
      const list: string[] = Array.isArray(parsed) ? parsed : [];
      if (!list.some((f) => normalizeFolderName(String(f || '')).toLowerCase() === lower)) {
        list.push(normalized);
        localStorage.setItem(k, JSON.stringify(list));
      }
    } catch (_) {}
  });
};

export const unrecordDeletedPhotoPitFolder = (
  scopeKey: string,
  folderName: string,
  userId?: string
): void => {
  const lower = normalizeFolderName(folderName).toLowerCase();
  if (!lower) return;
  const keys = [getDeletedFoldersStorageKey(scopeKey)];
  if (userId && scopeKey === `personal_${userId}`) {
    keys.push(`nexus_deleted_folders_${userId}`);
  }
  keys.forEach((k) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(k) || '[]');
      if (!Array.isArray(parsed)) return;
      const filtered = parsed.filter(
        (f: any) => normalizeFolderName(String(f || '')).toLowerCase() !== lower
      );
      localStorage.setItem(k, JSON.stringify(filtered));
    } catch (_) {}
  });
};

export const isPostInPhotoPitVault = (
  post: any,
  opts: {
    currentUserId?: string;
    portalRole?: string;
    activeBand?: any;
    userProfile?: any;
  }
): boolean => {
  if (!post) return false;
  if (String(post.id).startsWith('mock_') || post.isMock) return false;

  // Exclude legacy auto-archived profile/cover spam rows (active avatar & cover are injected cleanly per workspace)
  if (isLegacyAutoArchivedAsset(post)) return false;

  const scope = resolvePhotoPitScope(opts.userProfile, opts.portalRole, opts.activeBand);
  const currentUserId = String(opts.currentUserId || scope.userId || '').trim();
  if (!currentUserId || currentUserId === 'guest') return false;

  const pProfileId = String(post.profile_id || post.data?.profile_id || post.data?.postedBy || '').trim();
  const pUserId = String(post.user_id || post.data?.user_id || '').trim();
  const pAuthorId = String(post.author?.id || post.data?.author?.id || '').trim();
  const pBandId = String(post.band_id || post.bandId || post.data?.band_id || post.data?.bandId || '').trim();
  const pTaggedBandId = String(post.tagged_band_id || post.data?.tagged_band_id || '').trim();
  const pTaggedBand = String(post.tagged_band || post.data?.tagged_band || '').toLowerCase().trim();
  const postWorkspace = String(
    post.workspace_type || post.workspaceType || post.data?.workspace_type || post.data?.workspaceType || ''
  )
    .toLowerCase()
    .trim();
  const mediaUrlCandidate = String(
    post.media_url || post.image || post.data?.media_url || post.data?.image || ''
  ).trim();
  const inferredUrlWorkspace = detectWorkspaceFromMediaUrl(mediaUrlCandidate);

  if (inferredUrlWorkspace && inferredUrlWorkspace !== scope.workspaceType) {
    return false;
  }

  const isOwnedByUser = Boolean(
    (pProfileId && pProfileId === currentUserId) ||
      (pUserId && pUserId === currentUserId) ||
      (pAuthorId && pAuthorId === currentUserId)
  );

  if (scope.isBandWorkspace) {
    if (!scope.activeBandId) {
      // No active band ID resolved: only accept posts explicitly in band workspace authored by user
      return isOwnedByUser && postWorkspace === 'band';
    }

    // Reject items explicitly belonging to another band
    if (pBandId && pBandId !== scope.activeBandId) {
      return pTaggedBandId === scope.activeBandId;
    }

    // Directly scoped to this active band
    if (pBandId === scope.activeBandId || pTaggedBandId === scope.activeBandId) {
      return true;
    }

    // Legacy or author-ID match for the active band itself
    if (pProfileId === scope.activeBandId || pAuthorId === scope.activeBandId) {
      return true;
    }

    // Personal/Industry upload explicitly tagged to activeBand by name (owned by user)
    if (isOwnedByUser && scope.activeBandName && pTaggedBand && pTaggedBand === scope.activeBandName.toLowerCase()) {
      return true;
    }

    // Reject personal / creative / promoter / fan uploads when not linked to activeBand.id
    return false;
  }

  // Personal / Industry Pro / Creative / Promoter / Label workspaces:
  const creativeEntityId = String(
    opts.userProfile?.creative_id || opts.userProfile?.registered_creative_id || ''
  ).trim();
  const isOwnedByCreativeEntity = Boolean(
    scope.isCreativeWorkspace &&
      creativeEntityId &&
      (pProfileId === creativeEntityId || pAuthorId === creativeEntityId)
  );
  if (!isOwnedByUser && !isOwnedByCreativeEntity) return false;

  // Exclude band-scoped assets unless authored in that personal workspace (not band workspace)
  if (pBandId || postWorkspace === 'band') {
    return false;
  }

  // Keep creative / promoter / label / personal vaults cleanly separated when workspace_type is present
  if (scope.isCreativeWorkspace) {
    if (postWorkspace && postWorkspace !== 'creative' && postWorkspace !== 'designer') {
      return false;
    }
    return true;
  }

  if (scope.isPromoterWorkspace) {
    if (postWorkspace && postWorkspace !== 'promoter') {
      return false;
    }
    return true;
  }

  if (scope.isLabelWorkspace) {
    if (postWorkspace && postWorkspace !== 'label') {
      return false;
    }
    return true;
  }

  // Personal / Fan / Industry Pro workspace: accept personal/fan/social/industry_pro, exclude creative/promoter/label/band
  if (
    postWorkspace &&
    postWorkspace !== 'fan' &&
    postWorkspace !== 'fan_only' &&
    postWorkspace !== 'personal' &&
    postWorkspace !== 'social' &&
    postWorkspace !== 'user' &&
    postWorkspace !== 'industry_pro' &&
    postWorkspace !== 'industry pro'
  ) {
    return false;
  }

  return true;
};

export const loadSavedPhotoPitFolders = (
  userProfile?: any,
  portalRole?: string,
  activeBand?: any
): string[] => {
  const scope = resolvePhotoPitScope(userProfile, portalRole, activeBand);
  let baseFolders: string[] = [];

  const deletedFolders = readDeletedPhotoPitFolders(scope.scopeKey, scope.userId);

  const readJsonArray = (key: string): string[] => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  if (scope.isBandWorkspace) {
    baseFolders = [
      ...readJsonArray(`nexus_photo_folders_${scope.scopeKey}`),
      ...(!scope.activeBandId
        ? [
            ...readJsonArray(`nexus_photo_folders_band_${scope.userId}`),
            ...readJsonArray(`nexus_band_photo_folders_${scope.userId}`),
          ]
        : []),
      ...(Array.isArray(activeBand?.photo_folders) ? activeBand.photo_folders : []),
    ];
  } else if (scope.isCreativeWorkspace) {
    baseFolders = [
      ...readJsonArray(`nexus_photo_folders_${scope.scopeKey}`),
      ...readJsonArray(`nexus_photo_folders_${scope.userId}_creative`),
      ...readJsonArray(`nexus_photo_folders_creative_${scope.userId}`),
      ...(Array.isArray(userProfile?.creative_metadata?.photo_folders)
        ? userProfile.creative_metadata.photo_folders
        : []),
    ];
  } else if (scope.isPromoterWorkspace) {
    baseFolders = [
      ...readJsonArray(`nexus_photo_folders_${scope.scopeKey}`),
      ...(Array.isArray(userProfile?.promoter_metadata?.photo_folders)
        ? userProfile.promoter_metadata.photo_folders
        : []),
    ];
  } else if (scope.isLabelWorkspace) {
    baseFolders = [
      ...readJsonArray(`nexus_photo_folders_${scope.scopeKey}`),
      ...(Array.isArray(userProfile?.label_metadata?.photo_folders)
        ? userProfile.label_metadata.photo_folders
        : []),
    ];
  } else {
    baseFolders = [
      ...readJsonArray(`nexus_photo_folders_${scope.scopeKey}`),
      ...readJsonArray(`nexus_photo_folders_${scope.userId}`),
      ...(Array.isArray(userProfile?.photo_folders) ? userProfile.photo_folders : []),
    ];
  }

  const filtered = baseFolders
    .map((f) => normalizeFolderName(f))
    .filter((f) => {
      if (!f) return false;
      const lower = f.toLowerCase();
      if (MOCK_FOLDERS_TO_REMOVE.has(lower)) return false;
      if (deletedFolders.includes(lower)) return false;
      return true;
    });

  // Deduplicate folders case-insensitively
  const cleanedFolders: string[] = [];
  filtered.forEach((f) => {
    if (!cleanedFolders.some((existing) => existing.toLowerCase() === f.toLowerCase())) {
      cleanedFolders.push(f);
    }
  });

  const uniqueWithoutAll = cleanedFolders.filter((f) => f.toLowerCase() !== 'all photos');
  return [
    'All Photos',
    'Profile Pics',
    'Cover Images',
    ...uniqueWithoutAll.filter((f) => f.toLowerCase() !== 'profile pics' && f.toLowerCase() !== 'cover images'),
  ];
};

/**
 * Returns existing Photo Pit albums only (excluding 'All Photos' filter category)
 */
export const getExistingPhotoPitAlbums = (
  userProfile?: any,
  portalRole?: string,
  activeBand?: any
): string[] => {
  const folders = loadSavedPhotoPitFolders(userProfile, portalRole, activeBand);
  return folders.filter((f) => f.toLowerCase() !== 'all photos');
};

/**
 * Persist modified Photo Pit folders across scoped localStorage, IndexedDB, and Supabase.
 * Surfaces real DB/RLS sync errors via `onSyncError` instead of silently swallowing them.
 */
export const persistPhotoPitFolders = async (
  updatedList: string[],
  userProfile?: any,
  portalRole?: string,
  setUserProfile?: (prof: any) => void,
  activeBand?: any,
  onSyncError?: (message: string) => void
): Promise<string[]> => {
  const scope = resolvePhotoPitScope(userProfile, portalRole, activeBand);

  const normalized = updatedList
    .map((f) => normalizeFolderName(f))
    .filter((f) => f && !MOCK_FOLDERS_TO_REMOVE.has(f.toLowerCase()));

  // Deduplicate folders case-insensitively
  const unique: string[] = [];
  normalized.forEach((f) => {
    if (!unique.some((existing) => existing.toLowerCase() === f.toLowerCase())) {
      unique.push(f);
    }
  });

  const filteredUnique = unique.filter((f) => f.toLowerCase() !== 'all photos');
  const finalFolders = ['All Photos', ...filteredUnique];

  // Update ALL scoped & legacy localStorage keys read by loadSavedPhotoPitFolders so stale copies never resurrect
  try {
    localStorage.setItem(`nexus_photo_folders_${scope.scopeKey}`, JSON.stringify(finalFolders));
    if (scope.isBandWorkspace) {
      if (!scope.activeBandId) {
        localStorage.setItem(`nexus_photo_folders_band_${scope.userId}`, JSON.stringify(finalFolders));
        localStorage.setItem(`nexus_band_photo_folders_${scope.userId}`, JSON.stringify(finalFolders));
      } else {
        localStorage.setItem(`nexus_band_photo_folders_${scope.activeBandId}`, JSON.stringify(finalFolders));
      }
    } else if (scope.isCreativeWorkspace) {
      localStorage.setItem(`nexus_photo_folders_${scope.userId}_creative`, JSON.stringify(finalFolders));
      localStorage.setItem(`nexus_photo_folders_creative_${scope.userId}`, JSON.stringify(finalFolders));
      const creativeEntityId = String(userProfile?.creative_id || userProfile?.registered_creative_id || '').trim();
      if (creativeEntityId && creativeEntityId !== scope.userId) {
        localStorage.setItem(`nexus_photo_folders_${creativeEntityId}`, JSON.stringify(finalFolders));
        localStorage.setItem(`nexus_photo_folders_creative_${creativeEntityId}`, JSON.stringify(finalFolders));
      }
    } else if (!scope.isPromoterWorkspace && !scope.isLabelWorkspace) {
      localStorage.setItem(`nexus_photo_folders_${scope.userId}`, JSON.stringify(finalFolders));
    }
  } catch (e) {
    console.warn('Failed saving photo folders to localStorage:', e);
    onSyncError?.('Could not save folder list locally (storage quota exceeded).');
  }

  // Update React userProfile + cached nexus_core_user_profile strictly for the active workspace's field
  if (userProfile && setUserProfile) {
    let updatedProf: any = null;
    if (scope.isCreativeWorkspace) {
      updatedProf = {
        ...userProfile,
        creative_metadata: {
          ...(userProfile.creative_metadata || {}),
          photo_folders: finalFolders,
        },
      };
    } else if (scope.isPromoterWorkspace) {
      updatedProf = {
        ...userProfile,
        promoter_metadata: {
          ...(userProfile.promoter_metadata || {}),
          photo_folders: finalFolders,
        },
      };
    } else if (scope.isLabelWorkspace) {
      updatedProf = {
        ...userProfile,
        label_metadata: {
          ...(userProfile.label_metadata || {}),
          photo_folders: finalFolders,
        },
      };
    } else if (!scope.isBandWorkspace) {
      updatedProf = {
        ...userProfile,
        photo_folders: finalFolders,
      };
    }

    if (updatedProf) {
      setUserProfile(updatedProf);
      try {
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProf));
      } catch (_) {}
    }
  }

  // Persist to IndexedDB profileStore strictly for the active role/scope
  try {
    const activeKey = `active_${scope.workspaceType}_${scope.userId}`;
    const v1Key = `nexus_${scope.workspaceType}_profile_v1_${scope.userId}`;
    const applyToStoredProf = (prof: any) => {
      if (!prof || typeof prof !== 'object') return prof;
      if (scope.isCreativeWorkspace) {
        return {
          ...prof,
          creative_metadata: {
            ...(prof.creative_metadata || {}),
            photo_folders: finalFolders,
          },
        };
      }
      if (scope.isPromoterWorkspace) {
        return {
          ...prof,
          promoter_metadata: {
            ...(prof.promoter_metadata || {}),
            photo_folders: finalFolders,
          },
        };
      }
      if (scope.isLabelWorkspace) {
        return {
          ...prof,
          label_metadata: {
            ...(prof.label_metadata || {}),
            photo_folders: finalFolders,
          },
        };
      }
      return {
        ...prof,
        photo_folders: finalFolders,
      };
    };

    const activeProf = await profileStore.getItem<any>(activeKey);
    if (activeProf) {
      await profileStore.setItem(activeKey, applyToStoredProf(activeProf));
    }
    const v1Prof = await profileStore.getItem<any>(v1Key);
    if (v1Prof) {
      await profileStore.setItem(v1Key, applyToStoredProf(v1Prof));
    }
  } catch (_) {}

  // Persist to Supabase entity table strictly matching the active vault (never send nonexistent updated_at on profiles)
  const supabase = getSupabase();
  if (supabase && scope.userId && scope.userId !== 'guest') {
    try {
      if (scope.isBandWorkspace) {
        if (scope.activeBandId) {
          const { error: bandErr } = await supabase
            .from('bands')
            .update({ photo_folders: finalFolders })
            .eq('id', scope.activeBandId);
          if (bandErr) {
            console.warn('[persistPhotoPitFolders] Band folder sync error:', bandErr);
            onSyncError?.(`Failed syncing band folders to cloud: ${bandErr.message}`);
          } else {
            invalidateSupabaseQueryCache('bands:');
          }
        }
      } else if (scope.isCreativeWorkspace) {
        const nextCreativeMeta = {
          ...(userProfile?.creative_metadata || {}),
          photo_folders: finalFolders,
        };
        const { error: metaErr } = await supabase
          .from('profiles')
          .update({ creative_metadata: nextCreativeMeta })
          .eq('id', scope.userId);
        if (metaErr) {
          console.warn('[persistPhotoPitFolders] Creative folder sync error:', metaErr);
          onSyncError?.(`Failed syncing creative folders to cloud: ${metaErr.message}`);
        } else {
          invalidateSupabaseQueryCache('profile:detail:');
          invalidateSupabaseQueryCache('creatives:');
        }
      } else if (scope.isPromoterWorkspace) {
        const nextPromoterMeta = {
          ...(userProfile?.promoter_metadata || {}),
          photo_folders: finalFolders,
        };
        const { error: metaErr } = await supabase
          .from('profiles')
          .update({ promoter_metadata: nextPromoterMeta })
          .eq('id', scope.userId);
        if (metaErr) {
          console.warn('[persistPhotoPitFolders] Promoter folder sync error:', metaErr);
          onSyncError?.(`Failed syncing promoter folders to cloud: ${metaErr.message}`);
        } else {
          invalidateSupabaseQueryCache('profile:detail:');
        }
      } else if (scope.isLabelWorkspace) {
        const nextLabelMeta = {
          ...(userProfile?.label_metadata || {}),
          photo_folders: finalFolders,
        };
        const { error: metaErr } = await supabase
          .from('profiles')
          .update({ label_metadata: nextLabelMeta })
          .eq('id', scope.userId);
        if (metaErr) {
          console.warn('[persistPhotoPitFolders] Label folder sync error:', metaErr);
          onSyncError?.(`Failed syncing label folders to cloud: ${metaErr.message}`);
        } else {
          invalidateSupabaseQueryCache('profile:detail:');
        }
      } else {
        // Personal / Industry Pro workspace: profiles table has `photo_folders` (no `updated_at` column)
        const { error: profErr } = await supabase
          .from('profiles')
          .update({ photo_folders: finalFolders })
          .eq('id', scope.userId);
        if (profErr) {
          console.warn('[persistPhotoPitFolders] Profile folder sync error:', profErr);
          onSyncError?.(`Failed syncing Photo Pit folders to cloud: ${profErr.message}`);
        } else {
          invalidateSupabaseQueryCache('profile:detail:');
        }
      }
      invalidateSupabaseQueryCache('photopit:');
    } catch (e: any) {
      console.warn('Could not sync photo_folders to Supabase:', e);
      onSyncError?.(`Folder sync failed: ${e?.message || 'network unavailable'}`);
    }
  }

  return finalFolders;
};

export interface CopyToCreativeSourcePhoto {
  url: string;
  content?: string;
  folder?: string;
  timestamp?: string;
}

export interface CopyToCreativePortfolioResult {
  ok: boolean;
  insertedCount: number;
  alreadyExistingCount: number;
  skippedCapacityCount: number;
  totalGalleryCount: number;
  galleryItems: any[];
  duplicatedPosts: any[];
  creativeId: string;
  errorMessage?: string;
}

const MAX_CREATIVE_GALLERY_SLIDES = 24;

const deriveSlideTitleFromPhoto = (
  content: string | undefined,
  url: string,
  fallbackFolder: string,
  index: number
): { title: string; fileFrame: string } => {
  const cleanCaption = String(content || '').replace(/\s+/g, ' ').trim();
  const basePath = String(url || '').split('?')[0];
  const rawFile = decodeURIComponent(basePath.split('/').pop() || '');
  const cleanFile = rawFile
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/^(gallery-post|photo-pit|creative|band|img)[-_]?\d+[-_]?/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  const fileFrame = rawFile || `photo_pit_${index}`;
  if (cleanCaption && cleanCaption.length >= 2) {
    return {
      title: cleanCaption.length > 72 ? `${cleanCaption.slice(0, 69)}...` : cleanCaption,
      fileFrame,
    };
  }
  if (cleanFile && cleanFile.length >= 2 && !/^\d+$/.test(cleanFile)) {
    return { title: cleanFile.slice(0, 72), fileFrame };
  }
  return { title: `${fallbackFolder || 'Portfolio Piece'} #${index}`, fileFrame };
};

const extractYearFromIso = (ts?: string): string => {
  if (ts) {
    const match = String(ts).match(/\b(20\d{2}|19\d{2})\b/);
    if (match) return match[1];
  }
  return String(new Date().getFullYear());
};

/**
 * Copies Photo Pit photos into the user's Creative Workspace Portfolio (`creatives.gallery_items`
 * + `profiles.creative_metadata.gallery_items`) AND Creative Photo Pit (`nexus_posts`),
 * confirming actual persistence before reporting success and invalidating all caches.
 */
export const copyPhotoPitItemsToCreativePortfolio = async (params: {
  sourcePhotos: CopyToCreativeSourcePhoto[];
  sourceFolder: string;
  targetFolder: string;
  userProfile: any;
  currentUserId: string;
  creativeName: string;
  creativeAvatar?: string;
  duplicateBroadcastFeed?: boolean;
}): Promise<CopyToCreativePortfolioResult> => {
  const {
    sourcePhotos,
    sourceFolder,
    userProfile,
    currentUserId,
    creativeName,
    creativeAvatar = '',
    duplicateBroadcastFeed = false,
  } = params;
  const targetFolder = normalizeFolderName(params.targetFolder) || normalizeFolderName(sourceFolder) || 'Portfolio';
  const targetCreativeId = String(
    userProfile?.creative_id || userProfile?.registered_creative_id || currentUserId || ''
  ).trim();

  if (!currentUserId || currentUserId === 'guest' || !targetCreativeId) {
    return {
      ok: false,
      insertedCount: 0,
      alreadyExistingCount: 0,
      skippedCapacityCount: 0,
      totalGalleryCount: 0,
      galleryItems: [],
      duplicatedPosts: [],
      creativeId: targetCreativeId,
      errorMessage: 'Sign in with a valid account before copying photos to your Creative Portfolio.',
    };
  }

  const validPhotos = (sourcePhotos || []).filter((p) => Boolean(p?.url && String(p.url).trim()));
  if (validPhotos.length === 0) {
    return {
      ok: false,
      insertedCount: 0,
      alreadyExistingCount: 0,
      skippedCapacityCount: 0,
      totalGalleryCount: 0,
      galleryItems: [],
      duplicatedPosts: [],
      creativeId: targetCreativeId,
      errorMessage: `No photos found in "${sourceFolder}" to copy.`,
    };
  }

  const supabase = getSupabase();

  // 1. Hydrate authoritative existing Creative Portfolio slides from Supabase + local cache
  let existingGallery: any[] = [];
  let existingCreativeMeta: Record<string, any> =
    userProfile?.creative_metadata && typeof userProfile.creative_metadata === 'object'
      ? { ...userProfile.creative_metadata }
      : {};
  let resolvedCreativeRowId = targetCreativeId;

  const mergeGallerySlides = (lists: any[][]): any[] => {
    const seen = new Set<string>();
    const out: any[] = [];
    lists.forEach((list) => {
      if (!Array.isArray(list)) return;
      list.forEach((slide) => {
        const url = slide?.imageUrl || slide?.url || slide?.image;
        const norm = normalizeImageUrl(String(url || ''));
        if (!norm || seen.has(norm)) return;
        seen.add(norm);
        out.push(slide);
      });
    });
    return out;
  };

  let localGallery: any[] = [];
  try {
    const rawLocal = readScopedStorageItem('nexus_core_creative_gallery', currentUserId);
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (Array.isArray(parsed)) localGallery = parsed;
    }
  } catch (_) {}

  let dbCreativeGallery: any[] = [];
  let dbMetaGallery: any[] = [];

  if (supabase) {
    try {
      const [{ data: creativeRows }, { data: profileRow }] = await Promise.all([
        supabase
          .from('creatives')
          .select('id, gallery_items')
          .or(`id.eq.${targetCreativeId},creator_id.eq.${currentUserId},user_id.eq.${currentUserId}`)
          .limit(3),
        supabase
          .from('profiles')
          .select('creative_id, creative_metadata')
          .eq('id', currentUserId)
          .maybeSingle(),
      ]);

      if (Array.isArray(creativeRows) && creativeRows.length > 0) {
        const exactRow =
          creativeRows.find((r: any) => String(r?.id) === targetCreativeId) || creativeRows[0];
        if (exactRow?.id) resolvedCreativeRowId = String(exactRow.id);
        if (Array.isArray(exactRow?.gallery_items)) {
          dbCreativeGallery = exactRow.gallery_items;
        }
      }

      if (profileRow && typeof profileRow === 'object') {
        const profMeta = (profileRow as any).creative_metadata;
        if (profMeta && typeof profMeta === 'object') {
          existingCreativeMeta = { ...existingCreativeMeta, ...profMeta };
          if (Array.isArray(profMeta.gallery_items)) {
            dbMetaGallery = profMeta.gallery_items;
          }
        }
      }
    } catch (err) {
      console.warn('[copyPhotoPitItemsToCreativePortfolio] Could not pre-fetch existing Creative portfolio:', err);
    }
  }

  existingGallery = mergeGallerySlides([
    dbCreativeGallery,
    dbMetaGallery,
    Array.isArray(userProfile?.creative_metadata?.gallery_items)
      ? userProfile.creative_metadata.gallery_items
      : [],
    localGallery,
  ]);

  // 2. Deduplicate incoming photos against existing portfolio slides
  const existingUrlSet = new Set<string>(
    existingGallery
      .map((item) => normalizeImageUrl(String(item?.imageUrl || item?.url || '')))
      .filter(Boolean)
  );

  const newSlides: any[] = [];
  let alreadyExistingCount = 0;
  let skippedCapacityCount = 0;

  validPhotos.forEach((item, idx) => {
    const norm = normalizeImageUrl(item.url);
    if (!norm || existingUrlSet.has(norm)) {
      alreadyExistingCount += 1;
      return;
    }
    if (existingGallery.length + newSlides.length >= MAX_CREATIVE_GALLERY_SLIDES) {
      skippedCapacityCount += 1;
      return;
    }
    existingUrlSet.add(norm);
    const { title, fileFrame } = deriveSlideTitleFromPhoto(item.content, item.url, targetFolder, idx + 1);
    const slideId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `pit-slide-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`;
    newSlides.push({
      id: slideId,
      title,
      subtitle: '',
      imageUrl: item.url,
      mediaType: 'image',
      year: extractYearFromIso(item.timestamp),
      genre: '',
      microGenre: '',
      fileFrame,
      sourceFolder: targetFolder,
      importedFromPhotoPit: true,
    });
  });

  const nextGallery = [...existingGallery, ...newSlides];

  // If everything was already in Portfolio, sync caches/events without faking new inserts
  if (newSlides.length === 0) {
    if (alreadyExistingCount > 0) {
      try {
        writeScopedStorageItem('nexus_core_creative_gallery', currentUserId, JSON.stringify(existingGallery));
      } catch (_) {}
      invalidateCreativeProfileCache(currentUserId, resolvedCreativeRowId);
      invalidateSupabaseQueryCache('creatives:');
      invalidateSupabaseQueryCache('profile:detail:');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(CREATIVE_PORTFOLIO_UPDATED_EVENT, {
            detail: { userId: currentUserId, creativeId: resolvedCreativeRowId, galleryItems: existingGallery },
          })
        );
      }
      return {
        ok: true,
        insertedCount: 0,
        alreadyExistingCount,
        skippedCapacityCount,
        totalGalleryCount: existingGallery.length,
        galleryItems: existingGallery,
        duplicatedPosts: [],
        creativeId: resolvedCreativeRowId,
      };
    }
    return {
      ok: false,
      insertedCount: 0,
      alreadyExistingCount: 0,
      skippedCapacityCount,
      totalGalleryCount: existingGallery.length,
      galleryItems: existingGallery,
      duplicatedPosts: [],
      creativeId: resolvedCreativeRowId,
      errorMessage:
        skippedCapacityCount > 0
          ? `Portfolio gallery is at the ${MAX_CREATIVE_GALLERY_SLIDES}-slide limit. Remove a slide before copying more.`
          : 'No new photos could be copied to your Creative Portfolio.',
    };
  }

  // 3. Persist merged gallery_items to Supabase (`creatives` AND `profiles.creative_metadata`)
  // and duplicate matching posts to Creative Photo Pit (`nexus_posts`)
  const existingCreativeFolders: string[] = Array.isArray(existingCreativeMeta.photo_folders)
    ? [...existingCreativeMeta.photo_folders]
    : ['All Photos', 'Profile Pics', 'Cover Images'];
  if (!existingCreativeFolders.some((f) => arePhotoPitFoldersEqual(f, targetFolder))) {
    existingCreativeFolders.push(targetFolder);
  }

  const nextCreativeMetadata = {
    ...existingCreativeMeta,
    gallery_items: nextGallery,
    photo_folders: existingCreativeFolders,
  };

  let creativesPersisted = false;
  let profilesPersisted = false;
  let lastDbError = '';

  if (supabase) {
    // 3a. Persist to `creatives` table (queried first by CreativeDashboardViewV2 & ProfileCard)
    try {
      const creativePayload = formatCreativePayload(
        {
          id: resolvedCreativeRowId,
          creator_id: currentUserId,
          user_id: currentUserId,
          business_name: creativeName || existingCreativeMeta.business_name || userProfile?.name || 'Creative Studio',
          creative_name: creativeName || userProfile?.name || 'Creative Studio',
          gallery_items: nextGallery,
        },
        resolvedCreativeRowId,
        currentUserId
      );

      const creativeRes = await executeWithSchemaResilience(
        async (payload) =>
          supabase
            .from('creatives')
            .upsert(payload, { onConflict: 'id' })
            .select('id, gallery_items'),
        creativePayload
      );
      if (creativeRes?.error) {
        lastDbError = creativeRes.error.message || String(creativeRes.error);
      } else if (Array.isArray(creativeRes?.data)) {
        if (creativeRes.data.length > 0) {
          creativesPersisted = true;
        }
      } else if (creativeRes?.data) {
        creativesPersisted = true;
      }
    } catch (err: any) {
      lastDbError = err?.message || String(err);
    }

    // 3b. Persist to `profiles.creative_metadata` (queried as fallback & cross-tab hydration)
    try {
      const { data: profData, error: profErr } = await supabase
        .from('profiles')
        .update({ creative_metadata: nextCreativeMetadata })
        .eq('id', currentUserId)
        .select('id');
      if (profErr) {
        if (!lastDbError) lastDbError = profErr.message || String(profErr);
      } else if (!Array.isArray(profData) || profData.length > 0) {
        profilesPersisted = true;
      }
    } catch (err: any) {
      if (!lastDbError) lastDbError = err?.message || String(err);
    }

    // If Supabase is active and NEITHER persistence target succeeded, abort & do NOT fire success toast
    if (!creativesPersisted && !profilesPersisted) {
      return {
        ok: false,
        insertedCount: 0,
        alreadyExistingCount,
        skippedCapacityCount,
        totalGalleryCount: existingGallery.length,
        galleryItems: existingGallery,
        duplicatedPosts: [],
        creativeId: resolvedCreativeRowId,
        errorMessage: lastDbError
          ? `Could not save to Creative Portfolio: ${lastDbError}`
          : 'Could not confirm Creative Portfolio update in database.',
      };
    }
  }

  // 4. Also create Creative Photo Pit mirror rows in `nexus_posts` (non-blocking for Portfolio visibility)
  const duplicatedPosts: any[] = [];
  for (let i = 0; i < newSlides.length; i++) {
    const slide = newSlides[i];
    const newUuid =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'c' + Date.now().toString(16) + '-4000-8000-8000-' + Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0');

    const postData = {
      id: newUuid,
      profile_id: resolvedCreativeRowId,
      user_id: currentUserId,
      workspace_type: 'creative',
      workspaceType: 'creative',
      author: {
        id: resolvedCreativeRowId,
        name: creativeName || 'Creative Studio',
        avatar: creativeAvatar,
        role: 'Creative Pro',
        isYou: true,
      },
      content: slide.title || `Showcase work from "${sourceFolder}"`,
      timestamp: new Date().toISOString(),
      image: slide.imageUrl,
      media_url: slide.imageUrl,
      images: [slide.imageUrl],
      gallery_folder: targetFolder,
      is_gallery_only: !duplicateBroadcastFeed,
      post_to_feed: duplicateBroadcastFeed,
      hidden_from_feed: !duplicateBroadcastFeed,
      gallery_only: !duplicateBroadcastFeed,
      reactions: [{ type: 'flame', count: 0, active: false }],
    };
    duplicatedPosts.push(postData);

    if (supabase) {
      try {
        await supabase.from('nexus_posts').upsert(
          [
            {
              id: newUuid,
              profile_id: resolvedCreativeRowId,
              workspace_type: 'creative',
              content: postData.content,
              media_url: slide.imageUrl,
              data: postData,
              created_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'id' }
        );
      } catch (e) {
        console.warn('[copyPhotoPitItemsToCreativePortfolio] Non-fatal nexus_posts mirror warning:', e);
      }
    }
  }

  // 5. Sync scoped storage, userProfile cache, invalidate caches, and dispatch live refetch event
  try {
    writeScopedStorageItem('nexus_core_creative_gallery', currentUserId, JSON.stringify(nextGallery));
    localStorage.setItem(`nexus_photo_folders_creative_${resolvedCreativeRowId}`, JSON.stringify(existingCreativeFolders));
    localStorage.setItem(`nexus_photo_folders_creative_${currentUserId}`, JSON.stringify(existingCreativeFolders));

    const cachedProfRaw = localStorage.getItem('nexus_core_user_profile');
    if (cachedProfRaw) {
      const parsedProf = JSON.parse(cachedProfRaw);
      if (parsedProf && typeof parsedProf === 'object') {
        parsedProf.creative_metadata = {
          ...(parsedProf.creative_metadata || {}),
          ...nextCreativeMetadata,
        };
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(parsedProf));
      }
    }
  } catch (_) {}

  invalidateCreativeProfileCache(currentUserId, resolvedCreativeRowId);
  invalidateSupabaseQueryCache('creatives:');
  invalidateSupabaseQueryCache('profile:detail:');
  invalidateSupabaseQueryCache('photopit:');

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CREATIVE_PORTFOLIO_UPDATED_EVENT, {
        detail: {
          userId: currentUserId,
          creativeId: resolvedCreativeRowId,
          galleryItems: nextGallery,
        },
      })
    );
  }

  return {
    ok: true,
    insertedCount: newSlides.length,
    alreadyExistingCount,
    skippedCapacityCount,
    totalGalleryCount: nextGallery.length,
    galleryItems: nextGallery,
    duplicatedPosts,
    creativeId: resolvedCreativeRowId,
  };
};
