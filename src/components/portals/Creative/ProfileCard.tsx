import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  ArrowLeft,
  Edit2,
  AlertTriangle,
  Briefcase,
  Plus,
  Tag,
  Disc,
  UserCheck,
  UserPlus,
  MessageSquare,
  Shield,
  Activity,
  Camera,
  ArrowUpRight,
  Pencil,
  Check,
  Star,
  MessageCircle,
  Zap,
  Clock,
  ShieldCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Quote,
  Send,
  Layers,
  ExternalLink,
  Share2,
  Package,
} from 'lucide-react';
import { resolveProfileCardTheme } from '../../../utils/profileCardTheme';
import {
  ProfileStickyHeader,
  ProfileStatsStrip,
  ProfileHandleAndMeta,
  ProfileAnthemHeader,
  ProfileTabBar,
  copyProfileTextToClipboard,
} from '../../profile/ProfileCardChrome';
import { formatLocationDisplay } from '../../../constants/location';
import {
  useLocalePreferences,
  formatCurrency,
  formatMinorCurrency,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import { getApiEndpoint } from '../../../utils/apiConfig';
import { useUserPresence } from '../../../lib/presence';
import {
  normalizeLoadedProfile,
  getSupabase,
  executeWithSchemaResilience,
} from '../../../supabase';
import {
  CREATIVE_CARD_COLUMNS,
  CREATIVE_DETAIL_COLUMNS,
  selectProfilesSafe,
  cachedSupabaseQuery,
  fetchCachedFollowCounts,
  invalidateSupabaseQueryCache,
} from '../../../lib/supabaseQueryCache';
import { isPromoterAvatarUrl, isPromoterCoverUrl } from '../../../utils/bandProfileUtils';
import { getEmbedUrl, extractUUID } from '../../../utils/socialFeedUtils';
import {
  isProfileFollowedGlobally,
  saveFollowStateGlobally,
  FOLLOW_EVENT_NAME,
} from '../../../utils/followSyncService';
import { normalizeUuid } from '../../../utils/profileTimelineAndFollows';
import { generateDeterministicUUID } from '../../social/follows/followService';
import { createMonogramPlaceholderSvg } from '../../../utils/imageFallbacks';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
  normalizeScopeId,
} from '../../../utils/scopedStorage';
import MarqueeText from '../../MarqueeText';
import { TimelineTab } from '../../profile/TimelineTab';
import { BandcampEmbedCard } from '../../social/embeds/BandcampEmbedCard';
import { GalleryTab } from '../../profile/GalleryTab';
import { CrtTvFrame } from '../../profile/CrtTvFrame';
import { MASTER_GENRES } from '../../../constants/genres';
import { FollowersModal } from '../../social/follows/FollowersModal';
import type { PublicProfileModalProps } from '../../social/modals/PublicProfileModal';

const REVIEWS_STORAGE_BASE = 'nexus_core_user_reviews';
const TICKER_STORAGE_BASE = 'nexus_creative_ticker';
const BIO_STORAGE_BASE = 'nexus_creative_bio';
const AVATAR_STORAGE_BASE = 'nexus_creative_avatar';
const BANNER_STORAGE_BASE = 'nexus_creative_banner';
const CREATIVE_ANTHEM_STORAGE_BASE = 'nexus_creative_anthem';

const CREATIVE_ALLOWED_TABS = new Set(['timeline', 'portfolio', 'reviews', 'gallery']);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GENERIC_CREATIVE_BIOS = new Set([
  'independent creative specialist on the nexus network.',
  'independent creative specialist on the nexus network',
  'click edit to add your studio bio.',
  'no bio written yet.',
  'no bio added yet.',
]);

const CREATIVE_RESILIENT_SELECT_COLUMNS = Array.from(
  new Set(
    `${CREATIVE_DETAIL_COLUMNS}, skills, max_active_slots, turnaround_estimate, portfolio_items, gallery_items`
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
  )
);

function scrubOversizedCreativeDataUrls(row: any): any {
  if (!row || typeof row !== 'object') return row;
  const cleaned = { ...row };
  const MAX_INLINE_DATA_URL = 24_000;
  for (const field of ['avatar_url', 'banner_url', 'creative_avatar', 'creative_banner', 'cover_url']) {
    if (
      typeof cleaned[field] === 'string' &&
      cleaned[field].startsWith('data:') &&
      cleaned[field].length > MAX_INLINE_DATA_URL
    ) {
      cleaned[field] = null;
    }
  }
  return cleaned;
}

function isMissingCreativeColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('column') ||
    msg.includes('schema cache')
  );
}

function extractMissingColumnName(error: any): string | null {
  const msg = String(error?.message || '');
  const pgMatch = msg.match(/column\s+(?:[a-z0-9_]+\.)?"?([a-z0-9_]+)"?\s+does not exist/i);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgrstMatch = msg.match(/could not find the ['"]([a-z0-9_]+)['"] column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  return null;
}

async function selectCreativeRecordSafe(
  buildQuery: (columns: string) => PromiseLike<{ data: any; error: any }>
): Promise<{ data: any | null; error: any }> {
  let activeCols = [...CREATIVE_RESILIENT_SELECT_COLUMNS];
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = await buildQuery(activeCols.join(', '));
    if (!result?.error) {
      return { data: scrubOversizedCreativeDataUrls(result?.data || null), error: null };
    }
    if (!isMissingCreativeColumnError(result.error)) {
      return { data: null, error: result.error };
    }
    const missingCol = extractMissingColumnName(result.error);
    if (missingCol && activeCols.includes(missingCol)) {
      activeCols = activeCols.filter((c) => c !== missingCol);
      if (activeCols.length > 0) continue;
    }
    break;
  }

  // Fallback to CREATIVE_CARD_COLUMNS, then single-row '*'
  let fallback = await buildQuery(CREATIVE_CARD_COLUMNS);
  if (fallback?.error && isMissingCreativeColumnError(fallback.error)) {
    fallback = await buildQuery('*');
  }
  return {
    data: scrubOversizedCreativeDataUrls(fallback?.data || null),
    error: fallback?.error || null,
  };
}

function normalizeCreativeReviewEntry(raw: any): any {
  const numericRating = Number(raw?.rating ?? raw?.score ?? 5);
  const clampedRating = Number.isFinite(numericRating)
    ? Math.max(1, Math.min(5, Math.round(numericRating)))
    : 5;
  const resolvedAuthor =
    String(raw?.author || raw?.name || 'Verified Client').trim() || 'Verified Client';
  return {
    ...raw,
    id: raw?.id || `rev-${Date.now()}`,
    author: resolvedAuthor,
    name: resolvedAuthor,
    group: raw?.group || '',
    role: raw?.role || 'Verified Client',
    rating: clampedRating,
    score: clampedRating,
    text: raw?.text || raw?.comment || '',
    date: raw?.date || '',
  };
}

function isValidHttpOrDataImage(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.includes('unsplash.com')) return false;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image') ||
    trimmed.startsWith('/')
  );
}

/**
 * Wraps a Creative record lookup inside cachedSupabaseQuery using a sentinel object
 * so null misses are cached for 30s and do not trigger repeated 6-query waterfalls.
 */
export async function fetchCreativeRecordWithMissCache(
  lookupKey: string,
  fetcher: () => Promise<any>,
  ttlMs = 30_000
): Promise<any> {
  if (!lookupKey) return null;
  const wrapped = await cachedSupabaseQuery(
    `creatives:detail:${lookupKey}`,
    async () => {
      const record = await fetcher();
      return { __miss: !record, record: record || null };
    },
    ttlMs,
    (val) => Boolean(val && typeof val === 'object' && '__miss' in val)
  );
  return wrapped?.record ?? null;
}

