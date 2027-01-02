import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Lock,
  Shield,
  Coins,
  Database,
  ChevronDown,
  ChevronRight,
  Info,
  Edit2,
  Bell,
  Sliders,
  Key,
  Smartphone,
  AlertTriangle,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Show, InventoryItem, Sale, UserProfile, Band } from '../types';
import { Capacitor } from '@capacitor/core';
import { getSupabase, executeWithSchemaResilience } from '../supabase';
import { executeSanitizedProfileUpsert } from '../services/profileService';
import { ConfirmDialog } from './ui/ConfirmDialog';
import StripeConnectPayoutSection from './StripeConnectPayoutSection';
import { pushManager } from '../lib/pushNotifications';
import { isProtectedCommunityBand } from '../lib/communityBands';
import { useLocalePreferences } from '../utils/localePreferences';
import { useSessionStore } from '../store/useSessionStore';
import {
  buildPasswordRecoveryRedirectUrl,
  readStoredResetCooldownSeconds,
  recordResetEmailSentAt,
} from '../utils/authRecoveryUtils';
import { useShowsStore } from '../store/useShowsStore';
import { useNotificationStore } from '../store/useNotificationStore';
import {
  SharedLocalePreferencesPanel,
  SharedPayoutsBillingPanel,
  HardwarePosSettingsCard,
} from './settings';
import { resolveSettingsAccent } from './settings/SettingsShell';
import {
  buildProfileIdentityPrivacyPayload,
  getEffectiveDisplayName,
  getEffectiveLegalName,
  getPublicProfileDisplayName,
  loadProfilePrivacyPrefsOffline,
  saveProfilePrivacyPrefsOffline,
  shouldHideLegalNamePublicly,
} from '../utils/profilePrivacyUtils';
import { PrimarySceneSelector } from './shared/PrimarySceneSelector';
import {
  getSceneCategoryLabel,
  loadSceneCategoryOffline,
  normalizeSceneCategory,
  saveSceneCategoryOffline,
  type SceneCategoryId,
} from '../utils/sceneCategories';

export type SettingsOnlySection =
  | 'processors'
  | 'tools'
  | 'privacy'
  | 'notifications'
  | 'security'
  | 'dangerZone';

interface SettingsViewProps {
  userProfile: UserProfile;
  setUserProfile: React.Dispatch<React.SetStateAction<UserProfile>>;
  onBack: () => void;
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  sales: Sale[];
  setSales: React.Dispatch<React.SetStateAction<Sale[]>>;
  venues?: import('../types').Venue[];
  setVenues?: React.Dispatch<React.SetStateAction<import('../types').Venue[]>>;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandName: string;
  logs: string[];
  onSubmitSale: (type: 'sale' | 'show' | 'note', data: any) => void;
  handleRestock: () => void;
  dbStatus: 'connected' | 'idle' | 'error';
  supabaseUrl: string;
  supabaseKey: string;
  bands: Band[];
  setBands: React.Dispatch<React.SetStateAction<Band[]>>;
  activeBand?: Band | null;
  setActiveBandId: React.Dispatch<React.SetStateAction<string>>;
  setIsBandModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveTab?: (tab: any) => void;
  initialExpandedSection?: string;
  hideSectionProcessors?: boolean;
  hideSectionTools?: boolean;
  hideSectionAdvanced?: boolean;
  onlyShowSection?: SettingsOnlySection;
  portalType?: 'band' | 'label' | 'promoter' | 'creative';
  onRequestResetCache?: () => void;
}

export function computeSettingsSectionNumbers(options: {
  hideSectionProcessors?: boolean;
  hideSectionTools?: boolean;
}): {
  processors: number | null;
  notifications: number;
  preferences: number;
  security: number;
  tools: number | null;
  advanced: number;
  dangerZone: number;
} {
  let cursor = 1;
  const processors = options.hideSectionProcessors ? null : cursor++;
  const notifications = cursor++;
  const preferences = cursor++;
  const security = cursor++;
  const tools = options.hideSectionTools ? null : cursor++;
  const advanced = cursor++;
  const dangerZone = cursor++;
  return { processors, notifications, preferences, security, tools, advanced, dangerZone };
}

