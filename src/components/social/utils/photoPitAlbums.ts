import { getSupabase } from '../../../supabase';
import { profileStore } from '../../../utils/indexedDB';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';

export const normalizeFolderName = (f?: string): string => {
  if (!f) return '';
  const trimmed = f.trim();
  if (trimmed.toLowerCase() === 'profile photos') return 'Profile Pics';
  if (trimmed.toLowerCase() === 'cover photos') return 'Cover Images';
  return trimmed;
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
      }
    } else if (scope.isCreativeWorkspace) {
      localStorage.setItem(`nexus_photo_folders_${scope.userId}_creative`, JSON.stringify(finalFolders));
      localStorage.setItem(`nexus_photo_folders_creative_${scope.userId}`, JSON.stringify(finalFolders));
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
