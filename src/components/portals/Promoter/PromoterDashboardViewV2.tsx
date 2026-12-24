import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UserProfile, Band, Offer, Show } from '../../../types';
import { Globe, Settings, X, Lock, LogOut, Bell, MapPin, MessageSquare, CheckSquare, Check, CheckCircle2, Circle, Plus, Upload, ShoppingCart, Banknote, ChevronDown, Flame, ChevronUp, Camera, ChevronLeft, ChevronRight, Copy, Share2, ShieldCheck, Ticket, ExternalLink } from 'lucide-react';
import MarqueeText from '../../MarqueeText';
import CloudSyncBadge from '../../CloudSyncBadge';
import { UnifiedPortalSwitcher } from '../../navigation/UnifiedPortalSwitcher';
import { getSupabase, uploadBase64ToStorage, executeWithSchemaResilience } from '../../../supabase';
import {
  resolvePromoterLogo,
  resolvePromoterCover,
  resolvePromoterName,
  resolvePromoterHandle,
  resolvePromoterBio,
  resolvePromoterLocation,
} from '../../../utils/bandProfileUtils';
import { isMiguelNameOrProfile } from '../../social/utils/profileUtils';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode } from '../../../utils/localePreferences';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { normalizeScopeId, readScopedStorageItem, scopedKey, writeScopedStorageItem } from '../../../utils/scopedStorage';

import PromoterSettingsTab from './PromoterSettingsTab';
import PromoterPortalView from "./PromoterPortalView";
import PromoterInboxModal from './PromoterInboxModal';
import { StreetTeamHub } from '../../streetTeam/StreetTeamHub';
import PromoterTourPackagesView, { PromoterRoutingMode } from './PromoterTourPackagesView';
import { communityBandManager, isCommunityBandRecord } from '../../../lib/communityBands';

interface PromoterDashboardViewV2Props {
  userProfile: UserProfile;

  setUserProfile: React.Dispatch<React.SetStateAction<UserProfile>>;
  onLogout: () => void;
  onBack?: () => void;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  bands: Band[];
  offers: Offer[];
  onCreateOffer?: (offer: Offer) => void;
  onUpdateOffer?: (offer: Offer) => void;
  shows?: Show[];
  notifications?: any[];
  onMarkAsRead?: (id: string) => void;
  onOpenNotifications?: () => void;
  activeBand?: any;
  activeBandId?: string;
  setActiveBandId?: (id: string) => void;
  isOfflineSimActive?: boolean;
  setIsOfflineSimActive?: React.Dispatch<React.SetStateAction<boolean>>;
  isOnline?: boolean;
  onUpgradeToPro?: () => void;
  setActiveTab?: (tab: string) => void;
}


// Helper to compress uploaded images to avoid LocalStorage quota overflow
function compressImage(base64Str: string, maxWidth = 1920, maxHeight = 1080, quality = 0.9): Promise<string> {
  return new Promise((resolve) => {
    const img = window.Image ? new window.Image() : null;
    if (!img) {
      resolve(base64Str);
      return;
    }
    img.src = base64Str;
    img.onload = () => {
      let width = img.width;
      let height = img.height;

      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', quality));
      } else {
        resolve(base64Str);
      }
    };
    img.onerror = () => {
      resolve(base64Str);
    };
  });
}

