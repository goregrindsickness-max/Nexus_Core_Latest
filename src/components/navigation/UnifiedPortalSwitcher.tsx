import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Sparkles, ArrowRight } from 'lucide-react';
import { hasRegisteredWorkspace, normalizeRegisteredWorkspaces } from '../../types';
import { getSupabase } from '../../lib/supabaseClient';
import { ensureValidSupabaseAuthSession } from '../../supabase';
import { profileStore } from '../../utils/indexedDB';
import {
  cacheProfileImage,
  cacheProfileMetadata,
  getCachedProfileImage,
} from '../../services/profileImageCacheService';
import { saveWorkspacePreference } from '../../utils/workspacePreference';
import { getUserManagedEntities } from '../../services/networkEntitiesService';
import { filterOwnedManagedBands, isOwnedManagedBand } from '../../services/bandService';
import { loadProfileIndexedDBCache } from '../social/utils/feedCacheUtils';
import { MIGUEL_DEFAULT_AVATAR } from '../../utils/bandProfileUtils';
import { isMiguelNameOrProfile } from '../social/utils/profileUtils';
import {
  SwipableWorkspaceEntityCard,
  buildWorkspaceEntityItems,
  resolvePersonalPortalAvatar,
  isExplicitPersonalAvatarUrl,
  isExplicitWorkspaceAssetUrl,
  isValidAvatarImageUrl,
  WORKSPACE_STYLE_META,
  WorkspaceEntityItem,
} from '../social/navigation/SwipableWorkspaceEntityCard';

export interface UnifiedPortalSwitcherProps {
  userProfile: any;
  setUserProfile?: (profile: any) => void;
  portalRole?: string;
  setPortalRole?: (role: any) => void;
  switchRole?: (role: any) => void;
  setActiveTab?: (tab: any) => void;
  setDashboardV2ActiveNav?: (nav: any) => void;
  activeBand?: any;
  activeBandId?: string | null;
  setActiveBandId?: (id: string) => void;
  bands?: any[];
  managedEntities?: any[];
  personalAvatarUrl?: string | null;
  profileFullLegalName?: string | null;
  onClose: () => void;
  onTriggerNotification?: (msg: string) => void;
  onUpgradeToPro?: () => void;
  showSectionLabel?: boolean;
  className?: string;
  bandFooterSlot?: React.ReactNode;
}

type RegisterableWorkspaceKey = 'band' | 'promoter' | 'creative' | 'label';

const LOCKED_WORKSPACE_COPY: Record<
  RegisterableWorkspaceKey,
  { title: string; registerKey: string }
> = {
  band: { title: 'Band / Artist Workspace', registerKey: 'BAND' },
  promoter: { title: 'Venue Promoter Gateway', registerKey: 'PROMOTER' },
  creative: { title: 'Creative Hub & Crew', registerKey: 'CREATIVE' },
  label: { title: 'Record Label Console', registerKey: 'LABEL' },
};

function readFallbackBands(userProfile: any): any[] {
  if (typeof window === 'undefined') return [];
  const candidateKeys = ['nexus_core_bands', 'nexus_bands', 'nexus_user_bands'];
  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // ignore malformed cache
    }
  }
  if (Array.isArray(userProfile?.bands) && userProfile.bands.length > 0) {
    return userProfile.bands;
  }
  return [];
}

// Guard against repeated Storage .list() calls for the same user across re-mounts/state updates
const recoveredPersonalAvatarAttemptedUids = new Set<string>();

