import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useModalStore } from '../../../store/useModalStore';
import {
  ArrowRight,
  User,
  Settings,
  Search,
  Filter,
  X,
  Lock,
  ChevronDown,
  Home,
  ShoppingBag,
  ShoppingCart,
  Users,
  Camera,
  Video,
  MessageSquare,
  Plus,
  Sparkles,
  Check,
  Radio,
} from 'lucide-react';
import {
  SCENE_RADIO_RESTORE_EVENT,
  SCENE_RADIO_VISIBILITY_EVENT,
} from '../player/sceneRadioHelpers';
import { BAND_PORTAL_BILLING } from '../../../config/billingMatrix';
import { isClientAdmin } from '../../../utils/apiConfig';
import { hasRegisteredWorkspace, normalizeRegisteredWorkspaces } from '../../../types';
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
  resolvePromoterLogo
} from '../../../utils/bandProfileUtils';
import { BandWorkspaceNavBanner } from './BandWorkspaceNavBanner';
import { PromoterWorkspaceNavBanner } from './PromoterWorkspaceNavBanner';
import { CreativeWorkspaceNavBanner } from './CreativeWorkspaceNavBanner';
import { LabelWorkspaceNavBanner } from './LabelWorkspaceNavBanner';
import { isMiguelNameOrProfile } from '../utils/profileUtils';
import { handleImageErrorWithCache, getCachedProfileImage } from '../../../services/profileImageCacheService';
import {
  NetworkEntity,
  ENTITY_CATEGORY_META,
  getLocalNetworkEntities,
  getUserManagedEntities,
  openTaggedBandOrEntityProfile,
  syncNetworkEntitiesFromSupabase,
} from '../../../services/networkEntitiesService';
import {
  FOLLOW_EVENT_NAME,
  getTargetFollowKeys,
  isProfileFollowedGlobally,
  saveFollowStateGlobally,
} from '../../../utils/followSyncService';
import { CreateEntityModal } from '../modals/CreateEntityModal';
import { FestivalLineupEditorModal } from '../modals/FestivalLineupEditorModal';
import { getSupabase } from '../../../lib/supabaseClient';
import {
  BAND_CARD_COLUMNS,
  VENUE_BASE_COLUMNS,
  VENUE_CARD_COLUMNS,
  cachedSupabaseQuery,
} from '../../../lib/supabaseQueryCache';
import {
  normalizeLabelEntityKey,
  formatCaseSensitiveEntityName,
} from './SwipableWorkspaceEntityCard';
import { UnifiedPortalSwitcher } from '../../navigation/UnifiedPortalSwitcher';

const CURATED_SCENE_DISCOVERY: any[] = [];
const DISCOVER_PAGE_SIZE = 20;

const HeaderAvatarImage: React.FC<{
  src?: string | null;
  alt?: string;
  initials: string;
  className?: string;
  initialsClassName?: string;
}> = ({ src, alt = '', initials, className = 'w-full h-full object-cover', initialsClassName = 'font-bold text-xs text-zinc-300' }) => {
  const [hasError, setHasError] = React.useState(false);

  React.useEffect(() => {
    setHasError(false);
  }, [src]);

  if (src && !hasError) {
    return (
      <img
        referrerPolicy="no-referrer"
        src={src}
        alt={alt}
        className={className}
        onError={(e) => {
          const imgEl = e.currentTarget;
          handleImageErrorWithCache(e, src, undefined)
            .then(() => {
              if (!imgEl || imgEl.style.display === 'none') {
                setHasError(true);
              }
            })
            .catch(() => setHasError(true));
        }}
      />
    );
  }
  return <span className={initialsClassName}>{initials}</span>;
};

export interface FeedTopHeaderProps {
  isEmbedded?: boolean;
  onBack?: () => void;
  adminClickCount: number;
  setAdminClickCount: React.Dispatch<React.SetStateAction<number>>;
  setShowAdminPINModal: (val: boolean) => void;
  onOpenAdminConsole?: () => void;
  adminPINRef: React.MutableRefObject<any>;
  setIsCartOpen: (val: boolean) => void;
  cartItems: any[];
  savedForLaterCount?: number;
  profileFullLegalName: string;
  profileAvatarUrl?: string | null;
  profileCoverUrl?: string | null;
  roleMenuOpen: boolean;
  setRoleMenuOpen: (val: boolean) => void;
  portalRole: string;
  setPortalRole?: (val: string) => void;
  switchRole?: (val: string) => void;
  userProfile?: any;
  setUserProfile?: (val: any) => void;
  activeBand?: any;
  bands?: any[];
  activeBandId?: string;
  setActiveBandId?: (id: string) => void;
  getRoleBorderAndGlowClass: (role: string) => string;
  unreadNotifsCount: number;
  setRightDrawerOpen: (val: boolean) => void;
  setLeftDrawerOpen: (val: boolean) => void;
  activeTab: string;
  setActiveTab: (val: any) => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (val: string) => void;
  searchResults?: any[];
  allProfiles: any[];
  discoverProfiles: any[];
  handleGlobalSearchFollowToggle: (id: string, name?: string) => void;
  getSupabase: () => any;
  triggerNotification?: (msg: string) => void;
  onLogout?: () => void;
  onNavigateToTab?: (tab: string, subNav?: string) => void;
  setDashboardV2ActiveNav?: (nav: any) => void;
  dashboardV2ActiveNav?: string;
  activeFeedCategoryFilter?: string;
  setActiveFeedCategoryFilter?: (category: string) => void;
}