const SKILL_BADGE_MAP: Record<string, { label: string; classes: string }> = {
  LOGO_ART: {
    label: 'Logo Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  ALBUM_ARTWORK: {
    label: 'Cover Artist',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  LAYOUT_DESIGN: {
    label: 'Layout Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  GRAPHIC_DESIGN: {
    label: 'Graphic Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  MERCHANDISE_DESIGN: {
    label: 'Merch Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  MERCH_DESIGN: {
    label: 'Merch Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  TYPOGRAPHY_LETTERING: {
    label: 'Typography & Lettering',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  ANIMATION_MOTION: {
    label: 'Motion Designer',
    classes: 'bg-pink-950/65 border border-pink-500/40 text-pink-200',
  },
  '3D_RENDERING': {
    label: '3D Artist',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  MIX_MASTER: {
    label: 'Sound Engineer',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  FOH_SOUND: {
    label: 'FOH Sound Engineer',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  SYSTEM_MONITOR_TECH: {
    label: 'System & Monitor Tech',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  PHOTOGRAPHY: {
    label: 'Photographer',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  VIDEO_PRODUCTION: {
    label: 'Video Producer',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  MUSIC_VIDEO_DIRECTOR: {
    label: 'Music Video Director',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  TOUR_MANAGEMENT: {
    label: 'Tour Manager',
    classes: 'bg-zinc-900/90 border border-zinc-700 text-zinc-200',
  },
  SESSION_MUSICIAN: {
    label: 'Session Musician',
    classes: 'bg-zinc-900/90 border border-zinc-700 text-zinc-200',
  },
  LIGHTING_DIRECTOR: {
    label: 'Lighting Director',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  STAGE_DESIGN: {
    label: 'Stage Designer',
    classes: 'bg-zinc-900/90 border border-pink-500/30 text-pink-200',
  },
  BOOKING_AGENT: {
    label: 'Booking Agent',
    classes: 'bg-zinc-900/90 border border-zinc-700 text-zinc-200',
  },
};

export const ProfileCard: React.FC<PublicProfileModalProps> = ({
  selectedUserProfile,
  setSelectedUserProfile,
  onBackProfile,
  targetProfile,
  userProfile,
  setUserProfile,
  portalRole = 'creative',
  profileActiveTab,
  setProfileActiveTab,
  triggerPictureViewer,
  triggerNotification,
  allProfiles = [],
  handleFollowProfile,
  setViewingFollowersOrFollowing,
  openFloatingChat,
  setLeftDrawerOpen,
  setDrawerCurrentView,
  setShowReportModal,
  profileBlurb,
  setProfileBlurb,
  saveProfileData,
  labelRosterTicker = '',
  profilePrimaryGenres = [],
  profileMicroGenres = [],
  profileGenres = [],
  profileTopSongArtist,
  setProfileTopSongArtist,
  profileTopSongTitle,
  setProfileTopSongTitle,
  setProfileFavoriteSong,
  setProfileTopSongUrl,
  setSelectedGalleryItem,
  getProfileForUser,
  supabase,
  liveProfileStats,
  setLiveProfileStats,
  feed,
}) => {
  const baseTarget = selectedUserProfile || targetProfile;

  const [internalFollowsModal, setInternalFollowsModal] = React.useState<
    'followers' | 'following' | null
  >(null);
  const [fetchedProfileData, setFetchedProfileData] = React.useState<any>(null);
  const [fetchedCreativeData, setFetchedCreativeData] = React.useState<any>(null);
  const [isCreativeDataLoading, setIsCreativeDataLoading] = React.useState(false);
  const [creativeLoadError, setCreativeLoadError] = React.useState<string | null>(null);
  const [creativeRetryNonce, setCreativeRetryNonce] = React.useState(0);
  const [creativeFollowStats, setCreativeFollowStats] = React.useState<{
    followers: number;
    following: number;
    isFollowedByMe?: boolean;
  }>({ followers: 0, following: 0 });
  const [creativeBioDraft, setCreativeBioDraft] = React.useState<string>('');
  const [isEditingBio, setIsEditingBio] = React.useState(false);
  const [isEditingTopSong, setIsEditingTopSong] = React.useState(false);
  const [isEditingTicker, setIsEditingTicker] = React.useState(false);
  const [showStickyHeader, setShowStickyHeader] = React.useState(false);
  const [copiedShare, setCopiedShare] = React.useState(false);

  const isTargetSelf = Boolean(
    selectedUserProfile?.isYou ||
      baseTarget?.isYou ||
      (userProfile?.id &&
        (String(selectedUserProfile?.user_id || '').toLowerCase() ===
          String(userProfile.id).toLowerCase() ||
          String(baseTarget?.user_id || '').toLowerCase() ===
            String(userProfile.id).toLowerCase() ||
          String(selectedUserProfile?.id || '').toLowerCase() ===
            String(userProfile.id).toLowerCase() ||
          String(baseTarget?.id || '').toLowerCase() === String(userProfile.id).toLowerCase() ||
          (fetchedCreativeData?.creator_id &&
            String(fetchedCreativeData.creator_id).toLowerCase() ===
              String(userProfile.id).toLowerCase()) ||
          (fetchedCreativeData?.user_id &&
            String(fetchedCreativeData.user_id).toLowerCase() ===
              String(userProfile.id).toLowerCase()))) ||
      (userProfile?.email &&
        (String(selectedUserProfile?.email || '').toLowerCase() ===
          String(userProfile.email).toLowerCase() ||
          String(baseTarget?.email || '').toLowerCase() ===
            String(userProfile.email).toLowerCase()))
  );

  // Merge creative_metadata in ascending priority (fresh Supabase profile row wins over stale props)
  const creativeMetaSource = React.useMemo<Record<string, any>>(() => {
    const fromSelfUser =
      isTargetSelf && userProfile?.creative_metadata && typeof userProfile.creative_metadata === 'object'
        ? userProfile.creative_metadata
        : {};
    const fromTarget =
      baseTarget?.creative_metadata && typeof baseTarget.creative_metadata === 'object'
        ? baseTarget.creative_metadata
        : {};
    const fromFetched =
      fetchedProfileData?.creative_metadata &&
      typeof fetchedProfileData.creative_metadata === 'object'
        ? fetchedProfileData.creative_metadata
        : {};
    return {
      ...fromSelfUser,
      ...fromTarget,
      ...fromFetched,
    };
  }, [isTargetSelf, userProfile?.creative_metadata, baseTarget?.creative_metadata, fetchedProfileData?.creative_metadata]);

  // Personal owner UUID (NEVER used as the Creative page's follow target!)
  const personalUserUuid = React.useMemo<string | null>(() => {
    const candidates = [
      isTargetSelf ? userProfile?.id : null,
      fetchedProfileData?.id,
      selectedUserProfile?.user_id,
      baseTarget?.user_id,
      fetchedCreativeData?.creator_id,
      fetchedCreativeData?.user_id,
    ];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    return null;
  }, [
    isTargetSelf,
    userProfile?.id,
    fetchedProfileData?.id,
    selectedUserProfile?.user_id,
    baseTarget?.user_id,
    fetchedCreativeData?.creator_id,
    fetchedCreativeData?.user_id,
  ]);

  // Real Creative entity UUID (strictly distinct from personalUserUuid)
  const creativeEntityUuid = React.useMemo<string | null>(() => {
    const candidates = [
      fetchedCreativeData?.id,
      selectedUserProfile?.creative_id,
      selectedUserProfile?.registered_creative_id,
      targetProfile?.creative_id,
      fetchedProfileData?.creative_id,
      creativeMetaSource?.id,
      creativeMetaSource?.creative_id,
      isTargetSelf ? (userProfile as any)?.creative_id : null,
      isTargetSelf ? (userProfile as any)?.registered_creative_id : null,
      selectedUserProfile?.raw_id,
      selectedUserProfile?.id,
      targetProfile?.id,
    ];
    for (const c of candidates) {
      const uid = normalizeUuid(c);
      if (uid && uid !== personalUserUuid) return uid;
    }
    return null;
  }, [
    fetchedCreativeData?.id,
    selectedUserProfile?.creative_id,
    selectedUserProfile?.registered_creative_id,
    selectedUserProfile?.raw_id,
    selectedUserProfile?.id,
    targetProfile?.creative_id,
    targetProfile?.id,
    fetchedProfileData?.creative_id,
    creativeMetaSource?.id,
    creativeMetaSource?.creative_id,
    isTargetSelf,
    (userProfile as any)?.creative_id,
    (userProfile as any)?.registered_creative_id,
    personalUserUuid,
  ]);

  const creativeCardScopeId = React.useMemo(() => {
    const seed =
      creativeEntityUuid ||
      selectedUserProfile?.creative_handle ||
      fetchedCreativeData?.creative_handle ||
      selectedUserProfile?.business_name ||
      fetchedCreativeData?.business_name ||
      selectedUserProfile?.name ||
      personalUserUuid ||
      'creative';
    return normalizeScopeId(String(seed));
  }, [
    creativeEntityUuid,
    selectedUserProfile?.creative_handle,
    fetchedCreativeData?.creative_handle,
    selectedUserProfile?.business_name,
    fetchedCreativeData?.business_name,
    selectedUserProfile?.name,
    personalUserUuid,
  ]);

  // Isolated Creative follow target UUID: ALWAYS distinct from personal Industry Pro UUID
  const creativeFollowTargetUuid = React.useMemo<string | null>(() => {
    if (creativeEntityUuid) return creativeEntityUuid;
    const seed =
      personalUserUuid ||
      selectedUserProfile?.creative_handle ||
      selectedUserProfile?.business_name ||
      selectedUserProfile?.name ||
      targetProfile?.name ||
      '';
    if (!seed) return null;
    return generateDeterministicUUID(`creative-page-${String(seed).toLowerCase().trim()}`);
  }, [
    creativeEntityUuid,
    personalUserUuid,
    selectedUserProfile?.creative_handle,
    selectedUserProfile?.business_name,
    selectedUserProfile?.name,
    targetProfile?.name,
  ]);

  const targetScopeId = creativeCardScopeId;

  const [isAddingPublicReview, setIsAddingPublicReview] = React.useState(false);
  const [publicReviewName, setPublicReviewName] = React.useState('');
  const [publicReviewGroup, setPublicReviewGroup] = React.useState('');
  const [publicReviewScore, setPublicReviewScore] = React.useState(5);
  const [publicReviewText, setPublicReviewText] = React.useState('');
  const [testimonialIndex, setTestimonialIndex] = React.useState(0);

  const localePrefs = useLocalePreferences(null, userProfile);
  const profileCurrency = normalizeCurrencyCode(
    (targetProfile as any)?.currency ||
      (selectedUserProfile as any)?.currency ||
      localePrefs.currency
  );

  const commissionBudgetOptions = React.useMemo(() => {
    const fmt = (n: number) => formatCurrency(n, profileCurrency, { maximumFractionDigits: 0 });
    return [
      { value: `Under ${fmt(300)}`, label: `Under ${fmt(300)} (Single asset / stills)` },
      { value: `${fmt(300)} – ${fmt(700)}`, label: `${fmt(300)} – ${fmt(700)} (Merch / Logo)` },
      { value: `${fmt(500)} – ${fmt(1000)}`, label: `${fmt(500)} – ${fmt(1000)} (Album Gatefold)` },
      {
        value: `${fmt(1000)} – ${fmt(2500)}`,
        label: `${fmt(1000)} – ${fmt(2500)} (Full Campaign / Package)`,
      },
      { value: `${fmt(2500)}+`, label: `${fmt(2500)}+ (Label Multi-Release)` },
    ];
  }, [profileCurrency]);

  const [showCommissionModal, setShowCommissionModal] = React.useState(false);
  const [commissionService, setCommissionService] = React.useState('Album Art & Gatefold Vinyl');
  const [commissionTimeline, setCommissionTimeline] = React.useState('Standard (7–10 Days)');
  const [commissionBudget, setCommissionBudget] = React.useState(commissionBudgetOptions[2].value);
  const [commissionBrief, setCommissionBrief] = React.useState('');
  const [activePackages, setActivePackages] = React.useState<any[]>([]);
  const [isPackagesLoading, setIsPackagesLoading] = React.useState(false);
  const [packagesLoadError, setPackagesLoadError] = React.useState<string | null>(null);
  const [packagesRetryNonce, setPackagesRetryNonce] = React.useState(0);
  const [selectedBookingPackage, setSelectedBookingPackage] = React.useState<any | null>(null);

  React.useEffect(() => {
    setShowStickyHeader(false);
    setCopiedShare(false);
    setSelectedBookingPackage(null);
  }, [selectedUserProfile?.id]);

  React.useEffect(() => {
    if (
      !selectedBookingPackage &&
      !commissionBudgetOptions.some((opt) => opt.value === commissionBudget)
    ) {
      setCommissionBudget(commissionBudgetOptions[2].value);
    }
  }, [commissionBudgetOptions, commissionBudget, selectedBookingPackage]);

  const reviewsScopeId = selectedUserProfile?.id || userProfile?.id || null;
  const [publicReviewsList, setPublicReviewsList] = React.useState<any[]>(() => {
    try {
      const stored = readScopedStorageItem(REVIEWS_STORAGE_BASE, reviewsScopeId);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((r: any) => !['rev-sample-1', 'rev-sample-2', 'rev-sample-3'].includes(r?.id))
            .map(normalizeCreativeReviewEntry);
        }
      }
    } catch (_) {}
    return [];
  });

  React.useEffect(() => {
    try {
      const stored = readScopedStorageItem(REVIEWS_STORAGE_BASE, reviewsScopeId);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setPublicReviewsList(
            parsed
              .filter(
                (r: any) => !['rev-sample-1', 'rev-sample-2', 'rev-sample-3'].includes(r?.id)
              )
              .map(normalizeCreativeReviewEntry)
          );
          return;
        }
      }
    } catch (_) {}
    setPublicReviewsList([]);
  }, [reviewsScopeId]);

  const [tickerUpdateText, setTickerUpdateText] = React.useState<string>(() => {
    const stored = readScopedStorageItem(TICKER_STORAGE_BASE, targetScopeId);
    if (stored && stored.trim()) return stored.trim();
    const ticker =
      creativeMetaSource?.live_update_ticker ||
      creativeMetaSource?.broadcast_bulletin ||
      creativeMetaSource?.quick_broadcast ||
      selectedUserProfile?.live_update_ticker ||
      selectedUserProfile?.broadcast_bulletin ||
      selectedUserProfile?.initial_broadcast_bulletin ||
      selectedUserProfile?.inital_broadcast_bulletin ||
      selectedUserProfile?.quick_broadcast ||
      '';
    return typeof ticker === 'string' && ticker.trim() ? ticker.trim() : 'No updates posted yet';
  });

  React.useEffect(() => {
    if (isEditingTicker) return;
    const stored = readScopedStorageItem(TICKER_STORAGE_BASE, targetScopeId);
    const currentTicker =
      fetchedCreativeData?.live_update_ticker ||
      fetchedCreativeData?.broadcast_bulletin ||
      fetchedCreativeData?.initial_broadcast_bulletin ||
      fetchedCreativeData?.inital_broadcast_bulletin ||
      fetchedCreativeData?.quick_broadcast ||
      creativeMetaSource?.live_update_ticker ||
      creativeMetaSource?.broadcast_bulletin ||
      creativeMetaSource?.quick_broadcast ||
      selectedUserProfile?.live_update_ticker ||
      selectedUserProfile?.broadcast_bulletin ||
      selectedUserProfile?.initial_broadcast_bulletin ||
      selectedUserProfile?.inital_broadcast_bulletin ||
      selectedUserProfile?.quick_broadcast ||
      '';
    const nextTicker =
      (typeof currentTicker === 'string' && currentTicker.trim()) ||
      (stored && stored.trim()) ||
      'No updates posted yet';
    setTickerUpdateText((prev) => (prev === nextTicker ? prev : nextTicker));
  }, [
    targetScopeId,
    isEditingTicker,
    fetchedCreativeData?.live_update_ticker,
    fetchedCreativeData?.broadcast_bulletin,
    fetchedCreativeData?.initial_broadcast_bulletin,
    fetchedCreativeData?.inital_broadcast_bulletin,
    fetchedCreativeData?.quick_broadcast,
    creativeMetaSource?.live_update_ticker,
    creativeMetaSource?.broadcast_bulletin,
    creativeMetaSource?.quick_broadcast,
    selectedUserProfile?.live_update_ticker,
    selectedUserProfile?.broadcast_bulletin,
    selectedUserProfile?.initial_broadcast_bulletin,
    selectedUserProfile?.inital_broadcast_bulletin,
    selectedUserProfile?.quick_broadcast,
  ]);

  // Isolated Creative Highlight Track (NEVER falls back to personal Industry Pro top_song_*)
  const personalSongUrl = String(
    fetchedProfileData?.top_song_url ||
      (isTargetSelf ? (userProfile as any)?.top_song_url : '') ||
      ''
  ).trim();

  const resolveAtomicCreativeAnthem = React.useCallback((): {
    url: string;
    artist: string;
    title: string;
  } => {
    const cleanStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

    // 1. Live Supabase `creatives` row
    const dbUrl = cleanStr(
      fetchedCreativeData?.top_song_url ||
        fetchedCreativeData?.highlight_track_url ||
        fetchedCreativeData?.featured_youtube_url ||
        fetchedCreativeData?.featured_video_url
    );
    const dbArtist = cleanStr(
      fetchedCreativeData?.top_song_artist || fetchedCreativeData?.highlight_track_artist
    );
    const dbTitle = cleanStr(
      fetchedCreativeData?.top_song_title || fetchedCreativeData?.highlight_track_title
    );
    if (dbUrl || dbArtist || dbTitle) {
      return { url: dbUrl, artist: dbArtist, title: dbTitle };
    }

    // 2. Live Supabase `profiles.creative_metadata` / creative_metadata prop
    const metaUrl = cleanStr(
      creativeMetaSource?.top_song_url ||
        creativeMetaSource?.highlight_track_url ||
        creativeMetaSource?.featured_youtube_url ||
        creativeMetaSource?.featured_video_url
    );
    const metaArtist = cleanStr(
      creativeMetaSource?.top_song_artist || creativeMetaSource?.highlight_track_artist
    );
    const metaTitle = cleanStr(
      creativeMetaSource?.top_song_title || creativeMetaSource?.highlight_track_title
    );
    if (metaUrl || metaArtist || metaTitle) {
      return { url: metaUrl, artist: metaArtist, title: metaTitle };
    }

    // 3. Scoped local cache for this Creative entity
    try {
      const rawStored = readScopedStorageItem(CREATIVE_ANTHEM_STORAGE_BASE, creativeCardScopeId);
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        const sUrl = cleanStr(parsed?.url);
        const sArtist = cleanStr(parsed?.artist);
        const sTitle = cleanStr(parsed?.title);
        if (sUrl || sArtist || sTitle) {
          return { url: sUrl, artist: sArtist, title: sTitle };
        }
      }
    } catch (_) {}

    // 4. Explicit Creative highlight fields on target prop ONLY if not leaking personal profile's song
    const propHighlightUrl = cleanStr(
      baseTarget?.highlight_track_url ||
        (baseTarget?.top_song_url &&
        cleanStr(baseTarget.top_song_url) !== personalSongUrl
          ? baseTarget.top_song_url
          : '')
    );
    const propHighlightArtist = cleanStr(
      baseTarget?.highlight_track_artist ||
        (propHighlightUrl ? baseTarget?.top_song_artist : '')
    );
    const propHighlightTitle = cleanStr(
      baseTarget?.highlight_track_title ||
        (propHighlightUrl ? baseTarget?.top_song_title : '')
    );
    if (propHighlightUrl || propHighlightArtist || propHighlightTitle) {
      return {
        url: propHighlightUrl,
        artist: propHighlightArtist,
        title: propHighlightTitle,
      };
    }

    return { url: '', artist: '', title: '' };
  }, [
    fetchedCreativeData?.top_song_url,
    fetchedCreativeData?.highlight_track_url,
    fetchedCreativeData?.featured_youtube_url,
    fetchedCreativeData?.featured_video_url,
    fetchedCreativeData?.top_song_artist,
    fetchedCreativeData?.highlight_track_artist,
    fetchedCreativeData?.top_song_title,
    fetchedCreativeData?.highlight_track_title,
    creativeMetaSource?.top_song_url,
    creativeMetaSource?.highlight_track_url,
    creativeMetaSource?.featured_youtube_url,
    creativeMetaSource?.featured_video_url,
    creativeMetaSource?.top_song_artist,
    creativeMetaSource?.highlight_track_artist,
    creativeMetaSource?.top_song_title,
    creativeMetaSource?.highlight_track_title,
    creativeCardScopeId,
    baseTarget?.highlight_track_url,
    baseTarget?.highlight_track_artist,
    baseTarget?.highlight_track_title,
    baseTarget?.top_song_url,
    baseTarget?.top_song_artist,
    baseTarget?.top_song_title,
    personalSongUrl,
  ]);

  const [creativeAnthem, setCreativeAnthem] = React.useState<{
    url: string;
    artist: string;
    title: string;
  }>(() => resolveAtomicCreativeAnthem());

  React.useEffect(() => {
    if (isEditingTopSong) return;
    const next = resolveAtomicCreativeAnthem();
    setCreativeAnthem((prev) =>
      prev.url === next.url && prev.artist === next.artist && prev.title === next.title ? prev : next
    );
  }, [resolveAtomicCreativeAnthem, isEditingTopSong]);

  // Hydrate live Creative + Profile records from Supabase (strictly schema-resilient & isolated)
  React.useEffect(() => {
    let isMounted = true;
    setFetchedProfileData(null);
    setFetchedCreativeData(null);
    setIsCreativeDataLoading(true);
    setCreativeLoadError(null);

    async function loadCreativeProfileFromSupabase() {
      const base = selectedUserProfile || targetProfile;
      if (!base) {
        if (isMounted) setIsCreativeDataLoading(false);
        return;
      }

      const sb = supabase || getSupabase();
      if (!sb) {
        if (isMounted) setIsCreativeDataLoading(false);
        return;
      }

      const selfHint = Boolean(
        base?.isYou ||
          selectedUserProfile?.isYou ||
          (userProfile?.id &&
            (String(base?.user_id || '') === String(userProfile.id) ||
              String(base?.id || '') === String(userProfile.id)))
      );

      const targetId = base?.id || selectedUserProfile?.id || targetProfile?.id;
      const ownerUserIdHint =
        base?.user_id ||
        selectedUserProfile?.user_id ||
        (selfHint ? userProfile?.id : null) ||
        base?.creator_id ||
        targetId;
      const targetCreativeId =
        (base as any)?.creative_id ||
        (selectedUserProfile as any)?.creative_id ||
        (base as any)?.registered_creative_id ||
        (selfHint
          ? (userProfile as any)?.creative_id ||
            (userProfile as any)?.registered_creative_id ||
            (userProfile as any)?.creative_metadata?.id
          : null);
      const targetEmail = base?.email || selectedUserProfile?.email || (selfHint ? userProfile?.email : null);
      const targetHandle =
        base?.creative_handle ||
        base?.console_handle ||
        base?.handle ||
        base?.username ||
        selectedUserProfile?.console_handle;
      const targetName =
        (base as any)?.business_name ||
        (base as any)?.creative_name ||
        base?.full_name ||
        base?.name ||
        selectedUserProfile?.name;
      const validUUID = targetId ? extractUUID(targetId) : null;
      const validOwnerUserUUID = ownerUserIdHint ? extractUUID(ownerUserIdHint) : validUUID;
      let validCreativeUUID = targetCreativeId ? extractUUID(targetCreativeId) : null;

      // 1. Fetch base profile from 'profiles' (for creative_metadata & creative_id only; NEVER mutate personal top_song_* or blurb)
      let normProfRecord: any = null;
      try {
        const profileCacheKey =
          validOwnerUserUUID ||
          targetEmail?.trim()?.toLowerCase() ||
          targetHandle?.trim()?.toLowerCase() ||
          targetName?.trim()?.toLowerCase() ||
          '';

        const profRecord: any = profileCacheKey
          ? await cachedSupabaseQuery(
              `profile:detail:${profileCacheKey}`,
              async () => {
                let found: any = null;
                if (validOwnerUserUUID) {
                  const { data } = await selectProfilesSafe((cols) =>
                    sb.from('profiles').select(cols).eq('id', validOwnerUserUUID).maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && targetEmail) {
                  const { data } = await selectProfilesSafe((cols) =>
                    sb
                      .from('profiles')
                      .select(cols)
                      .ilike('email', targetEmail.trim())
                      .limit(1)
                      .maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && targetHandle) {
                  const cleanHandle = String(targetHandle).replace(/^@+/, '').trim();
                  if (cleanHandle) {
                    const { data } = await selectProfilesSafe((cols) =>
                      sb
                        .from('profiles')
                        .select(cols)
                        .ilike('console_handle', cleanHandle)
                        .limit(1)
                        .maybeSingle()
                    );
                    if (data) found = data;
                  }
                }
                if (!found && targetName) {
                  const { data } = await selectProfilesSafe((cols) =>
                    sb
                      .from('profiles')
                      .select(cols)
                      .or(
                        `full_name.ilike.%${String(targetName).trim()}%,console_handle.ilike.%${String(targetName).trim()}%`
                      )
                      .limit(1)
                      .maybeSingle()
                  );
                  if (data) found = data;
                }
                return found;
              },
              60_000,
              (val) => Boolean(val)
            )
          : null;

        if (isMounted && profRecord) {
          normProfRecord = normalizeLoadedProfile(profRecord);
          setFetchedProfileData(normProfRecord);
          if (!validCreativeUUID) {
            validCreativeUUID =
              extractUUID(normProfRecord?.creative_id) ||
              extractUUID(normProfRecord?.creative_metadata?.id) ||
              extractUUID(normProfRecord?.creative_metadata?.creative_id) ||
              null;
          }
        }
      } catch (_) {}

      // 2. Fetch Creative record from 'creatives' with automatic missing-column resilience
      try {
        const ownerLookupUuid = extractUUID(normProfRecord?.id) || validOwnerUserUUID || validUUID;
        const creativeLookupKey =
          validCreativeUUID || ownerLookupUuid || targetName?.trim()?.toLowerCase() || '';

        const creativeRecord: any = creativeLookupKey
          ? await fetchCreativeRecordWithMissCache(
              creativeLookupKey,
              async () => {
                let found: any = null;
                if (validCreativeUUID) {
                  const { data } = await selectCreativeRecordSafe((cols) =>
                    sb.from('creatives').select(cols).eq('id', validCreativeUUID).maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && validUUID && validUUID !== validCreativeUUID) {
                  const { data } = await selectCreativeRecordSafe((cols) =>
                    sb.from('creatives').select(cols).eq('id', validUUID).maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && ownerLookupUuid) {
                  const { data } = await selectCreativeRecordSafe((cols) =>
                    sb
                      .from('creatives')
                      .select(cols)
                      .eq('creator_id', ownerLookupUuid)
                      .limit(1)
                      .maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && ownerLookupUuid) {
                  const { data } = await selectCreativeRecordSafe((cols) =>
                    sb
                      .from('creatives')
                      .select(cols)
                      .eq('user_id', ownerLookupUuid)
                      .limit(1)
                      .maybeSingle()
                  );
                  if (data) found = data;
                }
                if (!found && targetHandle) {
                  const cleanHandle = String(targetHandle).replace(/^@+/, '').trim();
                  if (cleanHandle) {
                    const { data } = await selectCreativeRecordSafe((cols) =>
                      sb
                        .from('creatives')
                        .select(cols)
                        .ilike('creative_handle', cleanHandle)
                        .limit(1)
                        .maybeSingle()
                    );
                    if (data) found = data;
                  }
                }
                if (!found && targetName) {
                  const cleanName = String(targetName).trim();
                  const { data } = await selectCreativeRecordSafe((cols) =>
                    sb
                      .from('creatives')
                      .select(cols)
                      .or(`business_name.ilike.%${cleanName}%,creative_handle.ilike.%${cleanName}%`)
                      .limit(1)
                      .maybeSingle()
                  );
                  if (data) found = data;
                }
                return found;
              },
              30_000
            )
          : null;

        if (isMounted) {
          if (creativeRecord) {
            setFetchedCreativeData(creativeRecord);
          }
          setIsCreativeDataLoading(false);
        }
      } catch (cErr) {
        console.warn('Could not fetch creative data from creatives table:', cErr);
        if (isMounted) {
          setIsCreativeDataLoading(false);
          setCreativeLoadError('Could not load creative studio details.');
        }
      }
    }

    loadCreativeProfileFromSupabase();
    return () => {
      isMounted = false;
    };
  }, [
    selectedUserProfile?.id,
    selectedUserProfile?.user_id,
    selectedUserProfile?.creative_id,
    selectedUserProfile?.email,
    selectedUserProfile?.console_handle,
    selectedUserProfile?.name,
    targetProfile?.id,
    targetProfile?.creative_id,
    targetProfile?.name,
    userProfile?.id,
    supabase,
    creativeRetryNonce,
  ]);

  // Isolated Creative Follow Stats (strictly queried by creativeFollowTargetUuid, NEVER personal Industry Pro counts)
  React.useEffect(() => {
    let cancelled = false;
    setCreativeFollowStats({ followers: 0, following: 0 });

    const sb = supabase || getSupabase();
    if (!sb || !creativeFollowTargetUuid) return;

    const loadCreativeFollows = async () => {
      try {
        const counts = await fetchCachedFollowCounts(sb, creativeFollowTargetUuid);
        let isFollowedByMe: boolean | undefined = undefined;
        const viewerUuid = normalizeUuid(userProfile?.id);
        if (viewerUuid && !isTargetSelf) {
          const { data: followRow } = await sb
            .from('follows')
            .select('id')
            .eq('follower_id', viewerUuid)
            .eq('following_id', creativeFollowTargetUuid)
            .limit(1)
            .maybeSingle();
          isFollowedByMe = Boolean(followRow);
        }
        if (!cancelled) {
          setCreativeFollowStats({
            followers: counts?.followers ?? 0,
            following: counts?.following ?? 0,
            isFollowedByMe,
          });
          setSelectedUserProfile((prev: any) => {
            if (!prev) return prev;
            const needsSync =
              prev.creative_id !== creativeFollowTargetUuid ||
              prev.followersCount !== (counts?.followers ?? 0) ||
              prev.followingCount !== (counts?.following ?? 0) ||
              (isFollowedByMe !== undefined && prev.isFollowed !== isFollowedByMe);
            if (!needsSync) return prev;
            return {
              ...prev,
              creative_id: creativeFollowTargetUuid,
              followersCount: counts?.followers ?? 0,
              followers: counts?.followers ?? 0,
              followingCount: counts?.following ?? 0,
              following: counts?.following ?? 0,
              ...(isFollowedByMe !== undefined ? { isFollowed: isFollowedByMe } : {}),
            };
          });
        }
      } catch (_) {}
    };

    loadCreativeFollows();
    return () => {
      cancelled = true;
    };
  }, [creativeFollowTargetUuid, userProfile?.id, isTargetSelf, supabase]);

  // Fetch active fixed-scope Service Packages for this creative profile
  React.useEffect(() => {
    if (!selectedUserProfile) {
      setActivePackages([]);
      return;
    }

    const candidateCreativeId =
      extractUUID(fetchedCreativeData?.id) ||
      extractUUID(selectedUserProfile?.creative_id) ||
      extractUUID(targetProfile?.creative_id) ||
      null;
    const candidateOwnerUserId =
      extractUUID(fetchedCreativeData?.creator_id) ||
      extractUUID(fetchedCreativeData?.user_id) ||
      extractUUID(fetchedProfileData?.id) ||
      extractUUID(selectedUserProfile?.id) ||
      extractUUID(targetProfile?.id) ||
      null;

    if (!candidateCreativeId && !candidateOwnerUserId) {
      setActivePackages([]);
      return;
    }

    let cancelled = false;

    const loadActivePackages = async () => {
      const normalizeRows = (rows: any[]): any[] => {
        const seen = new Set<string>();
        const out: any[] = [];
        for (const row of rows || []) {
          if (!row || row.is_active === false) continue;
          const id = String(row.id || `${row.title || 'pkg'}-${row.price_cents || 0}`);
          if (seen.has(id)) continue;
          seen.add(id);
          out.push(row);
        }
        return out.slice(0, 6);
      };

      setIsPackagesLoading(true);
      setPackagesLoadError(null);
      try {
        let loaded: any[] = [];

        if (candidateCreativeId) {
          try {
            const resp = await fetch(
              `${getApiEndpoint('/api/creative-packages')}?creativeId=${encodeURIComponent(
                candidateCreativeId
              )}`
            );
            if (resp.ok) {
              const payload = await resp.json();
              if (Array.isArray(payload?.packages)) {
                loaded = normalizeRows(payload.packages);
              }
            }
          } catch (_) {}
        }

        if (loaded.length === 0) {
          const sb = supabase || getSupabase();
          if (sb) {
            const orParts: string[] = [];
            if (candidateCreativeId) {
              orParts.push(`creative_id.eq.${candidateCreativeId}`);
            }
            if (candidateOwnerUserId) {
              orParts.push(`owner_user_id.eq.${candidateOwnerUserId}`);
              if (candidateOwnerUserId !== candidateCreativeId) {
                orParts.push(`creative_id.eq.${candidateOwnerUserId}`);
              }
            }
            if (orParts.length > 0) {
              const orExpr = orParts.join(',');
              const data = await cachedSupabaseQuery(
                `creatives:packages:${orExpr}`,
                async () => {
                  const res = await sb
                    .from('creative_service_packages')
                    .select(
                      'id, creative_id, owner_user_id, title, category, description, price_cents, currency, turnaround_days, revisions_included, is_active'
                    )
                    .eq('is_active', true)
                    .or(orExpr)
                    .order('created_at', { ascending: false })
                    .limit(6);
                  if (res.error) throw res.error;
                  return Array.isArray(res.data) ? res.data : [];
                },
                30_000,
                (val) => Array.isArray(val)
              );
              if (Array.isArray(data)) {
                loaded = normalizeRows(data);
              }
            }
          }
        }

        if (!cancelled) {
          setActivePackages(loaded);
          setIsPackagesLoading(false);
        }
      } catch (_) {
        if (!cancelled) {
          setActivePackages([]);
          setIsPackagesLoading(false);
          setPackagesLoadError('Could not load service packages.');
        }
      }
    };

    loadActivePackages();
    return () => {
      cancelled = true;
    };
  }, [
    selectedUserProfile?.id,
    selectedUserProfile?.creative_id,
    targetProfile?.id,
    targetProfile?.creative_id,
    fetchedCreativeData?.id,
    fetchedCreativeData?.creator_id,
    fetchedCreativeData?.user_id,
    fetchedProfileData?.id,
    supabase,
    packagesRetryNonce,
  ]);

  // Sync follow state globally across all components (scoped strictly to Creative entity UUID)
  React.useEffect(() => {
    if (!selectedUserProfile || !creativeFollowTargetUuid) return;
    const handleGlobalFollowUpdate = () => {
      if (!selectedUserProfile || !creativeFollowTargetUuid) return;
      const creativeFollowObj = {
        id: creativeFollowTargetUuid,
        creative_id: creativeFollowTargetUuid,
        type: 'creative',
        role: 'Creative',
        name:
          fetchedCreativeData?.business_name ||
          selectedUserProfile?.business_name ||
          selectedUserProfile?.name,
      };
      const isFollowedNow = isProfileFollowedGlobally(creativeFollowObj);
      setCreativeFollowStats((prev) =>
        prev.isFollowedByMe === isFollowedNow ? prev : { ...prev, isFollowedByMe: isFollowedNow }
      );
      setSelectedUserProfile((prev: any) =>
        prev && prev.isFollowed !== isFollowedNow ? { ...prev, isFollowed: isFollowedNow } : prev
      );
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
      window.addEventListener('storage', handleGlobalFollowUpdate);
      return () => {
        window.removeEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
        window.removeEventListener('storage', handleGlobalFollowUpdate);
      };
    }
  }, [
    creativeFollowTargetUuid,
    fetchedCreativeData?.business_name,
    selectedUserProfile?.business_name,
    selectedUserProfile?.name,
  ]);

  const userPresence = useUserPresence(
    baseTarget?.id ||
      baseTarget?.email ||
      baseTarget?.handle ||
      baseTarget?.name ||
      selectedUserProfile?.id ||
      selectedUserProfile?.email ||
      selectedUserProfile?.name
  );

  if (!selectedUserProfile) return null;

  const scopedSelfAvatar = isTargetSelf
    ? readScopedStorageItem(AVATAR_STORAGE_BASE, creativeCardScopeId) ||
      readScopedStorageItem(AVATAR_STORAGE_BASE, userProfile?.id)
    : null;
  const scopedSelfBanner = isTargetSelf
    ? readScopedStorageItem(BANNER_STORAGE_BASE, creativeCardScopeId) ||
      readScopedStorageItem(BANNER_STORAGE_BASE, userProfile?.id)
    : null;
  const scopedSelfBio = isTargetSelf
    ? readScopedStorageItem(BIO_STORAGE_BASE, creativeCardScopeId) ||
      readScopedStorageItem(BIO_STORAGE_BASE, userProfile?.id)
    : null;

  const creativeBizName =
    fetchedCreativeData?.business_name ||
    fetchedCreativeData?.creative_name ||
    fetchedCreativeData?.name ||
    creativeMetaSource?.business_name ||
    baseTarget?.business_name ||
    baseTarget?.businessName ||
    baseTarget?.creative_business_name ||
    baseTarget?.creative_name ||
    fetchedProfileData?.creative_business_name ||
    fetchedProfileData?.creative_name ||
    (isTargetSelf ? userProfile?.creative_business_name || userProfile?.creative_name : null) ||
    baseTarget?.full_name ||
    baseTarget?.name ||
    fetchedProfileData?.full_name ||
    fetchedProfileData?.name ||
    'Creative Studio';

  const rawHandle =
    fetchedCreativeData?.creative_handle ||
    fetchedCreativeData?.handle ||
    creativeMetaSource?.creative_handle ||
    baseTarget?.creative_handle ||
    fetchedProfileData?.creative_handle ||
    (isTargetSelf ? userProfile?.creative_handle : null) ||
    baseTarget?.console_handle ||
    baseTarget?.handle ||
    fetchedProfileData?.console_handle ||
    fetchedProfileData?.handle ||
    (isTargetSelf ? userProfile?.console_handle || userProfile?.handle : null);

  const normalizedHandle = rawHandle
    ? String(rawHandle).startsWith('@')
      ? String(rawHandle)
      : `@${rawHandle}`
    : `@${String(creativeBizName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'creative'}`;

  const personalUserAvatar = isTargetSelf ? userProfile?.avatar_url || null : null;
  const pickCreativeAvatar = (candidate: unknown): string | null => {
    if (!isValidHttpOrDataImage(candidate)) return null;
    if (isPromoterAvatarUrl(candidate)) return null;
    if (personalUserAvatar && candidate === personalUserAvatar) return null;
    return candidate;
  };

  const resolvedCreativeAvatar =
    pickCreativeAvatar(fetchedCreativeData?.avatar_url) ||
    pickCreativeAvatar(fetchedCreativeData?.creative_avatar) ||
    pickCreativeAvatar(creativeMetaSource?.avatar_url) ||
    pickCreativeAvatar(scopedSelfAvatar) ||
    pickCreativeAvatar(baseTarget?.creative_avatar) ||
    pickCreativeAvatar(baseTarget?.avatar) ||
    pickCreativeAvatar(baseTarget?.avatar_url) ||
    pickCreativeAvatar(fetchedProfileData?.creative_avatar) ||
    (isTargetSelf ? pickCreativeAvatar(userProfile?.creative_avatar) : null) ||
    (isValidHttpOrDataImage(fetchedProfileData?.avatar_url)
      ? fetchedProfileData.avatar_url
      : null);

  const personalUserBanner = isTargetSelf ? userProfile?.banner_url || null : null;
  const pickCreativeBanner = (candidate: unknown): string | null => {
    if (!isValidHttpOrDataImage(candidate)) return null;
    if (isPromoterCoverUrl(candidate)) return null;
    if (personalUserBanner && candidate === personalUserBanner) return null;
    return candidate;
  };

  const resolvedCreativeBanner =
    pickCreativeBanner(fetchedCreativeData?.banner_url) ||
    pickCreativeBanner(fetchedCreativeData?.cover_url) ||
    pickCreativeBanner(fetchedCreativeData?.creative_banner) ||
    pickCreativeBanner(creativeMetaSource?.banner_url) ||
    pickCreativeBanner(scopedSelfBanner) ||
    pickCreativeBanner(baseTarget?.creative_banner) ||
    pickCreativeBanner(baseTarget?.banner_url) ||
    pickCreativeBanner(baseTarget?.banner) ||
    pickCreativeBanner(fetchedProfileData?.creative_banner) ||
    (isTargetSelf ? pickCreativeBanner(userProfile?.creative_banner) : null);

  // Strict Creative-only Bio resolution: NEVER fall back to generic placeholder or personal Industry Pro bio
  const personalProfileBioNorm = String(
    fetchedProfileData?.bio || (isTargetSelf ? userProfile?.bio : '') || ''
  )
    .trim()
    .toLowerCase();

  const pickCreativeBio = (raw: unknown, allowPersonalMatch: boolean): string => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const low = trimmed.toLowerCase();
    if (GENERIC_CREATIVE_BIOS.has(low)) return '';
    if (!allowPersonalMatch && personalProfileBioNorm && low === personalProfileBioNorm) return '';
    return trimmed;
  };

  const resolvedBio =
    pickCreativeBio(fetchedCreativeData?.bio, true) ||
    pickCreativeBio(fetchedCreativeData?.biography, true) ||
    pickCreativeBio(fetchedProfileData?.creative_metadata?.bio, true) ||
    pickCreativeBio(baseTarget?.creative_metadata?.bio, true) ||
    pickCreativeBio(baseTarget?.creative_bio, true) ||
    (isTargetSelf ? pickCreativeBio((userProfile as any)?.creative_metadata?.bio, true) : '') ||
    (isTargetSelf ? pickCreativeBio((userProfile as any)?.creative_bio, true) : '') ||
    pickCreativeBio(scopedSelfBio, true) ||
    pickCreativeBio(baseTarget?.bio, false) ||
    '';

  const effTarget = {
    ...baseTarget,
    ...(fetchedProfileData
      ? {
          registered_workspaces:
            fetchedProfileData.registered_workspaces || baseTarget.registered_workspaces,
          allowed_workspaces:
            fetchedProfileData.allowed_workspaces || baseTarget.allowed_workspaces,
          city: fetchedProfileData.city || baseTarget.city,
          state_province: fetchedProfileData.state_province || baseTarget.state_province,
          country: fetchedProfileData.country || baseTarget.country,
          homebase: fetchedProfileData.homebase || baseTarget.homebase,
          location: formatLocationDisplay(fetchedProfileData) || baseTarget.location,
        }
      : {}),
    ...(fetchedCreativeData
      ? {
          city: fetchedCreativeData.city || fetchedProfileData?.city || baseTarget?.city,
          state_province:
            fetchedCreativeData.state_province ||
            fetchedProfileData?.state_province ||
            baseTarget?.state_province,
          country: fetchedCreativeData.country || fetchedProfileData?.country || baseTarget?.country,
          location:
            formatLocationDisplay(fetchedCreativeData) ||
            formatLocationDisplay(fetchedProfileData) ||
            baseTarget?.location,
          day_rate:
            fetchedCreativeData.day_rate ||
            fetchedCreativeData.base_rate_value ||
            baseTarget?.day_rate,
          skills:
            fetchedCreativeData.skills ||
            fetchedCreativeData.selected_skills ||
            baseTarget?.skills,
          gear: fetchedCreativeData.gear || fetchedCreativeData.gear_tags || baseTarget?.gear,
        }
      : {}),
    creative_id: creativeFollowTargetUuid || creativeEntityUuid || baseTarget?.creative_id,
    creative_metadata: creativeMetaSource,
    full_name: creativeBizName,
    name: creativeBizName,
    business_name: creativeBizName,
    businessName: creativeBizName,
    creative_name: creativeBizName,
    creative_handle: normalizedHandle,
    console_handle: normalizedHandle,
    handle: normalizedHandle,
    avatar: resolvedCreativeAvatar,
    avatar_url: resolvedCreativeAvatar,
    creative_avatar: resolvedCreativeAvatar,
    banner: resolvedCreativeBanner,
    banner_url: resolvedCreativeBanner,
    cover_url: resolvedCreativeBanner,
    bio: resolvedBio,
    initial_broadcast_bulletin:
      fetchedCreativeData?.live_update_ticker ||
      fetchedCreativeData?.broadcast_bulletin ||
      fetchedCreativeData?.initial_broadcast_bulletin ||
      fetchedCreativeData?.inital_broadcast_bulletin ||
      fetchedCreativeData?.quick_broadcast ||
      creativeMetaSource?.live_update_ticker ||
      creativeMetaSource?.broadcast_bulletin ||
      creativeMetaSource?.quick_broadcast ||
      tickerUpdateText,
    micro_genres:
      fetchedCreativeData?.micro_genres ||
      fetchedCreativeData?.genre_tags ||
      fetchedCreativeData?.genres ||
      creativeMetaSource?.genre_tags ||
      creativeMetaSource?.genres ||
      baseTarget?.micro_genres ||
      baseTarget?.genre_tags ||
      baseTarget?.genres,
    top_song_url: creativeAnthem.url,
    top_song_title: creativeAnthem.title,
    top_song_artist: creativeAnthem.artist,
    featured_youtube_url: creativeAnthem.url,
  };

  const isOnline =
    isTargetSelf ||
    userPresence?.isOnline ||
    userPresence?.formatted?.statusType === 'online';
  const isRecentlyActive =
    userPresence?.formatted?.isRecentlyActive ||
    userPresence?.formatted?.statusType === 'recent';

  const cardTheme = resolveProfileCardTheme(effTarget, 'creative');
  const cardDisplayName = creativeBizName;
  const cardHandle = normalizedHandle;
  const cardAvatarUrl = resolvedCreativeAvatar;
  const cardFallbackInitials =
    String(cardDisplayName)
      .replace(/^@+/, '')
      .trim()
      .split(/\s+/)
      .map((part: string) => part[0])
      .filter(Boolean)
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'CR';

  // Strictly Creative entity follow counts (NEVER falls back to personal Industry Pro liveProfileStats)
  const followersDisplayCount = creativeFollowStats.followers;
  const followingDisplayCount = creativeFollowStats.following;
  const isFollowingCreative =
    creativeFollowStats.isFollowedByMe ?? Boolean(selectedUserProfile?.isFollowed);

  const activeCreativeTab = CREATIVE_ALLOWED_TABS.has(profileActiveTab)
    ? profileActiveTab
    : 'timeline';

  const resolveCreativeChatTarget = () => {
    let targetId =
      effTarget?.user_id ||
      effTarget?.creator_id ||
      personalUserUuid ||
      effTarget?.id ||
      (typeof targetProfile === 'string' ? targetProfile : null);
    if (targetId && !UUID_REGEX.test(String(targetId))) {
      const realProfile = allProfiles.find(
        (p) => p.email?.toLowerCase().trim() === String(targetId).toLowerCase().trim()
      );
      if (realProfile?.id && UUID_REGEX.test(realProfile.id)) {
        targetId = realProfile.id;
      }
    }
    const entityId =
      creativeEntityUuid ||
      effTarget?.creative_id ||
      fetchedCreativeData?.id ||
      effTarget?.id ||
      targetId ||
      null;
    return {
      targetId: targetId || cardDisplayName || 'creative',
      entityId,
    };
  };

  // Shared helper to persist Creative-only patches atomically to `creatives` AND `profiles.creative_metadata`
  const persistCreativeFieldsToSupabase = async (
    creativesPatch: Record<string, any>,
    metadataPatch: Record<string, any>
  ) => {
    const sb = supabase || getSupabase();
    if (!sb) return;

    const targetCreativeRowId =
      normalizeUuid(fetchedCreativeData?.id) ||
      normalizeUuid(creativeEntityUuid) ||
      null;
    const ownerUuid = personalUserUuid || normalizeUuid(userProfile?.id);

    if (targetCreativeRowId) {
      await executeWithSchemaResilience(
        async (payload) => sb.from('creatives').update(payload).eq('id', targetCreativeRowId),
        creativesPatch
      ).catch((err) => console.warn('Could not update creative record by id:', err));
    } else if (ownerUuid) {
      await executeWithSchemaResilience(
        async (payload) =>
          sb
            .from('creatives')
            .update(payload)
            .or(`creator_id.eq.${ownerUuid},user_id.eq.${ownerUuid}`),
        creativesPatch
      ).catch((err) => console.warn('Could not update creative record by owner:', err));
    }

    if (ownerUuid) {
      const nextMeta = {
        ...creativeMetaSource,
        ...metadataPatch,
      };
      await sb
        .from('profiles')
        .update({ creative_metadata: nextMeta })
        .eq('id', ownerUuid)
        .then(({ error }: any) => {
          if (error) console.warn('Could not sync profiles.creative_metadata:', error);
        });
      setFetchedProfileData((prev: any) =>
        prev ? { ...prev, creative_metadata: nextMeta } : prev
      );
      if (setUserProfile && isTargetSelf) {
        queueMicrotask(() => {
          setUserProfile((pPrev: any) =>
            pPrev
              ? {
                  ...pPrev,
                  creative_metadata: {
                    ...(pPrev.creative_metadata || {}),
                    ...metadataPatch,
                  },
                }
              : null
          );
        });
      }
    }

    invalidateSupabaseQueryCache('creatives:');
    invalidateSupabaseQueryCache('profile:detail:');
  };

  const handleSaveTickerUpdate = (newText: string) => {
    const cleanText = newText.slice(0, 200).trim();
    setTickerUpdateText(cleanText || 'No updates posted yet');
    writeScopedStorageItem(TICKER_STORAGE_BASE, creativeCardScopeId, cleanText);

    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            live_update_ticker: cleanText,
            broadcast_bulletin: cleanText,
            initial_broadcast_bulletin: cleanText,
            quick_broadcast: cleanText,
            creative_metadata: {
              ...(prev.creative_metadata || {}),
              live_update_ticker: cleanText,
              broadcast_bulletin: cleanText,
              quick_broadcast: cleanText,
            },
          }
        : null
    );
    setFetchedCreativeData((prev: any) =>
      prev
        ? {
            ...prev,
            live_update_ticker: cleanText,
            broadcast_bulletin: cleanText,
          }
        : { live_update_ticker: cleanText, broadcast_bulletin: cleanText }
    );
    setIsEditingTicker(false);

    persistCreativeFieldsToSupabase(
      {
        live_update_ticker: cleanText,
        broadcast_bulletin: cleanText,
      },
      {
        live_update_ticker: cleanText,
        broadcast_bulletin: cleanText,
        quick_broadcast: cleanText,
      }
    );
  };

  const persistCreativeBioToSupabase = (bioVal: string) => {
    const cleanBio = String(bioVal || '').trim().slice(0, 500);
    writeScopedStorageItem(BIO_STORAGE_BASE, creativeCardScopeId, cleanBio);
    setFetchedCreativeData((prev: any) =>
      prev ? { ...prev, bio: cleanBio } : { bio: cleanBio }
    );
    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            bio: cleanBio,
            creative_bio: cleanBio,
            creative_metadata: {
              ...(prev.creative_metadata || {}),
              bio: cleanBio,
            },
          }
        : null
    );
    if (setUserProfile && isTargetSelf) {
      queueMicrotask(() => {
        setUserProfile((pPrev: any) =>
          pPrev
            ? {
                ...pPrev,
                creative_bio: cleanBio,
                creative_metadata: {
                  ...(pPrev.creative_metadata || {}),
                  bio: cleanBio,
                },
              }
            : null
        );
      });
    }
    persistCreativeFieldsToSupabase({ bio: cleanBio }, { bio: cleanBio });
  };

  const persistHighlightTrackToSupabase = (nextAnthem: {
    artist: string;
    title: string;
    url: string;
  }) => {
    const artist = String(nextAnthem.artist || '').trim();
    const title = String(nextAnthem.title || '').trim();
    const url = String(nextAnthem.url || '').trim();
    const normalized = { artist, title, url };

    setCreativeAnthem(normalized);
    try {
      writeScopedStorageItem(
        CREATIVE_ANTHEM_STORAGE_BASE,
        creativeCardScopeId,
        JSON.stringify(normalized)
      );
    } catch (_) {}

    const creativePatch = {
      top_song_artist: artist,
      top_song_title: title,
      top_song_url: url,
    };
    const metaPatch = {
      top_song_artist: artist,
      top_song_title: title,
      top_song_url: url,
      highlight_track_artist: artist,
      highlight_track_title: title,
      highlight_track_url: url,
      featured_video_url: url,
    };

    setFetchedCreativeData((prev: any) => (prev ? { ...prev, ...creativePatch } : creativePatch));
    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            ...creativePatch,
            highlight_track_artist: artist,
            highlight_track_title: title,
            highlight_track_url: url,
            featured_youtube_url: url,
            creative_metadata: {
              ...(prev.creative_metadata || {}),
              ...metaPatch,
            },
          }
        : null
    );

    persistCreativeFieldsToSupabase(creativePatch, metaPatch);
  };

  const handleClientSubmitReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicReviewText.trim()) return;
    const authorName = publicReviewName.trim() || userProfile?.name || 'Verified Client';
    const newRev = normalizeCreativeReviewEntry({
      id: `rev-${Date.now()}`,
      author: authorName,
      name: authorName,
      group: publicReviewGroup.trim() || userProfile?.role || 'Verified Client',
      role: userProfile?.role || 'Band / Label Client',
      rating: publicReviewScore,
      score: publicReviewScore,
      text: publicReviewText.trim(),
      date: new Date().toISOString().split('T')[0],
    });
    const updated = [newRev, ...publicReviewsList];
    setPublicReviewsList(updated);
    writeScopedStorageItem(REVIEWS_STORAGE_BASE, reviewsScopeId, JSON.stringify(updated));
    setPublicReviewName('');
    setPublicReviewGroup('');
    setPublicReviewText('');
    setPublicReviewScore(5);
    setIsAddingPublicReview(false);
    triggerNotification?.('Thank you! Your client review has been published.');
  };

  const handleOpenPackageBooking = (pkg: any) => {
    const pkgCurrency = normalizeCurrencyCode(pkg?.currency || profileCurrency, profileCurrency);
    const formattedPrice = formatMinorCurrency(Number(pkg?.price_cents || 0), pkgCurrency);
    const turnaroundDays = Number(pkg?.turnaround_days || 0);
    const turnaroundLabel =
      turnaroundDays > 0
        ? `${turnaroundDays} Day${turnaroundDays === 1 ? '' : 's'} (Fixed Package)`
        : 'Standard (7–10 Days)';
    const revisionsCount = Number(pkg?.revisions_included ?? 2);

    setSelectedBookingPackage({
      ...pkg,
      formattedPrice,
      turnaroundLabel,
      revisionsCount,
    });
    setCommissionService(pkg?.title || 'Custom Creative Package');
    setCommissionTimeline(turnaroundLabel);
    setCommissionBudget(formattedPrice);
    setCommissionBrief(
      `Fixed-scope package request: "${pkg?.title || 'Service Package'}" (${formattedPrice}, ${
        turnaroundDays > 0 ? `${turnaroundDays}d turnaround` : turnaroundEst
      }, ${revisionsCount} revision${revisionsCount === 1 ? '' : 's'} included). `
    );
    setShowCommissionModal(true);
  };

  const handleOpenCustomCommissionModal = () => {
    setSelectedBookingPackage(null);
    setCommissionService('Album Art & Gatefold Vinyl');
    setCommissionTimeline('Standard (7–10 Days)');
    setCommissionBudget(commissionBudgetOptions[2].value);
    setCommissionBrief('');
    setShowCommissionModal(true);
  };

  const handleSendCommissionInquiry = (e: React.FormEvent) => {
    e.preventDefault();
    const { targetId, entityId } = resolveCreativeChatTarget();
    const headerTag = selectedBookingPackage
      ? '[FIXED-SCOPE PACKAGE BOOKING]'
      : '[COMMISSION INQUIRY]';
    const inquiryMessage = `${headerTag}\n• Service: ${commissionService}\n• Timeline: ${commissionTimeline}\n• ${
      selectedBookingPackage ? 'Package Price' : 'Estimated Budget'
    }: ${commissionBudget}\n• Brief / Details: ${
      commissionBrief.trim() || 'Please contact me to discuss project scope and deliverables.'
    }`;

    window.dispatchEvent(
      new CustomEvent('nexus_open_chat', {
        detail: {
          profile_id: targetId,
          name: cardDisplayName,
          username: cardDisplayName,
          avatar_url: cardAvatarUrl || null,
          recipientWorkspaceType: 'creative',
          recipientEntityId: entityId,
          prefill: inquiryMessage,
        },
      })
    );
    setShowCommissionModal(false);
    setSelectedBookingPackage(null);
    setCommissionBrief('');
    triggerNotification?.(
      selectedBookingPackage
        ? `Package booking inquiry opened for ${cardDisplayName}.`
        : `Commission quote request opened for ${cardDisplayName}.`
    );
  };

  const handleFollowAction = async () => {
    if (isTargetSelf || !creativeFollowTargetUuid) return;
    const followEntityObj = {
      id: creativeFollowTargetUuid,
      creative_id: creativeFollowTargetUuid,
      name: cardDisplayName,
      role: 'Creative',
      type: 'creative',
      isCreativeProfile: true,
    };
    const isCurrentlyFollowed =
      creativeFollowStats.isFollowedByMe ?? isProfileFollowedGlobally(followEntityObj);
    const nextFollowed = !isCurrentlyFollowed;
    saveFollowStateGlobally(followEntityObj, nextFollowed);
    const diff = nextFollowed ? 1 : -1;
    const nextFollowers = Math.max(0, creativeFollowStats.followers + diff);
    setCreativeFollowStats((prev) => ({
      ...prev,
      followers: nextFollowers,
      isFollowedByMe: nextFollowed,
    }));
    setSelectedUserProfile((prev: any) => {
      if (!prev) return null;
      return {
        ...prev,
        creative_id: creativeFollowTargetUuid,
        isFollowed: nextFollowed,
        followersCount: nextFollowers,
        followers: nextFollowers,
      };
    });
    if (setLiveProfileStats) {
      setLiveProfileStats((prev: any) => ({
        ...(prev || { following: creativeFollowStats.following, shares: 0 }),
        followers: nextFollowers,
        following: creativeFollowStats.following,
        isFollowedByMe: nextFollowed,
      }));
    }
    invalidateSupabaseQueryCache('follows:');
    if (handleFollowProfile) {
      const targetToFollow = {
        ...selectedUserProfile,
        id: creativeFollowTargetUuid,
        raw_id: creativeFollowTargetUuid,
        creative_id: creativeFollowTargetUuid,
        name: cardDisplayName,
        role: 'Creative',
        type: 'creative',
        isCreativeProfile: true,
        isPersonal: false,
      };
      await handleFollowProfile(targetToFollow, nextFollowed ? 'follow' : 'unfollow');
    }
  };

  const handleShareProfile = async () => {
    const cleanHandle = String(cardHandle || 'creative').replace(/^@+/, '');
    const shareText =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}/?profile=${encodeURIComponent(cleanHandle)}`
        : `@${cleanHandle}`;
    const ok = await copyProfileTextToClipboard(
      shareText,
      `Copied ${cardDisplayName}'s profile link`,
      triggerNotification
    );
    if (ok) {
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
    }
  };

  const handleOpenDirectMessage = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (isTargetSelf) return;
    const { targetId, entityId } = resolveCreativeChatTarget();
    const chatTarget = {
      ...effTarget,
      id: targetId,
      name: cardDisplayName,
      avatar: cardAvatarUrl,
      avatar_url: cardAvatarUrl,
      workspace_type: 'creative',
      recipientWorkspaceType: 'creative',
      recipientEntityId: entityId,
    };
    if (openFloatingChat) {
      openFloatingChat(targetId, chatTarget);
    } else {
      window.dispatchEvent(
        new CustomEvent('nexus_open_chat', {
          detail: {
            profile_id: targetId,
            name: cardDisplayName,
            username: cardDisplayName,
            avatar_url: cardAvatarUrl || null,
            recipientWorkspaceType: 'creative',
            recipientEntityId: entityId,
          },
        })
      );
    }
  };

  // Build Creative Specialty Badges strictly from live profile data
  const specialtyBadges = (() => {
    const rawSkills: string[] = [];
    if (Array.isArray(effTarget?.skills)) rawSkills.push(...effTarget.skills);
    if (Array.isArray(effTarget?.selected_skills)) rawSkills.push(...effTarget.selected_skills);
    if (Array.isArray(effTarget?.creative_metadata?.selected_skills))
      rawSkills.push(...effTarget.creative_metadata.selected_skills);
    if (Array.isArray(effTarget?.creative_metadata?.skills))
      rawSkills.push(...effTarget.creative_metadata.skills);
    if (Array.isArray(effTarget?.specialties)) rawSkills.push(...effTarget.specialties);

    const splitFields = [
      effTarget?.skills,
      effTarget?.specialty,
      effTarget?.primary_specialty,
      effTarget?.job_title,
    ];
    splitFields.forEach((field) => {
      if (typeof field === 'string' && field.trim()) {
        rawSkills.push(...field.split(/[,/•|]/).map((s: string) => s.trim()));
      }
    });

    const excludedGeneric = new Set([
      'industry pro',
      'industry_pro',
      'creative',
      'creatives',
      'designer',
      'designers',
      'pro',
      'general',
      'artist',
    ]);

    const badges: { label: string; classes: string }[] = [];
    const seen = new Set<string>();

    rawSkills.forEach((raw) => {
      const clean = String(raw || '').trim();
      const low = clean.toLowerCase();
      if (!low || excludedGeneric.has(low)) return;

      const normKey = clean.toUpperCase().replace(/\s+/g, '_');
      const mapped = SKILL_BADGE_MAP[normKey];
      if (mapped) {
        if (!seen.has(mapped.label)) {
          seen.add(mapped.label);
          badges.push(mapped);
        }
      } else {
        const formatted = clean.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        if (!seen.has(formatted)) {
          seen.add(formatted);
          badges.push({
            label: formatted,
            classes: 'bg-fuchsia-950/70 border border-fuchsia-500/40 text-fuchsia-300',
          });
        }
      }
    });

    return badges;
  })();

  // Optional Associated Workspaces strictly from verified profile/workspace records (zero hardcoded personas)
  const associatedWorkspaces = (() => {
    const entities: Array<{
      key: string;
      typeLabel: string;
      name: string;
      logo: string;
      subtitle: string;
      onClick: () => void;
    }> = [];

    const ownerId = effTarget?.user_id || effTarget?.id || null;
    if (!Array.isArray(allProfiles) || !ownerId) return entities;

    const matchBand = allProfiles.find(
      (p: any) =>
        (p.type === 'band' || p.isBandProfile || p.account_type === 'band') &&
        ((effTarget.band_id &&
          String(effTarget.band_id) !== String(ownerId) &&
          (p.id === effTarget.band_id || p.band_id === effTarget.band_id)) ||
          p.creator_id === ownerId ||
          p.user_id === ownerId)
    );
    if (matchBand && (matchBand.band_name || matchBand.name)) {
      const name = String(matchBand.band_name || matchBand.name).trim();
      const logo = isValidHttpOrDataImage(matchBand.logo_url || matchBand.avatar_url || matchBand.avatar)
        ? (matchBand.logo_url || matchBand.avatar_url || matchBand.avatar)
        : createMonogramPlaceholderSvg(name, 'band');
      entities.push({
        key: 'band',
        typeLabel: 'Band',
        name,
        logo,
        subtitle: matchBand.genre || 'Artist Workspace',
        onClick: () =>
          setSelectedUserProfile({
            ...matchBand,
            name,
            band_name: name,
            type: 'band',
            role: 'Band',
            portalRole: 'band',
            account_type: 'band',
            isBandProfile: true,
            isPersonal: false,
            avatar: logo,
            avatar_url: logo,
          }),
      });
    }

    const matchPromoter = allProfiles.find(
      (p: any) =>
        (p.type === 'promoter' || p.account_type === 'promoter') &&
        ((effTarget.promoter_id &&
          String(effTarget.promoter_id) !== String(ownerId) &&
          (p.id === effTarget.promoter_id || p.promoter_id === effTarget.promoter_id)) ||
          p.user_id === ownerId ||
          p.owner_id === ownerId)
    );
    if (matchPromoter && (matchPromoter.brand_name || matchPromoter.agency_name || matchPromoter.name)) {
      const name = String(
        matchPromoter.brand_name || matchPromoter.agency_name || matchPromoter.name
      ).trim();
      const logo = isValidHttpOrDataImage(
        matchPromoter.promoter_logo || matchPromoter.logo_url || matchPromoter.avatar_url
      )
        ? matchPromoter.promoter_logo || matchPromoter.logo_url || matchPromoter.avatar_url
        : createMonogramPlaceholderSvg(name, 'venue');
      entities.push({
        key: 'promoter',
        typeLabel: 'Promoter',
        name,
        logo,
        subtitle: matchPromoter.location || 'Promoter & Venue Booking',
        onClick: () =>
          setSelectedUserProfile({
            ...matchPromoter,
            name,
            type: 'promoter',
            role: 'Promoter',
            portalRole: 'promoter',
            workspace_type: 'promoter',
            account_type: 'promoter',
            isPromoterProfile: true,
            isPersonal: false,
            avatar: logo,
            avatar_url: logo,
          }),
      });
    }

    const matchLabel = allProfiles.find(
      (p: any) =>
        (p.type === 'label' || p.account_type === 'label') &&
        ((effTarget.label_id &&
          String(effTarget.label_id) !== String(ownerId) &&
          (p.id === effTarget.label_id || p.label_id === effTarget.label_id)) ||
          p.user_id === ownerId ||
          p.owner_id === ownerId)
    );
    if (
      matchLabel &&
      (matchLabel.label_company_name || matchLabel.label_name || matchLabel.name)
    ) {
      const name = String(
        matchLabel.label_company_name || matchLabel.label_name || matchLabel.name
      ).trim();
      const logo = isValidHttpOrDataImage(
        matchLabel.label_avatar || matchLabel.logo_url || matchLabel.avatar_url
      )
        ? matchLabel.label_avatar || matchLabel.logo_url || matchLabel.avatar_url
        : createMonogramPlaceholderSvg(name, 'band');
      entities.push({
        key: 'label',
        typeLabel: 'Record Label',
        name,
        logo,
        subtitle: matchLabel.location || 'Independent Label',
        onClick: () =>
          setSelectedUserProfile({
            ...matchLabel,
            name,
            label_company_name: name,
            type: 'label',
            role: 'Record Label',
            portalRole: 'label',
            workspace_type: 'label',
            account_type: 'label',
            isLabelProfile: true,
            isPersonal: false,
            avatar: logo,
            avatar_url: logo,
          }),
      });
    }

    return entities;
  })();

  // Genres grouped by MASTER_GENRES taxonomy
  const genreSections = (() => {
    let rawList: string[] = [];
    if (isTargetSelf) {
      rawList = [
        ...(profileMicroGenres || []),
        ...(profilePrimaryGenres || []),
        ...(profileGenres || []),
        ...(effTarget?.micro_genres || []),
        ...(effTarget?.genre_tags || []),
        ...(effTarget?.genres || []),
      ];
    } else {
      rawList = [
        ...(Array.isArray(effTarget?.micro_genres) ? effTarget.micro_genres : []),
        ...(Array.isArray(effTarget?.genre_tags) ? effTarget.genre_tags : []),
        ...(Array.isArray(effTarget?.genres) ? effTarget.genres : []),
      ];
    }
    const allGenres = Array.from(
      new Set(rawList.map((g) => (typeof g === 'string' ? g.trim() : '')).filter(Boolean))
    );
    if (allGenres.length === 0) return null;

    const clusterMap: Record<string, string[]> = {};
    const unassignedGenres: string[] = [];

    allGenres.forEach((g) => {
      const normalized = g.toLowerCase().replace(/[\s_-]+/g, '');
      let matchedCluster: string | null = null;
      for (const cluster of MASTER_GENRES) {
        const tagMatch = cluster.tags.some((t) => {
          const tNorm = t.label.toLowerCase().replace(/[\s_-]+/g, '');
          const idNorm = t.id.toLowerCase().replace(/[\s_-]+/g, '');
          return (
            normalized === tNorm ||
            normalized === idNorm ||
            normalized.includes(tNorm) ||
            tNorm.includes(normalized)
          );
        });
        if (tagMatch) {
          matchedCluster = cluster.name;
          break;
        }
      }
      if (matchedCluster) {
        if (!clusterMap[matchedCluster]) clusterMap[matchedCluster] = [];
        clusterMap[matchedCluster].push(g);
      } else {
        unassignedGenres.push(g);
      }
    });

    return { allGenres, clusterMap, unassignedGenres };
  })();

  // Commission & Booking Capacity derived from live Creative metadata
  const meta = effTarget?.creative_metadata || selectedUserProfile?.creative_metadata || {};
  const maxSlotsRaw = Number(
    fetchedCreativeData?.max_active_slots ?? meta?.max_active_slots ?? effTarget?.max_active_slots ?? 3
  );
  const maxSlots =
    Number.isFinite(maxSlotsRaw) && maxSlotsRaw > 0 ? Math.min(20, Math.round(maxSlotsRaw)) : 3;
  const activeCountRaw = Number(
    meta?.active_accepted_count ?? effTarget?.active_accepted_count ?? 0
  );
  const activeCount = Number.isFinite(activeCountRaw) && activeCountRaw >= 0 ? activeCountRaw : 0;
  const openSlots = Math.max(0, maxSlots - activeCount);
  const isWaitlistFull = openSlots <= 0;
  const turnaroundEst =
    fetchedCreativeData?.turnaround_estimate ||
    meta?.turnaround_estimate ||
    effTarget?.turnaround_estimate ||
    '3–7 Days';

  // Reviews summary stats
  const averageRating =
    publicReviewsList.length > 0
      ? (
          publicReviewsList.reduce((acc, r) => acc + (Number(r.rating ?? r.score) || 5), 0) /
          publicReviewsList.length
        ).toFixed(1)
      : null;
  const currentTestimonial =
    publicReviewsList[testimonialIndex % (publicReviewsList.length || 1)] ||
    publicReviewsList[0] ||
    null;

  // Highlight Track Player state (strictly isolated to Creative entity)
  const songUrl = creativeAnthem.url.trim();
  const embedUrl = getEmbedUrl(songUrl);
  const songTitle = (() => {
    const artist = creativeAnthem.artist.trim();
    const title = creativeAnthem.title.trim();
    if (artist && title) return `${artist} - ${title}`;
    return title || artist || '';
  })();

  const creativeTabs = [
    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'portfolio', label: 'PORTFOLIO', icon: <Briefcase className="w-3.5 h-3.5 shrink-0" /> },
    {
      id: 'reviews',
      label: 'REVIEWS',
      icon: <Star className="w-3.5 h-3.5 shrink-0 text-pink-400" />,
    },
    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> },
  ];

  const normalizedTickerText = (tickerUpdateText || '').trim();
  const hasLiveTickerUpdate =
    Boolean(normalizedTickerText) &&
    normalizedTickerText.toLowerCase() !== 'no updates posted yet';
  const hasBioContent = Boolean((resolvedBio || '').trim());

  // Portfolio items with strict embargo_until filtering
  const todayIso = new Date().toISOString().slice(0, 10);
  const rawGallery = Array.isArray(fetchedCreativeData?.gallery_items)
    ? fetchedCreativeData.gallery_items
    : Array.isArray(effTarget?.creative_metadata?.gallery_items)
    ? effTarget.creative_metadata.gallery_items
    : Array.isArray(selectedUserProfile?.creative_metadata?.gallery_items)
    ? selectedUserProfile.creative_metadata.gallery_items
    : [];
  const rawPortfolio = Array.isArray(fetchedCreativeData?.portfolio_items)
    ? fetchedCreativeData.portfolio_items
    : Array.isArray(effTarget?.creative_metadata?.portfolio_items)
    ? effTarget.creative_metadata.portfolio_items
    : Array.isArray(selectedUserProfile?.creative_metadata?.portfolio_items)
    ? selectedUserProfile.creative_metadata.portfolio_items
    : [];

  const isClearedForPublic = (item: any) => {
    const emb = item?.embargo_until ? String(item.embargo_until).trim().slice(0, 10) : '';
    return !emb || emb <= todayIso;
  };

  const combinedPublicItems = [
    ...rawGallery.filter(isClearedForPublic).map((g: any) => ({
      id: g.id || g.title,
      title: g.title || 'Verified Showcase Piece',
      client: g.client || g.subtitle || 'Verified Client',
      category: g.genre || g.category || 'Verified Showcase',
      year: g.year || String(new Date().getFullYear()),
      status: g.verified_order_id ? 'Verified Order' : 'Verified Showcase',
      image: g.imageUrl || g.image_url || '',
      link: g.externalUrl || g.imageUrl || '',
      desc:
        g.subtitle ||
        g.description ||
        'Verified studio work published from the Creative Workspace.',
    })),
    ...rawPortfolio.filter(isClearedForPublic).map((p: any) => ({
      id: p.id || p.title,
      title: p.title || 'Completed Project',
      client: p.client || 'Verified Client',
      category: 'Verified Project Link',
      year: p.year || String(new Date().getFullYear()),
      status: p.completed ? 'Verified & Delivered' : 'Active Showcase',
      image: p.imageUrl || '',
      link: p.link || '',
      desc: p.link
        ? `External portfolio case study: ${p.link}`
        : 'Verified completed client project.',
    })),
  ];

  return (
    <AnimatePresence>
      {selectedUserProfile && (
        <motion.div
          key="public-profile-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[999999] p-4 pt-12 pb-24 bg-black/85 backdrop-blur-md overflow-y-auto flex flex-col items-center gap-6 xl:flex-row xl:items-start xl:justify-center xl:p-12"
          onScroll={(e) => setShowStickyHeader(e.currentTarget.scrollTop > 175)}
          onClick={() => setSelectedUserProfile(null)}
        >
          <motion.div
            key="public-profile-modal-card"
            initial={{ scale: 0.96, y: 14, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 14, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 360 }}
            className="relative w-full max-w-md bg-[#090a0f] rounded-2xl overflow-x-clip shrink-0 transition-all border border-pink-500/25"
            style={cardTheme.cardStyle}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Frosted Mini-Header on Scroll */}
            <ProfileStickyHeader
              visible={showStickyHeader}
              theme={cardTheme}
              displayName={cardDisplayName}
              avatarUrl={typeof cardAvatarUrl === 'string' ? cardAvatarUrl : null}
              fallbackInitials={cardFallbackInitials}
              isYou={isTargetSelf}
              isFollowed={Boolean(selectedUserProfile?.isFollowed)}
              onFollowClick={handleFollowAction}
              onBack={() => (onBackProfile ? onBackProfile() : setSelectedUserProfile(null))}
              onClose={() => setSelectedUserProfile(null)}
              onShare={handleShareProfile}
              copied={copiedShare}
            />

            {/* Cover Banner */}
            <div
              className={`h-60 sm:h-64 w-full rounded-t-2xl bg-gradient-to-br ${cardTheme.bannerFallbackClass} relative overflow-hidden flex items-center justify-center group`}
            >
              {resolvedCreativeBanner ? (
                <img
                  src={resolvedCreativeBanner}
                  className="absolute inset-0 w-full h-full object-cover cursor-pointer group-hover:scale-105 transition-transform duration-500"
                  alt="Cover Banner"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerPictureViewer?.({
                      photoId: `banner_${effTarget.id || selectedUserProfile.id || 'banner'}`,
                      profileId: effTarget.id || selectedUserProfile.id,
                      username: cardDisplayName,
                      imageUrl: resolvedCreativeBanner,
                      title: 'Profile Cover Banner',
                      caption: `Cover banner image of ${cardDisplayName}`,
                    });
                  }}
                />
              ) : (
                <>
                  <div className="absolute inset-0" style={cardTheme.ambientGlowStyle} />
                  <div className="absolute inset-0 opacity-[0.045] bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:18px_24px]" />
                </>
              )}

              <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent via-35% to-[#090a0f] pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#090a0f] via-[#090a0f]/75 via-40% to-transparent pointer-events-none" />

              {isTargetSelf && (
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-10">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserProfile(null);
                      setLeftDrawerOpen?.(true);
                      setDrawerCurrentView?.('profile');
                    }}
                    className="px-3 py-1.5 bg-[#090a0f]/85 hover:bg-[#090a0f] text-white text-[10px] font-bold uppercase font-mono tracking-widest rounded-lg border border-pink-500/35 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3 text-pink-400" /> Edit Cover
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onBackProfile) {
                    onBackProfile();
                  } else {
                    setSelectedUserProfile(null);
                  }
                }}
                className="absolute top-3.5 left-3.5 w-9 h-9 bg-[#090a0f]/65 hover:bg-[#090a0f]/90 backdrop-blur-md text-zinc-200 hover:text-white rounded-full transition-colors border border-white/[0.12] z-20 flex items-center justify-center shadow-lg cursor-pointer"
                title="Go back"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 z-20">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleShareProfile();
                  }}
                  className="w-9 h-9 bg-[#090a0f]/65 hover:bg-[#090a0f]/90 backdrop-blur-md text-zinc-200 hover:text-white rounded-full transition-colors border border-white/[0.12] flex items-center justify-center shadow-lg cursor-pointer"
                  title="Copy profile link"
                  aria-label="Share profile"
                >
                  {copiedShare ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUserProfile(null)}
                  className="w-9 h-9 bg-[#090a0f]/65 hover:bg-[#090a0f]/90 backdrop-blur-md text-zinc-200 hover:text-white rounded-full transition-colors border border-white/[0.12] flex items-center justify-center shadow-lg cursor-pointer"
                  aria-label="Close profile"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Profile Body */}
            <div className="px-5 pb-6 pt-1 relative transform-gpu isolate">
              <div
                className="pointer-events-none absolute -top-24 inset-x-0 h-56 opacity-80"
                style={cardTheme.ambientGlowStyle}
              />

              {isTargetSelf && (
                <span
                  className={`absolute -top-6 right-5 text-[10px] uppercase tracking-wider font-mono font-bold px-2.5 py-1 rounded-md border backdrop-blur-md z-20 ${cardTheme.selfChipClass}`}
                >
                  Your Profile
                </span>
              )}

              {/* Avatar & Identity Header */}
              <div className="flex flex-col items-start mb-2 relative z-10 transform-gpu isolate">
                <div className="relative group/avatar -mt-24 sm:-mt-28 flex flex-col items-start">
                  <div
                    className="relative p-[2.5px] rounded-full mb-2.5 cursor-pointer transition-transform duration-200 hover:scale-[1.03]"
                    style={cardTheme.avatarOuterRingStyle}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (cardAvatarUrl) {
                        triggerPictureViewer?.({
                          photoId: `avatar_${effTarget.id || selectedUserProfile.id || 'avatar'}`,
                          profileId: effTarget.id || selectedUserProfile.id,
                          username: cardDisplayName,
                          avatarUrl: cardAvatarUrl,
                          imageUrl: cardAvatarUrl,
                          title: 'Profile Avatar Picture',
                          caption: `Profile avatar of ${cardDisplayName}`,
                        });
                      }
                    }}
                  >
                    <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-zinc-950 flex items-center justify-center text-3xl font-black text-white shrink-0 overflow-hidden border-2 border-[#090a0f] relative shadow-2xl">
                      {cardAvatarUrl ? (
                        <img
                          src={cardAvatarUrl}
                          className="w-full h-full object-cover"
                          alt={cardDisplayName}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.style.display = 'none';
                            const parent = e.currentTarget.parentElement;
                            if (parent && !parent.querySelector('.avatar-fallback-initials')) {
                              const span = document.createElement('span');
                              span.className = 'font-bold text-pink-300 avatar-fallback-initials';
                              span.innerText = cardFallbackInitials;
                              parent.appendChild(span);
                            }
                          }}
                        />
                      ) : (
                        <span className="font-bold text-pink-300">{cardFallbackInitials}</span>
                      )}

                      {isTargetSelf && (
                        <div
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedUserProfile(null);
                            setLeftDrawerOpen?.(true);
                            setDrawerCurrentView?.('profile');
                          }}
                        >
                          <Edit2 className="w-5 h-5 text-white" />
                        </div>
                      )}
                    </div>

                    {/* Live Presence Dot */}
                    <div
                      className="absolute bottom-1 right-1 z-30 flex items-center justify-center pointer-events-none"
                      title={
                        isTargetSelf
                          ? 'Online (You)'
                          : isOnline
                          ? 'Online Now'
                          : isRecentlyActive
                          ? 'Recently Active'
                          : 'Offline'
                      }
                    >
                      <span className="relative flex h-4 w-4">
                        <span
                          className={`relative inline-flex rounded-full h-4 w-4 border-2 border-[#090a0f] ${
                            isOnline
                              ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.75)] ring-1 ring-emerald-400/60'
                              : isRecentlyActive
                              ? 'bg-amber-500 ring-1 ring-amber-400/50'
                              : 'bg-zinc-600'
                          }`}
                        />
                      </span>
                    </div>
                  </div>
                </div>

                <div className="w-full mt-0.5">
                  <h2 className="text-2xl font-black text-white uppercase tracking-tight font-display leading-tight">
                    <span>{cardDisplayName}</span>
                    {isTargetSelf && (
                      <Shield
                        className={`inline-block align-middle ml-2 -mt-0.5 w-4 h-4 shrink-0 ${cardTheme.accentIconClass}`}
                      />
                    )}
                  </h2>

                  <ProfileHandleAndMeta
                    theme={cardTheme}
                    handle={cardHandle}
                    metaItems={[formatLocationDisplay(effTarget), 'Creative Studio']}
                    triggerNotification={triggerNotification}
                  />

                  {/* Action Row + Stats Strip */}
                  <div className="mt-4 space-y-2.5 w-full">
                    <div className="flex items-center gap-2">
                      {!isTargetSelf ? (
                        <button
                          type="button"
                          onClick={handleFollowAction}
                          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${
                            isFollowingCreative
                              ? cardTheme.followedCtaClass
                              : cardTheme.primaryCtaClass
                          }`}
                        >
                          {isFollowingCreative ? (
                            <>
                              <UserCheck className="w-4 h-4" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-4 h-4" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUserProfile(null);
                            setLeftDrawerOpen?.(true);
                            setDrawerCurrentView?.('profile');
                          }}
                          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${cardTheme.primaryCtaClass}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit Profile</span>
                        </button>
                      )}

                      {!isTargetSelf && (
                        <button
                          type="button"
                          onClick={handleOpenDirectMessage}
                          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${cardTheme.utilityBtnClass}`}
                          title="Direct Message"
                        >
                          <MessageSquare className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                          <span>Message</span>
                        </button>
                      )}
                    </div>

                    <ProfileStatsStrip
                      theme={cardTheme}
                      items={[
                        {
                          label: 'Followers',
                          value: followersDisplayCount,
                          onClick: () => {
                            setViewingFollowersOrFollowing?.('followers');
                            setInternalFollowsModal('followers');
                          },
                        },
                        {
                          label: 'Following',
                          value: followingDisplayCount,
                          onClick: () => {
                            setViewingFollowersOrFollowing?.('following');
                            setInternalFollowsModal('following');
                          },
                        },
                      ]}
                      className="mt-1"
                    />
                  </div>
                </div>
              </div>

              {/* Creative Specialty Badges */}
              {specialtyBadges.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {specialtyBadges.map((b, idx) => (
                    <span
                      key={`creative-badge-${b.label}-${idx}`}
                      className={`inline-flex items-center gap-1 text-[9px] font-mono font-black px-2.5 py-0.5 rounded uppercase tracking-wider ${b.classes}`}
                    >
                      {b.label}
                    </span>
                  ))}
                </div>
              )}

              {/* Associated Verified Workspaces */}
              {associatedWorkspaces.length > 0 && (
                <div className="mt-3.5 text-left">
                  <div className="flex items-center justify-between mb-2 pb-1 border-b border-zinc-800/80">
                    <span className="text-[10px] font-mono font-black text-pink-300 uppercase tracking-widest flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />
                      Associated Workspaces
                    </span>
                    <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-semibold">
                      {associatedWorkspaces.length}{' '}
                      {associatedWorkspaces.length === 1 ? 'Workspace' : 'Workspaces'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {associatedWorkspaces.map((item) => (
                      <button
                        type="button"
                        key={`assoc-${item.key}`}
                        onClick={item.onClick}
                        className="p-2 bg-zinc-950/90 border border-zinc-800 hover:border-pink-500/45 rounded-xl transition-all cursor-pointer group flex items-center gap-2 text-left"
                      >
                        <div className="w-8 h-8 rounded-lg bg-[#090a0f] border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                          <img
                            src={item.logo}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-[8px] font-mono font-black uppercase text-pink-400 block">
                            {item.typeLabel}
                          </span>
                          <span className="text-xs font-black text-white group-hover:text-pink-300 truncate block">
                            {item.name}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 truncate block">
                            {item.subtitle}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Live Update Marquee Ticker (collapsed when empty for visitors; compact single-line for owner) */}
              {(hasLiveTickerUpdate || isTargetSelf || isEditingTicker) && (
                <div className="mt-3 space-y-1">
                  {isEditingTicker ? (
                    <div className="bg-zinc-950 border border-pink-500/40 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[9.5px] font-mono text-pink-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
                          <span className="inline-flex rounded-full h-2 w-2 bg-emerald-400 shrink-0" />
                          Edit Live Update
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] font-mono text-zinc-500 font-bold tabular-nums">
                            {tickerUpdateText.length}/200
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSaveTickerUpdate(tickerUpdateText)}
                            className="px-2.5 py-1 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white text-[9.5px] font-mono font-black rounded-lg flex items-center gap-1 transition-all cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsEditingTicker(false)}
                            className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 text-[9.5px] font-mono font-bold rounded-lg transition-all cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                      <textarea
                        maxLength={200}
                        value={
                          tickerUpdateText.trim().toLowerCase() === 'no updates posted yet'
                            ? ''
                            : tickerUpdateText
                        }
                        onChange={(e) => setTickerUpdateText(e.target.value.slice(0, 200))}
                        placeholder="Post a quick booking status, slot opening, or studio announcement (max 200 chars)..."
                        className="w-full bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded-lg p-2.5 text-xs text-zinc-100 font-mono tracking-wide focus:outline-none resize-none"
                        rows={2}
                        autoFocus
                      />
                    </div>
                  ) : hasLiveTickerUpdate ? (
                    <>
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[10px] font-bold text-pink-400 font-mono tracking-wider uppercase flex items-center gap-1.5">
                          <span className="inline-flex rounded-full h-2 w-2 bg-emerald-400 shrink-0" />
                          LIVE UPDATE
                        </span>
                        {isTargetSelf && (
                          <button
                            type="button"
                            onClick={() => setIsEditingTicker(true)}
                            title="Edit Live Update"
                            className="px-2 py-0.5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-300 rounded-md transition-all cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold"
                          >
                            <Pencil className="w-3 h-3" /> Edit Update
                          </button>
                        )}
                      </div>
                      <div className="flex items-center border rounded-xl overflow-hidden bg-zinc-950/90 border-pink-500/30 py-2 px-1 relative group/marquee cursor-default">
                        <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#090a0f] to-transparent z-[5] pointer-events-none" />
                        <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#090a0f] to-transparent z-[5] pointer-events-none" />
                        <div className="w-full relative flex items-center overflow-hidden">
                          <div className="flex whitespace-nowrap animate-[marquee_28s_linear_infinite] group-hover/marquee:[animation-play-state:paused] items-center">
                            <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-pink-200 px-6 flex items-center gap-2">
                              {normalizedTickerText}
                            </span>
                            <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-pink-200 px-6 flex items-center gap-2">
                              {normalizedTickerText}
                            </span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#0e1017] border border-zinc-800/80">
                      <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-1.5 min-w-0 truncate">
                        <span className="inline-flex rounded-full h-1.5 w-1.5 bg-emerald-400 shrink-0" />
                        <span className="truncate">No live update posted</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsEditingTicker(true)}
                        title="Post Live Update"
                        className="px-2 py-0.5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-300 rounded-md transition-all cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold shrink-0"
                      >
                        <Pencil className="w-2.5 h-2.5" /> Add Update
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Bio Section */}
              {isTargetSelf && isEditingBio ? (
                <div className="mt-3 bg-zinc-950 border border-pink-500/35 rounded-xl p-3 relative">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10px] uppercase font-bold text-pink-400 font-mono tracking-wider">
                      Edit Bio
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-mono text-zinc-500 font-bold tabular-nums">
                        {creativeBioDraft.length}/500
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          persistCreativeBioToSupabase(creativeBioDraft);
                          setIsEditingBio(false);
                          triggerNotification?.('Creative studio bio updated.');
                        }}
                        className="px-2.5 py-0.5 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white text-[9.5px] font-mono font-black rounded flex items-center gap-1 transition-all cursor-pointer"
                      >
                        <Check className="w-3 h-3" /> Save Bio
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingBio(false)}
                        className="px-2 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 text-[9.5px] font-mono font-bold rounded transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <textarea
                    maxLength={500}
                    value={creativeBioDraft}
                    onChange={(e) => setCreativeBioDraft(e.target.value.slice(0, 500))}
                    placeholder="Creative studio, visual art, merch production, and audio engineering."
                    className="w-full bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none font-mono italic"
                    rows={3}
                    autoFocus
                  />
                </div>
              ) : hasBioContent ? (
                <div className="mt-3 space-y-1">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[10px] font-bold text-zinc-400 font-mono tracking-wider uppercase">
                      Bio
                    </span>
                    {isTargetSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreativeBioDraft(resolvedBio);
                          setIsEditingBio(true);
                        }}
                        title="Edit Bio"
                        className="px-2 py-0.5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-300 rounded-md transition-all cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                      >
                        <Pencil className="w-3 h-3" /> Edit Bio
                      </button>
                    )}
                  </div>
                  <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3 text-xs text-zinc-300 leading-relaxed italic">
                    "{resolvedBio.trim()}"
                  </div>
                </div>
              ) : isTargetSelf ? (
                <div className="mt-2.5 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#0e1017] border border-zinc-800/80">
                  <span className="text-[10px] font-mono text-zinc-500 italic truncate">
                    Add a short studio bio
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCreativeBioDraft(resolvedBio);
                      setIsEditingBio(true);
                    }}
                    title="Edit Bio"
                    className="px-2 py-0.5 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-300 rounded-md transition-all cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold shrink-0"
                  >
                    <Pencil className="w-2.5 h-2.5" /> Add Bio
                  </button>
                </div>
              ) : null}

              {/* Creative Scene Specialties & Micro-Genres */}
              {genreSections && (
                <div className="mt-3 bg-zinc-950/80 border border-zinc-800/90 rounded-xl p-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-pink-400" />
                      <span>Scene Specialties &amp; Micro-Genres</span>
                    </span>
                    <span className="text-[9px] text-zinc-500 font-mono font-medium tabular-nums">
                      {genreSections.allGenres.length}{' '}
                      {genreSections.allGenres.length === 1 ? 'Tag' : 'Tags'}
                    </span>
                  </div>

                  <div className="space-y-2 max-h-52 overflow-y-auto custom-scrollbar p-0.5">
                    {Object.entries(genreSections.clusterMap).map(([clusterName, tags], idx) => (
                      <div
                        key={`${clusterName}-${idx}`}
                        className="bg-[#090a0f] border border-zinc-800/80 rounded-lg p-2"
                      >
                        <div className="text-[8.5px] font-mono font-bold uppercase tracking-wider text-pink-400 mb-1.5 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-pink-400/80" />
                          {clusterName}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {tags.map((genre, gIdx) => (
                            <span
                              key={`creative-tag-${clusterName}-${genre}-${gIdx}`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] leading-tight font-mono font-bold tracking-tight border bg-pink-950/40 border-pink-500/30 text-pink-200"
                            >
                              #{genre}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}

                    {genreSections.unassignedGenres.length > 0 && (
                      <div className="bg-[#090a0f] border border-zinc-800/80 rounded-lg p-2">
                        <div className="text-[8.5px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
                          Underground Micro-Genres
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {genreSections.unassignedGenres.map((genre, uIdx) => (
                            <span
                              key={`creative-unassigned-${genre}-${uIdx}`}
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] leading-tight font-mono font-bold tracking-tight border bg-zinc-900/70 border-zinc-800 text-zinc-300"
                            >
                              #{genre}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Highlight Track Player */}
              <div className="mt-4 mb-2 flex flex-col relative transition-all">
                <ProfileAnthemHeader
                  theme={cardTheme}
                  label="CURRENT HIGHLIGHT TRACK"
                  trackTitle={songTitle || undefined}
                  songUrl={songUrl || undefined}
                  isActive={Boolean(embedUrl || songUrl)}
                />

                {(songUrl && songUrl.includes('bandcamp.com')) ||
                (embedUrl && embedUrl.includes('bandcamp.com')) ? (
                  <div className="w-full my-1 max-w-full overflow-hidden">
                    <BandcampEmbedCard
                      embedUrl={embedUrl || songUrl}
                      pageUrl={songUrl}
                      trackTitle={songTitle}
                      artist={effTarget?.top_song_artist || cardDisplayName}
                      compact={true}
                      variant="profile"
                    />
                  </div>
                ) : (
                  <div className="w-full flex justify-center items-center my-1">
                    <CrtTvFrame>
                      <div className="w-full bg-black h-full overflow-hidden">
                        {embedUrl ? (
                          embedUrl.includes('spotify.com') ? (
                            <iframe
                              src={embedUrl}
                              width="100%"
                              height="100%"
                              frameBorder="0"
                              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                              loading="lazy"
                              className="w-full h-full"
                            />
                          ) : embedUrl.includes('soundcloud.com') ? (
                            <iframe
                              width="100%"
                              height="100%"
                              scrolling="no"
                              frameBorder="no"
                              allow="autoplay"
                              src={embedUrl}
                              className="w-full h-full"
                            />
                          ) : (
                            <iframe
                              src={embedUrl}
                              width="100%"
                              height="100%"
                              frameBorder="0"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                              allowFullScreen
                              className="w-full h-full"
                            />
                          )
                        ) : (
                          <div className="flex items-center gap-3 p-2 h-full bg-zinc-950/90">
                            <Disc className="w-8 h-8 text-pink-400 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[9px] font-mono uppercase text-zinc-500 tracking-wider">
                                AUDIO MATRIX READY
                              </div>
                              <div className="text-xs font-bold text-white truncate">
                                {songTitle ||
                                  (isTargetSelf
                                    ? 'No Highlight Track Selected (Click Edit Highlight Track)'
                                    : 'No Highlight Track Selected')}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </CrtTvFrame>
                  </div>
                )}

                {songTitle && (
                  <div className="w-full overflow-hidden bg-zinc-950/70 border border-zinc-800/80 rounded px-2 py-1 mb-1">
                    <MarqueeText
                      text={`CURRENT TRACK: ${songTitle}`}
                      className="text-[9.5px] font-mono text-zinc-300 font-bold uppercase tracking-wide"
                    />
                  </div>
                )}

                {isTargetSelf && (
                  <div className="mt-2 pt-2 border-t border-zinc-800/80 text-left relative">
                    {!isEditingTopSong ? (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setIsEditingTopSong(true)}
                          className="px-2 py-1 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 hover:border-pink-500/40 text-zinc-300 hover:text-pink-300 rounded-md transition-all cursor-pointer flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-widest"
                        >
                          <Pencil className="w-3 h-3" /> Edit Highlight Track
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2 bg-zinc-950 border border-pink-500/35 rounded-xl p-3">
                        <div className="flex justify-between items-center mb-1 gap-2">
                          <span className="text-[9px] text-pink-400 font-mono uppercase tracking-widest font-bold">
                            Update Highlight Track
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                persistHighlightTrackToSupabase(creativeAnthem);
                                setIsEditingTopSong(false);
                                triggerNotification?.('Creative highlight track updated.');
                              }}
                              className="px-2.5 py-0.5 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white text-[9.5px] font-mono font-black rounded flex items-center gap-1 transition-all cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> Save Track
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCreativeAnthem(resolveAtomicCreativeAnthem());
                                setIsEditingTopSong(false);
                              }}
                              className="px-2 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 text-[9.5px] font-mono font-bold rounded transition-all cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <div className="text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                              Artist / Band / Creator
                            </div>
                            <input
                              type="text"
                              value={creativeAnthem.artist}
                              onChange={(e) =>
                                setCreativeAnthem((prev) => ({
                                  ...prev,
                                  artist: e.target.value,
                                }))
                              }
                              placeholder="Artist or band name"
                              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                            />
                          </div>

                          <div>
                            <div className="text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                              Highlight Track Title
                            </div>
                            <input
                              type="text"
                              value={creativeAnthem.title}
                              onChange={(e) =>
                                setCreativeAnthem((prev) => ({
                                  ...prev,
                                  title: e.target.value,
                                }))
                              }
                              placeholder="Track or reel title"
                              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                            Media Embed URL (YouTube / Spotify / SoundCloud / Bandcamp)
                          </div>
                          <input
                            type="text"
                            value={creativeAnthem.url}
                            onChange={(e) =>
                              setCreativeAnthem((prev) => ({
                                ...prev,
                                url: e.target.value,
                              }))
                            }
                            placeholder="https://www.youtube.com/watch?v=... or Spotify / SoundCloud link"
                            className="w-full bg-[#090a0f] border border-zinc-800 focus:border-pink-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Commission & Booking Availability Card */}
              <div className="mt-3.5 bg-[#090a0f] border border-pink-500/25 rounded-2xl p-4 shadow-xl relative overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-800/80">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`p-2 rounded-xl border shrink-0 ${
                        isWaitlistFull
                          ? 'bg-amber-950/50 border-amber-500/35 text-amber-400'
                          : 'bg-pink-950/55 border-pink-500/35 text-pink-400'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-black uppercase tracking-wider text-white font-mono">
                          Commission &amp; Booking
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase border ${
                            isWaitlistFull
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full inline-block ${
                              isWaitlistFull ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                          />
                          {isWaitlistFull
                            ? `WAITLIST • EST. ${turnaroundEst}`
                            : `${openSlots}/${maxSlots} OPEN • ${turnaroundEst}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
                        {isWaitlistFull
                          ? `All ${maxSlots} active studio slots are booked. Submit an inquiry for the priority waitlist.`
                          : `Live capacity: ${activeCount} active project${
                              activeCount === 1 ? '' : 's'
                            } • Est. turnaround ${turnaroundEst}.`}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenCustomCommissionModal}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white rounded-xl text-xs font-black font-mono uppercase tracking-wider shadow-[0_0_18px_rgba(236,72,153,0.35)] transition-all cursor-pointer shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5 fill-current" />
                    {isWaitlistFull ? 'Join Waitlist' : 'Request Quote'}
                  </button>
                </div>

                {/* Compact Active Service Packages Preview */}
                {isCreativeDataLoading && !fetchedCreativeData && (
                  <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#0d0d11] px-3 py-2 text-[10px] font-mono text-zinc-400">
                    Syncing studio profile...
                  </div>
                )}
                {creativeLoadError && (
                  <div className="mt-3 rounded-xl border border-rose-500/35 bg-[#0d0d11] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-rose-300">{creativeLoadError}</span>
                    <button
                      type="button"
                      onClick={() => setCreativeRetryNonce((n) => n + 1)}
                      className="px-2 py-1 rounded-md border border-white/[0.12] bg-[#111116] text-[9px] font-mono font-bold uppercase text-zinc-200 cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {isPackagesLoading && activePackages.length === 0 && (
                  <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#0d0d11] px-3 py-2 text-[10px] font-mono text-zinc-400">
                    Loading service packages...
                  </div>
                )}
                {packagesLoadError && !isPackagesLoading && (
                  <div className="mt-3 rounded-xl border border-rose-500/35 bg-[#0d0d11] px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-rose-300">{packagesLoadError}</span>
                    <button
                      type="button"
                      onClick={() => setPackagesRetryNonce((n) => n + 1)}
                      className="px-2 py-1 rounded-md border border-white/[0.12] bg-[#111116] text-[9px] font-mono font-bold uppercase text-zinc-200 cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {activePackages.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9.5px] font-mono font-black uppercase tracking-wider text-pink-300 flex items-center gap-1.5">
                        <Package className="w-3 h-3 text-pink-400" />
                        Fixed-Scope Packages
                      </span>
                      <span className="text-[9px] font-mono text-zinc-500 tabular-nums">
                        {activePackages.length} active
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {activePackages.slice(0, 3).map((pkg: any) => {
                        const pkgCurrency = normalizeCurrencyCode(
                          pkg?.currency || profileCurrency,
                          profileCurrency
                        );
                        const pkgPrice = formatMinorCurrency(
                          Number(pkg?.price_cents || 0),
                          pkgCurrency
                        );
                        const days = Number(pkg?.turnaround_days || 0);
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            onClick={() => handleOpenPackageBooking(pkg)}
                            className="w-full text-left px-3 py-2 rounded-xl bg-[#0e1017] hover:bg-pink-950/20 border border-zinc-800/90 hover:border-pink-500/40 transition-all flex items-center justify-between gap-2.5 group cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11.5px] font-bold text-white group-hover:text-pink-200 truncate">
                                {pkg.title}
                              </div>
                              <div className="flex items-center gap-1.5 text-[9.5px] font-mono text-zinc-400 mt-0.5">
                                <span>{days > 0 ? `${days}d turnaround` : turnaroundEst}</span>
                                {pkg.category && (
                                  <>
                                    <span className="text-zinc-600">·</span>
                                    <span className="truncate">{pkg.category}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-black font-mono text-pink-300 tabular-nums">
                                {pkgPrice}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-pink-500/15 border border-pink-500/35 text-[9px] font-mono font-black uppercase text-pink-200 group-hover:bg-pink-500 group-hover:text-white transition-colors">
                                Book
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Compact Deliverables & Escrow Strip */}
                <div className="mt-3 pt-2.5 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[10px] font-mono">
                  <span className="text-zinc-400 flex items-center gap-1.5">
                    <Layers className="w-3 h-3 text-pink-400 shrink-0" />
                    <span>Print / Master Ready · {turnaroundEst}</span>
                  </span>
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 shrink-0" /> Payout Protection
                  </span>
                </div>
              </div>

              {/* Verified Client Endorsements Summary (omitted when empty so profile tabs sit higher on mobile) */}
              {publicReviewsList.length > 0 && currentTestimonial && (
                <div className="mt-3 bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 shadow-xl relative overflow-hidden">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/80">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="p-1.5 bg-pink-950/50 border border-pink-500/30 rounded-lg text-pink-400 shrink-0">
                        <Quote className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <h3 className="text-[11px] font-black uppercase tracking-wider text-white font-mono truncate">
                          Client Endorsements
                        </h3>
                        {averageRating && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-mono font-black uppercase bg-pink-500/10 border border-pink-500/30 text-pink-300 tabular-nums">
                            ★ {averageRating} ({publicReviewsList.length})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {publicReviewsList.length > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setTestimonialIndex(
                                (prev) =>
                                  (prev - 1 + publicReviewsList.length) % publicReviewsList.length
                              )
                            }
                            className="p-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                            title="Previous Endorsement"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[9.5px] font-mono font-bold text-zinc-400 px-0.5 tabular-nums">
                            {(testimonialIndex % publicReviewsList.length) + 1}/
                            {publicReviewsList.length}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setTestimonialIndex((prev) => (prev + 1) % publicReviewsList.length)
                            }
                            className="p-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                            title="Next Endorsement"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setProfileActiveTab('reviews')}
                        className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-pink-400 hover:text-pink-300 flex items-center gap-0.5 cursor-pointer transition-colors"
                      >
                        All <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 bg-zinc-950/90 border border-zinc-800/80 rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded-full bg-pink-950/80 border border-pink-500/40 text-pink-200 flex items-center justify-center text-[10px] font-black font-mono shrink-0">
                          {currentTestimonial.author
                            ? currentTestimonial.author.charAt(0).toUpperCase()
                            : 'C'}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-white truncate">
                            {currentTestimonial.author}
                            {currentTestimonial.group && (
                              <span className="text-[10px] text-zinc-400 font-normal">
                                {' '}
                                • {currentTestimonial.group}
                              </span>
                            )}
                          </h4>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 text-pink-400 shrink-0">
                        {Array.from({ length: currentTestimonial.rating || 5 }).map((_, i) => (
                          <Star
                            key={`testim-star-${currentTestimonial.id || 'cur'}-${i}`}
                            className="w-3 h-3 fill-pink-400"
                          />
                        ))}
                      </div>
                    </div>

                    <p className="text-xs text-zinc-300 font-sans italic leading-relaxed pl-2 border-l-2 border-pink-500/50 line-clamp-2">
                      "{currentTestimonial.text}"
                    </p>
                  </div>
                </div>
              )}

              {/* Full-Bleed Creative Profile Tabs */}
              <div className="mt-4 -mx-5">
                <ProfileTabBar
                  theme={cardTheme}
                  fullBleed
                  tabs={creativeTabs}
                  activeTab={activeCreativeTab}
                  onSelectTab={setProfileActiveTab}
                  layoutGroupId="creative-profile-tabs"
                />

                <div className="mt-3 px-4 sm:px-5 min-h-[200px]">
                  {activeCreativeTab === 'portfolio' && (
                    <div className="space-y-4 text-left">
                      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2 gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs font-mono font-black uppercase text-pink-400 tracking-wider flex items-center gap-2">
                            <Briefcase className="w-4 h-4 text-pink-500 shrink-0" /> Client
                            Portfolio Showcase
                          </h3>
                          <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                            Publicly cleared client works for artists, labels, and promoters.
                          </p>
                        </div>
                        <span className="px-2 py-0.5 bg-zinc-950 border border-zinc-800 text-zinc-400 rounded text-[9px] font-mono uppercase shrink-0 tabular-nums">
                          {combinedPublicItems.length}{' '}
                          {combinedPublicItems.length === 1 ? 'Work' : 'Works'}
                        </span>
                      </div>

                      {combinedPublicItems.length === 0 ? (
                        <div className="p-8 text-center bg-zinc-950/70 border border-dashed border-zinc-800 rounded-xl space-y-1.5">
                          <p className="text-xs font-mono font-bold uppercase text-zinc-400">
                            No public portfolio pieces published yet
                          </p>
                          <p className="text-[10px] text-zinc-500 font-sans">
                            Completed works published from the Creative Workspace (and not under
                            release embargo) appear here automatically.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3.5">
                          {combinedPublicItems.map((project: any, idx: number) => (
                            <div
                              key={`proj-${project.id}-${idx}`}
                              className="bg-zinc-950 border border-zinc-800/90 hover:border-pink-500/40 rounded-xl overflow-hidden transition-all group"
                            >
                              {project.image && (
                                <div className="relative h-36 overflow-hidden bg-black">
                                  <img
                                    src={project.image}
                                    alt={project.title}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 opacity-90 group-hover:opacity-100"
                                    referrerPolicy="no-referrer"
                                  />
                                  <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/80 border border-pink-500/40 text-pink-300 rounded text-[8px] font-mono font-bold uppercase">
                                    {project.status}
                                  </div>
                                  <div className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/80 border border-zinc-800 text-zinc-300 rounded text-[8px] font-mono">
                                    {project.category}
                                  </div>
                                </div>
                              )}
                              <div className="p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="text-xs font-bold text-white group-hover:text-pink-300 transition-colors truncate">
                                    {project.title}
                                  </div>
                                  {!project.image && (
                                    <span className="px-2 py-0.5 bg-pink-950/50 border border-pink-500/35 text-pink-300 rounded text-[8px] font-mono font-bold uppercase shrink-0">
                                      {project.status}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-pink-400/80 font-mono mt-0.5">
                                  Client: {project.client} ({project.year})
                                </div>
                                <p className="text-[10px] text-zinc-400 mt-1.5 line-clamp-2">
                                  {project.desc}
                                </p>
                                {project.link && /^https?:\/\//i.test(project.link) && (
                                  <a
                                    href={project.link}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 mt-2 text-[9.5px] font-mono font-bold text-pink-300 hover:text-white uppercase"
                                  >
                                    View Asset <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {activeCreativeTab === 'reviews' && (
                    <div className="space-y-4 text-left">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-zinc-800/80 pb-3 gap-3">
                        <div>
                          <h3 className="text-xs font-mono font-black uppercase text-pink-400 tracking-wider flex items-center gap-2">
                            <Star className="w-4 h-4 text-pink-500 fill-pink-500" /> Client
                            Reviews &amp; Endorsements
                          </h3>
                          <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                            Verified feedback and project ratings from clients and collaborators.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsAddingPublicReview(!isAddingPublicReview)}
                          className="px-3 py-1.5 bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 border border-pink-500/35 rounded-xl text-[10px] font-mono font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {isAddingPublicReview ? 'Close Form' : 'Leave Review'}
                        </button>
                      </div>

                      {isAddingPublicReview && (
                        <form
                          onSubmit={handleClientSubmitReview}
                          className="bg-zinc-950 border border-pink-500/30 rounded-2xl p-4 space-y-4 font-mono"
                        >
                          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                            <span className="text-[10px] uppercase font-bold text-pink-400 tracking-wider">
                              Submit a Client Review
                            </span>
                            <span className="text-[9px] text-zinc-500">Public Feedback</span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                                Your Name / Organization
                              </label>
                              <input
                                type="text"
                                required
                                className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-200 px-3 py-2 rounded-xl focus:outline-none focus:border-pink-500 text-xs"
                                placeholder="Your name or studio"
                                value={publicReviewName}
                                onChange={(e) => setPublicReviewName(e.target.value)}
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                                Role / Band / Label
                              </label>
                              <input
                                type="text"
                                required
                                className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-200 px-3 py-2 rounded-xl focus:outline-none focus:border-pink-500 text-xs"
                                placeholder="e.g. Band Member or Label Manager"
                                value={publicReviewGroup}
                                onChange={(e) => setPublicReviewGroup(e.target.value)}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                              Your Experience / Testimonial
                            </label>
                            <textarea
                              rows={3}
                              required
                              className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-200 px-3 py-2 rounded-xl focus:outline-none focus:border-pink-500 text-xs font-sans leading-relaxed"
                              placeholder="Describe delivery quality, communication, and turnaround..."
                              value={publicReviewText}
                              onChange={(e) => setPublicReviewText(e.target.value)}
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-1">
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] uppercase tracking-widest text-zinc-400 font-bold">
                                Rating:
                              </span>
                              <div className="flex items-center gap-1 bg-[#090a0f] border border-zinc-800 p-1.5 rounded-xl">
                                {[1, 2, 3, 4, 5].map((val) => (
                                  <button
                                    key={`score-${val}`}
                                    type="button"
                                    onClick={() => setPublicReviewScore(val)}
                                    className="p-0.5 cursor-pointer hover:scale-110 transition-transform"
                                  >
                                    <Star
                                      className={`w-4 h-4 ${
                                        publicReviewScore >= val
                                          ? 'fill-pink-400 text-pink-400'
                                          : 'text-zinc-700'
                                      }`}
                                    />
                                  </button>
                                ))}
                              </div>
                            </div>

                            <button
                              type="submit"
                              className="w-full sm:w-auto px-5 py-2 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white font-black uppercase text-[10px] tracking-wider rounded-xl transition-all cursor-pointer"
                            >
                              Post Review
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="space-y-3 pt-1">
                        {publicReviewsList.map((rev, idx) => (
                          <div
                            key={`${rev.id}-${idx}`}
                            className="bg-zinc-950 border border-zinc-800/90 rounded-2xl p-4 space-y-3"
                          >
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <div className="w-7 h-7 rounded-full bg-pink-950/60 border border-pink-500/35 text-pink-300 font-mono text-xs font-black flex items-center justify-center">
                                  {rev.author ? rev.author.slice(0, 2).toUpperCase() : 'CL'}
                                </div>
                                <div>
                                  <h4 className="text-xs font-black text-white font-mono">
                                    {rev.author}
                                  </h4>
                                  {rev.group && (
                                    <span className="text-[10px] text-zinc-500 font-mono">
                                      {rev.group}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="flex gap-0.5">
                                  {Array.from({ length: rev.rating || 5 }).map((_, i) => (
                                    <Star
                                      key={`rev-star-${rev.id || idx}-${i}`}
                                      className="w-3.5 h-3.5 fill-pink-400 text-pink-400"
                                    />
                                  ))}
                                </div>
                                {rev.date && (
                                  <span className="text-[9px] text-zinc-500 font-mono pl-1.5 border-l border-zinc-800">
                                    {rev.date}
                                  </span>
                                )}
                              </div>
                            </div>

                            <p className="text-[11.5px] text-zinc-300 font-sans leading-relaxed italic">
                              "{rev.text}"
                            </p>

                            {rev.creativeResponse && (
                              <div className="bg-pink-950/20 border-l-2 border-pink-500 rounded-r-xl p-3 mt-2 space-y-1 font-mono">
                                <div className="flex items-center gap-1.5 text-[9px] font-bold text-pink-400 uppercase tracking-wider">
                                  <MessageCircle className="w-3 h-3" />
                                  <span>Response from Creative</span>
                                  {rev.responseDate && (
                                    <span className="text-zinc-500 font-normal">
                                      ({rev.responseDate})
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-zinc-300 font-sans leading-relaxed">
                                  {rev.creativeResponse}
                                </p>
                              </div>
                            )}
                          </div>
                        ))}

                        {publicReviewsList.length === 0 && (
                          <div className="text-center py-10 bg-zinc-950/60 border border-dashed border-zinc-800 rounded-2xl p-6 space-y-2 font-mono">
                            <Star className="w-6 h-6 text-zinc-700 mx-auto" />
                            <p className="text-xs text-zinc-400">No client reviews submitted yet.</p>
                            <p className="text-[10px] text-zinc-500 font-sans">
                              Be the first client or collaborator to leave feedback for this
                              creative.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {activeCreativeTab === 'timeline' && (
                    <TimelineTab
                      profileId={selectedUserProfile?.creative_id || selectedUserProfile?.id}
                      userId={selectedUserProfile?.creative_id || selectedUserProfile?.id}
                      profileName={cardDisplayName}
                      isYou={isTargetSelf}
                      selectedUserProfile={selectedUserProfile}
                      targetProfile={targetProfile}
                      workspaceType="creative"
                      portalRole="creative"
                      triggerPictureViewer={triggerPictureViewer}
                      triggerNotification={triggerNotification}
                      feed={feed}
                    />
                  )}

                  {activeCreativeTab === 'gallery' && (
                    <GalleryTab
                      workspaceType="creative"
                      portalRole="creative"
                      profileId={
                        selectedUserProfile?.id ||
                        selectedUserProfile?.creative_id ||
                        selectedUserProfile?.creator_id
                      }
                      profileName={cardDisplayName}
                      isYou={isTargetSelf}
                      selectedUserProfile={selectedUserProfile}
                      userProfile={userProfile}
                      triggerPictureViewer={triggerPictureViewer}
                      setSelectedGalleryItem={setSelectedGalleryItem}
                      feed={feed}
                    />
                  )}
                </div>
              </div>

              {/* Report Profile Button */}
              {!isTargetSelf && (
                <div className="mt-8 pt-4 border-t border-zinc-800/80 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowReportModal?.(true)}
                    className="px-4 py-2 bg-zinc-950 hover:bg-rose-950/20 border border-zinc-800 hover:border-rose-500/30 text-zinc-500 hover:text-rose-400 rounded-full text-[10px] font-mono uppercase tracking-widest transition-all flex items-center gap-1.5 group cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-zinc-500 group-hover:text-rose-400" />{' '}
                    Report Profile
                  </button>
                </div>
              )}
            </div>
          </motion.div>

          {/* Commission Quote Inquiry Modal */}
          {showCommissionModal && (
            <div
              className="fixed inset-0 z-[1000005] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
              onClick={() => {
                setShowCommissionModal(false);
                setSelectedBookingPackage(null);
              }}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                onClick={(e) => e.stopPropagation()}
                className="bg-[#090a0f] border border-pink-500/35 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl relative overflow-hidden font-mono"
              >
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3 mb-4 gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="p-2 bg-pink-950/60 border border-pink-500/35 rounded-xl text-pink-400 shrink-0">
                      {selectedBookingPackage ? (
                        <Package className="w-4 h-4" />
                      ) : (
                        <Zap className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-black uppercase tracking-wider text-white truncate">
                        {selectedBookingPackage
                          ? 'Book Service Package'
                          : 'Request Commission Quote'}
                      </h3>
                      <p className="text-[10px] text-zinc-400 font-sans truncate">
                        Inquire with {cardDisplayName}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowCommissionModal(false);
                      setSelectedBookingPackage(null);
                    }}
                    className="p-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {selectedBookingPackage && (
                  <div className="mb-4 p-3 rounded-xl bg-pink-950/20 border border-pink-500/30 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-white truncate">
                        {selectedBookingPackage.title}
                      </span>
                      <span className="text-xs font-black text-pink-300 tabular-nums shrink-0">
                        {selectedBookingPackage.formattedPrice}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400">
                      <span>
                        {selectedBookingPackage.turnaroundLabel} ·{' '}
                        {selectedBookingPackage.revisionsCount} rev
                        {selectedBookingPackage.revisionsCount === 1 ? '' : 's'}
                      </span>
                      <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" /> Payout Protection
                      </span>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSendCommissionInquiry} className="space-y-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider block mb-1.5">
                      Service Deliverable Scope
                    </label>
                    <select
                      value={commissionService}
                      onChange={(e) => setCommissionService(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs px-3 py-2.5 rounded-xl focus:border-pink-500 focus:outline-none"
                    >
                      {selectedBookingPackage && (
                        <option value={selectedBookingPackage.title}>
                          {selectedBookingPackage.title} ({selectedBookingPackage.formattedPrice})
                        </option>
                      )}
                      <option value="Album Art & Gatefold Vinyl">
                        Album Art &amp; Gatefold Vinyl Layout (300 DPI)
                      </option>
                      <option value="Merch Design & Screenprint Separations">
                        Merch Design &amp; Screenprint Color Separations
                      </option>
                      <option value="Band Logo & Vector Branding">
                        Band Logo &amp; Vector Typographic Identity
                      </option>
                      <option value="Tour Poster & Promo Graphics">
                        Tour Poster &amp; Gig Promotional Graphics
                      </option>
                      <option value="Live Pit Photography Coverage">
                        Live Pit Show Photography
                      </option>
                      <option value="Audio Mixing & Mastering">
                        Audio Mixing &amp; Mastering
                      </option>
                      <option value="Video Production & Motion Visuals">
                        Video Production &amp; Motion Loops
                      </option>
                      <option value="Custom Creative Package">Custom Creative Package</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider block mb-1.5">
                        Target Timeline
                      </label>
                      <select
                        value={commissionTimeline}
                        onChange={(e) => setCommissionTimeline(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs px-3 py-2.5 rounded-xl focus:border-pink-500 focus:outline-none"
                      >
                        {selectedBookingPackage && (
                          <option value={selectedBookingPackage.turnaroundLabel}>
                            {selectedBookingPackage.turnaroundLabel}
                          </option>
                        )}
                        <option value="Standard (7–10 Days)">Standard (7–10 Days)</option>
                        <option value="Express Rush (48–72h)">Express Rush (48–72h)</option>
                        <option value="Same-Day / 24h Turnaround">Same-Day / 24h Delivery</option>
                        <option value="Flexible / Pre-Production">Flexible / Pre-Production</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider block mb-1.5">
                        {selectedBookingPackage ? 'Package Price' : 'Estimated Budget'}
                      </label>
                      <select
                        value={commissionBudget}
                        onChange={(e) => setCommissionBudget(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs px-3 py-2.5 rounded-xl focus:border-pink-500 focus:outline-none"
                      >
                        {selectedBookingPackage && (
                          <option value={selectedBookingPackage.formattedPrice}>
                            {selectedBookingPackage.formattedPrice} (Fixed Scope)
                          </option>
                        )}
                        {commissionBudgetOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase text-zinc-400 tracking-wider block mb-1.5">
                      Project Brief &amp; Specific Requests
                    </label>
                    <textarea
                      rows={3}
                      value={commissionBrief}
                      onChange={(e) => setCommissionBrief(e.target.value)}
                      placeholder="Briefly describe your vision, band/label name, deadline, and required deliverables..."
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs p-3 rounded-xl focus:border-pink-500 focus:outline-none font-sans"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCommissionModal(false);
                        setSelectedBookingPackage(null);
                      }}
                      className="px-4 py-2 bg-zinc-950 hover:bg-zinc-900 border border-zinc-800 text-zinc-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-[0_0_18px_rgba(236,72,153,0.35)] transition-all cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />{' '}
                      {selectedBookingPackage ? 'Send Booking Request' : 'Send Inquiry'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}

          {/* Fallback FollowersModal only if parent did not provide setViewingFollowersOrFollowing */}
          {internalFollowsModal && !setViewingFollowersOrFollowing && (
            <FollowersModal
              viewingFollowersOrFollowing={internalFollowsModal}
              setViewingFollowersOrFollowing={(val) => {
                setInternalFollowsModal(val);
              }}
              selectedUserProfile={selectedUserProfile}
              portalRole={portalRole}
              targetProfile={targetProfile}
              liveFollowsList={[]}
              allProfiles={allProfiles}
              userProfile={userProfile}
              setSelectedUserProfile={setSelectedUserProfile}
              triggerNotification={triggerNotification}
              getProfileForUser={getProfileForUser || ((u: any) => u)}
              normalizeLoadedProfile={normalizeLoadedProfile || ((p: any) => p)}
              handleFollowProfile={
                handleFollowProfile
                  ? async (u, a) => {
                      await Promise.resolve(handleFollowProfile(u, a));
                    }
                  : undefined
              }
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