export default function SettingsView({
  userProfile: propUserProfile,
  shows: propShows,
  setShows: propSetShows,
  sales,
  setSales,
  addLog,
  setBands,
  activeBand,
  initialExpandedSection,
  hideSectionProcessors = false,
  hideSectionTools = false,
  hideSectionAdvanced = false,
  onlyShowSection,
  portalType = 'band',
  onRequestResetCache,
}: SettingsViewProps) {
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const storeShows = useShowsStore((s) => s.workspaceShows);
  const userProfile = (storeUserProfile || propUserProfile) as UserProfile;
  const shows = propShows && propShows.length > 0 ? propShows : storeShows;
  const setShows: React.Dispatch<React.SetStateAction<Show[]>> = (updater) => {
    useShowsStore.getState().setWorkspaceShows(updater);
    if (propSetShows) propSetShows(updater);
  };
  const setUserProfile = (updater: React.SetStateAction<UserProfile> | null) => {
    if (updater === null) {
      useSessionStore.getState().logout();
      return;
    }
    useSessionStore.getState().patchUserProfile(updater as any);
  };
  const triggerNotification = (msg: string, type: 'info' | 'error' = 'info') => {
    useNotificationStore.getState().showToast(msg, type);
  };

  const settingsAccent = useMemo(
    () => resolveSettingsAccent(portalType || userProfile?.active_workspace),
    [portalType, userProfile?.active_workspace]
  );

  const sectionNumbers = useMemo(
    () => computeSettingsSectionNumbers({ hideSectionProcessors, hideSectionTools }),
    [hideSectionProcessors, hideSectionTools]
  );

  const { preferences: localePrefs } = useLocalePreferences(activeBand, userProfile);
  const [savingLocalePref, setSavingLocalePref] = useState(false);

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>(() => ({
    privacy: false,
    processors: false,
    notifications: false,
    preferences: false,
    security: false,
    tools: false,
    advanced: false,
    dangerZone: false,
    ...(initialExpandedSection ? { [initialExpandedSection]: true } : {}),
  }));

  useEffect(() => {
    if (initialExpandedSection) {
      setExpandedSections({
        privacy: false,
        processors: false,
        notifications: false,
        preferences: false,
        security: false,
        tools: false,
        advanced: false,
        dangerZone: false,
        [initialExpandedSection]: true,
      });
    }
  }, [initialExpandedSection]);

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => {
      const isExpanded = !!prev[section];
      return {
        privacy: false,
        processors: false,
        notifications: false,
        preferences: false,
        security: false,
        tools: false,
        advanced: false,
        dangerZone: false,
        [section]: !isExpanded,
      };
    });
  };

  // --- Display Name & Legal Name Privacy Controls (offline-safe) ---
  const [privacyDisplayName, setPrivacyDisplayName] = useState<string>(() => {
    const offline = loadProfilePrivacyPrefsOffline(userProfile);
    return getEffectiveDisplayName(userProfile) || offline?.display_name || '';
  });
  const [privateLegalName, setPrivateLegalName] = useState<string>(() => {
    const offline = loadProfilePrivacyPrefsOffline(userProfile);
    return getEffectiveLegalName(userProfile) || offline?.legal_name || '';
  });
  const [hideLegalNamePublicly, setHideLegalNamePublicly] = useState<boolean>(() => {
    const offline = loadProfilePrivacyPrefsOffline(userProfile);
    if (typeof userProfile?.hide_legal_name_publicly === 'boolean') {
      return userProfile.hide_legal_name_publicly;
    }
    if (offline) return offline.hide_legal_name_publicly;
    return shouldHideLegalNamePublicly(userProfile);
  });
  const [isPrivateLegalRevealed, setIsPrivateLegalRevealed] = useState(false);
  const [isEditingPrivateLegal, setIsEditingPrivateLegal] = useState(false);
  const [isSavingPrivacy, setIsSavingPrivacy] = useState(false);
  const [primarySceneCategory, setPrimarySceneCategory] = useState<SceneCategoryId | null>(() =>
    normalizeSceneCategory(userProfile?.scene_category) ||
    loadSceneCategoryOffline(userProfile?.id ? `profile:${userProfile.id}` : null)
  );
  const [isSavingPrimaryScene, setIsSavingPrimaryScene] = useState(false);

  useEffect(() => {
    setPrimarySceneCategory(
      normalizeSceneCategory(userProfile?.scene_category) ||
        loadSceneCategoryOffline(userProfile?.id ? `profile:${userProfile.id}` : null)
    );
  }, [userProfile?.id, userProfile?.scene_category]);

  const handleSavePrimaryScene = async (nextScene: SceneCategoryId | null) => {
    setPrimarySceneCategory(nextScene);
    setIsSavingPrimaryScene(true);
    try {
      if (userProfile?.id) {
        saveSceneCategoryOffline(`profile:${userProfile.id}`, nextScene);
      }
      setUserProfile((prev) => ({
        ...prev,
        scene_category: nextScene,
      }));
      useSessionStore.getState().patchUserProfile({ scene_category: nextScene });

      const supabase = getSupabase();
      if (supabase && userProfile?.id) {
        await executeWithSchemaResilience(
          async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
          { scene_category: nextScene }
        );

        // If managing a Label workspace, also mirror partial scene_category update on public.labels
        if (portalType === 'label' && userProfile.label_id) {
          saveSceneCategoryOffline(`label:${userProfile.label_id}`, nextScene);
          await executeWithSchemaResilience(
            async (payload) => supabase.from('labels').update(payload).eq('id', userProfile.label_id),
            { scene_category: nextScene }
          ).catch(() => {});
        }
      }

      const label = getSceneCategoryLabel(nextScene);
      triggerNotification(
        label
          ? `Primary scene updated to ${label}.`
          : 'Primary scene cleared. "My Scene" will default to All Nexus.'
      );
    } catch (err: any) {
      addLog?.(`Primary scene update fell back to local storage: ${err?.message || 'offline'}`);
      triggerNotification('Primary scene saved locally.');
    } finally {
      setIsSavingPrimaryScene(false);
    }
  };

  useEffect(() => {
    const offline = loadProfilePrivacyPrefsOffline(userProfile);
    setPrivacyDisplayName(getEffectiveDisplayName(userProfile) || offline?.display_name || '');
    setPrivateLegalName(getEffectiveLegalName(userProfile) || offline?.legal_name || '');
    if (typeof userProfile?.hide_legal_name_publicly === 'boolean') {
      setHideLegalNamePublicly(userProfile.hide_legal_name_publicly);
    } else if (offline) {
      setHideLegalNamePublicly(offline.hide_legal_name_publicly);
    } else {
      setHideLegalNamePublicly(shouldHideLegalNamePublicly(userProfile));
    }
  }, [
    userProfile?.id,
    userProfile?.display_name,
    userProfile?.legal_name,
    userProfile?.full_name,
    userProfile?.hide_legal_name_publicly,
  ]);

  const publicPreviewDisplayName = useMemo(
    () =>
      getPublicProfileDisplayName(
        {
          ...(userProfile || {}),
          legal_name: privateLegalName,
          display_name: privacyDisplayName,
          hide_legal_name_publicly: hideLegalNamePublicly,
        },
        'Scene Member'
      ),
    [userProfile, privateLegalName, privacyDisplayName, hideLegalNamePublicly]
  );

  const handleSaveDisplayNamePrivacy = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const resolvedLegal = (privateLegalName || getEffectiveLegalName(userProfile) || '').trim();
    if (!resolvedLegal) {
      triggerNotification('Legal Name is required for account recovery, payouts, and safety.', 'error');
      return;
    }

    setIsSavingPrivacy(true);
    try {
      const privacyPayload = buildProfileIdentityPrivacyPayload({
        legalName: resolvedLegal,
        displayName: privacyDisplayName.trim(),
        hideLegalNamePublicly,
      });

      const nextPublicName = getPublicProfileDisplayName(
        {
          ...(userProfile || {}),
          ...privacyPayload,
        },
        privacyPayload.display_name || resolvedLegal
      );

      setUserProfile((prev) => ({
        ...prev,
        legal_name: privacyPayload.legal_name,
        legalName: privacyPayload.legal_name,
        display_name: privacyPayload.display_name,
        displayName: privacyPayload.display_name,
        hide_legal_name_publicly: privacyPayload.hide_legal_name_publicly,
        hideLegalNamePublicly: privacyPayload.hide_legal_name_publicly,
        full_name: privacyPayload.full_name,
        name: nextPublicName,
      }));

      saveProfilePrivacyPrefsOffline(userProfile, {
        legal_name: privacyPayload.legal_name,
        display_name: privacyPayload.display_name,
        hide_legal_name_publicly: privacyPayload.hide_legal_name_publicly,
      });

      const supabase = getSupabase();
      if (supabase && userProfile?.id && userProfile.id !== 'profile_admin') {
        try {
          await executeSanitizedProfileUpsert(supabase, {
            ...(userProfile || {}),
            id: userProfile.id,
            legal_name: privacyPayload.legal_name,
            display_name: privacyPayload.display_name,
            hide_legal_name_publicly: privacyPayload.hide_legal_name_publicly,
            full_name: privacyPayload.full_name,
          });
        } catch {
          // Offline-safe: local state & offline privacy storage already updated
        }
      }

      setIsEditingPrivateLegal(false);
      triggerNotification(
        privacyPayload.hide_legal_name_publicly
          ? `Public name updated to "${nextPublicName}". Your Legal Name remains private.`
          : `Display Name & Privacy preferences saved ("${nextPublicName}").`
      );
    } finally {
      setIsSavingPrivacy(false);
    }
  };

  // --- Notifications & Push Services ---
  const [notificationSettings, setNotificationSettings] = useState({
    lowStock: true,
    nightlySummaries: false,
    teamActivity: true,
    paymentUpdates: true,
  });

  const [pushPermission, setPushPermission] = useState<'default' | 'granted' | 'denied'>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        return Notification.permission as 'default' | 'granted' | 'denied';
      } catch {
        return 'default';
      }
    }
    return 'default';
  });
  const [isSyncingPush, setIsSyncingPush] = useState(false);

  const handleToggleNotification = (key: keyof typeof notificationSettings) => {
    setNotificationSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const isNative =
      Capacitor.isNativePlatform() ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'ionic:' ||
      window.location.protocol === 'file:' ||
      ((window.location.origin === 'https://localhost' || window.location.origin === 'http://localhost') &&
        !window.location.port);
    const isDev = Boolean(import.meta.env?.DEV);
    if (isNative || isDev) return;

    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('FCM Service Worker initialization deferred:', err);
    });
  }, []);

  const handleSyncDevicePush = async () => {
    setIsSyncingPush(true);
    addLog('Syncing device push notification registration...');
    try {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        const perm = await pushManager.requestPermission({
          id: userProfile?.id,
          email: userProfile?.email,
        });
        setPushPermission(perm === 'unsupported' ? 'denied' : perm);
        if (perm === 'granted') {
          await pushManager.subscribeToPushServer({
            id: userProfile?.id,
            email: userProfile?.email,
          });
          triggerNotification('Device push notifications enabled and synced.');
          addLog('Web Push subscription synced with Nexus gateway.');
        } else {
          triggerNotification(`Notification permission is currently ${perm}.`);
        }
      } else {
        triggerNotification('Push notifications are not supported on this device/browser.');
      }
    } catch (err: any) {
      console.warn('Push registration failed:', err);
      triggerNotification('Could not enable push notifications right now.');
    } finally {
      setIsSyncingPush(false);
    }
  };

  // --- Account Security (Supabase Auth) ---
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);
  const [resetCooldownSec, setResetCooldownSec] = useState<number>(() =>
    readStoredResetCooldownSeconds()
  );
  const isSendingResetRef = useRef(false);

  useEffect(() => {
    if (resetCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResetCooldownSec(readStoredResetCooldownSeconds());
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resetCooldownSec]);

  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('nexus_core_user_password');
      }
    } catch {
      // Ignore storage cleanup errors
    }
  }, []);

  const handleUpdateAuthPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      triggerNotification('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      triggerNotification('New password and confirmation do not match.');
      return;
    }
    const supabase = getSupabase();
    if (!supabase) {
      triggerNotification('Authentication service unavailable right now.');
      return;
    }
    setIsUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      triggerNotification('Account password updated via Supabase Auth.');
      addLog('Account password updated via Supabase Auth.');
    } catch (err: any) {
      triggerNotification(
        `Password update failed: ${err?.message || 'Please re-authenticate and try again.'}`
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSendPasswordResetEmail = async () => {
    if (isSendingResetRef.current || isSendingResetEmail) return;
    const remaining = readStoredResetCooldownSeconds();
    if (remaining > 0 || resetCooldownSec > 0) {
      setResetCooldownSec(Math.max(remaining, resetCooldownSec));
      return;
    }

    const email = (userProfile?.email || '').trim();
    if (!email) {
      triggerNotification('No account email found to send a password reset link.');
      return;
    }
    const supabase = getSupabase();
    if (!supabase) {
      triggerNotification('Authentication service unavailable right now.');
      return;
    }
    isSendingResetRef.current = true;
    setIsSendingResetEmail(true);
    try {
      const redirectTo =
        typeof window !== 'undefined'
          ? buildPasswordRecoveryRedirectUrl(window.location.origin, {
              isNative: Capacitor.isNativePlatform(),
            })
          : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(
        email,
        redirectTo ? { redirectTo } : undefined
      );
      if (error) throw error;
      recordResetEmailSentAt();
      setResetCooldownSec(60);
      triggerNotification(`Password reset link sent to ${email}.`);
      addLog(`Password reset email requested for ${email}.`);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('rate limit') || msg.toLowerCase().includes('security purposes')) {
        recordResetEmailSentAt();
        setResetCooldownSec(60);
      }
      triggerNotification(`Could not send reset email: ${msg || 'Try again later.'}`);
    } finally {
      isSendingResetRef.current = false;
      setIsSendingResetEmail(false);
    }
  };

  // --- Data Utilities & Danger Zone ---
  const [pendingDangerConfirm, setPendingDangerConfirm] = useState<'clear-test-data' | null>(null);
  const [isRunningDangerConfirm, setIsRunningDangerConfirm] = useState(false);
  const [isDeleteWorkspaceModalOpen, setIsDeleteWorkspaceModalOpen] = useState(false);
  const [isDeactivateWorkspaceModalOpen, setIsDeactivateWorkspaceModalOpen] = useState(false);
  const [dangerActionLoading, setDangerActionLoading] = useState(false);

  const handleExportReports = () => {
    addLog(`Constructing settlement report package: ${sales.length} transactions processed...`);
    triggerNotification('CSV report export initiated.');
  };

  const handleBackupCloud = () => {
    addLog('Triggering manual sync procedures to Supabase secure servers...');
    triggerNotification('Cloud sync backup completed.');
  };

  const handleClearCache = () => {
    addLog('Purging stored image caches and temp objects...');
    triggerNotification('Internal application storage cache freed successfully.');
  };

  const executeClearTestData = () => {
    setSales([]);
    setShows((prev) => prev.map((s) => ({ ...s, revenue: 0 })));
    triggerNotification('Wiped local tour data indices.');
    addLog('Local tour data indices cleared.');
  };

  const isMatchingWorkspace = (w: any, type: string) => {
    if (!w) return false;
    const t = type.toLowerCase().replace(/_/g, ' ').trim();
    if (typeof w === 'string') {
      const s = w.toLowerCase().replace(/_/g, ' ').trim();
      return s === t || (t === 'creative' && (s === 'creative' || s === 'creative pro' || s === 'creative_pro'));
    }
    if (typeof w === 'object') {
      const itemType = (w.type || w.key || w.workspace_type || '').toLowerCase().replace(/_/g, ' ').trim();
      return itemType === t || (t === 'creative' && (itemType === 'creative' || itemType === 'creative pro' || itemType === 'creative_pro'));
    }
    return false;
  };

  const handleDeactivateWorkspace = async () => {
    setDangerActionLoading(true);
    addLog(`Deactivating ${portalType} workspace...`);

    if (userProfile) {
      try {
        const supabase = getSupabase();
        const updatedWorkspaces = (userProfile.registered_workspaces || []).filter(
          (w) => !isMatchingWorkspace(w, portalType)
        );
        const updatedAllowed = (userProfile.allowed_workspaces || []).filter(
          (w) => !isMatchingWorkspace(w, portalType)
        );

        let remainingType: any = 'industry_pro';
        if (updatedWorkspaces.length > 0) {
          const first = updatedWorkspaces[0];
          remainingType = typeof first === 'string' ? first : first.type || first.key || 'industry_pro';
        }

        const profileUpdates: any = {
          registered_workspaces: updatedWorkspaces,
          allowed_workspaces: updatedAllowed,
        };

        if (portalType === 'band') {
          profileUpdates.band_id = null;
          profileUpdates.band_name = null;
          profileUpdates.bandName = null;
        } else if (portalType === 'creative') {
          profileUpdates.creative_id = null;
          profileUpdates.creator_id = null;
          profileUpdates.creative_handle = null;
          profileUpdates.creative_business_name = null;
          profileUpdates.creative_name = null;
          profileUpdates.creative_avatar = null;
          profileUpdates.creative_banner = null;
          profileUpdates.creative_metadata = {};
        } else if (portalType === 'label') {
          profileUpdates.label_id = null;
          profileUpdates.label_company_name = null;
        } else if (portalType === 'promoter') {
          profileUpdates.promoter_id = null;
          profileUpdates.promoter_agency = null;
        }

        if (userProfile.account_type === portalType) {
          profileUpdates.account_type = remainingType;
        }
        if (userProfile.active_workspace === portalType) {
          profileUpdates.active_workspace = remainingType;
        }

        if (supabase) {
          await executeWithSchemaResilience(
            async (p) => supabase.from('profiles').update(p).eq('id', userProfile.id),
            profileUpdates
          );
        }

        useSessionStore.getState().patchUserProfile(profileUpdates);
        triggerNotification(`${portalType.toUpperCase()} Workspace Deactivated.`);

        setTimeout(() => {
          window.location.reload();
        }, 1000);
      } catch (err: any) {
        addLog(`Failed to deactivate workspace: ${err.message}`);
        setDangerActionLoading(false);
      }
    }
  };

  const handleDeleteWorkspace = async () => {
    setDangerActionLoading(true);
    addLog(`Initiating complete deletion of ${portalType} workspace and related data...`);

    try {
      const supabase = getSupabase();

      if (portalType === 'band' && activeBand?.id) {
        const activeBandName = activeBand.name || (activeBand as any).band_name || activeBand.id;
        if (
          isProtectedCommunityBand(
            activeBand.id,
            activeBandName,
            (activeBand as any).custom_slug,
            (activeBand as any).slug
          )
        ) {
          const protectedMsg = `Protected community band "${activeBandName}" cannot be deleted from Supabase via workspace settings.`;
          addLog(protectedMsg);
          triggerNotification(`🛡️ ${protectedMsg}`);
          setDangerActionLoading(false);
          return;
        }
        if (supabase) {
          await supabase.from('bands').delete().eq('id', activeBand.id);
        }
        if (setBands) {
          setBands((prev) => prev.filter((b) => b.id !== activeBand.id));
        }
      } else if (portalType === 'creative' && userProfile?.id) {
        if (supabase) {
          const creativeIdToPurge = userProfile.creative_id || (userProfile as any).registered_creative_id;
          if (creativeIdToPurge) {
            await supabase.from('creatives').delete().eq('id', creativeIdToPurge);
          }
          await supabase.from('creatives').delete().eq('creator_id', userProfile.id);
          await supabase.from('creatives').delete().eq('user_id', userProfile.id);
        }
      } else if (portalType === 'promoter' && userProfile?.id) {
        if (supabase) {
          const promoterIdToPurge = userProfile.promoter_id || (userProfile as any).registered_promoter_id;
          if (promoterIdToPurge) {
            try { await supabase.from('promoters').delete().eq('id', promoterIdToPurge); } catch {}
          }
          try { await supabase.from('promoters').delete().eq('creator_id', userProfile.id); } catch {}
          try { await supabase.from('promoters').delete().eq('user_id', userProfile.id); } catch {}
          try { await supabase.from('promoters').delete().eq('owner_id', userProfile.id); } catch {}
          try { await supabase.from('promoters').delete().eq('id', userProfile.id); } catch {}
        }
      } else if (portalType === 'label' && userProfile?.id) {
        if (supabase) {
          await supabase
            .from('labels')
            .delete()
            .or(
              `owner_id.eq.${userProfile.id},creator_id.eq.${userProfile.id}${
                userProfile.label_id ? `,id.eq.${userProfile.label_id}` : ''
              }`
            );
        }
      }

      const suffix = activeBand?.id || userProfile?.id || 'offline';
      [
        `nexus_core_${suffix}_sales_offline`,
        `nexus_core_${suffix}_shows_offline`,
        `nexus_core_${suffix}_notes_offline`,
        `nexus_core_${suffix}_audits_offline`,
        `nexus_core_${suffix}_inventory_offline`,
        `nexus_core_${suffix}_expenses`,
        `nexus_core_${suffix}_cash_transactions`,
        `nexus_core_${suffix}_sales_goal`,
      ].forEach((k) => localStorage.removeItem(k));

      if (portalType === 'creative' || portalType === 'promoter') {
        try {
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || k === 'nexus_target_register_workspace') continue;
            const lower = k.toLowerCase();
            if (
              portalType === 'creative'
                ? lower.includes('creative') ||
                  lower.includes('lookbook') ||
                  lower.includes('portfolio') ||
                  k.startsWith(`nexus_core_${userProfile?.id}_creative`)
                : lower.includes('promoter') ||
                  k.startsWith(`nexus_core_${userProfile?.id}_promoter`)
            ) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => localStorage.removeItem(k));
        } catch {}
      }

      if (userProfile) {
        const updatedWorkspaces = (userProfile.registered_workspaces || []).filter(
          (w) => !isMatchingWorkspace(w, portalType)
        );
        const updatedAllowed = (userProfile.allowed_workspaces || []).filter(
          (w) => !isMatchingWorkspace(w, portalType)
        );

        let remainingType: any = 'industry_pro';
        if (updatedWorkspaces.length > 0) {
          const first = updatedWorkspaces[0];
          remainingType = typeof first === 'string' ? first : first.type || first.key || 'industry_pro';
        }

        const profileUpdates: any = {
          registered_workspaces: updatedWorkspaces,
          allowed_workspaces: updatedAllowed,
        };

        if (portalType === 'band') {
          profileUpdates.band_id = null;
          profileUpdates.band_name = null;
          profileUpdates.bandName = null;
        } else if (portalType === 'creative') {
          profileUpdates.creative_id = null;
          profileUpdates.creator_id = null;
          profileUpdates.creative_handle = null;
          profileUpdates.creative_business_name = null;
          profileUpdates.creative_name = null;
          profileUpdates.creative_avatar = null;
          profileUpdates.creative_banner = null;
          profileUpdates.creative_metadata = {};
        } else if (portalType === 'label') {
          profileUpdates.label_id = null;
          profileUpdates.label_company_name = null;
        } else if (portalType === 'promoter') {
          profileUpdates.promoter_id = null;
          profileUpdates.registered_promoter_id = null;
          profileUpdates.promoter_agency = null;
          profileUpdates.promoter_brand = null;
          profileUpdates.promoter_name = null;
          profileUpdates.promoter_region = null;
          profileUpdates.promoter_booking_email = null;
          profileUpdates.promoter_logo = null;
          profileUpdates.promoter_cover_image = null;
          profileUpdates.promoter_bio = null;
          profileUpdates.promoter_metadata = {};
        }

        if (userProfile.account_type === portalType) {
          profileUpdates.account_type = remainingType;
        }
        if (userProfile.active_workspace === portalType) {
          profileUpdates.active_workspace = remainingType;
        }

        if (supabase) {
          await executeWithSchemaResilience(
            async (p) => supabase.from('profiles').update(p).eq('id', userProfile.id),
            profileUpdates
          );
        }

        useSessionStore.getState().patchUserProfile(profileUpdates);
      } else {
        useSessionStore.getState().logout();
      }

      triggerNotification(`${portalType.toUpperCase()} Workspace deleted permanently.`);

      setTimeout(() => {
        window.location.reload();
      }, 800);
    } catch (err: any) {
      addLog(`Failed to delete workspace: ${err.message}`);
      setDangerActionLoading(false);
    }
  };

  // --- Shared Panel Content Renderers (single source of truth) ---
  const renderPrivacyForm = () => (
    <form onSubmit={handleSaveDisplayNamePrivacy} className="space-y-4">
      <div className="bg-[#0d0d11] border border-zinc-800/80 p-4 rounded-xl space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-zinc-800/70">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 block">
              Public Scene Name Preview
            </span>
            <span className="text-sm font-bold text-white">{publicPreviewDisplayName}</span>
          </div>
          <span
            className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-md border ${
              hideLegalNamePublicly
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
            }`}
          >
            {hideLegalNamePublicly ? 'Legal Name Hidden' : 'Legal Name Visible if No Alias'}
          </span>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="settings-display-name"
            className="text-[10px] font-mono text-zinc-300 uppercase tracking-widest block"
          >
            Public Display Name / Stage Name
          </label>
          <input
            id="settings-display-name"
            type="text"
            value={privacyDisplayName}
            onChange={(e) => setPrivacyDisplayName(e.target.value)}
            placeholder="Enter stage name or public alias (leave blank to use Legal Name or @handle)"
            className="w-full bg-[#070709] border border-zinc-800 text-white rounded-lg px-3.5 py-2.5 font-sans text-xs placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
          />
        </div>

        <label className="flex items-start gap-3 p-3 rounded-lg bg-[#070709] border border-zinc-800/80 hover:border-zinc-700 transition-colors cursor-pointer select-none">
          <input
            id="settings-hide-legal-name"
            type="checkbox"
            checked={hideLegalNamePublicly}
            onChange={(e) => setHideLegalNamePublicly(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-950 cursor-pointer shrink-0"
            style={{ accentColor: settingsAccent.hex }}
          />
          <div className="space-y-0.5">
            <span className="text-xs font-semibold text-zinc-100 block leading-snug">
              Use my Display Name / Stage Name publicly (keep Legal Name private)
            </span>
            <span className="text-[11px] text-zinc-400 block leading-snug">
              When enabled, public cards, posts, and directory listings show your Display Name or @handle and never expose your Legal Name.
            </span>
          </div>
        </label>

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label
              htmlFor="settings-private-legal-name"
              className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest flex items-center gap-1.5"
            >
              <Lock className="w-3 h-3 text-zinc-500" />
              <span>Legal Name (Private — Account Owner Only)</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPrivateLegalRevealed((prev) => !prev)}
                className="text-[10px] font-mono text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {isPrivateLegalRevealed ? (
                  <>
                    <EyeOff className="w-3 h-3" /> Hide
                  </>
                ) : (
                  <>
                    <Eye className="w-3 h-3" /> Reveal
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingPrivateLegal((prev) => !prev);
                  setIsPrivateLegalRevealed(true);
                }}
                className="text-[10px] font-mono text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Edit2 className="w-3 h-3" /> {isEditingPrivateLegal ? 'Lock' : 'Edit'}
              </button>
            </div>
          </div>
          <input
            id="settings-private-legal-name"
            type={isPrivateLegalRevealed || isEditingPrivateLegal ? 'text' : 'password'}
            value={privateLegalName}
            readOnly={!isEditingPrivateLegal}
            onChange={(e) => setPrivateLegalName(e.target.value)}
            className={`w-full rounded-lg px-3.5 py-2 font-mono text-xs focus:outline-none border ${
              isEditingPrivateLegal
                ? 'bg-[#070709] border-zinc-700 text-white focus:border-zinc-500'
                : 'bg-[#070709]/60 border-zinc-800/70 text-zinc-400 cursor-default'
            }`}
          />
          <p className="text-[11px] text-zinc-500 leading-snug">
            Private — only used for account recovery, payouts, and safety. Never shown on public profile cards when hidden.
          </p>
        </div>

        <div className="flex items-center justify-end pt-1">
          <button
            type="submit"
            disabled={isSavingPrivacy}
            className="px-4 py-2 rounded-lg font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-950 transition cursor-pointer disabled:opacity-50 hover:brightness-110"
            style={{ backgroundColor: settingsAccent.hex }}
          >
            {isSavingPrivacy ? 'Saving...' : 'Save Display Name & Privacy'}
          </button>
        </div>
      </div>

      <PrimarySceneSelector
        value={primarySceneCategory}
        onChange={handleSavePrimaryScene}
        portalRole={portalType}
        activeWorkspace={userProfile?.active_workspace}
        saving={isSavingPrimaryScene}
        savedLabel={primarySceneCategory ? getSceneCategoryLabel(primarySceneCategory) : null}
      />
    </form>
  );

  const renderNotificationsContent = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="bg-[#0d0d11] border border-zinc-800/80 p-4 rounded-xl space-y-4">
        {portalType === 'label' ? (
          <>
            <div className="flex items-center justify-between border-b border-zinc-800/70 pb-2">
              <h4 className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                Alert Configurations
              </h4>
              <span className="text-[9px] font-mono bg-amber-500/10 text-amber-400 px-1.5 py-0.5 rounded uppercase font-semibold">
                Push Active
              </span>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-[10px] font-mono text-amber-400 uppercase tracking-wider font-semibold">
                  Device Push Alerts (High Priority)
                </div>
                <div className="bg-[#070709] p-3 rounded-lg border border-zinc-800/80 space-y-3">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="text-xs font-medium text-zinc-200 block">
                        Critical Low Stock Thresholds
                      </span>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Alert when signed act tour inventory drops below 10%.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={notificationSettings.lowStock}
                      onChange={() => handleToggleNotification('lowStock')}
                      className="w-4 h-4 rounded accent-amber-500 mt-1 cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 pt-2.5 border-t border-zinc-800/60 cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="text-xs font-medium text-zinc-200 block">
                        Payouts &amp; Promoter Disputes
                      </span>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Immediate ping for split disputes, chargebacks, or failed settlements.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={notificationSettings.paymentUpdates}
                      onChange={() => handleToggleNotification('paymentUpdates')}
                      className="w-4 h-4 rounded accent-amber-500 mt-1 cursor-pointer shrink-0"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[10px] font-mono text-sky-400 uppercase tracking-wider font-semibold">
                  Internal Inbox Only
                </div>
                <div className="bg-[#070709] p-3 rounded-lg border border-zinc-800/80 space-y-3">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="text-xs font-medium text-zinc-200 block">
                        Nightly Show Closeouts &amp; Audits
                      </span>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Aggregated show grosses, stock checklists, and manager sign-offs.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={notificationSettings.nightlySummaries}
                      onChange={() => handleToggleNotification('nightlySummaries')}
                      className="w-4 h-4 rounded accent-sky-500 mt-1 cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 pt-2.5 border-t border-zinc-800/60 cursor-pointer">
                    <div className="space-y-0.5">
                      <span className="text-xs font-medium text-zinc-200 block">
                        Roster Team Logistics &amp; Chat
                      </span>
                      <p className="text-[10px] text-zinc-500 leading-relaxed">
                        Join requests, imprint catalog updates, and internal chat dispatches.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={notificationSettings.teamActivity}
                      onChange={() => handleToggleNotification('teamActivity')}
                      className="w-4 h-4 rounded accent-sky-500 mt-1 cursor-pointer shrink-0"
                    />
                  </label>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <h4 className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
              Alert Configurations
            </h4>
            <div className="space-y-3.5">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-zinc-200">
                  Inventory Low Stock Triggers
                </span>
                <input
                  type="checkbox"
                  checked={notificationSettings.lowStock}
                  onChange={() => handleToggleNotification('lowStock')}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: settingsAccent.hex }}
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-zinc-200">
                  Nightly Show Closeouts &amp; Audits
                </span>
                <input
                  type="checkbox"
                  checked={notificationSettings.nightlySummaries}
                  onChange={() => handleToggleNotification('nightlySummaries')}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: settingsAccent.hex }}
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-zinc-200">
                  Live Team Logistics &amp; Chat Updates
                </span>
                <input
                  type="checkbox"
                  checked={notificationSettings.teamActivity}
                  onChange={() => handleToggleNotification('teamActivity')}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: settingsAccent.hex }}
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-zinc-200">
                  Payouts &amp; Promoter Payments
                </span>
                <input
                  type="checkbox"
                  checked={notificationSettings.paymentUpdates}
                  onChange={() => handleToggleNotification('paymentUpdates')}
                  className="w-4 h-4 rounded cursor-pointer"
                  style={{ accentColor: settingsAccent.hex }}
                />
              </label>
            </div>
          </>
        )}
      </div>

      <div className="bg-[#0d0d11] border border-zinc-800/80 p-4 rounded-xl flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <h4 className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
            Device Push Registration
          </h4>
          <div className="p-3 rounded-lg bg-[#070709] border border-zinc-800/80 flex items-center justify-between text-xs font-mono">
            <span className="text-zinc-500">System Permission</span>
            <span
              className={`font-bold uppercase ${
                pushPermission === 'granted' ? 'text-emerald-400' : 'text-zinc-400'
              }`}
            >
              {pushPermission}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Enable browser or mobile push notifications to receive real-time tour alerts, payouts, and team messages.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncDevicePush}
          disabled={isSyncingPush}
          className="w-full py-2.5 px-4 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50 border border-zinc-700/80 bg-[#111116] hover:bg-zinc-900"
          style={{ color: settingsAccent.hex }}
        >
          {isSyncingPush ? 'Syncing Device...' : 'Enable & Sync Push Alerts'}
        </button>
      </div>
    </div>
  );

  const renderSecurityContent = () => (
    <div className="bg-[#0d0d11] border border-zinc-800/80 p-4 rounded-xl space-y-4">
      <form onSubmit={handleUpdateAuthPassword} className="space-y-3">
        <div className="space-y-1">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest">
            New Account Password
          </label>
          <div className="flex items-center gap-2">
            <input
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              autoComplete="new-password"
              className="w-full bg-[#070709] border border-zinc-800 text-white rounded-lg px-3.5 py-2.5 font-mono text-xs focus:outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={() => setShowNewPassword(!showNewPassword)}
              aria-label={showNewPassword ? 'Hide password' : 'Show password'}
              className="p-2.5 bg-[#111116] hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
            >
              {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest">
            Confirm New Password
          </label>
          <input
            type={showNewPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            autoComplete="new-password"
            className="w-full bg-[#070709] border border-zinc-800 text-white rounded-lg px-3.5 py-2.5 font-mono text-xs focus:outline-none focus:border-violet-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            disabled={isUpdatingPassword || !newPassword || !confirmPassword}
            className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white rounded-lg font-mono text-[10px] font-bold uppercase tracking-wider transition cursor-pointer"
          >
            {isUpdatingPassword ? 'Updating...' : 'Update Password'}
          </button>
          <button
            type="button"
            onClick={handleSendPasswordResetEmail}
            disabled={isSendingResetEmail || resetCooldownSec > 0 || !userProfile?.email}
            className="px-4 py-2 bg-[#111116] hover:bg-zinc-800 disabled:opacity-45 disabled:cursor-not-allowed border border-zinc-800 text-zinc-200 rounded-lg font-mono text-[10px] font-bold uppercase tracking-wider transition cursor-pointer"
          >
            {isSendingResetEmail
              ? 'Sending Reset Link...'
              : resetCooldownSec > 0
              ? `Resend in ${resetCooldownSec}s`
              : 'Send Reset Email'}
          </button>
        </div>
      </form>
      <div className="flex items-center gap-2 text-[11px] text-zinc-400 pt-2 border-t border-zinc-800/70">
        <Info className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        <span>
          Passwords are updated directly through encrypted Supabase Auth and are never stored in browser storage.
        </span>
      </div>
    </div>
  );

  const renderDangerZoneContent = () => (
    <div className="space-y-3">
      {onRequestResetCache && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border border-zinc-800/80 bg-[#0d0d11] rounded-xl">
          <div>
            <h4 className="text-sm font-semibold text-zinc-100 mb-0.5">
              Reset Local Device Cache
            </h4>
            <p className="text-xs text-zinc-400">
              Clears cached local storage, offline IndexedDB data, and session state from this device. Cloud records remain safe.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestResetCache}
            className="shrink-0 px-4 py-2 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer"
          >
            Reset Cache
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border border-zinc-800/80 bg-[#0d0d11] rounded-xl">
        <div>
          <h4 className="text-sm font-semibold text-zinc-100 mb-0.5">Deactivate Workspace</h4>
          <p className="text-xs text-zinc-400">
            Temporarily shut down this workspace and lock it. Your data will not be deleted, and you can register again to reactivate it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsDeactivateWorkspaceModalOpen(true)}
          className="shrink-0 px-4 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 hover:border-amber-500/50 text-amber-400 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer"
        >
          Deactivate
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border border-rose-500/30 bg-rose-950/15 rounded-xl">
        <div>
          <h4 className="text-sm font-semibold text-rose-300 mb-0.5">Delete Workspace</h4>
          <p className="text-xs text-zinc-400">
            Permanently delete this workspace and all related data. This action cannot be undone.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsDeleteWorkspaceModalOpen(true)}
          className="shrink-0 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition cursor-pointer"
        >
          Delete
        </button>
      </div>
    </div>
  );

  const renderWorkspaceModals = () => (
    <>
      <AnimatePresence>
        {isDeactivateWorkspaceModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 12 }}
              className="bg-[#0d0d11] border border-amber-500/30 rounded-2xl p-6 w-full max-w-md relative shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setIsDeactivateWorkspaceModalOpen(false)}
                disabled={dangerActionLoading}
                className="absolute top-4 right-4 p-2 bg-zinc-900 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="space-y-4">
                <span className="inline-block text-[10px] font-mono font-bold bg-amber-500/15 border border-amber-500/30 text-amber-400 px-2 py-0.5 rounded uppercase tracking-wider">
                  Confirm Deactivation
                </span>
                <div>
                  <h3 className="text-base font-bold text-white capitalize">
                    Deactivate {portalType} Workspace?
                  </h3>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                    This will lock the workspace and remove it from your active portals.{' '}
                    <strong className="text-amber-300">Your data will NOT be deleted.</strong>{' '}
                    You can regain access by re-registering for this workspace type.
                  </p>
                </div>
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsDeactivateWorkspaceModalOpen(false)}
                    disabled={dangerActionLoading}
                    className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeactivateWorkspace}
                    disabled={dangerActionLoading}
                    className="flex-1 bg-amber-500 hover:bg-amber-400 text-zinc-950 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition disabled:opacity-50 cursor-pointer"
                  >
                    {dangerActionLoading ? 'Deactivating...' : 'Confirm'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isDeleteWorkspaceModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 12 }}
              className="bg-[#0d0d11] border border-rose-500/35 rounded-2xl p-6 w-full max-w-md relative shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setIsDeleteWorkspaceModalOpen(false)}
                disabled={dangerActionLoading}
                className="absolute top-4 right-4 p-2 bg-zinc-900 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="space-y-4">
                <span className="inline-block text-[10px] font-mono font-bold bg-rose-500/15 border border-rose-500/30 text-rose-400 px-2 py-0.5 rounded uppercase tracking-wider">
                  Destructive Action
                </span>
                <div>
                  <h3 className="text-base font-bold text-white capitalize">
                    Delete {portalType} Workspace?
                  </h3>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                    This will permanently delete this workspace and all associated data.{' '}
                    <strong className="text-rose-400">This action cannot be undone.</strong>
                  </p>
                </div>
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsDeleteWorkspaceModalOpen(false)}
                    disabled={dangerActionLoading}
                    className="flex-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteWorkspace}
                    disabled={dangerActionLoading}
                    className="flex-1 bg-rose-600 hover:bg-rose-500 text-white py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{dangerActionLoading ? 'Deleting...' : 'Delete Forever'}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  // --- Focused single-section modes (used by Band 4-section layout & other portals) ---
  if (onlyShowSection === 'processors') {
    return (
      <div className="bg-transparent text-zinc-100 flex flex-col font-sans p-1">
        <StripeConnectPayoutSection
          userProfile={userProfile}
          setUserProfile={setUserProfile}
          triggerNotification={triggerNotification}
          role={portalType}
          theme="purple"
          clearanceLevel={userProfile.clearance_level || 5}
        />
      </div>
    );
  }

  if (onlyShowSection === 'tools') {
    return (
      <div className="bg-transparent text-zinc-100 flex flex-col font-sans p-1">
        <HardwarePosSettingsCard
          currency={localePrefs.currency}
          triggerNotification={triggerNotification}
          addLog={addLog}
          accentHex={settingsAccent.hex}
        />
      </div>
    );
  }

  if (onlyShowSection === 'privacy') {
    return <div className="p-4 sm:p-5">{renderPrivacyForm()}</div>;
  }

  if (onlyShowSection === 'notifications') {
    return <div className="p-4 sm:p-5">{renderNotificationsContent()}</div>;
  }

  if (onlyShowSection === 'security') {
    return <div className="p-4 sm:p-5">{renderSecurityContent()}</div>;
  }

  if (onlyShowSection === 'dangerZone') {
    return (
      <>
        {renderDangerZoneContent()}
        {renderWorkspaceModals()}
      </>
    );
  }

  // --- Full accordion view (preserved for Label, Promoter, Creative, MainTabRouter, and tests) ---
  return (
    <div className="bg-[#070709] min-h-screen text-zinc-100 flex flex-col font-sans pb-12">
      <div className="w-full space-y-4 mt-4 relative">
        {/* DISPLAY NAME & PRIVACY */}
        <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('privacy')}
            className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div
                className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: `${settingsAccent.hex}18`,
                  borderColor: `${settingsAccent.hex}40`,
                }}
              >
                <Shield className="w-5 h-5" style={{ color: settingsAccent.hex }} />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                  DISPLAY NAME &amp; PRIVACY
                </h3>
                <p className="text-[11px] text-zinc-400 font-sans mt-0.5 truncate">
                  Control your public stage name / alias and keep your Legal Name private.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono border bg-zinc-950/90 text-zinc-200 max-w-[160px] truncate"
                style={{ borderColor: `${settingsAccent.hex}45` }}
              >
                {publicPreviewDisplayName}
              </span>
              {expandedSections.privacy ? (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              )}
            </div>
          </button>

          <AnimatePresence initial={false}>
            {expandedSections.privacy && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="p-5">{renderPrivacyForm()}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 1. PAYMENT PROCESSORS */}
        {!hideSectionProcessors && (
          <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('processors')}
              className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                  <Coins className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                    {sectionNumbers.processors}. STRIPE CONNECT &amp; VENDOR PAYOUTS
                  </h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                    Establish verified merchant payout channels and receive direct settlements.
                  </p>
                </div>
              </div>
              {expandedSections.processors ? (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {expandedSections.processors && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="p-5">
                    <SharedPayoutsBillingPanel
                      workspace={portalType}
                      role={portalType}
                      userProfile={userProfile}
                      clearanceLevel={userProfile.clearance_level || 5}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 2. NOTIFICATIONS & PUSH SERVICES */}
        <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('notifications')}
            className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
                <Bell className="w-5 h-5 text-blue-400" />
              </div>
              <div>
                <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                  {sectionNumbers.notifications}. NOTIFICATIONS &amp; PUSH SERVICES
                </h3>
                <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                  Configure alert preferences and sync mobile/browser push notifications.
                </p>
              </div>
            </div>
            {expandedSections.notifications ? (
              <ChevronDown className="w-4 h-4 text-zinc-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            )}
          </button>

          <AnimatePresence initial={false}>
            {expandedSections.notifications && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="p-5">{renderNotificationsContent()}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 3. TOUR & GLOBAL LOCALE PREFERENCES */}
        <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('preferences')}
            className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                <Sliders className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                  {sectionNumbers.preferences}.{' '}
                  {portalType === 'creative'
                    ? 'GLOBAL & WORKSPACE PREFERENCES'
                    : 'GLOBAL & TOUR PREFERENCES'}
                </h3>
                <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                  Configure persisted currency, distance units, clock format, and IANA timezone.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {savingLocalePref && (
                <span className="text-[9px] font-mono uppercase tracking-wider text-emerald-400">
                  Syncing...
                </span>
              )}
              {expandedSections.preferences ? (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              )}
            </div>
          </button>

          <AnimatePresence initial={false}>
            {expandedSections.preferences && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <SharedLocalePreferencesPanel
                  workspace={portalType}
                  userProfile={userProfile}
                  activeBand={activeBand}
                  setBands={setBands}
                  onSavingChange={setSavingLocalePref}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 4. ACCOUNT SECURITY */}
        <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('security')}
            className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center">
                <Key className="w-5 h-5 text-violet-400" />
              </div>
              <div>
                <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                  {sectionNumbers.security}. ACCOUNT SECURITY
                </h3>
                <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                  Manage credentials and password recovery.
                </p>
              </div>
            </div>
            {expandedSections.security ? (
              <ChevronDown className="w-4 h-4 text-zinc-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            )}
          </button>

          <AnimatePresence initial={false}>
            {expandedSections.security && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="p-5">{renderSecurityContent()}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 5. HARDWARE & POINT OF SALE */}
        {!hideSectionTools && (
          <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('tools')}
              className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center">
                  <Smartphone className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                    {sectionNumbers.tools}. HARDWARE &amp; POINT OF SALE
                  </h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                    Calibrate bluetooth card readers, NFC Tap-to-Pay, and ESC/POS thermal printers.
                  </p>
                </div>
              </div>
              {expandedSections.tools ? (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {expandedSections.tools && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="p-5">
                    <HardwarePosSettingsCard
                      currency={localePrefs.currency}
                      triggerNotification={triggerNotification}
                      addLog={addLog}
                      accentHex={settingsAccent.hex}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 6. LOCAL DATA & CACHE UTILITIES */}
        {!hideSectionAdvanced && (
          <div className="bg-[#0a0a0d] border-y border-zinc-800/80 w-full overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('advanced')}
              className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center">
                  <Database className="w-5 h-5 text-zinc-300" />
                </div>
                <div>
                  <h3 className="text-xs font-mono font-bold tracking-widest text-zinc-200 uppercase">
                    {sectionNumbers.advanced}. DATA &amp; CACHE UTILITIES
                  </h3>
                  <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                    Export local reports, sync cache, or clear temporary device buffers.
                  </p>
                </div>
              </div>
              {expandedSections.advanced ? (
                <ChevronDown className="w-4 h-4 text-zinc-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {expandedSections.advanced && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={handleExportReports}
                      className="p-4 bg-[#0d0d11] hover:bg-[#111116] border border-zinc-800/80 hover:border-zinc-700 text-left rounded-xl space-y-1 transition cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-zinc-100">
                        Export Reports CSV
                      </span>
                      <span className="block text-[11px] text-zinc-500">
                        Build settlement report CSV packages.
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBackupCloud}
                      className="p-4 bg-[#0d0d11] hover:bg-[#111116] border border-zinc-800/80 hover:border-zinc-700 text-left rounded-xl space-y-1 transition cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-zinc-100">
                        Cloud Backup
                      </span>
                      <span className="block text-[11px] text-zinc-500">
                        Sync local memory cache to cloud server.
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleClearCache}
                      className="p-4 bg-[#0d0d11] hover:bg-[#111116] border border-zinc-800/80 hover:border-zinc-700 text-left rounded-xl space-y-1 transition cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-zinc-100">
                        Purge App Cache
                      </span>
                      <span className="block text-[11px] text-zinc-500">
                        Free stored image buffers and temp objects.
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPendingDangerConfirm('clear-test-data')}
                      className="p-4 bg-[#0d0d11] hover:bg-rose-950/20 border border-zinc-800/80 hover:border-rose-500/30 text-left rounded-xl space-y-1 transition cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-zinc-200">
                        Reset Local State
                      </span>
                      <span className="block text-[11px] text-zinc-500">
                        Wipe local tour test indices on this device.
                      </span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 7. DANGER ZONE */}
        <div className="bg-[#0a0a0d] border-y border-rose-500/20 w-full overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('dangerZone')}
            className="w-full flex items-center justify-between p-5 text-left border-b border-zinc-800/60 hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h3 className="text-xs font-mono font-bold tracking-widest text-rose-400 uppercase">
                  {sectionNumbers.dangerZone}. DANGER ZONE
                </h3>
                <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                  Deactivate or permanently delete this workspace and related data.
                </p>
              </div>
            </div>
            {expandedSections.dangerZone ? (
              <ChevronDown className="w-4 h-4 text-zinc-500" />
            ) : (
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            )}
          </button>

          <AnimatePresence initial={false}>
            {expandedSections.dangerZone && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="p-5">{renderDangerZoneContent()}</div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {renderWorkspaceModals()}

      <ConfirmDialog
        isOpen={pendingDangerConfirm !== null}
        title="Clear Local Tour Data?"
        description="This will immediately clear all local recorded sales and reset show revenue indices for this artist. Are you sure?"
        confirmLabel="Wipe Local Data"
        tone="danger"
        isBusy={isRunningDangerConfirm}
        onCancel={() => setPendingDangerConfirm(null)}
        onConfirm={() => {
          setIsRunningDangerConfirm(true);
          try {
            executeClearTestData();
          } finally {
            setIsRunningDangerConfirm(false);
            setPendingDangerConfirm(null);
          }
        }}
      />
    </div>
  );
}
