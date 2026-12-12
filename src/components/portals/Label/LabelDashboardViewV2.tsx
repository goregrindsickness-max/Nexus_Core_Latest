import MerchandisePrintersView from '../Band/MerchandisePrintersView';
import TeamBillingTab from './TeamBillingTab';
import AddItemView from '../Band/AddItemView';
import React, { useState, useEffect, useRef } from 'react';
import { UserProfile, hasRegisteredWorkspace } from '../../../types';
import { Power, Globe, Users, User, DollarSign, Database, Activity, RefreshCw, Settings, X, Home, Lock, Sparkles, Layers, LogOut, Bell, Building, Building2, MapPin, MessageSquare, ArrowLeft, Send, CheckSquare, Check, Plus, AlertTriangle, TrendingUp, Shield, BarChart3, Radio, Heart, MessageCircle, Play, Pause, Square, SkipBack, SkipForward, Disc, Volume2, Truck, Tag, Edit, Trash2, Upload, ShoppingBag, ShoppingCart, CreditCard, Calendar, ArrowRightLeft, Package, Box, Banknote, ChevronDown, Calculator, Palette, Info, Search, Pin, Flame, Rocket, ThumbsUp, Menu, Archive, FolderKanban, ArrowRight, ExternalLink, Headphones, Copy, Download, FileText, Ticket, Music, Wrench, Zap } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ErrorBoundary } from '../../ErrorBoundary';
import ReleasesCatalogTab from './ReleasesCatalogTab';
import MarqueeText from '../../MarqueeText';
import CloudSyncBadge from '../../CloudSyncBadge';
import { UnifiedPortalSwitcher } from '../../navigation/UnifiedPortalSwitcher';
import { formatCaseSensitiveEntityName } from '../../social/navigation/SwipableWorkspaceEntityCard';
import { FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import CashDrawerView from '../Band/CashDrawerView';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import {
  LabelSettingsDrawer,
  LabelInboxDrawer,
  LabelBundleModal,
  LabelOnboardBandModal,
  LabelPingBandModal,
  LabelShipRoadStockModal,
  LabelReAuditSplitModal,
  LabelWarehouseRestockModal,
  LabelMerchIntakeModal,
  LabelOAuthModal,
  LabelBandAssetVaultModal,
  LabelSyncDiscographyModal,
  LabelRoyaltyStatementModal,
  type OnboardBandContractPayload,
  type OnboardBandDraft,
} from './modals';
import { resolveLabelSubscriptionSummary } from '../../../config/labelBilling';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip, CartesianGrid } from 'recharts';
import { labelCatalogStore, profileStore } from "../../../utils/indexedDB";
import { getSupabase, uploadBase64ToStorage } from '../../../supabase';
import { authFetch } from '../../../utils/apiConfig';
import { fetchPayoutLedgerFromServer, disburseLedgerOnServer } from '../../../services/payoutRoutingService';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import { COUNTRIES, isUnitedStatesCountry, normalizeCountryCode } from '../../../constants/location';
import {
  fetchLabelWorkspaceSnapshot,
  persistLabelWorkspaceSnapshot,
  saveLabelProfileSettingsToSupabase,
  saveLabelViewModeToSupabase,
  fetchLabelInboxFromSupabase,
  sendLabelInboxMessageToSupabase,
  getScopedLabelCatalogKey,
  persistLabelRosterBandAndOffer,
  updateLabelRosterBandInSupabase,
  fetchIncomingLabelDemoPitches,
  persistLabelDemoSubmissionToSupabase,
  fetchBandCommunityDiscography,
  importCommunityReleasesToLabelCatalog,
  formatCatalogNumber,
  sanitizeSlug,
  upsertWarehouseCatalogItemToSupabase,
  RELEASE_PIPELINE_STAGES,
  LabelWorkspaceSnapshot,
  LabelTeamMember,
  LabelRosterBand,
  LabelDemoSubmission,
} from '../../../services/labelService';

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

interface LabelDashboardViewV2Props {
  userProfile: UserProfile;
  setUserProfile: (profile: UserProfile) => void;
  onLogout: () => void;
  notifications?: any[];
  onOpenNotifications?: () => void;
  triggerNotification?: (message: string) => void;
  setActiveTab?: (tab: string) => void;
}

export default function LabelDashboardViewV2({ 
  userProfile, 
  setUserProfile, 
  onLogout,
  notifications,
  onOpenNotifications,
  triggerNotification,
  setActiveTab: setPortalActiveTab
}: LabelDashboardViewV2Props) {
  const [activeClearanceLevel, setActiveClearanceLevel] = useState<number>(() => {
    const saved = localStorage.getItem('activeClearanceLevel');
    return saved ? parseInt(saved, 10) : 5;
  });

  const localePrefs = useLocalePreferences();
  const labelCurrency = normalizeCurrencyCode((userProfile as any).currency || localePrefs.currency);
  const labelCurrencySymbol = getCurrencySymbol(labelCurrency);
  const isUsTaxJurisdiction = isUnitedStatesCountry(
    userProfile.label_shipping_country || userProfile.country || ''
  );
  const formatLabelMoney = (val: number) => formatCurrency(val, labelCurrency);

  const effectiveLabelId = userProfile.label_id || userProfile.id || 'default';
  const rawLabelName = (userProfile.label_company_name || (userProfile as any).label_name || '').trim();
  const labelDisplayName =
    rawLabelName && !['NEXUS LABEL HQ', 'NEXUS CORE RECORDS', 'RECORD LABEL'].includes(rawLabelName.toUpperCase())
      ? rawLabelName
      : 'MY RECORD LABEL';

  const [activeTab, setActiveTab] = useState<'ROSTER'|'CATALOG'|'SALES'|'FINANCE'|'SOCIAL'|'SETTINGS'>(() => {
    try {
      const saved = (localStorage.getItem('label_active_tab') || '').toUpperCase();
      if (['ROSTER', 'CATALOG', 'SALES', 'FINANCE', 'SOCIAL', 'SETTINGS'].includes(saved)) {
        return saved as any;
      }
    } catch {}
    return 'ROSTER';
  });
  const [subTab, setSubTab] = useState<string>('');
  const [viewMode, setViewMode] = useState<'simple' | 'full'>(() => {
    if (userProfile?.label_view_mode === 'full' || userProfile?.label_view_mode === 'simple') {
      return userProfile.label_view_mode;
    }
    try {
      const saved = localStorage.getItem('nexus_label_view_mode');
      if (saved === 'full' || saved === 'simple') return saved;
    } catch {}
    return 'simple';
  });

  const handleToggleViewMode = (nextMode: 'simple' | 'full') => {
    setViewMode(nextMode);
    try {
      localStorage.setItem('nexus_label_view_mode', nextMode);
    } catch {}

    if (nextMode === 'simple') {
      if (subTab === 'calendar') setSubTab('roster');
      if (subTab === 'warehouse' || subTab === 'merchandise-printers') setSubTab('storefront');
      if (subTab === 'analytics') setSubTab('royalties');
    }

    const updatedProfile: UserProfile = {
      ...userProfile,
      active_workspace: 'label',
      label_view_mode: nextMode,
    };
    setUserProfile(updatedProfile);
    try {
      localStorage.setItem('nexus_core_user_profile', JSON.stringify(updatedProfile));
      window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: updatedProfile }));
    } catch {}
    saveLabelViewModeToSupabase(userProfile?.id, nextMode).catch(() => {});
  };

  useEffect(() => {
    try {
      localStorage.setItem('label_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    const handleLabelNav = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const targetTab = String(detail?.tab || '').toUpperCase();
      if (['ROSTER', 'CATALOG', 'SALES', 'FINANCE', 'SOCIAL', 'SETTINGS'].includes(targetTab)) {
        setActiveTab(targetTab as any);
        setSubTab(detail?.subTab || '');
      }
    };
    window.addEventListener('nexus_label_nav', handleLabelNav);
    return () => window.removeEventListener('nexus_label_nav', handleLabelNav);
  }, []);

  const [isSpecsDrawerOpen, setIsSpecsDrawerOpen] = useState(false);
  const [specsDraft, setSpecsDraft] = useState<UserProfile>(userProfile);
  const [isSavingSpecs, setIsSavingSpecs] = useState(false);
  const [isChecklistCollapsed, setIsChecklistCollapsed] = useState(false);
  const [isChecklistDismissed, setIsChecklistDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nexus_label_checklist_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [statementBand, setStatementBand] = useState<LabelRosterBand | null>(null);
  const [isQuickOpsOpen, setIsQuickOpsOpen] = useState(false);
  const [v2RoleMenuOpen, setV2RoleMenuOpen] = useState(false);
  const [teamMembers, setTeamMembers] = useState<LabelTeamMember[]>([]);
  const [activePosShowId, setActivePosShowId] = useState<string>('');
  const [editingEinBandId, setEditingEinBandId] = useState<string | null>(null);
  const [einDraftInput, setEinDraftInput] = useState<string>('');
  const isSnapshotHydratedRef = useRef(false);

  const openSpecsDrawer = () => {
    setSpecsDraft({ ...userProfile });
    setBandRosterInput(Array.isArray(userProfile.label_band_roster) ? userProfile.label_band_roster.join(', ') : '');
    setSubLabelsInput(Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels.join(', ') : '');
    setIsSpecsDrawerOpen(true);
  };

  const handleCommitSpecs = async () => {
    setIsSavingSpecs(true);
    try {
      const nextProfile: UserProfile = {
        ...userProfile,
        ...specsDraft,
        active_workspace: 'label',
      };
      setUserProfile(nextProfile);
      try {
        localStorage.setItem('nexus_core_user_profile', JSON.stringify(nextProfile));
        window.dispatchEvent(new CustomEvent('nexus_core_user_profile_updated', { detail: nextProfile }));
      } catch {}
      await saveLabelProfileSettingsToSupabase(nextProfile);
      showLocalToast('LABEL SETTINGS SAVED TO CLOUD.');
      setIsSpecsDrawerOpen(false);
    } finally {
      setIsSavingSpecs(false);
    }
  };

  // Local text states for settings inputs to prevent character lockout during typing
  const [bandRosterInput, setBandRosterInput] = useState(() => Array.isArray(userProfile.label_band_roster) ? userProfile.label_band_roster.join(', ') : '');
  const [subLabelsInput, setSubLabelsInput] = useState(() => Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels.join(', ') : '');
  const [expandedClusters, setExpandedClusters] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const joined = Array.isArray(userProfile.label_band_roster) ? userProfile.label_band_roster.join(', ') : '';
    const cleanedJoined = bandRosterInput.split(',').map(x => x.trim()).filter(Boolean).join(', ');
    const profileJoined = Array.isArray(userProfile.label_band_roster) ? userProfile.label_band_roster.map(x => x.trim()).filter(Boolean).join(', ') : '';
    if (cleanedJoined !== profileJoined) {
      setBandRosterInput(joined);
    }
  }, [userProfile.label_band_roster]);

  useEffect(() => {
    const joined = Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels.join(', ') : '';
    const cleanedJoined = subLabelsInput.split(',').map(x => x.trim()).filter(Boolean).join(', ');
    const profileJoined = Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels.map(x => x.trim()).filter(Boolean).join(', ') : '';
    if (cleanedJoined !== profileJoined) {
      setSubLabelsInput(joined);
    }
  }, [userProfile.label_sub_labels]);

  useEffect(() => {
    if (userProfile && Array.isArray(userProfile.label_band_roster)) {
      const names = userProfile.label_band_roster.map((n: string) => n.trim()).filter(Boolean);
      if (names.length > 0) {
        setLabelRosterData(prev => {
          const updated = names.map((name, index) => {
            const existing = prev.find(b => b.name.toUpperCase() === name.toUpperCase());
            if (existing) {
              return existing;
            }
            const handle = name.toLowerCase().replace(/[^a-z0-9]/g, '');
            return {
              id: `b_${handle || index}`,
              name: name.toUpperCase(),
              handle: handle,
              status: "OFF-CYCLE",
              inventory_level: Math.floor(Math.random() * 40) + 10,
              revenue_split: 50,
              digital_split: 70,
              pending_ledger: 0.00,
              active_lp: `NX-${String(index + 1).padStart(3, '0')}`
            };
          });
          
          const prevNamesJoined = prev.map(b => b.name.toUpperCase()).join(',');
          const updatedNamesJoined = updated.map(b => b.name.toUpperCase()).join(',');
          if (prevNamesJoined !== updatedNamesJoined) {
            return updated;
          }
          return prev;
        });
      }
    }
  }, [userProfile?.label_band_roster]);

  // Synchronize active tab authorization and isPosMode for Level 1 Temp Assistant
  useEffect(() => {
    const tabAccessLevels: Record<string, number> = {
      ROSTER: 2,
      CATALOG: 3,
      SALES: 1,
      FINANCE: 4,
      SOCIAL: 3,
      SETTINGS: 1
    };
    const subTabAccessLevels: Record<string, number> = {
      roster: 2,
      calendar: 2,
      storefront: 1,
      warehouse: 4,
      'merchandise-printers': 3,
      royalties: 4,
      analytics: 3
    };

    const requiredLevel = subTabAccessLevels[subTab] || tabAccessLevels[activeTab];
    if (requiredLevel && activeClearanceLevel < requiredLevel) {
      if (activeClearanceLevel === 1) {
        setActiveTab('SALES');
        setSubTab('storefront');
      } else {
        setActiveTab('ROSTER');
        setSubTab('roster');
      }
    }

    if (activeClearanceLevel === 1) {
      setIsPosMode(true);
    }
  }, [activeClearanceLevel, activeTab, subTab]);
  const [labelOAuthProcessor, setLabelOAuthProcessor] = useState<{ id: 'stripe' | 'paypal'; name: string } | null>(null);
  const [labelOAuthStep, setLabelOAuthStep] = useState(0);

  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
        return;
      }
      
      if (event.data?.type === 'STRIPE_AUTH_SUCCESS') {
        const stripeId = event.data.stripeUserId;
        const nextProfile: UserProfile = {
          ...userProfile,
          active_workspace: 'label',
          stripe_account_id: stripeId,
          label_stripe_connected: true
        };
        setUserProfile(nextProfile);
        saveLabelProfileSettingsToSupabase(nextProfile).catch(() => {});
        setLabelOAuthStep(2);
        showLocalToast("Stripe Connect account successfully linked!");
      }
      
      if (event.data?.type === 'PAYPAL_AUTH_SUCCESS') {
        const email = event.data.email;
        const nextProfile: UserProfile = {
          ...userProfile,
          active_workspace: 'label',
          paypal_email: email,
          label_paypal_connected: true
        };
        setUserProfile(nextProfile);
        saveLabelProfileSettingsToSupabase(nextProfile).catch(() => {});
        setLabelOAuthStep(2);
        showLocalToast("PayPal Account successfully linked!");
      }
    };
    
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [userProfile, setUserProfile]);
  const isBandAllowed = hasRegisteredWorkspace(userProfile, 'band');
  const isCreativeAllowed = hasRegisteredWorkspace(userProfile, 'creative');
  const isPromoterAllowed = hasRegisteredWorkspace(userProfile, 'promoter');
  const isLabelAllowed = hasRegisteredWorkspace(userProfile, 'label');
  const [currentMonth, setCurrentMonth] = useState(() => new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(() => new Date().getFullYear());

  // --- TELEMETRY STATES ---
  const [selectedTelemetrySector, setSelectedTelemetrySector] = useState<string>('');
  const [telemetryFrequency, setTelemetryFrequency] = useState<string>("Ku-Band (14.2 GHz)");
  const [isTelemetryPinging, setIsTelemetryPinging] = useState<boolean>(false);
  const [telemetrySignalGain, setTelemetrySignalGain] = useState<number>(0);
  const [noiseCancellationPercent, setNoiseCancellationPercent] = useState<number>(85);
  const [satelliteLogs, setSatelliteLogs] = useState<string[]>([]);

  const handleTriggerSatellitePing = () => {
    if (isTelemetryPinging) return;
    setIsTelemetryPinging(true);
    setSatelliteLogs(prev => [
      `[SYNC] Refreshing live storefront & transaction metrics (${new Date().toLocaleTimeString()})`,
      ...prev.slice(0, 19)
    ]);
    refreshLabelFinancialLedger().finally(() => {
      setIsTelemetryPinging(false);
    });
  };

  const [productionEvents, setProductionEvents] = useState<{id: string; title: string; bandId: string; bandName: string; date: string; type: string; color: string; textColor: string; borderColor: string; bgColor: string; details: string; immediateAction?: boolean; itemIdToHighlight?: string}[]>([]);

  const [openEventId, setOpenEventId] = useState<string | null>(null);
  const [isAddEventModalOpen, setIsAddEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<any | null>(null);
  const [isAlertDrawerOpen, setIsAlertDrawerOpen] = useState(false);
  const [calendarFilter, setCalendarFilter] = useState('ALL');

  // Form states
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [formBandId, setFormBandId] = useState('general');
  const [formType, setFormType] = useState('LIVE');
  const [formDetails, setFormDetails] = useState('');

  const [formImmediateAction, setFormImmediateAction] = useState(false);

  const [labelRosterData, setLabelRosterData] = useState<LabelRosterBand[]>([]);
  
  // ==========================================
  // CUSTOM HOOKS & STATE FOR OPERATIONAL PANELS
  // ==========================================
  const [selectedCatalogBandId, setSelectedCatalogBandId] = useState<string | null>(null);
  const [localToast, setLocalToast] = useState<string | null>(null);

  // ONBOARD NEW BAND CONTRACT MODAL & ROSTER FULL COMMAND STATES
  const [isOnboardModalOpen, setIsOnboardModalOpen] = useState(false);
  const [onboardBandDraft, setOnboardBandDraft] = useState<OnboardBandDraft | null>(null);
  const [syncDiscographyModalState, setSyncDiscographyModalState] = useState<{
    isOpen: boolean;
    bandId?: string | null;
    postOnboardContext?: { bandName: string; autoImportedCount: number } | null;
  }>({ isOpen: false });
  const [imprintFilter, setImprintFilter] = useState<string>('ALL');
  const [activeVaultBand, setActiveVaultBand] = useState<LabelRosterBand | null>(null);
  const [activeVaultTab, setActiveVaultTab] = useState<'deal' | 'vault'>('deal');
  const [demoSubmissions, setDemoSubmissions] = useState<LabelDemoSubmission[]>([]);
  const [isDemosCollapsed, setIsDemosCollapsed] = useState(false);
  const [isLoggingDemo, setIsLoggingDemo] = useState(false);
  const [demoForm, setDemoForm] = useState({
    bandName: '',
    demoTitle: '',
    demoUrl: '',
    contactEmail: '',
    genre: '',
    pitchNotes: '',
  });

  // Operational states
  const [activePingBand, setActivePingBand] = useState<any | null>(null);
  const [pingMessage, setPingMessage] = useState('');

  const [activeShipRoadStockBand, setActiveShipRoadStockBand] = useState<any | null>(null);
  const [shipRoadStockQty, setShipRoadStockQty] = useState(50);
  const [shipRoadStockType, setShipRoadStockType] = useState('vinyl'); // vinyl, cd, cassette

  const [activeReAuditBand, setActiveReAuditBand] = useState<any | null>(null);
  const [newPhysicalSplit, setNewPhysicalSplit] = useState(50);
  const [newDigitalSplit, setNewDigitalSplit] = useState(70);

  const [activeRestockBand, setActiveRestockBand] = useState<any | null>(null);
  const [selectedRestockItemId, setSelectedRestockItemId] = useState('');
  const [selectedRestockFormat, setSelectedRestockFormat] = useState('vinyl'); // vinyl, cd, cassette, apparel
  const [restockQty, setRestockQty] = useState(25);

  const showLocalToast = (msg: string) => {
    setLocalToast(msg);
    setTimeout(() => {
      setLocalToast(null);
    }, 4500);
  };

  // State: Warehouse & Release catalog tracking
  const [catalogReleases, setCatalogReleases] = useState<Record<string, {
    id: string;
    catalogId: string;
    title: string;
    coverColor: string;
    type?: 'Album' | 'EP' | 'Demo' | 'Split' | 'Single';
    price?: number;
    band_id?: string;
    image_url?: string;
    formats: {
      vinyl: { warehouse_qty: number; shelf_id?: string; variants?: { id: string; name: string; qty: number }[] };
      cd: { warehouse_qty: number; shelf_id?: string; variants?: { id: string; name: string; qty: number }[] };
      cassette: { warehouse_qty: number; shelf_id?: string; variants?: { id: string; name: string; qty: number }[] };
    };
    digital: {
      id: string;
      title: string;
      isrc: string;
      createdAt: string;
      platforms: { spotify: boolean; apple: boolean; bandcamp: boolean };
    }[];
  }[]>>({});

  // State: Warehouse apparel catalog tracking
  const [catalogApparel, setCatalogApparel] = useState<Record<string, {
    id: string;
    title: string;
    type: 'T-Shirt' | 'Hoodie' | 'Cap' | 'Sticker' | 'Accessory' | 'Media';
    warehouse_qty: number;
    shelf_id?: string;
    band_id?: string;
    wholesale_cost?: number;
    image_url?: string;
    sizes: { S: number; M: number; L: number; XL: number; '2XL': number };
    price: number;
  }[]>>({});

  // Scoped IndexedDB storage keys per label_id (prevents cross-account catalog leaks)
  const releasesStoreKey = getScopedLabelCatalogKey(effectiveLabelId, 'releases');
  const apparelStoreKey = getScopedLabelCatalogKey(effectiveLabelId, 'apparel');
  const syncStoreKey = getScopedLabelCatalogKey(effectiveLabelId, 'sync');

  useEffect(() => {
    let active = true;
    labelCatalogStore.getItem(releasesStoreKey).then((cachedReleases) => {
      if (!active) return;
      if (cachedReleases) {
        try {
          const parsed = typeof cachedReleases === 'string' ? JSON.parse(cachedReleases) : cachedReleases;
          if (parsed && typeof parsed === 'object') setCatalogReleases(parsed);
        } catch {}
      } else {
        setCatalogReleases({});
      }
    });

    labelCatalogStore.getItem(apparelStoreKey).then((cachedApparel) => {
      if (!active) return;
      if (cachedApparel) {
        try {
          const parsed = typeof cachedApparel === 'string' ? JSON.parse(cachedApparel) : cachedApparel;
          if (parsed && typeof parsed === 'object') setCatalogApparel(parsed);
        } catch {}
      } else {
        setCatalogApparel({});
      }
    });
    return () => {
      active = false;
    };
  }, [releasesStoreKey, apparelStoreKey]);

  const [storefrontSyncRecord, setStorefrontSyncRecord] = useState<Record<string, boolean>>(() => {
    try {
      const cached = localStorage.getItem(syncStoreKey);
      if (cached) return JSON.parse(cached);
    } catch {}
    return {};
  });

  useEffect(() => {
    if (!isSnapshotHydratedRef.current) return;
    labelCatalogStore.setItem(releasesStoreKey, JSON.stringify(catalogReleases))
      .catch(e => console.warn('Storage quota exceeded for releases:', e));
  }, [catalogReleases, releasesStoreKey]);

  useEffect(() => {
    if (!isSnapshotHydratedRef.current) return;
    labelCatalogStore.setItem(apparelStoreKey, JSON.stringify(catalogApparel))
      .catch(e => console.warn('Storage quota exceeded for apparel:', e));
  }, [catalogApparel, apparelStoreKey]);

  useEffect(() => {
    if (!isSnapshotHydratedRef.current) return;
    try {
      localStorage.setItem(syncStoreKey, JSON.stringify(storefrontSyncRecord));
      labelCatalogStore.setItem(syncStoreKey, storefrontSyncRecord).catch(() => {});
    } catch {}
  }, [storefrontSyncRecord, syncStoreKey]);
  
  const [storefrontHeroBanner, setStorefrontHeroBanner] = useState<string | null>(null);
  const [storefrontMarquee, setStorefrontMarquee] = useState<string>('');
  const [storefrontConfig, setStorefrontConfig] = useState({
    artistDiscSubpages: true,
    segregateMediaTypes: true,
    segregateApparelEnums: false,
    requireZipcode: false,
    autoSyncInventory: false
  });
  
  const [storefrontOrders, setStorefrontOrders] = useState<Array<{
    id: string;
    date: string;
    items: string;
    buyer: string;
    status: string;
    total_amount?: number;
  }>>([]);

  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});
  const [isCatalogSyncExpanded, setIsCatalogSyncExpanded] = useState(false);
  const [orderTracking, setOrderTracking] = useState<Record<string, string>>({});

  const getOrderAgeInfo = (dateStr: string) => {
    const reference = new Date();
    const orderDate = new Date(dateStr.replace(' ', 'T'));
    const diffTime = isNaN(orderDate.getTime()) ? 0 : reference.getTime() - orderDate.getTime();
    const diffDays = Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
    
    if (diffDays <= 5) {
      return {
        days: diffDays,
        bgClass: 'bg-emerald-950/20 border-emerald-800/40 hover:border-emerald-500/60',
        textClass: 'text-emerald-400',
        label: `${diffDays}d old [RECENT]`,
        statusColor: '#10b981'
      };
    } else if (diffDays <= 14) {
      return {
        days: diffDays,
        bgClass: 'bg-amber-950/20 border-amber-800/40 hover:border-amber-500/60',
        textClass: 'text-amber-400',
        label: `${diffDays}d old [EXPEDITED]`,
        statusColor: '#f59e0b'
      };
    } else {
      return {
        days: diffDays,
        bgClass: 'bg-rose-950/20 border-rose-800/40 hover:border-rose-500/60',
        textClass: 'text-rose-400',
        label: `${diffDays}d old [OVERDUE / PRIORITY]`,
        statusColor: '#f43f5e'
      };
    }
  };

  const pendingOrders = storefrontOrders.filter(o => o.status === 'UNFULFILLED');
  const selectedPendingCount = pendingOrders.filter(o => selectedOrderIds.includes(o.id)).length;
  const isAllPendingSelected = pendingOrders.length > 0 && selectedPendingCount === pendingOrders.length;

  const toggleSelectAllPending = () => {
    if (isAllPendingSelected) {
      setSelectedOrderIds(prev => prev.filter(id => !(pendingOrders || []).some(po => po.id === id)));
    } else {
      const pendingIds = pendingOrders.map(o => o.id);
      setSelectedOrderIds(prev => {
        const otherIds = prev.filter(id => !pendingIds.includes(id));
        return [...otherIds, ...pendingIds];
      });
    }
  };

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleBatchFulfill = () => {
    if (selectedOrderIds.length === 0) {
      showLocalToast("NO ORDERS SELECTED FOR BATCH FULFILLMENT.");
      return;
    }
    showLocalToast(`BATCH GENERATED LABELS FOR ${selectedOrderIds.length} ORDERS.`);
    setStorefrontOrders(prev => prev.map(o => {
      if (selectedOrderIds.includes(o.id)) {
        return { ...o, status: 'SHIPPED / TRACKING LOGGED' };
      }
      return o;
    }));
    setOrderTracking(prev => {
      const updated = { ...prev };
      selectedOrderIds.forEach(id => {
        if (!updated[id]) {
          updated[id] = `SHIP-NX-${Math.floor(1000000000 + Math.random() * 9000000000)}`;
        }
      });
      return updated;
    });
    setSelectedOrderIds([]);
  };

  // Enhanced Storefront Controls States
  const [promoCodes, setPromoCodes] = useState<Array<{
    code: string;
    discountType: 'percentage' | 'fixed' | 'free_shipping';
    value: number;
    active: boolean;
  }>>([]);
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoType, setNewPromoType] = useState<'percentage' | 'fixed' | 'free_shipping'>('percentage');
  const [newPromoValue, setNewPromoValue] = useState('10');

  const [taxRate, setTaxRate] = useState(0);
  const [isTaxInclusive, setIsTaxInclusive] = useState(false);

  const [flatShippingRate, setFlatShippingRate] = useState(5.99);
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(75);
  const [shippingMethods, setShippingMethods] = useState({
    mediaMail: true,
    groundAdvantage: true,
    dhlExpress: false,
    domesticPost: true,
    royalMail: false,
    deutschePost: false,
    canadaPost: false,
    australiaPost: false,
    japanPost: false,
    customCarrier: false,
  });

  const [promoCollapsed, setPromoCollapsed] = useState(true);
  const [taxCollapsed, setTaxCollapsed] = useState(true);
  const [shippingCollapsed, setShippingCollapsed] = useState(true);

  const [storefrontAccentColor, setStorefrontAccentColor] = useState('#f97316');
  const [copiedStorefrontUrl, setCopiedStorefrontUrl] = useState(false);
  const [storefrontFontPreset, setStorefrontFontPreset] = useState('mono');
  const [storefrontThemePreset, setStorefrontThemePreset] = useState('dark');

  const [warehouseAuditLogs, setWarehouseAuditLogs] = useState<{
    id: string;
    timestamp: string;
    operator: string;
    type: 'INTAKE' | 'DISPATCH' | 'STOREFRONT_SYNC' | 'RECONCILE' | 'BIN_MOVE';
    message: string;
  }[]>([]);

  const [warehouseBinLocations, setWarehouseBinLocations] = useState<Record<string, string>>({});

  // Warehouse UI states
  const [warehouseSearchQuery, setWarehouseSearchQuery] = useState('');
  const [warehouseBandFilter, setWarehouseBandFilter] = useState('ALL_ROSTER');
  const [editingWarehouseItem, setEditingWarehouseItem] = useState<any>(null);
  const [isMerchIntakeOpen, setIsMerchIntakeOpen] = useState(false);
  const [podItems, setPodItems] = useState<Record<string, boolean>>({});
  const [merchIntakeForm, setMerchIntakeForm] = useState({ title: '', qty: 0, cost: 0 });
  const [warehouseTypeFilter, setWarehouseTypeFilter] = useState<'all' | 'media' | 'apparel'>('all');
  const [intakeBandId, setIntakeBandId] = useState('');
  const [intakeItemId, setIntakeItemId] = useState('');
  const [intakeVariant, setIntakeVariant] = useState('');
  const [intakeQuantity, setIntakeQuantity] = useState(100);
  const [intakeSupplier, setIntakeSupplier] = useState('Central Pressing Corp');
  const [reconcileItemId, setReconcileItemId] = useState<string | null>(null);
  const [reconcileVariant, setReconcileVariant] = useState('');
  const [reconcileQty, setReconcileQty] = useState(0);
  const [editingBinItemId, setEditingBinItemId] = useState<string | null>(null);
  const [editingBinValue, setEditingBinValue] = useState('');

  // Mobile POS State
  const [isPosMode, setIsPosMode] = useState(false);
  const [posCategory, setPosCategory] = useState('ALL ITEMS');
  const [posBandFilter, setPosBandFilter] = useState('ALL ROSTER');
  const [isPosCheckoutOpen, setIsPosCheckoutOpen] = useState(false);
  const [activeSizeSelector, setActiveSizeSelector] = useState<string | null>(null);
  const [posCart, setPosCart] = useState<Array<{ id: string; title: string; variant: string; price: number; type: string; qty: number; bandId?: string }>>([]);
  const [posTaxRate, setPosTaxRate] = useState<number>(0);
  
  const [isCashDrawerOpen, setIsCashDrawerOpen] = useState(false);
  const [cashTransactions, setCashTransactions] = useState<any[]>([]);

  const [isBundleModalOpen, setIsBundleModalOpen] = useState(false);
  const [bundleItems, setBundleItems] = useState<Array<{ id: string; title: string; variantName: string; quantity: number, type: string, price?: number }>>([]);
  const [bundlePrice, setBundlePrice] = useState<string>('');

  const [isPublicStorefrontOpen, setIsPublicStorefrontOpen] = useState(false);



  // Digital Cassette / Audio Deck Simulation State
  const [activePlaybackTrackId, setActivePlaybackTrackId] = useState<string | null>("d1");
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackProgress, setPlaybackProgress] = useState<number>(14);
  const [audioVolume, setAudioVolume] = useState<number>(0.75);

  // Simulation timer for playback progress
  useEffect(() => {
    let interval: any;
    if (isPlaying) {
      interval = setInterval(() => {
        setPlaybackProgress(prev => {
          if (prev >= 100) {
            setIsPlaying(false);
            return 0;
          }
          return prev + 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isPlaying]);

  // Form states for ADD / EDIT actions inside Catalog
  const [isAddingRelease, setIsAddingRelease] = useState(false);
  const [newReleaseTitle, setNewReleaseTitle] = useState('');
  const [newReleaseCatalogId, setNewReleaseCatalogId] = useState('');
  const [newReleaseVinylQty, setNewReleaseVinylQty] = useState(100);
  const [newReleaseCdQty, setNewReleaseCdQty] = useState(200);
  const [newReleaseCassetteQty, setNewReleaseCassetteQty] = useState(150);
  const [newReleaseFormatType, setNewReleaseFormatType] = useState<'Album' | 'EP' | 'Demo' | 'Split' | 'Single'>('Album');
  const [newReleaseColor, setNewReleaseColor] = useState('from-zinc-900 to-zinc-950 border-zinc-800');

  const [editingReleaseId, setEditingReleaseId] = useState<string | null>(null);
  const [highlightItemId, setHighlightItemId] = useState<string | null>(null);
  
  useEffect(() => {
    if (activeTab === 'SALES' && subTab === 'warehouse' && highlightItemId) {
      setTimeout(() => {
        const element = document.getElementById(`warehouse-${highlightItemId}`) || document.getElementById(`warehouse`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  }, [activeTab, subTab, highlightItemId]);

  const [editReleaseTitle, setEditReleaseTitle] = useState('');
  const [editReleaseCatalogId, setEditReleaseCatalogId] = useState('');
  const [editReleaseFormatType, setEditReleaseFormatType] = useState<'Album' | 'EP' | 'Demo' | 'Split' | 'Single'>('Album');
  const [editReleaseVinylQty, setEditReleaseVinylQty] = useState(0);
  const [editReleaseCdQty, setEditReleaseCdQty] = useState(0);
  const [editReleaseCassetteQty, setEditReleaseCassetteQty] = useState(0);

  const [isAddingApparel, setIsAddingApparel] = useState(false);
  const [newApparelTitle, setNewApparelTitle] = useState('');
  const [newApparelType, setNewApparelType] = useState<'T-Shirt' | 'Hoodie' | 'Cap' | 'Sticker' | 'Accessory'>('T-Shirt');
  const [newApparelPrice, setNewApparelPrice] = useState(30);
  const [newApparelS, setNewApparelS] = useState(50);
  const [newApparelM, setNewApparelM] = useState(50);
  const [newApparelL, setNewApparelL] = useState(50);
  const [newApparelXl, setNewApparelXl] = useState(50);
  const [newApparel2Xl, setNewApparel2Xl] = useState(25);

  const [editingApparelId, setEditingApparelId] = useState<string | null>(null);
  const [editApparelTitle, setEditApparelTitle] = useState('');
  const [editApparelType, setEditApparelType] = useState<'T-Shirt' | 'Hoodie' | 'Cap' | 'Sticker' | 'Accessory'>('T-Shirt');
  const [editApparelPrice, setEditApparelPrice] = useState(30);
  const [editApparelS, setEditApparelS] = useState(0);
  const [editApparelM, setEditApparelM] = useState(0);
  const [editApparelL, setEditApparelL] = useState(0);
  const [editApparelXl, setEditApparelXl] = useState(0);
  const [editApparel2Xl, setEditApparel2Xl] = useState(0);

  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackIsrc, setNewTrackIsrc] = useState('');

  // State: Real Financial Ledger Variables (hydrated from /api/payments/ledger)
  const FINANCE_INCOME_CATEGORIES = [
    'Festival / Merch Booth Cash',
    'Wholesale / Distro Payment',
    'Direct PayPal / Venmo',
    'Digital / Bandcamp Payout',
  ] as const;
  const FINANCE_EXPENSE_CATEGORIES = [
    'Vinyl / CD Pressing Run',
    'Recording / Mastering Advance',
    'Artwork & Layout Fee',
    'Shipping & Packaging',
  ] as const;

  const [vaultBalance, setVaultBalance] = useState<number>(0);
  const [disbursingRoster, setDisbursingRoster] = useState<boolean>(false);
  const [newTxnType, setNewTxnType] = useState<'income' | 'expense'>('income');
  const [newTxnGross, setNewTxnGross] = useState('');
  const [newTxnSource, setNewTxnSource] = useState<string>(FINANCE_INCOME_CATEGORIES[0]);
  const [newTxnBandId, setNewTxnBandId] = useState('');
  const [transactions, setTransactions] = useState<Array<{
    id: string;
    bandId: string;
    bandName: string;
    source: string;
    category?: string;
    entryType?: 'income' | 'expense';
    gross: number;
    timestamp: string;
    splitPct: number;
    recoupApplied?: number;
    recoupmentBalanceAfter?: number;
    status?: 'SETTLED' | 'PROCESSING' | 'POSTED' | string;
    payment_method?: string;
  }>>([]);

  useEffect(() => {
    if (!newTxnBandId && labelRosterData.length > 0) {
      setNewTxnBandId(labelRosterData[0].id);
    }
  }, [labelRosterData, newTxnBandId]);

  const refreshLabelFinancialLedger = async () => {
    try {
      const ledgerRes = await fetchPayoutLedgerFromServer({
        entityId: effectiveLabelId,
      });
      const readyPlusClearingCents =
        (ledgerRes.summary?.readyForPayoutCents || 0) +
        (ledgerRes.summary?.clearingCents || 0);
      if (readyPlusClearingCents > 0) {
        setVaultBalance(Number((readyPlusClearingCents / 100).toFixed(2)));
      }
      if (Array.isArray(ledgerRes.entries) && ledgerRes.entries.length > 0) {
        setTransactions(prev => {
          const serverEntries = ledgerRes.entries.map((entry) => ({
            id: entry.id,
            bandId: entry.band_id || entry.recipient_entity_id || 'general',
            bandName: String(entry.recipient_name || 'Roster Artist').toUpperCase(),
            source: String(entry.source_module || 'distro_shop').replace(/_/g, ' ').toUpperCase(),
            gross: Number(((Number(entry.gross_cents) || 0) / 100).toFixed(2)),
            timestamp: String(entry.created_at || '').replace('T', ' ').slice(0, 16),
            splitPct: Number(entry.metadata?.splitPct) || 50,
            status: entry.payout_status === 'paid' ? 'SETTLED' : 'PROCESSING',
          }));
          const existingIds = new Set(serverEntries.map(e => e.id));
          const offlineOnly = prev.filter(t => !existingIds.has(t.id));
          return [...serverEntries, ...offlineOnly];
        });
      }
    } catch {
      // Keep current state cleanly if ledger unavailable
    }
  };

  useEffect(() => {
    if (userProfile?.id) {
      refreshLabelFinancialLedger();
    }
  }, [userProfile?.id, effectiveLabelId]);

  // Tax ID Capture status (React state persisted to Supabase snapshot)
  const [bandTaxProfiles, setBandTaxProfiles] = useState<Record<string, { company_ein: string; taxIdCaptured: boolean }>>({});

  // State: Collapsed status of band cards
  const [expandedBands, setExpandedBands] = useState<Record<string, boolean>>({});

  // State: Tour vehicle apparel sizing arrays for Predictive calculations
  const [vanApparelStocks, setVanApparelStocks] = useState<Record<string, {
    bandName: string;
    route: string;
    sizes: { S: number; M: number; L: number; XL: number; '2XL': number };
    burnRatePerStop: number;
    nextStopInDays: number;
    targetRouteSector: string;
  }>>({});

  const [pendingSyncEvents, setPendingSyncEvents] = useState<any[]>([]);
  const lastSyncedSnapshotHashRef = useRef<string>('');
  const skipNextAutoPersistRef = useRef<boolean>(true);

  // Hydrate full Label operational workspace snapshot from Supabase (scoped to label_id)
  useEffect(() => {
    let active = true;
    isSnapshotHydratedRef.current = false;
    skipNextAutoPersistRef.current = true;
    fetchLabelWorkspaceSnapshot(userProfile?.id, effectiveLabelId)
      .then((snap) => {
        if (!active) return;
        if (snap) {
          if (Array.isArray(snap.roster)) setLabelRosterData(snap.roster);
          if (snap.catalogReleases && typeof snap.catalogReleases === 'object') setCatalogReleases(snap.catalogReleases);
          if (snap.catalogApparel && typeof snap.catalogApparel === 'object') setCatalogApparel(snap.catalogApparel);
          if (snap.storefrontSyncRecord && typeof snap.storefrontSyncRecord === 'object') setStorefrontSyncRecord(snap.storefrontSyncRecord);
          if (Array.isArray(snap.orders)) setStorefrontOrders(snap.orders);
          if (snap.orderTracking && typeof snap.orderTracking === 'object') setOrderTracking(snap.orderTracking);
          if (Array.isArray(snap.transactions)) {
            setTransactions(snap.transactions);
            const totalOffline = snap.transactions.reduce((acc, t) => acc + (Number(t.gross) || 0), 0);
            if (totalOffline > 0) setVaultBalance(prev => Math.max(prev, totalOffline));
          }
          if (Array.isArray(snap.productionEvents)) setProductionEvents(snap.productionEvents as any);
          if (snap.vanApparelStocks && typeof snap.vanApparelStocks === 'object') setVanApparelStocks(snap.vanApparelStocks);
          if (snap.bandTaxProfiles && typeof snap.bandTaxProfiles === 'object') setBandTaxProfiles(snap.bandTaxProfiles);
          if (Array.isArray(snap.teamMembers)) setTeamMembers(snap.teamMembers);
          if (Array.isArray(snap.demoSubmissions)) setDemoSubmissions(snap.demoSubmissions);
          if (snap.podItems && typeof snap.podItems === 'object') setPodItems(snap.podItems);
          if (snap.storefrontSettings) {
            const ss = snap.storefrontSettings;
            if (ss.heroBanner !== undefined) setStorefrontHeroBanner(ss.heroBanner);
            if (typeof ss.marquee === 'string') setStorefrontMarquee(ss.marquee);
            if (ss.config) setStorefrontConfig(ss.config);
            if (Array.isArray(ss.promoCodes)) setPromoCodes(ss.promoCodes);
            if (typeof ss.taxRate === 'number') setTaxRate(ss.taxRate);
            if (typeof ss.isTaxInclusive === 'boolean') setIsTaxInclusive(ss.isTaxInclusive);
            if (typeof ss.flatShippingRate === 'number') setFlatShippingRate(ss.flatShippingRate);
            if (typeof ss.freeShippingThreshold === 'number') setFreeShippingThreshold(ss.freeShippingThreshold);
            if (ss.carriers) {
              setShippingMethods({
                mediaMail: ss.carriers.uspsMediaMail ?? true,
                groundAdvantage: ss.carriers.uspsGroundAdvantage ?? true,
                dhlExpress: ss.carriers.dhlExpressWorldwide ?? false,
                domesticPost: ss.carriers.domesticPost ?? true,
                royalMail: ss.carriers.royalMail ?? false,
                deutschePost: ss.carriers.deutschePost ?? false,
                canadaPost: ss.carriers.canadaPost ?? false,
                australiaPost: ss.carriers.australiaPost ?? false,
                japanPost: ss.carriers.japanPost ?? false,
                customCarrier: ss.carriers.customCarrier ?? false,
              });
            }
            if (ss.accentColor) setStorefrontAccentColor(ss.accentColor);
            if (ss.fontPreset) setStorefrontFontPreset(ss.fontPreset);
            if (ss.themePreset) setStorefrontThemePreset(ss.themePreset);
          }
        }
        isSnapshotHydratedRef.current = true;
      })
      .catch(() => {
        if (active) isSnapshotHydratedRef.current = true;
      });

    // Also hydrate incoming Nexus Core A&R demo submissions
    if (userProfile?.id) {
      fetchIncomingLabelDemoPitches(userProfile.id, effectiveLabelId)
        .then((incoming) => {
          if (!active || !Array.isArray(incoming) || incoming.length === 0) return;
          setDemoSubmissions((prev) => {
            const seen = new Set(prev.map((d) => d.id));
            const additions = incoming.filter((d) => !seen.has(d.id));
            return additions.length > 0 ? [...additions, ...prev] : prev;
          });
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [userProfile?.id, effectiveLabelId]);

  // Debounced auto-persistence of operational snapshot to Supabase + scoped localStorage
  useEffect(() => {
    if (!isSnapshotHydratedRef.current || !userProfile?.id) return;
    const snapshot: LabelWorkspaceSnapshot = {
      roster: labelRosterData,
      catalogReleases,
      catalogApparel,
      storefrontSyncRecord,
      storefrontSettings: {
        heroBanner: storefrontHeroBanner,
        marquee: storefrontMarquee,
        config: storefrontConfig,
        promoCodes,
        taxRate,
        isTaxInclusive,
        flatShippingRate,
        freeShippingThreshold,
        carriers: {
          uspsMediaMail: shippingMethods.mediaMail,
          uspsGroundAdvantage: shippingMethods.groundAdvantage,
          dhlExpressWorldwide: shippingMethods.dhlExpress,
          domesticPost: shippingMethods.domesticPost,
          royalMail: shippingMethods.royalMail,
          deutschePost: shippingMethods.deutschePost,
          canadaPost: shippingMethods.canadaPost,
          australiaPost: shippingMethods.australiaPost,
          japanPost: shippingMethods.japanPost,
          customCarrier: shippingMethods.customCarrier,
        },
        accentColor: storefrontAccentColor,
        fontPreset: storefrontFontPreset,
        themePreset: storefrontThemePreset,
      },
      orders: storefrontOrders,
      orderTracking,
      transactions: transactions as any,
      productionEvents,
      vanApparelStocks,
      bandTaxProfiles,
      teamMembers,
      demoSubmissions,
      podItems,
    };

    let serialized = '';
    try {
      serialized = JSON.stringify(snapshot);
    } catch {
      serialized = '';
    }

    if (skipNextAutoPersistRef.current) {
      skipNextAutoPersistRef.current = false;
      if (serialized) lastSyncedSnapshotHashRef.current = serialized;
      return;
    }

    if (serialized && serialized === lastSyncedSnapshotHashRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      if (serialized) lastSyncedSnapshotHashRef.current = serialized;
      persistLabelWorkspaceSnapshot(userProfile, effectiveLabelId, snapshot).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, [
    labelRosterData,
    catalogReleases,
    catalogApparel,
    storefrontSyncRecord,
    storefrontHeroBanner,
    storefrontMarquee,
    storefrontConfig,
    promoCodes,
    taxRate,
    isTaxInclusive,
    flatShippingRate,
    freeShippingThreshold,
    shippingMethods,
    storefrontAccentColor,
    storefrontFontPreset,
    storefrontThemePreset,
    storefrontOrders,
    orderTracking,
    transactions,
    productionEvents,
    vanApparelStocks,
    bandTaxProfiles,
    teamMembers,
    demoSubmissions,
    podItems,
  ]);

  const handleCompletePosCheckout = (method: 'cash' | 'stripe') => {
    if (posCart.length === 0) return;
    const subtotal = posCart.reduce((sum, item) => sum + ((item.price ?? 0) * item.qty), 0);
    const total = Number((subtotal * (1 + posTaxRate / 100)).toFixed(2));
    const nowStamp = new Date().toISOString().replace('T', ' ').substring(0, 16);

    // 1. Deduct inventory quantities from catalogReleases and catalogApparel
    setCatalogReleases(prev => {
      const next = { ...prev };
      posCart.forEach(cartItem => {
        Object.keys(next).forEach(bId => {
          next[bId] = (next[bId] || []).map(r => {
            if (r.id !== cartItem.id) return r;
            const sf = r.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
            const nextVinyl = Math.max(0, (sf.vinyl?.warehouse_qty || 0) - cartItem.qty);
            return {
              ...r,
              formats: {
                ...sf,
                vinyl: { ...sf.vinyl, warehouse_qty: nextVinyl },
              },
            };
          });
        });
      });
      return next;
    });

    setCatalogApparel(prev => {
      const next = { ...prev };
      posCart.forEach(cartItem => {
        Object.keys(next).forEach(bId => {
          next[bId] = (next[bId] || []).map(a => {
            if (a.id !== cartItem.id) return a;
            const sz = cartItem.variant as keyof typeof a.sizes;
            const updatedSizes = { ...(a.sizes || { S: 0, M: 0, L: 0, XL: 0, '2XL': 0 }) };
            if (sz in updatedSizes) {
              updatedSizes[sz] = Math.max(0, (updatedSizes[sz] || 0) - cartItem.qty);
            }
            return {
              ...a,
              warehouse_qty: Math.max(0, (a.warehouse_qty || 0) - cartItem.qty),
              sizes: updatedSizes,
            };
          });
        });
      });
      return next;
    });

    // 2. Log financial transaction & update ledger balance + band recoupment
    const primaryBandId = posCart[0]?.bandId || labelRosterData[0]?.id || 'general';
    const matchedBand = labelRosterData.find(b => b.id === primaryBandId);
    const splitPct = matchedBand?.revenue_split ?? (userProfile.label_default_contract_split ?? 50);
    const activeShowObj = productionEvents.find(e => e.id === activePosShowId);
    const txnId = `POS-${Date.now().toString().slice(-6)}`;

    let posRecoupApplied = 0;
    let posNextUnrecouped = Number(matchedBand?.unrecouped_balance || 0);
    let updatedPosBand: LabelRosterBand | null = null;

    if (matchedBand) {
      const artistCut = Number((total * (splitPct / 100)).toFixed(2));
      const currentUnrecouped = Math.max(0, Number(matchedBand.unrecouped_balance || 0));
      posRecoupApplied = Number(Math.min(currentUnrecouped, artistCut).toFixed(2));
      const netPayableCut = Number(Math.max(0, artistCut - posRecoupApplied).toFixed(2));
      posNextUnrecouped = Number((currentUnrecouped - posRecoupApplied).toFixed(2));
      const nextRecouped = Number(((matchedBand.recouped_amount || 0) + posRecoupApplied).toFixed(2));
      const nextPending = Number(((matchedBand.pending_ledger || 0) + netPayableCut).toFixed(2));

      updatedPosBand = {
        ...matchedBand,
        recouped_amount: nextRecouped,
        unrecouped_balance: posNextUnrecouped,
        pending_ledger: nextPending,
      };
      setLabelRosterData(prev =>
        prev.map(b => (b.id === matchedBand.id && updatedPosBand ? updatedPosBand : b))
      );
      void updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedPosBand).catch(() => {});
    }

    const newTxn = {
      id: txnId,
      bandId: primaryBandId,
      bandName: matchedBand?.name || labelDisplayName.toUpperCase(),
      source: `Festival POS (${method.toUpperCase()})${activeShowObj ? ` • ${activeShowObj.title}` : ''}`,
      category: 'Festival / Merch Booth Cash',
      entryType: 'income' as const,
      gross: total,
      timestamp: nowStamp,
      splitPct,
      recoupApplied: posRecoupApplied,
      recoupmentBalanceAfter: posNextUnrecouped,
      status: 'SETTLED' as const,
      payment_method: method,
    };

    setTransactions(prev => [newTxn, ...prev]);
    setVaultBalance(prev => Number((prev + total).toFixed(2)));
    if (method === 'cash') {
      setCashTransactions(prev => [
        {
          id: txnId,
          type: 'sale',
          amount: total,
          note: posCart.map(i => `${i.qty}x ${i.title} (${i.variant})`).join(', '),
          timestamp: nowStamp,
        },
        ...prev,
      ]);
    }

    setPosCart([]);
    setIsPosCheckoutOpen(false);
    showLocalToast(
      method === 'cash'
        ? `CASH SALE LOGGED (${formatLabelMoney(total)}). INVENTORY & LEDGER UPDATED.`
        : `STRIPE POS SALE RECORDED (${formatLabelMoney(total)}). INVENTORY & LEDGER UPDATED.`
    );
  };

  const handleMerchIntakeRecord = (entry: { title: string; qty: number; cost: number }) => {
    const targetBandId = warehouseBandFilter !== 'ALL_ROSTER' && warehouseBandFilter !== 'LABEL_ONLY'
      ? warehouseBandFilter
      : (labelRosterData[0]?.id || 'label_general');
    const targetBandName = labelRosterData.find(b => b.id === targetBandId)?.name || labelDisplayName;
    const trimmedTitle = entry.title.trim();
    const existingList = catalogApparel[targetBandId] || [];
    const existingItem = existingList.find(item => item.title.toLowerCase() === trimmedTitle.toLowerCase());
    const newItemId = existingItem?.id || `intake-${Date.now()}`;
    const perSize = Math.floor(entry.qty / 5);
    const remainder = entry.qty - perSize * 5;
    const computedSizes = existingItem?.sizes || {
      S: perSize,
      M: perSize + remainder,
      L: perSize,
      XL: perSize,
      '2XL': perSize,
    };
    const nextQty = existingItem ? (existingItem.warehouse_qty || 0) + entry.qty : entry.qty;
    const nextPrice = existingItem?.price || Math.max(20, Math.round((entry.cost || 10) * 2.5));
    const nextCost = entry.cost || existingItem?.wholesale_cost || 0;

    setCatalogApparel(prev => {
      const list = prev[targetBandId] || [];
      const existingIdx = list.findIndex(item => item.title.toLowerCase() === trimmedTitle.toLowerCase());
      if (existingIdx !== -1) {
        const updated = [...list];
        updated[existingIdx] = {
          ...updated[existingIdx],
          warehouse_qty: (updated[existingIdx].warehouse_qty || 0) + entry.qty,
          wholesale_cost: entry.cost || updated[existingIdx].wholesale_cost,
        };
        return { ...prev, [targetBandId]: updated };
      }
      return {
        ...prev,
        [targetBandId]: [
          {
            id: newItemId,
            title: trimmedTitle,
            type: 'T-Shirt',
            warehouse_qty: entry.qty,
            band_id: targetBandId,
            wholesale_cost: entry.cost,
            sizes: computedSizes,
            price: nextPrice,
          },
          ...list,
        ],
      };
    });
    setWarehouseAuditLogs(prev => [
      {
        id: `audit-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 16),
        operator: userProfile?.name || 'Label Admin',
        type: 'INTAKE',
        message: `Received ${entry.qty}x "${trimmedTitle}" @ ${formatLabelMoney(entry.cost)}/unit`,
      },
      ...prev,
    ]);
    void upsertWarehouseCatalogItemToSupabase({
      userProfile,
      labelId: effectiveLabelId,
      bandId: targetBandId,
      bandName: targetBandName,
      item: {
        id: newItemId,
        title: trimmedTitle,
        type: existingItem?.type || 'T-Shirt',
        warehouse_qty: nextQty,
        wholesale_cost: nextCost,
        price: nextPrice,
        sizes: computedSizes,
        isStorefrontActive: storefrontSyncRecord[newItemId] ?? true,
      },
    }).catch(() => {});
  };

  const handleStorefrontBannerUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      if (event.target?.result && typeof event.target.result === 'string') {
        try {
          const compressed = await compressImage(event.target.result, 1920, 600, 0.9);
          const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'storefront-banner');
          setStorefrontHeroBanner(publicUrl);
          showLocalToast('STOREFRONT HERO BANNER UPLOADED & SAVED.');
        } catch {
          showLocalToast('Failed to upload storefront hero banner.');
        }
      }
    };
    reader.readAsDataURL(e.target.files[0]);
  };

  const handleUpdateVanStockSize = (bandId: string, size: 'S'|'M'|'L'|'XL'|'2XL', count: number) => {
    const bandLabel = vanApparelStocks[bandId]?.bandName || labelRosterData.find(b => b.id === bandId)?.name || 'BAND';
    setVanApparelStocks(prev => {
      const data = prev[bandId];
      if (!data) return prev;
      return {
        ...prev,
        [bandId]: {
          ...data,
          sizes: {
            ...data.sizes,
            [size]: count
          }
        }
      };
    });
    showLocalToast(`UPDATED ${bandLabel} VAN CLOTHING SIZE [${size}] STOCK TO ${count}`);
  };

  // Handlers for Physical Dispatch to Van via IndexedDB
  const handleDispatchToVanIndexedDB = (bandId: string, title: string, format: 'vinyl' | 'cd' | 'cassette', qty: number) => {
    if (qty < 1) return;
    
    // Check if we have enough stock
    const releases = catalogReleases[bandId] || [];
    const target = releases.find(r => r.title === title);
    if (!target) return;
    const safeFormats = target.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
    const currentQty = safeFormats[format]?.warehouse_qty || 0;
    if (currentQty < qty) {
      showLocalToast(`CRITICAL: INSUFFICIENT MASTER WAREHOUSE INVENTORY OF ${format.toUpperCase()}`);
      return;
    }

    // 1. Decrement master catalog warehouse quantity
    setCatalogReleases(prev => {
      const bList = prev[bandId] || [];
      const updatedList = bList.map(r => {
        if (r.title === title) {
          const sFormats = r.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
          return {
            ...r,
            formats: {
              ...sFormats,
              [format]: { warehouse_qty: Math.max(0, currentQty - qty) }
            }
          };
        }
        return r;
      });
      return { ...prev, [bandId]: updatedList };
    });

    // 2. Initialize and write directly to client-side IndexedDB stock schema tracking table
    try {
      const openRequest = indexedDB.open('nexus_van_stock_db', 1);
      openRequest.onupgradeneeded = (e: any) => {
        const db = e.target?.result;
        if (!db.objectStoreNames.contains('van_stock')) {
          db.createObjectStore('van_stock', { keyPath: 'id' });
        }
      };
      
      openRequest.onsuccess = (e: any) => {
        const db = e.target?.result;
        const transaction = db.transaction('van_stock', 'readwrite');
        const store = transaction.objectStore('van_stock');
        
        const txnRecordId = `dispatch_${bandId}_${Date.now()}`;
        store.put({
          id: txnRecordId,
          bandId,
          releaseTitle: title,
          format,
          quantity: qty,
          dispatchedAt: new Date().toISOString()
        });
        console.log(`[IndexedDB Write Sync] Pushed designated item allocation: ${txnRecordId} into tour vehicle database`);
      };
    } catch (dbErr) {
      console.warn("IndexedDB execution restricted, writing to offline buffer:", dbErr);
    }

    // 3. Increment the band's general van inventory representation slightly as well for real-time tracking
    setLabelRosterData(prev => {
      return prev.map(member => {
        if (member.id === bandId) {
          const addedPerc = Math.min(100, member.inventory_level + Math.floor(qty / 2));
          return { ...member, inventory_level: addedPerc };
        }
        return member;
      });
    });

    showLocalToast(`SUCCESS: ${qty} ${format.toUpperCase()} SAVED TO TOURING VEHICLE INDEXEDDB STOCK`);
  };

  // Handler for logging manual Income (+) or Recoupable Expense (-) ledger entries
  const handleAddTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(newTxnGross);
    if (isNaN(amount) || amount <= 0) {
      showLocalToast("ENTER A VALID POSITIVE AMOUNT");
      return;
    }

    const bandId = newTxnBandId || 'general';
    const bandObj = bandId !== 'general' ? labelRosterData.find(b => b.id === bandId) : undefined;
    const nowStamp = new Date().toISOString().replace('T', ' ').substring(0, 16);

    if (newTxnType === 'expense') {
      const newId = `EXP-${Math.floor(10000 + Math.random() * 90000)}`;
      let nextUnrecouped = 0;

      if (bandObj) {
        nextUnrecouped = Number(((bandObj.unrecouped_balance || 0) + amount).toFixed(2));
        const nextAdvance = Number(((bandObj.advance_amount || 0) + amount).toFixed(2));
        const updatedBand: LabelRosterBand = {
          ...bandObj,
          advance_amount: nextAdvance,
          unrecouped_balance: nextUnrecouped,
        };
        setLabelRosterData(prev => prev.map(m => (m.id === bandObj.id ? updatedBand : m)));
        void updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedBand).catch(() => {});
      }

      const expenseRecord = {
        id: newId,
        bandId,
        bandName: bandObj ? bandObj.name : labelDisplayName.toUpperCase(),
        source: newTxnSource,
        category: newTxnSource,
        entryType: 'expense' as const,
        gross: amount,
        timestamp: nowStamp,
        splitPct: bandObj ? 100 : 0,
        recoupApplied: 0,
        recoupmentBalanceAfter: bandObj ? nextUnrecouped : 0,
        status: 'POSTED' as const,
        payment_method: 'offline',
      };

      setTransactions(prev => [expenseRecord, ...prev]);
      setVaultBalance(prev => Number((prev - amount).toFixed(2)));
      setNewTxnGross('');
      showLocalToast(
        bandObj
          ? `LOGGED EXPENSE ${newId} (${formatLabelMoney(amount)}) — ADDED TO ${bandObj.name.toUpperCase()} RECOUPABLE BALANCE`
          : `LOGGED LABEL EXPENSE ${newId} (-${formatLabelMoney(amount)} ${labelCurrency})`
      );
      return;
    }

    const splitPct = bandObj ? (bandObj.revenue_split ?? (userProfile.label_default_contract_split ?? 50)) : 0;
    const newId = `TXN-${Math.floor(10000 + Math.random() * 90000)}`;
    let recoupApplied = 0;
    let netPayableCut = 0;
    let nextUnrecouped = 0;

    if (bandObj) {
      const artistCut = Number((amount * (splitPct / 100)).toFixed(2));
      const currentUnrecouped = Math.max(0, Number(bandObj.unrecouped_balance || 0));
      recoupApplied = Number(Math.min(currentUnrecouped, artistCut).toFixed(2));
      netPayableCut = Number(Math.max(0, artistCut - recoupApplied).toFixed(2));
      nextUnrecouped = Number((currentUnrecouped - recoupApplied).toFixed(2));
      const nextRecouped = Number(((bandObj.recouped_amount || 0) + recoupApplied).toFixed(2));
      const nextPending = Number(((bandObj.pending_ledger || 0) + netPayableCut).toFixed(2));

      const updatedBand: LabelRosterBand = {
        ...bandObj,
        recouped_amount: nextRecouped,
        unrecouped_balance: nextUnrecouped,
        pending_ledger: nextPending,
      };
      setLabelRosterData(prev => prev.map(m => (m.id === bandObj.id ? updatedBand : m)));
      void updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedBand).catch(() => {});
    }

    const incomeRecord = {
      id: newId,
      bandId,
      bandName: bandObj ? bandObj.name : labelDisplayName.toUpperCase(),
      source: newTxnSource,
      category: newTxnSource,
      entryType: 'income' as const,
      gross: amount,
      timestamp: nowStamp,
      splitPct,
      recoupApplied,
      recoupmentBalanceAfter: bandObj ? nextUnrecouped : 0,
      status: 'SETTLED' as const,
      payment_method: 'offline',
    };

    setTransactions(prev => [incomeRecord, ...prev]);
    setVaultBalance(prev => Number((prev + amount).toFixed(2)));
    setNewTxnGross('');
    showLocalToast(
      bandObj && recoupApplied > 0
        ? `LOGGED ${newId} (${formatLabelMoney(amount)}) — ${formatLabelMoney(recoupApplied)} RECOUPED, ${formatLabelMoney(netPayableCut)} TO PAYOUTS`
        : `LOGGED ${newId} (+${formatLabelMoney(amount)} ${labelCurrency}) TO LABEL LEDGER`
    );
  };

  const handleExportLedgerCsv = () => {
    if (transactions.length === 0) {
      showLocalToast("NO LEDGER ENTRIES AVAILABLE TO EXPORT");
      return;
    }
    const csvCell = (val: string | number | undefined) => {
      const s = String(val ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Date',
      'Band/Imprint',
      'Type',
      'Category',
      'Gross/Expense Amount',
      'Split Applied',
      'Recoupment Balance',
      'Status',
    ];
    const rows = transactions.map((txn) => {
      const matchedBand = labelRosterData.find(b => b.id === txn.bandId);
      const bandImprint = matchedBand?.imprint?.trim();
      const bandDisplay = matchedBand
        ? (bandImprint && bandImprint.toLowerCase() !== labelDisplayName.toLowerCase()
            ? `${matchedBand.name} (${bandImprint})`
            : matchedBand.name)
        : (txn.bandName || labelDisplayName);
      const isExpense = txn.entryType === 'expense';
      const typeLabel = isExpense ? 'Expense (-)' : 'Income (+)';
      const categoryLabel = txn.category || txn.source;
      const signedAmount = isExpense
        ? (-Math.abs(txn.gross || 0)).toFixed(2)
        : Math.abs(txn.gross || 0).toFixed(2);
      const splitApplied = isExpense
        ? (matchedBand ? '100% Recoupable Advance' : 'General Overhead')
        : `${txn.splitPct}% Artist / ${100 - txn.splitPct}% Label${
            txn.recoupApplied && txn.recoupApplied > 0 ? ` (${formatLabelMoney(txn.recoupApplied)} recouped)` : ''
          }`;
      const recoupBalance =
        txn.recoupmentBalanceAfter !== undefined
          ? Number(txn.recoupmentBalanceAfter).toFixed(2)
          : Number(matchedBand?.unrecouped_balance ?? 0).toFixed(2);
      const statusLabel = txn.status || (isExpense ? 'POSTED' : 'SETTLED');
      return [
        txn.timestamp,
        bandDisplay,
        typeLabel,
        categoryLabel,
        signedAmount,
        splitApplied,
        recoupBalance,
        statusLabel,
      ].map(csvCell).join(',');
    });

    const csvContent = [headers.map(csvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = sanitizeSlug(labelDisplayName || 'label') || 'label';
    link.href = url;
    link.setAttribute('download', `nexus-royalty-ledger-${slug}-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showLocalToast(`EXPORTED ${transactions.length} LEDGER ENTRIES TO CSV`);
  };

  const handleReleasesImportedFromDiscography = (bandId: string, imported: any[]) => {
    if (!imported || imported.length === 0) return;
    setCatalogReleases((prev) => {
      const existing = prev[bandId] || [];
      const seenIds = new Set(existing.map((r: any) => r.id));
      const seenSourceIds = new Set(
        existing
          .map((r: any) => r.source_release_id || r.formats?.meta?.sourceReleaseId)
          .filter(Boolean)
      );
      const uniqueAdditions = imported.filter(
        (r) =>
          !seenIds.has(r.id) &&
          (!r.source_release_id || !seenSourceIds.has(r.source_release_id))
      );
      if (uniqueAdditions.length === 0) return prev;
      return {
        ...prev,
        [bandId]: [...uniqueAdditions, ...existing],
      };
    });
    setStorefrontSyncRecord((prev) => {
      const next = { ...prev };
      imported.forEach((r) => {
        if (r?.id) next[r.id] = true;
      });
      return next;
    });
  };

  // ONBOARD NEW BAND CONTRACT (REAL NEXUS SEARCH + OFF-PLATFORM INVITE + SUPABASE OFFER PERSISTENCE)
  const handleOnboardBandContract = async (payload: OnboardBandContractPayload) => {
    const formattedCat = formatCatalogNumber(
      undefined,
      payload.imprint,
      labelDisplayName,
      labelRosterData.length + 1
    );
    const advanceVal = Math.max(0, Number(payload.advanceAmount) || 0);
    const newBand: LabelRosterBand = {
      id: payload.bandId || `b_${Date.now()}`,
      band_id: payload.bandId,
      owner_user_id: payload.ownerUserId,
      avatar_url: payload.avatarUrl,
      city: payload.city,
      state: payload.state,
      genre: payload.genre,
      name: payload.bandName.trim().toUpperCase(),
      handle: payload.handle,
      imprint: payload.imprint || labelDisplayName,
      deal_scope: payload.dealScope,
      status: payload.cycleStatus,
      contract_status: payload.isMatchedNexusBand ? 'pending_acceptance' : 'active',
      contact_email: payload.contactEmail,
      inventory_level: 0,
      revenue_split: payload.physicalSplit,
      digital_split: payload.digitalSplit,
      pending_ledger: 0,
      active_lp: formattedCat,
      contract_option_status: payload.dealScope,
      advance_amount: advanceVal,
      recouped_amount: 0,
      unrecouped_balance: advanceVal,
      release_pipeline_stage: 0,
      created_at: new Date().toISOString(),
    };

    // Persist new custom sub-imprint onto profile if not already listed
    const cleanImprint = (payload.imprint || '').trim();
    const existingSubLabels = Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : [];
    const nextSubLabels =
      cleanImprint &&
      cleanImprint.toLowerCase() !== labelDisplayName.toLowerCase() &&
      !existingSubLabels.some((s) => s.toLowerCase() === cleanImprint.toLowerCase())
        ? [...existingSubLabels, cleanImprint]
        : existingSubLabels;

    if (nextSubLabels !== existingSubLabels && setUserProfile) {
      const updatedProfile: UserProfile = {
        ...userProfile,
        label_sub_labels: nextSubLabels,
        active_workspace: 'label',
      };
      setUserProfile(updatedProfile);
      void saveLabelProfileSettingsToSupabase(updatedProfile);
    }

    setLabelRosterData((prev) => {
      if (prev.some((b) => b.id === newBand.id || b.name.toLowerCase() === newBand.name.toLowerCase())) {
        return prev.map((b) => (b.id === newBand.id ? { ...b, ...newBand } : b));
      }
      return [...prev, newBand];
    });

    // If converted from an A&R demo submission, mark that demo as converted
    const convertedDemoId = onboardBandDraft?.sourceDemoId;
    if (convertedDemoId) {
      let updatedSubmission: LabelDemoSubmission | undefined;
      setDemoSubmissions((prev) =>
        prev.map((d) => {
          if (d.id !== convertedDemoId) return d;
          updatedSubmission = { ...d, status: 'converted' };
          return updatedSubmission;
        })
      );
      if (updatedSubmission) {
        void persistLabelDemoSubmissionToSupabase(userProfile, effectiveLabelId, updatedSubmission);
      }
    }

    setIsOnboardModalOpen(false);
    setOnboardBandDraft(null);

    const { notificationSent } = await persistLabelRosterBandAndOffer(
      userProfile,
      effectiveLabelId,
      newBand
    );

    // Imprint-matched auto-import from community discography + optional selective picker
    let autoImportedCount = 0;
    let communityCandidatesCount = 0;
    try {
      const candidates = await fetchBandCommunityDiscography({
        bandId: payload.bandId || newBand.id,
        bandName: newBand.name,
        parentLabelName: labelDisplayName,
        subImprints: nextSubLabels,
      });
      communityCandidatesCount = candidates.length;
      const imprintMatches = candidates.filter((c) => c.isImprintMatch);
      if (imprintMatches.length > 0) {
        const existingForBand = catalogReleases[newBand.id] || [];
        const { importedReleases } = await importCommunityReleasesToLabelCatalog({
          userProfile,
          labelId: effectiveLabelId,
          parentLabelName: labelDisplayName,
          bandId: newBand.id,
          bandName: newBand.name,
          bandImprint: newBand.imprint,
          existingReleases: existingForBand,
          candidates: imprintMatches,
        });
        if (importedReleases.length > 0) {
          autoImportedCount = importedReleases.length;
          handleReleasesImportedFromDiscography(newBand.id, importedReleases);
        }
      }
    } catch {
      // non-fatal
    }

    if (payload.isMatchedNexusBand) {
      showLocalToast(
        autoImportedCount > 0
          ? `ONBOARDED ${newBand.name} (${formattedCat}) — AUTO-IMPORTED ${autoImportedCount} IMPRINT-MATCHED RELEASE${autoImportedCount === 1 ? '' : 'S'}`
          : notificationSent
          ? `ROSTER OFFER SENT TO ${newBand.name} (${formattedCat}) — PENDING BAND ACCEPTANCE`
          : `ADDED ${newBand.name} (${formattedCat}) — PENDING BAND ACCEPTANCE`
      );
      if (communityCandidatesCount > 0) {
        setSyncDiscographyModalState({
          isOpen: true,
          bandId: newBand.id,
          postOnboardContext: {
            bandName: newBand.name,
            autoImportedCount,
          },
        });
      }
    } else {
      showLocalToast(
        autoImportedCount > 0
          ? `ONBOARDED ${newBand.name} (${formattedCat}) — AUTO-IMPORTED ${autoImportedCount} RELEASE${autoImportedCount === 1 ? '' : 'S'}`
          : `ONBOARDED ${newBand.name} (${formattedCat}) — INVITE LOGGED FOR ${payload.contactEmail || 'BAND'}`
      );
    }
  };

  // ADVANCE OR SET RELEASE PIPELINE STAGE (FULL COMMAND)
  const handleAdvancePipelineStage = async (band: LabelRosterBand, targetStage?: number) => {
    const currentStage = Math.max(0, Math.min(RELEASE_PIPELINE_STAGES.length - 1, Number(band.release_pipeline_stage ?? 0)));
    const nextStage =
      typeof targetStage === 'number'
        ? Math.max(0, Math.min(RELEASE_PIPELINE_STAGES.length - 1, targetStage))
        : (currentStage + 1) % RELEASE_PIPELINE_STAGES.length;

    const updatedBand: LabelRosterBand = {
      ...band,
      release_pipeline_stage: nextStage,
    };

    setLabelRosterData((prev) => prev.map((b) => (b.id === band.id ? updatedBand : b)));
    await updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedBand);
    showLocalToast(
      `PIPELINE UPDATED: ${band.name} → ${RELEASE_PIPELINE_STAGES[nextStage].toUpperCase()}`
    );
  };

  // SAVE BAND DEAL TERMS & ASSET VAULT (FULL COMMAND)
  const handleSaveBandDealAndVault = async (updatedBand: LabelRosterBand) => {
    setLabelRosterData((prev) => prev.map((b) => (b.id === updatedBand.id ? updatedBand : b)));
    await updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedBand);
    showLocalToast(`SAVED DEAL TERMS & ASSET VAULT FOR ${updatedBand.name}`);
  };

  // JUMP DIRECTLY TO BAND CATALOG RELEASES
  const handleJumpToBandCatalog = (band: LabelRosterBand) => {
    setSelectedCatalogBandId(band.id);
    setActiveTab('CATALOG');
    setSubTab('releases');
  };

  // JUMP DIRECTLY TO BAND MESSAGE THREAD
  const handleOpenBandMessageThread = (band: LabelRosterBand) => {
    const targetPartnerId = band.owner_user_id || band.id;
    const existing = INBOX_CHANNELS.find(
      (c) =>
        c.id === targetPartnerId ||
        c.partnerId === targetPartnerId ||
        c.name.toLowerCase() === band.name.toLowerCase()
    );
    const chanId = existing?.id || targetPartnerId;
    if (!existing) {
      const initials =
        band.name
          .split(/\s+/)
          .map((w) => w[0] || '')
          .join('')
          .toUpperCase()
          .slice(0, 2) || 'BD';
      setInboxChannels((prev) => [
        {
          id: chanId,
          name: band.name,
          category: band.imprint ? `${band.imprint} Roster` : 'Signed Roster Band',
          avatarText: initials,
          badgeColor: 'text-[#f97316] bg-orange-950/30 border-[#f97316]/30',
          partnerId: targetPartnerId,
        },
        ...prev,
      ]);
    }
    setActiveInboxChatId(chanId);
    setInboxSubTab('chat');
    setIsInboxOpen(true);
  };

  // LOG MANUAL A&R DEMO SUBMISSION
  const handleLogManualDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoForm.bandName.trim() || !demoForm.demoTitle.trim()) {
      showLocalToast('ENTER BAND NAME AND DEMO TITLE.');
      return;
    }
    const newDemo: LabelDemoSubmission = {
      id: `demo-${Date.now()}`,
      band_name: demoForm.bandName.trim().toUpperCase(),
      handle: sanitizeSlug(demoForm.bandName),
      genre: demoForm.genre.trim() || undefined,
      contact_email: demoForm.contactEmail.trim() || undefined,
      demo_title: demoForm.demoTitle.trim(),
      demo_url: demoForm.demoUrl.trim(),
      pitch_notes: demoForm.pitchNotes.trim() || undefined,
      source: 'manual',
      status: 'pending',
      submitted_at: new Date().toISOString(),
    };
    setDemoSubmissions((prev) => [newDemo, ...prev]);
    setDemoForm({ bandName: '', demoTitle: '', demoUrl: '', contactEmail: '', genre: '', pitchNotes: '' });
    setIsLoggingDemo(false);
    await persistLabelDemoSubmissionToSupabase(userProfile, effectiveLabelId, newDemo);
    showLocalToast(`LOGGED A&R DEMO PITCH FROM ${newDemo.band_name}`);
  };

  // CONVERT DEMO PITCH TO PRE-FILLED ROSTER CONTRACT OFFER
  const handleConvertDemoToOffer = (demo: LabelDemoSubmission) => {
    setOnboardBandDraft({
      sourceDemoId: demo.id,
      isMatchedNexusBand: Boolean(demo.band_id),
      bandId: demo.band_id,
      ownerUserId: demo.owner_user_id,
      avatarUrl: demo.avatar_url,
      city: demo.city,
      state: demo.state,
      genre: demo.genre,
      bandName: demo.band_name,
      handle: demo.handle || sanitizeSlug(demo.band_name),
      contactEmail: demo.contact_email,
    });
    setIsOnboardModalOpen(true);
  };

  // ARCHIVE A&R DEMO SUBMISSION
  const handleArchiveDemo = async (demo: LabelDemoSubmission) => {
    const updated: LabelDemoSubmission = { ...demo, status: 'archived' };
    setDemoSubmissions((prev) => prev.map((d) => (d.id === demo.id ? updated : d)));
    await persistLabelDemoSubmissionToSupabase(userProfile, effectiveLabelId, updated);
    showLocalToast(`ARCHIVED DEMO PITCH FROM ${demo.band_name}`);
  };

  // PING BAND
  const handlePingBandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePingBand) return;
    showLocalToast(`ENCRYPTED TELEMETRY SENT TO ${activePingBand.name}: "${pingMessage || 'SYSTEM HEARTBEAT'}"`);
    setActivePingBand(null);
    setPingMessage('');
  };

  // SHIP ROAD STOCK
  const handleShipRoadStockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShipRoadStockBand) return;
    const qty = Number(shipRoadStockQty) || 50;
    
    // Deduct warehouse stock of the first catalog item for this band if found
    const bandId = activeShipRoadStockBand.id;
    const releases = catalogReleases[bandId] || [];
    if (releases.length > 0) {
      const releaseToDeduct = releases[0];
      setCatalogReleases(prev => {
        const bandReleases = prev[bandId] || [];
        return {
          ...prev,
          [bandId]: bandReleases.map(r => {
            if (r.id === releaseToDeduct.id) {
              const format = shipRoadStockType as 'vinyl' | 'cd' | 'cassette';
              const safeFormats = r.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
              const currentQty = safeFormats[format]?.warehouse_qty || 0;
              const nextQty = Math.max(0, currentQty - qty);
              return {
                ...r,
                formats: {
                  ...safeFormats,
                  [format]: {
                    ...safeFormats[format],
                    warehouse_qty: nextQty
                  }
                }
              };
            }
            return r;
          })
        };
      });
    }

    // Update band inventory level slightly
    setLabelRosterData(prev => prev.map(b => {
      if (b.id === bandId) {
        const nextInv = Math.min(100, b.inventory_level + Math.ceil(qty / 3));
        return { ...b, inventory_level: nextInv };
      }
      return b;
    }));

    showLocalToast(`SHIPPED ${qty} UNITS OF ${shipRoadStockType.toUpperCase()} TO ${activeShipRoadStockBand.name} ROAD VEHICLE. ROAD STOCK SYNCHRONIZED.`);
    setActiveShipRoadStockBand(null);
  };

  // RE-AUDIT SPLIT PERCENT
  const handleReAuditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReAuditBand) return;
    const updatedBand: LabelRosterBand = {
      ...activeReAuditBand,
      revenue_split: Number(newPhysicalSplit) || 50,
      digital_split: Number(newDigitalSplit) || 70
    };
    setLabelRosterData(prev => prev.map(b => (b.id === activeReAuditBand.id ? updatedBand : b)));
    await updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updatedBand);
    showLocalToast(`RE-AUDITED CONTRACT SPLITS FOR ${activeReAuditBand.name}. PHYSICAL: ${newPhysicalSplit}%, DIGITAL: ${newDigitalSplit}%.`);
    setActiveReAuditBand(null);
  };

  // WAREHOUSE TO BAND RESTOCK
  const handleWarehouseRestockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRestockBand) return;
    const qty = Number(restockQty) || 25;
    const itemId = selectedRestockItemId;
    const format = selectedRestockFormat;

    if (format === 'apparel') {
      // Deduct from apparel
      setCatalogApparel(prev => {
        const bandApparel = prev[activeRestockBand.id] || [];
        return {
          ...prev,
          [activeRestockBand.id]: bandApparel.map(a => {
            if (a.id === itemId) {
              return { ...a, warehouse_qty: Math.max(0, (a.warehouse_qty || 0) - qty) };
            }
            return a;
          })
        };
      });
    } else {
      // Deduct from releases format
      setCatalogReleases(prev => {
        const bandReleases = prev[activeRestockBand.id] || [];
        return {
          ...prev,
          [activeRestockBand.id]: bandReleases.map(r => {
            if (r.id === itemId) {
              const f = format as 'vinyl' | 'cd' | 'cassette';
              const safeFormats = r.formats || { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } };
              const currentQty = safeFormats[f]?.warehouse_qty || 0;
              return {
                ...r,
                formats: {
                  ...safeFormats,
                  [f]: {
                    ...safeFormats[f],
                    warehouse_qty: Math.max(0, currentQty - qty)
                  }
                }
              };
            }
            return r;
          })
        };
      });
    }

    // Update band inventory level
    setLabelRosterData(prev => prev.map(b => {
      if (b.id === activeRestockBand.id) {
        const nextInv = Math.min(100, b.inventory_level + Math.ceil(qty / 2));
        return { ...b, inventory_level: nextInv };
      }
      return b;
    }));

    showLocalToast(`WAREHOUSE RESTOCK COMPLETE: ${qty} units of stock transferred to ${activeRestockBand.name}.`);
    setActiveRestockBand(null);
  };

  // Open Add Event modal with default dates & fields cleared
  const handleOpenAddEventModal = () => {
    setEditingEvent(null);
    setFormTitle('');
    setFormDate(`${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-15`);
    setFormBandId('general');
    setFormType('LIVE');
    setFormDetails('');
    setFormImmediateAction(false);
    setIsAddEventModalOpen(true);
  };

  // Populate form with existing event values for editing
  const handleStartEditEvent = (event: any) => {
    setEditingEvent(event);
    setFormTitle(event.title);
    setFormDate(event.date);
    setFormBandId(event.bandId || 'general');
    setFormType(event.type);
    setFormDetails(event.details || '');
    setFormImmediateAction(event.immediateAction || false);
    setIsAddEventModalOpen(true);
  };

  // Commit dynamic additions or alterations to the events log
  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;

    let bName = 'GENERAL LABEL TASK';
    if (formBandId !== 'general') {
      const matchBand = labelRosterData.find(b => b.id === formBandId);
      if (matchBand) {
        bName = matchBand.name;
      }
    }

    let eColor = 'bg-[#0ea5e9]';
    let eTextColor = 'text-sky-400';
    let eBorderColor = 'border-sky-500/30';
    let eBgColor = 'bg-sky-500/10';

    if (formType === 'LIVE') {
      eColor = 'bg-emerald-500';
      eTextColor = 'text-emerald-400';
      eBorderColor = 'border-emerald-500/30';
      eBgColor = 'bg-emerald-500/10';
    } else if (formType === 'STUDIO') {
      eColor = 'bg-purple-500';
      eTextColor = 'text-purple-400';
      eBorderColor = 'border-purple-500/30';
      eBgColor = 'bg-purple-500/10';
    } else if (formType === 'STREET_DATE') {
      eColor = 'bg-[#FF9900]';
      eTextColor = 'text-[#FF9900]';
      eBorderColor = 'border-[#FF9900]/30';
      eBgColor = 'bg-[#FF9900]/10';
    } else if (formType === 'PRODUCTION') {
      eColor = 'bg-blue-500';
      eTextColor = 'text-blue-400';
      eBorderColor = 'border-blue-500/30';
      eBgColor = 'bg-blue-500/10';
    }

    if (editingEvent) {
      setProductionEvents(prev => prev.map(evt => {
        if (evt.id === editingEvent.id) {
          return {
            ...evt,
            title: formTitle.toUpperCase(),
            date: formDate,
            bandId: formBandId,
            bandName: bName,
            type: formType,
            color: eColor,
            textColor: eTextColor,
            borderColor: eBorderColor,
            bgColor: eBgColor,
            details: formDetails,
            immediateAction: formImmediateAction
          };
        }
        return evt;
      }));
      showLocalToast(`SUCCESS: UPDATED EVENT "${formTitle.toUpperCase()}"`);
    } else {
      const newId = `e-${Date.now()}`;
      const newEvt = {
        id: newId,
        title: formTitle.toUpperCase(),
        date: formDate,
        bandId: formBandId,
        bandName: bName,
        type: formType,
        color: eColor,
        textColor: eTextColor,
        borderColor: eBorderColor,
        bgColor: eBgColor,
        details: formDetails,
        immediateAction: formImmediateAction
      };
      setProductionEvents(prev => [...prev, newEvt]);
      showLocalToast(`SUCCESS: REGISTERED EVENT "${formTitle.toUpperCase()}"`);
    }

    setIsAddEventModalOpen(false);
    setEditingEvent(null);
    setFormTitle('');
    setFormDetails('');
    setFormImmediateAction(false);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result && typeof event.target.result === 'string') {
          try {
            const compressed = await compressImage(event.target.result, 800, 800, 0.92);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'label-avatar');
            if (isSpecsDrawerOpen) {
              setSpecsDraft(prev => ({ ...prev, label_avatar: publicUrl }));
            } else {
              const nextProfile: UserProfile = { ...userProfile, active_workspace: 'label', label_avatar: publicUrl };
              setUserProfile(nextProfile);
              saveLabelProfileSettingsToSupabase(nextProfile).catch(() => {});
            }
            showLocalToast('Label logo uploaded.');
          } catch (err) {
            console.error("Avatar upload failed:", err);
          }
        }
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const handleCoverImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result && typeof event.target.result === 'string') {
          try {
            const compressed = await compressImage(event.target.result, 1920, 1080, 0.92);
            const publicUrl = await uploadBase64ToStorage(compressed, 'community-bands', userProfile.id, 'label-banner');
            if (isSpecsDrawerOpen) {
              setSpecsDraft(prev => ({ ...prev, label_banner: publicUrl }));
            } else {
              const nextProfile: UserProfile = { ...userProfile, active_workspace: 'label', label_banner: publicUrl };
              setUserProfile(nextProfile);
              saveLabelProfileSettingsToSupabase(nextProfile).catch(() => {});
            }
            showLocalToast('Label banner uploaded.');
          } catch (err) {
            console.error("Banner upload failed:", err);
          }
        }
      };
      reader.readAsDataURL(e.target.files[0]);
    }
  };

  const [isRoleMenuOpen, setIsRoleMenuOpen] = useState(false);

  // Message Center / Inbox states for Record Label (backed by real Supabase nexus_chats)
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [inboxSubTab, setInboxSubTab] = useState<'conversations' | 'chat'>('conversations');
  const [inboxMessages, setInboxMessages] = useState<Record<string, { id: string; sender: 'me' | 'label' | 'band' | 'sender'; text: string; timestamp: string }[]>>({});
  const [activeInboxChatId, setActiveInboxChatId] = useState<string>('');
  const [inboxReplyDraft, setInboxReplyDraft] = useState('');
  const [INBOX_CHANNELS, setInboxChannels] = useState<Array<{
    id: string;
    name: string;
    category: string;
    avatarText: string;
    badgeColor: string;
    partnerId?: string;
  }>>([]);

  // Hydrate real Label inbox from Supabase nexus_chats
  useEffect(() => {
    if (!userProfile?.id) return;
    let active = true;
    const loadRealInbox = async () => {
      const { channels, messages } = await fetchLabelInboxFromSupabase(userProfile.id);
      if (!active) return;
      setInboxChannels(channels);
      setInboxMessages(messages as any);
      if (!activeInboxChatId && channels.length > 0) {
        setActiveInboxChatId(channels[0].id);
      }
    };
    loadRealInbox();

    let interval: ReturnType<typeof setInterval> | undefined;
    if (isInboxOpen) {
      interval = setInterval(() => {
        if (!document.hidden) loadRealInbox();
      }, 45000);
    }
    return () => {
      active = false;
      if (interval) clearInterval(interval);
    };
  }, [userProfile?.id, isInboxOpen]);

  const getThreadMessages = () => {
    return inboxMessages[activeInboxChatId] || [];
  };

  const handleSendInboxReply = async (textToSubmit?: string) => {
    const rawTxt = (textToSubmit || inboxReplyDraft).trim();
    if (!rawTxt || !activeInboxChatId) return;

    const activeChan = INBOX_CHANNELS.find(c => c.id === activeInboxChatId);
    const currentList = inboxMessages[activeInboxChatId] || [];
    const newMsg = {
      id: `label-${Date.now()}`,
      sender: 'label' as const,
      text: rawTxt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setInboxMessages(prev => ({
      ...prev,
      [activeInboxChatId]: [...currentList, newMsg]
    }));
    setInboxReplyDraft('');

    await sendLabelInboxMessageToSupabase(
      userProfile,
      activeChan?.partnerId || activeInboxChatId,
      activeChan?.name || 'Contact',
      rawTxt
    );
  };

  // Dynamic Subscription, Trial & Executive KPI metrics
  const labelSubscription = resolveLabelSubscriptionSummary(userProfile);
  const totalCatalogReleaseCount = Object.values(catalogReleases).reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
    0
  );
  const totalWarehouseUnits =
    Object.values(catalogReleases).reduce((sum, list) => {
      if (!Array.isArray(list)) return sum;
      return (
        sum +
        list.reduce((relAcc, rel: any) => {
          const vQty = Array.isArray(rel?.formats?.vinyl?.variants)
            ? rel.formats.vinyl.variants.reduce((vSum: number, v: any) => vSum + Math.max(0, Number(v?.qty || 0)), 0)
            : Math.max(0, Number(rel?.formats?.vinyl?.warehouse_qty || 0));
          const cdQty = Math.max(0, Number(rel?.formats?.cd?.warehouse_qty || 0));
          const tapeQty = Math.max(0, Number(rel?.formats?.cassette?.warehouse_qty || 0));
          return relAcc + vQty + cdQty + tapeQty;
        }, 0)
      );
    }, 0) +
    Object.values(catalogApparel).reduce((sum, list) => {
      if (!Array.isArray(list)) return sum;
      return sum + list.reduce((aAcc, item: any) => aAcc + Math.max(0, Number(item?.warehouse_qty || 0)), 0);
    }, 0);

  return (
    <div className="min-h-screen bg-black font-sans text-zinc-100 flex flex-col items-center selection:bg-orange-500/30 selection:text-orange-400">
      {/* STICKY TOP HEADER ROW */}
      <div className="sticky top-0 z-20 bg-[#0c0e12]/95 backdrop-blur-md border-b border-zinc-900 w-full shadow-[0_10px_30px_rgba(0,0,0,0.9)] flex flex-col pt-[env(safe-area-inset-top)]">
        {/* Row 1: BRAND NAVIGATION HEADER */}
        <div className="px-4 sm:px-5 py-2 flex items-center justify-between border-b border-[#1b1e25] bg-black">
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setActiveTab('ROSTER');
                setSubTab('');
              }}
              className="flex items-center select-none shrink-0 cursor-pointer hover:opacity-85 active:scale-98 transition-all focus:outline-none"
              title="Return to Home Dashboard"
            >
              <img 
                src="https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Core%20Long%20Logo%20copy.png" 
                alt="Nexus Core" 
                className="object-contain"
                style={{ width: '142px', height: '50px' }}
                referrerPolicy="no-referrer"
              />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setActiveTab('SETTINGS');
                setSubTab('team_subscription');
              }}
              className="rounded-full px-2.5 py-1 flex items-center gap-1.5 transition text-[9.5px] font-mono font-bold uppercase tracking-wider cursor-pointer shadow-sm active:scale-95 bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-500/35 shadow-[0_0_8px_rgba(249,115,22,0.15)]"
            >
              <span className="w-1.5 h-1.5 rounded-full animate-pulse bg-orange-500 shadow-[0_0_5px_rgba(249,115,22,0.85)] shrink-0" />
              <span className="hidden sm:inline">{activeClearanceLevel === 5 ? 'Owner' : `Level ${activeClearanceLevel}`}</span>
              <span className="sm:hidden font-mono">{activeClearanceLevel === 5 ? 'OWNER' : `L${activeClearanceLevel}`}</span>
              <span className="text-orange-500/40">•</span>
              <span className="text-orange-400">LVL {activeClearanceLevel}</span>
            </button>
          </div>
        </div>

        {/* Row 2: V2 Header Row */}
        <div className="flex items-center justify-between px-4 py-1.5 border-b border-zinc-900/60">
          {/* Active stats pill */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('ROSTER');
              setSubTab('roster');
            }}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-zinc-800 text-[9.5px] font-bold uppercase tracking-wider font-mono shrink-0 transition-all cursor-pointer bg-zinc-900 hover:bg-zinc-850 hover:border-orange-500/40 text-zinc-300 shadow-md"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse shadow-[0_0_8px_#f97316]" />
            <span className="text-[9.5px] font-mono text-zinc-500 uppercase tracking-widest leading-none mr-0.5">HQ:</span>
            <span className="truncate max-w-[150px] text-orange-400 font-black uppercase tabular-nums">
              {labelRosterData.length} BANDS
            </span>
          </button>
          
          <div className="flex items-center gap-2.5 shrink-0">
            {/* Notifications Button */}
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-all text-[9.5px] font-mono font-bold uppercase tracking-wider cursor-pointer"
              >
                <div className="relative">
                  <Bell className="w-3.5 h-3.5" />
                  {notifications && (notifications || []).some(n => !n.is_read) && (
                    <span className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-orange-500 rounded-full animate-pulse shadow-[0_0_8px_#f97316]" />
                  )}
                </div>
                <span>NOTICES</span>
              </button>
            )}
            
            {/* Interactive Profile Avatar Button */}
            <div className="relative">
              <button 
                type="button"
                onClick={() => setV2RoleMenuOpen(!v2RoleMenuOpen)}
                className="w-8 h-8 rounded-full bg-orange-950/40 border border-orange-500/50 flex items-center justify-center font-black text-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500 transition-all active:scale-95 overflow-hidden shadow-md cursor-pointer hover:border-orange-400"
              >
                {userProfile.label_avatar ? (
                  <img src={userProfile.label_avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                ) : (
                  <Globe className="w-4 h-4 text-orange-500" />
                )}
              </button>

              <AnimatePresence>
                {v2RoleMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-[99990] bg-black/60 backdrop-blur-[2px]" onClick={() => setV2RoleMenuOpen(false)} />
                    <div className="fixed top-[92px] right-4 sm:right-6 w-80 max-h-[82dvh] overflow-y-auto bg-[#09090b] border border-zinc-800 rounded-2xl p-4 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.95)] z-[99999] text-left animate-in fade-in slide-in-from-top-3 duration-200">
                      <button onClick={() => setV2RoleMenuOpen(false)} className="absolute top-4 right-4 w-6 h-6 flex items-center justify-center bg-black/40 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 text-zinc-500 hover:text-zinc-300 rounded-full transition-all cursor-pointer z-10"><X className="w-3.5 h-3.5" /></button>
                      
                      <div className="flex items-center gap-3 pb-3 pr-8 border-b border-zinc-800/80">
                        <label className="relative shrink-0 cursor-pointer group">
                          <div className="w-10 h-10 rounded-full border border-zinc-800 bg-zinc-900/90 overflow-hidden flex items-center justify-center font-bold text-orange-500 text-sm font-mono uppercase relative">
                            {userProfile.label_avatar ? (
                              <img src={userProfile.label_avatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                            ) : (
                              <Globe className="w-4 h-4 text-orange-500" />
                            )}
                            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { handleImageUpload(e); setV2RoleMenuOpen(false); }} />
                            <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-[7px] uppercase font-bold text-orange-400">
                              Edit
                            </div>
                          </div>
                        </label>
                        <div className="flex-grow min-w-0">
                          <p className="text-xs font-black text-zinc-100 truncate tracking-tight">
                            {formatCaseSensitiveEntityName(labelDisplayName)}
                          </p>
                          <p className="text-[8.5px] text-zinc-500 font-mono truncate">
                            slug: {userProfile.label_url_slug || 'label'}
                          </p>
                        </div>
                        <span className="bg-orange-500/10 border border-orange-500/20 text-orange-400 text-[8px] px-2 py-0.5 rounded-full font-mono font-bold uppercase tracking-wider shrink-0">
                          SECURE NODE
                        </span>
                      </div>

                      <div className="pt-3 pb-3 border-b border-zinc-800/80">
                        <UnifiedPortalSwitcher
                          userProfile={userProfile}
                          setUserProfile={setUserProfile}
                          portalRole="label"
                          setActiveTab={setPortalActiveTab}
                          onClose={() => setV2RoleMenuOpen(false)}
                          onTriggerNotification={triggerNotification}
                        />
                      </div>

                      <div className="pt-3">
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

        {/* Glowing Icon Navigation Bar (5 core tabs; Settings via Hero Gear & Clearance Pill) */}
        <div className="flex items-center justify-around px-2 py-1 relative w-full bg-[#0c0e12]">
          {[
            { id: 'ROSTER', label: 'Roster', icon: Users },
            { id: 'CATALOG', label: 'Catalog', icon: Database },
            { id: 'SALES', label: 'Sales', icon: ShoppingCart },
            { id: 'FINANCE', label: 'Finance', icon: TrendingUp },
            { id: 'SOCIAL', label: 'Social', icon: Globe },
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
                      return;
                    }
                  }
                  setActiveTab(item.id as any);
                  setSubTab('');
                }}
                className="flex flex-col items-center justify-center w-full py-2 group relative transition-colors cursor-pointer"
              >
                {isActive && (
                  <div className="absolute inset-0 bg-orange-500/10 blur-xl rounded-full w-10 h-10 mx-auto -z-10 animate-pulse" />
                )}
                <IconComponent className={`w-5 h-5 mb-1 transition-all ${
                  isActive
                    ? 'text-orange-500 drop-shadow-[0_0_8px_rgba(249,115,22,0.8)] scale-110'
                    : 'text-zinc-500 group-hover:text-zinc-300'
                }`} />
                <span className={`text-[8.5px] font-bold tracking-wider uppercase transition-colors ${
                  isActive ? 'text-orange-500 font-black' : 'text-zinc-500 group-hover:text-zinc-300'
                }`}>
                  {item.label}
                </span>
                {isActive && (
                  <div className="w-8 h-[3px] bg-orange-500 shadow-[0_0_12px_rgba(249,115,22,0.8)] rounded-t-full absolute bottom-0" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 4: ACTIVE LABEL CONSOLE BLOCK + SIMPLE / FULL COMMAND MODE TOGGLE */}
      <div 
        className="w-full max-w-[1480px] mx-auto px-4 sm:px-6 py-2"
      >
        <div className="flex items-center justify-between gap-2.5 w-full min-w-0 border-b border-zinc-900/60 pb-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <MarqueeText 
              text={labelDisplayName}
              className="font-display font-black tracking-wider text-orange-500 drop-shadow-[0_0_10px_rgba(249,115,22,0.65)] uppercase font-sans text-[18px]"
            />
          </div>
          
          <div className="flex items-center gap-2 shrink-0">
            {/* Simple View vs Full Command Mode Toggle */}
            <div
              role="group"
              aria-label="Label View Mode"
              className="inline-flex items-center p-0.5 rounded-lg bg-zinc-950 border border-zinc-800 font-mono text-[8.5px] font-black uppercase tracking-wider"
            >
              <button
                type="button"
                onClick={() => handleToggleViewMode('simple')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'simple'
                    ? 'bg-orange-500 text-black shadow-[0_0_10px_rgba(249,115,22,0.35)]'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                SIMPLE
              </button>
              <button
                type="button"
                onClick={() => handleToggleViewMode('full')}
                className={`px-2 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'full'
                    ? 'bg-orange-500 text-black shadow-[0_0_10px_rgba(249,115,22,0.35)]'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                FULL COMMAND
              </button>
            </div>
            <CloudSyncBadge accent="orange" />
          </div>
        </div>
      </div>

      <main className={`w-full mx-auto flex-1 flex flex-col gap-6 ${
        activeTab === 'SETTINGS'
          ? 'max-w-full p-0 sm:p-0 pb-2'
          : (activeTab === 'SOCIAL') 
            ? 'max-w-full p-0 sm:p-0 pb-16' 
            : 'max-w-[1480px] p-4 sm:p-6 pb-16'
      }`}>
        {/* Content Viewport */}
        
      {/* Sub-Navigation for active primary tab (Full Command unlocks Warehouse, Printers & Telemetry) */}
      {viewMode === 'full' && (activeTab === 'SALES' || activeTab === 'FINANCE') && (
        <div className="w-full flex justify-center mt-2 mb-4">
          <div className="bg-zinc-900/50 p-1 rounded-lg border border-zinc-800/80 inline-flex items-center gap-1">
            {activeTab === 'SALES' && (
              <>
                <button
                  onClick={() => setSubTab('storefront')}
                  className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${(!subTab || subTab === 'storefront') ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                  Storefront
                </button>
                <button
                  onClick={() => setSubTab('warehouse')}
                  className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${subTab === 'warehouse' ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                  Master Warehouse
                </button>
                <button
                  onClick={() => setSubTab('merchandise-printers')}
                  className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${subTab === 'merchandise-printers' ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                  Merch Printers
                </button>
              </>
            )}
            {activeTab === 'FINANCE' && (
              <>
                <button
                  type="button"
                  onClick={() => setSubTab('royalties')}
                  className={`px-3 py-1.5 text-[10px] font-mono font-black uppercase tracking-wider rounded-md transition-colors whitespace-nowrap cursor-pointer ${(!subTab || subTab === 'royalties') ? 'bg-[#f97316] text-black' : 'text-zinc-400 hover:text-white'}`}
                >
                  Revenue Ledger
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('analytics')}
                  className={`px-3 py-1.5 text-[10px] font-mono font-black uppercase tracking-wider rounded-md transition-colors whitespace-nowrap cursor-pointer ${subTab === 'analytics' ? 'bg-[#f97316] text-black' : 'text-zinc-400 hover:text-white'}`}
                >
                  Global Telemetry
                </button>
              </>
            )}
          </div>
        </div>
      )}
      
      <section className="min-h-[500px] w-full">

          {activeTab === 'ROSTER' && (
            <div className="space-y-6">
              {/* MOBILE ONLY PROFILE HEADER */}
              <div className="block lg:hidden orange-chase-border-mobile pulse-glow-orange w-full shadow-2xl mb-6">
                <div className="backdrop-blur-md rounded-[calc(1rem-2px)] bg-[#090b0e]/95 flex flex-col items-center sm:items-stretch justify-between gap-5 relative overflow-hidden p-5 sm:p-6 w-full shadow-2xl border border-zinc-800/10" id="label-profile-card-mobile-v2">
                  {/* Optional Cover Image in Top Half with bottom fade-out */}
                  {userProfile.label_banner && (
                    <div className="absolute top-0 left-0 right-0 h-1/2 overflow-hidden pointer-events-none z-0">
                      <img 
                        src={userProfile.label_banner} 
                        alt="Label Banner" 
                        className="w-full h-full object-cover opacity-35" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#090b0e]/50 to-[#090b0e]" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-[radial-gradient(#f9731607_1.5px,transparent_1.5px)] [background-size:12px_12px] opacity-75 pointer-events-none" id="label-tonal-mobile" />
                  <div className="absolute top-0 right-1/4 w-[200px] h-[200px] rounded-full bg-[#f97316]/5 blur-[70px] pointer-events-none" />

                  {/* Upper Action Buttons - Administration Tools */}
                  <div className="absolute top-4 right-4 flex items-center gap-1.5 z-20">
                    <label className="bg-zinc-950/60 hover:bg-zinc-850 border border-zinc-800 hover:border-[#f97316] text-[#f97316]/90 hover:text-white p-2 rounded-xl transition-all cursor-pointer flex items-center justify-center shadow-md shadow-black">
                      <Upload className="w-4 h-4" />
                      <input type="file" accept="image/*" className="sr-only" onChange={handleCoverImageUpload} />
                    </label>
                    <button
                      type="button"
                      onClick={openSpecsDrawer}
                      className="bg-zinc-950/60 hover:bg-zinc-850 border border-zinc-800 hover:border-[#f97316] text-zinc-450 hover:text-white p-2 rounded-xl transition-all cursor-pointer flex items-center justify-center shadow-md shadow-black group"
                      title="REDEFINE LABEL SPECS"
                    >
                      <Settings className="w-4 h-4 text-zinc-400 group-hover:rotate-90 transition-transform duration-300" />
                    </button>
                  </div>

                  {/* Profile Avatar & Primary Identification */}
                  <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-left relative z-10 w-full mb-1 mt-6">
                    {/* Profile Picture Upload Indicator */}
                    <label className="relative group shrink-0 cursor-pointer mx-auto sm:mx-0">
                      <div className="absolute -inset-0.5 bg-gradient-to-r from-[#f97316] via-[#fdba74] to-[#ffedd5] rounded-full blur opacity-65 group-hover:opacity-100 transition duration-300 orange-pulse-glow" />
                      <div className="relative w-32 h-32 rounded-full bg-zinc-950 overflow-hidden border border-zinc-900/80 flex items-center justify-center shadow-lg group-hover:border-[#f97316] transition-colors orange-pulse-glow">
                        {userProfile.label_avatar ? (
                          <img 
                            src={userProfile.label_avatar} 
                            alt="Logo" 
                            className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-300" 
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Globe className="w-12 h-12 text-[#f97316] group-hover:scale-110 transition-transform duration-300" />
                        )}
                        {/* Invisible file input */}
                        <input type="file" accept="image/*" className="sr-only" onChange={handleImageUpload} />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="text-[8px] font-mono font-bold text-white uppercase bg-black/80 px-1 py-0.5 rounded border border-[#f97316]/30">Edit</span>
                        </div>
                      </div>
                    </label>

                    {/* Company Details Stack */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h1 className="text-xl sm:text-2xl font-black font-mono uppercase tracking-tight text-white flex items-center justify-center sm:justify-start gap-2">
                        <span>{labelDisplayName}</span>
                      </h1>
                      
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-[10px] sm:text-xs text-zinc-400 font-mono leading-relaxed">
                        <span className="lowercase text-zinc-300 bg-zinc-950/70 px-2.5 py-1 rounded-xl border border-zinc-800 font-sans">
                          nexus-core.app/{userProfile.label_url_slug || 'label'}
                        </span>
                        <span className="text-zinc-800">•</span>
                        <span className="text-[#f97316] uppercase tracking-wider font-extrabold inline-flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                          <span>{(userProfile.label_legal_entity_type || 'LLC').replace(/_/g, ' ')} VERIFIED NODE</span>
                        </span>
                      </div>

                      {/* Active Operator info */}
                      <div className="pt-1.5 flex justify-center sm:justify-start">
                        <div className="inline-flex items-center gap-1.5 text-zinc-400 bg-black/50 border border-orange-500/25 px-2.5 py-1 rounded-lg font-mono text-[9.5px] uppercase tracking-wider">
                          <span className="text-zinc-500">Operator:</span>
                          <span className="text-white font-bold">{userProfile?.name || 'Guest'}</span>
                          <span className="text-[#f97316] font-bold">/ {userProfile?.role || 'Label Exec'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Subscription Tier, Roster Cap & Live Billing/Trial Status (Mobile) */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('SETTINGS');
                      setSubTab('team_subscription');
                    }}
                    className="w-full grid grid-cols-3 gap-2 pt-3 border-t border-zinc-900/90 text-[10px] font-mono tracking-wider uppercase z-10 cursor-pointer group"
                    title="Manage Label Subscription & Billing"
                  >
                    <div className="flex flex-col items-center text-center bg-black/40 border border-zinc-800/80 group-hover:border-orange-500/40 rounded-lg py-2 px-1.5 transition-colors">
                      <span className="text-[#f97316] font-black truncate max-w-full">{labelSubscription.tierName}</span>
                      <span className="text-zinc-500 text-[9px] mt-0.5">PLAN TIER</span>
                    </div>
                    <div className="flex flex-col items-center text-center bg-black/40 border border-zinc-800/80 group-hover:border-orange-500/40 rounded-lg py-2 px-1.5 transition-colors">
                      <span className="text-zinc-200 font-black tabular-nums">{labelRosterData.length} / {labelSubscription.rosterLimitLabel}</span>
                      <span className="text-zinc-500 text-[9px] mt-0.5">ROSTER CAP</span>
                    </div>
                    <div className="flex flex-col items-center text-center bg-black/40 border border-zinc-800/80 group-hover:border-orange-500/40 rounded-lg py-2 px-1.5 transition-colors">
                      <span
                        className={`font-black tabular-nums truncate max-w-full ${
                          labelSubscription.statusTone === 'emerald'
                            ? 'text-emerald-400'
                            : labelSubscription.statusTone === 'rose'
                            ? 'text-rose-400'
                            : labelSubscription.statusTone === 'amber'
                            ? 'text-[#fb923c]'
                            : 'text-zinc-300'
                        }`}
                      >
                        {labelSubscription.statusLabel}
                      </span>
                      <span className="text-zinc-500 text-[9px] mt-0.5 truncate max-w-full">
                        {labelSubscription.statusSublabel}
                      </span>
                    </div>
                  </button>

                  {/* Executive KPI Ribbon (Mobile) */}
                  <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-2 z-10 font-mono">
                    <button
                      type="button"
                      onClick={() => { setActiveTab('ROSTER'); setSubTab('roster'); }}
                      className="bg-black/60 hover:bg-zinc-950 border border-orange-500/20 hover:border-orange-500/50 rounded-xl p-2.5 text-left transition-all cursor-pointer"
                    >
                      <div className="text-[9px] text-zinc-500 uppercase tracking-widest">Signed Bands</div>
                      <div className="text-base font-black text-white tabular-nums mt-0.5">{labelRosterData.length}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('CATALOG'); setSubTab('releases'); }}
                      className="bg-black/60 hover:bg-zinc-950 border border-orange-500/20 hover:border-orange-500/50 rounded-xl p-2.5 text-left transition-all cursor-pointer"
                    >
                      <div className="text-[9px] text-zinc-500 uppercase tracking-widest">Releases</div>
                      <div className="text-base font-black text-[#f97316] tabular-nums mt-0.5">{totalCatalogReleaseCount}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('SALES'); setSubTab('warehouse'); }}
                      className="bg-black/60 hover:bg-zinc-950 border border-orange-500/20 hover:border-orange-500/50 rounded-xl p-2.5 text-left transition-all cursor-pointer"
                    >
                      <div className="text-[9px] text-zinc-500 uppercase tracking-widest">Warehouse Units</div>
                      <div className="text-base font-black text-amber-300 tabular-nums mt-0.5">{totalWarehouseUnits.toLocaleString()}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('FINANCE'); setSubTab('royalties'); }}
                      className="bg-black/60 hover:bg-zinc-950 border border-emerald-500/25 hover:border-emerald-500/60 rounded-xl p-2.5 text-left transition-all cursor-pointer"
                    >
                      <div className="text-[9px] text-zinc-500 uppercase tracking-widest">Net Ledger</div>
                      <div className={`text-base font-black tabular-nums mt-0.5 truncate ${vaultBalance < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {vaultBalance < 0 ? '-' : ''}{formatLabelMoney(Math.abs(vaultBalance))}
                      </div>
                    </button>
                  </div>

                  {/* Real-time Message Center Card (Mobile) */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsInboxOpen(true);
                      setInboxSubTab('conversations');
                    }}
                    className="w-full py-3 px-4 rounded-xl border border-orange-500/25 hover:border-orange-500/55 bg-orange-950/20 hover:bg-orange-950/40 flex items-center justify-between text-left font-mono text-xs text-zinc-300 active:scale-98 transition-all relative z-10 select-none group focus:outline-none cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MessageSquare className="w-4 h-4 text-[#f97316] group-hover:scale-110 group-hover:rotate-6 transition-transform duration-250 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold text-white text-[10.5px] tracking-wider uppercase">Label Message Center</span>
                        <span className="text-[9.5px] text-zinc-400 block uppercase font-bold mt-0.5 truncate">Direct band discussions &amp; booking threads</span>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded text-[10px] uppercase font-black tracking-wider transition-all shadow-md bg-orange-950/80 text-orange-400 border border-orange-500/40 shrink-0 tabular-nums">
                      {INBOX_CHANNELS.length > 0 ? `${INBOX_CHANNELS.length} Open` : 'Inbox'}
                    </span>
                  </button>
                </div>
              </div>

              {/* DESKTOP ONLY PROFILE HEADER */}
              <div className="hidden lg:block orange-chase-border pulse-glow-orange w-full shadow-2xl relative mb-6">
                <div className="backdrop-blur-md rounded-[calc(1.5rem-2.2px)] bg-[#090b0e]/95 flex flex-col items-center justify-between gap-5 relative overflow-hidden p-7 w-full animate-fade-in" id="label-profile-card-desktop-v2">
                  {/* Optional Cover Image in Top Half with bottom fade-out */}
                  {userProfile.label_banner && (
                    <div className="absolute top-0 left-0 right-0 h-1/2 overflow-hidden pointer-events-none z-0">
                      <img 
                        src={userProfile.label_banner} 
                        alt="Label Banner" 
                        className="w-full h-full object-cover opacity-35" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#090b0e]/50 to-[#090b0e]" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-[radial-gradient(#f9731607_1.5px,transparent_1.5px)] [background-size:12px_12px] opacity-75 pointer-events-none" id="label-tonal-desktop" />
                  <div className="absolute top-0 right-1/4 w-[300px] h-[300px] rounded-full bg-[#f97316]/5 blur-[90px] pointer-events-none" />

                  {/* Action buttons - Administration Tools */}
                  <div className="absolute top-4 right-4 flex items-center gap-2.5 z-20">
                    <label className="bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-[#f97316] text-[#f97316]/90 hover:text-white p-2.5 rounded-xl transition-all cursor-pointer shadow-md shadow-black flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-wider uppercase">
                      <Upload className="w-4 h-4" />
                      <span>CHANGE BANNER</span>
                      <input type="file" accept="image/*" className="sr-only" onChange={handleCoverImageUpload} />
                    </label>

                    <button 
                      type="button"
                      onClick={openSpecsDrawer}
                      className="bg-zinc-950/70 hover:bg-zinc-900 border border-zinc-800 hover:border-[#f97316] text-[#f97316]/90 hover:text-white p-2.5 rounded-xl transition-all cursor-pointer shadow-md shadow-black group"
                      title="REDEFINE LABEL SPECS"
                    >
                      <Settings className="w-5 h-5 transition-transform duration-300 group-hover:rotate-90" />
                    </button>
                  </div>

                  {/* Central Column Profile Avatar & Visual details */}
                  <div className="flex max-w-5xl flex-col items-center gap-4 text-center relative z-10 w-full animate-fade-in mt-1">
                    <label className="relative group shrink-0 cursor-pointer mx-auto" title="Click to upload/change corporate avatar">
                      <div className="absolute -inset-0.5 bg-gradient-to-r from-[#f97316] via-[#fdba74] to-[#ffedd5] rounded-full blur opacity-65 group-hover:opacity-100 transition duration-300 orange-pulse-glow" />
                      <div className="relative w-40 h-40 rounded-full bg-zinc-950 overflow-hidden border border-zinc-900/85 flex items-center justify-center shadow-lg group-hover:border-[#f97316] transition-colors orange-pulse-glow">
                        {userProfile.label_avatar ? (
                          <img 
                            src={userProfile.label_avatar} 
                            alt="Logo" 
                            className="w-full h-full object-cover transition-transform group-hover:scale-105 duration-350" 
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Globe className="w-14 h-14 text-[#f97316] group-hover:scale-110 transition-transform duration-300" />
                        )}
                        {/* Real file upload input triggers on label click */}
                        <input type="file" accept="image/*" className="sr-only" onChange={handleImageUpload} />
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="text-[9.5px] font-mono font-bold text-white uppercase bg-black/80 px-2 py-1 rounded border border-[#f97316]/40">Upload</span>
                        </div>
                      </div>
                    </label>

                    {/* Label Specifications Stack */}
                    <div className="flex flex-col items-center text-center space-y-2.5 w-full">
                      <h1 className="text-2xl sm:text-3xl font-black font-mono uppercase tracking-tight text-white flex items-center justify-center gap-2">
                        <span>{labelDisplayName}</span>
                      </h1>

                      <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs font-mono w-full">
                        <div className="lowercase bg-zinc-950/70 px-3.5 py-1.5 rounded-xl border border-zinc-800/80 font-bold text-zinc-300 font-sans">
                          nexus-core.app/{userProfile.label_url_slug || 'label'}
                        </div>

                        <span className="hidden sm:inline text-zinc-800 font-black">•</span>

                        <div className="text-xs text-zinc-300 font-mono flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[#101319]/90 border border-orange-500/25 rounded-xl shrink-0">
                          <Shield className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                          <span className="text-[#f97316] uppercase tracking-wider font-extrabold">
                            {(userProfile.label_legal_entity_type || 'LLC').replace(/_/g, ' ')} VERIFIED NODE
                          </span>
                        </div>

                        <span className="hidden sm:inline text-zinc-800 font-black">•</span>

                        {/* Active Operator info */}
                        <div className="flex items-center gap-1.5 text-zinc-400 bg-black/80 border border-orange-500/25 px-3 py-1.5 rounded-xl font-mono text-[10px] uppercase shadow-[0_2px_10px_rgba(249,115,22,0.12)]">
                          <span className="text-zinc-500">Operator:</span>
                          <span className="text-white font-black">{userProfile?.name || 'Guest'}</span>
                          <span className="text-[#f97316] font-bold">/ {userProfile?.role || 'Label Exec'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Executive KPI Ribbon (Desktop) */}
                  <div className="w-full max-w-4xl grid grid-cols-4 gap-3 z-10 font-mono">
                    <button
                      type="button"
                      onClick={() => { setActiveTab('ROSTER'); setSubTab('roster'); }}
                      className="bg-black/65 hover:bg-zinc-950 border border-orange-500/25 hover:border-orange-500/60 rounded-xl p-3 text-left transition-all cursor-pointer group"
                    >
                      <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest">Signed Bands</div>
                      <div className="text-xl font-black text-white group-hover:text-[#f97316] transition-colors tabular-nums mt-0.5">
                        {labelRosterData.length}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('CATALOG'); setSubTab('releases'); }}
                      className="bg-black/65 hover:bg-zinc-950 border border-orange-500/25 hover:border-orange-500/60 rounded-xl p-3 text-left transition-all cursor-pointer group"
                    >
                      <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest">Catalog Releases</div>
                      <div className="text-xl font-black text-[#f97316] tabular-nums mt-0.5">
                        {totalCatalogReleaseCount}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('SALES'); setSubTab('warehouse'); }}
                      className="bg-black/65 hover:bg-zinc-950 border border-orange-500/25 hover:border-orange-500/60 rounded-xl p-3 text-left transition-all cursor-pointer group"
                    >
                      <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest">Warehouse Units</div>
                      <div className="text-xl font-black text-amber-300 tabular-nums mt-0.5">
                        {totalWarehouseUnits.toLocaleString()}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('FINANCE'); setSubTab('royalties'); }}
                      className="bg-black/65 hover:bg-zinc-950 border border-emerald-500/25 hover:border-emerald-500/60 rounded-xl p-3 text-left transition-all cursor-pointer group"
                    >
                      <div className="text-[9.5px] text-zinc-500 uppercase tracking-widest">Net Ledger</div>
                      <div className={`text-xl font-black tabular-nums mt-0.5 truncate ${vaultBalance < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {vaultBalance < 0 ? '-' : ''}{formatLabelMoney(Math.abs(vaultBalance))}
                      </div>
                    </button>
                  </div>

                  {/* Dynamic Subscription Tier, Roster Cap & Live Billing/Trial Status (Desktop) */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('SETTINGS');
                      setSubTab('team_subscription');
                    }}
                    className="flex flex-wrap items-center justify-center gap-8 text-[11px] font-mono tracking-widest uppercase z-10 w-full max-w-3xl py-2.5 px-5 rounded-xl bg-black/50 border border-zinc-800/80 hover:border-orange-500/45 transition-colors cursor-pointer"
                    title="Manage Label Subscription & Billing"
                  >
                    <div className="flex flex-col items-center">
                      <span className="text-[#f97316] font-extrabold">{labelSubscription.tierName}</span>
                      <span className="text-zinc-500 text-[9.5px] mt-0.5">SUBSCRIPTION TIER</span>
                    </div>
                    <div className="h-6 w-px bg-zinc-800" />
                    <div className="flex flex-col items-center">
                      <span className="text-zinc-200 font-bold tabular-nums">
                        {labelRosterData.length} / {labelSubscription.rosterLimitLabel}
                      </span>
                      <span className="text-zinc-500 text-[9.5px] mt-0.5">ROSTER CAP</span>
                    </div>
                    <div className="h-6 w-px bg-zinc-800" />
                    <div className="flex flex-col items-center">
                      <span
                        className={`font-extrabold tabular-nums ${
                          labelSubscription.statusTone === 'emerald'
                            ? 'text-emerald-400'
                            : labelSubscription.statusTone === 'rose'
                            ? 'text-rose-400'
                            : labelSubscription.statusTone === 'amber'
                            ? 'text-[#fb923c]'
                            : 'text-zinc-300'
                        }`}
                      >
                        {labelSubscription.statusLabel}
                      </span>
                      <span className="text-zinc-500 text-[9.5px] mt-0.5">{labelSubscription.statusSublabel}</span>
                    </div>
                  </button>

                  {/* Real-time Message Center Card (Desktop) */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsInboxOpen(true);
                      setInboxSubTab('conversations');
                    }}
                    className="w-full max-w-2xl mx-auto py-3 px-5 rounded-2xl border border-orange-500/25 hover:border-orange-500/55 bg-orange-950/20 hover:bg-orange-950/35 flex items-center justify-between text-left font-mono text-xs text-zinc-300 active:scale-98 transition-all relative z-10 select-none group cursor-pointer focus:outline-none"
                  >
                    <div className="flex items-center gap-3.5">
                      <MessageSquare className="w-5 h-5 text-orange-400 group-hover:scale-110 group-hover:rotate-6 transition-transform duration-250 shrink-0" />
                      <div>
                        <span className="block font-bold text-white text-[11px] tracking-wider uppercase">Label Message Center</span>
                        <span className="text-[9.5px] text-[#f97316] block uppercase font-bold mt-0.5">Direct band discussions &amp; booking inquiries ({INBOX_CHANNELS.length} threads)</span>
                      </div>
                    </div>
                    <span className="px-3 py-1.5 rounded-lg text-[10px] uppercase font-black tracking-wider transition-all shadow-md bg-orange-950/80 text-orange-400 border border-orange-500/40 tabular-nums">
                      {INBOX_CHANNELS.length > 0 ? `${INBOX_CHANNELS.length} Open` : 'Inbox'}
                    </span>
                  </button>
                </div>
              </div>

              {/* COLLAPSIBLE & AUTO-DISMISSIBLE 4-STEP LABEL LAUNCH CHECKLIST */}
              {(() => {
                const totalCatalogCount =
                  Object.values(catalogReleases).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0) +
                  Object.values(catalogApparel).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
                const steps = [
                  {
                    id: 'profile',
                    label: 'Complete Label Profile',
                    done: Boolean(userProfile.label_company_name && userProfile.label_headquarters),
                    cta: 'Edit Specs',
                    action: () => openSpecsDrawer(),
                  },
                  {
                    id: 'band',
                    label: 'Onboard First Band',
                    done: labelRosterData.length > 0,
                    cta: 'Onboard Band',
                    action: () => setIsOnboardModalOpen(true),
                  },
                  {
                    id: 'catalog',
                    label: 'Add First Catalog Release',
                    done: totalCatalogCount > 0,
                    cta: 'Open Catalog',
                    action: () => { setActiveTab('CATALOG'); setSubTab('releases'); },
                  },
                  {
                    id: 'payouts',
                    label: 'Connect Stripe Payouts',
                    done: Boolean(userProfile.stripe_account_id || userProfile.label_stripe_connected),
                    cta: 'Connect Stripe',
                    action: () => { setActiveTab('SETTINGS'); setSubTab('team_subscription'); },
                  },
                ];
                const completedCount = steps.filter(s => s.done).length;
                const allComplete = completedCount === steps.length;
                if (allComplete && isChecklistDismissed) return null;
                const effectiveCollapsed = allComplete ? !isChecklistCollapsed : isChecklistCollapsed;

                const dismissChecklist = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  setIsChecklistDismissed(true);
                  try {
                    localStorage.setItem('nexus_label_checklist_dismissed', '1');
                  } catch {}
                };

                return (
                  <div className={`bg-[#090b0e] border rounded-2xl overflow-hidden shadow-lg transition-colors ${allComplete ? 'border-emerald-500/35' : 'border-orange-500/30'}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setIsChecklistCollapsed(!isChecklistCollapsed)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setIsChecklistCollapsed(!isChecklistCollapsed);
                        }
                      }}
                      className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-zinc-900/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CheckSquare className={`w-4 h-4 shrink-0 ${allComplete ? 'text-emerald-400' : 'text-orange-400'}`} />
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black uppercase tracking-widest text-white">
                            {allComplete ? 'Launch Ready' : 'Label Launch Checklist'}
                          </span>
                          <span className={`font-mono text-[10px] font-bold tabular-nums ${allComplete ? 'text-emerald-400' : 'text-orange-400'}`}>
                            {completedCount} / {steps.length} COMPLETE
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {allComplete && (
                          <button
                            type="button"
                            onClick={dismissChecklist}
                            className="px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[9.5px] font-mono font-bold text-zinc-400 hover:text-white uppercase cursor-pointer transition-colors"
                          >
                            Dismiss
                          </button>
                        )}
                        <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform ${effectiveCollapsed ? '' : 'rotate-180'}`} />
                      </div>
                    </div>
                    {!effectiveCollapsed && (
                      <div className="px-5 pb-4 pt-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 border-t border-zinc-900">
                        {steps.map((step, sIdx) => (
                          <div
                            key={step.id}
                            className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 transition-all ${
                              step.done
                                ? 'bg-emerald-950/15 border-emerald-500/30'
                                : 'bg-black border-zinc-800 hover:border-orange-500/40'
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <span className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-mono font-black shrink-0 ${
                                step.done ? 'bg-emerald-500 text-black' : 'bg-zinc-900 text-zinc-400 border border-zinc-700'
                              }`}>
                                {step.done ? <Check className="w-3 h-3" /> : sIdx + 1}
                              </span>
                              <span className={`font-mono text-[10.5px] font-bold uppercase leading-snug ${step.done ? 'text-emerald-300 line-through opacity-80' : 'text-zinc-200'}`}>
                                {step.label}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={step.action}
                              className={`w-full py-1.5 rounded-lg font-mono text-[9.5px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                                step.done
                                  ? 'bg-emerald-950/30 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-950/50'
                                  : 'bg-orange-500 hover:bg-orange-400 text-black'
                              }`}
                            >
                              {step.done ? 'Completed' : step.cta}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Roster & Production Calendar Toggle (Full Command unlocks Production Calendar) */}
              {viewMode === 'full' && (
                <div className="w-full flex justify-center my-4">
                  <div className="bg-zinc-900/50 p-1 rounded-lg border border-zinc-800/80 inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSubTab('roster')}
                      className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${(!subTab || subTab === 'roster') ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}
                    >
                      Artist Roster
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubTab('calendar')}
                      className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-md transition-all ${subTab === 'calendar' ? 'bg-orange-500 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}
                    >
                      Production Calendar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'ROSTER' && (!subTab || subTab === 'roster') && (() => {
            const rosterImprints = Array.from(
              new Set([
                labelDisplayName,
                ...(Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : []),
                ...labelRosterData.map((b) => b.imprint || labelDisplayName),
              ].map((s) => String(s || '').trim()).filter(Boolean))
            );
            const activeImprintSelection =
              viewMode === 'full' &&
              imprintFilter !== 'ALL' &&
              rosterImprints.some((i) => i.toLowerCase() === imprintFilter.toLowerCase())
                ? imprintFilter
                : 'ALL';

            const filteredRosterBands =
              activeImprintSelection === 'ALL'
                ? labelRosterData
                : labelRosterData.filter(
                    (b) => (b.imprint || labelDisplayName).trim().toLowerCase() === activeImprintSelection.toLowerCase()
                  );

            const pendingDemos = demoSubmissions.filter((d) => d.status === 'pending');

            return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                <h2 className="text-base sm:text-lg font-black tracking-widest text-[#FF9900] uppercase">Active Roster Matrix</h2>
                {(labelRosterData.length > 0 || viewMode === 'full') && labelRosterData.length > 0 && (
                  <button 
                    type="button"
                    onClick={() => {
                      setOnboardBandDraft(null);
                      setIsOnboardModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-[#FF9900]/10 text-[#FF9900] border border-[#FF9900]/35 rounded-lg text-[10px] font-mono hover:bg-[#FF9900]/20 transition-all font-bold tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    + ONBOARD BAND
                  </button>
                )}
              </div>

              {/* FULL COMMAND: IMPRINT / DIVISION FILTER STRIP */}
              {viewMode === 'full' && rosterImprints.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setImprintFilter('ALL')}
                    className={`px-3 py-1.5 rounded-lg border text-[9.5px] font-mono font-black uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                      activeImprintSelection === 'ALL'
                        ? 'bg-[#FF9900] text-black border-[#FF9900] shadow-[0_0_12px_rgba(255,153,0,0.25)]'
                        : 'bg-[#090b0e] text-zinc-400 border-zinc-800 hover:border-[#FF9900]/40 hover:text-zinc-200'
                    }`}
                  >
                    ALL IMPRINTS ({labelRosterData.length})
                  </button>
                  {rosterImprints.map((impName) => {
                    const count = labelRosterData.filter(
                      (b) => (b.imprint || labelDisplayName).trim().toLowerCase() === impName.toLowerCase()
                    ).length;
                    const isSelected = activeImprintSelection.toLowerCase() === impName.toLowerCase();
                    return (
                      <button
                        key={impName}
                        type="button"
                        onClick={() => setImprintFilter(impName)}
                        className={`px-3 py-1.5 rounded-lg border text-[9.5px] font-mono font-bold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer transition-all tabular-nums ${
                          isSelected
                            ? 'bg-amber-500/20 text-[#FF9900] border-[#FF9900]'
                            : 'bg-[#090b0e] text-zinc-400 border-zinc-800 hover:border-amber-500/40 hover:text-zinc-200'
                        }`}
                      >
                        {impName} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4">
                {labelRosterData.length === 0 ? (
                  <div className="border border-zinc-800 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center bg-[#05080c] shadow-inner min-h-[200px]">
                    <Users className="w-8 h-8 text-zinc-700 mb-3" />
                    <p className="text-[11px] font-mono text-zinc-400 tracking-wide">NO ARTISTS SIGNED YET</p>
                    <p className="text-[10px] font-mono text-zinc-600 mt-1.5 max-w-sm">
                      Search Nexus Core bands or add an off-platform artist to send a contract offer and activate your roster.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setOnboardBandDraft(null);
                        setIsOnboardModalOpen(true);
                      }}
                      className="mt-4 px-4 py-2 bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[10px] uppercase tracking-wider rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      + ONBOARD FIRST BAND
                    </button>
                  </div>
                ) : filteredRosterBands.length === 0 ? (
                  <div className="border border-zinc-800 border-dashed rounded-xl p-6 text-center bg-[#05080c]">
                    <p className="text-[11px] font-mono text-zinc-400 uppercase">NO BANDS ASSIGNED TO "{activeImprintSelection}"</p>
                    <button
                      type="button"
                      onClick={() => setImprintFilter('ALL')}
                      className="mt-3 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-mono font-bold text-[#FF9900] uppercase cursor-pointer whitespace-nowrap"
                    >
                      SHOW ALL IMPRINTS
                    </button>
                  </div>
                ) : (
                  [...filteredRosterBands]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((band, index) => {
                    const isExpanded = !!expandedBands[band.id];
                    const today = new Date().toISOString().split('T')[0];
                    const bandEvents = productionEvents.filter(e => e.bandId === band.id).sort((a, b) => a.date.localeCompare(b.date));
                    const todayEvent = bandEvents.find(e => e.date === today);
                    const nextMilestoneEvent = bandEvents.find(e => e.date >= today);
                    const nextMilestoneString = nextMilestoneEvent
                      ? `${nextMilestoneEvent.type.replace('_', ' ')} - ${nextMilestoneEvent.title.toUpperCase()} (${nextMilestoneEvent.date})`
                      : 'NO UPCOMING MILESTONES REGISTERED';

                    let effectiveStatus = band.status || 'OFF-CYCLE';
                    if (effectiveStatus !== 'OFF-CYCLE' && effectiveStatus !== 'FREEZE') {
                      if (todayEvent?.type === 'STUDIO') effectiveStatus = 'STUDIO / WRITING';
                      else if (todayEvent?.type === 'LIVE' || todayEvent?.type === 'STREET_DATE') effectiveStatus = 'TOURING';
                    }

                    const bandImprint = band.imprint?.trim();
                    const isSubImprint =
                      Boolean(bandImprint) &&
                      bandImprint!.toLowerCase() !== labelDisplayName.toLowerCase();
                    const formattedCat = formatCatalogNumber(
                      band.active_lp,
                      bandImprint,
                      labelDisplayName,
                      index + 1
                    );
                    const isPendingAcceptance = band.contract_status === 'pending_acceptance';
                    const pipelineStage = Math.max(
                      0,
                      Math.min(RELEASE_PIPELINE_STAGES.length - 1, Number(band.release_pipeline_stage ?? 0))
                    );
                    const hasVaultAssets = Boolean(band.master_files_url || band.artwork_files_url || band.pressing_plant);

                    // Advance Recoupment & 1099 YTD progress math
                    const totalAdvance = Math.max(
                      Number(band.advance_amount || 0),
                      Number(band.unrecouped_balance || 0) + Number(band.recouped_amount || 0)
                    );
                    const unrecouped = Math.max(0, Number(band.unrecouped_balance ?? 0));
                    const recouped = Math.max(0, totalAdvance - unrecouped);
                    const recoupPct = totalAdvance > 0 ? Math.min(100, Math.round((recouped / totalAdvance) * 100)) : 100;

                    const bandYtdPayout = transactions
                      .filter((t) => t.bandId === band.id)
                      .reduce((sum, t) => sum + (t.gross ?? 0) * ((t.splitPct ?? band.revenue_split) / 100), 0);
                    const ytd1099Pct = Math.min(100, Math.round((bandYtdPayout / 2000) * 100));

                    const bandReleasesCount = Array.isArray(catalogReleases[band.id])
                      ? catalogReleases[band.id].length
                      : 0;

                    return (
                      <div key={`${band.id}-${index}`} className="relative bg-[#000000] border border-[#FF9900]/40 hover:border-[#FF9900] shadow-[0_0_14px_rgba(255,153,0,0.06)] transition-all rounded-xl flex flex-col overflow-hidden">
                        {/* Subtle atmospheric artwork tint backdrop */}
                        {band.avatar_url && (
                          <div className="absolute top-0 inset-x-0 h-24 overflow-hidden pointer-events-none z-0">
                            <img
                              src={band.avatar_url}
                              alt=""
                              aria-hidden="true"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover opacity-[0.09] blur-md scale-110"
                            />
                            <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/75 to-black" />
                          </div>
                        )}
                        {/* Card Top Row */}
                        <div className="relative z-10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div
                            className="min-w-0 flex-1 flex items-center gap-3 cursor-pointer select-none group"
                            onClick={() => setExpandedBands(prev => ({ ...prev, [band.id]: !prev[band.id] }))}
                          >
                            {band.avatar_url && (
                              <div className="w-11 h-11 rounded-lg bg-zinc-950 border border-[#FF9900]/35 overflow-hidden shrink-0 shadow-md">
                                <img
                                  src={band.avatar_url}
                                  alt={band.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base sm:text-[17px] font-black uppercase tracking-wider text-[#FF9900] group-hover:text-white transition-colors truncate">
                                  {band.name}
                                </h3>
                                <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-mono font-bold text-zinc-300 tracking-wider uppercase whitespace-nowrap shrink-0 tabular-nums">
                                  {formattedCat}
                                </span>
                                {isSubImprint && (
                                  <span className="px-2 py-0.5 rounded bg-amber-950/40 border border-amber-500/30 text-[9px] font-mono font-bold text-amber-300 tracking-wider uppercase whitespace-nowrap shrink-0">
                                    {bandImprint}
                                  </span>
                                )}
                                {isPendingAcceptance && (
                                  <span className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/40 text-[9px] font-mono font-black text-orange-300 tracking-wider uppercase whitespace-nowrap shrink-0">
                                    PENDING BAND ACCEPTANCE
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-500 group-hover:text-zinc-400 transition-colors mt-0.5 truncate">
                                nexus-core.app/{band.handle}
                                {band.deal_scope && <span className="text-zinc-600"> · {band.deal_scope}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const states = ['STUDIO / WRITING', 'PRE-RELEASE', 'TOURING', 'OFF-CYCLE', 'FREEZE'];
                                setLabelRosterData(prev => prev.map(b => {
                                  if (b.id !== band.id) return b;
                                  const nextIndex = (states.indexOf(b.status || 'OFF-CYCLE') + 1) % states.length;
                                  const updated = { ...b, status: states[nextIndex] };
                                  void updateLabelRosterBandInSupabase(userProfile, effectiveLabelId, updated);
                                  return updated;
                                }));
                              }}
                              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all text-[9.5px] font-bold font-mono tracking-wider border shrink-0 whitespace-nowrap active:scale-95 ${
                                effectiveStatus === 'PRE-RELEASE' || effectiveStatus === 'SHOW'
                                  ? 'bg-[#FF9900]/10 text-[#FF9900] border-[#FF9900]/30 hover:bg-[#FF9900]/20'
                                  : effectiveStatus === 'TOURING'
                                  ? 'bg-[#00FF66]/10 text-[#00FF66] border-[#00FF66]/30 hover:bg-[#00FF66]/20'
                                  : effectiveStatus.includes('STUDIO')
                                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/30 hover:bg-purple-500/20'
                                  : effectiveStatus === 'FREEZE'
                                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
                                  : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:bg-zinc-800'
                              }`}
                            >
                              {effectiveStatus}
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedBands(prev => ({ ...prev, [band.id]: !prev[band.id] }))}
                              className="p-1.5 rounded-lg border border-zinc-800 hover:border-[#FF9900] text-zinc-400 hover:text-white transition-all bg-zinc-950 flex items-center justify-center cursor-pointer active:scale-95 shrink-0"
                              title={isExpanded ? "Collapse card details" : "Expand card details"}
                            >
                              <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-[#FF9900]' : 'text-zinc-500'}`} />
                            </button>
                          </div>
                        </div>

                        <div className="relative z-10 w-full h-px bg-[#1A1A1A]" />

                        {/* Always-visible 3-Stat Strip: Releases · Recoupment · Pending Payout */}
                        <div className="relative z-10 grid grid-cols-3 divide-x divide-zinc-900 bg-zinc-950/65 border-b border-[#1A1A1A] font-mono">
                          <div className="px-3.5 py-2">
                            <div className="text-[8.5px] text-zinc-500 uppercase tracking-widest">Releases</div>
                            <div className="text-xs font-black text-white tabular-nums mt-0.5">
                              {bandReleasesCount} <span className="text-[9.5px] text-zinc-500 font-bold">SKU{bandReleasesCount === 1 ? '' : 's'}</span>
                            </div>
                          </div>
                          <div className="px-3.5 py-2">
                            <div className="flex items-center justify-between gap-1 text-[8.5px] uppercase tracking-widest">
                              <span className="text-zinc-500">Recoupment</span>
                              <span className={`font-black tabular-nums ${totalAdvance === 0 || recoupPct >= 100 ? 'text-emerald-400' : 'text-[#fb923c]'}`}>
                                {totalAdvance > 0 ? `${recoupPct}%` : 'CLEAR'}
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-zinc-900 rounded-full overflow-hidden mt-1.5 border border-zinc-800/80">
                              <div
                                className={`h-full transition-all ${totalAdvance === 0 || recoupPct >= 100 ? 'bg-emerald-500' : 'bg-[#f97316]'}`}
                                style={{ width: `${totalAdvance > 0 ? recoupPct : 100}%` }}
                              />
                            </div>
                          </div>
                          <div className="px-3.5 py-2 text-right">
                            <div className="text-[8.5px] text-zinc-500 uppercase tracking-widest">Pending Payout</div>
                            <div className="text-xs font-black text-emerald-400 tabular-nums mt-0.5 truncate">
                              {formatLabelMoney(band.pending_ledger)}
                            </div>
                          </div>
                        </div>

                        {/* Always-visible metrics across all cards */}
                        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-4 px-4 py-3 text-[10px] font-mono items-center">
                          <div className="min-w-0">
                            <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">NEXT MILESTONE</div>
                            <div className="text-zinc-200 font-bold tracking-wider leading-tight mt-0.5 text-[11px] truncate">{nextMilestoneString}</div>
                          </div>
                          {viewMode === 'full' ? (
                            <div className="space-y-1.5">
                              <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold flex items-center justify-between gap-2">
                                <span className="whitespace-nowrap">
                                  RELEASE PIPELINE · <span className="text-[#FF9900]">{RELEASE_PIPELINE_STAGES[pipelineStage].toUpperCase()}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleAdvancePipelineStage(band);
                                  }}
                                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#FF9900]/15 text-[#FF9900] hover:bg-[#FF9900] hover:text-black transition-colors border border-[#FF9900]/35 text-[8.5px] active:scale-95 leading-none cursor-pointer font-black font-mono uppercase whitespace-nowrap"
                                >
                                  {pipelineStage >= RELEASE_PIPELINE_STAGES.length - 1 ? 'RESET' : 'ADVANCE'}
                                  <ArrowRight className="w-2.5 h-2.5" />
                                </button>
                              </div>
                              <div className="grid grid-cols-5 gap-1">
                                {RELEASE_PIPELINE_STAGES.map((stageLabel, sIdx) => {
                                  const isReached = sIdx <= pipelineStage;
                                  const isCurrent = sIdx === pipelineStage;
                                  return (
                                    <button
                                      key={`${band.id}-stage-${stageLabel}`}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleAdvancePipelineStage(band, sIdx);
                                      }}
                                      title={`Set stage: ${stageLabel}`}
                                      className="flex flex-col gap-1 text-left cursor-pointer group/stage"
                                    >
                                      <div
                                        className={`h-2 w-full rounded-sm transition-all border ${
                                          isCurrent
                                            ? 'bg-[#FF9900] border-[#FF9900] shadow-[0_0_8px_rgba(255,153,0,0.45)]'
                                            : isReached
                                            ? 'bg-amber-500/60 border-amber-500/40'
                                            : 'bg-zinc-900 border-zinc-800 group-hover/stage:border-zinc-600'
                                        }`}
                                      />
                                      <span
                                        className={`text-[7.5px] font-mono uppercase tracking-tight truncate ${
                                          isCurrent
                                            ? 'text-[#FF9900] font-black'
                                            : isReached
                                            ? 'text-zinc-300 font-bold'
                                            : 'text-zinc-600'
                                        }`}
                                      >
                                        {stageLabel}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between sm:justify-end gap-5">
                              <div>
                                <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">SPLITS</div>
                                <div className="text-zinc-200 font-bold mt-0.5 tabular-nums whitespace-nowrap">{band.revenue_split}% PHYS / {band.digital_split ?? 70}% DIG</div>
                              </div>
                              <div className="text-right">
                                <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">PENDING</div>
                                <div className="text-emerald-400 font-black mt-0.5 tabular-nums whitespace-nowrap">{formatLabelMoney(band.pending_ledger)}</div>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* FULL COMMAND: COMPACT QUICK-ACTION CHIPS (DEAL TERMS, ASSET VAULT, CATALOG, THREAD) */}
                        {viewMode === 'full' && (
                          <div className="px-4 py-2.5 border-t border-[#141414] bg-zinc-950/50 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveVaultBand(band);
                                setActiveVaultTab('deal');
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black hover:bg-zinc-900 border border-[#FF9900]/30 hover:border-[#FF9900] text-[9.5px] font-mono font-bold text-[#FF9900] uppercase tracking-wider cursor-pointer whitespace-nowrap tabular-nums transition-colors"
                            >
                              <DollarSign className="w-3 h-3" />
                              Deal Terms ({band.revenue_split}/{band.digital_split ?? 70})
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveVaultBand(band);
                                setActiveVaultTab('vault');
                              }}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[9.5px] font-mono font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap transition-colors ${
                                hasVaultAssets
                                  ? 'bg-emerald-950/25 border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/40'
                                  : 'bg-black hover:bg-zinc-900 border-zinc-800 hover:border-zinc-600 text-zinc-300'
                              }`}
                            >
                              <FolderKanban className="w-3 h-3" />
                              {hasVaultAssets ? 'Asset Vault (Linked)' : 'Asset Vault'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleJumpToBandCatalog(band)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black hover:bg-zinc-900 border border-zinc-800 hover:border-amber-400/50 text-[9.5px] font-mono font-bold text-zinc-300 hover:text-amber-300 uppercase tracking-wider cursor-pointer whitespace-nowrap tabular-nums transition-colors"
                            >
                              <Layers className="w-3 h-3" />
                              Catalog ({(catalogReleases[band.id] || []).length})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenBandMessageThread(band)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black hover:bg-zinc-900 border border-zinc-800 hover:border-orange-500/50 text-[9.5px] font-mono font-bold text-zinc-300 hover:text-orange-300 uppercase tracking-wider cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <MessageSquare className="w-3 h-3" />
                              Message Thread
                            </button>
                          </div>
                        )}

                        {isExpanded && (
                          <>
                            <div className="w-full h-px bg-[#1A1A1A]" />
                            <div className="flex flex-col px-4 py-3.5 text-[10px] font-mono bg-zinc-950/30 space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
                                <div>
                                  <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">UNSETTLED PAYOUT</div>
                                  <div className="text-emerald-400 font-black tracking-wider mt-0.5 text-sm tabular-nums">{formatLabelMoney(band.pending_ledger)}</div>
                                </div>
                                <div>
                                  <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">ROYALTY SPLITS</div>
                                  <div className="text-zinc-200 font-bold mt-0.5 tabular-nums">
                                    {band.revenue_split}% Physical · {band.digital_split ?? 70}% Digital
                                  </div>
                                </div>
                                <div>
                                  <div className="text-zinc-500 uppercase tracking-widest text-[9px] font-bold">DEAL SCOPE / IMPRINT</div>
                                  <div className="text-zinc-200 font-bold mt-0.5 truncate">
                                    {band.deal_scope || 'Roster Deal'} · {bandImprint || labelDisplayName}
                                  </div>
                                </div>
                              </div>

                              {viewMode === 'full' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-zinc-900">
                                  {/* Segmented Advance Recoupment Bar */}
                                  <div className="bg-black border border-zinc-800 rounded-xl p-3 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-wider">
                                      <span className="text-zinc-400 font-bold whitespace-nowrap">ADVANCE RECOUPMENT</span>
                                      <span className="text-[#FF9900] font-black tabular-nums whitespace-nowrap">
                                        {totalAdvance > 0
                                          ? `${formatLabelMoney(recouped)} / ${formatLabelMoney(totalAdvance)}`
                                          : `${formatLabelMoney(0)} ADVANCE`}
                                      </span>
                                    </div>
                                    <div className="h-2 bg-zinc-900 rounded-sm overflow-hidden flex border border-zinc-800">
                                      {Array.from({ length: 10 }).map((_, segIdx) => (
                                        <div
                                          key={`recoup-seg-${band.id}-${segIdx}`}
                                          className={`flex-1 border-r border-black last:border-r-0 ${
                                            totalAdvance === 0
                                              ? 'bg-emerald-500/40'
                                              : segIdx < Math.round(recoupPct / 10)
                                              ? 'bg-[#FF9900]'
                                              : 'bg-transparent'
                                          }`}
                                        />
                                      ))}
                                    </div>
                                    <div className="flex items-center justify-between text-[8.5px] text-zinc-500 tabular-nums">
                                      <span>{totalAdvance > 0 ? `${recoupPct}% Recouped` : 'Fully Recouped'}</span>
                                      <span>Unrecouped: {formatLabelMoney(unrecouped)}</span>
                                    </div>
                                  </div>

                                  {isUsTaxJurisdiction ? (
                                    <div className="bg-black border border-zinc-800 rounded-xl p-3 space-y-1.5">
                                      <div className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-wider">
                                        <span className="text-zinc-400 font-bold whitespace-nowrap">2026 1099-NEC THRESHOLD</span>
                                        <span className={`font-black tabular-nums whitespace-nowrap ${bandYtdPayout >= 2000 ? 'text-rose-400' : 'text-emerald-400'}`}>
                                          {formatCurrency(bandYtdPayout, 'USD')} / {formatCurrency(2000, 'USD')}
                                        </span>
                                      </div>
                                      <div className="h-2 bg-zinc-900 rounded-sm overflow-hidden flex border border-zinc-800">
                                        {Array.from({ length: 10 }).map((_, segIdx) => (
                                          <div
                                            key={`tax-seg-${band.id}-${segIdx}`}
                                            className={`flex-1 border-r border-black last:border-r-0 ${
                                              segIdx < Math.round(ytd1099Pct / 10)
                                                ? bandYtdPayout >= 2000
                                                  ? 'bg-rose-500'
                                                  : ytd1099Pct >= 75
                                                  ? 'bg-amber-400'
                                                  : 'bg-emerald-500'
                                                : 'bg-transparent'
                                            }`}
                                          />
                                        ))}
                                      </div>
                                      <div className="flex items-center justify-between text-[8.5px] text-zinc-500 tabular-nums">
                                        <span>{ytd1099Pct}% of 2026 IRS $2,000 Limit</span>
                                        <span>{(catalogReleases[band.id] || []).length} Releases Logged</span>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="bg-black border border-zinc-800 rounded-xl p-3 space-y-1.5">
                                      <div className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-wider">
                                        <span className="text-zinc-400 font-bold whitespace-nowrap">YTD ROYALTY PAYOUTS</span>
                                        <span className="font-black tabular-nums whitespace-nowrap text-emerald-400">
                                          {formatLabelMoney(bandYtdPayout)}
                                        </span>
                                      </div>
                                      <div className="text-[8.5px] text-zinc-500 leading-relaxed pt-1">
                                        Tax ID / VAT records tracked per local jurisdiction.
                                      </div>
                                      <div className="flex items-center justify-between text-[8.5px] text-zinc-500 tabular-nums">
                                        <span>Currency: {labelCurrency}</span>
                                        <span>{(catalogReleases[band.id] || []).length} Releases Logged</span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-[#1A1A1A] bg-[#000000]">
                              <button 
                                type="button"
                                onClick={() => {
                                  setActivePingBand(band);
                                  setPingMessage('');
                                }}
                                className="px-3 py-3 text-[10px] font-mono font-black tracking-wider text-[#FF9900] hover:text-white hover:bg-zinc-900 transition-colors uppercase border-b sm:border-b-0 border-r border-[#1A1A1A] cursor-pointer whitespace-nowrap"
                              >
                                PING BAND
                              </button>
                              <button 
                                type="button"
                                onClick={() => {
                                  setActiveShipRoadStockBand(band);
                                  setShipRoadStockQty(50);
                                  setShipRoadStockType('vinyl');
                                }}
                                className="px-3 py-3 text-[10px] font-mono font-black tracking-wider text-[#00ffcc] hover:text-white hover:bg-zinc-900 transition-colors uppercase border-b sm:border-b-0 sm:border-r border-[#1A1A1A] cursor-pointer whitespace-nowrap"
                              >
                                SHIP STOCK
                              </button>
                              <button 
                                type="button"
                                onClick={() => {
                                  setActiveReAuditBand(band);
                                  setNewPhysicalSplit(band.revenue_split || 50);
                                  setNewDigitalSplit(band.digital_split !== undefined ? band.digital_split : 70);
                                }}
                                className="px-3 py-3 text-[10px] font-mono font-black tracking-wider text-[#a855f7] hover:text-white hover:bg-zinc-900 transition-colors uppercase border-r border-[#1A1A1A] cursor-pointer whitespace-nowrap"
                              >
                                EDIT SPLITS
                              </button>
                              <button 
                                type="button"
                                onClick={() => {
                                  if (setPortalActiveTab) {
                                    setPortalActiveTab('social');
                                  } else {
                                    setActiveTab('ROSTER');
                                  }
                                  try {
                                    localStorage.setItem('social_feed_search', band.name);
                                    window.dispatchEvent(new CustomEvent('nexus:navigate-social', { detail: { search: band.name } }));
                                  } catch (e) {}
                                }}
                                className="px-3 py-3 text-[10px] font-mono font-black tracking-wider text-[#f472b6] hover:text-white hover:bg-zinc-900 transition-colors uppercase cursor-pointer whitespace-nowrap"
                              >
                                SOCIAL PROFILE
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* FULL COMMAND: COLLAPSIBLE A&R / DEMO SUBMISSIONS QUEUE */}
              {viewMode === 'full' && (
                <div className="bg-[#090b0e] border border-[#FF9900]/30 rounded-2xl overflow-hidden shadow-lg">
                  <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 border-b border-zinc-900/80">
                    <button
                      type="button"
                      onClick={() => setIsDemosCollapsed((prev) => !prev)}
                      className="flex items-center gap-3 text-left cursor-pointer min-w-0 flex-1"
                    >
                      <Headphones className="w-4 h-4 text-[#FF9900] shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black uppercase tracking-widest text-white">
                            A&amp;R / DEMO SUBMISSIONS
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#FF9900]/15 border border-[#FF9900]/35 text-[#FF9900] font-mono text-[9.5px] font-black tabular-nums whitespace-nowrap">
                            {pendingDemos.length} IN QUEUE
                          </span>
                        </div>
                        <p className="text-[9.5px] font-mono text-zinc-500 mt-0.5 truncate">
                          Incoming Nexus Core demo pitches and manually logged A&amp;R links
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsDemosCollapsed(false);
                          setIsLoggingDemo((prev) => !prev);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FF9900]/10 hover:bg-[#FF9900]/20 border border-[#FF9900]/35 text-[#FF9900] font-mono text-[9.5px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
                      >
                        {isLoggingDemo ? 'CLOSE FORM' : '+ LOG DEMO'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsDemosCollapsed((prev) => !prev)}
                        className="p-1.5 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                        aria-label="Toggle A&R submissions"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${isDemosCollapsed ? '' : 'rotate-180'}`} />
                      </button>
                    </div>
                  </div>

                  {!isDemosCollapsed && (
                    <div className="p-4 sm:p-5 space-y-4">
                      {isLoggingDemo && (
                        <form
                          onSubmit={handleLogManualDemo}
                          className="bg-black border border-[#FF9900]/30 rounded-xl p-4 space-y-3 font-mono text-xs"
                        >
                          <div className="text-[10px] font-black uppercase tracking-widest text-[#FF9900]">
                            Log Demo Pitch Link
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              required
                              placeholder="Band Name *"
                              value={demoForm.bandName}
                              onChange={(e) => setDemoForm((p) => ({ ...p, bandName: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                            <input
                              type="text"
                              required
                              placeholder="Demo / Advance Track Title *"
                              value={demoForm.demoTitle}
                              onChange={(e) => setDemoForm((p) => ({ ...p, demoTitle: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                            <input
                              type="url"
                              placeholder="Private Audio / Bandcamp / Drive URL"
                              value={demoForm.demoUrl}
                              onChange={(e) => setDemoForm((p) => ({ ...p, demoUrl: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                            <input
                              type="email"
                              placeholder="Band Contact Email (optional)"
                              value={demoForm.contactEmail}
                              onChange={(e) => setDemoForm((p) => ({ ...p, contactEmail: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                            <input
                              type="text"
                              placeholder="Genre / Subgenre"
                              value={demoForm.genre}
                              onChange={(e) => setDemoForm((p) => ({ ...p, genre: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                            <input
                              type="text"
                              placeholder="A&R Notes (RIYL, pressing inquiry...)"
                              value={demoForm.pitchNotes}
                              onChange={(e) => setDemoForm((p) => ({ ...p, pitchNotes: e.target.value }))}
                              className="bg-[#090b0e] border border-zinc-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#FF9900]"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setIsLoggingDemo(false)}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 text-[10px] uppercase cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-4 py-1.5 rounded-lg bg-[#FF9900] hover:bg-orange-400 text-black font-black text-[10px] uppercase cursor-pointer whitespace-nowrap"
                            >
                              SAVE DEMO PITCH
                            </button>
                          </div>
                        </form>
                      )}

                      {pendingDemos.length === 0 ? (
                        <div className="border border-zinc-800 border-dashed rounded-xl p-5 text-center bg-black/60">
                          <p className="text-[10.5px] font-mono text-zinc-400 uppercase">
                            NO PENDING A&amp;R DEMO SUBMISSIONS
                          </p>
                          <p className="text-[9.5px] font-mono text-zinc-600 mt-1">
                            Demo pitches from Nexus Core bands or manually logged demo links will appear here for roster review.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {pendingDemos.map((demo) => (
                            <div
                              key={demo.id}
                              className="bg-black border border-zinc-800 hover:border-[#FF9900]/45 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-black font-mono text-white uppercase">
                                    {demo.band_name}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[8.5px] font-mono font-bold text-[#FF9900] uppercase whitespace-nowrap">
                                    {demo.source === 'nexus_pitch' ? 'NEXUS PITCH' : 'MANUAL LOG'}
                                  </span>
                                  {demo.genre && (
                                    <span className="text-[9px] font-mono text-zinc-400 uppercase">
                                      · {demo.genre}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono font-bold text-amber-300 truncate">
                                  "{demo.demo_title}"
                                </div>
                                {demo.pitch_notes && (
                                  <p className="text-[10px] font-mono text-zinc-400 line-clamp-2">
                                    {demo.pitch_notes}
                                  </p>
                                )}
                                <div className="flex items-center gap-3 pt-0.5 flex-wrap text-[9.5px] font-mono">
                                  {demo.demo_url && (
                                    <a
                                      href={demo.demo_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 underline underline-offset-2"
                                    >
                                      <ExternalLink className="w-3 h-3" /> Listen / Open Demo Link
                                    </a>
                                  )}
                                  <span className="text-zinc-600 tabular-nums">
                                    {demo.submitted_at ? new Date(demo.submitted_at).toLocaleDateString() : 'Recent'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleConvertDemoToOffer(demo)}
                                  className="px-3 py-1.5 rounded-lg bg-[#FF9900] hover:bg-orange-400 text-black font-mono font-black text-[9.5px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
                                >
                                  Convert to Roster Offer
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleArchiveDemo(demo)}
                                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white font-mono font-bold text-[9.5px] uppercase tracking-wider cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                                >
                                  <Archive className="w-3 h-3" /> Archive
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            );
          })()}
             {activeTab === 'CATALOG' && (!subTab || subTab === 'releases') && (
            <ReleasesCatalogTab
              labelId={effectiveLabelId}
              labelName={labelDisplayName}
              viewMode={viewMode}
              forcedBandId={selectedCatalogBandId || undefined}
              labelRosterData={labelRosterData}
              setLabelRosterData={setLabelRosterData}
              catalogReleases={catalogReleases}
              setCatalogReleases={setCatalogReleases}
              catalogApparel={catalogApparel}
              setCatalogApparel={setCatalogApparel}
              vanApparelStocks={vanApparelStocks}
              setVanApparelStocks={setVanApparelStocks}
              handleDispatchToVanIndexedDB={handleDispatchToVanIndexedDB}
              showLocalToast={showLocalToast}
              editingReleaseId={editingReleaseId}
              setEditingReleaseId={setEditingReleaseId}
              editingApparelId={editingApparelId}
              setEditingApparelId={setEditingApparelId}
              highlightItemId={highlightItemId}
              setHighlightItemId={setHighlightItemId}
              storefrontSyncRecord={storefrontSyncRecord}
              setStorefrontSyncRecord={setStorefrontSyncRecord}
              transactions={transactions}
              userProfile={userProfile}
              subImprints={Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : []}
              onOpenSyncDiscography={(targetBandId) =>
                setSyncDiscographyModalState({
                  isOpen: true,
                  bandId: targetBandId || selectedCatalogBandId || labelRosterData[0]?.id || null,
                  postOnboardContext: null,
                })
              }
            />
          )}


          {activeTab === 'ROSTER' && subTab === 'calendar' && viewMode === 'full' && (
            <div className="space-y-6 w-full">
              {/* COMPRESSED INCOMING ALERT DRAWER ACTION PIPELINE */}
              <div className="relative z-20">
                <button 
                  onClick={() => setIsAlertDrawerOpen(!isAlertDrawerOpen)}
                  className="w-full bg-[#000000] border border-[#1A1A1A] rounded-xl p-3 flex items-center justify-between transition-all hover:border-[#FF9900]/50"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#FF9900]/10 flex items-center justify-center border border-[#FF9900]/30">
                      <Bell className="w-4 h-4 text-[#FF9900]" />
                    </div>
                    <div className="flex flex-col items-start">
                      <span className="text-[11px] font-mono font-black text-[#FF9900] uppercase tracking-widest">PENDING INCOMING ROSTER ALERTS</span>
                      <span className="text-[9px] font-mono text-zinc-500">{pendingSyncEvents.length} AWAITING ACTION</span>
                    </div>
                  </div>
                  <ChevronDown className={`w-5 h-5 text-zinc-500 transition-transform ${isAlertDrawerOpen ? 'rotate-180' : ''}`} />
                </button>

                {isAlertDrawerOpen && (
                  <div className="absolute top-full left-0 w-full mt-2 bg-[#000000] border border-[#1A1A1A] rounded-xl shadow-2xl overflow-hidden z-30 flex flex-col">
                    {pendingSyncEvents.length === 0 ? (
                      <div className="p-6 text-center text-[10px] font-mono text-zinc-500 uppercase">
                        ZERO PENDING ROSTER ALERTS — BAND TOUR DATES WILL APPEAR HERE WHEN SUBMITTED
                      </div>
                    ) : (
                      <div className="flex flex-col divide-y divide-[#1A1A1A] max-h-[300px] overflow-y-auto">
                        {pendingSyncEvents.map((event, idx) => (
                          <div key={`${event.id}-${idx}`} className="p-4 hover:bg-[#1A1A1A]/30 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex flex-col font-mono">
                              <div className="text-[11px] font-black text-white uppercase">{event.bandName} • {event.date} • {event.title}</div>
                              <div className="text-[9px] text-zinc-500 uppercase mt-1">"{event.details}"</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                onClick={() => {
                                  const newProdEvent = {
                                    id: `e-sync-${Date.now()}-${event.id}`,
                                    title: event.title,
                                    bandId: event.bandId,
                                    bandName: event.bandName,
                                    date: event.date,
                                    type: event.type,
                                    color: event.color,
                                    textColor: event.textColor,
                                    borderColor: event.borderColor,
                                    bgColor: event.bgColor,
                                    details: event.details
                                  };
                                  setProductionEvents(prev => [...prev, newProdEvent]);
                                  setPendingSyncEvents(prev => prev.filter(p => p.id !== event.id));
                                  showLocalToast(`SYNCHRONIZED "${event.title}"`);
                                }}
                                className="px-3 py-1.5 bg-[#000000] text-[#00ffcc] hover:bg-[#00ffcc]/10 border border-[#1A1A1A] hover:border-[#00ffcc]/50 rounded-lg text-[9px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95"
                              >
                                SYNC EVENT
                              </button>
                              <button
                                onClick={() => {
                                  setPendingSyncEvents(prev => prev.filter(p => p.id !== event.id));
                                  showLocalToast(`DISMISSED "${event.title}"`);
                                }}
                                className="px-3 py-1.5 bg-[#000000] text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 border border-[#1A1A1A] hover:border-rose-500/50 rounded-lg text-[9px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95"
                              >
                                DISMISS
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ARTIST CALENDAR FILTER STRIP */}
              <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide">
                <button
                  onClick={() => setCalendarFilter('ALL')}
                  className={`px-4 py-1.5 rounded-full text-[10px] font-mono font-bold uppercase whitespace-nowrap transition-all border ${calendarFilter === 'ALL' ? 'bg-[#FF9900] text-black border-[#FF9900]' : 'bg-[#000000] text-zinc-500 border-[#1A1A1A] hover:border-zinc-700'}`}
                >
                  SHOW ALL ROSTER
                </button>
                {labelRosterData.map((band, idx) => (
                  <button
                    key={`${band.id}-${idx}`}
                    onClick={() => setCalendarFilter(band.id)}
                    className={`px-4 py-1.5 rounded-full text-[10px] font-mono font-bold uppercase whitespace-nowrap transition-all border ${calendarFilter === band.id ? 'bg-[#FF9900] text-black border-[#FF9900]' : 'bg-[#000000] text-zinc-500 border-[#1A1A1A] hover:border-zinc-700'}`}
                  >
                    {band.name}
                  </button>
                ))}
              </div>

              {/* Calendar Module Header with dynamic Month/Year switcher */}
              <div className="flex flex-col items-center justify-center pb-6 pt-4 gap-4">
                <h2 className="text-2xl sm:text-3xl font-black tracking-widest text-[#FF9900] uppercase font-mono text-center shadow-[#FF9900]/20 drop-shadow-md">PRODUCTION CALENDAR</h2>
                
                <div className="flex flex-col items-center gap-4 w-full">
                  <div className="flex items-center bg-[#000000] border border-[#1A1A1A] rounded-xl px-4 py-2 gap-6 shrink-0 shadow-lg">
                    <button
                      onClick={() => {
                        if (currentMonth === 0) {
                          setCurrentMonth(11);
                          setCurrentYear(prev => prev - 1);
                        } else {
                          setCurrentMonth(prev => prev - 1);
                        }
                      }}
                      className="text-zinc-500 hover:text-[#FF9900] font-bold font-mono transition-colors px-2 text-[14px] active:scale-90 cursor-pointer"
                      title="Previous Month"
                    >
                      ◀
                    </button>
                    <span className="text-[14px] font-mono font-black text-white uppercase tracking-widest min-w-[180px] text-center">
                      {['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'][currentMonth]} {currentYear}
                    </span>
                    <button
                      onClick={() => {
                        if (currentMonth === 11) {
                          setCurrentMonth(0);
                          setCurrentYear(prev => prev + 1);
                        } else {
                          setCurrentMonth(prev => prev + 1);
                        }
                      }}
                      className="text-zinc-500 hover:text-[#FF9900] font-bold font-mono transition-colors px-2 text-[14px] active:scale-90 cursor-pointer"
                      title="Next Month"
                    >
                      ▶
                    </button>
                  </div>
                  
                  {/* Visual Legend */}
                  <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 text-[10px] font-mono tracking-wider font-bold text-zinc-400">
                    <div className="flex items-center gap-2"><div className="w-3 h-3 bg-[#FF9900] rounded-sm shadow-[0_0_8px_rgba(255,153,0,0.5)]" /><span>STREET DATES</span></div>
                    <div className="flex items-center gap-2"><div className="w-3 h-3 bg-emerald-500 rounded-sm shadow-[0_0_8px_rgba(16,185,129,0.5)]" /><span>LIVE/TOURING</span></div>
                    <div className="flex items-center gap-2"><div className="w-3 h-3 bg-purple-500 rounded-sm shadow-[0_0_8px_rgba(168,85,247,0.5)]" /><span>STUDIO BLOCK</span></div>
                    <div className="flex items-center gap-2"><div className="w-3 h-3 bg-blue-500 rounded-sm shadow-[0_0_8px_rgba(59,130,246,0.5)]" /><span>PRODUCTION</span></div>
                    <div className="flex items-center gap-2"><div className="w-3 h-3 bg-sky-500 rounded-sm shadow-[0_0_8px_rgba(14,165,233,0.5)]" /><span>GENERAL LABEL</span></div>
                  </div>
                </div>
              </div>

              {/* Dynamic Grid Layout - Full Width Responsive Style with 2px Orange Border and Outer Ambient Glow */}
              <div className="bg-[#000000] border-2 border-[#FF9900] rounded-xl overflow-hidden flex flex-col w-full shadow-[0_0_25px_rgba(255,153,0,0.18)]">
                {/* Calendar Header */}
                <div className="grid grid-cols-7 border-b border-[#1A1A1A] bg-zinc-950">
                  {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((day, idx) => (
                     <div key={`${day}-${idx}`} className="py-2 text-center text-[9px] sm:text-[10px] font-mono font-black text-zinc-500 tracking-widest border-r border-[#1A1A1A] last:border-0 uppercase">
                       {day}
                     </div>
                  ))}
                </div>
                
                {/* Dynamic Cell Generator */}
                <div className="grid grid-cols-7 auto-rows-[65px] sm:auto-rows-[90px] md:auto-rows-[110px] bg-zinc-900 gap-px border-b border-[#1A1A1A] last:border-0">
                  {(() => {
                    const firstDayIndex = new Date(currentYear, currentMonth, 1).getDay();
                    const totalDays = new Date(currentYear, currentMonth + 1, 0).getDate();
                    const prevMonthTotalDays = new Date(currentYear, currentMonth, 0).getDate();

                    const cells: { day: number; dateStr: string; isCurrentMonth: boolean }[] = [];

                    // Previous month pad
                    for (let i = 0; i < firstDayIndex; i++) {
                      const dVal = prevMonthTotalDays - firstDayIndex + 1 + i;
                      const pm = currentMonth === 0 ? 11 : currentMonth - 1;
                      const py = currentMonth === 0 ? currentYear - 1 : currentYear;
                      cells.push({
                        day: dVal,
                        dateStr: `${py}-${String(pm + 1).padStart(2, '0')}-${String(dVal).padStart(2, '0')}`,
                        isCurrentMonth: false
                      });
                    }

                    // Current month days
                    for (let dVal = 1; dVal <= totalDays; dVal++) {
                      cells.push({
                        day: dVal,
                        dateStr: `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dVal).padStart(2, '0')}`,
                        isCurrentMonth: true
                      });
                    }

                    // Next month pad
                    const totalCells = cells.length;
                    const remainingCells = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
                    for (let i = 1; i <= remainingCells; i++) {
                      const nm = currentMonth === 11 ? 0 : currentMonth + 1;
                      const ny = currentMonth === 11 ? currentYear + 1 : currentYear;
                      cells.push({
                        day: i,
                        dateStr: `${ny}-${String(nm + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`,
                        isCurrentMonth: false
                      });
                    }

                    return cells.map((cell, idx) => {
                      // Filter match events for this day
                      const dayEvents = productionEvents.filter(e => e.date === cell.dateStr && (calendarFilter === 'ALL' || e.bandId === calendarFilter));

                      return (
                        <div key={`label-cal-cell-${idx}`} className={`bg-[#000000] p-1 sm:p-1.5 flex flex-col justify-between hover:bg-zinc-950/40 transition-colors ${cell.isCurrentMonth ? '' : 'opacity-25'}`}>
                          <div className="text-right text-[9px] sm:text-[10px] font-mono font-bold text-zinc-550 leading-none">{cell.day}</div>
                          
                          {/* Event Markers Container */}
                          <div className="flex flex-col gap-1 overflow-y-auto max-h-[46px] sm:max-h-[64px] md:max-h-[82px] hide-scrollbar select-none">
                            {dayEvents.map((event, idx) => (
                              <div key={`${event.id}-${idx}`} className="w-full">
                                {/* Desktop indicator: Text labels */}
                                <div 
                                  className={`hidden sm:block text-[7.5px] md:text-[8px] font-extrabold font-mono tracking-wider px-1.5 py-0.5 rounded truncate border leading-tight ${event.immediateAction ? 'animate-pulse border-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]' : ''}`}
                                  style={{ 
                                    backgroundColor: event.bgColor, 
                                    color: event.immediateAction ? '#ef4444' : event.textColor, 
                                    borderColor: event.immediateAction ? undefined : event.borderColor 
                                  }}
                                  title={`${event.bandName}: ${event.title}`}
                                >
                                  {event.title}
                                </div>
                                {/* Mobile indicator: solid color thin dash to prevent vertical overflow */}
                                <div 
                                  className="block sm:hidden h-1 w-full rounded-sm"
                                  style={{ 
                                    backgroundColor: event.color === 'bg-[#FF9900]' ? '#FF9900' : event.color === 'bg-emerald-500' ? '#10b981' : event.color === 'bg-purple-500' ? '#a855f7' : event.color === 'bg-blue-500' ? '#3b82f6' : '#0ea5e9' 
                                  }}
                                  title={`${event.bandName}: ${event.title}`}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {/* FULL WIDTH GLOWING BUTTON: ADD NEW EVENT */}
              <button
                onClick={handleOpenAddEventModal}
                className="group relative w-full py-3.5 bg-gradient-to-r from-[#FF9900] via-amber-400 to-[#FF9900] hover:brightness-110 active:scale-[0.99] text-black font-mono font-black text-xs sm:text-sm tracking-widest rounded-xl transition-all duration-300 uppercase shadow-[0_4px_25px_rgba(255,153,0,0.35)] cursor-pointer flex items-center justify-center gap-2 select-none border border-amber-300/30 overflow-hidden"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent -translate-x-full group-hover:translate-x-[200%] transition-transform duration-1000 ease-in-out" />
                <span className="relative z-10">⚡ ADD NEW EVENT TO CALENDAR</span>
              </button>

              {/* SECONDARY VIEW: ACCORDION CARD STYLE SYSTEM FOR COMPILING MASTER EVENTS DETAILS */}
              <div className="w-full space-y-4 pt-2">
                <div className="border-b border-[#1A1A1A] pb-2 flex items-center justify-between">
                  <h3 className="text-[10px] font-mono font-black text-zinc-400 uppercase tracking-widest">
                    DETAILED OPERATIONS LOG • {['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][currentMonth]} {currentYear}
                  </h3>
                  <span className="text-[8px] font-mono bg-[#000000] px-2 py-0.5 rounded border border-[#1A1A1A] text-zinc-550 uppercase">
                    Indexed: {productionEvents.filter(e => {
                      const p = e.date.split('-');
                      return parseInt(p[0]) === currentYear && parseInt(p[1]) - 1 === currentMonth && (calendarFilter === 'ALL' || e.bandId === calendarFilter);
                    }).length} Items
                  </span>
                </div>

                {(() => {
                  const filteredList = productionEvents.filter(e => {
                    const p = e.date.split('-');
                    return parseInt(p[0]) === currentYear && parseInt(p[1]) - 1 === currentMonth && (calendarFilter === 'ALL' || e.bandId === calendarFilter);
                  }).sort((a,b) => a.date.localeCompare(b.date));

                  if (filteredList.length === 0) {
                    return (
                      <div className="border border-zinc-900 border-dashed rounded-xl p-6 text-center bg-[#000000]/30">
                        <p className="text-[10px] font-mono text-zinc-650 tracking-wider uppercase">NO MILESTONES REGISTERED FOR THIS TIMATIONAL FRAME</p>
                        <p className="text-[8px] font-mono text-zinc-700 mt-1 uppercase">Switch months using the navigation controls above to review schedule parameters.</p>
                      </div>
                    );
                  }

                  // Determine active expanded ID (default to first/top card if none selected, or selected is not in filteredList)
                  const activeOpenId = openEventId !== null && (filteredList || []).some(e => e.id === openEventId)
                    ? openEventId
                    : (filteredList.length > 0 ? filteredList[0].id : null);

                  return (
                    <div className="flex flex-col gap-3">
                      {filteredList.map((event, idx) => {
                        const dayPart = parseInt(event.date.split('-')[2]);
                        const isBandActive = labelRosterData.find(b => b.id === event.bandId);
                        const isExpanded = activeOpenId === event.id;
                        
                        return (
                          <div 
                            key={`${event.id}-${idx}`}
                            onClick={() => {
                              setOpenEventId(event.id);
                            }}
                            className={`bg-[#000000]/90 border transition-all duration-300 rounded-xl p-4 flex gap-4 relative overflow-hidden group select-none cursor-pointer ${
                              isExpanded 
                                ? event.immediateAction 
                                  ? 'border-red-500 bg-red-950/20 shadow-[0_2px_15px_rgba(239,68,68,0.2)] scale-[1.005] animate-pulse'
                                  : 'border-[#FF9900]/80 bg-zinc-950/20 shadow-[0_2px_15px_rgba(255,153,0,0.06)] scale-[1.005]' 
                                : event.immediateAction
                                  ? 'border-red-600/60 hover:border-red-500 hover:bg-red-950/20 shadow-[0_0_10px_rgba(239,68,68,0.1)]'
                                  : 'border-zinc-900 hover:border-zinc-800 hover:bg-zinc-950/40'
                            }`}
                          >
                            {/* Colorful Left Accent Side strip */}
                            <div 
                              className="absolute top-0 left-0 bottom-0 w-1 transition-all" 
                              style={{ 
                                backgroundColor: event.immediateAction ? '#ef4444' : event.color === 'bg-[#FF9900]' ? '#FF9900' : event.color === 'bg-emerald-500' ? '#10b981' : event.color === 'bg-purple-500' ? '#a855f7' : event.color === 'bg-blue-500' ? '#3b82f6' : '#0ea5e9'
                              }}
                            />

                            {/* Chrono Hub Unit Display */}
                            <div className="flex flex-col items-center justify-center bg-zinc-950 border border-zinc-900 rounded-xl w-14 h-14 shrink-0 text-center shadow-inner">
                              <span className="text-[8px] font-mono text-zinc-550 font-extrabold uppercase leading-none tracking-widest">
                                {['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][currentMonth]}
                              </span>
                              <span className="text-xl font-mono font-black text-zinc-100 leading-none mt-1.5">
                                {dayPart}
                              </span>
                            </div>

                            {/* Detailed Text Block layout */}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[10px] font-mono font-black uppercase text-[#FF9900] tracking-widest truncate">
                                    {event.bandName}
                                  </span>
                                  <span 
                                    className="text-[7px] font-mono font-black px-1.5 py-0.5 rounded tracking-widest uppercase leading-none border"
                                    style={{ 
                                      backgroundColor: event.bgColor, 
                                      color: event.textColor, 
                                      borderColor: event.borderColor 
                                    }}
                                  >
                                    {event.type}
                                  </span>
                                </div>

                                {/* EDIT PENCIL BUTTON */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartEditEvent(event);
                                  }}
                                  className="p-1 px-2.5 rounded bg-zinc-900 hover:bg-[#FF9900] hover:text-black text-zinc-400 text-[8px] font-mono font-black tracking-widest uppercase transition-all flex items-center gap-1 active:scale-95 cursor-pointer border border-zinc-850 hover:border-amber-400"
                                  title="Edit Event Parameters"
                                >
                                  <Edit className="w-2.5 h-2.5" />
                                  <span>EDIT</span>
                                </button>
                              </div>
                              
                              <h4 className={`text-xs font-black uppercase tracking-widest leading-tight transition-colors ${isExpanded ? 'text-[#FF9900]' : 'text-zinc-200 group-hover:text-amber-500'}`}>
                                {event.title}
                              </h4>
                              
                              {/* Expanded / Collapsed view transitions */}
                              {isExpanded ? (
                                <div className="space-y-2.5 pt-2 border-t border-zinc-900/60 mt-2">
                                  <p className="text-[9.5px] font-mono text-zinc-400 uppercase tracking-wider leading-relaxed">
                                    {event.details || 'No detailed log parameters verified.'}
                                  </p>

                                  {event.immediateAction && (
                                    <div className="pt-1 pb-2">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const highlightId = event.itemIdToHighlight || event.id;
                                          if (event.title.includes('Apparel') || event.title.includes('Merch')) {
                                            setActiveTab('SALES');
                                            setSubTab('warehouse');
                                            setWarehouseBandFilter('ALL_ROSTER');
                                            setHighlightItemId(highlightId);
                                          } else {
                                            setActiveTab('CATALOG');
                                            setSubTab('releases');
                                            setHighlightItemId(highlightId);
                                          }
                                        }}
                                        className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white font-mono font-black text-[9px] uppercase tracking-widest rounded transition-colors w-auto inline-flex items-center gap-2 shadow-[0_0_10px_rgba(239,68,68,0.4)]"
                                      >
                                        <Truck className="w-3 h-3" />
                                        RESOLVE DISPATCH ACTION
                                      </button>
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center gap-4 text-[8px] font-mono tracking-widest text-zinc-600 font-bold uppercase">
                                    <div className="flex items-center gap-1">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      <span>REALTIME INDEXEDDB LIVE SYNC APPROVED</span>
                                    </div>
                                    <span>REF_ID: {event.id}</span>
                                    <span>TARGET TYPE: {event.type}</span>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-[8px] font-mono text-zinc-600 uppercase tracking-widest mt-1 group-hover:text-zinc-400 transition-all">
                                  + Tap element to inspect operational blueprints
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* MODAL WINDOW: PORTABLE INLINE OVERLAY */}
              {isAddEventModalOpen && (
                <div 
                  className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
                  onClick={() => {
                    setIsAddEventModalOpen(false);
                    setEditingEvent(null);
                  }}
                >
                  <div 
                    className="w-full max-w-lg bg-[#000000] border-2 border-[#FF9900] rounded-xl overflow-hidden shadow-[0_0_30px_rgba(255,153,0,0.3)] animate-in fade-in zoom-in-95 duration-200 relative"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="absolute inset-x-0 top-0 h-1 bg-[#FF9900]" />
                    
                    {/* Modal Header */}
                    <div className="flex items-center justify-between px-4 py-3.5 border-b border-zinc-900 bg-zinc-950/80">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FF9900] animate-pulse" />
                        <h3 className="font-mono font-black text-xs tracking-widest uppercase text-white">
                          {editingEvent ? 'EDIT CALENDAR EVENT' : 'ADD NEW CALENDAR EVENT'}
                        </h3>
                      </div>
                      <button 
                        type="button"
                        onClick={() => {
                          setIsAddEventModalOpen(false);
                          setEditingEvent(null);
                        }}
                        className="p-1 text-zinc-400 hover:text-[#FF9900] rounded hover:bg-zinc-900 transition-all cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Form Body */}
                    <form onSubmit={handleSaveEvent} className="p-5 space-y-4">
                      
                      {/* Title */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 block font-bold">Event Title / Milestone Description</label>
                        <input
                          type="text"
                          className="w-full bg-[#0c0e12] border border-zinc-850 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#FF9900] font-mono text-xs uppercase"
                          value={formTitle}
                          onChange={(e) => setFormTitle(e.target.value)}
                          placeholder="e.g. EU TOUR - HEAVYWEIGHT SHOWCASE"
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Date */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 block font-bold">Execution Date</label>
                          <input
                            type="date"
                            className="w-full bg-[#0c0e12] border border-zinc-850 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#FF9900] font-mono text-xs text-white"
                            value={formDate}
                            onChange={(e) => setFormDate(e.target.value)}
                            required
                          />
                        </div>

                        {/* Band Picker or Label Task */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 block font-bold">Band Scope Allocation</label>
                          <select
                            className="w-full bg-[#0c0e12] border border-zinc-850 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#FF9900] font-mono text-xs uppercase"
                            value={formBandId}
                            onChange={(e) => setFormBandId(e.target.value)}
                          >
                            <option value="general">GENERAL LABEL TASK</option>
                            {labelRosterData.map((band, idx) => (
                              <option key={`${band.id}-${idx}`} value={band.id}>{band.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Category select with visual representation / descriptions */}
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-mono tracking-widest text-[#FF9900] block font-black">Entry Category Tagging</label>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          {[
                            { type: 'LIVE', label: 'LIVE SHOW', border: 'border-emerald-500/25 text-emerald-400 bg-emerald-500/5', activeBorder: 'border-emerald-500 text-emerald-400 bg-emerald-500/10' },
                            { type: 'STREET_DATE', label: 'STREET DATE', border: 'border-amber-500/25 text-amber-400 bg-[#FF9900]/5', activeBorder: 'border-[#FF9900] text-[#FF9900] bg-[#FF9900]/10' },
                            { type: 'STUDIO', label: 'STUDIO BLOCK', border: 'border-purple-500/25 text-purple-400 bg-purple-500/5', activeBorder: 'border-purple-500 text-purple-400 bg-purple-500/10' },
                            { type: 'PRODUCTION', label: 'PRODUCTION', border: 'border-blue-500/25 text-blue-400 bg-blue-500/5', activeBorder: 'border-blue-500 text-blue-400 bg-blue-500/10' },
                            { type: 'GENERAL', label: 'GENERAL LP', border: 'border-sky-500/25 text-sky-400 bg-sky-500/5', activeBorder: 'border-sky-500 text-sky-400 bg-sky-500/10' }
                          ].map((cat, idx) => (
                            <button
                              key={`${cat.type}-${idx}`}
                              type="button"
                              onClick={() => setFormType(cat.type)}
                              className={`p-2 rounded-lg border text-center font-mono text-[9px] font-black uppercase transition-all flex items-center justify-center cursor-pointer select-none ${
                                formType === cat.type ? cat.activeBorder : cat.border
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Immediate Action Flag */}
                      <div className="flex items-center gap-3 mt-4">
                        <input
                          type="checkbox"
                          id="immediateActionFlag"
                          checked={formImmediateAction}
                          onChange={(e) => setFormImmediateAction(e.target.checked)}
                          className="w-4 h-4 bg-[#0c0e12] border-zinc-850 rounded text-[#FF9900] focus:ring-[#FF9900]"
                        />
                        <label htmlFor="immediateActionFlag" className="text-[10px] uppercase font-mono tracking-widest text-red-500 block font-black">
                          FLAG FOR IMMEDIATE LOGISTICS ACTION (RED FLASHING ALERT)
                        </label>
                      </div>

                      {/* Details */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase font-mono tracking-widest text-zinc-400 block font-bold">Operational Logistics / Details</label>
                        <textarea
                          rows={3}
                          className="w-full bg-[#0c0e12] border border-zinc-850 text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#FF9900] font-mono text-xs uppercase"
                          value={formDetails}
                          onChange={(e) => setFormDetails(e.target.value)}
                          placeholder="e.g. logistics details, flight schedules, security protocols"
                        />
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-900">
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddEventModalOpen(false);
                            setEditingEvent(null);
                          }}
                          className="px-4 py-2 bg-zinc-950 border border-zinc-850 text-zinc-400 hover:text-white rounded-lg transition-all text-xs font-mono font-bold uppercase select-none cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-5 py-2 bg-[#FF9900] text-black hover:bg-amber-400 hover:shadow-[0_0_12px_rgba(255,153,0,0.5)] rounded-lg transition-all text-xs font-mono font-black uppercase select-none cursor-pointer"
                        >
                          {editingEvent ? 'SAVE CHANGES' : 'COMMIT EVENT'}
                        </button>
                      </div>

                    </form>
                  </div>
                </div>
              )}

            </div>
          )}

          {activeTab === 'FINANCE' && (!subTab || subTab === 'royalties') && (() => {
            const totalRecoupableAdvances = labelRosterData.reduce(
              (sum, b) => sum + Math.max(0, Number(b.unrecouped_balance || 0)),
              0
            );
            const totalPendingPayouts = labelRosterData.reduce(
              (sum, b) => sum + Math.max(0, Number(b.pending_ledger || 0)),
              0
            );
            const selectedExpenseBand =
              newTxnBandId && newTxnBandId !== 'general'
                ? labelRosterData.find(b => b.id === newTxnBandId)
                : undefined;

            return (
             <div className="space-y-5">
              {/* Toast banner inside viewport context */}
              {localToast && (
                <div className="bg-[#f97316]/10 border border-[#f97316]/40 text-[#fb923c] font-mono p-3 rounded-lg text-[10px] tracking-wider uppercase flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Radio className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                    <span className="truncate">{localToast}</span>
                  </div>
                  <button type="button" onClick={() => setLocalToast(null)} className="text-[#f97316] hover:text-white text-xs font-bold font-mono shrink-0 cursor-pointer">⨉</button>
                </div>
              )}

              {/* COMPACT SINGLE-ROW 3-COLUMN KPI STRIP */}
              <div className="w-full grid grid-cols-3 gap-2 sm:gap-4">
                <div className="bg-[#050505] border border-[#f97316]/60 rounded-xl px-2.5 py-2.5 sm:p-3.5 flex flex-col justify-center text-center">
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold tracking-widest text-zinc-400 uppercase truncate">
                    NET LEDGER
                  </span>
                  <span className={`text-sm sm:text-lg font-mono font-black tabular-nums mt-0.5 truncate ${vaultBalance < 0 ? 'text-rose-400' : 'text-[#10b981]'}`}>
                    {vaultBalance < 0 ? '-' : ''}{formatLabelMoney(Math.abs(vaultBalance))}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#f97316]/60 rounded-xl px-2.5 py-2.5 sm:p-3.5 flex flex-col justify-center text-center">
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold tracking-widest text-zinc-400 uppercase truncate">
                    RECOUPABLE ADVANCES
                  </span>
                  <span className="text-sm sm:text-lg font-mono font-black text-[#fb923c] tabular-nums mt-0.5 truncate">
                    {formatLabelMoney(totalRecoupableAdvances)}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#f97316]/60 rounded-xl px-2.5 py-2.5 sm:p-3.5 flex flex-col justify-center text-center">
                  <span className="text-[8px] sm:text-[9px] font-mono font-bold tracking-widest text-zinc-400 uppercase truncate">
                    PENDING PAYOUTS
                  </span>
                  <span className="text-sm sm:text-lg font-mono font-black text-[#10b981] tabular-nums mt-0.5 truncate">
                    {formatLabelMoney(totalPendingPayouts)}
                  </span>
                </div>
              </div>

              {/* MODULE 2: FINANCIAL LEDGER & SPLIT SETTLEMENTS HEADER */}
              <div className="flex items-center justify-between border-b border-[#1A1A1A] pb-3.5 gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-black tracking-widest text-[#f97316] uppercase font-mono">
                    Financial Ledger &amp; Split Settlements
                  </h2>
                  <p className="text-[10px] font-mono text-zinc-500 tracking-wider uppercase mt-0.5 truncate">
                    {isUsTaxJurisdiction
                      ? 'Split calculations • Realtime Payout Audits • 2026 1099-NEC Compliance'
                      : 'Split calculations • Realtime Payout Audits • Tax ID & VAT Compliance'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    refreshLabelFinancialLedger();
                    showLocalToast("LEDGER SYNCHRONIZED FROM SERVER");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-zinc-800 hover:border-[#f97316] rounded-lg bg-[#050505] hover:bg-zinc-900 text-zinc-300 hover:text-white transition-colors text-[10px] font-mono font-bold uppercase tracking-widest whitespace-nowrap shrink-0 cursor-pointer"
                  title="Refresh financial ledger"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#f97316]" />
                  <span>REFRESH</span>
                </button>
              </div>

              {/* MASTER VAULT BALANCE & MANUAL LEDGER ENTRY INTRA-GRID */}
              <div className="grid grid-cols-1 xl:grid-cols-[1fr_460px] gap-6 items-stretch">
                {/* LIVE LABEL LEDGER BALANCE */}
                <div className="bg-[#050505] border border-zinc-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-center gap-4">
                  <div className="space-y-2">
                    <div className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-black">
                      SETTLED &amp; CLEARING LEDGER BALANCE
                    </div>
                    <div className={`text-4xl sm:text-5xl font-black font-sans tracking-tight tabular-nums select-all ${vaultBalance < 0 ? 'text-rose-400' : 'text-[#10b981]'}`}>
                      {vaultBalance < 0 ? '-' : ''}{formatLabelMoney(Math.abs(vaultBalance))}{' '}
                      <span className={`text-xs font-mono tracking-widest font-black inline-block ml-1 ${vaultBalance < 0 ? 'text-rose-600' : 'text-[#10b981]/80'}`}>{labelCurrency}</span>
                    </div>
                    <button
                      type="button"
                      disabled={disbursingRoster}
                      onClick={async () => {
                        setDisbursingRoster(true);
                        try {
                          const res = await disburseLedgerOnServer({
                            labelId: effectiveLabelId,
                          });
                          if (res.error) {
                            showLocalToast(`DISBURSEMENT ERROR: ${res.error}`);
                            return;
                          }
                          const count = res.disbursedCount || 0;
                          const totalDisbursed = (res.totalDisbursedCents || 0) / 100;
                          if (count > 0) {
                            setLabelRosterData(prev => prev.map(band => ({
                              ...band,
                              pending_ledger: 0
                            })));
                            showLocalToast(`DISBURSED ${formatLabelMoney(totalDisbursed)} ACROSS ${count} ROSTER PAYOUT(S) VIA STRIPE CONNECT`);
                          } else if (res.skipped && res.skipped.length > 0) {
                            showLocalToast(res.skipped[0].reason);
                          } else {
                            showLocalToast("NO READY-FOR-PAYOUT ROSTER BALANCES PENDING");
                          }
                          await refreshLabelFinancialLedger();
                        } finally {
                          setDisbursingRoster(false);
                        }
                      }}
                      className="w-full mt-4 py-2.5 px-4 bg-[#10b981]/10 hover:bg-[#10b981] text-[#10b981] hover:text-black border border-[#10b981]/35 font-black text-[10px] font-mono rounded-lg transition-colors uppercase cursor-pointer tracking-wider disabled:opacity-50 whitespace-nowrap truncate"
                    >
                      {disbursingRoster
                        ? 'DISBURSING PAYOUTS...'
                        : 'DISBURSE PENDING PAYOUTS'}
                    </button>
                  </div>
                </div>

                {/* UPGRADED LOG MANUAL LEDGER ENTRY (INCOME + RECOUPABLE EXPENSES) */}
                <form onSubmit={handleAddTransaction} className="bg-[#050505] border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-3">
                    <span className="text-[10px] font-mono font-black uppercase text-[#f97316] tracking-widest">
                      LOG MANUAL LEDGER ENTRY
                    </span>
                    <div className="inline-flex items-center bg-black border border-zinc-800 rounded-lg p-0.5 gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNewTxnType('income');
                          setNewTxnSource(FINANCE_INCOME_CATEGORIES[0]);
                        }}
                        className={`px-2.5 py-1 rounded text-[9px] font-mono font-black uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                          newTxnType === 'income'
                            ? 'bg-[#10b981] text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        INCOME (+)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNewTxnType('expense');
                          setNewTxnSource(FINANCE_EXPENSE_CATEGORIES[0]);
                        }}
                        className={`px-2.5 py-1 rounded text-[9px] font-mono font-black uppercase tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                          newTxnType === 'expense'
                            ? 'bg-[#f97316] text-black'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        EXPENSE (-)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[8.5px] text-zinc-400 uppercase font-bold font-mono tracking-wider block">
                        {newTxnType === 'expense' ? `Expense Amount (${labelCurrencySymbol})` : `Gross Income (${labelCurrencySymbol})`}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={newTxnGross}
                        onChange={(e) => setNewTxnGross(e.target.value)}
                        className="bg-black border border-zinc-800 focus:border-[#f97316] text-white rounded-md py-2 px-2.5 text-[11px] font-mono w-full focus:outline-none tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[8.5px] text-zinc-400 uppercase font-bold font-mono tracking-wider block">
                        {newTxnType === 'expense' ? 'Expense Category' : 'Income Category'}
                      </label>
                      <select
                        value={newTxnSource}
                        onChange={(e) => setNewTxnSource(e.target.value)}
                        className="bg-black border border-zinc-800 focus:border-[#f97316] text-zinc-200 rounded-md py-2 px-2 text-[10.5px] font-mono w-full focus:outline-none"
                      >
                        {(newTxnType === 'expense' ? FINANCE_EXPENSE_CATEGORIES : FINANCE_INCOME_CATEGORIES).map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[8.5px] text-zinc-400 uppercase font-bold font-mono tracking-wider block">
                        Band / Imprint Scope
                      </label>
                      <select
                        value={newTxnBandId || 'general'}
                        onChange={(e) => setNewTxnBandId(e.target.value)}
                        className="bg-black border border-zinc-800 focus:border-[#f97316] text-zinc-200 rounded-md py-2 px-2 text-[10.5px] font-mono w-full focus:outline-none"
                      >
                        <option value="general">GENERAL LABEL ({labelDisplayName})</option>
                        {labelRosterData.map((b, bIdx) => (
                          <option key={`${b.id}-${bIdx}`} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {newTxnType === 'expense' && selectedExpenseBand && (
                    <p className="text-[9.5px] font-mono text-[#fb923c] bg-[#f97316]/10 border border-[#f97316]/25 rounded-lg px-3 py-1.5">
                      Adds directly to {selectedExpenseBand.name.toUpperCase()} recoupable balance before future royalties pay out.
                    </p>
                  )}

                  <div className="pt-1">
                    <button
                      type="submit"
                      className="w-full py-2.5 bg-[#f97316] hover:bg-[#fb923c] text-black font-black text-[10px] font-mono rounded-lg transition-colors uppercase cursor-pointer text-center tracking-widest whitespace-nowrap"
                    >
                      {newTxnType === 'expense'
                        ? (selectedExpenseBand ? 'LOG RECOUPABLE EXPENSE' : 'LOG LABEL EXPENSE')
                        : 'LOG INCOME ENTRY'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Split compliance check section (Module 2 part 2 - Full Command) */}
              {viewMode === 'full' ? (
              <div className="space-y-6">

                {/* Real-time transaction history ledger table */}
                <div className="w-full bg-[#050505] border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[10px] font-mono font-black text-white uppercase tracking-widest">
                        LIVE PAYOUT STREAM
                      </span>
                      <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest tabular-nums">
                        {transactions.length} {transactions.length === 1 ? 'ENTRY' : 'ENTRIES'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportLedgerCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-[#f97316] bg-black hover:bg-zinc-900 text-zinc-200 hover:text-white text-[9.5px] font-mono font-black uppercase tracking-widest transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#f97316]" />
                      <span>EXPORT CSV</span>
                    </button>
                  </div>

                  {transactions.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-zinc-800 rounded-xl bg-black/40">
                      <p className="text-xs font-mono text-zinc-400 uppercase tracking-widest">
                        No ledger transactions logged yet.
                      </p>
                      <p className="text-[10px] font-mono text-zinc-600 mt-1">
                        Log income or recoupable expenses above, or complete POS/storefront checkouts to populate your ledger.
                      </p>
                    </div>
                  ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[10.5px] font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-zinc-900 text-zinc-500 uppercase text-[9px]">
                          <th className="py-3 font-bold tracking-wider">ID / CATEGORY</th>
                          <th className="py-3 font-bold tracking-wider w-28">AMOUNT</th>
                          <th className="py-3 font-bold tracking-wider text-right">SPLIT / RECOUPMENT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-900/60 text-zinc-300">
                        {transactions.map((txn, idx) => {
                          const isExpense = txn.entryType === 'expense';
                          const amountVal = Math.abs(txn.gross ?? 0);
                          const artistPct = txn.splitPct ?? 0;
                          const labelPct = 100 - artistPct;
                          const artistPayout = amountVal * (artistPct / 100);
                          const labelPayout = amountVal * (labelPct / 100);
                          const recoupApplied = Number(txn.recoupApplied || 0);
                          const isSettled = String(txn.status || 'SETTLED').toUpperCase() === 'SETTLED';

                          return (
                            <tr key={`${txn.id}-${idx}`} className="hover:bg-zinc-900/20 transition-colors">
                              <td className="py-3.5 pr-3">
                                <div className={isExpense ? 'text-rose-400 font-black' : 'text-[#f97316] font-black'}>
                                  {txn.id}
                                </div>
                                <div className="text-zinc-100 font-bold mt-0.5">{txn.category || txn.source}</div>
                                <div className="text-[8.5px] text-zinc-500 uppercase mt-0.5">
                                  {txn.bandName} · {txn.timestamp}
                                </div>
                              </td>
                              <td className={`py-3.5 font-black tabular-nums whitespace-nowrap ${isExpense ? 'text-rose-400' : 'text-[#10b981]'}`}>
                                {isExpense ? '-' : '+'}{formatLabelMoney(amountVal)}
                              </td>
                              <td className="py-3.5 text-right tabular-nums">
                                {isExpense ? (
                                  <>
                                    <div className="text-[#fb923c] font-bold whitespace-nowrap">
                                      {txn.bandId && txn.bandId !== 'general' ? 'ADDED TO RECOUPABLE BALANCE' : 'GENERAL LABEL EXPENSE'}
                                    </div>
                                    {txn.recoupmentBalanceAfter !== undefined && txn.bandId !== 'general' && (
                                      <div className="text-[8.5px] text-zinc-500 mt-0.5 whitespace-nowrap">
                                        BALANCE: {formatLabelMoney(Number(txn.recoupmentBalanceAfter))}
                                      </div>
                                    )}
                                    <div className="mt-1">
                                      <span className="text-[8.5px] font-mono tracking-widest text-zinc-400 font-bold whitespace-nowrap">
                                        {txn.status || 'POSTED'}
                                      </span>
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div className="text-zinc-300 font-bold whitespace-nowrap">
                                      ARTIST ({artistPct}%): <span className="text-[#10b981] font-black">{formatLabelMoney(artistPayout)}</span>
                                    </div>
                                    <div className="text-[8.5px] text-zinc-500 mt-0.5 whitespace-nowrap">
                                      LABEL ({labelPct}%): {formatLabelMoney(labelPayout)}
                                      {recoupApplied > 0 ? ` · RECOUPED ${formatLabelMoney(recoupApplied)}` : ''}
                                    </div>
                                    <div className="mt-1">
                                      {isSettled ? (
                                        <span className="text-[8.5px] font-mono tracking-widest text-[#10b981] font-bold whitespace-nowrap">SETTLED</span>
                                      ) : (
                                        <span className="text-[8.5px] font-mono tracking-widest text-zinc-500 font-bold whitespace-nowrap">PROCESSING</span>
                                      )}
                                    </div>
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  )}
                </div>

                {/* RECOUPMENT & TAX COMPLIANCE AUDIT MONITORING PANEL */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    <div className="flex items-center gap-1.5 text-[#f97316]">
                      <Shield className="w-3.5 h-3.5" />
                      <h3 className="text-xs font-black tracking-widest uppercase font-mono">
                        {isUsTaxJurisdiction ? 'Advance Recoupment & 1099-NEC Monitor' : 'Advance Recoupment & Tax ID Monitor'}
                      </h3>
                    </div>
                    <span className="text-[8.5px] font-mono text-zinc-300 uppercase bg-[#050505] border border-zinc-800 px-2.5 py-1 rounded font-bold whitespace-nowrap">
                      {isUsTaxJurisdiction
                        ? '2026 IRS $2,000 Threshold & Recoupment Ledger'
                        : 'Tax ID / VAT Compliance & Recoupment Ledger'}
                    </span>
                  </div>

                  {labelRosterData.length === 0 ? (
                    <div className="py-8 px-4 text-center border border-dashed border-zinc-800 rounded-2xl bg-[#050505]">
                      <p className="text-xs font-mono text-zinc-400 uppercase tracking-widest">No roster artists signed yet.</p>
                      <p className="text-[10px] font-mono text-zinc-600 mt-1">
                        {isUsTaxJurisdiction
                          ? 'Onboard bands in ROSTER to track advance recoupment, YTD payouts, and 1099-NEC Tax ID compliance.'
                          : 'Onboard bands in ROSTER to track advance recoupment, YTD payouts, and Tax ID / VAT compliance.'}
                      </p>
                    </div>
                  ) : (
                  <div className="space-y-4">
                    {labelRosterData.map((band, idx) => {
                      const cumulativeArtistPayout = transactions
                        .filter(t => t.bandId === band.id && (t.entryType || 'income') !== 'expense')
                        .reduce((sum, t) => {
                          const net = (t.gross ?? 0) * (1 - 0.0777);
                          const artistCut = net * ((t.splitPct ?? 0) / 100);
                          return sum + artistCut;
                        }, 0);

                      const totalAdvance = Math.max(
                        Number(band.advance_amount || 0),
                        Number(band.unrecouped_balance || 0) + Number(band.recouped_amount || 0)
                      );
                      const unrecouped = Math.max(0, Number(band.unrecouped_balance ?? 0));
                      const recouped = Math.max(0, totalAdvance - unrecouped);
                      const recoupPct = totalAdvance > 0 ? Math.min(100, Math.round((recouped / totalAdvance) * 100)) : 100;
                      const ytd1099Pct = Math.min(100, Math.round((cumulativeArtistPayout / 2000) * 100));

                      const taxProfile = bandTaxProfiles[band.id] || { company_ein: "", taxIdCaptured: false };
                      const isOverExceedLimit = isUsTaxJurisdiction && cumulativeArtistPayout >= 2000;
                      const isEditingThisEin = editingEinBandId === band.id;
                      const bandImprint = band.imprint?.trim();
                      const isSubImprint = Boolean(bandImprint) && bandImprint!.toLowerCase() !== labelDisplayName.toLowerCase();

                      return (
                        <div key={`tax-mon-${band.id}-${idx}`} className="bg-[#050505] border border-zinc-800 p-4 sm:p-5 rounded-2xl space-y-4 transition-colors hover:border-[#f97316]/50">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-white font-black uppercase text-sm font-mono">{band.name}</span>
                                {isSubImprint && (
                                  <span className="px-2 py-0.5 rounded bg-[#f97316]/15 border border-[#f97316]/35 text-[8.5px] font-mono font-bold text-[#fb923c] uppercase whitespace-nowrap">
                                    {bandImprint}
                                  </span>
                                )}
                              </div>
                              <div className="text-[9px] font-mono text-zinc-500 uppercase flex flex-wrap gap-x-3 gap-y-1 mt-1">
                                <span>TAX ID / VAT / EIN: <span className="font-bold text-zinc-300">{taxProfile.taxIdCaptured ? taxProfile.company_ein : "NOT ON FILE"}</span></span>
                                <span className="text-zinc-700">·</span>
                                <span className="truncate">nexus-core.app/{band.handle}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0 font-mono">
                              <div className="text-left sm:text-right">
                                <div className="text-[8.5px] text-zinc-500 uppercase tracking-wider">YTD Payout</div>
                                <div className="text-[#10b981] font-black text-sm tabular-nums whitespace-nowrap">{formatLabelMoney(cumulativeArtistPayout)}</div>
                              </div>

                              <div className="min-w-[160px]">
                                {isEditingThisEin ? (
                                  <div className="flex flex-col gap-1.5">
                                    <input
                                      type="text"
                                      value={einDraftInput}
                                      onChange={(e) => setEinDraftInput(e.target.value)}
                                      placeholder="Tax ID / VAT / EIN"
                                      className="w-full bg-black border border-[#f97316] text-white px-2.5 py-1.5 rounded-lg text-[10px] font-mono focus:outline-none"
                                    />
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const cleaned = einDraftInput.trim();
                                          if (!cleaned) {
                                            showLocalToast('Enter a valid Tax ID / VAT / EIN first.');
                                            return;
                                          }
                                          setBandTaxProfiles(prev => ({
                                            ...prev,
                                            [band.id]: { company_ein: cleaned, taxIdCaptured: true }
                                          }));
                                          setEditingEinBandId(null);
                                          setEinDraftInput('');
                                          showLocalToast(`SAVED TAX ID FOR ${band.name}`);
                                        }}
                                        className="flex-1 py-1 bg-[#f97316] text-black font-black text-[9px] rounded uppercase cursor-pointer whitespace-nowrap"
                                      >
                                        SAVE TAX ID
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEinBandId(null);
                                          setEinDraftInput('');
                                        }}
                                        className="px-2 py-1 bg-zinc-900 text-zinc-400 text-[9px] rounded uppercase cursor-pointer whitespace-nowrap"
                                      >
                                        CANCEL
                                      </button>
                                    </div>
                                  </div>
                                ) : isOverExceedLimit ? (
                                  taxProfile.taxIdCaptured ? (
                                    <span className="px-3 py-1.5 rounded-lg bg-[#10b981]/10 text-[#10b981] border border-[#10b981]/30 font-bold block text-center uppercase text-[9px] tracking-wider whitespace-nowrap">
                                      1099-NEC COMPLIANT
                                    </span>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <span className="px-2.5 py-1 rounded-lg bg-rose-950/30 text-rose-400 border border-rose-500/25 font-black block text-center uppercase text-[9px] tracking-wider whitespace-nowrap">
                                        MISSING TAX ID
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEinBandId(band.id);
                                          setEinDraftInput(taxProfile.company_ein || '');
                                        }}
                                        className="w-full text-center py-1.5 px-2 bg-[#f97316]/15 border border-[#f97316]/40 hover:border-[#f97316] text-[#f97316] hover:bg-[#f97316] hover:text-black rounded-lg text-[8.5px] font-bold block uppercase cursor-pointer whitespace-nowrap transition-colors"
                                      >
                                        ENTER TAX ID
                                      </button>
                                    </div>
                                  )
                                ) : (
                                  <div className="space-y-1.5">
                                    <span className="px-2.5 py-1 rounded-lg bg-zinc-900/60 text-zinc-300 border border-zinc-800 font-bold block text-center uppercase text-[9px] tracking-wider whitespace-nowrap">
                                      {taxProfile.taxIdCaptured
                                        ? 'TAX ID ON FILE'
                                        : isUsTaxJurisdiction
                                        ? 'UNDER $2,000'
                                        : 'OPTIONAL TAX ID'}
                                    </span>
                                    {!taxProfile.taxIdCaptured && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEinBandId(band.id);
                                          setEinDraftInput('');
                                        }}
                                        className="w-full text-center py-1 px-2 bg-black border border-zinc-800 hover:border-[#f97316]/60 text-zinc-400 hover:text-[#f97316] rounded text-[8.5px] font-bold uppercase cursor-pointer whitespace-nowrap"
                                      >
                                        + ADD TAX ID
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Segmented Recoupment & Jurisdiction Tax Compliance Bars */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-900 font-mono">
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[9px] uppercase tracking-wider">
                                <span className="text-zinc-500 font-bold whitespace-nowrap">ADVANCE RECOUPMENT</span>
                                <span className="text-[#fb923c] font-black tabular-nums whitespace-nowrap">
                                  {totalAdvance > 0
                                    ? `${formatLabelMoney(recouped)} / ${formatLabelMoney(totalAdvance)}`
                                    : `${formatLabelMoney(0)} ADVANCE`}
                                </span>
                              </div>
                              <div className="h-2 bg-black rounded-sm overflow-hidden flex border border-zinc-800">
                                {Array.from({ length: 10 }).map((_, segIdx) => (
                                  <div
                                    key={`fin-recoup-${band.id}-${segIdx}`}
                                    className={`flex-1 border-r border-black last:border-r-0 ${
                                      totalAdvance === 0
                                        ? 'bg-[#10b981]/35'
                                        : segIdx < Math.round(recoupPct / 10)
                                        ? 'bg-[#f97316]'
                                        : 'bg-zinc-900'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>

                            {isUsTaxJurisdiction ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[9px] uppercase tracking-wider">
                                  <span className="text-zinc-500 font-bold whitespace-nowrap">2026 1099-NEC THRESHOLD</span>
                                  <span className={`font-black tabular-nums whitespace-nowrap ${isOverExceedLimit ? 'text-rose-400' : 'text-[#10b981]'}`}>
                                    {formatCurrency(cumulativeArtistPayout, 'USD')} / {formatCurrency(2000, 'USD')}
                                  </span>
                                </div>
                                <div className="h-2 bg-black rounded-sm overflow-hidden flex border border-zinc-800">
                                  {Array.from({ length: 10 }).map((_, segIdx) => (
                                    <div
                                      key={`fin-1099-${band.id}-${segIdx}`}
                                      className={`flex-1 border-r border-black last:border-r-0 ${
                                        segIdx < Math.round(ytd1099Pct / 10)
                                          ? isOverExceedLimit
                                            ? 'bg-rose-500'
                                            : ytd1099Pct >= 75
                                            ? 'bg-[#fb923c]'
                                            : 'bg-[#10b981]'
                                          : 'bg-zinc-900'
                                      }`}
                                    />
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[9px] uppercase tracking-wider">
                                  <span className="text-zinc-500 font-bold whitespace-nowrap">TAX ID / VAT COMPLIANCE</span>
                                  <span className={`font-black tabular-nums whitespace-nowrap ${taxProfile.taxIdCaptured ? 'text-[#10b981]' : 'text-zinc-400'}`}>
                                    {taxProfile.taxIdCaptured ? 'VERIFIED ON FILE' : 'LOCAL RULES APPLY'}
                                  </span>
                                </div>
                                <div className="text-[8.5px] text-zinc-500 leading-relaxed">
                                  Non-US jurisdiction detected — US IRS 1099-NEC threshold tracking is disabled.
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Per-Band Official Royalty Statement Action */}
                          <div className="pt-2 border-t border-zinc-900/80 flex items-center justify-end">
                            <button
                              type="button"
                              onClick={() => setStatementBand(band)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f97316]/12 hover:bg-[#f97316] text-[#fb923c] hover:text-black border border-[#f97316]/40 text-[9.5px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Royalty Statement</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>

              </div>
              ) : (
                <div className="space-y-4">
                  {/* Compact Signed Band Recoupment & Tax Summary in Simple View */}
                  {labelRosterData.length > 0 && (
                    <div className="space-y-3">
                      <div className="text-[10px] font-mono font-black uppercase tracking-widest text-[#f97316]">
                        {isUsTaxJurisdiction
                          ? 'Roster Advance Recoupment & 2026 1099-NEC Progress'
                          : 'Roster Advance Recoupment & YTD Payout Progress'}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {labelRosterData.map((band, idx) => {
                          const totalAdvance = Math.max(
                            Number(band.advance_amount || 0),
                            Number(band.unrecouped_balance || 0) + Number(band.recouped_amount || 0)
                          );
                          const unrecouped = Math.max(0, Number(band.unrecouped_balance ?? 0));
                          const recouped = Math.max(0, totalAdvance - unrecouped);
                          const recoupPct = totalAdvance > 0 ? Math.min(100, Math.round((recouped / totalAdvance) * 100)) : 100;
                          const ytd = transactions
                            .filter((t) => t.bandId === band.id && (t.entryType || 'income') !== 'expense')
                            .reduce((s, t) => s + (t.gross ?? 0) * ((t.splitPct ?? band.revenue_split) / 100), 0);
                          const ytdPct = Math.min(100, Math.round((ytd / 2000) * 100));

                          return (
                            <div key={`simple-fin-${band.id}-${idx}`} className="bg-[#050505] border border-zinc-800 rounded-xl p-3.5 space-y-2.5 font-mono">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black text-white uppercase truncate">{band.name}</span>
                                <span className="text-[10px] font-black text-[#10b981] tabular-nums whitespace-nowrap">
                                  Pending {formatLabelMoney(band.pending_ledger)}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <div className="flex justify-between text-[9px] text-zinc-400">
                                  <span>RECOUPMENT</span>
                                  <span className="tabular-nums text-[#fb923c] font-bold">
                                    {totalAdvance > 0 ? `${formatLabelMoney(recouped)} / ${formatLabelMoney(totalAdvance)}` : 'NO ADVANCE'}
                                  </span>
                                </div>
                                <div className="h-1.5 bg-black rounded-sm overflow-hidden flex border border-zinc-800">
                                  {Array.from({ length: 10 }).map((_, sIdx) => (
                                    <div
                                      key={`sf-rec-${band.id}-${sIdx}`}
                                      className={`flex-1 border-r border-black last:border-r-0 ${
                                        totalAdvance === 0 ? 'bg-[#10b981]/35' : sIdx < Math.round(recoupPct / 10) ? 'bg-[#f97316]' : 'bg-zinc-900'
                                      }`}
                                    />
                                  ))}
                                </div>
                              </div>
                              {isUsTaxJurisdiction ? (
                                <div className="space-y-1">
                                  <div className="flex justify-between text-[9px] text-zinc-400">
                                    <span>2026 1099-NEC YTD</span>
                                    <span className="tabular-nums text-zinc-200 font-bold">{formatCurrency(ytd, 'USD')} / {formatCurrency(2000, 'USD')}</span>
                                  </div>
                                  <div className="h-1.5 bg-black rounded-sm overflow-hidden flex border border-zinc-800">
                                    {Array.from({ length: 10 }).map((_, sIdx) => (
                                      <div
                                        key={`sf-1099-${band.id}-${sIdx}`}
                                        className={`flex-1 border-r border-black last:border-r-0 ${
                                          sIdx < Math.round(ytdPct / 10) ? (ytd >= 2000 ? 'bg-rose-500' : 'bg-[#10b981]') : 'bg-zinc-900'
                                        }`}
                                      />
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <div className="flex justify-between text-[9px] text-zinc-400">
                                  <span>YTD PAYOUTS</span>
                                  <span className="tabular-nums text-zinc-200 font-bold">{formatLabelMoney(ytd)}</span>
                                </div>
                              )}
                              <div className="pt-1.5 border-t border-zinc-900 flex items-center justify-end">
                                <button
                                  type="button"
                                  onClick={() => setStatementBand(band)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#f97316]/12 hover:bg-[#f97316] text-[#fb923c] hover:text-black border border-[#f97316]/35 text-[9.5px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Royalty Statement</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="bg-[#050505] border border-zinc-800 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] font-mono font-black text-[#f97316] uppercase tracking-widest tabular-nums">
                        {transactions.length} LEDGER {transactions.length === 1 ? 'ENTRY' : 'ENTRIES'} RECORDED
                      </div>
                      <p className="text-[10px] font-mono text-zinc-500 mt-0.5">
                        Switch to FULL COMMAND to inspect line-by-line payout streams, CSV export, Tax ID / VAT entry, and global telemetry.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleViewMode('full')}
                      className="px-3 py-1.5 bg-[#f97316]/15 hover:bg-[#f97316] text-[#f97316] hover:text-black border border-[#f97316]/40 rounded-lg text-[9.5px] font-mono font-black uppercase tracking-widest transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      OPEN FULL COMMAND →
                    </button>
                  </div>
                </div>
              )}
             </div>
            );
          })()}

          {activeTab === 'FINANCE' && subTab === 'analytics' && viewMode === 'full' && (
            <div className="space-y-6">
              {/* Toast banner inside viewport context */}
              {localToast && (
                <div className="bg-[#FF9900]/10 border border-[#FF9900]/40 text-[#FF9900] font-mono p-3 rounded-lg text-[10px] tracking-wider uppercase flex items-center justify-between animate-pulse">
                  <div className="flex items-center gap-2">
                    <Radio className="w-3.5 h-3.5 animate-spin" />
                    <span>ANALYTICS NOTIFY: {localToast}</span>
                  </div>
                  <button onClick={() => setLocalToast(null)} className="text-[#FF9900] hover:text-white text-xs font-bold font-mono">⨉</button>
                </div>
              )}

              {/* MODULE 3: GLOBAL TELEMETRY & PREDICTIVE APPAREL RUNWAY */}
              <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-[#1A1A1A] pb-4 gap-4">
                <div>
                  <h2 className="text-sm font-black tracking-widest text-[#FF9900] uppercase font-mono">Global Telemetry Dashboard</h2>
                  <p className="text-[10px] font-mono text-zinc-500 tracking-wider uppercase mt-1">Real Sales Velocity • Roster Merch Runway Analysis</p>
                </div>
                <div className="px-3.5 py-1 rounded bg-[#000] border border-zinc-900 text-[10px] font-mono text-emerald-400 font-bold flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  <span>LIVE TELEMETRY: CONNECTED</span>
                </div>
              </div>

              {/* PREDICTIVE APPAREL RUNWAY */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-1">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#FF9900]" />
                    <h3 className="text-xs font-black tracking-widest text-[#FF9900] uppercase font-mono">Predictive Apparel Runway Warnings</h3>
                  </div>
                  <span className="text-[8px] font-mono text-zinc-650 uppercase tracking-widest bg-zinc-900 px-2 py-0.5 rounded font-bold">
                    REAL-TIME TOUR STOCK MONITOR
                  </span>
                </div>

                {Object.keys(vanApparelStocks).length === 0 ? (
                  <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-zinc-900 bg-zinc-950/30">
                    <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest">No active tour merch vans dispatched yet.</p>
                    <p className="text-[10px] font-mono text-zinc-600 mt-1">Ship road stock to a touring roster band in ROSTER to track live size burn warnings here.</p>
                  </div>
                ) : (
                <div className="space-y-4">
                  {Object.entries(vanApparelStocks).map(([bandId, statsRaw], idx) => {
                    const stats = statsRaw as {
                      bandName: string;
                      route: string;
                      sizes: { S: number; M: number; L: number; XL: number; '2XL': number };
                      burnRatePerStop: number;
                      nextStopInDays: number;
                      targetRouteSector: string;
                    };
                    const rosterObj = labelRosterData.find(b => b.id === bandId);
                    const isTouring = rosterObj?.status === 'TOURING';
                    const sizeCriticalArray: string[] = [];
                    Object.entries(stats.sizes || {}).forEach(([size, qty]) => {
                      if (qty <= 3) sizeCriticalArray.push(size);
                    });
                    const burnProjectAlert = sizeCriticalArray.length > 0 && isTouring;
                    const extremelyCriticalAlert = sizeCriticalArray.some(s => (stats.sizes as any)?.[s] <= 1);

                    return (
                      <div key={`runway-row-${idx}`} className={`p-6 rounded-2xl border text-[10px] font-mono relative overflow-hidden transition-all hover:border-zinc-700/50 shadow-xl ${
                        !isTouring 
                          ? 'bg-zinc-950/20 text-zinc-550 border-zinc-900/60' 
                          : burnProjectAlert 
                            ? extremelyCriticalAlert 
                              ? 'bg-rose-950/30 text-rose-400 border-rose-500/25'
                              : 'bg-amber-950/25 text-amber-500 border-amber-500/20'
                            : 'bg-emerald-950/10 text-emerald-400 border-emerald-500/15'
                      }`}>
                        <div className="flex flex-wrap items-center justify-between gap-2 z-10 relative pb-2 border-b border-zinc-900/40">
                          <div className="flex items-center gap-2.5 font-black text-sm">
                            <span className={`w-2.5 h-2.5 rounded-full ${
                              !isTouring ? 'bg-zinc-700' : burnProjectAlert ? extremelyCriticalAlert ? 'bg-rose-500' : 'bg-amber-400' : 'bg-emerald-400'
                            }`} />
                            <span className="uppercase tracking-wider text-white">{stats.bandName}</span>
                            {stats.route && (
                              <span className="px-2 py-0.5 rounded bg-black/60 text-zinc-400 text-[8.5px] font-normal border border-zinc-900">
                                ROUTE: {stats.route}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 pt-3.5 w-full border-t border-zinc-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 bg-zinc-950/30 p-3 rounded-xl border border-zinc-900/40">
                          <span className="text-[8px] text-zinc-500 uppercase tracking-widest font-black">Adjust Van Size Stock:</span>
                          <div className="flex flex-wrap gap-2">
                            {(['S','M','L','XL','2XL'] as const).map((sz, szIdx) => {
                              const currentVal = stats.sizes?.[sz] ?? 0;
                              return (
                                <div key={`${sz}-${szIdx}`} className="flex items-center gap-1.5 bg-black border border-zinc-800 rounded-lg p-1.5 px-2.5 text-[10.5px] font-bold">
                                  <span className="font-bold text-[#FF9900] text-[10px]">{sz}:</span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateVanStockSize(bandId, sz, Math.max(0, currentVal - 1))}
                                    className="px-1 text-zinc-500 hover:text-white font-black cursor-pointer"
                                  >-</button>
                                  <span className="text-zinc-200 font-black px-1">{currentVal}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateVanStockSize(bandId, sz, currentVal + 1)}
                                    className="px-1 text-zinc-500 hover:text-white font-black cursor-pointer"
                                  >+</button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </div>

              {/* REAL SALES & REVENUE VELOCITY CHART */}
              {(() => {
                const revenueByBand: Record<string, { label: string; gross: number; count: number }> = {};
                const incomeTransactions = transactions.filter(t => (t.entryType || 'income') !== 'expense');
                incomeTransactions.forEach((t) => {
                  const key = t.bandName || labelDisplayName;
                  if (!revenueByBand[key]) revenueByBand[key] = { label: key, gross: 0, count: 0 };
                  revenueByBand[key].gross += Number(t.gross || 0);
                  revenueByBand[key].count += 1;
                });
                const chartSeries = incomeTransactions.slice(0, 12).reverse().map((t, idx) => ({
                  point: t.timestamp ? String(t.timestamp).slice(0, 10) : `#${idx + 1}`,
                  gross: Number(t.gross || 0),
                }));
                const bandBreakdown = Object.values(revenueByBand).sort((a, b) => b.gross - a.gross);

                return (
                  <div className="space-y-6 pt-2">
                    <div className="bg-zinc-950 border border-zinc-900 rounded-3xl p-6 shadow-2xl space-y-4">
                      <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                        <div>
                          <span className="text-[10px] font-mono text-[#FF9900] font-black tracking-widest uppercase block">
                            [ REVENUE &amp; ORDER VELOCITY ]
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 block mt-0.5">
                            DERIVED FROM LIVE LEDGER TRANSACTIONS &amp; STOREFRONT ORDERS
                          </span>
                        </div>
                        <span className="text-[9.5px] font-mono text-zinc-400">
                          {transactions.length} TXN • {storefrontOrders.length} ORDERS
                        </span>
                      </div>

                      {chartSeries.length === 0 ? (
                        <div className="h-44 flex flex-col items-center justify-center text-center border border-dashed border-zinc-900 rounded-2xl bg-black/40 p-6">
                          <Activity className="w-6 h-6 text-zinc-700 mb-2" />
                          <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest">
                            No sales or telemetry data recorded yet.
                          </p>
                          <p className="text-[10px] font-mono text-zinc-600 mt-1">
                            Complete POS checkouts, storefront orders, or ledger entries to generate live revenue curves.
                          </p>
                        </div>
                      ) : (
                        <div className="h-48 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartSeries} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                              <defs>
                                <linearGradient id="colorStreams" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#FF9900" stopOpacity={0.28}/>
                                  <stop offset="95%" stopColor="#FF9900" stopOpacity={0}/>
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="#18181b" />
                              <XAxis dataKey="point" stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} />
                              <YAxis stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} />
                              <RechartsTooltip
                                contentStyle={{
                                  backgroundColor: '#09090b',
                                  borderColor: '#27272a',
                                  fontSize: 10,
                                  fontFamily: 'monospace'
                                }}
                              />
                              <Area type="monotone" dataKey="gross" stroke="#FF9900" strokeWidth={2} fillOpacity={1} fill="url(#colorStreams)" />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between pb-1">
                        <span className="text-xs font-mono font-black text-[#FF9900] tracking-widest uppercase">
                          REVENUE BREAKDOWN BY ROSTER ENTITY
                        </span>
                        <span className="text-[8.5px] font-mono text-zinc-650 uppercase bg-zinc-900 px-2 py-0.5 rounded font-bold">
                          {bandBreakdown.length} ACTIVE ENTITIES
                        </span>
                      </div>
                      {bandBreakdown.length === 0 ? (
                        <div className="py-8 px-4 text-center rounded-2xl border border-dashed border-zinc-900 bg-zinc-950/30">
                          <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest">No entity sales recorded yet.</p>
                        </div>
                      ) : (
                        bandBreakdown.map((entry, idx) => (
                          <div key={`rev-ent-${idx}`} className="bg-zinc-950/40 border border-zinc-850 rounded-2xl p-4 flex items-center justify-between gap-4">
                            <div>
                              <span className="text-zinc-200 font-bold block uppercase text-xs font-mono">{entry.label}</span>
                              <span className="text-[9px] text-zinc-500 font-mono uppercase">{entry.count} TRANSACTION(S)</span>
                            </div>
                            <span className="text-sm font-mono font-black text-emerald-400">
                              {formatLabelMoney(entry.gross)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {activeTab === 'SALES' && (!subTab || subTab === 'storefront') && (() => {
            const labelSlug = userProfile.label_url_slug || (userProfile.label_company_name ? sanitizeSlug(userProfile.label_company_name) : 'hq') || 'hq';
            const storefrontPath = `nexus-core.app/label/${labelSlug}`;
            const liveSyncedCount = Object.values(storefrontSyncRecord || {}).filter(Boolean).length;
            const isStorefrontLive = liveSyncedCount > 0;
            const previewBgClass =
              storefrontThemePreset === 'light'
                ? 'bg-zinc-100 text-black border-zinc-300'
                : storefrontThemePreset === 'zinc'
                ? 'bg-zinc-900 text-zinc-100 border-zinc-700'
                : 'bg-[#000000] text-white border-zinc-800';
            const previewFontClass =
              storefrontFontPreset === 'sans'
                ? 'font-sans'
                : storefrontFontPreset === 'serif'
                ? 'font-serif'
                : 'font-mono';

            return (
            <div className="space-y-6">
              <div className="flex flex-col border-b border-zinc-900 pb-6 gap-5 items-center text-center">
                <div>
                  <h2 className="font-black tracking-widest text-white uppercase flex items-center justify-center gap-2.5 text-2xl sm:text-[26px]">
                    <ShoppingBag className="w-6 h-6 text-[#f97316]" />
                    <span>{isPosMode ? 'LABEL MACRO POS' : 'LABEL STOREFRONT'}</span>
                  </h2>
                  <p className="text-[10px] font-mono text-zinc-400 tracking-widest uppercase mt-1">
                    {isPosMode ? 'Mobile Festival POS Terminal' : 'Direct-to-Consumer Retail Command Center'}
                  </p>
                </div>

                {!isPosMode && (
                  <div className="w-full max-w-2xl bg-[#050505] border border-zinc-800 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3 text-left">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-[#f97316] shrink-0" />
                        <span className="text-[10px] font-mono font-bold tracking-widest uppercase text-zinc-400">PUBLIC RETAIL URL</span>
                      </div>
                      <span
                        className={`text-[9px] font-mono font-black uppercase tracking-widest px-2.5 py-0.5 rounded border tabular-nums ${
                          isStorefrontLive
                            ? 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/40'
                            : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                        }`}
                      >
                        {isStorefrontLive ? `LIVE • ${liveSyncedCount} SYNCED` : 'DRAFT'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPublicStorefrontOpen(true)}
                        className="flex-1 min-w-0 bg-black hover:bg-zinc-950 border border-zinc-800 hover:border-[#f97316]/60 rounded-lg px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer text-left"
                        title="Open storefront preview"
                      >
                        <span className="text-xs font-mono font-bold text-white truncate">{storefrontPath}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard?.writeText) {
                            navigator.clipboard.writeText(`https://${storefrontPath}`).catch(() => {});
                          }
                          setCopiedStorefrontUrl(true);
                          showLocalToast('STOREFRONT URL COPIED');
                          window.setTimeout(() => setCopiedStorefrontUrl(false), 2000);
                        }}
                        className={`px-3.5 py-2.5 rounded-lg border font-mono font-black text-[10px] tracking-widest uppercase transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                          copiedStorefrontUrl
                            ? 'bg-[#10b981]/15 border-[#10b981]/50 text-[#10b981]'
                            : 'bg-zinc-950 hover:bg-zinc-900 border-zinc-800 hover:border-zinc-700 text-zinc-200'
                        }`}
                      >
                        {copiedStorefrontUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5 text-[#f97316]" />}
                        {copiedStorefrontUrl ? 'COPIED' : 'COPY URL'}
                      </button>
                    </div>
                  </div>
                )}

                {activeClearanceLevel > 1 && (
                  <div className="w-full max-w-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        setIsPosMode(!isPosMode);
                        setPosCart([]);
                      }}
                      className={`w-full px-4 py-3 rounded-xl font-mono font-black text-xs tracking-widest uppercase transition-colors whitespace-nowrap cursor-pointer ${
                        isPosMode
                          ? 'bg-[#050505] hover:bg-zinc-900 border border-[#f97316]/40 hover:border-[#f97316] text-[#f97316]'
                          : 'bg-[#f97316] hover:bg-[#fb923c] text-black'
                      }`}
                    >
                      {isPosMode ? 'RETURN TO STOREFRONT ADMIN' : 'OPEN MOBILE FESTIVAL POS'}
                    </button>
                  </div>
                )}
              </div>

              {isPosMode ? (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                  {/* POS TOP OPTIONS */}
                  <div className="space-y-6 md:space-y-8 max-w-2xl">
                    {/* ACTIVE CAMPAIGN SHOW SELECTOR */}
                    <div>
                      <div className="flex items-center justify-between mb-2 px-1 gap-2">
                        <div className="text-[10px] font-mono text-zinc-500 font-bold uppercase tracking-widest">
                          ACTIVE CAMPAIGN SHOW
                          <br />
                          <span className="lowercase text-zinc-600 font-sans tracking-normal">Pick the show or festival booth you are selling at</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsCashDrawerOpen(true)}
                          className="bg-[#f97316]/15 text-[#f97316] border border-[#f97316]/40 px-3 py-1.5 rounded text-[10px] font-black uppercase tracking-widest hover:bg-[#f97316]/25 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          SETTLE DRAWER <Banknote className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="w-full bg-[#050505] border border-zinc-800 rounded-xl p-3 flex items-center gap-3">
                        <Calendar className="w-5 h-5 text-[#f97316] shrink-0" />
                        <select
                          value={activePosShowId}
                          onChange={(e) => setActivePosShowId(e.target.value)}
                          className="w-full bg-transparent text-white font-mono text-xs font-bold focus:outline-none cursor-pointer"
                        >
                          <option value="" className="bg-black">General Merch Table / Festival Booth</option>
                          {productionEvents.map((ev, evIdx) => (
                            <option key={`pos-ev-${ev.id || evIdx}`} value={ev.id} className="bg-black">
                              {ev.title} ({ev.date})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* ACTION CARDS */}
                    <div className="flex flex-col gap-3">
                      <button
                        type="button"
                        onClick={() => setIsCashDrawerOpen(true)}
                        className="w-full bg-[#050505] border border-zinc-800 hover:border-[#f97316]/60 rounded-xl flex items-center gap-4 p-4 md:p-5 transition-colors text-left group cursor-pointer"
                      >
                        <div className="bg-[#f97316]/15 border border-[#f97316]/30 p-3 rounded-lg flex-shrink-0">
                          <Banknote className="w-5 h-5 text-[#f97316]" />
                        </div>
                        <div className="flex-1 pr-2">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-mono font-black text-[11px] md:text-xs text-[#f97316] tracking-widest uppercase">CASH DRAWER AUDIT</h3>
                            <span className="text-[9px] bg-[#f97316]/15 text-[#f97316] border border-[#f97316]/30 px-2 py-0.5 rounded font-black tracking-widest hidden sm:block">DRAWER</span>
                          </div>
                          <p className="text-zinc-400 text-[11px] md:text-xs font-sans mt-1">Audit cash on hand, set starting bank, or record payouts and expenses</p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsBundleModalOpen(true)}
                        className="w-full bg-[#050505] border border-zinc-800 hover:border-[#fb923c]/60 rounded-xl flex items-center gap-4 p-4 md:p-5 transition-colors text-left group cursor-pointer"
                      >
                        <div className="bg-[#fb923c]/15 border border-[#fb923c]/30 p-3 rounded-lg flex-shrink-0">
                          <Package className="w-5 h-5 text-[#fb923c]" />
                        </div>
                        <div className="flex-1">
                          <h3 className="font-mono font-black text-[11px] md:text-xs text-[#fb923c] tracking-widest uppercase">CREATE A BUNDLE</h3>
                          <p className="text-zinc-400 text-[11px] md:text-xs font-sans mt-1">Sell two or more items together for one price</p>
                        </div>
                      </button>
                    </div>
                  </div>

                  <div className="w-full h-px bg-zinc-900 my-8" />

                  {/* MOBILE FESTIVAL POS TERMINAL CATEGORY FILTER */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-4 scrollbar-hide">
                    <button
                      type="button"
                      onClick={() => setPosCategory('ALL ITEMS')}
                      className={`shrink-0 px-6 py-2 rounded-lg border text-[10px] font-black font-mono tracking-widest uppercase transition-colors whitespace-nowrap cursor-pointer ${posCategory === 'ALL ITEMS' ? 'bg-[#f97316] text-black border-[#f97316]' : 'bg-[#000000] text-zinc-400 border-zinc-800 hover:border-zinc-600'}`}
                    >
                      ALL ITEMS
                    </button>
                    <button
                      type="button"
                      onClick={() => setPosCategory('APPAREL')}
                      className={`shrink-0 px-6 py-2 rounded-lg border text-[10px] font-black font-mono tracking-widest uppercase transition-colors whitespace-nowrap cursor-pointer ${posCategory === 'APPAREL' ? 'bg-[#f97316] text-black border-[#f97316]' : 'bg-[#000000] text-zinc-400 border-zinc-800 hover:border-zinc-600'}`}
                    >
                      APPAREL
                    </button>
                    <button
                      type="button"
                      onClick={() => setPosCategory('VINYL / MEDIA')}
                      className={`shrink-0 px-6 py-2 rounded-lg border text-[10px] font-black font-mono tracking-widest uppercase transition-colors whitespace-nowrap cursor-pointer ${posCategory === 'VINYL / MEDIA' ? 'bg-[#f97316] text-black border-[#f97316]' : 'bg-[#000000] text-zinc-400 border-zinc-800 hover:border-zinc-600'}`}
                    >
                      VINYL / MEDIA
                    </button>
                  </div>

                  {/* HORIZONTAL ROSTER BAND FILTER */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-6 mb-2 border-b border-[#1A1A1A] scrollbar-hide">
                    <button
                      type="button"
                      onClick={() => setPosBandFilter('ALL ROSTER')}
                      className={`shrink-0 px-5 py-1.5 rounded-lg border text-[10px] font-black font-sans tracking-wide uppercase transition-colors whitespace-nowrap cursor-pointer ${posBandFilter === 'ALL ROSTER' ? 'bg-zinc-900 text-white border-[#f97316]' : 'bg-transparent text-zinc-500 border-zinc-800 hover:border-zinc-700 hover:text-zinc-300'}`}
                    >
                      ALL ROSTER
                    </button>
                    {labelRosterData.map((band, idx) => (
                      <button
                        type="button"
                        key={`${band.id}-${idx}`}
                        onClick={() => setPosBandFilter(band.name)}
                        className={`shrink-0 px-5 py-1.5 rounded-lg border text-[10px] font-black font-sans tracking-wide uppercase transition-colors whitespace-nowrap cursor-pointer ${posBandFilter === band.name ? 'bg-zinc-900 text-white border-[#f97316]' : 'bg-transparent text-zinc-500 border-zinc-800 hover:border-zinc-700 hover:text-zinc-300'}`}
                      >
                        {band.name}
                      </button>
                    ))}
                  </div>

                  {/* ACTIVE GRID & CART CONTAINER */}
                  <div className="flex flex-col mb-32">
                    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 auto-rows-max">
                      {(posCategory === 'ALL ITEMS' || posCategory === 'VINYL / MEDIA') && (Object.values(catalogReleases).flat() as any[]).filter(r => posBandFilter === 'ALL ROSTER' || r.band_id === labelRosterData.find(b => b.name === posBandFilter)?.id).map((release, idx) => {
                        const coverSrc = release.coverImage || release.coverUrl || release.cover_url || release.image_url;
                        return (
                        <ErrorBoundary key={`${release.id}-${idx}`}>
                          <div className="bg-[#050505] border border-[#1A1A1A] rounded-xl flex flex-col justify-between hover:border-[#f97316]/60 transition-colors overflow-hidden h-full">
                            <div className="relative aspect-square bg-[#0A0A0C] w-full flex items-center justify-center overflow-hidden">
                              {coverSrc ? (
                                <img src={coverSrc} alt={release.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                              ) : (
                                <Disc className="w-16 h-16 text-zinc-700" />
                              )}
                              <div className="absolute top-2 right-2 bg-black/85 rounded-lg px-2.5 py-1 z-10 border border-zinc-800">
                                <span className="text-[#10b981] font-black font-mono tracking-tight tabular-nums">${Number(release.price || 0).toFixed(0)}</span>
                              </div>
                            </div>
                            <div className="p-3">
                              <h4 className="text-xs font-black font-sans text-zinc-100 uppercase leading-tight line-clamp-2 mb-1">{release.title}</h4>
                              <span className="text-[9px] font-bold text-zinc-500 font-mono tracking-widest uppercase">{release.type}</span>
                            </div>
                            <div className="p-3 pt-0 mt-auto">
                              <button
                                type="button"
                                onClick={() => {
                                  if (navigator.vibrate) navigator.vibrate(50);
                                  showLocalToast(`ADDED ${release.title} TO CART`);
                                  setPosCart(prev => {
                                    const exists = prev.find(i => i.id === release.id && i.variant === 'Standard');
                                    if (exists) {
                                      return prev.map(i => i.id === release.id && i.variant === 'Standard' ? {...i, qty: i.qty + 1} : i);
                                    }
                                    return [...prev, { id: release.id, title: release.title, variant: 'Standard', price: release.price ?? 0, type: release.type, qty: 1, bandId: release.band_id }];
                                  });
                                }}
                                className="w-full bg-[#1A1A1A] hover:bg-[#f97316] text-zinc-200 hover:text-black font-black tracking-widest uppercase font-sans text-[11px] py-3 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                + ADD TO BASKET
                              </button>
                            </div>
                          </div>
                        </ErrorBoundary>
                        );
                      })}

                      {(posCategory === 'ALL ITEMS' || posCategory === 'APPAREL') && (Object.values(catalogApparel).flat() as any[]).filter(a => posBandFilter === 'ALL ROSTER' || a.band_id === labelRosterData.find(b => b.name === posBandFilter)?.id).map((apparel, idx) => (
                        <ErrorBoundary key={`${apparel.id}-${idx}`}>
                          <div className="bg-[#050505] border border-[#1A1A1A] rounded-xl flex flex-col justify-between hover:border-[#f97316]/60 transition-colors overflow-hidden h-full">
                            <div className="relative aspect-square bg-[#0A0A0C] w-full flex items-center justify-center overflow-hidden">
                              {apparel.image_url ? (
                                <img src={apparel.image_url} alt={apparel.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                              ) : (
                                <div className="flex items-center justify-center text-zinc-700">
                                  {apparel.type === 'T-Shirt' ? <Layers size={48} /> : apparel.type === 'Hoodie' ? <Users size={48} /> : apparel.type === 'Cap' ? <Shield size={48} /> : <Tag size={48} />}
                                </div>
                              )}
                              <div className="absolute top-2 right-2 bg-black/85 rounded-lg px-2.5 py-1 z-10 border border-zinc-800">
                                <span className="text-[#10b981] font-black font-mono tracking-tight tabular-nums">${Number(apparel.price || 0).toFixed(0)}</span>
                              </div>
                            </div>
                            <div className="p-3">
                              <h4 className="text-xs font-black font-sans text-zinc-100 uppercase leading-tight line-clamp-2 mb-1">{apparel.title}</h4>
                              <span className="text-[9px] font-bold text-zinc-500 font-mono tracking-widest uppercase">{apparel.type}</span>
                            </div>
                            <div className="p-3 pt-0 mt-auto relative">
                              {activeSizeSelector === apparel.id ? (
                                <div className="grid grid-cols-5 gap-1.5 h-10">
                                  {['S', 'M', 'L', 'XL', '2XL'].map((size, sIdx) => (
                                    <button
                                      type="button"
                                      key={`${size}-${sIdx}`}
                                      onClick={() => {
                                        if (navigator.vibrate) navigator.vibrate(50);
                                        showLocalToast(`ADDED ${apparel.title} (${size}) TO CART`);
                                        setPosCart(prev => {
                                          const exists = prev.find(i => i.id === apparel.id && i.variant === size);
                                          if (exists) {
                                            return prev.map(i => i.id === apparel.id && i.variant === size ? {...i, qty: i.qty + 1} : i);
                                          }
                                          return [...prev, { id: apparel.id, title: apparel.title, variant: size, price: apparel.price ?? 0, type: apparel.type, qty: 1, bandId: apparel.band_id }];
                                        });
                                        setActiveSizeSelector(null);
                                      }}
                                      className="w-full h-full flex items-center justify-center bg-[#1A1A1A] hover:bg-[#f97316] hover:text-black text-zinc-300 font-black tracking-widest uppercase font-mono text-[9px] rounded transition-colors cursor-pointer"
                                    >
                                      {size}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setActiveSizeSelector(apparel.id)}
                                  className="w-full bg-[#1A1A1A] hover:bg-zinc-800 text-zinc-200 font-black tracking-widest uppercase font-sans text-[10px] py-3 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  SELECT SIZE OPTIONS
                                </button>
                              )}
                            </div>
                          </div>
                        </ErrorBoundary>
                      ))}
                    </div>

                  {/* FLOATING FIXED BASKET BAR */}
                  <div className="fixed bottom-0 left-0 w-full bg-[#000000] border-t border-[#1A1A1A] z-50 p-4 md:px-8 flex items-center justify-between shadow-[0_-20px_40px_rgba(0,0,0,0.8)]">
                    <div className="flex flex-col gap-1">
                      <div className="text-xs font-sans text-zinc-400 font-bold uppercase tracking-widest tabular-nums">
                        TOTAL ITEMS: <span className="text-white">{posCart.reduce((sum, item) => sum + item.qty, 0)}</span>
                      </div>
                      <div className="text-lg font-black font-mono text-[#10b981] tracking-widest uppercase items-center flex gap-3 tabular-nums">
                        <span>NET TOTAL:</span>
                        <span>{formatLabelMoney(posCart.reduce((sum, item) => sum + ((item.price ?? 0) * item.qty), 0) * (1 + posTaxRate/100))}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsPosCheckoutOpen(true)}
                      disabled={posCart.length === 0}
                      className="bg-[#f97316] disabled:bg-zinc-800 disabled:text-zinc-600 hover:bg-[#fb923c] text-black font-black uppercase text-sm tracking-wider font-sans px-10 py-4 rounded-xl transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      CHECKOUT &gt;
                    </button>
                  </div>

                  {/* CHECKOUT MODAL OVERLAY */}
                  {isPosCheckoutOpen && (
                    <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-sm flex items-end justify-center animate-in fade-in duration-200">
                      <div className="bg-[#000000] w-full max-w-2xl border-t border-x border-[#1A1A1A] rounded-t-3xl shadow-[0_-10px_50px_rgba(0,0,0,1)] flex flex-col h-[85vh] animate-in slide-in-from-bottom-full duration-300">
                        <div className="p-4 border-b border-[#1A1A1A] flex items-center justify-between sticky top-0 bg-[#000000] z-10 rounded-t-3xl">
                          <h3 className="text-sm font-black font-sans text-white tracking-widest uppercase flex items-center gap-2">
                            <ShoppingCart className="w-5 h-5 text-[#f97316]" />
                            TRANSACTION SUMMARY
                          </h3>
                          <button type="button" onClick={() => setIsPosCheckoutOpen(false)} className="p-2 bg-zinc-900 rounded-full hover:bg-zinc-800 transition-colors cursor-pointer">
                            <X className="w-5 h-5 text-zinc-400" />
                          </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 space-y-8">
                          <div className="space-y-4">
                            <h4 className="text-[10px] font-black font-sans text-zinc-500 uppercase tracking-widest border-b border-[#1A1A1A] pb-2">CART MANIFEST</h4>
                            {posCart.map((item, idx) => (
                              <div key={`${item.id}-${item.variant}-${idx}`} className="flex items-start justify-between gap-3 pb-3">
                                <div className="flex-1">
                                  <h5 className="text-sm font-black font-sans text-zinc-200 uppercase leading-tight line-clamp-2">{item.title}</h5>
                                  <div className="text-[10px] font-sans text-zinc-500 tracking-widest uppercase mt-1">VARIANT: {item.variant}</div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <div className="text-base font-mono font-black text-[#f97316] tabular-nums">{formatLabelMoney((item.price ?? 0) * item.qty)}</div>
                                  <div className="text-[11px] font-sans font-bold text-zinc-500 uppercase mt-1 tracking-wider flex items-center justify-end gap-3 tabular-nums">
                                    <button type="button" onClick={() => { if (navigator.vibrate) navigator.vibrate(50); setPosCart(prev => prev.map(i => i.id === item.id && i.variant === item.variant ? {...i, qty: Math.max(1, i.qty - 1)} : i).filter(i => i.qty > 0)) }} className="hover:text-white w-6 h-6 flex items-center justify-center bg-zinc-900 rounded-md hover:bg-zinc-800 text-sm cursor-pointer">-</button>
                                    <span className="w-8 text-center">{item.qty} QTY</span>
                                    <button type="button" onClick={() => { if (navigator.vibrate) navigator.vibrate(50); setPosCart(prev => prev.map(i => i.id === item.id && i.variant === item.variant ? {...i, qty: i.qty + 1} : i)) }} className="hover:text-white w-6 h-6 flex items-center justify-center bg-zinc-900 rounded-md hover:bg-zinc-800 text-sm cursor-pointer">+</button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="space-y-4">
                             <h4 className="text-[10px] font-black font-sans text-zinc-500 uppercase tracking-widest border-b border-[#1A1A1A] pb-2">CALCULATION</h4>
                            <div className="space-y-3 bg-zinc-950 p-4 rounded-xl border border-zinc-900">
                              <div className="flex items-center justify-between text-sm font-sans text-zinc-400 font-bold tracking-widest uppercase tabular-nums">
                                <span>GROSS BASE:</span>
                                <span>{formatLabelMoney(posCart.reduce((sum, item) => sum + ((item.price ?? 0) * item.qty), 0))}</span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-sm font-sans text-zinc-400 font-bold tracking-widest uppercase shrink-0">TAX / VAT RATE:</span>
                                <select
                                  value={posTaxRate}
                                  onChange={(e) => setPosTaxRate(Number(e.target.value))}
                                  className="bg-[#1A1A1A] border border-zinc-800 rounded px-2 py-1.5 text-xs font-sans font-bold tracking-wide uppercase text-zinc-300 focus:outline-none focus:border-[#f97316]"
                                >
                                  <option value="0">0.00% (TAX EXEMPT)</option>
                                  <option value="5">5.00% (REDUCED VAT / GST)</option>
                                  <option value="6.5">6.50% (REGIONAL SALES TAX)</option>
                                  <option value="8.25">8.25% (LOCAL SALES TAX)</option>
                                  <option value="10">10.00% (GST / CONSUMPTION TAX)</option>
                                  <option value="19">19.00% (STANDARD EU VAT)</option>
                                  <option value="20">20.00% (STANDARD UK / EU VAT)</option>
                                </select>
                              </div>
                              <div className="flex items-center justify-between pt-4 border-t border-[#1A1A1A] mt-4 tabular-nums">
                                <span className="text-lg font-sans text-[#10b981] font-black tracking-widest uppercase">NET TOTAL:</span>
                                <span className="text-3xl font-mono text-[#10b981] font-black tracking-widest">
                                  {formatLabelMoney(posCart.reduce((sum, item) => sum + ((item.price ?? 0) * item.qty), 0) * (1 + posTaxRate/100))}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="p-6 bg-[#0A0A0A] border-t border-[#1A1A1A] sticky bottom-0 z-10 grid grid-cols-2 gap-4">
                          <button
                            type="button"
                            disabled={posCart.length === 0}
                            onClick={() => handleCompletePosCheckout('cash')}
                            className="bg-[#1A1A1A] hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed border border-[#1A1A1A] text-zinc-300 font-black uppercase text-sm tracking-widest font-sans py-4 rounded-xl transition-colors active:scale-95 cursor-pointer"
                          >
                            LOG CASH SALE
                          </button>
                          <button
                            type="button"
                            disabled={posCart.length === 0}
                            onClick={() => handleCompletePosCheckout('stripe')}
                            className="bg-[#f97316] hover:bg-[#fb923c] disabled:opacity-50 disabled:cursor-not-allowed text-black font-black uppercase text-sm tracking-widest font-sans py-4 rounded-xl transition-colors active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <CreditCard className="w-5 h-5 flex-shrink-0" />
                            SEND TO STRIPE
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  </div>
                </div>
              ) : (
                <>

              {/* LAYER 01: DIRECT MAILORDER FULFILLMENT */}
              <div className="space-y-4">
                <div className="flex flex-col gap-3 border-b border-zinc-900 pb-4">
                  <div className="flex flex-col items-center justify-center text-center gap-3 border-b border-zinc-900 pb-5 pt-2">
                    <h3 className="font-black font-sans tracking-wider uppercase text-white flex items-center gap-2 text-2xl sm:text-[26px]">
                      <Truck className="w-5 h-5 text-[#f97316]" />
                      <span>DIRECT MAILORDER FULFILLMENT</span>
                    </h3>
                    <div className="flex flex-wrap items-center justify-center gap-2 tabular-nums">
                      <span className="text-[10px] font-mono bg-zinc-950 text-[#fb923c] px-3 py-1 rounded border border-[#f97316]/30 uppercase font-bold tracking-widest">
                        {storefrontOrders.filter(o => o.status === 'UNFULFILLED').length} UNFULFILLED
                      </span>
                      <span className="text-[10px] font-mono bg-[#10b981]/10 text-[#10b981] border border-[#10b981]/30 px-3 py-1 rounded uppercase font-bold tracking-widest">
                        {storefrontOrders.filter(o => o.status !== 'UNFULFILLED').length} SHIPPED / TRACKING LOGGED
                      </span>
                    </div>
                  </div>

                  {/* BATCH FULFILLMENT UTILITY BAR */}
                  <div className="bg-[#050505] border border-zinc-850 rounded-xl p-3 flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full">
                      <button
                        type="button"
                        onClick={toggleSelectAllPending}
                        className="flex items-center gap-3 cursor-pointer group select-none bg-transparent border-none text-left focus:outline-none"
                      >
                        <div className={`w-4.5 h-4.5 rounded border flex items-center justify-center transition-all ${
                          isAllPendingSelected
                            ? 'bg-[#f97316] border-[#f97316]'
                            : 'border-zinc-700 bg-zinc-950 group-hover:border-[#f97316]'
                        }`}>
                          <Check className={`w-3 h-3 transition-colors ${isAllPendingSelected ? 'text-black font-black' : 'text-transparent'}`} />
                        </div>
                        <span className="text-[10px] font-mono font-black text-zinc-300 tracking-widest uppercase tabular-nums">
                          SELECT ALL PENDING ({pendingOrders.length})
                        </span>
                      </button>

                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                        <button
                          type="button"
                          onClick={handleBatchFulfill}
                          disabled={selectedOrderIds.length === 0}
                          className="flex-1 sm:flex-none bg-[#f97316]/15 hover:bg-[#f97316] hover:text-black disabled:bg-zinc-950 disabled:text-zinc-600 disabled:border-zinc-900 text-[#f97316] border border-[#f97316]/40 px-4 py-2 rounded text-[10px] font-mono font-black tracking-widest uppercase transition-colors active:scale-95 cursor-pointer tabular-nums"
                        >
                          BATCH GENERATE LABELS & MARK SHIPPED ({selectedOrderIds.length})
                        </button>
                        <a
                          href="https://www.pirateship.com"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 sm:flex-none text-center bg-zinc-950 hover:bg-zinc-900 text-[#fb923c] border border-zinc-800 hover:border-[#f97316]/60 px-4 py-2 rounded text-[10px] font-mono font-black tracking-widest uppercase transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          title="Open Pirate Ship to import orders or purchase postage labels"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          PIRATE SHIP
                        </a>
                      </div>
                    </div>

                    <div className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider text-left border-t border-zinc-900/60 pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span>BATCH FULFILLMENT GENERATES PRINT-READY SHIPPING LABELS AND PUSHES CARRIER TRACKING IDS TO BUYERS.</span>
                      {selectedOrderIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            showLocalToast("DOWNLOADING PRINTABLE BATCH POSTAGE LABELS (PDF)...");
                          }}
                          className="text-[9px] font-mono text-[#f97316] hover:underline uppercase bg-transparent border-none p-0 cursor-pointer font-bold flex items-center gap-1 whitespace-nowrap tabular-nums"
                        >
                          DOWNLOAD PRINT FILE ({selectedOrderIds.length})
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {storefrontOrders.length === 0 ? (
                    <div className="py-10 px-4 text-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/30">
                      <Package className="w-7 h-7 text-zinc-700 mx-auto mb-2" />
                      <p className="text-xs font-mono text-zinc-400 uppercase tracking-widest font-bold">
                        No mailorder shipments in queue yet.
                      </p>
                      <p className="text-[10px] font-mono text-zinc-600 mt-1">
                        Direct storefront orders and batch label pulls will appear here once buyers check out.
                      </p>
                    </div>
                  ) : storefrontOrders.map((order, index) => {
                    const isSelected = selectedOrderIds.includes(order.id);
                    const ageInfo = getOrderAgeInfo(order.date);
                    const isPending = order.status === 'UNFULFILLED';
                    const isExpanded = !!expandedOrders[order.id];
                    const itemsList = order.items.split(',').map((item) => item.trim());

                    return (
                      <div
                        key={`${order.id || ''}-${index}`}
                        className={`border p-5 rounded-xl shadow-xl relative overflow-hidden transition-all duration-300 group ${
                          isSelected ? 'ring-2 ring-[#f97316]' : ''
                        } ${ageInfo.bgClass}`}
                      >
                        <div
                          className="absolute left-0 top-0 bottom-0 w-1.5 transition-all"
                          style={{ backgroundColor: ageInfo.statusColor }}
                        />

                        <div className="flex flex-col gap-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {isPending && (
                                <button
                                  type="button"
                                  onClick={() => toggleSelectOrder(order.id)}
                                  className={`w-4.5 h-4.5 rounded border flex items-center justify-center transition-all shrink-0 cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#f97316] border-[#f97316]'
                                      : 'border-zinc-700 bg-zinc-950 hover:border-[#f97316]'
                                  }`}
                                >
                                  <Check className={`w-3 h-3 ${isSelected ? 'text-black font-black' : 'text-transparent'}`} />
                                </button>
                              )}
                              <span className="text-[11px] font-mono font-black tracking-wider text-[#fb923c] tabular-nums truncate">{order.id}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className={`text-[9px] font-mono px-2 py-0.5 rounded font-black uppercase tracking-wider border border-current whitespace-nowrap ${ageInfo.textClass}`}>
                                {ageInfo.label}
                              </span>
                              <span className="text-[9.5px] font-mono text-zinc-500 font-bold uppercase tabular-nums whitespace-nowrap hidden sm:inline">{order.date}</span>
                              <button
                                type="button"
                                onClick={() => setExpandedOrders(prev => ({ ...prev, [order.id]: !prev[order.id] }))}
                                className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 text-[9px] font-mono text-zinc-300 hover:text-white border border-zinc-800 transition-colors uppercase font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                {isExpanded ? 'HIDE ▲' : 'DETAILS ▼'}
                              </button>
                            </div>
                          </div>

                          <div>
                            <div className="text-[12px] font-mono tracking-wider text-zinc-200 uppercase leading-relaxed font-black truncate max-w-full">
                              {order.items}
                            </div>
                            <div className="text-[10px] font-mono tracking-wide text-zinc-400 mt-1.5 bg-black/40 p-2.5 rounded border border-zinc-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="min-w-0 flex-1 truncate">
                                <span className="text-zinc-500 font-bold uppercase mr-1 text-[9px]">SHIP TO:</span> {order.buyer}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(order.buyer);
                                    showLocalToast("SHIPPING ADDRESS COPIED!");
                                  }}
                                  className="text-[9px] font-mono bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-700 px-2.5 py-1 rounded transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  title="Copy buyer shipping address"
                                >
                                  COPY ADDRESS
                                </button>
                                <a
                                  href="https://www.pirateship.com"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[9px] font-mono bg-zinc-950 text-[#f97316] hover:bg-zinc-900 border border-[#f97316]/30 hover:border-[#f97316]/60 px-2.5 py-1 rounded transition-all flex items-center gap-1 cursor-pointer font-black whitespace-nowrap"
                                  title="Open Pirate Ship to buy postage"
                                >
                                  <Truck className="w-3 h-3 text-[#f97316]" /> SHIP
                                </a>
                              </div>
                            </div>
                          </div>

                          {isExpanded && (
                            <>
                              <div className="bg-[#050505] border border-zinc-900 rounded-lg p-3 space-y-2">
                                <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-black tracking-widest flex items-center gap-1.5">
                                  <Package className="w-3 h-3 text-[#f97316]" />
                                  ORDERED LINE ITEMS BREAKDOWN ({itemsList.length})
                                </div>
                                <div className="divide-y divide-zinc-900/40">
                                  {itemsList.map((item, idx) => (
                                    <div key={`label-feed-item-${idx}`} className="py-1.5 flex items-start gap-2.5 text-[11px] font-mono text-zinc-300 leading-normal">
                                      {item.toLowerCase().includes('lp') || item.toLowerCase().includes('vinyl') || item.toLowerCase().includes('cd') || item.toLowerCase().includes('cassette') ? (
                                        <Disc className="w-3.5 h-3.5 text-[#f97316] shrink-0 mt-0.5" />
                                      ) : (
                                        <Layers className="w-3.5 h-3.5 text-[#fb923c] shrink-0 mt-0.5" />
                                      )}
                                      <span className="flex-1 uppercase font-bold text-zinc-200">{item}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="pt-3.5 border-t border-zinc-900/60 flex flex-col sm:flex-row gap-4">
                                <div className="flex-1 flex flex-col justify-end">
                                  <label className="text-[8px] font-mono font-black uppercase text-zinc-500 block mb-1">TRACKING NUMBER ID</label>
                                  <input
                                    type="text"
                                    value={orderTracking[order.id] || ''}
                                    onChange={(e) => setOrderTracking(prev => ({ ...prev, [order.id]: e.target.value }))}
                                    placeholder="ENTER TRACKING ID OR GENERATE..."
                                    className="w-full bg-zinc-950 border border-zinc-800 rounded px-3 py-2 text-[10.5px] font-mono text-[#fb923c] tracking-widest uppercase focus:outline-none focus:border-[#f97316] focus:ring-1 focus:ring-[#f97316]/20 transition-all"
                                  />
                                </div>
                                <div className="sm:w-1/3 flex items-end">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const wasUnfulfilled = order.status === 'UNFULFILLED';
                                      setStorefrontOrders(prev => prev.map((o, i) => i === index ? { ...o, status: o.status === 'UNFULFILLED' ? 'SHIPPED / TRACKING LOGGED' : 'UNFULFILLED' } : o));
                                      if (wasUnfulfilled) {
                                        if (!orderTracking[order.id]) {
                                          setOrderTracking(prev => ({
                                            ...prev,
                                            [order.id]: `SHIP-NX-${Math.floor(1000000000 + Math.random() * 9000000000)}`
                                          }));
                                        }
                                        showLocalToast(`ORDER ${order.id} MARKED SHIPPED`);
                                      } else {
                                        showLocalToast(`ORDER ${order.id} MARKED UNFULFILLED`);
                                      }
                                    }}
                                    className={`w-full h-[36px] rounded text-[10px] font-mono font-black tracking-widest uppercase transition-colors cursor-pointer ${
                                      order.status === 'UNFULFILLED'
                                        ? 'bg-[#f97316]/15 text-[#f97316] border border-[#f97316]/40 hover:bg-[#f97316]/25 hover:border-[#f97316]'
                                        : 'bg-[#10b981]/10 text-[#10b981] border border-[#10b981]/30 hover:bg-[#10b981]/20'
                                    }`}
                                  >
                                    {order.status === 'UNFULFILLED' ? 'MARK SHIPPED' : 'SHIPPED / TRACKING'}
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* LAYER 02: PUBLIC STOREFRONT THEME & LAYOUT CONFIGURATOR (FULL COMMAND) */}
              {viewMode === 'full' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8">
                <div className="bg-[#000000] border border-[#1A1A1A] rounded-xl p-6 space-y-6 shadow-xl relative overflow-hidden group">
                  <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                    <h3 className="text-xs font-black font-mono text-white tracking-widest uppercase">PUBLIC STOREFRONT THEME & LAYOUT CONFIGURATOR</h3>
                    <span className="text-[9px] font-mono bg-zinc-900 text-[#f97316] border border-[#f97316]/30 px-2 py-0.5 rounded uppercase font-bold tracking-widest">Global Settings</span>
                  </div>

                  {/* VISUAL ASSETS */}
                  <div className="space-y-4">
                    <div>
                      <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-500 block mb-1">Storefront Hero Banner (1920x600 recommended)</label>
                      <label className="border border-dashed border-zinc-800 bg-[#050505] hover:border-[#f97316]/50 transition-colors rounded-lg p-4 flex flex-col items-center justify-center cursor-pointer group/upload overflow-hidden relative">
                        {storefrontHeroBanner ? (
                          <div className="w-full space-y-2">
                            <img src={storefrontHeroBanner} alt="Storefront Hero" className="w-full h-24 object-cover rounded border border-zinc-800" referrerPolicy="no-referrer" />
                            <span className="text-[9px] font-mono text-[#f97316] font-bold tracking-widest block text-center">CLICK TO REPLACE MASTER BANNER</span>
                          </div>
                        ) : (
                          <>
                            <Upload className="w-5 h-5 text-zinc-600 group-hover/upload:text-[#f97316] mb-2 transition-colors" />
                            <span className="text-[10px] font-mono text-zinc-400 font-bold tracking-widest">UPLOAD MASTER BANNER</span>
                          </>
                        )}
                        <input type="file" accept="image/*" className="sr-only" onChange={handleStorefrontBannerUpload} />
                      </label>
                    </div>

                    <div>
                      <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-500 block mb-1">Global Scrolling Marquee String</label>
                      <input
                        type="text"
                        value={storefrontMarquee}
                        onChange={(e) => setStorefrontMarquee(e.target.value)}
                        className="w-full bg-[#050505] border border-zinc-800 rounded px-3 py-2 text-[10px] font-mono text-[#fb923c] tracking-widest uppercase focus:outline-none focus:border-[#f97316] transition-colors"
                        placeholder="ENTER GLOBAL MARQUEE TEXT..."
                      />
                    </div>
                  </div>

                  {/* LAYOUT ENGINE */}
                  <div className="space-y-3 pt-4 border-t border-zinc-900">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-zinc-400 tracking-widest uppercase">ENABLE ARTIST DISCOGRAPHY SUB-PAGES</span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={storefrontConfig.artistDiscSubpages} onChange={(e) => setStorefrontConfig(prev => ({ ...prev, artistDiscSubpages: e.target.checked }))} />
                        <div className="w-9 h-5 bg-zinc-900 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#f97316]"></div>
                      </label>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-zinc-400 tracking-widest uppercase">REQUIRE POSTAL / ZIP CODE ON CHECKOUT START</span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={storefrontConfig.requireZipcode} onChange={(e) => setStorefrontConfig(prev => ({ ...prev, requireZipcode: e.target.checked }))} />
                        <div className="w-9 h-5 bg-zinc-900 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#f97316]"></div>
                      </label>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-zinc-400 tracking-widest uppercase">AUTO-SYNC INVENTORY TO PUBLIC</span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" className="sr-only peer" checked={storefrontConfig.autoSyncInventory} onChange={(e) => setStorefrontConfig(prev => ({ ...prev, autoSyncInventory: e.target.checked }))} />
                        <div className="w-9 h-5 bg-zinc-900 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#f97316]"></div>
                      </label>
                    </div>
                  </div>

                  {/* GENERATE ACTION */}
                  <div className="pt-4 mt-2">
                    <button
                      type="button"
                      onClick={() => setIsPublicStorefrontOpen(true)}
                      className="w-full bg-[#f97316] hover:bg-[#fb923c] text-black font-black font-mono tracking-widest text-[10px] py-3 rounded-lg uppercase transition-colors whitespace-nowrap cursor-pointer"
                    >
                      DEPLOY & PREVIEW PUBLIC STOREFRONT
                    </button>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="flex items-center justify-between border-b border-zinc-900 pb-4">
                    <h3 className="text-xl font-black font-sans text-zinc-100 tracking-wider uppercase">Storefront Control Center</h3>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {/* PROMOTIONS & DISCOUNTS */}
                    <div className="bg-[#050505] border border-zinc-800 hover:border-[#f97316]/50 transition-all duration-300 p-4 rounded-xl">
                       <div
                         className="flex items-center justify-between cursor-pointer select-none"
                         onClick={() => {
                           const wasCollapsed = promoCollapsed;
                           setPromoCollapsed(!wasCollapsed);
                           if (wasCollapsed) {
                             setTaxCollapsed(true);
                             setShippingCollapsed(true);
                           }
                         }}
                       >
                         <div className="flex items-center gap-2.5">
                           <Tag className="w-4 h-4 text-[#f97316]" />
                           <h4 className="text-[12px] font-mono font-bold tracking-widest uppercase text-white">
                             1. PROMOTIONS & DISCOUNTS
                           </h4>
                         </div>
                         <div className="flex items-center gap-3">
                           {promoCollapsed ? (
                             <span className="text-[10px] font-mono text-[#fb923c] bg-[#f97316]/10 px-2 py-0.5 rounded border border-[#f97316]/25 max-w-[180px] truncate sm:max-w-none">
                               {promoCodes.filter(p => p.active).map(p => p.code).join(', ') || 'No Active Codes'}
                             </span>
                           ) : (
                             <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest tabular-nums">
                               {promoCodes.length} CODES REGISTERED
                             </span>
                           )}
                           <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform duration-300 ${!promoCollapsed ? 'rotate-180' : ''}`} />
                         </div>
                       </div>

                       {!promoCollapsed && (
                         <div className="space-y-4 pt-4 border-t border-zinc-900/80 mt-3">
                           <div className="space-y-3">
                             {promoCodes.map((p, i) => (
                               <div key={`notif-item-${i}`} className="flex items-center justify-between bg-[#0a0a0c] border border-zinc-800 rounded-lg px-3.5 py-2.5">
                                 <span className="text-[11px] font-mono text-zinc-300 font-bold tracking-wide">
                                   {p.code} <span className="text-zinc-600 px-1">•</span> {p.discountType === 'free_shipping' ? 'FREE SHIPPING' : p.discountType === 'fixed' ? `${formatLabelMoney(p.value)} OFF` : `${p.value}% OFF`}
                                 </span>
                                 <div className="flex items-center gap-3">
                                   <span className="text-[9px] font-mono bg-[#10b981]/10 text-[#10b981] px-2 py-0.5 rounded uppercase tracking-widest font-bold border border-[#10b981]/30">
                                     ACTIVE
                                   </span>
                                   <button
                                     type="button"
                                     onClick={() => setPromoCodes(prev => prev.filter((_, idx) => idx !== i))}
                                     className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
                                   >
                                     <X className="w-3.5 h-3.5" />
                                   </button>
                                 </div>
                               </div>
                             ))}

                             <div className="bg-[#0a0a0c] border border-zinc-800 rounded-lg p-3.5 mt-2">
                               <label className="text-[9.5px] uppercase font-mono tracking-widest text-zinc-500 block mb-2 font-bold">ADD NEW PROMO RULE</label>
                               <div className="flex gap-2.5 mb-3">
                                 <input
                                   type="text"
                                   value={newPromoCode}
                                   onChange={(e) => setNewPromoCode(e.target.value)}
                                   placeholder="CODE..."
                                   className="flex-[2] bg-black border border-zinc-800 rounded-lg px-3 py-2 text-[11px] font-mono text-white uppercase focus:border-[#f97316] outline-none placeholder:text-zinc-700"
                                 />
                                 <div className="flex-1 flex bg-black border border-zinc-800 rounded-lg overflow-hidden">
                                   <select
                                     value={newPromoType}
                                     onChange={(e) => setNewPromoType(e.target.value as 'percentage' | 'fixed' | 'free_shipping')}
                                     className="bg-black text-zinc-300 text-[10px] font-mono px-1.5 py-2 outline-none border-r border-zinc-800 focus:border-[#f97316]"
                                   >
                                     <option value="percentage">% OFF</option>
                                     <option value="fixed">{labelCurrencySymbol} OFF</option>
                                     <option value="free_shipping">FREE SHIP</option>
                                   </select>
                                   {newPromoType !== 'free_shipping' && (
                                     <input
                                       type="number"
                                       value={newPromoValue}
                                       onChange={(e) => setNewPromoValue(e.target.value)}
                                       className="w-full bg-transparent px-2.5 py-2 text-[11px] font-mono text-white outline-none"
                                     />
                                   )}
                                 </div>
                               </div>
                               <button
                                 type="button"
                                 onClick={() => {
                                   if (!newPromoCode.trim()) {
                                     showLocalToast("ENTER A VALID PROMO CODE NAME.");
                                     return;
                                   }
                                   const val = newPromoType === 'free_shipping' ? 0 : (parseFloat(newPromoValue) || 10);
                                   setPromoCodes(prev => [
                                     ...prev,
                                     { code: newPromoCode.trim().toUpperCase(), discountType: newPromoType, value: val, active: true }
                                   ]);
                                   setNewPromoCode('');
                                   setNewPromoValue('10');
                                   showLocalToast("PROMO CODE SAVED TO STOREFRONT.");
                                 }}
                                 className="w-full bg-[#f97316] hover:bg-[#fb923c] text-black py-2 rounded-lg text-[10.5px] font-mono font-black tracking-widest cursor-pointer uppercase transition-colors"
                               >
                                 REGISTER PROMO RULE
                               </button>
                             </div>
                           </div>
                         </div>
                       )}
                    </div>

                    {/* TAX & REGULATION */}
                    <div className="bg-[#050505] border border-zinc-800 hover:border-[#f97316]/50 transition-all duration-300 p-4 rounded-xl">
                       <div
                         className="flex items-center justify-between cursor-pointer select-none"
                         onClick={() => {
                           const wasCollapsed = taxCollapsed;
                           setTaxCollapsed(!wasCollapsed);
                           if (wasCollapsed) {
                             setPromoCollapsed(true);
                             setShippingCollapsed(true);
                           }
                         }}
                       >
                         <div className="flex items-center gap-2.5">
                           <Calculator className="w-4 h-4 text-[#f97316]" />
                           <h4 className="text-[12px] font-mono font-bold tracking-widest uppercase text-white">
                             2. TAX & REGULATION
                           </h4>
                         </div>
                         <div className="flex items-center gap-3">
                           {taxCollapsed ? (
                             <span className="text-[10px] font-mono text-[#fb923c] bg-[#f97316]/10 px-2 py-0.5 rounded border border-[#f97316]/25 tabular-nums">
                               VAT: {taxRate}% • {isTaxInclusive ? 'Inclusive' : 'Exclusive'}
                             </span>
                           ) : (
                             <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">
                               GEO-ROUTING COMPLIANCE
                             </span>
                           )}
                           <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform duration-300 ${!taxCollapsed ? 'rotate-180' : ''}`} />
                         </div>
                       </div>

                       {!taxCollapsed && (
                         <div className="space-y-4 pt-4 border-t border-zinc-900/80 mt-3 animate-fadeIn">
                           <div className="space-y-4">
                             <div>
                               <label className="text-[9.5px] uppercase font-mono tracking-widest text-zinc-500 block mb-2 font-bold">DEFAULT SALES TAX / VAT RATE (%)</label>
                               <div className="flex items-center gap-4">
                                 <input
                                   type="number"
                                   value={taxRate}
                                   onChange={(e) => setTaxRate(parseFloat(e.target.value) || 0)}
                                   className="w-24 bg-black border border-zinc-800 rounded-lg px-3 py-2 text-[11px] font-mono text-white focus:border-[#f97316] outline-none"
                                 />
                                 <span className="text-[10.5px] font-mono text-zinc-400 max-w-[200px] leading-relaxed">
                                   Percent Tax Rate Applied At Checkout
                                 </span>
                               </div>
                             </div>

                             <div className="bg-[#0a0a0c] border border-zinc-800 rounded-lg p-3 flex items-center justify-between">
                                <div>
                                  <span className="text-[10.5px] font-mono text-white uppercase font-bold block mb-0.5">TAX INCLUSIVE PRICING</span>
                                  <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-widest">SHOW PRICES WITH TAX ALREADY INCLUDED</span>
                                </div>
                                <label className="relative inline-flex items-center cursor-pointer">
                                  <input type="checkbox" className="sr-only peer" checked={isTaxInclusive} onChange={(e) => setIsTaxInclusive(e.target.checked)} />
                                  <div className="w-9 h-4.5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#f97316]"></div>
                                </label>
                             </div>

                             <div className="bg-[#0a0a0c] border border-zinc-800 rounded-lg p-3 flex items-start gap-2.5">
                               <Info className="w-3.5 h-3.5 text-[#f97316] shrink-0 mt-0.5" />
                               <p className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest leading-relaxed">
                                 SALES TAX / VAT / GST RULES COMPUTE AUTOMATICALLY ACCORDING TO DESTINATION POSTAL CODES AND LOCAL TAX JURISDICTIONS.
                               </p>
                             </div>
                           </div>
                         </div>
                       )}
                    </div>

                    {/* SHIPPING OPTIONS */}
                    <div className="bg-[#050505] border border-zinc-800 hover:border-[#f97316]/50 transition-all duration-300 p-4 rounded-xl">
                       <div
                         className="flex items-center justify-between cursor-pointer select-none"
                         onClick={() => {
                           const wasCollapsed = shippingCollapsed;
                           setShippingCollapsed(!wasCollapsed);
                           if (wasCollapsed) {
                             setPromoCollapsed(true);
                             setTaxCollapsed(true);
                           }
                         }}
                       >
                         <div className="flex items-center gap-2.5">
                           <Truck className="w-4 h-4 text-[#f97316]" />
                           <h4 className="text-[12px] font-mono font-bold tracking-widest uppercase text-white">
                             3. SHIPPING OPTIONS
                           </h4>
                         </div>
                         <div className="flex items-center gap-3">
                           {shippingCollapsed ? (
                             <span className="text-[10px] font-mono text-[#fb923c] bg-[#f97316]/10 px-2 py-0.5 rounded border border-[#f97316]/25 tabular-nums">
                               Flat: {formatLabelMoney(flatShippingRate)} • Free over {formatLabelMoney(freeShippingThreshold)}
                             </span>
                           ) : (
                             <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest">
                               GLOBAL RATE MATRIX
                             </span>
                           )}
                           <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform duration-300 ${!shippingCollapsed ? 'rotate-180' : ''}`} />
                         </div>
                       </div>

                       {!shippingCollapsed && (
                         <div className="space-y-4 pt-4 border-t border-zinc-900/80 mt-3 animate-fadeIn">
                           <div className="space-y-4">
                             <div className="grid grid-cols-2 gap-3">
                               <div>
                                 <label className="text-[9.5px] uppercase font-mono tracking-widest text-zinc-500 block mb-2 font-bold">FLAT RATE SHIPPING ({labelCurrencySymbol})</label>
                                 <input
                                   type="number"
                                   value={flatShippingRate}
                                   onChange={(e) => setFlatShippingRate(parseFloat(e.target.value) || 0)}
                                   className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-[11px] font-mono text-white focus:border-[#f97316] outline-none"
                                 />
                               </div>
                               <div>
                                 <label className="text-[9.5px] uppercase font-mono tracking-widest text-zinc-500 block mb-2 font-bold">FREE SHIPPING MIN. ({labelCurrencySymbol})</label>
                                 <input
                                   type="number"
                                   value={freeShippingThreshold}
                                   onChange={(e) => setFreeShippingThreshold(parseFloat(e.target.value) || 0)}
                                   className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-[11px] font-mono text-white focus:border-[#f97316] outline-none"
                                 />
                               </div>
                             </div>

                             <div>
                               <label className="text-[9.5px] uppercase font-mono tracking-widest text-zinc-500 block mb-2.5 font-bold">SUPPORTED CARRIERS</label>
                               <div className="space-y-2">
                                 {[
                                   { key: 'domesticPost', label: 'DOMESTIC POST / STANDARD PARCEL' },
                                   { key: 'mediaMail', label: 'USPS MEDIA MAIL (US VINYL/CDS/TAPES)' },
                                   { key: 'groundAdvantage', label: 'USPS GROUND ADVANTAGE (US)' },
                                   { key: 'royalMail', label: 'ROYAL MAIL (UK)' },
                                   { key: 'deutschePost', label: 'DEUTSCHE POST / DHL PAKET (EU)' },
                                   { key: 'canadaPost', label: 'CANADA POST (CA)' },
                                   { key: 'australiaPost', label: 'AUSTRALIA POST (AU)' },
                                   { key: 'japanPost', label: 'JAPAN POST (JP)' },
                                   { key: 'dhlExpress', label: 'DHL EXPRESS WORLDWIDE' },
                                   { key: 'customCarrier', label: 'CUSTOM CARRIER / LOCAL COURIER' },
                                 ].map((carrier) => (
                                   <div key={carrier.key} className="bg-[#0a0a0c] border border-zinc-800 rounded-lg p-2.5 flex items-center justify-between">
                                     <span className="text-[10.5px] font-mono text-zinc-300 uppercase font-bold tracking-wide">{carrier.label}</span>
                                     <label className="relative inline-flex items-center cursor-pointer">
                                       <input
                                         type="checkbox"
                                         className="sr-only peer"
                                         checked={Boolean((shippingMethods as any)[carrier.key])}
                                         onChange={(e) => setShippingMethods(prev => ({ ...prev, [carrier.key]: e.target.checked }))}
                                       />
                                       <div className="w-9 h-4.5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#f97316]"></div>
                                     </label>
                                   </div>
                                 ))}
                               </div>
                             </div>
                           </div>
                         </div>
                       )}
                    </div>

                    {/* STOREFRONT THEME ENGINE */}
                    <div className="bg-[#050505] border border-zinc-800 p-4 rounded-xl">
                       <h4 className="text-[10px] font-mono font-bold text-white tracking-widest uppercase mb-3 flex items-center gap-2">
                         <Palette className="w-3.5 h-3.5 text-[#f97316]" />
                         STOREFRONT THEME ENGINE
                       </h4>
                       <div className="space-y-4">
                         <div>
                           <div className="flex items-center justify-between mb-2">
                             <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-500">Accent Color</label>
                             <span className="text-[10px] font-mono font-bold uppercase text-zinc-300 tabular-nums">{storefrontAccentColor}</span>
                           </div>
                           <div className="flex items-center gap-2.5">
                             {['#f97316', '#fb923c', '#10b981', '#e11d48', '#ffffff'].map((color, idx) => {
                               const isSelected = storefrontAccentColor.toLowerCase() === color.toLowerCase();
                               return (
                                 <button
                                   type="button"
                                   key={`${color}-${idx}`}
                                   onClick={() => setStorefrontAccentColor(color)}
                                   className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer shrink-0 ${
                                     isSelected ? 'border-white scale-110 ring-2 ring-[#f97316]/50' : 'border-zinc-700 hover:border-zinc-500'
                                   }`}
                                   style={{ backgroundColor: color }}
                                   title={`Select ${color}`}
                                 />
                               );
                             })}
                             <label
                               className="w-7 h-7 rounded-full border-2 border-dashed border-zinc-500 hover:border-white flex items-center justify-center cursor-pointer relative overflow-hidden shrink-0 transition-colors"
                               style={{ backgroundColor: storefrontAccentColor }}
                               title="Choose custom hex accent color"
                             >
                               <Plus className="w-3 h-3 text-black drop-shadow-[0_1px_1px_rgba(255,255,255,0.85)]" />
                               <input
                                 type="color"
                                 value={storefrontAccentColor}
                                 onChange={(e) => setStorefrontAccentColor(e.target.value)}
                                 className="sr-only"
                               />
                             </label>
                           </div>
                         </div>

                         <div className="grid grid-cols-2 gap-3">
                           <div>
                             <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-500 block mb-1">Typography</label>
                             <select
                               value={storefrontFontPreset}
                               onChange={(e) => setStorefrontFontPreset(e.target.value)}
                               className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-[10px] font-mono text-zinc-200 focus:border-[#f97316] outline-none"
                             >
                               <option value="mono">Brutalist (Mono)</option>
                               <option value="sans">Modern (Sans)</option>
                               <option value="serif">Editorial (Serif)</option>
                             </select>
                           </div>
                           <div>
                             <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-500 block mb-1">Theme Mode</label>
                             <select
                               value={storefrontThemePreset}
                               onChange={(e) => setStorefrontThemePreset(e.target.value)}
                               className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-[10px] font-mono text-zinc-200 focus:border-[#f97316] outline-none"
                             >
                               <option value="dark">Dark Pitch</option>
                               <option value="light">High Contrast</option>
                               <option value="zinc">Slate Grey</option>
                             </select>
                           </div>
                         </div>

                         {/* COMPACT LIVE THEME PREVIEW STRIP */}
                         <div className={`rounded-lg border p-3 transition-colors ${previewBgClass} ${previewFontClass}`}>
                           <div className="flex items-center justify-between gap-2 pb-2 border-b border-current/10">
                             <span className="text-[9px] font-bold uppercase tracking-widest opacity-70">Live Theme Preview</span>
                             <span
                               className="text-[9px] font-black uppercase px-2 py-0.5 rounded text-black"
                               style={{ backgroundColor: storefrontAccentColor }}
                             >
                               {storefrontFontPreset.toUpperCase()} • {storefrontThemePreset.toUpperCase()}
                             </span>
                           </div>
                           <div className="pt-2 flex items-center justify-between gap-3">
                             <div className="min-w-0 flex-1 overflow-hidden">
                               <div className="text-xs font-black uppercase tracking-wider truncate" style={{ color: storefrontThemePreset === 'light' ? '#09090b' : storefrontAccentColor }}>
                                 {labelDisplayName}
                               </div>
                               <div className="text-[10px] opacity-75 uppercase tracking-widest truncate mt-0.5">
                                 {storefrontMarquee.trim() || `${labelDisplayName.toUpperCase()} OFFICIAL STOREFRONT`}
                               </div>
                             </div>
                             <span
                               className="px-2.5 py-1 rounded text-[9px] font-black uppercase tracking-widest text-black shrink-0"
                               style={{ backgroundColor: storefrontAccentColor }}
                             >
                               BUY NOW
                             </span>
                           </div>
                         </div>
                       </div>
                    </div>

                  </div>
                </div>
              </div>
              )}

              {/* LAYER 03: CENTRAL CATALOG LIVE-SYNC */}
              <div className="space-y-4 mt-8 bg-[#000000] border border-[#1A1A1A] rounded-xl p-5">
                <div
                  onClick={() => setIsCatalogSyncExpanded(!isCatalogSyncExpanded)}
                  className="flex items-center justify-between border-b border-zinc-900 pb-2 cursor-pointer select-none group"
                >
                  <h3 className="text-xs font-black font-mono text-[#f97316] group-hover:text-[#fb923c] transition-colors tracking-widest uppercase flex items-center gap-2">
                    <RefreshCw className={`w-4 h-4 text-[#f97316] ${isCatalogSyncExpanded ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
                    CENTRAL CATALOG LIVE-SYNC
                  </h3>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[9px] font-mono bg-zinc-900 text-zinc-400 group-hover:text-[#f97316] px-2.5 py-1 rounded border border-zinc-800 uppercase font-bold tracking-widest transition-colors">
                      {isCatalogSyncExpanded ? 'COLLAPSE SWITCHBOARD ▲' : 'EXPAND SWITCHBOARD ▼'}
                    </span>
                  </div>
                </div>

                {isCatalogSyncExpanded ? (
                  (() => {
                    const allSyncItems = [...(Object.values(catalogReleases).flat() as any[]), ...(Object.values(catalogApparel).flat() as any[])];
                    if (allSyncItems.length === 0) {
                      return (
                        <div className="py-8 text-center rounded-lg border border-dashed border-zinc-900 bg-zinc-950/30">
                          <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest">No catalog releases or merch SKUs yet.</p>
                          <button
                            type="button"
                            onClick={() => setActiveTab('CATALOG')}
                            className="mt-3 px-4 py-1.5 bg-[#f97316]/15 hover:bg-[#f97316] text-[#f97316] hover:text-black border border-[#f97316]/40 rounded text-[9.5px] font-mono font-black uppercase tracking-widest cursor-pointer"
                          >
                            + OPEN CATALOG TO ADD ITEMS
                          </button>
                        </div>
                      );
                    }
                    return (
                  <div className="space-y-2 mt-4 max-h-[400px] overflow-y-auto pr-2 scrollbar-barely-visible">
                    {allSyncItems.map((item, idx) => {
                      const isSynced = storefrontSyncRecord[item.id] || false;
                      const bandName = labelRosterData.find(b => b.id === item.band_id)?.name || labelDisplayName;
                      return (
                        <div key={`${item.id}-${idx}`} className="bg-[#050505] border border-zinc-900 hover:border-zinc-800 px-3.5 py-1.5 rounded-lg flex items-center justify-between transition-colors w-full">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-6 h-6 rounded bg-black border border-zinc-900 flex items-center justify-center shrink-0">
                              {item.type === 'Apparel' || item.type === 'Hoodie' || item.type === 'T-Shirt' ? <Layers className="w-3.5 h-3.5 text-zinc-600" /> : <Disc className="w-3.5 h-3.5 text-zinc-600" />}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-sans font-bold text-white tracking-wide uppercase leading-tight truncate">{item.title}</div>
                              <div className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-widest mt-0.5 truncate tabular-nums">{bandName} • {item.type} • {formatLabelMoney(item.price ?? 0)}</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className={`text-[8px] font-mono uppercase font-bold ${isSynced ? 'text-[#10b981]' : 'text-zinc-600'}`}>
                              {isSynced ? 'LIVE' : 'HIDDEN'}
                            </span>
                            <label className="relative cursor-pointer select-none">
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={isSynced}
                                onChange={(e) => setStorefrontSyncRecord(prev => ({ ...prev, [item.id]: e.target.checked }))}
                              />
                              <div className={`w-8 h-4.5 rounded-full transition-colors relative ${isSynced ? 'bg-[#f97316]' : 'bg-[#1A1A1A] border border-zinc-800'}`}>
                                <div className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-transform ${isSynced ? 'translate-x-4' : 'translate-x-0.5'}`} />
                              </div>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                    );
                  })()
                ) : (
                  <div className="text-center py-2 bg-[#050505] rounded-lg border border-zinc-900 border-dashed">
                    <p className="text-[9px] font-mono text-zinc-500 tracking-wider">SWITCHBOARD COLLAPSED. CLICK TO MANAGE LIVE STOREFRONT INVENTORY.</p>
                  </div>
                )}
              </div>

              </>
              )}
            </div>
            );
          })()}


          {activeTab === 'SETTINGS' && (!subTab || subTab === 'team_subscription') && (
            <TeamBillingTab 
              userProfile={userProfile} 
              setUserProfile={setUserProfile}
              activeClearanceLevel={activeClearanceLevel}
              showLocalToast={showLocalToast}
              setLabelOAuthProcessor={setLabelOAuthProcessor}
              setLabelOAuthStep={setLabelOAuthStep}
              rosterCount={labelRosterData.length}
              initialTeamMembers={teamMembers}
              onPersistTeam={(members) => setTeamMembers(members)}
            />
          )}

          {activeTab === 'SALES' && subTab === 'merchandise-printers' && (
             <div className="w-full">
                <MerchandisePrintersView
                  onBack={() => {
                    setActiveTab('SALES');
                    setSubTab('warehouse');
                  }}
                  triggerNotification={showLocalToast}
                  addLog={(msg) => console.log('Printers Log:', msg)}
                  inventory={[]}
                  variant="label"
                />
             </div>
          )}

          {activeTab === 'SALES' && subTab === 'warehouse' && (() => {
            const warehouseItems: any[] = [];
            Object.entries(catalogReleases).forEach(([bandId, releases]) => {
              const band = labelRosterData.find(b => b.id === bandId) || { name: labelDisplayName };
              (releases || []).forEach((release: any) => {
                warehouseItems.push({
                  id: release.id,
                  bandId,
                  bandName: band.name,
                  name: release.title,
                  image_url: release.coverImage || release.coverUrl || release.cover_url || release.image_url || '',
                  item_type: 'MUSIC',
                  category: 'media',
                  status: 'Healthy',
                  price: release.price || 10.0,
                  table_stock: 0,
                  van_stock: (release.formats?.vinyl?.warehouse_qty ?? 0) +
                            (release.formats?.cd?.warehouse_qty ?? 0) +
                            (release.formats?.cassette?.warehouse_qty ?? 0),
                  sizes: null,
                });
              });
            });
            Object.entries(catalogApparel).forEach(([bandId, apparelList]) => {
              const band = labelRosterData.find(b => b.id === bandId) || { name: labelDisplayName };
              (apparelList || []).forEach((apparel: any) => {
                warehouseItems.push({
                  id: apparel.id,
                  bandId,
                  bandName: band.name,
                  name: apparel.title,
                  image_url: apparel.image_url || '',
                  item_type: 'APPAREL',
                  category: 'apparel',
                  status: 'Healthy',
                  price: apparel.price || 25.0,
                  table_stock: 0,
                  van_stock: apparel.warehouse_qty || 0,
                  sizes: apparel.sizes || null,
                });
              });
            });

            const filteredWarehouseItems = warehouseItems.filter(item => {
              return (
                warehouseBandFilter === 'ALL_ROSTER' ||
                item.bandId === warehouseBandFilter ||
                (warehouseBandFilter === 'LABEL_ONLY' && (!item.bandId || item.bandId === 'label_general'))
              );
            });

            const totalUnitsOnHand = filteredWarehouseItems.reduce(
              (sum, item) => sum + (Number(item.table_stock) || 0) + (Number(item.van_stock) || 0),
              0
            );
            const totalRetailValue = filteredWarehouseItems.reduce(
              (sum, item) =>
                sum + ((Number(item.table_stock) || 0) + (Number(item.van_stock) || 0)) * (Number(item.price) || 0),
              0
            );
            const lowStockCount = filteredWarehouseItems.filter(
              item => !podItems[item.id] && ((Number(item.table_stock) || 0) + (Number(item.van_stock) || 0)) < 10
            ).length;

            return (
            <div className={`w-full animate-fade-in text-zinc-300 ${editingWarehouseItem ? 'flex flex-col md:flex-row h-[calc(100vh-120px)] overflow-hidden' : 'space-y-6 pb-20'}`}>
              <div className={`${editingWarehouseItem ? 'hidden md:block w-1/3 min-w-[320px] max-w-[400px] border-r border-zinc-800/80 bg-[#050505] overflow-y-auto pr-3 pl-1 scrollbar-barely-visible space-y-6' : 'w-full space-y-6'}`}>

              {/* SYMMETRICAL 2-CARD WAREHOUSE ACTION BAR */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const defaultBandId =
                      warehouseBandFilter !== 'ALL_ROSTER' && warehouseBandFilter !== 'LABEL_ONLY'
                        ? warehouseBandFilter
                        : (labelRosterData[0]?.id || 'label_general');
                    setEditingWarehouseItem({
                      id: '',
                      bandId: defaultBandId,
                      name: '',
                      price: 0,
                      category: 'apparel',
                      table_stock: 0,
                      van_stock: 0,
                      total_sales: 0,
                      image_url: ''
                    });
                  }}
                  className="bg-[#f97316] hover:bg-[#fb923c] text-black py-3.5 px-4 rounded-xl font-mono text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>+ LOG WAREHOUSE STOCK</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('SALES');
                    setSubTab('merchandise-printers');
                  }}
                  className="bg-[#050505] hover:bg-zinc-950 border border-[#f97316]/40 hover:border-[#f97316] text-[#f97316] py-3.5 px-4 rounded-xl font-mono text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2 whitespace-nowrap truncate cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span className="truncate">RE-STOCK / PRESSING RUN</span>
                </button>
              </div>

              {/* 3-COLUMN WAREHOUSE INVENTORY TELEMETRY STRIP */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#050505] border border-[#1A1A1A] rounded-xl p-3.5">
                  <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500 block">UNITS ON HAND</span>
                  <span className="text-lg sm:text-xl font-black font-mono text-white tabular-nums mt-1 block">
                    {totalUnitsOnHand.toLocaleString()}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#1A1A1A] rounded-xl p-3.5">
                  <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500 block">RETAIL VALUE ({labelCurrency})</span>
                  <span className="text-lg sm:text-xl font-black font-mono text-[#10b981] tabular-nums mt-1 block">
                    {formatLabelMoney(totalRetailValue)}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#1A1A1A] rounded-xl p-3.5">
                  <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500 block">LOW STOCK (&lt;10)</span>
                  <span className={`text-lg sm:text-xl font-black font-mono tabular-nums mt-1 block ${lowStockCount > 0 ? 'text-[#fb923c]' : 'text-zinc-400'}`}>
                    {lowStockCount}
                  </span>
                </div>
              </div>

              {/* DROPDOWN TO SELECT BAND / LABEL MERCHANDISE */}
              <div className="flex flex-col sm:flex-row gap-3 justify-between items-center bg-[#050505] p-4 border border-[#1A1A1A] rounded-xl">
                <div className="flex items-center gap-2 text-[#f97316]">
                  <Database className="w-4 h-4" />
                  <span className="font-mono text-xs font-black uppercase tracking-widest">SELECT INVENTORY VIEW</span>
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                   <select
                    value={warehouseBandFilter}
                    onChange={(e) => setWarehouseBandFilter(e.target.value)}
                    className="w-full sm:w-64 bg-black border border-zinc-800 text-[#fb923c] font-mono text-xs rounded-lg p-2.5 focus:outline-none focus:border-[#f97316] uppercase font-bold"
                  >
                    <option value="ALL_ROSTER">ALL LABEL MERCHANDISE & ROSTER</option>
                    <option value="LABEL_ONLY">LABEL / NON-BAND MERCH</option>
                    {labelRosterData.map((b, bIdx) => (
                      <option key={`${b.id}-${bIdx}`} value={b.id}>{b.name.toUpperCase()} CATALOG</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* INVENTORY GRID */}
              <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {filteredWarehouseItems.length === 0 ? (
                  <div className="col-span-full py-12 text-center rounded-2xl border border-dashed border-zinc-800 bg-[#050505] flex flex-col items-center justify-center space-y-2">
                    <Package className="w-8 h-8 text-zinc-700" />
                    <p className="text-zinc-400 font-mono text-xs uppercase tracking-widest">No merchandise matches your current view filters.</p>
                  </div>
                ) : filteredWarehouseItems.map((item, idx) => {
                  const isPod = podItems[item.id] || false;
                  const isHighlighted = highlightItemId === item.id;
                  const unitCount = (item.table_stock || 0) + (item.van_stock || 0);
                  const sizeMatrixEntries = item.sizes
                    ? (['S', 'M', 'L', 'XL', '2XL'] as const).map(sz => ({ sz, qty: Number(item.sizes[sz] ?? 0) }))
                    : null;

                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      id={`warehouse-${item.id}`}
                      onClick={() => setEditingWarehouseItem(item as any)}
                      className={`bg-[#050505] rounded-2xl relative overflow-hidden transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between cursor-pointer border ${
                        isHighlighted
                          ? 'border-[#fb923c] bg-[#f97316]/10 border-2'
                          : 'border-[#1A1A1A] hover:border-[#f97316]/70'
                      }`}
                    >
                      <div
                        className={`absolute top-0 inset-x-0 h-1 pointer-events-none ${isHighlighted ? 'bg-[#fb923c]' : 'bg-[#f97316]'}`}
                      />

                      <div className="w-full h-32 relative bg-[#0A0A0C] overflow-hidden select-none shrink-0 flex items-center justify-center">
                        {item.image_url ? (
                          <img
                            src={item.image_url}
                            alt={item?.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center text-zinc-700">
                            {item.item_type === 'MUSIC' ? <Disc className="w-9 h-9" /> : <Layers className="w-9 h-9" />}
                          </div>
                        )}

                        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent pointer-events-none" />

                        <span className="absolute bottom-2 left-2 text-sm font-mono font-black text-[#10b981] tracking-tight bg-black/80 px-2 py-0.5 rounded border border-zinc-800 tabular-nums">
                          {formatLabelMoney(item.price || 0)}
                        </span>
                      </div>

                      <div className="p-3 flex-1 flex flex-col justify-between">
                        <div>
                          <h4 className="text-xs font-semibold text-white leading-tight font-sans tracking-tight min-h-[32px] line-clamp-2">
                            {item?.name}
                          </h4>
                          <p className="text-[10px] font-mono text-zinc-500 mt-0.5 uppercase tracking-wider truncate">
                            {item.bandName} • {item.item_type}
                          </p>
                        </div>

                        <div className="mt-3 bg-black p-2 rounded-lg border border-zinc-900 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-zinc-400 font-mono uppercase tracking-wider">STOCK</span>
                            <span className={`font-black font-mono tabular-nums ${isPod ? 'text-[#f97316] text-sm' : unitCount < 10 ? 'text-[#fb923c] text-xs' : 'text-white text-xs'}`}>
                              {isPod ? '∞ POD' : unitCount}
                            </span>
                          </div>

                          {sizeMatrixEntries && (
                            <div className="grid grid-cols-5 gap-1 pt-1 border-t border-zinc-900">
                              {sizeMatrixEntries.map(({ sz, qty }) => (
                                <div
                                  key={sz}
                                  className={`px-1 py-0.5 rounded border text-center font-mono leading-tight tabular-nums ${
                                    qty > 0
                                      ? 'bg-zinc-950 border-zinc-800 text-zinc-200'
                                      : 'bg-black border-zinc-900 text-zinc-600'
                                  }`}
                                >
                                  <span className="block text-[7.5px] text-zinc-500">{sz}</span>
                                  <span className="block text-[9px] font-bold">{qty}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1.5 mt-2.5">
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setPodItems(prev => ({ ...prev, [item.id]: !prev[item.id] }));
                            }}
                            className="flex items-center justify-between bg-black border border-zinc-900 p-2 rounded-lg cursor-pointer hover:border-[#f97316]/40 transition-colors select-none"
                          >
                            <span className="text-[9px] font-mono font-black text-zinc-400 uppercase tracking-wider">PRINT ON DEMAND</span>
                            <div className="relative">
                              <div className={`w-8 h-4 rounded-full transition-colors relative ${isPod ? 'bg-[#f97316]' : 'bg-zinc-950 border border-zinc-800'}`}>
                                <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${isPod ? 'translate-x-4' : 'translate-x-0.5'}`} />
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRestockItemId(item.id);
                              const band = labelRosterData.find(b => b.id === item.bandId);
                              if (band) {
                                setActiveRestockBand(band);
                              }
                            }}
                            className="w-full py-2 px-2 bg-[#f97316] hover:bg-[#fb923c] text-black text-[9px] font-mono font-black uppercase rounded-lg transition-colors text-center block cursor-pointer select-none whitespace-nowrap"
                          >
                            SEND STOCK TO BAND
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              </div>

              {/* Split Form View */}
              {editingWarehouseItem && (
                <div className="flex-1 overflow-y-auto bg-black relative flex flex-col">
                  <AddItemView
                    initialItem={editingWarehouseItem.id ? {
                      ...editingWarehouseItem,
                      name: editingWarehouseItem.name || (editingWarehouseItem as any).title,
                      isStorefrontActive: storefrontSyncRecord[editingWarehouseItem.id] || false
                    } : undefined}
                    onBack={() => setEditingWarehouseItem(null)}
                    onSave={async (item) => {
                      const rawType = (item as any).type || item.item_type || '';
                      const isApparel = ['T-Shirt', 'Longsleeve', 'Cap', 'Accessory', 'Zip Hoodie', 'Pullover', 'Apparel', 'APPAREL'].includes(rawType);
                      const activeBandId =
                        editingWarehouseItem.bandId ||
                        activeRestockBand?.id ||
                        (warehouseBandFilter !== 'ALL_ROSTER' && warehouseBandFilter !== 'LABEL_ONLY' ? warehouseBandFilter : '') ||
                        labelRosterData[0]?.id ||
                        'label_general';
                      const activeBandName = labelRosterData.find(b => b.id === activeBandId)?.name || labelDisplayName;

                      const variantsList: Array<{ size?: string; stock?: number }> = Array.isArray((item as any).variants)
                        ? (item as any).variants
                        : [];
                      const sizeBucket: Record<string, number> = { S: 0, M: 0, L: 0, XL: 0, '2XL': 0 };
                      let hasVariantSizes = false;
                      variantsList.forEach((v) => {
                        const rawSize = String(v.size || '').trim().toLowerCase();
                        const qty = Number(v.stock || 0) || 0;
                        if (rawSize === 'small' || rawSize === 's') { sizeBucket.S += qty; hasVariantSizes = true; }
                        else if (rawSize === 'medium' || rawSize === 'm') { sizeBucket.M += qty; hasVariantSizes = true; }
                        else if (rawSize === 'large' || rawSize === 'l') { sizeBucket.L += qty; hasVariantSizes = true; }
                        else if (rawSize === 'xl') { sizeBucket.XL += qty; hasVariantSizes = true; }
                        else if (rawSize === '2xl' || rawSize === 'xxl') { sizeBucket['2XL'] += qty; hasVariantSizes = true; }
                      });
                      const totalStock = Number(item.van_stock || 0) || variantsList.reduce((s, v) => s + (Number(v.stock) || 0), 0);
                      const finalSizes = isApparel
                        ? (hasVariantSizes ? sizeBucket : editingWarehouseItem.sizes || { S: 0, M: totalStock, L: 0, XL: 0, '2XL': 0 })
                        : undefined;

                      const resolvedId = item.id || editingWarehouseItem.id || `wh-${Date.now()}`;
                      const processedItem = {
                        ...item,
                        id: resolvedId,
                        band_id: activeBandId,
                        title: item?.name || (item as any).title,
                        name: item?.name || (item as any).title,
                        type: isApparel ? (rawType || 'T-Shirt') : (rawType || 'Vinyl'),
                        warehouse_qty: totalStock,
                        wholesale_cost: Number((item as any).cost || 0) || undefined,
                        ...(finalSizes ? { sizes: finalSizes } : {}),
                      };

                      if (isApparel) {
                        setCatalogApparel(prev => {
                          const updated = { ...prev };
                          if (!updated[activeBandId]) updated[activeBandId] = [];
                          const index = updated[activeBandId].findIndex((i: any) => i.id === resolvedId);
                          if (index !== -1) {
                            updated[activeBandId][index] = processedItem as any;
                          } else {
                            updated[activeBandId] = [processedItem as any, ...updated[activeBandId]];
                          }
                          return updated;
                        });
                      } else {
                        const musicItem = {
                          ...processedItem,
                          formats: (item as any).formats || {
                            vinyl: { warehouse_qty: totalStock },
                            cd: { warehouse_qty: 0 },
                            cassette: { warehouse_qty: 0 }
                          }
                        } as any;
                        setCatalogReleases(prev => {
                          const updated = { ...prev };
                          if (!updated[activeBandId]) updated[activeBandId] = [];
                          const index = updated[activeBandId].findIndex((i: any) => i.id === musicItem.id);
                          if (index !== -1) {
                            updated[activeBandId][index] = musicItem;
                          } else {
                            updated[activeBandId] = [musicItem, ...updated[activeBandId]];
                          }
                          return updated;
                        });
                      }

                      setStorefrontSyncRecord(prev => ({
                        ...prev,
                        [resolvedId]: !!(item as any).isStorefrontActive
                      }));

                      void upsertWarehouseCatalogItemToSupabase({
                        userProfile,
                        labelId: effectiveLabelId,
                        bandId: activeBandId,
                        bandName: activeBandName,
                        item: {
                          ...processedItem,
                          isStorefrontActive: !!(item as any).isStorefrontActive,
                        },
                      }).catch(() => {});

                      showLocalToast(editingWarehouseItem.id ? 'Warehouse SKU Updated' : 'Warehouse SKU Logged');
                      setEditingWarehouseItem(null);
                      return true;
                    }}
                    onDelete={(id) => {
                      const isRelease = Object.values(catalogReleases).some(arr => (arr || []).some(r => r.id === id));
                      const isApparel = Object.values(catalogApparel).some(arr => (arr || []).some(a => a.id === id));

                      if (isApparel) {
                        setCatalogApparel(prev => {
                          const updated = { ...prev };
                          Object.keys(updated).forEach(bandId => {
                            updated[bandId] = updated[bandId].filter(i => i.id !== id);
                          });
                          return updated;
                        });
                      } else if (isRelease) {
                        setCatalogReleases(prev => {
                          const updated = { ...prev };
                          Object.keys(updated).forEach(bandId => {
                            updated[bandId] = updated[bandId].filter(r => r.id !== id);
                          });
                          return updated;
                        });
                      }

                      showLocalToast('Item Deleted');
                      setEditingWarehouseItem(null);
                    }}
                    triggerNotification={showLocalToast}
                  />
                </div>
              )}
            </div>
            );
          })()}
        </section>

      </main>

      {isSpecsDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col text-zinc-100 animate-in fade-in duration-200">
          <div className="w-full h-full flex flex-col relative">
            <div className="absolute inset-x-0 top-0 h-1 bg-[#f97316]" />
            
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1A1A1A] bg-zinc-900/40">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#f97316] animate-spin" style={{ animationDuration: '6s' }} />
                <h3 className="font-mono font-bold text-xs tracking-widest uppercase text-white">
                  RECORD LABEL CONSOLE: REGISTRATION & MERCHANT SETTINGS
                </h3>
              </div>
              <button 
                type="button"
                onClick={() => {
                  setSpecsDraft(userProfile);
                  setIsSpecsDrawerOpen(false);
                }}
                className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Custom Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-thin">
              {/* SECTION A: MEDIA ASSETS */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold flex items-center gap-2">
                  <span className="w-1.5 h-1.5 bg-[#f97316] rounded-full animate-ping" />
                  [ Section A: Corporate Media Assets / Picture Uploaders ]
                </h4>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Avatar / Logo */}
                  <div className="space-y-3 flex flex-col items-center justify-center p-4 bg-black border border-zinc-900 rounded-lg">
                    <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider block self-start">Corporate Emblem / Avatar Logo</span>
                    <div className="relative group w-24 h-24 rounded-xl overflow-hidden border border-zinc-800 bg-zinc-900 flex items-center justify-center shadow-md">
                      {specsDraft.label_avatar ? (
                        <>
                          <img 
                            src={specsDraft.label_avatar} 
                            alt="Av" 
                            className="w-full h-full object-cover" 
                            referrerPolicy="no-referrer"
                          />
                          <button 
                            type="button" 
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSpecsDraft(prev => ({ ...prev, label_avatar: '' }));
                            }}
                            className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 text-white rounded-full w-4 h-4 flex items-center justify-center text-[9px] font-bold border border-zinc-950 z-10 cursor-pointer"
                            title="Remove logo"
                          >
                            ×
                          </button>
                        </>
                      ) : (
                        <Globe className="w-10 h-10 text-zinc-650" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById('label-avatar-uploader') as HTMLInputElement;
                        input?.click();
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 bg-zinc-900 hover:bg-zinc-850 border border-zinc-805 rounded text-[10px] font-mono text-[#f97316] uppercase hover:brightness-110 transition-all cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      Upload Logo (PNG/JPG)
                    </button>
                    <input 
                      id="label-avatar-uploader"
                      type="file" 
                      accept="image/*" 
                      className="sr-only" 
                      onChange={handleImageUpload} 
                    />
                  </div>

                  {/* Cover Picture / Banner */}
                  <div className="space-y-3 flex flex-col items-center justify-center p-4 bg-black border border-zinc-900 rounded-lg">
                    <span className="text-[9px] font-mono text-zinc-400 uppercase tracking-wider block self-start">Cover Banner / Billboard Artwork</span>
                    <div className="relative group w-full h-24 rounded-xl overflow-hidden border border-zinc-800 bg-zinc-900 flex items-center justify-center shadow-md">
                      {specsDraft.label_banner ? (
                        <>
                          <img 
                            src={specsDraft.label_banner} 
                            alt="Cov" 
                            className="w-full h-full object-cover" 
                            referrerPolicy="no-referrer"
                          />
                          <button 
                            type="button" 
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSpecsDraft(prev => ({ ...prev, label_banner: '' }));
                            }}
                            className="absolute top-1 right-1 bg-red-600 hover:bg-red-700 text-white rounded-full w-4 h-4 flex items-center justify-center text-[9px] font-bold border border-zinc-950 z-10 cursor-pointer"
                            title="Remove cover"
                          >
                            ×
                          </button>
                        </>
                      ) : (
                        <div className="flex flex-col items-center text-zinc-600 gap-1">
                          <Disc className="w-8 h-8 opacity-40 animate-spin" style={{ animationDuration: '10s' }} />
                          <span className="text-[8px] font-mono">[ NO BANNER LOADED ]</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById('label-cover-uploader') as HTMLInputElement;
                        input?.click();
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2 bg-zinc-900 hover:bg-zinc-850 border border-zinc-805 rounded text-[10px] font-mono text-[#f97316] uppercase hover:brightness-110 transition-all cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      Upload Banner (Aspect 16:9)
                    </button>
                    <input 
                      id="label-cover-uploader"
                      type="file" 
                      accept="image/*" 
                      className="sr-only" 
                      onChange={handleCoverImageUpload} 
                    />
                  </div>
                </div>
              </div>

              {/* SECTION B: IDENTITY & ROSTER CONFIG */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
                  [ Section B: Corporate Profile & Artist Roster ]
                </h4>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Corporate Entity Name</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs uppercase"
                      value={specsDraft.label_company_name || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_company_name: e.target.value }))}
                      placeholder="e.g. SLAM CORP RECORDS"
                    />
                  </div>
                  
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">URL Namespace Slug</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs lowercase"
                      value={specsDraft.label_url_slug || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_url_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))}
                      placeholder="e.g. slamcorp"
                    />
                  </div>
                  
                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Primary Contact Route (Email)</label>
                    <input
                      type="email"
                      className="w-full bg-[#0c0e12]/60 border border-zinc-900 text-zinc-500 px-3 py-2 rounded font-mono text-xs"
                      value={specsDraft?.email || ''}
                      disabled
                    />
                    <p className="text-[8px] font-mono text-zinc-500 mt-1">[!] Security credential locked dynamically.</p>
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Distribution HQ</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={specsDraft.label_headquarters || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_headquarters: e.target.value }))}
                      placeholder="e.g. New York, NY"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Founded Year</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={specsDraft.label_founded_year || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_founded_year: e.target.value }))}
                      placeholder="e.g. 2018"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Roster Count</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={specsDraft.label_roster_count || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_roster_count: e.target.value }))}
                      placeholder="e.g. 14"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Security Pin</label>
                    <input
                      type="password"
                      maxLength={4}
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs tracking-widest"
                      value={specsDraft.label_security_pin || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_security_pin: e.target.value.replace(/\D/g, '') }))}
                      placeholder="****"
                    />
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Default Band Roster (Comma-Separated)</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={bandRosterInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBandRosterInput(val);
                        setSpecsDraft(prev => ({
                          ...prev,
                          label_band_roster: val.split(',').map(x => x.trim()).filter(Boolean)
                        }));
                      }}
                      placeholder="e.g. Band A, Band B"
                    />
                    <p className="text-[8.5px] text-zinc-550 font-mono">Input active roster keys separated by commas for internal mapping.</p>
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Associated Imprints & Sub-Labels</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={subLabelsInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSubLabelsInput(val);
                        setSpecsDraft(prev => ({
                          ...prev,
                          label_sub_labels: val.split(',').map(x => x.trim()).filter(Boolean)
                        }));
                      }}
                      placeholder="e.g. Sub-Imprint Series"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION C: LOGISTICS & OPERATIONS */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
                  [ Section C: Merchant Logistics & Legal Registry ]
                </h4>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Legal Entity Classification</label>
                    <select
                      value={specsDraft.label_legal_entity_type || 'LLC'}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_legal_entity_type: e.target.value }))}
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                    >
                      {['SOLE_PROPRIETORSHIP', 'LLC', 'C_CORP', 'S_CORP', 'LTD', 'GMBH', 'BV', 'SAS_SARL', 'PTY_LTD', 'KK', 'PARTNERSHIP', 'NON_PROFIT', 'OTHER'].map((t, tIdx) => (
                        <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">{t.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Tax ID / VAT / EIN</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={specsDraft.label_tax_registration_number || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_tax_registration_number: e.target.value }))}
                      placeholder="e.g. VAT / GST / EIN / Business Tax ID"
                    />
                  </div>

                  <div className="space-y-1 text-left md:col-span-2">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Global Distro / Fulfillment Model</label>
                    <select
                      value={specsDraft.label_master_distro_model || 'IN_HOUSE_FULFILLMENT'}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_master_distro_model: e.target.value }))}
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs select-none"
                    >
                      {['IN_HOUSE_FULFILLMENT', 'THIRD_PARTY_DISTRIBUTION', 'PRINT_ON_DEMAND_DROP_SHIP'].map((t, tIdx) => (
                        <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">{t.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Shipping Origin Postal / ZIP Code</label>
                    <input
                      type="text"
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                      value={specsDraft.label_shipping_postal_code || ''}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_shipping_postal_code: e.target.value }))}
                      placeholder="e.g. SW1A 1AA, 10115, or 78701"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Fulfillment Shipping Country / Region</label>
                    <select
                      value={specsDraft.label_shipping_country === 'GLOBAL' || specsDraft.label_shipping_country === 'EU' ? specsDraft.label_shipping_country : normalizeCountryCode(specsDraft.label_shipping_country || userProfile.country || '', 'US')}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_shipping_country: e.target.value }))}
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs"
                    >
                      <option value="GLOBAL" className="bg-black">Global / Worldwide</option>
                      <option value="EU" className="bg-black">European Union (EU)</option>
                      {COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code} className="bg-black">{c.name} ({c.code})</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* SECTION D: ACQUISITIONS & CONTRACTS */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
                  [ Section D: Acquisition Splitting Ledger ]
                </h4>
                
                <div className="space-y-3">
                  <div className="flex justify-between items-center bg-[#07090d] p-3 border border-zinc-900 rounded-lg">
                    <label className="text-[9.5px] uppercase font-mono tracking-widest text-[#f97316] font-bold">Default Contract Split Percentage</label>
                    <div className="text-xs font-mono font-black text-zinc-200 bg-zinc-900 px-2.5 py-1 rounded border border-zinc-800">
                      LABEL: <span className="text-[#f97316]">{specsDraft.label_default_contract_split ?? 50}%</span> / ARTIST: <span className="text-[#00ffcc]">{100 - (specsDraft.label_default_contract_split ?? 50)}%</span>
                    </div>
                  </div>
                  
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    className="w-full accent-[#f97316] cursor-pointer h-2 bg-zinc-900 rounded-lg appearance-none"
                    value={specsDraft.label_default_contract_split ?? 50}
                    onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_default_contract_split: Number(e.target.value) }))}
                  />
                  <p className="text-[8.5px] text-zinc-550 font-mono uppercase">[ DRAG TO EDIT DEFAULT SPLIT. ALL DIRECT STOREFRONT TRANSACTIONS AUTOMATICALLY ROUTED BASED ON THESE VALUES. ]</p>

                  <div className="space-y-1 text-left mt-3 pt-2">
                    <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">Digital Accreditation Scheme</label>
                    <select
                      value={specsDraft.label_digital_accreditation_scheme || 'LABEL_PROVIDES_INDEPENDENT_CODES'}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_digital_accreditation_scheme: e.target.value }))}
                      className="w-full bg-[#0c0e12] border border-[#1A1A1A] text-zinc-200 px-3 py-2 rounded focus:outline-none focus:border-[#f97316] font-mono text-xs select-none"
                    >
                      {['LABEL_PROVIDES_INDEPENDENT_CODES', 'PLATFORM_GENERATES_AUTOMATICALLY'].map((t, tIdx) => (
                        <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">{t.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* SECTION E: TAXONOMY */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
                  [ Section E: Label's Genre Preferences ]
                </h4>
                
                <div className="space-y-4">
                  {[
                    {
                      name: 'CLUSTER 01: EXTREME METAL',
                      genres: ['DEATH METAL', 'SLAMMING BDM', 'BRUTAL DEATH METAL', 'BRUTAL DEATHCORE', 'TECHNICAL BDM', 'DEATH N\' ROLL', 'TECH DEATH', 'BLASTING BDM', 'GRINDCORE', 'DEATHGRIND', 'GOREGRIND/PORNOGRIND', 'THRASH METAL', 'DEATH THRASH', 'MELODIC DEATH', 'OSDM', 'DOOM', 'BLACK METAL', 'BLACKENED DEATH', 'SYMPHONIC BLACK', 'DEATHCORE', 'PROGRESSIVE DEATH']
                    },
                    {
                      name: 'CLUSTER 02: ROCK/HEAVY METAL',
                      genres: ['TRADITIONAL HEAVY METAL', 'DOOM METAL', 'STONER METAL', 'SLUDGE METAL', 'STONER ROCK', 'PROG METAL', 'POWER METAL', 'ALTERNATIVE ROCK', 'GOTHIC ROCK', 'HARD ROCK', 'NEW WAVE', 'FOLK METAL', 'AVANT-GARDE', 'DJENT', 'MATHCORE', 'MATH ROCK', 'SHOE GAZE', 'NOISE ROCK', 'INDIE ROCK', 'NU METAL']
                    },
                    {
                      name: 'CLUSTER 03: HARDCORE',
                      genres: ['TRADITIONAL HARDCORE', 'METALCORE', 'BEATDOWN', 'YOUTH CREW', 'FASTCORE', 'POST HARDCORE', 'MELODIC HARDCORE', 'SKRAMZ/SCREAMO', 'POWER VIOLENCE', 'MINCECORE']
                    },
                    {
                      name: 'CLUSTER 04: PUNK/ALTERNATIVE',
                      genres: ['PUNK ROCK', 'POP PUNK', 'MATH ROCK', 'MIDWEST EMO', 'SKATE PUNK', 'MELODIC PUNK', 'INDIE PUNK', 'POST PUNK', 'GRUNGE']
                    },
                    {
                      name: 'CLUSTER 05: INDUSTRIAL/EDM',
                      genres: ['EBM', 'SYNTHWAVE', 'DARKWAVE/COLD WAVE', 'AGGROTECH/TERROR EBM', 'TECHNO', 'INDUSTRIAL METAL', 'DUBSTEP', 'DRUM & BASS', 'GABBER/HARDSTYLE', 'BREAKCORE', 'HARSH NOISE WALL', 'WITCH HOUSE']
                    },
                    {
                      name: 'CLUSTER 06: HIP HOP/RAP',
                      genres: ['UNDERGROUND RAP', 'TRAP', 'BOOM BAP', 'PHONK', 'DRILL', 'CLOUD RAP', 'EXPERIMENTAL', 'GRIME']
                    }
                  ].map((cluster, idx) => {
                    const currentGenres = specsDraft.label_genres || [];
                    const activeInCluster = cluster.genres.filter(genre => currentGenres.includes(genre));
                    const isExpanded = !!expandedClusters[cluster.name];
                    
                    return (
                      <div key={`${cluster.name}-${idx}`} className="p-3 bg-black border border-zinc-900 rounded-lg space-y-3">
                        <button
                          type="button"
                          onClick={() => setExpandedClusters(prev => {
                            const wasExpanded = !!prev[cluster.name];
                            return { [cluster.name]: !wasExpanded };
                          })}
                          className="w-full flex items-center justify-between text-left select-none group"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-[8.5px] font-mono text-zinc-400 font-bold uppercase tracking-wider group-hover:text-[#f97316] transition-colors">
                              {cluster.name}
                            </span>
                            {activeInCluster.length > 0 && (
                              <span className="text-[8px] font-mono bg-[#f97316]/10 border border-[#f97316]/20 text-[#f97316] px-1.5 py-0.5 rounded-full leading-none">
                                {activeInCluster.length} ACTIVE
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-zinc-500 group-hover:text-zinc-400 transition-colors">
                            {isExpanded ? '[ COLLAPSE ]' : '[ EXPAND ]'}
                          </span>
                        </button>
                        
                        {isExpanded && (
                          <div className="flex flex-wrap gap-1.5 pt-1 animate-fade-in">
                            {cluster.genres.map((genre, gIdx) => {
                              const isActive = currentGenres.includes(genre);
                              return (
                                <button
                                  key={`${genre}-${gIdx}`}
                                  type="button"
                                  onClick={() => {
                                    const updated = isActive 
                                      ? currentGenres.filter(x => x !== genre) 
                                      : [...currentGenres, genre];
                                    setSpecsDraft(prev => ({ ...prev, label_genres: updated }));
                                  }}
                                  className={`px-2 py-0.5 text-[8px] font-mono uppercase tracking-wider rounded border transition-all ${
                                    isActive 
                                      ? 'bg-[#f97316]/15 border-[#f97316] text-[#f97316] shadow-sm shadow-[#f97316]/10'
                                      : 'bg-[#0a0c10] border-zinc-900 text-zinc-550 hover:border-zinc-800 hover:text-zinc-400'
                                  }`}
                                >
                                  {genre}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* SECTION F: MERCHANT KEYS */}
              <div className="space-y-4 bg-zinc-950/40 p-4 rounded-xl border border-[#1A1A1A]">
                <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
                  [ Section F: Merchant Payout Accounts & OAuth Connections ]
                </h4>
                
                {activeClearanceLevel < 5 && (
                  <div className="p-3 bg-red-950/15 border border-red-950/40 rounded-xl text-red-400 text-[10px] leading-relaxed font-sans text-left">
                    ⚠️ <strong>FINANCIAL ACCOUNT LOCKOUT:</strong> Level 5 Owner privilege is required to disconnect or update merchant payout routers. Level {activeClearanceLevel} has view-only telemetry rights over billing parameters.
                  </div>
                )}
                
                <div className="space-y-4">
                  {/* Stripe Area */}
                  <div className="p-4 bg-black border border-zinc-900 rounded-xl space-y-3">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div className="flex items-center gap-1.5">
                        <CreditCard className="w-4 h-4 text-[#00ffcc]" />
                        <span className="text-[10px] font-mono text-white font-bold uppercase">Stripe Connect Payout Node</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded font-mono text-[8.5px] font-bold ${
                        specsDraft.stripe_account_id
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' 
                          : 'bg-zinc-900 text-zinc-500 border border-zinc-800'
                      }`}>
                        {specsDraft.stripe_account_id ? '● LIVE SYNCED' : '○ DISCONNECTED'}
                      </span>
                    </div>

                    {specsDraft.stripe_account_id ? (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex items-center justify-between bg-[#0c0e12] border border-zinc-900 p-3 rounded-lg text-left">
                          <div className="min-w-0">
                            <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider block">Connected Stripe Connect Account</span>
                            <span className="text-xs font-mono text-[#00ffcc] font-bold truncate block">{specsDraft.stripe_account_id}</span>
                          </div>
                          <button
                            type="button"
                            disabled={activeClearanceLevel < 5}
                            onClick={async () => {
                              setSpecsDraft(prev => ({
                                ...prev,
                                stripe_account_id: '',
                                label_stripe_connected: false
                              }));
                              const sb = getSupabase();
                              if (sb && userProfile?.id) {
                                await sb.from('profiles').update({ stripe_account_id: null }).eq('id', userProfile.id);
                              }
                              showLocalToast("Stripe Connect account disconnected.");
                            }}
                            className="text-[9.5px] font-mono text-red-400 hover:text-red-300 font-bold px-2.5 py-1.5 bg-red-950/20 border border-red-950/40 rounded transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Disconnect
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={activeClearanceLevel < 5}
                          onClick={async () => {
                            try {
                              const res = await authFetch('/api/stripe/connect/create-account', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  entityType: 'label',
                                  entityId: effectiveLabelId,
                                  entityName: labelDisplayName,
                                  email: userProfile?.email,
                                  businessType: 'company',
                                }),
                              });
                              const data = await res.json();
                              if (!res.ok) throw new Error(data?.error || 'Express onboarding unavailable');
                              const url = data?.url || data?.onboardingUrl;
                              if (url) window.location.href = url;
                            } catch (err: any) {
                              showLocalToast(`⚠️ ${err.message}`);
                            }
                          }}
                          className="w-full py-2.5 bg-[#00ffcc] hover:bg-[#0fd9ae] text-black font-mono font-bold uppercase text-[9.5px] tracking-widest rounded-lg flex items-center justify-center gap-1.5 transition duration-150 cursor-pointer disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Onboard Stripe Express
                        </button>
                        <button
                          type="button"
                          disabled={activeClearanceLevel < 5}
                          onClick={() => {
                            setLabelOAuthProcessor({ id: 'stripe', name: 'Stripe Connect' });
                            setLabelOAuthStep(0);
                          }}
                          className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono font-bold uppercase text-[9.5px] tracking-widest rounded-lg flex items-center justify-center gap-1.5 transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Link via OAuth
                        </button>
                      </div>
                    )}
                  </div>

                  {/* PayPal Area */}
                  <div className="p-4 bg-black border border-zinc-900 rounded-xl space-y-3">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div className="flex items-center gap-1.5">
                        <Banknote className="w-4 h-4 text-sky-400" />
                        <span className="text-[10px] font-mono text-white font-bold uppercase">PayPal Business Wallet</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded font-mono text-[8.5px] font-bold ${
                        specsDraft.label_paypal_connected && specsDraft.paypal_email
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' 
                          : 'bg-zinc-900 text-zinc-500 border border-zinc-800'
                      }`}>
                        {specsDraft.label_paypal_connected && specsDraft.paypal_email ? '● LIVE SYNCED' : '○ DISCONNECTED'}
                      </span>
                    </div>

                    {specsDraft.paypal_email ? (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex items-center justify-between bg-[#0c0e12] border border-zinc-900 p-3 rounded-lg text-left">
                          <div className="min-w-0">
                            <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider block">Connected PayPal Account</span>
                            <span className="text-xs font-mono text-sky-400 font-bold truncate block">{specsDraft.paypal_email}</span>
                          </div>
                          <button
                            type="button"
                            disabled={activeClearanceLevel < 5}
                            onClick={() => {
                              setSpecsDraft(prev => ({
                                ...prev,
                                paypal_email: '',
                                label_paypal_connected: false
                              }));
                              showLocalToast("PayPal Account disconnected.");
                            }}
                            className="text-[9.5px] font-mono text-red-400 hover:text-red-300 font-bold px-2.5 py-1.5 bg-red-950/20 border border-red-950/40 rounded transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Disconnect
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2">
                        <button
                          type="button"
                          disabled={activeClearanceLevel < 5}
                          onClick={() => {
                            setLabelOAuthProcessor({ id: 'paypal', name: 'PayPal' });
                            setLabelOAuthStep(0);
                          }}
                          className="w-full py-2.5 bg-sky-500 hover:bg-sky-400 text-white font-mono font-bold uppercase text-[9.5px] tracking-widest rounded-lg flex items-center justify-center gap-1.5 transition duration-150 cursor-pointer shadow-md shadow-sky-500/10 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed disabled:shadow-none"
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          Connect PayPal via OAuth
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Deferred Checkbox */}
                  <div className="flex items-center gap-2.5 p-1 text-left">
                    <input
                      id="payment-deferred-switch"
                      type="checkbox"
                      checked={!!specsDraft.label_setup_payment_later}
                      onChange={(e) => setSpecsDraft(prev => ({ ...prev, label_setup_payment_later: e.target.checked }))}
                      className="w-4 h-4 rounded accent-[#f97316] bg-[#0c0e12] border-zinc-900 cursor-pointer"
                    />
                    <label htmlFor="payment-deferred-switch" className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider cursor-pointer">
                      Deferred: setup direct checking gateways at payout phase
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[#1A1A1A] flex justify-end gap-3 bg-zinc-950/60">
              <button
                type="button"
                onClick={() => {
                  setSpecsDraft(userProfile);
                  setIsSpecsDrawerOpen(false);
                }}
                className="px-5 py-2.5 bg-zinc-900 text-zinc-400 font-mono text-xs rounded border border-zinc-850 hover:bg-zinc-800 hover:text-white font-bold transition-all cursor-pointer"
              >
                DISCARD EDITS
              </button>
              <button
                type="button"
                disabled={isSavingSpecs}
                onClick={handleCommitSpecs}
                className="px-6 py-2.5 bg-[#f97316] text-black font-black font-mono text-xs tracking-widest rounded hover:bg-orange-400 font-bold transition-all shadow-md shadow-[#f97316]/10 disabled:opacity-50 cursor-pointer"
              >
                {isSavingSpecs ? 'SAVING TO CLOUD...' : 'COMMIT STATE'}
              </button>
            </div>
          </div>
        </div>
      )}

    {/* RECORD LABEL MESSAGES INBOX OVERLAY */}
    <AnimatePresence>
      {isInboxOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/95 backdrop-blur-md z-50 flex flex-col pt-safe text-zinc-100"
        >
          {/* Header section with clean human-centric text */}
          <div className="border-b border-zinc-900 bg-[#07080a] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 w-full">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-950/40 border border-[#f97316]/30 flex items-center justify-center">
                <MessageSquare className="w-5 h-5 text-[#f97316]" />
              </div>
              <div>
                <h2 className="text-sm font-bold font-mono text-white tracking-widest uppercase flex items-center gap-2">
                  Label Message Center
                </h2>
                <p className="text-[10px] text-zinc-500 uppercase mt-0.5 font-mono">
                  Direct discussions and booking inquiries with signed bands & coordinators
                </p>
              </div>
            </div>

            {/* Status metrics bar */}
            <div className="flex flex-wrap items-center gap-4 text-[9px] font-mono text-zinc-400 bg-zinc-950/60 px-4 py-2 border border-zinc-900 w-full sm:w-auto rounded-xl">
              <div>
                LOGGED IN AS: <span className="text-[#f97316] font-bold">{labelDisplayName}</span>
              </div>
              <div className="hidden sm:block text-zinc-800">|</div>
              <div>
                SYSTEM INTEGRITY: <span className="text-emerald-400 font-bold">SECURE</span>
              </div>
              <div className="hidden sm:block text-zinc-800">|</div>
              <button
                type="button"
                onClick={() => setIsInboxOpen(false)}
                className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-350 font-bold px-3 py-1 rounded text-[10px] uppercase tracking-wider transition-all hover:bg-zinc-800 w-full sm:w-auto hover:text-white active:scale-95 cursor-pointer flex items-center gap-1.5 justify-center"
              >
                <X className="w-3.5 h-3.5 text-zinc-400" />
                <span>CLOSE INBOX</span>
              </button>
            </div>
          </div>

          {/* Sub-tab navigation bar */}
          <div className="border-b border-zinc-900 bg-[#07080a] flex items-center p-2.5 gap-2 select-none">
            <button
              type="button"
              onClick={() => setInboxSubTab('conversations')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all font-mono uppercase cursor-pointer ${
                inboxSubTab === 'conversations'
                  ? 'bg-orange-600/25 border border-[#f97316]/40 text-orange-300'
                  : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
              }`}
            >
              1. Channels ({INBOX_CHANNELS.length})
            </button>
            <button
              type="button"
              onClick={() => setInboxSubTab('chat')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all font-mono uppercase cursor-pointer ${
                inboxSubTab === 'chat'
                  ? 'bg-orange-600/25 border border-[#f97316]/40 text-orange-300'
                  : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
              }`}
            >
              2. Active Chat Stream
            </button>
          </div>

          {/* Split Workspace Dynamic View */}
          <div className="flex-1 overflow-hidden w-full h-full bg-[#07080a] flex flex-col">
            
            {inboxSubTab === 'conversations' ? (
              /* Tab 1: List of Band Chats */
              <div className="flex-1 overflow-y-auto p-4 max-w-2xl mx-auto w-full space-y-4">
                <div className="pb-2 border-b border-zinc-900">
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500 font-mono">
                    Active Communication Channels
                  </span>
                  <p className="text-[11px] text-zinc-400 font-mono mt-1">
                    Choose any incoming thread or active band support line below to open live communications.
                  </p>
                </div>

                <div className="space-y-3 mt-4">
                  {INBOX_CHANNELS.length === 0 ? (
                    <div className="py-10 px-5 text-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/40 space-y-4">
                      <MessageSquare className="w-8 h-8 text-zinc-700 mx-auto" />
                      <div>
                        <p className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-widest">
                          No active message threads yet
                        </p>
                        <p className="text-[10px] font-mono text-zinc-500 mt-1">
                          Messages from signed bands and booking inquiries synced via Supabase will appear here.
                        </p>
                      </div>
                      {labelRosterData.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <span className="text-[9px] font-mono uppercase tracking-widest text-zinc-500 block">
                            Start a channel with a signed roster band:
                          </span>
                          <div className="flex flex-wrap justify-center gap-2">
                            {labelRosterData.slice(0, 6).map((b, idx) => (
                              <button
                                key={`start-ch-${b.id || idx}`}
                                type="button"
                                onClick={() => {
                                  const chanId = `band_${b.id}`;
                                  setInboxChannels(prev => [
                                    ...prev,
                                    {
                                      id: chanId,
                                      name: b.name,
                                      category: 'ROSTER BAND CHANNEL',
                                      avatarText: (b.name || 'BN').slice(0, 2).toUpperCase(),
                                      badgeColor: 'bg-orange-500/15 border-orange-500/30 text-orange-400',
                                    }
                                  ]);
                                  setActiveInboxChatId(chanId);
                                  setInboxSubTab('chat');
                                }}
                                className="px-3 py-1.5 bg-zinc-900 hover:bg-[#f97316] text-zinc-300 hover:text-black border border-zinc-800 rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer transition-colors"
                              >
                                + {b.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : INBOX_CHANNELS.map((channel, idx) => {
                    const isCurrentlyActive = activeInboxChatId === channel.id;
                    const threadMsgs = inboxMessages[channel.id] || [];
                    const lastMsg = threadMsgs.length > 0 ? threadMsgs[threadMsgs.length - 1] : null;
                    const snippet = lastMsg ? lastMsg.text : "No messages sent yet.";
                    
                    return (
                      <div
                        key={`${channel.id}-${idx}`}
                        className={`w-full relative transition-all rounded-2xl border group ${
                          isCurrentlyActive 
                            ? 'bg-zinc-900/40 border-[#f97316]/40 text-white shadow-md shadow-orange-950/5' 
                            : 'bg-zinc-950/30 hover:bg-zinc-950 border-zinc-900 hover:border-zinc-800 text-zinc-300'
                        }`}
                      >
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setInboxChannels(prev => prev.filter(c => c.id !== channel.id));
                            if (activeInboxChatId === channel.id) setActiveInboxChatId(null);
                            showLocalToast('Conversation Deleted');
                          }}
                          className="absolute right-3 top-3 p-1.5 rounded-lg bg-zinc-900 text-zinc-500 hover:text-red-500 hover:bg-zinc-800 opacity-0 group-hover:opacity-100 transition-all z-10"
                          title="Delete Conversation"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveInboxChatId(channel.id);
                            setInboxSubTab('chat');
                          }}
                          className="w-full p-4 text-left flex items-start gap-4"
                        >
                        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-mono text-xs font-black shrink-0 ${channel.badgeColor}`}>
                          {channel.avatarText}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-mono text-xs font-black truncate block uppercase text-white">
                              {channel.name}
                            </span>
                          </div>
                          <span className="text-[8.5px] text-zinc-500 font-mono uppercase block mt-1">
                            {channel.category}
                          </span>
                          <p className="text-xs text-zinc-400 font-mono truncate block mt-2.5 leading-relaxed">
                            {lastMsg?.sender === 'label' ? 'You: ' : ''}{snippet}
                          </p>
                        </div>
                        
                        {isCurrentlyActive && (
                          <div className="absolute right-10 top-4.5 w-2 h-2 rounded-full bg-[#f97316] animate-pulse" />
                        )}
                      </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Tab 2: Message Stream Detail */
              <div className="flex-1 flex flex-col h-full bg-[#07080a] overflow-hidden relative">
                
                {/* Selected channel info bar */}
                {(() => {
                  const activeChanObj = INBOX_CHANNELS.find(c => c.id === activeInboxChatId);
                  if (!activeChanObj) {
                    return (
                      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-black/30">
                        <MessageSquare className="w-12 h-12 text-zinc-800 mb-3" />
                        <span className="text-xs text-zinc-500 font-mono uppercase tracking-wider block">No channel selected</span>
                        <button
                          type="button"
                          onClick={() => setInboxSubTab('conversations')}
                          className="mt-4 bg-[#f97316] hover:bg-orange-500 text-black text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl transition-all cursor-pointer"
                        >
                          Browse Conversations
                        </button>
                      </div>
                    );
                  }
                  
                  const textStream = getThreadMessages();

                  return (
                    <>
                      <div className="p-4 bg-zinc-950/70 border-b border-zinc-900 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setInboxSubTab('conversations')}
                            className="mr-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-800 p-2 rounded-xl text-[10px] font-mono transition-all flex items-center gap-1 cursor-pointer uppercase font-black"
                          >
                            <ArrowLeft className="w-3.5 h-3.5 text-[#f97316]" />
                            <span>Channel List</span>
                          </button>
                          <div>
                            <h4 className="text-xs font-black font-mono text-white uppercase tracking-wider">
                              {activeChanObj.name}
                            </h4>
                            <span className="text-[9px] text-zinc-400 font-mono uppercase block mt-0.5">
                              {activeChanObj.category}
                            </span>
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-1.5 bg-emerald-950/20 border border-emerald-500/30 px-3 py-1 rounded-lg text-[9px] font-mono text-emerald-400 shrink-0 uppercase font-black">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          LINE OPEN
                        </div>
                      </div>

                      {/* Interactive quick reply templates */}
                      <div className="px-4 py-2 bg-zinc-950 border-b border-zinc-900 flex flex-wrap gap-2 items-center select-none">
                        <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider mr-1">QUICK REPLIES:</span>
                        <button
                          type="button"
                          onClick={() => handleSendInboxReply("Pressing plant update: physical shipment is packed and tracking has been posted.")}
                          className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-[#f97316] hover:text-white text-zinc-300 rounded text-[9.5px] font-mono transition-colors cursor-pointer uppercase"
                        >
                          [ Confirm Shipment ]
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendInboxReply("Masters and artwork specs are approved. Ready to lock the release schedule.")}
                          className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-[#f97316] hover:text-white text-zinc-300 rounded text-[9.5px] font-mono transition-colors cursor-pointer uppercase"
                        >
                          [ Approve Masters ]
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendInboxReply("Royalty statement is updated in the Finance ledger. Let us know if you need anything else.")}
                          className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-[#f97316] hover:text-white text-zinc-300 rounded text-[9.5px] font-mono transition-colors cursor-pointer uppercase"
                        >
                          [ Royalty Update ]
                        </button>
                      </div>

                      {/* Message stream */}
                      <div className="flex-1 overflow-y-auto p-4 space-y-4 flex flex-col justify-end bg-black/40">
                        <div className="space-y-4 max-w-3xl mx-auto w-full">
                          {textStream.map((msg: any, idx) => {
                            const isMe = msg.sender === 'label';
                            return (
                              <div
                                key={`${msg.id}-${idx}`}
                                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} space-y-1`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-[9px] font-mono font-bold text-zinc-500 uppercase">
                                    {isMe ? 'LABEL MANAGER (YOU)' : activeChanObj.name}
                                  </span>
                                  <span className="text-[9px] font-mono text-zinc-600">•</span>
                                  <span className="text-[8.5px] font-mono text-zinc-500">{msg.timestamp}</span>
                                </div>
                                <div className={`p-4 rounded-2xl max-w-lg font-mono text-xs leading-relaxed border ${
                                  isMe 
                                    ? 'bg-orange-950/20 border-[#f97316]/30 text-zinc-150 rounded-tr-none' 
                                    : 'bg-zinc-950/80 border-zinc-900 text-zinc-300 rounded-tl-none'
                                }`}>
                                  {msg.text}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Message input controls */}
                      <div className="p-4 bg-zinc-950/80 border-t border-zinc-900">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleSendInboxReply();
                          }}
                          className="max-w-3xl mx-auto flex items-center gap-3"
                        >
                          <input
                            type="text"
                            value={inboxReplyDraft}
                            onChange={(e) => setInboxReplyDraft(e.target.value)}
                            placeholder={`Type response to ${activeChanObj.name}...`}
                            className="flex-1 bg-[#090b0e] border border-zinc-800 hover:border-zinc-700/60 focus:border-[#f97316] rounded-xl px-4 py-3 text-xs font-mono text-zinc-100 placeholder-zinc-505 focus:outline-none transition-all"
                          />
                          <button
                            type="submit"
                            className="bg-[#f97316] hover:bg-orange-500 text-black font-black font-mono text-xs uppercase tracking-widest px-5 py-3 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shrink-0 active:scale-95"
                          >
                            <Send className="w-3.5 h-3.5 text-black" />
                            <span>SEND</span>
                          </button>
                        </form>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>

    {/* CASH DRAWER MODAL */}
    <AnimatePresence>
      {isCashDrawerOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-4xl max-h-[90vh] overflow-hidden">
            <CashDrawerView 
              onClose={() => setIsCashDrawerOpen(false)}
              transactions={cashTransactions}
              setTransactions={setCashTransactions}
              triggerNotification={showLocalToast}
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>

    {/* BUNDLE CREATOR OVERLAY MODAL */}
    <LabelBundleModal
      isOpen={isBundleModalOpen}
      onClose={() => setIsBundleModalOpen(false)}
      catalogReleases={catalogReleases}
      catalogApparel={catalogApparel}
      bundleItems={bundleItems}
      setBundleItems={setBundleItems}
      bundlePrice={bundlePrice}
      setBundlePrice={setBundlePrice}
      setPosCart={setPosCart}
      showLocalToast={showLocalToast}
    />

    {/* PUBLIC STOREFRONT OVERLAY MODAL */}
    <AnimatePresence>
      {isPublicStorefrontOpen && (
        <PublicStorefrontView
          catalogReleases={catalogReleases}
          catalogApparel={catalogApparel}
          storefrontSyncRecord={storefrontSyncRecord}
          labelName={labelDisplayName}
          userProfile={userProfile}
          onClose={() => setIsPublicStorefrontOpen(false)}
          triggerNotification={showLocalToast}
          storefrontMarquee={storefrontMarquee}
          storefrontHeroBanner={storefrontHeroBanner}
          promoCodes={promoCodes}
          taxRate={taxRate}
          isTaxInclusive={isTaxInclusive}
          flatShippingRate={flatShippingRate}
          freeShippingThreshold={freeShippingThreshold}
          storefrontAccentColor={storefrontAccentColor}
          storefrontFontPreset={storefrontFontPreset}
          storefrontThemePreset={storefrontThemePreset}
          storefrontConfig={storefrontConfig}
        />
      )}
    </AnimatePresence>

    {/* ONBOARD NEW BAND CONTRACT MODAL */}
    <LabelOnboardBandModal
      isOpen={isOnboardModalOpen}
      onClose={() => {
        setIsOnboardModalOpen(false);
        setOnboardBandDraft(null);
      }}
      onSubmitContract={handleOnboardBandContract}
      parentLabelName={labelDisplayName}
      subImprints={Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : []}
      defaultPhysicalSplit={userProfile.label_default_contract_split ?? 50}
      initialDraft={onboardBandDraft}
    />

    {/* SYNC FROM BAND DISCOGRAPHY SELECTIVE PICKER MODAL */}
    <LabelSyncDiscographyModal
      isOpen={syncDiscographyModalState.isOpen}
      onClose={() => setSyncDiscographyModalState({ isOpen: false })}
      userProfile={userProfile}
      labelId={effectiveLabelId}
      parentLabelName={labelDisplayName}
      subImprints={Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : []}
      rosterBands={labelRosterData}
      initialBandId={syncDiscographyModalState.bandId}
      catalogReleases={catalogReleases}
      postOnboardContext={syncDiscographyModalState.postOnboardContext || null}
      onReleasesImported={handleReleasesImportedFromDiscography}
      showLocalToast={showLocalToast}
    />

    {/* BAND DEAL TERMS & ASSET VAULT DRAWER MODAL (FULL COMMAND) */}
    <LabelBandAssetVaultModal
      band={activeVaultBand}
      parentLabelName={labelDisplayName}
      subImprints={Array.isArray(userProfile.label_sub_labels) ? userProfile.label_sub_labels : []}
      initialTab={activeVaultTab}
      onClose={() => setActiveVaultBand(null)}
      onSave={handleSaveBandDealAndVault}
      onOpenCatalog={handleJumpToBandCatalog}
      onOpenThread={handleOpenBandMessageThread}
    />

    {/* PING BAND MODAL */}
    <LabelPingBandModal
      activePingBand={activePingBand}
      onClose={() => setActivePingBand(null)}
      onSubmit={handlePingBandSubmit}
      pingMessage={pingMessage}
      setPingMessage={setPingMessage}
    />

    {/* SHIP ROAD STOCK MODAL */}
    <LabelShipRoadStockModal
      activeShipRoadStockBand={activeShipRoadStockBand}
      onClose={() => setActiveShipRoadStockBand(null)}
      onSubmit={handleShipRoadStockSubmit}
      shipRoadStockType={shipRoadStockType}
      setShipRoadStockType={setShipRoadStockType}
      shipRoadStockQty={shipRoadStockQty}
      setShipRoadStockQty={setShipRoadStockQty}
    />

    {/* RE-AUDIT SPLIT PERCENT MODAL */}
    <LabelReAuditSplitModal
      activeReAuditBand={activeReAuditBand}
      onClose={() => setActiveReAuditBand(null)}
      onSubmit={handleReAuditSubmit}
      newPhysicalSplit={newPhysicalSplit}
      setNewPhysicalSplit={setNewPhysicalSplit}
      newDigitalSplit={newDigitalSplit}
      setNewDigitalSplit={setNewDigitalSplit}
    />

    {/* MERCH PRODUCTION INTAKE MODAL */}
    <LabelMerchIntakeModal
      isOpen={isMerchIntakeOpen}
      onClose={() => setIsMerchIntakeOpen(false)}
      merchIntakeForm={merchIntakeForm}
      setMerchIntakeForm={setMerchIntakeForm}
      showLocalToast={showLocalToast}
      onRecordIntake={handleMerchIntakeRecord}
    />

    {/* WAREHOUSE RESTOCK TO BAND MODAL */}
    <LabelWarehouseRestockModal
      activeRestockBand={activeRestockBand}
      onClose={() => setActiveRestockBand(null)}
      onSubmit={handleWarehouseRestockSubmit}
      selectedRestockItemId={selectedRestockItemId}
      setSelectedRestockItemId={setSelectedRestockItemId}
      selectedRestockFormat={selectedRestockFormat}
      setSelectedRestockFormat={setSelectedRestockFormat}
      restockQty={restockQty}
      setRestockQty={setRestockQty}
      catalogReleases={catalogReleases}
      catalogApparel={catalogApparel}
    />

    {/* LABEL MOCK OAUTH MODAL OVERLAY */}
    <LabelOAuthModal
      labelOAuthProcessor={labelOAuthProcessor}
      setLabelOAuthProcessor={setLabelOAuthProcessor}
      labelOAuthStep={labelOAuthStep}
      setLabelOAuthStep={setLabelOAuthStep}
      userProfile={userProfile}
      setUserProfile={setUserProfile}
      showLocalToast={showLocalToast}
    />

    {/* OFFICIAL PER-BAND ROYALTY STATEMENT MODAL */}
    <LabelRoyaltyStatementModal
      band={statementBand}
      labelName={labelDisplayName}
      labelLogoUrl={userProfile.label_avatar}
      labelLegalEntity={userProfile.label_legal_entity_type}
      labelHeadquarters={userProfile.label_headquarters}
      labelEin={userProfile.label_tax_registration_number}
      currency={labelCurrency}
      transactions={transactions}
      showLocalToast={showLocalToast}
      onClose={() => setStatementBand(null)}
    />

    {/* FLOATING CYBERPUNK QUICK-COMMAND ACTION BAR (+ QUICK OPS) */}
    {!isPosMode && activeTab !== 'SOCIAL' && (
      <div className="fixed bottom-5 right-4 sm:bottom-6 sm:right-6 z-40 flex flex-col items-end gap-2">
        <AnimatePresence>
          {isQuickOpsOpen && (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px]"
                onClick={() => setIsQuickOpsOpen(false)}
              />
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                transition={{ duration: 0.16 }}
                className="relative z-40 w-60 bg-[#090b0e]/95 border border-[#f97316]/60 rounded-2xl p-2 shadow-[0_0_32px_rgba(249,115,22,0.28)] space-y-1 font-mono"
              >
                <div className="px-2.5 py-1.5 border-b border-zinc-900 flex items-center justify-between">
                  <span className="text-[9.5px] font-black text-[#f97316] uppercase tracking-widest flex items-center gap-1.5">
                    <Zap className="w-3 h-3" /> Quick Command Ops
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsQuickOpsOpen(false)}
                    aria-label="Close quick ops"
                    className="text-zinc-500 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {[
                  {
                    label: 'Onboard Band',
                    icon: Users,
                    action: () => {
                      setActiveTab('ROSTER');
                      setSubTab('roster');
                      setIsOnboardModalOpen(true);
                    },
                  },
                  {
                    label: 'Add Catalog Release',
                    icon: Disc,
                    action: () => {
                      setActiveTab('CATALOG');
                      setSubTab('releases');
                    },
                  },
                  {
                    label: 'Log Income / Expense',
                    icon: DollarSign,
                    action: () => {
                      setActiveTab('FINANCE');
                      setSubTab('royalties');
                    },
                  },
                  {
                    label: 'Open Festival POS',
                    icon: ShoppingBag,
                    action: () => {
                      setIsPosMode(true);
                    },
                  },
                  {
                    label: 'Message Center',
                    icon: MessageSquare,
                    action: () => {
                      setIsInboxOpen(true);
                      setInboxSubTab('conversations');
                    },
                  },
                ].map((op) => {
                  const OpIcon = op.icon;
                  return (
                    <button
                      key={op.label}
                      type="button"
                      onClick={() => {
                        setIsQuickOpsOpen(false);
                        op.action();
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-black/70 hover:bg-[#f97316]/15 border border-zinc-900 hover:border-[#f97316]/50 text-zinc-200 hover:text-white text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-2.5 transition-all cursor-pointer text-left"
                    >
                      <OpIcon className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                      <span>{op.label}</span>
                    </button>
                  );
                })}
              </motion.div>
            </>
          )}
        </AnimatePresence>

        <button
          type="button"
          onClick={() => setIsQuickOpsOpen((prev) => !prev)}
          aria-label="Toggle Quick Command Operations"
          className={`relative z-40 h-12 px-4 rounded-full border font-mono text-[10.5px] font-black uppercase tracking-widest inline-flex items-center gap-2 transition-all cursor-pointer active:scale-95 ${
            isQuickOpsOpen
              ? 'bg-zinc-950 text-[#f97316] border-[#f97316] shadow-[0_0_24px_rgba(249,115,22,0.5)]'
              : 'bg-[#f97316] hover:bg-orange-400 text-black border-amber-300/80 shadow-[0_0_24px_rgba(249,115,22,0.55)]'
          }`}
        >
          <Plus className={`w-4 h-4 transition-transform duration-200 ${isQuickOpsOpen ? 'rotate-45' : ''}`} />
          <span className="hidden sm:inline">Quick Ops</span>
        </button>
      </div>
    )}

    </div>
  );
}
