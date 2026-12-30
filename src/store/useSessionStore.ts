import { create } from 'zustand';
import { UserProfile } from '../types';
import { getSupabase } from '../lib/supabaseClient';
import { normalizeLoadedProfile } from '../services/profileService';
import { registerBirthdayChecklistNotifier } from '../utils/birthdayUtils';
import { profileStore } from '../utils/indexedDB';
import { safeSetLocalStorageItem } from '../lib/storageManager';
import {
  isLegacyAdminOrDummyProfile,
  isMiguelNameOrProfile,
} from '../components/social/utils/profileUtils';
import {
  clearWorkspacePreference,
  loadWorkspacePreference,
  mapWorkspaceToDefaultTab,
  normalizeWorkspaceKey,
  PersistedWorkspaceKey,
  resolveAuthoritativeWorkspace,
  saveWorkspacePreference,
} from '../utils/workspacePreference';

export type DashboardV2NavKey =
  | 'EVENTS'
  | 'SALES'
  | 'MERCH'
  | 'FINANCE'
  | 'SOCIAL'
  | 'SETTINGS'
  | 'STUDIO';

export type HydrationStatus = 'cold' | 'local' | 'idb' | 'remote';

const PLACEHOLDER_STRINGS = new Set<string>([
  'my record label',
  'pro label',
  'nexus label hq',
  'nexus core records',
  'record label',
  'new user',
  'scene member',
  'industry pro',
  'fan listener',
]);

const GUARDED_IDENTITY_FIELDS = [
  'label_company_name',
  'label_name',
  'full_name',
  'name',
  'band_name',
  'bandName',
  'promoter_name',
  'promoter_agency',
  'promoter_brand',
  'creative_name',
  'creative_business_name',
] as const;

export function isPlaceholderIdentityValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return PLACEHOLDER_STRINGS.has(trimmed.toLowerCase());
}

/**
 * Strips empty or generic display placeholder values from INCOMING hydration snapshots
 * (IDB / remote Supabase merges) whenever the existing live profile already holds a real value.
 *
 * IMPORTANT: Never called from explicit user-initiated edits (`patchUserProfile`) so users can
 * intentionally change or clear any field.
 */
export function sanitizePlaceholderFields<T extends Record<string, any>>(
  incoming: Partial<T> | null | undefined,
  existing: Partial<T> | null | undefined
): Partial<T> {
  if (!incoming || typeof incoming !== 'object') return {};
  const sanitized: Record<string, any> = { ...incoming };

  for (const field of GUARDED_IDENTITY_FIELDS) {
    if (field in sanitized) {
      const incomingVal = sanitized[field];
      const existingVal = existing?.[field];
      if (isPlaceholderIdentityValue(incomingVal) && !isPlaceholderIdentityValue(existingVal)) {
        sanitized[field] = existingVal;
      } else if (
        typeof incomingVal === 'string' &&
        PLACEHOLDER_STRINGS.has(incomingVal.trim().toLowerCase())
      ) {
        delete sanitized[field];
      }
    }
  }

  // Protect nested label_metadata.label_company_name / label_name / name
  if (sanitized.label_metadata && typeof sanitized.label_metadata === 'object') {
    const prevMeta = (existing?.label_metadata || {}) as Record<string, any>;
    const nextMeta: Record<string, any> = { ...prevMeta, ...sanitized.label_metadata };
    for (const metaKey of ['label_company_name', 'label_name', 'name'] as const) {
      const incomingMetaVal = sanitized.label_metadata[metaKey];
      const existingMetaVal = prevMeta[metaKey];
      if (
        metaKey in sanitized.label_metadata &&
        isPlaceholderIdentityValue(incomingMetaVal) &&
        !isPlaceholderIdentityValue(existingMetaVal)
      ) {
        nextMeta[metaKey] = existingMetaVal;
      } else if (
        typeof incomingMetaVal === 'string' &&
        PLACEHOLDER_STRINGS.has(incomingMetaVal.trim().toLowerCase())
      ) {
        if (!isPlaceholderIdentityValue(existingMetaVal)) {
          nextMeta[metaKey] = existingMetaVal;
        } else {
          delete nextMeta[metaKey];
        }
      }
    }
    sanitized.label_metadata = nextMeta;
  }

  return sanitized as Partial<T>;
}