export const UnifiedPortalSwitcher: React.FC<UnifiedPortalSwitcherProps> = ({
  userProfile,
  setUserProfile,
  portalRole: explicitPortalRole,
  setPortalRole,
  switchRole,
  setActiveTab,
  setDashboardV2ActiveNav,
  activeBand,
  activeBandId,
  setActiveBandId,
  bands: explicitBands,
  managedEntities: explicitManagedEntities,
  personalAvatarUrl,
  profileFullLegalName,
  onClose,
  onTriggerNotification,
  onUpgradeToPro,
  showSectionLabel = true,
  className = '',
  bandFooterSlot,
}) => {
  const rawRole = String(
    explicitPortalRole || userProfile?.active_workspace || userProfile?.account_type || 'industry_pro'
  )
    .toLowerCase()
    .trim();

  const resolvedPortalRole =
    rawRole === 'fan' || rawRole === 'fan_only'
      ? 'fan_only'
      : rawRole === 'industry pro'
      ? 'industry_pro'
      : rawRole;

  const isAdminAccount =
    userProfile?.email === 'admin@nexus.com' || userProfile?.account_type === 'admin';

  const isIndustryProAccount =
    isAdminAccount ||
    userProfile?.account_type === 'industry_pro' ||
    userProfile?.account_type === 'industry pro' ||
    ['band', 'promoter', 'creative', 'label', 'industry_pro'].includes(resolvedPortalRole) ||
    ['band', 'promoter', 'creative', 'label'].includes(String(userProfile?.account_type || '')) ||
    (['band', 'promoter', 'creative', 'label'] as const).some((w) =>
      hasRegisteredWorkspace(userProfile, w)
    );

  const isFanAccountMode =
    resolvedPortalRole === 'fan_only' ||
    (!isIndustryProAccount &&
      (userProfile?.account_type === 'fan' || userProfile?.account_type === 'fan_only'));

  const resolvedBands = useMemo(() => {
    const raw =
      Array.isArray(explicitBands) && explicitBands.length > 0
        ? explicitBands
        : readFallbackBands(userProfile);
    return filterOwnedManagedBands(raw, userProfile, userProfile?.id);
  }, [explicitBands, userProfile]);

  const safeActiveBand = useMemo(() => {
    if (activeBand && isOwnedManagedBand(activeBand, userProfile, userProfile?.id)) {
      return activeBand;
    }
    return resolvedBands[0] || null;
  }, [activeBand, resolvedBands, userProfile]);

  const resolvedManagedEntities = useMemo(() => {
    if (Array.isArray(explicitManagedEntities) && explicitManagedEntities.length > 0) {
      return explicitManagedEntities;
    }
    try {
      return getUserManagedEntities(userProfile?.id) || [];
    } catch {
      return [];
    }
  }, [explicitManagedEntities, userProfile]);

  const [recoveredPersonalAvatarUrl, setRecoveredPersonalAvatarUrl] = useState<string | null>(null);

  const syncPersonalAvatar = useMemo(
    () => resolvePersonalPortalAvatar(userProfile, personalAvatarUrl, activeBand, resolvedBands),
    [userProfile, personalAvatarUrl, activeBand, resolvedBands]
  );

  // Listen for live personal avatar updates across the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAvatarUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      const roleLower = String(detail.authorRole || detail.role || '').toLowerCase();
      if (['band', 'promoter', 'creative', 'label'].includes(roleLower)) return;
      const candidate = detail.avatarUrl || detail.avatar_url || detail.avatar;
      const verified = resolvePersonalPortalAvatar(userProfile, candidate, activeBand, resolvedBands);
      if (verified) {
        setRecoveredPersonalAvatarUrl(verified);
      }
    };
    window.addEventListener('nexus_avatar_updated', handleAvatarUpdated);
    return () => {
      window.removeEventListener('nexus_avatar_updated', handleAvatarUpdated);
    };
  }, [userProfile, activeBand, resolvedBands]);

  const userProfileRef = useRef(userProfile);
  const activeBandRef = useRef(activeBand);
  const resolvedBandsRef = useRef(resolvedBands);
  userProfileRef.current = userProfile;
  activeBandRef.current = activeBand;
  resolvedBandsRef.current = resolvedBands;

  const userProfileId = String(userProfile?.id || '').trim();
  const currentActiveBandId = String(activeBand?.id || activeBandId || '').trim();

  // Asynchronously recover personal avatar from IndexedDB / Supabase DB / Storage / Posts
  // on fresh devices or APKs where localStorage is clean or profiles.avatar_url was overwritten.
  useEffect(() => {
    const latestProfile = userProfileRef.current;
    const latestActiveBand = activeBandRef.current;
    const latestResolvedBands = resolvedBandsRef.current;

    const needsCloudRecovery = !syncPersonalAvatar || syncPersonalAvatar === MIGUEL_DEFAULT_AVATAR;
    if (!needsCloudRecovery) {
      setRecoveredPersonalAvatarUrl(null);
      return;
    }
    const uid = userProfileId;
    if (!uid || uid === 'guest') {
      if (!syncPersonalAvatar && isMiguelNameOrProfile(latestProfile)) {
        setRecoveredPersonalAvatarUrl(MIGUEL_DEFAULT_AVATAR);
      }
      return;
    }
    if (recoveredPersonalAvatarAttemptedUids.has(uid)) {
      return;
    }
    recoveredPersonalAvatarAttemptedUids.add(uid);

    let cancelled = false;
    const persistRecoveredLocal = (verifiedUrl: string) => {
      if (verifiedUrl === MIGUEL_DEFAULT_AVATAR) return;
      try {
        cacheProfileImage(`profile_avatar_${uid}`, verifiedUrl).catch(() => {});
        if (typeof window !== 'undefined') {
          const rawCore = localStorage.getItem('nexus_core_user_profile');
          const core = rawCore ? JSON.parse(rawCore) : null;
          if (!core || !core.id || String(core.id).toLowerCase() === uid.toLowerCase()) {
            const existingLocal = localStorage.getItem('nexus_user_avatar');
            if (!existingLocal || isExplicitWorkspaceAssetUrl(existingLocal)) {
              localStorage.setItem('nexus_user_avatar', verifiedUrl);
              localStorage.setItem('nexus_avatar', verifiedUrl);
            }
          }
          window.dispatchEvent(
            new CustomEvent('nexus_avatar_updated', {
              detail: { id: uid, avatarUrl: verifiedUrl, role: 'industry_pro' },
            })
          );
        }
      } catch {
        // ignore storage write errors
      }
    };

    const recoverPersonalAvatar = async () => {
      const tryCandidate = (cand?: string | null, persist = true): boolean => {
        if (!cand || cancelled) return false;
        const verified = resolvePersonalPortalAvatar(latestProfile, cand, latestActiveBand, latestResolvedBands);
        if (verified && verified !== MIGUEL_DEFAULT_AVATAR) {
          setRecoveredPersonalAvatarUrl(verified);
          if (persist) persistRecoveredLocal(verified);
          return true;
        }
        return false;
      };

      // 1. Check IndexedDB per-role personal caches
      try {
        const [indCache, fanCache] = await Promise.all([
          loadProfileIndexedDBCache('industry_pro', uid).catch(() => null),
          loadProfileIndexedDBCache('fan_only', uid).catch(() => null),
        ]);
        if (tryCandidate(indCache?.profileAvatarUrl)) return;
        if (tryCandidate(fanCache?.profileAvatarUrl)) return;
      } catch {
        // ignore IDB errors
      }

      // 2. Check IndexedDB cached personal profile image by user ID
      try {
        const cachedImg = await getCachedProfileImage(`profile_avatar_${uid}`).catch(() => null);
        if (tryCandidate(cachedImg)) return;
      } catch {
        // ignore cache errors
      }

      // 3. Check authoritative Supabase profiles.avatar_url & auth user_metadata
      const supabase = getSupabase?.();
      let authUserId = '';
      if (supabase && !cancelled) {
        try {
          const { data } = await supabase
            .from('profiles')
            .select('avatar_url')
            .eq('id', uid)
            .maybeSingle();
          if (tryCandidate(data?.avatar_url)) return;
        } catch {
          // ignore network errors
        }
        try {
          const { data: authData } = await supabase.auth.getUser();
          authUserId = String(authData?.user?.id || '').trim();
          const meta = authData?.user?.user_metadata;
          if (tryCandidate(meta?.avatar_url || meta?.picture)) return;
        } catch {
          // ignore auth metadata errors
        }

        // 4. Scan Supabase Storage `avatars` bucket for the user's uploaded profile-avatar file
        if (supabase.storage?.from) {
          try {
            const folderCandidates = Array.from(new Set([uid, authUserId].filter(Boolean)));
            const collectedFiles: Array<{ path: string; name: string; ts: number; explicitPersonal: boolean }> = [];
            const isImgFile = (name: string) => /\.(webp|png|jpe?g|gif)$/i.test(name);
            const extractTs = (file: any): number => {
              const nameMatch = String(file?.name || '').match(/_(\d{10,15})\./);
              if (nameMatch) return Number(nameMatch[1]) || 0;
              const dt = file?.updated_at || file?.created_at;
              return dt ? new Date(dt).getTime() || 0 : 0;
            };

            for (const folder of folderCandidates) {
              const { data: files } = await supabase.storage
                .from('avatars')
                .list(folder, { limit: 50, sortBy: { column: 'created_at', order: 'desc' } });
              if (Array.isArray(files)) {
                for (const f of files) {
                  if (!f?.name || !isImgFile(f.name) || isExplicitWorkspaceAssetUrl(f.name)) continue;
                  collectedFiles.push({
                    path: `${folder}/${f.name}`,
                    name: f.name,
                    ts: extractTs(f),
                    explicitPersonal: isExplicitPersonalAvatarUrl(f.name),
                  });
                }
              }
            }

            if (collectedFiles.length === 0) {
              const { data: rootFiles } = await supabase.storage
                .from('avatars')
                .list('', { limit: 50, search: uid });
              if (Array.isArray(rootFiles)) {
                for (const f of rootFiles) {
                  if (!f?.name || !isImgFile(f.name) || isExplicitWorkspaceAssetUrl(f.name)) continue;
                  collectedFiles.push({
                    path: f.name,
                    name: f.name,
                    ts: extractTs(f),
                    explicitPersonal: isExplicitPersonalAvatarUrl(f.name),
                  });
                }
              }
            }

            collectedFiles.sort((a, b) => {
              if (a.explicitPersonal !== b.explicitPersonal) return a.explicitPersonal ? -1 : 1;
              return b.ts - a.ts;
            });

            for (const file of collectedFiles) {
              const { data: pub } = supabase.storage.from('avatars').getPublicUrl(file.path);
              const publicUrl = pub?.publicUrl;
              if (isValidAvatarImageUrl(publicUrl) && tryCandidate(publicUrl)) {
                return;
              }
            }
          } catch {
            // ignore storage listing errors
          }
        }

        // 5. Recover from archived personal profile photos or personal posts in nexus_posts
        try {
          const { data: posts } = await supabase
            .from('nexus_posts')
            .select('content, media_url, workspace_type, data, created_at')
            .eq('profile_id', uid)
            .order('created_at', { ascending: false })
            .limit(25);
          if (Array.isArray(posts)) {
            for (const p of posts) {
              if (String(p?.content || '').toLowerCase().trim() === 'archived profile photo') {
                if (tryCandidate(p?.media_url)) return;
              }
            }
            for (const p of posts) {
              const ws = String(p?.workspace_type || p?.data?.workspace_type || p?.data?.workspaceType || '')
                .toLowerCase()
                .trim();
              if (!ws || ws === 'fan' || ws === 'fan_only' || ws === 'industry_pro') {
                const authorAv = p?.data?.author?.avatar || p?.data?.authorAvatar;
                if (tryCandidate(authorAv)) return;
              }
            }
          }
        } catch {
          // ignore posts lookup errors
        }
      }

      // 6. Clean owner fallback when no custom personal photo exists on this device or cloud
      if (!cancelled && !syncPersonalAvatar && isMiguelNameOrProfile(latestProfile)) {
        setRecoveredPersonalAvatarUrl(MIGUEL_DEFAULT_AVATAR);
      }
    };

    recoverPersonalAvatar();
    return () => {
      cancelled = true;
    };
  }, [syncPersonalAvatar, userProfileId, currentActiveBandId]);

  const effectivePersonalAvatarUrl =
    recoveredPersonalAvatarUrl ||
    personalAvatarUrl ||
    (!syncPersonalAvatar && isMiguelNameOrProfile(userProfile) ? MIGUEL_DEFAULT_AVATAR : null);

  const entityBuildOptions = useMemo(
    () => ({
      userProfile,
      activeBand: safeActiveBand,
      bands: resolvedBands,
      managedEntities: resolvedManagedEntities,
      personalAvatarUrl: effectivePersonalAvatarUrl,
      profileFullLegalName,
    }),
    [
      userProfile,
      safeActiveBand,
      resolvedBands,
      resolvedManagedEntities,
      effectivePersonalAvatarUrl,
      profileFullLegalName,
    ]
  );

  const personalIndustryEntities = useMemo(
    () => buildWorkspaceEntityItems('industry_pro', entityBuildOptions),
    [entityBuildOptions]
  );

  const personalFanEntities = useMemo(
    () => buildWorkspaceEntityItems('fan_only', entityBuildOptions),
    [entityBuildOptions]
  );

  const persistProfileSwitch = async (
    updatedProfile: any,
    dbWorkspace: string,
    dbAccountType: string,
    navTarget: 'social' | 'home-v2' | 'promoter' | 'creative' | 'label'
  ) => {
    saveWorkspacePreference(dbWorkspace, navTarget, updatedProfile?.id);
    if (setUserProfile) setUserProfile(updatedProfile);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProfile));
        profileStore.setItem('nexus_core_user_profile', updatedProfile).catch(() => {});
        if (updatedProfile?.id) {
          cacheProfileMetadata(updatedProfile.id, updatedProfile).catch(() => {});
        }
        window.dispatchEvent(
          new CustomEvent('nexus_core_user_profile_updated', { detail: updatedProfile })
        );
        if (navTarget !== 'social') {
          window.dispatchEvent(new CustomEvent('nexus_navigate', { detail: navTarget }));
        } else {
          window.dispatchEvent(new CustomEvent('nexus_navigate_feed_tab', { detail: 'feed' }));
        }
        window.dispatchEvent(new CustomEvent('nexus_navigate_tab', { detail: navTarget }));
      } catch {
        // ignore storage errors
      }
    }

    if (setActiveTab) {
      setActiveTab(navTarget);
    }
    if (navTarget === 'home-v2' && setDashboardV2ActiveNav) {
      setDashboardV2ActiveNav('EVENTS');
    }

    const supabase = getSupabase?.();
    if (supabase && userProfile?.id) {
      try {
        await ensureValidSupabaseAuthSession(supabase).catch(() => {});
        await supabase
          .from('profiles')
          .update({ active_workspace: dbWorkspace, account_type: dbAccountType })
          .eq('id', userProfile.id);
      } catch {
        // non-blocking remote sync
      }
    }
  };

  const handleUpgradeFromFan = async () => {
    if (setPortalRole) setPortalRole('industry_pro');
    if (switchRole) switchRole('industry_pro');
    const updatedProfile = {
      ...userProfile,
      active_workspace: 'industry_pro',
      account_type: 'industry_pro',
      role: 'Industry Pro',
    };
    saveWorkspacePreference('industry_pro', 'social', updatedProfile?.id);
    if (setUserProfile) setUserProfile(updatedProfile);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProfile));
        profileStore.setItem('nexus_core_user_profile', updatedProfile).catch(() => {});
        if (updatedProfile?.id) {
          cacheProfileMetadata(updatedProfile.id, updatedProfile).catch(() => {});
        }
        window.dispatchEvent(
          new CustomEvent('nexus_core_user_profile_updated', { detail: updatedProfile })
        );
      } catch {
        // ignore storage errors
      }
    }
    onTriggerNotification?.('Upgraded to Industry Pro! Select a workspace below to register.');
    const supabase = getSupabase?.();
    if (supabase && userProfile?.id) {
      try {
        await ensureValidSupabaseAuthSession(supabase).catch(() => {});
        await supabase
          .from('profiles')
          .update({ active_workspace: 'industry_pro', account_type: 'industry_pro' })
          .eq('id', userProfile.id);
      } catch {
        // non-blocking
      }
    }
  };

  const handleSelectIndustryPro = async () => {
    onClose();
    if (setPortalRole) setPortalRole('industry_pro');
    if (switchRole) switchRole('industry_pro');
    const updatedProfile = {
      ...userProfile,
      active_workspace: 'industry_pro',
      account_type: 'industry_pro',
    };
    await persistProfileSwitch(updatedProfile, 'industry_pro', 'industry_pro', 'social');
  };

  const handleSelectWorkspaceEntity = async (
    workspaceKey: RegisterableWorkspaceKey,
    selectedEntity: WorkspaceEntityItem
  ) => {
    onClose();
    if (workspaceKey === 'band' && selectedEntity.id) {
      if (setActiveBandId) {
        setActiveBandId(selectedEntity.id);
      }
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('nexus_active_band_id', selectedEntity.id);
          localStorage.setItem(
            'nexus_active_band',
            JSON.stringify({
              id: selectedEntity.id,
              name: selectedEntity.name,
              logo_url: selectedEntity.logoUrl || '',
              handle: selectedEntity.handle || '',
            })
          );
          if (userProfile?.id) {
            localStorage.setItem(`nexus_core_${userProfile.id}_active_band_id`, selectedEntity.id);
            profileStore
              .setItem(`nexus_core_${userProfile.id}_active_band_id`, selectedEntity.id)
              .catch(() => {});
          }
          window.dispatchEvent(
            new CustomEvent('nexus_active_band_changed', {
              detail: {
                bandId: selectedEntity.id,
                bandName: selectedEntity.name,
                band: selectedEntity.rawEntity || null,
              },
            })
          );
        } catch {
          // ignore storage errors
        }
      }
    }
    if (setPortalRole) setPortalRole(workspaceKey);
    if (switchRole) switchRole(workspaceKey);

    const registered = normalizeRegisteredWorkspaces(userProfile?.registered_workspaces, [
      workspaceKey,
    ]);

    const updatedProfile: any = {
      ...userProfile,
      active_workspace: workspaceKey,
      account_type: 'industry_pro',
      registered_workspaces: registered,
    };

    if (workspaceKey === 'band') {
      updatedProfile.band_id = selectedEntity.id || userProfile?.band_id;
      updatedProfile.band_name = selectedEntity.name || userProfile?.band_name;
      updatedProfile.bandName = selectedEntity.name || userProfile?.bandName;
      updatedProfile.band_handle = selectedEntity.handle || userProfile?.band_handle;
      updatedProfile.band_logo = selectedEntity.logoUrl || userProfile?.band_logo;
      await persistProfileSwitch(updatedProfile, 'band', 'industry_pro', 'home-v2');
      return;
    }

    if (workspaceKey === 'promoter') {
      updatedProfile.promoter_agency = selectedEntity.name || userProfile?.promoter_agency;
      updatedProfile.promoter_handle = selectedEntity.handle || userProfile?.promoter_handle;
      updatedProfile.promoter_logo = selectedEntity.logoUrl || userProfile?.promoter_logo;
      await persistProfileSwitch(updatedProfile, 'promoter', 'industry_pro', 'promoter');
      return;
    }

    if (workspaceKey === 'creative') {
      updatedProfile.creative_name = selectedEntity.name || userProfile?.creative_name;
      updatedProfile.creative_handle = selectedEntity.handle || userProfile?.creative_handle;
      updatedProfile.creative_logo = selectedEntity.logoUrl || userProfile?.creative_logo;
      await persistProfileSwitch(updatedProfile, 'creative', 'industry_pro', 'creative');
      return;
    }

    // label
    updatedProfile.label_id = selectedEntity.id || userProfile?.label_id;
    updatedProfile.label_company_name = selectedEntity.name || userProfile?.label_company_name;
    updatedProfile.label_url_slug = selectedEntity.handle || userProfile?.label_url_slug;
    updatedProfile.label_name = selectedEntity.name || userProfile?.label_name;
    updatedProfile.label_handle = selectedEntity.handle || userProfile?.label_handle;
    updatedProfile.label_avatar = selectedEntity.logoUrl || userProfile?.label_avatar;
    await persistProfileSwitch(updatedProfile, 'label', 'industry_pro', 'label');
  };

  const handleRegisterLockedWorkspace = (workspaceKey: RegisterableWorkspaceKey) => {
    const metaCopy = LOCKED_WORKSPACE_COPY[workspaceKey];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_target_register_workspace', metaCopy.registerKey);
      } catch {
        // ignore
      }
      window.dispatchEvent(
        new CustomEvent('nexus_target_register_workspace', {
          detail: { target: workspaceKey },
        })
      );
    }
    onClose();
    if (onUpgradeToPro) {
      onUpgradeToPro();
    }
  };

  const renderWorkspaceRow = (workspaceKey: RegisterableWorkspaceKey) => {
    const isAllowed = isAdminAccount || hasRegisteredWorkspace(userProfile, workspaceKey);
    const isActive = resolvedPortalRole === workspaceKey;

    if (isAllowed) {
      const entities = buildWorkspaceEntityItems(workspaceKey, entityBuildOptions);
      const activeEntityId =
        workspaceKey === 'band'
          ? safeActiveBand?.id || userProfile?.band_id || activeBandId
          : workspaceKey === 'promoter'
          ? userProfile?.promoter_id
          : workspaceKey === 'creative'
          ? userProfile?.creative_id
          : userProfile?.label_id;

      return (
        <SwipableWorkspaceEntityCard
          key={`unified-portal-${workspaceKey}`}
          workspaceType={workspaceKey}
          entities={entities}
          activeEntityId={activeEntityId}
          isWorkspaceActive={isActive}
          footerSlot={workspaceKey === 'band' ? bandFooterSlot : undefined}
          onSelectEntity={(selectedEntity) =>
            handleSelectWorkspaceEntity(workspaceKey, selectedEntity)
          }
        />
      );
    }

    const styleMeta = WORKSPACE_STYLE_META[workspaceKey];
    const LockedIcon = styleMeta.Icon;
    const copy = LOCKED_WORKSPACE_COPY[workspaceKey];

    return (
      <button
        key={`unified-portal-locked-${workspaceKey}`}
        type="button"
        onClick={() => handleRegisterLockedWorkspace(workspaceKey)}
        className="w-full rounded-xl p-2.5 border border-amber-500/30 hover:border-amber-400/65 bg-amber-950/15 hover:bg-amber-950/30 transition-all duration-200 cursor-pointer text-left group"
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-lg bg-zinc-950/90 border border-amber-500/35 group-hover:border-amber-400/70 flex items-center justify-center shrink-0 transition-colors">
              <LockedIcon className="w-4 h-4 text-amber-400/80 group-hover:text-amber-300 transition-colors" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <LockedIcon className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="text-[8.5px] font-mono font-black uppercase tracking-wider text-amber-400">
                  {styleMeta.typeLabel}
                </span>
              </div>
              <div className="text-xs font-black text-amber-100/90 group-hover:text-white tracking-tight truncate mt-0.5 transition-colors">
                {copy.title}
              </div>
              <div className="text-[9px] font-mono text-amber-400/80 truncate leading-none mt-0.5">
                LOCKED • Tap to Register
              </div>
            </div>
          </div>
          <div className="w-6 h-6 rounded-full bg-amber-950/70 border border-amber-500/45 flex items-center justify-center shrink-0 group-hover:bg-amber-900/60 transition-colors">
            <Lock className="w-3 h-3 text-amber-400" strokeWidth={2.5} />
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      {showSectionLabel && (
        <div className="text-[8.5px] font-mono font-black text-zinc-500 uppercase tracking-widest px-0.5">
          SWITCH ACTIVE PORTAL
        </div>
      )}

      {isFanAccountMode ? (
        <div className="space-y-1.5">
          {/* Active Fan / Supporter Card with Personal Profile Image */}
          <SwipableWorkspaceEntityCard
            workspaceType="fan_only"
            entities={personalFanEntities}
            activeEntityId={personalFanEntities[0]?.id}
            isWorkspaceActive={true}
            onSelectEntity={() => {
              onClose();
            }}
          />

          {/* Upgrade to Industry Pro CTA Card */}
          <button
            type="button"
            onClick={handleUpgradeFromFan}
            className="w-full p-3 rounded-xl bg-gradient-to-br from-[#291244] via-[#1a0b2e] to-[#0d282a] hover:from-[#36185a] hover:via-[#230f3d] hover:to-[#113638] border border-[#9d4edf]/60 hover:border-teal-400/80 shadow-[0_0_20px_rgba(157,78,223,0.28)] transition-all duration-200 cursor-pointer text-left group"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#6601BB]/40 border border-[#a268ff]/50 flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(162,104,255,0.35)]">
                  <Sparkles className="w-4 h-4 text-teal-300 group-hover:scale-110 transition-transform" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-black uppercase tracking-wider text-white group-hover:text-teal-300 transition-colors">
                    Upgrade to Industry Pro
                  </div>
                  <div className="text-[9.5px] text-zinc-300/90 leading-snug mt-0.5">
                    Unlock Band, Promoter, Venue, Creative &amp; Label workspaces
                  </div>
                </div>
              </div>
              <div className="w-6 h-6 rounded-full bg-teal-500/20 border border-teal-400/40 flex items-center justify-center shrink-0 group-hover:bg-teal-400/30 transition-colors">
                <ArrowRight className="w-3.5 h-3.5 text-teal-300 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </div>
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {/* 1. INDUSTRY PRO (Personal Profile Image) */}
          <SwipableWorkspaceEntityCard
            workspaceType="industry_pro"
            entities={personalIndustryEntities}
            activeEntityId={personalIndustryEntities[0]?.id}
            isWorkspaceActive={
              resolvedPortalRole !== 'fan_only' &&
              resolvedPortalRole !== 'band' &&
              resolvedPortalRole !== 'promoter' &&
              resolvedPortalRole !== 'creative' &&
              resolvedPortalRole !== 'label'
            }
            onSelectEntity={handleSelectIndustryPro}
          />

          {/* 2. FAN / SUPPORTER (Personal Profile Image — Locked for Industry Pro) */}
          <SwipableWorkspaceEntityCard
            workspaceType="fan_only"
            entities={personalFanEntities}
            activeEntityId={personalFanEntities[0]?.id}
            isWorkspaceActive={false}
            isLocked={true}
            lockedSublabel="downgrade not possible"
            lockedBadge="LOCKED"
            onLockedClick={() => {
              onTriggerNotification?.('Downgrade not possible for Industry Pro accounts.');
            }}
            onSelectEntity={() => {}}
          />

          {/* 3-6. BAND / PROMOTER / CREATIVE / LABEL */}
          {renderWorkspaceRow('band')}
          {renderWorkspaceRow('promoter')}
          {renderWorkspaceRow('creative')}
          {renderWorkspaceRow('label')}
        </div>
      )}
    </div>
  );
};

export default UnifiedPortalSwitcher;