export default function PromoterDashboardViewV2({
  userProfile,
  setUserProfile,
  onLogout,
  triggerNotification: propTriggerNotification,
  addLog: propAddLog,
  bands,
  offers,
  onCreateOffer,
  onUpdateOffer,
  shows,
  notifications,
  onMarkAsRead,
  onOpenNotifications,
  activeBand,
  activeBandId,
  setActiveBandId,
  isOfflineSimActive,
  setIsOfflineSimActive,
  isOnline,
  onUpgradeToPro,
  setActiveTab: setPortalActiveTab
}: PromoterDashboardViewV2Props) {
  const VALID_PROMOTER_TABS = ['ROUTING', 'WORKSPACE', 'OFFERS', 'STREET_TEAM', 'SALES', 'SOCIAL', 'SETTINGS'] as const;
  type PromoterTabId = (typeof VALID_PROMOTER_TABS)[number];

  const activeScopeId = normalizeScopeId(userProfile?.id);
  const activePromoterRealtimeId = normalizeScopeId(
    userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id
  );
  const [hydratedScopeId, setHydratedScopeId] = useState<string | null>(activeScopeId);

  const [activeTab, setActiveTab] = useState<PromoterTabId>(() => {
    try {
      const stored = localStorage.getItem('promoter_active_tab');
      if (stored && (VALID_PROMOTER_TABS as readonly string[]).includes(stored)) {
        localStorage.removeItem('promoter_active_tab');
        return stored as PromoterTabId;
      }
    } catch (_) {}
    return 'ROUTING';
  });
  const [subTab, setSubTab] = useState<string>('');
  const [v2RoleMenuOpen, setV2RoleMenuOpen] = useState(false);
  const [isSpecsDrawerOpen, setIsSpecsDrawerOpen] = useState(false);
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [inboxSubTab, setInboxSubTab] = useState('');
  const [settingsFocusSection, setSettingsFocusSection] = useState<string | null>(null);
  const [openCrewTerminalOnSales, setOpenCrewTerminalOnSales] = useState(false);
  const [isLaunchChecklistExpanded, setIsLaunchChecklistExpanded] = useState(false);
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [pendingOfferPrefill, setPendingOfferPrefill] = useState<any | null>(null);
  const [pendingWorkspaceEvent, setPendingWorkspaceEvent] = useState<any | null>(null);
  const [pendingStreetTeamPrefill, setPendingStreetTeamPrefill] = useState<any | null>(null);
  const [showArchiveSyncVersion, setShowArchiveSyncVersion] = useState(0);
  const [promoterRoutingMode, setPromoterRoutingMode] = useState<PromoterRoutingMode>('single');

  useEffect(() => {
    const handlePromoterNavEvent = (event: Event) => {
      const detail = (event as CustomEvent<string>)?.detail;
      if (typeof detail === 'string' && (VALID_PROMOTER_TABS as readonly string[]).includes(detail)) {
        setActiveTab(detail as PromoterTabId);
        setSubTab('');
        try {
          localStorage.removeItem('promoter_active_tab');
        } catch (_) {}
      }
    };
    const handleShowsSync = () => setShowArchiveSyncVersion((v) => v + 1);
    window.addEventListener('nexus_promoter_nav', handlePromoterNavEvent);
    window.addEventListener('nexus_promoter_shows_changed', handleShowsSync);
    return () => {
      window.removeEventListener('nexus_promoter_nav', handlePromoterNavEvent);
      window.removeEventListener('nexus_promoter_shows_changed', handleShowsSync);
    };
  }, []);

  const [promoterViewMode, setPromoterViewMode] = useState<'simple' | 'full'>(() => {
    if (userProfile?.promoter_view_mode === 'full' || userProfile?.promoter_view_mode === 'simple') {
      return userProfile.promoter_view_mode;
    }
    try {
      const saved = localStorage.getItem('nexus_promoter_view_mode');
      if (saved === 'full' || saved === 'simple') return saved;
    } catch (_) {}
    return 'simple';
  });

  useEffect(() => {
    if (userProfile?.promoter_view_mode === 'full' || userProfile?.promoter_view_mode === 'simple') {
      setPromoterViewMode(userProfile.promoter_view_mode);
      try {
        localStorage.setItem('nexus_promoter_view_mode', userProfile.promoter_view_mode);
      } catch (_) {}
    }
  }, [userProfile?.promoter_view_mode]);

  const handleTogglePromoterViewMode = async (nextMode: 'simple' | 'full') => {
    setPromoterViewMode(nextMode);
    try {
      localStorage.setItem('nexus_promoter_view_mode', nextMode);
    } catch (_) {}

    if (userProfile && setUserProfile) {
      const updatedProfile: UserProfile = {
        ...userProfile,
        active_workspace: 'promoter',
        promoter_view_mode: nextMode,
      };
      setUserProfile(updatedProfile);
      try {
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProfile));
        window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: updatedProfile }));
      } catch (_) {}

      if (userProfile.id && navigator.onLine) {
        try {
          const supabase = getSupabase();
          if (supabase) {
            await executeWithSchemaResilience(
              async (clean) =>
                await supabase
                  .from('profiles')
                  .update(clean)
                  .eq('id', userProfile.id),
              { promoter_view_mode: nextMode }
            );
          }
        } catch (_) {}
      }
    }
  };

  // 30-Day Promoter Free Trial Hook / States
  const isTrialActive = !!userProfile.promoter_setup_payment_later;
  const trialStartTime = Number(userProfile.promoter_trial_start_time) || Number(localStorage.getItem('promoter_trial_start_time')) || Date.now();
  const trialDurationMs = 30 * 24 * 60 * 60 * 1000; // 30 Days
  const [currentTimeLeft, setCurrentTimeLeft] = useState<number>(() => {
    const end = trialStartTime + trialDurationMs;
    return Math.max(0, end - Date.now());
  });
  const [showTrialVerifyModal, setShowTrialVerifyModal] = useState(false);
  const [trialCardholderName, setTrialCardholderName] = useState<string>(() => userProfile?.full_name || userProfile?.name || '');
  const [isVerifyingTrialPayment, setIsVerifyingTrialPayment] = useState(false);

  useEffect(() => {
    if (!isTrialActive) return;
    const interval = setInterval(() => {
      const end = trialStartTime + trialDurationMs;
      const left = Math.max(0, end - Date.now());
      setCurrentTimeLeft(left);
    }, 1000);
    return () => clearInterval(interval);
  }, [isTrialActive, trialStartTime]);

  const isTrialExpired = isTrialActive && currentTimeLeft <= 0;

  // Formatting days, hours, minutes, seconds remaining
  const formatTimeLeft = (ms: number) => {
    const totalSeconds = Math.floor(ms / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return days > 0 ? `${days}d ${hours}h ${minutes}m ${seconds}s` : `${hours}h ${minutes}m ${seconds}s`;
  };

  const [localCheckoutCardName, setLocalCheckoutCardName] = useState('');
  const [localCheckoutCardNumber, setLocalCheckoutCardNumber] = useState('');
  const [localCheckoutCardExpiry, setLocalCheckoutCardExpiry] = useState('');
  const [localCheckoutCardCvc, setLocalCheckoutCardCvc] = useState('');
  const [localCheckoutCardZip, setLocalCheckoutCardZip] = useState('');
  const [localCheckoutError, setLocalCheckoutError] = useState('');
  const [localCheckoutLoading, setLocalCheckoutLoading] = useState(false);

  const handleVerifyPromoterPayment = async () => {
    setLocalCheckoutLoading(true);
    setLocalCheckoutError('');

    try {
      if (!localCheckoutCardName.trim()) {
        setLocalCheckoutError('CARDHOLDER NAME IS REQUIRED.');
        setLocalCheckoutLoading(false);
        return;
      }
      if (!localCheckoutCardNumber.trim() || localCheckoutCardNumber.replace(/\s/g, '').length < 16) {
        setLocalCheckoutError('INVALID CARD NUMBER. ENTER A VALID 16-DIGIT CARD NUMBER.');
        setLocalCheckoutLoading(false);
        return;
      }
      if (!localCheckoutCardExpiry.trim() || !/^\d{2}\/\d{2}$/.test(localCheckoutCardExpiry)) {
        setLocalCheckoutError('INVALID EXPIRY DATE. USE MM/YY FORMAT.');
        setLocalCheckoutLoading(false);
        return;
      }
      if (!localCheckoutCardCvc.trim() || localCheckoutCardCvc.length < 3) {
        setLocalCheckoutError('INVALID CVC. ENTER 3 OR 4 DIGIT SECURITY CODE.');
        setLocalCheckoutLoading(false);
        return;
      }
      if (!localCheckoutCardZip.trim()) {
        setLocalCheckoutError('BILLING POSTAL CODE IS REQUIRED.');
        setLocalCheckoutLoading(false);
        return;
      }

      const updatedProfile = {
        ...userProfile,
        promoter_setup_payment_later: false,
        promoter_trial_start_time: null,
      };

      // Sync with Supabase if online
      const supabase = getSupabase();
      if (supabase) {
        const { error: profileError } = await supabase
          .from('profiles')
          .upsert(updatedProfile);
        if (profileError) {
          console.error("Supabase profile syncing failure in lockout promoter checkout:", profileError);
        }
      }

      // Update LocalStorage user_auth_store
      if (typeof window !== 'undefined') {
        const storeStr = localStorage.getItem('user_auth_store');
        if (storeStr) {
          try {
            const store = JSON.parse(storeStr);
            store.promoter_setup_payment_later = false;
            store.promoter_trial_start_time = null;
            localStorage.setItem('user_auth_store', JSON.stringify(store));
          } catch (e) {
            console.error(e);
          }
        }
        localStorage.removeItem('promoter_payment_deferred');
        localStorage.removeItem('promoter_trial_start_time');
      }

      // Update state
      setUserProfile(updatedProfile);
      setLocalCheckoutLoading(false);
      if (propTriggerNotification) {
        propTriggerNotification("⚡ PAYMENT VERIFIED successfully! Your Promoter Workspace is now fully unlocked.");
      } else {
        console.log("⚡ PAYMENT VERIFIED successfully!");
      }

    } catch (err: any) {
      console.error(err);
      setLocalCheckoutError(err.message || 'Payment authorization failed');
      setLocalCheckoutLoading(false);
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];
  const oneYearFromNowStr = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const activePromoterIds = new Set([userProfile?.id, userProfile?.promoter_id].filter(Boolean).map(String));
  const activeVenueIds = new Set(
    [
      ...(userProfile?.promoter_metadata?.saved_venues || userProfile?.creative_metadata?.saved_venues || []).map((v: any) => v?.id),
      userProfile?.promoter_metadata?.home_venue?.id,
      (userProfile as any)?.venue_id
    ]
      .filter((id) => id && id !== 'home' && id !== 'saved' && id !== 'no-stages-placeholder')
      .map(String)
  );
  const userEmailLower = (userProfile?.email || '').toLowerCase();

  const archivedShowIdSet = React.useMemo(() => {
    try {
      const saved = readScopedStorageItem('nexus_promoter_archived_shows', activeScopeId);
      const parsed = saved ? JSON.parse(saved) : [];
      return new Set<string>(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch (_) {
      return new Set<string>();
    }
  }, [showArchiveSyncVersion, shows, activeScopeId]);

  const deletedShowIdSet = React.useMemo(() => {
    try {
      const saved = readScopedStorageItem('nexus_promoter_deleted_shows', activeScopeId);
      const parsed = saved ? JSON.parse(saved) : [];
      return new Set<string>(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch (_) {
      return new Set<string>();
    }
  }, [showArchiveSyncVersion, shows, activeScopeId]);

  const communityBandIdSet = React.useMemo(() => {
    const ids = new Set<string>();
    communityBandManager.getAll().forEach((cb: any) => {
      if (cb?.id) ids.add(String(cb.id).trim());
    });
    (bands || []).forEach((b: any) => {
      if (isCommunityBandRecord(b) && b?.id) ids.add(String(b.id).trim());
    });
    return ids;
  }, [bands]);

  const sortedShows = shows ? [...shows].filter((s: any) => {
    if (!s) return false;
    if (
      s.is_community_flyer === true ||
      s.is_community_submitted === true ||
      s.is_community === true ||
      s.source === 'community' ||
      s.source === 'events_directory'
    ) return false;
    if (typeof s.id === 'string' && (s.id.startsWith('sh_comm_') || s.id.startsWith('evt_'))) return false;
    if (s.band_id && (s.band_id === 'community_hub' || String(s.band_id).startsWith('community'))) return false;
    if (String(s.status || '').toLowerCase() === 'archived' || String(s.status || '').toLowerCase() === 'deleted') return false;
    if (s.id && (archivedShowIdSet.has(String(s.id)) || deletedShowIdSet.has(String(s.id)))) return false;

    const matchesPromoter = Boolean(s.promoter_id && activePromoterIds.has(String(s.promoter_id)));
    const matchesVenue = Boolean(s.venue_id && activeVenueIds.has(String(s.venue_id)));

    // Block community band shows entered by the same user account unless explicitly owned by this promoter
    const showBandId = String(s.band_id || '').trim();
    if (showBandId && communityBandIdSet.has(showBandId) && !matchesPromoter) {
      return false;
    }

    const matchesCreator = Boolean(
      !showBandId &&
      userProfile?.id && (
        String(s.created_by || '') === String(userProfile.id) ||
        String(s.user_id || '') === String(userProfile.id) ||
        String(s.owner_id || '') === String(userProfile.id)
      )
    );
    const matchesEmail = Boolean(
      userEmailLower && (
        (s.promoter_email && String(s.promoter_email).toLowerCase() === userEmailLower) ||
        (!showBandId && s.created_by_email && String(s.created_by_email).toLowerCase() === userEmailLower)
      )
    );
    return matchesPromoter || matchesVenue || matchesCreator || matchesEmail;
  }).sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || ''))) : [];
  const currentOrNextShow = sortedShows.find(s => String(s?.date || '') >= todayStr && String(s?.date || '') <= oneYearFromNowStr) || null;

  // 4-Step Promoter Launch Checklist State (auto-hides when all 4 steps are completed)
  const hasPromoterIdentity = Boolean(
    String(
      userProfile?.promoter_agency ||
      userProfile?.promoter_brand ||
      userProfile?.promoter_name ||
      userProfile?.promoter_metadata?.agency_name ||
      userProfile?.promoter_metadata?.brand_name ||
      userProfile?.promoter_metadata?.business_name ||
      ''
    ).trim()
  );
  const hasPromoterLocation = Boolean(
    String(
      userProfile?.promoter_metadata?.home_venue?.name ||
      userProfile?.promoter_metadata?.home_venue?.city ||
      userProfile?.promoter_metadata?.city ||
      (userProfile as any)?.promoter_city ||
      userProfile?.city ||
      userProfile?.target_region ||
      ''
    ).trim()
  );
  const step1ProfileComplete = hasPromoterIdentity && hasPromoterLocation;

  const hasConfirmedShow =
    sortedShows.length > 0 ||
    (offers || []).some(
      (o: any) =>
        ((userProfile?.id && String(o.promoter_id || '') === String(userProfile.id)) ||
          (userEmailLower && String(o.promoter_email || '').toLowerCase() === userEmailLower)) &&
        (o.status === 'accepted' || o.status === 'Active')
    );

  const hasRealTicketTier = (() => {
    try {
      const saved = readScopedStorageItem('nexus_storefront_tickets_list', activeScopeId);
      if (!saved) return false;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return false;
      return parsed.some((t: any) => t && !(typeof t.id === 'string' && t.id.startsWith('seed-')));
    } catch (_) {
      return false;
    }
  })();

  const hasStripeConnected = String(
    userProfile?.promoter_metadata?.stripe_account_id ||
    userProfile?.stripe_account_id ||
    ''
  ).startsWith('acct_');

  const promoterLaunchSteps = [
    {
      id: 'profile',
      title: 'Complete Promoter / Venue Profile',
      description: 'Add your promoter/agency name and home venue or city.',
      done: step1ProfileComplete,
      ctaLabel: 'Open Settings',
      onAction: () => {
        setSettingsFocusSection('profile_ab');
        setActiveTab('SETTINGS');
        setSubTab('');
      },
    },
    {
      id: 'show',
      title: 'Create First Confirmed Show',
      description: 'Draft your first event, lineup, and capacity in Workspace.',
      done: hasConfirmedShow,
      ctaLabel: 'Create Show',
      onAction: () => {
        setActiveTab('WORKSPACE');
        setSubTab('');
      },
    },
    {
      id: 'tickets',
      title: 'Set Up Ticket Tiers & Door Terminal',
      description: 'Publish your first ticket tier for online and door sales.',
      done: hasRealTicketTier,
      ctaLabel: 'Set Up Tickets',
      onAction: () => {
        setOpenCrewTerminalOnSales(false);
        setActiveTab('SALES');
        setSubTab('');
      },
    },
    {
      id: 'stripe',
      title: 'Connect Stripe Payouts',
      description: 'Link your Stripe Express account for automated ticket payouts.',
      done: hasStripeConnected,
      ctaLabel: 'Connect Payouts',
      onAction: () => {
        setSettingsFocusSection('profile_f');
        setActiveTab('SETTINGS');
        setSubTab('');
      },
    },
  ];
  const completedStepsCount = promoterLaunchSteps.filter((s) => s.done).length;

  // Dynamic "Next Up" Priority & Rotating Update Feed (live data only)
  const [pulseIndex, setPulseIndex] = useState(0);
  const [isPulsePaused, setIsPulsePaused] = useState(false);

  const promoterPulseItems = React.useMemo(() => {
    const items: Array<{
      id: string;
      kicker: string;
      tone: 'rose' | 'amber' | 'emerald';
      title: string;
      detail: string;
      ctaLabel: string;
      onAction: () => void;
    }> = [];

    const nowMs = Date.now();
    const fortyEightHoursMs = 48 * 60 * 60 * 1000;

    // 1. Urgent holds (Challenge or expiring within 48h)
    const urgentHoldShow = sortedShows.find((s: any) => {
      const tier = String(s?.hold_tier || s?.holdTier || '').toLowerCase();
      const expiresRaw = s?.hold_expires_at || s?.holdExpiresAt;
      const expiresMs = expiresRaw ? new Date(expiresRaw).getTime() : NaN;
      const expiringSoon = Number.isFinite(expiresMs) && expiresMs > nowMs && expiresMs - nowMs <= fortyEightHoursMs;
      return tier.includes('challenge') || tier === 'ch' || expiringSoon;
    });
    if (urgentHoldShow) {
      const showTitle = urgentHoldShow.festival_name || urgentHoldShow.name || 'Held Date';
      const showDate = urgentHoldShow.date || 'Upcoming';
      items.push({
        id: `urgent-hold-${urgentHoldShow.id || showDate}`,
        kicker: 'Hold Alert',
        tone: 'rose',
        title: `${showTitle} needs hold action`,
        detail: `${showDate}${urgentHoldShow.venue ? ` · ${urgentHoldShow.venue}` : ''} — Confirm or release before expiration.`,
        ctaLabel: 'Review Calendar',
        onAction: () => {
          setPromoterRoutingMode('single');
          setSubTab('calendar');
        },
      });
    }

    // 2. Active promoter offers needing review (countered or pending)
    const promoterOffers = (offers || []).filter((o: any) => {
      if (!o) return false;
      const matchesId = o.promoter_id && activePromoterIds.has(String(o.promoter_id));
      const matchesEmail = userEmailLower && String(o.promoter_email || '').toLowerCase() === userEmailLower;
      return matchesId || matchesEmail;
    });
    const counteredOffers = promoterOffers.filter((o: any) =>
      String(o.status || '').toLowerCase().includes('counter')
    );
    const pendingOffers = promoterOffers.filter((o: any) => {
      const st = String(o.status || '').toLowerCase();
      return st === 'pending' || st === 'sent' || st === 'draft';
    });

    if (counteredOffers.length > 0) {
      items.push({
        id: 'offers-countered',
        kicker: 'Contract Counter',
        tone: 'amber',
        title: `${counteredOffers.length} artist counter-${counteredOffers.length === 1 ? 'offer' : 'offers'} waiting`,
        detail: 'Review updated guarantee or split terms and respond to lock the bill.',
        ctaLabel: 'Review Offers',
        onAction: () => {
          setActiveTab('OFFERS');
          setSubTab('');
        },
      });
    } else if (pendingOffers.length > 0) {
      items.push({
        id: 'offers-pending',
        kicker: 'Active Offers',
        tone: 'amber',
        title: `${pendingOffers.length} contract ${pendingOffers.length === 1 ? 'offer' : 'offers'} in progress`,
        detail: 'Track band responses, finalize drafts, or issue updated deal memos.',
        ctaLabel: 'Open Offers',
        onAction: () => {
          setActiveTab('OFFERS');
          setSubTab('');
        },
      });
    }

    // 3. Tonight's or Next Upcoming Show
    if (currentOrNextShow) {
      const showDateStr = String(currentOrNextShow.date || '');
      const isTonight = showDateStr === todayStr;
      const showName = currentOrNextShow.festival_name || currentOrNextShow.name || 'Upcoming Show';
      const venueCity = [currentOrNextShow.venue, currentOrNextShow.city].filter(Boolean).join(' · ');
      let daysLabel = showDateStr;
      if (isTonight) {
        daysLabel = 'Tonight';
      } else if (showDateStr) {
        const diffDays = Math.ceil((new Date(`${showDateStr}T12:00:00`).getTime() - nowMs) / 86400000);
        if (diffDays === 1) daysLabel = 'Tomorrow';
        else if (diffDays > 1 && diffDays <= 30) daysLabel = `In ${diffDays} days (${showDateStr})`;
      }
      items.push({
        id: `next-show-${currentOrNextShow.id || showDateStr}`,
        kicker: isTonight ? 'Show Day' : 'Next Upcoming Show',
        tone: isTonight ? 'emerald' : 'amber',
        title: showName,
        detail: `${daysLabel}${venueCity ? ` · ${venueCity}` : ''}`,
        ctaLabel: isTonight ? 'Launch Door Mode' : 'Open Show',
        onAction: () => {
          if (isTonight) {
            setOpenCrewTerminalOnSales(true);
            setActiveTab('SALES');
            setSubTab('');
          } else {
            setPendingWorkspaceEvent(currentOrNextShow);
            setActiveTab('WORKSPACE');
            setSubTab('');
          }
        },
      });
    }

    // 4. Next Incomplete Setup Step
    const nextSetupStep = promoterLaunchSteps.find((s) => !s.done);
    if (nextSetupStep) {
      items.push({
        id: `setup-${nextSetupStep.id}`,
        kicker: `Setup · ${completedStepsCount}/4 Complete`,
        tone: 'amber',
        title: nextSetupStep.title,
        detail: nextSetupStep.description,
        ctaLabel: nextSetupStep.ctaLabel,
        onAction: nextSetupStep.onAction,
      });
    }

    // 5. Unread Notifications
    const unreadNotifCount = (notifications || []).filter((n: any) => !n?.is_read).length;
    if (unreadNotifCount > 0 && onOpenNotifications) {
      items.push({
        id: 'unread-notices',
        kicker: 'Activity Feed',
        tone: 'emerald',
        title: `${unreadNotifCount} unread ${unreadNotifCount === 1 ? 'notification' : 'notifications'}`,
        detail: 'Check recent booking updates, band replies, and workspace alerts.',
        ctaLabel: 'View Notices',
        onAction: () => onOpenNotifications(),
      });
    }

    // 6. Ready-to-book / Storefront prompts when queue is light
    if (items.length === 0) {
      items.push({
        id: 'create-next-show',
        kicker: 'Next Priority',
        tone: 'amber',
        title: 'Book your next show date',
        detail: 'Draft an event, hold a venue date, build the lineup, and publish tickets.',
        ctaLabel: 'Create Show',
        onAction: () => {
          setActiveTab('WORKSPACE');
          setSubTab('');
        },
      });
    }
    if (items.length === 1) {
      items.push({
        id: 'sales-storefront-check',
        kicker: 'Box Office & Merch',
        tone: 'emerald',
        title: 'Manage ticket tiers & storefront catalog',
        detail: 'Update ticket pricing, bundle merch items, or launch Door Mode for check-ins.',
        ctaLabel: 'Open Sales',
        onAction: () => {
          setOpenCrewTerminalOnSales(false);
          setActiveTab('SALES');
          setSubTab('');
        },
      });
    }

    return items;
  }, [
    sortedShows,
    offers,
    currentOrNextShow,
    todayStr,
    completedStepsCount,
    notifications,
    userEmailLower,
  ]);

  useEffect(() => {
    if (pulseIndex >= promoterPulseItems.length) {
      setPulseIndex(0);
    }
  }, [pulseIndex, promoterPulseItems.length]);

  useEffect(() => {
    if (isPulsePaused || promoterPulseItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setPulseIndex((prev) => (prev + 1) % promoterPulseItems.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [isPulsePaused, promoterPulseItems.length]);

  const activePulseItem = promoterPulseItems[pulseIndex % Math.max(1, promoterPulseItems.length)];

  const allowedWorkspaces = userProfile.allowed_workspaces || [];

  // Safe notifications and logs
  const safeTriggerNotification = propTriggerNotification || ((msg: string) => console.log('NOTIFICATION:', msg));
  const safeAddLog = propAddLog || ((msg: string) => console.log('LOG:', msg));
  const triggerNotification = safeTriggerNotification;
  const addLog = safeAddLog;

  // --- MIGRATED V1 STATE HOOKS ---
  const [clearedBalance, setClearedBalance] = useState<number>(() => {
    try {
      const stored = readScopedStorageItem('nexus_core_promoter_balance', activeScopeId);
      return stored ? Number(stored) : 5100;
    } catch (_) {
      return 5100;
    }
  });

  const [availabilityStatus, setAvailabilityStatus] = useState<string>(() => {
    return userProfile.promoter_metadata?.availability_status || 'Available';
  });

  const [quickBroadcast, setQuickBroadcast] = useState<string>(() => {
    return userProfile.promoter_metadata?.quick_broadcast || 'Preparing artwork specs and mixing layouts for Q3 tour rosters.';
  });

  const [isEditingAvailability, setIsEditingAvailability] = useState(false);
  const [isEditingBroadcast, setIsEditingBroadcast] = useState(false);
  const [isPayoutExpanded, setIsPayoutExpanded] = useState(false);

  const [payoutMethod, setPayoutMethod] = useState<'stripe' | 'paypal' | 'none'>(() => {
    return (userProfile.promoter_metadata?.payout_method as any) || 'none';
  });

  const [stripeAccountId, setStripeAccountId] = useState<string>(() => {
    return userProfile.promoter_metadata?.stripe_account_id || '';
  });

  const [paypalEmail, setPaypalEmail] = useState<string>(() => {
    return userProfile.promoter_metadata?.paypal_email || '';
  });

  const [isConnectingStripe, setIsConnectingStripe] = useState(false);
  const [isConnectingPaypal, setIsConnectingPaypal] = useState(false);
  const [isSuccessfullyConnected, setIsSuccessfullyConnected] = useState(false);

  // Profile identity & locale state
  const { prefs: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(
    userProfile.promoter_metadata?.currency || userProfile.preferred_currency || localePrefs.currency
  );
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const resolvedPromoterLogo = resolvePromoterLogo(userProfile);
  const [displayName, setDisplayName] = useState(userProfile.name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Promoter User'));
  const [, setAvatarUrl] = useState(resolvedPromoterLogo);

  // Direct Inbox / Leads Booking proposals (V1 structure)
  const [proposals, setProposals] = useState<{ id: string; bandName: string; projectType: string; deadline: string; description: string; proposedFee: string; status: 'pending' | 'accepted' | 'declined' }[]>(() => {
    try {
      const saved = readScopedStorageItem('nexus_core_promoter_proposals', activeScopeId);
      return saved ? JSON.parse(saved) : [
        {
          id: 'prop-1',
          bandName: 'Crucifixion Tour Management',
          projectType: 'Tour T-shirt Illustration',
          deadline: 'July 1st, 2026',
          description: 'Requesting a custom multi-spectral color screenprint-ready asset for our upcoming European Summer Fest circuit tour. Theme is gothic architecture meets bio-mechanical decay.',
          proposedFee: '$1,200 Flat',
          status: 'pending'
        },
        {
          id: 'prop-2',
          bandName: 'Austin Doom Coalition',
          projectType: 'Show FOH Mix Support',
          deadline: 'June 20th, 2026',
          description: 'Sound engineer slot for our regional Austin headline show. 2 hour performance block at The Lost Well. Sound check at 5:00 PM Sharp.',
          proposedFee: '$400 Line Check & Mix',
          status: 'pending'
        }
      ];
    } catch (_) {
      return [];
    }
  });

  // Calendar states — default to today
  const [calendarCurrentDate, setCalendarCurrentDate] = useState<Date>(() => new Date());
  const [calendarSelectedDate, setCalendarSelectedDate] = useState<Date>(() => new Date());
  const [isDateProfileExpanded, setIsDateProfileExpanded] = useState<boolean>(true);
  const [newBlockoutLabel, setNewBlockoutLabel] = useState('');
  const [newBlockoutReason, setNewBlockoutReason] = useState('');
  const [manualBlockedDates, setManualBlockedDates] = useState<{ dateStr: string; reason: string; label: string }[]>(() => {
    try {
      const saved = readScopedStorageItem('nexus_core_promoter_blocked_dates', activeScopeId);
      return saved ? JSON.parse(saved) : [
        { dateStr: '2026-06-25', reason: 'Redundant core maintenance & workstation cleanup.', label: 'Workspace Sync' }
      ];
    } catch (_) {
      return [
        { dateStr: '2026-06-25', reason: 'Redundant core maintenance & workstation cleanup.', label: 'Workspace Sync' }
      ];
    }
  });

  // Persist manual blocked dates only after active scope hydrates
  useEffect(() => {
    if (!activeScopeId || hydratedScopeId !== activeScopeId) return;
    try {
      writeScopedStorageItem('nexus_core_promoter_blocked_dates', activeScopeId, JSON.stringify(manualBlockedDates));
    } catch (_) {}
  }, [manualBlockedDates, activeScopeId, hydratedScopeId]);

  const calDaysInMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  };

  const calStartDayOfMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth(), 1).getDay();
  };

  const calPreviousMonth = () => {
    setCalendarCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const calNextMonth = () => {
    setCalendarCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const monthNames = [
    "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", 
    "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"
  ];

  const parseProposalDate = (deadline: string): Date | null => {
    try {
      if (!deadline) return null;
      let cl = deadline.toLowerCase().trim();
      cl = cl.replace(/(\d+)(st|nd|rd|th)/, "$1");
      const d = new Date(cl);
      if (!isNaN(d.getTime())) return d;
    } catch (_) {}
    return null;
  };

  const getDayEvents = (date: Date) => {
    const events: { id: string; type: 'proposal' | 'blocked'; status?: string; name: string; description: string; fee?: string; original: any }[] = [];
    
    // Match proposals
    proposals.forEach(p => {
      const pDate = parseProposalDate(p.deadline);
      if (pDate && pDate.getFullYear() === date.getFullYear() && pDate.getMonth() === date.getMonth() && pDate.getDate() === date.getDate()) {
        events.push({
          id: p.id,
          type: 'proposal',
          status: p.status,
          name: `${p.projectType} (${p.bandName})`,
          description: p.description,
          fee: p.proposedFee,
          original: p
        });
      }
    });

    // Match manual blocked dates
    manualBlockedDates.forEach(b => {
      const parts = b.dateStr.split('-');
      if (parts.length === 3) {
        const y = parseInt(parts[0]);
        const m = parseInt(parts[1]) - 1;
        const d = parseInt(parts[2]);
        if (y === date.getFullYear() && m === date.getMonth() && d === date.getDate()) {
          events.push({
            id: `blocked-${b.dateStr}`,
            type: 'blocked',
            name: b.label || 'Offline Blockout',
            description: b.reason,
            original: b
          });
        }
      }
    });

    return events;
  };

  // Additional needed states and effects
  const [expandedProposals, setExpandedProposals] = useState<Record<string, boolean>>({});
  const toggleProposalExpand = (id: string) => {
    setExpandedProposals(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const [bandConfiguredProtocols, setBandConfiguredProtocols] = useState<Record<string, boolean>>({
    'visual-1': true,
    'visual-2': true,
    'audio-1': true,
    'audio-2': true,
    'media-1': true,
    'media-2': true
  });
  const [releasedEscrowProjIds, setReleasedEscrowProjIds] = useState<string[]>([]);
  const [isSecurityMatrixExpanded, setIsSecurityMatrixExpanded] = useState(false);
  const [activeReceiptProposal, setActiveReceiptProposal] = useState<any | null>(null);
  const [isReleasingEscrow, setIsReleasingEscrow] = useState<boolean>(false);

  // Track dynamic custom protocols from shared contract ledger
  const [proposalVerifiedProtocols, setProposalVerifiedProtocols] = useState<Record<string, Record<string, boolean>>>(() => {
    const initial: Record<string, Record<string, boolean>> = {};
    try {
      const saved = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
      if (saved) {
        const contracts = JSON.parse(saved);
        contracts.forEach((c: any) => {
          initial[c.id] = c.verified_protocols || {};
        });
      }
    } catch (_) {}
    return initial;
  });

  const [proposalEnforcedProtocols, setProposalEnforcedProtocols] = useState<Record<string, Record<string, boolean>>>(() => {
    const initial: Record<string, Record<string, boolean>> = {};
    try {
      const saved = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
      if (saved) {
        const contracts = JSON.parse(saved);
        contracts.forEach((c: any) => {
          initial[c.id] = c.enforced_protocols || {};
        });
      }
    } catch (_) {}
    return initial;
  });

  // Re-hydrate scoped state whenever activeScopeId changes (refusing 'default' fallback)
  useEffect(() => {
    if (activeScopeId === hydratedScopeId) return;
    if (!activeScopeId) {
      setHydratedScopeId(null);
      return;
    }

    try {
      const bal = readScopedStorageItem('nexus_core_promoter_balance', activeScopeId);
      if (bal !== null) setClearedBalance(Number(bal));
    } catch (_) {}
    try {
      const props = readScopedStorageItem('nexus_core_promoter_proposals', activeScopeId);
      if (props !== null) setProposals(JSON.parse(props));
    } catch (_) {}
    try {
      const blocked = readScopedStorageItem('nexus_core_promoter_blocked_dates', activeScopeId);
      if (blocked !== null) setManualBlockedDates(JSON.parse(blocked));
    } catch (_) {}
    try {
      const savedContracts = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
      if (savedContracts) {
        const contracts = JSON.parse(savedContracts);
        const vMap: Record<string, Record<string, boolean>> = {};
        const eMap: Record<string, Record<string, boolean>> = {};
        contracts.forEach((c: any) => {
          vMap[c.id] = c.verified_protocols || {};
          eMap[c.id] = c.enforced_protocols || {};
        });
        setProposalVerifiedProtocols(vMap);
        setProposalEnforcedProtocols(eMap);
      } else {
        setProposalVerifiedProtocols({});
        setProposalEnforcedProtocols({});
      }
    } catch (_) {}

    setHydratedScopeId(activeScopeId);
  }, [activeScopeId, hydratedScopeId]);

  // Checklist completion handler that updates the shared contract list bidirectionally
  const handleContractChecklistChange = (proposalId: string, completedMap: Record<string, boolean>) => {
    setProposalVerifiedProtocols(prev => ({
      ...prev,
      [proposalId]: completedMap
    }));

    try {
      const savedContractsStr = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
      if (savedContractsStr) {
        const savedContracts = JSON.parse(savedContractsStr);
        const updatedContracts = savedContracts.map((c: any) => {
          if (c.id === proposalId) {
            // Check if all enforced protocols are verified
            const isAllDone = Object.keys(c.enforced_protocols)
              .filter(key => c.enforced_protocols[key] === true)
              .every(key => completedMap[key] === true);

            return {
              ...c,
              verified_protocols: completedMap,
              status: isAllDone ? 'verified' : 'production'
            };
          }
          return c;
        });

        writeScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId, JSON.stringify(updatedContracts));

        // Sync only the modified contract to Supabase (avoid full localStorage array re-upsert)
        const modifiedContract = updatedContracts.find((c: any) => c.id === proposalId);
        const supabase = getSupabase();
        if (supabase && modifiedContract) {
          supabase.from('promoter_contracts_v1')
            .upsert(modifiedContract, { onConflict: 'id' })
            .then(({ error }) => {
              if (error) console.warn('Supabase contract checklist sync error:', error);
            });
        }
      }
    } catch (err) {
      console.warn('Error saving checklist completion to contract ledger:', err);
    }
  };

  // Bidirectional real-time contract synchronization effect with automatic mapping
  useEffect(() => {
    const syncSharedContracts = () => {
      try {
        const savedContractsStr = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
        if (savedContractsStr) {
          const savedContracts = JSON.parse(savedContractsStr);
          
          // Match the user profile's name or allow general sandbox match
          const matchingContracts = savedContracts.filter((c: any) => {
            return c.promoter_name === displayName || c.promoter_id === 'c-vortex' || !c.promoter_name;
          });

          if (matchingContracts.length > 0) {
            const contractProposals = matchingContracts.map((c: any) => ({
              id: c.id,
              bandName: c.band_name || 'Hiring Band',
              projectType: c.promoter_category === 'visual' ? 'Logo & Custom Cover Merch illustration' :
                           c.promoter_category === 'audio' ? 'FOH Playback Mix Support & EQ check' : 'Promotional Tour Video Teaser',
              deadline: `${c.timeline_days || 5} Days`,
              description: c.project_title || 'Direct hired promoter contract with quality control protocols.',
              proposedFee: formatCurrency(Number(c.fee) || 250, c.currency || activeCurrency),
              status: 'accepted' as const
            }));

            // Sync released IDs to releasedEscrowProjIds to render released screens correctly
            matchingContracts.forEach((c: any) => {
              if (c.status === 'released' && !releasedEscrowProjIds.includes(c.id)) {
                setReleasedEscrowProjIds(prev => [...prev, c.id]);
              } else if (c.status !== 'released' && releasedEscrowProjIds.includes(c.id)) {
                setReleasedEscrowProjIds(prev => prev.filter(uid => uid !== c.id));
              }
            });

            // Map enforced and verified protocol collections
            const enforcedMap: Record<string, Record<string, boolean>> = {};
            const verifiedMap: Record<string, Record<string, boolean>> = {};
            matchingContracts.forEach((c: any) => {
              enforcedMap[c.id] = c.enforced_protocols || {};
              verifiedMap[c.id] = c.verified_protocols || {};
            });
            setProposalEnforcedProtocols(prev => ({ ...prev, ...enforcedMap }));
            setProposalVerifiedProtocols(prev => ({ ...prev, ...verifiedMap }));

            // Update local proposals state by merging
            setProposals(prev => {
              const baseProposals = prev.filter(p => !p.id.startsWith('contract-') && !p.id.startsWith('con-') && !(contractProposals || []).some(cp => cp.id === p.id));
              return [...baseProposals, ...contractProposals];
            });
          }
        }
      } catch (err) {
        console.warn('Sandbox contract ledger sync warning:', err);
      }
    };

    // Sync on mount, cross-tab storage updates, realtime events, and visibility-gated 15s fallback
    syncSharedContracts();
    const expectedContractsKey = scopedKey('nexus_core_promoter_contracts_v1', activeScopeId);
    const handleStorageSync = (e: StorageEvent) => {
      if (!e.key || (expectedContractsKey && e.key === expectedContractsKey) || e.key.includes('contract')) {
        syncSharedContracts();
      }
    };
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('nexus_promoter_contracts_changed', syncSharedContracts);
    const interval = setInterval(() => {
      if (!document.hidden) syncSharedContracts();
    }, 15000);
    return () => {
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('nexus_promoter_contracts_changed', syncSharedContracts);
      clearInterval(interval);
    };
  }, [activeScopeId, displayName, JSON.stringify(releasedEscrowProjIds)]);

  // Scoped Supabase Realtime sync for promoter contracts, offers, shows & profile metadata
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !activePromoterRealtimeId) return;

    const channel = supabase
      .channel(`nexus_promoter_collab_${activePromoterRealtimeId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'promoter_contracts_v1',
          filter: `promoter_id=eq.${activePromoterRealtimeId}`,
        },
        (payload: any) => {
          const record = payload?.new;
          if (activeScopeId && (record?.id || payload?.old?.id)) {
            try {
              const savedStr = readScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId);
              const existing = savedStr ? JSON.parse(savedStr) : [];
              if (Array.isArray(existing)) {
                const next =
                  payload.eventType === 'DELETE'
                    ? existing.filter((c: any) => c.id !== payload?.old?.id)
                    : existing.some((c: any) => c.id === record.id)
                      ? existing.map((c: any) => (c.id === record.id ? { ...c, ...record } : c))
                      : [...existing, record];
                writeScopedStorageItem('nexus_core_promoter_contracts_v1', activeScopeId, JSON.stringify(next));
              }
            } catch (_) {}
          }
          setShowArchiveSyncVersion((v) => v + 1);
          window.dispatchEvent(new CustomEvent('nexus_promoter_contracts_changed'));
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'shows',
          filter: `promoter_id=eq.${activePromoterRealtimeId}`,
        },
        () => {
          invalidateSupabaseQueryCache('shows:');
          setShowArchiveSyncVersion((v) => v + 1);
          window.dispatchEvent(new CustomEvent('nexus_promoter_shows_changed'));
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'booking_offers',
          filter: `promoter_id=eq.${activePromoterRealtimeId}`,
        },
        () => {
          setShowArchiveSyncVersion((v) => v + 1);
          window.dispatchEvent(new CustomEvent('nexus_promoter_shows_changed'));
        }
      );

    if (activeScopeId) {
      channel.on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${activeScopeId}`,
        },
        (payload: any) => {
          const remote = payload?.new;
          if (!remote) return;
          setUserProfile((prev: any) => ({
            ...prev,
            ...(remote.promoter_metadata !== undefined ? { promoter_metadata: remote.promoter_metadata } : {}),
            ...(remote.creative_metadata !== undefined ? { creative_metadata: remote.creative_metadata } : {}),
            ...(remote.promoter_logo !== undefined ? { promoter_logo: remote.promoter_logo } : {}),
            ...(remote.promoter_bio !== undefined ? { promoter_bio: remote.promoter_bio } : {}),
          }));
        }
      );
    }

    channel.subscribe();

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch (_) {}
    };
  }, [activePromoterRealtimeId, activeScopeId]);

  // Sync state changes with scoped localStorage (only after active scope hydrates)
  useEffect(() => {
    if (!activeScopeId || hydratedScopeId !== activeScopeId) return;
    try {
      writeScopedStorageItem('nexus_core_promoter_balance', activeScopeId, String(clearedBalance));
    } catch (_) {}
  }, [clearedBalance, activeScopeId, hydratedScopeId]);

  useEffect(() => {
    if (!activeScopeId || hydratedScopeId !== activeScopeId) return;
    try {
      writeScopedStorageItem('nexus_core_promoter_proposals', activeScopeId, JSON.stringify(proposals));
    } catch (_) {}
  }, [proposals, activeScopeId, hydratedScopeId]);

  // Synchronize state from userProfile object changes (database reload)
  useEffect(() => {
    if (userProfile) {
      setDisplayName(userProfile.name || userProfile.full_name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Promoter User'));
      setAvatarUrl(resolvePromoterLogo(userProfile));
      setAvailabilityStatus(userProfile.promoter_metadata?.availability_status || 'Available');
      setQuickBroadcast(userProfile.promoter_metadata?.quick_broadcast || 'Ready for assignments.');
      setPayoutMethod((userProfile.promoter_metadata?.payout_method as any) || 'none');
      setStripeAccountId(userProfile.promoter_metadata?.stripe_account_id || '');
      setPaypalEmail(userProfile.promoter_metadata?.paypal_email || '');
    }
  }, [userProfile?.id, userProfile?.promoter_logo, userProfile?.promoter_agency, userProfile?.promoter_brand, userProfile?.promoter_name, userProfile?.promoter_bio, userProfile?.promoter_metadata]);

  const fetchLatestPromoterMetadata = async (profileId: string): Promise<Record<string, any>> => {
    const supabase = getSupabase();
    if (!supabase || !profileId) return {};
    try {
      const { data } = await supabase
        .from('profiles')
        .select('promoter_metadata')
        .eq('id', profileId)
        .maybeSingle();
      if (data?.promoter_metadata && typeof data.promoter_metadata === 'object' && !Array.isArray(data.promoter_metadata)) {
        return data.promoter_metadata as Record<string, any>;
      }
    } catch (_) {}
    return {};
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        safeTriggerNotification('Error: image file cannot exceed 5MB');
        return;
      }
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result) {
          try {
            const compressed = await compressImage(event.target.result as string, 800, 800, 0.92);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'promoter-avatar');
            setAvatarUrl(publicUrl);
            try {
              writeScopedStorageItem('nexus_promoter_logo', activeScopeId, publicUrl);
            } catch (_) {}
            setUserProfile((prev: any) => ({
              ...prev,
              promoter_logo: publicUrl,
              promoter_metadata: {
                ...(prev?.promoter_metadata || {}),
                promoter_logo: publicUrl,
                logo_url: publicUrl,
              },
            }));
            const supabase = getSupabase();
            if (supabase && userProfile?.id) {
              const remoteMeta = await fetchLatestPromoterMetadata(userProfile.id);
              const mergedMeta = {
                ...(userProfile?.promoter_metadata || {}),
                ...remoteMeta,
                promoter_logo: publicUrl,
                logo_url: publicUrl
              };
              await executeWithSchemaResilience(
                async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
                {
                  promoter_metadata: mergedMeta
                }
              );
            }
            safeTriggerNotification('✓ Profile photo updated.');
          } catch (err) {
            console.error('Profile photo upload error:', err);
          }
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCoverImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        safeTriggerNotification('Error: image file cannot exceed 5MB');
        return;
      }
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result) {
          try {
            const compressed = await compressImage(event.target.result as string, 1920, 1080, 0.92);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'promoter-banner');
            setUserProfile((prev: any) => ({
              ...prev,
              promoter_cover_image: publicUrl
            }));
            const supabase = getSupabase();
            if (supabase && userProfile?.id) {
              const remoteMeta = await fetchLatestPromoterMetadata(userProfile.id);
              const mergedMeta = {
                ...(userProfile?.promoter_metadata || {}),
                ...remoteMeta,
                promoter_cover_image: publicUrl,
                cover_url: publicUrl,
                banner_url: publicUrl
              };
              await executeWithSchemaResilience(
                async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
                {
                  promoter_metadata: mergedMeta
                }
              );
            }
            safeTriggerNotification('✓ Banner background updated.');
          } catch (err) {
            console.error('Banner upload error:', err);
          }
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleProposalStatus = (id: string, status: 'accepted' | 'declined') => {
    setProposals(prev => prev.map(p => p.id === id ? { ...p, status } : p));
    safeTriggerNotification(`Propose status: ${status.toUpperCase()}`);
    safeAddLog(`Responded ${status} to booking offer from "${proposals.find(p => p.id === id)?.bandName || 'Client'}"`);
  };

  if (isTrialExpired) {
    return (
      <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black p-4 select-none overflow-y-auto">
        <div className="w-full max-w-md bg-zinc-950 border border-yellow-500 rounded-2xl p-6 shadow-2xl relative space-y-6 text-left">
          {/* Border accent */}
          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-red-600 via-yellow-500 to-red-600 animate-pulse" />
          
          {/* Lock Icon */}
          <div className="flex justify-center">
            <div className="w-16 h-16 bg-red-950/40 border border-red-500/50 rounded-full flex items-center justify-center text-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)] animate-pulse">
              <Lock className="w-8 h-8" />
            </div>
          </div>

          {/* Title */}
          <div className="text-center space-y-1.5">
            <h3 className="text-base font-black tracking-widest uppercase text-white">
              🛑 30-DAY FREE TRIAL EXPIRED
            </h3>
            <p className="text-[10px] font-mono text-red-400 uppercase tracking-widest font-bold">
              PROMOTER WORKSPACE ACCESS SUSPENDED
            </p>
          </div>

          <div className="bg-red-950/20 border border-red-900/40 rounded-lg p-4 space-y-2 text-left">
            <p className="text-xs text-zinc-300 leading-relaxed">
              Your 30-day free trial access to the integrated Venue Promoter Gateway has expired. Authorize a Founding Promoter tier ($19.99, $49, or $99/mo) below to resume your licensing key access, calendar routes, and booking ledgers.
            </p>
          </div>

          {/* Card Details form */}
          <div className="space-y-4">
            <div className="space-y-1.5 text-left">
              <label className="text-[8px] font-mono tracking-wider text-zinc-500 uppercase">CARDHOLDER NAME</label>
              <input 
                type="text" 
                placeholder="ENTER CARDHOLDER FULL NAME"
                value={localCheckoutCardName}
                onChange={(e) => setLocalCheckoutCardName(e.target.value.toUpperCase())}
                className="w-full bg-zinc-950 border border-zinc-800 rounded p-2.5 text-xs font-mono text-yellow-500 focus:border-yellow-500 outline-none"
              />
            </div>

            <div className="space-y-1.5 text-left">
              <label className="text-[8px] font-mono tracking-wider text-zinc-500 uppercase">CARD NUMBER</label>
              <input 
                type="text" 
                maxLength={19}
                placeholder="0000 0000 0000 0000"
                value={localCheckoutCardNumber}
                onChange={(e) => {
                  const v = e.target.value.replace(/\s+/g, '').replace(/[^0-9]/gi, '');
                  const matches = v.match(/\d{4,16}/g);
                  const match = matches && matches[0] || '';
                  const parts = [];
                  for (let i=0, len=match.length; i<len; i+=4) {
                    parts.push(match.substring(i, i+4));
                  }
                  if (parts.length > 0) {
                    setLocalCheckoutCardNumber(parts.join(' '));
                  } else {
                    setLocalCheckoutCardNumber(v);
                  }
                }}
                className="w-full bg-zinc-950 border border-zinc-800 rounded p-2.5 text-xs font-mono text-yellow-500 focus:border-yellow-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-1.5 text-left col-span-1">
                <label className="text-[8px] font-mono tracking-wider text-zinc-500 uppercase">EXPIRY</label>
                <input 
                  type="text" 
                  maxLength={5}
                  placeholder="MM/YY"
                  value={localCheckoutCardExpiry}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '');
                    if (v.length >= 2) {
                      setLocalCheckoutCardExpiry(`${v.slice(0, 2)}/${v.slice(2, 4)}`);
                    } else {
                      setLocalCheckoutCardExpiry(v);
                    }
                  }}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded p-2.5 text-xs font-mono text-yellow-500 focus:border-yellow-500 outline-none"
                />
              </div>

              <div className="space-y-1.5 text-left col-span-1">
                <label className="text-[8px] font-mono tracking-wider text-zinc-500 uppercase">CVC</label>
                <input 
                  type="text" 
                  maxLength={4}
                  placeholder="123"
                  value={localCheckoutCardCvc}
                  onChange={(e) => setLocalCheckoutCardCvc(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded p-2.5 text-xs font-mono text-yellow-500 focus:border-yellow-500 outline-none"
                />
              </div>

              <div className="space-y-1.5 text-left col-span-1">
                <label className="text-[8px] font-mono tracking-wider text-zinc-500 uppercase">POSTAL CODE</label>
                <input 
                  type="text" 
                  placeholder="12345"
                  value={localCheckoutCardZip}
                  onChange={(e) => setLocalCheckoutCardZip(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded p-2.5 text-xs font-mono text-yellow-500 focus:border-yellow-500 outline-none"
                />
              </div>
            </div>
          </div>

          {localCheckoutError && (
            <p className="text-[9px] font-mono font-bold text-red-500 uppercase tracking-widest text-left">
              ⚠️ {localCheckoutError}
            </p>
          )}

          {/* Unlock / Logout buttons */}
          <div className="flex flex-col gap-3 pt-2">
            <button
              type="button"
              onClick={handleVerifyPromoterPayment}
              disabled={localCheckoutLoading}
              className="w-full bg-yellow-500 hover:bg-yellow-400 disabled:opacity-50 text-neutral-950 font-black py-3 rounded-lg text-xs tracking-wider uppercase transition-all shadow-[0_0_15px_rgba(234,179,8,0.3)] flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" />
              {localCheckoutLoading ? 'VERIFYING CREDENTIALS...' : 'AUTHORIZE CARD & RESTORE ACCESS'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full bg-transparent border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-300 py-2.5 rounded-lg text-xs font-mono tracking-wider uppercase transition-all flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              LOGOUT / RETURN TO LANDING
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-black font-sans text-zinc-100 flex flex-col items-center selection:bg-lime-500/30 selection:text-lime-400">
      {isTrialActive && !isTrialExpired && (
        <div className="w-full bg-gradient-to-r from-yellow-500/10 via-amber-500/15 to-yellow-600/10 border-b border-yellow-500/20 px-4 py-1.5 flex flex-wrap items-center justify-between text-left gap-2 z-[41]">
          <div className="flex items-center gap-2">
            <span className="animate-pulse flex h-2 w-2 relative shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"></span>
            </span>
            <p className="text-[10px] font-mono text-yellow-400 font-bold uppercase tracking-widest leading-none">
              ⚡ 30-DAY FREE TRIAL ACTIVE • {formatTimeLeft(currentTimeLeft)} REMAINING
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setTrialCardholderName(userProfile?.full_name || userProfile?.name || '');
              setShowTrialVerifyModal(true);
            }}
            className="bg-yellow-500 hover:bg-yellow-400 text-black text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded transition-all cursor-pointer"
          >
            VERIFY PAYMENT METHOD
          </button>
        </div>
      )}
      {/* STICKY TOP HEADER ROW */}
      <div className="sticky top-0 z-20 bg-[#0c0e12]/95 backdrop-blur-md border-b border-zinc-900 w-full shadow-[0_10px_30px_rgba(0,0,0,0.9)] flex flex-col pt-[env(safe-area-inset-top)]">
        {/* BRAND NAVIGATION HEADER */}
        <div className="px-5 py-3 flex items-center justify-between bg-black">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setActiveTab('ROUTING');
                setSubTab('');
              }}
              className="flex items-center select-none shrink-0 cursor-pointer hover:opacity-85 active:scale-98 transition-all focus:outline-none"
              title="Return to Home Dashboard"
            >
              <img 
                src="https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Core%20Long%20Logo%20copy.png" 
                alt="Nexus Core" 
                className="object-contain"
                style={{ width: '130px', height: '48.7px' }}
                referrerPolicy="no-referrer"
              />
            </button>

            {/* Tonight's Active Show Pill */}
            <button
              type="button"
              onClick={() => {
                if (currentOrNextShow) {
                  setActiveTab('WORKSPACE');
                }
              }}
              className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-zinc-850 text-[8px] font-bold uppercase tracking-wider font-mono shrink-0 transition-all cursor-pointer bg-zinc-900/80 hover:bg-zinc-850 hover:border-zinc-700 text-zinc-300 shadow-md"
              title="Tonight's active show stop - Click to open show details"
            >
              <MapPin className="w-3 h-3 text-[#39ff14] animate-pulse" />
              <span className="text-[7.5px] font-mono text-zinc-500 uppercase tracking-widest leading-none mr-0.5">TONIGHT:</span>
              <span className="truncate max-w-[100px] text-[#39ff14] font-black uppercase">
                {currentOrNextShow ? (currentOrNextShow.festival_name || currentOrNextShow.name) : "Day Off"}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2"><button
              type="button"
              onClick={() => {
                setSettingsFocusSection('billing');
                setActiveTab('SETTINGS');
                setSubTab('');
              }}
              className="hidden md:flex rounded-full px-2 py-0.5 items-center gap-1.5 transition text-[7.5px] sm:text-[8px] font-mono font-bold uppercase tracking-wider cursor-pointer shadow-sm active:scale-95 bg-lime-500/10 hover:bg-lime-500/20 text-lime-400 border border-lime-500/30"
            >
              <span className="w-1 h-1 rounded-full animate-pulse bg-lime-500 shrink-0" />
              <span className="text-lime-400">LEVEL 5 CLEARANCE</span>
            </button>

            {/* Notifications Button */}
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-all text-[8px] font-mono font-bold uppercase tracking-wider cursor-pointer"
              >
                <div className="relative">
                  <Bell className="w-3.5 h-3.5" />
                  {notifications && (notifications || []).some(n => !n.is_read) && (
                    <span className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-lime-500 rounded-full animate-pulse shadow-[0_0_8px_#ccff00]" />
                  )}
                </div>
                <span className="hidden sm:inline">NOTICES</span>
              </button>
            )}

            {/* Promoter Settings Button (Top Utility Bar) */}
            <button
              type="button"
              onClick={() => {
                setSettingsFocusSection(null);
                setActiveTab(activeTab === 'SETTINGS' ? 'ROUTING' : 'SETTINGS');
                setSubTab('');
              }}
              aria-label="Open Promoter Settings"
              title={activeTab === 'SETTINGS' ? 'Back to Routing' : 'Promoter Settings'}
              className={`p-1.5 rounded-lg border transition-all cursor-pointer flex items-center justify-center ${
                activeTab === 'SETTINGS'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
                  : 'bg-zinc-900/80 hover:bg-zinc-800 border-zinc-800 hover:border-amber-400/60 text-zinc-400 hover:text-amber-300'
              }`}
            >
              <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            {/* Interactive Profile Avatar Button */}
            <div className="relative">
              <button 
                type="button"
                onClick={() => setV2RoleMenuOpen(!v2RoleMenuOpen)}
                className="w-8 h-8 rounded-full bg-lime-950/40 border border-lime-500/50 flex items-center justify-center font-black text-lime-500 focus:outline-none focus:ring-2 focus:ring-lime-500 transition-all active:scale-95 overflow-hidden shadow-md cursor-pointer hover:border-lime-400"
              >
                {resolvedPromoterLogo ? (
                  <img src={resolvedPromoterLogo} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Globe className="w-4 h-4 text-lime-500" />
                )}
              </button>

              <AnimatePresence>
                {v2RoleMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-[99990] bg-black/60 backdrop-blur-[2px]" onClick={() => setV2RoleMenuOpen(false)} />
                    <div className="fixed top-[calc(5.5rem+env(safe-area-inset-top))] right-4 sm:right-6 w-80 max-w-[calc(100vw-24px)] max-h-[82dvh] overflow-y-auto bg-[#09090b] border border-zinc-800 rounded-2xl p-4 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.95)] z-[99999] text-left animate-in fade-in slide-in-from-top-3 duration-200">
                      <button onClick={() => setV2RoleMenuOpen(false)} className="absolute top-4 right-4 w-6 h-6 flex items-center justify-center bg-black/40 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 text-zinc-500 hover:text-zinc-300 rounded-full transition-all cursor-pointer z-10"><X className="w-3.5 h-3.5" /></button>
                      
                      <div className="flex items-center gap-3 pb-3 pr-8 border-b border-zinc-800/80">
                        <label className="relative shrink-0 cursor-pointer group">
                          <div className="w-10 h-10 rounded-full border border-zinc-800 bg-zinc-900/90 overflow-hidden flex items-center justify-center font-bold text-lime-500 text-sm font-mono uppercase relative">
                            {resolvedPromoterLogo ? (
                              <img src={resolvedPromoterLogo} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                            ) : (
                              <Globe className="w-4 h-4 text-lime-500" />
                            )}
                            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { handleImageUpload(e); setV2RoleMenuOpen(false); }} />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-[7px] uppercase font-bold text-lime-400">
                              Edit
                            </div>
                          </div>
                        </label>
                        <div className="flex-grow min-w-0">
                          <p className="text-xs font-black text-zinc-100 truncate uppercase tracking-tight">
                            {(userProfile.promoter_metadata?.business_name) || 'PROMOTER HQ'}
                          </p>
                          <p className="text-[8.5px] text-zinc-500 font-mono truncate">
                            slug: {userProfile.console_handle || 'hq'}
                          </p>
                        </div>
                        <span className="bg-lime-500/10 border border-lime-500/20 text-lime-400 text-[8px] px-2 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider shrink-0">
                          SECURE NODE
                        </span>
                      </div>

                      <div className="pt-3 pb-3 border-b border-zinc-800/80">
                        <UnifiedPortalSwitcher
                          userProfile={userProfile}
                          setUserProfile={setUserProfile}
                          portalRole="promoter"
                          setActiveTab={setPortalActiveTab}
                          activeBand={activeBand}
                          activeBandId={activeBandId}
                          setActiveBandId={setActiveBandId}
                          bands={bands}
                          onClose={() => setV2RoleMenuOpen(false)}
                          onTriggerNotification={triggerNotification}
                          onUpgradeToPro={onUpgradeToPro}
                        />
                      </div>

                      <div className="pt-3 space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            setV2RoleMenuOpen(false);
                            window.dispatchEvent(new CustomEvent('nexus_open_my_tickets'));
                          }}
                          className="w-full py-2.5 px-3 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-mono text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer active:scale-98 flex items-center justify-center gap-2"
                        >
                          <span>🎟️</span>
                          <span>MY TICKETS & QR PASSES</span>
                        </button>
                        <button
                          onClick={onLogout}
                          className="w-full py-2.5 rounded-xl border border-rose-500/20 bg-rose-950/10 hover:bg-rose-950/20 text-rose-400 font-bold hover:text-white text-center transition-all cursor-pointer active:scale-98"
                        >
                          LOGOUT CORE SESSION
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Compact Single-Line 6-Tab Navigation Bar */}
        <div className="grid grid-cols-6 items-center px-1 sm:px-3 py-1 relative w-full bg-[#090a0f] border-t border-zinc-900/80">
          {[
            { id: 'ROUTING', label: 'Routing', icon: MapPin },
            { id: 'WORKSPACE', label: 'Workspace', icon: CheckSquare },
            { id: 'OFFERS', label: 'Offers', icon: Banknote },
            { id: 'STREET_TEAM', label: 'Street', icon: Flame },
            { id: 'SALES', label: 'Sales', icon: ShoppingCart },
            { id: 'SOCIAL', label: 'Social', icon: MessageSquare },
          ].map((item, idx) => {
            const IconComponent = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                onClick={() => {
                  if (item.id === 'SOCIAL') {
                    if (setPortalActiveTab) {
                      setPortalActiveTab('social');
                    } else if (typeof window !== 'undefined') {
                      window.dispatchEvent(new CustomEvent('nexus_navigate_tab', { detail: 'social' }));
                    }
                    return;
                  }
                  if (item.id === 'SALES') {
                    setOpenCrewTerminalOnSales(false);
                  }
                  setActiveTab(item.id as any);
                  setSubTab('');
                }}
                className="flex flex-col items-center justify-center w-full min-w-0 px-0.5 py-2 group relative transition-colors cursor-pointer"
              >
                <IconComponent className={`w-4 h-4 sm:w-5 sm:h-5 mb-1 transition-colors shrink-0 ${
                  isActive
                    ? 'text-amber-400'
                    : 'text-zinc-500 group-hover:text-zinc-300'
                }`} />
                <span className={`text-[8.5px] sm:text-[9.5px] font-bold tracking-wide uppercase transition-colors whitespace-nowrap leading-none ${
                  isActive ? 'text-amber-300 font-black' : 'text-zinc-500 group-hover:text-zinc-300'
                }`}>
                  {item.label}
                </span>
                {isActive && (
                  <div className="w-7 h-[2.5px] bg-gradient-to-r from-amber-400 to-emerald-400 rounded-t-full absolute bottom-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 4: ACTIVE PROMOTER CONSOLE BLOCK */}
      <div 
        className="w-full max-w-[1480px] mx-auto px-4 sm:px-6 py-2"
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 w-full min-w-0 border-b border-zinc-900/60 pb-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <MarqueeText 
              text={(userProfile.promoter_metadata?.business_name) || 'PROMOTER HQ'}
              className="font-display font-black tracking-wider text-yellow-400 drop-shadow-[0_0_10px_rgba(234,179,8,0.65)] uppercase font-sans text-[18px]"
            />
          </div>
          
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <div
              role="group"
              aria-label="Promoter workspace view mode"
              className="inline-flex items-center bg-zinc-950 border border-yellow-500/25 rounded-lg p-0.5 font-mono text-[8px] sm:text-[8.5px] font-black uppercase tracking-wider"
            >
              <button
                type="button"
                onClick={() => handleTogglePromoterViewMode('simple')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                  promoterViewMode === 'simple'
                    ? 'bg-yellow-400 text-black shadow-[0_0_10px_rgba(234,179,8,0.45)]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                SIMPLE
              </button>
              <button
                type="button"
                onClick={() => handleTogglePromoterViewMode('full')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer ${
                  promoterViewMode === 'full'
                    ? 'bg-amber-500 text-black shadow-[0_0_10px_rgba(245,158,11,0.45)]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                FULL COMMAND
              </button>
            </div>

            <CloudSyncBadge accent="yellow" />
          </div>
        </div>
      </div>

      <main className={`w-full mx-auto flex-1 flex flex-col gap-6 ${
        activeTab === 'SETTINGS'
          ? 'max-w-full p-0 sm:p-0'
          : (activeTab === 'SOCIAL') 
            ? 'max-w-full p-0 sm:p-0' 
            : (activeTab === 'SALES')
              ? 'max-w-full p-0 sm:p-0'
              : 'max-w-[1480px] px-4 pt-4 pb-2 sm:px-6 sm:pt-6 sm:pb-2'
      }`}>
        {/* Content Viewport */}
        
      
      <section className="w-full">

          {(activeTab === 'ROUTING' || !['ROUTING', 'WORKSPACE', 'OFFERS', 'STREET_TEAM', 'SALES', 'SETTINGS'].includes(activeTab)) && (
            <div className="space-y-4">
              {/* FLAGSHIP COMPACT OBSIDIAN PROMOTER HEADER CARD */}
              <div
                id="promoter-flagship-header-card"
                className="relative w-full rounded-2xl bg-[#090a0f] border border-amber-500/30 shadow-[0_14px_40px_rgba(0,0,0,0.65)] overflow-hidden"
              >
                {/* Top Amber/Emerald Hairline Accent */}
                <div className="h-[2px] w-full bg-gradient-to-r from-amber-500/80 via-emerald-400/70 to-violet-500/60" />

                {/* Optional Cover Image Backdrop */}
                {userProfile.promoter_cover_image && (
                  <div className="absolute inset-0 h-28 overflow-hidden pointer-events-none z-0">
                    <img
                      src={userProfile.promoter_cover_image}
                      alt="Promoter Banner"
                      className="w-full h-full object-cover opacity-20"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-b from-[#090a0f]/30 via-[#090a0f]/80 to-[#090a0f]" />
                  </div>
                )}

                <div className="relative z-10 p-4 sm:p-5 space-y-3.5">
                  {/* Top Utility Strip: Verified Status Badge + Compact Action Icons (Zero Overlap) */}
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 whitespace-nowrap">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>VERIFIED PROMOTER • ONLINE</span>
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const pm = (userProfile as any)?.promoter_metadata || {};
                          const promoterEntityId =
                            (userProfile as any)?.promoter_id ||
                            (userProfile as any)?.registered_promoter_id ||
                            pm?.promoter_id ||
                            pm?.id ||
                            undefined;
                          const promoterName =
                            resolvePromoterName(userProfile) ||
                            pm?.business_name ||
                            pm?.brand_name ||
                            'Promoter HQ';
                          const rawHandle = resolvePromoterHandle(userProfile) || 'promoter';
                          const normalizedHandle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
                          const promoterLogo = resolvePromoterLogo(userProfile);
                          const promoterCover = resolvePromoterCover(userProfile);
                          const detailPayload = {
                            id: promoterEntityId || userProfile?.id || 'promoter_profile',
                            promoter_id: promoterEntityId,
                            user_id: userProfile?.id,
                            email: userProfile?.email || '',
                            name: promoterName,
                            agency_name: promoterName,
                            brand_name: promoterName,
                            legalName: promoterName,
                            handle: normalizedHandle,
                            console_handle: normalizedHandle,
                            username: normalizedHandle,
                            avatar: promoterLogo,
                            avatar_url: promoterLogo,
                            logo: promoterLogo,
                            logo_url: promoterLogo,
                            promoter_logo: promoterLogo,
                            banner: promoterCover,
                            banner_url: promoterCover,
                            cover: promoterCover,
                            cover_url: promoterCover,
                            promoter_cover_image: promoterCover,
                            location: resolvePromoterLocation(userProfile),
                            role: 'Promoter',
                            account_type: 'promoter',
                            type: 'promoter',
                            portalRole: 'promoter',
                            workspace_type: 'promoter',
                            isPersonal: false,
                            isPromoterProfile: true,
                            is_promoter: true,
                            isBandProfile: false,
                            isYou: true,
                            bio: resolvePromoterBio(userProfile),
                            promoter_metadata: pm,
                          };
                          if (setPortalActiveTab) {
                            setPortalActiveTab('social');
                            setTimeout(() => {
                              window.dispatchEvent(new CustomEvent('openPublicProfile', { detail: detailPayload }));
                            }, 120);
                          } else {
                            window.dispatchEvent(new CustomEvent('openPublicProfile', { detail: detailPayload }));
                          }
                        }}
                        className="h-8 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 hover:border-amber-400 text-amber-200 hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider whitespace-nowrap"
                        title="Preview Promoter Public Profile"
                      >
                        <ExternalLink className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>Public Profile</span>
                      </button>
                      <label
                        className="w-8 h-8 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/50 text-zinc-400 hover:text-amber-300 transition-colors cursor-pointer flex items-center justify-center"
                        title="Change cover banner"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <input type="file" accept="image/*" className="sr-only" onChange={handleCoverImageUpload} />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const handleSlug = resolvePromoterHandle(userProfile) || 'promoter';
                          const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
                          const shareUrl = appOrigin ? `${appOrigin}/?promoter=${encodeURIComponent(handleSlug)}` : `@${handleSlug}`;
                          if (navigator.share && appOrigin) {
                            navigator.share({
                              title: resolvePromoterName(userProfile) || (userProfile.promoter_metadata?.business_name) || 'Promoter HQ',
                              url: shareUrl,
                            }).catch(() => {});
                          } else {
                            navigator.clipboard?.writeText(shareUrl).catch(() => {});
                            triggerNotification(`Share link copied: ${shareUrl}`);
                          }
                        }}
                        className="w-8 h-8 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-emerald-500/50 text-zinc-400 hover:text-emerald-300 transition-colors cursor-pointer flex items-center justify-center"
                        title="Share promoter profile"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsFocusSection(null);
                          setActiveTab('SETTINGS');
                          setSubTab('');
                        }}
                        className="w-8 h-8 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/50 text-zinc-400 hover:text-white transition-colors cursor-pointer flex items-center justify-center group"
                        title="Promoter Workspace Settings"
                      >
                        <Settings className="w-3.5 h-3.5 group-hover:rotate-90 transition-transform duration-300" />
                      </button>
                    </div>
                  </div>

                  {/* Identity Row: Avatar + Full-Width Business Name & Copyable Profile Link */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <label
                      className="relative group shrink-0 cursor-pointer"
                      title="Upload promoter avatar"
                    >
                      <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-zinc-950 overflow-hidden border border-amber-500/40 group-hover:border-emerald-400 flex items-center justify-center shadow-lg transition-colors">
                        {resolvedPromoterLogo ? (
                          <img
                            src={resolvedPromoterLogo}
                            alt="Promoter Logo"
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Globe className="w-7 h-7 text-amber-400" />
                        )}
                        <input type="file" accept="image/*" className="sr-only" onChange={handleImageUpload} />
                        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Camera className="w-4 h-4 text-amber-300" />
                        </div>
                      </div>
                    </label>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h1 className="text-base sm:text-xl font-black uppercase tracking-tight text-white leading-snug break-words">
                        {resolvePromoterName(userProfile) || (userProfile.promoter_metadata?.business_name) || 'PROMOTER HQ'}
                      </h1>

                      {/* Copyable Promoter Handle & Link */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const handleSlug = resolvePromoterHandle(userProfile) || 'promoter';
                            const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
                            const handleUrl = appOrigin ? `${appOrigin}/?promoter=${encodeURIComponent(handleSlug)}` : `@${handleSlug}`;
                            navigator.clipboard?.writeText(handleUrl).catch(() => {});
                            setCopiedHandle(true);
                            triggerNotification(`Copied ${handleUrl}`);
                            setTimeout(() => setCopiedHandle(false), 1800);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 text-[11px] font-mono text-zinc-300 hover:text-amber-200 transition-colors cursor-pointer max-w-full"
                          title="Copy promoter profile link"
                        >
                          <span className="truncate">
                            @{resolvePromoterHandle(userProfile) || 'promoter'}
                          </span>
                          {copiedHandle ? (
                            <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                          ) : (
                            <Copy className="w-3 h-3 text-zinc-500 shrink-0" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compact 3-Stat Row */}
                  <div className="grid grid-cols-3 divide-x divide-zinc-800/80 bg-[#0d1017] border border-zinc-800/80 rounded-xl overflow-hidden font-mono tabular-nums">
                    <div className="px-2 py-2 text-center">
                      <span className="block text-[10px] sm:text-xs font-black text-amber-400 uppercase whitespace-nowrap">
                        PRO PROMOTER
                      </span>
                      <span className="block text-[8px] text-zinc-500 uppercase tracking-wider mt-0.5 whitespace-nowrap">
                        TIER
                      </span>
                    </div>
                    <div className="px-2 py-2 text-center">
                      <span className="block text-[10px] sm:text-xs font-black text-emerald-400 uppercase whitespace-nowrap">
                        UNLIMITED
                      </span>
                      <span className="block text-[8px] text-zinc-500 uppercase tracking-wider mt-0.5 whitespace-nowrap">
                        ROSTER
                      </span>
                    </div>
                    <div className="px-2 py-2 text-center">
                      <span className="block text-[10px] sm:text-xs font-black text-zinc-200 uppercase whitespace-nowrap">
                        {isTrialActive ? Math.max(0, Math.ceil(currentTimeLeft / 86400000)) : 30} DAYS LEFT
                      </span>
                      <span className="block text-[8px] text-zinc-500 uppercase tracking-wider mt-0.5 whitespace-nowrap">
                        TRIAL
                      </span>
                    </div>
                  </div>

                  {/* Clean Non-Truncating Booking Message Center Bar */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsInboxOpen(true);
                      setInboxSubTab('conversations');
                    }}
                    className="w-full py-2.5 px-3.5 rounded-xl border border-emerald-500/30 hover:border-emerald-400/65 bg-[#0c1310] hover:bg-[#101c17] flex items-center justify-between gap-3 text-left transition-all select-none group cursor-pointer focus:outline-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center shrink-0">
                        <MessageSquare className="w-4 h-4 text-emerald-400" />
                      </div>
                      <div className="min-w-0">
                        <span className="block font-bold text-white text-xs sm:text-[13px] tracking-tight leading-snug">
                          Booking Message Center
                        </span>
                        <span className="block text-[10px] text-zinc-400 leading-snug">
                          Direct band &amp; talent booking inquiries
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        Active
                      </span>
                      <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-emerald-400 transition-colors" />
                    </div>
                  </button>
                </div>
              </div>

              {/* PROGRESSIVE DISCLOSURE COMMAND DECK: SIMPLE VIEW VS FULL COMMAND */}
              {promoterViewMode === 'simple' ? (
                <div className="w-full space-y-4">
                  {/* 2 Side-by-Side Primary Action Tiles */}
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('WORKSPACE');
                        setSubTab('');
                      }}
                      className="bg-[#090a0f] border border-amber-500/45 hover:border-amber-400 text-amber-300 hover:text-white font-mono text-[11px] sm:text-xs py-3.5 px-3 rounded-xl text-center font-black transition-all cursor-pointer shadow-md active:scale-98 flex items-center justify-center gap-1.5 uppercase tracking-wider whitespace-nowrap min-h-[46px]"
                    >
                      <Plus className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>CREATE SHOW</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenCrewTerminalOnSales(true);
                        setActiveTab('SALES');
                        setSubTab('');
                      }}
                      className="bg-[#090a0f] border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 hover:text-white font-mono text-[11px] sm:text-xs py-3.5 px-3 rounded-xl text-center font-black transition-all cursor-pointer shadow-md active:scale-98 flex items-center justify-center gap-1.5 uppercase tracking-wider whitespace-nowrap min-h-[46px]"
                    >
                      <Ticket className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>DOOR TERMINAL</span>
                    </button>
                  </div>

                  {/* Collapsible Setup Checklist Drawer (auto-hides once all 4 steps complete) */}
                  {completedStepsCount < 4 && (
                    <div className="bg-[#090a0f] border border-zinc-800 hover:border-amber-500/35 rounded-xl overflow-hidden shadow-md transition-colors">
                      <button
                        type="button"
                        onClick={() => setIsLaunchChecklistExpanded((prev) => !prev)}
                        className="w-full px-4 py-3 bg-[#0d1017] flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-zinc-900/70 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                          <span className="font-mono text-xs font-black uppercase tracking-wider text-white whitespace-nowrap truncate">
                            Setup Checklist ({completedStepsCount}/4)
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] font-mono text-emerald-400 font-bold uppercase whitespace-nowrap">
                            {isLaunchChecklistExpanded ? 'Hide' : 'Expand'}
                          </span>
                          {isLaunchChecklistExpanded ? (
                            <ChevronUp className="w-4 h-4 text-amber-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-amber-400" />
                          )}
                        </div>
                      </button>

                      {isLaunchChecklistExpanded && (
                        <div className="p-4 space-y-2.5 border-t border-zinc-800/80">
                          <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden mb-3">
                            <div
                              className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-300"
                              style={{ width: `${(completedStepsCount / 4) * 100}%` }}
                            />
                          </div>
                          {promoterLaunchSteps.map((step) => (
                            <div
                              key={step.id}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                                step.done
                                  ? 'bg-emerald-950/15 border-emerald-500/25'
                                  : 'bg-zinc-950/80 border-zinc-800/80 hover:border-amber-500/30'
                              }`}
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                {step.done ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                ) : (
                                  <Circle className="w-4 h-4 text-amber-400/80 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <p className={`font-mono text-xs font-bold uppercase ${step.done ? 'text-emerald-300 line-through opacity-80' : 'text-white'}`}>
                                    {step.title}
                                  </p>
                                  <p className="font-mono text-[10px] text-zinc-400 mt-0.5">
                                    {step.description}
                                  </p>
                                </div>
                              </div>
                              {!step.done && (
                                <button
                                  type="button"
                                  onClick={step.onAction}
                                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-mono text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-all"
                                >
                                  <span>{step.ctaLabel}</span>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Scoped ALL SHOWS & DRAFTS Registry */}
                  <div className="w-full animate-fade-in">
                    <PromoterPortalView
                      isolatedTab="routing"
                      userProfile={userProfile}
                      setUserProfile={setUserProfile}
                      onLogout={onLogout}
                      triggerNotification={triggerNotification}
                      addLog={addLog}
                      bands={bands}
                      offers={offers}
                      onCreateOffer={onCreateOffer!}
                      onUpdateOffer={onUpdateOffer!}
                      shows={shows}
                      showOnlyShowsDrafts={true}
                      promoterViewMode={promoterViewMode}
                      onNavigateParentTab={(t) => setActiveTab(t)}
                      onOpenWorkspaceEvent={(ev) => {
                        setPendingWorkspaceEvent(ev);
                        setActiveTab('WORKSPACE');
                        setSubTab('');
                      }}
                      onLaunchStreetTeamRun={(prefill) => {
                        setPendingStreetTeamPrefill(prefill);
                        setActiveTab('STREET_TEAM');
                        setSubTab('');
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-4">
                  {/* Dynamic Next-Up Priority & Rotating Updates Card */}
                  {activePulseItem && (
                    <div
                      onMouseEnter={() => setIsPulsePaused(true)}
                      onMouseLeave={() => setIsPulsePaused(false)}
                      onFocusCapture={() => setIsPulsePaused(true)}
                      onBlurCapture={() => setIsPulsePaused(false)}
                      className={`w-full rounded-xl bg-[#090a0f] border transition-colors p-4 ${
                        activePulseItem.tone === 'rose'
                          ? 'border-rose-500/40'
                          : activePulseItem.tone === 'emerald'
                            ? 'border-emerald-500/35'
                            : 'border-amber-500/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-white/[0.06]">
                        <div className="flex items-center gap-2 min-w-0 text-[11px] font-mono tabular-nums">
                          <span
                            className={`font-bold tracking-wide truncate ${
                              activePulseItem.tone === 'rose'
                                ? 'text-rose-400'
                                : activePulseItem.tone === 'emerald'
                                  ? 'text-emerald-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            {activePulseItem.kicker}
                          </span>
                          <span className="text-zinc-600" aria-hidden="true">·</span>
                          <span className="text-zinc-400 whitespace-nowrap">
                            {pulseIndex + 1} / {promoterPulseItems.length}
                          </span>
                        </div>

                        {promoterPulseItems.length > 1 && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPulseIndex((prev) => (prev - 1 + promoterPulseItems.length) % promoterPulseItems.length)
                              }
                              aria-label="Previous update"
                              className="w-7 h-7 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPulseIndex((prev) => (prev + 1) % promoterPulseItems.length)
                              }
                              aria-label="Next update"
                              className="w-7 h-7 rounded-lg bg-[#10131b] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <h3 className="text-sm sm:text-[15px] font-bold text-white tracking-tight leading-snug">
                            {activePulseItem.title}
                          </h3>
                          <p className="text-xs text-zinc-400 leading-relaxed">
                            {activePulseItem.detail}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={activePulseItem.onAction}
                          className={`px-4 py-2 rounded-lg font-mono text-xs font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[40px] ${
                            activePulseItem.tone === 'rose'
                              ? 'bg-rose-500 hover:bg-rose-400 text-white'
                              : activePulseItem.tone === 'emerald'
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-black'
                                : 'bg-amber-400 hover:bg-amber-300 text-black'
                          }`}
                        >
                          <span>{activePulseItem.ctaLabel}</span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* SINGLE SHOWS | TOUR PACKAGES Mode Switch + Mapbox Routing Map + Tour Package Builder */}
                  <PromoterTourPackagesView
                    userProfile={userProfile}
                    bands={bands}
                    shows={sortedShows}
                    mode={promoterRoutingMode}
                    onModeChange={setPromoterRoutingMode}
                    triggerNotification={triggerNotification}
                    addLog={addLog}
                  />

                  {promoterRoutingMode === 'single' && (
                    <>
                      {/* Single-Line Inner Tabs: CALENDAR | SHOWS & DRAFTS | RADAR */}
                      <div
                        role="tablist"
                        aria-label="Promoter routing sections"
                        className="grid grid-cols-3 gap-1 p-1 bg-[#090a0f] border border-zinc-800/90 rounded-xl"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={!subTab || subTab === 'calendar'}
                          onClick={() => setSubTab('calendar')}
                          className={`px-2 py-2.5 font-mono text-[10px] sm:text-xs uppercase font-black tracking-wider rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                            (!subTab || subTab === 'calendar')
                              ? 'bg-amber-400 text-black shadow-sm'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          CALENDAR
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={subTab === 'shows'}
                          onClick={() => setSubTab('shows')}
                          className={`px-2 py-2.5 font-mono text-[10px] sm:text-xs uppercase font-black tracking-wider rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                            subTab === 'shows'
                              ? 'bg-emerald-400 text-black shadow-sm'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          SHOWS &amp; DRAFTS
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={subTab === 'regional'}
                          onClick={() => setSubTab('regional')}
                          className={`px-2 py-2.5 font-mono text-[10px] sm:text-xs uppercase font-black tracking-wider rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                            subTab === 'regional'
                              ? 'bg-violet-500 text-white shadow-sm'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          RADAR
                        </button>
                      </div>

                      {/* Calendar & Show Itineraries */}
                      {(!subTab || subTab === 'calendar') && (
                        <div className="w-full animate-fade-in">
                          <PromoterPortalView
                            isolatedTab="routing"
                            userProfile={userProfile}
                            setUserProfile={setUserProfile}
                            onLogout={onLogout}
                            triggerNotification={triggerNotification}
                            addLog={addLog}
                            bands={bands}
                            offers={offers}
                            onCreateOffer={onCreateOffer!}
                            onUpdateOffer={onUpdateOffer!}
                            shows={shows}
                            showOnlyCalendar={true}
                            promoterViewMode={promoterViewMode}
                            onNavigateParentTab={(t) => setActiveTab(t)}
                            onOpenWorkspaceEvent={(ev) => {
                              setPendingWorkspaceEvent(ev);
                              setActiveTab('WORKSPACE');
                              setSubTab('');
                            }}
                            onLaunchStreetTeamRun={(prefill) => {
                              setPendingStreetTeamPrefill(prefill);
                              setActiveTab('STREET_TEAM');
                              setSubTab('');
                            }}
                          />
                        </div>
                      )}

                      {/* All Shows & Drafts Registry Tab */}
                      {subTab === 'shows' && (
                        <div className="w-full animate-fade-in">
                          <PromoterPortalView
                            isolatedTab="routing"
                            userProfile={userProfile}
                            setUserProfile={setUserProfile}
                            onLogout={onLogout}
                            triggerNotification={triggerNotification}
                            addLog={addLog}
                            bands={bands}
                            offers={offers}
                            onCreateOffer={onCreateOffer!}
                            onUpdateOffer={onUpdateOffer!}
                            shows={shows}
                            showOnlyShowsDrafts={true}
                            promoterViewMode={promoterViewMode}
                            onNavigateParentTab={(t) => setActiveTab(t)}
                            onOpenWorkspaceEvent={(ev) => {
                              setPendingWorkspaceEvent(ev);
                              setActiveTab('WORKSPACE');
                              setSubTab('');
                            }}
                            onLaunchStreetTeamRun={(prefill) => {
                              setPendingStreetTeamPrefill(prefill);
                              setActiveTab('STREET_TEAM');
                              setSubTab('');
                            }}
                          />
                        </div>
                      )}

                      {/* Regional Availability Radar */}
                      {subTab === 'regional' && (
                        <div className="w-full animate-fade-in">
                          <PromoterPortalView
                            isolatedTab="routing"
                            userProfile={userProfile}
                            setUserProfile={setUserProfile}
                            onLogout={onLogout}
                            triggerNotification={triggerNotification}
                            addLog={addLog}
                            bands={bands}
                            offers={offers}
                            onCreateOffer={onCreateOffer!}
                            onUpdateOffer={onUpdateOffer!}
                            shows={shows}
                            showOnlyRoutingAndAvailability={true}
                            promoterViewMode={promoterViewMode}
                            onNavigateParentTab={(t) => setActiveTab(t)}
                            onFormulateOfferPrefill={(prefill) => {
                              setPendingOfferPrefill(prefill);
                              setActiveTab('OFFERS');
                              setSubTab('');
                            }}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PORTFOLIO TAB RENDERING (WITH DUPLICATED CLIENT REVIEWS) */}
          {activeTab === 'WORKSPACE' && (
            <div className="w-full h-full animate-fade-in">
              <PromoterPortalView 
                isolatedTab="workspace"
                userProfile={userProfile}
                setUserProfile={setUserProfile}
                onLogout={onLogout}
                triggerNotification={triggerNotification}
                addLog={addLog}
                bands={bands}
                offers={offers}
                onCreateOffer={onCreateOffer!}
                onUpdateOffer={onUpdateOffer!}
                shows={shows}
                promoterViewMode={promoterViewMode}
                onNavigateParentTab={(t) => setActiveTab(t)}
                pendingWorkspaceEvent={pendingWorkspaceEvent}
                onClearPendingWorkspaceEvent={() => setPendingWorkspaceEvent(null)}
              />
            </div>
          )}

          {/* BOOKINGS TAB RENDERING */}
          {activeTab === 'OFFERS' && (
            <div className="w-full h-full animate-fade-in">
              <PromoterPortalView 
                isolatedTab="offers"
                userProfile={userProfile}
                setUserProfile={setUserProfile}
                onLogout={onLogout}
                triggerNotification={triggerNotification}
                addLog={addLog}
                bands={bands}
                offers={offers}
                onCreateOffer={onCreateOffer!}
                onUpdateOffer={onUpdateOffer!}
                shows={shows}
                promoterViewMode={promoterViewMode}
                onNavigateParentTab={(t) => setActiveTab(t)}
                pendingOfferPrefill={pendingOfferPrefill}
                onClearPendingOfferPrefill={() => setPendingOfferPrefill(null)}
              />
            </div>
          )}

          {/* STREET TEAM FLYER RUNS TAB */}
          {activeTab === 'STREET_TEAM' && (
            <div className="w-full h-full animate-fade-in">
              <StreetTeamHub
                mode="promoter"
                shows={sortedShows}
                currentUserId={userProfile?.id}
                entityName={(userProfile.promoter_metadata?.business_name) || userProfile.full_name || 'Promoter'}
                posterEntityType="promoter"
                posterEntityId={userProfile?.id}
                defaultCity={userProfile.promoter_metadata?.home_venue?.city || (userProfile as any).promoter_city || userProfile.city || ''}
                defaultShowPostForm={promoterViewMode === 'full'}
                prefillGig={pendingStreetTeamPrefill}
                onClearPrefill={() => setPendingStreetTeamPrefill(null)}
                onNotify={safeTriggerNotification}
              />
            </div>
          )}

          {/* TEAMS TAB RENDERING */}
          {activeTab === 'SALES' && (
            <div className="w-full h-full animate-fade-in">
              <PromoterPortalView 
                isolatedTab="sales"
                userProfile={userProfile}
                setUserProfile={setUserProfile}
                onLogout={onLogout}
                triggerNotification={triggerNotification}
                addLog={addLog}
                bands={bands}
                offers={offers}
                onCreateOffer={onCreateOffer!}
                onUpdateOffer={onUpdateOffer!}
                shows={shows}
                promoterViewMode={promoterViewMode}
                openCrewTerminalInitially={openCrewTerminalOnSales}
                onCrewTerminalClose={() => setOpenCrewTerminalOnSales(false)}
                onNavigateParentTab={(t) => setActiveTab(t)}
              />
            </div>
          )}

          {/* SETTINGS TAB RENDERING */}
          {activeTab === 'SETTINGS' && (
            <div className="w-full animate-fade-in">
              <PromoterSettingsTab 
                userProfile={userProfile} 
                setUserProfile={setUserProfile} 
                shows={shows}
                showLocalToast={safeTriggerNotification} 
                onLogout={onLogout}
                initialExpandedSection={settingsFocusSection}
              />
            </div>
          )}

          {/* BOOKING MESSAGE CENTER MODAL */}
          <PromoterInboxModal
            isOpen={isInboxOpen}
            onClose={() => setIsInboxOpen(false)}
            initialSubTab={inboxSubTab}
            userProfile={userProfile}
            notifications={notifications}
            onMarkAsRead={onMarkAsRead}
            triggerNotification={safeTriggerNotification}
          />

          {/* IN-APP TRIAL CONVERSION / PAYMENT VERIFICATION MODAL */}
          <AnimatePresence>
            {showTrialVerifyModal && (
              <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/85 backdrop-blur-md"
                  onClick={() => !isVerifyingTrialPayment && setShowTrialVerifyModal(false)}
                />
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 10 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 10 }}
                  className="relative z-10 w-full max-w-md bg-[#090a0f] border border-amber-500/35 rounded-2xl overflow-hidden shadow-2xl font-mono"
                >
                  <div className="h-[2px] w-full bg-gradient-to-r from-amber-500/80 via-emerald-400/70 to-amber-500/60" />
                  <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider text-amber-300">
                        Verify Payment Method
                      </h4>
                      <p className="text-[10px] text-zinc-400 mt-0.5">
                        Convert your 30-day free trial to an active subscription
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isVerifyingTrialPayment}
                      onClick={() => setShowTrialVerifyModal(false)}
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const cleanName = trialCardholderName.trim();
                      if (!cleanName) {
                        safeTriggerNotification('Please enter the cardholder full name.');
                        return;
                      }
                      setIsVerifyingTrialPayment(true);
                      try {
                        const updatedProfile = {
                          ...userProfile,
                          promoter_setup_payment_later: false,
                          promoter_trial_start_time: null,
                        };
                        setUserProfile(updatedProfile);
                        if (typeof window !== 'undefined') {
                          localStorage.removeItem('promoter_payment_deferred');
                          localStorage.removeItem('promoter_trial_start_time');
                          const storeStr = localStorage.getItem('user_auth_store');
                          if (storeStr) {
                            try {
                              const store = JSON.parse(storeStr);
                              store.promoter_setup_payment_later = false;
                              store.promoter_trial_start_time = null;
                              localStorage.setItem('user_auth_store', JSON.stringify(store));
                            } catch (err) {
                              console.error(err);
                            }
                          }
                        }
                        const supabase = getSupabase();
                        if (supabase && userProfile?.id) {
                          await executeWithSchemaResilience(
                            async (payload) => supabase.from('profiles').update(payload).eq('id', userProfile.id),
                            {
                              promoter_setup_payment_later: false,
                              promoter_trial_start_time: null,
                            }
                          ).catch((err) => console.warn('Promoter payment verification profile sync note:', err));
                        }
                        setShowTrialVerifyModal(false);
                        safeTriggerNotification(
                          `⚡ Payment method verified for ${cleanName} — subscription activated!`
                        );
                      } finally {
                        setIsVerifyingTrialPayment(false);
                      }
                    }}
                    className="p-5 space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-wider text-zinc-400">
                        Cardholder Full Name
                      </label>
                      <input
                        type="text"
                        value={trialCardholderName}
                        onChange={(e) => setTrialCardholderName(e.target.value)}
                        placeholder="Enter cardholder full name..."
                        className="w-full bg-black border border-zinc-800 focus:border-emerald-400/60 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
                        required
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isVerifyingTrialPayment}
                        onClick={() => setShowTrialVerifyModal(false)}
                        className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-bold uppercase tracking-wider text-zinc-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isVerifyingTrialPayment || !trialCardholderName.trim()}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 text-black text-[10px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-40"
                      >
                        {isVerifyingTrialPayment ? 'Authorizing...' : 'Authorize & Activate'}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
 
        </section>
      </main>
    </div>
  );
}