function normalizeNavTab(raw: unknown): string {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'band') return 'home-v2';
  if (s === 'venue') return 'promoter';
  return typeof raw === 'string' && raw.trim() ? raw : 'social';
}

function readBootProfileFromLocalStorage(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem('nexus_core_user_profile');
    if (!saved || saved === 'null') return null;
    const parsed = JSON.parse(saved);
    if (!parsed || isLegacyAdminOrDummyProfile(parsed)) {
      localStorage.removeItem('nexus_core_user_profile');
      profileStore.removeItem('nexus_core_user_profile').catch(() => {});
      return null;
    }

    const localPref = loadWorkspacePreference(parsed?.id);
    if (parsed.account_type === 'fan' || parsed.account_type === 'fan_only') {
      parsed.active_workspace = 'fan_only';
    } else {
      parsed.active_workspace = resolveAuthoritativeWorkspace({
        localPreference: localPref,
        currentWorkspace: parsed.active_workspace,
        remoteWorkspace:
          parsed.account_type === 'promoter' ||
          parsed.account_type === 'band' ||
          parsed.account_type === 'creative' ||
          parsed.account_type === 'label'
            ? parsed.account_type
            : undefined,
        accountType: parsed.account_type,
      });
      if (
        parsed.account_type === 'pro' ||
        parsed.account_type === 'band' ||
        parsed.account_type === 'creative' ||
        parsed.account_type === 'label' ||
        parsed.account_type === 'promoter'
      ) {
        parsed.account_type = 'industry_pro';
      }
    }

    const isOwnerMiguel = isMiguelNameOrProfile(parsed);
    if (isOwnerMiguel) {
      if (
        !parsed.console_handle ||
        parsed.console_handle === 'user' ||
        parsed.console_handle === '@user' ||
        parsed.console_handle.toLowerCase().includes('virulent')
      ) {
        parsed.console_handle = '@bdmCEO';
      }
      if (
        !parsed.handle ||
        parsed.handle === 'user' ||
        parsed.handle === '@user' ||
        parsed.handle.toLowerCase().includes('virulent')
      ) {
        parsed.handle = '@bdmCEO';
      }
    } else {
      const rawH = parsed.console_handle || parsed.handle || '';
      const isStaleAdminHandle =
        rawH.toLowerCase().includes('bdmceo') ||
        rawH.toLowerCase().includes('goregrinder') ||
        rawH.toLowerCase().includes('virulent');
      if (
        isStaleAdminHandle ||
        !parsed.console_handle ||
        parsed.console_handle === 'user' ||
        parsed.console_handle === '@user'
      ) {
        const fallbackHandle =
          parsed.screen_name ||
          parsed.username ||
          (parsed.name && !parsed.name.toLowerCase().includes('miguel')
            ? parsed.name.replace(/\s+/g, '_').toLowerCase()
            : parsed.email
              ? parsed.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '')
              : 'member');
        parsed.console_handle = `@${String(fallbackHandle).replace(/^@+/, '')}`;
        parsed.handle = parsed.console_handle;
      }
      if (
        parsed.name &&
        (parsed.name.toLowerCase().includes('miguel') ||
          parsed.name.toLowerCase().includes('goregrinder'))
      ) {
        parsed.name =
          parsed.full_name && !parsed.full_name.toLowerCase().includes('miguel')
            ? parsed.full_name
            : 'Member Profile';
        parsed.full_name = parsed.name;
      }
    }

    return normalizeLoadedProfile(parsed) as UserProfile;
  } catch {
    return null;
  }
}

