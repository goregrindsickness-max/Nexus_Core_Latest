import { SocialThemeShell } from "./SocialThemeShell";
import { FeedViewRouter } from "./FeedViewRouter";
import { FeedLoadingSkeleton } from "./feed/FeedLoadingSkeleton";
import {
  ProfileCommandBar,
  PostComposerTrigger,
  ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST,
  UpcomingShowsCarousel,
} from "../feed";
import {
  getEffectiveFestivalName,
  isMultiDayFestivalShow,
} from "../../utils/festivalDisplayHelpers";
import { resolveActivePersona } from "./utils/personaResolution";
import { useTapePlayer } from "./hooks/useTapePlayer";
import { useSocialFollowsAndProfiles } from "./hooks/useSocialFollowsAndProfiles";
import { useSocialMarketplaceState } from "./hooks/useSocialMarketplaceState";
import { useSocialAdminState } from "./hooks/useSocialAdminState";
import { useSocialClipsState } from "./hooks/useSocialClipsState";
import { useSocialStoriesState } from "./hooks/useSocialStoriesState";
import { useSocialFeedSync } from "./hooks/useSocialFeedSync";
import { filterAndDeduplicateNotifications } from "./utils/notificationUtils";
import { deduplicateStorefrontItems, isPhysicalMediaItem } from '../../services/shopCommerceService';
import { getAvatarBorderColorClass, getRoleBorderAndGlowClass, compressImage, isValidUUID, isValidUUIDLocal } from './utils/socialUtils';
import {
  SHOW_LIST_COLUMNS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
} from '../../lib/supabaseQueryCache';
import { useShowsStore } from '../../store/useShowsStore';
import { useNotificationStore } from '../../store/useNotificationStore';
import { useModalStore } from '../../store/useModalStore';
import { generateDeterministicUUID } from './follows/followService';
import { fanTheme, royalBlueTheme, getSocialTheme } from './utils/themeUtils';
import { useSocialPortalRole } from './hooks/useSocialPortalRole';
import { SocialRoleProvider } from './context/SocialRoleContext';
import { useDoubleTapReaction } from './hooks/useDoubleTapReaction';
import { FloatingReactionOverlay } from './FloatingReactionOverlay';
import { useFeedLocalCache } from './hooks/useFeedLocalCache';
import { useSocialFeedState, getYouTubeId } from './hooks/useSocialFeedState';
import { useSocialFeedActions } from './hooks/useSocialFeedActions';
import {
  resolveBandLogo,
  resolveBandCover,
  resolveBandHandle,
  resolveBandName,
  resolveBandBio,
  resolveBandLocation,
  resolveCreativeName,
  resolveCreativeHandle,
  resolveCreativeLogo,
  resolveCreativeCover,
  resolveCreativeBio,
  resolveCreativeLocation,
  resolveEffectiveAvatar,
  resolveEffectiveCover,
  resolvePromoterName,
  resolvePromoterHandle,
  resolvePromoterLogo,
  resolvePromoterCover,
  resolvePromoterBio,
  resolvePromoterLocation,
  resolveLabelLogo,
  resolveLabelCover,
  isLabelAvatarUrl,
  isLabelCoverUrl,
  isPromoterAvatarUrl,
  isPromoterCoverUrl,
  isCreativeAvatarUrl,
  isCreativeCoverUrl,
  isFallbackPersonalCover,
  MIGUEL_DEFAULT_AVATAR
} from '../../utils/bandProfileUtils';
import {
  loadDiscoverProfilesCache,
  saveDiscoverProfilesCache,
  loadProfileLocalStorageCache,
  loadProfileIndexedDBCache
} from './utils/feedCacheUtils';
import { resolveActiveUserId, syncPostToSupabase, generateUUID } from './utils/postSyncUtils';
import { mergePostWithReactions } from './utils/reactionStore';
import { useSocialProfileState } from './hooks/useSocialProfileState';
import { FeedTopHeader } from './navigation/FeedTopHeader';
import { FloatingCartBubble } from './FloatingCartBubble';
import { formatTimeAgo, isPastShowDate, getShowTicketTiers } from '../../utils/socialFeedUtils';
import {
  isShowEmbargoedOrDraft,
  parseShowExtraNotes,
  getEffectiveShowEndDate,
  isShowPastOrEnded,
  formatShowDateRange,
  formatShowCityLabel,
} from '../../utils/showDisplayUtils';
import { isValidStorageOrImageUrl } from '../../services/storageService';
import {
  isAudioAssetFilename,
  isImageAssetUrl,
  detectAudioSourceType,
  matchVaultFileToTrack,
  normalizeCatalogTitleKey,
  parseVaultFilenameMetadata,
} from '../../utils/audioVaultCatalog';
import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { MapPin, Calendar, Clock, ArrowRight, ArrowLeft, Share2, Flame, Zap, Check,
  CheckCircle, X, Tag, ShoppingCart, Ticket, Briefcase, Volume2, VolumeX, Shield, MessageSquare, MessageCircle, Repeat, TrendingUp, Image, Home, Bell, Settings, Search, User, CreditCard, Crown, Library, Users, PlayCircle, Youtube, Wifi, WifiOff, Database, AlertTriangle, Lock, Unlock, Trash2, Plus, Minus, RefreshCw, ArrowUp, ArrowDown, Edit2, FileUp, Folder, Heart, Send, Award, UserPlus, UserCheck,
   Music, Activity, Disc, Play, Pause, Square, SkipBack, SkipForward, Link as LinkIcon, Network, Pin as PinIcon, Image as ImageIcon, Upload, Compass, MoreVertical, LayoutGrid, ArrowUpRight, Menu, LogOut, ChevronRight, ChevronDown, ChevronUp, Filter, ShoppingBag, PauseCircle, FastForward, Rewind, Maximize2, Star, Globe, Fingerprint, Box, Hash, Mic, Settings2, SlidersHorizontal, Info, Phone, FileText, BellOff, Users as UsersGroup, Archive, Download, EyeOff, ShieldAlert, UserMinus, Sparkles, PlaySquare, Radio, Video, Camera, Smile, ThumbsUp, CornerUpLeft , Palette, DollarSign, MinusCircle, Slash, Eye, Shirt} from 'lucide-react';
import { BAND_PORTAL_BILLING } from '../../config/billingMatrix';
import { PLATFORM_TRANSACTION_FEES } from '../../constants/fees';
import { profileStore, showsStore, socialFeedStore } from '../../utils/indexedDB';
import {
  getEgressCircuitBreakerSnapshot,
  isCircuitBreakerOrQuotaError,
  isEgressCircuitBreakerActive,
  isSupabaseQuotaRestrictedError,
} from '../../lib/egressCircuitBreaker';
import { isTransientUpstreamError } from '../../services/offlineSyncService';
import { supabase } from '../../lib/supabaseClient';
import { getSupabase, ensureValidSupabaseAuthSession, subscribeToTable, executeWithSchemaResilience, uploadBase64ToStorage, createShopMerchItem, sanitizeMicroGenres, formatBandLocation, sanitizeShowForDb, ensureUUID } from '../../supabase';
import { normalizeLoadedProfile } from '../../services/profileService';
import { syncCommunityShowToCloud, reconcilePendingCommunityShows, RETIRED_CLEANUP_SHOW_ID_SET } from '../../services/communityShowSyncService';
import {
  BAND_CARD_COLUMNS,
  BAND_DETAIL_COLUMNS,
  CREATIVE_CARD_COLUMNS,
  LABEL_CARD_COLUMNS,
  PROMOTER_CARD_COLUMNS,
  VENUE_BASE_COLUMNS,
  VENUE_CARD_COLUMNS,
  fetchCachedShowsList,
  getLastShowsLoadError,
  fetchCachedBandsDirectory,
  fetchCachedFollowCounts,
  fetchCachedNexusEvents,
  fetchCachedNexusSetlists,
  hasAuthenticatedSupabaseSession,
  batchResolveBandsAndProfilesByName,
  selectProfilesSafe,
} from '../../lib/supabaseQueryCache';
import { fetchReleasesFromDatabase } from '../../services/releasesService';
import { uploadFeedMedia } from '../../lib/storage';
import { communityBandManager, pickBestBandImage, isGorgasmBand, GORGASM_OFFICIAL_LOGO } from '../../lib/communityBands';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME, getScopedFollowsMap, isEntityTargetObject } from '../../utils/followSyncService';
import {
  resolveFollowTargetUuid,
  resolveProfileEntityCategory,
  isPersonalProfileTarget,
  normalizeUuid,
} from '../../utils/profileTimelineAndFollows';
import { hasRegisteredWorkspace } from '../../types';
import { tourPackageManager } from '../../lib/tourPackageManager';
import { upsertVenueStubFromShow, isPlaceholderVenueNameClient } from '../../services/venueStubService';
import { MASTER_GENRES } from '../../constants/genres';
import MarqueeText from '../MarqueeText';
import { getProfileGlowInfo } from '../../utils/profileGlow';
import { triggerPictureViewer } from '../../utils/avatarPopupEvents';
import { formatTimeTo12Hour } from '../../lib/timeUtils';
import { formatLocationDisplay } from '../../constants/location';
import { PROFILE_REGISTRY, isMiguelNameOrProfile } from './utils/profileUtils';
import { registerBackHandler } from '../../utils/swipeBackRegistry';
import { consumePendingShowDeepLink, peekPendingDmThread } from '../../lib/pushClient';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const FeedSideDrawers = lazyWithRetry(() =>
  import('./navigation/FeedSideDrawers').then((m) => ({ default: m.FeedSideDrawers }))
);
const SocialModalsOverlay = lazyWithRetry(() =>
  import('./modals/SocialModalsOverlay').then((m) => ({ default: m.SocialModalsOverlay }))
);
const StoryViewerModal = lazyWithRetry(() =>
  import('./modals/StoryViewerModal').then((m) => ({ default: m.StoryViewerModal }))
);
const PromoterArchivesModal = lazyWithRetry(() => import('./modals/PromoterArchivesModal'));
const CreateCommunityShowModal = lazyWithRetry(() => import('./modals/CreateCommunityShowModal'));
import { DEFAULT_LABEL_POSTS, DEFAULT_INBOUND_INQUIRIES } from '../../data/mockSocialData';
import { handleMarkAllAsRead } from '../../lib/chat';
import { useNexusMessaging } from '../messaging/useNexusMessaging';
import {
  GENRE_REACTION_MATRICES,
  roleTheme,
  type FeedItem,
  mockLiveTonight,
  bandSetlists,
  mockInAppSongs,
  mockFeed,
  ROSTER_CATALOGS
} from '../../data/socialFeedMockData';
import { playAmbientMetalDrone as playAmbientMetalDroneEngine } from '../../utils/audioEngine';
import { formatCleanLocation } from '../../utils/bandProfileUtils';
import {
  isAudioUrl,
  getCollectionsTrackDuration,
  enrichTicketData,
  compressImageInSocialFeed,
  getEmbedUrl,
  extractUUID,
  getAvatarForName,
  getWorkspaceBorderColorClass,
  getChatThreadBorderClass
} from '../../utils/socialFeedUtils';

// Re-export constants/utilities and types for backward compatibility
export { isAudioUrl, GENRE_REACTION_MATRICES, roleTheme, type FeedItem };
import { DEFAULT_USER_ENDORSEMENTS } from './feed/universalFeedConstants';

export function UniversalSocialFeed({
 
  userProfile, 
  setUserProfile,
  activeBand,
  activeBandId,
  setActiveBandId,
  onLogout, 
  onUpgradeToPro, 
  triggerNotification, 
  portalRole: propPortalRole = 'industry_pro', 
  onBack, 
  onNavigateToWarehouse,
  activeClearanceLevel,
  setActiveClearanceLevel,
  bands,
  setBands,
  bandJoinRequests,
  setBandJoinRequests,
  isEmbedded: isPropEmbedded,
  onNavigateToTab,
  setActiveTab: propSetActiveTab,
  setDashboardV2ActiveNav,
  dashboardV2ActiveNav,
  shows: propShows,
  setShows: propSetShows
}: any) {
  const portalRoleState = useSocialPortalRole({
    initialRole: propPortalRole,
    userProfile
  });
  const {
    portalRole,
    setPortalRole,
    roleMenuOpen,
    setRoleMenuOpen,
    isProfessional,
    activeRoleTheme,
    currentTheme,
    dataTheme,
    switchRole
  } = portalRoleState;

  const isEmbedded = isPropEmbedded === true;

  const handleLogout = () => {
    if (typeof onLogout === 'function') {
      onLogout();
      return;
    }
    try {
      localStorage.removeItem('nexus_core_user_profile');
    } catch (_) {}
    setUserProfile?.(null);
    window.location.reload();
  };
  const { feed, setFeed, _setFeed, loadMoreFeedPosts, hasMoreFeed, isLoadingMoreFeed } = useFeedLocalCache({
    portalRole,
    userProfile,
    activeBand,
    activeBandId,
    defaultFeed: mockFeed
  });
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [labelPosts, setLabelPosts] = useState<any[]>(() => DEFAULT_LABEL_POSTS.map(p => mergePostWithReactions(p, userProfile?.id)));
  const [liveEvents, setLiveEvents] = useState<any[]>(() => {
    try {
      const rawDel = localStorage.getItem('nexus_deleted_community_shows');
      const delList: string[] = rawDel ? JSON.parse(rawDel) : [];
      const delSet = new Set(delList.map(s => String(s).toLowerCase().trim()));
      return mockLiveTonight.filter(g => {
        if (isShowPastOrEnded(g) || g.id === '5c8a0bc3-aff4-491f-9693-d3ca3ed406ee' || (String(g.headliner || '').toLowerCase().includes('vader') && String(g.date || '').includes('2026-09-24'))) {
          return false;
        }
        const gId = String(g.id || '').toLowerCase().trim();
        const gSig = `${String(g.headliner || '').toLowerCase().trim()}__${String(g.date || '').toLowerCase().trim()}`;
        return !delSet.has(gId) && !delSet.has(gSig);
      });
    } catch {
      return mockLiveTonight.filter(g => !isShowPastOrEnded(g));
    }
  });
  const [liveSetlists, setLiveSetlists] = useState<Record<string, string[]>>(bandSetlists);
  const [showsLoadError, setShowsLoadError] = useState<string | null>(null);
  const lastAuthUserIdRef = useRef<string | null>(userProfile?.id || null);
  const [venueMessages, setVenueMessages] = useState<any[]>([]);
  const [venueMessageInput, setVenueMessageInput] = useState('');
  const [registeringPortalKey, setRegisteringPortalKey] = useState<string | null>(null);
  const [regWorkspaceName, setRegWorkspaceName] = useState('');
  const [regWorkspaceHandle, setRegWorkspaceHandle] = useState('');
  const [regWorkspaceLogo, setRegWorkspaceLogo] = useState('');

  const resolvedActiveBand = useMemo(() => {
    if (activeBand && (activeBand.name || activeBand.id)) {
      return {
        ...activeBand,
        name: resolveBandName(activeBand, userProfile),
        logo_url: resolveBandLogo(activeBand, userProfile),
        cover_url: resolveBandCover(activeBand, userProfile),
        custom_slug: resolveBandHandle(activeBand, userProfile)
      };
    }
    if (Array.isArray(bands) && bands.length > 0) {
      const found = bands.find((b: any) => b.id === activeBandId) || bands[0];
      return {
        ...found,
        name: resolveBandName(found, userProfile),
        logo_url: resolveBandLogo(found, userProfile),
        cover_url: resolveBandCover(found, userProfile),
        custom_slug: resolveBandHandle(found, userProfile)
      };
    }
    try {
      const cached = localStorage.getItem('nexus_active_band');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (parsed.name || parsed.id)) {
          return {
            ...parsed,
            name: resolveBandName(parsed, userProfile),
            logo_url: resolveBandLogo(parsed, userProfile),
            cover_url: resolveBandCover(parsed, userProfile),
            custom_slug: resolveBandHandle(parsed, userProfile)
          };
        }
      }
    } catch (_) {}
    return {
      id: userProfile?.band_id || 'band:active',
      name: resolveBandName(null, userProfile),
      logo_url: resolveBandLogo(null, userProfile),
      cover_url: resolveBandCover(null, userProfile),
      custom_slug: resolveBandHandle(null, userProfile),
      owner_id: userProfile?.id
    };
  }, [activeBand, bands, activeBandId, userProfile]);

  const effectiveBands = useMemo(() => {
    if (Array.isArray(bands) && bands.length > 0) return bands;
    if (resolvedActiveBand) return [resolvedActiveBand];
    if (activeBand) return [activeBand];
    return [];
  }, [bands, resolvedActiveBand, activeBand]);

  const [expandedTours, setExpandedTours] = useState<Record<string, boolean>>({});
  const [playingVideos, setPlayingVideos] = useState<Record<string, boolean>>({});
  const [bottomSheetOpen, setBottomSheetOpen] = useState(false);
  const [boostMenuPostId, setBoostMenuPostId] = useState<string | null>(null);
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);

  // Gesture & Double-Tap Reaction Engine via useDoubleTapReaction
  const {
    traysHiddenOnMobile,
    setTraysHiddenOnMobile,
    particles,
    triggerParticleReaction,
    handleDoubleTapToggle,
    clearParticles
  } = useDoubleTapReaction({
    triggerNotification,
    genreKey: 'metal'
  });
  const [showSettings, setShowSettings] = useState(false);
  const [drawerCurrentView, setDrawerCurrentView] = useState<string>('root');

  useEffect(() => {
    const handleOpenProfileSettings = () => {
      setDrawerCurrentView('profile');
      setLeftDrawerOpen(true);
    };
    window.addEventListener('nexus:open-profile-settings', handleOpenProfileSettings);
    return () => {
      window.removeEventListener('nexus:open-profile-settings', handleOpenProfileSettings);
    };
  }, []);
  const [followingActiveTab, setFollowingActiveTab] = useState<'bands' | 'venues' | 'creatives' | 'labels' | 'friends'>('bands');
  const [followingSearchQuery, setFollowingSearchQuery] = useState('');
  const [selectedGigOnMap, setSelectedGigOnMap] = useState<any>(null);
  const [showMapModal, setShowMapModal] = useState(false);
  const [showPromoterArchivesModal, setShowPromoterArchivesModal] = useState(false);
  const [mapRadius, setMapRadius] = useState<number>(25);
  const [isLoading, setIsLoading] = useState(true);
  const [rosterExpanded, setRosterExpanded] = useState(false);
  const [selectedLabelBand, setSelectedLabelBand] = useState('Devourment');
  const [showLabelEpkModal, setShowLabelEpkModal] = useState(false);
  const [isCommunityShowModalOpen, setIsCommunityShowModalOpen] = useState(false);
  const [editingCommunityShow, setEditingCommunityShow] = useState<any | null>(null);
  const [activeFeedCategoryFilter, setActiveFeedCategoryFilter] = useState<string>('all');

  const handleCommunityShowSubmit = async (payload: any) => {
    if (payload?._isBatch) {
      setIsCommunityShowModalOpen(false);
      setEditingCommunityShow(null);
      fetchEventsAndSetlists();
      return;
    }

    let currentUserId = userProfile?.id;
    if (!currentUserId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentUserId)) {
      try {
        const sb = getSupabase();
        if (sb) {
          const authUser = (await sb.auth.getUser()).data.user;
          if (authUser?.id) {
            currentUserId = authUser.id;
          }
        }
      } catch (_) {}
    }
    if (!currentUserId) {
      currentUserId = userProfile?.role === 'fan' ? '00000000-0000-4000-a000-000000000001' : '00000000-0000-4000-a000-000000000000';
    }

    const showId = ensureUUID(payload.id || ('sh_comm_' + Math.random().toString(36).substring(2, 9)));
    const timestamp = payload.created_at || new Date().toISOString();

    const headlinerVal = payload.headliner || payload.name || 'Live Show';
    const resolvedEndDate = getEffectiveShowEndDate(payload);
    const resolvedFestivalName = getEffectiveFestivalName(payload);
    const isMultiDayFestival = isMultiDayFestivalShow({
      ...payload,
      end_date: resolvedEndDate,
      festival_name: resolvedFestivalName || payload.festival_name,
    });
    const inputTitle = isMultiDayFestival && resolvedFestivalName
      ? resolvedFestivalName
      : (payload.show_name || payload.festival_name || payload.title || payload.name || payload.headliner);
    const finalShowName = inputTitle || `${headlinerVal} Live`;

    const rawVenueName = String(payload.venue_name || payload.venue || '').trim();
    const rawVenueCity = String(payload.city || '').trim();

    let resolvedVenueId: string | undefined = payload.venue_id || undefined;
    let resolvedVenueSource: string | undefined = payload.venue_source || undefined;
    let stubCreatedForShow = false;

    if (rawVenueName && rawVenueCity && !isPlaceholderVenueNameClient(rawVenueName)) {
      try {
        const stubRes = await upsertVenueStubFromShow(
          {
            venue_name: rawVenueName,
            city: rawVenueCity,
            state_province: payload.state_province || payload.state,
            country: payload.country,
            venue_address: payload.venue_address,
            capacity: payload.capacity,
            venue_id: payload.venue_id,
          },
          {
            userId: currentUserId,
            source: 'community_show_seed',
          }
        );
        if (stubRes.venueId) {
          resolvedVenueId = stubRes.venueId;
          resolvedVenueSource = stubRes.created ? 'auto-stubbed' : 'matched-blackbook';
          stubCreatedForShow = stubRes.created;
        }
      } catch (stubErr) {
        console.warn('[UniversalSocialFeed] Venue check-or-stub warning:', stubErr);
      }
    }

    const newShow: any = {
      id: showId,
      created_at: timestamp,
      creator_id: ensureUUID(currentUserId),
      name: finalShowName,
      show_name: finalShowName,
      headliner: headlinerVal,
      festival_name: resolvedFestivalName || payload.festival_name || payload.tour_name || payload.tourTitle || payload.tour_title,
      tour_name: payload.tour_name || resolvedFestivalName || payload.festival_name || payload.tourTitle || payload.tour_title,
      date: payload.date,
      show_date: payload.show_date || payload.date,
      ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
      status: payload.status || 'Active',
      visibility: payload.visibility || 'announced',
      is_published: payload.is_published ?? true,
      publication_status: payload.publication_status || 'public_announced',
      guarantee_amount: payload.guarantee_amount || payload.revenue || 0,
      show_type: payload.show_type || 'headliner',
      venue_name: payload.venue_name || payload.venue || 'Live Venue',
      venue_address: payload.venue_address || undefined,
      venue: payload.venue || payload.venue_name || 'Live Venue',
      venue_id: resolvedVenueId,
      venue_source: resolvedVenueSource,
      capacity: payload.capacity,
      venue_capacity: payload.capacity,
      expected_attendance: payload.capacity || payload.expected_attendance,
      city: payload.city,
      state_province: payload.state_province,
      country: payload.country,
      doors_time: payload.doors_time,
      set_time: payload.set_time,
      day_of_show_price: payload.day_of_show_price,
      presale_price: payload.presale_price,
      age_restriction: payload.age_restriction,
      age: payload.age || payload.age_restriction,
      safety_code: payload.safety_code,
      price: payload.price,
      ticket_price: payload.ticket_price,
      ticket_tiers: getShowTicketTiers(payload),
      additional_notes: payload.additional_notes,
      is_community_submitted: true,
      band_id: payload.band_id || 'community_hub',
      external_ticket_url: payload.external_ticket_url,
      ticket_url: payload.ticket_url || payload.external_ticket_url,
      flyer_url: payload.flyer_url,
      support_lineup: payload.support_lineup,
      support_bands: payload.support_bands,
      is_time_24h: payload.is_time_24h
    };

    let localStorageShowsMap: any = {};
    try {
      const existing = localStorage.getItem('nexus_core_shows_extended');
      if (existing) localStorageShowsMap = JSON.parse(existing);

      const headlinerNorm = String(headlinerVal).toLowerCase().trim();
      const dateNorm = String(newShow.date || newShow.show_date || '').trim();

      // Clean up previous temporary or stale keys for this same show
      const oldId = editingCommunityShow?.id || payload.id;
      if (oldId && oldId !== showId) {
        delete localStorageShowsMap[oldId];
        try {
          const rawDel = localStorage.getItem('nexus_deleted_community_shows');
          const delList: string[] = rawDel ? JSON.parse(rawDel) : [];
          if (!delList.includes(oldId)) delList.push(oldId);
          localStorage.setItem('nexus_deleted_community_shows', JSON.stringify(delList));

          const sb = getSupabase();
          if (sb) {
            (async () => {
              try {
                await sb.from('shows').delete().eq('id', oldId);
              } catch (_) {}
            })();
          }
        } catch (_) {}
      }

      Object.keys(localStorageShowsMap).forEach(key => {
        const item = localStorageShowsMap[key];
        if (key === payload.id || key === showId || key === oldId) {
          delete localStorageShowsMap[key];
        } else if (item) {
          const itemHeadliner = String(item.headliner || item.name || '').toLowerCase().trim();
          const itemDate = String(item.date || item.show_date || '').trim();
          if (itemHeadliner && dateNorm && itemHeadliner === headlinerNorm && itemDate === dateNorm) {
            delete localStorageShowsMap[key];
          }
        }
      });

      localStorageShowsMap[showId] = { ...newShow, _pendingCloudSync: true };
      localStorage.setItem('nexus_core_shows_extended', JSON.stringify(localStorageShowsMap));

      // Record in user's created shows cache
      const rawCreated = localStorage.getItem('nexus_created_show_ids');
      const createdList: string[] = rawCreated ? JSON.parse(rawCreated) : [];
      if (!createdList.includes(showId)) {
        createdList.push(showId);
        localStorage.setItem('nexus_created_show_ids', JSON.stringify(createdList));
      }

      // Remove from deleted blacklist if recreating
      const rawDeleted = localStorage.getItem('nexus_deleted_community_shows');
      if (rawDeleted) {
        const delList: string[] = JSON.parse(rawDeleted);
        const sig = `${headlinerNorm}__${dateNorm.toLowerCase()}`;
        const filteredDel = delList.filter(item => item !== showId && item !== sig);
        localStorage.setItem('nexus_deleted_community_shows', JSON.stringify(filteredDel));
      }
    } catch (_) {}

    const syncResult = await syncCommunityShowToCloud(newShow, {
      userProfileId: currentUserId,
      skipVenueStub: true,
    });

    const stubNote = stubCreatedForShow
      ? ` Added "${rawVenueName}" stub to Black Book — edit details anytime via Edit Place.`
      : '';

    if (syncResult.synced) {
      console.log('Supabase community show synced successfully:', showId);
      triggerNotification?.(
        editingCommunityShow
          ? `✏️ Community show "${newShow.name}" updated & synced to Supabase!${stubNote}`
          : `🌍 Community show "${newShow.name}" posted & synced to Supabase!${stubNote}`
      );
    } else {
      console.warn('Supabase community show queued for retry:', syncResult.error);
      const reason = syncResult.error?.code === 'AUTH_REQUIRED'
        ? 'Sign in to publish globally'
        : (syncResult.error?.message || 'Saved locally & queued for cloud sync');
      triggerNotification?.(`⚠️ "${newShow.name}" saved locally & queued for cloud sync (${reason}).${stubNote}`);
    }

    setIsCommunityShowModalOpen(false);
    setEditingCommunityShow(null);

    try {
      const formattedDoors = newShow.doors_time ? formatTimeTo12Hour(newShow.doors_time) : '';
      const doorsDisplay = formattedDoors 
        ? (String(formattedDoors).toLowerCase().includes('door') ? formattedDoors : `Doors ${formattedDoors}`)
        : (newShow.set_time ? `Set ${formatTimeTo12Hour(newShow.set_time)}` : 'Doors 7:30 PM');

      const newGig = {
        ...newShow,
        id: showId,
        venue: newShow.venue || newShow.venue_name || 'Underground Venue',
        venue_name: newShow.venue_name || newShow.venue || 'Underground Venue',
        venue_address: newShow.venue_address || undefined,
        capacity: newShow.capacity,
        venue_capacity: newShow.capacity,
        headliner: newShow.headliner || newShow.name || 'Live Show',
        time: doorsDisplay,
        date: formatShowDateRange(newShow.date, resolvedEndDate) || newShow.date || 'Upcoming',
        rawDate: newShow.date || newShow.show_date,
        ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
        city: newShow.city,
        state_province: newShow.state_province,
        country: newShow.country,
        distance: undefined,
        price: newShow.price || (newShow.external_ticket_url ? 'External Tickets' : 'Free / Crowdsourced'),
        isFollowed: false,
        is_community_submitted: true,
        external_ticket_url: newShow.external_ticket_url,
        ticket_url: newShow.ticket_url,
        ticketsAvailable: true,
        ticketStatus: 'active'
      };
      setLiveEvents(prev => {
        const normNewHeadliner = String(newGig.headliner || '').toLowerCase().trim();
        const normNewDate = String(newGig.rawDate || newGig.date || '').toLowerCase().trim();
        const filtered = prev.filter(g => {
          if (g.id === showId || g.id === payload.id) return false;
          const gHeadliner = String(g.headliner || (g as any).name || '').toLowerCase().trim();
          const gDate = String((g as any).rawDate || g.date || '').toLowerCase().trim();
          if (gHeadliner && normNewDate && gHeadliner === normNewHeadliner && gDate === normNewDate) return false;
          return true;
        });
        return [newGig, ...filtered];
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('COMMUNITY_SHOWS_UPDATED'));
      }
    } catch (_) {}
  };

  // Permanently delete an upcoming show from state, localStorage, and Supabase database
  const handleDeleteUpcomingShowPermanently = async (gig: any) => {
    if (!gig) return;

    const showId = String(gig.id || '').trim();
    const headlinerVal = String(gig.headliner || gig.name || gig.show_name || '').trim();
    const dateVal = String(gig.rawDate || gig.date || gig.show_date || '').trim();
    const headlinerNorm = headlinerVal.toLowerCase().trim();
    const dateNorm = dateVal.toLowerCase().trim();
    const sig = `${headlinerNorm}__${dateNorm}`;

    // 1. Instantly remove from React in-memory state
    setLiveEvents(prev => prev.filter(g => {
      if (showId && g.id === showId) return false;
      const gH = String(g.headliner || (g as any).name || '').toLowerCase().trim();
      const gD = String((g as any).rawDate || g.date || (g as any).show_date || '').toLowerCase().trim();
      if (headlinerNorm && dateNorm && gH === headlinerNorm && gD === dateNorm) return false;
      return true;
    }));

    // 2. Add to persistent blacklist in localStorage so it never resurrects upon refresh
    try {
      const rawDeleted = localStorage.getItem('nexus_deleted_community_shows');
      const deletedList: string[] = rawDeleted ? JSON.parse(rawDeleted) : [];
      if (showId && !deletedList.includes(showId)) deletedList.push(showId);
      if (sig && !deletedList.includes(sig)) deletedList.push(sig);
      localStorage.setItem('nexus_deleted_community_shows', JSON.stringify(deletedList));
    } catch (e) {
      console.warn('Failed to update nexus_deleted_community_shows', e);
    }

    // 3. Remove from localStorage 'nexus_core_shows_extended'
    try {
      const rawExt = localStorage.getItem('nexus_core_shows_extended');
      if (rawExt) {
        const extMap = JSON.parse(rawExt);
        let changed = false;
        Object.keys(extMap).forEach(k => {
          const item = extMap[k];
          if (k === showId || item?.id === showId) {
            delete extMap[k];
            changed = true;
          } else if (item) {
            const itemH = String(item.headliner || item.name || item.show_name || '').toLowerCase().trim();
            const itemD = String(item.rawDate || item.date || item.show_date || '').toLowerCase().trim();
            if (itemH && itemD && itemH === headlinerNorm && itemD === dateNorm) {
              delete extMap[k];
              changed = true;
            }
          }
        });
        if (changed) {
          localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extMap));
        }
      }
    } catch (e) {
      console.warn('Failed to clean nexus_core_shows_extended', e);
    }

    // 4. Remove from localStorage 'nexus_created_show_ids'
    try {
      const rawCreated = localStorage.getItem('nexus_created_show_ids');
      if (rawCreated) {
        const createdList: string[] = JSON.parse(rawCreated);
        const filtered = createdList.filter(id => id !== showId);
        localStorage.setItem('nexus_created_show_ids', JSON.stringify(filtered));
      }
    } catch (_) {}

    // 5. Remove from localStorage 'nexus_master_shows' and 'nexus_core_shows_offline'
    try {
      const rawMaster = localStorage.getItem('nexus_master_shows');
      if (rawMaster) {
        const masterList = JSON.parse(rawMaster);
        if (Array.isArray(masterList)) {
          const updatedMaster = masterList.filter((s: any) => s.id !== showId && s.name !== headlinerVal);
          localStorage.setItem('nexus_master_shows', JSON.stringify(updatedMaster));
        }
      }
    } catch (_) {}
    try {
      const rawOffline = localStorage.getItem('nexus_core_shows_offline');
      if (rawOffline) {
        const offlineList = JSON.parse(rawOffline);
        if (Array.isArray(offlineList)) {
          const updatedOffline = offlineList.filter((s: any) => s.id !== showId && s.name !== headlinerVal);
          localStorage.setItem('nexus_core_shows_offline', JSON.stringify(updatedOffline));
        }
      }
    } catch (_) {}

    // 6. Delete from Supabase 'nexus_events' and 'shows' tables
    try {
      const sb = getSupabase();
      if (sb) {
        if (showId) {
          await sb.from('nexus_events').delete().eq('id', showId);
          await sb.from('shows').delete().eq('id', showId);
        }
        if (headlinerVal && dateVal) {
          await sb.from('nexus_events').delete().eq('headliner', headlinerVal).eq('date', dateVal);
          await sb.from('shows').delete().eq('name', headlinerVal).eq('date', dateVal);
        }
      }
    } catch (err) {
      console.warn('Supabase delete error during permanent show removal:', err);
    }

    // 7. Close companion modal if it was active
    setIsEventModeActive(false);

    triggerNotification?.('🗑️ Show Permanently Deleted', `"${headlinerVal || 'Upcoming show'}" has been permanently removed.`);
  };

  // Custom Marketplace & Cart State Hook
  const {
    checkoutItem,
    setCheckoutItem,
    selectedAlbum,
    setSelectedAlbum,
    selectedSize,
    setSelectedSize,
    quantity,
    setQuantity,
    purchaseStep,
    setPurchaseStep,
    shippingName,
    setShippingName,
    shippingStreet,
    setShippingStreet,
    shippingCity,
    setShippingCity,
    shippingState,
    setShippingState,
    shippingZip,
    setShippingZip,
    shippingPhone,
    setShippingPhone,
    shippingErrors,
    setShippingErrors,
    showSongShareModal,
    setShowSongShareModal,
    songShareTitle,
    setSongShareTitle,
    songShareArtist,
    setSongShareArtist,
    songShareAlbum,
    setSongShareAlbum,
    songShareSpotifyUrl,
    setSongShareSpotifyUrl,
    songShareCoverUrl,
    setSongShareCoverUrl,
    cartItems,
    setCartItems,
    savedForLaterItems,
    saveCartItemForLater,
    moveSavedItemToCart,
    removeSavedItem,
    isFloatingCartDismissed,
    dismissFloatingCart,
    restoreFloatingCart,
    fulfillmentMap,
    setFulfillmentMap,
    isCartOpen,
    setIsCartOpen,
    showStripeCartCheckout,
    setShowStripeCartCheckout,
    addToCart,
    selectedMerchSize,
    setSelectedMerchSize,
    selectedMerchQty,
    setSelectedMerchQty,
    isCheckoutModalOpen,
    setIsCheckoutModalOpen,
    checkoutSuccess,
    setCheckoutSuccess
  } = useSocialMarketplaceState({
    userId: userProfile?.id || null,
    triggerNotification
  });

  // Custom Admin, Loyalty, Warehouse & Pro Dashboard State Hook
  const {
    expandedMemberId,
    setExpandedMemberId,
    teamMembers,
    setTeamMembers,
    labelHeadquarters,
    setLabelHeadquarters,
    labelFoundedYear,
    setLabelFoundedYear,
    labelRosterCount,
    setLabelRosterCount,
    labelRosterTicker,
    setLabelRosterTicker,
    labelPrimaryGenres,
    setLabelPrimaryGenres,
    loyaltyProgramEnabled,
    setLoyaltyProgramEnabled,
    loyaltyPointMultiplier,
    setLoyaltyPointMultiplier,
    loyaltyCustomTiers,
    setLoyaltyCustomTiers,
    newTierName,
    setNewTierName,
    newTierPoints,
    setNewTierPoints,
    newTierReward,
    setNewTierReward,
    newProdName,
    setNewProdName,
    newProdPrice,
    setNewProdPrice,
    newProdCategory,
    setNewProdCategory,
    newProdSubcategory,
    setNewProdSubcategory,
    newProdDesc,
    setNewProdDesc,
    newProdStock,
    setNewProdStock,
    adminClickCount,
    setAdminClickCount,
    showAdminPINModal,
    setShowAdminPINModal,
    adminPIN,
    setAdminPIN,
    isAdminMode,
    setIsAdminMode,
    blacklistRecords,
    setBlacklistRecords,
    newBlacklistType,
    setNewBlacklistType,
    newBlacklistValue,
    setNewBlacklistValue,
    isBlacklistLoading,
    setIsBlacklistLoading,
    adminPINRef,
    reports,
    setReports,
    showReportModal,
    setShowReportModal,
    reportReason,
    setReportReason
  } = useSocialAdminState({
    userProfile
  });

  // Custom Clips State Hook
  const {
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
    deleteClip
  } = useSocialClipsState({
    triggerNotification,
    userProfile,
  });

  // Custom Stories State Hook
  const {
    stories,
    setStories,
    storyProgress,
    setStoryProgress,
    isStoryPaused,
    setIsStoryPaused,
    showUploadStoryModal,
    setShowUploadStoryModal,
    newStoryImage,
    setNewStoryImage,
    newStoryVideo,
    setNewStoryVideo,
    isUploading,
    setIsUploading,
    newStoryCaption,
    setNewStoryCaption,
    newStoryMusic,
    setNewStoryMusic,
    newStoryTextOverlay,
    setNewStoryTextOverlay,
    newStoryTextStyle,
    setNewStoryTextStyle,
    newStoryTextColorHex,
    setNewStoryTextColorHex,
    newStoryBorder,
    setNewStoryBorder,
    selectedStorySticker,
    setSelectedStorySticker,
    newStoryStickers,
    setNewStoryStickers,
    newStoryTextSize,
    setNewStoryTextSize,
    newStoryTextX,
    setNewStoryTextX,
    newStoryTextY,
    setNewStoryTextY,
    newStoryStickerScale,
    setNewStoryStickerScale,
    newStoryStickerX,
    setNewStoryStickerX,
    newStoryStickerY,
    setNewStoryStickerY
  } = useSocialStoriesState();

  // Map Filter States
  const [selectedCityFilter, setSelectedCityFilter] = useState('all');
  const [mapFilterGenre, setMapFilterGenre] = useState('all');

  // EPK Drag States
  const [isEpkDragOver, setIsEpkDragOver] = useState(false);



  // Dispatch feed loaded event for Scene Radio coordination
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('nexus_feed_loaded'));
  }, []);

  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [allFollows, setAllFollows] = useState<any[]>([]);

  const notifications = useNotificationStore((s) => s.items) as any[];
  const setNotifications = useNotificationStore((s) => s.setNotifications) as React.Dispatch<React.SetStateAction<any[]>>;

  // Messenger / Chat and Direct Messaging via useNexusMessaging
  const {
    chats,
    setChats,
    selectedChatId,
    setSelectedChatId,
    chatSearch,
    setChatSearch,
    typedMessage,
    setTypedMessage,
    replyingToMessage,
    setReplyingToMessage,
    showConversationSettings,
    setShowConversationSettings,
    showInboxSettings,
    setShowInboxSettings,
    globalReadReceipts,
    setGlobalReadReceipts,
    globalActiveStatus,
    setGlobalActiveStatus,
    whoCanReachMe,
    setWhoCanReachMe,
    attachmentMenuOpen,
    setAttachmentMenuOpen,
    isRecordingVoice,
    setIsRecordingVoice,
    recordingTime,
    setRecordingTime,
    activeReactionMessageId,
    setActiveReactionMessageId,
    loadChatsFromSupabase,
    getRecipientEmail,
    handleSendMessage,
    openFloatingChat,
    hookUnreadCount,
    refetchChats
  } = useNexusMessaging({
    userProfile,
    setAllProfiles,
    setAllFollows
  });

  // Supabase & Sync Effects Delegation Hook
  useSocialFeedSync({
    userProfile,
    portalRole,
    setChats,
    loadChatsFromSupabase,
    refetchChats,
    triggerNotification,
    feed
  });

  const propShowsRef = useRef(propShows);
  useEffect(() => {
    propShowsRef.current = propShows;
  }, [propShows]);

  const showIdsKey = useMemo(
    () =>
      Array.isArray(propShows)
        ? propShows
            .map((s: any) => `${s?.id ?? ''}:${s?.updated_at ?? s?.date ?? s?.status ?? ''}`)
            .join('|')
        : '',
    [propShows]
  );

  // Fetch events and setlists with followed artist ranking and upcoming date formatting
  const fetchEventsAndSetlists = useCallback(async () => {
      const supabaseClient = getSupabase();
      if (!supabaseClient) return;

      try {
        const localFollows: Record<string, boolean> = getScopedFollowsMap(userProfile?.id);

        let extendedMap: Record<string, any> = {};
        try {
          const rawExt = localStorage.getItem('nexus_core_shows_extended');
          if (rawExt) extendedMap = JSON.parse(rawExt);
        } catch (e) {}

        let deletedShowIds = new Set<string>();
        try {
          const rawDel = localStorage.getItem('nexus_deleted_community_shows');
          if (rawDel) {
            const delList: string[] = JSON.parse(rawDel);
            delList.forEach(item => deletedShowIds.add(String(item).toLowerCase().trim()));
          }
          const rawPromoterDel = localStorage.getItem('nexus_promoter_deleted_shows');
          if (rawPromoterDel) {
            const pDelList: string[] = JSON.parse(rawPromoterDel);
            pDelList.forEach(item => deletedShowIds.add(String(item).toLowerCase().trim()));
          }
        } catch (e) {}

        const allActiveTours = tourPackageManager.getAllTours();
        const isTourEmbargoed = (tourIdOrTitle?: string) => {
          if (!tourIdOrTitle) return false;
          const matched = allActiveTours.find(t => t.id === tourIdOrTitle || (t.title && t.title.toLowerCase() === tourIdOrTitle.toLowerCase()));
          return matched?.publicationStatus === 'embargoed_private';
        };

        // Auth-only nexus_events (returns 401 anon): guard cold-start session check with a 3s timeout
        // so stale/expired tokens can never stall public.shows loading below.
        let hasAuthSession = false;
        try {
          await Promise.race([
            ensureValidSupabaseAuthSession(supabaseClient).catch(() => null),
            new Promise((resolve) => setTimeout(resolve, 3000)),
          ]);
          hasAuthSession = await hasAuthenticatedSupabaseSession(supabaseClient);
        } catch {
          hasAuthSession = false;
        }
        const eventsData =
          hasAuthSession && !isEgressCircuitBreakerActive()
            ? await fetchCachedNexusEvents(supabaseClient, 60)
            : [];
        const eventsError = null;
        
        let compiledGigs: any[] = [];

        if (!eventsError && eventsData && eventsData.length > 0) {
          compiledGigs = eventsData
            .filter(e => {
              if (isShowEmbargoedOrDraft(e, allActiveTours)) return false;
              const eId = String(e.id || '').toLowerCase().trim();
              const eH = String(e.headliner || e.band_name || e.name || '').toLowerCase().trim();
              const eD = String(e.date || '').toLowerCase().trim();
              const sig = `${eH}__${eD}`;
              if (eId && deletedShowIds.has(eId)) return false;
              if (eH && eD && deletedShowIds.has(sig)) return false;
              return true;
            })
            .map(e => {
            const extra = extendedMap[e.id] || (e.show_name ? Object.values(extendedMap).find((v: any) => v.name === e.show_name || v.show_name === e.show_name || (v.date === e.date && v.city === e.city)) : null);
            const headlinerClean = (extra?.headliner || e.headliner || e.band_name || extra?.name || e.name || 'Live Band').trim();
            const isFollowed = !!(localFollows[headlinerClean.toLowerCase()] || (e.band_id && localFollows[e.band_id]));
            const venueClean = extra?.venue || extra?.venue_name || e.venue || e.venue_name || e.venue_address || 'Metal Venue';
            const priceClean = extra?.price || e.price || (extra?.day_of_show_price ? `$${extra.day_of_show_price}` : undefined) || (extra?.presale_price ? `$${extra.presale_price}` : undefined) || (e.ticket_price ? `$${e.ticket_price}` : undefined);
            const rawFlyer = extra?.flyer_url || extra?.flyerUrl || e.flyer_url || e.flyerUrl || e.image_url || e.cover_url || undefined;
            const cleanFlyer = (typeof rawFlyer === 'string' && !rawFlyer.includes('photo-1514525253161-7a46d19cd819') && !rawFlyer.includes('photo-1470225620780-dba8ba36b745') && !rawFlyer.includes('photo-1516450360452-9312f5e86fc7')) ? rawFlyer : undefined;
            return {
              id: e.id,
              venue: venueClean,
              headliner: headlinerClean,
              time: extra?.doors_time ? `Doors ${extra.doors_time}` : (e.time || (e.doors_time ? `Doors ${e.doors_time}` : 'Doors 8:00 PM')),
              date: e.date || 'Tonight',
              city: (e.city || extra?.city) ? `${e.city || extra?.city}${(e.state_province || extra?.state_province) ? `, ${e.state_province || extra?.state_province}` : ''}` : undefined,
              distance: e.distance,
              price: priceClean,
              isFollowed,
              flyer_url: cleanFlyer,
              flyerUrl: cleanFlyer,
              external_ticket_url: extra?.external_ticket_url || e.external_ticket_url,
              ticket_url: extra?.ticket_url || e.ticket_url || extra?.external_ticket_url || e.external_ticket_url,
              ticket_tiers: getShowTicketTiers({ ...e, ...(extra || {}) }),
              ticketsAvailable: !!(extra?.external_ticket_url || e.external_ticket_url || extra?.ticket_url || e.ticket_url || priceClean),
              ticketStatus: 'active'
            };
          });
        }

        // Unconditionally import and merge all active dates from the shows database table, local storage, and props
        try {
          const allRawShows: any[] = [];

          // 1. Fetch from Supabase shows table via shared 60s cached query (skip when circuit breaker is paused)
          let showsData: any[] = [];
          if (isEgressCircuitBreakerActive()) {
            const snap = getEgressCircuitBreakerSnapshot();
            setShowsLoadError(snap.trippedReason === 'quota' ? snap.bannerMessage : null);
          } else {
            showsData = await fetchCachedShowsList(supabaseClient, { limit: 500, ascending: true });
            const showsLoadErr = getLastShowsLoadError();
            if (showsLoadErr) {
              if (isCircuitBreakerOrQuotaError(showsLoadErr) || isTransientUpstreamError(showsLoadErr)) {
                console.warn('[UniversalSocialFeed] Shows sync paused/temporarily unavailable:', showsLoadErr);
                const snap = getEgressCircuitBreakerSnapshot();
                setShowsLoadError(
                  isSupabaseQuotaRestrictedError(showsLoadErr) || snap.trippedReason === 'quota'
                    ? snap.bannerMessage
                    : null
                );
              } else {
                console.error('[UniversalSocialFeed] Shows table query error:', showsLoadErr);
                setShowsLoadError(showsLoadErr);
              }
            } else {
              setShowsLoadError(null);
            }
          }

          if (showsData && Array.isArray(showsData) && showsData.length > 0) {
            allRawShows.push(...showsData);
          } else {
            // Fall back to locally cached shows (extendedMap + IndexedDB showsStore) when Supabase is unavailable or paused
            try {
              const extValues = Object.values(extendedMap).filter(
                (item: any) => item && typeof item === 'object'
              );
              if (extValues.length > 0) {
                allRawShows.push(...extValues);
              }
            } catch (_) {}

            try {
              await showsStore.iterate((val: any) => {
                if (Array.isArray(val)) {
                  allRawShows.push(...val);
                } else if (val && typeof val === 'object') {
                  allRawShows.push(val);
                }
              });
            } catch (_) {}
          }

          // Always merge in-memory / prop shows (e.g. freshly confirmed Promoter Workspace shows) alongside Supabase rows
          const currentPropShows = propShowsRef.current;
          if (currentPropShows && Array.isArray(currentPropShows) && currentPropShows.length > 0) {
            allRawShows.push(...currentPropShows);
          }

          // Reconcile any locally-created community shows (e.g. stranded on APK) up to Supabase
          if (!isEgressCircuitBreakerActive()) {
            try {
              const reconcileRes = await reconcilePendingCommunityShows(showsData || [], deletedShowIds);
              if (reconcileRes.syncedShows.length > 0) {
                allRawShows.push(...reconcileRes.syncedShows);
              }
            } catch (_) {}
          }

          if (allRawShows.length > 0) {
            // Deduplicate raw shows by id or headliner + date, merging flyer_url if present on duplicate
            const dedupedRawShows: any[] = [];
            const seenShowMap = new Map<string, number>();

            allRawShows.forEach(s => {
              if (!s) return;
              const sId = String(s.id || '').toLowerCase().trim();
              const sH = String(s.headliner || s.band_name || s.name || s.show_name || '').toLowerCase().trim();
              const sD = String(s.date || s.show_date || '').toLowerCase().trim();
              const sig = sId ? `id_${sId}` : `h_${sH}__${sD}`;
              if (!seenShowMap.has(sig)) {
                seenShowMap.set(sig, dedupedRawShows.length);
                dedupedRawShows.push(s);
              } else {
                const existingIdx = seenShowMap.get(sig)!;
                const existing = dedupedRawShows[existingIdx];
                if (existing && !(existing.flyer_url || existing.flyerUrl) && (s.flyer_url || s.flyerUrl)) {
                  dedupedRawShows[existingIdx] = {
                    ...existing,
                    flyer_url: s.flyer_url || s.flyerUrl,
                    flyerUrl: s.flyerUrl || s.flyer_url
                  };
                }
              }
            });

            const showsGigs = dedupedRawShows
              .filter(s => {
                if (isShowEmbargoedOrDraft(s, allActiveTours)) {
                  return false;
                }
                const extra = parseShowExtraNotes(s);
                const resolvedEndDate = getEffectiveShowEndDate(s);
                const sDate = s.date || s.show_date;
                const sId = String(s.id || '').toLowerCase().trim();
                const sH = String(s.headliner || s.band_name || s.name || s.show_name || '').toLowerCase().trim();
                // Exclude shows that have already passed or are in community archives from UPCOMING live feeds (Exempt Nile)
                if (!sH.includes('nile') && (isShowPastOrEnded({ ...s, end_date: resolvedEndDate, additional_notes: extra }) || sId === '5c8a0bc3-aff4-491f-9693-d3ca3ed406ee' || (sH.includes('vader') && String(sDate).includes('2026-09-24')))) {
                  return false;
                }
                if (extra.archived || extra.status === 'Archived' || extra.completed) return false;
                const sD = String(s.date || s.show_date || '').toLowerCase().trim();
                const sig = `${sH}__${sD}`;
                if (sId && (deletedShowIds.has(sId) || RETIRED_CLEANUP_SHOW_ID_SET.has(sId))) return false;
                if (sH && sD && deletedShowIds.has(sig)) return false;
                return true;
              })
              .map(s => {
              const extra = extendedMap[s.id] || (s.show_name ? Object.values(extendedMap).find((v: any) => v.name === s.show_name || v.show_name === s.show_name || (v.date === s.date && v.city === s.city)) : null);
              const extraNotes = parseShowExtraNotes(s);
              const resolvedEndDate = getEffectiveShowEndDate({ ...(extra || {}), ...s, additional_notes: extraNotes });
              const headlinerClean = (extra?.headliner || s.headliner || s.band_name || s.name || s.show_name || extra?.name || 'Headliner').trim();
              const isFollowed = !!(localFollows[headlinerClean.toLowerCase()] || (s.band_id && localFollows[s.band_id]));
              
              const rawDate = s.date || s.show_date || extra?.date;
              const dateDisplay = rawDate
                ? formatShowDateRange(String(rawDate), resolvedEndDate) || 'Upcoming'
                : 'Upcoming';

              const doorsVal = extra?.doors_time || s.doors_time;
              const formattedDoors = doorsVal ? formatTimeTo12Hour(doorsVal) : '';
              const timeDisplay = formattedDoors 
                ? (String(formattedDoors).toLowerCase().includes('door') ? formattedDoors : `Doors ${formattedDoors}`) 
                : (s.set_time ? `Set ${formatTimeTo12Hour(s.set_time)}` : (extra?.set_time ? `Set ${formatTimeTo12Hour(extra.set_time)}` : (s.time || 'Doors 7:30 PM')));

              const venueDisplay = extra?.venue || extra?.venue_name || s.venue || s.venue_name || s.venue_address || (s.name && !s.name.includes('Live') ? s.name : undefined) || 'Underground Venue';
              
              // Prioritize exact user prices and prevent falling back to hardcoded $25.00
              let priceDisplay = extra?.price || s.price;
              if (!priceDisplay) {
                if (extra?.day_of_show_price || s.day_of_show_price) {
                  const dos = extra?.day_of_show_price || s.day_of_show_price;
                  const presale = extra?.presale_price || s.presale_price;
                  priceDisplay = presale ? `$${presale} / $${dos}` : (dos.startsWith('$') ? dos : `$${dos}`);
                } else if (extra?.presale_price || s.presale_price) {
                  const presale = extra?.presale_price || s.presale_price;
                  priceDisplay = presale.startsWith('$') ? presale : `$${presale}`;
                } else if (s.ticket_price) {
                  priceDisplay = `$${s.ticket_price}`;
                } else if (extra?.external_ticket_url || s.external_ticket_url) {
                  priceDisplay = 'External Tickets';
                } else if (s.is_community_submitted || extra?.is_community_submitted) {
                  priceDisplay = 'Free / DIY';
                } else if (s.guarantee_amount && s.guarantee_amount > 0) {
                  priceDisplay = `$${Math.min(45, Math.max(15, Math.round(s.guarantee_amount / 100)))}`;
                } else {
                  priceDisplay = '$20.00';
                }
              }

              const rawCity = s.city || extra?.city;
              const rawState = s.state_province || extra?.state_province;
              const rawCountry = s.country || extra?.country;
              const venueNameVal = extra?.venue_name || s.venue_name || extra?.venue || s.venue || 'Underground Venue';
              const venueAddrVal = extra?.venue_address || s.venue_address;
              const capVal = extra?.capacity || s.capacity || extra?.venue_capacity || s.venue_capacity || extra?.expected_attendance || s.expected_attendance;
              const rawFlyer = extra?.flyer_url || extra?.flyerUrl || s.flyer_url || s.flyerUrl || extraNotes?.flyer_url || extraNotes?.flyerUrl || s.image_url || s.cover_url || undefined;
              const resolvedFlyer = (typeof rawFlyer === 'string' && !rawFlyer.includes('photo-1514525253161-7a46d19cd819') && !rawFlyer.includes('photo-1470225620780-dba8ba36b745') && !rawFlyer.includes('photo-1516450360452-9312f5e86fc7')) ? rawFlyer : undefined;

              const resolvedFestivalName = getEffectiveFestivalName({
                ...s,
                ...(extra || {}),
                end_date: resolvedEndDate,
                additional_notes: extraNotes,
              });

              return {
                ...s,
                ...(extra || {}),
                id: s.id,
                venue: venueDisplay,
                venue_name: venueNameVal,
                venue_address: venueAddrVal,
                capacity: capVal,
                venue_capacity: capVal,
                headliner: headlinerClean,
                ...(resolvedFestivalName ? { festival_name: resolvedFestivalName, tour_name: extra?.tour_name || s.tour_name || resolvedFestivalName } : {}),
                time: timeDisplay,
                date: dateDisplay,
                rawDate: rawDate,
                ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
                city: formatShowCityLabel({ city: rawCity, state_province: rawState }) || rawCity,
                state_province: rawState,
                country: rawCountry,
                price: priceDisplay,
                day_of_show_price: extra?.day_of_show_price || s.day_of_show_price,
                presale_price: extra?.presale_price || s.presale_price,
                ticket_tiers: getShowTicketTiers({ ...s, ...(extra || {}), additional_notes: extraNotes }),
                safety_code: extra?.safety_code || s.safety_code,
                flyer_url: resolvedFlyer,
                flyerUrl: resolvedFlyer,
                isFollowed,
                isFromShowsTable: true,
                source: 'shows_table',
                external_ticket_url: extra?.external_ticket_url || s.external_ticket_url,
                ticket_url: extra?.ticket_url || s.ticket_url || extra?.external_ticket_url || s.external_ticket_url,
                ticketsAvailable: !!(extra?.external_ticket_url || s.external_ticket_url || extra?.ticket_url || s.ticket_url || priceDisplay),
                ticketStatus: 'active',
                is_community_submitted: !!(s.is_community_submitted || extra?.is_community_submitted)
              };
            });

            compiledGigs = [...compiledGigs, ...showsGigs];
          }
        } catch (e: any) {
          console.error('[UniversalSocialFeed] Failed loading shows from Supabase:', e);
          setShowsLoadError(e?.message || 'Unable to load upcoming shows.');
        }

        // Clean up any stale duplicate keys from extendedMap that now exist in compiledGigs
        if (Object.keys(extendedMap).length > 0) {
          const syncedSignatures = new Set(compiledGigs.map(g => `${String(g.headliner || '').toLowerCase().trim()}__${String(g.rawDate || g.date || '').toLowerCase().trim()}`));
          let hasCleanedExtended = false;
          
          Object.keys(extendedMap).forEach(k => {
            const ext = extendedMap[k];
            if (ext) {
              const extSig = `${String(ext.headliner || ext.name || '').toLowerCase().trim()}__${String(ext.date || ext.show_date || '').toLowerCase().trim()}`;
              // Before deleting a synced sh_comm_ entry, ensure its flyer_url is preserved on the matching compiledGig
              if (syncedSignatures.has(extSig) && k.startsWith('sh_comm_')) {
                const extFlyer = ext.flyer_url || ext.flyerUrl;
                if (extFlyer) {
                  compiledGigs.forEach(g => {
                    const gSig = `${String(g.headliner || '').toLowerCase().trim()}__${String(g.rawDate || g.date || '').toLowerCase().trim()}`;
                    if ((g.id === ext.id || gSig === extSig) && !(g.flyer_url || g.flyerUrl)) {
                      g.flyer_url = extFlyer;
                      g.flyerUrl = extFlyer;
                    }
                  });
                }
                delete extendedMap[k];
                hasCleanedExtended = true;
              }
            }
          });

          if (hasCleanedExtended) {
            try {
              localStorage.setItem('nexus_core_shows_extended', JSON.stringify(extendedMap));
            } catch (_) {}
          }

          // Only add local entries that don't match any compiled gig by ID or headliner + date
          const localGigs = Object.values(extendedMap)
            .filter((localShow: any) => {
              if (!localShow) return false;
              if (isShowEmbargoedOrDraft(localShow, allActiveTours)) {
                return false;
              }
              const localId = String(localShow.id || '').toLowerCase().trim();
              const localH = String(localShow.headliner || localShow.name || '').toLowerCase().trim();
              const localD = String(localShow.date || localShow.show_date || '').toLowerCase().trim();
              const localSig = `${localH}__${localD}`;
              
              if (localId && deletedShowIds.has(localId)) return false;
              if (localH && localD && deletedShowIds.has(localSig)) return false;
              const matchingGig = compiledGigs.find(g => g.id === localShow.id || (localH && localD && `${String(g.headliner || '').toLowerCase().trim()}__${String(g.rawDate || g.date || '').toLowerCase().trim()}` === localSig));
              if (matchingGig) {
                const localFlyer = localShow.flyer_url || localShow.flyerUrl;
                if (localFlyer && !(matchingGig.flyer_url || matchingGig.flyerUrl)) {
                  matchingGig.flyer_url = localFlyer;
                  matchingGig.flyerUrl = localFlyer;
                }
                return false;
              }
              return true;
            })
            .map((localShow: any) => {
              const headlinerClean = (localShow.headliner || localShow.band_name || localShow.name || 'Live Show').trim();
              const isFollowed = !!(localFollows[headlinerClean.toLowerCase()] || (localShow.band_id && localFollows[localShow.band_id]));
              const doorsVal = localShow.doors_time;
              const timeDisplay = doorsVal 
                ? (String(doorsVal).toLowerCase().includes('door') ? doorsVal : `Doors ${doorsVal}`) 
                : (localShow.set_time ? `Set ${localShow.set_time}` : 'Doors 7:30 PM');
              const localEndDate = getEffectiveShowEndDate(localShow);
              const localRawDate = localShow.rawDate || localShow.date || localShow.show_date;
              const localFestivalName = getEffectiveFestivalName({
                ...localShow,
                end_date: localEndDate,
              });

              return {
                ...localShow,
                id: localShow.id,
                venue: localShow.venue || localShow.venue_name || localShow.name || 'Underground Venue',
                venue_name: localShow.venue_name || localShow.venue || 'Underground Venue',
                venue_address: localShow.venue_address || undefined,
                capacity: localShow.capacity || localShow.venue_capacity,
                venue_capacity: localShow.capacity || localShow.venue_capacity,
                headliner: headlinerClean,
                ...(localFestivalName ? { festival_name: localFestivalName, tour_name: localShow.tour_name || localFestivalName } : {}),
                time: timeDisplay,
                date: localRawDate
                  ? formatShowDateRange(String(localRawDate), localEndDate) || localShow.date || 'Upcoming'
                  : 'Upcoming',
                rawDate: localRawDate,
                ...(localEndDate ? { end_date: localEndDate, endDate: localEndDate } : {}),
                city: localShow.city,
                state_province: localShow.state_province,
                country: localShow.country,
                price: localShow.price || (localShow.external_ticket_url ? 'External Tickets' : 'Free / DIY'),
                ticket_tiers: getShowTicketTiers(localShow),
                flyer_url: localShow.flyer_url || localShow.flyerUrl || undefined,
                flyerUrl: localShow.flyerUrl || localShow.flyer_url || undefined,
                isFollowed,
                is_community_submitted: true,
                external_ticket_url: localShow.external_ticket_url,
                ticket_url: localShow.ticket_url || localShow.external_ticket_url,
                ticketsAvailable: true,
                ticketStatus: 'active'
              };
            });

          compiledGigs = [...compiledGigs, ...localGigs];
        }

        // Strict Deduplication Pass: Ensure each gig is strictly unique by ID and headliner + date signature
        const seenIds = new Map<string, number>();
        const seenSignatures = new Map<string, number>();
        const deduplicatedGigs: any[] = [];

        for (const gig of compiledGigs) {
          if (!gig) continue;
          const gigId = String(gig.id || '').trim();
          const hClean = String(gig.headliner || gig.name || '').toLowerCase().trim();
          const dClean = String(gig.rawDate || gig.date || gig.show_date || '').toLowerCase().trim();
          const sig = `${hClean}__${dClean}`;

          if (gigId && deletedShowIds.has(gigId.toLowerCase())) {
            continue;
          }
          if (hClean && dClean && deletedShowIds.has(sig)) {
            continue;
          }

          if (gigId && seenIds.has(gigId)) {
            const idx = seenIds.get(gigId)!;
            const existing = deduplicatedGigs[idx];
            if (existing && !(existing.flyer_url || existing.flyerUrl) && (gig.flyer_url || gig.flyerUrl)) {
              existing.flyer_url = gig.flyer_url || gig.flyerUrl;
              existing.flyerUrl = gig.flyerUrl || gig.flyer_url;
            }
            continue;
          }
          if (hClean && dClean && seenSignatures.has(sig)) {
            const idx = seenSignatures.get(sig)!;
            const existing = deduplicatedGigs[idx];
            if (existing && !(existing.flyer_url || existing.flyerUrl) && (gig.flyer_url || gig.flyerUrl)) {
              existing.flyer_url = gig.flyer_url || gig.flyerUrl;
              existing.flyerUrl = gig.flyerUrl || gig.flyer_url;
            }
            continue;
          }

          const newIdx = deduplicatedGigs.length;
          if (gigId) seenIds.set(gigId, newIdx);
          if (hClean && dClean) seenSignatures.set(sig, newIdx);
          deduplicatedGigs.push(gig);
        }

        // Propagate tour flyers across stops sharing the same tour_name / festival_name / headliner
        const tourFlyerLookup = new Map<string, string>();
        for (const gig of deduplicatedGigs) {
          const f = gig.flyer_url || gig.flyerUrl;
          if (!f) continue;
          const tKey = String(gig.tour_name || gig.festival_name || '').toLowerCase().trim();
          const hKey = String(gig.headliner || '').toLowerCase().trim();
          if (tKey && !tourFlyerLookup.has(`t:${tKey}`)) tourFlyerLookup.set(`t:${tKey}`, f);
          if (hKey && !tourFlyerLookup.has(`h:${hKey}`)) tourFlyerLookup.set(`h:${hKey}`, f);
        }
        for (const gig of deduplicatedGigs) {
          if (!(gig.flyer_url || gig.flyerUrl)) {
            const tKey = String(gig.tour_name || gig.festival_name || '').toLowerCase().trim();
            const hKey = String(gig.headliner || '').toLowerCase().trim();
            const inherited = (tKey && tourFlyerLookup.get(`t:${tKey}`)) || (hKey && tourFlyerLookup.get(`h:${hKey}`));
            if (inherited) {
              gig.flyer_url = inherited;
              gig.flyerUrl = inherited;
            }
          }
        }

        if (deduplicatedGigs.length > 0) {
          // Sort so followed artists are front-and-center
          deduplicatedGigs.sort((a, b) => {
            if (a.isFollowed && !b.isFollowed) return -1;
            if (!a.isFollowed && b.isFollowed) return 1;
            return 0;
          });
          setLiveEvents(deduplicatedGigs);
        } else {
          // Apply followed flags to mock seeds, excluding blacklisted deleted shows
          const updatedMock = mockLiveTonight
            .filter(gig => {
              const gId = String(gig.id || '').toLowerCase().trim();
              const gSig = `${String(gig.headliner || '').toLowerCase().trim()}__${String(gig.date || '').toLowerCase().trim()}`;
              return !deletedShowIds.has(gId) && !deletedShowIds.has(gSig);
            })
            .map(gig => ({
              ...gig,
              isFollowed: !!localFollows[gig.headliner.toLowerCase()]
            })).sort((a, b) => (b.isFollowed ? 1 : 0) - (a.isFollowed ? 1 : 0));
          setLiveEvents(updatedMock);
        }

        if (hasAuthSession) {
          const setlistsData = await fetchCachedNexusSetlists(supabaseClient, 100);
          if (setlistsData && setlistsData.length > 0) {
            const nextSetlists = { ...bandSetlists };
            setlistsData.forEach(row => {
              if (row?.band_name) {
                nextSetlists[row.band_name.toUpperCase()] = row.tracks;
              }
            });
            setLiveSetlists(nextSetlists);
          }
        }
      } catch (err) {
        console.error("[UniversalSocialFeed] Failed to fetch events and setlists:", err);
      }
  }, [showIdsKey, userProfile?.id]);

  const showsRevision = useShowsStore((s) => s.showsRevision);

  useEffect(() => {
    if (showsRevision > 0) {
      invalidateSupabaseQueryCache('shows:');
    }
    fetchEventsAndSetlists();
    const client = getSupabase();
    const sub = client?.auth?.onAuthStateChange?.((event, session) => {
      if (event === 'SIGNED_IN') {
        const nextUserId = session?.user?.id || null;
        if (nextUserId && nextUserId !== lastAuthUserIdRef.current) {
          lastAuthUserIdRef.current = nextUserId;
          invalidateSupabaseQueryCache('shows:');
          fetchEventsAndSetlists();
        }
      }
    });
    return () => {
      sub?.data?.subscription?.unsubscribe?.();
    };
  }, [fetchEventsAndSetlists, showsRevision]);

  useEffect(() => {
    const handlePrefillShowCreator = (evt: any) => {
      const parsed = evt?.detail;
      if (parsed) {
        setEditingCommunityShow(parsed);
        setIsCommunityShowModalOpen(true);
      }
    };
    window.addEventListener('nexus_prefill_show_creator', handlePrefillShowCreator);
    return () => window.removeEventListener('nexus_prefill_show_creator', handlePrefillShowCreator);
  }, []);

  useEffect(() => {
    if (feed.length > 0) {
      setIsLoading(false);
      return;
    }
    const timer = setTimeout(() => setIsLoading(false), 1500);
    return () => clearTimeout(timer);
  }, [feed.length]);

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);

  // Pit Wall states
  const [activePitWallShow, setActivePitWallShow] = useState<{ band: string, city: string, venue: string } | null>(null);
  const [pitWallMessages, setPitWallMessages] = useState<Record<string, {id: string, user: string, text: string, time: string}[]>>({});
  const [newPitWallMessage, setNewPitWallMessage] = useState('');

  const [activeReplyCommentId, setActiveReplyCommentId] = useState<string | null>(null);
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [sharingPost, setSharingPost] = useState<FeedItem | null>(null);
  const [viewingReactionsPost, setViewingReactionsPost] = useState<FeedItem | null>(null);
  const [reactionsActiveTab, setReactionsActiveTab] = useState<string>('all');

  const [attachedSong, setAttachedSong] = useState<{ id: string; band: string; title: string; album: string; duration: string; } | null>(null);
  const [showSongModal, setShowSongModal] = useState(false);

  const [shopItems, setShopItems] = useState<any[]>([]);
  const [selectedMerch, setSelectedMerch] = useState<any>(null);

  const [notifFilter, setNotifFilter] = useState('all');
  const markAllNotifsAsRead = () => {
    setNotifications(prev => {
      const updated = prev.map(n => ({ ...n, read: true, is_read: true }));
      try {
        if (userProfile?.email) {
          localStorage.setItem(`nexus_notifications_${userProfile.email}`, JSON.stringify(updated));
        }
        const rawLocal = localStorage.getItem('nexus_local_notifications_v1');
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal);
          if (Array.isArray(parsedLocal)) {
            localStorage.setItem(
              'nexus_local_notifications_v1',
              JSON.stringify(parsedLocal.map((n: any) => ({ ...n, read: true, is_read: true })))
            );
          }
        }
      } catch (e) {}

      const notifUUIDs = prev
        .map((n) => (n?.id ? extractUUID(String(n.id)) : null))
        .filter((id): id is string => Boolean(id));
      const userUUID = userProfile?.id && extractUUID(userProfile.id);
      const supabaseClient = getSupabase();
      if (supabaseClient) {
        if (notifUUIDs.length > 0) {
          supabaseClient
            .from('nexus_notifications')
            .update({ is_read: true })
            .in('id', notifUUIDs)
            .then(({ error }: any) => {
              if (error) console.warn("Error marking notification IDs read in Supabase:", error);
            });
        }
        if (userUUID) {
          supabaseClient
            .from('nexus_notifications')
            .update({ is_read: true })
            .eq('user_id', userUUID)
            .then(({ error }: any) => {
              if (error) console.warn("Error marking all notifications read in Supabase:", error);
            });
        }
      }
      return updated;
    });
  };

  const clearAllNotifs = () => {
    const currentIds = notifications
      .map((n) => (n?.id ? extractUUID(String(n.id)) : null))
      .filter((id): id is string => Boolean(id));
    setNotifications([]);
    try {
      if (userProfile?.email) {
        localStorage.setItem(`nexus_notifications_${userProfile.email}`, JSON.stringify([]));
      }
      localStorage.setItem('nexus_local_notifications_v1', JSON.stringify([]));
    } catch (e) {}

    const userUUID = userProfile?.id && extractUUID(userProfile.id);
    const supabaseClient = getSupabase();
    if (supabaseClient) {
      if (currentIds.length > 0) {
        supabaseClient
          .from('nexus_notifications')
          .delete()
          .in('id', currentIds)
          .then(({ error }: any) => {
            if (error) console.warn("Error deleting notification IDs in Supabase:", error);
          });
      }
      if (userUUID) {
        supabaseClient
          .from('nexus_notifications')
          .delete()
          .eq('user_id', userUUID)
          .then(({ error }: any) => {
            if (error) console.warn("Error clearing notifications in Supabase:", error);
          });
      }
    }
  };

  const deleteNotif = (id: string) => {
    setNotifications(prev => {
      const updated = prev.filter(n => n.id !== id);
      try {
        if (userProfile?.email) {
          localStorage.setItem(`nexus_notifications_${userProfile.email}`, JSON.stringify(updated));
        }
        const rawLocal = localStorage.getItem('nexus_local_notifications_v1');
        if (rawLocal) {
          const parsedLocal = JSON.parse(rawLocal);
          if (Array.isArray(parsedLocal)) {
            localStorage.setItem(
              'nexus_local_notifications_v1',
              JSON.stringify(parsedLocal.filter((n: any) => n?.id !== id))
            );
          }
        }
      } catch (e) {}
      const notifUUID = extractUUID(id);
      const supabaseClient = getSupabase();
      if (supabaseClient && notifUUID) {
        supabaseClient.from('nexus_notifications')
          .delete()
          .eq('id', notifUUID)
          .then(({ error }: any) => {
            if (error) console.warn("Error deleting notification in Supabase:", error);
          });
      }
      return updated;
    });
  };

  const [activeReactions, setActiveReactions] = useState<{ id: string; emoji: string; x: number }[]>([]);

  // Feature States
  const [isEventModeActive, setIsEventModeActive] = useState(false);
  const [activeEventData, setActiveEventData] = useState<any>(null);
  const [eventModeTab, setEventModeTab] = useState<'info' | 'setlist' | 'chat'>('info');
  const [isTicketScanned, setIsTicketScanned] = useState(false);
  const [scanTime, setScanTime] = useState<string | null>(null);

  const {
    isPinModalOpen,
    setIsPinModalOpen,
    pinEntered,
    setPinEntered,
    pinError,
    setPinError,
    profileFullLegalName,
    setProfileFullLegalName,
    profileHandle,
    setProfileHandle,
    profileEmail,
    setProfileEmail,
    profilePassword,
    setProfilePassword,
    profilePin,
    setProfilePin,
    profileLocation,
    setProfileLocation,
    profileZip,
    setProfileZip,
    profileGenres,
    setProfileGenres,
    expandedClusters,
    setExpandedClusters,
    genreClusterExpanded,
    setGenreClusterExpanded,
    profilePrimaryGenres,
    setProfilePrimaryGenres,
    profileMicroGenres,
    setProfileMicroGenres,
    profileTopSongArtist,
    setProfileTopSongArtist,
    profileTopSongTitle,
    setProfileTopSongTitle,
    profileFavoriteSong,
    setProfileFavoriteSong,
    profileTopSongUrl,
    setProfileTopSongUrl,
    profileMetalArchivesUrl,
    setProfileMetalArchivesUrl,
    profileSceneCred,
    setProfileSceneCred,
    digitalTicketsScanned,
    setDigitalTicketsScanned,
    physicalMerchBought,
    setPhysicalMerchBought,
    bandsDiscovered,
    setBandsDiscovered,
    profileAvatarUrl,
    setProfileAvatarUrl,
    profileCoverUrl,
    setProfileCoverUrl,
    cropperOpen,
    setCropperOpen,
    cropperImageSrc,
    setCropperImageSrc,
    cropperType,
    setCropperType,
    avatarFileInputRef,
    coverFileInputRef,
    profileSceneRoles,
    setProfileSceneRoles,
    profileBlurb,
    setProfileBlurb,
    profileStealthMode,
    setProfileStealthMode,
    filterHideTicketPresales,
    setFilterHideTicketPresales,
    filterShowMerchDropsOnlyFromFollowed,
    setFilterShowMerchDropsOnlyFromFollowed,
    filterShowFollowedOnly,
    setFilterShowFollowedOnly,
    prefPushNotifications,
    setPrefPushNotifications,
    prefLocationServices,
    setPrefLocationServices,
    profileBirthdayMonth,
    setProfileBirthdayMonth,
    profileBirthdayDay,
    setProfileBirthdayDay,
    profileShowBirthdayShoutout,
    setProfileShowBirthdayShoutout,
    saveProfileData,

    // Collections
    myCollections,
    setMyCollections,
    collectionTab,
    setCollectionTab,
    viewingReceipt,
    setViewingReceipt,

    // Ticket upgrades & transfer
    selectedTicketTier,
    setSelectedTicketTier,
    attendeeDetails,
    setAttendeeDetails,
    transferMode,
    setTransferMode,
    transferRecipient,
    setTransferRecipient,
    transferMessage,
    setTransferMessage,
    resellPrice,
    setResellPrice,
    resellPaymentInfo,
    setResellPaymentInfo,
    resellMethod,
    setResellMethod,
    transferringAttendeeIndex,
    setTransferringAttendeeIndex,
    simulatedResaleBalance,
    setSimulatedResaleBalance,

    // Collections player
    collPlayerActiveId,
    setCollPlayerActiveId,
    collPlayerActiveTrackId,
    setCollPlayerActiveTrackId,
    collPlayerIsPlaying,
    setCollPlayerIsPlaying,
    collPlayerProgress,
    setCollPlayerProgress,
    collPlayerVolume,
    setCollPlayerVolume,
    collPlayerRatings,
    setCollPlayerRatings,

    // Profile playback
    profileActivePlaybackTrackId,
    setProfileActivePlaybackTrackId,
    profileIsPlaying,
    setProfileIsPlaying,
    profilePlaybackProgress,
    setProfilePlaybackProgress,
    profileAudioVolume,
    setProfileAudioVolume,
    rotationIsPlaying,
    setRotationIsPlaying
  } = useSocialProfileState({ portalRole, userProfile, activeBand: resolvedActiveBand || activeBand, setUserProfile, quantity });

  const [hypeAnimations, setHypeAnimations] = useState<Record<string, boolean>>({});
  const [reactionMenuOpenFor, setReactionMenuOpenFor] = useState<string | null>(null);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);

  const {
    // Clearance
    localClearance,
    setLocalClearance,
    currentClearance,
    updateClearance,
    proClearanceLevel,

    // Composer & Post state
    postIdentity,
    setPostIdentity,
    newPostText,
    setNewPostText,
    editingPostId,
    setEditingPostId,
    editingPostText,
    setEditingPostText,
    editingPostImages,
    setEditingPostImages,
    deleteConfirmPostId,
    setDeleteConfirmPostId,
    mentionQuery,
    setMentionQuery,
    newPostTag,
    setNewPostTag,
    showTagWarning,
    setShowTagWarning,
    showContentWarning,
    setShowContentWarning,
    expandedComments,
    setExpandedComments,
    mediaUrl,
    setMediaUrl,
    selectedMediaFiles,
    setSelectedMediaFiles,
    isSubmittingPost,
    setIsSubmittingPost,
    isDetectingLocation,
    setIsDetectingLocation,
    youtubeUrl,
    setYoutubeUrl,
    taggedVenue,
    setTaggedVenue,
    taggedBands,
    setTaggedBands,
    showMediaInput,
    setShowMediaInput,
    showYoutubeInput,
    setShowYoutubeInput,
    showVenueInput,
    setShowVenueInput,
    showPollModal,
    setShowPollModal,
    showMerchDropModal,
    setShowMerchDropModal,
    pollQuestion,
    setPollQuestion,
    pollVariant,
    setPollVariant,
    pollOptions,
    setPollOptions,
    pollIsTimed,
    setPollIsTimed,
    pollTimerDays,
    setPollTimerDays,
    pollTimerHours,
    setPollTimerHours,
    merchDropName,
    setMerchDropName,
    merchDropPrice,
    setMerchDropPrice,
    merchDropThumbnail,
    setMerchDropThumbnail,
    merchDropImages,
    setMerchDropImages,
    merchDropCategory,
    setMerchDropCategory,
    merchDropDescription,
    setMerchDropDescription,
    merchDropVariants,
    setMerchDropVariants,
    merchDropStock,
    setMerchDropStock,
    merchDropIsUnlimited,
    setMerchDropIsUnlimited,
    merchDropAllowNegotiation,
    setMerchDropAllowNegotiation,
    merchDropIsTimed,
    setMerchDropIsTimed,
    merchDropTimerHours,
    setMerchDropTimerHours,
    merchDropTimerMinutes,
    setMerchDropTimerMinutes,
    merchDropBandId,
    setMerchDropBandId,
    merchDropBandName,
    setMerchDropBandName,
    merchDropInventoryId,
    setMerchDropInventoryId,
    commentInputs,
    setCommentInputs,

    // Tape state
    showTapeInput,
    setShowTapeInput,
    tapeTitle,
    setTapeTitle,
    tapeBand,
    setTapeBand,
    tapeDate,
    setTapeDate,
    tapeDuration,
    setTapeDuration,
    tapeAudioUrl,
    setTapeAudioUrl,
    tapeAudioFileName,
    setTapeAudioFileName,
    isUploadingTapeAudio,
    setIsUploadingTapeAudio,
    tapeFileInputRef,

    // Filters
    shopCategory,
    setShopCategory,
    shopBrandFilter,
    setShopBrandFilter,
    communityCategory,
    setCommunityCategory,
    shopSearchQuery,
    setShopSearchQuery,

    // DIY Event states
    showEventModal,
    setShowEventModal,
    eventTitle,
    setEventTitle,
    eventType,
    setEventType,
    eventDate,
    setEventDate,
    eventTime,
    setEventTime,
    eventLocationName,
    setEventLocationName,
    eventAddress,
    setEventAddress,
    eventIsSecret,
    setEventIsSecret,
    eventLineup,
    setEventLineup,
    eventFlyerUrl,
    setEventFlyerUrl,
    eventDescription,
    setEventDescription,
    eventCost,
    setEventCost,
    eventTicketUrl,
    setEventTicketUrl,

    // Classifieds & Gear Swap
    classifiedType,
    setClassifiedType,
    classifiedTitle,
    setClassifiedTitle,
    classifiedPrice,
    setClassifiedPrice,
    classifiedCondition,
    setClassifiedCondition,
    classifiedBrand,
    setClassifiedBrand,
    classifiedYear,
    setClassifiedYear,
    classifiedLocation,
    setClassifiedLocation,
    classifiedDescription,
    setClassifiedDescription,

    // Handlers
    handleDetectLocation,
    handleMediaUpload,
    removeMediaFile,
    handleReaction,
    handleEditPost,
    handleSaveEdit,
    handleDeletePost,
    handleCreatePost,
  } = useSocialFeedState({
    feed,
    setFeed,
    userProfile,
    portalRole,
    activeBand: resolvedActiveBand || activeBand,
    isEmbedded,
    profileHandle,
    profileAvatarUrl,
    profileSceneRoles,
    profileFullLegalName,
    activeClearanceLevel,
    setActiveClearanceLevel,
    triggerNotification,
    attachedSong,
    setAttachedSong,
    setHypeAnimations,
    setReactionMenuOpenFor,
    longPressTimerRef: longPressTimer,
    setNotifications,
    bands: effectiveBands,
  });

  // Listen for Scene Radio track sharing events to load track into Post Creator
  useEffect(() => {
    const handleRadioShare = (e: any) => {
      const detail = e.detail;
      if (!detail || !detail.videoId) return;

      const ytUrl = `https://www.youtube.com/watch?v=${detail.videoId}`;
      const shareCaption = `🔥 Currently spinning "${detail.title}" by ${detail.author || 'Scene Artist'} on Scene Radio [${detail.genreName || 'Radio'}]! 🤘`;

      setNewPostText(shareCaption);
      setYoutubeUrl(ytUrl);
      setShowYoutubeInput(true);
      if (detail.genreName) {
        setNewPostTag(detail.genreName);
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(ytUrl).catch(() => {});
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('nexus_share_radio_track', handleRadioShare);
    return () => {
      window.removeEventListener('nexus_share_radio_track', handleRadioShare);
    };
  }, [setNewPostText, setYoutubeUrl, setShowYoutubeInput, setNewPostTag]);

  // Retro Tape Player hook
  const {
    playingTapeId,
    setPlayingTapeId,
    tapeProgress,
    setTapeProgress,
    handleTapeAudioUpload,
    formatProgress
  } = useTapePlayer({
    feed,
    userProfile,
    triggerNotification,
    tapeTitle,
    setTapeTitle,
    tapeBand,
    setTapeBand,
    setTapeDuration,
    setTapeAudioUrl,
    setIsUploadingTapeAudio,
    setTapeAudioFileName,
    tapeFileInputRef
  });

  // Offline Syncing Engine States
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineSyncStatus, setOfflineSyncStatus] = useState<'synced' | 'local_saved' | 'syncing'>('synced');
  const [lastOfflineSaveTime, setLastOfflineSaveTime] = useState<string | null>(null);
  const isLoadedRef = useRef(false);
  const isIncomingChatSync = useRef(false);
  const isIncomingNotifSync = useRef(false);
  const lastLoadedPortalRoleRef = useRef<string | null>(null);
  const lastLoadedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (portalRole === 'label') {
      setProfileLocation(userProfile?.label_headquarters || '');
      setLabelHeadquarters(userProfile?.label_headquarters || '');
    }
  }, [portalRole, userProfile?.label_headquarters]);

  useEffect(() => {
    if (portalRole === 'band' && activeBand) {
      if (activeBand.homebase) {
        setLabelHeadquarters(prev => (prev === activeBand.homebase ? prev : activeBand.homebase));
      }
      if (activeBand.founded_year) {
        setLabelFoundedYear(prev => (prev === activeBand.founded_year ? prev : activeBand.founded_year));
      }
      if (activeBand.ticker) {
        setLabelRosterTicker(prev => (prev === activeBand.ticker ? prev : activeBand.ticker));
      }
      if (activeBand.blurb) {
        setProfileBlurb(prev => (prev === activeBand.blurb ? prev : activeBand.blurb));
      }
    }
  }, [portalRole, activeBand?.id, activeBand?.homebase, activeBand?.founded_year, activeBand?.ticker, activeBand?.blurb]);


  // On-mount: Load from caches & Register network event listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setOfflineSyncStatus('syncing');
      setTimeout(() => {
        setOfflineSyncStatus('synced');
        triggerNotification?.("🌐 Connection restored! All offline changes have been synchronized with the main ledger.");
      }, 1200);
    };
    
    const handleOffline = () => {
      setIsOnline(false);
      triggerNotification?.("Signal outage detected. Nexus Core has switched to local offline cache mode.");
    };

    const handleAvatarUpdateEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      // Guard: Ignore if this update is for a band entity, community band, or release
      if (detail.isBand || detail.type === 'band' || detail.isCommunityBand || detail.is_community_band) {
        return;
      }

      const newAvatarUrl = detail.avatarUrl || detail.avatar_url || detail.logo_url;
      if (newAvatarUrl && typeof newAvatarUrl === 'string') {
        const rawAuthorRole = String(detail.authorRole || detail.workspace_type || detail.portalRole || '').toLowerCase().trim();
        const isLabelEvent = rawAuthorRole === 'label' || rawAuthorRole.includes('record label');
        const isPromoterEvent = !isLabelEvent && (rawAuthorRole === 'promoter' || rawAuthorRole.includes('promoter') || rawAuthorRole.includes('venue'));
        const isCreativeEvent = !isLabelEvent && !isPromoterEvent && (rawAuthorRole === 'creative' || rawAuthorRole.includes('creative'));
        const isBandEvent = !isLabelEvent && !isPromoterEvent && !isCreativeEvent && (rawAuthorRole === 'band' || rawAuthorRole.includes('artist'));
        const isWorkspaceEvent = isLabelEvent || isPromoterEvent || isCreativeEvent || isBandEvent;

        const isUserMatch = Boolean(
          detail.isUserAvatar ||
          detail.target === 'user' ||
          (detail.id && userProfile?.id && detail.id === userProfile.id) ||
          (detail.entityId && userProfile?.label_id && detail.entityId === userProfile.label_id) ||
          (detail.authorName && userProfile?.name && detail.authorName.toLowerCase().trim() === userProfile.name.toLowerCase().trim())
        );

        const isPersonalAvatarUpdate = Boolean(isUserMatch && !isWorkspaceEvent);

        // Do not default to current user if ID belongs to someone else
        const targetUserId = detail.id || (isUserMatch ? userProfile?.id : null);
        const targetName = (detail.authorName || detail.name || (isPersonalAvatarUpdate ? userProfile?.name : '') || '').toLowerCase().trim();

        if (isLabelEvent && isUserMatch) {
          if (portalRole === 'label') {
            setProfileAvatarUrl(newAvatarUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_label_avatar', newAvatarUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              label_avatar: newAvatarUrl,
              label_metadata: { ...(prev.label_metadata || {}), logo_url: newAvatarUrl }
            } : prev);
          }
          setSelectedUserProfile((prev: any) => {
            if (!prev) return prev;
            const prevRole = String(prev.type || prev.account_type || prev.portalRole || prev.role || '').toLowerCase();
            if (prevRole === 'label' || prev.isLabelProfile === true || (detail.entityId && prev.id === detail.entityId)) {
              return { ...prev, avatar: newAvatarUrl, avatar_url: newAvatarUrl, logo_url: newAvatarUrl, label_avatar: newAvatarUrl };
            }
            return prev;
          });
        } else if (isPromoterEvent && isUserMatch) {
          if (portalRole === 'promoter') {
            setProfileAvatarUrl(newAvatarUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_promoter_logo', newAvatarUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              promoter_logo: newAvatarUrl,
              promoter_metadata: { ...(prev.promoter_metadata || {}), logo_url: newAvatarUrl }
            } : prev);
          }
        } else if (isCreativeEvent && isUserMatch) {
          if (portalRole === 'creative') {
            setProfileAvatarUrl(newAvatarUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_creative_avatar', newAvatarUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              creative_avatar: newAvatarUrl,
              creative_metadata: { ...(prev.creative_metadata || {}), avatar_url: newAvatarUrl }
            } : prev);
          }
        } else if (isBandEvent && isUserMatch) {
          if (portalRole === 'band') {
            setProfileAvatarUrl(newAvatarUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              band_logo: newAvatarUrl,
            } : prev);
          }
        } else if (isPersonalAvatarUpdate) {
          if (portalRole !== 'label' && portalRole !== 'promoter' && portalRole !== 'creative' && portalRole !== 'band') {
            setProfileAvatarUrl(newAvatarUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_user_avatar', newAvatarUrl);
            localStorage.setItem('nexus_avatar', newAvatarUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              avatar: newAvatarUrl,
              avatar_url: newAvatarUrl,
              profile_avatar: newAvatarUrl,
              personal_avatar_url: newAvatarUrl,
            } : prev);
          }
          setSelectedUserProfile((prev: any) => {
            if (!prev) return prev;
            const prevRole = String(prev.type || prev.account_type || prev.portalRole || '').toLowerCase();
            const isPrevWorkspace = prevRole === 'label' || prevRole === 'promoter' || prevRole === 'creative' || prevRole === 'band' || prev.isLabelProfile || prev.isPromoterProfile || prev.isCreativeProfile || prev.isBandProfile;
            if (!isPrevWorkspace && (prev.isYou || prev.id === userProfile?.id)) {
              return { ...prev, avatar: newAvatarUrl, avatar_url: newAvatarUrl, logo_url: newAvatarUrl };
            }
            return prev;
          });
        }

        if (!targetUserId && !targetName) return;

        // Dynamically update the author avatar across in-memory feed items strictly within the matching role
        setFeed(prev => prev.map(item => {
          const rawItem = item as any;
          const itemUserId = rawItem.user_id || rawItem.author_id || rawItem.authorId || rawItem.profile_id || item.author?.id;
          const itemName = (item.author?.name || rawItem.authorName || '').toLowerCase().trim();
          const itemHandle = ((item.author as any)?.handle || (item.author as any)?.console_handle || rawItem.authorHandle || '').toLowerCase().trim();
          const itemWs = String(rawItem.workspace_type || rawItem.workspaceType || (item.author as any)?.workspace_type || '').toLowerCase();
          const itemRoleLower = String(rawItem.authorRole || item.author?.role || '').toLowerCase();
          const itemIsBand = Boolean((item.author as any)?.isBand || rawItem.isBand || itemWs === 'band' || itemRoleLower.includes('band') || itemRoleLower.includes('artist'));
          const itemIsLabel = Boolean(!itemIsBand && (itemWs === 'label' || itemRoleLower.includes('label')));
          const itemIsCreative = Boolean(!itemIsBand && !itemIsLabel && (itemWs === 'creative' || itemRoleLower.includes('creative')));
          const itemIsPromoter = Boolean(!itemIsBand && !itemIsLabel && !itemIsCreative && (itemWs === 'promoter' || itemRoleLower.includes('promoter') || itemRoleLower.includes('venue')));
          const itemIsAnyWorkspace = itemIsBand || itemIsLabel || itemIsCreative || itemIsPromoter;

          if (isLabelEvent && !itemIsLabel) return item;
          if (isPromoterEvent && !itemIsPromoter) return item;
          if (isCreativeEvent && !itemIsCreative) return item;
          if (isBandEvent && !itemIsBand) return item;
          if (isPersonalAvatarUpdate && itemIsAnyWorkspace) return item;

          const isMatchingPost = Boolean(
            (targetUserId && itemUserId === targetUserId) ||
            (targetName && (
              itemName === targetName ||
              itemName.includes(targetName) ||
              targetName.includes(itemName) ||
              (targetName.includes('miguel') && (itemName.includes('bdmceo') || itemHandle.includes('bdmceo'))) ||
              (targetName.includes('bdmceo') && itemName.includes('miguel'))
            )) ||
            (isUserMatch && (rawItem.isYou === true || item.author?.isYou === true))
          );

          if (isMatchingPost) {
            return {
              ...item,
              authorAvatar: newAvatarUrl,
              avatar: newAvatarUrl,
              avatar_url: newAvatarUrl,
              author_avatar: newAvatarUrl,
              author: {
                ...item.author,
                avatar: newAvatarUrl,
                avatar_url: newAvatarUrl
              }
            };
          }
          return item;
        }));
      }
    };

    const handleCoverUpdateEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      const newCoverUrl = detail.coverUrl || detail.cover_url || detail.banner_url || detail.bannerUrl;
      if (newCoverUrl && typeof newCoverUrl === 'string') {
        const rawAuthorRole = String(detail.authorRole || detail.workspace_type || detail.portalRole || '').toLowerCase().trim();
        const isLabelEvent = rawAuthorRole === 'label' || rawAuthorRole.includes('record label');
        const isPromoterEvent = !isLabelEvent && (rawAuthorRole === 'promoter' || rawAuthorRole.includes('promoter') || rawAuthorRole.includes('venue'));
        const isCreativeEvent = !isLabelEvent && !isPromoterEvent && (rawAuthorRole === 'creative' || rawAuthorRole.includes('creative'));
        const isBandEvent = !isLabelEvent && !isPromoterEvent && !isCreativeEvent && (rawAuthorRole === 'band' || rawAuthorRole.includes('artist'));
        const isWorkspaceEvent = isLabelEvent || isPromoterEvent || isCreativeEvent || isBandEvent;

        const isUserMatch = Boolean(
          (detail.id && userProfile?.id && detail.id === userProfile.id) ||
          (detail.entityId && userProfile?.label_id && detail.entityId === userProfile.label_id) ||
          (detail.authorName && userProfile?.name && detail.authorName.toLowerCase().trim() === userProfile.name.toLowerCase().trim()) ||
          detail.isUser ||
          !detail.id
        );

        if (!isUserMatch) return;

        if (isLabelEvent) {
          if (portalRole === 'label') {
            setProfileCoverUrl(newCoverUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_label_banner', newCoverUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              label_banner: newCoverUrl,
              label_metadata: { ...(prev.label_metadata || {}), banner_url: newCoverUrl }
            } : prev);
          }
          setSelectedUserProfile((prev: any) => {
            if (!prev) return prev;
            const prevRole = String(prev.type || prev.account_type || prev.portalRole || prev.role || '').toLowerCase();
            if (prevRole === 'label' || prev.isLabelProfile === true || (detail.entityId && prev.id === detail.entityId)) {
              return { ...prev, banner: newCoverUrl, banner_url: newCoverUrl, cover_url: newCoverUrl, label_banner: newCoverUrl };
            }
            return prev;
          });
        } else if (isPromoterEvent) {
          if (portalRole === 'promoter') {
            setProfileCoverUrl(newCoverUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_promoter_cover', newCoverUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              promoter_cover_image: newCoverUrl,
              promoter_metadata: { ...(prev.promoter_metadata || {}), banner_url: newCoverUrl }
            } : prev);
          }
        } else if (isCreativeEvent) {
          if (portalRole === 'creative') {
            setProfileCoverUrl(newCoverUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_creative_banner', newCoverUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              creative_banner: newCoverUrl,
              creative_metadata: { ...(prev.creative_metadata || {}), banner_url: newCoverUrl }
            } : prev);
          }
        } else if (isBandEvent) {
          if (portalRole === 'band') {
            setProfileCoverUrl(newCoverUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              band_cover: newCoverUrl,
            } : prev);
          }
        } else if (!isWorkspaceEvent) {
          if (portalRole !== 'label' && portalRole !== 'promoter' && portalRole !== 'creative' && portalRole !== 'band') {
            setProfileCoverUrl(newCoverUrl);
          }
          if (typeof window !== 'undefined') {
            localStorage.setItem('nexus_user_banner', newCoverUrl);
            localStorage.setItem('nexus_banner', newCoverUrl);
          }
          if (setUserProfile) {
            setUserProfile((prev: any) => prev ? {
              ...prev,
              banner: newCoverUrl,
              banner_url: newCoverUrl,
              cover_url: newCoverUrl,
              profile_cover: newCoverUrl,
            } : prev);
          }
          setSelectedUserProfile((prev: any) => {
            if (!prev) return prev;
            const prevRole = String(prev.type || prev.account_type || prev.portalRole || '').toLowerCase();
            const isPrevWorkspace = prevRole === 'label' || prevRole === 'promoter' || prevRole === 'creative' || prevRole === 'band' || prev.isLabelProfile || prev.isPromoterProfile || prev.isCreativeProfile || prev.isBandProfile;
            if (!isPrevWorkspace && (prev.isYou || prev.id === userProfile?.id)) {
              return { ...prev, banner: newCoverUrl, banner_url: newCoverUrl, cover_url: newCoverUrl };
            }
            return prev;
          });
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('nexus_avatar_updated', handleAvatarUpdateEvent);
    window.addEventListener('nexus_cover_updated', handleCoverUpdateEvent);

    const currentUserId = userProfile?.id || 'guest';
    const userChanged = lastLoadedUserIdRef.current !== currentUserId;
    const roleChanged = lastLoadedPortalRoleRef.current !== portalRole || userChanged;
    
    lastLoadedPortalRoleRef.current = portalRole;
    lastLoadedUserIdRef.current = currentUserId;

    if (roleChanged) {
      isLoadedRef.current = false;

      // Reset to defaults first based on portalRole to avoid state leaking / overwriting professional profiles
      
      const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
      const savedUserLoc = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_location') : null;
      const signupLocation = (userProfile?.city && userProfile?.state_province) ? formatCleanLocation(userProfile.city, userProfile.state_province) : (userProfile?.city ? userProfile.city : null);
      const fallbackHometown = (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit')))
        ? formatCleanLocation(savedUserLoc)
        : 'Denison, TX';
      
      let defaultName = '';
      let defaultHandle = '';
      let defaultAvatar = null;
      let defaultCover = null;
      let defaultLocation = (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit')))
        ? formatCleanLocation(savedUserLoc)
        : (signupLocation || userProfile?.location_code || userProfile?.city_state || fallbackHometown);
      let defaultGenres = (userProfile?.genre_tags && userProfile.genre_tags.length > 0) ? userProfile.genre_tags : ['Death Metal', 'Technical Death Metal', 'Grindcore'];
      let defaultFavoriteSong = '';
      let defaultBlurb = '';
      let defaultStealthMode = false;
      let defaultHideTicketPresales = false;
      let defaultShowMerchDropsOnlyFromFollowed = false;
      let defaultShowFollowedOnly = false;
      let defaultPushNotifications = true;
      let defaultLocationServices = true;

      if (portalRole === 'fan_only') {
        defaultName = userProfile?.full_name || userProfile?.legal_name || userProfile?.name || userProfile?.screen_name || 'Fan Listener';
        defaultHandle = userProfile?.console_handle || userProfile?.screen_name?.replace(/\s+/g, '') || 'fan_core';
        defaultAvatar = userProfile?.avatar_url || 'FL';
        defaultCover = userProfile?.banner_url || null;
        defaultLocation = (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit')))
          ? formatCleanLocation(savedUserLoc)
          : (signupLocation || userProfile?.location_code || 'Denison, TX');
        defaultGenres = (userProfile?.genre_tags && userProfile.genre_tags.length > 0) ? userProfile.genre_tags : ['Goregrind', 'Slam', 'Brutal Death Metal', 'Death Metal'];
      } else if (portalRole === 'industry_pro' || portalRole === 'industry pro') {
        defaultName = userProfile?.full_name || userProfile?.legal_name || userProfile?.name || 'Industry Pro';
        defaultHandle = userProfile?.console_handle || userProfile?.handle || (userProfile?.screen_name || userProfile?.name || '').replace(/\s+/g, '') || 'pro_user';
        defaultAvatar = userProfile?.avatar_url || null;
        defaultCover = userProfile?.banner_url || null;
        defaultLocation = (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit')))
          ? formatCleanLocation(savedUserLoc)
          : (signupLocation || userProfile?.location_code || userProfile?.city_state || 'Denison, TX');
        defaultGenres = (userProfile?.genre_tags && userProfile.genre_tags.length > 0) ? userProfile.genre_tags : ['Death Metal', 'Technical Death Metal', 'Grindcore'];
        defaultFavoriteSong = '';
      } else {
        // Professional portals
        defaultName = portalRole === 'band' ? resolveBandName(resolvedActiveBand || activeBand, userProfile)
          : portalRole === 'creative' ? resolveCreativeName(userProfile)
          : portalRole === 'promoter' ? resolvePromoterName(userProfile)
          : portalRole === 'label' ? (userProfile?.label_company_name || 'Pro Label')
          : (userProfile?.full_name || userProfile?.legal_name || userProfile?.name || 'Pro Account');

        defaultHandle = portalRole === 'band' ? resolveBandHandle(resolvedActiveBand || activeBand, userProfile)
          : portalRole === 'creative' ? resolveCreativeHandle(userProfile)
          : portalRole === 'promoter' ? resolvePromoterHandle(userProfile)
          : portalRole === 'label' ? (userProfile?.label_url_slug || 'label_pro')
          : (userProfile?.console_handle || userProfile?.handle || 'pro_account');

        defaultAvatar = portalRole === 'band' ? resolveBandLogo(resolvedActiveBand || activeBand, userProfile)
          : portalRole === 'label' ? (userProfile?.label_avatar || null)
          : portalRole === 'creative' ? resolveCreativeLogo(userProfile)
          : portalRole === 'promoter' ? resolvePromoterLogo(userProfile)
          : (userProfile?.avatar_url || userProfile?.avatar || userProfile?.profile_avatar || (typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null) || null);

        defaultCover = portalRole === 'band' ? resolveBandCover(resolvedActiveBand || activeBand, userProfile)
          : portalRole === 'label' ? (userProfile?.label_banner || null)
          : portalRole === 'creative' ? resolveCreativeCover(userProfile)
          : portalRole === 'promoter' ? resolvePromoterCover(userProfile)
          : (userProfile?.banner_url || null);

        defaultLocation = portalRole === 'band' ? resolveBandLocation(resolvedActiveBand || activeBand, userProfile)
          : portalRole === 'label' && userProfile?.label_headquarters ? userProfile.label_headquarters 
          : portalRole === 'creative' && userProfile?.creative_metadata?.base_location ? userProfile.creative_metadata.base_location
          : portalRole === 'promoter' ? resolvePromoterLocation(userProfile)
          : (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit'))) ? formatCleanLocation(savedUserLoc) : (signupLocation || userProfile?.location_code || userProfile?.city_state || fallbackHometown);
      }

      setProfileFullLegalName(defaultName);
      setProfileHandle(defaultHandle);
      setProfileAvatarUrl(defaultAvatar);
      setProfileCoverUrl(defaultCover);
      setProfileLocation(defaultLocation);
      setProfileGenres(defaultGenres);
      setProfileFavoriteSong(defaultFavoriteSong);
      setProfileBlurb(defaultBlurb);
      setProfileStealthMode(defaultStealthMode);
      setFilterHideTicketPresales(defaultHideTicketPresales);
      setFilterShowMerchDropsOnlyFromFollowed(defaultShowMerchDropsOnlyFromFollowed);
      setFilterShowFollowedOnly(defaultShowFollowedOnly);
      setPrefPushNotifications(defaultPushNotifications);
      setPrefLocationServices(defaultLocationServices);

      const profileCacheKey = `nexus_${portalRole}_profile_v1_${userProfile?.id || 'guest'}`;

      // Initial load sequence
let loadedFromLocalStorage = false;
try {
  const parsed = loadProfileLocalStorageCache(portalRole, userProfile?.id);
  if (parsed) {
    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);

    if (portalRole === 'band') {
      setProfileFullLegalName(resolveBandName(resolvedActiveBand || activeBand, userProfile));
      setProfileHandle(resolveBandHandle(resolvedActiveBand || activeBand, userProfile));
      setProfileAvatarUrl(resolveBandLogo(resolvedActiveBand || activeBand, userProfile));
      setProfileCoverUrl(resolveBandCover(resolvedActiveBand || activeBand, userProfile));
      setProfileLocation(resolveBandLocation(resolvedActiveBand || activeBand, userProfile));
      setProfileBlurb(resolveBandBio(resolvedActiveBand || activeBand, userProfile));
    } else if (portalRole !== 'industry_pro' && portalRole !== 'fan_only') {
      // Keep live parent values instead of overriding with stale localStorage cache
      const parentName = portalRole === 'creative' ? userProfile?.creative_metadata?.business_name || userProfile?.business_name || userProfile?.full_name
        : portalRole === 'promoter' ? userProfile?.promoter_metadata?.brand_name 
        : portalRole === 'label' ? userProfile?.label_company_name 
        : userProfile?.name || userProfile?.full_name;
      
      const safeParsedLegal = parsed.profileFullLegalName && (isOwnerMiguel || (!parsed.profileFullLegalName.toLowerCase().includes('miguel') && !parsed.profileFullLegalName.toLowerCase().includes('goregrinder')))
        ? parsed.profileFullLegalName
        : null;

      setProfileFullLegalName(parentName || safeParsedLegal || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Pro Account'));

      const parentHandle = portalRole === 'creative' ? (userProfile?.creative_metadata?.business_name || userProfile?.business_name)?.toLowerCase().replace(/\s+/g, '')
        : portalRole === 'promoter' ? userProfile?.promoter_metadata?.brand_name?.toLowerCase().replace(/\s+/g, '')
        : portalRole === 'label' ? userProfile?.label_url_slug
        : null;

      if (parentHandle) {
        setProfileHandle(parentHandle);
      } else if (parsed.profileHandle && (isOwnerMiguel || (!parsed.profileHandle.toLowerCase().includes('bdmceo') && !parsed.profileHandle.toLowerCase().includes('goregrinder')))) {
        setProfileHandle(parsed.profileHandle);
      }

      const parentAvatar = portalRole === 'label' ? (userProfile?.label_avatar || (typeof window !== 'undefined' ? localStorage.getItem('nexus_label_avatar') : null))
        : portalRole === 'creative' ? resolveCreativeLogo(userProfile)
        : portalRole === 'promoter' ? resolvePromoterLogo(userProfile)
        : (userProfile?.avatar_url || userProfile?.avatar || userProfile?.profile_avatar || (typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null));
      
      if (parentAvatar) setProfileAvatarUrl(parentAvatar);
      else if (parsed.profileAvatarUrl && (isOwnerMiguel || !parsed.profileAvatarUrl.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) setProfileAvatarUrl(parsed.profileAvatarUrl);

      const parentCover = portalRole === 'label' ? userProfile?.label_banner 
        : portalRole === 'creative' ? userProfile?.creative_banner || userProfile?.banner_url
        : portalRole === 'promoter' ? (userProfile as any)?.promoter_cover_image 
        : userProfile?.banner_url;
      
      if (parentCover) setProfileCoverUrl(parentCover);
      else if (parsed.profileCoverUrl && (isOwnerMiguel || !parsed.profileCoverUrl.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) setProfileCoverUrl(parsed.profileCoverUrl);

    } else {
      const uName = userProfile?.full_name || userProfile?.legal_name || userProfile?.name || userProfile?.screen_name;
      if (uName && uName !== 'New User' && uName !== '' && (isOwnerMiguel || (!uName.toLowerCase().includes('miguel') && !uName.toLowerCase().includes('goregrinder')))) {
        setProfileFullLegalName(uName);
      } else if (parsed.profileFullLegalName && (isOwnerMiguel || (!parsed.profileFullLegalName.toLowerCase().includes('miguel') && !parsed.profileFullLegalName.toLowerCase().includes('goregrinder')))) {
        setProfileFullLegalName(parsed.profileFullLegalName);
      } else {
        setProfileFullLegalName(isOwnerMiguel ? 'Miguel Goregrinder Medina' : (userProfile?.email ? userProfile.email.split('@')[0] : 'Scene Member'));
      }

      const uAvatar = userProfile?.avatar_url;
      const defaultAvatar = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Icon%20Circuits.png';
      if (uAvatar && uAvatar !== defaultAvatar && (isOwnerMiguel || !uAvatar.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) {
        setProfileAvatarUrl(uAvatar);
      } else if (parsed.profileAvatarUrl && (isOwnerMiguel || !parsed.profileAvatarUrl.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) {
        setProfileAvatarUrl(parsed.profileAvatarUrl);
      }

      const uCover = userProfile?.banner_url;
      if (uCover && (isOwnerMiguel || !uCover.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) {
        setProfileCoverUrl(uCover);
      } else if (parsed.profileCoverUrl && (isOwnerMiguel || !parsed.profileCoverUrl.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80'))) {
        setProfileCoverUrl(parsed.profileCoverUrl);
      }
    }

    const uHandle = userProfile?.handle || userProfile?.console_handle || userProfile?.screen_name?.replace(/\s+/g, '');
    if (uHandle && uHandle !== '' && (isOwnerMiguel || (!uHandle.toLowerCase().includes('bdmceo') && !uHandle.toLowerCase().includes('goregrinder')))) {
      setProfileHandle(uHandle.startsWith('@') ? uHandle : `@${uHandle}`);
    } else if (parsed.profileHandle && (isOwnerMiguel || (!parsed.profileHandle.toLowerCase().includes('bdmceo') && !parsed.profileHandle.toLowerCase().includes('goregrinder')))) {
      setProfileHandle(parsed.profileHandle.startsWith('@') ? parsed.profileHandle : `@${parsed.profileHandle}`);
    } else {
      const fallbackH = isOwnerMiguel ? '@bdmCEO' : (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel') ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : (userProfile?.email ? `@${userProfile.email.split('@')[0]}` : '@user'));
      setProfileHandle(fallbackH);
    }

    const uEmail = userProfile?.email;
    if (uEmail && uEmail !== '') {
      setProfileEmail(uEmail);
    } else if (parsed.profileEmail) {
      setProfileEmail(parsed.profileEmail);
    }

    if (parsed.profilePassword) setProfilePassword(parsed.profilePassword);

    const uPin = (userProfile as any)?.pin;
    if (uPin && uPin !== '') {
      setProfilePin(uPin);
    } else if (parsed.profilePin) {
      setProfilePin(parsed.profilePin);
    }

    const savedUserLoc = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_location') : null;
    const uLoc = (userProfile?.city && userProfile?.state_province)
      ? formatCleanLocation(userProfile.city, userProfile.state_province)
      : (userProfile?.location_code || userProfile?.city_state || userProfile?.location || userProfile?.city);
    if (savedUserLoc && (!isOwnerMiguel || !savedUserLoc.toLowerCase().includes('detroit'))) {
      setProfileLocation(formatCleanLocation(savedUserLoc));
    } else if (uLoc && uLoc !== '' && (!isOwnerMiguel || !uLoc.toLowerCase().includes('detroit'))) {
      setProfileLocation(formatCleanLocation(uLoc));
    } else if (parsed.profileLocation && (!isOwnerMiguel || !parsed.profileLocation.toLowerCase().includes('detroit'))) {
      setProfileLocation(formatCleanLocation(parsed.profileLocation));
    } else {
      setProfileLocation('Denison, TX');
    }

    if (parsed.profileGenres) setProfileGenres(parsed.profileGenres);
    if (parsed.profilePrimaryGenres) setProfilePrimaryGenres(parsed.profilePrimaryGenres);
    if (parsed.profileMicroGenres) setProfileMicroGenres(parsed.profileMicroGenres);
    if (parsed.profileTopSongArtist !== undefined) setProfileTopSongArtist(parsed.profileTopSongArtist);
    if (parsed.profileTopSongTitle !== undefined) setProfileTopSongTitle(parsed.profileTopSongTitle);
    if (parsed.profileFavoriteSong) setProfileFavoriteSong(parsed.profileFavoriteSong);
    if (parsed.profileTopSongUrl) setProfileTopSongUrl(parsed.profileTopSongUrl);
    if (parsed.profileSceneRoles) {
      let roles = parsed.profileSceneRoles;
      if (portalRole === 'label') {
        roles = roles.filter((r: string) => r !== 'Musician' && r !== 'Artist');
        if (!roles.includes('Record Label')) roles.push('Record Label');
      }
      setProfileSceneRoles(roles);
    }
    if (parsed.profileBlurb) setProfileBlurb(parsed.profileBlurb);
    if (parsed.profileStealthMode !== undefined) setProfileStealthMode(parsed.profileStealthMode);
    if (parsed.filterHideTicketPresales !== undefined) setFilterHideTicketPresales(parsed.filterHideTicketPresales);
    if (parsed.filterShowMerchDropsOnlyFromFollowed !== undefined) setFilterShowMerchDropsOnlyFromFollowed(parsed.filterShowMerchDropsOnlyFromFollowed);
    if (parsed.filterShowFollowedOnly !== undefined) setFilterShowFollowedOnly(parsed.filterShowFollowedOnly);
    if (parsed.prefPushNotifications !== undefined) setPrefPushNotifications(parsed.prefPushNotifications);
    if (parsed.prefLocationServices !== undefined) setPrefLocationServices(parsed.prefLocationServices);
    if (parsed.birthday_month !== undefined && parsed.birthday_month !== null) setProfileBirthdayMonth(Number(parsed.birthday_month));
    if (parsed.birthday_day !== undefined && parsed.birthday_day !== null) setProfileBirthdayDay(Number(parsed.birthday_day));
    if (typeof parsed.show_birthday_shoutout === 'boolean') setProfileShowBirthdayShoutout(parsed.show_birthday_shoutout);
    
    loadedFromLocalStorage = true;
    isLoadedRef.current = true;
  }
} catch (e) {
  console.error("Error loading offline profile cache", e);
}

      // Try IndexedDB as secondary robust backup
loadProfileIndexedDBCache(portalRole, userProfile?.id).then((data: any) => {
  if (data) {
    // Helper to reject base64 strings from being treated as valid image URLs
    const getCleanUrl = (url: string | null | undefined) => {
      if (!url) return null;
      if (url.startsWith('data:image')) return null; // Blocks base64 leaks!
      return url;
    };

    // Restore avatar and cover urls using centralized resolvers and only if valid
    const resolvedHydratedAvatar = resolveEffectiveAvatar(portalRole, resolvedActiveBand || activeBand, userProfile, data?.profileAvatarUrl);
    if (resolvedHydratedAvatar && isValidStorageOrImageUrl(resolvedHydratedAvatar)) {
      setProfileAvatarUrl(resolvedHydratedAvatar);
    }
    const resolvedHydratedCover = resolveEffectiveCover(portalRole, resolvedActiveBand || activeBand, userProfile, data?.profileCoverUrl);
    if (resolvedHydratedCover && isValidStorageOrImageUrl(resolvedHydratedCover)) {
      setProfileCoverUrl(resolvedHydratedCover);
    }

    if (!loadedFromLocalStorage) {
      if (portalRole === 'band') {
        setProfileFullLegalName(resolveBandName(resolvedActiveBand || activeBand, userProfile));
        setProfileHandle(resolveBandHandle(resolvedActiveBand || activeBand, userProfile));
      } else if (portalRole !== 'industry_pro' && portalRole !== 'fan_only') {
        const parentName = portalRole === 'creative' ? userProfile?.creative_metadata?.business_name || userProfile?.business_name 
          : portalRole === 'promoter' ? userProfile?.promoter_metadata?.brand_name 
          : portalRole === 'label' ? userProfile?.label_company_name 
          : userProfile?.name || userProfile?.full_name;
        
        setProfileFullLegalName(parentName || data.profileFullLegalName || 'Pro Account');

        const parentHandle = portalRole === 'creative' ? (userProfile?.creative_metadata?.business_name || userProfile?.business_name)?.toLowerCase().replace(/\s+/g, '')
          : portalRole === 'promoter' ? userProfile?.promoter_metadata?.brand_name?.toLowerCase().replace(/\s+/g, '')
          : portalRole === 'label' ? userProfile?.label_url_slug
          : null;
        
        setProfileHandle(parentHandle || data.profileHandle || 'pro_account');
      } else {
        const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
        const authenticName = userProfile?.full_name || userProfile?.legal_name || userProfile?.name || userProfile?.screen_name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : (data.profileFullLegalName || (userProfile?.email ? userProfile.email.split('@')[0] : 'Scene Member')));
        setProfileFullLegalName(authenticName);
        if (data.profileHandle && (isOwnerMiguel || (!data.profileHandle.toLowerCase().includes('bdmceo') && !data.profileHandle.toLowerCase().includes('goregrinder')))) {
          setProfileHandle(data.profileHandle.startsWith('@') ? data.profileHandle : `@${data.profileHandle}`);
        } else {
          const fallbackH = isOwnerMiguel ? '@bdmCEO' : (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel') ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : (userProfile?.email ? `@${userProfile.email.split('@')[0]}` : '@user'));
          setProfileHandle(fallbackH);
        }
      }

      if (data.profileEmail) setProfileEmail(data.profileEmail);
      if (data.profilePassword) setProfilePassword(data.profilePassword);
      if (data.profilePin) setProfilePin(data.profilePin);
      
      if (portalRole === 'label' && userProfile?.label_headquarters) {
        setProfileLocation(userProfile.label_headquarters);
      } else if (data.profileLocation && (!isOwnerMiguel || !data.profileLocation.toLowerCase().includes('detroit'))) {
        setProfileLocation(formatCleanLocation(data.profileLocation));
      } else if (isOwnerMiguel) {
        setProfileLocation('Denison, TX');
      }

      if (data.profileGenres) setProfileGenres(data.profileGenres);
      if (data.profilePrimaryGenres) setProfilePrimaryGenres(data.profilePrimaryGenres);
      if (data.profileMicroGenres) setProfileMicroGenres(data.profileMicroGenres);
      if (data.profileTopSongArtist !== undefined) setProfileTopSongArtist(data.profileTopSongArtist);
      if (data.profileTopSongTitle !== undefined) setProfileTopSongTitle(data.profileTopSongTitle);
      if (data.profileFavoriteSong) setProfileFavoriteSong(data.profileFavoriteSong);
      if (data.profileTopSongUrl) setProfileTopSongUrl(data.profileTopSongUrl);
      if (data.profileSceneRoles) {
        let roles = data.profileSceneRoles;
        if (portalRole === 'label') {
          roles = roles.filter((r: string) => r !== 'Musician' && r !== 'Artist');
          if (!roles.includes('Record Label')) roles.push('Record Label');
        }
        setProfileSceneRoles(roles);
      }
      if (data.profileBlurb) setProfileBlurb(data.profileBlurb);
      if (data.profileStealthMode !== undefined) setProfileStealthMode(data.profileStealthMode);
      if (data.filterHideTicketPresales !== undefined) setFilterHideTicketPresales(data.filterHideTicketPresales);
      if (data.filterShowMerchDropsOnlyFromFollowed !== undefined) setFilterShowMerchDropsOnlyFromFollowed(data.filterShowMerchDropsOnlyFromFollowed);
      if (data.filterShowFollowedOnly !== undefined) setFilterShowFollowedOnly(data.filterShowFollowedOnly);
      if (data.prefPushNotifications !== undefined) setPrefPushNotifications(data.prefPushNotifications);
      if (data.prefLocationServices !== undefined) setPrefLocationServices(data.prefLocationServices);
      if (data.birthday_month !== undefined && data.birthday_month !== null) setProfileBirthdayMonth(Number(data.birthday_month));
      if (data.birthday_day !== undefined && data.birthday_day !== null) setProfileBirthdayDay(Number(data.birthday_day));
      if (typeof data.show_birthday_shoutout === 'boolean') setProfileShowBirthdayShoutout(data.show_birthday_shoutout);
    }
  }
  isLoadedRef.current = true;
}).catch(err => {
  console.warn("IndexedDB connection failed, falling back:", err);
  isLoadedRef.current = true;
});
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('nexus_avatar_updated', handleAvatarUpdateEvent);
      window.removeEventListener('nexus_cover_updated', handleCoverUpdateEvent);
    };
  }, [portalRole, userProfile?.id, activeBand?.id]);

  // Core background autosave has been disabled to protect user profiles from silent corruption or overrides.
  // Profile settings are only updated when explicitly saved by the user and authorized via PIN code entry.
  useEffect(() => {
    // Left empty to prevent autosave corruption.
  }, []);




  // Real-time syncing for chats and notifications is delegated to useSocialFeedSync hook

  // Payment OAuth Connections States
  const [isGooglePayConnected, setIsGooglePayConnected] = useState(false);
  const [isApplePayConnected, setIsApplePayConnected] = useState(false);
  const [isPaypalConnected, setIsPaypalConnected] = useState(false);
  const [isConnectingPayment, setIsConnectingPayment] = useState<string | null>(null); // 'google' | 'apple' | 'paypal' | null

  // NEW TAB NAVIGATION STATE (normalized so cross-workspace keys like 'social'/'creative'/'JOBS' never blank the view)
  type SocialSubTab = 'feed' | 'shop' | 'forum' | 'messages' | 'gallery' | 'reels' | 'clips';
  const normalizeSocialSubTab = useCallback((rawTab: unknown): SocialSubTab => {
    const normalized = String(rawTab || '').trim().toLowerCase();
    if (normalized === 'feed' || normalized === 'shop' || normalized === 'forum' || normalized === 'messages' || normalized === 'gallery' || normalized === 'reels' || normalized === 'clips') {
      return normalized as SocialSubTab;
    }
    if (normalized === 'photopit') return 'gallery';
    return 'feed';
  }, []);

  const [activeTab, setActiveTabRaw] = useState<SocialSubTab>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const urlTab = String(sp.get('tab') || '').trim().toLowerCase();
      if (urlTab === 'clips' || urlTab === 'reels') return 'clips';
      if (urlTab === 'photopit' || urlTab === 'gallery') return 'gallery';
      if (urlTab === 'shop' || urlTab === 'forum' || urlTab === 'messages') return urlTab as SocialSubTab;
      if (!urlTab && sp.get('thread')) return 'forum';
    } catch (_) {}
    return 'feed';
  });

  const setActiveTab = useCallback(
    (next: SocialSubTab | string | ((prev: SocialSubTab) => SocialSubTab | string)) => {
      setActiveTabRaw((prev) =>
        normalizeSocialSubTab(typeof next === 'function' ? next(prev) : next)
      );
    },
    [normalizeSocialSubTab]
  );

  // When switching workspaces/portals (e.g., Creative -> Industry Pro), ensure activeTab normalizes cleanly to 'feed'
  const prevWorkspaceSwitchKeyRef = useRef<string>(
    `${portalRole || ''}::${userProfile?.active_workspace || ''}`
  );
  useEffect(() => {
    const nextKey = `${portalRole || ''}::${userProfile?.active_workspace || ''}`;
    if (prevWorkspaceSwitchKeyRef.current !== nextKey) {
      prevWorkspaceSwitchKeyRef.current = nextKey;
      setActiveTabRaw('feed');
    } else {
      setActiveTabRaw((prev) => normalizeSocialSubTab(prev));
    }
  }, [portalRole, userProfile?.active_workspace, normalizeSocialSubTab]);

  const [isLiveTonightOpen, setIsLiveTonightOpen] = useState(true);

  useEffect(() => {
    if (activeTab === 'messages') {
      setIsLiveTonightOpen(false);
    } else {
      setIsLiveTonightOpen(true);
    }
  }, [activeTab]);

  // Social sub-tab & overlay stack for swipe-right-to-go-back
  const socialTabHistoryRef = useRef<Array<'feed' | 'shop' | 'forum' | 'messages' | 'gallery' | 'reels' | 'clips'>>([]);
  const prevSocialTabRef = useRef<'feed' | 'shop' | 'forum' | 'messages' | 'gallery' | 'reels' | 'clips'>(activeTab);
  const isRestoringSocialTabRef = useRef(false);

  useEffect(() => {
    const prev = prevSocialTabRef.current;
    if (isRestoringSocialTabRef.current) {
      isRestoringSocialTabRef.current = false;
      prevSocialTabRef.current = activeTab;
      return;
    }
    if (prev !== activeTab) {
      const stack = socialTabHistoryRef.current;
      if (stack[stack.length - 1] !== prev) {
        stack.push(prev);
        if (stack.length > 15) stack.shift();
      }
      prevSocialTabRef.current = activeTab;
    }
  }, [activeTab]);

  const latestSocialBackRef = useRef<any>(null);

  const deepLinkShowsRef = useRef({ liveEvents, propShows });
  deepLinkShowsRef.current = { liveEvents, propShows };

  // Deep-link listeners for push notification taps (DM -> INBOX, Show Reminder -> Event Companion)
  useEffect(() => {
    const openShowByPayload = async (payload: { showId?: string; targetId?: string; title?: string }) => {
      const targetShowId = String(payload?.showId || payload?.targetId || '').trim();
      const targetTitle = String(payload?.title || '').toLowerCase().trim();
      setActiveTab('feed');

      const { liveEvents: curLiveEvents, propShows: curPropShows } = deepLinkShowsRef.current;
      const candidates = [
        ...(Array.isArray(curLiveEvents) ? curLiveEvents : []),
        ...(Array.isArray(curPropShows) ? curPropShows : []),
      ];

      let matched = candidates.find(
        (ev: any) =>
          (targetShowId && String(ev?.id || '').trim() === targetShowId) ||
          (targetTitle &&
            (String(ev?.headliner || '').toLowerCase().trim() === targetTitle ||
              String(ev?.name || '').toLowerCase().trim() === targetTitle ||
              String(ev?.show_name || '').toLowerCase().trim() === targetTitle))
      );

      if (!matched && targetShowId) {
        try {
          const sb = getSupabase?.();
          if (sb) {
            const { data: showRow } = await sb
              .from('shows')
              .select(SHOW_LIST_COLUMNS)
              .eq('id', targetShowId)
              .maybeSingle();
            if (showRow) {
              const row = showRow as any;
              matched = {
                ...row,
                headliner: row.headliner || row.name || row.show_name || 'Live Show',
                venue: row.venue_name || row.venue || 'Venue',
                date: row.show_date || row.date || 'Upcoming',
                time: row.doors_time ? `Doors ${row.doors_time}` : 'Doors TBA',
              };
            }
          }
        } catch {
          // fallback below
        }
      }

      if (matched) {
        setActiveEventData(matched);
        setIsEventModeActive(true);
        setShowMapModal(false);
      } else if (payload && (payload as any).venue && (payload as any).headliner) {
        setActiveEventData(payload);
        setIsEventModeActive(true);
        setShowMapModal(false);
      } else {
        setShowMapModal(true);
      }
    };

    const handleOpenInboxThread = () => {
      setActiveTab('messages');
    };

    const handleNavigateFeedTab = (e: any) => {
      const nextTab = String(e?.detail || '').trim().toLowerCase();
      if (nextTab === 'feed' || nextTab === 'shop' || nextTab === 'forum' || nextTab === 'messages' || nextTab === 'gallery' || nextTab === 'reels' || nextTab === 'clips') {
        setActiveTab(nextTab as any);
      } else if (nextTab === 'photopit') {
        setActiveTab('gallery');
      }
    };

    const handleOpenShowDetails = (e: any) => {
      openShowByPayload(e?.detail || {});
    };

    window.addEventListener('nexus_open_inbox_thread', handleOpenInboxThread);
    window.addEventListener('nexus_navigate_feed_tab', handleNavigateFeedTab);
    window.addEventListener('nexus_open_show_details', handleOpenShowDetails);

    // Consume any pending cold-launch deep-link if already buffered before mount
    const pendingShow = consumePendingShowDeepLink();
    if (pendingShow) {
      openShowByPayload(pendingShow);
    } else if (peekPendingDmThread()) {
      setActiveTab('messages');
    }

    return () => {
      window.removeEventListener('nexus_open_inbox_thread', handleOpenInboxThread);
      window.removeEventListener('nexus_navigate_feed_tab', handleNavigateFeedTab);
      window.removeEventListener('nexus_open_show_details', handleOpenShowDetails);
    };
  }, []);

  // Shop merchandise state & categories
  const [selectedShopItem, setSelectedShopItem] = useState<any | null>(null);
  const [activeStory, setActiveStory] = useState<any | null>(null);
  const [isComposerModalOpen, setIsComposerModalOpen] = useState<boolean>(false);
  const [shopPage, setShopPage] = useState<number>(1);

  useEffect(() => {
    setShopPage(1);
  }, [shopCategory, shopSearchQuery]);

  useEffect(() => {
    if (portalRole === 'label') {
      setShopBrandFilter(userProfile?.label_company_name || 'TDF');
    }
  }, [portalRole, userProfile?.label_company_name]);

  // Centralized high-performance gallery state
  const [gallerySearchQuery, setGallerySearchQuery] = useState('');
  const [galleryLimit, setGalleryLimit] = useState(12);
  const [selectedGalleryItem, setSelectedGalleryItem] = useState<any | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string>('All Photos');
  const [foldersList, setFoldersList] = useState<string[]>(['All Photos', 'Profile Pics', 'Cover Images']);
  const [newFolderName, setNewFolderName] = useState('');
  const [showFolderCreator, setShowFolderCreator] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<string | null>(null);
  const [pendingCaption, setPendingCaption] = useState<string>('');
  const [pendingFolder, setPendingFolder] = useState<string>('Profile Pics');
  const [selectedSecondaryUserProfile, setSelectedSecondaryUserProfile] = useState<any | null>(null);
  const [selectedUserProfile, setSelectedUserProfile] = useState<{
    id?: string | null;
    allowed_workspaces?: string[];
    is_pro?: boolean;
    name: string;
    avatar: string;
    banner?: string;
    banner_url?: string;
    cover_url?: string;
    role: string;
    bio: string;
    location: string;
    genres: string[];
    followersCount: number;
    followingCount: number;
    sharesCount: number;
    isFollowed: boolean;
    favoriteSong?: string;
    top_song_title?: string;
    top_song_url?: string;
    rosterTicker?: string;
    customBadges?: string[];
    isYou?: boolean;
    hasProAccess?: boolean;
    musicCatalog?: any[];
    associatedProfiles?: { name: string; role: string; avatar: string; }[];
    email?: string;
    account_type?: string | null;
  } | null>(null);

  const [profileHistory, setProfileHistory] = useState<any[]>([]);

  const handleSelectUserProfile = useCallback((newProfileOrUpdater: any) => {
    setSelectedUserProfile((prev: any) => {
      const next = typeof newProfileOrUpdater === 'function' ? newProfileOrUpdater(prev) : newProfileOrUpdater;
      if (next) {
        if (prev && (prev.id !== next.id || prev.name !== next.name)) {
          setProfileHistory((h) => [...h, prev]);
        }
      } else {
        setProfileHistory([]);
      }
      return next;
    });
  }, []);

  const handleBackProfile = useCallback(() => {
    setProfileHistory((prevHistory) => {
      if (prevHistory.length > 0) {
        const previousProfile = prevHistory[prevHistory.length - 1];
        setSelectedUserProfile(previousProfile);
        return prevHistory.slice(0, -1);
      } else {
        setSelectedUserProfile(null);
        return [];
      }
    });
  }, []);

  // Listen for public profile modal open triggers from Scene Radio or other components
  useEffect(() => {
    const handleOpenPublicProfile = (e: any) => {
      if (e.detail?.profile) {
        handleSelectUserProfile(e.detail.profile);
      }
    };
    window.addEventListener('nexus_open_public_profile', handleOpenPublicProfile);
    return () => {
      window.removeEventListener('nexus_open_public_profile', handleOpenPublicProfile);
    };
  }, [handleSelectUserProfile]);

  const [liveProfileData, setLiveProfileData] = useState<any>(null);
  const [liveProfileStats, setLiveProfileStats] = useState<{ followers: number; following: number; shares: number; isFollowedByMe?: boolean } | null>(null);
  const [currentUserStats, setCurrentUserStats] = useState<{ followers: number; following: number; shares: number } | null>(null);
  const [liveProfileLoading, setLiveProfileLoading] = useState<boolean>(false);

  // Follows, real profiles, discover profiles, and follow toggle handlers
  const {
    discoverProfiles,
    setDiscoverProfiles,
    realProfiles,
    setRealProfiles,
    resolveProfileUUID,
    handleFollowProfile,
    handleToggleMutualFollow,
    handleUnfollow,
    handleGlobalSearchFollowToggle
  } = useSocialFollowsAndProfiles({
    userProfile,
    allProfiles,
    allFollows,
    setAllFollows,
    selectedUserProfile,
    setSelectedUserProfile,
    triggerNotification,
    setLiveProfileStats,
    setCurrentUserStats
  });

  useEffect(() => {
    if (!selectedUserProfile || !supabase) {
      setLiveProfileData(prev => prev === null ? prev : null);
      setLiveProfileStats(prev => prev === null ? prev : null);
      return;
    }

    let active = true;

    async function loadProfileData() {
      try {
        setLiveProfileLoading(true);
        const isValidUUID = (str: string | null | undefined): boolean =>
          typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());

        let profileData: any = null;
        const selProfAny = selectedUserProfile as any;
        const targetCategory = resolveProfileEntityCategory(selProfAny);
        const isPersonalTarget = targetCategory === 'personal';

        let targetId =
          resolveFollowTargetUuid(selProfAny) ||
          resolveProfileUUID(selectedUserProfile, allProfiles);

        const targetName = (
          isPersonalTarget
            ? (selProfAny?.name || selProfAny?.full_name || selProfAny?.display_name || selProfAny?.console_handle || '')
            : (selProfAny?.band_name || selProfAny?.bandName || selProfAny?.agency_name || selProfAny?.promoter_name || selProfAny?.business_name || selProfAny?.creative_name || selProfAny?.name || selProfAny?.full_name || '')
        ).trim();

        if (!targetId && targetName) {
          try {
            const { bandsByName, profilesByName } = await batchResolveBandsAndProfilesByName(supabase, [targetName]);
            const resolvedBand = bandsByName.get(targetName.toLowerCase());
            const resolvedProfile = profilesByName.get(targetName.toLowerCase());
            if (isPersonalTarget) {
              if (resolvedProfile?.id && isValidUUID(resolvedProfile.id)) {
                targetId = resolvedProfile.id;
              } else {
                const { data: ilikeMatch } = await supabase
                  .from('profiles')
                  .select('id')
                  .ilike('full_name', targetName)
                  .limit(1);
                if (Array.isArray(ilikeMatch) && ilikeMatch[0]?.id && isValidUUID(ilikeMatch[0].id)) {
                  targetId = ilikeMatch[0].id;
                }
              }
            } else if (resolvedBand?.id && isValidUUID(resolvedBand.id)) {
              targetId = resolvedBand.id;
            } else if (resolvedProfile?.id && isValidUUID(resolvedProfile.id)) {
              targetId = resolvedProfile.id;
            }
          } catch (e) {}
        }

        if (targetId && isValidUUID(targetId)) {
          if (targetCategory === 'band') {
            const { data: bData } = await supabase
              .from('bands')
              .select(BAND_DETAIL_COLUMNS)
              .eq('id', targetId)
              .maybeSingle();
            if (bData) {
              profileData = {
                ...bData,
                id: bData.id,
                raw_id: bData.id,
                band_id: bData.id,
                name: bData.band_name || 'Band',
                band_name: bData.band_name || 'Band',
                role: 'Band',
                category: 'bands',
                type: 'band',
                isBandProfile: true,
                isPersonal: false,
              };
            }
          }

          if (!profileData) {
            const { data } = await selectProfilesSafe((cols) =>
              supabase
                .from('profiles')
                .select(cols)
                .eq('id', targetId)
                .maybeSingle()
            );
            if (data) {
              const norm = normalizeLoadedProfile(data);
              profileData = isPersonalTarget
                ? { ...norm, isPersonal: true, type: 'user', isBandProfile: false }
                : norm;
            } else if (!isPersonalTarget) {
              const { data: bData } = await supabase
                .from('bands')
                .select(BAND_DETAIL_COLUMNS)
                .eq('id', targetId)
                .maybeSingle();
              if (bData) {
                profileData = {
                  ...bData,
                  id: bData.id,
                  raw_id: bData.id,
                  band_id: bData.id,
                  name: bData.band_name || 'Band',
                  band_name: bData.band_name || 'Band',
                  role: 'Band',
                  category: 'bands',
                  type: 'band',
                  isBandProfile: true,
                  isPersonal: false,
                };
              }
            }
          }
        }

        let followerCount = 0;
        let followingCount = 0;

        if (targetId && isValidUUID(targetId)) {
          // Fetch cached follower / following counts from Supabase follows table
          const counts = await fetchCachedFollowCounts(supabase, targetId);
          followerCount = counts.followers;
          followingCount = counts.following;
        }

        let isFollowedByMe = false;
        let checkedFollowsInDb = false;
        if (targetId && isValidUUID(targetId)) {
          let myId = resolveFollowTargetUuid(userProfile) || resolveProfileUUID(userProfile, allProfiles) || normalizeUuid(userProfile?.id);
          if (!myId && supabase) {
            const { data: sessionData } = await supabase.auth.getSession();
            if (sessionData?.session?.user?.id) myId = sessionData.session.user.id;
          }

          if (myId && isValidUUID(myId)) {
            checkedFollowsInDb = true;
            const { data: followRecord } = await supabase
              .from('follows')
              .select('id')
              .eq('follower_id', myId)
              .eq('followed_id', targetId)
              .maybeSingle();
            if (followRecord) isFollowedByMe = true;
          }
        }
        const targetForCheck = profileData ? { ...profileData, id: targetId } : (selectedUserProfile || targetId);
        const cleanTargetForCheck = typeof targetForCheck === 'object' && targetForCheck
          ? { ...targetForCheck, followed: undefined, isFollowed: undefined, isFollowedByMe: undefined }
          : targetForCheck;
        isFollowedByMe = isProfileFollowedGlobally(
          cleanTargetForCheck,
          checkedFollowsInDb ? (isFollowedByMe ? [{ followed_id: targetId }] : []) : allFollows,
          userProfile?.id
        );

        if (active) {
          if (profileData) {
            setLiveProfileData((prev: any) => (prev === profileData ? prev : profileData));
          } else {
            setLiveProfileData((prev: any) =>
              prev?.id === selectedUserProfile?.id && prev?.name === selectedUserProfile?.name
                ? prev
                : selectedUserProfile
            );
          }
          setLiveProfileStats(prev => {
            const nextShares = profileData?.reputation || profileData?.sharesCount || selectedUserProfile?.sharesCount || 0;
            if (
              prev &&
              prev.followers === followerCount &&
              prev.following === followingCount &&
              prev.shares === nextShares &&
              prev.isFollowedByMe === isFollowedByMe
            ) {
              return prev;
            }
            return {
              followers: followerCount,
              following: followingCount,
              shares: nextShares,
              isFollowedByMe,
            };
          });
          setSelectedUserProfile(prev => {
            if (!prev) return null;
            const resolvedNextId = (targetId && isValidUUID(targetId)) ? targetId : prev.id;
            if (
              prev.id === resolvedNextId &&
              prev.isFollowed === isFollowedByMe &&
              prev.followersCount === followerCount &&
              prev.followingCount === followingCount &&
              (prev as any).followers === followerCount &&
              (prev as any).following === followingCount
            ) {
              return prev;
            }
            return {
              ...prev,
              raw_id: resolvedNextId || (prev as any).raw_id,
              isFollowed: isFollowedByMe,
              followersCount: followerCount,
              followingCount: followingCount,
              followers: followerCount,
              following: followingCount
            };
          });
        }
      } catch (err) {
        console.error('Failed to load live profile data:', err);
      } finally {
        if (active) {
          setLiveProfileLoading(false);
        }
      }
    }

    loadProfileData();

    return () => {
      active = false;
    };
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.name]);

  useEffect(() => {
    let active = true;
    async function loadCurrentUserStats() {
      try {
        const currentUserId = resolveProfileUUID(userProfile, allProfiles);
        const isValidUUID = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
        
        if (currentUserId && isValidUUID(currentUserId)) {
          const { followers, following } = await fetchCachedFollowCounts(supabase, currentUserId);
            
          if (active) {
            setCurrentUserStats(prev => {
              const nextFollowers = followers || 0;
              const nextFollowing = following || 0;
              const nextShares = userProfile?.sharesCount || 0;
              if (prev && prev.followers === nextFollowers && prev.following === nextFollowing && prev.shares === nextShares) {
                return prev;
              }
              return {
                followers: nextFollowers,
                following: nextFollowing,
                shares: nextShares
              };
            });
          }
        }
      } catch (err) {
        console.error('Failed to load current user stats', err);
      }
    }
    
    if (supabase) {
      loadCurrentUserStats();
    }
    return () => { active = false; };
  }, [supabase, userProfile?.id, userProfile?.email]);

  const targetProfile = useMemo(() => {
    if (!selectedUserProfile) return null;
    const baseProf = allProfiles.find((p: any) => 
      p.id === selectedUserProfile.id ||
      (p.email && selectedUserProfile.email && p.email.toLowerCase() === selectedUserProfile.email.toLowerCase()) ||
      (p?.name && selectedUserProfile?.name && p.name.toLowerCase() === selectedUserProfile.name.toLowerCase())
    ) || selectedUserProfile;

    const formatLocation = (profSource: any) => {
      if (!profSource) return '';
      return formatLocationDisplay(profSource);
    };

    if (liveProfileData && (liveProfileData.id === baseProf.id || liveProfileData.email === baseProf.email || liveProfileData.name === baseProf.name)) {
      const resolvedBanner = liveProfileData.banner_url || liveProfileData.creative_banner || liveProfileData.promoter_cover_image || liveProfileData.label_banner || baseProf.banner_url || baseProf.banner;
      const resolvedCover = liveProfileData.cover_url || liveProfileData.banner_url || liveProfileData.creative_banner || liveProfileData.promoter_cover_image || liveProfileData.label_banner || baseProf.cover_url || baseProf.banner;
      
      const resolvedGenres = (() => {
        if (liveProfileData.genre_tags && Array.isArray(liveProfileData.genre_tags) && liveProfileData.genre_tags.length > 0) return liveProfileData.genre_tags;
        if (Array.isArray(liveProfileData.genres) && liveProfileData.genres.length > 0) return liveProfileData.genres;
        if (typeof liveProfileData.genre_tags === 'string') {
          try {
            const parsed = JSON.parse(liveProfileData.genre_tags);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
          } catch (e) {
            return liveProfileData.genre_tags.split(',').map((g: string) => g.trim()).filter(Boolean);
          }
        }
        if (typeof liveProfileData.genres === 'string') {
          try {
            const parsed = JSON.parse(liveProfileData.genres);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
          } catch (e) {
            return liveProfileData.genres.split(',').map((g: string) => g.trim()).filter(Boolean);
          }
        }
        return (baseProf.genres && baseProf.genres.length > 0 ? baseProf.genres : baseProf.genre_tags && baseProf.genre_tags.length > 0 ? baseProf.genre_tags : selectedUserProfile?.genres && selectedUserProfile.genres.length > 0 ? selectedUserProfile.genres : (selectedUserProfile as any)?.genre_tags || []);
      })();

      const finalLoc = formatLocation(liveProfileData) || formatLocation(baseProf) || 'USA / Global';

      return {
        ...baseProf,
        ...liveProfileData,
        isYou: selectedUserProfile?.isYou,
        isFollowed: selectedUserProfile?.isFollowed,
        name: liveProfileData.name || baseProf.name,
        avatar: liveProfileData.avatar || liveProfileData.creative_avatar || liveProfileData.promoter_logo || liveProfileData.label_logo || baseProf.avatar,
        role: liveProfileData.role || baseProf.role,
        bio: liveProfileData.bio !== undefined ? liveProfileData.bio : baseProf.bio,
        top_song_title: liveProfileData.top_song_title !== undefined ? liveProfileData.top_song_title : (baseProf.top_song_title || baseProf.favoriteSong),
        top_song_url: liveProfileData.top_song_url !== undefined ? liveProfileData.top_song_url : baseProf.top_song_url,
        location: finalLoc,
        legalName: liveProfileData.legal_name || liveProfileData.full_name || liveProfileData.name || baseProf.legalName,
        handle: liveProfileData.console_handle || liveProfileData.handle || baseProf.handle,
        banner_url: resolvedBanner,
        cover_url: resolvedCover,
        followersCount: liveProfileStats?.followers !== undefined ? liveProfileStats.followers : baseProf.followersCount,
        followingCount: liveProfileStats?.following !== undefined ? liveProfileStats.following : baseProf.followingCount,
        sharesCount: liveProfileStats?.shares !== undefined ? liveProfileStats.shares : baseProf.sharesCount,
        genres: resolvedGenres,
        genre_tags: resolvedGenres,
        allowed_workspaces: liveProfileData.allowed_workspaces || baseProf.allowed_workspaces || [],
        is_pro: liveProfileData.is_pro === true || baseProf.is_pro === true || liveProfileData.account_type === 'industry_pro' || baseProf.account_type === 'industry_pro',
        customBadges: liveProfileData.customBadges || baseProf.customBadges || selectedUserProfile?.customBadges || [],
        account_type: liveProfileData.account_type || baseProf.account_type || baseProf.role || null
      };
    }

    const baseLoc = formatLocation(baseProf) || 'USA / Global';
    const fallbackGenres = (baseProf.genres && baseProf.genres.length > 0 ? baseProf.genres : baseProf.genre_tags && baseProf.genre_tags.length > 0 ? baseProf.genre_tags : selectedUserProfile?.genres && selectedUserProfile.genres.length > 0 ? selectedUserProfile.genres : (selectedUserProfile as any)?.genre_tags || []);
    return {
      ...baseProf,
      genres: fallbackGenres,
      genre_tags: fallbackGenres,
      isYou: selectedUserProfile?.isYou,
      isFollowed: selectedUserProfile?.isFollowed,
      location: baseLoc,
      account_type: baseProf.account_type || baseProf.role || null,
      customBadges: baseProf.customBadges || selectedUserProfile?.customBadges || [],
      bio: baseProf.bio || baseProf.profileBlurb || '',
      top_song_title: baseProf.top_song_title || baseProf.favoriteSong || '',
      top_song_url: baseProf.top_song_url || ''
    };
  }, [selectedUserProfile?.id, selectedUserProfile?.role, selectedUserProfile?.name, allProfiles, liveProfileData, liveProfileStats]);

  const containerRef = useRef<HTMLDivElement>(null);

  const [profileActiveTab, setProfileActiveTab] = useState<string>('timeline');

  // Auto-redirect profile active tab if invalid for current profile role
  useEffect(() => {
    if (selectedUserProfile) {
      const r = (selectedUserProfile?.role || '').toLowerCase();
      const isArtist = r.includes('artist') || r.includes('band');
      const isLabel = r.includes('label');
      const isPromoter = r.includes('promoter');
      const isCreative = r.includes('creative');

      let allowedTabs = ['timeline', 'gallery', 'collection', 'resale_closet'];
      if (isArtist || isLabel) {
        allowedTabs = ['timeline', 'music', 'events', 'gallery', 'shop'];
      } else if (isPromoter) {
        allowedTabs = ['timeline', 'gallery', 'tickets'];
      } else if (isCreative) {
        allowedTabs = ['timeline', 'portfolio', 'gallery'];
      }

      if (!allowedTabs.includes(profileActiveTab)) {
        setProfileActiveTab('timeline');
      }
    }
  }, [selectedUserProfile?.id, selectedUserProfile?.role, profileActiveTab]);
  const [viewingFollowersOrFollowing, setViewingFollowersOrFollowing] = useState<'followers' | 'following' | null>(null);
  const [liveFollowsList, setLiveFollowsList] = useState<any[]>([]);
  const [liveFollowsLoading, setLiveFollowsLoading] = useState(false);

  useEffect(() => {
    if (!viewingFollowersOrFollowing || !supabase) {
      setLiveFollowsList([]);
      return;
    }
    let active = true;
    async function fetchFollows() {
      setLiveFollowsLoading(true);
      try {
        const isValidUUID = (str: string | null | undefined): boolean =>
          typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());

        const activeTarget = selectedUserProfile || targetProfile;
        if (!activeTarget) {
          setLiveFollowsList([]);
          return;
        }

        const targetCategory = resolveProfileEntityCategory(activeTarget);
        const isPersonalTarget = targetCategory === 'personal';
        const isBandTarget = targetCategory === 'band';
        const isPromoterTarget = targetCategory === 'promoter';

        let activeId: string | null = resolveFollowTargetUuid(activeTarget);

        if (isPromoterTarget) {
          const promoterSearchName = (
            activeTarget.agency_name ||
            activeTarget.brand_name ||
            activeTarget.promoter_name ||
            activeTarget.promoterName ||
            activeTarget.name ||
            ''
          ).trim();
          const ownerPersonalUuid = normalizeUuid(
            activeTarget.user_id ||
              activeTarget.owner_id ||
              (activeTarget.isYou ? userProfile?.id : null)
          );

          // Never let a promoter entity reuse its owner's personal auth/profile UUID for follows
          if (activeId && ownerPersonalUuid && activeId.toLowerCase() === ownerPersonalUuid.toLowerCase()) {
            activeId = null;
          }

          if ((!activeId || !isValidUUID(activeId)) && promoterSearchName) {
            try {
              const { data: pMatch } = await supabase
                .from('profiles')
                .select('id, promoter_id')
                .or(`full_name.ilike.%${promoterSearchName}%,console_handle.ilike.%${promoterSearchName}%`)
                .limit(1);
              const matchedPromId = pMatch?.[0]?.promoter_id;
              if (
                matchedPromId &&
                isValidUUID(matchedPromId) &&
                (!ownerPersonalUuid || matchedPromId.toLowerCase() !== ownerPersonalUuid.toLowerCase())
              ) {
                activeId = matchedPromId;
              }
            } catch (e) {}
          }

          if (
            (!activeId || !isValidUUID(activeId)) &&
            (activeTarget.isYou || activeTarget.id === userProfile?.id) &&
            (userProfile?.promoter_id || userProfile?.registered_promoter_id)
          ) {
            const upId = userProfile.promoter_id || userProfile.registered_promoter_id;
            if (isValidUUID(upId) && (!ownerPersonalUuid || upId.toLowerCase() !== ownerPersonalUuid.toLowerCase())) {
              activeId = upId;
            }
          }

          if (!activeId || !isValidUUID(activeId)) {
            const seed = `promoter-page-${(promoterSearchName || ownerPersonalUuid || activeTarget.id || 'promoter-entity').toLowerCase()}`;
            activeId = generateDeterministicUUID(seed);
          }
        } else if (isBandTarget) {
          const bandSearchName = (activeTarget.band_name || activeTarget.bandName || activeTarget.name || '').trim();
          if ((!activeId || !isValidUUID(activeId)) && bandSearchName) {
            try {
              const { bandsByName } = await batchResolveBandsAndProfilesByName(supabase, [bandSearchName]);
              const resolvedBand = bandsByName.get(bandSearchName.toLowerCase());
              if (resolvedBand?.id && isValidUUID(resolvedBand.id)) {
                activeId = resolvedBand.id;
              }
            } catch (e) {}
          }

          if ((!activeId || !isValidUUID(activeId)) && (activeTarget.isYou || activeTarget.id === userProfile?.id) && userProfile?.band_id && isValidUUID(userProfile.band_id)) {
            activeId = userProfile.band_id;
          }
        } else if (!activeId) {
          activeId = resolveProfileUUID(activeTarget, allProfiles);
        }

        const targetName = (
          isPersonalTarget
            ? (activeTarget.name || activeTarget.full_name || activeTarget.display_name || activeTarget.console_handle || '')
            : (activeTarget.business_name || activeTarget.creative_name || activeTarget.band_name || activeTarget.bandName || activeTarget.agency_name || activeTarget.promoter_name || activeTarget.name || activeTarget.full_name || '')
        ).trim();

        // If activeId is not yet resolved, query the matching Supabase directory tables
        if (!activeId && targetName) {
          try {
            if (isBandTarget) {
              const { bandsByName } = await batchResolveBandsAndProfilesByName(supabase, [targetName]);
              const resolvedBand = bandsByName.get(targetName.toLowerCase());
              if (resolvedBand?.id && isValidUUID(resolvedBand.id)) {
                activeId = resolvedBand.id;
              }
            } else if (targetCategory === 'creative') {
              const { data: cMatch } = await supabase
                .from('creatives')
                .select('id, creator_id, user_id')
                .or(`business_name.ilike.%${targetName}%,creative_handle.ilike.%${targetName}%`)
                .limit(1);
              if (cMatch?.[0]?.id && isValidUUID(cMatch[0].id)) {
                activeId = cMatch[0].id;
              }
            }
            if (!activeId) {
              const { profilesByName } = await batchResolveBandsAndProfilesByName(supabase, [targetName]);
              const resolvedProfile = profilesByName.get(targetName.toLowerCase());
              if (resolvedProfile?.id && isValidUUID(resolvedProfile.id)) {
                activeId = resolvedProfile.id;
              }
            }
            if (!activeId) {
              const { data: ilikeMatch } = await supabase
                .from('profiles')
                .select('id')
                .ilike('full_name', targetName)
                .limit(1);
              if (Array.isArray(ilikeMatch) && ilikeMatch[0]?.id && isValidUUID(ilikeMatch[0].id)) {
                activeId = ilikeMatch[0].id;
              }
            }
          } catch (e) {}
        }

        if (!activeId || !isValidUUID(activeId)) {
          if (active) {
            setLiveFollowsList([]);
            setLiveProfileStats(prev => prev ? { ...prev, [viewingFollowersOrFollowing]: 0 } : prev);
          }
          return;
        }

        const hydrateFollowNodes = async (nodeIds: string[]): Promise<Map<string, any>> => {
          const combinedMap = new Map<string, any>();
          const uniqueIds = Array.from(new Set(nodeIds.map((id) => normalizeUuid(id)).filter((id): id is string => Boolean(id))));
          if (uniqueIds.length === 0) return combinedMap;

          const canQueryPromoters = await hasAuthenticatedSupabaseSession(supabase);

          const [profilesRes, bandsRes, creativesRes, labelsRes, promotersRes] = await Promise.all([
            selectProfilesSafe((cols) => supabase.from('profiles').select(cols).in('id', uniqueIds)),
            supabase.from('bands').select(BAND_CARD_COLUMNS).in('id', uniqueIds),
            supabase.from('creatives').select(CREATIVE_CARD_COLUMNS).in('id', uniqueIds),
            supabase.from('labels').select(LABEL_CARD_COLUMNS).in('id', uniqueIds),
            canQueryPromoters
              ? supabase.from('promoters').select(PROMOTER_CARD_COLUMNS).in('id', uniqueIds)
              : Promise.resolve({ data: [] }),
          ]);

          const foundIds = new Set<string>();
          const viewerUuid = normalizeUuid(userProfile?.id || userProfile?.user_id);

          (profilesRes?.data || []).forEach((p: any) => {
            const key = String(p.id).toLowerCase();
            const norm = normalizeLoadedProfile(p);
            const pName = p.full_name || p.console_handle || 'User';
            combinedMap.set(key, {
              ...norm,
              id: p.id,
              name: pName,
              full_name: pName,
              display_name: pName,
              console_handle: p.console_handle || `@${pName.toLowerCase().replace(/\s+/g, '')}`,
              avatar_url: norm?.avatar_url || p.avatar_url || '',
              role: (p as any).role || p.role_badge || p.account_type || 'Member',
              category: 'people',
              isPersonal: true,
              type: 'user',
              isYou: (viewerUuid && key === viewerUuid) || (userProfile?.email && p.email?.toLowerCase() === userProfile.email.toLowerCase())
            });
            foundIds.add(key);
          });

          (bandsRes?.data || []).forEach((b: any) => {
            const key = String(b.id).toLowerCase();
            const bName = b.band_name || 'Band';
            combinedMap.set(key, {
              id: b.id,
              band_id: b.id,
              name: bName,
              band_name: bName,
              display_name: bName,
              role: 'Band',
              category: 'band',
              type: 'band',
              avatar_url: b.logo_url || b.avatar_url || b.cover_url || '',
              banner_url: b.cover_url || b.banner_url || '',
              console_handle: b.custom_slug ? `@${b.custom_slug}` : `@${bName.toLowerCase().replace(/\s+/g, '')}`,
              isBandProfile: true,
              isPersonal: false,
            });
            foundIds.add(key);
          });

          (creativesRes?.data || []).forEach((c: any) => {
            const key = String(c.id).toLowerCase();
            const cName = c.business_name || c.creative_handle || 'Creative Pro';
            combinedMap.set(key, {
              id: c.id,
              creative_id: c.id,
              name: cName,
              business_name: cName,
              display_name: cName,
              role: c.primary_category || 'Creative Pro',
              category: 'creative',
              type: 'creative',
              avatar_url: c.avatar_url || '',
              banner_url: c.banner_url || '',
              console_handle: c.creative_handle || `@${cName.toLowerCase().replace(/\s+/g, '')}`,
              isCreativeProfile: true,
              isPersonal: false,
            });
            foundIds.add(key);
          });

          (labelsRes?.data || []).forEach((l: any) => {
            const key = String(l.id).toLowerCase();
            const lName = l.name || 'Record Label';
            combinedMap.set(key, {
              id: l.id,
              label_id: l.id,
              name: lName,
              label_company_name: lName,
              display_name: lName,
              role: 'Record Label',
              category: 'label',
              type: 'label',
              avatar_url: '',
              console_handle: `@${lName.toLowerCase().replace(/\s+/g, '')}`,
              isLabelProfile: true,
              isPersonal: false,
            });
            foundIds.add(key);
          });

          (promotersRes?.data || []).forEach((pr: any) => {
            const key = String(pr.id).toLowerCase();
            const prName = pr.entity_name || pr.name || 'Promoter / Venue';
            combinedMap.set(key, {
              id: pr.id,
              promoter_id: pr.id,
              name: prName,
              agency_name: prName,
              promoter_name: prName,
              display_name: prName,
              role: 'Promoter / Venue',
              category: 'promoter',
              type: 'promoter',
              avatar_url: pr.promoter_logo || '',
              banner_url: pr.promoter_cover_image || '',
              console_handle: `@${prName.toLowerCase().replace(/\s+/g, '')}`,
              isPromoterProfile: true,
              isPersonal: false,
            });
            foundIds.add(key);
          });

          uniqueIds.forEach((key) => {
            if (!foundIds.has(key)) {
              const inMem = allProfiles.find((p) => normalizeUuid(p.id) === key || normalizeUuid(p.raw_id) === key);
              if (inMem) {
                const norm = normalizeLoadedProfile(inMem);
                const pName = inMem.full_name || inMem.display_name || inMem.name || inMem.console_handle || 'User';
                combinedMap.set(key, {
                  ...norm,
                  id: inMem.id || key,
                  name: pName,
                  full_name: pName,
                  display_name: pName,
                  category: inMem.category || 'people',
                  isPersonal: !isEntityTargetObject(inMem),
                });
              } else {
                combinedMap.set(key, {
                  id: key,
                  name: 'Scene Member',
                  full_name: 'Scene Member',
                  display_name: 'Scene Member',
                  console_handle: '@member',
                  role: 'Member',
                  category: 'people',
                  isPersonal: true,
                  type: 'user',
                });
              }
            }
          });

          return combinedMap;
        };

        if (viewingFollowersOrFollowing === 'followers') {
          const localFollows: Record<string, boolean> = getScopedFollowsMap(userProfile?.id);
          const localFollowFlag = localFollows[String(activeId).toLowerCase()];

          // Query official records in Supabase 'follows' table where followed_id = activeId
          let followsData: any[] = [];
          try {
            const { data, error: fErr } = await supabase
              .from('follows')
              .select('id, follower_id, followed_id, created_at')
              .eq('followed_id', activeId)
              .limit(100);
            if (!fErr && data && data.length > 0) {
              followsData = data;
            }
          } catch (e) {}

          const followerIds = (followsData || []).map((f: any) => f.follower_id || f.fan_profile_id).filter(isValidUUID);
          const combinedMap = await hydrateFollowNodes(followerIds);

          const currentUserUuid = normalizeUuid(userProfile?.id || userProfile?.user_id);
          if (localFollowFlag === false && currentUserUuid) {
            combinedMap.delete(currentUserUuid);
          } else if (localFollowFlag === true && userProfile) {
            const currentUserId = currentUserUuid || userProfile.id || userProfile.user_id || 'you-current-user';
            const currentUserName = userProfile.full_name || userProfile.display_name || userProfile.name || 'You';
            combinedMap.set(String(currentUserId).toLowerCase(), {
              ...normalizeLoadedProfile(userProfile),
              id: currentUserId,
              name: currentUserName,
              full_name: currentUserName,
              display_name: currentUserName,
              console_handle: userProfile.console_handle || '@you',
              avatar_url: userProfile.avatar_url || userProfile.avatar,
              role: userProfile.role || userProfile.account_type || 'Member',
              category: 'people',
              isPersonal: true,
              type: 'user',
              isYou: true
            });
          }

          const resultList = Array.from(combinedMap.values());
          if (active) {
            setLiveFollowsList(resultList);
            setLiveProfileStats(prev => prev ? { ...prev, followers: resultList.length } : prev);
          }
        } else {
          // Viewing FOLLOWING (accounts that activeId follows)
          let followsData: any[] = [];
          try {
            const { data, error: fErr } = await supabase
              .from('follows')
              .select('id, follower_id, followed_id, created_at')
              .eq('follower_id', activeId)
              .limit(100);
            if (!fErr && data && data.length > 0) {
              followsData = data;
            }
          } catch (e) {}

          const followedIds = (followsData || []).map((f: any) => f.followed_id || f.artist_id).filter(isValidUUID);
          const combinedMap = await hydrateFollowNodes(followedIds);

          const resultList = Array.from(combinedMap.values());
          if (active) {
            setLiveFollowsList(resultList);
            setLiveProfileStats(prev => prev ? { ...prev, following: resultList.length } : prev);
          }
        }
      } catch (err) {
        console.warn('Failed to fetch follows', err);
      } finally {
        if (active) setLiveFollowsLoading(false);
      }
    }
    fetchFollows();
    return () => { active = false; };
  }, [viewingFollowersOrFollowing, selectedUserProfile?.id, selectedUserProfile?.email, (selectedUserProfile as any)?.console_handle, targetProfile?.id, userProfile?.id, userProfile?.email, allProfiles, allFollows.length]);

  // EPK States
  const [epkSubmissions, setEpkSubmissions] = useState<any[]>(() => {
    const cached = localStorage.getItem('nexus_epk_submissions');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
    return [
      {
        id: "epk_1",
        targetLabel: "Aura Records",
        bandName: "SEWER GASKET",
        bio: "Sludge / Grindcore from Detroit. Heavy feedback-drenched speed slop.",
        history: "Formed in 2024, released two demo tapes on recycled cassettes.",
        members: "John Gasket (Vocals), Pete Sludge (Guitars), Dan Blast (Drums)",
        profileLink: "https://demos.soundstream.com/sewer-gasket",
        tracks: [
          { name: "demo_track_1.mp3", size: "4.2 MB" }
        ],
        timestamp: "June 29, 2026, 10:15 AM",
        status: "pending"
      },
      {
        id: "epk_2",
        targetLabel: "Shadowland Records",
        bandName: "ABYSSAL MAW",
        bio: "Cavernous Black/Doom metal with atmospheric drone elements.",
        history: "Formed in the damp woods of Oregon in 2023. One self-titled EP released.",
        members: "Void (All Instruments)",
        profileLink: "https://demos.soundstream.com/abyssal-maw",
        tracks: [
          { name: "abyssal_echoes.wav", size: "32.5 MB" }
        ],
        timestamp: "June 28, 2026, 4:20 PM",
        status: "pending"
      }
    ];
  });

  const [showViewEpksModal, setShowViewEpksModal] = useState(false);
  const [showSubmitEpkModal, setShowSubmitEpkModal] = useState(false);
  const [expandedEpkId, setExpandedEpkId] = useState<string | null>(null);
  const [epkFilterTab, setEpkFilterTab] = useState<'my_label' | 'all'>('my_label');

  // EPK Submit Form states
  const [epkFormBandName, setEpkFormBandName] = useState('');
  const [epkFormBio, setEpkFormBio] = useState('');
  const [epkFormHistory, setEpkFormHistory] = useState('');
  const [epkFormMembers, setEpkFormMembers] = useState('');
  const [epkFormProfileLink, setEpkFormProfileLink] = useState('');
  const [epkFormTracks, setEpkFormTracks] = useState<{ name: string; size: string }[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [epkSubmissionSuccess, setEpkSubmissionSuccess] = useState(false);

  // Sync EPKs to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('nexus_epk_submissions', JSON.stringify(epkSubmissions));
    } catch (e) {
      console.warn('Failed to save EPKs to localStorage, quota exceeded.', e);
    }
  }, [epkSubmissions]);

  // Reset form when selected user profile changes
  useEffect(() => {
    if (selectedUserProfile) {
      setProfileActiveTab('timeline');
      setEpkFormBandName('');
      setEpkFormBio('');
      setEpkFormHistory('');
      setEpkFormMembers('');
      setEpkFormProfileLink('');
      setEpkFormTracks([]);
      setEpkSubmissionSuccess(false);
    }
  }, [selectedUserProfile?.id]);

  const playAmbientMetalDrone = (songName: string) => {
    if (rotationIsPlaying === songName) {
      setRotationIsPlaying(null);
      return;
    }
    setRotationIsPlaying(songName);
    playAmbientMetalDroneEngine(songName);

    setTimeout(() => {
      setRotationIsPlaying(prev => prev === songName ? null : prev);
    }, 2200);
  };

  const [userEndorsements, setUserEndorsements] = useState<Record<string, Record<string, number>>>(
    DEFAULT_USER_ENDORSEMENTS
  );

const getProfileForUser = (userParam: any) => {
  if (!userParam) return null;

  // Extract candidate target IDs and keys from userParam (supporting userId, bandId, profileId, user_id, band_id, profile_id, authorId, id)
  const targetId = typeof userParam === 'object' 
    ? (userParam.userId || userParam.id || userParam.user_id || userParam.authorId || userParam.profile_id || userParam.profileId) 
    : (typeof userParam === 'string' && (userParam.includes('-') || userParam.length > 20) ? userParam : null);
  
  const targetBandId = typeof userParam === 'object'
    ? (userParam.bandId || userParam.band_id || (userParam.isBandProfile || userParam.type === 'band' ? (userParam.id || userParam.raw_id) : null))
    : null;

  let rawName = typeof userParam === 'string' 
    ? (userParam.includes('-') && userParam.length > 20 ? '' : userParam) 
    : (userParam.name || userParam.authorName || userParam.display_name || userParam.full_name || userParam.band_name || userParam.bandName || '');
  let cleanHandle = '';
  let cleanRealName = '';
  let cleanDisplayName = rawName;

  const matchParen = rawName.match(/^(.+?)\s*\((.+?)\)$/);
  if (matchParen) {
    cleanHandle = matchParen[1].trim();
    cleanRealName = matchParen[2].trim();
    cleanDisplayName = cleanHandle;
  } else {
    cleanHandle = typeof userParam === 'object' && (userParam.console_handle || userParam.handle || userParam.creative_handle || userParam.username)
      ? (userParam.console_handle || userParam.handle || userParam.creative_handle || userParam.username)
      : (rawName.startsWith('@') ? rawName.slice(1) : rawName);
    cleanRealName = typeof userParam === 'object' && (userParam.realName || userParam.full_name || userParam.legalName)
      ? (userParam.realName || userParam.full_name || userParam.legalName)
      : rawName;
  }

  cleanHandle = (cleanHandle || 'user').replace('@', '').replace(/[\(\)].*/, '').trim();

  // Authoritative resolution for Nexus Live Productions promoter page (never links to Christopher Wirstrom or individual users)
  const isNexusLiveQuery = Boolean(
    (typeof userParam === 'string' && (userParam.toLowerCase().includes('nexus live') || userParam === 'promoter-nexus-live-official')) ||
    (typeof userParam === 'object' && (
      (userParam?.id === 'promoter-nexus-live-official') ||
      (userParam?.raw_id === 'promoter-nexus-live-official') ||
      (userParam?.name && userParam.name.toLowerCase().includes('nexus live')) ||
      (userParam?.brand_name && userParam.brand_name.toLowerCase().includes('nexus live')) ||
      (userParam?.agency_name && userParam.agency_name.toLowerCase().includes('nexus live'))
    ))
  );

  if (isNexusLiveQuery) {
    const paramObj = typeof userParam === 'object' && userParam ? userParam : {};
    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    const livePm = (isOwnerMiguel ? (userProfile as any)?.promoter_metadata : null) || paramObj.promoter_metadata || {};
    const resolvedPromoterId =
      paramObj.promoter_id ||
      (isOwnerMiguel ? ((userProfile as any)?.promoter_id || (userProfile as any)?.registered_promoter_id) : null) ||
      livePm?.id ||
      livePm?.promoter_id ||
      undefined;
    const resolvedLogo =
      paramObj.promoter_logo ||
      paramObj.logo_url ||
      (isOwnerMiguel ? resolvePromoterLogo(userProfile) : null) ||
      'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp?t=1790307456601';
    const resolvedCover =
      paramObj.promoter_cover_image ||
      paramObj.banner_url ||
      (isOwnerMiguel ? resolvePromoterCover(userProfile) : null) ||
      'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635';
    const resolvedName =
      livePm?.brand_name ||
      livePm?.agency_name ||
      paramObj.brand_name ||
      paramObj.agency_name ||
      paramObj.name ||
      'Nexus Live Productions';
    const resolvedBio =
      livePm?.bio ||
      paramObj.promoter_bio ||
      paramObj.bio ||
      'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. Lengthy history in the underground extreme metal scene with several festivals under our name most notably the Chicago/Texas Domination Fest that ran from 2014-2024.';
    const rawHandle =
      paramObj.promoter_handle ||
      (isOwnerMiguel ? resolvePromoterHandle(userProfile) : null) ||
      'NexusLive';
    const cleanH = String(rawHandle).replace(/^@+/, '');

    return {
      id: resolvedPromoterId || 'promoter-nexus-live-official',
      raw_id: resolvedPromoterId || 'promoter-nexus-live-official',
      ...(resolvedPromoterId ? { promoter_id: resolvedPromoterId } : {}),
      user_id: isOwnerMiguel ? (userProfile?.id || '5403162d-1947-43aa-b5f6-38a1bd2a1b80') : '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      creator_id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      owner_id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      email: paramObj.email || (isOwnerMiguel ? userProfile?.email : '') || '',
      name: resolvedName,
      brand_name: resolvedName,
      agency_name: resolvedName,
      promoter_name: resolvedName,
      legalName: resolvedName,
      avatar: resolvedLogo,
      avatar_url: resolvedLogo,
      logo: resolvedLogo,
      logo_url: resolvedLogo,
      promoter_logo: resolvedLogo,
      image: resolvedCover,
      banner: resolvedCover,
      banner_url: resolvedCover,
      cover_url: resolvedCover,
      promoter_cover_image: resolvedCover,
      promoter_metadata: livePm,
      ...(livePm?.city ? { city: livePm.city } : {}),
      ...(livePm?.state_province || livePm?.state ? { state_province: livePm.state_province || livePm.state } : {}),
      ...(livePm?.country ? { country: livePm.country } : {}),
      role: 'Promoter',
      account_type: 'promoter',
      type: 'promoter',
      portalRole: 'promoter',
      workspace_type: 'promoter',
      isPersonal: false,
      isBandProfile: false,
      isPromoterProfile: true,
      is_promoter: true,
      isYou: isOwnerMiguel,
      bio: resolvedBio,
      promoter_bio: resolvedBio,
      handle: cleanH,
      console_handle: `@${cleanH}`,
      hasProAccess: true,
      isFollowed: isProfileFollowedGlobally({ id: resolvedPromoterId || 'promoter-nexus-live-official', name: resolvedName, type: 'promoter', isPromoterProfile: true }, allFollows, userProfile?.id),
      isFollowedByMe: isProfileFollowedGlobally({ id: resolvedPromoterId || 'promoter-nexus-live-official', name: resolvedName, type: 'promoter', isPromoterProfile: true }, allFollows, userProfile?.id)
    };
  }

  const myId = userProfile?.id;
  const myEmail = userProfile?.email?.toLowerCase()?.trim();
  const targetEmail = typeof userParam === 'object' ? (userParam.email?.toLowerCase()?.trim() || userParam.authorEmail?.toLowerCase()?.trim() || userParam.author_email?.toLowerCase()?.trim()) : null;

  const targetNameLower = cleanDisplayName.toLowerCase().trim();
  const rawNameLower = rawName.toLowerCase().trim();
  const cleanRealLower = cleanRealName.toLowerCase().trim();
  const cleanHandleLower = cleanHandle.toLowerCase().trim();

  let dbProfile = (allProfiles || []).find((p: any) => 
    (targetId && p.id && String(p.id) === String(targetId)) ||
    (targetEmail && p.email && p.email.toLowerCase().trim() === targetEmail)
  );

  if (!dbProfile) {
    dbProfile = (allProfiles || []).find((p: any) => {
      const pName = (p?.name || '').toLowerCase().trim();
      const pFullName = (p?.full_name || '').toLowerCase().trim();
      const pHandle = (p?.console_handle || p?.handle || '').replace(/^@/, '').toLowerCase().trim();
      const pLabel = (p?.label_company_name || '').toLowerCase().trim();
      const pPromoter = (p?.promoter_name || '').toLowerCase().trim();
      const pCreative = (p?.creative_name || '').toLowerCase().trim();

      if (cleanHandleLower && cleanHandleLower !== 'user' && pHandle && pHandle === cleanHandleLower) return true;
      if (targetNameLower && (pName === targetNameLower || pFullName === targetNameLower || pHandle === targetNameLower)) return true;
      if (cleanRealLower && (pFullName === cleanRealLower || pName === cleanRealLower)) return true;
      if (targetNameLower && (pLabel === targetNameLower || pPromoter === targetNameLower || pCreative === targetNameLower)) return true;
      return false;
    });
  }

  const myNameLower = (userProfile?.name || '').toLowerCase().trim();
  const myFullNameLower = (userProfile?.full_name || profileFullLegalName || '').toLowerCase().trim();
  const myHandleLower = (userProfile?.console_handle || userProfile?.handle || profileHandle || '').replace('@', '').toLowerCase().trim();
  const myBandNameLower = (activeBand?.name || userProfile?.bandName || '').toLowerCase().trim();

  // Strict isCurrentUser resolution to prevent state overwrite when viewing friend profiles
  const isExplicitNotYou = typeof userParam === 'object' && userParam.isYou === false;
  const isExplicitYou = typeof userParam === 'object' && userParam.isYou === true;
  const hasIdMismatch = Boolean(targetId && myId && String(targetId) !== String(myId) && !isExplicitYou);
  const hasEmailMismatch = Boolean(targetEmail && myEmail && targetEmail !== myEmail && !isExplicitYou);

  const isCurrentUser = isExplicitYou || (!isExplicitNotYou && !hasIdMismatch && !hasEmailMismatch && !!(
    (targetId && myId && String(targetId) === String(myId)) ||
    (targetEmail && myEmail && targetEmail === myEmail) ||
    (!targetId && !targetEmail && myHandleLower && myHandleLower !== 'user' && (cleanHandleLower === myHandleLower || targetNameLower === myHandleLower)) ||
    (!targetId && !targetEmail && myFullNameLower && myFullNameLower !== 'user' && myFullNameLower !== 'new user' && (cleanRealLower === myFullNameLower || targetNameLower === myFullNameLower)) ||
    (!targetId && !targetEmail && myNameLower && myNameLower !== 'user' && myNameLower !== 'new user' && targetNameLower === myNameLower)
  ));

  if (isCurrentUser) {
    const postWorkspaceType = (
      typeof userParam === 'object'
        ? (userParam.workspace_type || userParam.workspaceType || '')
        : ''
    ).toLowerCase().trim();

    const isExplicitBand = (typeof userParam === 'object' && (userParam.isBandProfile || userParam.type === 'band' || postWorkspaceType === 'band' || userParam.role === 'Artist' || userParam.role === 'Band' || userParam.account_type === 'band')) ||
      (cleanHandleLower === (activeBand?.name || '').toLowerCase().replace(/\s+/g, '') && cleanHandleLower !== '') ||
      (targetNameLower === (activeBand?.name || '').toLowerCase() && targetNameLower !== '');

    const isExplicitCreative = Boolean(
      (typeof userParam === 'object' && (
        userParam.role?.toLowerCase() === 'creative' || 
        userParam.account_type?.toLowerCase() === 'creative' ||
        userParam.type?.toLowerCase() === 'creative' ||
        userParam.portalRole?.toLowerCase() === 'creative' ||
        postWorkspaceType === 'creative' ||
        userParam.isCreativeProfile === true ||
        (userParam.name && String(userParam.name).toLowerCase().includes('vortex')) ||
        (userParam.creative_name && String(userParam.creative_name).toLowerCase().includes('vortex')) ||
        (userParam.business_name && String(userParam.business_name).toLowerCase().includes('vortex'))
      ))
    );
    const isExplicitLabel = Boolean(
      typeof userParam === 'object' && (
        userParam.role?.toLowerCase() === 'label' ||
        userParam.role?.toLowerCase() === 'record label' ||
        userParam.account_type?.toLowerCase() === 'label' ||
        userParam.type?.toLowerCase() === 'label' ||
        userParam.portalRole?.toLowerCase() === 'label' ||
        postWorkspaceType === 'label' ||
        userParam.isLabelProfile === true
      )
    );
    const isExplicitPromoter = Boolean(
      (typeof userParam === 'object' && (
        userParam.role?.toLowerCase() === 'promoter' || 
        userParam.account_type?.toLowerCase() === 'promoter' ||
        userParam.type?.toLowerCase() === 'promoter' ||
        userParam.portalRole?.toLowerCase() === 'promoter' ||
        postWorkspaceType === 'promoter' ||
        userParam.isPromoterProfile === true ||
        userParam.is_promoter === true ||
        (userParam.name && String(userParam.name).toLowerCase().includes('nexus live')) ||
        (userParam.entity_name && String(userParam.entity_name).toLowerCase().includes('nexus live')) ||
        (userParam.agency_name && String(userParam.agency_name).toLowerCase().includes('nexus live')) ||
        (userParam.promoter_name && String(userParam.promoter_name).toLowerCase().includes('nexus live'))
      ))
    );

    const isExplicitPersonalTarget = Boolean(
      typeof userParam === 'object' &&
      userParam?.isPersonal === true &&
      !isExplicitBand &&
      !isExplicitCreative &&
      !isExplicitPromoter &&
      !isExplicitLabel
    );

    const isExplicitIndustryPro = Boolean(
      (typeof userParam === 'object' && (
        userParam.role === 'Industry Pro' ||
        userParam.account_type === 'industry_pro' ||
        postWorkspaceType === 'industry_pro' ||
        postWorkspaceType === 'pro' ||
        (isExplicitPersonalTarget && (userProfile?.account_type === 'industry_pro' || userProfile?.is_pro))
      )) ||
      (!isExplicitLabel && !isExplicitBand && !isExplicitCreative && !isExplicitPromoter && (cleanHandleLower === 'bdmceo' || targetNameLower === 'bdmceo'))
    );

    const isExplicitFanOnly = Boolean(
      !isExplicitBand &&
      !isExplicitCreative &&
      !isExplicitPromoter &&
      !isExplicitLabel &&
      !isExplicitIndustryPro &&
      typeof userParam === 'object' && (
        postWorkspaceType === 'fan' ||
        postWorkspaceType === 'fan_only' ||
        postWorkspaceType === 'member' ||
        postWorkspaceType === 'listener' ||
        userParam.role === 'Fan Listener' ||
        userParam.account_type === 'fan_only' ||
        userParam.account_type === 'fan' ||
        isExplicitPersonalTarget
      )
    );

    const activeRole = (isExplicitCreative && !isExplicitBand) ? 'creative'
      : (isExplicitPromoter && !isExplicitBand) ? 'promoter'
      : (isExplicitLabel && !isExplicitBand) ? 'label'
      : isExplicitBand ? 'band'
      : isExplicitCreative ? 'creative'
      : isExplicitPromoter ? 'promoter'
      : isExplicitLabel ? 'label'
      : isExplicitIndustryPro ? 'industry_pro'
      : isExplicitFanOnly ? 'fan_only'
      : (portalRole || userProfile?.active_workspace || userProfile?.account_type || 'fan_only');

    if (activeRole === 'band' || (isExplicitBand && !isExplicitCreative && !isExplicitPromoter)) {
      const paramObj = typeof userParam === 'object' && userParam ? userParam : null;
      const paramBandId =
        paramObj?.band_id ||
        paramObj?.raw_id ||
        (paramObj?.id &&
        String(paramObj.id) !== String(userProfile?.id || '') &&
        !String(paramObj.id).startsWith('band:')
          ? paramObj.id
          : null);
      const paramBandName = String(paramObj?.band_name || paramObj?.bandName || paramObj?.name || '').trim();
      const activeBandMatchesParam = Boolean(
        activeBand &&
          ((paramBandId && activeBand.id && String(activeBand.id) === String(paramBandId)) ||
            (!paramBandId &&
              paramBandName &&
              activeBand.name &&
              activeBand.name.trim().toLowerCase() === paramBandName.toLowerCase()) ||
            (!paramBandId && !paramBandName))
      );
      const targetBandObj = activeBandMatchesParam ? activeBand : null;
      const resolvedBandId = paramBandId || targetBandObj?.id || null;
      const resolvedBandName =
        paramBandName ||
        targetBandObj?.name ||
        (!paramBandId ? userProfile?.bandName : '') ||
        'Artist';
      const resolvedSlug =
        paramObj?.custom_slug ||
        paramObj?.slug ||
        (targetBandObj as any)?.custom_slug ||
        (targetBandObj as any)?.slug ||
        '';
      const rawHandle =
        paramObj?.handle ||
        paramObj?.console_handle ||
        (resolvedSlug ? `@${String(resolvedSlug).replace(/^@/, '')}` : '');
      const normalizedHandle = rawHandle
        ? (String(rawHandle).startsWith('@') ? String(rawHandle) : `@${rawHandle}`)
        : '';
      const resolvedLogo =
        paramObj?.logo_url ||
        paramObj?.logo ||
        paramObj?.avatar_url ||
        paramObj?.avatar ||
        targetBandObj?.logo_url ||
        null;
      const resolvedCover =
        paramObj?.cover_url ||
        paramObj?.cover ||
        paramObj?.banner_url ||
        paramObj?.banner ||
        (targetBandObj as any)?.cover_url ||
        (targetBandObj as any)?.banner_url ||
        null;
      const resolvedBio =
        paramObj?.bio ||
        paramObj?.band_bio ||
        targetBandObj?.bio ||
        `${resolvedBandName} profile on Nexus.`;
      const resolvedGenres =
        (Array.isArray(paramObj?.genres) && paramObj.genres.length > 0 ? paramObj.genres : null) ||
        (Array.isArray((targetBandObj as any)?.genres) && (targetBandObj as any).genres.length > 0 ? (targetBandObj as any).genres : null) ||
        ((paramObj?.genre || targetBandObj?.genre) ? [paramObj?.genre || targetBandObj?.genre] : ['Metal']);
      const resolvedLocation =
        paramObj?.location ||
        paramObj?.homebase ||
        (targetBandObj as any)?.location ||
        targetBandObj?.homebase ||
        [
          paramObj?.city || (targetBandObj as any)?.city,
          paramObj?.state_province || (targetBandObj as any)?.state_province,
          paramObj?.country || (targetBandObj as any)?.country,
        ].filter(Boolean).join(', ') ||
        'USA / Global';

      return {
        ...(paramObj || {}),
        id: resolvedBandId || paramObj?.id || null,
        band_id: resolvedBandId || undefined,
        raw_id: resolvedBandId || undefined,
        name: resolvedBandName,
        band_name: resolvedBandName,
        bandName: resolvedBandName,
        custom_slug: resolvedSlug || undefined,
        slug: resolvedSlug || undefined,
        handle: normalizedHandle || undefined,
        console_handle: normalizedHandle || undefined,
        username: normalizedHandle || undefined,
        avatar: resolvedLogo,
        avatar_url: resolvedLogo,
        logo: resolvedLogo,
        logo_url: resolvedLogo,
        banner: resolvedCover,
        banner_url: resolvedCover,
        cover: resolvedCover,
        cover_url: resolvedCover,
        location: resolvedLocation,
        homebase: paramObj?.homebase || targetBandObj?.homebase || resolvedLocation,
        city: paramObj?.city ?? (targetBandObj as any)?.city,
        state_province: paramObj?.state_province ?? (targetBandObj as any)?.state_province,
        country: paramObj?.country ?? (targetBandObj as any)?.country,
        role: 'Artist',
        account_type: 'band',
        type: 'band',
        portalRole: 'band',
        isBandProfile: true,
        isPersonal: false,
        isYou: true,
        badges: paramObj?.badges || (targetBandObj as any)?.badges || ['🎸 Artist'],
        customBadges: paramObj?.customBadges || (targetBandObj as any)?.badges || ['🎸 Artist'],
        bio: resolvedBio,
        band_bio: resolvedBio,
        genres: resolvedGenres,
        genre: paramObj?.genre || targetBandObj?.genre || resolvedGenres[0] || 'Metal',
        micro_genres: paramObj?.micro_genres ?? (targetBandObj as any)?.micro_genres,
        genre_tags: paramObj?.genre_tags ?? (targetBandObj as any)?.genre_tags,
        founded_year: paramObj?.founded_year ?? (targetBandObj as any)?.founded_year,
        record_label: paramObj?.record_label ?? (targetBandObj as any)?.record_label,
        verification_status: paramObj?.verification_status ?? (targetBandObj as any)?.verification_status,
        is_verified: paramObj?.is_verified ?? (targetBandObj as any)?.is_verified,
        lineup: paramObj?.lineup || (targetBandObj as any)?.lineup || (targetBandObj as any)?.members || [],
        followersCount: currentUserStats?.followers ?? 0,
        followingCount: currentUserStats?.following ?? 0,
        hasProAccess: true,
        musicCatalog: paramObj?.musicCatalog || (targetBandObj as any)?.catalog || []
      };
    }

    if (activeRole === 'creative' || isExplicitCreative) {
      const cMeta = (userProfile as any)?.creative_metadata || {};
      const resolvedCreativeId =
        (typeof userParam === 'object' ? (userParam as any)?.creative_id : null) ||
        (userProfile as any)?.creative_id ||
        (userProfile as any)?.registered_creative_id ||
        cMeta?.id ||
        cMeta?.creative_id ||
        null;
      const cBizName = resolveCreativeName(userProfile);
      const cHandle = resolveCreativeHandle(userProfile);
      const cAvatar = resolveCreativeLogo(userProfile, typeof userParam === 'object' ? userParam.avatar || userParam.avatar_url : null);
      const cCover = resolveCreativeCover(userProfile);
      const explicitCreativeBio =
        (typeof cMeta?.bio === 'string' && cMeta.bio.trim()) ||
        (typeof (userProfile as any)?.creative_bio === 'string' && (userProfile as any).creative_bio.trim()) ||
        '';
      return {
        id: resolvedCreativeId || userProfile?.id || 'c-creative',
        creative_id: resolvedCreativeId,
        user_id: userProfile?.id || null,
        name: cBizName,
        business_name: cBizName,
        businessName: cBizName,
        creative_name: cBizName,
        creative_handle: cHandle,
        legalName: profileFullLegalName || userProfile?.full_name || userProfile?.name,
        avatar: cAvatar,
        avatar_url: cAvatar,
        logo: cAvatar,
        logo_url: cAvatar,
        creative_avatar: cAvatar,
        banner: cCover,
        banner_url: cCover,
        cover_url: cCover,
        creative_banner: cCover,
        location: resolveCreativeLocation(userProfile) || userProfile?.location || '',
        role: 'Creative',
        account_type: 'creative',
        type: 'creative',
        portalRole: 'creative',
        isPersonal: false,
        isBandProfile: false,
        isCreativeProfile: true,
        isYou: true,
        badges: ['🛠️ Creative Pro', '🎨 Designer'],
        customBadges: ['🛠️ Creative Pro', '🎨 Designer'],
        bio: explicitCreativeBio,
        creative_bio: explicitCreativeBio,
        handle: cHandle,
        console_handle: cHandle,
        followersCount: 0,
        followingCount: 0,
        hasProAccess: true,
        creative_metadata: userProfile?.creative_metadata
      };
    }

    if (activeRole === 'label' || isExplicitLabel) {
      const lm = (userProfile as any)?.label_metadata || {};
      const labelId =
        (userProfile as any)?.label_id ||
        (typeof userParam === 'object' ? (userParam.label_id || (userParam.type === 'label' ? userParam.id : null)) : null) ||
        lm?.label_id ||
        lm?.id ||
        null;
      const rawLabelName =
        (typeof userParam === 'object' && (userParam.label_company_name || (userParam.type === 'label' ? userParam.name : null))) ||
        userProfile?.label_company_name ||
        (userProfile as any)?.label_name ||
        lm?.label_company_name ||
        lm?.label_name ||
        'Record Label';
      const labelName = String(rawLabelName).trim() || 'Record Label';
      const rawSlug =
        (typeof userParam === 'object' && (userParam.label_url_slug || userParam.slug)) ||
        userProfile?.label_url_slug ||
        (userProfile as any)?.label_handle ||
        lm?.label_url_slug ||
        lm?.handle ||
        labelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
        'record-label';
      const labelSlug = String(rawSlug).replace(/^@+/, '').trim() || 'record-label';
      const labelSlugHandle = `@${labelSlug}`;
      const paramLabelAvatar =
        typeof userParam === 'object'
          ? (userParam.label_avatar || (userParam.type === 'label' ? (userParam.avatar || userParam.avatar_url) : null))
          : null;
      const resolvedLabelAvatar =
        resolveLabelLogo(
          userProfile,
          paramLabelAvatar || (portalRole === 'label' ? profileAvatarUrl : null)
        ) || '';
      const paramLabelBanner =
        typeof userParam === 'object'
          ? (userParam.label_banner || (userParam.type === 'label' ? (userParam.banner || userParam.banner_url || userParam.cover_url) : null))
          : null;
      const resolvedLabelBanner =
        resolveLabelCover(
          userProfile,
          paramLabelBanner || (portalRole === 'label' ? profileCoverUrl : null)
        ) || null;
      const labelBio =
        (userProfile as any)?.label_bio ||
        lm?.bio ||
        (portalRole === 'label' ? profileBlurb : '') ||
        `Official record label headquarters for ${labelName}.`;
      const labelHeadquarters =
        (userProfile as any)?.label_headquarters ||
        lm?.headquarters ||
        'USA / Global';
      const labelFoundedYear =
        (userProfile as any)?.label_founded_year ||
        lm?.founded_year ||
        undefined;
      const labelGenres = Array.isArray((userProfile as any)?.label_genres)
        ? (userProfile as any).label_genres
        : Array.isArray(lm?.genres)
          ? lm.genres
          : [];

      return {
        id: labelId || userProfile?.id || null,
        label_id: labelId || undefined,
        owner_user_id: userProfile?.id || null,
        name: labelName,
        label_company_name: labelName,
        label_name: labelName,
        avatar: resolvedLabelAvatar || null,
        avatar_url: resolvedLabelAvatar || null,
        logo_url: resolvedLabelAvatar || null,
        label_avatar: resolvedLabelAvatar || null,
        banner: resolvedLabelBanner,
        banner_url: resolvedLabelBanner,
        cover_url: resolvedLabelBanner,
        label_banner: resolvedLabelBanner,
        location: labelHeadquarters,
        headquarters: labelHeadquarters,
        founded_year: labelFoundedYear,
        genres: labelGenres,
        role: 'Record Label',
        account_type: 'label',
        type: 'label',
        portalRole: 'label',
        workspace_type: 'label',
        isLabelProfile: true,
        isPersonal: false,
        isBandProfile: false,
        isYou: true,
        badges: ['💿 Record Label'],
        customBadges: ['💿 Record Label'],
        bio: labelBio,
        handle: labelSlugHandle,
        console_handle: labelSlugHandle,
        slug: labelSlug,
        label_url_slug: labelSlug,
        followersCount: currentUserStats?.followers ?? 0,
        followingCount: currentUserStats?.following ?? 0,
        hasProAccess: true,
      };
    }

    const hasRegisteredPromoterAccess = hasRegisteredWorkspace(userProfile, 'promoter') || isMiguelNameOrProfile(userProfile);
    if (hasRegisteredPromoterAccess && (activeRole === 'promoter' || isExplicitPromoter)) {
      const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
      const promoterName = userProfile?.promoter_metadata?.brand_name || userProfile?.promoter_agency || (isOwnerMiguel ? 'Nexus Live Productions' : (userProfile?.name ? `${userProfile.name} Productions` : 'Promoter Operations'));
      const promoterHandle = resolvePromoterHandle(userProfile) || profileHandle || (isOwnerMiguel ? 'NexusLive' : 'promoter_ops');
      const promoterLogo = resolvePromoterLogo(userProfile, typeof userParam === 'object' ? userParam.avatar || userParam.avatar_url || userParam.logo : null);
      const promoterCover = resolvePromoterCover(userProfile);
      const promoterLocation = resolvePromoterLocation(userProfile);
      const promoterBioText = userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio || (isOwnerMiguel ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.' : 'Independent live event promoter and concert coordinator.');

      return {
        id: (userParam as any)?.promoter_id || userProfile?.id || (isOwnerMiguel ? '5403162d-1947-43aa-b5f6-38a1bd2a1b80' : 'promoter_profile'),
        user_id: userProfile?.id || null,
        name: promoterName,
        legalName: profileFullLegalName || userProfile?.full_name || userProfile?.name,
        avatar: promoterLogo,
        avatar_url: promoterLogo,
        logo: promoterLogo,
        logo_url: promoterLogo,
        promoter_logo: promoterLogo,
        banner: promoterCover,
        banner_url: promoterCover,
        cover_url: promoterCover,
        promoter_cover_image: promoterCover,
        location: promoterLocation,
        role: 'Event Promoter',
        account_type: 'promoter',
        type: 'promoter',
        portalRole: 'promoter',
        isPersonal: false,
        isBandProfile: false,
        isPromoterProfile: true,
        is_promoter: true,
        isYou: true,
        badges: ['🎪 Event Promoter', '⚡ Nexus Live'],
        customBadges: ['🎪 Event Promoter', '⚡ Nexus Live'],
        bio: promoterBioText,
        handle: promoterHandle,
        console_handle: promoterHandle,
        followersCount: currentUserStats?.followers ?? 0,
        followingCount: currentUserStats?.following ?? 0,
        hasProAccess: true
      };
    }

    if (activeRole === 'industry_pro' || (userProfile?.account_type === 'industry_pro' && activeRole !== 'fan_only')) {
      const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
      const pName = profileFullLegalName || userProfile?.full_name || userProfile?.name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Industry Pro');
      const rawHandle = profileHandle || userProfile?.console_handle || userProfile?.handle;
      const userDefaultHandle = isOwnerMiguel ? '@bdmCEO' : (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel') ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : (userProfile?.email ? `@${userProfile.email.split('@')[0]}` : '@pro_user'));
      const pHandle = (!rawHandle || (isOwnerMiguel && rawHandle.toLowerCase().includes('virulent')) || rawHandle === 'pro_user' || rawHandle === 'user' || (!isOwnerMiguel && (rawHandle.toLowerCase().includes('bdmceo') || rawHandle.toLowerCase().includes('goregrinder')))) 
        ? userDefaultHandle 
        : (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`);
      const savedUserBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
      const promoterBio = userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio;
      const labelBioVal = (userProfile as any)?.label_bio || (userProfile as any)?.label_metadata?.bio;
      const personalBio = (savedUserBio && savedUserBio !== promoterBio && savedUserBio !== labelBioVal)
        ? savedUserBio
        : ((userProfile?.bio && userProfile.bio !== promoterBio && userProfile.bio !== labelBioVal)
          ? userProfile.bio
          : (isOwnerMiguel ? 'Extreme metal musician, archivist, and underground pit warrior.' : 'Underground music supporter and scene regular.'));
      const effectivePersonalCoverCandidate = resolveEffectiveCover(
        'industry_pro',
        null,
        userProfile,
        portalRole === 'industry_pro' ? profileCoverUrl : null
      );
      const cleanUserBanner =
        effectivePersonalCoverCandidate &&
        !isFallbackPersonalCover(effectivePersonalCoverCandidate) &&
        !isLabelCoverUrl(effectivePersonalCoverCandidate, userProfile) &&
        !isPromoterCoverUrl(effectivePersonalCoverCandidate) &&
        !isCreativeCoverUrl(effectivePersonalCoverCandidate)
          ? effectivePersonalCoverCandidate
          : null;
      const effectivePersonalAvatarCandidate = resolveEffectiveAvatar(
        'industry_pro',
        null,
        userProfile,
        portalRole === 'industry_pro' ? profileAvatarUrl : null
      );
      const cleanAvatar =
        effectivePersonalAvatarCandidate &&
        isValidStorageOrImageUrl(effectivePersonalAvatarCandidate) &&
        !isLabelAvatarUrl(effectivePersonalAvatarCandidate, userProfile) &&
        !isPromoterAvatarUrl(effectivePersonalAvatarCandidate) &&
        !isCreativeAvatarUrl(effectivePersonalAvatarCandidate)
          ? effectivePersonalAvatarCandidate
          : (isOwnerMiguel ? MIGUEL_DEFAULT_AVATAR : null);
      const computedProLoc = formatLocationDisplay(userProfile);

      return {
        id: userProfile?.id || null,
        email: userProfile?.email,
        created_at: userProfile?.created_at,
        name: pName,
        full_name: pName,
        legalName: pName,
        avatar: cleanAvatar,
        avatar_url: cleanAvatar,
        banner: cleanUserBanner,
        banner_url: cleanUserBanner,
        cover_url: cleanUserBanner,
        city: userProfile?.city,
        state_province: userProfile?.state_province,
        country: userProfile?.country,
        homebase: userProfile?.homebase,
        location:
          computedProLoc && computedProLoc !== 'Global'
            ? computedProLoc
            : (userProfile?.location || 'USA / Global'),
        genres: userProfile?.genres || userProfile?.genre_tags,
        genre_tags: userProfile?.genre_tags || userProfile?.genres,
        fan_genres: userProfile?.fan_genres,
        top_song_title: userProfile?.top_song_title || userProfile?.favoriteSong,
        top_song_artist: userProfile?.top_song_artist,
        top_song_url: userProfile?.top_song_url,
        favoriteSong: userProfile?.favoriteSong || userProfile?.top_song_title,
        featured_youtube_url: userProfile?.featured_youtube_url,
        birthday_month: userProfile?.birthday_month ?? null,
        birthday_day: userProfile?.birthday_day ?? null,
        show_birthday_shoutout: userProfile?.show_birthday_shoutout,
        update_ticker: userProfile?.update_ticker || userProfile?.rosterTicker,
        registered_workspaces: userProfile?.registered_workspaces,
        allowed_workspaces: userProfile?.allowed_workspaces,
        band_id: userProfile?.band_id,
        band_name: userProfile?.band_name,
        promoter_id: userProfile?.promoter_id,
        creative_id: userProfile?.creative_id,
        label_id: userProfile?.label_id,
        is_pro: userProfile?.is_pro,
        role: 'Industry Pro',
        account_type: 'industry_pro',
        type: 'user',
        isPersonal: true,
        isBandProfile: false,
        isYou: true,
        badges: userProfile?.badges?.length ? userProfile.badges : ['🤘 Fan', '⚡ Industry Pro'],
        customBadges: userProfile?.badges?.length ? userProfile.badges : ['🤘 Fan', '⚡ Industry Pro'],
        bio: personalBio,
        handle: pHandle,
        console_handle: pHandle,
        followersCount: currentUserStats?.followers ?? 0,
        followingCount: currentUserStats?.following ?? 0,
        hasProAccess: true,
        isIndustryProPersonal: true
      };
    }

    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    const fName = profileFullLegalName || userProfile?.full_name || userProfile?.name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Fan Listener');
    const rawFHandle = profileHandle || userProfile?.fan_handle || userProfile?.console_handle || userProfile?.handle;
    const userDefaultFHandle = isOwnerMiguel ? '@bdmCEO' : (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel') ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : (userProfile?.email ? `@${userProfile.email.split('@')[0]}` : '@listener'));
    const fHandle = (!rawFHandle || (isOwnerMiguel && rawFHandle.toLowerCase().includes('virulent')) || rawFHandle === 'listener' || rawFHandle === 'user' || (!isOwnerMiguel && (rawFHandle.toLowerCase().includes('bdmceo') || rawFHandle.toLowerCase().includes('goregrinder')))) 
      ? userDefaultFHandle 
      : (rawFHandle.startsWith('@') ? rawFHandle : `@${rawFHandle}`);
    const savedUserBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
    const promoterBio = userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio;
    const labelBioVal = (userProfile as any)?.label_bio || (userProfile as any)?.label_metadata?.bio;
    const personalBio = (savedUserBio && savedUserBio !== promoterBio && savedUserBio !== labelBioVal)
      ? savedUserBio
      : ((userProfile?.bio && userProfile.bio !== promoterBio && userProfile.bio !== labelBioVal)
        ? userProfile.bio
        : (isOwnerMiguel ? 'Extreme metal musician, archivist, and underground pit warrior.' : 'Underground music supporter and scene regular.'));
    const fanCoverCandidate = resolveEffectiveCover(
      'fan_only',
      null,
      userProfile,
      portalRole === 'fan_only' || portalRole === 'fan' ? profileCoverUrl : null
    );
    const cleanUserBannerF =
      fanCoverCandidate &&
      !isFallbackPersonalCover(fanCoverCandidate) &&
      !isLabelCoverUrl(fanCoverCandidate, userProfile) &&
      !isPromoterCoverUrl(fanCoverCandidate) &&
      !isCreativeCoverUrl(fanCoverCandidate)
        ? fanCoverCandidate
        : null;
    const fanAvatarCandidate = resolveEffectiveAvatar(
      'fan_only',
      null,
      userProfile,
      portalRole === 'fan_only' || portalRole === 'fan' ? profileAvatarUrl : null
    );
    const cleanFanAvatar =
      fanAvatarCandidate &&
      isValidStorageOrImageUrl(fanAvatarCandidate) &&
      !isLabelAvatarUrl(fanAvatarCandidate, userProfile) &&
      !isPromoterAvatarUrl(fanAvatarCandidate) &&
      !isCreativeAvatarUrl(fanAvatarCandidate)
        ? fanAvatarCandidate
        : (isOwnerMiguel ? MIGUEL_DEFAULT_AVATAR : null);
    const computedFanLoc = formatLocationDisplay(userProfile);

    return {
      id: userProfile?.id || null,
      email: userProfile?.email,
      created_at: userProfile?.created_at,
      name: fName,
      full_name: fName,
      legalName: fName,
      avatar: cleanFanAvatar,
      avatar_url: cleanFanAvatar,
      banner: cleanUserBannerF,
      banner_url: cleanUserBannerF,
      cover_url: cleanUserBannerF,
      city: userProfile?.city,
      state_province: userProfile?.state_province,
      country: userProfile?.country,
      homebase: userProfile?.homebase,
      location:
        computedFanLoc && computedFanLoc !== 'Global'
          ? computedFanLoc
          : (userProfile?.location || 'USA / Global'),
      genres: userProfile?.genres || userProfile?.genre_tags,
      genre_tags: userProfile?.genre_tags || userProfile?.genres,
      fan_genres: userProfile?.fan_genres,
      top_song_title: userProfile?.top_song_title || userProfile?.favoriteSong,
      top_song_artist: userProfile?.top_song_artist,
      top_song_url: userProfile?.top_song_url,
      favoriteSong: userProfile?.favoriteSong || userProfile?.top_song_title,
      featured_youtube_url: userProfile?.featured_youtube_url,
      birthday_month: userProfile?.birthday_month ?? null,
      birthday_day: userProfile?.birthday_day ?? null,
      show_birthday_shoutout: userProfile?.show_birthday_shoutout,
      update_ticker: userProfile?.update_ticker || userProfile?.rosterTicker,
      registered_workspaces: userProfile?.registered_workspaces,
      allowed_workspaces: userProfile?.allowed_workspaces,
      band_id: userProfile?.band_id,
      band_name: userProfile?.band_name,
      promoter_id: userProfile?.promoter_id,
      creative_id: userProfile?.creative_id,
      label_id: userProfile?.label_id,
      is_pro: userProfile?.is_pro,
      role: 'Fan Listener',
      account_type: 'fan_only',
      type: 'user',
      isPersonal: true,
      isBandProfile: false,
      isYou: true,
      badges: userProfile?.badges?.length ? userProfile.badges : ['🤘 Fan'],
      customBadges: userProfile?.badges?.length ? userProfile.badges : ['🤘 Fan'],
      bio: personalBio,
      handle: fHandle,
      console_handle: fHandle,
      followersCount: currentUserStats?.followers ?? 0,
      followingCount: currentUserStats?.following ?? 0,
      hasProAccess: false
    };
  }

  // Explicit check for registered Fan or Personal user accounts to prevent misidentifying as a band
  const isExplicitFanUser = Boolean(
    (dbProfile && (
      dbProfile.account_type === 'fan' ||
      dbProfile.account_type === 'fan_only' ||
      dbProfile.account_type === 'industry_pro' ||
      dbProfile.account_type === 'user' ||
      dbProfile.account_type === 'member' ||
      (Array.isArray(dbProfile.allowed_workspaces) && dbProfile.allowed_workspaces.length === 1 && dbProfile.allowed_workspaces[0] === 'fan')
    ) && !dbProfile.isBandProfile && dbProfile.account_type !== 'band') ||
    (typeof userParam === 'object' && (
      userParam?.account_type === 'fan' ||
      userParam?.account_type === 'fan_only' ||
      userParam?.account_type === 'industry_pro' ||
      userParam?.account_type === 'user' ||
      userParam?.type === 'user' ||
      userParam?.role === 'Fan Listener' ||
      userParam?.role === 'FAN' ||
      userParam?.role === 'Industry Pro' ||
      userParam?.role === 'Member' ||
      userParam?.isPersonal === true
    ) && !userParam?.isBandProfile && userParam?.account_type !== 'band')
  );

  // Check if target is an official band entity (Community Archive or Supabase Band)
  const candidateBandId = targetId || (typeof userParam === 'object' ? (userParam.band_id || userParam.raw_id) : null);
  const matchedCommunityBand = !isExplicitFanUser ? (
    (candidateBandId ? communityBandManager.getById(candidateBandId) : null) ||
    communityBandManager.findByName(cleanDisplayName) ||
    communityBandManager.findByName(rawName) ||
    communityBandManager.findMatch(cleanDisplayName) ||
    communityBandManager.findMatch(rawName)
  ) : null;

  const isExplicitBand = !isExplicitFanUser && !!(
    (typeof userParam === 'object' && (userParam.isBandProfile || userParam.isBand || userParam.type === 'band' || userParam.category === 'bands' || userParam.account_type === 'band' || userParam.portalRole === 'band' || userParam.role === 'Artist' || userParam.role === 'Official Band' || userParam.role === 'Band' || userParam.role === 'Archive Band')) ||
    matchedCommunityBand ||
    (dbProfile && (dbProfile.isBandProfile || dbProfile.account_type === 'band' || dbProfile.role === 'Artist' || dbProfile.role === 'Band'))
  );

  if (!isExplicitFanUser && (matchedCommunityBand || (isExplicitBand && (matchedCommunityBand || (typeof userParam === 'object' && (userParam.isBandProfile || userParam.isRealBand || userParam.category === 'bands')))))) {
    const bandObj = matchedCommunityBand;
    const bandName = bandObj?.name || (bandObj as any)?.band_name || userParam?.name || userParam?.band_name || cleanDisplayName;
    const bandLogo = bandObj?.logo_url || bandObj?.avatar_url || (bandObj as any)?.avatar || userParam?.logo_url || userParam?.avatar_url || userParam?.avatar || userParam?.image;
    const bandBanner = bandObj?.cover_url || bandObj?.banner_url || userParam?.cover_url || userParam?.banner_url || userParam?.banner;
    const bandGenres = (bandObj as any)?.genres || (bandObj?.genre ? [bandObj.genre] : (userParam?.genres || ['Metal']));
    const bandLocation = bandObj ? [bandObj.city, bandObj.state || bandObj.state_province, bandObj.country].filter(Boolean).join(', ') : (userParam?.location || 'USA / Global');
    const bandBio = bandObj?.bio || userParam?.bio || `${bandName} official band profile on Nexus.`;
    const bandId = bandObj?.id || candidateBandId || (userParam as any)?.id || ensureUUID(bandName.toLowerCase().replace(/\s+/g, '-'));

    return {
      id: bandId,
      raw_id: bandObj?.id || bandId,
      band_id: bandObj?.id || bandId,
      name: bandName,
      band_name: bandName,
      avatar: bandLogo,
      avatar_url: bandLogo,
      logo_url: bandLogo,
      image: bandLogo,
      banner: bandBanner,
      banner_url: bandBanner,
      cover_url: bandBanner,
      location: bandLocation,
      role: bandObj?.verification_status === 'community_archive' ? 'Archive Band' : 'Artist',
      account_type: 'band',
      portalRole: 'band',
      type: 'band',
      isBandProfile: true,
      isPersonal: false,
      isBand: true,
      isRealBand: true,
      isYou: false,
      badges: (bandObj as any)?.badges || (
        (bandObj?.verification_status === 'verified_official' || bandObj?.verification_status === 'verified' || (bandObj as any)?.is_verified === true)
          ? ['🎸 Artist', '⚡ Official Band']
          : []
      ),
      customBadges: (bandObj as any)?.badges || (
        (bandObj?.verification_status === 'verified_official' || bandObj?.verification_status === 'verified' || (bandObj as any)?.is_verified === true)
          ? ['🎸 Artist', '⚡ Official Band']
          : []
      ),
      bio: bandBio,
      genres: Array.isArray(bandGenres) ? bandGenres : [bandGenres],
      genre: Array.isArray(bandGenres) ? bandGenres[0] : (bandGenres || 'Metal'),
      lineup: bandObj?.lineup || [],
      discography: bandObj?.discography || [],
      associatedProfiles: bandObj?.lineup && bandObj.lineup.length > 0 ? bandObj.lineup.map((m: any, i: number) => ({ name: m.name, role: m.role || 'Member', avatar: m.avatar || `https://images.unsplash.com/photo-${1500000000000 + (i * 100000)}?auto=format&fit=crop&q=80&w=100`, activated: true })) : [],
      followersCount: bandObj?.followers_count || (liveProfileStats?.followers ?? 120),
      followingCount: (bandObj as any)?.following_count || (liveProfileStats?.following ?? 0),
      hasProAccess: true,
      verification_status: bandObj?.verification_status || 'verified_official',
      is_verified: bandObj?.verification_status === 'verified_official' || (bandObj as any)?.is_verified === true,
      is_community_archive: bandObj?.verification_status === 'community_archive',
      musicCatalog: bandObj?.discography || [],
      isFollowed: isProfileFollowedGlobally({ id: bandId, name: bandName, raw_id: bandObj?.id || bandId, band_id: bandObj?.id || bandId, type: 'band', isBandProfile: true }, allFollows, userProfile?.id),
      isFollowedByMe: isProfileFollowedGlobally({ id: bandId, name: bandName, raw_id: bandObj?.id || bandId, band_id: bandObj?.id || bandId, type: 'band', isBandProfile: true }, allFollows, userProfile?.id)
    };
  }

  const paramName = cleanDisplayName;
  const paramRole = typeof userParam === 'object' ? (userParam.role || 'Fan Listener') : 'Fan Listener';
  const paramAvatar = typeof userParam === 'object' ? (userParam.avatar || userParam.avatar_url || '👤') : '👤';

  const user = {
    name: isCurrentUser ? (profileFullLegalName || userProfile?.name || paramName) : paramName,
    avatar: isCurrentUser ? (profileAvatarUrl || paramAvatar) : paramAvatar,
    role: isCurrentUser ? (
      portalRole === 'industry_pro' || userProfile?.account_type === 'industry_pro' ? 'Industry Pro' :
      portalRole === 'fan_only' || userProfile?.account_type === 'fan_only' ? 'Fan Listener' :
      isEmbedded ? (portalRole.charAt(0).toUpperCase() + portalRole.slice(1)) : (userProfile?.role || paramRole || 'Fan Listener')
    ) : paramRole,
    banner: userParam?.banner,
    handle: isCurrentUser ? (userProfile?.console_handle || userProfile?.handle || userProfile?.username) : userParam?.console_handle || userParam?.handle,
    console_handle: isCurrentUser ? (userProfile?.console_handle || userProfile?.handle || userProfile?.username) : userParam?.console_handle || userParam?.handle,
    isYou: isCurrentUser
  };

    const isYou = isCurrentUser;
    
    // Check discover profiles for auxiliary assets
    const discoverProf = discoverProfiles.find(p => (p?.name || "User").toLowerCase() === (user?.name || "User").toLowerCase());
    // Unified global follow check
    const isFollowed = isProfileFollowedGlobally(userParam || user, allFollows, userProfile?.id);

    // Predefined biographies & details
    const profileRegistry = PROFILE_REGISTRY;

    const userRoleLower = (user?.role || "Member" || '').toLowerCase();
    const key = (user?.name || "User" || '').toLowerCase();
    const registryData = profileRegistry[key] || {
      bio: isYou ? (profileBlurb || '') : (userParam?.bio || ''),
      location: isYou ? profileLocation : 'USA / Global',
      genres: isYou ? profileGenres : [userRoleLower.includes('artist') ? 'Metal' : 'Underground'],
      followersCount: isYou ? (currentUserStats?.followers ?? 0) : (liveProfileStats?.followers ?? 0),
      followingCount: isYou ? (currentUserStats?.following ?? 0) : (liveProfileStats?.following ?? 0),
      sharesCount: isYou ? 10 : 10,
      favoriteSong: isYou ? (profileFavoriteSong || '') : (dbProfile?.favoriteSong || userParam?.favoriteSong || ''),
      top_song_title: isYou ? (profileTopSongTitle ? (profileTopSongArtist ? `${profileTopSongArtist} - ${profileTopSongTitle}` : profileTopSongTitle) : profileFavoriteSong) : (dbProfile?.top_song_title || userParam?.top_song_title || ''),
      top_song_url: isYou ? (profileTopSongUrl || userProfile?.top_song_url || '') : (dbProfile?.top_song_url || userParam?.top_song_url || ''),
      customBadges: isYou ? (
        portalRole === 'label' ? ['💿 Record Label'] :
        (portalRole === 'promoter' && (hasRegisteredWorkspace(userProfile, 'promoter') || isMiguelNameOrProfile(userProfile))) ? ['🎫 Promoter'] :
        portalRole === 'creative' ? ['🎨 Creative'] :
        portalRole === 'band' ? ['🎸 Artist'] :
        portalRole === 'industry_pro' ? ['💼 Industry Pro'] :
        ['🤘 Fan']
      ) : [user?.role || "Member" || 'User']
    };
    
    const hasProAccess = isYou || 
                         userRoleLower.includes('artist') || 
                         userRoleLower.includes('label') || 
                         userRoleLower.includes('promoter') ||
                         userRoleLower.includes('industry');
    
    // Returns user's uploaded catalog or empty array
    const getMusicCatalogForUser = (userName: string, userRole: string) => {
      return [];
    };

    const musicCatalog = getMusicCatalogForUser(user?.name || "User", user?.role || "Member");

    const isBand = (userRoleLower.includes('artist') || userRoleLower.includes('band')) && 
                   (!isYou || userProfile?.registered_workspaces?.includes('band'));
    
    let bandMembers: any[] = [];
    if (isBand) {
      const lowerName = (user?.name || "User").toLowerCase();
      const matchedCommBand = communityBandManager.findByName(user?.name || '') || communityBandManager.findMatch(user?.name || '');
      
      const candidateLineup = (userParam as any)?.lineup || (user as any)?.lineup;
      if (candidateLineup && Array.isArray(candidateLineup) && candidateLineup.length > 0) {
        bandMembers = candidateLineup.map((member: any, index: number) => ({
          name: typeof member === 'string' ? member : member.name,
          role: (typeof member === 'object' && member.role) ? member.role : 'Member',
          avatar: (typeof member === 'object' && member.avatar) ? member.avatar : `https://images.unsplash.com/photo-${1500000000000 + (index * 100000)}?auto=format&fit=crop&q=80&w=100`,
          activated: true
        }));
      } else if (matchedCommBand?.lineup && Array.isArray(matchedCommBand.lineup) && matchedCommBand.lineup.length > 0) {
        bandMembers = matchedCommBand.lineup.map((member: any, index: number) => ({
          name: typeof member === 'string' ? member : member.name,
          role: (typeof member === 'object' && member.role) ? member.role : 'Member',
          avatar: (typeof member === 'object' && member.avatar) ? member.avatar : `https://images.unsplash.com/photo-${1500000000000 + (index * 100000)}?auto=format&fit=crop&q=80&w=100`,
          activated: true
        }));
      } else if (isYou) {
        const activeBandId = (activeBand as any)?.id || userProfile?.activeBandId || 'default';
        const savedLineupStr = localStorage.getItem(`nexus_core_band_lineup_${activeBandId}`);
        const localLineup = savedLineupStr ? JSON.parse(savedLineupStr) : [];
        if (localLineup.length > 0) {
          bandMembers = localLineup.map((member: any, index: number) => ({
            name: member?.name,
            role: member.role || 'Member',
            avatar: `https://images.unsplash.com/photo-${1500000000000 + (index * 100000)}?auto=format&fit=crop&q=80&w=100`,
            activated: index % 2 === 0
          }));
        } else {
          bandMembers = [
            { name: userProfile?.name || 'User', role: 'Lead Vocalist', avatar: userProfile?.avatar || '👤', activated: true },
            { name: 'Guitar Surgeon', role: 'Guitarist', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100', activated: false },
            { name: 'Blastbeat Engine', role: 'Drummer', avatar: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=100', activated: true }
          ];
        }
      } else if (lowerName.includes('devourment')) {
        bandMembers = [
          { name: 'Ruben Rosas', role: 'Lead Vocalist', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100', activated: true },
          { name: 'Chris Andrews', role: 'Guitarist', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100', activated: false },
          { name: 'Dave Spencer', role: 'Bassist', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100', activated: true },
          { name: 'Brad Fincher', role: 'Drummer', avatar: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=100', activated: false }
        ];
      } else if (lowerName.includes('cryptopsy')) {
        bandMembers = [
          { name: 'Flo Mounier', role: 'Drummer', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100', activated: true },
          { name: 'Christian Donaldson', role: 'Guitarist', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100', activated: false },
          { name: 'Matt McGachy', role: 'Lead Vocalist', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100', activated: true },
          { name: 'Olivier Pinard', role: 'Bassist', avatar: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=100', activated: false }
        ];
      } else {
        bandMembers = [
          { name: 'Vocal Overlord', role: 'Lead Vocalist', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100', activated: true },
          { name: 'Guitar Surgeon', role: 'Guitarist', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100', activated: false },
          { name: 'Blastbeat Engine', role: 'Drummer', avatar: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=100', activated: false }
        ];
      }
    }

    // Build dynamic associated profiles/ties from registered workspaces & real confirmed profile attributes
const dynamicUserTies: { name: string; role: string; avatar: string }[] = [];
const targetProfObj = isYou ? userProfile : dbProfile;
const isTargetMiguel = isMiguelNameOrProfile(targetProfObj) || (isYou && isMiguelNameOrProfile(userProfile));
const targetAccLower = String(targetProfObj?.account_type || '').toLowerCase().trim();
const isFanOnlyTarget = targetAccLower === 'fan' || targetAccLower === 'fan_only';

// Ensure workspaces is always treated as an array (never treat allowed_workspaces as registered entities)
const rawWorkspaces = targetProfObj?.registered_workspaces || [];
const regWorkspaces: string[] = Array.isArray(rawWorkspaces)
  ? rawWorkspaces.map((w: any) => String(typeof w === 'string' ? w : (w?.type || w?.key || '')).toLowerCase().trim()).filter(Boolean)
  : typeof rawWorkspaces === 'string'
    ? rawWorkspaces.split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean)
    : [];

const confirmedLabelName = targetProfObj?.label_company_name || targetProfObj?.label_name || targetProfObj?.label_metadata?.company_name;
if (confirmedLabelName && String(confirmedLabelName).trim()) {
  dynamicUserTies.push({
    name: String(confirmedLabelName).trim(),
    role: 'Label',
    avatar: targetProfObj?.label_avatar || targetProfObj?.avatar || 'https://images.unsplash.com/photo-1542208998-f6dbbb27a72f?w=150'
  });
}

const cleanPromoterTie = (v?: string | null) => {
  if (!v || typeof v !== 'string') return '';
  const t = v.trim();
  if (!t) return '';
  if (!isTargetMiguel && t.toLowerCase().includes('nexus live')) return '';
  return t;
};
const promoterName =
  cleanPromoterTie(targetProfObj?.promoter_name) ||
  cleanPromoterTie(targetProfObj?.promoter_agency) ||
  cleanPromoterTie(targetProfObj?.promoter_metadata?.brand_name) ||
  cleanPromoterTie(targetProfObj?.promoter_metadata?.agency_name) ||
  (isTargetMiguel ? 'Nexus Live Productions' : '');
const hasConfirmedPromoterTie = Boolean(
  promoterName && (
    isTargetMiguel ||
    targetProfObj?.account_type === 'promoter' ||
    targetProfObj?.promoter_metadata?.is_registered === true ||
    !isFanOnlyTarget
  )
);
if (hasConfirmedPromoterTie) {
  dynamicUserTies.push({
    name: promoterName,
    role: 'Promoter',
    avatar: targetProfObj?.promoter_logo || targetProfObj?.promoter_metadata?.logo_url || targetProfObj?.avatar || 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?w=150'
  });
}

const cleanCreativeTie = (v?: string | null) => {
  if (!v || typeof v !== 'string') return '';
  const t = v.trim();
  if (!t) return '';
  if (!isTargetMiguel && t.toLowerCase().includes('vortex graphics')) return '';
  return t;
};
const creativeName =
  cleanCreativeTie(targetProfObj?.creative_name) ||
  cleanCreativeTie(targetProfObj?.creative_business_name) ||
  cleanCreativeTie(targetProfObj?.creative_metadata?.business_name) ||
  (isTargetMiguel ? 'Vortex Graphics' : '');
if (creativeName && (isTargetMiguel || !isFanOnlyTarget || targetProfObj?.creative_metadata?.is_registered === true)) {
  dynamicUserTies.push({
    name: creativeName,
    role: 'Creative',
    avatar: targetProfObj?.creative_avatar || targetProfObj?.avatar || 'https://images.unsplash.com/photo-1626544827763-d516dce335e2?w=150'
  });
}

const rawBandNameVal = targetProfObj?.band_name || targetProfObj?.bandName || (isYou ? userProfile?.band_name : null);
const targetFullName = (
  targetProfObj?.full_name ||
  targetProfObj?.name ||
  targetProfObj?.display_name ||
  (isYou ? (userProfile?.full_name || userProfile?.name) : null) ||
  ''
).trim();

const isEmmanuelTargetProfile = Boolean(
  (targetFullName.toLowerCase().includes('emmanuel') && targetFullName.toLowerCase().includes('flores')) ||
  (targetProfObj?.username && String(targetProfObj.username).toLowerCase().includes('emmanuel') && String(targetProfObj.username).toLowerCase().includes('flores'))
);

let resolvedBandForTies: any = null;
if (!isTargetMiguel) {
  if (rawBandNameVal && (!isEmmanuelTargetProfile || rawBandNameVal.toLowerCase() !== 'origin')) {
    resolvedBandForTies = communityBandManager.findByName(rawBandNameVal) || communityBandManager.findMatch(rawBandNameVal);
  }
  if (!resolvedBandForTies && targetProfObj?.band_id && targetProfObj.band_id !== targetProfObj.id) {
    resolvedBandForTies = communityBandManager.getById(targetProfObj.band_id);
  }
  if (!resolvedBandForTies) {
    const targetEmailLower = (targetProfObj?.email || dbProfile?.email || '').toLowerCase();
    if (targetEmailLower.includes('exposedentrails')) {
      resolvedBandForTies = communityBandManager.findByName('Cordyceps');
    } else if (targetEmailLower.includes('wirstrom84')) {
      resolvedBandForTies = communityBandManager.findByName('Cranial Impalement');
    }
  }
}

if (isEmmanuelTargetProfile && (resolvedBandForTies?.name?.toLowerCase() === 'origin' || (resolvedBandForTies as any)?.band_name?.toLowerCase() === 'origin')) {
  resolvedBandForTies = null;
}

const bandNameVal = isTargetMiguel
  ? 'Virulent Excision'
  : (resolvedBandForTies?.name || resolvedBandForTies?.band_name || rawBandNameVal || null);

if (bandNameVal && (isTargetMiguel || resolvedBandForTies || rawBandNameVal)) {
  const finalBandName = bandNameVal;
  if (finalBandName) {
    const isVE = finalBandName.toLowerCase() === 'virulent excision';
    const bandAvatar = isVE
      ? 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396'
      : (pickBestBandImage(resolvedBandForTies?.logo_url, resolvedBandForTies?.avatar_url, targetProfObj?.band_logo, targetProfObj?.avatar, isGorgasmBand(finalBandName) ? GORGASM_OFFICIAL_LOGO : null) || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=150');
    dynamicUserTies.push({
      name: finalBandName,
      role: 'Artist',
      avatar: bandAvatar
    });
  }
}

if (Array.isArray(targetProfObj?.label_band_roster)) {
  targetProfObj.label_band_roster.forEach((bandName: string) => {
    if (bandName && !dynamicUserTies.some(t => t.name.toLowerCase() === bandName.toLowerCase())) {
      dynamicUserTies.push({
        name: bandName,
        role: 'Roster Artist',
        avatar: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=150'
      });
    }
  });
}

    const isEmmanuelTarget = Boolean(
      (targetFullName.toLowerCase().includes('emmanuel') && targetFullName.toLowerCase().includes('flores')) ||
      (targetProfObj?.username && String(targetProfObj.username).toLowerCase().includes('emmanuel') && String(targetProfObj.username).toLowerCase().includes('flores'))
    );

    const rawAssociatedProfiles = isBand ? bandMembers :
      dynamicUserTies.length > 0 ? dynamicUserTies :
      userRoleLower.includes('label') ? [
        { name: 'Devourment', role: 'Artist', avatar: 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&q=80&w=100' },
        { name: 'Pathology', role: 'Artist', avatar: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&q=80&w=100' },
        { name: 'Origin', role: 'Artist', avatar: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=200' },
        { name: 'Incinerate', role: 'Artist', avatar: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=200' },
        { name: 'Stabbing', role: 'Artist', avatar: 'https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&q=80&w=200' }
      ] : [];

    const associatedProfiles = isEmmanuelTarget
      ? rawAssociatedProfiles.filter(p => p.name?.toLowerCase() !== 'origin')
      : rawAssociatedProfiles;
    const dbBanner = dbProfile?.banner_url || dbProfile?.creative_banner || dbProfile?.promoter_cover_image || dbProfile?.label_banner;
    const banner = (user as any).banner || dbBanner || (discoverProf as any)?.banner || registryData.banner || (isYou ? profileCoverUrl : undefined);


    const finalGenres = (() => {
      if (isYou) {
        if (portalRole === 'band' || ((userRoleLower.includes('artist') || userRoleLower.includes('band')) && userProfile?.registered_workspaces?.includes('band'))) {
          return activeBand?.genre ? activeBand.genre.split(' / ').filter(Boolean) : profileGenres;
        }
        return profileGenres;
      }

      const targetProf = dbProfile || (userParam as any);
      const dbGenres = targetProf?.genres || targetProf?.genre_tags || targetProf?.creative_metadata?.genre_tags || targetProf?.promoter_metadata?.genre_tags;
      if (dbGenres && Array.isArray(dbGenres) && dbGenres.length > 0) {
        return dbGenres;
      }
      if (typeof dbGenres === 'string' && dbGenres.trim()) {
        try {
          const parsed = JSON.parse(dbGenres);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (e) {
          const split = dbGenres.split(',').map((g: string) => g.trim()).filter(Boolean);
          if (split.length > 0) return split;
        }
      }

      return registryData.genres || [userRoleLower.includes('artist') ? 'Metal' : 'Underground'];
    })();

    const cleanTickerText = (val?: string) => {
      if (!val || !val.trim()) return "No updates posted yet";
      if (val.includes("EXTREME SONIC DEPLOYMENTS") || val.includes("SEWER GASKET JOINS") || val.includes("NAVIGATING THE NEXUS MATRIX")) {
        return "No updates posted yet";
      }
      return val.trim();
    };

    const finalFavoriteSong = isYou ? profileFavoriteSong : (registryData.favoriteSong || 'None Selected');
    const finalRosterTicker = isYou 
      ? cleanTickerText(userProfile?.update_ticker || userProfile?.rosterTicker || labelRosterTicker)
      : cleanTickerText(dbProfile?.update_ticker || dbProfile?.rosterTicker || registryData.rosterTicker);

    const followersCount = isYou 
      ? (currentUserStats?.followers ?? liveProfileStats?.followers ?? 0)
      : (liveProfileStats?.followers ?? 0);

    const followingCount = isYou 
      ? (currentUserStats?.following ?? liveProfileStats?.following ?? 0)
      : (liveProfileStats?.following ?? 0);

    const resolvedLegalName = isYou 
      ? (portalRole === 'band' ? (activeBand?.name || userProfile?.bandName || profileFullLegalName)
         : portalRole === 'fan_only' ? (profileFullLegalName || userProfile?.full_name || userProfile?.name)
         : portalRole === 'creative' ? resolveCreativeName(userProfile)
         : portalRole === 'promoter' ? (resolvePromoterName(userProfile) || profileFullLegalName || 'Pro Promoter')
         : portalRole === 'label' ? (userProfile?.label_company_name || profileFullLegalName || 'Pro Label')
         : (profileFullLegalName || userProfile?.legal_name || userProfile?.full_name || userProfile?.name))
      : (userParam.name === 'GoregrindSlayer' ? 'Tyler Slamson' :
         userParam.name === 'Blastfiend999' ? 'Zachary Blaster' :
         userParam.name === 'TapeTrader99' ? 'Marcus Cassette' :
         userParam.name === 'Scene Photographer' ? 'Dustin Shutter' :
         userParam.name === 'DeathMetalFan99' ? 'Alex Mercer' :
         (userParam as any).realName || userParam.name);

    const resolvedHandle = isYou 
      ? (portalRole === 'band' ? (profileHandle || (activeBand?.name || '').replace(/\s+/g, ''))
         : portalRole === 'fan_only' ? (profileHandle || userProfile?.fan_handle || 'listener')
         : portalRole === 'creative' ? (profileHandle || resolveCreativeHandle(userProfile))
         : portalRole === 'promoter' ? (profileHandle || resolvePromoterHandle(userProfile) || 'promoter_pro')
         : portalRole === 'label' ? (profileHandle || userProfile?.label_url_slug || 'label_pro')
         : (profileHandle || userProfile?.console_handle || userProfile?.handle))
      : (userParam.name === 'GoregrindSlayer' ? 'GoregrindSlayer' :
         userParam.name === 'Blastfiend999' ? 'Blastfiend999' :
         userParam.name === 'TapeTrader99' ? 'TapeTrader99' :
         userParam.name === 'Scene Photographer' ? 'ScenePhotographer' :
         userParam.name === 'DeathMetalFan99' ? 'DeathMetalFan99' :
         (userParam as any).handle || userParam.name.replace(/\s+/g, ''));

    const resolvedProfileId = dbProfile?.id || (userParam as any).id || (userParam as any).userId || (userParam as any).user_id || targetId || null;

    const resolvedBandNameOutput =
      resolvedBandForTies?.name ||
      dbProfile?.band_name ||
      dbProfile?.bandName ||
      (userParam as any)?.band_name ||
      (userParam as any)?.bandName ||
      (isTargetMiguel ? 'Virulent Excision' : null);
    const resolvedBandIdOutput =
      resolvedBandForTies?.id ||
      dbProfile?.band_id ||
      (userParam as any)?.band_id ||
      (isTargetMiguel ? 'cbddb810-259b-4230-9968-3d402dfdb872' : null);

    const resolvedEntityCategory = resolveProfileEntityCategory({
      ...(dbProfile || {}),
      ...(typeof userParam === 'object' ? userParam : {}),
      role: user?.role || dbProfile?.role || dbProfile?.account_type || 'Member',
    });
    const isResolvedPersonal = resolvedEntityCategory === 'personal';

    const selectedMatchesResolved = Boolean(
      selectedUserProfile &&
      resolvedProfileId &&
      normalizeUuid(selectedUserProfile.id) === normalizeUuid(resolvedProfileId)
    );
    const safeFollowersCount = isYou
      ? followersCount
      : (selectedMatchesResolved ? followersCount : ((dbProfile as any)?.followersCount ?? (userParam as any)?.followersCount ?? 0));
    const safeFollowingCount = isYou
      ? followingCount
      : (selectedMatchesResolved ? followingCount : ((dbProfile as any)?.followingCount ?? (userParam as any)?.followingCount ?? 0));

    return {
      ...(dbProfile || {}),
      ...(typeof userParam === 'object' ? userParam : {}),
      id: resolvedProfileId,
      userId: resolvedProfileId,
      raw_id: resolvedProfileId,
      name: user?.name || dbProfile?.name || dbProfile?.full_name || "User",
      full_name: dbProfile?.full_name || (userParam as any)?.full_name || resolvedLegalName,
      band_name: resolvedBandNameOutput,
      bandName: resolvedBandNameOutput,
      band_id: resolvedBandIdOutput,
      registered_workspaces: dbProfile?.registered_workspaces || (userParam as any)?.registered_workspaces || [],
      account_type: dbProfile?.account_type || (userParam as any)?.account_type || user?.role || 'industry_pro',
      isPersonal: isResolvedPersonal,
      isBandProfile: resolvedEntityCategory === 'band',
      type: isResolvedPersonal ? 'user' : resolvedEntityCategory,
      avatar: user?.avatar || dbProfile?.avatar_url || dbProfile?.avatar,
      avatar_url: user?.avatar || dbProfile?.avatar_url || dbProfile?.avatar,
      email: isYou ? userProfile?.email : (userParam.email || dbProfile?.email || (realProfiles.find(p => (p?.name || "User").toLowerCase() === (user?.name || "User").toLowerCase()) as any)?.email),
      banner,
      banner_url: dbProfile?.banner_url || dbProfile?.creative_banner || dbProfile?.promoter_cover_image || dbProfile?.label_banner || banner,
      cover_url: dbProfile?.cover_url || dbProfile?.promoter_cover_image || dbProfile?.creative_banner || banner,
      role: user?.role || dbProfile?.role || dbProfile?.account_type || "Member",
      isYou,
      isFollowed,
      legalName: resolvedLegalName,
      handle: dbProfile?.console_handle || dbProfile?.handle || resolvedHandle,
      console_handle: dbProfile?.console_handle || dbProfile?.handle || resolvedHandle,
      ...registryData,
      bio: dbProfile?.bio || (isYou ? profileBlurb : (userParam?.bio || registryData?.bio || '')),
      followersCount: safeFollowersCount,
      followingCount: safeFollowingCount,
      genres: finalGenres,
      genre_tags: finalGenres,
      favoriteSong: finalFavoriteSong,
      rosterTicker: finalRosterTicker,
      hasProAccess,
      musicCatalog,
      associatedProfiles,
      allowed_workspaces: dbProfile?.allowed_workspaces || [],
      is_pro: dbProfile?.is_pro === true
    };
  };

  const getPostAuthorDisplayName = (author?: { name?: string; realName?: string; legalName?: string; role?: string; isYou?: boolean; isBand?: boolean; band_name?: string; workspace_type?: string; portalRole?: string }) => {
    if (!author) return 'Anonymous User';
    const name = author.name || 'Anonymous User';
    const legalOrRealName = author.legalName || author.realName;

    // If author already formatted with parenthesis e.g. "handle (Legal Name)", keep it as is
    if (name.includes('(') && name.includes(')')) {
      return name;
    }

    // If author is a band/artist workspace or role
    if (
      author.isBand || 
      author.band_name || 
      author.role === 'Band / Artist' || 
      author.role === 'Artist' || 
      author.role === 'Band' || 
      (author as any).workspace_type === 'band' || 
      (author as any).portalRole === 'band'
    ) {
      return author.band_name || name;
    }

    // If author is a label or promoter entity
    if (author.role === 'Label' || author.role === 'Promoter') {
      return name;
    }

    // If author has a real legal name attached, render handle (Legal Name)
    if (legalOrRealName && legalOrRealName !== name) {
      return `${name} (${legalOrRealName})`;
    }

    if (name === 'GoregrindSlayer') {
      return 'GoregrindSlayer (Tyler Slamson)';
    }
    if (name === 'Blastfiend999') {
      return 'Blastfiend999 (Zachary Blaster)';
    }
    if (name === 'TapeTrader99') {
      return 'TapeTrader99 (Marcus Cassette)';
    }
    if (name === 'Scene Photographer') {
      return 'Scene Photographer (Dustin Shutter)';
    }
    if (name === 'DeathMetalFan99') {
      return 'DeathMetalFan99 (Alex Mercer)';
    }

    return name;
  };

  const getProfileForUserRef = useRef(getProfileForUser);
  useEffect(() => {
    getProfileForUserRef.current = getProfileForUser;
  });

  useEffect(() => {
    const handleUrlProfileRouting = () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const urlUserId = searchParams.get('userId') || searchParams.get('user_id') || searchParams.get('user') || searchParams.get('profileId') || searchParams.get('profile_id');
        const urlBandId = searchParams.get('bandId') || searchParams.get('band_id') || searchParams.get('band');
        
        if (urlUserId || urlBandId) {
          const isMe = (urlUserId && userProfile?.id && String(urlUserId) === String(userProfile.id)) ||
                       (urlBandId && userProfile?.band_id && String(urlBandId) === String(userProfile.band_id));
          const targetPayload: any = {
            id: urlUserId || urlBandId,
            userId: urlUserId,
            bandId: urlBandId,
            isYou: Boolean(isMe),
            isBandProfile: Boolean(urlBandId && !urlUserId)
          };
          const resolved = getProfileForUserRef.current(targetPayload);
          if (resolved) {
            setSelectedUserProfile(resolved);
          }
        }
      } catch (_) {}
    };

    const handleOpenEventCompanion = (e: any) => {
      const gig = e.detail;
      if (gig) {
        setActiveEventData(gig);
        if (gig.initialTab === 'chat' || gig.openPitWall) {
          setEventModeTab('chat');
        } else if (gig.initialTab === 'setlist') {
          setEventModeTab('setlist');
        } else {
          setEventModeTab('info');
        }
        setIsEventModeActive(true);
        setShowMapModal(false);
      }
    };

    handleUrlProfileRouting();
    window.addEventListener('popstate', handleUrlProfileRouting);
    window.addEventListener('open-event-companion', handleOpenEventCompanion as any);
    return () => {
      window.removeEventListener('popstate', handleUrlProfileRouting);
      window.removeEventListener('open-event-companion', handleOpenEventCompanion as any);
    };
  }, [userProfile?.id, userProfile?.band_id]);

  const publicProfileRequest = useModalStore((s) => s.publicProfileRequest);
  const lastHandledPublicProfileSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!publicProfileRequest) return;
    if (publicProfileRequest.seq === lastHandledPublicProfileSeqRef.current) return;
    lastHandledPublicProfileSeqRef.current = publicProfileRequest.seq;

    // Prevent double triggers if multiple feed instances exist
    if ((window as any).__isOpeningProfileModal) return;
    (window as any).__isOpeningProfileModal = true;
    setTimeout(() => {
      (window as any).__isOpeningProfileModal = false;
    }, 300);

    const profileData = publicProfileRequest.payload?.profile || publicProfileRequest.payload;
    if (profileData) {
      setSelectedUserProfile(getProfileForUserRef.current(profileData));
    }
    useModalStore.getState().consumePublicProfileRequest();
  }, [publicProfileRequest]);

  const findCurrentStoryIndex = useCallback((target: any) => {
    if (!target || !Array.isArray(stories) || stories.length === 0) return -1;
    const targetId = String(target.id ?? '');
    const idIdx = stories.findIndex(s => targetId && String(s.id ?? '') === targetId);
    if (idIdx !== -1) return idIdx;
    return stories.findIndex(s =>
      (s.name && s.name === target.name) ||
      (s.image && s.image === target.image) ||
      (s.video && s.video === target.video)
    );
  }, [stories]);

  const handleNextStory = useCallback(() => {
    if (!activeStory) return;
    const currentIndex = findCurrentStoryIndex(activeStory);
    if (currentIndex !== -1 && currentIndex < stories.length - 1) {
      setActiveStory(stories[currentIndex + 1]);
    } else {
      setActiveStory(null);
    }
  }, [activeStory, findCurrentStoryIndex, stories]);

  const handlePrevStory = useCallback(() => {
    if (!activeStory) return;
    const currentIndex = findCurrentStoryIndex(activeStory);
    if (currentIndex > 0) {
      setActiveStory(stories[currentIndex - 1]);
    }
  }, [activeStory, findCurrentStoryIndex, stories]);

  const [inAppSongsList, setInAppSongsList] = useState<any[]>(mockInAppSongs);

  useEffect(() => {
    const fetchTracksOnly = async () => {
      const supabaseClient = getSupabase();
      const hasAuth = await hasAuthenticatedSupabaseSession(supabaseClient);
      try {
        const cacheKey = 'nexus_vault_masters_scan_v1';
        let preloadedVaultEntries: Array<[string, any]> | null = null;
        try {
          const cachedRaw = sessionStorage.getItem(cacheKey);
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw);
            if (parsed?.ts && Date.now() - parsed.ts < 10 * 60 * 1000 && Array.isArray(parsed.entries)) {
              preloadedVaultEntries = parsed.entries;
            }
          }
        } catch {}

        // Shop & Closet listings load lazily inside StorefrontView / ProfileMarketplaceTab
        // with explicit column projections and pagination (eliminating eager select('*') egress).
        const [releasesResult, bandsDirResult, tracksResult, vaultMastersList] = await Promise.all([
          fetchReleasesFromDatabase().catch(() => []),
          supabaseClient
            ? fetchCachedBandsDirectory(supabaseClient, { limit: 50 }).catch(() => [])
            : Promise.resolve([]),
          supabaseClient && hasAuth
            ? cachedSupabaseQuery(
                'social_nexus_tracks_v1',
                async () =>
                  await supabaseClient
                    .from('nexus_tracks')
                    .select('id, title, band_id, band_name, artist, album, cover_url, audio_url, duration, genre, created_at')
                    .order('created_at', { ascending: false })
                    .limit(50),
                60_000
              ).catch(() => ({ data: [], error: null } as any))
            : Promise.resolve({ data: [], error: null } as any),
          supabaseClient && hasAuth && !preloadedVaultEntries
            ? supabaseClient.storage
                .from('audio-vault')
                .list('masters', { limit: 25 })
                .catch(() => ({ data: [], error: null }))
            : Promise.resolve({ data: [], error: null }),
        ]);

        const bandNameById = new Map<string, string>();
        (Array.isArray(bandsDirResult) ? bandsDirResult : []).forEach((b: any) => {
          const name = String(b?.band_name || b?.name || '').trim();
          if (b?.id && name) {
            bandNameById.set(String(b.id), name);
            bandNameById.set(ensureUUID(String(b.id)), name);
          }
        });
        try {
          communityBandManager.getAll().forEach((b: any) => {
            const name = String(b?.name || b?.band_name || '').trim();
            if (b?.id && name) {
              if (!bandNameById.has(String(b.id))) bandNameById.set(String(b.id), name);
              const uuidKey = ensureUUID(String(b.id));
              if (!bandNameById.has(uuidKey)) bandNameById.set(uuidKey, name);
            }
          });
        } catch {}

        const resolveVaultAudioUrl = (raw?: string | null): string => {
          if (!raw || typeof raw !== 'string') return '';
          const trimmed = raw.trim();
          if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:image') || isImageAssetUrl(trimmed)) {
            return '';
          }
          if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
            return trimmed;
          }
          if (supabaseClient) {
            const cleaned = trimmed.replace(/^\/+/, '').replace(/^audio-vault\//i, '');
            if (cleaned) {
              const { data } = supabaseClient.storage.from('audio-vault').getPublicUrl(cleaned);
              if (data?.publicUrl) return data.publicUrl;
            }
          }
          return trimmed.includes('audio-vault') ? trimmed : '';
        };

        // Scan `audio-vault/masters` release subfolders (capped to 10 folders & cached in sessionStorage for 10m to save egress)
        const vaultFolderFiles = new Map<
          string,
          { folderName: string; files: Array<{ name: string; publicUrl: string }> }
        >();

        if (preloadedVaultEntries) {
          preloadedVaultEntries.forEach(([k, v]: [string, any]) => vaultFolderFiles.set(k, v));
        }

        if (supabaseClient && hasAuth && !preloadedVaultEntries && Array.isArray(vaultMastersList?.data)) {
          const usedCachedVault = false;

          const subFolders: string[] = [];
          if (!usedCachedVault) {
            for (const entry of vaultMastersList.data) {
              const entryName = String(entry?.name || '').trim();
              if (!entryName || entryName === '.emptyFolderPlaceholder') continue;
              if (!isAudioAssetFilename(entryName) && (!entry?.id || !entryName.includes('.'))) {
                subFolders.push(entryName);
              }
            }
          }

          if (!usedCachedVault && subFolders.length > 0) {
            const folderListings = await Promise.all(
              subFolders.slice(0, 10).map(async (folderName) => {
                try {
                  const { data: files } = await supabaseClient.storage
                    .from('audio-vault')
                    .list(`masters/${folderName}`, { limit: 30 });
                  return { folderName, files: Array.isArray(files) ? files : [] };
                } catch {
                  return { folderName, files: [] };
                }
              })
            );

            folderListings.forEach(({ folderName, files }) => {
              const audioItems: Array<{ name: string; publicUrl: string }> = [];
              files.forEach((f: any) => {
                const fname = String(f?.name || '').trim();
                if (!fname || !isAudioAssetFilename(fname)) return;
                const { data } = supabaseClient.storage
                  .from('audio-vault')
                  .getPublicUrl(`masters/${folderName}/${fname}`);
                if (data?.publicUrl) {
                  audioItems.push({ name: fname, publicUrl: data.publicUrl });
                }
              });
              if (audioItems.length > 0) {
                vaultFolderFiles.set(normalizeCatalogTitleKey(folderName), {
                  folderName,
                  files: audioItems,
                });
              }
            });

            try {
              sessionStorage.setItem(
                cacheKey,
                JSON.stringify({
                  ts: Date.now(),
                  entries: Array.from(vaultFolderFiles.entries()),
                })
              );
            } catch {}
          }
        }

        // Prefer authentic audio-vault / uploaded cover art over fallback coverartarchive covers when releases share a title
        const bestCoverByTitleKey = new Map<string, string>();
        const allCandidateReleases: any[] = [
          ...(Array.isArray(releasesResult) ? releasesResult : []),
        ];
        try {
          communityBandManager.getAll().forEach((b: any) => {
            if (Array.isArray(b?.discography)) {
              b.discography.forEach((rel: any) =>
                allCandidateReleases.push({
                  ...rel,
                  band_id: rel.band_id || b.id,
                  band: rel.band || b.name || b.band_name,
                })
              );
            }
          });
        } catch {}

        allCandidateReleases.forEach((rel: any) => {
          if (!rel?.title) return;
          const titleKey = normalizeCatalogTitleKey(rel.title);
          const candidateCover = String(
            rel.coverUrl || rel.coverImage || rel.cover_url || rel.cover_image || ''
          ).trim();
          if (!titleKey || !candidateCover) return;
          const existing = bestCoverByTitleKey.get(titleKey) || '';
          const candidateIsVault = /audio-vault|supabase\.co\/storage/i.test(candidateCover);
          const existingIsVault = /audio-vault|supabase\.co\/storage/i.test(existing);
          if (!existing || (candidateIsVault && !existingIsVault)) {
            bestCoverByTitleKey.set(titleKey, candidateCover);
          }
        });

        const consumedVaultFolderKeys = new Set<string>();
        const releaseTracksCatalog: any[] = [];

        const addReleaseEntry = (rel: any, fallbackBandName?: string) => {
          if (!rel) return;
          const relBandId = String(rel.band_id || rel.bandId || '').trim();
          const resolvedBandName =
            String(rel.band || rel.band_name || rel.artist || rel.artist_name || fallbackBandName || '').trim() ||
            (relBandId ? bandNameById.get(relBandId) || bandNameById.get(ensureUUID(relBandId)) : '') ||
            String(rel.label || '').trim() ||
            'Independent Band';
          const albumTitle = String(rel.title || '').trim() || 'Untitled Release';
          const titleKey = normalizeCatalogTitleKey(albumTitle);
          const rawCover = String(
            rel.coverUrl || rel.coverImage || rel.cover_url || rel.cover_image || ''
          ).trim();
          const bestCover = bestCoverByTitleKey.get(titleKey) || '';
          const coverArt =
            (/audio-vault|supabase\.co\/storage/i.test(bestCover) ? bestCover : rawCover || bestCover);
          const releaseYear = String(rel.releaseDate || rel.release_date || rel.year || '').trim();
          const rawTracks = Array.isArray(rel.tracks) ? rel.tracks : [];
          const digitalTracks = Array.isArray(rel.digital) ? rel.digital : [];
          const vaultFolderMatch = titleKey ? vaultFolderFiles.get(titleKey) : undefined;
          if (vaultFolderMatch) {
            consumedVaultFolderKeys.add(titleKey);
          }

          // Map uploaded audio-vault folder files onto tracks in this release
          const matchedVaultUrlByTrackIdx = new Map<number, string>();
          const unmatchedVaultFiles: Array<{ name: string; publicUrl: string }> = [];
          if (vaultFolderMatch && vaultFolderMatch.files.length > 0) {
            vaultFolderMatch.files.forEach((vf) => {
              const matchedIdx = matchVaultFileToTrack(vf.name, rawTracks);
              if (matchedIdx >= 0 && !matchedVaultUrlByTrackIdx.has(matchedIdx)) {
                matchedVaultUrlByTrackIdx.set(matchedIdx, vf.publicUrl);
              } else if (matchedIdx < 0) {
                unmatchedVaultFiles.push(vf);
              }
            });
          }

          const combinedSourceTracks = rawTracks.length > 0 ? rawTracks : digitalTracks;
          const normalizedAlbumTracks = combinedSourceTracks
            .filter((t: any) => t && (t.title || t.audioUrl || t.url || t.previewUrl || t.streamUrl || t.audio_url || t.audio_vault_path))
            .map((t: any, idx: number) => ({
              title: String(t.title || `${albumTitle} — Track ${idx + 1}`).trim(),
              duration: String(t.duration || '3:30').trim(),
            }));

          const releaseAudioFallback = resolveVaultAudioUrl(rel.audio_vault_path);
          let addedTrackForRelease = false;

          rawTracks.forEach((t: any, idx: number) => {
            if (!t) return;
            const matchingDigital =
              digitalTracks.find(
                (d: any) =>
                  d &&
                  ((t.id && d.id === t.id) ||
                    (t.title && d.title && String(d.title).toLowerCase().trim() === String(t.title).toLowerCase().trim()))
              ) || digitalTracks[idx];
            const folderVaultUrl = matchedVaultUrlByTrackIdx.get(idx) || '';
            const explicitFullUrl =
              folderVaultUrl ||
              t.audioUrl ||
              t.url ||
              t.streamUrl ||
              t.audio_url ||
              t.fileUrl ||
              t.file_url ||
              t.vaultUrl ||
              t.vault_url ||
              t.audio_vault_path ||
              matchingDigital?.audioUrl ||
              matchingDigital?.url ||
              matchingDigital?.audio_url ||
              '';
            const previewOnlyUrl = t.previewUrl || t.preview_url || matchingDigital?.previewUrl || '';
            const audioUrl = resolveVaultAudioUrl(
              explicitFullUrl ||
              previewOnlyUrl ||
              (rawTracks.length === 1 ? releaseAudioFallback : '')
            );
            if (!audioUrl) return;

            const audioSourceType = detectAudioSourceType(audioUrl, !explicitFullUrl && Boolean(previewOnlyUrl));
            const trackTitle = String(t.title || `${albumTitle} — Track ${idx + 1}`).trim();
            addedTrackForRelease = true;
            releaseTracksCatalog.push({
              id: t.id ? `${rel.id || albumTitle}::${t.id}` : `${rel.id || albumTitle}::track-${idx}`,
              releaseId: rel.id,
              bandId: relBandId || undefined,
              title: trackTitle,
              band: resolvedBandName,
              album: albumTitle,
              duration: String(t.duration || matchingDigital?.duration || '3:30').trim(),
              coverArt: t.coverArt || t.cover_art || coverArt,
              audioUrl,
              audioSourceType,
              isPreview: audioSourceType === 'itunes_preview',
              releaseYear,
              tracks: normalizedAlbumTracks.length > 0 ? normalizedAlbumTracks : [{ title: trackTitle, duration: String(t.duration || '3:30').trim() }],
              source: folderVaultUrl ? 'audio_vault' : 'releases',
            });
          });

          // Index standalone digital tracks if any were uploaded without matching rawTracks entries
          digitalTracks.forEach((d: any, idx: number) => {
            if (!d) return;
            const explicitFullUrl = d.audioUrl || d.url || d.streamUrl || d.audio_url || d.fileUrl || d.file_url || '';
            const previewOnlyUrl = d.previewUrl || d.preview_url || '';
            const audioUrl = resolveVaultAudioUrl(explicitFullUrl || previewOnlyUrl);
            if (!audioUrl) return;
            const audioSourceType = detectAudioSourceType(audioUrl, !explicitFullUrl && Boolean(previewOnlyUrl));
            const trackTitle = String(d.title || `${albumTitle} — Track ${idx + 1}`).trim();
            addedTrackForRelease = true;
            releaseTracksCatalog.push({
              id: d.id ? `${rel.id || albumTitle}::digital-${d.id}` : `${rel.id || albumTitle}::digital-${idx}`,
              releaseId: rel.id,
              bandId: relBandId || undefined,
              title: trackTitle,
              band: resolvedBandName,
              album: albumTitle,
              duration: String(d.duration || '3:30').trim(),
              coverArt: d.coverArt || coverArt,
              audioUrl,
              audioSourceType,
              isPreview: audioSourceType === 'itunes_preview',
              releaseYear,
              tracks: normalizedAlbumTracks.length > 0 ? normalizedAlbumTracks : [{ title: trackTitle, duration: String(d.duration || '3:30').trim() }],
              source: 'releases_digital',
            });
          });

          // Index any remaining audio files inside the matched audio-vault folder
          unmatchedVaultFiles.forEach((vf, vIdx) => {
            const parsed = parseVaultFilenameMetadata(vf.name, resolvedBandName);
            addedTrackForRelease = true;
            releaseTracksCatalog.push({
              id: `${rel.id || albumTitle}::vault-${vIdx}-${vf.name}`,
              releaseId: rel.id,
              bandId: relBandId || undefined,
              title: parsed.title,
              band: resolvedBandName,
              album: albumTitle,
              duration: '3:30',
              coverArt,
              audioUrl: vf.publicUrl,
              audioSourceType: 'vault',
              isPreview: false,
              releaseYear,
              tracks: normalizedAlbumTracks.length > 0 ? normalizedAlbumTracks : [{ title: parsed.title, duration: '3:30' }],
              source: 'audio_vault',
            });
          });

          if (!addedTrackForRelease && releaseAudioFallback) {
            const audioSourceType = detectAudioSourceType(releaseAudioFallback, false);
            releaseTracksCatalog.push({
              id: `${rel.id || albumTitle}::main`,
              releaseId: rel.id,
              bandId: relBandId || undefined,
              title: albumTitle,
              band: resolvedBandName,
              album: albumTitle,
              duration: '3:30',
              coverArt,
              audioUrl: releaseAudioFallback,
              audioSourceType,
              isPreview: audioSourceType === 'itunes_preview',
              releaseYear,
              tracks: normalizedAlbumTracks.length > 0 ? normalizedAlbumTracks : [{ title: albumTitle, duration: '3:30' }],
              source: 'releases',
            });
          }
        };

        allCandidateReleases.forEach((rel: any) => addReleaseEntry(rel));

        // Surface any audio-vault master folders that don't yet have a matching `releases` row
        vaultFolderFiles.forEach(({ folderName, files }, titleKey) => {
          if (consumedVaultFolderKeys.has(titleKey)) return;
          const coverArt = bestCoverByTitleKey.get(titleKey) || '';
          const parsedTracks = files.map((f) => parseVaultFilenameMetadata(f.name));
          files.forEach((f, idx) => {
            const parsed = parsedTracks[idx];
            releaseTracksCatalog.push({
              id: `vault-folder-${titleKey}::${idx}`,
              title: parsed.title,
              band: parsed.band,
              album: folderName,
              duration: '3:30',
              coverArt,
              audioUrl: f.publicUrl,
              audioSourceType: 'vault',
              isPreview: false,
              tracks: parsedTracks.map((pt) => ({ title: pt.title, duration: '3:30' })),
              source: 'audio_vault',
            });
          });
        });

        try {
          const rawDistroTracks = localStorage.getItem('distro_db_music_tracks');
          if (rawDistroTracks) {
            const parsedDistro = JSON.parse(rawDistroTracks);
            if (Array.isArray(parsedDistro)) {
              parsedDistro.forEach((t: any, idx: number) => {
                const explicitFullUrl = t?.url || t?.audioUrl || t?.streamUrl || '';
                const previewOnlyUrl = t?.previewUrl || '';
                const audioUrl = resolveVaultAudioUrl(explicitFullUrl || previewOnlyUrl);
                if (!audioUrl || !t?.title) return;
                const audioSourceType = detectAudioSourceType(audioUrl, !explicitFullUrl && Boolean(previewOnlyUrl));
                const bandName =
                  String(t.band_name || t.band || t.artist || '').trim() ||
                  (t.band_id ? bandNameById.get(String(t.band_id)) || bandNameById.get(ensureUUID(String(t.band_id))) : '') ||
                  'Independent Band';
                releaseTracksCatalog.push({
                  id: t.id || `distro-track-${idx}`,
                  bandId: t.band_id,
                  title: String(t.title).trim(),
                  band: bandName,
                  album: String(t.albumTitle || t.album || 'Release').trim(),
                  duration: String(t.duration || '3:30').trim(),
                  coverArt: t.cover_url || t.coverArt || '',
                  audioUrl,
                  audioSourceType,
                  isPreview: audioSourceType === 'itunes_preview',
                  releaseYear: String(t.release_year || '').trim(),
                  source: 'distro_cache',
                });
              });
            }
          }
        } catch {}

        const dbTracks =
          !tracksResult?.error && Array.isArray(tracksResult?.data)
            ? tracksResult.data
                .map((t: any) => {
                  const audioUrl = resolveVaultAudioUrl(t.audio_url || t.audioUrl || t.url);
                  if (!audioUrl) return null;
                  const audioSourceType = detectAudioSourceType(audioUrl, false);
                  return {
                    id: t.id,
                    title: t.title,
                    band: t.band,
                    album: t.album,
                    duration: t.duration || '3:30',
                    coverArt: t.cover_art || t.coverArt || '',
                    audioUrl,
                    audioSourceType,
                    isPreview: audioSourceType === 'itunes_preview',
                    source: 'nexus_tracks',
                  };
                })
                .filter(Boolean)
            : [];

        const dedupedSongsMap = new Map<string, any>();
        [...releaseTracksCatalog, ...dbTracks, ...mockInAppSongs].forEach((song: any) => {
          if (!song?.title || !song?.audioUrl) return;
          const key = `${String(song.title).toLowerCase().trim()}::${String(song.band || '').toLowerCase().trim()}::${String(song.album || '').toLowerCase().trim()}`;
          const existing = dedupedSongsMap.get(key);
          if (!existing) {
            dedupedSongsMap.set(key, song);
            return;
          }
          const incomingIsVault = song.audioSourceType === 'vault' || (!song.isPreview && /audio-vault/i.test(song.audioUrl || ''));
          const existingIsVault = existing.audioSourceType === 'vault' || (!existing.isPreview && /audio-vault/i.test(existing.audioUrl || ''));
          const incomingHasVaultCover = /audio-vault|supabase\.co\/storage/i.test(song.coverArt || '');
          const existingHasVaultCover = /audio-vault|supabase\.co\/storage/i.test(existing.coverArt || '');
          if (incomingIsVault && !existingIsVault) {
            dedupedSongsMap.set(key, {
              ...song,
              coverArt: song.coverArt || existing.coverArt,
            });
          } else if (incomingHasVaultCover && !existingHasVaultCover) {
            dedupedSongsMap.set(key, {
              ...existing,
              coverArt: song.coverArt,
            });
          }
        });

        setInAppSongsList(Array.from(dedupedSongsMap.values()));
      } catch (e) {
        console.error('Error fetching shop items / tracks:', e);
      }
    };
    fetchTracksOnly();
    const client = getSupabase();
    const sub = client?.auth?.onAuthStateChange?.((event) => {
      if (event === 'SIGNED_IN') {
        fetchTracksOnly();
      }
    });
    const handleTracksUpdated = () => {
      invalidateSupabaseQueryCache('social_nexus_tracks_v1');
      fetchTracksOnly();
    };
    window.addEventListener('nexus_band_tracks_updated', handleTracksUpdated);
    return () => {
      sub?.data?.subscription?.unsubscribe?.();
      window.removeEventListener('nexus_band_tracks_updated', handleTracksUpdated);
    };
  }, []);

  const [isPostListingOpen, setIsPostListingOpen] = useState(false);
  const [newListingType, setNewListingType] = useState<'gear' | 'classifieds'>('gear');
  const [newListingTitle, setNewListingTitle] = useState('');
  const [newListingPrice, setNewListingPrice] = useState('100');
  const [newListingCondition, setNewListingCondition] = useState('Good');
  const [newListingBrand, setNewListingBrand] = useState('');
  const [newListingYear, setNewListingYear] = useState('');
  const [newListingLocation, setNewListingLocation] = useState('Los Angeles, CA');
  const [newListingDescription, setNewListingDescription] = useState('');
  const [newListingImagePreset, setNewListingImagePreset] = useState('guitar');
  const [newListingCustomImage, setNewListingCustomImage] = useState('');

  const defaultUserHandle = userProfile?.username || userProfile?.full_name || 'AnonymousRiffer';

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListingTitle.trim()) {
      triggerNotification?.("Please enter a listing title.");
      return;
    }
    if (!newListingDescription.trim()) {
      triggerNotification?.("Please enter a description.");
      return;
    }

    const presetsMap = {
      guitar: 'https://images.unsplash.com/photo-1508186227413-bb1f58693046?auto=format&fit=crop&w=600&q=80',
      amp: 'https://images.unsplash.com/photo-1598514982205-f36b96d1e8d4?auto=format&fit=crop&w=600&q=80',
      drums: 'https://images.unsplash.com/photo-1519892300165-cb5542fb47c7?auto=format&fit=crop&w=600&q=80',
      audio: 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=600&q=80'
    };

    const imageUrl = newListingCustomImage.trim() || presetsMap[newListingImagePreset as keyof typeof presetsMap] || presetsMap.guitar;

    const newListingItem = {
      id: `comm_${Date.now()}`,
      name: newListingTitle.trim(),
      price: newListingType === 'gear' ? parseFloat(newListingPrice) || 0 : 0,
      category: newListingType,
      subcategory: newListingType,
      description: newListingDescription.trim(),
      thumbnail: imageUrl,
      fallbackThumbnail: imageUrl,
      ...(newListingType === 'gear' ? {
        condition: newListingCondition,
        brand: newListingBrand.trim() || 'Generic',
        year: newListingYear.trim() || 'N/A',
        seller: defaultUserHandle
      } : {
        poster: defaultUserHandle
      }),
      location: newListingLocation.trim() || 'Local'
    };

    const supabaseClient = getSupabase();
    if (supabaseClient) {
      try {
        await supabaseClient.from('nexus_shop_items').insert({
          profile_id: userProfile?.id,
          name: newListingTitle.trim(),
          price: newListingType === 'gear' ? parseFloat(newListingPrice) || 0 : 0,
          category: newListingType,
          condition: newListingCondition,
          description: newListingDescription.trim(),
          seller: defaultUserHandle,
          fallback_thumbnail: imageUrl,
          is_user_listed: true,
          brand_name: newListingBrand.trim() || 'Generic',
          created_at: new Date().toISOString()
        });
      } catch (err) {
        console.error('Error inserting shop item', err);
      }
    }

    const realNewListing = { ...newListingItem, is_real_account: true };
    setShopItems(prev => [realNewListing as any, ...prev]);

    // Also turn this classified/gear item into an active feed post on the timeline
    const isGearListing = newListingType === 'gear';
    const feedPostUuid = generateUUID();
    const sellerDisplayName = defaultUserHandle || userProfile?.name || 'Verified Member';

    const classifiedFeedPost: any = {
      id: feedPostUuid,
      type: newListingType,
      category: newListingType,
      timestamp: new Date().toISOString(),
      created_at: new Date().toISOString(),
      timeAgo: 'Just now',
      authorId: userProfile?.id || 'current_user',
      authorName: sellerDisplayName,
      authorAvatar: resolveEffectiveAvatar(portalRole, activeBand, userProfile, profileAvatarUrl),
      authorRole: portalRole === 'band' ? 'Band / Artist' : portalRole === 'label' ? 'Record Label' : portalRole === 'promoter' ? 'Venue Promoter' : portalRole === 'creative' ? 'Creative Pro' : 'Community Member',
      workspace_type: portalRole,
      location: newListingItem.location,
      message: newListingDescription.trim() || `${newListingTitle.trim()} - Pinned to the Community Bulletin Board`,
      content: newListingDescription.trim() || `${newListingTitle.trim()} - Pinned to the Community Bulletin Board`,
      image: imageUrl,
      image_url: imageUrl,
      images: imageUrl ? [imageUrl] : [],
      tag: isGearListing ? 'GEAR SWAP' : 'CLASSIFIED',
      classifiedData: {
        listingId: newListingItem.id,
        listingType: newListingType,
        title: newListingTitle.trim(),
        price: newListingItem.price,
        condition: newListingCondition,
        brand: newListingBrand.trim() || 'Generic',
        year: newListingYear.trim() || 'N/A',
        location: newListingItem.location,
        description: newListingDescription.trim(),
        image: imageUrl,
        seller: sellerDisplayName
      },
      reactions: { flame: 0, horns: 0 },
      comments: []
    };

    try {
      await syncPostToSupabase(classifiedFeedPost, userProfile?.id);
    } catch (e) {
      console.warn('Could not sync classified post:', e);
    }

    setFeed(prev => [classifiedFeedPost, ...prev]);
    setLabelPosts(prev => [classifiedFeedPost, ...prev]);

    setIsPostListingOpen(false);
    triggerNotification?.(`🚀 Successfully posted "${newListingTitle.trim()}" to the Community Marketplace & Feed!`);

    // Reset fields
    setNewListingTitle('');
    setNewListingPrice('100');
    setNewListingBrand('');
    setNewListingYear('');
    setNewListingDescription('');
    setNewListingCustomImage('');
  };

  // 100% foolproof display-level deduplication & user-scoping layer for social notifications
  const deduplicatedNotifications = useMemo(() => {
    return filterAndDeduplicateNotifications(notifications, userProfile, feed);
  }, [notifications, userProfile, feed]);

  const unreadNotifsCount = useMemo(() => {
    return deduplicatedNotifications.filter((n) => !n.read && !n.is_read).length;
  }, [deduplicatedNotifications]);

  const totalUnreadCount = useMemo(() => {
    const chatsUnread = chats.reduce((acc, c) => {
      const unreadNum = typeof c.unread === 'number' ? c.unread : (c.unread ? 1 : 0);
      return acc + unreadNum;
    }, 0);
    return Math.max(hookUnreadCount, chatsUnread);
  }, [chats, hookUnreadCount]);



  useEffect(() => {
    if (!userProfile?.email) return;
    try {
      const notifsStr = JSON.stringify(deduplicatedNotifications);
      localStorage.setItem(`nexus_notifications_${userProfile.email}`, notifsStr);
    } catch (e) {
      console.warn("Failed to save notifications to localStorage:", e);
    }
  }, [deduplicatedNotifications, userProfile?.email]);

  useEffect(() => {
    const userUUID = userProfile?.id && extractUUID(userProfile.id);
    if (!userUUID) return;

    const loadNotificationsFromSupabase = async () => {
      const supabaseClient = getSupabase();
      if (!supabaseClient) return;

      try {
        if (!(await hasAuthenticatedSupabaseSession(supabaseClient))) return;
        const { data } = await cachedSupabaseQuery(
          `social_user_notifs_${userUUID}`,
          async () =>
            await supabaseClient
              .from('nexus_notifications')
              .select('id, user_id, actor_id, actor_email, type, category, title, message, content, body, is_read, created_at, data')
              .eq('user_id', userUUID)
              .order('created_at', { ascending: false })
              .limit(40),
          30_000
        );

        if (data && Array.isArray(data)) {
          const remoteNotifs = filterAndDeduplicateNotifications(data, userProfile, feed);
          setNotifications((prev) =>
            filterAndDeduplicateNotifications([...remoteNotifs, ...(prev || [])], userProfile, feed)
          );
        }
      } catch (err) {
        console.warn("Error loading notifications from Supabase:", err);
      }
    };

    loadNotificationsFromSupabase();
  }, [userProfile?.id]);
  
  const {
    handleLikePost,
    handleBookmarkPost,
    handleSharePost,
    handleVotePoll,
    handleAddComment,
    handleVoteComment,
    handleVoteReply,
    handleAddReply,
    toggleComments,
    handleShareToTimeline,
    handleShareExternal,
    handleImageClickInFeed,
    handleConnectPayment,
    handleEpkSubmit,
    handleReportSubmit,
    handleVerifyAdminPIN,
    handleShareSong
  } = useSocialFeedActions({
    feed,
    setFeed,
    userProfile,
    activeBand: resolvedActiveBand || activeBand,
    portalRole,
    bands: effectiveBands,
    profileHandle,
    profileAvatarUrl,
    commentInputs,
    setCommentInputs,
    replyInputs,
    setReplyInputs,
    setActiveReplyCommentId,
    sharingPost,
    setSharingPost,
    triggerNotification,
    triggerPictureViewer,
    setNotifications,
    isGooglePayConnected,
    setIsGooglePayConnected,
    isApplePayConnected,
    setIsApplePayConnected,
    isPaypalConnected,
    setIsPaypalConnected,
    setIsConnectingPayment,
    expandedComments,
    setExpandedComments,
    handleFollowProfileParam: handleFollowProfile,
    likePostParam: handleReaction,
    setPreviewImage,
    setZoomScale,
    setPan
  });

  const feedDeepLinkRef = useRef({ feed, setFeed, userId: userProfile?.id });
  feedDeepLinkRef.current = { feed, setFeed, userId: userProfile?.id };

  // Deep-link handler for /post/:id URLs & notifications
  useEffect(() => {
    let highlightTimer: ReturnType<typeof setTimeout> | null = null;

    const focusPostById = async (rawPostId?: string | null) => {
      const targetId = String(rawPostId || '').trim();
      if (!targetId) return;

      setActiveTab('feed');
      setHighlightedPostId(targetId);

      // Ensure post is in feed (fetch single post from Supabase if outside first page)
      const { feed: latestFeed, setFeed: latestSetFeed, userId: latestUserId } = feedDeepLinkRef.current;
      const existsInFeed = latestFeed.some((p) => p.id === targetId || p.id === `nexus_post_${targetId}`);
      if (!existsInFeed) {
        const cleanId = targetId.replace(/^nexus_post_/, '');
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)) {
          try {
            const sb = getSupabase();
            if (sb) {
              const { data: row } = await sb
                .from('nexus_posts')
                .select('id, profile_id, content, media_url, reactions, created_at, data, profiles:profile_id(id, full_name, console_handle, avatar_url, account_type)')
                .eq('id', cleanId)
                .maybeSingle();
              if (row) {
                const postObj = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
                const hydrated = mergePostWithReactions(
                  {
                    ...postObj,
                    id: row.id,
                    profile_id: row.profile_id,
                    content: row.content || postObj.content || '',
                    media_url: row.media_url || postObj.media_url || postObj.image || null,
                    mediaUrl: row.media_url || postObj.mediaUrl || postObj.image || null,
                    image: row.media_url || postObj.image || null,
                    timestamp: row.created_at || postObj.timestamp || new Date().toISOString(),
                    created_at: row.created_at || postObj.created_at || new Date().toISOString(),
                    songData: postObj.songData || postObj.song_data || postObj.attached_song,
                    tapeData: postObj.tapeData || postObj.tape_data,
                    albumData: postObj.albumData || postObj.album_data,
                    pollData: postObj.pollData || postObj.poll_data,
                    author: {
                      ...(postObj.author || {}),
                      id: postObj.author?.id || (row as any).profiles?.id || row.profile_id,
                      name: postObj.author?.name || (row as any).profiles?.full_name || (row as any).profiles?.console_handle || 'Scene Member',
                      avatar: (row as any).profiles?.avatar_url || postObj.author?.avatar || undefined,
                    },
                  },
                  latestUserId
                );
                latestSetFeed((prev) => (prev.some((p) => p.id === hydrated.id) ? prev : [hydrated, ...prev]));
              }
            }
          } catch (_) {}
        }
      }

      setTimeout(() => {
        try {
          const el = document.querySelector(`[data-post-id="${CSS.escape(targetId)}"]`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        } catch (_) {}
      }, 280);

      if (highlightTimer) clearTimeout(highlightTimer);
      highlightTimer = setTimeout(() => {
        setHighlightedPostId((curr) => (curr === targetId ? null : curr));
      }, 4500);
    };

    const handleOpenFeedPost = (e: any) => {
      const pid = e?.detail?.postId || e?.detail?.id;
      if (pid) {
        try {
          sessionStorage.removeItem('nexus_pending_feed_post_id');
        } catch (_) {}
        focusPostById(pid);
      }
    };

    window.addEventListener('nexus_open_feed_post', handleOpenFeedPost as EventListener);
    try {
      const pendingId = sessionStorage.getItem('nexus_pending_feed_post_id');
      if (pendingId) {
        sessionStorage.removeItem('nexus_pending_feed_post_id');
        focusPostById(pendingId);
      }
    } catch (_) {}

    return () => {
      if (highlightTimer) clearTimeout(highlightTimer);
      window.removeEventListener('nexus_open_feed_post', handleOpenFeedPost as EventListener);
    };
  }, []);

  // Venue Pit Wall real-time sync is handled directly inside EventCompanionModal via /api/shows/:eventId/pitwall + Supabase Realtime
  useEffect(() => {
    const fetchSearchResults = async () => {
      const q = globalSearchQuery.trim();
      if (!q) {
        setSearchResults([]);
        return;
      }
      const supabaseClient = getSupabase();
      if (!supabaseClient) {
        // Fallback to local filter if no DB client
        setSearchResults((allProfiles || []).filter(p => {
          const nameFields = [
            p?.full_name,
            p?.username,
            p?.name,
            p?.console_handle,
            p?.band_name,
            p?.business_name,
            p?.agency_name,
            p?.label_name
          ].filter(Boolean).map(f => String(f).toLowerCase());

          const genre = (p?.genre || p?.genres || '').toString().toLowerCase();
          const location = (p?.homebase || p?.city || p?.location || '').toLowerCase();
          
          const matchesName = nameFields.some(f => f.includes(q.toLowerCase()));
          return matchesName || genre.includes(q.toLowerCase()) || location.includes(q.toLowerCase());
        }));
        return;
      }
      try {
        const queryTerm = `%${q}%`;

        // 1. Query profiles table using schema-verified column projection
        const [{ data: profData }, { data: bandsData }, initialVenuesRes] = await Promise.all([
          selectProfilesSafe((cols) =>
            supabaseClient
              .from('profiles')
              .select(cols)
              .or(`full_name.ilike.${queryTerm},console_handle.ilike.${queryTerm},email.ilike.${queryTerm}`)
              .order('created_at', { ascending: false })
              .range(0, 19)
          ),
          supabaseClient
            .from('bands')
            .select(BAND_CARD_COLUMNS)
            .or(`band_name.ilike.${queryTerm},city.ilike.${queryTerm},state_province.ilike.${queryTerm},country.ilike.${queryTerm}`)
            .order('created_at', { ascending: false })
            .range(0, 19),
          supabaseClient
            .from('venues')
            .select(VENUE_CARD_COLUMNS)
            .is('deleted_at', null)
            .or(`name.ilike.${queryTerm},city.ilike.${queryTerm},state_province.ilike.${queryTerm}`)
            .order('name', { ascending: true })
            .range(0, 19),
        ]);
        let venuesData: any[] | null | undefined = initialVenuesRes?.data;
        if (initialVenuesRes?.error) {
          const fallbackVenuesRes = await supabaseClient
            .from('venues')
            .select(VENUE_BASE_COLUMNS)
            .or(`name.ilike.${queryTerm},city.ilike.${queryTerm},state_province.ilike.${queryTerm}`)
            .order('name', { ascending: true })
            .range(0, 19);
          venuesData = fallbackVenuesRes?.data;
        }

        const mappedProfiles = (profData || []).map((p: any) => {
          const creativeMeta = p.creative_metadata || {};
          const promoterMeta = p.promoter_metadata || {};
          const labelMeta = p.label_metadata || {};
          const bandMeta = p.band_metadata || {};
          const labelCompany = labelMeta.company_name || labelMeta.name;
          const agencyName = promoterMeta.brand_name || promoterMeta.agency_name;
          const creativeName = p.creative_name || creativeMeta.business_name;

          return {
            ...p,
            name: p.full_name || p.console_handle || p.band_name || creativeName || agencyName || labelCompany || 'Unknown',
            avatar: p.avatar_url || bandMeta.logo_url || creativeMeta.avatar_url || promoterMeta.logo_url || labelMeta.logo_url || null,
            category: (p.account_type === 'industry_pro' || p.account_type === 'industry pro') ? 'people' :
                      (p.role?.includes('band') || p.role?.includes('artist') || p.band_name) ? 'bands' : 
                      (p.role?.includes('label') || labelCompany) ? 'labels' : 
                      (p.role?.includes('venue') || p.role?.includes('promoter') || agencyName) ? 'venues' : 
                      (p.role?.includes('creative') || creativeName) ? 'creatives' : 'people'
          };
        });

        const mappedBands = (bandsData || []).map((b: any) => {
          const loc = formatBandLocation(b);
          const cleanMicros = sanitizeMicroGenres(b.micro_genres);
          const bTitle = b.band_name || 'Registered Band';
          const commMatch = communityBandManager.findByName(bTitle) || communityBandManager.findMatch(bTitle);
          const bestBandAvatar = pickBestBandImage(
            b.logo_url,
            b.avatar_url,
            commMatch?.logo_url,
            commMatch?.avatar_url,
            isGorgasmBand(b.id || bTitle, b.custom_slug) ? GORGASM_OFFICIAL_LOGO : null
          );

          return {
            ...b,
            id: b.id || `band_${b.band_name}`,
            band_id: b.id,
            name: bTitle,
            band_name: bTitle,
            full_name: bTitle,
            username: (bTitle || '').toLowerCase().replace(/\s+/g, '_'),
            avatar: bestBandAvatar || null,
            avatar_url: bestBandAvatar || b.logo_url || b.avatar_url || null,
            logo_url: bestBandAvatar || b.logo_url || b.avatar_url || null,
            role: 'band',
            portalRole: 'Band / Artist',
            type: 'band',
            isBandProfile: true,
            category: 'bands',
            micro_genres: cleanMicros,
            genre: cleanMicros.length > 0 ? cleanMicros.join(' • ') : 'Metal / Hardcore',
            city: b.city,
            state_province: b.state_province,
            country: b.country,
            homebase: loc,
            location: loc,
            bio: b.bio || `Official registered band entity for ${b.band_name}.`
          };
        });

        const mappedVenues = (venuesData || []).map((v: any) => ({
          ...v,
          id: v.id || `venue_${v.name}`,
          name: v.name || 'Venue',
          avatar: null,
          avatar_url: null,
          role: 'venue',
          portalRole: 'Promoter / Venue',
          type: 'venue',
          category: 'venues',
          location: [v.city, v.state_province].filter(Boolean).join(', '),
          homebase: [v.city, v.state_province].filter(Boolean).join(', '),
        }));

        const combined = [...mappedProfiles, ...mappedBands, ...mappedVenues];
        const seen = new Set();
        const deduped = combined.filter(item => {
          const nameLower = (item.name || '').toLowerCase();
          const isSearchingForMiguel = q.toLowerCase().includes('miguel') || q.toLowerCase().includes('goregrinder') || q.toLowerCase().includes('goregrindsickness');
          const isVortexProfile = nameLower.includes('vortex graphics') || nameLower.includes('vortex graphic');
          if (isSearchingForMiguel && isVortexProfile) {
            return false;
          }
          const key = item.id || item.band_id || item.band_name || item.name;
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        setSearchResults(deduped);
      } catch (e) {
        console.error("Search failed", e);
        setSearchResults([]);
      }
    };
    
    const timeout = setTimeout(fetchSearchResults, 300);
    return () => clearTimeout(timeout);
  }, [globalSearchQuery, allProfiles]);

  const startLongPress = (postId: string) => {
    longPressTimer.current = setTimeout(() => {
      setReactionMenuOpenFor(postId);
    }, 500);
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  };

  const openCheckout = (type: 'merch' | 'ticket' | 'music', data: any) => {
    const personalBuyerName = userProfile?.full_name || userProfile?.legal_name || userProfile?.username || '';
    setCheckoutItem({ type, data });
    setQuantity(1);
    setPurchaseStep('details');
    setBottomSheetOpen(true);
    setShippingName(personalBuyerName);
    setShippingStreet(userProfile?.shipping_street || '');
    setShippingCity(userProfile?.shipping_city || '');
    setShippingState(userProfile?.shipping_state || '');
    setShippingZip(userProfile?.shipping_zip || '');
    setShippingPhone(userProfile?.phone || '');
    setShippingErrors({});
  };

  const handlePurchase = () => {
    const personalBuyerName = userProfile?.full_name || userProfile?.legal_name || userProfile?.username || '';
    setPurchaseStep('processing');
    setTimeout(() => {
      setPurchaseStep('success');
      
      if (checkoutItem) {
        if (checkoutItem.type === 'cart') {
          // Process multiple items in cart
          const newPurchases = (checkoutItem.data as any[]).map((item, idx) => ({
            id: `col_${Date.now()}_${idx}`,
            type: 'merch' as const,
            data: {
              id: item.productId,
              name: item.name,
              thumbnail: item.image,
              price: item.price,
              band: item.bandName,
              sizes: item.size ? [item.size] : [],
              shippingAddress: {
                name: shippingName || personalBuyerName || 'Customer',
                street: shippingStreet || 'N/A',
                city: shippingCity || 'N/A',
                state: shippingState || 'N/A',
                zip: shippingZip || 'N/A',
                phone: shippingPhone || 'N/A'
              }
            },
            quantity: item.quantity,
            date: new Date()
          }));

          setMyCollections(prev => {
            const updated = [...newPurchases, ...prev];
            try {
              localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updated));
            } catch (e) {
              console.warn("Failed to save collections to localStorage", e);
            }
            return updated;
          });

          // Empty cart
          setCartItems([]);

          // Dynamic unread notification for the whole cart
          const itemsCount = (checkoutItem.data as any[]).reduce((sum, item) => sum + item.quantity, 0);
          const firstItemName = (checkoutItem.data as any[])[0]?.name || 'Merch';
          const displayMsg = itemsCount > 1 
            ? `Successfully purchased ${firstItemName} and ${itemsCount - 1} other item(s). Receipt sent to your email!`
            : `Successfully purchased ${firstItemName}. Receipt sent to your email!`;

          const newNotif = {
            id: `n_purchase_${Date.now()}`,
            title: `🛍️ CART ORDER • Confirmed`,
            message: displayMsg,
            highlight: 'Order History',
            timeAgo: 'Just now',
            timestamp: new Date().toISOString(),
            read: false,
            type: 'shop',
            linkTab: 'shop'
          };
          setNotifications(prev => [newNotif, ...prev]);
          triggerNotification?.('Express Checkout successful! Confirmation sent.');

        } else {
          let purchaseData = { ...checkoutItem.data };
          if (checkoutItem.type === 'ticket') {
            const enriched = enrichTicketData(checkoutItem.data);
            const resolvedTierName = checkoutItem.data?.ticketType || 'General Admission';
            purchaseData = {
              ...enriched,
              ...checkoutItem.data,
              showId: checkoutItem.data?.id || checkoutItem.data?.show_id,
              ticketType: resolvedTierName,
              tierCode: 'standard_admission',
              attendees: attendeeDetails.slice(0, quantity).map((att, idx) => ({
                name: att?.name.trim() || `Attendee ${idx + 1}`,
                tier: 'standard_admission',
                tierName: resolvedTierName
              }))
            };
          } else if (checkoutItem.type === 'merch') {
            purchaseData = {
              ...checkoutItem.data,
              shippingAddress: {
                name: shippingName || personalBuyerName || 'Customer',
                street: shippingStreet || 'N/A',
                city: shippingCity || 'N/A',
                state: shippingState || 'N/A',
                zip: shippingZip || 'N/A',
                phone: shippingPhone || 'N/A'
              }
            };
          }

          const newPurchase = {
            id: `col_${Date.now()}`,
            type: checkoutItem.type,
            data: purchaseData,
            quantity: quantity,
            date: new Date()
          };

          setMyCollections(prev => {
            const updated = [newPurchase, ...prev];
            try {
              localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updated));
              window.dispatchEvent(new CustomEvent('nexus-collections-updated'));
            } catch (e) {
              console.warn("Failed to save collections to localStorage", e);
            }
            return updated;
          });

          // Dynamic unread notification
          const itemName = checkoutItem?.data?.name || checkoutItem?.data?.headliner || checkoutItem?.data?.title || 'Order';
          const typeLabel = checkoutItem?.type === 'merch' ? '🛍️ MERCH ORDER' : checkoutItem?.type === 'ticket' ? '🎟️ TICKET ORDER' : '🎵 MUSIC ORDER';
          const newNotif = {
            id: `n_purchase_${Date.now()}`,
            title: `${typeLabel} • Confirmed`,
            message: `Successfully purchased ${quantity}x ${itemName}. Receipt sent to your email!`,
            highlight: 'Order History',
            timeAgo: 'Just now',
            timestamp: new Date().toISOString(),
            read: false,
            type: 'shop',
            linkTab: checkoutItem?.type === 'merch' ? 'shop' : 'feed'
          };
          setNotifications(prev => [newNotif, ...prev]);
          triggerNotification?.('Purchase successful! Confirmation sent.');
        }
      }
    }, 1500);
  };

  const validateAndPurchase = () => {
    if (checkoutItem?.type === 'merch' || checkoutItem?.type === 'cart') {
      const errors: any = {};
      const personalBuyerName = userProfile?.full_name || userProfile?.legal_name || userProfile?.username || '';
      const targetName = shippingName || personalBuyerName;
      if (!targetName?.trim()) errors.name = 'Full name is required';
      if (!shippingStreet?.trim()) errors.street = 'Street address is required';
      if (!shippingCity?.trim()) errors.city = 'City is required';
      if (!shippingState?.trim()) errors.state = 'State is required';
      if (!shippingZip?.trim()) errors.zip = 'ZIP code is required';
      
      if (Object.keys(errors).length > 0) {
        setShippingErrors(errors);
        triggerNotification?.("⚠️ Please fill in all shipping details.");
        return;
      }
    }
    setShippingErrors({});
    handlePurchase();
  };

  const handleTicketAction = (action: 'transfer' | 'resell' | 'simulate_resale_buy' | 'cancel_resale') => {
    if (!viewingReceipt) return;

    let updatedCollections = [...myCollections];
    const ticketIdx = updatedCollections.findIndex(c => c.id === viewingReceipt.id);
    if (ticketIdx === -1) return;

    const currentTicket = updatedCollections[ticketIdx];

    if (action === 'transfer') {
      const attendeeIdx = transferringAttendeeIndex;
      let newAttendees = [...(currentTicket.data.attendees || [])];
      
      // If there are no structured attendees yet (old mock data), we can initialize them
      if (newAttendees.length === 0) {
        for (let i = 0; i < currentTicket.quantity; i++) {
          newAttendees.push({ name: `Attendee ${i + 1}`, tier: 'ga' });
        }
      }

      const attendeeName = newAttendees[attendeeIdx]?.name || "Attendee";
      newAttendees.splice(attendeeIdx, 1);

      if (currentTicket.quantity <= 1 || newAttendees.length === 0) {
        updatedCollections.splice(ticketIdx, 1);
      } else {
        updatedCollections[ticketIdx] = {
          ...currentTicket,
          quantity: currentTicket.quantity - 1,
          data: {
            ...currentTicket.data,
            attendees: newAttendees
          }
        };
      }

      setMyCollections(updatedCollections);
      try {
        localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updatedCollections));
      } catch (e) {
        console.warn(e);
      }
      
      triggerNotification?.(`🎉 Ticket gifted to ${transferRecipient || 'Friend'}!`);
      
      const newNotif = {
        id: `notif_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
        title: `🎫 TICKET GIFTED`,
        message: `Successfully transferred ticket for ${attendeeName} to ${transferRecipient || 'Friend'}.`,
        timestamp: new Date().toISOString(),
        read: false,
        type: 'receipt',
        linkTab: 'collections'
      };
      setNotifications(prev => [newNotif, ...prev]);
      
      setViewingReceipt(null);
      setTransferMode('none');

    } else if (action === 'resell') {
      const priceVal = parseFloat(resellPrice) || 35;
      updatedCollections[ticketIdx] = {
        ...currentTicket,
        data: {
          ...currentTicket.data,
          isListedForResale: true,
          resellPrice: priceVal,
          resellPaymentInfo: resellPaymentInfo || 'CashApp $MyNexusHandle',
          resellMethod: resellMethod,
          resaleAttendeeIdx: transferringAttendeeIndex
        }
      };

      setMyCollections(updatedCollections);
      try {
        localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updatedCollections));
      } catch (e) {
        console.warn(e);
      }
      
      const attName = currentTicket.data.attendees?.[transferringAttendeeIndex]?.name || `Attendee ${transferringAttendeeIndex + 1}`;
      triggerNotification?.(`🚀 ${attName}'s ticket listed for $${priceVal.toFixed(2)}!`);
      setTransferMode('none');
      setViewingReceipt(updatedCollections[ticketIdx]);

    } else if (action === 'cancel_resale') {
      updatedCollections[ticketIdx] = {
        ...currentTicket,
        data: {
          ...currentTicket.data,
          isListedForResale: false,
          resellPrice: undefined,
          resellPaymentInfo: undefined
        }
      };

      setMyCollections(updatedCollections);
      try {
        localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updatedCollections));
      } catch (e) {
        console.warn(e);
      }
      
      triggerNotification?.(`Listing cancelled.`);
      setTransferMode('none');
      setViewingReceipt(updatedCollections[ticketIdx]);

    } else if (action === 'simulate_resale_buy') {
      const priceVal = currentTicket.data.resellPrice || 35;
      const attendeeIdx = currentTicket.data.resaleAttendeeIdx !== undefined ? currentTicket.data.resaleAttendeeIdx : 0;
      let newAttendees = [...(currentTicket.data.attendees || [])];
      
      if (newAttendees.length === 0) {
        for (let i = 0; i < currentTicket.quantity; i++) {
          newAttendees.push({ name: `Attendee ${i + 1}`, tier: 'ga' });
        }
      }

      const attendeeName = newAttendees[attendeeIdx]?.name || "Attendee";
      newAttendees.splice(attendeeIdx, 1);

      setSimulatedResaleBalance(prev => prev + priceVal);

      if (currentTicket.quantity <= 1 || newAttendees.length === 0) {
        updatedCollections.splice(ticketIdx, 1);
      } else {
        updatedCollections[ticketIdx] = {
          ...currentTicket,
          quantity: currentTicket.quantity - 1,
          data: {
            ...currentTicket.data,
            isListedForResale: false,
            resellPrice: undefined,
            resellPaymentInfo: undefined,
            attendees: newAttendees
          }
        };
      }

      setMyCollections(updatedCollections);
      try {
        localStorage.setItem('nexus_my_collections_v1', JSON.stringify(updatedCollections));
      } catch (e) {
        console.warn(e);
      }

      triggerNotification?.(`💰 Ticket bought! $${priceVal.toFixed(2)} added to Resale Balance.`);
      
      const newNotif = {
        id: `notif_${Date.now()}_${Math.floor(Math.random() * 1000000)}`,
        title: `💰 TICKET RESOLD`,
        message: `Successfully sold ticket for ${attendeeName} for $${priceVal.toFixed(2)}! Funds cleared.`,
        timestamp: new Date().toISOString(),
        read: false,
        type: 'receipt',
        linkTab: 'collections'
      };
      setNotifications(prev => [newNotif, ...prev]);

      setViewingReceipt(null);
      setTransferMode('none');
    }
  };





  latestSocialBackRef.current = {
    activeStory,
    setActiveStory,
    selectedGalleryItem,
    setSelectedGalleryItem,
    selectedShopItem,
    setSelectedShopItem,
    selectedMerch,
    setSelectedMerch,
    selectedGigOnMap,
    setSelectedGigOnMap,
    activeEventData,
    setActiveEventData,
    activePitWallShow,
    setActivePitWallShow,
    viewingReactionsPost,
    setViewingReactionsPost,
    viewingFollowersOrFollowing,
    setViewingFollowersOrFollowing,
    selectedSecondaryUserProfile,
    setSelectedSecondaryUserProfile,
    selectedUserProfile,
    handleBackProfile,
    isComposerModalOpen,
    setIsComposerModalOpen,
    isCommunityShowModalOpen,
    setIsCommunityShowModalOpen,
    setEditingCommunityShow,
    showPromoterArchivesModal,
    setShowPromoterArchivesModal,
    isPostListingOpen,
    setIsPostListingOpen,
    isCartOpen,
    setIsCartOpen,
    showAdminPINModal,
    setShowAdminPINModal,
    rightDrawerOpen,
    setRightDrawerOpen,
    leftDrawerOpen,
    setLeftDrawerOpen,
    bottomSheetOpen,
    setBottomSheetOpen,
    activeTab,
    setActiveTab,
    isEmbedded,
    onBack,
  };

  useEffect(() => {
    const unregisterOverlays = registerBackHandler('social-feed-overlays', {
      priority: 20,
      canGoBack: () => {
        const s = latestSocialBackRef.current;
        if (!s) return false;
        return Boolean(
          s.activeStory ||
            s.selectedGalleryItem ||
            s.selectedShopItem ||
            s.selectedMerch ||
            s.selectedGigOnMap ||
            s.activeEventData ||
            s.activePitWallShow ||
            s.viewingReactionsPost ||
            s.viewingFollowersOrFollowing ||
            s.selectedSecondaryUserProfile ||
            s.selectedUserProfile ||
            s.isComposerModalOpen ||
            s.isCommunityShowModalOpen ||
            s.showPromoterArchivesModal ||
            s.isPostListingOpen ||
            s.isCartOpen ||
            s.showAdminPINModal ||
            s.rightDrawerOpen ||
            s.leftDrawerOpen ||
            s.bottomSheetOpen
        );
      },
      goBack: () => {
        const s = latestSocialBackRef.current;
        if (!s) return;

        if (s.activeStory) { s.setActiveStory(null); return; }
        if (s.selectedGalleryItem) { s.setSelectedGalleryItem(null); return; }
        if (s.selectedShopItem) { s.setSelectedShopItem(null); return; }
        if (s.selectedMerch) { s.setSelectedMerch(null); return; }
        if (s.selectedGigOnMap) { s.setSelectedGigOnMap(null); return; }
        if (s.activeEventData) { s.setActiveEventData(null); return; }
        if (s.activePitWallShow) { s.setActivePitWallShow(null); return; }
        if (s.viewingReactionsPost) { s.setViewingReactionsPost(null); return; }
        if (s.viewingFollowersOrFollowing) { s.setViewingFollowersOrFollowing(null); return; }
        if (s.selectedSecondaryUserProfile) { s.setSelectedSecondaryUserProfile(null); return; }
        if (s.selectedUserProfile) { s.handleBackProfile(); return; }
        if (s.isComposerModalOpen) { s.setIsComposerModalOpen(false); return; }
        if (s.isCommunityShowModalOpen) { s.setIsCommunityShowModalOpen(false); s.setEditingCommunityShow(null); return; }
        if (s.showPromoterArchivesModal) { s.setShowPromoterArchivesModal(false); return; }
        if (s.isPostListingOpen) { s.setIsPostListingOpen(false); return; }
        if (s.isCartOpen) { s.setIsCartOpen(false); return; }
        if (s.showAdminPINModal) { s.setShowAdminPINModal(false); return; }
        if (s.rightDrawerOpen) { s.setRightDrawerOpen(false); return; }
        if (s.leftDrawerOpen) { s.setLeftDrawerOpen(false); return; }
        if (s.bottomSheetOpen) { s.setBottomSheetOpen(false); }
      },
    });

    const unregisterTabs = registerBackHandler('social-feed-tabs', {
      priority: 10,
      canGoBack: () => {
        const s = latestSocialBackRef.current;
        if (!s) return false;
        return Boolean(
          s.activeTab !== 'feed' ||
            socialTabHistoryRef.current.length > 0 ||
            (s.isEmbedded && typeof s.onBack === 'function')
        );
      },
      goBack: () => {
        const s = latestSocialBackRef.current;
        if (!s) return;

        const prevTab = socialTabHistoryRef.current.pop();
        if (prevTab && prevTab !== s.activeTab) {
          isRestoringSocialTabRef.current = true;
          s.setActiveTab(prevTab);
          return;
        }
        if (s.activeTab !== 'feed') {
          isRestoringSocialTabRef.current = true;
          s.setActiveTab('feed');
          return;
        }
        if (s.isEmbedded && typeof s.onBack === 'function') {
          s.onBack();
        }
      },
    });

    return () => {
      unregisterOverlays();
      unregisterTabs();
    };
  }, []);

  const gridStyle = {
    backgroundImage: `linear-gradient(to right, ${currentTheme.gridColor || 'rgba(239,68,68,0.025)'} 1px, transparent 1px), linear-gradient(to bottom, ${currentTheme.gridColor || 'rgba(239,68,68,0.025)'} 1px, transparent 1px)`,
    backgroundSize: '24px 24px'
  };

  return (
    <SocialRoleProvider value={portalRoleState}>
      <SocialThemeShell
        containerRef={containerRef}
        dataTheme={dataTheme}
        gridStyle={gridStyle}
        activeTab={activeTab}
      >

      <div className={`transition-all duration-300 opacity-100 ${activeTab === 'messages' ? 'shrink-0' : ''}`}>
      {/* Standalone Navigation Header */}
      <FeedTopHeader
        isEmbedded={isEmbedded}
        onBack={onBack}
        adminClickCount={adminClickCount}
        setAdminClickCount={setAdminClickCount}
        setShowAdminPINModal={setShowAdminPINModal}
        onOpenAdminConsole={() => setIsAdminMode(true)}
        adminPINRef={adminPINRef}
        setIsCartOpen={setIsCartOpen}
        cartItems={cartItems}
        savedForLaterCount={savedForLaterItems.reduce((acc, item) => acc + Math.max(1, Number(item?.quantity) || 1), 0)}
        profileFullLegalName={profileFullLegalName}
        profileAvatarUrl={profileAvatarUrl}
        profileCoverUrl={profileCoverUrl}
        roleMenuOpen={roleMenuOpen}
        setRoleMenuOpen={setRoleMenuOpen}
        portalRole={portalRole}
        setPortalRole={setPortalRole}
        switchRole={switchRole}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        activeBand={resolvedActiveBand || activeBand}
        bands={effectiveBands}
        activeBandId={activeBandId}
        setActiveBandId={setActiveBandId}
        getRoleBorderAndGlowClass={getRoleBorderAndGlowClass}
        unreadNotifsCount={unreadNotifsCount}
        setRightDrawerOpen={setRightDrawerOpen}
        setLeftDrawerOpen={setLeftDrawerOpen}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        globalSearchQuery={globalSearchQuery}
        setGlobalSearchQuery={setGlobalSearchQuery}
        searchResults={searchResults}
        allProfiles={allProfiles}
        discoverProfiles={discoverProfiles}
        handleGlobalSearchFollowToggle={handleGlobalSearchFollowToggle}
        getSupabase={getSupabase}
        triggerNotification={triggerNotification}
        onLogout={onLogout}
        onNavigateToTab={onNavigateToTab}
        setDashboardV2ActiveNav={setDashboardV2ActiveNav}
        dashboardV2ActiveNav={dashboardV2ActiveNav}
        activeFeedCategoryFilter={activeFeedCategoryFilter}
        setActiveFeedCategoryFilter={setActiveFeedCategoryFilter}
      />

        {/* Profile Hub Card (Profile Command Bar) */}
        <ProfileCommandBar
          activeTab={activeTab}
          setLeftDrawerOpen={setLeftDrawerOpen}
          setDrawerCurrentView={setDrawerCurrentView}
          triggerNotification={triggerNotification}
          currentTheme={currentTheme}
          profileCoverUrl={profileCoverUrl}
          isEmbedded={isEmbedded}
          profileAvatarUrl={profileAvatarUrl}
          profileHandle={profileHandle}
          profileFullLegalName={profileFullLegalName}
          portalRole={portalRole}
          profileBlurb={profileBlurb}
          profileSceneRoles={profileSceneRoles}
          profileLocation={profileLocation}
          getRoleBorderAndGlowClass={getRoleBorderAndGlowClass}
          activeBand={resolvedActiveBand || activeBand}
          userProfile={userProfile}
        />

        {/* Post Composer Trigger Bar (Placed cleanly beneath Profile Command Bar & above Upcoming Shows) */}
        {ENABLE_COMPACT_COMPOSER_STRIP_AB_TEST && activeTab === 'feed' && (() => {
          const triggerPersona = resolveActivePersona({
            postIdentity,
            portalRole,
            userProfile,
            activeBand: resolvedActiveBand || activeBand,
            bands,
            profileFullLegalName,
            profileHandle,
            profileAvatarUrl,
          });
          const triggerPostingLabel =
            triggerPersona.type === 'industry_pro' || triggerPersona.type === 'fan'
              ? (String(profileHandle || userProfile?.console_handle || '').replace(/^@/, '').trim() || triggerPersona.name)
              : triggerPersona.name;

          return (
            <PostComposerTrigger
              avatarUrl={triggerPersona.avatarUrl}
              personaName={triggerPersona.name}
              postingLabel={triggerPostingLabel}
              portalRole={portalRole}
              activeWorkspace={userProfile?.active_workspace}
              onOpenComposer={() => setIsComposerModalOpen(true)}
            />
          );
        })()}

        {/* Sub-view control panels & Live Tonight Header inside unified sticky header */}
        {activeTab !== 'forum' && activeTab !== 'messages' && activeTab !== 'reels' && (activeTab as string) !== 'clips' && activeTab !== 'shop' && activeTab !== 'gallery' && (activeTab as string) !== 'photopit' && (
          <UpcomingShowsCarousel
            isLiveTonightOpen={isLiveTonightOpen}
            setIsLiveTonightOpen={setIsLiveTonightOpen}
            liveEvents={liveEvents}
            onSelectLiveTonight={(gig) => {
              setActiveEventData(gig);
              setIsEventModeActive(true);
            }}
            onCheckoutTicket={(gig) => openCheckout('ticket', gig)}
            filterHideTicketPresales={filterHideTicketPresales}
            setFilterHideTicketPresales={setFilterHideTicketPresales}
            filterShowFollowedOnly={filterShowFollowedOnly}
            setFilterShowFollowedOnly={setFilterShowFollowedOnly}
            filterShowMerchDropsOnlyFromFollowed={filterShowMerchDropsOnlyFromFollowed}
            setFilterShowMerchDropsOnlyFromFollowed={setFilterShowMerchDropsOnlyFromFollowed}
            onOpenMapModal={() => setShowMapModal(true)}
            onOpenArchivesModal={() => setShowPromoterArchivesModal(true)}
            onOpenShowCreator={() => { setEditingCommunityShow(null); setIsCommunityShowModalOpen(true); }}
            onEditShow={(gig) => { setEditingCommunityShow(gig); setIsCommunityShowModalOpen(true); }}
            onDeleteGig={handleDeleteUpcomingShowPermanently}
            portalRole={portalRole}
            userProfile={userProfile}
            discoverProfiles={discoverProfiles}
            allProfiles={allProfiles}
            onToggleFollow={(p) => {
              if (p) {
                handleGlobalSearchFollowToggle(p.id, p.name);
              }
            }}
            onSelectProfile={(p) => {
              if (p) {
                const prof = getProfileForUser(p);
                if (prof) {
                  handleSelectUserProfile(prof);
                }
              }
            }}
            triggerNotification={triggerNotification}
            showsLoadError={showsLoadError}
            onRetryShows={() => {
              setShowsLoadError(null);
              invalidateSupabaseQueryCache('shows:');
              fetchEventsAndSetlists();
            }}
          />
        )}
      </div>

      {isLoading ? (
        <FeedLoadingSkeleton />
      ) : (
<FeedViewRouter
  isComposerModalOpen={isComposerModalOpen}
  setIsComposerModalOpen={setIsComposerModalOpen}
  setLeftDrawerOpen={setLeftDrawerOpen}
  setDrawerCurrentView={setDrawerCurrentView}
  profileCoverUrl={profileCoverUrl}
  profileBlurb={profileBlurb}
  activeTab={activeTab}
  setActiveTab={setActiveTab}
  setSelectedChatId={setSelectedChatId}
  userProfile={userProfile}
  postIdentity={postIdentity}
  setPostIdentity={setPostIdentity}
  newPostText={newPostText}
  setNewPostText={setNewPostText}
  mediaUrl={mediaUrl}
  setMediaUrl={setMediaUrl}
  selectedMediaFiles={selectedMediaFiles}
  setSelectedMediaFiles={setSelectedMediaFiles}
  handleMediaUpload={handleMediaUpload}
  newPostTag={newPostTag}
  setNewPostTag={setNewPostTag}
  handleCreatePost={handleCreatePost}
  youtubeUrl={youtubeUrl}
  setYoutubeUrl={setYoutubeUrl}
  taggedVenue={taggedVenue}
  setTaggedVenue={setTaggedVenue}
  setShowPollModal={setShowPollModal}
  pollQuestion={pollQuestion}
  setPollQuestion={setPollQuestion}
  pollVariant={pollVariant}
  setPollVariant={setPollVariant}
  pollOptions={pollOptions}
  setPollOptions={setPollOptions}
  pollIsTimed={pollIsTimed}
  setPollIsTimed={setPollIsTimed}
  pollTimerDays={pollTimerDays}
  setPollTimerDays={setPollTimerDays}
  pollTimerHours={pollTimerHours}
  setPollTimerHours={setPollTimerHours}
  setShowMerchDropModal={setShowMerchDropModal}
  merchDropName={merchDropName}
  setMerchDropName={setMerchDropName}
  merchDropPrice={merchDropPrice}
  setMerchDropPrice={setMerchDropPrice}
  setShowSongModal={setShowSongModal}
  attachedSong={attachedSong}
  setAttachedSong={setAttachedSong}
  taggedBands={taggedBands}
  setTaggedBands={setTaggedBands}
  tapeTitle={tapeTitle}
  setTapeTitle={setTapeTitle}
  tapeBand={tapeBand}
  setTapeBand={setTapeBand}
  tapeDate={tapeDate}
  setTapeDate={setTapeDate}
  tapeDuration={tapeDuration}
  setTapeDuration={setTapeDuration}
  tapeAudioUrl={tapeAudioUrl}
  setTapeAudioUrl={setTapeAudioUrl}
  tapeAudioFileName={tapeAudioFileName}
  isUploadingTapeAudio={isUploadingTapeAudio}
  handleTapeAudioUpload={handleTapeAudioUpload}
  tapeFileInputRef={tapeFileInputRef}
  triggerNotification={triggerNotification}
  setShowEventModal={setShowEventModal}
  eventTitle={eventTitle}
  setEventTitle={setEventTitle}
  eventType={eventType}
  setEventType={setEventType}
  eventDate={eventDate}
  setEventDate={setEventDate}
  eventTime={eventTime}
  setEventTime={setEventTime}
  eventLocationName={eventLocationName}
  setEventLocationName={setEventLocationName}
  eventAddress={eventAddress}
  setEventAddress={setEventAddress}
  eventIsSecret={eventIsSecret}
  setEventIsSecret={setEventIsSecret}
  eventLineup={eventLineup}
  setEventLineup={setEventLineup}
  eventFlyerUrl={eventFlyerUrl}
  setEventFlyerUrl={setEventFlyerUrl}
  eventDescription={eventDescription}
  setEventDescription={setEventDescription}
  eventCost={eventCost}
  setEventCost={setEventCost}
  eventTicketUrl={eventTicketUrl}
  setEventTicketUrl={setEventTicketUrl}
  classifiedType={classifiedType}
  setClassifiedType={setClassifiedType}
  classifiedTitle={classifiedTitle}
  setClassifiedTitle={setClassifiedTitle}
  classifiedPrice={classifiedPrice}
  setClassifiedPrice={setClassifiedPrice}
  classifiedCondition={classifiedCondition}
  setClassifiedCondition={setClassifiedCondition}
  classifiedBrand={classifiedBrand}
  setClassifiedBrand={setClassifiedBrand}
  classifiedYear={classifiedYear}
  setClassifiedYear={setClassifiedYear}
  classifiedLocation={classifiedLocation}
  setClassifiedLocation={setClassifiedLocation}
  classifiedDescription={classifiedDescription}
  setClassifiedDescription={setClassifiedDescription}
  stories={stories}
  setShowUploadStoryModal={setShowUploadStoryModal}
  setActiveStory={setActiveStory}
  filterHideTicketPresales={filterHideTicketPresales}
  filterShowFollowedOnly={filterShowFollowedOnly}
  filterShowMerchDropsOnlyFromFollowed={filterShowMerchDropsOnlyFromFollowed}
  activeFeedCategoryFilter={activeFeedCategoryFilter}
  setActiveFeedCategoryFilter={setActiveFeedCategoryFilter}
  discoverProfiles={discoverProfiles}
  profileFullLegalName={profileFullLegalName}
  feed={feed}
  setFeed={setFeed}
  labelPosts={labelPosts}
  setLabelPosts={setLabelPosts}
  handleReaction={handleReaction}
  handleAddComment={handleAddComment}
  setEditingPostId={setEditingPostId}
  setEditingPostText={setEditingPostText}
  editingPostImages={editingPostImages}
  setEditingPostImages={setEditingPostImages}
  handleSaveEdit={handleSaveEdit}
  handleDeletePost={handleDeletePost}
  setCheckoutItem={setCheckoutItem}
  setSelectedUserProfile={setSelectedUserProfile}
  setActiveEventData={setActiveEventData}
  setIsEventModeActive={setIsEventModeActive}
  setBottomSheetOpen={setBottomSheetOpen}
  handleVotePoll={handleVotePoll}
  shopBrandFilter={shopBrandFilter}
  setShopBrandFilter={setShopBrandFilter}
  portalRole={portalRole}
  activeBand={resolvedActiveBand || activeBand}
  bands={effectiveBands}
  roleTheme={activeRoleTheme}
  profileHandle={profileHandle}
  shopSearchQuery={shopSearchQuery}
  setShopSearchQuery={setShopSearchQuery}
  shopCategory={shopCategory}
  setShopCategory={setShopCategory}
  shopItems={shopItems}
  setShopItems={setShopItems}
  selectedMerch={selectedMerch}
  setSelectedMerch={setSelectedMerch}
  selectedMerchSize={selectedMerchSize}
  setSelectedMerchSize={setSelectedMerchSize}
  selectedMerchQty={selectedMerchQty}
  setSelectedMerchQty={setSelectedMerchQty}
  isCheckoutModalOpen={isCheckoutModalOpen}
  setIsCheckoutModalOpen={setIsCheckoutModalOpen}
  checkoutSuccess={checkoutSuccess}
  setCheckoutSuccess={setCheckoutSuccess}
  getSupabase={getSupabase}
  profileAvatarUrl={profileAvatarUrl}
  allProfiles={allProfiles}
  syncPostToSupabase={syncPostToSupabase}
  uploadBase64ToStorage={uploadBase64ToStorage}
  compressImageInSocialFeed={compressImageInSocialFeed}
  triggerPictureViewer={triggerPictureViewer}
  clips={clips}
  setClips={setClips}
  deleteClip={deleteClip}
  getProfileForUser={getProfileForUser}
  getPostAuthorDisplayName={getPostAuthorDisplayName}
  handleFollowProfile={handleFollowProfile}
  openCheckout={openCheckout}
  addToCart={addToCart}
  cartItems={cartItems}
  setCartItems={setCartItems}
  isCartOpen={isCartOpen}
  setIsCartOpen={setIsCartOpen}
  chats={chats}
  setChats={setChats}
  setUserProfile={setUserProfile}
  liveEvents={liveEvents}
  inAppSongsList={inAppSongsList}
  prefPushNotifications={prefPushNotifications}
  setPrefPushNotifications={setPrefPushNotifications}
  setShowMapModal={setShowMapModal}
  handleReportSubmit={(reportData: any) => handleReportSubmit(reportData, setReports)}
  loadMoreFeedPosts={loadMoreFeedPosts}
  hasMoreFeed={hasMoreFeed}
  isLoadingMoreFeed={isLoadingMoreFeed}
  highlightedPostId={highlightedPostId}
/>

      )}

      {/* Side Drawers & Floating Handles */}
      <Suspense fallback={null}>
      <FeedSideDrawers
        leftDrawerOpen={leftDrawerOpen}
        setLeftDrawerOpen={setLeftDrawerOpen}
        drawerCurrentView={drawerCurrentView}
        setDrawerCurrentView={setDrawerCurrentView}
        followingActiveTab={followingActiveTab}
        setFollowingActiveTab={setFollowingActiveTab}
        followingSearchQuery={followingSearchQuery}
        setFollowingSearchQuery={setFollowingSearchQuery}
        discoverProfiles={discoverProfiles}
        setDiscoverProfiles={setDiscoverProfiles}
        handleFollowProfile={handleFollowProfile}
        filterShowFollowedOnly={filterShowFollowedOnly}
        setFilterShowFollowedOnly={setFilterShowFollowedOnly}
        pinEntered={pinEntered}
        setPinEntered={setPinEntered}
        pinError={pinError}
        setPinError={setPinError}
        collectionTab={collectionTab}
        setCollectionTab={setCollectionTab}
        saveProfileData={saveProfileData}
        setViewingReceipt={setViewingReceipt}
        isMiguelNameOrProfile={isMiguelNameOrProfile}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        activeBand={resolvedActiveBand || activeBand}
        portalRole={portalRole}
        isEmbedded={isEmbedded}
        profileAvatarUrl={profileAvatarUrl}
        setProfileAvatarUrl={setProfileAvatarUrl}
        profileCoverUrl={profileCoverUrl}
        setProfileCoverUrl={setProfileCoverUrl}
        profileFullLegalName={profileFullLegalName}
        setProfileFullLegalName={setProfileFullLegalName}
        profileHandle={profileHandle}
        setProfileHandle={setProfileHandle}
        profileBlurb={profileBlurb}
        setProfileBlurb={setProfileBlurb}
        profileLocation={profileLocation}
        setProfileLocation={setProfileLocation}
        profileZip={profileZip}
        setProfileZip={setProfileZip}
        profileMetalArchivesUrl={profileMetalArchivesUrl}
        setProfileMetalArchivesUrl={setProfileMetalArchivesUrl}
        profileTopSongArtist={profileTopSongArtist}
        setProfileTopSongArtist={setProfileTopSongArtist}
        profileTopSongTitle={profileTopSongTitle}
        setProfileTopSongTitle={setProfileTopSongTitle}
        profileTopSongUrl={profileTopSongUrl}
        setProfileTopSongUrl={setProfileTopSongUrl}
        profileGenres={profileGenres}
        setProfileGenres={setProfileGenres}
        profileMicroGenres={profileMicroGenres}
        setProfileMicroGenres={setProfileMicroGenres}
        profileStealthMode={profileStealthMode}
        setProfileStealthMode={setProfileStealthMode}
        profileFavoriteSong={profileFavoriteSong}
        setProfileFavoriteSong={setProfileFavoriteSong}
        profileBirthdayMonth={profileBirthdayMonth}
        setProfileBirthdayMonth={setProfileBirthdayMonth}
        profileBirthdayDay={profileBirthdayDay}
        setProfileBirthdayDay={setProfileBirthdayDay}
        profileShowBirthdayShoutout={profileShowBirthdayShoutout}
        setProfileShowBirthdayShoutout={setProfileShowBirthdayShoutout}
        profileEmail={profileEmail}
        setProfileEmail={setProfileEmail}
        profilePassword={profilePassword}
        setProfilePassword={setProfilePassword}
        profilePin={profilePin}
        setProfilePin={setProfilePin}
        isPinModalOpen={isPinModalOpen}
        setIsPinModalOpen={setIsPinModalOpen}
        showMapModal={showMapModal}
        setShowMapModal={setShowMapModal}
        showReportModal={showReportModal}
        setShowReportModal={setShowReportModal}
        showAdminPINModal={showAdminPINModal}
        setShowAdminPINModal={setShowAdminPINModal}
        onOpenAdminConsole={() => {
          setLeftDrawerOpen(false);
          setIsAdminMode(true);
        }}
        showLabelEpkModal={showLabelEpkModal}
        setShowLabelEpkModal={setShowLabelEpkModal}
        showViewEpksModal={showViewEpksModal}
        setShowViewEpksModal={setShowViewEpksModal}
        showSubmitEpkModal={showSubmitEpkModal}
        setShowSubmitEpkModal={setShowSubmitEpkModal}
        setActiveTab={setActiveTab}
        triggerNotification={triggerNotification}
        getSupabase={getSupabase}
        handleLogout={handleLogout}
        rightDrawerOpen={rightDrawerOpen}
        setRightDrawerOpen={setRightDrawerOpen}
        unreadNotifsCount={unreadNotifsCount}
        notifications={deduplicatedNotifications}
        setNotifications={setNotifications}
        notifFilter={notifFilter}
        setNotifFilter={setNotifFilter}
        markAllNotifsAsRead={markAllNotifsAsRead}
        clearAllNotifs={clearAllNotifs}
        deleteNotif={deleteNotif}
        setSelectedChatId={setSelectedChatId}
        activeTab={activeTab}
        selectedChatId={selectedChatId}
        traysHiddenOnMobile={traysHiddenOnMobile}
      />
            {/* Unified Modals Overlay */}
      <SocialModalsOverlay
        // Lightbox & Share
        previewImage={previewImage}
        setPreviewImage={setPreviewImage}
        sharingPost={sharingPost}
        setSharingPost={setSharingPost}
        handleShareToTimeline={handleShareToTimeline}
        handleShareExternal={handleShareExternal}

        // Reactions
        viewingReactionsPost={viewingReactionsPost}
        setViewingReactionsPost={setViewingReactionsPost}
        reactionsActiveTab={reactionsActiveTab}
        setReactionsActiveTab={setReactionsActiveTab}
        allProfiles={allProfiles}
        userProfile={userProfile}

        // Clips Overlays
        showClipsAnalyticsModal={showClipsAnalyticsModal}
        setShowClipsAnalyticsModal={setShowClipsAnalyticsModal}
        showMyClipsModal={showMyClipsModal}
        setShowMyClipsModal={setShowMyClipsModal}
        showUploadClipModal={showUploadClipModal}
        setShowUploadClipModal={setShowUploadClipModal}
        activeClipComments={activeClipComments}
        setActiveClipComments={setActiveClipComments}
        activeClipShare={activeClipShare}
        setActiveClipShare={setActiveClipShare}
        activeClipMetrics={activeClipMetrics}
        setActiveClipMetrics={setActiveClipMetrics}
        clips={clips}
        setClips={setClips}
        deleteClip={deleteClip}
        newClipTitle={newClipTitle}
        setNewClipTitle={setNewClipTitle}
        newClipCaption={newClipCaption}
        setNewClipCaption={setNewClipCaption}
        newClipVideoUrl={newClipVideoUrl}
        setNewClipVideoUrl={setNewClipVideoUrl}
        newClipSongTitle={newClipSongTitle}
        setNewClipSongTitle={setNewClipSongTitle}
        newClipBandName={newClipBandName}
        setNewClipBandName={setNewClipBandName}
        newClipTags={newClipTags}
        setNewClipTags={setNewClipTags}
        selectedClipFile={selectedClipFile}
        setSelectedClipFile={setSelectedClipFile}
        triggerNotification={triggerNotification}
        portalRole={portalRole}
        activeWorkspace={userProfile?.active_workspace}
        activeBand={resolvedActiveBand || activeBand}

        // Stories
        showUploadStoryModal={showUploadStoryModal}
        setShowUploadStoryModal={setShowUploadStoryModal}
        newStoryImage={newStoryImage}
        setNewStoryImage={setNewStoryImage}
        newStoryVideo={newStoryVideo}
        setNewStoryVideo={setNewStoryVideo}
        newStoryMusic={newStoryMusic}
        setNewStoryMusic={setNewStoryMusic}
        newStoryCaption={newStoryCaption}
        setNewStoryCaption={setNewStoryCaption}
        newStoryTextOverlay={newStoryTextOverlay}
        setNewStoryTextOverlay={setNewStoryTextOverlay}
        newStoryTextStyle={newStoryTextStyle}
        setNewStoryTextStyle={setNewStoryTextStyle}
        newStoryTextColorHex={newStoryTextColorHex}
        setNewStoryTextColorHex={setNewStoryTextColorHex}
        newStoryTextSize={newStoryTextSize}
        setNewStoryTextSize={setNewStoryTextSize}
        newStoryTextX={newStoryTextX}
        setNewStoryTextX={setNewStoryTextX}
        newStoryTextY={newStoryTextY}
        setNewStoryTextY={setNewStoryTextY}
        newStoryBorder={newStoryBorder}
        setNewStoryBorder={setNewStoryBorder}
        newStoryStickers={newStoryStickers}
        setNewStoryStickers={setNewStoryStickers}
        selectedStorySticker={selectedStorySticker}
        setSelectedStorySticker={setSelectedStorySticker}
        newStoryStickerScale={newStoryStickerScale}
        setNewStoryStickerScale={setNewStoryStickerScale}
        newStoryStickerX={newStoryStickerX}
        setNewStoryStickerX={setNewStoryStickerX}
        newStoryStickerY={newStoryStickerY}
        setNewStoryStickerY={setNewStoryStickerY}
        setStories={setStories}

        // Companion & Escrow
        isEventModeActive={isEventModeActive}
        setIsEventModeActive={setIsEventModeActive}
        activeEventData={activeEventData}
        eventModeTab={eventModeTab}
        setEventModeTab={setEventModeTab}
        isTicketScanned={isTicketScanned}
        setIsTicketScanned={setIsTicketScanned}
        scanTime={scanTime}
        setScanTime={setScanTime}
        liveSetlists={liveSetlists}
        venueMessages={venueMessages}
        setVenueMessages={setVenueMessages}
        venueMessageInput={venueMessageInput}
        setVenueMessageInput={setVenueMessageInput}
        getSupabase={getSupabase}
        onEditShow={(gig: any) => { setEditingCommunityShow(gig); setIsCommunityShowModalOpen(true); }}
        onDeleteGig={handleDeleteUpcomingShowPermanently}
        onDeleteShow={handleDeleteUpcomingShowPermanently}
        viewingReceipt={viewingReceipt}
        setViewingReceipt={setViewingReceipt}
        handleTicketAction={handleTicketAction}

        // Cart & Stripe Checkout
        isCartOpen={isCartOpen}
        setIsCartOpen={setIsCartOpen}
        cartItems={cartItems}
        setCartItems={setCartItems}
        savedForLaterItems={savedForLaterItems}
        onSaveForLater={saveCartItemForLater}
        onMoveSavedToCart={moveSavedItemToCart}
        onRemoveSavedItem={removeSavedItem}
        isFloatingCartDismissed={isFloatingCartDismissed}
        onRestoreFloatingCart={restoreFloatingCart}
        fulfillmentMap={fulfillmentMap}
        setFulfillmentMap={setFulfillmentMap}
        shopItems={shopItems}
        bands={effectiveBands}
        setShowStripeCartCheckout={setShowStripeCartCheckout}
        showStripeCartCheckout={showStripeCartCheckout}
        bottomSheetOpen={bottomSheetOpen}
        setBottomSheetOpen={setBottomSheetOpen}
        checkoutItem={checkoutItem}
        setCheckoutItem={setCheckoutItem}

        // Album & Songs
        selectedAlbum={selectedAlbum}
        setSelectedAlbum={setSelectedAlbum}
        openCheckout={openCheckout}
        showSongModal={showSongModal}
        setShowSongModal={setShowSongModal}
        inAppSongsList={inAppSongsList}
        setAttachedSong={setAttachedSong}
        showSongShareModal={showSongShareModal}
        setShowSongShareModal={setShowSongShareModal}
        songShareTitle={songShareTitle}
        setSongShareTitle={setSongShareTitle}
        songShareArtist={songShareArtist}
        setSongShareArtist={setSongShareArtist}
        songShareAlbum={songShareAlbum}
        setSongShareAlbum={setSongShareAlbum}
        songShareSpotifyUrl={songShareSpotifyUrl}
        setSongSpotifyUrl={setSongShareSpotifyUrl}
        songShareCoverUrl={songShareCoverUrl}
        setSongShareCoverUrl={setSongShareCoverUrl}
        setSongShareSpotifyUrl={setSongShareSpotifyUrl}

        // Map & Events Directory
        showMapModal={showMapModal}
        setShowMapModal={setShowMapModal}
        setSelectedGigOnMap={setSelectedGigOnMap}
        selectedGigOnMap={selectedGigOnMap}
        selectedCityFilter={selectedCityFilter}
        setSelectedCityFilter={setSelectedCityFilter}
        mapFilterGenre={mapFilterGenre}
        setMapFilterGenre={setMapFilterGenre}
        liveEvents={liveEvents}
        setLiveEvents={setLiveEvents}
        shows={propShows}
        setShows={propSetShows}
        onImportShowsFromTable={fetchEventsAndSetlists}
        onOpenShowCreator={() => { setEditingCommunityShow(null); setIsCommunityShowModalOpen(true); }}
        onSelectEvent={(gig) => {
          setActiveEventData(gig);
        }}
        onOpenEventPage={(gig) => {
          setActiveEventData(gig);
          setIsEventModeActive(true);
          setShowMapModal(false);
        }}

        // Poll
        showPollModal={showPollModal}
        setShowPollModal={setShowPollModal}
        pollQuestion={pollQuestion}
        setPollQuestion={setPollQuestion}
        pollOptions={pollOptions}
        setPollOptions={setPollOptions}
        pollVariant={pollVariant}
        setPollVariant={setPollVariant}
        pollIsTimed={pollIsTimed}
        setPollIsTimed={setPollIsTimed}
        pollTimerDays={pollTimerDays}
        setPollTimerDays={setPollTimerDays}
        pollTimerHours={pollTimerHours}
        setPollTimerHours={setPollTimerHours}
        handleCreatePoll={handleCreatePost}

        // Merch Drop
        showMerchDropModal={showMerchDropModal}
        setShowMerchDropModal={setShowMerchDropModal}
        merchDropName={merchDropName}
        setMerchDropName={setMerchDropName}
        merchDropPrice={merchDropPrice}
        setMerchDropPrice={setMerchDropPrice}
        merchDropThumbnail={merchDropThumbnail}
        setMerchDropThumbnail={setMerchDropThumbnail}
        merchDropImages={merchDropImages}
        setMerchDropImages={setMerchDropImages}
        merchDropCategory={merchDropCategory}
        setMerchDropCategory={setMerchDropCategory}
        merchDropDescription={merchDropDescription}
        setMerchDropDescription={setMerchDropDescription}
        merchDropVariants={merchDropVariants}
        setMerchDropVariants={setMerchDropVariants}
        merchDropStock={merchDropStock}
        setMerchDropStock={setMerchDropStock}
        merchDropIsUnlimited={merchDropIsUnlimited}
        setMerchDropIsUnlimited={setMerchDropIsUnlimited}
        merchDropAllowNegotiation={merchDropAllowNegotiation}
        setMerchDropAllowNegotiation={setMerchDropAllowNegotiation}
        merchDropIsTimed={merchDropIsTimed}
        setMerchDropIsTimed={setMerchDropIsTimed}
        merchDropTimerHours={merchDropTimerHours}
        setMerchDropTimerHours={setMerchDropTimerHours}
        merchDropTimerMinutes={merchDropTimerMinutes}
        setMerchDropTimerMinutes={setMerchDropTimerMinutes}
        merchDropBandId={merchDropBandId}
        setMerchDropBandId={setMerchDropBandId}
        merchDropBandName={merchDropBandName}
        setMerchDropBandName={setMerchDropBandName}
        merchDropInventoryId={merchDropInventoryId}
        setMerchDropInventoryId={setMerchDropInventoryId}
        handlePublishMerchDrop={() => {}}

        // DIY Event Modal
        showEventModal={showEventModal}
        setShowEventModal={setShowEventModal}
        eventTitle={eventTitle}
        setEventTitle={setEventTitle}
        eventType={eventType}
        setEventType={setEventType}
        eventDate={eventDate}
        setEventDate={setEventDate}
        eventTime={eventTime}
        setEventTime={setEventTime}
        eventLocationName={eventLocationName}
        setEventLocationName={setEventLocationName}
        eventAddress={eventAddress}
        setEventAddress={setEventAddress}
        eventIsSecret={eventIsSecret}
        setEventIsSecret={setEventIsSecret}
        eventLineup={eventLineup}
        setEventLineup={setEventLineup}
        eventFlyerUrl={eventFlyerUrl}
        setEventFlyerUrl={setEventFlyerUrl}
        eventDescription={eventDescription}
        setEventDescription={setEventDescription}
        eventCost={eventCost}
        setEventCost={setEventCost}
        eventTicketUrl={eventTicketUrl}
        setEventTicketUrl={setEventTicketUrl}

        // Report Profile
        showReportModal={showReportModal}
        setShowReportModal={setShowReportModal}
        selectedUserProfile={selectedUserProfile}
        reportReason={reportReason}
        setReportReason={setReportReason}
        reports={reports}
        setReports={setReports}

        // EPK
        showSubmitEpkModal={showSubmitEpkModal}
        setShowSubmitEpkModal={setShowSubmitEpkModal}
        setEpkSubmissionSuccess={setEpkSubmissionSuccess}
        epkSubmissionSuccess={epkSubmissionSuccess}
        epkFormBandName={epkFormBandName}
        setEpkFormBandName={setEpkFormBandName}
        epkFormBio={epkFormBio}
        setEpkFormBio={setEpkFormBio}
        epkFormHistory={epkFormHistory}
        setEpkFormHistory={setEpkFormHistory}
        epkFormMembers={epkFormMembers}
        setEpkFormMembers={setEpkFormMembers}
        epkFormProfileLink={epkFormProfileLink}
        setEpkFormProfileLink={setEpkFormProfileLink}
        epkFormTracks={epkFormTracks}
        setEpkFormTracks={setEpkFormTracks}
        isEpkDragOver={isEpkDragOver}
        setIsEpkDragOver={setIsEpkDragOver}
        showViewEpksModal={showViewEpksModal}
        setShowViewEpksModal={setShowViewEpksModal}
        epkFilterTab={epkFilterTab}
        setEpkFilterTab={setEpkFilterTab}
        epkSubmissions={epkSubmissions}
        setEpkSubmissions={setEpkSubmissions}
        expandedEpkId={expandedEpkId}
        setExpandedEpkId={setExpandedEpkId}

        // Admin
        showAdminPINModal={showAdminPINModal}
        setShowAdminPINModal={setShowAdminPINModal}
        adminPIN={adminPIN}
        setAdminPIN={setAdminPIN}
        setIsAdminMode={setIsAdminMode}
        isAdminMode={isAdminMode}
        blacklistRecords={blacklistRecords}
        setBlacklistRecords={setBlacklistRecords}
        newBlacklistType={newBlacklistType}
        setNewBlacklistType={setNewBlacklistType}
        newBlacklistValue={newBlacklistValue}
        setNewBlacklistValue={setNewBlacklistValue}
        isBlacklistLoading={isBlacklistLoading}
        setIsBlacklistLoading={setIsBlacklistLoading}

        // Public Profile
        liveProfileStats={liveProfileStats}
        setSelectedUserProfile={handleSelectUserProfile}
        onBackProfile={handleBackProfile}
        profileHistory={profileHistory}
        setSelectedSecondaryUserProfile={setSelectedSecondaryUserProfile}
        targetProfile={targetProfile}
        setUserProfile={setUserProfile}
        profileActiveTab={profileActiveTab}
        setProfileActiveTab={setProfileActiveTab}
        triggerPictureViewer={triggerPictureViewer}
        handleFollowProfile={handleFollowProfile}
        handleToggleMutualFollow={handleToggleMutualFollow}
        setViewingFollowersOrFollowing={setViewingFollowersOrFollowing}
        openFloatingChat={openFloatingChat}
        bandJoinRequests={bandJoinRequests}
        setBandJoinRequests={setBandJoinRequests}
        setLeftDrawerOpen={setLeftDrawerOpen}
        setDrawerCurrentView={setDrawerCurrentView}
        setShopBrandFilter={setShopBrandFilter}
        setActiveTab={setActiveTab}
        profileBlurb={profileBlurb}
        setProfileBlurb={setProfileBlurb}
        saveProfileData={saveProfileData}
        labelRosterTicker={labelRosterTicker}
        profilePrimaryGenres={profilePrimaryGenres}
        profileMicroGenres={profileMicroGenres}
        profileGenres={profileGenres}
        profileTopSongArtist={profileTopSongArtist}
        setProfileTopSongArtist={setProfileTopSongArtist}
        profileTopSongTitle={profileTopSongTitle}
        setProfileTopSongTitle={setProfileTopSongTitle}
        setProfileFavoriteSong={setProfileFavoriteSong}
        setProfileTopSongUrl={setProfileTopSongUrl}
        rosterExpanded={rosterExpanded}
        setRosterExpanded={setRosterExpanded}
        collectionTab={collectionTab}
        setCollectionTab={setCollectionTab}
        myCollections={myCollections}
        setMyCollections={setMyCollections}
        collPlayerActiveId={collPlayerActiveId}
        setCollPlayerActiveId={setCollPlayerActiveId}
        collPlayerActiveTrackId={collPlayerActiveTrackId}
        setCollPlayerActiveTrackId={setCollPlayerActiveTrackId}
        collPlayerIsPlaying={collPlayerIsPlaying}
        setCollPlayerIsPlaying={setCollPlayerIsPlaying}
        setSelectedGalleryItem={setSelectedGalleryItem}
        selectedLabelBand={selectedLabelBand}
        setSelectedLabelBand={setSelectedLabelBand}
        profileActivePlaybackTrackId={profileActivePlaybackTrackId}
        setProfileActivePlaybackTrackId={setProfileActivePlaybackTrackId}
        profileIsPlaying={profileIsPlaying}
        setProfileIsPlaying={setProfileIsPlaying}
        profilePlaybackProgress={profilePlaybackProgress}
        setProfilePlaybackProgress={setProfilePlaybackProgress}
        getProfileForUser={getProfileForUser}
        normalizeLoadedProfile={normalizeLoadedProfile}
        supabase={supabase}
        setLiveProfileStats={setLiveProfileStats}

        // Followers
        viewingFollowersOrFollowing={viewingFollowersOrFollowing}
        liveFollowsLoading={liveFollowsLoading}
        liveFollowsList={liveFollowsList}

        // DM Drawer & Settings
        showConversationSettings={showConversationSettings}
        setShowConversationSettings={setShowConversationSettings}
        selectedChatId={selectedChatId}
        setSelectedChatId={setSelectedChatId}
        chats={chats}
        setChats={setChats}
        handleSendMessage={handleSendMessage}
        showInboxSettings={showInboxSettings}
        setShowInboxSettings={setShowInboxSettings}
        globalReadReceipts={globalReadReceipts}
        setGlobalReadReceipts={setGlobalReadReceipts}
        globalActiveStatus={globalActiveStatus}
        setGlobalActiveStatus={setGlobalActiveStatus}
        whoCanReachMe={whoCanReachMe}
        setWhoCanReachMe={setWhoCanReachMe}

        // Fan Pit & Cropper
        activePitWallShow={activePitWallShow}
        setActivePitWallShow={setActivePitWallShow}
        cropperOpen={cropperOpen}
        setCropperOpen={setCropperOpen}
        cropperImageSrc={cropperImageSrc}
        cropperType={cropperType}
        setProfileAvatarUrl={setProfileAvatarUrl}
        setProfileCoverUrl={setProfileCoverUrl}
        isEmbedded={isEmbedded}
        profileHandle={profileHandle}
        profileSceneRoles={profileSceneRoles}
        profileFullLegalName={profileFullLegalName}
        setFeed={setFeed}
        syncPostToSupabase={syncPostToSupabase}
      />
      </Suspense>
      {/* Floating Particle Reaction Overlay */}
      <FloatingReactionOverlay particles={particles} />

      {isCommunityShowModalOpen && (
        <Suspense fallback={null}>
          <CreateCommunityShowModal
            isOpen={isCommunityShowModalOpen}
            onClose={() => { setIsCommunityShowModalOpen(false); setEditingCommunityShow(null); }}
            onSubmit={handleCommunityShowSubmit}
            editingShow={editingCommunityShow}
            triggerNotification={triggerNotification}
            portalRole={portalRole}
            userProfile={userProfile}
          />
        </Suspense>
      )}

      {/* Facebook-style Story Viewer Modal */}
      {activeStory && (
        <Suspense fallback={null}>
          <StoryViewerModal
            activeStory={activeStory}
            stories={stories}
            progress={storyProgress}
            isPaused={isStoryPaused}
            setIsPaused={setIsStoryPaused}
            onClose={() => setActiveStory(null)}
            onNext={handleNextStory}
            onPrev={handlePrevStory}
            triggerNotification={triggerNotification}
            userProfile={userProfile}
            portalRole={portalRole}
            activeWorkspace={userProfile?.active_workspace}
            allProfiles={allProfiles}
            discoverProfiles={discoverProfiles}
          />
        </Suspense>
      )}
      {/* Historic Show Archives Modal */}
      {showPromoterArchivesModal && (
        <Suspense fallback={null}>
          <PromoterArchivesModal
            isOpen={showPromoterArchivesModal}
            onClose={() => setShowPromoterArchivesModal(false)}
            promoterProfile={userProfile}
            userProfile={userProfile}
            shows={liveEvents}
            triggerNotification={triggerNotification}
          />
        </Suspense>
      )}
      {/* Draggable, Dismissible Floating Shopping Cart Bubble (z-[10010] above Scene Radio Player) */}
      <FloatingCartBubble
        itemCount={cartItems.reduce((acc, item) => acc + Math.max(1, Number(item?.quantity) || 1), 0)}
        savedCount={savedForLaterItems.reduce((acc, item) => acc + Math.max(1, Number(item?.quantity) || 1), 0)}
        isCartOpen={isCartOpen}
        isDismissed={isFloatingCartDismissed}
        userId={userProfile?.id || null}
        onOpenCart={() => setIsCartOpen(true)}
        onDismiss={dismissFloatingCart}
      />
      </SocialThemeShell>
    </SocialRoleProvider>
  );
}