export const FeedTopHeader: React.FC<FeedTopHeaderProps> = ({
  isEmbedded,
  onBack,
  adminClickCount,
  setAdminClickCount,
  setShowAdminPINModal,
  onOpenAdminConsole,
  adminPINRef,
  setIsCartOpen,
  cartItems,
  savedForLaterCount = 0,
  profileFullLegalName,
  profileAvatarUrl,
  profileCoverUrl,
  roleMenuOpen,
  setRoleMenuOpen,
  portalRole,
  setPortalRole,
  switchRole,
  userProfile,
  setUserProfile,
  activeBand,
  bands = [],
  activeBandId,
  setActiveBandId,
  getRoleBorderAndGlowClass,
  unreadNotifsCount,
  setRightDrawerOpen,
  setLeftDrawerOpen,
  activeTab,
  setActiveTab,
  globalSearchQuery,
  setGlobalSearchQuery,
  searchResults = [],
  allProfiles,
  discoverProfiles,
  handleGlobalSearchFollowToggle,
  getSupabase,
  triggerNotification,
  onLogout,
  onNavigateToTab,
  setDashboardV2ActiveNav,
  dashboardV2ActiveNav,
  activeFeedCategoryFilter = 'all',
  setActiveFeedCategoryFilter
}) => {
  const handleLogout = async () => {
    setRoleMenuOpen(false);
    if (onLogout) {
      onLogout();
      return;
    }
    try {
      const supabase = getSupabase?.();
      if (supabase?.auth) {
        await supabase.auth.signOut();
      }
    } catch (err) {
      console.error(err);
    }
    window.location.reload();
  };

  React.useEffect(() => {
    if (userProfile?.id && getSupabase) {
      try {
        const supabase = getSupabase();
        if (supabase) {
          supabase.from('profiles').select('console_handle, registered_workspaces').eq('id', userProfile.id).maybeSingle().then(({ data }: any) => {
            if (data?.console_handle || data?.registered_workspaces) {
              const freshHandle = data.console_handle || userProfile.console_handle;
              const freshWorkspaces = data.registered_workspaces || userProfile.registered_workspaces;
              if (freshHandle !== userProfile.console_handle || JSON.stringify(freshWorkspaces) !== JSON.stringify(userProfile.registered_workspaces)) {
                const updated = { ...userProfile, console_handle: freshHandle, registered_workspaces: freshWorkspaces };
                if (setUserProfile) setUserProfile(updated);
                localStorage.setItem('nexus_core_user_profile', JSON.stringify(updated));
              }
            }
          });
        }
      } catch (e) {
        console.error('Failed to fetch profile sync:', e);
      }
    }
  }, [userProfile?.id]);

  const [managedEntities, setManagedEntities] = React.useState<NetworkEntity[]>([]);
  const [allNetworkEntities, setAllNetworkEntities] = React.useState<NetworkEntity[]>([]);
  const [showCreateEntityModal, setShowCreateEntityModal] = React.useState(false);
  const [lineupEditorEntity, setLineupEditorEntity] = React.useState<NetworkEntity | null>(null);

  // Search focus & Discover the Scene state
  const searchContainerRef = React.useRef<HTMLDivElement>(null);
  const [isSearchFocused, setIsSearchFocused] = React.useState(false);
  const [discoverCategoryFilter, setDiscoverCategoryFilter] = React.useState<
    'all' | 'bands' | 'venues' | 'festivals' | 'pros'
  >('all');
  const [discoverPage, setDiscoverPage] = React.useState(0);
  const [paginatedDiscoverRows, setPaginatedDiscoverRows] = React.useState<any[]>([]);
  const [hasMoreDiscover, setHasMoreDiscover] = React.useState(false);
  const [followedState, setFollowedState] = React.useState<Record<string, boolean>>({});
  const [isSceneRadioVisible, setIsSceneRadioVisible] = React.useState(true);

  React.useEffect(() => {
    const handleRadioVisibility = (e: Event) => {
      const visible = (e as CustomEvent)?.detail?.visible;
      if (typeof visible === 'boolean') {
        setIsSceneRadioVisible(visible);
      }
    };
    window.addEventListener(SCENE_RADIO_VISIBILITY_EVENT, handleRadioVisibility);
    return () => {
      window.removeEventListener(SCENE_RADIO_VISIBILITY_EVENT, handleRadioVisibility);
    };
  }, []);

  React.useEffect(() => {
    setFollowedState({});
  }, [userProfile?.id]);

  React.useEffect(() => {
    setDiscoverPage(0);
  }, [discoverCategoryFilter]);

  React.useEffect(() => {
    const q = (globalSearchQuery || '').trim();
    if (!isSearchFocused && !q) {
      return;
    }

    let isCancelled = false;
    const timer = setTimeout(async () => {
      const client = getSupabase();
      if (!client) return;
      const from = discoverPage * DISCOVER_PAGE_SIZE;
      const to = from + DISCOVER_PAGE_SIZE - 1;

      const runSearch = async () => {
        let bQuery = client
          .from('bands')
          .select(BAND_CARD_COLUMNS)
          .order('band_name', { ascending: true })
          .range(from, to);
        if (q) {
          bQuery = bQuery.or(`band_name.ilike.%${q}%,city.ilike.%${q}%,state_province.ilike.%${q}%`);
        }

        let vQuery = client
          .from('venues')
          .select(VENUE_CARD_COLUMNS)
          .is('deleted_at', null)
          .order('name', { ascending: true })
          .range(from, to);
        if (q) {
          vQuery = vQuery.or(`name.ilike.%${q}%,city.ilike.%${q}%,state_province.ilike.%${q}%`);
        }

        const [bRes, initialVRes] = await Promise.all([bQuery, vQuery]);
        let vRes = initialVRes;
        if (vRes?.error) {
          let fallbackV = client
            .from('venues')
            .select(VENUE_BASE_COLUMNS)
            .order('name', { ascending: true })
            .range(from, to);
          if (q) {
            fallbackV = fallbackV.or(`name.ilike.%${q}%,city.ilike.%${q}%,state_province.ilike.%${q}%`);
          }
          vRes = await fallbackV;
        }
        return [bRes, vRes];
      };

      try {
        const [bRes, vRes] = q
          ? await runSearch()
          : await cachedSupabaseQuery(`header:discover:p${discoverPage}`, runSearch);
        if (isCancelled) return;

        const bandsBatch = ((bRes?.data as any[]) || []).map((b) => ({
          ...b,
          name: b.band_name,
          category: 'band',
          type: 'band',
          isBandProfile: true,
        }));
        const venuesBatch = ((vRes?.data as any[]) || []).map((v) => ({
          ...v,
          state: v.state_province,
          category: v.place_type || 'venue',
          type: 'venue',
        }));

        const combined = [...bandsBatch, ...venuesBatch];
        setHasMoreDiscover(
          bandsBatch.length >= DISCOVER_PAGE_SIZE || venuesBatch.length >= DISCOVER_PAGE_SIZE
        );
        setPaginatedDiscoverRows((prev) =>
          discoverPage === 0 ? combined : [...prev, ...combined]
        );
      } catch {
        // Ignore transient offline error
      }
    }, 300);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [discoverPage, globalSearchQuery, isSearchFocused]);

  React.useEffect(() => {
    const handleGlobalFollowUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && detail.keys && Array.isArray(detail.keys)) {
        setFollowedState((prev) => {
          const next = { ...prev };
          detail.keys.forEach((k: string) => {
            next[k] = Boolean(detail.isFollowed);
          });
          return next;
        });
      } else {
        setFollowedState((prev) => ({ ...prev }));
      }
    };

    window.addEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
    window.addEventListener('storage', handleGlobalFollowUpdate);
    return () => {
      window.removeEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
      window.removeEventListener('storage', handleGlobalFollowUpdate);
    };
  }, []);

  React.useEffect(() => {
    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      if (
        searchContainerRef.current &&
        e.target instanceof Node &&
        !searchContainerRef.current.contains(e.target)
      ) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
    };
  }, []);

  React.useEffect(() => {
    const refresh = () => {
      setManagedEntities(getUserManagedEntities(userProfile?.id));
      setAllNetworkEntities(getLocalNetworkEntities());
    };
    refresh();
    syncNetworkEntitiesFromSupabase().then(refresh).catch(() => {});
    window.addEventListener('nexus_entities_updated', refresh);
    return () => window.removeEventListener('nexus_entities_updated', refresh);
  }, [userProfile?.id]);

  const discoverSceneItems = React.useMemo(() => {
    type DiscoverItem = {
      id: string;
      band_id?: string;
      name: string;
      avatar?: string;
      subtitle: string;
      filterBucket: 'bands' | 'venues' | 'festivals' | 'pros';
      badgeLabel: string;
      badgeClass: string;
      rawProfile: any;
      entityObj?: NetworkEntity;
    };

    const items: DiscoverItem[] = [];
    const seenNames = new Set<string>();
    const currentUserId = userProfile?.id ? String(userProfile.id).toLowerCase() : '';

    const pushCandidate = (
      candidate: any,
      forcedEntity?: NetworkEntity
    ) => {
      if (!candidate) return;
      const name = String(
        forcedEntity?.display_name ||
          candidate.full_name ||
          candidate.name ||
          candidate.band_name ||
          candidate.business_name ||
          candidate.agency_name ||
          candidate.label_name ||
          candidate.username ||
          candidate.console_handle ||
          ''
      ).trim();

      if (!name) return;
      if (currentUserId && candidate.id && String(candidate.id).toLowerCase() === currentUserId && !forcedEntity) {
        return;
      }

      const normKey = name.toLowerCase();
      if (seenNames.has(normKey)) return;
      seenNames.add(normKey);

      const catLower = String(
        forcedEntity?.category || candidate.category || candidate.type || candidate.account_type || candidate.portalRole || candidate.role || ''
      ).toLowerCase();
      const roleLower = String(candidate.role || candidate.portalRole || '').toLowerCase();
      const accLower = String(candidate.account_type || '').toLowerCase();
      const activeWsLower = String(candidate.active_workspace || '').toLowerCase();
      const isExplicitIndustryPro =
        accLower === 'industry_pro' ||
        accLower === 'industry pro' ||
        activeWsLower === 'industry_pro' ||
        roleLower === 'industry pro' ||
        roleLower === 'industry_pro';
      const associatedBandName = String(candidate.bandName || candidate.band_name || '').trim().toLowerCase();
      const isPersonalHumanProfile =
        !forcedEntity &&
        !candidate.isBandProfile &&
        candidate.type !== 'band' &&
        Boolean(candidate.full_name) &&
        (!associatedBandName || candidate.full_name.trim().toLowerCase() !== associatedBandName);

      let filterBucket: 'bands' | 'venues' | 'festivals' | 'pros' = 'pros';
      let badgeLabel = 'PRO';
      let badgeClass = 'bg-violet-500/20 text-violet-300 border-violet-500/40';

      if (catLower === 'festival' || roleLower.includes('festival')) {
        filterBucket = 'festivals';
        badgeLabel = 'FESTIVAL';
        badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/35';
      } else if (catLower === 'venue' || roleLower.includes('venue')) {
        filterBucket = 'venues';
        badgeLabel = 'VENUE';
        badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/35';
      } else if (
        catLower === 'label' ||
        catLower === 'label_distro' ||
        roleLower.includes('label') ||
        Boolean(candidate.label_name)
      ) {
        filterBucket = 'pros';
        badgeLabel = 'LABEL';
        badgeClass = 'bg-orange-500/15 text-orange-300 border-orange-500/35';
      } else if (
        catLower === 'promoter' ||
        catLower === 'booking_agency' ||
        roleLower.includes('promoter') ||
        Boolean(candidate.agency_name)
      ) {
        filterBucket = 'pros';
        badgeLabel = 'PROMOTER';
        badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/35';
      } else if (catLower === 'creative' || roleLower.includes('creative') || Boolean(candidate.business_name)) {
        filterBucket = 'pros';
        badgeLabel = 'CREATIVE';
        badgeClass = 'bg-pink-500/15 text-pink-300 border-pink-500/35';
      } else if (catLower === 'media_press' || roleLower.includes('press') || roleLower.includes('media')) {
        filterBucket = 'pros';
        badgeLabel = 'PRESS';
        badgeClass = 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35';
      } else if (
        !isExplicitIndustryPro &&
        !isPersonalHumanProfile &&
        (
          forcedEntity?.category === 'band' ||
          candidate.isBandProfile === true ||
          candidate.type === 'band' ||
          catLower === 'band' ||
          catLower === 'bands' ||
          catLower === 'artist_band' ||
          roleLower === 'band' ||
          roleLower === 'artist_band' ||
          (!candidate.full_name && Boolean(candidate.band_name || candidate.bandName))
        )
      ) {
        filterBucket = 'bands';
        badgeLabel = 'BAND';
        badgeClass = 'bg-[#39ff14]/15 text-[#39ff14] border-[#39ff14]/35';
      } else {
        filterBucket = 'pros';
        badgeLabel = accLower === 'fan_only' || accLower === 'fan' ? 'SCENE' : 'INDUSTRY PRO';
        badgeClass =
          accLower === 'fan_only' || accLower === 'fan'
            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
            : 'bg-purple-500/15 text-purple-300 border-purple-500/35';
      }

      const avatar =
        forcedEntity?.avatar_url ||
        candidate.avatar_url ||
        candidate.avatar ||
        candidate.logo_url ||
        candidate.band_logo ||
        candidate.creative_avatar ||
        candidate.promoter_logo ||
        candidate.label_avatar;

      const subtitle =
        forcedEntity?.location ||
        candidate.genre ||
        candidate.homebase ||
        candidate.location ||
        candidate.bio ||
        (forcedEntity ? `@${forcedEntity.slug}` : candidate.console_handle || candidate.handle || badgeLabel);

      items.push({
        id: String(forcedEntity?.id || candidate.id || `disc-${normKey}`),
        band_id: candidate.band_id ? String(candidate.band_id) : undefined,
        name,
        avatar,
        subtitle: String(subtitle),
        filterBucket,
        badgeLabel,
        badgeClass,
        rawProfile: forcedEntity || candidate,
        entityObj: forcedEntity,
      });
    };

    // 1. Network entities (festivals, labels, booking collectives, bands, venues)
    (allNetworkEntities || []).forEach((ent) => pushCandidate(ent, ent));
    // 2. Paginated Supabase bands & venues
    (paginatedDiscoverRows || []).forEach((p) => pushCandidate(p));
    // 3. Live discoverProfiles & allProfiles
    (discoverProfiles || []).forEach((p) => pushCandidate(p));
    (allProfiles || []).forEach((p) => pushCandidate(p));
    // 4. Curated underground discovery entries
    CURATED_SCENE_DISCOVERY.forEach((p) => pushCandidate(p));

    return items;
  }, [allNetworkEntities, paginatedDiscoverRows, discoverProfiles, allProfiles, userProfile?.id]);

  const filteredDiscoveryItems = React.useMemo(() => {
    if (discoverCategoryFilter === 'all') return discoverSceneItems;
    return discoverSceneItems.filter((item) => item.filterBucket === discoverCategoryFilter);
  }, [discoverSceneItems, discoverCategoryFilter]);

  const resolveItemFollowed = (item: { rawProfile: any; followed?: boolean }) => {
    const targetObj = item.rawProfile || item;
    const keys = getTargetFollowKeys(targetObj);
    for (const k of keys) {
      if (followedState[k] !== undefined) return Boolean(followedState[k]);
    }
    return Boolean(item.followed || targetObj?.followed || isProfileFollowedGlobally(targetObj));
  };

  const handleDiscoveryFollowToggle = (
    e: React.MouseEvent,
    item: { id: string; band_id?: string; name: string; rawProfile: any }
  ) => {
    e.stopPropagation();
    const targetObj = item.rawProfile || item;
    const currentFollowed = resolveItemFollowed({ rawProfile: targetObj });
    const nextFollowed = !currentFollowed;

    saveFollowStateGlobally(targetObj, nextFollowed);
    const keys = getTargetFollowKeys(targetObj);
    setFollowedState((prev) => {
      const next = { ...prev };
      keys.forEach((k) => {
        next[k] = nextFollowed;
      });
      return next;
    });

    handleGlobalSearchFollowToggle(item.id || item.band_id || item.name, item.name);
  };

  return (
    <div className={`relative z-30 backdrop-blur-md border-b flex flex-col shadow-md ${
      portalRole === 'creative'
        ? 'bg-[#090a0f]/95 border-pink-500/20'
        : 'bg-[#030303]/95 border-zinc-900/85'
    } ${isEmbedded ? '' : 'pt-[env(safe-area-inset-top)]'}`}>
      {/* Top Navbar */}
      <div className={`px-4 py-1.5 min-h-[66px] items-center justify-between relative z-40 ${isEmbedded ? 'hidden' : 'flex'}`}>
        <div className="flex items-center gap-3">
          <img
            src="https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Core%20Long%20Logo%20copy.png"
            alt="Nexus Core"
            className="h-12 sm:h-14 md:h-16 w-auto object-contain cursor-pointer transition-transform hover:scale-105 origin-left"
            onClick={() => {
              if (!isClientAdmin(userProfile)) return;
              const newCount = adminClickCount + 1;
              setAdminClickCount(newCount);
              if (adminPINRef.current) clearTimeout(adminPINRef.current);
              if (newCount >= 5) {
                setAdminClickCount(0);
                if (onOpenAdminConsole) {
                  onOpenAdminConsole();
                } else {
                  setShowAdminPINModal(true);
                }
              } else {
                adminPINRef.current = setTimeout(() => setAdminClickCount(0), 2000);
              }
            }}
          />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
          {/* Persistent Header Cart Icon — always accessible even when floating bubble is dismissed */}
          {(() => {
            const activeCartCount = (cartItems || []).reduce(
              (sum: number, ci: any) => sum + Math.max(1, Number(ci?.quantity) || 1),
              0
            );
            return (
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                aria-label={`Open shopping bag (${activeCartCount} active${savedForLaterCount > 0 ? `, ${savedForLaterCount} saved` : ''})`}
                title="Open Bag & Saved Items"
                className={`relative w-9 h-9 rounded-full bg-[#090a0f]/90 hover:bg-zinc-900 border flex items-center justify-center transition-all cursor-pointer active:scale-95 shrink-0 ${
                  activeCartCount > 0
                    ? 'border-[#00ffcc]/55 text-[#00ffcc] shadow-[0_0_12px_rgba(0,255,204,0.16)]'
                    : savedForLaterCount > 0
                      ? 'border-amber-500/45 text-amber-300'
                      : 'border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                }`}
              >
                <ShoppingCart className="w-4 h-4" />
                {activeCartCount > 0 ? (
                  <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 border border-[#090a0f] flex items-center justify-center text-[9px] font-mono font-black text-white tabular-nums">
                    {activeCartCount}
                  </span>
                ) : savedForLaterCount > 0 ? (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#090a0f]" />
                ) : null}
              </button>
            );
          })()}

          {/* Subtle Radio Restore Button — brings Scene Radio back anytime after dismissing */}
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent(SCENE_RADIO_RESTORE_EVENT, {
                  detail: { expand: isSceneRadioVisible },
                })
              );
            }}
            data-header-radio-restore="true"
            aria-label={isSceneRadioVisible ? 'Open Scene Radio player' : 'Restore Scene Radio player'}
            title={isSceneRadioVisible ? 'Scene Radio' : 'Restore Scene Radio'}
            className={`relative w-9 h-9 rounded-full bg-[#090a0f]/90 hover:bg-zinc-900 border flex items-center justify-center transition-all cursor-pointer active:scale-95 shrink-0 ${
              !isSceneRadioVisible
                ? 'border-purple-400/55 text-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.22)]'
                : 'border-zinc-800 text-zinc-400 hover:text-purple-200 hover:border-purple-500/40'
            }`}
          >
            <Radio className="w-4 h-4" />
            {!isSceneRadioVisible && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-purple-400 border border-[#090a0f]"
              />
            )}
          </button>

          <div className="relative z-[99999] shrink-0">
            <button
              type="button"
              data-testid="header-portal-switcher-pill"
              onClick={() => setRoleMenuOpen(!roleMenuOpen)}
              title="Switch Workspace / Profile"
              aria-expanded={roleMenuOpen}
              aria-haspopup="menu"
              className={`group inline-flex flex-col items-center justify-center w-fit min-w-0 max-w-[168px] sm:max-w-[230px] px-2.5 sm:px-3 py-1 rounded-full bg-[#0d0d11] hover:bg-[#111116] border transition-colors duration-200 cursor-pointer text-center active:scale-[0.98] focus:outline-none shrink-0 ${
                portalRole === 'fan_only'
                  ? 'border-cyan-500/35 hover:border-cyan-400/65'
                  : portalRole === 'promoter'
                  ? 'border-amber-500/35 hover:border-amber-400/65'
                  : (portalRole === 'band' || userProfile?.active_workspace === 'band')
                  ? 'border-[#39ff14]/35 hover:border-[#39ff14]/65'
                  : portalRole === 'label'
                  ? 'border-orange-500/35 hover:border-orange-400/65'
                  : portalRole === 'creative'
                  ? 'border-pink-500/35 hover:border-pink-400/65'
                  : 'border-purple-500/35 hover:border-purple-400/65'
              }`}
            >
              <div className="flex items-center justify-center gap-1 max-w-full min-w-0 mb-0.5">
                <span className={`text-[9px] font-mono font-bold tracking-wider leading-none truncate whitespace-nowrap ${
                  portalRole === 'fan_only'
                    ? 'text-cyan-400'
                    : portalRole === 'promoter'
                    ? 'text-amber-400'
                    : (portalRole === 'band' || userProfile?.active_workspace === 'band')
                    ? 'text-[#39ff14]'
                    : portalRole === 'label'
                    ? 'text-orange-400'
                    : portalRole === 'creative'
                    ? 'text-pink-400'
                    : 'text-[#a855f7]'
                }`}>
                  {portalRole === 'fan_only'
                    ? 'Fan Zone'
                    : portalRole === 'band'
                    ? resolveBandName(activeBand, userProfile) || 'Artist Workspace'
                    : portalRole === 'creative'
                    ? resolveCreativeName(userProfile) || 'Creative Pro'
                    : portalRole === 'promoter'
                    ? (resolvePromoterName(userProfile) || 'Promoter Pro')
                    : portalRole === 'label'
                    ? 'Record Label'
                    : 'Industry Pro'}
                </span>
                <span
                  aria-hidden="true"
                  className={`text-[7px] leading-none shrink-0 transition-transform duration-200 ${
                    roleMenuOpen ? 'rotate-180' : ''
                  } ${
                    portalRole === 'fan_only'
                      ? 'text-cyan-400/80'
                      : portalRole === 'promoter'
                      ? 'text-amber-400/80'
                      : (portalRole === 'band' || userProfile?.active_workspace === 'band')
                      ? 'text-[#39ff14]/80'
                      : portalRole === 'label'
                      ? 'text-orange-400/80'
                      : portalRole === 'creative'
                      ? 'text-pink-400/85'
                      : 'text-[#a855f7]/85'
                  }`}
                >
                  ▼
                </span>
              </div>
              <p className="text-xs sm:text-sm font-black text-white leading-none whitespace-nowrap truncate max-w-full text-center">
                Hi {(() => {
                  const rawGreeting =
                    portalRole === 'band'
                      ? resolveBandName(activeBand, userProfile)
                      : portalRole === 'creative'
                      ? resolveCreativeName(userProfile)
                      : portalRole === 'promoter'
                      ? resolvePromoterName(userProfile)
                      : (profileFullLegalName || userProfile?.display_name || userProfile?.username || userProfile?.name || 'User');
                  const firstWord = String(rawGreeting || 'User').trim().split(' ')[0] || 'User';
                  if (firstWord.length > 1 && firstWord === firstWord.toUpperCase() && firstWord !== firstWord.toLowerCase()) {
                    return firstWord.charAt(0).toUpperCase() + firstWord.slice(1).toLowerCase();
                  }
                  return firstWord;
                })()},
              </p>
            </button>

            {/* Role Switcher Dropdown Menu */}
            <AnimatePresence>
              {roleMenuOpen && (
                <>
                  <div className="fixed inset-0 z-[99990] bg-black/60 backdrop-blur-[2px]" onClick={() => setRoleMenuOpen(false)} />
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    className="fixed top-[calc(4rem+env(safe-area-inset-top))] right-4 sm:right-6 w-[310px] max-h-[82dvh] overflow-y-auto bg-[#0d0d0f] border border-zinc-800/90 rounded-2xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.95)] p-3 z-[99999] text-left"
                  >
                    {/* Header */}
                    {(() => {
                      const activeKey = portalRole || userProfile?.active_workspace || 'industry_pro';
                      const activeAvatar = resolveEffectiveAvatar(activeKey, activeBand, userProfile, profileAvatarUrl);
                      const isBand = activeKey === 'band';
                      const isCreative = activeKey === 'creative';
                      const isPromoter = activeKey === 'promoter';
                      const isLabel = activeKey === 'label';
                      const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
                      const rawHandle = isBand 
                        ? resolveBandHandle(activeBand, userProfile)
                        : isCreative
                        ? resolveCreativeHandle(userProfile)
                        : isPromoter
                        ? resolvePromoterHandle(userProfile)
                        : isLabel
                        ? (userProfile?.label_url_slug || (userProfile as any)?.label_handle || (userProfile as any)?.label_metadata?.label_url_slug || 'record-label')
                        : (userProfile?.console_handle || userProfile?.username || userProfile?.handle || userProfile?.display_name?.replace(/\s+/g, '_') || profileFullLegalName?.replace(/\s+/g, '_') || (userProfile?.email ? userProfile.email.split('@')[0] : (isOwnerMiguel ? 'bdmCEO' : 'member')));
                      const fallbackH = isOwnerMiguel ? '@bdmCEO' : (userProfile?.name && !userProfile.name.toLowerCase().includes('miguel') ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : (userProfile?.email ? `@${userProfile.email.split('@')[0]}` : '@member'));
                      const userHandle = (isBand || isCreative || isPromoter || isLabel)
                        ? (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`)
                        : ((!rawHandle || (isOwnerMiguel && rawHandle.toLowerCase().includes('virulent')) || rawHandle === 'user' || rawHandle === '@user' || (!isOwnerMiguel && (rawHandle.toLowerCase().includes('bdmceo') || rawHandle.toLowerCase().includes('goregrinder')))) ? fallbackH : (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`));
                      const displayName = isBand 
                        ? resolveBandName(activeBand, userProfile) 
                        : isCreative
                        ? resolveCreativeName(userProfile)
                        : isPromoter
                        ? resolvePromoterName(userProfile)
                        : isLabel
                        ? formatCaseSensitiveEntityName(userProfile?.label_company_name || (userProfile as any)?.label_name || profileFullLegalName || 'Record Label')
                        : (profileFullLegalName || userProfile?.name || 'User Name');
                      const initials = (displayName || 'U').slice(0, 2).toUpperCase();
                      return (
                        <div className="flex items-center justify-between mb-2 pb-2 border-b border-zinc-900/80">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 rounded-full p-0.5 shrink-0 flex items-center justify-center overflow-hidden bg-[#111116] ${
                              activeKey === 'label'
                                ? 'border-2 border-orange-500'
                                : activeKey === 'creative'
                                ? 'border-2 border-pink-500'
                                : activeKey === 'promoter'
                                ? 'border-2 border-amber-500'
                                : activeKey === 'band'
                                ? 'border-2 border-[#39ff14]'
                                : activeKey === 'fan_only'
                                ? 'border-2 border-cyan-500'
                                : 'border-2 border-[#a855f7]'
                            }`}>
                              <HeaderAvatarImage 
                                src={activeAvatar} 
                                initials={initials} 
                                className="w-full h-full object-cover rounded-full" 
                                initialsClassName="font-bold text-[10px] text-zinc-300" 
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-white tracking-tight truncate">{userHandle}</div>
                              <div className="text-[10px] text-zinc-400 font-bold tracking-tight truncate">{displayName}</div>
                            </div>
                          </div>
                          <button onClick={() => setRoleMenuOpen(false)} className="w-6 h-6 flex items-center justify-center rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })()}

                    <UnifiedPortalSwitcher
                      userProfile={userProfile}
                      setUserProfile={setUserProfile}
                      portalRole={portalRole}
                      setPortalRole={setPortalRole}
                      switchRole={switchRole}
                      setActiveTab={(targetTab: string) => {
                        if (targetTab === 'social') {
                          setActiveTab('feed');
                          onNavigateToTab?.('social');
                        } else if (onNavigateToTab) {
                          onNavigateToTab(targetTab);
                        } else if (typeof window !== 'undefined') {
                          window.dispatchEvent(
                            new CustomEvent('nexus_navigate_tab', { detail: targetTab })
                          );
                        }
                      }}
                      setDashboardV2ActiveNav={setDashboardV2ActiveNav}
                      activeBand={activeBand}
                      activeBandId={activeBandId}
                      setActiveBandId={setActiveBandId}
                      bands={bands}
                      managedEntities={managedEntities}
                      personalAvatarUrl={
                        portalRole === 'industry_pro' ||
                        portalRole === 'fan_only' ||
                        portalRole === 'fan'
                          ? profileAvatarUrl
                          : undefined
                      }
                      profileFullLegalName={
                        portalRole === 'industry_pro' ||
                        portalRole === 'fan_only' ||
                        portalRole === 'fan'
                          ? profileFullLegalName
                          : undefined
                      }
                      onClose={() => setRoleMenuOpen(false)}
                      onTriggerNotification={triggerNotification}
                      className="mb-2"
                    />

                    {/* Decoupled Public Pages & Festival Entities */}
                    {(() => {
                      const primaryLabelId = String((userProfile as any)?.label_id || '').trim().toLowerCase();
                      const primaryLabelSlug = String((userProfile as any)?.label_url_slug || '').replace(/^@+/, '').trim().toLowerCase();
                      const primaryLabelStem = normalizeLabelEntityKey(
                        String((userProfile as any)?.label_company_name || (userProfile as any)?.label_name || '')
                      );
                      const seenEntityKeys = new Set<string>();
                      const visibleManagedEntities = managedEntities.filter((ent) => {
                        const isLabelCat = String(ent?.category || '') === 'label' || ent?.category === 'label_distro';
                        if (isLabelCat) {
                          const entId = String(ent.id || '').trim().toLowerCase();
                          const entSlug = String(ent.slug || '').replace(/^@+/, '').trim().toLowerCase();
                          const entStem = normalizeLabelEntityKey(ent.display_name || '');
                          if (primaryLabelId && entId && entId === primaryLabelId) return false;
                          if (primaryLabelSlug && entSlug && entSlug === primaryLabelSlug) return false;
                          if (primaryLabelStem && entStem && entStem === primaryLabelStem) return false;
                          const dedupKey = `label:${entStem || entSlug || entId}`;
                          if (seenEntityKeys.has(dedupKey)) return false;
                          seenEntityKeys.add(dedupKey);
                        }
                        return true;
                      });
                      return (
                    <div className="pt-2 mb-2 border-t border-zinc-900/80 space-y-1.5">
                      <div className="text-[8px] font-mono font-bold text-amber-400 uppercase tracking-widest px-1">
                        PUBLIC PAGES & FESTIVAL ENTITIES ({visibleManagedEntities.length})
                      </div>
                      {visibleManagedEntities.length > 0 && (
                        <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                          {visibleManagedEntities.map((ent) => {
                            const catMeta = ENTITY_CATEGORY_META[ent.category] || ENTITY_CATEGORY_META.festival;
                            return (
                              <div
                                key={ent.id}
                                className="w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800/90 border border-zinc-800/80 transition-all"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRoleMenuOpen(false);
                                    openTaggedBandOrEntityProfile(ent, triggerNotification);
                                  }}
                                  className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <span className="text-xs shrink-0">{catMeta.icon}</span>
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-bold tracking-tight text-white truncate">
                                      {formatCaseSensitiveEntityName(ent.display_name)}
                                    </div>
                                    <div className="text-[8px] font-mono text-amber-300/80 truncate">
                                      @{ent.slug} • {catMeta.shortLabel}
                                    </div>
                                  </div>
                                </button>
                                {ent.category === 'festival' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRoleMenuOpen(false);
                                      setLineupEditorEntity(ent);
                                    }}
                                    className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[8px] font-mono font-bold uppercase shrink-0 cursor-pointer"
                                  >
                                    Lineup
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setRoleMenuOpen(false);
                          setShowCreateEntityModal(true);
                        }}
                        className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-gradient-to-r from-amber-500/20 to-orange-500/20 hover:from-amber-500/30 hover:to-orange-500/30 border border-amber-500/50 text-amber-300 hover:text-white text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-400" />
                        <span>+ Create Public Page or Entity</span>
                      </button>
                    </div>
                      );
                    })()}

                    <div className="pt-2 border-t border-zinc-900/80 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRoleMenuOpen(false);
                          window.dispatchEvent(new CustomEvent('nexus_open_my_tickets'));
                        }}
                        className="flex items-center gap-2 text-xs font-bold text-amber-300 hover:text-amber-200 transition-colors w-full px-2 py-1.5 rounded-lg hover:bg-amber-500/10 cursor-pointer"
                      >
                        <span className="text-sm leading-none">🎟️</span>
                        <span>My Tickets & QR Passes</span>
                      </button>
                      <button 
                        onClick={handleLogout} 
                        className={`flex items-center gap-2 text-xs font-bold transition-colors w-full px-2 py-1.5 rounded-lg cursor-pointer ${
                          portalRole === 'creative'
                            ? 'text-pink-400 hover:text-pink-300 hover:bg-pink-500/10'
                            : 'text-[#a268ff] hover:text-[#b78aff] hover:bg-[#6601BB]/10'
                        }`}
                      >
                        <X className="w-3.5 h-3.5" />
                        Log Out
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>

            <CreateEntityModal
              isOpen={showCreateEntityModal}
              onClose={() => setShowCreateEntityModal(false)}
              userProfile={userProfile}
              onEntityCreated={(created, createdEditionId) => {
                setManagedEntities(getUserManagedEntities(userProfile?.id));
                if (created.category === 'festival' && createdEditionId) {
                  setLineupEditorEntity(created);
                }
              }}
              triggerNotification={triggerNotification}
            />

            <FestivalLineupEditorModal
              isOpen={Boolean(lineupEditorEntity)}
              onClose={() => setLineupEditorEntity(null)}
              entity={lineupEditorEntity}
              triggerNotification={triggerNotification}
            />
          </div>
        </div>
      </div>

      {/* Band Workspace Navigation Bar - Only for Band/Artist workspace, positioned directly ABOVE the Social sub-nav bar */}
      {(portalRole === 'band' || portalRole === 'artist') && (
        <BandWorkspaceNavBanner
          activeBand={activeBand}
          userProfile={userProfile}
          onNavigateToTab={onNavigateToTab}
          setActiveTab={setActiveTab}
          setDashboardV2ActiveNav={setDashboardV2ActiveNav}
          triggerNotification={triggerNotification}
          portalRole={portalRole}
        />
      )}

      {/* Promoter Workspace Navigation Bar - Only for Promoter workspace */}
      {portalRole === 'promoter' && (
        <PromoterWorkspaceNavBanner
          userProfile={userProfile}
          onNavigateToTab={onNavigateToTab}
          setActiveTab={setActiveTab}
          triggerNotification={triggerNotification}
          portalRole={portalRole}
        />
      )}

      {/* Creative Workspace Navigation Bar - Only for Creative workspace */}
      {portalRole === 'creative' && (
        <CreativeWorkspaceNavBanner
          userProfile={userProfile}
          onNavigateToTab={onNavigateToTab}
          setActiveTab={setActiveTab}
          triggerNotification={triggerNotification}
          portalRole={portalRole}
        />
      )}

      {/* Label Workspace Navigation Bar - Only for Label workspace */}
      {(portalRole === 'label' || userProfile?.active_workspace === 'label') && (
        <LabelWorkspaceNavBanner
          userProfile={userProfile}
          onNavigateToTab={onNavigateToTab}
          setActiveTab={setActiveTab}
          triggerNotification={triggerNotification}
          portalRole={portalRole}
        />
      )}

      {/* Primary Global Navigation Bar / Sub-Navigation Bar & Universal Search (Hidden in Clips tab for immersive fullscreen video, and in Messages/Inbox tab) */}
      {activeTab !== 'reels' && activeTab !== 'messages' && (
        <div className={`flex flex-col border-t ${
          portalRole === 'creative'
            ? 'border-pink-500/15 bg-[#090a0f]'
            : 'border-zinc-900/80 bg-[#0c0e12]'
        }`}>
          <div className="flex items-center justify-around px-1 py-[3px] relative w-full overflow-x-auto no-scrollbar">
            {[
              { id: 'feed', label: 'Feed', icon: Home },
              { id: 'shop', label: 'Shop', icon: ShoppingBag },
              { id: 'forum', label: 'Forum', icon: Users },
              { id: 'photopit', label: 'Photo Pit', icon: Camera },
              { id: 'reels', label: 'Clips', icon: Video },
              { id: 'messages', label: 'Inbox', icon: MessageSquare },
            ].map((item, itemIdx) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={`feed-tab-${item.id}-${itemIdx}`}
                  onClick={() => setActiveTab(item.id)}
                  className="relative flex-1 flex flex-col items-center justify-center gap-1 px-1 py-1 min-w-[48px] transition-all group cursor-pointer"
                >
                  {/* Icon */}
                  <div className={`relative flex items-center justify-center transition-colors ${
                    isActive 
                      ? portalRole === 'fan_only' ? 'text-cyan-400' : portalRole === 'promoter' ? 'text-amber-400' : (portalRole === 'band' || userProfile?.active_workspace === 'band') ? 'text-[#39ff14]' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : 'text-[#a855f7]' 
                      : 'text-zinc-500 group-hover:text-zinc-300'
                  }`}>
                    <item.icon className="w-[22px] h-[22px]" strokeWidth={1.5} />
                  </div>
                  {/* Label */}
                  <span className={`text-[9px] font-black uppercase tracking-[0.1em] transition-colors whitespace-nowrap ${
                    isActive 
                      ? portalRole === 'fan_only' ? 'text-cyan-400' : portalRole === 'promoter' ? 'text-amber-400' : (portalRole === 'band' || userProfile?.active_workspace === 'band') ? 'text-[#39ff14]' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : 'text-[#a855f7]'
                      : 'text-zinc-500 group-hover:text-zinc-300'
                  }`}>
                    {item.label}
                  </span>
                  {/* Active Indicator Line */}
                  {isActive && (
                    <motion.div
                      layoutId="socialNavIndicator"
                      className={`absolute -bottom-[3px] left-1 right-1 h-[2px] rounded-t-full ${
                        portalRole === 'fan_only' 
                          ? 'bg-cyan-400' 
                          : portalRole === 'promoter'
                          ? 'bg-amber-400'
                          : (portalRole === 'band' || userProfile?.active_workspace === 'band')
                          ? 'bg-[#39ff14]'
                          : portalRole === 'label'
                          ? 'bg-orange-500'
                          : portalRole === 'creative'
                          ? 'bg-pink-500'
                          : 'bg-[#a855f7]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Universal Live Search Bar (Hidden in Photo Pit and Shop to keep UI focused) */}
          {activeTab !== 'photopit' && activeTab !== 'gallery' && activeTab !== 'shop' && (
            <div ref={searchContainerRef} className="w-full p-2 pb-2.5 border-t relative border-white/[0.08] bg-[#070709]">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={globalSearchQuery}
                  onFocus={() => setIsSearchFocused(true)}
                  onChange={(e) => {
                    setGlobalSearchQuery(e.target.value);
                    if (!isSearchFocused) setIsSearchFocused(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setIsSearchFocused(false);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="Bands, Venues, Creatives, Labels and People"
                  className={`w-full bg-[#0d0d11] border border-white/[0.08] rounded-full pl-9 pr-8 py-2 text-[12px] text-white placeholder-zinc-500 focus:outline-none focus:bg-[#111116] transition-colors font-sans truncate ${
                    portalRole === 'label'
                      ? 'focus:border-orange-500/50'
                      : portalRole === 'creative'
                      ? 'focus:border-pink-500/50'
                      : portalRole === 'promoter'
                      ? 'focus:border-amber-500/50'
                      : portalRole === 'band'
                      ? 'focus:border-[#39ff14]/50'
                      : portalRole === 'fan_only'
                      ? 'focus:border-cyan-500/50'
                      : 'focus:border-purple-500/50'
                  }`}
                />
                {globalSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearchQuery('')}
                    className="absolute right-2 text-zinc-500 hover:text-white p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Discover the Scene Panel (Shown on search focus when query is empty) */}
              {isSearchFocused && globalSearchQuery.trim().length === 0 && (
                <div className="absolute right-0 left-0 top-full mt-2 mx-2 bg-[#0d0d11] border border-white/[0.08] rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.9)] z-[9999] overflow-hidden flex flex-col max-h-[420px]">
                  {/* Panel Header */}
                  <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className={`w-3.5 h-3.5 shrink-0 ${
                        portalRole === 'label'
                          ? 'text-orange-400'
                          : portalRole === 'creative'
                          ? 'text-pink-400'
                          : portalRole === 'promoter'
                          ? 'text-amber-400'
                          : portalRole === 'band'
                          ? 'text-[#39ff14]'
                          : portalRole === 'fan_only'
                          ? 'text-cyan-400'
                          : 'text-[#a855f7]'
                      }`} />
                      <span className="text-[11px] font-black uppercase tracking-wider text-white truncate">
                        Discover the Scene
                      </span>
                      <span className="text-[9px] font-mono text-zinc-500 shrink-0">
                        ({filteredDiscoveryItems.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsSearchFocused(false)}
                      className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                      aria-label="Close Discover the Scene"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Category Filter Pills */}
                  <div className="px-3 py-2 border-b border-white/[0.06] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-[#0a0a0d]">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'bands', label: 'Bands' },
                      { id: 'venues', label: 'Venues' },
                      { id: 'festivals', label: 'Festivals' },
                      { id: 'pros', label: 'Pros' },
                    ].map((pill) => {
                      const active = discoverCategoryFilter === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setDiscoverCategoryFilter(pill.id as any)}
                          className={`px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border transition-colors cursor-pointer shrink-0 ${
                            active
                              ? portalRole === 'label'
                                ? 'bg-orange-500/15 text-orange-300 border-orange-400/50'
                                : portalRole === 'creative'
                                ? 'bg-pink-500/15 text-pink-300 border-pink-400/50'
                                : portalRole === 'promoter'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-400/50'
                                : portalRole === 'band'
                                ? 'bg-[#39ff14]/15 text-[#39ff14] border-[#39ff14]/50'
                                : portalRole === 'fan_only'
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/50'
                                : 'bg-purple-500/15 text-purple-300 border-purple-400/50'
                              : 'bg-[#111116] text-zinc-400 border-white/[0.08] hover:text-zinc-200 hover:border-white/[0.16]'
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Active / Suggested Profiles List */}
                  <div className="overflow-y-auto p-2 space-y-1 no-scrollbar flex-1">
                    {filteredDiscoveryItems.length === 0 ? (
                      <div className="py-6 px-4 text-center">
                        <p className="text-xs text-zinc-400 font-medium">
                          No {discoverCategoryFilter === 'all' ? 'scene profiles' : discoverCategoryFilter} found yet.
                        </p>
                        <p className="text-[10px] text-zinc-600 font-mono mt-1">
                          Type a name above to search all registered bands, venues, and members.
                        </p>
                      </div>
                    ) : (
                      <>
                        {filteredDiscoveryItems
                          .slice(0, (discoverPage + 1) * DISCOVER_PAGE_SIZE)
                          .map((item, idx) => {
                            const isFollowed = resolveItemFollowed({ rawProfile: item.rawProfile });
                            return (
                              <div
                                key={`discover-${item.id}-${idx}`}
                                onClick={() => {
                                  setIsSearchFocused(false);
                                  if (item.entityObj) {
                                    openTaggedBandOrEntityProfile(item.entityObj, triggerNotification);
                                  } else {
                                    useModalStore.getState().openPublicProfile({ profile: item.rawProfile });
                                  }
                                }}
                                className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-zinc-900/90 transition-all cursor-pointer group"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <div className="w-9 h-9 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-xs text-white overflow-hidden shrink-0 border border-zinc-800">
                                    <HeaderAvatarImage
                                      src={item.avatar}
                                      alt={item.name}
                                      initials={item.name.slice(0, 2).toUpperCase()}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <p className="text-xs font-bold text-white group-hover:text-teal-300 transition-colors truncate leading-tight">
                                        {item.name}
                                      </p>
                                      <span
                                        className={`text-[8px] font-mono font-black px-1.5 py-0.5 rounded uppercase tracking-wider border shrink-0 leading-none ${item.badgeClass}`}
                                      >
                                        {item.badgeLabel}
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-zinc-500 truncate leading-tight mt-0.5">
                                      {item.subtitle}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => handleDiscoveryFollowToggle(e, item)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[9px] font-mono font-black uppercase tracking-wider border transition-colors shrink-0 cursor-pointer whitespace-nowrap ${
                                    isFollowed
                                      ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                                      : 'bg-[#111116] text-zinc-200 border-white/[0.12] hover:border-white/[0.25] hover:text-white'
                                  }`}
                                >
                                  {isFollowed ? (
                                    <>
                                      <Check className="w-2.5 h-2.5 text-emerald-400" strokeWidth={2.75} />
                                      <span>Following</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-2.5 h-2.5 text-teal-400" strokeWidth={2.75} />
                                      <span>Follow</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        {(filteredDiscoveryItems.length > (discoverPage + 1) * DISCOVER_PAGE_SIZE ||
                          hasMoreDiscover) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDiscoverPage((p) => p + 1);
                            }}
                            className="w-full py-2 mt-1 text-[10px] font-mono font-bold uppercase tracking-wider text-teal-400 hover:text-teal-300 bg-zinc-900/70 hover:bg-zinc-900 rounded-xl border border-zinc-800 transition-colors cursor-pointer"
                          >
                            Load More ({DISCOVER_PAGE_SIZE} per page)
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Search Dropdown Results */}
              {globalSearchQuery.trim().length > 0 && (
                <div className="absolute right-0 left-0 top-full mt-2 mx-2 bg-[#121214] border border-zinc-800 rounded-2xl shadow-2xl p-2 z-[9999] overflow-hidden max-h-96 overflow-y-auto no-scrollbar">
                  <div className="px-3 py-1.5 border-b border-zinc-900 flex justify-between items-center mb-1">
                    <span className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Live Search Results
                    </span>
                    <span className="text-[9px] font-mono text-zinc-600">
                      Matches query: "{globalSearchQuery}"
                    </span>
                  </div>

                  {(() => {
                    const q = globalSearchQuery.toLowerCase();
                    const rawList = [...(searchResults || []), ...(allProfiles || []), ...(discoverProfiles || [])];
                    
                    // Create a map to unify profiles by normalized identity (name, handle, or ID)
                    const profileMap = new Map<string, any>();

                    rawList.forEach((p) => {
                      if (!p) return;
                      const rawName = (
                        p.full_name ||
                        p.name ||
                        p.band_name ||
                        p.business_name ||
                        p.agency_name ||
                        p.label_name ||
                        p.username ||
                        p.console_handle ||
                        ''
                      ).trim();

                      const normalizedName = rawName.toLowerCase();
                      const handle = (p.console_handle || p.username || '').trim().toLowerCase();
                      const idKey = p.id ? String(p.id).toLowerCase() : '';
                      const bandIdKey = p.band_id ? String(p.band_id).toLowerCase() : '';

                      // Determine primary deduplication key (prefer normalized name, then handle, then id)
                      const primaryKey = normalizedName || handle || idKey || bandIdKey;
                      if (!primaryKey) return;

                      if (!profileMap.has(primaryKey)) {
                        profileMap.set(primaryKey, { ...p });
                      } else {
                        // Merge fields: prefer real database UUIDs, richer avatars, and sync followed state
                        const existing = profileMap.get(primaryKey);
                        const isDbUuid = (id: any) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

                        const mergedId = isDbUuid(p.id) ? p.id : existing.id;
                        const mergedBandId = isDbUuid(p.band_id) ? p.band_id : existing.band_id;
                        const isFollowed = Boolean(existing.followed || p.followed || existing.isFollowed || p.isFollowed);
                        const avatar = p.avatar_url || p.avatar || p.logo_url || existing.avatar_url || existing.avatar || existing.logo_url;

                        profileMap.set(primaryKey, {
                          ...existing,
                          ...p,
                          id: mergedId,
                          band_id: mergedBandId,
                          avatar,
                          followed: isFollowed,
                          isFollowed
                        });
                      }
                    });

                    // Cross-check follow status against discoverProfiles
                    const unique = Array.from(profileMap.values()).map((p) => {
                      const pName = (p.full_name || p.name || p.band_name || p.username || '').trim().toLowerCase();
                      const matchedDiscover = (discoverProfiles || []).find((dp: any) => {
                        const dpName = (dp.full_name || dp.name || dp.band_name || dp.username || '').trim().toLowerCase();
                        return (dp.id && p.id && dp.id === p.id) || (dpName && pName && dpName === pName);
                      });
                      if (matchedDiscover?.followed) {
                        return { ...p, followed: true, isFollowed: true };
                      }
                      return p;
                    });

                    const matchingProfiles = unique.filter(p => {
                      const nameFields = [
                        p.full_name,
                        p.username,
                        p.name,
                        p.console_handle,
                        p.band_name,
                        p.business_name,
                        p.agency_name,
                        p.label_name
                      ].filter(Boolean).map(f => String(f).toLowerCase());

                      const nameCombined = nameFields.join(' ');
                      
                      // If searching for Miguel, exclude "Vortex Graphics" creative/band profile.
                      const isSearchingForMiguel = q.includes('miguel') || q.includes('goregrinder') || q.includes('goregrindsickness');
                      const isVortexProfile = nameCombined.includes('vortex graphics') || nameCombined.includes('vortex graphic');
                      if (isSearchingForMiguel && isVortexProfile) {
                        return false;
                      }

                      const role = (p.role || p.portalRole || p.type || '').toLowerCase();
                      const genre = (p.genre || p.genres || '').toString().toLowerCase();
                      const location = (p.homebase || p.city || p.location || '').toLowerCase();
                      const bio = (p.bio || p.description || '').toLowerCase();

                      const matchesName = nameFields.some(f => f.includes(q));
                      return matchesName || role.includes(q) || genre.includes(q) || location.includes(q) || bio.includes(q);
                    });

                    if (matchingProfiles.length === 0) {
                      return (
                        <div className="p-4 text-center">
                          <p className="text-xs text-zinc-500 font-medium">No matching profiles, registered bands, or entities found.</p>
                        </div>
                      );
                    }

                    const grouped: Record<string, any[]> = {};
                    matchingProfiles.forEach(p => {
                      const roleLower = String(p.role || p.portalRole || '').toLowerCase().trim();
                      const accLower = String(p.account_type || '').toLowerCase().trim();
                      const activeWsLower = String(p.active_workspace || '').toLowerCase().trim();
                      const associatedBand = String(p.bandName || p.band_name || '').trim().toLowerCase();
                      const isPersonalHumanProfile =
                        !p.isBandProfile &&
                        p.type !== 'band' &&
                        Boolean(p.full_name) &&
                        (!associatedBand || p.full_name.trim().toLowerCase() !== associatedBand);
                      const isIndustryPro =
                        accLower === 'industry_pro' ||
                        accLower === 'industry pro' ||
                        activeWsLower === 'industry_pro' ||
                        roleLower === 'industry pro' ||
                        roleLower === 'industry_pro';
                      const isLabel = !isIndustryPro && (roleLower === 'label' || Boolean(p.label_name));
                      const isPromoter = !isIndustryPro && (roleLower === 'promoter' || roleLower === 'venue' || Boolean(p.agency_name));
                      const isCreative = !isIndustryPro && (roleLower === 'creative' || Boolean(p.business_name));
                      const isBand =
                        !isIndustryPro &&
                        !isPersonalHumanProfile &&
                        (p.isBandProfile || p.type === 'band' || roleLower === 'band' || roleLower === 'artist_band' || Boolean(p.band_name || p.bandName));

                      const cat = isIndustryPro
                        ? 'Community & Scene'
                        : isLabel
                        ? 'Record Labels'
                        : isPromoter
                        ? 'Promoters & Venues'
                        : isCreative
                        ? 'Creative Media'
                        : isBand
                        ? 'Bands & Artists'
                        : 'Community & Scene';
                      if (!grouped[cat]) grouped[cat] = [];
                      grouped[cat].push(p);
                    });

                    return Object.entries(grouped).map(([catName, items], catIdx) => (
                      <div key={`cat-group-${catName}-${catIdx}`} className="mb-2 last:mb-0">
                        <div className="px-2 py-1 text-[9px] font-black uppercase text-zinc-500 tracking-wider font-mono">
                          {catName}
                        </div>
                        <div className="space-y-1 mt-1">
                          {items.map((item, itemIdx) => {
                            const displayName = item.full_name || item.band_name || item.business_name || item.agency_name || item.label_name || item.username || item.name || item.console_handle || 'Unknown Entity';
                            const displayAvatar = item.avatar_url || item.avatar || item.logo_url || item.band_logo || item.creative_avatar || item.promoter_logo || item.label_avatar;
                            const subRole = item.genre || item.homebase || item.portalRole || item.role || (catName === 'Bands & Artists' ? 'Registered Band' : 'Scene Member');

                            const uniqueKey = `search-item-${catIdx}-${item.id || ''}-${item.band_id || ''}-${item.role || item.portalRole || item.type || ''}-${itemIdx}`;

                            return (
                              <div
                                key={uniqueKey}
                                onClick={() => {
                                  useModalStore.getState().openPublicProfile({ profile: item });
                                  setGlobalSearchQuery('');
                                }}
                                className="flex items-center justify-between p-2 rounded-xl hover:bg-zinc-900 transition-all cursor-pointer group"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-xs text-white overflow-hidden shrink-0 border border-zinc-800">
                                      <HeaderAvatarImage
                                        src={displayAvatar}
                                        alt={displayName}
                                        initials={displayName.slice(0, 2).toUpperCase()}
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-white group-hover:text-rose-400 transition-colors truncate leading-tight">
                                      {displayName}
                                    </p>
                                    <p className="text-[10px] text-zinc-500 truncate leading-tight">
                                      {subRole}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleGlobalSearchFollowToggle(item.id || item.band_id, displayName);
                                  }}
                                  className={`px-2.5 py-1 text-[9px] font-black uppercase tracking-wider font-mono rounded-full border transition-all shrink-0 ${
                                    item.followed
                                      ? 'bg-purple-950/50 text-purple-400 border-purple-500/40 hover:bg-purple-900/50'
                                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700'
                                  }`}
                                >
                                  {item.followed ? 'Followed' : '+ Follow'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