function readBootTab(profile: UserProfile | null): string {
  if (typeof window === 'undefined') return 'social';
  try {
    const localPref = loadWorkspacePreference(profile?.id);
    if (localPref?.tab && localPref.tab !== 'landing') {
      return localPref.tab;
    }
    const savedTab = localStorage.getItem('nexus_core_active_tab');
    if (savedTab && savedTab !== 'landing') return savedTab;
    if (profile?.active_workspace) {
      return mapWorkspaceToDefaultTab(profile.active_workspace);
    }
  } catch {
    // ignore storage read errors
  }
  return 'social';
}

function readBootActiveBandId(profile: UserProfile | null): string {
  if (typeof window === 'undefined') return '';
  try {
    if (profile?.id) {
      const scoped = localStorage.getItem(`nexus_core_${profile.id}_active_band_id`);
      if (scoped) return scoped;
    }
    return localStorage.getItem('nexus_active_band_id') || String(profile?.band_id || '');
  } catch {
    return String(profile?.band_id || '');
  }
}

function readBootActivePlan(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('nexus_core_active_plan') || '';
  } catch {
    return '';
  }
}

function persistProfileSnapshot(profile: UserProfile | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (profile && !isLegacyAdminOrDummyProfile(profile)) {
      safeSetLocalStorageItem('nexus_core_user_profile', profile);
      profileStore.setItem('nexus_core_user_profile', profile).catch(() => {});
    } else {
      localStorage.removeItem('nexus_core_user_profile');
      profileStore.removeItem('nexus_core_user_profile').catch(() => {});
    }
  } catch {
    // ignore quota errors
  }
}

function resolveWorkspaceFromProfile(profile: UserProfile | null): PersistedWorkspaceKey {
  if (!profile) return 'industry_pro';
  return resolveAuthoritativeWorkspace({
    localPreference: loadWorkspacePreference(profile.id),
    currentWorkspace: profile.active_workspace,
    remoteWorkspace: profile.active_workspace,
    accountType: profile.account_type,
  });
}

export interface SessionStoreState {
  userProfile: UserProfile | null;
  activeWorkspace: PersistedWorkspaceKey;
  activeTab: string;
  dashboardV2ActiveNav: DashboardV2NavKey;
  socialSubTab: string;
  activeInboxThreadId: string | null;
  activeBandId: string;
  activePlan: string;
  isLoggedOut: boolean;
  hydrationStatus: HydrationStatus;
  sessionEpoch: number;
  avatarVersion: number;
  onboardingChecklistVersion: number;
  lastOnboardingChecklistDetail: any;

  bootFromLocalStorage: () => void;
  setIsLoggedOut: (loggedOut: boolean) => void;
  mergeIdbSnapshot: (idbProfile: Partial<UserProfile>, expectedEpoch?: number) => boolean;
  mergeRemoteProfile: (
    remoteProfile: Partial<UserProfile>,
    source: 'supabase_profile' | 'label_hydration',
    expectedEpoch?: number
  ) => boolean;
  patchUserProfile: (
    updater:
      | UserProfile
      | Partial<UserProfile>
      | null
      | ((prev: UserProfile | null) => UserProfile | null)
  ) => void;
  switchWorkspace: (
    workspace: PersistedWorkspaceKey,
    opts?: { tab?: string; bandId?: string; subNav?: DashboardV2NavKey }
  ) => void;
  setActiveTab: (tab: string, subNav?: DashboardV2NavKey) => void;
  setDashboardV2ActiveNav: (nav: DashboardV2NavKey) => void;
  setSocialSubTab: (subTab: string, activeThreadId?: string | null) => void;
  setActiveBandId: (bandId: string) => void;
  setActivePlan: (planSlug: string) => void;
  bumpAvatarVersion: (avatarUrl?: string) => void;
  applyProfileUpdate: (
    detail: Partial<UserProfile> | null | undefined,
    opts?: { navigate?: boolean }
  ) => void;
  notifyOnboardingChecklistUpdated: (detail?: any) => void;
  loginSession: (
    profile: UserProfile,
    opts?: { bandId?: string; tab?: string; planSlug?: string }
  ) => void;
  logout: (opts?: { reload?: boolean }) => void;
}

