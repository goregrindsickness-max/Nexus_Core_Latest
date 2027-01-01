import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Pencil, X, ArrowLeft, Edit2, AlertTriangle, Briefcase, Plus, Ticket, MapPin, Disc, Tag, Pause, Play, Volume2, ChevronDown, ChevronLeft, ChevronRight, Music, Download, PlayCircle, ShoppingCart, SkipBack, Square, SkipForward, UserCheck, UserPlus, MessageSquare, Shield, ShoppingBag, Calendar, Award, Activity, Camera, FileUp, Flame, Shirt, Radio, History, Archive, Share2, BadgeCheck } from 'lucide-react';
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
import { useUserPresence } from '../../../lib/presence';
import { ROSTER_CATALOGS } from '../../../data/socialFeedMockData';
import { getSupabase, ensureValidSupabaseAuthSession, executeWithSchemaResilience } from '../../../supabase';
import { normalizeLoadedProfile } from '../../../services/profileService';
import { BAND_DETAIL_COLUMNS, selectProfilesSafe, selectPromotersSafe, cachedSupabaseQuery, fetchCachedShowsList, fetchCachedFollowCounts, invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { resolvePromoterHandle, resolvePromoterLogo, formatCleanLocation } from '../../../utils/bandProfileUtils';
import { getEmbedUrl, extractUUID } from '../../../utils/socialFeedUtils';
import { normalizeUuid } from '../../../utils/profileTimelineAndFollows';
import { generateDeterministicUUID } from '../../social/follows/followService';
import { communityBandManager, isCommunityBandRecord } from '../../../lib/communityBands';
import { isBandUnclaimedSeeded, isBandClaimPending, isBandVerified } from '../../../utils/bandClaimUtils';
import { isMiguelNameOrProfile } from '../../social/utils/profileUtils';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import MarqueeText from '../../MarqueeText';
import BandBookingModal from '../../social/modals/BandBookingModal';
import SubmitBandToPromoterModal from '../../social/modals/SubmitBandToPromoterModal';
import PromoterEventsModal from '../../social/modals/PromoterEventsModal';
import PromoterArchivesModal from '../../social/modals/PromoterArchivesModal';
import { ListenerMetric, calculateListenerMetrics } from '../../profile/SonicFootprint';
import { TimelineTab } from '../../profile/TimelineTab';
import { BandcampEmbedCard } from '../../social/embeds/BandcampEmbedCard';
import { ProfileMarketplaceTab } from '../../profile/ProfileMarketplaceTab';
import { GalleryTab } from '../../profile/GalleryTab';
import { CrtTvFrame } from '../../profile/CrtTvFrame';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { AffiliatedEntitiesSection } from '../../social/cards/AffiliatedEntitiesSection';
import { FestivalLineupCard } from '../../social/cards/FestivalLineupCard';
import { getEntityByIdOrSlug } from '../../../services/networkEntitiesService';
import { useLocalePreferences, formatCurrency, formatDateWithPreference, formatTimeWithPreference } from '../../../utils/localePreferences';
import {
  normalizeScopeId,
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

export type { ListenerMetric };
export { calculateListenerMetrics };

export const getReleaseCoverUrl = (release: any): string | null => {
  if (!release) return null;
  const url =
    release.cover_url ||
    release.cover_image ||
    release.coverUrl ||
    release.coverImage ||
    release.image_url ||
    release.imageUrl ||
    release.artwork_url ||
    release.artworkUrl ||
    release.artwork ||
    release.cover ||
    release.thumbnail ||
    release.thumbnailUrl ||
    release.thumbnail_url ||
    release.image ||
    release.poster ||
    release.flyer ||
    null;
  if (typeof url === 'string' && url.trim().length > 0 && !url.includes('undefined') && !url.includes('null')) {
    return url.trim();
  }
  return null;
};

/**
 * Resolves the localStorage scope ID for promoter custom events so viewing another
 * promoter never falls back to the signed-in viewer's userProfile.id.
 */
export function resolvePromoterCustomEventsScopeId(
  base: any,
  userProfile: any,
  isTargetExplicitSelf: boolean
): string | null {
  const scopeId =
    base?.user_id ||
    base?.id ||
    (isTargetExplicitSelf ? userProfile?.id : null) ||
    null;
  return scopeId ? String(scopeId).trim() : null;
}

import type { PublicProfileModalProps } from '../../social/modals/PublicProfileModal';
export const ProfileCard: React.FC<PublicProfileModalProps> = ({
  selectedUserProfile,
  setSelectedUserProfile,
  onBackProfile,
  profileHistory,
  targetProfile,
  userProfile,
  setUserProfile,
  portalRole = '',
  profileActiveTab,
  setProfileActiveTab,
  triggerPictureViewer,
  triggerNotification,
  allProfiles = [],
  handleFollowProfile,
  setViewingFollowersOrFollowing,
  openFloatingChat,
  bandJoinRequests,
  setBandJoinRequests,
  setLeftDrawerOpen,
  setDrawerCurrentView,
  openCheckout,
  setShowReportModal,
  setShowSubmitEpkModal,
  setShowAddItemModal,
  setShopBrandFilter,
  setSecondaryUserProfile,
  setActiveTab,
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
  rosterExpanded,
  setRosterExpanded,
  collectionTab,
  setCollectionTab,
  myCollections,
  collPlayerActiveId,
  setCollPlayerActiveId,
  collPlayerActiveTrackId,
  setCollPlayerActiveTrackId,
  collPlayerIsPlaying,
  setCollPlayerIsPlaying,
  setSelectedGalleryItem,
  selectedLabelBand,
  setSelectedLabelBand,
  profileActivePlaybackTrackId,
  setProfileActivePlaybackTrackId,
  profileIsPlaying,
  setProfileIsPlaying,
  profilePlaybackProgress,
  setProfilePlaybackProgress,
  getProfileForUser,
  supabase,
  liveProfileStats,
  setLiveProfileStats,
  feed,
  shows
}) => {
  const { prefs: localePrefs } = useLocalePreferences();
  const [liveRoutingStats, setLiveRoutingStats] = React.useState<{ toursCount: number; showsCount: number }>({ toursCount: 0, showsCount: 0 });
  const [promoterManagedShows, setPromoterManagedShows] = React.useState<any[]>([]);
  const calendarRailRef = React.useRef<HTMLDivElement>(null);
  const [showBandBookingModal, setShowBandBookingModal] = React.useState(false);
  const [showSubmitBandModal, setShowSubmitBandModal] = React.useState(false);
  const [showEventsModal, setShowEventsModal] = React.useState(false);
  const [showArchivesModal, setShowArchivesModal] = React.useState(false);
  const [isIsolatedStorefrontOpen, setIsIsolatedStorefrontOpen] = React.useState(false);
  const [storefrontPromoterData, setStorefrontPromoterData] = React.useState<any>(null);
  const [fetchedBandData, setFetchedBandData] = React.useState<any>(null);
  const [linkedBandData, setLinkedBandData] = React.useState<any>(null);
  const [fetchedProfileData, setFetchedProfileData] = React.useState<any>(null);
  const [fetchedPromoterRecord, setFetchedPromoterRecord] = React.useState<any>(null);
  const [isPromoterDataLoading, setIsPromoterDataLoading] = React.useState(false);
  const [promoterLoadError, setPromoterLoadError] = React.useState<string | null>(null);
  const [promoterRetryNonce, setPromoterRetryNonce] = React.useState(0);
  const [isEditingBio, setIsEditingBio] = React.useState(false);
  const [showStickyHeader, setShowStickyHeader] = React.useState(false);
  const [copiedShare, setCopiedShare] = React.useState(false);

  React.useEffect(() => {
    setShowStickyHeader(false);
    setCopiedShare(false);
  }, [selectedUserProfile?.id]);
  const isTargetExplicitSelf = Boolean(
    selectedUserProfile?.isYou ||
    targetProfile?.isYou ||
    (selectedUserProfile?.id && userProfile?.id && String(selectedUserProfile.id) === String(userProfile.id)) ||
    (selectedUserProfile?.email && userProfile?.email && selectedUserProfile.email.toLowerCase() === userProfile.email.toLowerCase())
  );

  const isOwnerMiguel = (isTargetExplicitSelf && isMiguelNameOrProfile(userProfile)) || (!isTargetExplicitSelf && (isMiguelNameOrProfile(selectedUserProfile) || isMiguelNameOrProfile(targetProfile)));

  const promoterMetaSource: Record<string, any> = React.useMemo(() => {
    const candidates = [
      fetchedProfileData?.promoter_metadata,
      selectedUserProfile?.promoter_metadata,
      targetProfile?.promoter_metadata,
      isTargetExplicitSelf ? userProfile?.promoter_metadata : null,
    ].filter((m) => m && typeof m === 'object' && !Array.isArray(m));
    return candidates.reduce((acc, cur) => ({ ...cur, ...acc }), {});
  }, [fetchedProfileData?.promoter_metadata, selectedUserProfile?.promoter_metadata, targetProfile?.promoter_metadata, userProfile?.promoter_metadata, isTargetExplicitSelf]);

  const personalUserUuid = normalizeUuid(
    fetchedProfileData?.id ||
      (isTargetExplicitSelf ? userProfile?.id : null) ||
      selectedUserProfile?.user_id ||
      targetProfile?.user_id
  );

  const promoterEntityUuid = React.useMemo(() => {
    const explicitCandidates = [
      fetchedPromoterRecord?.id,
      selectedUserProfile?.promoter_id,
      selectedUserProfile?.registered_promoter_id,
      targetProfile?.promoter_id,
      targetProfile?.registered_promoter_id,
      fetchedProfileData?.promoter_id,
      promoterMetaSource?.id,
      promoterMetaSource?.promoter_id,
      isTargetExplicitSelf ? userProfile?.promoter_id : null,
      isTargetExplicitSelf ? userProfile?.registered_promoter_id : null,
    ];
    for (const c of explicitCandidates) {
      const uid = normalizeUuid(c);
      if (uid) return uid;
    }
    const rawCandidate = normalizeUuid(selectedUserProfile?.raw_id || selectedUserProfile?.id || targetProfile?.id);
    if (
      rawCandidate &&
      (selectedUserProfile?.type === 'promoter' || selectedUserProfile?.isPromoterProfile) &&
      (!personalUserUuid || rawCandidate !== personalUserUuid)
    ) {
      return rawCandidate;
    }
    return null;
  }, [
    fetchedPromoterRecord?.id,
    selectedUserProfile?.promoter_id,
    selectedUserProfile?.registered_promoter_id,
    selectedUserProfile?.raw_id,
    selectedUserProfile?.id,
    selectedUserProfile?.type,
    selectedUserProfile?.isPromoterProfile,
    targetProfile?.promoter_id,
    targetProfile?.registered_promoter_id,
    targetProfile?.id,
    fetchedProfileData?.promoter_id,
    promoterMetaSource?.id,
    promoterMetaSource?.promoter_id,
    isTargetExplicitSelf,
    userProfile?.promoter_id,
    userProfile?.registered_promoter_id,
    personalUserUuid,
  ]);

  // Strictly isolated UUID for Promoter Page follows — NEVER reuses the owner's personal auth/profile UUID
  const promoterFollowTargetUuid = React.useMemo(() => {
    const distinctCandidates = [
      fetchedPromoterRecord?.id,
      selectedUserProfile?.promoter_id,
      selectedUserProfile?.registered_promoter_id,
      targetProfile?.promoter_id,
      targetProfile?.registered_promoter_id,
      fetchedProfileData?.promoter_id,
      promoterMetaSource?.id,
      promoterMetaSource?.promoter_id,
      isTargetExplicitSelf ? userProfile?.promoter_id : null,
      isTargetExplicitSelf ? userProfile?.registered_promoter_id : null,
      selectedUserProfile?.raw_id,
      selectedUserProfile?.id,
      targetProfile?.id,
    ];
    for (const c of distinctCandidates) {
      const uid = normalizeUuid(c);
      if (uid && (!personalUserUuid || uid !== personalUserUuid)) {
        return uid;
      }
    }
    const brandSeed = String(
      fetchedPromoterRecord?.entity_name ||
        fetchedPromoterRecord?.brand_name ||
        promoterMetaSource?.brand_name ||
        promoterMetaSource?.agency_name ||
        selectedUserProfile?.agency_name ||
        selectedUserProfile?.brand_name ||
        selectedUserProfile?.promoter_name ||
        selectedUserProfile?.name ||
        personalUserUuid ||
        'promoter-entity'
    )
      .trim()
      .toLowerCase();
    return generateDeterministicUUID(`promoter-page-${brandSeed}`);
  }, [
    fetchedPromoterRecord?.id,
    fetchedPromoterRecord?.entity_name,
    fetchedPromoterRecord?.brand_name,
    selectedUserProfile?.promoter_id,
    selectedUserProfile?.registered_promoter_id,
    selectedUserProfile?.raw_id,
    selectedUserProfile?.id,
    selectedUserProfile?.agency_name,
    selectedUserProfile?.brand_name,
    selectedUserProfile?.promoter_name,
    selectedUserProfile?.name,
    targetProfile?.promoter_id,
    targetProfile?.registered_promoter_id,
    targetProfile?.id,
    fetchedProfileData?.promoter_id,
    promoterMetaSource?.id,
    promoterMetaSource?.promoter_id,
    promoterMetaSource?.brand_name,
    promoterMetaSource?.agency_name,
    isTargetExplicitSelf,
    userProfile?.promoter_id,
    userProfile?.registered_promoter_id,
    personalUserUuid,
  ]);

  const promoterCardScopeId = normalizeScopeId(
    promoterEntityUuid ||
      selectedUserProfile?.user_id ||
      selectedUserProfile?.id ||
      targetProfile?.user_id ||
      targetProfile?.id ||
      userProfile?.id
  );

  // Real Supabase follow counts strictly for THIS promoter entity (never mirroring personal Industry Pro counts)
  const [promoterFollowStats, setPromoterFollowStats] = React.useState<{
    followers: number;
    following: number;
    isFollowedByMe?: boolean;
  }>({ followers: 0, following: 0 });

  React.useEffect(() => {
    let active = true;
    async function loadPromoterFollows() {
      if (!supabase || !promoterFollowTargetUuid) {
        if (active) setPromoterFollowStats({ followers: 0, following: 0, isFollowedByMe: false });
        return;
      }
      try {
        const counts = await fetchCachedFollowCounts(supabase, promoterFollowTargetUuid);
        let followedByMe = false;
        const myId = normalizeUuid(userProfile?.id);
        if (myId && myId !== promoterFollowTargetUuid) {
          const { data: folRow } = await supabase
            .from('follows')
            .select('id')
            .eq('follower_id', myId)
            .eq('followed_id', promoterFollowTargetUuid)
            .maybeSingle();
          if (folRow) followedByMe = true;
        }
        if (active) {
          setPromoterFollowStats({
            followers: counts.followers || 0,
            following: counts.following || 0,
            isFollowedByMe: followedByMe,
          });
          setSelectedUserProfile((prev: any) =>
            prev && prev.isFollowed !== followedByMe ? { ...prev, isFollowed: followedByMe } : prev
          );
        }
      } catch {
        if (active) setPromoterFollowStats({ followers: 0, following: 0 });
      }
    }
    loadPromoterFollows();
    return () => {
      active = false;
    };
  }, [supabase, promoterFollowTargetUuid, userProfile?.id]);

  const [promoterBioText, setPromoterBioText] = React.useState<string>(() => {
    const personalBio = (userProfile as any)?.bio;
    const fromProfile =
      selectedUserProfile?.promoter_metadata?.bio ||
      selectedUserProfile?.promoter_bio ||
      (isTargetExplicitSelf ? ((userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio) : '');
    if (fromProfile && fromProfile !== personalBio && !fromProfile.toLowerCase().includes('booking management')) return fromProfile;
    const stored = readScopedStorageItem('nexus_promoter_bio', promoterCardScopeId);
    if (stored && stored !== personalBio && !stored.toLowerCase().includes('booking management')) return stored;
    return '';
  });

  React.useEffect(() => {
    const personalBio = (userProfile as any)?.bio;
    const fromProfile =
      fetchedPromoterRecord?.bio ||
      fetchedProfileData?.promoter_metadata?.bio ||
      selectedUserProfile?.promoter_metadata?.bio ||
      selectedUserProfile?.promoter_bio ||
      (isTargetExplicitSelf ? ((userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio) : '');
    if (fromProfile && fromProfile !== personalBio && !fromProfile.toLowerCase().includes('booking management')) {
      setPromoterBioText(fromProfile);
      return;
    }
    const stored = readScopedStorageItem('nexus_promoter_bio', promoterCardScopeId);
    if (stored && stored !== personalBio && !stored.toLowerCase().includes('booking management')) {
      setPromoterBioText(stored);
    }
  }, [promoterCardScopeId, fetchedPromoterRecord?.bio, fetchedProfileData?.promoter_metadata?.bio, selectedUserProfile?.promoter_metadata?.bio, selectedUserProfile?.promoter_bio, userProfile?.promoter_metadata?.bio, userProfile?.promoter_bio, isTargetExplicitSelf]);

  // Unified single-source Promoter Featured Promo Video / Track (never mixing personal top_song_* or stale localStorage keys)
  const resolveAtomicPromoterAnthem = React.useCallback((): { url: string; artist: string; title: string } => {
    const clean = (v: any) => (typeof v === 'string' ? v.trim() : '');
    if (fetchedPromoterRecord) {
      const rUrl = clean(fetchedPromoterRecord.top_song_url || fetchedPromoterRecord.featured_youtube_url);
      const rArtist = clean(fetchedPromoterRecord.top_song_artist);
      const rTitle = clean(fetchedPromoterRecord.top_song_title);
      if (rUrl || rArtist || rTitle) {
        return { url: rUrl, artist: rArtist, title: rTitle };
      }
    }
    const mUrl = clean(promoterMetaSource?.top_song_url || promoterMetaSource?.featured_video_url || promoterMetaSource?.featured_youtube_url);
    const mArtist = clean(promoterMetaSource?.top_song_artist);
    const mTitle = clean(promoterMetaSource?.top_song_title);
    if (mUrl || mArtist || mTitle) {
      return { url: mUrl, artist: mArtist, title: mTitle };
    }
    try {
      const rawScoped = readScopedStorageItem('nexus_promoter_anthem', promoterCardScopeId);
      if (rawScoped) {
        const parsed = JSON.parse(rawScoped);
        if (parsed && typeof parsed === 'object') {
          return {
            url: clean(parsed.url),
            artist: clean(parsed.artist),
            title: clean(parsed.title),
          };
        }
      }
    } catch {}
    return { url: '', artist: '', title: '' };
  }, [
    fetchedPromoterRecord?.top_song_url,
    fetchedPromoterRecord?.featured_youtube_url,
    fetchedPromoterRecord?.top_song_artist,
    fetchedPromoterRecord?.top_song_title,
    promoterMetaSource?.top_song_url,
    promoterMetaSource?.featured_video_url,
    promoterMetaSource?.featured_youtube_url,
    promoterMetaSource?.top_song_artist,
    promoterMetaSource?.top_song_title,
    promoterCardScopeId,
  ]);

  const [isEditingTopSong, setIsEditingTopSong] = React.useState(false);
  const [promoterAnthem, setPromoterAnthem] = React.useState<{ url: string; artist: string; title: string }>(() => resolveAtomicPromoterAnthem());

  React.useEffect(() => {
    if (isEditingTopSong) return;
    const next = resolveAtomicPromoterAnthem();
    setPromoterAnthem((prev) =>
      prev.url === next.url && prev.artist === next.artist && prev.title === next.title ? prev : next
    );
  }, [isEditingTopSong, resolveAtomicPromoterAnthem]);

  const handleAnthemUrlChange = (val: string) => {
    setPromoterAnthem((prev) => ({ ...prev, url: val }));
  };

  const handleAnthemArtistChange = (artist: string) => {
    setPromoterAnthem((prev) => ({ ...prev, artist }));
  };

  const handleAnthemTitleChange = (title: string) => {
    setPromoterAnthem((prev) => ({ ...prev, title }));
  };

  const handleSaveAnthem = async () => {
    const url = (promoterAnthem.url || '').trim();
    const artist = (promoterAnthem.artist || '').trim();
    const title = (promoterAnthem.title || '').trim();
    const nextAnthem = { url, artist, title };

    setPromoterAnthem(nextAnthem);
    setFetchedPromoterRecord((prev: any) =>
      prev
        ? {
            ...prev,
            top_song_url: url,
            featured_youtube_url: url,
            top_song_artist: artist,
            top_song_title: title,
          }
        : prev
    );

    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            promoter_metadata: {
              ...(prev?.promoter_metadata || {}),
              top_song_url: url,
              featured_video_url: url,
              top_song_artist: artist,
              top_song_title: title,
            },
          }
        : null
    );

    setFetchedProfileData((prev: any) =>
      prev
        ? {
            ...prev,
            promoter_metadata: {
              ...(prev?.promoter_metadata || {}),
              top_song_url: url,
              featured_video_url: url,
              top_song_artist: artist,
              top_song_title: title,
            },
          }
        : null
    );

    if (setUserProfile && isTargetExplicitSelf) {
      setUserProfile((prev: any) =>
        prev
          ? {
              ...prev,
              promoter_metadata: {
                ...(prev?.promoter_metadata || {}),
                top_song_url: url,
                featured_video_url: url,
                top_song_artist: artist,
                top_song_title: title,
              },
            }
          : null
      );
    }

    try {
      writeScopedStorageItem('nexus_promoter_anthem', promoterCardScopeId, JSON.stringify(nextAnthem));
    } catch {}

    const sb = supabase || getSupabase();
    if (sb && userProfile?.id) {
      const targetPromoterId = promoterEntityUuid || userProfile?.promoter_id || userProfile?.registered_promoter_id;
      if (targetPromoterId) {
        await executeWithSchemaResilience(
          async (payload) => sb.from('promoters').update(payload).eq('id', targetPromoterId),
          {
            top_song_url: url,
            featured_youtube_url: url,
            top_song_title: title,
            top_song_artist: artist,
          }
        ).catch(() => {});
        invalidateSupabaseQueryCache('promoters:');
      }

      const nextPromoterMeta = {
        ...(promoterMetaSource || {}),
        top_song_url: url,
        featured_video_url: url,
        top_song_artist: artist,
        top_song_title: title,
      };
      await sb
        .from('profiles')
        .update({ promoter_metadata: nextPromoterMeta })
        .eq('id', userProfile.id)
        .then(() => {})
        .catch(() => {});
      invalidateSupabaseQueryCache('profile:detail:');
    }

    triggerNotification?.('Featured promo video updated.');
    setIsEditingTopSong(false);
  };

  // Promoter Live Update (strictly scoped to promoter entity, never personal update_ticker or labelRosterTicker)
  const sanitizePromoterLiveUpdate = (raw: any): string => {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const upper = trimmed.toUpperCase();
    if (
      upper === 'NO UPDATES POSTED YET' ||
      upper.includes('NAVIGATING THE NEXUS MATRIX') ||
      upper.includes('EXTREME SONIC') ||
      upper.includes('SEWER GASKET')
    ) {
      return '';
    }
    return trimmed;
  };

  const resolvePromoterLiveUpdate = React.useCallback((): string => {
    const candidates = [
      fetchedPromoterRecord?.update_ticker,
      fetchedPromoterRecord?.live_update,
      promoterMetaSource?.live_update,
      promoterMetaSource?.update_ticker,
      readScopedStorageItem('nexus_promoter_live_update', promoterCardScopeId),
    ];
    for (const c of candidates) {
      const clean = sanitizePromoterLiveUpdate(c);
      if (clean) return clean;
    }
    return '';
  }, [
    fetchedPromoterRecord?.update_ticker,
    fetchedPromoterRecord?.live_update,
    promoterMetaSource?.live_update,
    promoterMetaSource?.update_ticker,
    promoterCardScopeId,
  ]);

  const [isEditingTicker, setIsEditingTicker] = React.useState(false);
  const [tickerUpdateText, setTickerUpdateText] = React.useState<string>(() => resolvePromoterLiveUpdate());

  React.useEffect(() => {
    if (isEditingTicker) return;
    const nextTicker = resolvePromoterLiveUpdate();
    setTickerUpdateText((prev) => (prev === nextTicker ? prev : nextTicker));
  }, [isEditingTicker, resolvePromoterLiveUpdate]);

  const handleSaveTickerUpdate = async (newText: string) => {
    const cleanText = newText.trim().slice(0, 200);
    setTickerUpdateText(cleanText);
    try {
      writeScopedStorageItem('nexus_promoter_live_update', promoterCardScopeId, cleanText);
    } catch {}

    setFetchedPromoterRecord((prev: any) =>
      prev ? { ...prev, update_ticker: cleanText, live_update: cleanText } : prev
    );
    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            promoter_metadata: {
              ...(prev?.promoter_metadata || {}),
              live_update: cleanText,
              update_ticker: cleanText,
            },
          }
        : null
    );
    if (setUserProfile && isTargetExplicitSelf) {
      queueMicrotask(() => {
        setUserProfile((pPrev: any) =>
          pPrev
            ? {
                ...pPrev,
                promoter_metadata: {
                  ...(pPrev?.promoter_metadata || {}),
                  live_update: cleanText,
                  update_ticker: cleanText,
                },
              }
            : null
        );
      });
    }
    setIsEditingTicker(false);

    const sb = supabase || getSupabase();
    if (sb && userProfile?.id) {
      const targetPromoterId = promoterEntityUuid || userProfile?.promoter_id || userProfile?.registered_promoter_id;
      if (targetPromoterId) {
        await executeWithSchemaResilience(
          async (payload) => sb.from('promoters').update(payload).eq('id', targetPromoterId),
          { update_ticker: cleanText }
        ).catch(() => {});
        invalidateSupabaseQueryCache('promoters:');
      }
      const nextPromoterMeta = {
        ...(promoterMetaSource || {}),
        live_update: cleanText,
        update_ticker: cleanText,
      };
      await sb
        .from('profiles')
        .update({ promoter_metadata: nextPromoterMeta })
        .eq('id', userProfile.id)
        .then(() => {})
        .catch(() => {});
      invalidateSupabaseQueryCache('profile:detail:');
    }

    triggerNotification?.(cleanText ? 'Live update saved.' : 'Live update cleared.');
  };

  // Promoter Genres We Book (strictly from this promoter's Supabase record, never personal music taste)
  const resolvePromoterGenresFromEntity = React.useCallback((): string[] => {
    const normalizeList = (raw: any): string[] => {
      if (!Array.isArray(raw)) return [];
      return Array.from(
        new Set(
          raw
            .map((g: any) => (typeof g === 'string' ? g.trim() : ''))
            .filter(Boolean)
        )
      );
    };
    if (Array.isArray(fetchedPromoterRecord?.genres) && fetchedPromoterRecord.genres.length > 0) {
      return normalizeList(fetchedPromoterRecord.genres);
    }
    if (Array.isArray(promoterMetaSource?.genres) && promoterMetaSource.genres.length > 0) {
      return normalizeList(promoterMetaSource.genres);
    }
    if (Array.isArray(promoterMetaSource?.genre_tags) && promoterMetaSource.genre_tags.length > 0) {
      return normalizeList(promoterMetaSource.genre_tags);
    }
    if (
      (selectedUserProfile?.type === 'promoter' || selectedUserProfile?.isPromoterProfile) &&
      Array.isArray(selectedUserProfile?.genres) &&
      selectedUserProfile.genres.length > 0
    ) {
      return normalizeList(selectedUserProfile.genres);
    }
    try {
      const stored = readScopedStorageItem('nexus_promoter_genres', promoterCardScopeId);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return normalizeList(parsed);
      }
    } catch {}
    return [];
  }, [
    fetchedPromoterRecord?.genres,
    promoterMetaSource?.genres,
    promoterMetaSource?.genre_tags,
    selectedUserProfile?.type,
    selectedUserProfile?.isPromoterProfile,
    selectedUserProfile?.genres,
    promoterCardScopeId,
  ]);

  const [promoterGenresList, setPromoterGenresList] = React.useState<string[]>(() => resolvePromoterGenresFromEntity());
  const [isEditingGenres, setIsEditingGenres] = React.useState(false);
  const [genreDraftInput, setGenreDraftInput] = React.useState('');

  React.useEffect(() => {
    if (isEditingGenres) return;
    const nextGenres = resolvePromoterGenresFromEntity();
    setPromoterGenresList((prev) =>
      prev.length === nextGenres.length && prev.every((g, i) => g === nextGenres[i]) ? prev : nextGenres
    );
  }, [isEditingGenres, resolvePromoterGenresFromEntity]);

  const handleSavePromoterGenres = async (nextGenres: string[]) => {
    const cleaned = Array.from(new Set(nextGenres.map((g) => g.trim()).filter(Boolean)));
    setPromoterGenresList(cleaned);
    setFetchedPromoterRecord((prev: any) => (prev ? { ...prev, genres: cleaned } : prev));
    setSelectedUserProfile((prev: any) =>
      prev
        ? {
            ...prev,
            genres: cleaned,
            promoter_metadata: {
              ...(prev?.promoter_metadata || {}),
              genres: cleaned,
            },
          }
        : null
    );
    if (setUserProfile && isTargetExplicitSelf) {
      queueMicrotask(() => {
        setUserProfile((pPrev: any) =>
          pPrev
            ? {
                ...pPrev,
                promoter_metadata: {
                  ...(pPrev?.promoter_metadata || {}),
                  genres: cleaned,
                },
              }
            : null
        );
      });
    }
    try {
      writeScopedStorageItem('nexus_promoter_genres', promoterCardScopeId, JSON.stringify(cleaned));
      if (userProfile?.id) {
        writeScopedStorageItem('nexus_promoter_genres', userProfile.id, JSON.stringify(cleaned));
      }
    } catch {}

    const sb = supabase || getSupabase();
    if (sb && userProfile?.id) {
      const targetPromoterId = promoterEntityUuid || userProfile?.promoter_id || userProfile?.registered_promoter_id;
      if (targetPromoterId) {
        await executeWithSchemaResilience(
          async (payload) => sb.from('promoters').update(payload).eq('id', targetPromoterId),
          { genres: cleaned }
        ).catch(() => {});
        invalidateSupabaseQueryCache('promoters:');
      }
      const nextPromoterMeta = {
        ...(promoterMetaSource || {}),
        genres: cleaned,
      };
      await sb
        .from('profiles')
        .update({ promoter_metadata: nextPromoterMeta })
        .eq('id', userProfile.id)
        .then(() => {})
        .catch(() => {});
      invalidateSupabaseQueryCache('profile:detail:');
    }
  };

  React.useEffect(() => {
    let isMounted = true;
    async function loadProfileBandDataAndShows() {
      const base = selectedUserProfile || targetProfile;
      if (!base) return;

      if (isMounted) {
        setFetchedBandData(null);
        setLinkedBandData(null);
      }

      const targetRoleStr = (base?.role || base?.portalRole || '').toLowerCase();
      const isPersonal = !!(
        base?.isPersonal ||
        targetRoleStr === 'fan' ||
        targetRoleStr === 'industry pro' ||
        targetRoleStr === 'member' ||
        targetRoleStr === 'creative' ||
        targetRoleStr === 'promoter' ||
        targetRoleStr === 'label'
      );

      const isBand = !isPersonal && !!(
        base?.isBandProfile ||
        base?.type === 'band' ||
        targetRoleStr === 'band' ||
        targetRoleStr === 'artist'
      );

      const targetId = base.id || selectedUserProfile?.id;
      const targetName = base.band_name || base.name || base.bandName || selectedUserProfile?.name;

      // A) Fetch shows from Supabase table 'shows' to compute real Live Routing Status
      if (supabase && isBand && !isEgressCircuitBreakerActive()) {
        try {
          let showsList: any[] = [];
          const validUUID = targetId && extractUUID(targetId);
          if (validUUID || targetName) {
            const data = await fetchCachedShowsList(supabase, { limit: 500, ascending: true });
            if (data && data.length > 0) {
              showsList = data.filter((s: any) => 
                (validUUID && (s.band_id === validUUID || s.user_id === validUUID || s.creator_id === validUUID)) ||
                (targetName && (s.headliner?.toLowerCase().includes(targetName.toLowerCase()) || s.band_name?.toLowerCase().includes(targetName.toLowerCase())))
              );
            }
          }

          if (isMounted) {
            if (showsList.length > 0) {
              const distinctTours = new Set(
                showsList.map((s: any) => s.tour_name || s.tour_id || s.tour).filter(Boolean)
              );
              setLiveRoutingStats({
                toursCount: distinctTours.size,
                showsCount: showsList.length
              });
            } else {
              setLiveRoutingStats({ toursCount: 0, showsCount: 0 });
            }
          }
        } catch (e) {
          if (isMounted) setLiveRoutingStats({ toursCount: 0, showsCount: 0 });
        }
      } else {
        if (isMounted) setLiveRoutingStats({ toursCount: 0, showsCount: 0 });
      }

      // B) Fetch/Sync Band Data from Supabase 'bands' table
      if (supabase) {
        try {
          const validUUID = targetId && extractUUID(targetId);
          const lookupKey = validUUID || targetName?.trim()?.toLowerCase() || '';
          const record: any = lookupKey
            ? await cachedSupabaseQuery(`band:detail:${lookupKey}`, async () => {
                let found: any = null;
                if (validUUID) {
                  const { data } = await supabase
                    .from('bands')
                    .select(BAND_DETAIL_COLUMNS)
                    .eq('id', validUUID)
                    .maybeSingle();
                  if (data) found = data;

                  if (!found) {
                    const { data: creatorBand } = await supabase
                      .from('bands')
                      .select(BAND_DETAIL_COLUMNS)
                      .eq('creator_id', validUUID)
                      .order('created_at', { ascending: false })
                      .limit(1)
                      .maybeSingle();
                    if (creatorBand) found = creatorBand;
                  }
                }
                if (!found && targetName) {
                  const { data } = await supabase
                    .from('bands')
                    .select(BAND_DETAIL_COLUMNS)
                    .ilike('band_name', `%${targetName}%`)
                    .limit(1)
                    .maybeSingle();
                  if (data) found = data;
                }
                return found;
              })
            : null;

          if (isMounted && record) {
            setFetchedBandData(record);
          }
        } catch (err) {
          // Fallback silently
        }
      }

      // B2) Fetch Linked Band Data if profile has an associated band (for personal/industry pro/creative/promoter/label)
      try {
        let linkedBandRecord: any = null;
        const targetUserId = base?.id || selectedUserProfile?.id || targetProfile?.id;
        const validUUID = targetUserId && extractUUID(targetUserId);
        const targetBandId = base?.band_id || selectedUserProfile?.band_id || (base?.isYou ? userProfile?.band_id : null);
        const targetBandName = base?.band_name || base?.bandName || selectedUserProfile?.band_name || selectedUserProfile?.bandName || (base?.isYou ? (userProfile?.band_name || userProfile?.bandName) : null);

        if (supabase) {
          const validBandUUID = targetBandId ? extractUUID(targetBandId) : null;
          const queryName = targetBandName || targetName;
          const linkedKey = validBandUUID || validUUID || queryName?.trim()?.toLowerCase() || '';
          if (linkedKey) {
            linkedBandRecord = await cachedSupabaseQuery(`band:linked:${linkedKey}`, async () => {
              let found: any = null;
              if (validBandUUID) {
                try {
                  const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('id', validBandUUID).maybeSingle();
                  if (data) found = data;
                } catch (_) {}
              }

              if (!found && queryName) {
                try {
                  const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).ilike('band_name', `%${queryName.trim()}%`).limit(1).maybeSingle();
                  if (data) found = data;
                } catch (_) {}
              }

              if (!found && validUUID) {
                try {
                  const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('creator_id', validUUID).order('created_at', { ascending: false }).limit(25);
                  if (Array.isArray(data) && data.length > 0) {
                    const managed = data.filter(
                      (row: any) =>
                        !isBandUnclaimedSeeded(row) &&
                        !isBandClaimPending(row) &&
                        row.band_name?.toLowerCase() !== 'dying fetus'
                    );
                    found = managed.find((row: any) => isBandVerified(row)) || managed[0] || null;
                  }
                } catch (_) {}
              }
              return found;
            });
          }
        }

        if (!linkedBandRecord && (base?.isYou || selectedUserProfile?.isYou || userProfile?.id === targetUserId) && (userProfile?.bandName || userProfile?.band_name || userProfile?.band_id)) {
          try {
            const localBandStr = localStorage.getItem('nexus_my_band_profile');
            if (localBandStr) {
              const parsed = JSON.parse(localBandStr);
              if (parsed && !isCommunityBandRecord(parsed.id) && !isCommunityBandRecord(parsed.name || parsed.band_name)) {
                linkedBandRecord = parsed;
              }
            }
          } catch (_) {}

          if (!linkedBandRecord) {
            const isOwnerMiguel = (isTargetExplicitSelf && isMiguelNameOrProfile(userProfile)) || (!isTargetExplicitSelf && (isMiguelNameOrProfile(selectedUserProfile) || isMiguelNameOrProfile(targetProfile)));
            const veLogo = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396';
            const candidateBandLogo = (
              userProfile.band_logo || 
              userProfile.band_metadata?.logo_url || 
              (isOwnerMiguel ? veLogo : (userProfile.avatar_url || userProfile.avatar))
            );
            const userBand = (isOwnerMiguel ? 'Virulent Excision' : (userProfile.band_name || userProfile.bandName || ''))?.trim();
            if (userBand) {
              linkedBandRecord = {
                id: isOwnerMiguel ? 'cbddb810-259b-4230-9968-3d402dfdb872' : (userProfile.band_id || 'my_band_id'),
                band_name: userBand,
                name: userBand,
                logo_url: candidateBandLogo,
                genre: isOwnerMiguel ? 'Brutal Death Metal' : (userProfile.genre || 'Metal')
              };
            }
          }
        }

        if (isMounted) {
          if (linkedBandRecord) {
            setLinkedBandData(linkedBandRecord);
          } else if (targetBandName) {
            setLinkedBandData({
              id: targetBandId || `band_fallback_${Date.now()}`,
              band_name: targetBandName,
              name: targetBandName,
              genre: 'Metal / Hardcore'
            });
          } else {
            setLinkedBandData(null);
          }
        }
      } catch (err) {
        console.warn('Could not fetch linked band data:', err);
      }

      // C) Fetch Profile from 'profiles' table for full name, console handle, location, bio
      if (supabase) {
        try {
          await ensureValidSupabaseAuthSession(supabase).catch(() => {});
          const targetId = base?.id || selectedUserProfile?.id || targetProfile?.id;
          const targetEmail = base?.email || selectedUserProfile?.email;
          const targetHandle = base?.console_handle || base?.handle || base?.username || selectedUserProfile?.console_handle;
          const targetName = base?.full_name || base?.name || selectedUserProfile?.name;
          const validUUID = targetId && extractUUID(targetId);
          const profileCacheKey = validUUID || targetEmail?.trim()?.toLowerCase() || targetHandle?.trim()?.toLowerCase() || targetName?.trim()?.toLowerCase() || '';

          const profRecord: any = profileCacheKey
            ? await cachedSupabaseQuery(`profile:detail:${profileCacheKey}`, async () => {
                let found: any = null;
                if (validUUID) {
                  const { data } = await selectProfilesSafe((cols) => supabase.from('profiles').select(cols).eq('id', validUUID).maybeSingle());
                  if (data) found = data;
                }
                if (!found && targetEmail) {
                  const { data } = await selectProfilesSafe((cols) => supabase.from('profiles').select(cols).ilike('email', targetEmail.trim()).limit(1).maybeSingle());
                  if (data) found = data;
                }
                if (!found && targetHandle) {
                  const cleanHandle = targetHandle.replace('@', '').trim();
                  const { data } = await selectProfilesSafe((cols) => supabase.from('profiles').select(cols).ilike('console_handle', cleanHandle).limit(1).maybeSingle());
                  if (data) found = data;
                }
                if (!found && targetName) {
                  const { data } = await selectProfilesSafe((cols) => supabase.from('profiles').select(cols).or(`full_name.ilike.%${targetName.trim()}%,console_handle.ilike.%${targetName.trim()}%`).limit(1).maybeSingle());
                  if (data) found = data;
                }
                return found;
              })
            : null;

          if (isMounted && profRecord) {
            const normProf = normalizeLoadedProfile(profRecord);
            setFetchedProfileData(normProf);
            const promBio = normProf?.promoter_metadata?.bio || normProf?.promoter_bio;
            if (promBio && !promBio.toLowerCase().includes('booking management')) {
              setPromoterBioText(promBio);
            }
          }
        } catch (err) {
          // Fallback silently
        }

        // D) Fetch Promoter Record directly from Supabase 'promoters' table using schema-safe columns (public-readable)
        if (isMounted) {
          setIsPromoterDataLoading(true);
          setPromoterLoadError(null);
        }
        let promoterFetchFailed = false;
        try {
          const explicitPromId =
            base?.promoter_id ||
            base?.registered_promoter_id ||
            selectedUserProfile?.promoter_id ||
            targetProfile?.promoter_id ||
            (isTargetExplicitSelf ? (userProfile?.promoter_id || userProfile?.registered_promoter_id) : null);
          const targetId = base?.id || selectedUserProfile?.id || targetProfile?.id;
          const targetEmail = base?.email || selectedUserProfile?.email || (isTargetExplicitSelf ? userProfile?.email : null);
          const validPromUUID = explicitPromId && extractUUID(explicitPromId);
          const validUUID = targetId && extractUUID(targetId);
          const promoterKey = validPromUUID || validUUID || targetEmail?.trim()?.toLowerCase() || '';

          const promRecord: any = promoterKey
            ? await cachedSupabaseQuery(`promoters:detail:${promoterKey}`, async () => {
                let found: any = null;
                if (validPromUUID) {
                  const { data: pData } = await selectPromotersSafe((cols) =>
                    supabase.from('promoters').select(cols).eq('id', validPromUUID).limit(1).maybeSingle()
                  );
                  if (pData) found = pData;
                }
                if (!found && validUUID) {
                  const { data: pData } = await selectPromotersSafe((cols) =>
                    supabase.from('promoters').select(cols).or(`id.eq.${validUUID},user_id.eq.${validUUID}`).limit(1).maybeSingle()
                  );
                  if (pData) found = pData;
                }
                if (!found && targetEmail) {
                  const { data: pData } = await selectPromotersSafe((cols) =>
                    supabase.from('promoters').select(cols).ilike('email', targetEmail.trim()).limit(1).maybeSingle()
                  );
                  if (pData) found = pData;
                }
                return found;
              })
            : null;

          if (isMounted && promRecord) {
            setFetchedPromoterRecord(promRecord);
            if (promRecord.bio && !promRecord.bio.toLowerCase().includes('booking management')) {
              setPromoterBioText(promRecord.bio);
            }
          }
        } catch (_) {
          promoterFetchFailed = true;
        }

        // E) Count & collect ONLY live shows managed by THIS promoter entity (strictly excluding Community Shows)
        try {
          // Reuse shared 60s cached SHOW_LIST_COLUMNS query (includes promoter_id, is_community_flyer, publication_status)
          const fullDbShows: any[] = isEgressCircuitBreakerActive()
            ? []
            : await fetchCachedShowsList(supabase, { limit: 500, ascending: true });

          // Merge prop shows + DB shows (deduped by id, preferring the record with explicit promoter_id)
          const mergedById = new Map<string, any>();
          const addCandidate = (row: any) => {
            if (!row || typeof row !== 'object') return;
            const key = String(row.id || `${row.date || row.show_date || ''}-${row.show_name || row.festival_name || row.venue_name || ''}`).trim();
            if (!key) return;
            const existing = mergedById.get(key);
            if (!existing) {
              mergedById.set(key, row);
            } else {
              mergedById.set(key, { ...existing, ...row, promoter_id: row.promoter_id || existing.promoter_id });
            }
          };
          (Array.isArray(fullDbShows) ? fullDbShows : []).forEach(addCandidate);
          (Array.isArray(shows) ? shows : []).forEach(addCandidate);

          // Also include promoter-scoped custom events stored locally strictly for this promoter
          try {
            const customScopeId = resolvePromoterCustomEventsScopeId(
              base,
              userProfile,
              isTargetExplicitSelf
            );
            const customRaw = customScopeId
              ? readScopedStorageItem('nexus_promoter_custom_events', customScopeId)
              : null;
            if (customRaw) {
              const parsedCustom = JSON.parse(customRaw);
              if (Array.isArray(parsedCustom)) {
                parsedCustom.forEach((ev: any) => {
                  if (ev && typeof ev === 'object') {
                    addCandidate({
                      ...ev,
                      is_promoter_custom_event: true,
                    });
                  }
                });
              }
            }
          } catch (_) {}

          const promoterOwnerIds = new Set(
            [
              promoterEntityUuid,
              promoterFollowTargetUuid,
              base?.promoter_id,
              base?.registered_promoter_id,
              selectedUserProfile?.promoter_id,
              selectedUserProfile?.registered_promoter_id,
              isTargetExplicitSelf ? userProfile?.promoter_id : null,
              isTargetExplicitSelf ? userProfile?.registered_promoter_id : null,
              isTargetExplicitSelf ? userProfile?.id : null,
              base?.user_id,
            ]
              .map((v) => (v ? String(v).toLowerCase().trim() : ''))
              .filter(Boolean)
          );

          const promoterVenueIds = new Set(
            [
              promoterMetaSource?.home_venue?.id,
              ...(Array.isArray(promoterMetaSource?.saved_venues)
                ? promoterMetaSource.saved_venues.map((v: any) => v?.id)
                : []),
              (base as any)?.venue_id,
            ]
              .filter((id) => id && id !== 'home' && id !== 'saved' && id !== 'no-stages-placeholder')
              .map((v) => String(v).toLowerCase().trim())
          );

          const promoterBrandLower = String(
            promoterMetaSource?.brand_name ||
              promoterMetaSource?.agency_name ||
              base?.agency_name ||
              base?.brand_name ||
              base?.promoter_name ||
              base?.name ||
              ''
          )
            .trim()
            .toLowerCase();

          const promoterEmailLower = String(
            promoterMetaSource?.email ||
              base?.email ||
              (isTargetExplicitSelf ? userProfile?.email : '') ||
              ''
          )
            .trim()
            .toLowerCase();

          const communityBandIds = new Set<string>();
          try {
            communityBandManager.getAll().forEach((cb: any) => {
              if (cb?.id) communityBandIds.add(String(cb.id).trim().toLowerCase());
            });
          } catch (_) {}

          const managedShows = Array.from(mergedById.values())
            .filter((s: any) => {
              if (!s) return false;
              const statusLower = String(s.status || '').toLowerCase();
              if (
                s.is_published === false ||
                s.publication_status === 'draft' ||
                s.publication_status === 'embargoed_private' ||
                statusLower === 'draft' ||
                statusLower === 'embargoed' ||
                statusLower === 'deleted' ||
                statusLower === 'archived'
              ) {
                return false;
              }
              // Hard-exclude all Community Shows / community flyers / directory submissions
              if (
                s.is_community_flyer === true ||
                s.is_community_submitted === true ||
                s.is_community === true ||
                s.source === 'community' ||
                s.source === 'events_directory'
              ) {
                return false;
              }
              const sid = String(s.id || '');
              if (sid.startsWith('sh_comm_') || sid.startsWith('evt_')) return false;
              const showBandId = String(s.band_id || '').trim().toLowerCase();
              if (showBandId === 'community_hub' || showBandId.startsWith('community')) return false;

              if (s.is_promoter_custom_event === true) return true;

              const rawPromoterId = String(s.promoter_id || s.organizer_promoter_id || '').toLowerCase().trim();
              const matchesPromoterId = Boolean(rawPromoterId && promoterOwnerIds.has(rawPromoterId));
              const matchesVenueId = Boolean(s.venue_id && promoterVenueIds.has(String(s.venue_id).toLowerCase().trim()));
              const matchesPromoterEmail = Boolean(
                promoterEmailLower &&
                  s.promoter_email &&
                  String(s.promoter_email).toLowerCase().trim() === promoterEmailLower
              );
              const rawPromoterName = String(s.promoter_name || s.organizer_promoter_name || '').toLowerCase().trim();
              const matchesPromoterName = Boolean(
                promoterBrandLower &&
                  rawPromoterName &&
                  (rawPromoterName === promoterBrandLower || rawPromoterName.includes(promoterBrandLower))
              );

              // Block community-band shows unless explicitly tagged with this promoter's ID or brand
              if (showBandId && communityBandIds.has(showBandId) && !matchesPromoterId && !matchesPromoterName) {
                return false;
              }

              // Require explicit promoter ownership (never match solely on personal creator_id!)
              return matchesPromoterId || matchesVenueId || matchesPromoterEmail || matchesPromoterName;
            })
            .sort((a: any, b: any) => {
              const da = String(a.date || a.show_date || '9999-12-31');
              const db = String(b.date || b.show_date || '9999-12-31');
              return da.localeCompare(db);
            });

          if (isMounted) {
            setPromoterManagedShows(managedShows);
            const distinctTours = new Set(
              managedShows.map((s: any) => s.tour_name || s.tour_group_slug || s.tour_id).filter(Boolean)
            );
            setLiveRoutingStats({
              toursCount: distinctTours.size,
              showsCount: managedShows.length,
            });
            setIsPromoterDataLoading(false);
            setPromoterLoadError(
              promoterFetchFailed && managedShows.length === 0
                ? 'Could not load promoter details right now.'
                : null
            );
          }
        } catch (_) {
          if (isMounted) {
            setPromoterManagedShows([]);
            setLiveRoutingStats({ toursCount: 0, showsCount: 0 });
            setIsPromoterDataLoading(false);
            setPromoterLoadError('Could not load promoter shows right now.');
          }
        }
      }
    }

    loadProfileBandDataAndShows();
    return () => { isMounted = false; };
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.console_handle, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, promoterEntityUuid, promoterFollowTargetUuid, shows?.length, supabase, promoterRetryNonce]);

  const baseTarget = selectedUserProfile || targetProfile;

  // Sync follow state globally across all components
  React.useEffect(() => {
    const handleGlobalFollowUpdate = () => {
      if (!selectedUserProfile) return;
      const targetObj = { ...selectedUserProfile, ...baseTarget, ...fetchedPromoterRecord };
      const isFollowedNow = isProfileFollowedGlobally(targetObj);
      setSelectedUserProfile((prev: any) => (prev && prev.isFollowed !== isFollowedNow) ? { ...prev, isFollowed: isFollowedNow } : prev);
    };
    handleGlobalFollowUpdate();
    if (typeof window !== 'undefined') {
      window.addEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
      window.addEventListener('storage', handleGlobalFollowUpdate);
      return () => {
        window.removeEventListener(FOLLOW_EVENT_NAME, handleGlobalFollowUpdate);
        window.removeEventListener('storage', handleGlobalFollowUpdate);
      };
    }
  }, [selectedUserProfile?.id, selectedUserProfile?.name, baseTarget?.id, baseTarget?.name]);

  if (!selectedUserProfile) return null;

  const targetRole = (baseTarget?.role || baseTarget?.portalRole || baseTarget?.account_type || '').toLowerCase();

  const isExplicitPersonal = !!(
    baseTarget?.isPersonal ||
    baseTarget?.type === 'user' ||
    baseTarget?.isBandProfile === false ||
    targetRole === 'fan' ||
    targetRole.includes('industry') ||
    targetRole === 'member' ||
    targetRole === 'creative' ||
    targetRole === 'promoter' ||
    targetRole === 'label'
  );

  const isArtistOrBand = !isExplicitPersonal && !!(
    baseTarget?.isBandProfile ||
    baseTarget?.type === 'band' ||
    targetRole === 'artist' ||
    targetRole === 'band'
  );

  const isCurrentUserBand = isArtistOrBand && !!(
    baseTarget?.isYou ||
    baseTarget?.id === userProfile?.id ||
    baseTarget?.name === userProfile?.bandName
  );

  let localSavedBand: any = null;
  if (isCurrentUserBand) {
    try {
      const localStr = localStorage.getItem('nexus_my_band_profile');
      if (localStr) localSavedBand = JSON.parse(localStr);
    } catch (e) {}
  }

  const bData = isCurrentUserBand ? (fetchedBandData || localSavedBand) : null;

  const resolvedPromoterCover = (
    fetchedPromoterRecord?.promoter_cover_image ||
    fetchedPromoterRecord?.banner_url ||
    fetchedProfileData?.promoter_cover_image ||
    fetchedProfileData?.promoter_metadata?.banner_url ||
    fetchedProfileData?.promoter_metadata?.cover_url ||
    (isTargetExplicitSelf ? (userProfile?.promoter_cover_image || (userProfile?.promoter_metadata as any)?.banner_url || (userProfile?.promoter_metadata as any)?.cover_url) : null) ||
    baseTarget?.promoter_cover_image ||
    baseTarget?.cover_url ||
    baseTarget?.banner_url ||
    (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_cover') : null) ||
    'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-banner_1790307913635.webp?t=1790307913635'
  );

  const resolvedPromoterLogo = (
    fetchedPromoterRecord?.promoter_logo ||
    fetchedPromoterRecord?.logo_url ||
    fetchedPromoterRecord?.avatar_url ||
    fetchedPromoterRecord?.avatar ||
    fetchedProfileData?.promoter_logo ||
    fetchedProfileData?.promoter_metadata?.logo_url ||
    fetchedProfileData?.avatar_url ||
    fetchedProfileData?.avatar ||
    (isTargetExplicitSelf ? (userProfile?.promoter_logo || (userProfile?.promoter_metadata as any)?.logo_url || userProfile?.avatar_url) : null) ||
    baseTarget?.promoter_logo ||
    baseTarget?.logo_url ||
    baseTarget?.logo ||
    baseTarget?.avatar_url ||
    baseTarget?.avatar ||
    readScopedStorageItem('nexus_promoter_logo', baseTarget?.user_id || baseTarget?.id || userProfile?.id) ||
    resolvePromoterLogo(baseTarget || userProfile)
  );

  const resolvedPromoterBrandName = (
    fetchedPromoterRecord?.entity_name ||
    fetchedPromoterRecord?.brand_name ||
    fetchedProfileData?.promoter_brand ||
    fetchedProfileData?.promoter_agency ||
    fetchedProfileData?.promoter_name ||
    fetchedProfileData?.promoter_metadata?.brand_name ||
    (isTargetExplicitSelf ? (userProfile?.promoter_brand || userProfile?.promoter_agency || (userProfile?.promoter_metadata as any)?.brand_name) : null) ||
    baseTarget?.promoter_brand ||
    baseTarget?.promoter_agency ||
    baseTarget?.brand_name ||
    baseTarget?.name ||
    'Nexus Live Productions'
  );

  const resolvedPromoterHandleStr = (
    baseTarget?.promoter_handle ||
    fetchedProfileData?.promoter_handle ||
    (isTargetExplicitSelf ? resolvePromoterHandle(userProfile) : null) ||
    (resolvedPromoterBrandName ? `@${resolvedPromoterBrandName.replace(/\s+/g, '')}` : '@NexusLive')
  );

  const resolvedPromoterBioFinal = (
    promoterBioText ||
    fetchedPromoterRecord?.bio ||
    fetchedProfileData?.promoter_metadata?.bio ||
    fetchedProfileData?.promoter_bio ||
    (isTargetExplicitSelf ? ((userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio) : null) ||
    baseTarget?.promoter_metadata?.bio ||
    baseTarget?.promoter_bio ||
    'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.'
  );

  // Resolve Promoter Location strictly from ONE coherent promoter entity source (never mixing personal profiles.city with promoter state!)
  const resolvePromoterLocationFields = (): { city?: string; state_province?: string; country?: string; location?: string } => {
    const clean = (v: any) => (typeof v === 'string' ? v.trim() : '');
    const pickFromSource = (src: any) => {
      if (!src || typeof src !== 'object') return null;
      const city = clean(src.city);
      const state = clean(src.state_province || src.state);
      const country = clean(src.country);
      const rawLoc = clean(src.location);
      if (city || state || country) {
        return { city, state_province: state, country };
      }
      if (rawLoc) {
        return { location: rawLoc };
      }
      return null;
    };

    const fromPromoterRow =
      pickFromSource(fetchedPromoterRecord) ||
      pickFromSource(fetchedPromoterRecord?.home_venue);
    if (fromPromoterRow) return fromPromoterRow;

    const fromPromoterMeta =
      pickFromSource(promoterMetaSource) ||
      pickFromSource(promoterMetaSource?.home_venue);
    if (fromPromoterMeta) return fromPromoterMeta;

    if (baseTarget?.type === 'promoter' || baseTarget?.isPromoterProfile) {
      const fromBase = pickFromSource(baseTarget);
      if (fromBase) return fromBase;
    }

    return {};
  };

  const resolvedPromoterLocFields = resolvePromoterLocationFields();
  const resolvedPromoterLocationStr =
    formatLocationDisplay(resolvedPromoterLocFields) ||
    resolvedPromoterLocFields.location ||
    '';

  const unifiedAnthemTitle =
    promoterAnthem.artist && promoterAnthem.title
      ? `${promoterAnthem.artist} - ${promoterAnthem.title}`
      : (promoterAnthem.title || promoterAnthem.artist || '');

  const effTarget = {
    ...baseTarget,
    ...(promoterEntityUuid ? { promoter_id: promoterEntityUuid } : {}),
    portalRole: 'promoter',
    account_type: 'promoter',
    role: 'Promoter',
    type: 'promoter',
    isPromoterProfile: true,
    console_handle: resolvedPromoterHandleStr,
    handle: resolvedPromoterHandleStr,
    name: resolvedPromoterBrandName,
    agency_name: resolvedPromoterBrandName,
    promoter_agency: resolvedPromoterBrandName,
    promoter_brand: resolvedPromoterBrandName,
    promoter_name: resolvedPromoterBrandName,
    brand_name: resolvedPromoterBrandName,
    entity_name: resolvedPromoterBrandName,
    full_name: resolvedPromoterBrandName,
    avatar: resolvedPromoterLogo,
    avatar_url: resolvedPromoterLogo,
    logo: resolvedPromoterLogo,
    logo_url: resolvedPromoterLogo,
    promoter_logo: resolvedPromoterLogo,
    cover_url: resolvedPromoterCover,
    banner_url: resolvedPromoterCover,
    banner: resolvedPromoterCover,
    bio: resolvedPromoterBioFinal,
    promoter_bio: resolvedPromoterBioFinal,
    city: resolvedPromoterLocFields.city || '',
    state_province: resolvedPromoterLocFields.state_province || '',
    country: resolvedPromoterLocFields.country || '',
    location: resolvedPromoterLocationStr,
    genres: promoterGenresList,
    is_verified: Boolean(fetchedPromoterRecord?.is_verified || promoterMetaSource?.is_verified || baseTarget?.is_verified),
    top_song_url: promoterAnthem.url,
    featured_youtube_url: promoterAnthem.url,
    top_song_artist: promoterAnthem.artist,
    top_song_title: promoterAnthem.title,
    favoriteSong: unifiedAnthemTitle,
    ...(fetchedProfileData ? {
      registered_workspaces: fetchedProfileData.registered_workspaces || baseTarget.registered_workspaces,
      allowed_workspaces: fetchedProfileData.allowed_workspaces || baseTarget.allowed_workspaces,
    } : {}),
  };

  const prof = effTarget;
  const userPresence = useUserPresence(effTarget?.id || effTarget?.email || effTarget?.handle || effTarget?.name || selectedUserProfile?.id || selectedUserProfile?.email || selectedUserProfile?.name);
  const isOnline = selectedUserProfile?.isYou || userPresence?.isOnline || userPresence?.formatted?.statusType === 'online';
  const isRecentlyActive = userPresence?.formatted?.isRecentlyActive || userPresence?.formatted?.statusType === 'recent';
  const workspaces = prof?.registered_workspaces || prof?.workspaces || (prof?.isYou || prof?.id === userProfile?.id ? (userProfile?.registered_workspaces || userProfile?.workspaces) : []) || [];
  const isPro = prof?.is_pro === true;
  const r = (prof?.portalRole || prof?.role || prof?.account_type || targetRole || '').toLowerCase();
  const isBandProfile = !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

  const isSelfUserPro = Boolean(
    (userProfile?.id === effTarget?.id || effTarget?.isYou) &&
    (
      userProfile?.is_pro === true ||
      userProfile?.account_type === 'industry pro' ||
      userProfile?.account_type === 'industry_pro' ||
      userProfile?.account_type === 'pro' ||
      userProfile?.account_type === 'admin'
    )
  );
  const isProAccount = !!(
    prof?.account_type === 'industry pro' ||
    prof?.account_type === 'industry_pro' ||
    prof?.account_type === 'pro' ||
    prof?.active_workspace === 'industry_pro' ||
    isPro ||
    r.includes('industry') ||
    r.includes('pro') ||
    r.includes('creative') ||
    r.includes('promoter') ||
    r.includes('label') ||
    (Array.isArray(workspaces) && workspaces.some((w: any) => ['industry_pro', 'industry pro', 'pro', 'creative', 'promoter', 'label', 'band'].includes(typeof w === 'string' ? w.toLowerCase() : String(w?.type || '').toLowerCase()))) ||
    (Array.isArray(selectedUserProfile?.registered_workspaces) && selectedUserProfile.registered_workspaces.some((w: any) => ['industry_pro', 'industry pro', 'pro', 'creative', 'promoter', 'label', 'band'].includes(typeof w === 'string' ? w.toLowerCase() : String(w?.type || '').toLowerCase()))) ||
    isSelfUserPro
  );
  
  const cardTheme = resolveProfileCardTheme(effTarget, 'promoter');
  const isCardYou = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);
  const promoterCompanyName =
    effTarget?.promoter_metadata?.brand_name ||
    effTarget?.promoter_metadata?.agency_name ||
    effTarget?.promoter_agency ||
    effTarget?.promoter_brand ||
    effTarget?.promoter_name ||
    effTarget?.agency_name ||
    effTarget?.company_name ||
    (isTargetExplicitSelf
      ? userProfile?.promoter_metadata?.brand_name ||
        userProfile?.promoter_metadata?.agency_name ||
        userProfile?.promoter_agency ||
        userProfile?.promoter_brand ||
        userProfile?.promoter_name
      : null);
  const isPromoterAccountTitle = Boolean(
    effTarget?.type === 'promoter' ||
      effTarget?.account_type === 'promoter' ||
      effTarget?.role === 'Promoter' ||
      effTarget?.portalRole === 'promoter' ||
      targetRole === 'promoter' ||
      isTargetExplicitSelf
  );
  const cardDisplayName =
    (isPromoterAccountTitle && promoterCompanyName) ||
    effTarget.name ||
    effTarget.full_name ||
    effTarget.legalName ||
    effTarget.band_name ||
    (selectedUserProfile as any)?.full_name ||
    selectedUserProfile?.name ||
    'Promoter';
  const cardHandle =
    effTarget?.console_handle ||
    effTarget?.handle ||
    selectedUserProfile?.console_handle ||
    selectedUserProfile?.handle ||
    'promoter';
  const cardAvatarUrl =
    resolvedPromoterLogo || effTarget.avatar || effTarget.avatar_url || selectedUserProfile?.avatar || '';
  const cardFallbackInitials =
    String(cardDisplayName)
      .replace(/^@+/, '')
      .trim()
      .split(/\s+/)
      .map((part: string) => part[0])
      .filter(Boolean)
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'P';
  const followersDisplayCount = promoterFollowStats.followers;
  const followingDisplayCount = promoterFollowStats.following;

  const handleFollowAction = async () => {
    if (isCardYou) {
      return;
    }
    const isCurrentlyFollowed = Boolean(
      promoterFollowStats.isFollowedByMe ??
      (isProfileFollowedGlobally(effTarget) || isProfileFollowedGlobally(selectedUserProfile))
    );
    const nextFollowed = !isCurrentlyFollowed;
    const followTargetObj = {
      ...effTarget,
      id: promoterFollowTargetUuid,
      promoter_id: promoterFollowTargetUuid,
      name: cardDisplayName,
      role: 'Promoter',
      type: 'promoter',
      isPromoterProfile: true,
    };
    saveFollowStateGlobally(followTargetObj, nextFollowed);
    saveFollowStateGlobally(selectedUserProfile, nextFollowed);
    const diff = nextFollowed ? 1 : -1;
    setPromoterFollowStats((prev) => ({
      ...prev,
      followers: Math.max(0, prev.followers + diff),
      isFollowedByMe: nextFollowed,
    }));
    setSelectedUserProfile((prev: any) => {
      if (!prev) return null;
      return {
        ...prev,
        isFollowed: nextFollowed,
      };
    });
    if (promoterFollowTargetUuid) {
      invalidateSupabaseQueryCache(`follows:counts:${promoterFollowTargetUuid}`);
    }
    if (handleFollowProfile) {
      await handleFollowProfile(followTargetObj, nextFollowed ? 'follow' : 'unfollow');
    }
  };

  const handleShareProfile = async () => {
    const cleanHandle = String(cardHandle || 'promoter').replace(/^@+/, '');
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

  return (
    <>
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
            transition={{ type: "spring", damping: 28, stiffness: 360 }}
            className="relative w-full max-w-md bg-[#090a0f] rounded-2xl overflow-x-clip shrink-0 transition-all border"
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
              isYou={isCardYou}
              isFollowed={Boolean(selectedUserProfile?.isFollowed)}
              onFollowClick={handleFollowAction}
              onBack={() => (onBackProfile ? onBackProfile() : setSelectedUserProfile(null))}
              onClose={() => setSelectedUserProfile(null)}
              onShare={handleShareProfile}
              copied={copiedShare}
            />

            {/* Cover Banner */}
            <div className={`h-60 sm:h-64 w-full rounded-t-2xl bg-gradient-to-br ${cardTheme.bannerFallbackClass} relative overflow-hidden flex items-center justify-center group`}>
              {(effTarget.banner_url || effTarget.cover_url || effTarget.banner) ? (
                <img 
                  src={effTarget.banner_url || effTarget.cover_url || effTarget.banner} 
                  className="absolute inset-0 w-full h-full object-cover cursor-pointer group-hover:scale-105 transition-transform duration-500" 
                  alt="Cover Banner" 
                  onClick={(e) => {
                    e.stopPropagation();
                    const bannerUrl = effTarget.banner_url || effTarget.cover_url || effTarget.banner;
                    triggerPictureViewer?.({
                      photoId: `banner_${effTarget.id || selectedUserProfile.id || 'banner'}`,
                      profileId: effTarget.id || selectedUserProfile.id,
                      username: selectedUserProfile.name || 'User',
                      imageUrl: bannerUrl,
                      title: 'Profile Cover Banner',
                      caption: `Cover banner image of @${selectedUserProfile.name}`
                    });
                  }}
                />
              ) : (
                <>
                  <div className="absolute inset-0" style={cardTheme.ambientGlowStyle} />
                  <div className="absolute inset-0 opacity-[0.045] bg-[linear-gradient(to_right,#ffffff_1px,transparent_1px),linear-gradient(to_bottom,#ffffff_1px,transparent_1px)] bg-[size:18px_24px]" />
                </>
              )}

              {/* Extended cinematic multi-stop dissolve into #090a0f canvas */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent via-35% to-[#090a0f] pointer-events-none" />
              <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#090a0f] via-[#090a0f]/75 via-40% to-transparent pointer-events-none" />
              
              {selectedUserProfile.isYou && (
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-10">
                  <button 
                    onClick={() => {
                      setSelectedUserProfile(null);
                      setLeftDrawerOpen?.(true);
                      setDrawerCurrentView?.('profile');
                    }} 
                    className="px-3 py-1.5 bg-[#090a0f]/85 hover:bg-[#090a0f] text-white text-[10px] font-bold uppercase font-mono tracking-widest rounded-lg border border-white/15 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" /> Edit Cover
                  </button>
                </div>
              )}

              {/* Top Left: Glass Back Button */}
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
                title="Go back to previous profile card"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              {/* Top Right: Glass Share & Close Controls */}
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
                  {copiedShare ? <Check className={`w-4 h-4 ${cardTheme.accentTextClass}`} /> : <Share2 className="w-4 h-4" />}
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
              {/* Soft unclipped ambient Yellow radial aura behind hero */}
              <div
                className="pointer-events-none absolute -top-24 inset-x-0 h-56 opacity-80"
                style={cardTheme.ambientGlowStyle}
              />

              {selectedUserProfile.isYou && (
                <span className={`absolute -top-6 right-5 text-[10px] uppercase tracking-wider font-mono font-bold px-2.5 py-1 rounded-md border backdrop-blur-md z-20 ${cardTheme.selfChipClass}`}>
                  Your Profile
                </span>
              )}
              {/* Avatar section */}
              <div className="flex flex-col items-start mb-2 relative z-10 transform-gpu isolate">
                <div className="relative group/avatar -mt-24 sm:-mt-28 flex flex-col items-start">
                  <div 
                    className="relative p-[2.5px] rounded-full mb-2.5 cursor-pointer transition-transform duration-200 hover:scale-[1.03]"
                    style={cardTheme.avatarOuterRingStyle}
                    onClick={(e) => {
                      e.stopPropagation();
                      const avatarImg = resolvedPromoterLogo || effTarget.avatar || effTarget.avatar_url || selectedUserProfile.avatar;
                      triggerPictureViewer?.({
                        photoId: `avatar_${effTarget.id || selectedUserProfile.id || 'avatar'}`,
                        profileId: effTarget.id || selectedUserProfile.id,
                        username: effTarget.name || selectedUserProfile.name || 'Nexus Live Productions',
                        avatarUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        imageUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        title: 'Promoter Logo',
                        caption: `Official logo of ${effTarget.name || 'Nexus Live Productions'}`
                      });
                    }}
                  >
                    <div 
                      className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-zinc-950 flex items-center justify-center text-3xl font-black text-white shrink-0 overflow-hidden border-2 relative shadow-2xl"
                      style={{
                        borderColor: '#09090b'
                      }}
                    >
                      {(resolvedPromoterLogo || effTarget.avatar || effTarget.avatar_url) ? (
                        <img 
                          src={resolvedPromoterLogo || effTarget.avatar || effTarget.avatar_url} 
                          className="w-full h-full object-cover" 
                          alt="Promoter Logo" 
                          referrerPolicy="no-referrer" 
                        />
                      ) : (
                        <span className="font-bold">{(effTarget.name || 'P').slice(0, 2).toUpperCase()}</span>
                      )}
                      
                      {selectedUserProfile.isYou && (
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

                    {/* Live Online Status Indicator */}
                    <div 
                      className="absolute bottom-1 right-1 z-30 flex items-center justify-center pointer-events-none"
                      title={selectedUserProfile.isYou ? "Online (You)" : isOnline ? "Online Now" : isRecentlyActive ? "Recently Active" : "Offline"}
                    >
                      <span className="relative flex h-4 w-4 sm:h-4.5 sm:w-4.5">
                        {isOnline && (
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        )}
                        <span className={`relative inline-flex rounded-full h-4 w-4 sm:h-4.5 sm:w-4.5 border-2 border-zinc-950 ${
                          isOnline
                            ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.95)] ring-1 ring-emerald-400/60'
                            : isRecentlyActive
                            ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)] ring-1 ring-amber-400/50'
                            : 'bg-zinc-600 shadow-[0_0_6px_rgba(0,0,0,0.6)]'
                        }`} />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Identity: Display Name, Copyable Handle & Clean Inline Metadata */}
                <div className="w-full mt-0.5">
                  <h2 className="text-2xl font-black text-white uppercase tracking-tight font-display leading-tight">
                    <span>{cardDisplayName}</span>
                    {selectedUserProfile.isYou && (
                      <Shield className={`inline-block align-middle ml-2 -mt-0.5 w-4 h-4 shrink-0 ${cardTheme.accentIconClass}`} />
                    )}
                  </h2>

                  <ProfileHandleAndMeta
                    theme={cardTheme}
                    handle={cardHandle}
                    metaItems={[
                      resolvedPromoterLocationStr || null,
                      'Promoter & Live Booking',
                    ]}
                    triggerNotification={triggerNotification}
                  />

                  {/* Tiered Action Hierarchy: Dominant Yellow Follow CTA + Dark-Glass Utility Rail + Recessed Stats */}
                  {(() => {
                    const isYou = isCardYou;

                    const openDirectMessage = async (e: React.MouseEvent) => {
                      e.stopPropagation();
                      e.preventDefault();
                      if (isYou) return;

                      let targetId = effTarget?.id || (typeof targetProfile === 'string' ? targetProfile : null);
                      if (targetId && !targetId.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
                        const realProfile = allProfiles.find(p => p.email?.toLowerCase().trim() === targetId?.toLowerCase().trim());
                        if (realProfile?.id && realProfile.id.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
                          targetId = realProfile.id;
                        }
                      }
                      const targetName = effTarget?.full_name || effTarget?.name || effTarget?.console_handle || effTarget?.username || 'User';
                      if (!targetId) targetId = effTarget?.name || 'user';

                      window.dispatchEvent(
                        new CustomEvent('nexus_open_chat', {
                          detail: {
                            profile_id: targetId,
                            name: targetName,
                            username: targetName,
                            avatar_url: effTarget?.avatar || effTarget?.avatar_url || null,
                          },
                        })
                      );
                      openFloatingChat?.(targetId, effTarget);
                    };

                    return (
                      <div className="mt-4 space-y-2.5 w-full">
                        <div className="flex items-center gap-2">
                          {!isYou ? (
                            <button
                              type="button"
                              onClick={handleFollowAction}
                              className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${
                                selectedUserProfile?.isFollowed
                                  ? cardTheme.followedCtaClass
                                  : cardTheme.primaryCtaClass
                              }`}
                            >
                              {selectedUserProfile?.isFollowed ? (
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

                          {!isYou && (
                            <button
                              type="button"
                              onClick={openDirectMessage}
                              className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${cardTheme.utilityBtnClass}`}
                              title="Secure Direct Message"
                            >
                              <MessageSquare className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                              <span>Message</span>
                            </button>
                          )}
                        </div>

                        {/* Elevated Booking CTA — Immediately accessible above the fold for bands & agents */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setShowSubmitBandModal(true);
                          }}
                          className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-400/25 border border-amber-400/50 hover:border-amber-300 text-amber-200 hover:text-white font-mono font-black text-[11px] uppercase tracking-wider flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.99] shadow-[0_0_18px_rgba(245,158,11,0.12)]"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                            <span className="truncate">Submit Band to Play</span>
                          </span>
                          <span className="text-[9.5px] font-bold text-amber-300/90 bg-amber-950/70 border border-amber-500/35 px-2 py-0.5 rounded-md shrink-0">
                            BOOKING PITCH →
                          </span>
                        </button>

                        <ProfileStatsStrip
                          theme={cardTheme}
                          items={[
                            {
                              label: 'Followers',
                              value: followersDisplayCount,
                              onClick: () => setViewingFollowersOrFollowing?.('followers'),
                            },
                            {
                              label: 'Following',
                              value: followingDisplayCount,
                              onClick: () => setViewingFollowersOrFollowing?.('following'),
                            },
                            {
                              label: 'Shows',
                              value: liveRoutingStats.showsCount,
                              onClick: () => setProfileActiveTab('events'),
                            },
                          ]}
                          className="mt-1"
                        />
                      </div>
                    );
                  })()}
                </div>
              </div>

                {/* Promoter-Only Entity Badges */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-mono font-black px-2.5 py-0.5 rounded-md uppercase tracking-wider whitespace-nowrap bg-amber-950/60 border border-amber-500/45 text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.16)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    PROMOTER
                  </span>
                  {effTarget.is_verified && (
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-mono font-black px-2.5 py-0.5 rounded-md uppercase tracking-wider whitespace-nowrap bg-yellow-500/15 border border-yellow-400/45 text-yellow-200">
                      <BadgeCheck className="w-3 h-3 text-yellow-400 shrink-0" />
                      VERIFIED
                    </span>
                  )}
                </div>

                {/* Swipeable Upcoming Shows Calendar Strip — At-a-glance promoter dates without scrolling */}
                {(() => {
                  const todayIso = new Date().toISOString().slice(0, 10);
                  const upcomingShows = promoterManagedShows.filter((s: any) => {
                    const d = String(s?.date || s?.show_date || '').slice(0, 10);
                    return !d || d >= todayIso;
                  });

                  const parseCalendarParts = (rawDate?: string) => {
                    const clean = String(rawDate || '').trim();
                    const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
                    const dt = isoMatch
                      ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
                      : clean
                      ? new Date(clean)
                      : null;
                    if (!dt || Number.isNaN(dt.getTime())) {
                      return { month: 'TBA', day: '--', weekday: 'DATE', full: clean || 'TBA' };
                    }
                    return {
                      month: dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
                      day: String(dt.getDate()).padStart(2, '0'),
                      weekday: dt.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase(),
                      full: formatDateWithPreference(dt, localePrefs.dateFormat),
                    };
                  };

                  return (
                    <div className="mt-4 text-left">
                      <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-white/[0.08]">
                        <span className="text-[10px] font-mono font-black text-amber-300 uppercase tracking-widest flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>Upcoming Shows</span>
                          {upcomingShows.length > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[9px] tabular-nums">
                              {upcomingShows.length}
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-1">
                          {upcomingShows.length > 1 && (
                            <>
                              <button
                                type="button"
                                onClick={() => calendarRailRef.current?.scrollBy({ left: -260, behavior: 'smooth' })}
                                className="hidden sm:flex w-6 h-6 rounded-md bg-[#0e1017] hover:bg-zinc-800 border border-white/[0.08] hover:border-amber-400/50 text-zinc-400 hover:text-amber-300 items-center justify-center transition-colors cursor-pointer"
                                title="Previous shows"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => calendarRailRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}
                                className="hidden sm:flex w-6 h-6 rounded-md bg-[#0e1017] hover:bg-zinc-800 border border-white/[0.08] hover:border-amber-400/50 text-zinc-400 hover:text-amber-300 items-center justify-center transition-colors cursor-pointer"
                                title="Next shows"
                              >
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setProfileActiveTab('events')}
                            className="text-[9.5px] font-mono font-bold text-amber-300/90 hover:text-amber-200 uppercase tracking-wider px-1.5 py-0.5 rounded hover:bg-amber-500/10 transition-colors cursor-pointer"
                          >
                            All Events →
                          </button>
                        </div>
                      </div>

                      {upcomingShows.length === 0 ? (
                        <div className="px-3 py-2.5 rounded-xl bg-[#0e1017] border border-white/[0.07] flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-mono text-zinc-400 truncate">
                            {isCardYou
                              ? 'No upcoming shows announced yet — confirmed dates appear here.'
                              : 'No upcoming dates announced yet — follow for show alerts.'}
                          </span>
                          {isCardYou && (
                            <button
                              type="button"
                              onClick={() => setShowEventsModal(true)}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-mono font-bold text-[9.5px] uppercase tracking-wider shrink-0 cursor-pointer transition-colors"
                            >
                              Calendar
                            </button>
                          )}
                        </div>
                      ) : (
                        <div
                          ref={calendarRailRef}
                          className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-1.5 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        >
                          {upcomingShows.map((s: any, idx: number) => {
                            const dateParts = parseCalendarParts(s.date || s.show_date);
                            const showTitle = s.festival_name || s.show_name || s.tour_name || s.name || s.title || 'Live Show';
                            const lineupStr = Array.isArray(s.lineup)
                              ? s.lineup.map((item: any) => (typeof item === 'string' ? item : item?.band_name || item?.name || '')).filter(Boolean).join(', ')
                              : (s.lineup || s.headliner || '');
                            const venueLabel = [s.venue_name || s.venue, s.city, s.state_province || s.state].filter(Boolean).join(', ') || 'Venue TBA';
                            const currencyCode = s.currency || s.settlement_currency || localePrefs.currency;
                            const numericPrice = s.price != null
                              ? Number(String(s.price).replace(/[^0-9.]/g, ''))
                              : s.ticket_price != null
                              ? Number(String(s.ticket_price).replace(/[^0-9.]/g, ''))
                              : NaN;
                            const priceLabel = Number.isFinite(numericPrice) && numericPrice > 0
                              ? formatCurrency(numericPrice, currencyCode)
                              : numericPrice === 0
                              ? 'FREE'
                              : 'TBA';
                            const statusLabel = s.ticket_status
                              ? String(s.ticket_status).replace(/_/g, ' ').toUpperCase()
                              : 'ON SALE';
                            const doorsFormatted = s.doors_time
                              ? formatTimeWithPreference(s.doors_time, localePrefs.timeFormat)
                              : '';

                            return (
                              <div
                                key={`cal-strip-${s.id || showTitle}-${idx}`}
                                className="min-w-[240px] max-w-[260px] shrink-0 snap-start rounded-xl bg-[#0e1017] hover:bg-[#131722] border border-white/[0.08] hover:border-amber-400/50 p-2.5 transition-all flex flex-col justify-between gap-2 shadow-sm"
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  {/* Calendar Date Tile */}
                                  <div className="w-12 shrink-0 rounded-lg bg-[#090a0f] border border-amber-500/35 overflow-hidden text-center shadow-inner">
                                    <div className="bg-amber-500/20 text-amber-300 text-[8.5px] font-mono font-black uppercase tracking-widest py-0.5 border-b border-amber-500/25">
                                      {dateParts.month}
                                    </div>
                                    <div className="text-base font-black text-white leading-tight pt-0.5 tabular-nums font-mono">
                                      {dateParts.day}
                                    </div>
                                    <div className="text-[8px] font-mono font-bold text-zinc-400 pb-0.5 uppercase">
                                      {dateParts.weekday}
                                    </div>
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[8px] font-mono font-black uppercase tracking-wider">
                                        {statusLabel}
                                      </span>
                                      {doorsFormatted && (
                                        <span className="text-[8.5px] font-mono text-zinc-500 truncate">
                                          {doorsFormatted}
                                        </span>
                                      )}
                                    </div>
                                    <h4 className="text-[11.5px] font-black text-white uppercase tracking-tight truncate mt-0.5">
                                      {showTitle}
                                    </h4>
                                    {lineupStr && (
                                      <p className="text-[9.5px] font-mono text-zinc-300 truncate">
                                        {lineupStr}
                                      </p>
                                    )}
                                    <p className="text-[9px] font-mono text-zinc-500 truncate flex items-center gap-1 mt-0.5">
                                      <MapPin className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                      <span className="truncate">{venueLabel}</span>
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                                  <span className="text-[10.5px] font-mono font-black text-amber-300 tabular-nums">
                                    {priceLabel}
                                  </span>
                                  {(s.external_ticket_url || s.ticket_url) ? (
                                    <a
                                      href={s.external_ticket_url || s.ticket_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-mono font-black text-[9.5px] uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors"
                                    >
                                      <Ticket className="w-3 h-3" />
                                      <span>Tickets</span>
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openCheckout?.('ticket', {
                                          id: s.id,
                                          showId: s.id,
                                          name: showTitle,
                                          price: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : 25,
                                          currency: currencyCode,
                                          venue: venueLabel,
                                          date: dateParts.full,
                                        });
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-mono font-black text-[9.5px] uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer transition-colors"
                                    >
                                      <Ticket className="w-3 h-3" />
                                      <span>Tickets</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <AffiliatedEntitiesSection
                  variant="cards"
                  cardsHeading="Affiliated Network"
                  userProfile={userProfile}
                  targetProfile={effTarget}
                  isOwnProfile={Boolean(selectedUserProfile?.isYou)}
                  triggerNotification={triggerNotification}
                />

                {/* Interactive Festival Billing Card (when viewing a Festival Entity) & Affiliated Entities */}
                {(() => {
                  const matchedEntity =
                    (selectedUserProfile as any)?.entityData ||
                    getEntityByIdOrSlug(selectedUserProfile?.id) ||
                    getEntityByIdOrSlug(selectedUserProfile?.handle?.replace(/^@/, ''));
                  if (matchedEntity && matchedEntity.category === 'festival') {
                    return (
                      <div className="mt-3">
                        <FestivalLineupCard
                          entityId={matchedEntity.id}
                          isEditable={Boolean(selectedUserProfile?.isYou)}
                          triggerNotification={triggerNotification}
                        />
                      </div>
                    );
                  }
                  return null;
                })()}

                {/* Live Update Ticker (Hidden from public visitors when empty; compact prompt for owner) */}
                {(() => {
                  const hasLiveUpdate = Boolean(tickerUpdateText && tickerUpdateText.trim().length > 0);
                  if (!hasLiveUpdate && !isEditingTicker) {
                    if (!isCardYou) return null;
                    return (
                      <div className="mt-3.5">
                        <button
                          type="button"
                          onClick={() => setIsEditingTicker(true)}
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0e1017] hover:bg-[#131620] border border-dashed border-amber-500/30 hover:border-amber-400/55 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                        >
                          <span className="text-[11px] font-mono text-zinc-400 group-hover:text-amber-200 truncate">
                            Add a booking alert or tour update...
                          </span>
                          <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-amber-400 shrink-0 flex items-center gap-1">
                            <Pencil className="w-3 h-3" /> Add
                          </span>
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div className="mt-3.5 space-y-1.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[10px] font-bold text-amber-400 font-mono tracking-wider uppercase flex items-center gap-1.5">
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                          </span>
                          LIVE UPDATE
                        </span>
                        {isCardYou && !isEditingTicker && (
                          <button
                            type="button"
                            onClick={() => setIsEditingTicker(true)}
                            title="Edit Live Update"
                            className="px-2 py-0.5 bg-amber-950/50 hover:bg-amber-900/70 border border-amber-500/40 text-amber-300 hover:text-white rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold"
                          >
                            <Pencil className="w-3 h-3 text-amber-400" /> Edit
                          </button>
                        )}
                      </div>

                      {isEditingTicker ? (
                        <div className="bg-[#0e1017] border border-amber-500/45 rounded-xl p-3 space-y-2 shadow-[0_0_15px_rgba(245,158,11,0.12)] relative">
                          <div className="flex items-center justify-between">
                            <span className="text-[9.5px] font-mono text-amber-400 font-bold uppercase tracking-wider">
                              Edit Live Update
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] font-mono text-zinc-400 font-bold">
                                {tickerUpdateText.length}/200
                              </span>
                              <button
                                type="button"
                                onClick={() => handleSaveTickerUpdate(tickerUpdateText)}
                                className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 hover:text-amber-200 text-[9.5px] font-mono font-bold rounded-lg flex items-center gap-1 transition-all cursor-pointer"
                              >
                                <Check className="w-3 h-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTickerUpdateText(resolvePromoterLiveUpdate());
                                  setIsEditingTicker(false);
                                }}
                                className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 text-[9.5px] font-mono font-bold rounded-lg transition-all cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          <textarea
                            maxLength={200}
                            value={tickerUpdateText}
                            onChange={(e) => setTickerUpdateText(e.target.value.slice(0, 200))}
                            placeholder="Add a booking alert, tour routing gap, or show announcement (leave blank to hide)..."
                            className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-amber-400 rounded-lg p-2.5 text-xs text-amber-100 font-mono tracking-wide focus:outline-none focus:ring-1 focus:ring-amber-400/30 resize-none"
                            rows={2}
                            autoFocus
                          />
                        </div>
                      ) : (
                        <div className="flex items-center border rounded-xl overflow-hidden bg-amber-950/20 border-amber-500/35 shadow-[0_0_15px_rgba(245,158,11,0.1)] py-2.5 px-1 relative group/marquee cursor-default">
                          <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#090a0f] to-transparent z-[5] pointer-events-none" />
                          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#090a0f] to-transparent z-[5] pointer-events-none" />
                          <div className="w-full relative flex items-center overflow-hidden">
                            <div className="flex whitespace-nowrap animate-[marquee_28s_linear_infinite] group-hover/marquee:[animation-play-state:paused] items-center">
                              <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-amber-300 px-6 flex items-center gap-2">
                                {tickerUpdateText}
                              </span>
                              <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-amber-300 px-6 flex items-center gap-2">
                                {tickerUpdateText}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                 {/* PROMOTER BIO */}
                 {isCardYou && isEditingBio ? (
                   <div className="mt-3.5 bg-[#0e1017] border border-amber-500/40 rounded-xl p-3 relative">
                     <div className="flex items-center justify-between mb-1.5">
                       <label className="text-[10px] uppercase font-bold text-amber-400 font-mono tracking-wider flex items-center gap-1">
                         EDIT PROMOTER BIO
                       </label>
                       <div className="flex items-center gap-2">
                         <span className="text-[9px] font-mono text-zinc-500 font-bold">{(promoterBioText || '').length}/500</span>
                         <button
                           type="button"
                           onClick={async () => {
                             setIsEditingBio(false);
                             const cleanVal = (promoterBioText || '').trim();
                             try {
                               writeScopedStorageItem('nexus_promoter_bio', promoterCardScopeId, cleanVal);
                             } catch {}
                             const sb = supabase || getSupabase();
                             if (sb && userProfile?.id) {
                               const targetPromoterId = promoterEntityUuid || userProfile?.promoter_id || userProfile?.registered_promoter_id;
                               if (targetPromoterId) {
                                 await executeWithSchemaResilience(
                                   async (payload) => sb.from('promoters').update(payload).eq('id', targetPromoterId),
                                   { bio: cleanVal, description: cleanVal }
                                 ).catch(() => {});
                                 invalidateSupabaseQueryCache('promoters:');
                               }
                               await sb.from('profiles').update({
                                 promoter_metadata: {
                                   ...(promoterMetaSource || {}),
                                   bio: cleanVal,
                                 },
                               }).eq('id', userProfile.id).then(() => {}).catch(() => {});
                               invalidateSupabaseQueryCache('profile:detail:');
                             }
                             triggerNotification?.('Promoter bio saved.');
                           }}
                           className="px-2.5 py-0.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
                         >
                           <Check className="w-3 h-3" /> Save Bio
                         </button>
                       </div>
                     </div>
                     <textarea
                       maxLength={500}
                       value={promoterBioText}
                       onChange={(e) => {
                         const val = e.target.value.slice(0, 500);
                         setPromoterBioText(val);
                         setSelectedUserProfile((prev: any) => prev ? { ...prev, promoter_bio: val, promoter_metadata: { ...(prev.promoter_metadata || {}), bio: val } } : null);
                         if (setUserProfile) {
                           queueMicrotask(() => {
                             setUserProfile((pPrev: any) => pPrev ? {
                               ...pPrev,
                               promoter_bio: val,
                               promoter_metadata: {
                                 ...(pPrev.promoter_metadata || {}),
                                 bio: val
                               }
                             } : null);
                           });
                         }
                         try {
                           writeScopedStorageItem('nexus_promoter_bio', promoterCardScopeId, val);
                         } catch {}
                       }}
                       placeholder="Describe your booking company, markets, festivals, and venue partnerships..."
                       className="w-full bg-[#090a0f] border border-white/[0.08] hover:border-amber-500/35 focus:border-amber-400/65 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-400/25 font-mono"
                       rows={3}
                       autoFocus
                     />
                   </div>
                 ) : (
                   <div className="mt-3.5 space-y-1.5">
                     <div className="flex items-center justify-between px-0.5">
                       <span className="text-[10px] font-bold text-zinc-400 font-mono tracking-wider uppercase">
                         PROMOTER BIO
                       </span>
                       {isCardYou && (
                         <button
                           type="button"
                           onClick={() => setIsEditingBio(true)}
                           title="Edit Bio"
                           className="px-2 py-0.5 bg-[#0e1017] hover:bg-amber-950/40 border border-white/[0.08] hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 rounded-md transition-all cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                         >
                           <Pencil className="w-3 h-3 text-amber-400" /> Edit Bio
                         </button>
                       )}
                     </div>
                     <div className="bg-[#0e1017] border border-white/[0.08] rounded-xl p-3.5 text-xs text-zinc-300 leading-relaxed italic relative">
                       {`"${resolvedPromoterBioFinal}"`}
                     </div>
                   </div>
                 )}

                {/* Genres We Book Section — Strictly from this Promoter's Supabase Record */}
                {(() => {
                  const allGenres = promoterGenresList;
                  if (allGenres.length === 0 && !isCardYou && !isEditingGenres) return null;

                  const addDraftGenre = () => {
                    const clean = genreDraftInput.trim();
                    if (!clean) return;
                    const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
                    const next = Array.from(new Set([...allGenres, ...parts]));
                    setGenreDraftInput('');
                    handleSavePromoterGenres(next);
                  };

                  return (
                    <div className="mt-3.5 bg-[#0e1017] border border-white/[0.08] rounded-xl p-3 transition-colors">
                      <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-amber-400" />
                          <span>Genres We Book</span>
                        </span>
                        <div className="flex items-center gap-2">
                          {allGenres.length > 0 && (
                            <span className="text-[9px] text-zinc-500 font-mono font-medium">
                              {allGenres.length} {allGenres.length === 1 ? 'Genre' : 'Genres'}
                            </span>
                          )}
                          {isCardYou && (
                            <button
                              type="button"
                              onClick={() => setIsEditingGenres((prev) => !prev)}
                              className="px-2 py-0.5 rounded-md bg-amber-950/40 hover:bg-amber-950/70 border border-amber-500/35 text-amber-300 text-[9px] font-mono font-bold uppercase cursor-pointer transition-colors"
                            >
                              {isEditingGenres ? 'Done' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>

                      {allGenres.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto custom-scrollbar p-0.5">
                          {allGenres.map((genre, idx) => (
                            <span
                              key={`promoter-genre-${genre}-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] leading-tight font-mono font-semibold border transition-colors bg-amber-950/35 border-amber-500/30 text-amber-300"
                            >
                              <span>#{genre}</span>
                              {isCardYou && isEditingGenres && (
                                <button
                                  type="button"
                                  onClick={() => handleSavePromoterGenres(allGenres.filter((g) => g !== genre))}
                                  className="text-amber-400/70 hover:text-rose-400 cursor-pointer"
                                  aria-label={`Remove ${genre}`}
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] font-mono text-zinc-500">
                          No booking genres configured yet. Click Edit to add genres you book.
                        </p>
                      )}

                      {isCardYou && isEditingGenres && (
                        <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex items-center gap-1.5">
                          <input
                            type="text"
                            value={genreDraftInput}
                            onChange={(e) => setGenreDraftInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addDraftGenre();
                              }
                            }}
                            placeholder="Add genre (e.g. Brutal Death Metal, Slam)..."
                            className="flex-1 min-w-0 bg-[#090a0f] border border-white/[0.08] focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                          />
                          <button
                            type="button"
                            onClick={addDraftGenre}
                            disabled={!genreDraftInput.trim()}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-zinc-950 text-[10px] font-mono font-black uppercase cursor-pointer shrink-0"
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* Unified Single-Source Featured Promo Video / Track */}
              {(() => {
                const songUrl = promoterAnthem.url;
                const embedUrl = getEmbedUrl(songUrl);
                const songTitle = unifiedAnthemTitle;
                const hasPromoMedia = Boolean(songUrl || songTitle);

                if (!hasPromoMedia && !isEditingTopSong) {
                  if (!isCardYou) return null;
                  return (
                    <div className="mt-4 mb-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingTopSong(true)}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#0e1017] hover:bg-[#131620] border border-dashed border-amber-500/30 hover:border-amber-400/55 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                      >
                        <span className="text-[11px] font-mono text-zinc-400 group-hover:text-amber-200 truncate">
                          Add a featured promo video, festival teaser, or track...
                        </span>
                        <span className="text-[9.5px] font-mono font-bold uppercase tracking-wider text-amber-400 shrink-0 flex items-center gap-1">
                          <Plus className="w-3 h-3" /> Add Promo
                        </span>
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="mt-4 mb-2 flex flex-col relative transition-all">
                    <ProfileAnthemHeader
                      theme={cardTheme}
                      label="FEATURED PROMO VIDEO / TRACK"
                      trackTitle={songTitle || undefined}
                      songUrl={songUrl || undefined}
                      isActive={Boolean(embedUrl || songUrl)}
                    />

                    {((songUrl && songUrl.includes('bandcamp.com')) || (embedUrl && embedUrl.includes('bandcamp.com'))) ? (
                      <div className="w-full my-1 max-w-full overflow-hidden">
                        <BandcampEmbedCard
                          embedUrl={embedUrl || songUrl}
                          pageUrl={songUrl}
                          trackTitle={songTitle}
                          artist={promoterAnthem.artist || cardDisplayName}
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
                              <div className="flex items-center gap-3 p-3 h-full bg-[#090a0f]">
                                <Disc className="w-8 h-8 text-amber-400 animate-spin-slow shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-[9px] font-mono uppercase text-zinc-500 tracking-wider">FEATURED PROMO VIDEO</div>
                                  <div className="text-xs font-bold text-white truncate">
                                    {songTitle || (isCardYou ? 'Click Edit Promo to add a YouTube, Spotify, or Bandcamp link' : 'No promo video linked')}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </CrtTvFrame>
                      </div>
                    )}

                    {songTitle && (
                      <div className="w-full overflow-hidden bg-[#0e1017] border border-white/[0.08] rounded-lg px-2.5 py-1 mb-1">
                        <MarqueeText
                          text={`FEATURED: ${songTitle}`}
                          className="text-[9.5px] font-mono text-amber-200/90 font-bold uppercase tracking-wide"
                        />
                      </div>
                    )}

                    {isCardYou && (
                      <div className="mt-2 pt-2 border-t border-white/[0.07] text-left relative">
                        {!isEditingTopSong ? (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setIsEditingTopSong(true)}
                              className="px-2.5 py-1 bg-amber-950/40 hover:bg-amber-950/70 border border-amber-500/40 text-amber-300 hover:text-amber-200 rounded-md transition-all cursor-pointer flex items-center gap-1.5 text-[9.5px] font-mono uppercase tracking-wider"
                              title="Edit Featured Promo Video / Track"
                            >
                              <Pencil className="w-3 h-3" /> Edit Promo Video
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2.5 bg-[#0e1017] border border-amber-500/35 rounded-xl p-3">
                            <div className="flex justify-between items-center">
                              <span className="text-[9.5px] text-amber-400 font-mono font-bold uppercase tracking-widest">
                                Featured Promo Video / Track
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={handleSaveAnthem}
                                  className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-[9.5px] font-mono font-black rounded-md flex items-center gap-1 transition-all cursor-pointer"
                                >
                                  <Check className="w-3 h-3" /> Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPromoterAnthem(resolveAtomicPromoterAnthem());
                                    setIsEditingTopSong(false);
                                  }}
                                  className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 text-[9.5px] font-mono font-bold rounded-md cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                  <span>Artist / Event</span>
                                  {promoterAnthem.artist && (
                                    <button
                                      type="button"
                                      onClick={() => handleAnthemArtistChange('')}
                                      className="text-zinc-500 hover:text-rose-400 text-[8.5px] cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  value={promoterAnthem.artist}
                                  onChange={(e) => handleAnthemArtistChange(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                  placeholder="e.g. Nexus Live Productions"
                                  className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                                />
                              </div>

                              <div>
                                <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                  <span>Video / Track Title</span>
                                  {promoterAnthem.title && (
                                    <button
                                      type="button"
                                      onClick={() => handleAnthemTitleChange('')}
                                      className="text-zinc-500 hover:text-rose-400 text-[8.5px] cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  value={promoterAnthem.title}
                                  onChange={(e) => handleAnthemTitleChange(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                  placeholder="e.g. Official Festival Teaser 2026"
                                  className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                                />
                              </div>
                            </div>

                            <div>
                              <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                <span>Embed URL (YouTube / Spotify / Bandcamp / SoundCloud)</span>
                                {promoterAnthem.url && (
                                  <button
                                    type="button"
                                    onClick={() => handleAnthemUrlChange('')}
                                    className="text-zinc-500 hover:text-rose-400 text-[8.5px] cursor-pointer font-bold"
                                  >
                                    Clear URL
                                  </button>
                                )}
                              </div>
                              <input
                                type="text"
                                value={promoterAnthem.url}
                                onChange={(e) => handleAnthemUrlChange(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                placeholder="Paste YouTube, Spotify, Bandcamp, or SoundCloud URL"
                                className="w-full bg-[#090a0f] border border-white/[0.08] focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Booking CTA moved above the fold into the top action strip */}

              {/* Full-Bleed Profile Tabs & Content Section (edge-to-edge up to card border) */}
              <div className="mt-5 -mx-5">
                <ProfileTabBar
                  theme={cardTheme}
                  fullBleed
                  tabs={[
                    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'events', label: 'EVENTS', icon: <Calendar className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'archives', label: 'ARCHIVES', icon: <History className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> },
                  ]}
                  activeTab={profileActiveTab}
                  onSelectTab={setProfileActiveTab}
                  layoutGroupId="promoter-profile-tabs"
                />

                {/* Profile Tabs Content */}
                <div className="mt-3 px-1.5 sm:px-2 min-h-[200px]">
                {profileActiveTab === 'portfolio' && (
                  <div className="space-y-4 text-left">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div>
                        <h3 className="text-xs font-mono font-black uppercase text-fuchsia-400 tracking-wider flex items-center gap-2">
                          <Briefcase className="w-4 h-4 text-fuchsia-500" /> Client Portfolio Showcase
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                          Verified & completed client projects for artists, labels, and venues.
                        </p>
                      </div>
                      {selectedUserProfile.isYou && (
                        <button
                          onClick={() => {}}
                          className="px-2.5 py-1 bg-fuchsia-600/20 hover:bg-fuchsia-600/30 text-fuchsia-400 border border-fuchsia-500/30 rounded text-[10px] font-mono font-bold transition-colors flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Add Project
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[
                        {
                          title: "Devourment - Obscene Majesty Album Art",
                          client: "Relapse Records / Devourment",
                          category: "Album Artwork & Layout",
                          year: "2019",
                          status: "Verified & Delivered",
                          image: "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&q=80&w=400",
                          desc: "Full cover illustration, inner gatefold vinyl layout, and digital press kit graphics."
                        },
                        {
                          title: "Cryptic Slaughter Tour Poster Series",
                          client: "Live Nation & Metal Blade",
                          category: "Print & Tour Branding",
                          year: "2023",
                          status: "Verified & Delivered",
                          image: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=400",
                          desc: "Limited edition screenprinted posters for 18 North American tour dates."
                        }
                      ].map((project, idx) => (
                        <div key={`promoter-proj-${project.title}-${idx}`} className="bg-zinc-950 border border-zinc-900 hover:border-fuchsia-500/40 rounded-xl overflow-hidden transition-all group">
                          <div className="relative h-36 overflow-hidden bg-black">
                            <img src={project.image} alt={project.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 opacity-80 group-hover:opacity-100" />
                            <div className="absolute top-2 right-2 px-2 py-0.5 bg-black/80 border border-fuchsia-500/40 text-fuchsia-400 rounded text-[8px] font-mono font-bold uppercase">
                              {project.status}
                            </div>
                            <div className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/80 border border-zinc-800 text-zinc-300 rounded text-[8px] font-mono">
                              {project.category}
                            </div>
                          </div>
                          <div className="p-3">
                            <div className="text-xs font-bold text-white group-hover:text-fuchsia-400 transition-colors">{project.title}</div>
                            <div className="text-[10px] text-fuchsia-400/80 font-mono mt-0.5">Client: {project.client} ({project.year})</div>
                            <p className="text-[10px] text-zinc-400 mt-1.5 line-clamp-2">{project.desc}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(profileActiveTab === 'tickets' || profileActiveTab === 'events') && (
                  <div className="space-y-4 text-left">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div>
                        <h3 className="text-xs font-mono font-black uppercase text-yellow-400 tracking-wider flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-yellow-500" /> Confirmed Shows & Upcoming Festivals
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                          Official live calendar • Presale passes, tour routing, and festival lineups.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowEventsModal(true)}
                          className="px-2.5 py-1 bg-yellow-500 hover:bg-yellow-400 text-black rounded text-[10px] font-mono font-black transition-colors flex items-center gap-1 shadow-md cursor-pointer"
                        >
                          <Ticket className="w-3 h-3" /> View Interactive Portal
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {(() => {
                        const activeLiveShows = promoterManagedShows.map((s: any) => {
                          const lineupStr = Array.isArray(s.lineup)
                            ? s.lineup.map((item: any) => (typeof item === 'string' ? item : item?.band_name || item?.name || '')).filter(Boolean).join(', ')
                            : (s.lineup || s.headliner || s.name || 'Live Lineup');
                          const rawDate = s.date || s.show_date || '';
                          const formattedDate = rawDate ? formatDateWithPreference(rawDate, localePrefs.dateFormat) : 'TBA';
                          const formattedDoors = s.doors_time ? formatTimeWithPreference(s.doors_time, localePrefs.timeFormat) : '';
                          const currencyCode = s.currency || s.settlement_currency || localePrefs.currency;
                          const numericPrice = s.price != null
                            ? Number(String(s.price).replace(/[^0-9.]/g, ''))
                            : s.ticket_price != null
                            ? Number(String(s.ticket_price).replace(/[^0-9.]/g, ''))
                            : NaN;
                          return {
                            id: s.id,
                            title: s.festival_name || s.show_name || s.tour_name || s.name || s.title || 'Upcoming Live Show',
                            lineup: lineupStr,
                            venue: [s.venue_address || s.venue_name || s.venue || 'Venue TBA', s.city, s.state_province || s.state].filter(Boolean).join(', '),
                            date: `${formattedDate}${formattedDoors ? ` • ${formattedDoors}` : ''}`,
                            currency: currencyCode,
                            price: Number.isFinite(numericPrice) && numericPrice > 0
                              ? formatCurrency(numericPrice, currencyCode)
                              : numericPrice === 0
                              ? 'FREE'
                              : 'TBA',
                            numericPrice: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : 25,
                            externalTicketUrl: s.external_ticket_url || s.ticket_url || '',
                            status: s.ticket_status ? String(s.ticket_status).replace(/_/g, ' ').toUpperCase() : 'ON SALE',
                            thumbnail: s.flyer_url || s.image_url || s.cover_url || null,
                          };
                        });

                        if (isPromoterDataLoading && activeLiveShows.length === 0) {
                          return (
                            <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-6 text-center text-[10px] font-mono text-zinc-400">
                              Loading promoter shows &amp; calendar...
                            </div>
                          );
                        }

                        if (promoterLoadError && activeLiveShows.length === 0) {
                          return (
                            <div className="bg-[#0d0d11] border border-rose-500/35 rounded-xl p-6 text-center space-y-2.5">
                              <p className="text-[10px] font-mono text-rose-300">{promoterLoadError}</p>
                              <button
                                type="button"
                                onClick={() => setPromoterRetryNonce((n) => n + 1)}
                                className="px-3 py-1.5 rounded-lg border border-white/[0.12] bg-[#111116] hover:bg-white/[0.08] text-[10px] font-mono font-bold uppercase text-zinc-200 cursor-pointer"
                              >
                                Retry
                              </button>
                            </div>
                          );
                        }

                        if (activeLiveShows.length === 0) {
                          return (
                            <div className="bg-[#0e1017] border border-white/[0.08] rounded-xl p-8 text-center space-y-3">
                              <Calendar className="w-10 h-10 text-amber-400/60 mx-auto" />
                              <h4 className="text-xs font-mono font-bold text-zinc-300 uppercase tracking-wider">No Promoter-Managed Shows Listed</h4>
                              <p className="text-[10px] text-zinc-500 font-mono max-w-sm mx-auto">
                                Confirmed shows, tours, and festivals managed by {cardDisplayName} will appear here once published.
                              </p>
                              <button
                                type="button"
                                onClick={() => setShowEventsModal(true)}
                                className="mt-2 px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-black font-black text-[10px] uppercase font-mono rounded-lg transition-colors shadow-md cursor-pointer"
                              >
                                Open Live Calendar
                              </button>
                            </div>
                          );
                        }

                        return activeLiveShows.map((event, idx) => (
                          <div key={`promoter-ticket-${event.id || event.title}-${idx}`} className="bg-[#0e1017] border border-white/[0.08] hover:border-amber-400/45 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 transition-all">
                            {event.thumbnail && (
                              <img src={event.thumbnail} alt={event.title} className="w-20 h-20 rounded-lg object-cover border border-white/[0.08] shrink-0" />
                            )}
                            <div className="flex-1 min-w-0 text-left">
                              <div className="flex items-center gap-2">
                                <span className="px-1.5 py-0.5 bg-amber-500/15 text-amber-300 border border-amber-500/30 rounded text-[8px] font-mono font-bold uppercase">{event.status}</span>
                                <span className="text-[10px] font-mono text-zinc-400">{event.date}</span>
                              </div>
                              <h4 className="text-sm font-bold text-white uppercase tracking-wider mt-1 truncate">{event.title}</h4>
                              <div className="text-[11px] text-zinc-300 font-mono mt-0.5 truncate">{event.lineup}</div>
                              <div className="text-[10px] text-zinc-500 font-mono mt-0.5 flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-amber-400 shrink-0" /> {event.venue}
                              </div>
                            </div>
                            <div className="flex flex-col items-center sm:items-end justify-between w-full sm:w-auto border-t sm:border-t-0 border-white/[0.06] pt-2 sm:pt-0">
                              <span className="text-sm font-mono font-black text-amber-300 tabular-nums">{event.price}</span>
                              {event.externalTicketUrl ? (
                                <a
                                  href={event.externalTicketUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1.5 px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-black font-black rounded-lg text-[10px] uppercase font-mono transition-colors shadow-lg cursor-pointer inline-flex items-center justify-center"
                                >
                                  Buy Tickets
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openCheckout?.('ticket', { id: event.id, showId: event.id, name: event.title, price: event.numericPrice, currency: event.currency || localePrefs.currency, venue: event.venue, date: event.date });
                                  }}
                                  className="mt-1.5 px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-black font-black rounded-lg text-[10px] uppercase font-mono transition-colors shadow-lg cursor-pointer"
                                >
                                  Buy Tickets
                                </button>
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                {profileActiveTab === 'archives' && (
                  <div className="space-y-4 text-left">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div>
                        <h3 className="text-xs font-mono font-black uppercase text-amber-400 tracking-wider flex items-center gap-2">
                          <History className="w-4 h-4 text-amber-500" /> Historic Show Archives (2014 – 2024)
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                          A decade of underground extreme metal history • All past editions and milestone festivals.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowArchivesModal(true)}
                        className="px-2.5 py-1 bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 border border-amber-500/30 rounded text-[10px] font-mono font-bold transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Archive className="w-3 h-3" /> Full Archives Browser
                      </button>
                    </div>

                    <div className="space-y-3">
                      {[
                        {
                          year: 2026,
                          title: "Vader - Reign Forever Kingdom of Blood",
                          lineup: "Vader",
                          venue: "Haltom Theater, Haltom City TX",
                          date: "SEP 24, 2026",
                          milestone: "Texas Tour Headline Assault • 800 Capacity",
                          thumbnail: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=200"
                        },
                        {
                          year: 2024,
                          title: "Chicago Domination Fest 2024 (10-Year Anniversary Finale)",
                          lineup: "Defeated Sanity, Disgorge, Cephalotripsy, Internal Bleeding, Malignancy, Gorgasm, Kraanium, Brodequin",
                          venue: "Reggies Rock Club, Chicago IL",
                          date: "OCT 18 - 20, 2024",
                          milestone: "Decade Milestone Finale • 750+ Capacity Sellout",
                          thumbnail: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=200"
                        },
                        {
                          year: 2023,
                          title: "Chicago Domination Fest 2023 (9th Edition)",
                          lineup: "Devourment, Skinless, Mortal Decay, Visceral Disgorge, Short Bus Pile Up, Lust of Decay",
                          venue: "Reggies Rock Club, Chicago IL",
                          date: "OCT 20 - 22, 2023",
                          milestone: "Historic Slam Co-Headliner Package",
                          thumbnail: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=200"
                        },
                        {
                          year: 2022,
                          title: "Texas Domination Fest 2022 (Inaugural Expansion)",
                          lineup: "Putrid Pile, Devourment, Stabbing, Viral Load, Prophecy, Condemned",
                          venue: "The Rail Club Live, Fort Worth / Dallas TX",
                          date: "NOV 11 - 12, 2022",
                          milestone: "Official Southwest Territory Expansion",
                          thumbnail: "https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&q=80&w=200"
                        }
                      ].map((item, idx) => (
                        <div key={`promoter-archive-${item.title}-${idx}`} className="bg-zinc-950 border border-zinc-900 hover:border-amber-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 transition-all">
                          <div className="w-16 h-16 rounded-lg bg-zinc-900 border border-amber-500/30 flex flex-col items-center justify-center text-center shrink-0">
                            <span className="text-base font-black text-amber-400 font-mono leading-none">{item.year}</span>
                            <span className="text-[8px] font-mono text-zinc-500 uppercase mt-0.5">ARCHIVE</span>
                          </div>
                          <div className="flex-1 min-w-0 text-left">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded text-[8px] font-mono font-bold uppercase">{item.milestone}</span>
                              <span className="text-[10px] font-mono text-zinc-500">{item.date}</span>
                            </div>
                            <h4 className="text-sm font-bold text-white uppercase tracking-wider mt-1 truncate">{item.title}</h4>
                            <div className="text-[11px] text-zinc-300 font-mono mt-0.5 truncate">{item.lineup}</div>
                            <div className="text-[10px] text-zinc-500 font-mono mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-amber-500" /> {item.venue}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowArchivesModal(true)}
                            className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-amber-400 rounded text-[10px] uppercase font-mono font-bold transition-colors cursor-pointer shrink-0"
                          >
                            View Details
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {profileActiveTab === 'collection' && (
                  <div className="space-y-4 text-left">
                    <div className="mx-0 my-4 p-1.5 bg-zinc-950/80 border border-zinc-800/80 rounded-xl grid grid-cols-3 gap-1.5 shadow-inner">
                      <button
                        type="button"
                        onClick={() => setCollectionTab('tickets')}
                        className={`flex items-center justify-center space-x-2 py-2 text-xs font-semibold rounded-lg transition-all ${
                          collectionTab === 'tickets'
                            ? 'bg-zinc-800 text-white shadow-md border border-zinc-700/50'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                      >
                        <Ticket className={collectionTab === 'tickets' ? 'text-cyan-400' : 'text-zinc-500'} size={14}/>
                        <span>Tickets</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCollectionTab('music')}
                        className={`flex items-center justify-center space-x-2 py-2 text-xs font-semibold rounded-lg transition-all ${
                          collectionTab === 'music'
                            ? 'bg-zinc-800 text-white shadow-md border border-zinc-700/50'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                      >
                        <Disc className={collectionTab === 'music' ? 'text-cyan-400' : 'text-zinc-500'} size={14}/>
                        <span>Music</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCollectionTab('merch')}
                        className={`flex items-center justify-center space-x-2 py-2 text-xs font-semibold rounded-lg transition-all ${
                          collectionTab === 'merch'
                            ? 'bg-purple-950/50 text-purple-300 border border-purple-800/60 shadow-md'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/50'
                        }`}
                      >
                        <Shirt className={collectionTab === 'merch' ? 'text-purple-400' : 'text-zinc-500'} size={14}/>
                        <span>Merch</span>
                      </button>
                    </div>

                    <div className="space-y-3 pt-2">
                      {collectionTab === 'music' ? (
                        (() => {
                          const musicItems = myCollections.filter(item => item.type === 'music');
                          if (musicItems.length === 0) {
                            return (
                              <div className="text-center py-8 text-zinc-500 text-sm font-mono uppercase">
                                No music in your collection yet.
                              </div>
                            );
                          }

                          const activeMusicItem = musicItems.find(item => item.id === collPlayerActiveId) || musicItems[0];

                          return (
                            <div className="space-y-4">
                              <div className="bg-zinc-950 border border-zinc-900 p-4 rounded-2xl space-y-3">
                                <div className="text-center">
                                  <div className="text-[9px] font-mono text-zinc-500">NOW PLAYING</div>
                                  <div className="text-sm font-bold text-white mt-1 truncate">{activeMusicItem.data.title || activeMusicItem.data.name}</div>
                                  <div className="text-xs text-zinc-400 truncate">{activeMusicItem.data.band || activeMusicItem.data.artist || 'NEXUS'}</div>
                                </div>
                                <div className="flex justify-center">
                                  <button
                                    onClick={() => setCollPlayerIsPlaying(!collPlayerIsPlaying)}
                                    className="p-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-full transition-all"
                                  >
                                    {collPlayerIsPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                                  </button>
                                </div>
                              </div>
                              <div className="space-y-2">
                                {musicItems.map((item, mIdx) => (
                                  <div
                                    key={item.id ? `music-${item.id}-${mIdx}` : `music-${mIdx}`}
                                    onClick={() => {
                                      setCollPlayerActiveId(item.id);
                                      setCollPlayerActiveTrackId(`${item.id}_t1`);
                                      setCollPlayerIsPlaying(true);
                                    }}
                                    className={`p-3 bg-zinc-950 rounded-xl border flex items-center gap-3 cursor-pointer ${item.id === activeMusicItem.id ? 'border-cyan-500/50' : 'border-zinc-900'}`}
                                  >
                                    <img src={item.data.thumbnail} className="w-10 h-10 rounded object-cover" alt="" />
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs font-bold text-white truncate">{item.data.title || item.data.name}</div>
                                      <div className="text-[10px] text-zinc-500 truncate">{item.data.band || item.data.artist}</div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        (() => {
                          const filteredItems = myCollections.filter(item => {
                            if (collectionTab === 'tickets') return item.type === 'ticket';
                            return item.type === 'merch';
                          });

                          return (
                            <div className="space-y-4">
                              {filteredItems.length === 0 ? (
                                <div className="text-center py-10 bg-zinc-950/40 border border-zinc-900/50 rounded-xl">
                                  <div className="flex justify-center mb-3 opacity-50">
                                    {collectionTab === 'tickets' ? <Ticket size={32} className="text-zinc-500" /> : <Tag size={32} className="text-zinc-500" />}
                                  </div>
                                  <div className="text-zinc-400 text-sm font-bold uppercase tracking-wider mb-1">
                                    No {collectionTab.replace('_', ' ')} yet
                                  </div>
                                  <div className="text-zinc-600 text-xs px-6">
                                    Items you collect will appear here.
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {filteredItems.map((item, fIdx) => (
                                    <div key={item.id ? `item-${item.id}-${fIdx}` : `item-${fIdx}`} className="p-3 bg-zinc-950/60 border border-zinc-900 hover:border-zinc-700 transition-colors rounded-xl flex items-center gap-3 cursor-pointer">
                                      <img src={item.data.thumbnail || item.data.coverUrl || "https://placehold.co/150x150/18181b/ffffff?text=MERCH"} className="w-12 h-12 rounded-lg object-cover shrink-0 border border-zinc-800" alt="" />
                                      <div className="flex-1 min-w-0 text-left">
                                        <div className="text-xs font-black text-zinc-100 truncate uppercase tracking-wider">{item.data.name || item.data.title || 'Nexus Item'}</div>
                                        <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">{item.data.bandName || item.data.band || item.data.venue || 'Nexus HQ'}</div>
                                      </div>
                                      <div className="flex flex-col items-end gap-1">
                                        <span className="text-[9px] font-mono bg-zinc-900 border border-zinc-800 text-zinc-400 px-2 py-0.5 rounded shadow-sm">x{item.quantity}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </div>
                  </div>
                )}

                {profileActiveTab === 'timeline' && (
                  <TimelineTab
                    profileId={promoterEntityUuid || selectedUserProfile?.promoter_id || selectedUserProfile?.id}
                    userId={promoterEntityUuid || selectedUserProfile?.promoter_id || selectedUserProfile?.id}
                    profileName={cardDisplayName}
                    isYou={isCardYou}
                    selectedUserProfile={effTarget}
                    targetProfile={effTarget}
                    workspaceType="promoter"
                    portalRole="promoter"
                    triggerPictureViewer={triggerPictureViewer}
                    triggerNotification={triggerNotification}
                    feed={feed}
                  />
                )}

                {profileActiveTab === 'gallery' && (
                  <GalleryTab 
                    selectedUserProfile={selectedUserProfile}
                    userProfile={userProfile}
                    triggerPictureViewer={triggerPictureViewer}
                    setSelectedGalleryItem={setSelectedGalleryItem}
                    feed={feed}
                  />
                )}

                {profileActiveTab === 'tour' && (
                  <div className="bg-zinc-950/60 border border-zinc-900 rounded-xl p-4 text-center">
                    <MapPin className="w-8 h-8 text-emerald-500 mx-auto mb-3 opacity-50" />
                    <h4 className="text-zinc-300 font-mono text-sm uppercase tracking-widest font-black mb-1">Live Itinerary</h4>
                    <p className="text-zinc-500 text-[10px] uppercase font-mono max-w-[200px] mx-auto">Routing schedules and confirmed dates are managed via the professional backend.</p>
                  </div>
                )}

                {profileActiveTab === 'shop' && (
                  <ProfileMarketplaceTab 
                    selectedUserProfile={selectedUserProfile} 
                    openCheckout={openCheckout} 
                    triggerNotification={triggerNotification} 
                  />
                )}

                {profileActiveTab === 'music' && (
                  (selectedUserProfile?.role || '').toLowerCase().includes('label') ? (
                    <div className="border border-orange-500/20 rounded-2xl bg-[#050507]/90 p-4">
                      <div className="flex items-center justify-between mb-3 border-b border-zinc-900/40 pb-2">
                        <span className="text-[10px] font-black uppercase text-orange-400 tracking-wider flex items-center gap-1.5 font-display">
                          <Disc className="w-3.5 h-3.5 text-orange-500 animate-spin-slow" /> Roster Audio Player
                        </span>
                        <select
                          value={selectedLabelBand}
                          onChange={(e) => {
                            setSelectedLabelBand(e.target.value);
                          }}
                          className="bg-zinc-950 text-orange-400 text-[11px] font-black font-mono px-2 py-1 rounded-lg border border-orange-950/50 outline-none focus:border-orange-500/50 cursor-pointer"
                        >
                          {selectedUserProfile.associatedProfiles?.map((ap: any, apIdx: number) => (
                            <option key={ap?.name ? `ap-${ap.name}-${apIdx}` : `ap-${apIdx}`} value={ap?.name}>{ap?.name}</option>
                          ))}
                          {(!selectedUserProfile.associatedProfiles || selectedUserProfile.associatedProfiles.length === 0) && (
                             <option value="None">No Active Roster</option>
                          )}
                        </select>
                      </div>

                      {(() => {
                        const catalogs: Record<string, any> = ROSTER_CATALOGS || {};
                        const currentAlbum = catalogs[selectedLabelBand] || catalogs.Devourment;
                        if (!currentAlbum) return null;

                        return (
                          <div className="space-y-4 animate-in fade-in duration-300">
                            <div className="flex items-center gap-5 p-2 bg-zinc-950/45 border border-zinc-900 rounded-xl">
                              <div className="relative w-24 h-24 shrink-0 group/cover">
                                <div className="absolute right-[-12px] top-2 bottom-2 w-full bg-zinc-950 rounded-full border border-zinc-850 shadow-inner flex items-center justify-center translate-x-1 group-hover/cover:translate-x-3 transition-transform duration-500 overflow-hidden z-0">
                                  <div className="w-8 h-8 rounded-full border border-zinc-900 flex items-center justify-center bg-zinc-950">
                                    <div className="w-3.5 h-3.5 rounded-full bg-orange-600/30" />
                                  </div>
                                </div>
                                <div className="absolute inset-0 bg-zinc-900 rounded-xl border border-zinc-800 overflow-hidden shadow-lg z-10">
                                  <img src={currentAlbum.coverUrl} alt={currentAlbum.albumName} className="w-full h-full object-cover" />
                                </div>
                              </div>
                              <div className="min-w-0 flex-1">
                                <h4 className="text-sm md:text-base font-black text-white hover:text-orange-400 transition-colors truncate">
                                  {currentAlbum.albumName}
                                </h4>
                                <p className="text-xs text-orange-500 font-extrabold tracking-widest uppercase truncate mt-0.5">
                                  {selectedLabelBand}
                                </p>
                                <p className="text-[10px] text-zinc-500 font-mono mt-1">
                                  Release Year: {currentAlbum.releaseYear}
                                </p>
                              </div>
                            </div>

                            <div className="bg-black/60 border border-zinc-900/60 rounded-xl p-3.5 font-mono text-xs">
                              <div className="text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-2 px-1 flex items-center justify-between">
                                <span>TRACKLIST PREVIEW</span>
                                <span className="text-orange-550 font-bold animate-pulse">● STEREO HIGH-BITRATE</span>
                              </div>
                              <div className="space-y-1.5 max-h-80 overflow-y-auto no-scrollbar pr-1">
                                {currentAlbum.tracks?.map((track: any, trackIdx: number) => (
                                  <div
                                    key={`promoter-track-${track.id || track.title || trackIdx}-${trackIdx}`}
                                    onClick={() => {}}
                                    className="flex items-center justify-between py-2 px-3 hover:bg-zinc-900/60 rounded-md cursor-pointer group/track transition-all"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span className="text-xs text-zinc-500 w-4 text-right">
                                        {String(trackIdx + 1).padStart(2, '0')}
                                      </span>
                                      <PlayCircle className="w-4 h-4 text-zinc-500 group-hover/track:text-orange-500 transition-colors shrink-0" />
                                      <span className="text-zinc-200 text-xs font-medium group-hover/track:text-white transition-colors truncate">
                                        {track.title}
                                      </span>
                                    </div>
                                    <span className="text-xs text-zinc-500 group-hover/track:text-zinc-400 transition-colors">
                                      {track.duration}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    selectedUserProfile.musicCatalog && selectedUserProfile.musicCatalog.length > 0 ? (
                      <div className="space-y-6">
                        {selectedUserProfile.musicCatalog.map((release: any, rIdx: number) => {
                          const coverSrc = getReleaseCoverUrl(release);
                          const relUniqueId = String(release.id || `prom-rel-${rIdx}-${(release.title || 'album').replace(/[^a-zA-Z0-9]/g, '_')}`);
                          const rawTracks = Array.isArray(release.tracks) ? release.tracks : [];
                          const releaseTracks = (rawTracks.length > 0
                            ? rawTracks
                            : (release.title ? [{ title: `${release.title} (Full Audio)`, duration: '3:45' }] : [])
                          ).map((t: any, tIdx: number) => {
                            const tTitle = typeof t === 'string' ? t : (t.title || t.name || `Track ${tIdx + 1}`);
                            const tDuration = (typeof t === 'object' && (t.duration || t.length)) ? (t.duration || t.length) : '3:30';
                            const rawId = typeof t === 'object' && t.id ? t.id : `trk-${tIdx + 1}`;
                            const uId = `${relUniqueId}_${rawId}`;
                            return {
                              ...(typeof t === 'object' ? t : {}),
                              id: uId,
                              originalId: rawId,
                              title: tTitle,
                              duration: tDuration,
                              trackNumber: (typeof t === 'object' && t.number) ? t.number : tIdx + 1
                            };
                          });

                          const isPlayingRelease = Boolean(
                            profileActivePlaybackTrackId &&
                            releaseTracks.some((t: any) => t.id === profileActivePlaybackTrackId)
                          );
                          const activeTrackObj = isPlayingRelease
                            ? (releaseTracks.find((t: any) => t.id === profileActivePlaybackTrackId) || releaseTracks[0])
                            : releaseTracks[0];
                          
                          return (
                            <div key={release.id ? `rel-${release.id}-${rIdx}` : `rel-${rIdx}`} className="bg-[#0c0e12] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-2xl relative flex flex-col">
                              <div className="flex items-center justify-between p-3 border-b border-zinc-800/80 bg-black/40">
                                <div className="flex items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded bg-[#FF9900]/10 text-[#FF9900] border border-[#FF9900]/20 text-[8px] font-mono font-black uppercase tracking-widest">{release.format || release.type || 'Release'}</span>
                                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">{release.title}</h4>
                                </div>
                                <button className="flex items-center gap-1.5 px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-[4px] text-[10px] font-black uppercase tracking-wider transition-colors shadow-lg">
                                  <ShoppingCart className="w-3 h-3" />
                                  <span>Buy • {formatCurrency(Number(release.price) || 9.99, release.currency || localePrefs.currency)}</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4 items-center bg-zinc-950">
                                <div className="md:col-span-4 flex justify-center">
                                  <div className="relative w-36 h-36 rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 shadow-2xl flex items-center justify-center group shrink-0">
                                    {coverSrc ? (
                                      <img 
                                        src={coverSrc} 
                                        alt={release.title || 'Album Cover'} 
                                        className="w-full h-full object-cover transition-all duration-500 group-hover:scale-105" 
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          (e.target as HTMLElement).style.display = 'none';
                                        }}
                                      />
                                    ) : (
                                      <div className="flex flex-col items-center justify-center p-3 text-center">
                                        <Disc className="w-10 h-10 text-zinc-600 mb-1" />
                                        <span className="text-[9px] font-mono text-zinc-500 uppercase">No Cover</span>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="md:col-span-8 flex flex-col items-center space-y-3 w-full">
                                  <div className="w-full flex flex-col items-center">
                                    <div className="flex items-center gap-2 mb-1">
                                      <span className="text-[7.5px] font-mono text-zinc-500 uppercase tracking-widest font-black">ACTIVE STEREO STREAM</span>
                                      <span className={`px-1.5 py-0.5 rounded-[2px] text-[7.5px] font-mono uppercase font-black tracking-widest flex items-center gap-1 ${isPlayingRelease && profileIsPlaying ? 'bg-[#FF9900]/10 text-[#FF9900] border border-[#FF9900]/30 animate-pulse' : 'bg-zinc-900 text-zinc-500 border border-zinc-800'}`}>
                                        <span className={`w-1 h-1 rounded-full ${isPlayingRelease && profileIsPlaying ? 'bg-[#FF9900] animate-ping' : 'bg-zinc-700'}`} />
                                        {isPlayingRelease && profileIsPlaying ? 'PLAYING' : 'PAUSED'}
                                      </span>
                                    </div>

                                    <div className="w-full h-8 flex items-center justify-center bg-black/40 px-3 rounded-lg border border-zinc-900 max-w-md mx-auto mb-2">
                                      <span className="font-mono font-black text-xs uppercase tracking-wider text-[#FF9900] text-center truncate">
                                        {activeTrackObj ? (
                                          isPlayingRelease && profileIsPlaying 
                                            ? `▶ ${activeTrackObj.trackNumber ? `${activeTrackObj.trackNumber}. ` : ''}${activeTrackObj.title}` 
                                            : `${activeTrackObj.trackNumber ? `${activeTrackObj.trackNumber}. ` : ''}${activeTrackObj.title}`
                                        ) : 'NO DISC LOADED'}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-center gap-3">
                                    <button 
                                      className="p-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 rounded-lg transition-colors active:scale-95 cursor-pointer"
                                      onClick={() => {
                                        if (releaseTracks.length > 0) {
                                          const currentIdx = releaseTracks.findIndex((t: any) => t.id === profileActivePlaybackTrackId);
                                          const prevIdx = currentIdx > 0 ? currentIdx - 1 : releaseTracks.length - 1;
                                          setProfileActivePlaybackTrackId(releaseTracks[prevIdx]?.id || null);
                                          setProfileIsPlaying(true);
                                        }
                                      }}
                                    >
                                      <SkipBack className="w-4 h-4" />
                                    </button>
                                    <button 
                                      onClick={() => {
                                        if (isPlayingRelease) {
                                          setProfileIsPlaying(!profileIsPlaying);
                                        } else if (releaseTracks.length > 0) {
                                          setProfileActivePlaybackTrackId(releaseTracks[0].id);
                                          setProfileIsPlaying(true);
                                        }
                                      }} 
                                      className="p-3.5 bg-[#FF9900]/10 hover:bg-[#FF9900]/20 border border-[#FF9900]/30 text-[#FF9900] rounded-full transition-colors active:scale-95 shadow-md flex items-center justify-center cursor-pointer"
                                    >
                                      {isPlayingRelease && profileIsPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                                    </button>
                                    <button 
                                      onClick={() => { 
                                        if (isPlayingRelease) {
                                          setProfileIsPlaying(false); 
                                          setProfilePlaybackProgress(0); 
                                          setProfileActivePlaybackTrackId(null); 
                                        }
                                      }} 
                                      className="p-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 rounded-lg transition-colors active:scale-95 cursor-pointer"
                                    >
                                      <Square className="w-4 h-4" />
                                    </button>
                                    <button 
                                      className="p-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 rounded-lg transition-colors active:scale-95 cursor-pointer"
                                      onClick={() => {
                                        if (releaseTracks.length > 0) {
                                          const currentIdx = releaseTracks.findIndex((t: any) => t.id === profileActivePlaybackTrackId);
                                          const nextIdx = (currentIdx >= 0 && currentIdx < releaseTracks.length - 1) ? currentIdx + 1 : 0;
                                          setProfileActivePlaybackTrackId(releaseTracks[nextIdx]?.id || null);
                                          setProfileIsPlaying(true);
                                        }
                                      }}
                                    >
                                      <SkipForward className="w-4 h-4" />
                                    </button>
                                  </div>

                                  {releaseTracks.length > 0 && (
                                    <div className="w-full mt-2 pt-2 border-t border-zinc-900/80">
                                      <div className="text-[8px] font-mono font-black uppercase text-zinc-500 tracking-wider mb-1.5 flex items-center justify-between px-1">
                                        <span>TRACKLIST ({releaseTracks.length})</span>
                                        <span className="text-[7.5px] text-zinc-600">CLICK TO PLAY</span>
                                      </div>
                                      <div className="space-y-1 max-h-32 overflow-y-auto no-scrollbar pr-0.5">
                                        {releaseTracks.map((trk: any, tIdx: number) => {
                                          const isCurrentTrack = profileActivePlaybackTrackId === trk.id;
                                          const isCurrentPlaying = isCurrentTrack && profileIsPlaying;
                                          return (
                                            <div
                                              key={trk.id || `track-${tIdx}`}
                                              onClick={() => {
                                                if (isCurrentPlaying) {
                                                  setProfileIsPlaying(false);
                                                } else {
                                                  setProfileActivePlaybackTrackId(trk.id);
                                                  setProfileIsPlaying(true);
                                                }
                                              }}
                                              className={`flex items-center justify-between py-1 px-2 rounded-md cursor-pointer transition-all text-[11px] font-mono ${
                                                isCurrentTrack
                                                  ? 'bg-[#FF9900]/15 text-[#FF9900] border border-[#FF9900]/30 font-bold'
                                                  : 'bg-black/30 hover:bg-zinc-900 text-zinc-300 hover:text-white border border-transparent'
                                              }`}
                                            >
                                              <div className="flex items-center gap-2 min-w-0">
                                                <span className="text-[9px] text-zinc-500 w-4 shrink-0 text-right">
                                                  {String(trk.trackNumber || tIdx + 1).padStart(2, '0')}
                                                </span>
                                                {isCurrentPlaying ? (
                                                  <Pause className="w-3 h-3 text-[#FF9900] shrink-0 animate-pulse" />
                                                ) : (
                                                  <Play className="w-3 h-3 text-zinc-500 group-hover:text-[#FF9900] shrink-0" />
                                                )}
                                                <span className="truncate">{trk.title}</span>
                                              </div>
                                              {trk.duration && (
                                                <span className="text-[9px] text-zinc-500 shrink-0 ml-2">{trk.duration}</span>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="bg-[#0c0e12] border border-orange-500/20 rounded-2xl p-8 text-center space-y-3">
                        <Disc className="w-12 h-12 text-orange-500/80 animate-spin-slow mx-auto" />
                        <h4 className="text-sm font-bold font-mono text-white uppercase tracking-wider">No Catalog Releases Published</h4>
                        <p className="text-xs text-zinc-500 font-mono max-w-sm mx-auto">
                          Official digital downloads and physical merch releases will be listed here. Use the highlight player on the profile header to stream featured audio.
                        </p>
                        {selectedUserProfile.isYou && (
                          <button
                            onClick={() => {}}
                            className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded text-xs font-mono font-bold transition-colors inline-flex items-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5" /> Upload Release Catalog
                          </button>
                        )}
                      </div>
                    )
                  )
                )}
                </div>
              </div>

              {/* Centered Report Button at bottom of card */}
              {!selectedUserProfile.isYou && (
                <div className="mt-8 pt-4 border-t border-zinc-900/60 flex justify-center">
                  <button
                    onClick={() => setShowReportModal?.(true)}
                    className="px-4 py-2 bg-zinc-950 hover:bg-rose-950/20 border border-zinc-900 hover:border-rose-500/30 text-zinc-500 hover:text-rose-400 rounded-full text-[10px] font-mono uppercase tracking-widest transition-all duration-300 flex items-center gap-1.5 group"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-zinc-500 group-hover:text-rose-400" /> Report Profile
                  </button>
                </div>
              )}
            </div>
          </motion.div>

          {/* FULL WIDTH DIGITAL MUSIC PLAYER (rendered only for labels) */}
          {(selectedUserProfile?.role || '').toLowerCase().includes('label') && (() => {
            const catalogs: Record<string, any> = ROSTER_CATALOGS || {};
            const currentAlbum = catalogs[selectedLabelBand] || catalogs.Devourment;
            if (!currentAlbum) return null;
            const isPlayingRelease = (currentAlbum?.tracks || []).some((t: any) => t.id === profileActivePlaybackTrackId);
            const activeTrackObj = isPlayingRelease ? currentAlbum.tracks.find((t: any) => t.id === profileActivePlaybackTrackId) : currentAlbum.tracks[0];
            const formatOptions = currentAlbum.purchaseLinks || [];

            return (
              <motion.div
                initial={{ scale: 0.95, y: 15, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0.95, y: 15, opacity: 0 }}
                transition={{ type: "spring", damping: 25, stiffness: 350, delay: 0.1 }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-lg lg:max-w-xl xl:max-w-2xl shrink-0 bg-[#070709] rounded-[24px] border border-red-500/20 shadow-[0_0_50px_rgba(255,51,0,0.1)] p-5 md:p-6 font-mono overflow-hidden"
              >
                <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,153,0,0.02)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,153,0,0.02)_1px,transparent_1px)] bg-[size:24px_24px] pointer-events-none" />
                <div className="absolute inset-2 rounded-[16px] border border-red-500/10 pointer-events-none" />

                <div className="flex flex-col items-center gap-4 mb-5 relative z-10">
                  <h2 className="text-white text-[13px] sm:text-sm font-bold tracking-[0.2em] flex items-center gap-2 whitespace-nowrap">
                    <Volume2 className="w-3.5 h-3.5 text-orange-500 animate-pulse shrink-0" />
                    DIGITAL MUSIC PLAYER
                  </h2>
                  
                  <div className="flex items-center justify-center gap-3 sm:gap-4 shrink-0 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] text-zinc-500 uppercase tracking-widest hidden sm:inline">Band:</span>
                      <div className="relative flex items-center">
                        <select
                          value={selectedLabelBand}
                          onChange={(e) => {
                            setSelectedLabelBand(e.target.value);
                            const firstTrack = (ROSTER_CATALOGS as any)[e.target.value]?.tracks?.[0]?.id || null;
                            setProfileActivePlaybackTrackId(firstTrack);
                            setProfileIsPlaying(true);
                            setProfilePlaybackProgress(0);
                          }}
                          className="bg-black border border-orange-500/30 text-orange-400 text-[10px] uppercase font-bold tracking-widest pl-3 pr-7 py-1.5 rounded-full outline-none cursor-pointer appearance-none min-w-[120px] text-center shadow-[0_0_10px_rgba(255,153,0,0.1)]"
                        >
                          <option value="Devourment">Devourment</option>
                          <option value="Gorgasm">Gorgasm</option>
                          <option value="Lust of Decay">Lust of Decay</option>
                          <option value="Putrid Pile">Putrid Pile</option>
                          <option value="Cephalotripsy">Cephalotripsy</option>
                          <option value="Virulent Excision">Virulent Excision</option>
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 text-orange-500 absolute right-2.5 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-center mb-5 relative z-10">
                  <div className="relative w-40 h-40 sm:w-48 sm:h-48">
                    <div className="absolute inset-0 bg-black rounded-3xl border border-zinc-800 shadow-[0_20px_40px_rgba(0,0,0,0.8)] overflow-hidden flex items-center justify-center group">
                      {/* Glow Behind */}
                      <div 
                        className="absolute inset-0 bg-orange-500/10 rounded-3xl blur-xl transition-opacity duration-500" 
                        style={{ opacity: profileIsPlaying && isPlayingRelease ? 0.7 : 0.2 }} 
                      />

                      {currentAlbum?.coverUrl ? (
                        <img 
                          src={currentAlbum.coverUrl} 
                          alt={currentAlbum.albumName} 
                          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center p-3 text-center">
                          <Disc className="w-12 h-12 text-orange-500 mb-2 opacity-80" />
                          <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase">OFFICIAL COVER ART</span>
                        </div>
                      )}

                      {/* Gradient Overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 pointer-events-none" />

                      {/* Bottom Badges */}
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
                        <span className="px-2 py-0.5 rounded bg-black/80 backdrop-blur-md border border-zinc-800 text-[8px] font-mono text-orange-400 uppercase tracking-widest font-bold truncate max-w-[120px]">
                          {selectedLabelBand}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-black/80 backdrop-blur-md border border-zinc-800 text-[7.5px] font-mono text-zinc-400 uppercase font-bold">
                          {currentAlbum.releaseYear || 'HI-FI'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-center space-y-3 mb-5 relative z-10">
                  <div className="flex justify-center">
                    <span className={`px-3 py-1 rounded-full text-[8px] sm:text-[9px] uppercase font-bold tracking-widest flex items-center gap-1.5 ${isPlayingRelease && profileIsPlaying ? 'bg-orange-500/10 text-orange-400 border border-orange-500/30' : 'bg-zinc-900/50 text-zinc-400 border border-zinc-800'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${isPlayingRelease && profileIsPlaying ? 'bg-orange-500 animate-pulse' : 'bg-zinc-500'}`} />
                      {isPlayingRelease && profileIsPlaying ? 'PLAYING' : 'PAUSED'}
                    </span>
                  </div>

                  <div className="bg-black border border-zinc-900/80 rounded-xl py-2.5 px-4 mx-auto max-w-md text-orange-500 shadow-inner">
                    <h3 className="text-xs sm:text-sm font-bold tracking-wider truncate">
                      {activeTrackObj?.title?.toUpperCase()}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-3 sm:gap-4 mb-5 relative z-10">
                  <button className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-colors"><SkipBack className="w-4 h-4" /></button>
                  <button 
                    onClick={() => {
                      if (profileIsPlaying && isPlayingRelease) {
                        setProfileIsPlaying(false);
                      } else {
                        if (!profileActivePlaybackTrackId || !isPlayingRelease) {
                          setProfileActivePlaybackTrackId(activeTrackObj?.id);
                        }
                        setProfileIsPlaying(true);
                      }
                    }}
                    className="w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center border border-orange-500/40 rounded-full text-orange-400 hover:bg-orange-500/10 transition-colors"
                  >
                    {isPlayingRelease && profileIsPlaying ? <Pause className="w-5 h-5 sm:w-6 sm:h-6" /> : <Play className="w-5 h-5 sm:w-6 sm:h-6 ml-1" />}
                  </button>
                  <button 
                    onClick={() => {
                      setProfileIsPlaying(false);
                      setProfilePlaybackProgress(0);
                      setProfileActivePlaybackTrackId(null);
                    }}
                    className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-colors"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                  <button className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center border border-zinc-800 rounded-xl text-zinc-400 hover:text-white transition-colors"><SkipForward className="w-4 h-4" /></button>
                </div>

                <div className="border-t border-zinc-900 mt-5 pt-5 relative z-10">
                  <div className="text-[10px] font-black uppercase tracking-[0.15em] text-zinc-500 mb-4 font-mono">
                    ORDER FORMATS
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {formatOptions.map((link: any, idx: number) => (
                      <button
                        key={`format-${link.format || idx}`}
                        onClick={() => {
                          openCheckout?.('merch', {
                            name: `${selectedLabelBand} - ${currentAlbum.albumName} (${link.format})`,
                            price: parseFloat(link.price.replace('$', '')),
                            thumbnail: currentAlbum.coverUrl,
                            sizes: [],
                            bandName: selectedLabelBand
                          });
                        }}
                        className="flex flex-col items-center justify-center p-3 rounded-xl border border-zinc-800 hover:border-orange-500/40 bg-zinc-950 hover:bg-orange-950/20 text-center transition-all cursor-pointer group/btn shadow-inner"
                      >
                        <span className="text-[10px] sm:text-xs font-black uppercase tracking-widest flex items-center gap-1.5 text-zinc-400 group-hover/btn:text-orange-400 transition-colors">
                          {link.format === 'Vinyl' ? (
                            <Disc className="w-4 h-4 text-orange-500" />
                          ) : link.format === 'CD' ? (
                            <Music className="w-4 h-4 text-orange-500" />
                          ) : (
                            <Download className="w-4 h-4 text-orange-500" />
                          )}
                          {link.format}
                        </span>
                        <span className="text-[11px] sm:text-xs font-mono font-black text-zinc-500 group-hover/btn:text-white mt-1.5 transition-colors">
                          {link.price}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            );
          })()}
        </motion.div>
      )}
    </AnimatePresence>

    {/* FORMAL BAND BOOKING TRANSMISSION MODAL */}
    <BandBookingModal
      key="promoter-band-booking-modal"
      isOpen={showBandBookingModal}
      onClose={() => setShowBandBookingModal(false)}
      targetProfile={selectedUserProfile || targetProfile || fetchedBandData || linkedBandData}
      userProfile={userProfile}
      triggerNotification={triggerNotification}
    />

    {/* SUBMIT BAND TO PROMOTER GIG MODAL */}
    <SubmitBandToPromoterModal
      key="promoter-gig-submission-modal"
      isOpen={showSubmitBandModal}
      onClose={() => setShowSubmitBandModal(false)}
      promoterProfile={selectedUserProfile || targetProfile}
      userProfile={userProfile}
      activeBand={fetchedBandData || linkedBandData}
      triggerNotification={triggerNotification}
    />

    {/* PROMOTER EVENTS MODAL (UPCOMING SHOWS, TOURS, FESTIVALS) */}
    <PromoterEventsModal
      key="promoter-events-modal"
      isOpen={showEventsModal}
      onClose={() => setShowEventsModal(false)}
      promoterProfile={selectedUserProfile || targetProfile}
      userProfile={userProfile}
      shows={shows}
      triggerNotification={triggerNotification}
      openCheckout={openCheckout}
    />

    {/* PROMOTER ARCHIVES MODAL (HISTORIC PAST SHOWS & FESTIVALS) */}
    <PromoterArchivesModal
      key="promoter-archives-modal"
      isOpen={showArchivesModal}
      onClose={() => setShowArchivesModal(false)}
      promoterProfile={selectedUserProfile || targetProfile}
      userProfile={userProfile}
      triggerNotification={triggerNotification}
    />

    {/* ISOLATED PUBLIC STOREFRONT MODAL */}
    {isIsolatedStorefrontOpen && (
      <div className="fixed inset-0 z-[10000000] bg-black/95 backdrop-blur-md flex flex-col animate-fadeIn pointer-events-auto">
        <PublicStorefrontView
          labelName={storefrontPromoterData?.name || selectedUserProfile?.name || 'Promoter Store'}
          activeBandId={storefrontPromoterData?.id || selectedUserProfile?.id}
          activeBand={storefrontPromoterData || selectedUserProfile}
          userProfile={userProfile}
          onClose={() => setIsIsolatedStorefrontOpen(false)}
          triggerNotification={triggerNotification}
          isInline={false}
        />
      </div>
    )}
  </>
  );
};