const initialProfile = readBootProfileFromLocalStorage();
const initialWorkspace = resolveWorkspaceFromProfile(initialProfile);
const initialTab = readBootTab(initialProfile);
const initialBandId = readBootActiveBandId(initialProfile);
const initialPlan = readBootActivePlan();

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  userProfile: initialProfile,
  activeWorkspace: initialWorkspace,
  activeTab: initialTab,
  dashboardV2ActiveNav: 'EVENTS',
  socialSubTab: 'feed',
  activeInboxThreadId: null,
  activeBandId: initialBandId,
  activePlan: initialPlan,
  isLoggedOut: !initialProfile,
  hydrationStatus: initialProfile ? 'local' : 'cold',
  sessionEpoch: 1,
  avatarVersion: 0,
  onboardingChecklistVersion: 0,
  lastOnboardingChecklistDetail: null,

  bootFromLocalStorage: () => {
    const booted = readBootProfileFromLocalStorage();
    const ws = resolveWorkspaceFromProfile(booted);
    const tab = readBootTab(booted);
    const bandId = readBootActiveBandId(booted);
    const plan = readBootActivePlan();
    set((state) => ({
      userProfile: booted,
      activeWorkspace: ws,
      activeTab: tab,
      activeBandId: bandId || state.activeBandId,
      activePlan: plan || state.activePlan,
      isLoggedOut: !booted,
      hydrationStatus: booted ? 'local' : 'cold',
    }));
  },

  setIsLoggedOut: (loggedOut) => {
    set((state) => ({
      isLoggedOut: loggedOut,
      hydrationStatus: loggedOut ? 'cold' : state.hydrationStatus,
      sessionEpoch: loggedOut ? state.sessionEpoch + 1 : state.sessionEpoch,
    }));
  },

  mergeIdbSnapshot: (idbProfile, expectedEpoch) => {
    const state = get();
    if (state.isLoggedOut) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== state.sessionEpoch) return false;
    // Never let slower IndexedDB hydration clobber already-merged live Supabase data
    if (state.hydrationStatus === 'remote') return false;
    if (!idbProfile || isLegacyAdminOrDummyProfile(idbProfile)) return false;

    const prev = state.userProfile;
    if (prev?.id && idbProfile.id && String(prev.id) !== String(idbProfile.id)) {
      return false;
    }

    const sanitizedIncoming = sanitizePlaceholderFields(idbProfile as Record<string, any>, prev as any);
    const mergedBase = {
      ...sanitizedIncoming,
      ...(prev || {}),
    } as UserProfile;

    const effectiveWorkspace = resolveAuthoritativeWorkspace({
      localPreference: loadWorkspacePreference(mergedBase?.id),
      currentWorkspace: prev?.active_workspace || state.activeWorkspace,
      remoteWorkspace: sanitizedIncoming.active_workspace,
      accountType: prev?.account_type || sanitizedIncoming.account_type,
    });

    const merged: UserProfile = {
      ...mergedBase,
      active_workspace: effectiveWorkspace,
    };

    set({
      userProfile: merged,
      activeWorkspace: effectiveWorkspace,
      hydrationStatus: 'idb',
    });
    return true;
  },

  mergeRemoteProfile: (remoteProfile, _source, expectedEpoch) => {
    const state = get();
    if (state.isLoggedOut) return false;
    if (expectedEpoch !== undefined && expectedEpoch !== state.sessionEpoch) return false;
    if (!remoteProfile || isLegacyAdminOrDummyProfile(remoteProfile)) return false;

    const prev = state.userProfile;
    if (prev?.id && remoteProfile.id && String(prev.id) !== String(remoteProfile.id)) {
      return false;
    }

    const sanitizedIncoming = sanitizePlaceholderFields(
      remoteProfile as Record<string, any>,
      prev as any
    );

    const effectiveWorkspace = resolveAuthoritativeWorkspace({
      localPreference: loadWorkspacePreference(prev?.id || sanitizedIncoming?.id),
      currentWorkspace: prev?.active_workspace || state.activeWorkspace,
      remoteWorkspace: sanitizedIncoming.active_workspace,
      accountType: sanitizedIncoming.account_type || prev?.account_type,
    });

    const merged: UserProfile = {
      ...(prev || ({} as UserProfile)),
      ...sanitizedIncoming,
      active_workspace: effectiveWorkspace,
    };

    persistProfileSnapshot(merged);

    set({
      userProfile: merged,
      activeWorkspace: effectiveWorkspace,
      hydrationStatus: 'remote',
    });
    return true;
  },

  patchUserProfile: (updater) => {
    const state = get();
    const prev = state.userProfile;
    let next: UserProfile | null;

    if (typeof updater === 'function') {
      next = updater(prev);
    } else if (updater === null) {
      next = null;
    } else {
      // Explicit user-initiated patch: do NOT run sanitizePlaceholderFields so clearing/editing always works
      next = prev ? ({ ...prev, ...updater } as UserProfile) : (updater as UserProfile);
    }

    if (next && isLegacyAdminOrDummyProfile(next)) {
      next = null;
    }

    const explicitWs =
      next && (next.active_workspace || next.account_type)
        ? normalizeWorkspaceKey(next.active_workspace || next.account_type)
        : null;
    const nextWorkspace: PersistedWorkspaceKey =
      explicitWs || (next ? state.activeWorkspace : 'industry_pro');

    if (next && next.active_workspace !== nextWorkspace) {
      next = { ...next, active_workspace: nextWorkspace };
    }

    persistProfileSnapshot(next);

    set({
      userProfile: next,
      activeWorkspace: nextWorkspace,
      ...(next === null
        ? { isLoggedOut: true, hydrationStatus: 'cold' as HydrationStatus }
        : {}),
    });
  },

  switchWorkspace: (workspace, opts) => {
    const state = get();
    const normWs = normalizeWorkspaceKey(workspace) || 'industry_pro';
    const nextTab = opts?.tab ? normalizeNavTab(opts.tab) : mapWorkspaceToDefaultTab(normWs);
    const prev = state.userProfile;

    saveWorkspacePreference(normWs, nextTab, prev?.id);

    const updatedProfile: UserProfile | null = prev
      ? {
          ...prev,
          active_workspace: normWs,
          account_type: normWs === 'fan_only' ? 'fan' : 'industry_pro',
          ...(opts?.bandId ? { band_id: opts.bandId } : {}),
        }
      : null;

    if (updatedProfile) {
      persistProfileSnapshot(updatedProfile);
    }

    if (opts?.bandId && typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_active_band_id', opts.bandId);
        if (updatedProfile?.id) {
          localStorage.setItem(`nexus_core_${updatedProfile.id}_active_band_id`, opts.bandId);
          profileStore
            .setItem(`nexus_core_${updatedProfile.id}_active_band_id`, opts.bandId)
            .catch(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }

    set({
      userProfile: updatedProfile,
      activeWorkspace: normWs,
      activeTab: nextTab,
      ...(opts?.subNav
        ? { dashboardV2ActiveNav: opts.subNav }
        : normWs === 'band'
          ? { dashboardV2ActiveNav: 'EVENTS' as DashboardV2NavKey }
          : {}),
      ...(opts?.bandId ? { activeBandId: opts.bandId } : {}),
    });
  },

  setActiveTab: (tab, subNav) => {
    const normalized = normalizeNavTab(tab);
    const state = get();
    if (typeof window !== 'undefined' && normalized && normalized !== 'landing') {
      try {
        localStorage.setItem('nexus_core_active_tab', normalized);
        const ws = normalizeWorkspaceKey(state.userProfile?.active_workspace || state.activeWorkspace);
        if (ws) {
          saveWorkspacePreference(ws, normalized, state.userProfile?.id);
        }
      } catch {
        // ignore storage errors
      }
    }
    set({
      activeTab: normalized,
      ...(subNav ? { dashboardV2ActiveNav: subNav } : {}),
    });
  },

  setDashboardV2ActiveNav: (dashboardV2ActiveNav) => set({ dashboardV2ActiveNav }),

  setSocialSubTab: (subTab, activeThreadId) =>
    set((state) => ({
      socialSubTab: subTab,
      activeInboxThreadId:
        activeThreadId !== undefined
          ? activeThreadId
          : subTab !== 'messages'
            ? null
            : state.activeInboxThreadId,
    })),

  setActiveBandId: (bandId) => {
    const cleanId = String(bandId || '').trim();
    const userId = get().userProfile?.id;
    if (cleanId && typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_active_band_id', cleanId);
        if (userId) {
          localStorage.setItem(`nexus_core_${userId}_active_band_id`, cleanId);
          profileStore.setItem(`nexus_core_${userId}_active_band_id`, cleanId).catch(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }
    set({ activeBandId: cleanId });
  },

  setActivePlan: (planSlug) => {
    if (typeof window !== 'undefined') {
      try {
        if (planSlug) {
          localStorage.setItem('nexus_core_active_plan', planSlug);
        } else {
          localStorage.removeItem('nexus_core_active_plan');
        }
      } catch {
        // ignore storage errors
      }
    }
    set({ activePlan: planSlug });
  },

  bumpAvatarVersion: (avatarUrl) => {
    set((state) => {
      const nextProfile =
        avatarUrl && state.userProfile
          ? {
              ...state.userProfile,
              avatar_url: avatarUrl,
              avatar: avatarUrl,
              profile_avatar: avatarUrl,
            }
          : state.userProfile;
      if (avatarUrl && nextProfile) {
        persistProfileSnapshot(nextProfile);
      }
      return {
        avatarVersion: state.avatarVersion + 1,
        userProfile: nextProfile,
      };
    });
  },

  applyProfileUpdate: (detail, opts) => {
    if (!detail) return;
    const state = get();
    const prevTab = state.activeTab;
    const ws = normalizeWorkspaceKey(detail.active_workspace || detail.account_type);
    const existingPref = ws ? loadWorkspacePreference(detail?.id) : null;
    const isSameWorkspace = Boolean(ws && existingPref?.workspace === ws);

    state.patchUserProfile(detail);

    if (ws) {
      const nextPrefTab = isSameWorkspace
        ? prevTab === 'social'
          ? 'social'
          : existingPref?.tab || mapWorkspaceToDefaultTab(ws)
        : mapWorkspaceToDefaultTab(ws);
      saveWorkspacePreference(ws, nextPrefTab, detail?.id);
    }

    if (detail.band_id && ws === 'band') {
      get().setActiveBandId(String(detail.band_id));
    }

    if (opts?.navigate === false) return;

    if (ws === 'industry_pro' || ws === 'fan_only') {
      get().setActiveTab('social');
      if (!isSameWorkspace && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_navigate_feed_tab', { detail: 'feed' }));
      }
      return;
    }

    if (prevTab === 'social' && isSameWorkspace) return;

    if (ws === 'band') {
      get().setActiveTab('home-v2', 'EVENTS');
    } else if (ws === 'promoter') {
      get().setActiveTab('promoter');
    } else if (ws === 'creative') {
      get().setActiveTab('creative');
    } else if (ws === 'label') {
      get().setActiveTab('label');
    }
  },

  notifyOnboardingChecklistUpdated: (detail = null) => {
    set((state) => ({
      onboardingChecklistVersion: state.onboardingChecklistVersion + 1,
      lastOnboardingChecklistDetail: detail,
    }));
  },

  loginSession: (profile, opts) => {
    const ws = normalizeWorkspaceKey(profile?.active_workspace || profile?.account_type) || 'industry_pro';
    const tab = opts?.tab ? normalizeNavTab(opts.tab) : 'social';
    const bandId = opts?.bandId || String(profile?.band_id || '');

    saveWorkspacePreference(ws, tab, profile?.id);
    persistProfileSnapshot(profile);

    if (bandId && typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_active_band_id', bandId);
      } catch {
        // ignore
      }
    }

    set((state) => ({
      userProfile: profile,
      activeWorkspace: ws,
      activeTab: tab,
      activeBandId: bandId || state.activeBandId,
      activePlan: opts?.planSlug !== undefined ? opts.planSlug : state.activePlan,
      isLoggedOut: false,
      hydrationStatus: 'local',
      sessionEpoch: state.sessionEpoch + 1,
    }));
  },

  logout: (opts) => {
    clearWorkspacePreference();
    persistProfileSnapshot(null);
    set((state) => ({
      userProfile: null,
      activeWorkspace: 'industry_pro',
      activeTab: 'social',
      dashboardV2ActiveNav: 'EVENTS',
      socialSubTab: 'feed',
      activeInboxThreadId: null,
      activeBandId: '',
      isLoggedOut: true,
      hydrationStatus: 'cold',
      sessionEpoch: state.sessionEpoch + 1,
      onboardingChecklistVersion: 0,
      lastOnboardingChecklistDetail: null,
    }));

    const sb = typeof getSupabase === 'function' ? getSupabase() : null;
    const signOutPromise =
      sb?.auth && typeof sb.auth.signOut === 'function'
        ? sb.auth.signOut().catch(() => {})
        : Promise.resolve();

    if (opts?.reload && typeof window !== 'undefined') {
      let reloaded = false;
      const doReload = () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      };
      const fallbackTimer = window.setTimeout(doReload, 350);
      signOutPromise.finally(() => {
        window.clearTimeout(fallbackTimer);
        doReload();
      });
    }
  },
}));

/**
 * Remaining Wave 1 bridges for legacy non-profile navigation/plan/avatar events.
 * (`nexus_core_user_profile_updated` is retired — call `useSessionStore.getState().applyProfileUpdate(...)` directly.)
 */
if (typeof window !== 'undefined') {

  window.addEventListener('nexus_active_band_changed', ((e: CustomEvent) => {
    const nextBandId = String(e?.detail?.bandId || '').trim();
    if (nextBandId) {
      useSessionStore.getState().setActiveBandId(nextBandId);
    }
  }) as EventListener);

  window.addEventListener('nexus_core_active_plan_updated', ((e: CustomEvent) => {
    const slug = typeof e?.detail === 'string' ? e.detail : '';
    useSessionStore.getState().setActivePlan(slug);
  }) as EventListener);

  window.addEventListener('nexus_avatar_updated', ((e: CustomEvent) => {
    const detail = e?.detail;
    const role = String(detail?.role || detail?.workspace || '').toLowerCase();
    const isPersonalAvatar = !role || role === 'personal' || role === 'industry_pro' || role === 'fan_only';
    useSessionStore
      .getState()
      .bumpAvatarVersion(isPersonalAvatar && typeof detail?.avatarUrl === 'string' ? detail.avatarUrl : undefined);
  }) as EventListener);

  const handleNavigateEvent = (e: CustomEvent) => {
    const detail = e?.detail;
    const store = useSessionStore.getState();
    if (typeof detail === 'string') {
      store.setActiveTab(detail);
    } else if (detail && typeof detail === 'object') {
      if (detail.subNav) {
        store.setDashboardV2ActiveNav(detail.subNav);
      }
      if (detail.tab) {
        store.setActiveTab(detail.tab);
      }
    }
  };
  window.addEventListener('nexus_navigate', handleNavigateEvent as EventListener);
  window.addEventListener('nexus_navigate_tab', handleNavigateEvent as EventListener);

  window.addEventListener('nexus_social_subtab_changed', ((e: CustomEvent) => {
    const detail = e?.detail || {};
    const store = useSessionStore.getState();
    if (typeof detail.subTab === 'string') {
      store.setSocialSubTab(
        detail.subTab,
        'activeThreadId' in detail ? detail.activeThreadId || null : undefined
      );
    } else if ('activeThreadId' in detail) {
      store.setSocialSubTab(store.socialSubTab, detail.activeThreadId || null);
    }
  }) as EventListener);
}

registerBirthdayChecklistNotifier((payload) => {
  useSessionStore.getState().notifyOnboardingChecklistUpdated(payload);
});
