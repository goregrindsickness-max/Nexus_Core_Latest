import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Pencil, X, ArrowLeft, Edit2, AlertTriangle, Briefcase, Plus, Ticket, MapPin, Disc, Tag, Pause, Play, Search, Volume2, ChevronDown, Music, Download, PlayCircle, ShoppingCart, SkipBack, Square, SkipForward, UserCheck, UserPlus, MessageSquare, Shield, ShoppingBag, Calendar, Award, Network, Activity, Camera, ArrowUpRight, FileUp, Users, CheckCircle, Flame, Shirt, Building2, ShieldCheck, Sparkles, Lock, Unlock, Radio, History, Share2, Clock } from 'lucide-react';
import { hasRegisteredWorkspace } from '../../../types';
import { getProfileGlowInfo } from '../../../utils/profileGlow';
import { useShowsStore } from '../../../store/useShowsStore';
import { useCommunityBandsStore } from '../../../store/useCommunityBandsStore';
import { useChatStore } from '../../../store/useChatStore';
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
import { getSupabase, executeWithSchemaResilience, upsertBandToDatabase, generateUUID, verifyAndResyncBandLogo } from '../../../supabase';
import {
  patchBandFields,
  reconcileVirulentExcisionRecord,
  VIRULENT_EXCISION_BAND_ID,
  VIRULENT_EXCISION_CANONICAL_LOGO,
  VIRULENT_EXCISION_CANONICAL_COVER,
  VIRULENT_EXCISION_CANONICAL_BIO,
} from '../../../services/bandService';
import { syncBandCachedMediaWithRemote, clearBandImageCache } from '../../../services/profileImageCacheService';
import { resolveLabelByIdOrName, openLabelPublicProfile } from '../../../services/labelService';
import { normalizeLoadedProfile, executeSanitizedProfileUpsert } from '../../../services/profileService';
import { BAND_DETAIL_COLUMNS, cachedSupabaseQuery, fetchCachedShowsList, selectProfilesSafe } from '../../../lib/supabaseQueryCache';
import { formatCleanLocation, dedupeGenresCaseInsensitive, isPromoterAvatarUrl, isPromoterCoverUrl, isCreativeAvatarUrl, isCreativeCoverUrl, isLabelAvatarUrl, isLabelCoverUrl, DEFAULT_PERSONAL_AVATAR, isFallbackPersonalCover, resolvePromoterLogo, resolveCreativeLogo, resolveLabelLogo, resolveLabelCover, VORTEX_GRAPHICS_DEFAULT_COVER, isBandSplitUp, resolveBandStatus, getBandStatusLabel, getBandStatusBadgeClass } from '../../../utils/bandProfileUtils';
import { getEmbedUrl, getCollectionsTrackDuration, extractUUID } from '../../../utils/socialFeedUtils';
import { communityBandManager, CommunityBandRecord, isCommunityBandRecord, loadBandDiscographyFromCache, resolveAuthenticReleaseYear, deduplicateDiscography, extractReleaseCover, findMasterReleaseCover, isValidBandImageUrl, pickBestBandImage, isGorgasmBand, isStaleGorgasmLineup, parseBandLineup, GORGASM_OFFICIAL_LINEUP, GORGASM_OFFICIAL_LOGO } from '../../../lib/communityBands';
import { isBandVerified, isBandClaimPending, isBandUnclaimedSeeded, canUserEditBand, isLineupMemberClaimed } from '../../../utils/bandClaimUtils';
import { getApiEndpoint } from '../../../utils/apiConfig';

const youtubeTitleCache = new Map<string, string>();

function extractYoutubeVideoId(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const match = trimmed.match(
    /(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
  );
  return match ? match[1] : null;
}

function extractBioFormationYear(bioText?: string | null): string | null {
  if (!bioText || typeof bioText !== 'string') return null;
  const match = bioText.match(/\b(?:formed|founded|established|started|originated)\s+(?:in\s+)?((?:19|20)\d{2})\b/i);
  return match ? match[1] : null;
}
import { isMiguelNameOrProfile } from '../../social/utils/profileUtils';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import { resolveProfileEntityCategory } from '../../../utils/profileTimelineAndFollows';
import CommunityBandCuratorModal from '../../social/modals/CommunityBandCuratorModal';
import BandClaimHandoverModal from '../../social/modals/BandClaimHandoverModal';
import BandBookingModal from '../../social/modals/BandBookingModal';
import SubmitBandToPromoterModal from '../../social/modals/SubmitBandToPromoterModal';
import PromoterEventsModal from '../../social/modals/PromoterEventsModal';
import PromoterArchivesModal from '../../social/modals/PromoterArchivesModal';
import MarqueeText from '../../MarqueeText';
import { SonicFootprint, ListenerMetric, calculateListenerMetrics } from '../../profile/SonicFootprint';
import { TimelineTab } from '../../profile/TimelineTab';
import { BandcampEmbedCard } from '../../social/embeds/BandcampEmbedCard';
import { ProfileMarketplaceTab } from '../../profile/ProfileMarketplaceTab';
import { GalleryTab } from '../../profile/GalleryTab';
import { CrtTvFrame } from '../../profile/CrtTvFrame';
import { ReleaseDetailsModal } from './ReleaseDetailsModal';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { MasterAudioUploaderModal } from './MasterAudioUploaderModal';
import { fetchReleasesFromDatabase } from '../../../services/releasesService';
import { getCoArtistNames, releaseIncludesBand } from '../../../utils/splitReleaseUtils';
import { VORTEX_GRAPHICS_SVG_AVATAR, PROMOTER_SVG_AVATAR } from '../../../utils/imageFallbacks';
import { resolvePublicBandData, enrichBandMetadataAsync } from '../../../services/bandEnrichmentService';
import { AffiliatedEntitiesSection } from '../../social/cards/AffiliatedEntitiesSection';
import { BirthdayShoutoutBadge } from '../../social/BirthdayShoutoutBadge';
import {
  buildBirthdayHornsMessage,
  formatBirthdayMonthDay,
  hasValidBirthday,
  isMutualConnection,
  resolveEffectiveBirthdayProfile,
} from '../../../utils/birthdayUtils';
import { sendDirectMessage } from '../../../store/useChatStore';
import { loadAllMergedShows } from '../../../services/showEventsLoader';
import { generateBandEpkPdf, hasStructuredTechRider } from '../../../utils/epkPdfGenerator';
import { normalizeTechRiderSpecs } from './TechRiderEditor';
import {
  formatShowDateRange,
  getEffectiveShowEndDate,
  getEffectiveShowStartDate,
  getFullShowLineup,
  getLocalTodayIso,
  getMultiDaySpanDays,
  getShowDateBadgeParts,
  isMultiDayShow,
  isShowPastOrEnded,
} from '../../../utils/showDisplayUtils';
import {
  areShowListsEquivalent,
  countDistinctToursForShows,
  doesShowFeatureBandEnhanced,
  getBandBillingRoleInShowEnhanced,
} from '../../../utils/bandShowMatching';
import { RETIRED_CLEANUP_SHOW_ID_SET } from '../../../services/communityShowSyncService';
import { BandUpcomingShowsCarousel } from '../../profile/BandUpcomingShowsCarousel';

export type { ListenerMetric };
export { calculateListenerMetrics };

import type { PublicProfileModalProps } from '../../social/modals/PublicProfileModal';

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
  const [liveRoutingStats, setLiveRoutingStats] = React.useState<{ toursCount: number; showsCount: number }>({ toursCount: 0, showsCount: 0 });
  const [allLoadedShowsForProfile, setAllLoadedShowsForProfile] = React.useState<any[]>(Array.isArray(shows) ? shows : []);
  const [profileEventsFilter, setProfileEventsFilter] = React.useState<'upcoming' | 'past'>('upcoming');
  const discoScrollRef = React.useRef<HTMLDivElement | null>(null);
  const tabsSectionRef = React.useRef<HTMLDivElement | null>(null);
  const isDiscoPausedRef = React.useRef<boolean>(false);
  const discoTouchResumeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const jumpToEventsTab = React.useCallback((filter: 'upcoming' | 'past' = 'upcoming') => {
    setProfileEventsFilter(filter);
    setProfileActiveTab('events');
    window.setTimeout(() => {
      tabsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, [setProfileActiveTab]);
  const [fetchedBandData, setFetchedBandData] = React.useState<any>(null);
  const [fetchedProfileData, setFetchedProfileData] = React.useState<any>(null);
  const [isEditingBio, setIsEditingBio] = React.useState(false);
  const [bandBioDraft, setBandBioDraft] = React.useState('');
  const [isEditingTopSong, setIsEditingTopSong] = React.useState(false);
  const [bandAnthemUrlDraft, setBandAnthemUrlDraft] = React.useState('');
  const [bandAnthemArtistDraft, setBandAnthemArtistDraft] = React.useState('');
  const [bandAnthemTitleDraft, setBandAnthemTitleDraft] = React.useState('');
  const [isSavingAnthem, setIsSavingAnthem] = React.useState(false);
  const [isEditingTicker, setIsEditingTicker] = React.useState(false);

  // Community Archive and Claim Modals State - Synchronously initialized to eliminate mount-time flicker
  const [communityArchiveMatch, setCommunityArchiveMatch] = useState<CommunityBandRecord | null>(() => {
    const isYou = selectedUserProfile?.isYou || targetProfile?.isYou;
    if (isYou) return null;
    const candidateName = selectedUserProfile?.band_name || selectedUserProfile?.bandName || selectedUserProfile?.name || targetProfile?.band_name || targetProfile?.bandName || targetProfile?.name;
    if (candidateName) {
      return communityBandManager.findMatch(candidateName) || communityBandManager.findByName(candidateName) || null;
    }
    return null;
  });
  const [dbReleases, setDbReleases] = useState<any[]>([]);
  const [remoteClaimStatus, setRemoteClaimStatus] = useState<any>(null);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimInitialSlot, setClaimInitialSlot] = useState<{
    id?: string | null;
    index?: number | null;
    name?: string | null;
  } | null>(null);
  const [isBioExpanded, setIsBioExpanded] = useState(false);
  const [resolvedOembedTitle, setResolvedOembedTitle] = useState<string>('');
  const [showCuratorModal, setShowCuratorModal] = useState(false);
  const [showBandBookingModal, setShowBandBookingModal] = useState(false);
  const [showSubmitBandModal, setShowSubmitBandModal] = useState(false);
  const [showEventsModal, setShowEventsModal] = useState(false);
  const [showArchivesModal, setShowArchivesModal] = useState(false);
  const [selectedRelease, setSelectedRelease] = React.useState<any>(null);
  const [isIsolatedStorefrontOpen, setIsIsolatedStorefrontOpen] = useState(false);
  const [storefrontBandData, setStorefrontBandData] = useState<any>(null);
  const [isAudioUploaderOpen, setIsAudioUploaderOpen] = useState(false);
  const [isExportingEpk, setIsExportingEpk] = useState(false);
  const [showTechRiderPanel, setShowTechRiderPanel] = useState(false);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    setShowStickyHeader(false);
    setCopiedShare(false);
    setIsBioExpanded(false);
    setClaimInitialSlot(null);
  }, [selectedUserProfile?.id]);

  // Resolve real YouTube video title via oEmbed when a featured video URL has no explicit track name
  const candidateFeaturedVideoUrl = String(
    fetchedBandData?.featured_youtube_url ||
      communityArchiveMatch?.featured_youtube_url ||
      communityArchiveMatch?.youtube_url ||
      selectedUserProfile?.featured_youtube_url ||
      selectedUserProfile?.streaming_url ||
      selectedUserProfile?.top_song_url ||
      targetProfile?.featured_youtube_url ||
      targetProfile?.top_song_url ||
      ''
  ).trim();

  useEffect(() => {
    const ytId = extractYoutubeVideoId(candidateFeaturedVideoUrl);
    if (!ytId) {
      setResolvedOembedTitle('');
      return;
    }
    const cached = youtubeTitleCache.get(ytId);
    if (cached) {
      setResolvedOembedTitle(cached);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const title = typeof data?.title === 'string' ? data.title.trim() : '';
        if (title) {
          youtubeTitleCache.set(ytId, title);
          if (!cancelled) setResolvedOembedTitle(title);
        }
      })
      .catch(() => {
        // Ignore network/CORS errors gracefully
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [candidateFeaturedVideoUrl]);

  useEffect(() => {
    let active = true;
    const loadRemoteClaim = async () => {
      const candidateIds = [
        communityArchiveMatch?.id,
        selectedUserProfile?.band_id,
        selectedUserProfile?.raw_id,
        selectedUserProfile?.id,
        targetProfile?.band_id,
        targetProfile?.raw_id,
        targetProfile?.id,
      ]
        .filter(Boolean)
        .map((v) => String(v));
      if (candidateIds.length === 0) return;
      try {
        const res = await fetch(getApiEndpoint('/api/bands/claims/summary'));
        if (!res.ok) return;
        const json = await res.json().catch(() => ({}));
        const summary = json?.summary || {};
        for (const cid of candidateIds) {
          if (summary[cid]) {
            if (active) setRemoteClaimStatus(summary[cid]);
            return;
          }
        }
        if (active) setRemoteClaimStatus(null);
      } catch {
        // Ignore claim summary network fallback
      }
    };
    loadRemoteClaim();
    window.addEventListener('nexus_band_claims_updated', loadRemoteClaim);
    window.addEventListener('nexus_band_claim_approved', loadRemoteClaim);
    return () => {
      active = false;
      window.removeEventListener('nexus_band_claims_updated', loadRemoteClaim);
      window.removeEventListener('nexus_band_claim_approved', loadRemoteClaim);
    };
  }, [
    communityArchiveMatch?.id,
    selectedUserProfile?.id,
    selectedUserProfile?.raw_id,
    selectedUserProfile?.band_id,
    targetProfile?.id,
  ]);

  // Auto-scroll discography carousel when a band has more than 2 releases
  React.useEffect(() => {
    const el = discoScrollRef.current;
    if (!el || el.children.length <= 2) return;
    const cardStep = 157; // 145px card width + 12px gap
    const intervalId = window.setInterval(() => {
      const container = discoScrollRef.current;
      if (!container) return;
      if (isDiscoPausedRef.current || selectedRelease) return;
      const maxScroll = container.scrollWidth - container.clientWidth;
      if (maxScroll <= 8) return;
      const nextLeft = container.scrollLeft + cardStep;
      if (container.scrollLeft >= maxScroll - 16) {
        container.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        container.scrollTo({ left: Math.min(nextLeft, maxScroll), behavior: 'smooth' });
      }
    }, 2600);
    return () => {
      window.clearInterval(intervalId);
      if (discoTouchResumeTimerRef.current) {
        clearTimeout(discoTouchResumeTimerRef.current);
      }
    };
  }, [dbReleases, communityArchiveMatch, fetchedBandData?.id, selectedUserProfile?.id, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, selectedRelease]);

  // Synchronous sync of communityArchiveMatch on profile selection changes
  React.useEffect(() => {
    const isYou = selectedUserProfile?.isYou || targetProfile?.isYou;
    if (isYou) {
      setCommunityArchiveMatch((prev) => (prev === null ? prev : null));
      return;
    }
    const candidateName = selectedUserProfile?.band_name || selectedUserProfile?.bandName || selectedUserProfile?.name || targetProfile?.band_name || targetProfile?.bandName || targetProfile?.name;
    if (candidateName) {
      const match = communityBandManager.findMatch(candidateName) || communityBandManager.findByName(candidateName);
      if (match) {
        setCommunityArchiveMatch((prev) =>
          prev && prev.id === match.id && prev.name === match.name ? prev : match
        );
      }
    }
  }, [selectedUserProfile?.id, selectedUserProfile?.isYou, selectedUserProfile?.name, selectedUserProfile?.band_name, selectedUserProfile?.bandName, targetProfile?.id, targetProfile?.name, targetProfile?.band_name, targetProfile?.bandName]);

  const handleCurateBandClick = () => {
    const effectiveBandName = rawResolvedBandName || bData?.band_name || bData?.name || selectedUserProfile?.band_name || selectedUserProfile?.name || targetProfile?.band_name || targetProfile?.name || 'Band';
    
    let existing = communityArchiveMatch || communityBandManager.findMatch(effectiveBandName) || communityBandManager.findByName(effectiveBandName);

    if (existing && bData) {
      const existingLineup = parseBandLineup(existing.lineup);
      const bDataLineup = parseBandLineup(bData.lineup);
      existing = communityBandManager.upsertBand({
        ...existing,
        ...bData,
        id: existing.id || bData.id,
        name: effectiveBandName,
        band_name: effectiveBandName,
        lineup: bDataLineup.length > 0 ? bDataLineup : existingLineup,
        status: bData.status || existing.status,
        is_split_up: Boolean(bData.status === 'split-up' || (bData as any).is_split_up || existing.status === 'split-up')
      }, { isNew: false, skipRemoteSync: true });
      setCommunityArchiveMatch(existing);
    }

    const userBio = userProfile?.bio || userProfile?.profileBlurb;

    if (!existing) {
      const publicDetails = resolvePublicBandData(effectiveBandName, {
        ...bData,
        ...effTarget,
        ...selectedUserProfile,
        ...targetProfile
      });

      const existingBio = (bData?.bio && !bData.bio.startsWith('Community-curated archive') && bData.bio !== userBio && bData.bio !== profileBlurb)
        ? bData.bio
        : (publicDetails.bio || 'Not written yet.');

      const initialLineup = (publicDetails.lineup?.length ? publicDetails.lineup : parseBandLineup(bData?.lineup)) || [];
      const freshBandPayload: Partial<CommunityBandRecord> = {
        id: bData?.id || generateUUID(),
        name: effectiveBandName,
        band_name: effectiveBandName,
        genre: publicDetails.genre || bData?.genre || 'Extreme Metal',
        micro_genres: publicDetails.micro_genres || bData?.micro_genres || bData?.subgenres || ['Extreme Metal'],
        subgenres: publicDetails.micro_genres || bData?.micro_genres || bData?.subgenres || ['Extreme Metal'],
        founded_year: publicDetails.founded_year || bData?.founded_year || bData?.year_formed || '',
        record_label: publicDetails.record_label || publicDetails.label || bData?.record_label || bData?.label || '',
        label: publicDetails.record_label || publicDetails.label || bData?.record_label || bData?.label || '',
        city: publicDetails.city || bData?.city || '',
        state_province: publicDetails.state_province || bData?.state_province || bData?.state || '',
        state: publicDetails.state_province || bData?.state_province || bData?.state || '',
        country: publicDetails.country || bData?.country || 'USA',
        bio: existingBio,
        avatar_url: rawResolvedBandLogo || bData?.avatar_url || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=400',
        logo_url: rawResolvedBandLogo || bData?.logo_url || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=400',
        cover_url: bData?.cover_url || bData?.banner_url || 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=1200',
        banner_url: bData?.cover_url || bData?.banner_url || 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=1200',
        spotify_url: publicDetails.spotify_url || bData?.spotify_url || (bData as any)?.spotify || '',
        spotify: publicDetails.spotify_url || (bData as any)?.spotify || bData?.spotify_url || '',
        bandcamp_url: bData?.bandcamp_url || (bData as any)?.bandcamp || '',
        bandcamp: (bData as any)?.bandcamp || bData?.bandcamp_url || '',
        metal_archives_url: publicDetails.metal_archives_url || bData?.metal_archives_url || '',
        youtube_url: publicDetails.youtube_url || bData?.youtube_url || '',
        lineup: initialLineup,
        discography: (publicDetails.discography?.length ? publicDetails.discography : bData?.discography) || [],
        curated_by: userProfile?.console_handle || userProfile?.handle || '@community_archivist'
      };

      existing = communityBandManager.upsertBand(freshBandPayload, { isNew: true, skipRemoteSync: true });
      setCommunityArchiveMatch(existing);

      // Async background enrichment call to Gemini & Open Music DB
      enrichBandMetadataAsync(effectiveBandName).then(asyncDetails => {
        if (asyncDetails && Object.keys(asyncDetails).length > 0 && existing?.id) {
          const latestSaved = communityBandManager.findByName(effectiveBandName) || existing;
          const preservedLineup = parseBandLineup(latestSaved.lineup);
          const updated = communityBandManager.upsertBand({
            id: latestSaved.id,
            name: effectiveBandName,
            band_name: effectiveBandName,
            founded_year: latestSaved.founded_year || asyncDetails.founded_year,
            record_label: latestSaved.record_label || asyncDetails.record_label,
            label: latestSaved.label || asyncDetails.record_label,
            city: latestSaved.city || asyncDetails.city,
            state_province: latestSaved.state_province || asyncDetails.state_province,
            country: latestSaved.country || asyncDetails.country,
            genre: latestSaved.genre || asyncDetails.genre,
            micro_genres: latestSaved.micro_genres?.length ? latestSaved.micro_genres : asyncDetails.micro_genres,
            bio: (!latestSaved.bio || latestSaved.bio === 'Not written yet.') ? asyncDetails.bio : latestSaved.bio,
            lineup: preservedLineup
          }, { isNew: false, skipRemoteSync: true });
          setCommunityArchiveMatch(updated);
        }
      }).catch(() => {});
    } else {
      setCommunityArchiveMatch(existing);
    }

    setShowCuratorModal(true);
  };

  React.useEffect(() => {
    let isMounted = true;
    // Clear stale discography immediately whenever the targeted band changes
    setDbReleases([]);
    async function fetchReleases() {
      try {
        const allDbReleases = await fetchReleasesFromDatabase();
        const userUid = userProfile?.id ? String(userProfile.id).toLowerCase().trim() : '';
        const explicitIdCandidates = [
          selectedUserProfile?.band_id,
          targetProfile?.band_id,
          selectedUserProfile?.isBandProfile || selectedUserProfile?.type === 'band' || selectedUserProfile?.account_type === 'band' ? selectedUserProfile?.id : null,
          targetProfile?.isBandProfile || targetProfile?.type === 'band' || targetProfile?.account_type === 'band' ? targetProfile?.id : null,
        ].filter((v) => v && String(v).toLowerCase().trim() !== userUid);
        const explicitBandId = explicitIdCandidates[0] ? String(explicitIdCandidates[0]).trim() : null;
        const explicitBandName = String(
          selectedUserProfile?.band_name ||
          selectedUserProfile?.bandName ||
          targetProfile?.band_name ||
          targetProfile?.bandName ||
          (selectedUserProfile?.isBandProfile || selectedUserProfile?.type === 'band' || selectedUserProfile?.account_type === 'band' ? selectedUserProfile?.name : '') ||
          (targetProfile?.isBandProfile || targetProfile?.type === 'band' || targetProfile?.account_type === 'band' ? targetProfile?.name : '') ||
          ''
        ).trim();

        const fetchedMatchesExplicit = Boolean(
          fetchedBandData && (
            (!explicitBandId && !explicitBandName) ||
            (explicitBandId && fetchedBandData.id && (String(fetchedBandData.id).toLowerCase() === explicitBandId.toLowerCase() || (extractUUID(fetchedBandData.id) && extractUUID(fetchedBandData.id) === extractUUID(explicitBandId)))) ||
            (explicitBandName && (fetchedBandData.band_name || fetchedBandData.name) && String(fetchedBandData.band_name || fetchedBandData.name).toLowerCase().trim() === explicitBandName.toLowerCase())
          )
        );
        const safeFetchedBand = fetchedMatchesExplicit ? fetchedBandData : null;

        const bandIdToUse =
          explicitBandId ||
          safeFetchedBand?.id ||
          (selectedUserProfile?.id && String(selectedUserProfile.id).toLowerCase().trim() !== userUid ? selectedUserProfile.id : null) ||
          (targetProfile?.id && String(targetProfile.id).toLowerCase().trim() !== userUid ? targetProfile.id : null);
        const validBandUUID = bandIdToUse ? extractUUID(bandIdToUse) : null;
        const bandName = explicitBandName || safeFetchedBand?.band_name || safeFetchedBand?.name || selectedUserProfile?.name || targetProfile?.name || '';

        const targetName = bandName.toLowerCase().trim();

        const matching = allDbReleases.filter(r =>
          releaseIncludesBand(r, bandIdToUse || validBandUUID, bandName)
        );

        const matchedCommunityBand = bandName ? communityBandManager.findMatch(bandName) : null;
        const communityDisco = matchedCommunityBand?.discography || [];
        const cachedDisco = (bandIdToUse || bandName) ? loadBandDiscographyFromCache(bandIdToUse || '', bandName) : [];

        // Resiliently combine matching releases, community archive discography, and local cache
        const allCandidates: any[] = [];
        if (matching.length > 0) allCandidates.push(...matching);
        if (communityDisco.length > 0) {
          allCandidates.push(...communityDisco.map((cd: any) => ({
            id: cd.id,
            band_id: validBandUUID || bandIdToUse,
            band_name: bandName,
            artist: bandName,
            title: cd.title,
            type: cd.type || 'album',
            release_date: cd.year || '',
            release_year: cd.year || '',
            label: cd.label || cd.release_info || '',
            catalog_id: cd.catalog_id || '',
            cover_url: cd.cover_url || cd.cover_image || cd.coverUrl || cd.coverImage || cd.image_url || '',
            cover_image: cd.cover_url || cd.cover_image || cd.coverUrl || cd.coverImage || cd.image_url || '',
            tracks: cd.tracks || []
          })));
        }
        if (cachedDisco.length > 0) {
          allCandidates.push(...cachedDisco.map((cd: any) => ({
            id: cd.id,
            band_id: validBandUUID || bandIdToUse,
            band_name: bandName,
            artist: bandName,
            title: cd.title,
            type: cd.type || 'album',
            release_date: cd.year || '',
            release_year: cd.year || '',
            label: cd.label || cd.release_info || '',
            catalog_id: cd.catalog_id || '',
            cover_url: cd.cover_url || cd.cover_image || cd.coverUrl || cd.coverImage || cd.image_url || '',
            cover_image: cd.cover_url || cd.cover_image || cd.coverUrl || cd.coverImage || cd.image_url || '',
            tracks: cd.tracks || []
          })));
        }

        // Deduplicate releases using deduplicateDiscography to purge 0-track placeholders and retain richest tracklists/artwork
        const finalReleases = deduplicateDiscography(allCandidates, bandName || selectedUserProfile?.name);

        if (isMounted && finalReleases.length > 0) {
          const mapped = finalReleases.map((row: any) => {
            const commRel = communityDisco.find(
              (cd: any) => cd.id === row.id || (cd.title && row.title && cd.title.toLowerCase().trim() === row.title.toLowerCase().trim())
            );
            const resolvedCover =
              extractReleaseCover(row, bandName) ||
              extractReleaseCover(commRel, bandName) ||
              findMasterReleaseCover(row.title || commRel?.title || '', bandName);

            return {
              id: row.id,
              catalog_id: row.catalog_id || row.catalogId || commRel?.catalog_id || '',
              catalogId: row.catalog_id || row.catalogId || commRel?.catalog_id || '',
              title: row.title || commRel?.title || '',
              coverColor: row.cover_color || '',
              type: row.type || commRel?.type || 'Album',
              year: resolveAuthenticReleaseYear(row) || commRel?.year || row.year || '2023',
              releaseDate: row.release_date || commRel?.year || '',
              label: row.label || commRel?.label || commRel?.release_info || '',
              genre: row.genre || (commRel as any)?.genre || '',
              coverImage: resolvedCover,
              coverUrl: resolvedCover,
              image_url: resolvedCover,
              tracks: Array.isArray(row.tracks) && row.tracks.length > 0 ? row.tracks : (commRel?.tracks || (typeof row.tracks === 'string' ? JSON.parse(row.tracks) : [])),
              formats: typeof row.formats === 'object' && row.formats ? row.formats : (typeof row.formats === 'string' ? JSON.parse(row.formats) : {}),
              digital: Array.isArray(row.digital) ? row.digital : (typeof row.digital === 'string' ? JSON.parse(row.digital) : []),
              status: row.status || 'active'
            };
          });
          setDbReleases(mapped);
        } else if (isMounted) {
          setDbReleases([]);
        }
      } catch (err) {
        console.warn('[ProfileCard fetchReleases error]:', err);
      }
    }
    fetchReleases();

    const handleDiscoUpdate = () => {
      if (isMounted) fetchReleases();
    };
    window.addEventListener('nexus_band_discography_updated', handleDiscoUpdate);
    const unsubCommunityBands = useCommunityBandsStore.subscribe((state, prev) => {
      if (state.version !== prev.version) {
        handleDiscoUpdate();
      }
    });

    return () => {
      isMounted = false;
      window.removeEventListener('nexus_band_discography_updated', handleDiscoUpdate);
      unsubCommunityBands();
    };
  }, [selectedUserProfile?.id, targetProfile?.id, fetchedBandData?.id, selectedUserProfile?.name, targetProfile?.name, fetchedBandData?.name]);

  // Consume deep-links from Nexus Radio "Go to Release" (initialTab: 'discography', targetReleaseId, targetReleaseTitle)
  const handledReleaseDeepLinkRef = React.useRef<string>('');
  const handledDiscographyTabDeepLinkRef = React.useRef<string>('');
  React.useEffect(() => {
    const requestedTab = selectedUserProfile?.initialTab || targetProfile?.initialTab || '';
    const targetReleaseId = String(
      selectedUserProfile?.targetReleaseId || targetProfile?.targetReleaseId || ''
    ).trim();
    const targetReleaseTitle = String(
      selectedUserProfile?.targetReleaseTitle || targetProfile?.targetReleaseTitle || ''
    ).trim();
    const deepLinkNonce = String(
      selectedUserProfile?.deepLinkNonce || targetProfile?.deepLinkNonce || ''
    );
    const profileKey = String(selectedUserProfile?.id || targetProfile?.id || selectedUserProfile?.name || '');

    if (!requestedTab && !targetReleaseId && !targetReleaseTitle) return;

    const tabKey = `${profileKey}::${requestedTab}::${deepLinkNonce}`;
    if (
      (requestedTab === 'discography' || requestedTab === 'music') &&
      handledDiscographyTabDeepLinkRef.current !== tabKey
    ) {
      handledDiscographyTabDeepLinkRef.current = tabKey;
      setProfileActiveTab('music');
      window.setTimeout(() => {
        discoScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }

    if (!targetReleaseId && !targetReleaseTitle) return;
    const releaseKey = `${profileKey}::${targetReleaseId}::${targetReleaseTitle.toLowerCase()}::${deepLinkNonce}`;
    if (handledReleaseDeepLinkRef.current === releaseKey) return;

    const candidateLists = [
      dbReleases,
      Array.isArray(communityArchiveMatch?.discography) ? communityArchiveMatch.discography : [],
      Array.isArray(fetchedBandData?.discography) ? fetchedBandData.discography : [],
    ];
    const allCandidates = candidateLists.flat().filter(Boolean);
    if (allCandidates.length === 0) return;

    const norm = (val?: string | null) =>
      String(val || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
    const normTargetTitle = norm(targetReleaseTitle);

    const matched =
      allCandidates.find((r: any) => targetReleaseId && String(r?.id || '').trim() === targetReleaseId) ||
      allCandidates.find(
        (r: any) => normTargetTitle.length > 0 && norm(r?.title) === normTargetTitle
      ) ||
      allCandidates.find(
        (r: any) =>
          normTargetTitle.length > 2 &&
          (norm(r?.title).includes(normTargetTitle) || normTargetTitle.includes(norm(r?.title)))
      );

    if (matched) {
      handledReleaseDeepLinkRef.current = releaseKey;
      setSelectedRelease(matched);
    }
  }, [
    selectedUserProfile?.id,
    selectedUserProfile?.name,
    selectedUserProfile?.initialTab,
    selectedUserProfile?.targetReleaseId,
    selectedUserProfile?.targetReleaseTitle,
    selectedUserProfile?.deepLinkNonce,
    targetProfile?.id,
    targetProfile?.initialTab,
    targetProfile?.targetReleaseId,
    targetProfile?.targetReleaseTitle,
    targetProfile?.deepLinkNonce,
    dbReleases,
    communityArchiveMatch?.discography,
    fetchedBandData?.discography,
    setProfileActiveTab,
  ]);
  const [tickerUpdateText, setTickerUpdateText] = React.useState<string>(() => {
    const targetId = selectedUserProfile?.id || 'guest';
    const stored = localStorage.getItem(`nexus_active_ticker_${targetId}`);
    if (stored && stored !== "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES") return stored;
    const ticker = selectedUserProfile?.rosterTicker || selectedUserProfile?.update_ticker || labelRosterTicker;
    if (!ticker || ticker.includes('NAVIGATING THE NEXUS MATRIX') || ticker.includes('EXTREME SONIC') || ticker.includes('SEWER GASKET')) {
      return "No updates posted yet";
    }
    return ticker;
  });

  React.useEffect(() => {
    const targetId = selectedUserProfile?.id || 'guest';
    const stored = localStorage.getItem(`nexus_active_ticker_${targetId}`);
    const currentTicker = selectedUserProfile?.rosterTicker || selectedUserProfile?.update_ticker || labelRosterTicker;
    let nextTicker = "No updates posted yet";
    if (stored && stored !== "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES") {
      nextTicker = stored;
    } else if (currentTicker && !currentTicker.includes('NAVIGATING THE NEXUS MATRIX') && !currentTicker.includes('EXTREME SONIC') && !currentTicker.includes('SEWER GASKET')) {
      nextTicker = currentTicker;
    }
    setTickerUpdateText((prev) => (prev === nextTicker ? prev : nextTicker));
  }, [selectedUserProfile?.id, labelRosterTicker]);

  const handleSaveTickerUpdate = (newText: string) => {
    const cleanText = newText.slice(0, 200);
    setTickerUpdateText(cleanText);
    const targetId = selectedUserProfile?.id || userProfile?.id || 'guest';
    try {
      localStorage.setItem(`nexus_active_ticker_${targetId}`, cleanText);
    } catch(err){}
    
    setSelectedUserProfile((prev: any) => prev ? { ...prev, rosterTicker: cleanText, update_ticker: cleanText } : null);
    if (setUserProfile) {
      queueMicrotask(() => {
        setUserProfile((pPrev: any) => pPrev ? { ...pPrev, rosterTicker: cleanText, update_ticker: cleanText } : null);
      });
    }
    setIsEditingTicker(false);

    const ownProfileId = userProfile?.id && userProfile.id !== 'guest' ? String(userProfile.id) : null;
    const isOwnProfileTarget = Boolean(
      ownProfileId && (
        selectedUserProfile?.isYou ||
        String(targetId) === ownProfileId
      )
    );
    if (isOwnProfileTarget && ownProfileId) {
      const supabase = getSupabase();
      if (supabase) {
        executeSanitizedProfileUpsert(
          supabase,
          { id: ownProfileId, update_ticker: cleanText }
        ).catch(err => console.error('[Supabase update_ticker error]:', err));
      }
    }

    if (saveProfileData) {
      saveProfileData(true);
    }
  };

  const isTargetExplicitSelf = Boolean(
    selectedUserProfile?.isYou ||
    targetProfile?.isYou ||
    (selectedUserProfile?.id && userProfile?.id && String(selectedUserProfile.id) === String(userProfile.id)) ||
    (selectedUserProfile?.email && userProfile?.email && selectedUserProfile.email.toLowerCase() === userProfile.email.toLowerCase())
  );

  const isOwnerMiguel = (isTargetExplicitSelf && isMiguelNameOrProfile(userProfile)) || (!isTargetExplicitSelf && (isMiguelNameOrProfile(selectedUserProfile) || isMiguelNameOrProfile(targetProfile)));

  const showsRef = React.useRef(shows);
  showsRef.current = shows;
  const lastLoadedBandKeyRef = React.useRef<string>('');

  // Keep allLoadedShowsForProfile synced when parent liveEvents/shows updates after mount
  React.useEffect(() => {
    if (!Array.isArray(shows) || shows.length === 0) return;
    setAllLoadedShowsForProfile((prev) => {
      const mergedMap = new Map<string, any>();
      const addRecord = (item: any, idx: number) => {
        if (!item) return;
        const idStr = String(item.id || '').toLowerCase().trim();
        if (idStr && RETIRED_CLEANUP_SHOW_ID_SET.has(idStr)) return;
        const key = idStr || `${String(item.headliner || item.name || '').toLowerCase().trim()}__${String(item.date || item.show_date || idx).toLowerCase().trim()}`;
        const existing = mergedMap.get(key);
        if (!existing) {
          mergedMap.set(key, item);
        } else {
          mergedMap.set(key, {
            ...existing,
            ...item,
            flyer_url: item.flyer_url || item.flyerUrl || existing.flyer_url || existing.flyerUrl,
          });
        }
      };
      (prev || []).forEach(addRecord);
      shows.forEach(addRecord);
      const next = Array.from(mergedMap.values());
      return areShowListsEquivalent(prev, next) ? prev : next;
    });
  }, [shows]);

  React.useEffect(() => {
    let isMounted = true;
    async function loadProfileBandDataAndShows() {
      const base = selectedUserProfile || targetProfile;
      if (!base) return;

      const currentProfileKey = `${selectedUserProfile?.id || ''}|${selectedUserProfile?.email || ''}|${selectedUserProfile?.console_handle || ''}|${selectedUserProfile?.name || ''}|${targetProfile?.id || ''}|${targetProfile?.name || ''}`;
      if (isMounted && lastLoadedBandKeyRef.current !== currentProfileKey) {
        lastLoadedBandKeyRef.current = currentProfileKey;
        setFetchedBandData(null);
        setFetchedProfileData(null);
      }

      const targetRoleStr = (base?.role || base?.portalRole || base?.account_type || '').toLowerCase();
      const isPersonal = Boolean(
        base?.isPersonal ||
        base?.account_type === 'fan' ||
        base?.account_type === 'fan_only' ||
        base?.account_type === 'industry_pro' ||
        targetRoleStr.includes('fan') ||
        targetRoleStr.includes('listener') ||
        targetRoleStr.includes('supporter')
      );
      const isBand = !isPersonal && !!(
        base?.isBandProfile ||
        base?.type === 'band' ||
        base?.account_type === 'band' ||
        targetRoleStr === 'band' ||
        targetRoleStr === 'artist' ||
        targetRoleStr === 'official band' ||
        targetRoleStr === 'archive band' ||
        (base?.band_name && base?.account_type === 'band')
      );

      const targetId = base.id || selectedUserProfile?.id;
      const targetName = base.band_name || base.name || base.bandName || selectedUserProfile?.name;

      // A) Fetch merged shows from Supabase + IndexedDB + localStorage to compute Live Routing Status & auto-linked events
      try {
        const mergedShows = await loadAllMergedShows(supabase, showsRef.current);
        if (isMounted) {
          setAllLoadedShowsForProfile((prev) =>
            areShowListsEquivalent(prev, mergedShows) ? prev : mergedShows
          );
        }

        if (isBand) {
          const bandMatchTarget = {
            id: targetId,
            band_id: base?.band_id || selectedUserProfile?.band_id || targetId,
            user_id: base?.user_id,
            name: targetName,
            band_name: base?.band_name || base?.bandName || targetName,
            account_type: base?.account_type,
            role: base?.role,
          };
          const showsList = mergedShows.filter(
            (s: any) => doesShowFeatureBandEnhanced(s, bandMatchTarget) && !isShowPastOrEnded(s)
          );

          if (isMounted) {
            if (showsList.length > 0) {
              const nextTours = countDistinctToursForShows(showsList);
              const nextShows = showsList.length;
              setLiveRoutingStats((prev) =>
                prev.toursCount === nextTours && prev.showsCount === nextShows
                  ? prev
                  : { toursCount: nextTours, showsCount: nextShows }
              );
            } else {
              setLiveRoutingStats((prev) =>
                prev.toursCount === 0 && prev.showsCount === 0
                  ? prev
                  : { toursCount: 0, showsCount: 0 }
              );
            }
          }
        } else if (isMounted) {
          setLiveRoutingStats((prev) =>
            prev.toursCount === 0 && prev.showsCount === 0
              ? prev
              : { toursCount: 0, showsCount: 0 }
          );
        }
      } catch (e) {
        if (isMounted) {
          setLiveRoutingStats((prev) =>
            prev.toursCount === 0 && prev.showsCount === 0
              ? prev
              : { toursCount: 0, showsCount: 0 }
          );
        }
      }

      // B) Fetch/Sync Band Data from Supabase 'bands' table (only for band profiles or current user viewing their band)
      if (supabase && (isBand || base?.isYou || selectedUserProfile?.isYou)) {
        try {
          const validUUID = targetId && extractUUID(targetId);
          const ownerUserUUID = userProfile?.id ? extractUUID(userProfile.id) : null;
          const isTargetIdDistinctBandUUID = Boolean(
            isBand && validUUID && (!ownerUserUUID || validUUID.toLowerCase() !== ownerUserUUID.toLowerCase())
          );

          const isGenericBandLabel = (val?: string | null) => {
            const s = String(val || '').trim().toLowerCase();
            return !s || s === 'band' || s === 'artist' || s === 'band / artist' || s === 'user';
          };

          const rawExplicitBandId =
            base?.band_id ||
            selectedUserProfile?.band_id ||
            (isTargetIdDistinctBandUUID ? validUUID : null);
          const rawExplicitBandName = (() => {
            const candidates = [
              base?.band_name,
              base?.bandName,
              selectedUserProfile?.band_name,
              selectedUserProfile?.bandName,
              isBand ? base?.name : null,
              isBand ? selectedUserProfile?.name : null,
            ];
            const found = candidates.find((c) => typeof c === 'string' && !isGenericBandLabel(c));
            return found ? String(found).trim() : null;
          })();
          const hasExplicitTargetBand = Boolean(rawExplicitBandId || rawExplicitBandName);

          // Only fall back to userProfile.band_id / userProfile.band_name when NO specific band identity was provided
          const targetBandId =
            rawExplicitBandId ||
            (!hasExplicitTargetBand && base?.isYou ? userProfile?.band_id : null);
          const targetBandName =
            rawExplicitBandName ||
            (!hasExplicitTargetBand && base?.isYou ? (userProfile?.band_name || userProfile?.bandName) : null);

          const isViewingSelf = Boolean(
            base?.isYou ||
            selectedUserProfile?.isYou ||
            (userProfile?.id && targetId && String(userProfile.id) === String(targetId)) ||
            targetId === 'my_band_id'
          );

          const validBandUUID = targetBandId ? extractUUID(targetBandId) : null;
          const isExplicitlyNonVirulentBand = Boolean(
            (validBandUUID && validBandUUID.toLowerCase() !== 'cbddb810-259b-4230-9968-3d402dfdb872') ||
            (rawExplicitBandName && !rawExplicitBandName.toLowerCase().includes('virulent'))
          );

          const recordMatchesTargetBand = (cand: any): boolean => {
            if (!cand) return false;
            if (!hasExplicitTargetBand) return true;
            const candId = extractUUID(cand.id || cand.band_id) || String(cand.id || cand.band_id || '').toLowerCase().trim();
            const candName = String(cand.band_name || cand.name || '').toLowerCase().trim();
            if (validBandUUID && candId && candId.toLowerCase() === validBandUUID.toLowerCase()) return true;
            if (rawExplicitBandId && candId && candId.toLowerCase() === String(rawExplicitBandId).toLowerCase().trim()) return true;
            if (rawExplicitBandName && candName && candName === rawExplicitBandName.toLowerCase().trim()) return true;
            return false;
          };

          const bandLookupKey = validBandUUID || (!hasExplicitTargetBand ? validUUID : null) || (targetBandName || targetName)?.trim()?.toLowerCase() || '';

          // Fetch band from Supabase 'bands' table as primary source of truth
          let record: any = bandLookupKey
            ? await cachedSupabaseQuery(`band:detail:${bandLookupKey}`, async () => {
                let found: any = null;
                if (validBandUUID) {
                  try {
                    const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('id', validBandUUID).maybeSingle();
                    if (data) found = data;
                  } catch (_) {}
                } else if (validUUID && !hasExplicitTargetBand) {
                  try {
                    const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('id', validUUID).maybeSingle();
                    if (data) found = data;
                  } catch (_) {}
                }

                if (!found && (targetBandName || (!hasExplicitTargetBand ? targetName : null))) {
                  const queryName = (targetBandName || targetName).trim();
                  try {
                    const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).ilike('band_name', `%${queryName}%`).limit(1).maybeSingle();
                    if (data && recordMatchesTargetBand(data)) {
                      found = data;
                    } else {
                      const slugCandidate = queryName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
                      const { data: slugData } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).ilike('custom_slug', `%${slugCandidate}%`).limit(1).maybeSingle();
                      if (slugData && recordMatchesTargetBand(slugData)) found = slugData;
                    }
                  } catch (_) {}
                }

                // Only query by creator_id when looking up a user's linked band (never when a specific band ID/name was requested)
                if (!found && validUUID && !isBand && !hasExplicitTargetBand) {
                  try {
                    const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('creator_id', validUUID).order('created_at', { ascending: false }).limit(25);
                    if (Array.isArray(data) && data.length > 0) {
                      const managedCandidates = data.filter(
                        (row: any) => !isBandUnclaimedSeeded(row) && !isBandClaimPending(row)
                      );
                      const verifiedMatch = managedCandidates.find((row: any) => isBandVerified(row));
                      found = verifiedMatch || managedCandidates[0] || null;
                    }
                  } catch (_) {}
                }
                return found;
              })
            : null;

          if (record && !recordMatchesTargetBand(record)) {
            record = null;
          }

          if (!record && isViewingSelf) {
            try {
              const localBandStr = localStorage.getItem('nexus_my_band_profile');
              if (localBandStr) {
                const parsedLocal = JSON.parse(localBandStr);
                if (recordMatchesTargetBand(parsedLocal)) {
                  record = parsedLocal;
                }
              }
            } catch (_) {}
          }

          // Virulent Excision fallback applies ONLY when the target band actually is Virulent Excision (or no specific band was targeted)
          if (!record && isViewingSelf && isOwnerMiguel && !isPersonal && !isExplicitlyNonVirulentBand) {
            try {
              const veBand = await cachedSupabaseQuery('band:detail:cbddb810-259b-4230-9968-3d402dfdb872', async () => {
                const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('id', 'cbddb810-259b-4230-9968-3d402dfdb872').maybeSingle();
                return data || null;
              });
              if (veBand) record = veBand;
            } catch (_) {}

            if (!record) {
              let fallbackVeBio = VIRULENT_EXCISION_CANONICAL_BIO;
              try {
                const storedVeBio = localStorage.getItem(`nexus_band_bio_${VIRULENT_EXCISION_BAND_ID}`);
                if (storedVeBio !== null) fallbackVeBio = storedVeBio;
              } catch (_) {}
              record = {
                id: VIRULENT_EXCISION_BAND_ID,
                band_name: 'Virulent Excision',
                name: 'Virulent Excision',
                custom_slug: 'virulent-excision',
                genre: 'Brutal Death Metal • Death Metal • Slamming BDM',
                micro_genres: ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'],
                city: 'Denison',
                state_province: 'TX',
                country: 'USA',
                homebase: 'Denison, TX, USA',
                bio: fallbackVeBio,
                metal_archives_url: 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437',
                record_label: 'Comatose Music',
                avatar_url: VIRULENT_EXCISION_CANONICAL_LOGO,
                logo_url: VIRULENT_EXCISION_CANONICAL_LOGO,
                cover_url: VIRULENT_EXCISION_CANONICAL_COVER,
                banner_url: VIRULENT_EXCISION_CANONICAL_COVER,
                is_verified: true,
                verification_status: 'verified_official'
              };
            }
          }

          if (isMounted && record) {
            const healedVe = reconcileVirulentExcisionRecord(record, userProfile || selectedUserProfile || base);
            if (healedVe.needsHeal) {
              record = healedVe.band;
              if (healedVe.patch.logo_url || healedVe.patch.cover_url) {
                clearBandImageCache(VIRULENT_EXCISION_BAND_ID).catch(() => {});
              }
              if (isOwnerMiguel && navigator.onLine) {
                patchBandFields(VIRULENT_EXCISION_BAND_ID, healedVe.patch).catch(() => {});
              }
            }
            const recNameLower = (record.band_name || record.name || '').toLowerCase().trim();
            const isGorgRec = isGorgasmBand(record.id || recNameLower, record.custom_slug || record.slug);
            const cleanRecAvatar = pickBestBandImage(record.avatar_url, record.logo_url, record.avatar, record.image, isGorgRec ? GORGASM_OFFICIAL_LOGO : '');
            const cleanRecCover = pickBestBandImage(record.cover_url, record.banner_url, record.banner, record.cover);
            const parsedRecLineup = parseBandLineup(record.lineup);
            const cleanRecLineup = (isGorgRec && isStaleGorgasmLineup(parsedRecLineup)) ? GORGASM_OFFICIAL_LINEUP : parsedRecLineup;
            const normalizedRecord = {
              ...record,
              avatar_url: cleanRecAvatar,
              logo_url: cleanRecAvatar,
              cover_url: cleanRecCover,
              banner_url: cleanRecCover,
              lineup: cleanRecLineup,
              name: record.band_name || record.name || '',
              band_name: record.band_name || record.name || '',
              spotify: record.spotify || record.spotify_url || '',
              spotify_url: record.spotify_url || record.spotify || '',
              bandcamp: record.bandcamp || record.bandcamp_url || '',
              bandcamp_url: record.bandcamp_url || record.bandcamp || '',
              metal_archives_url: record.metal_archives_url || record.metal_archives || ''
            };
            setFetchedBandData((prev: any) => {
              if (!prev) return normalizedRecord;
              const prevGenres = Array.isArray(prev.micro_genres) ? prev.micro_genres.join('|') : String(prev.micro_genres || '');
              const nextGenres = Array.isArray(normalizedRecord.micro_genres) ? normalizedRecord.micro_genres.join('|') : String(normalizedRecord.micro_genres || '');
              const unchanged =
                prev.id === normalizedRecord.id &&
                prev.updated_at === normalizedRecord.updated_at &&
                prev.bio === normalizedRecord.bio &&
                prev.logo_url === normalizedRecord.logo_url &&
                prev.cover_url === normalizedRecord.cover_url &&
                prev.featured_youtube_url === normalizedRecord.featured_youtube_url &&
                prev.streaming_url === normalizedRecord.streaming_url &&
                prev.top_song_url === normalizedRecord.top_song_url &&
                prev.featured_video_track_name === normalizedRecord.featured_video_track_name &&
                prev.featured_video_band_name === normalizedRecord.featured_video_band_name &&
                prevGenres === nextGenres &&
                prev.custom_slug === normalizedRecord.custom_slug &&
                prev.record_label === normalizedRecord.record_label &&
                prev.founded_year === normalizedRecord.founded_year &&
                prev.city === normalizedRecord.city &&
                prev.state_province === normalizedRecord.state_province &&
                prev.country === normalizedRecord.country &&
                prev.spotify === normalizedRecord.spotify &&
                prev.spotify_url === normalizedRecord.spotify_url &&
                prev.bandcamp === normalizedRecord.bandcamp &&
                prev.bandcamp_url === normalizedRecord.bandcamp_url &&
                prev.website === normalizedRecord.website &&
                prev.metal_archives_url === normalizedRecord.metal_archives_url;
              return unchanged ? prev : normalizedRecord;
            });
            try {
              if (normalizedRecord.id) {
                syncBandCachedMediaWithRemote(normalizedRecord).catch(() => {});
              }
              if (cleanRecAvatar && normalizedRecord.id) {
                verifyAndResyncBandLogo(cleanRecAvatar, normalizedRecord.id);
              }
              const updatedMatch = communityBandManager.upsertBand(normalizedRecord, { isNew: false, skipRemoteSync: true });
              if (updatedMatch) {
                setCommunityArchiveMatch((prev) => {
                  if (!prev) return updatedMatch;
                  const prevG = Array.isArray(prev.micro_genres) ? prev.micro_genres.join('|') : '';
                  const nextG = Array.isArray(updatedMatch.micro_genres) ? updatedMatch.micro_genres.join('|') : '';
                  const same =
                    prev.id === updatedMatch.id &&
                    prev.name === updatedMatch.name &&
                    prev.bio === updatedMatch.bio &&
                    prev.featured_youtube_url === updatedMatch.featured_youtube_url &&
                    (prev as any).streaming_url === (updatedMatch as any).streaming_url &&
                    prev.spotify_url === updatedMatch.spotify_url &&
                    prev.bandcamp_url === updatedMatch.bandcamp_url &&
                    prev.metal_archives_url === updatedMatch.metal_archives_url &&
                    prevG === nextG;
                  return same ? prev : updatedMatch;
                });
              }
            } catch (_) {}
          }

          // Fetch real band-specific follower count from Supabase 'follows' table ONLY for actual band cards
          const bandUUID = record?.id || (targetBandId && extractUUID(targetBandId)) || (validUUID && isBand ? validUUID : null);
          if (isBand && !isPersonal && bandUUID && extractUUID(bandUUID)) {
            try {
              const { count, error } = await supabase
                .from('follows')
                .select('*', { count: 'exact', head: true })
                .eq('followed_id', extractUUID(bandUUID)!);
              if (!error && count !== null && count !== undefined) {
                if (isMounted && setLiveProfileStats) {
                  setLiveProfileStats((prev: any) =>
                    prev && prev.followers === count ? prev : { ...(prev || {}), followers: count }
                  );
                }
              }
            } catch (_) {}
          }

          // C) Lookup if this profile corresponds to a Fan / Community Archive
          const candidateName = targetBandName || targetName || effTarget?.name || effTarget?.band_name;
          if (candidateName) {
            const foundComm = communityBandManager.findByName(candidateName);
            if (isMounted) {
              setCommunityArchiveMatch((prev) =>
                prev && foundComm && prev.id === foundComm.id && prev.name === foundComm.name
                  ? prev
                  : foundComm || null
              );
            }
          }
        } catch (err) {
          // Fallback silently
        }
      }

      // C) Fetch Profile from 'profiles' table for full name, console handle, location, bio
      if (supabase) {
        try {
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
            if (normProf.top_song_url && setProfileTopSongUrl) {
              if (base?.isYou || selectedUserProfile?.isYou) {
                setProfileTopSongUrl(normProf.top_song_url);
              }
            }
            if (normProf.bio && setProfileBlurb) {
              // ONLY set personal profileBlurb if NOT viewing a band profile!
              if (!isBand && (base?.isYou || selectedUserProfile?.isYou)) {
                setProfileBlurb(normProf.bio);
              }
            }
          }
        } catch (err) {
          // Fallback silently
        }
      }
    }

    loadProfileBandDataAndShows();
    return () => {
      isMounted = false;
    };
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.console_handle, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, supabase]);

  const showsRevision = useShowsStore((s) => s.showsRevision);
  useEffect(() => {
    if (showsRevision === 0) return;
    let isMounted = true;
    loadAllMergedShows(supabase, showsRef.current)
      .then((merged) => {
        if (isMounted) {
          setAllLoadedShowsForProfile((prev) =>
            prev.length === merged.length &&
            merged.every((s: any, idx: number) => s?.id === prev[idx]?.id)
              ? prev
              : merged
          );
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [showsRevision, supabase]);

  // Realtime subscription on Supabase 'bands' table scoped strictly to the resolved band UUID
  const bandRealtimeBase = selectedUserProfile || targetProfile;
  const resolvedBandId =
    extractUUID(bandRealtimeBase?.band_id) ||
    extractUUID(selectedUserProfile?.band_id) ||
    extractUUID(bandRealtimeBase?.id) ||
    extractUUID(fetchedBandData?.id);

  React.useEffect(() => {
    if (!supabase || !resolvedBandId) return;
    let isMounted = true;

    const channelName = `public:bands_card_${resolvedBandId.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bands', filter: `id=eq.${resolvedBandId}` },
        (payload: any) => {
          if (!isMounted) return;
          const newBand = payload.new;
          if (!newBand) return;

          if (extractUUID(newBand.id) !== resolvedBandId) return;

          const isGorgNew = isGorgasmBand(newBand.id || newBand.band_name || newBand.name, newBand.custom_slug || newBand.slug);
          const cleanNewAvatar = pickBestBandImage(newBand.avatar_url, newBand.logo_url, newBand.avatar, newBand.image, isGorgNew ? GORGASM_OFFICIAL_LOGO : '');
          const cleanNewCover = pickBestBandImage(newBand.cover_url, newBand.banner_url, newBand.banner, newBand.cover);
          const parsedNewLineup = parseBandLineup(newBand.lineup);
          const cleanNewLineup = (isGorgNew && isStaleGorgasmLineup(parsedNewLineup)) ? GORGASM_OFFICIAL_LINEUP : parsedNewLineup;
          const normalized = {
            ...newBand,
            avatar_url: cleanNewAvatar,
            logo_url: cleanNewAvatar,
            cover_url: cleanNewCover,
            banner_url: cleanNewCover,
            lineup: cleanNewLineup,
            name: newBand.band_name || newBand.name || '',
            band_name: newBand.band_name || newBand.name || ''
          };
          setFetchedBandData(normalized);
          communityBandManager.upsertCommunityBand(normalized, { isNew: false, skipRemoteSync: true });
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [resolvedBandId, supabase]);

  React.useEffect(() => {
    const handleBandUpdate = (evt: any) => {
      const updated = evt?.detail;
      if (!updated || Array.isArray(updated)) return;
      const evtType = String(evt?.type || '');
      const eventRole = String(
        updated.role || updated.authorRole || updated.workspaceType || updated.workspace_type || ''
      ).toLowerCase().trim();
      const newAvatar = updated.avatar_url || updated.logo_url || updated.avatarUrl || updated.logoUrl;
      const newBanner = updated.cover_url || updated.banner_url || updated.coverUrl || updated.bannerUrl;
      const avatarLower = String(newAvatar || '').toLowerCase();

      if (evtType === 'nexus_avatar_updated' || evtType === 'nexus_cover_updated') {
        const isPersonalOrOtherRole =
          eventRole === 'industry_pro' ||
          eventRole === 'fan' ||
          eventRole === 'fan_only' ||
          eventRole === 'user' ||
          eventRole === 'personal' ||
          eventRole === 'promoter' ||
          eventRole === 'creative' ||
          eventRole === 'label' ||
          avatarLower.includes('profile-avatar') ||
          avatarLower.includes('profile_avatar') ||
          avatarLower.includes('user-avatar') ||
          avatarLower.includes('personal-avatar');
        const isExplicitBandEvent = Boolean(
          updated.isBand ||
          updated.bandId ||
          updated.band_id ||
          eventRole === 'band' ||
          eventRole.includes('band') ||
          eventRole.includes('artist') ||
          avatarLower.includes('band-logo') ||
          avatarLower.includes('band_logo')
        );
        if (isPersonalOrOtherRole && !isExplicitBandEvent) return;
      }

      const base = selectedUserProfile || targetProfile;
      const currentName = base?.band_name || base?.bandName || base?.name || (base as any)?.full_name || '';
      const currentBandIds = [base?.id, base?.band_id, selectedUserProfile?.band_id]
        .filter(Boolean)
        .map((val) => String(val));
      const updatedBandId = updated.id || updated.band_id || updated.bandId;

      const isIdMatch = Boolean(
        updatedBandId &&
        currentBandIds.some(
          (cid) => cid === String(updatedBandId) || (extractUUID(cid) && extractUUID(cid) === extractUUID(String(updatedBandId)))
        )
      );

      const updatedName = String(updated.name || updated.band_name || updated.authorName || '').trim();
      const isNameMatch = Boolean(
        currentName && updatedName && (
          currentName.toLowerCase().trim() === updatedName.toLowerCase() ||
          currentName.toLowerCase().replace(/[^a-z0-9]/g, '') === updatedName.toLowerCase().replace(/[^a-z0-9]/g, '')
        )
      );

      // Never let a save event for a DIFFERENT band (e.g. a newly seeded community band) overwrite the current user's band card.
      const hasPayloadBandIdentity = Boolean(updatedBandId || updatedName);
      const isYouMatch = Boolean(
        !hasPayloadBandIdentity &&
        (evtType !== 'nexus_avatar_updated' && evtType !== 'nexus_cover_updated') &&
        (base?.isYou || selectedUserProfile?.isYou || (userProfile?.id && (base?.id === userProfile.id || selectedUserProfile?.id === userProfile.id))) && (newAvatar || newBanner)
      );

      if (isIdMatch || isNameMatch || isYouMatch) {
        const hasUpdatedLineup = typeof updated === 'object' && 'lineup' in updated && updated.lineup !== undefined;
        const parsedUpdatedLineup = hasUpdatedLineup ? parseBandLineup(updated.lineup) : undefined;
        if (typeof updated === 'object' && (updated.name || updated.band_name)) {
          setCommunityArchiveMatch((prev) => ({
            ...(prev || {}),
            ...updated,
            ...(hasUpdatedLineup ? { lineup: parsedUpdatedLineup } : {}),
            avatar_url: newAvatar || prev?.avatar_url,
            logo_url: newAvatar || prev?.logo_url,
            cover_url: newBanner || prev?.cover_url,
            banner_url: newBanner || prev?.banner_url
          }));
        }
        setFetchedBandData((prev: any) => ({
          ...(prev || {}),
          ...(typeof updated === 'object' ? updated : {}),
          ...(hasUpdatedLineup ? { lineup: parsedUpdatedLineup } : {}),
          logo_url: newAvatar || prev?.logo_url,
          avatar_url: newAvatar || prev?.avatar_url,
          cover_url: newBanner || prev?.cover_url,
          banner_url: newBanner || prev?.banner_url,
        }));
        if (newAvatar) {
          setFetchedProfileData((prev: any) => ({
            ...(prev || {}),
            avatar_url: newAvatar,
            avatar: newAvatar,
            logo_url: newAvatar
          }));
        }
        if (newBanner) {
          setFetchedProfileData((prev: any) => ({
            ...(prev || {}),
            banner_url: newBanner,
            cover_url: newBanner,
            banner: newBanner
          }));
        }
      }
    };

    const unsubCommunityBands = useCommunityBandsStore.subscribe((state, prev) => {
      if (state.version !== prev.version) {
        handleBandUpdate({ detail: state.lastDetail } as CustomEvent);
      }
    });
    window.addEventListener('nexus_band_claims_updated', handleBandUpdate);
    window.addEventListener('nexus_band_claim_approved', handleBandUpdate);
    window.addEventListener('nexus_avatar_updated', handleBandUpdate);
    window.addEventListener('nexus_cover_updated', handleBandUpdate);
    window.addEventListener('nexus_band_updated', handleBandUpdate);
    window.addEventListener('community_band_saved', handleBandUpdate);
    return () => {
      unsubCommunityBands();
      window.removeEventListener('nexus_band_claims_updated', handleBandUpdate);
      window.removeEventListener('nexus_band_claim_approved', handleBandUpdate);
      window.removeEventListener('nexus_avatar_updated', handleBandUpdate);
      window.removeEventListener('nexus_cover_updated', handleBandUpdate);
      window.removeEventListener('nexus_band_updated', handleBandUpdate);
      window.removeEventListener('community_band_saved', handleBandUpdate);
    };
  }, [selectedUserProfile?.id, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name]);

  // Sync follow state globally across all components
  React.useEffect(() => {
    const handleGlobalFollowUpdate = () => {
      if (!selectedUserProfile) return;
      const targetObj = { ...selectedUserProfile, ...fetchedBandData };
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
  }, [selectedUserProfile?.id, selectedUserProfile?.name, fetchedBandData?.id, fetchedBandData?.name]);

  const baseTarget = selectedUserProfile || targetProfile || {};
  const targetId = baseTarget?.id || selectedUserProfile?.id;

  const targetRole = (baseTarget?.role || baseTarget?.portalRole || baseTarget?.account_type || '').toLowerCase();

  const isExplicitPersonal = Boolean(
    baseTarget?.isIndustryProPersonal === true ||
    baseTarget?.isPersonal === true ||
    (baseTarget?.isYou && (portalRole === 'fan_only' || portalRole === 'industry_pro' || userProfile?.account_type === 'fan_only' || userProfile?.account_type === 'fan' || targetRole.includes('fan') || targetRole.includes('industry') || targetRole.includes('pro'))) ||
    baseTarget?.isBandProfile === false ||
    baseTarget?.account_type === 'fan' ||
    baseTarget?.account_type === 'fan_only' ||
    baseTarget?.account_type === 'industry_pro' ||
    baseTarget?.account_type === 'industry pro' ||
    targetRole.includes('fan') ||
    targetRole.includes('industry') ||
    targetRole.includes('pro') ||
    targetRole.includes('listener') ||
    targetRole.includes('supporter') ||
    (baseTarget?.name && (baseTarget.name.toLowerCase().includes('tyler hansard') || baseTarget.name.toLowerCase().includes('tyler slamson'))) ||
    (baseTarget?.custom_slug && (baseTarget.custom_slug.toLowerCase().includes('tyler-hansard') || baseTarget.custom_slug.toLowerCase().includes('tyler-slamson'))) ||
    (baseTarget?.type === 'user' && !baseTarget?.isBandProfile && (portalRole !== 'band' || !baseTarget?.band_name))
  );

  const localSavedBandRaw = typeof window !== 'undefined' ? localStorage.getItem('nexus_my_band_profile') : null;
  const localSavedBand = React.useMemo(() => {
    if (!localSavedBandRaw) return null;
    try {
      return JSON.parse(localSavedBandRaw);
    } catch {
      return null;
    }
  }, [localSavedBandRaw]);

  const targetBandExplicitId = String(
    baseTarget?.band_id ||
    selectedUserProfile?.band_id ||
    (!isExplicitPersonal && (baseTarget?.isBandProfile || baseTarget?.type === 'band' || baseTarget?.account_type === 'band') && baseTarget?.id && String(baseTarget.id) !== String(userProfile?.id || '') ? baseTarget.id : '') ||
    ''
  ).trim().toLowerCase();
  const targetBandExplicitName = String(
    baseTarget?.band_name ||
    baseTarget?.bandName ||
    selectedUserProfile?.band_name ||
    selectedUserProfile?.bandName ||
    (!isExplicitPersonal && (baseTarget?.isBandProfile || baseTarget?.type === 'band' || baseTarget?.account_type === 'band') ? (baseTarget?.name || selectedUserProfile?.name) : '') ||
    ''
  ).trim().toLowerCase();
  const hasExplicitBandTargetIdentity = Boolean(
    (targetBandExplicitId && targetBandExplicitId !== 'band:active' && targetBandExplicitId !== 'my_band_id') ||
    (targetBandExplicitName && targetBandExplicitName !== 'band' && targetBandExplicitName !== 'artist' && targetBandExplicitName !== 'band / artist')
  );

  const doesLocalSavedBandMatchTarget = React.useMemo(() => {
    if (!localSavedBand) return false;
    if (!hasExplicitBandTargetIdentity) return true;
    const savedId = String(localSavedBand?.id || localSavedBand?.band_id || '').trim().toLowerCase();
    const savedName = String(localSavedBand?.band_name || localSavedBand?.name || '').trim().toLowerCase();
    if (targetBandExplicitId && savedId && savedId === targetBandExplicitId) return true;
    if (targetBandExplicitName && savedName && savedName === targetBandExplicitName) return true;
    return false;
  }, [localSavedBand, hasExplicitBandTargetIdentity, targetBandExplicitId, targetBandExplicitName]);

  const matchingLocalSavedBand = doesLocalSavedBandMatchTarget ? localSavedBand : null;

  const doesUserPrimaryBandMatchTarget = React.useMemo(() => {
    if (!hasExplicitBandTargetIdentity) return true;
    const userBandId = String(userProfile?.band_id || '').trim().toLowerCase();
    const userBandName = String(userProfile?.band_name || userProfile?.bandName || '').trim().toLowerCase();
    if (targetBandExplicitId && userBandId && targetBandExplicitId !== userBandId) return false;
    if (targetBandExplicitName && userBandName && targetBandExplicitName !== userBandName) return false;
    // Never let legacy founder band_* fields bleed into a non-Virulent Excision band
    if (isMiguelNameOrProfile(userProfile)) {
      if (targetBandExplicitId && targetBandExplicitId !== 'cbddb810-259b-4230-9968-3d402dfdb872' && (!userBandId || userBandId === 'cbddb810-259b-4230-9968-3d402dfdb872')) {
        return false;
      }
      if (targetBandExplicitName && !targetBandExplicitName.includes('virulent') && (!userBandName || userBandName.includes('virulent'))) {
        return false;
      }
    }
    return true;
  }, [hasExplicitBandTargetIdentity, targetBandExplicitId, targetBandExplicitName, userProfile]);

  const isOwnBand = Boolean(baseTarget?.isYou || selectedUserProfile?.isYou || (targetId && userProfile?.id === targetId) || (fetchedBandData?.id && userProfile?.band_id === fetchedBandData?.id) || (userProfile?.band_name && (userProfile.band_name === fetchedBandData?.band_name || userProfile.band_name === fetchedBandData?.name)));

  const bData = React.useMemo(() => {
    if (!selectedUserProfile || isExplicitPersonal) return null;

    const candidateName = selectedUserProfile?.band_name || selectedUserProfile?.bandName || selectedUserProfile?.name || targetProfile?.band_name || targetProfile?.bandName || targetProfile?.name || baseTarget?.band_name || baseTarget?.name;
    const directMatch = communityArchiveMatch || (candidateName ? (communityBandManager.findMatch(candidateName) || communityBandManager.findByName(candidateName)) : null);
    if (!fetchedBandData && !directMatch && !(isOwnBand && matchingLocalSavedBand)) return null;

    const isGorg = isGorgasmBand(candidateName || fetchedBandData?.id || directMatch?.id, directMatch?.custom_slug || fetchedBandData?.custom_slug);
    const targetBandUUID =
      fetchedBandData?.id ||
      (targetBandExplicitId || '') ||
      (doesUserPrimaryBandMatchTarget ? (userProfile?.band_id || '') : '');
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    const remoteExplicitEmptyLogo = Boolean(
      isOnlineNow &&
      fetchedBandData &&
      Object.prototype.hasOwnProperty.call(fetchedBandData, 'logo_url') &&
      !fetchedBandData.logo_url &&
      !fetchedBandData.avatar_url
    );
    const scopedBandLogo = typeof window !== 'undefined' && targetBandUUID && !remoteExplicitEmptyLogo
      ? (localStorage.getItem('nexus_core_band_logo_' + targetBandUUID) || localStorage.getItem('nexus_core_band_avatar_' + targetBandUUID))
      : null;
    const customUserLogo = isOwnBand
      ? (!remoteExplicitEmptyLogo ? ((doesUserPrimaryBandMatchTarget ? userProfile?.band_logo : null) || scopedBandLogo) : null)
      : scopedBandLogo;
    const rawLogo = pickBestBandImage(
      fetchedBandData?.logo_url,
      fetchedBandData?.avatar_url,
      isOwnBand ? matchingLocalSavedBand?.logo_url : null,
      directMatch?.logo_url,
      directMatch?.avatar_url,
      customUserLogo,
      isGorg ? GORGASM_OFFICIAL_LOGO : null
    ) || fetchedBandData?.logo_url || fetchedBandData?.avatar_url || (isOwnBand ? matchingLocalSavedBand?.logo_url : null) || directMatch?.logo_url || directMatch?.avatar_url || customUserLogo;
    const rawAvatar = rawLogo;

    const remoteExplicitEmptyCover = Boolean(
      isOnlineNow &&
      fetchedBandData &&
      Object.prototype.hasOwnProperty.call(fetchedBandData, 'cover_url') &&
      !fetchedBandData.cover_url &&
      !fetchedBandData.banner_url
    );
    const scopedBandBannerFromStorage = typeof window !== 'undefined' && targetBandUUID && !remoteExplicitEmptyCover
      ? localStorage.getItem('nexus_core_band_cover_' + targetBandUUID)
      : null;
    const customUserCover = isOwnBand
      ? (!remoteExplicitEmptyCover ? ((doesUserPrimaryBandMatchTarget ? userProfile?.band_cover : null) || scopedBandBannerFromStorage) : null)
      : scopedBandBannerFromStorage;
    let rawCover = pickBestBandImage(
      fetchedBandData?.cover_url,
      fetchedBandData?.banner_url,
      directMatch?.cover_url,
      directMatch?.banner_url,
      isOwnBand ? (matchingLocalSavedBand?.cover_url || matchingLocalSavedBand?.banner_url) : null,
      customUserCover
    ) || fetchedBandData?.cover_url || fetchedBandData?.banner_url || directMatch?.cover_url || directMatch?.banner_url || (isOwnBand ? (matchingLocalSavedBand?.cover_url || matchingLocalSavedBand?.banner_url) : null) || customUserCover;

    const parsedOwnLineup = isOwnBand ? parseBandLineup(matchingLocalSavedBand?.lineup) : [];
    const parsedFetchedLineup = parseBandLineup(fetchedBandData?.lineup);
    const parsedDirectLineup = parseBandLineup(directMatch?.lineup);
    let resolvedLineupList = parsedFetchedLineup.length > 0
      ? parsedFetchedLineup
      : (parsedDirectLineup.length > 0 ? parsedDirectLineup : parsedOwnLineup);
    if (isGorg && isStaleGorgasmLineup(resolvedLineupList)) {
      resolvedLineupList = GORGASM_OFFICIAL_LINEUP;
    }

    const resolvedSpotify =
      fetchedBandData?.spotify ||
      fetchedBandData?.spotify_url ||
      directMatch?.spotify_url ||
      (directMatch as any)?.spotify ||
      (isOwnBand ? (matchingLocalSavedBand?.spotify || matchingLocalSavedBand?.spotify_url) : '') ||
      baseTarget?.spotify ||
      baseTarget?.spotify_url ||
      '';
    const resolvedBandcamp =
      fetchedBandData?.bandcamp ||
      fetchedBandData?.bandcamp_url ||
      directMatch?.bandcamp_url ||
      (directMatch as any)?.bandcamp ||
      (isOwnBand ? (matchingLocalSavedBand?.bandcamp || matchingLocalSavedBand?.bandcamp_url) : '') ||
      baseTarget?.bandcamp ||
      baseTarget?.bandcamp_url ||
      '';
    const resolvedMetalArchives =
      fetchedBandData?.metal_archives_url ||
      directMatch?.metal_archives_url ||
      (isOwnBand ? matchingLocalSavedBand?.metal_archives_url : '') ||
      baseTarget?.metal_archives_url ||
      '';

    return {
      ...(isOwnBand ? (matchingLocalSavedBand || {}) : {}),
      ...(directMatch || {}),
      ...(fetchedBandData || {}),
      logo_url: rawLogo,
      avatar_url: rawAvatar,
      cover_url: rawCover,
      banner_url: rawCover,
      bio:
        fetchedBandData && Object.prototype.hasOwnProperty.call(fetchedBandData, 'bio') && fetchedBandData.bio !== undefined && fetchedBandData.bio !== null
          ? String(fetchedBandData.bio)
          : (isOwnBand && matchingLocalSavedBand && Object.prototype.hasOwnProperty.call(matchingLocalSavedBand, 'bio') && matchingLocalSavedBand.bio !== undefined && matchingLocalSavedBand.bio !== null
              ? String(matchingLocalSavedBand.bio)
              : (directMatch?.bio || '')),
      spotify: resolvedSpotify,
      spotify_url: resolvedSpotify,
      bandcamp: resolvedBandcamp,
      bandcamp_url: resolvedBandcamp,
      metal_archives_url: resolvedMetalArchives,
      tech_rider_url: fetchedBandData?.tech_rider_url || directMatch?.tech_rider_url || (isOwnBand ? matchingLocalSavedBand?.tech_rider_url : '') || '',
      tech_rider_json: fetchedBandData?.tech_rider_json || directMatch?.tech_rider_json || (isOwnBand ? matchingLocalSavedBand?.tech_rider_json : null) || null,
      tour_vehicle: fetchedBandData?.tour_vehicle || directMatch?.tour_vehicle || (isOwnBand ? matchingLocalSavedBand?.tour_vehicle : '') || '',
      lineup: resolvedLineupList,
      discography: fetchedBandData?.discography?.length
        ? fetchedBandData.discography
        : (directMatch?.discography?.length ? directMatch.discography : (isOwnBand && matchingLocalSavedBand?.discography?.length ? matchingLocalSavedBand.discography : [])),
    };
  }, [isExplicitPersonal, fetchedBandData, communityArchiveMatch, matchingLocalSavedBand, doesUserPrimaryBandMatchTarget, targetBandExplicitId, selectedUserProfile?.id, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, userProfile?.id, userProfile?.band_id, userProfile?.band_logo, userProfile?.band_cover, baseTarget?.id, targetId]);

  const isArtistOrBand = !isExplicitPersonal && Boolean(
    baseTarget?.isBandProfile ||
    baseTarget?.type === 'band' ||
    targetRole === 'artist' ||
    targetRole === 'band' ||
    (targetRole.includes('band') && !targetRole.includes('fan')) ||
    baseTarget?.band_name ||
    baseTarget?.bandName ||
    (bData && (bData.band_name || bData.name))
  );

  const isCurrentUserBand = isArtistOrBand && Boolean(
    baseTarget?.isYou ||
    (userProfile?.id && baseTarget?.id === userProfile?.id) ||
    (userProfile?.bandName && baseTarget?.name === userProfile?.bandName) ||
    (userProfile?.band_name && baseTarget?.band_name === userProfile?.band_name)
  );

  const isBandTarget = !isExplicitPersonal && Boolean(
    baseTarget?.isBandProfile === true ||
    baseTarget?.type === 'band' ||
    baseTarget?.account_type === 'band' ||
    (baseTarget?.role === 'band' && !baseTarget?.isPersonal) ||
    (baseTarget?.role === 'Band' && !baseTarget?.isPersonal) ||
    (baseTarget?.band_name && !baseTarget?.isPersonal) ||
    (baseTarget?.bandName && !baseTarget?.isPersonal) ||
    (bData && (bData.band_name || bData.name) && !baseTarget?.isPersonal)
  );

  const rawPersonalHandle = baseTarget?.console_handle || baseTarget?.handle || (baseTarget?.isYou ? (userProfile?.console_handle || userProfile?.handle) : null) || fetchedProfileData?.console_handle || fetchedProfileData?.handle;
  const resolvedPersonalHandle = (() => {
    if (rawPersonalHandle && rawPersonalHandle !== '@user' && rawPersonalHandle !== 'user') {
      return rawPersonalHandle.startsWith('@') ? rawPersonalHandle : `@${rawPersonalHandle}`;
    }
    const cleanName = (baseTarget?.name || fetchedProfileData?.full_name || fetchedProfileData?.name || 'user').trim().replace(/\s+/g, '');
    return `@${cleanName}`;
  })();

  const rawResolvedBandName = isBandTarget ? (
    bData?.band_name || bData?.name || communityArchiveMatch?.name || baseTarget?.band_name || baseTarget?.bandName || baseTarget?.name || (doesUserPrimaryBandMatchTarget ? (fetchedProfileData as any)?.band_name : null) || 'Band'
  ) : null;

  const resolvedBandHandle = (() => {
    if (!isBandTarget) return null;
    const bandSlug = bData?.custom_slug || baseTarget?.custom_slug || (bData as any)?.slug || (baseTarget as any)?.slug;
    if (bandSlug && typeof bandSlug === 'string' && bandSlug.trim() && bandSlug.trim() !== 'user' && bandSlug.trim() !== '@user') {
      const cleanSlug = bandSlug.trim().replace(/^@+/, '');
      return `@${cleanSlug}`;
    }
    const nameToUse = rawResolvedBandName || bData?.band_name || bData?.name || baseTarget?.band_name || baseTarget?.name;
    if (nameToUse && typeof nameToUse === 'string' && nameToUse.trim() && nameToUse.trim() !== 'User') {
      const cleanName = nameToUse.trim().replace(/^@+/, '').replace(/\s+/g, '');
      return `@${cleanName}`;
    }
    return '@band';
  })();

  const rawResolvedBandLogo = isBandTarget ? (
    pickBestBandImage(
      fetchedBandData?.logo_url,
      fetchedBandData?.avatar_url,
      bData?.logo_url,
      bData?.avatar_url,
      (bData as any)?.avatar,
      (bData as any)?.image,
      communityArchiveMatch?.avatar_url,
      communityArchiveMatch?.logo_url,
      (communityArchiveMatch as any)?.avatar,
      (communityArchiveMatch as any)?.image,
      baseTarget?.logo_url,
      baseTarget?.avatar_url,
      baseTarget?.avatar,
      baseTarget?.band_logo,
      doesUserPrimaryBandMatchTarget ? (fetchedProfileData as any)?.band_logo : null,
      doesUserPrimaryBandMatchTarget ? (fetchedProfileData as any)?.logo_url : null,
      isGorgasmBand(rawResolvedBandName || bData?.id || baseTarget?.id, bData?.custom_slug || baseTarget?.custom_slug) ? GORGASM_OFFICIAL_LOGO : null
    ) ||
    fetchedBandData?.logo_url || fetchedBandData?.avatar_url ||
    bData?.logo_url || bData?.avatar_url || (bData as any)?.avatar || (bData as any)?.image ||
    communityArchiveMatch?.avatar_url || communityArchiveMatch?.logo_url || (communityArchiveMatch as any)?.avatar || (communityArchiveMatch as any)?.image ||
    baseTarget?.logo_url || baseTarget?.avatar_url || baseTarget?.avatar || baseTarget?.band_logo ||
    (doesUserPrimaryBandMatchTarget ? ((fetchedProfileData as any)?.band_logo || (fetchedProfileData as any)?.logo_url) : null)
  ) : null;

  const resolvedBandBio = (() => {
    const userBio = userProfile?.bio || userProfile?.profileBlurb;

    // 1. Prefer explicit bio on fetchedBandData / bData (including intentional empty string '')
    if (
      bData &&
      Object.prototype.hasOwnProperty.call(bData, 'bio') &&
      bData.bio !== undefined &&
      bData.bio !== null
    ) {
      const bBio = String(bData.bio);
      if (bBio === '') return '';
      if (!bBio.startsWith('Community-curated archive') && bBio !== userBio) return bBio;
    }
    // 2. Check if matchingLocalSavedBand has a real bio
    if (
      matchingLocalSavedBand &&
      Object.prototype.hasOwnProperty.call(matchingLocalSavedBand, 'bio') &&
      matchingLocalSavedBand.bio !== undefined &&
      matchingLocalSavedBand.bio !== null
    ) {
      const localBio = String(matchingLocalSavedBand.bio);
      if (localBio === '') return '';
      if (!localBio.startsWith('Community-curated archive') && localBio !== userBio) return localBio;
    }
    // 3. Check if communityArchiveMatch has a real custom bio
    if ((communityArchiveMatch as any)?.bio && !(communityArchiveMatch as any).bio.startsWith('Community-curated archive') && (communityArchiveMatch as any).bio !== userBio) return (communityArchiveMatch as any).bio;
    // 4. Check baseTarget.band_bio
    if (baseTarget?.band_bio && baseTarget.band_bio !== userBio) return baseTarget.band_bio;
    // 5. Check baseTarget.bio IF baseTarget is explicitly a band profile and not personal
    if (baseTarget?.isBandProfile && baseTarget?.bio && baseTarget.bio !== userBio) return baseTarget.bio;

    return 'Not written yet.';
  })();

  const isSelfTarget = Boolean(
    baseTarget.isYou ||
    selectedUserProfile?.isYou ||
    (userProfile?.id && (selectedUserProfile?.id === userProfile.id || baseTarget.id === userProfile.id)) ||
    (userProfile?.email && (selectedUserProfile?.email === userProfile.email || baseTarget.email === userProfile.email)) ||
    (baseTarget.name && String(baseTarget.name).toLowerCase().includes('goregrinder')) ||
    (baseTarget.name && String(baseTarget.name).toLowerCase().includes('miguel'))
  );

  const localStoredAvatar = typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null;
  const localStoredBanner = typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_banner') || localStorage.getItem('nexus_banner')) : null;

  const promoterLogo = (userProfile as any)?.promoter_logo || userProfile?.promoter_metadata?.logo_url || userProfile?.promoter_metadata?.avatar_url;
  const promoterCover = (userProfile as any)?.promoter_cover_image || userProfile?.promoter_metadata?.cover_url || userProfile?.promoter_metadata?.banner_url;

  const rawUserAvatarCandidates = [
    localStoredAvatar,
    userProfile?.profile_avatar,
    userProfile?.user_avatar,
    userProfile?.avatar_url,
    userProfile?.avatar,
    fetchedProfileData?.avatar_url,
    fetchedProfileData?.avatar,
    baseTarget?.avatar_url,
    baseTarget?.avatar
  ];
  let liveUserAvatarCandidate: string | null = null;
  if (isSelfTarget) {
    for (const cand of rawUserAvatarCandidates) {
      if (
        cand &&
        typeof cand === 'string' &&
        cand.trim() &&
        !isPromoterAvatarUrl(cand, userProfile) &&
        !isCreativeAvatarUrl(cand, userProfile) &&
        !isLabelAvatarUrl(cand, userProfile) &&
        !cand.includes('undefined') &&
        !cand.includes('null')
      ) {
        liveUserAvatarCandidate = cand.trim();
        break;
      }
    }
    if (!liveUserAvatarCandidate) {
      liveUserAvatarCandidate = DEFAULT_PERSONAL_AVATAR;
    }
  } else {
    liveUserAvatarCandidate = fetchedProfileData?.avatar_url || fetchedProfileData?.avatar || baseTarget.avatar_url || baseTarget.avatar || DEFAULT_PERSONAL_AVATAR;
  }
  const liveUserAvatar = liveUserAvatarCandidate;

  const rawUserBannerCandidates = [
    userProfile?.profile_cover,
    userProfile?.user_banner,
    userProfile?.banner_url,
    userProfile?.banner,
    userProfile?.cover_url,
    fetchedProfileData?.banner_url,
    fetchedProfileData?.cover_url,
    baseTarget?.banner_url,
    baseTarget?.cover_url,
    baseTarget?.banner,
    localStoredBanner,
  ];
  let liveUserBannerCandidate: string | null = null;
  if (isSelfTarget) {
    for (const cand of rawUserBannerCandidates) {
      if (
        cand &&
        typeof cand === 'string' &&
        cand.trim() &&
        !isFallbackPersonalCover(cand) &&
        !isPromoterCoverUrl(cand, userProfile) &&
        !isCreativeCoverUrl(cand, userProfile) &&
        !isLabelCoverUrl(cand, userProfile) &&
        !cand.includes('undefined') &&
        !cand.includes('null')
      ) {
        liveUserBannerCandidate = cand.trim();
        break;
      }
    }
  } else {
    const nonSelfBannerCandidates = [
      fetchedProfileData?.banner_url,
      fetchedProfileData?.cover_url,
      baseTarget?.banner_url,
      baseTarget?.cover_url,
      baseTarget?.banner,
    ];
    liveUserBannerCandidate =
      nonSelfBannerCandidates.find(
        (cand) =>
          typeof cand === 'string' &&
          cand.trim() &&
          !isFallbackPersonalCover(cand) &&
          !cand.includes('undefined') &&
          !cand.includes('null')
      )?.trim() || null;
  }
  const liveUserBanner = liveUserBannerCandidate;

  const localStoredLocation =
    typeof window !== 'undefined' ? localStorage.getItem('nexus_user_location') : null;
  const localStoredBio =
    typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
  const localStoredGenres = (() => {
    if (typeof window === 'undefined') return [] as string[];
    try {
      const raw = localStorage.getItem('nexus_user_genres');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [] as string[];
    }
  })();

  const isGenericLocValue = (val: any) => {
    const s = String(val || '').trim().toLowerCase();
    return !s || s === 'global' || s === 'usa / global' || s === 'united states' || s === 'usa' || s === 'us';
  };

  const resolvedPersonalCity =
    fetchedProfileData?.city || baseTarget?.city || (isSelfTarget ? userProfile?.city : undefined);
  const resolvedPersonalState =
    fetchedProfileData?.state_province ||
    fetchedProfileData?.state ||
    baseTarget?.state_province ||
    baseTarget?.state ||
    (isSelfTarget ? (userProfile?.state_province || userProfile?.state) : undefined);
  const resolvedPersonalCountry =
    fetchedProfileData?.country || baseTarget?.country || (isSelfTarget ? userProfile?.country : undefined);
  const resolvedPersonalHomebase =
    fetchedProfileData?.homebase || baseTarget?.homebase || (isSelfTarget ? userProfile?.homebase : undefined);

  const resolvedPersonalLocation = (() => {
    const candidates = [
      fetchedProfileData ? formatLocationDisplay(fetchedProfileData) : '',
      baseTarget?.city || baseTarget?.state_province ? formatLocationDisplay(baseTarget) : '',
      isSelfTarget && (userProfile?.city || userProfile?.state_province || userProfile?.city_state)
        ? formatLocationDisplay(userProfile)
        : '',
      isSelfTarget && localStoredLocation && !isGenericLocValue(localStoredLocation)
        ? formatLocationDisplay(localStoredLocation)
        : '',
      !isGenericLocValue(baseTarget?.location) ? formatLocationDisplay(baseTarget) : '',
      isSelfTarget && !isGenericLocValue(userProfile?.location) ? formatLocationDisplay(userProfile) : '',
    ];
    const specific = candidates.find((c) => c && !isGenericLocValue(c));
    if (specific) return specific;
    const fallbackLoc = formatLocationDisplay(fetchedProfileData || baseTarget || (isSelfTarget ? userProfile : null));
    return fallbackLoc || baseTarget?.location || '';
  })();

  const resolvedPersonalBio = (() => {
    const promoterBio = (userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio;
    const candidates = [
      fetchedProfileData?.bio,
      baseTarget?.bio,
      ...(isSelfTarget ? [userProfile?.bio, userProfile?.blurb, localStoredBio, profileBlurb] : []),
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim()) {
        const trimmed = c.trim();
        if (promoterBio && trimmed === String(promoterBio).trim()) continue;
        return trimmed;
      }
    }
    return '';
  })();

  const selfMergedGenres = isSelfTarget
    ? Array.from(
        new Set([
          ...(Array.isArray(fetchedProfileData?.genres) ? fetchedProfileData.genres : []),
          ...(Array.isArray(fetchedProfileData?.genre_tags) ? fetchedProfileData.genre_tags : []),
          ...(Array.isArray(fetchedProfileData?.fan_genres) ? fetchedProfileData.fan_genres : []),
          ...(Array.isArray(baseTarget?.genres) ? baseTarget.genres : []),
          ...(Array.isArray(baseTarget?.genre_tags) ? baseTarget.genre_tags : []),
          ...(Array.isArray(baseTarget?.fan_genres) ? baseTarget.fan_genres : []),
          ...(Array.isArray(userProfile?.genres) ? userProfile.genres : []),
          ...(Array.isArray(userProfile?.genre_tags) ? userProfile.genre_tags : []),
          ...(Array.isArray(userProfile?.fan_genres) ? userProfile.fan_genres : []),
          ...(Array.isArray(profileMicroGenres) ? profileMicroGenres : []),
          ...(Array.isArray(profilePrimaryGenres) ? profilePrimaryGenres : []),
          ...(Array.isArray(profileGenres) ? profileGenres : []),
          ...localStoredGenres,
        ].filter(Boolean))
      )
    : [];

  // Never fall back to personal/Industry Pro cover art on band cards (including initial mount before fetch resolves).
  const personalCoverSet = new Set(
    [
      liveUserBanner,
      userProfile?.profile_cover,
      userProfile?.user_banner,
      userProfile?.banner_url,
      userProfile?.banner,
      userProfile?.cover_url,
      fetchedProfileData?.banner_url,
      fetchedProfileData?.cover_url,
      localStoredBanner,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );
  const explicitBandCover = isBandTarget
    ? [
        bData?.cover_url,
        bData?.banner_url,
        fetchedBandData?.cover_url,
        fetchedBandData?.banner_url,
        communityArchiveMatch?.cover_url,
        communityArchiveMatch?.banner_url,
        doesUserPrimaryBandMatchTarget ? userProfile?.band_cover : null,
        baseTarget?.band_cover,
      ].find(
        (cand) =>
          typeof cand === 'string' &&
          cand.trim().length > 0 &&
          !cand.includes('undefined') &&
          !cand.includes('null') &&
          !isFallbackPersonalCover(cand)
      )
    : null;
  const fallbackBaseTargetCover = isBandTarget
    ? [
        baseTarget?.cover_url,
        baseTarget?.banner_url,
        baseTarget?.banner,
      ].find((cand) => {
        if (typeof cand !== 'string') return false;
        const trimmed = cand.trim();
        if (!trimmed || trimmed.includes('undefined') || trimmed.includes('null')) return false;
        if (isFallbackPersonalCover(trimmed)) return false;
        if (isSelfTarget && personalCoverSet.has(trimmed)) return false;
        return true;
      })
    : null;
  const resolvedBandBanner = isBandTarget
    ? ((explicitBandCover && String(explicitBandCover).trim()) || (fallbackBaseTargetCover && String(fallbackBaseTargetCover).trim()) || null)
    : null;

  const effTarget = {
    ...baseTarget,
    ...(isSelfTarget && !isBandTarget
      ? {
          email: baseTarget.email || userProfile?.email,
          created_at: baseTarget.created_at || userProfile?.created_at,
          full_name: baseTarget.full_name || baseTarget.name || userProfile?.full_name || userProfile?.name,
          name: baseTarget.name || baseTarget.full_name || userProfile?.full_name || userProfile?.name,
          console_handle: resolvedPersonalHandle,
          handle: resolvedPersonalHandle,
          registered_workspaces: baseTarget.registered_workspaces || userProfile?.registered_workspaces,
          allowed_workspaces: baseTarget.allowed_workspaces || userProfile?.allowed_workspaces,
          city: resolvedPersonalCity,
          state_province: resolvedPersonalState,
          country: resolvedPersonalCountry,
          homebase: resolvedPersonalHomebase,
          location: resolvedPersonalLocation || baseTarget.location,
          genre_tags: selfMergedGenres.length > 0 ? selfMergedGenres : baseTarget.genre_tags,
          genres: selfMergedGenres.length > 0 ? selfMergedGenres : baseTarget.genres,
          fan_genres: selfMergedGenres.length > 0 ? selfMergedGenres : baseTarget.fan_genres,
          update_ticker: baseTarget.update_ticker || userProfile?.update_ticker || userProfile?.rosterTicker,
          birthday_month: baseTarget.birthday_month ?? userProfile?.birthday_month,
          birthday_day: baseTarget.birthday_day ?? userProfile?.birthday_day,
          show_birthday_shoutout:
            typeof baseTarget.show_birthday_shoutout === 'boolean'
              ? baseTarget.show_birthday_shoutout
              : userProfile?.show_birthday_shoutout,
          bio: resolvedPersonalBio,
          avatar: liveUserAvatar,
          avatar_url: liveUserAvatar,
          banner: liveUserBanner,
          banner_url: liveUserBanner,
          cover_url: liveUserBanner,
          top_song_url: baseTarget?.top_song_url || userProfile?.top_song_url,
          top_song_title: baseTarget?.top_song_title || userProfile?.top_song_title || profileTopSongTitle || baseTarget?.favoriteSong || userProfile?.favoriteSong,
          top_song_artist: baseTarget?.top_song_artist || userProfile?.top_song_artist || profileTopSongArtist,
          favoriteSong: baseTarget?.favoriteSong || userProfile?.favoriteSong || baseTarget?.top_song_title || userProfile?.top_song_title,
          featured_youtube_url: baseTarget?.featured_youtube_url || userProfile?.featured_youtube_url || baseTarget?.top_song_url || userProfile?.top_song_url,
        }
      : {}),
    ...(fetchedProfileData ? {
      email: fetchedProfileData.email || baseTarget.email || (isSelfTarget ? userProfile?.email : undefined),
      created_at: fetchedProfileData.created_at || baseTarget.created_at || (isSelfTarget ? userProfile?.created_at : undefined),
      full_name: isBandTarget && rawResolvedBandName ? rawResolvedBandName : (fetchedProfileData.full_name || fetchedProfileData.name || baseTarget.full_name || baseTarget.name || (isSelfTarget ? (userProfile?.full_name || userProfile?.name) : undefined)),
      name: isBandTarget && rawResolvedBandName ? rawResolvedBandName : (fetchedProfileData.full_name || fetchedProfileData.name || baseTarget.name || (isSelfTarget ? (userProfile?.full_name || userProfile?.name) : undefined)),
      band_name: isBandTarget ? (rawResolvedBandName || baseTarget?.band_name) : baseTarget?.band_name,
      console_handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle,
      handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle,
      registered_workspaces: fetchedProfileData.registered_workspaces || baseTarget.registered_workspaces || (isSelfTarget ? userProfile?.registered_workspaces : undefined),
      allowed_workspaces: fetchedProfileData.allowed_workspaces || baseTarget.allowed_workspaces || (isSelfTarget ? userProfile?.allowed_workspaces : undefined),
      city: isBandTarget ? (fetchedProfileData.city || baseTarget.city) : resolvedPersonalCity,
      state_province: isBandTarget ? (fetchedProfileData.state_province || baseTarget.state_province) : resolvedPersonalState,
      country: isBandTarget ? (fetchedProfileData.country || baseTarget.country) : resolvedPersonalCountry,
      homebase: isBandTarget ? (fetchedProfileData.homebase || baseTarget.homebase) : resolvedPersonalHomebase,
      location: isBandTarget
        ? ((formatLocationDisplay(fetchedProfileData) !== 'Global' ? formatLocationDisplay(fetchedProfileData) : '') || baseTarget.location)
        : (resolvedPersonalLocation || baseTarget.location),
      genre_tags: !isBandTarget && isSelfTarget && selfMergedGenres.length > 0 ? selfMergedGenres : (fetchedProfileData.genre_tags || baseTarget.genre_tags),
      genres: !isBandTarget && isSelfTarget && selfMergedGenres.length > 0 ? selfMergedGenres : (fetchedProfileData.genres || fetchedProfileData.genre_tags || baseTarget.genres),
      fan_genres: !isBandTarget && isSelfTarget && selfMergedGenres.length > 0 ? selfMergedGenres : (fetchedProfileData.fan_genres || baseTarget.fan_genres),
      update_ticker: fetchedProfileData.update_ticker || fetchedProfileData.rosterTicker || baseTarget.update_ticker || (isSelfTarget ? (userProfile?.update_ticker || userProfile?.rosterTicker) : undefined),
      birthday_month: fetchedProfileData.birthday_month ?? baseTarget.birthday_month ?? (isSelfTarget ? userProfile?.birthday_month : undefined),
      birthday_day: fetchedProfileData.birthday_day ?? baseTarget.birthday_day ?? (isSelfTarget ? userProfile?.birthday_day : undefined),
      show_birthday_shoutout:
        typeof fetchedProfileData.show_birthday_shoutout === 'boolean'
          ? fetchedProfileData.show_birthday_shoutout
          : (typeof baseTarget.show_birthday_shoutout === 'boolean' ? baseTarget.show_birthday_shoutout : (isSelfTarget ? userProfile?.show_birthday_shoutout : undefined)),
      bio: isBandTarget ? (resolvedBandBio || '') : (resolvedPersonalBio || fetchedProfileData?.bio || baseTarget?.bio || ''),
      avatar: isBandTarget && rawResolvedBandLogo ? rawResolvedBandLogo : liveUserAvatar,
      avatar_url: isBandTarget && rawResolvedBandLogo ? rawResolvedBandLogo : liveUserAvatar,
      logo_url: isBandTarget ? (rawResolvedBandLogo || baseTarget?.logo_url) : (isExplicitPersonal ? null : baseTarget?.logo_url),
      top_song_url: isBandTarget
        ? baseTarget?.top_song_url
        : (fetchedProfileData.top_song_url !== undefined && fetchedProfileData.top_song_url !== null && fetchedProfileData.top_song_url !== '' ? fetchedProfileData.top_song_url : (baseTarget?.top_song_url || (isSelfTarget ? userProfile?.top_song_url : undefined))),
      top_song_title: isBandTarget
        ? baseTarget?.top_song_title
        : (fetchedProfileData.top_song_title || fetchedProfileData.favoriteSong || baseTarget?.top_song_title || baseTarget?.favoriteSong || (isSelfTarget ? (userProfile?.top_song_title || profileTopSongTitle) : undefined)),
      favoriteSong: isBandTarget
        ? baseTarget?.favoriteSong
        : (fetchedProfileData.favoriteSong || fetchedProfileData.top_song_title || baseTarget?.favoriteSong || baseTarget?.top_song_title || (isSelfTarget ? (userProfile?.favoriteSong || userProfile?.top_song_title) : undefined)),
      top_song_artist: isBandTarget
        ? baseTarget?.top_song_artist
        : (fetchedProfileData.top_song_artist || baseTarget?.top_song_artist || (isSelfTarget ? (userProfile?.top_song_artist || profileTopSongArtist) : undefined)),
      featured_youtube_url: isBandTarget
        ? baseTarget?.featured_youtube_url
        : (fetchedProfileData.featured_youtube_url || fetchedProfileData.top_song_url || baseTarget?.featured_youtube_url || (isSelfTarget ? (userProfile?.featured_youtube_url || userProfile?.top_song_url) : undefined)),
    } : {}),
    ...(bData ? {
      name: isBandTarget ? (bData.band_name || bData.name || baseTarget.name) : (fetchedProfileData?.full_name || fetchedProfileData?.name || baseTarget.name || (isSelfTarget ? (userProfile?.full_name || userProfile?.name) : undefined)),
      band_name: bData.band_name || bData.name || baseTarget.band_name,
      avatar: isBandTarget
        ? (rawResolvedBandLogo || bData?.logo_url || bData?.avatar_url || communityArchiveMatch?.logo_url || communityArchiveMatch?.avatar_url || fetchedBandData?.logo_url || fetchedBandData?.avatar_url || baseTarget?.logo_url || baseTarget?.avatar_url || baseTarget?.avatar || liveUserAvatar)
        : liveUserAvatar,
      avatar_url: isBandTarget
        ? (rawResolvedBandLogo || bData?.logo_url || bData?.avatar_url || communityArchiveMatch?.logo_url || communityArchiveMatch?.avatar_url || fetchedBandData?.logo_url || fetchedBandData?.avatar_url || baseTarget?.logo_url || baseTarget?.avatar_url || baseTarget?.avatar || liveUserAvatar)
        : liveUserAvatar,
      banner: isBandTarget ? resolvedBandBanner : liveUserBanner,
      banner_url: isBandTarget ? resolvedBandBanner : liveUserBanner,
      cover_url: isBandTarget ? resolvedBandBanner : liveUserBanner,
      logo_url: isBandTarget ? (bData.logo_url || baseTarget.logo_url) : (isExplicitPersonal ? null : baseTarget.logo_url),
      city: isBandTarget ? (bData.city || baseTarget.city) : resolvedPersonalCity,
      state_province: isBandTarget ? (bData.state_province || baseTarget.state_province) : resolvedPersonalState,
      country: isBandTarget ? (bData.country || baseTarget.country) : resolvedPersonalCountry,
      homebase: isBandTarget ? (bData.homebase || formatLocationDisplay(bData) || baseTarget.homebase) : (resolvedPersonalHomebase || resolvedPersonalLocation || 'Global Scene'),
      bio: isBandTarget
        ? (bData && Object.prototype.hasOwnProperty.call(bData, 'bio') && bData.bio !== undefined && bData.bio !== null ? String(bData.bio) : (resolvedBandBio || ''))
        : (resolvedPersonalBio || fetchedProfileData?.bio || baseTarget.bio || ''),
      custom_slug: isBandTarget ? (bData.custom_slug || baseTarget.custom_slug) : (fetchedProfileData?.custom_slug || baseTarget.custom_slug),
      console_handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle,
      handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle,
      genre: bData.genre || baseTarget.genre,
      genre_tags: isBandTarget ? (bData.genre_tags || (bData.genre ? [bData.genre] : baseTarget.genre_tags)) : (selfMergedGenres.length > 0 ? selfMergedGenres : (fetchedProfileData?.genre_tags || baseTarget.genre_tags)),
      micro_genres: bData.micro_genres || baseTarget.micro_genres || baseTarget.profileMicroGenres || [],
      record_label: bData.record_label || bData.label_name || baseTarget.record_label || baseTarget.label_name || baseTarget.labelName || baseTarget.label,
      founded_year: bData.founded_year || bData.year_formed || baseTarget.founded_year || baseTarget.year_formed,
      lineup: bData.lineup || baseTarget.lineup,
      streaming_url: bData.streaming_url || baseTarget.streaming_url,
      featured_youtube_url: isBandTarget
        ? (bData.featured_youtube_url || bData.youtube_url || baseTarget.featured_youtube_url || baseTarget.youtube_url || '')
        : (bData.featured_youtube_url || fetchedProfileData?.featured_youtube_url || baseTarget.featured_youtube_url || (isSelfTarget ? userProfile?.featured_youtube_url : undefined)),
      top_song_url: isBandTarget
        ? (bData.top_song_url || baseTarget?.top_song_url || '')
        : (bData.top_song_url || fetchedProfileData?.top_song_url || baseTarget?.top_song_url || (isSelfTarget ? userProfile?.top_song_url : undefined)),
      top_song_title: isBandTarget
        ? (bData.top_song_title || bData.featured_video_track_name || baseTarget?.top_song_title || '')
        : (bData.top_song_title || fetchedProfileData?.top_song_title || baseTarget?.top_song_title || (isSelfTarget ? (userProfile?.top_song_title || profileTopSongTitle) : undefined)),
      favoriteSong: isBandTarget
        ? (bData.favoriteSong || baseTarget?.favoriteSong || '')
        : (bData.favoriteSong || fetchedProfileData?.favoriteSong || baseTarget?.favoriteSong || (isSelfTarget ? userProfile?.favoriteSong : undefined)),
      metal_archives_url: bData.metal_archives_url || baseTarget.metal_archives_url,
      spotify: bData.spotify || bData.spotify_url || baseTarget.spotify || baseTarget.spotify_url,
      spotify_url: bData.spotify_url || bData.spotify || baseTarget.spotify_url || baseTarget.spotify,
      bandcamp: bData.bandcamp || bData.bandcamp_url || baseTarget.bandcamp || baseTarget.bandcamp_url,
      bandcamp_url: bData.bandcamp_url || bData.bandcamp || baseTarget.bandcamp_url || baseTarget.bandcamp,
      booking_email: bData.booking_email || baseTarget.booking_email,
      booking_phone: bData.booking_phone || baseTarget.booking_phone,
      tech_rider_url: bData.tech_rider_url || baseTarget.tech_rider_url,
      tech_rider_json: bData.tech_rider_json || baseTarget.tech_rider_json || null,
      tour_vehicle: bData.tour_vehicle || baseTarget.tour_vehicle,
    } : {
      name: isBandTarget && rawResolvedBandName ? rawResolvedBandName : (baseTarget?.name || baseTarget?.legalName || baseTarget?.full_name || (isSelfTarget ? (userProfile?.full_name || userProfile?.name) : null) || 'User'),
      avatar: (isBandTarget && !isSelfTarget && rawResolvedBandLogo) ? rawResolvedBandLogo : liveUserAvatar,
      avatar_url: (isBandTarget && !isSelfTarget && rawResolvedBandLogo) ? rawResolvedBandLogo : liveUserAvatar,
      banner: isBandTarget ? resolvedBandBanner : liveUserBanner,
      banner_url: isBandTarget ? resolvedBandBanner : liveUserBanner,
      cover_url: isBandTarget ? resolvedBandBanner : liveUserBanner,
      console_handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle,
      handle: isBandTarget && resolvedBandHandle 
        ? resolvedBandHandle 
        : resolvedPersonalHandle
    })
  };

  const prof = effTarget;
  const userPresence = useUserPresence(effTarget?.id || effTarget?.email || effTarget?.handle || effTarget?.name || selectedUserProfile?.id || selectedUserProfile?.email || selectedUserProfile?.name);
  const isOnline = selectedUserProfile?.isYou || userPresence?.isOnline || userPresence?.formatted?.statusType === 'online';
  const isRecentlyActive = userPresence?.formatted?.isRecentlyActive || userPresence?.formatted?.statusType === 'recent';
  const workspaces = prof?.registered_workspaces || prof?.workspaces || (prof?.isYou || prof?.id === userProfile?.id ? (userProfile?.registered_workspaces || userProfile?.workspaces) : []) || [];
  const isPro = prof?.is_pro === true;
  const r = (prof?.portalRole || prof?.role || prof?.account_type || targetRole || '').toLowerCase();
  const isBandProfile = !isExplicitPersonal && !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

  const parseLineup = (raw: any): any[] => {
    let parsed: any[] = parseBandLineup(raw).map((m: any, idx: number) => ({
      ...m,
      id: m.id || `db-mem-${idx}-${String(m.name || '').toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
      clearanceLevel: m.clearanceLevel || 5,
      status: m.status || 'active',
      activeOnNexus: m.activeOnNexus ?? true
    }));

    const isVE = isBandTarget && (
      bData?.id === 'cbddb810-259b-4230-9968-3d402dfdb872' ||
      bData?.band_name?.toLowerCase() === 'virulent excision' ||
      bData?.name?.toLowerCase() === 'virulent excision' ||
      baseTarget?.id === 'cbddb810-259b-4230-9968-3d402dfdb872' ||
      baseTarget?.band_name?.toLowerCase() === 'virulent excision' ||
      baseTarget?.name?.toLowerCase() === 'virulent excision'
    );
    if (isVE) {
      const userName = userProfile?.full_name || userProfile?.name || selectedUserProfile?.full_name || selectedUserProfile?.name || 'Miguel';
      const userRole = userProfile?.role || 'Vocals / Programming / All Instruments';
      const userId = userProfile?.id || selectedUserProfile?.id || 'miguel-user-id';
      const userAvatar = userProfile?.avatar_url || userProfile?.avatar || selectedUserProfile?.avatar_url;

      parsed = parsed.map((m: any) => {
        const mName = String(m?.name || '').toLowerCase();
        if (mName.includes('vocals / programming') || mName.includes('vocals/programming') || mName.includes('all instruments, vocals')) {
          return {
            ...m,
            id: userId,
            name: userName,
            role: m.role || userRole,
            avatar: userAvatar || m.avatar
          };
        }
        return m;
      });

      const hasUser = parsed.some((m: any) => isMiguelNameOrProfile(m.name) || (userProfile?.id && m.id === userProfile.id));
      if (!hasUser) {
        parsed.unshift({
          id: userId,
          name: userName,
          role: userRole,
          clearanceLevel: 5,
          status: 'active',
          activeOnNexus: true,
          avatar: userAvatar
        });
      }
    }

    return parsed;
  };

  const effectiveNameForLineup = rawResolvedBandName || bData?.band_name || bData?.name || selectedUserProfile?.band_name || selectedUserProfile?.name || targetProfile?.band_name || targetProfile?.name || '';
  const publicEnrichedForLineup = resolvePublicBandData(effectiveNameForLineup);

  const localCachedLineup = (() => {
    if (!effectiveNameForLineup) return null;
    const cleanName = effectiveNameForLineup.toLowerCase().trim();
    const cleanSlug = cleanName.replace(/[^a-z0-9]/g, '_');
    const cleanDash = cleanName.replace(/[^a-z0-9]/g, '-');
    const targetUUID = targetId ? extractUUID(targetId) : null;
    const keys = [
      `nexus_core_band_lineup_${cleanName}`,
      `nexus_core_band_lineup_${cleanSlug}`,
      `nexus_core_band_lineup_${cleanDash}`,
      targetId ? `nexus_core_band_lineup_${targetId}` : null,
      targetUUID ? `nexus_core_band_lineup_${targetUUID}` : null,
    ].filter(Boolean) as string[];
    for (const key of keys) {
      const stored = localStorage.getItem(key);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (_) {}
      }
    }
    return null;
  })();

  const rawLineupSource = (Array.isArray(bData?.lineup) && bData.lineup.length > 0 ? bData.lineup : null) ||
    (Array.isArray(communityArchiveMatch?.lineup) && communityArchiveMatch.lineup.length > 0 ? communityArchiveMatch.lineup : null) ||
    localCachedLineup ||
    (Array.isArray(selectedUserProfile?.lineup) && selectedUserProfile.lineup.length > 0 ? selectedUserProfile.lineup : null) ||
    (publicEnrichedForLineup?.lineup && publicEnrichedForLineup.lineup.length > 0 ? publicEnrichedForLineup.lineup : null) ||
    bData?.lineup || communityArchiveMatch?.lineup || selectedUserProfile?.lineup || '';

  const parsedDisplayLineup = parseLineup(rawLineupSource);
  const displayLineup = (isGorgasmBand(rawResolvedBandName || bData?.id || baseTarget?.id, bData?.custom_slug || baseTarget?.custom_slug) && isStaleGorgasmLineup(parsedDisplayLineup))
    ? GORGASM_OFFICIAL_LINEUP
    : parsedDisplayLineup;

  const hasLineup = displayLineup.length > 0;

  const { profileMatchedShows, upcomingMatchedShows, pastMatchedShows, upcomingToursCount } = React.useMemo(() => {
    if (!selectedUserProfile) {
      return {
        profileMatchedShows: [],
        upcomingMatchedShows: [],
        pastMatchedShows: [],
        upcomingToursCount: 0,
      };
    }
    const bandTargetObj = {
      id: bData?.id || fetchedBandData?.id || baseTarget?.id,
      band_id: bData?.band_id || fetchedBandData?.band_id || baseTarget?.band_id || bData?.id,
      user_id: bData?.user_id || baseTarget?.user_id,
      name: rawResolvedBandName || bData?.name || baseTarget?.name,
      band_name: rawResolvedBandName || bData?.band_name || baseTarget?.band_name,
      entity_name: baseTarget?.entity_name,
      account_type: baseTarget?.account_type || bData?.account_type,
      role: baseTarget?.role || bData?.role,
    };

    const matched = (allLoadedShowsForProfile || []).filter((s) => {
      if (!s) return false;
      const sId = String(s.id || '').toLowerCase().trim();
      if (sId && RETIRED_CLEANUP_SHOW_ID_SET.has(sId)) return false;
      return doesShowFeatureBandEnhanced(s, bandTargetObj);
    });

    const upcoming: any[] = [];
    const past: any[] = [];

    for (const s of matched) {
      const startRaw = getEffectiveShowStartDate(s) || '';
      const endRaw = getEffectiveShowEndDate(s);
      const ended = isShowPastOrEnded({ ...s, date: startRaw, end_date: endRaw });
      const enriched = {
        ...s,
        _startRaw: startRaw,
        _endRaw: endRaw,
        _billingRole: getBandBillingRoleInShowEnhanced(s, bandTargetObj),
        _lineup: getFullShowLineup(s),
        _isMultiDay: isMultiDayShow({ date: startRaw, end_date: endRaw }),
        _spanDays: getMultiDaySpanDays(startRaw, endRaw),
        _formattedDate: formatShowDateRange(startRaw || s.date, endRaw, { includeWeekday: true }) || s.date || 'TBA',
      };
      if (ended) past.push(enriched);
      else upcoming.push(enriched);
    }

    upcoming.sort((a, b) => String(a._startRaw || '9999').localeCompare(String(b._startRaw || '9999')));
    past.sort((a, b) => String(b._startRaw || '').localeCompare(String(a._startRaw || '')));

    return {
      profileMatchedShows: [...upcoming, ...past],
      upcomingMatchedShows: upcoming,
      pastMatchedShows: past,
      upcomingToursCount: countDistinctToursForShows(upcoming),
    };
  }, [selectedUserProfile, allLoadedShowsForProfile, bData, fetchedBandData, baseTarget, rawResolvedBandName]);

  if (!selectedUserProfile) return null;

  const upcomingMatchedCount = upcomingMatchedShows.length;

  const matchLineupMemberToProfile = (mem: any) => {
    if (!mem) return null;
    const isPersonalRecord = (p: any) =>
      p &&
      !p.isBandProfile &&
      p.type !== 'band' &&
      p.category !== 'bands' &&
      String(p.role || '').toLowerCase() !== 'band' &&
      String(p.account_type || '').toLowerCase() !== 'band';

    const list = Array.isArray(allProfiles) ? allProfiles : [];

    // 1. Explicit alias-safe user_id / claimed_by_user_id match FIRST (never requires display-name equality)
    const explicitUserId = String(mem.claimed_by_user_id || mem.user_id || '').trim();
    if (explicitUserId) {
      const linkedPersonal = list.find((p: any) => isPersonalRecord(p) && String(p.id || '') === explicitUserId);
      if (linkedPersonal) return linkedPersonal;
      const linkedAny = list.find((p: any) => String(p.id || '') === explicitUserId);
      if (linkedAny) return linkedAny;
      if (userProfile && String(userProfile.id || '') === explicitUserId) {
        return userProfile;
      }
      // Even if the linked personal profile isn't loaded into allProfiles yet, respect the verified slot link
      return {
        id: explicitUserId,
        name: mem.stage_name || mem.alias || mem.name || 'Band Member',
        full_name: mem.name || mem.stage_name || 'Band Member',
        role: mem.role || 'Musician',
        avatar_url: mem.avatar_url || mem.avatar || null,
        isPersonal: true,
        type: 'user',
      };
    }

    const matchesMember = (p: any) => {
      if (!p) return false;
      if (mem.id && p.id === mem.id) return true;
      const mName = (mem.name || '').toLowerCase().trim();
      const mStage = (mem.stage_name || mem.alias || '').toLowerCase().trim();
      const pName = (p.full_name || p.name || '').toLowerCase().trim();
      const pUser = (p.username || '').toLowerCase().trim();
      const pEmail = (p.email || '').toLowerCase().trim();

      if (isMiguelNameOrProfile(mem)) {
        return pEmail.includes('goregrindsickness') || pUser.includes('goregrinder') || pName.includes('miguel');
      }

      // Safeguard: Alexandre Brochu is in Necroticgorebeast, NEVER Andre Gonzalez in Cordyceps
      if (mName.includes('alexandre') || mName.includes('brochu')) {
        if (pEmail.includes('exposedentrails') || pName.includes('gonzal') || pUser.includes('cordyceps')) {
          return false;
        }
      }

      // Accurate check for Andre Gonzalez (Cordyceps)
      const mWords = mName.split(/[\s._-]+/).filter(Boolean);
      const isMemAndre = mWords.some((w: string) => w === 'andre' || w === 'andré');
      const isMemGonzal = mName.includes('gonzal');
      if (isMemAndre && isMemGonzal) {
        if (pEmail.includes('exposedentrails') || (pName.includes('andre') && pName.includes('gonzal'))) {
          return true;
        }
      }

      // Christopher Wirstrom (Cranial Impalement)
      if (pEmail.includes('wirstrom') && (mName.includes('christopher') || mName.includes('wirstrom'))) {
        return true;
      }

      // Safeguard: Emmanuel Flores is NOT in Origin (Mike Flores is in Origin)
      if (mName.includes('flores') && (mName.includes('mike') || mName.includes('michael'))) {
        if (pName.includes('emmanuel') || pUser.includes('emmanuel') || pEmail.includes('emmanuel')) {
          return false;
        }
      }
      if (pName.includes('flores') && pName.includes('emmanuel')) {
        if (mName.includes('mike') || mName.includes('michael')) {
          return false;
        }
      }

      if (mName && pName && (
        pName === mName ||
        pName.includes(mName) ||
        mName.includes(pName) ||
        pName.replace(/[^a-z0-9]/g, '') === mName.replace(/[^a-z0-9]/g, '') ||
        (mName.split(' ')[0] === pName.split(' ')[0] && mName.replace(/[sz]$/, '') === pName.replace(/[sz]$/, ''))
      )) {
        return true;
      }
      if (mStage && pName && pName === mStage) {
        return true;
      }
      return false;
    };

    const personalMatch = list.find((p: any) => isPersonalRecord(p) && matchesMember(p));
    if (personalMatch) return personalMatch;

    const anyMatch = list.find((p: any) => matchesMember(p));
    if (anyMatch) return anyMatch;

    if (userProfile && matchesMember(userProfile)) {
      return userProfile;
    }
    return null;
  };

  const resolveLineupMemberAvatar = (mem: any, matchedProf: any): string | null => {
    const isValidUrl = (v: unknown): v is string => {
      if (typeof v !== 'string') return false;
      const trimmed = v.trim();
      if (!trimmed || trimmed.includes('undefined') || trimmed.includes('null')) return false;
      return /^(https?:\/\/|data:image\/|\/)/i.test(trimmed);
    };

    const isMemberCurrentUser = Boolean(
      userProfile && (
        (userProfile.id && (mem?.id === userProfile.id || matchedProf?.id === userProfile.id)) ||
        (userProfile.email && matchedProf?.email && String(userProfile.email).toLowerCase() === String(matchedProf.email).toLowerCase()) ||
        (isMiguelNameOrProfile(mem) && isMiguelNameOrProfile(userProfile))
      )
    );

    const candidates: unknown[] = [];

    if (isMemberCurrentUser) {
      candidates.push(
        (userProfile as any)?.personal_avatar_url,
        (userProfile as any)?.profile_avatar,
        (userProfile as any)?.user_avatar,
        localStoredAvatar,
        userProfile?.avatar_url,
        userProfile?.avatar,
        (userProfile as any)?.user_metadata?.avatar_url
      );
    }

    if (matchedProf) {
      candidates.push(
        matchedProf.personal_avatar_url,
        matchedProf.profile_avatar,
        matchedProf.user_avatar,
        matchedProf.avatar_url,
        matchedProf.avatar,
        matchedProf.user_metadata?.avatar_url
      );
    }

    // Also inspect any matching personal profile in allProfiles that carries a valid avatar URL
    if (Array.isArray(allProfiles)) {
      const mName = String(mem?.name || '').toLowerCase().trim();
      for (const p of allProfiles) {
        if (!p || p.isBandProfile || p.type === 'band' || p.category === 'bands') continue;
        const pName = String(p.full_name || p.name || '').toLowerCase().trim();
        const sameId = Boolean((matchedProf?.id && p.id === matchedProf.id) || (mem?.id && p.id === mem.id));
        const sameEmail = Boolean(matchedProf?.email && p.email && String(matchedProf.email).toLowerCase() === String(p.email).toLowerCase());
        const sameMiguel = Boolean(isMiguelNameOrProfile(mem) && isMiguelNameOrProfile(p));
        const sameName = Boolean(mName && pName && (pName === mName || pName.includes(mName) || mName.includes(pName)));
        if (sameId || sameEmail || sameMiguel || sameName) {
          candidates.push(p.personal_avatar_url, p.profile_avatar, p.user_avatar, p.avatar_url, p.avatar);
        }
      }
    }

    candidates.push(mem?.avatar_url, mem?.avatar, mem?.image_url);

    // First pass: prefer personal avatars (skip workspace logos if a personal avatar exists)
    const bandLogoCandidate = String(effTarget?.logo_url || bData?.logo_url || '').trim();
    for (const c of candidates) {
      if (!isValidUrl(c)) continue;
      const trimmed = c.trim();
      if (isMemberCurrentUser && (
        isPromoterAvatarUrl(trimmed, userProfile) ||
        isCreativeAvatarUrl(trimmed, userProfile) ||
        isLabelAvatarUrl(trimmed, userProfile) ||
        (bandLogoCandidate && trimmed === bandLogoCandidate)
      )) {
        continue;
      }
      return trimmed;
    }

    // Fallback pass: accept any valid image URL if nothing else matched
    for (const c of candidates) {
      if (isValidUrl(c)) return c.trim();
    }

    return null;
  };

  const handleLineupMemberClick = (mem: any) => {
    const matchedProf = matchLineupMemberToProfile(mem);

    if (matchedProf) {
      setSelectedUserProfile(matchedProf);
    }
  };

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
  
  const cardTheme = resolveProfileCardTheme(effTarget);
  const isCardYou = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);

  // Unified claim / archive / ownership state shared across header, roster, live update, and action guards
  const effectiveBandClaimState = {
    ...(selectedUserProfile || {}),
    ...(fetchedBandData || {}),
    ...(communityArchiveMatch || {}),
    ...(remoteClaimStatus
      ? {
          verification_status: remoteClaimStatus.verification_status,
          is_verified: remoteClaimStatus.is_verified,
          owner_id: remoteClaimStatus.owner_id,
        }
      : {}),
  };
  const isVerifiedBandCard = isBandTarget && isBandVerified(effectiveBandClaimState);
  const isPendingBandCard = isBandTarget && isBandClaimPending(effectiveBandClaimState);
  const isUnclaimedArchiveCard = isBandTarget && isBandUnclaimedSeeded(effectiveBandClaimState);
  const isBandOwnerOrAdmin = isBandTarget && canUserEditBand(effectiveBandClaimState, userProfile);
  const pendingLineupClaimsForBand: any[] = Array.isArray(remoteClaimStatus?.pending_lineup_claims)
    ? remoteClaimStatus.pending_lineup_claims
    : Array.isArray((communityArchiveMatch as any)?.pending_lineup_claims)
      ? (communityArchiveMatch as any).pending_lineup_claims
      : [];

  const openBandClaimForSlot = (slot?: { id?: string | null; index?: number | null; name?: string | null } | null) => {
    const isSlotClaim = Boolean(slot);
    if (!isSlotClaim && !isBandOwnerOrAdmin && (isPendingBandCard || isVerifiedBandCard)) {
      return;
    }
    if (!communityArchiveMatch) {
      const effName =
        rawResolvedBandName ||
        bData?.band_name ||
        bData?.name ||
        selectedUserProfile?.band_name ||
        selectedUserProfile?.name ||
        'Band';
      const effId = String(
        bData?.id ||
          fetchedBandData?.id ||
          selectedUserProfile?.band_id ||
          selectedUserProfile?.raw_id ||
          selectedUserProfile?.id ||
          effName
      );
      const ensured = communityBandManager.upsertBand(
        {
          id: effId,
          name: effName,
          band_name: effName,
          genre: bData?.genre || 'Extreme Metal',
          bio: bData?.bio || '',
          avatar_url: bData?.logo_url || bData?.avatar_url || '',
          logo_url: bData?.logo_url || bData?.avatar_url || '',
          cover_url: bData?.cover_url || bData?.banner_url || '',
          verification_status: isVerifiedBandCard ? 'verified' : isPendingBandCard ? 'pending_verification' : 'unclaimed',
          is_verified: isVerifiedBandCard,
          owner_id: effectiveBandClaimState?.owner_id || null,
          is_seeded: !isVerifiedBandCard,
          is_community_archive: !isVerifiedBandCard,
          followers_count: Number(bData?.followers_count ?? selectedUserProfile?.followers_count ?? 150),
          discography: Array.isArray(dbReleases) ? dbReleases : [],
          lineup: Array.isArray(displayLineup) ? displayLineup : [],
        },
        { isNew: false, skipRemoteSync: true }
      );
      setCommunityArchiveMatch(ensured);
    }
    setClaimInitialSlot(slot || null);
    setShowClaimModal(true);
  };

  const cardDisplayName = isBandTarget
    ? (effTarget.band_name || effTarget.name || effTarget.full_name || (selectedUserProfile as any)?.band_name || selectedUserProfile?.name || 'Band')
    : (effTarget.full_name || effTarget.name || effTarget.legalName || effTarget.band_name || (selectedUserProfile as any)?.full_name || selectedUserProfile?.name || 'User');
  const cardHandle =
    effTarget?.console_handle ||
    effTarget?.handle ||
    selectedUserProfile?.console_handle ||
    selectedUserProfile?.handle ||
    'user';
  const cardAvatarUrl = isBandTarget
    ? (effTarget.logo_url || effTarget.avatar_url || effTarget.avatar || selectedUserProfile?.logo_url || selectedUserProfile?.avatar_url || selectedUserProfile?.avatar)
    : (effTarget.avatar_url || effTarget.avatar || selectedUserProfile?.avatar_url || selectedUserProfile?.avatar || (isExplicitPersonal ? null : (effTarget.logo_url || selectedUserProfile?.logo_url)));
  const cardFallbackInitials =
    String(cardDisplayName)
      .replace(/^@+/, '')
      .trim()
      .split(/\s+/)
      .map((part: string) => part[0])
      .filter(Boolean)
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U';
  const followersDisplayCount =
    liveProfileStats?.followers !== undefined
      ? liveProfileStats.followers
      : (effTarget.followersCount !== undefined ? effTarget.followersCount : (effTarget.followers || 0));
  const followingDisplayCount =
    liveProfileStats?.following !== undefined
      ? liveProfileStats.following
      : (effTarget.followingCount !== undefined ? effTarget.followingCount : (effTarget.following || 0));

  const handleFollowAction = async () => {
    if (isCardYou) {
      return;
    }
    const viewedCategory = resolveProfileEntityCategory(
      { ...(targetProfile || {}), ...(selectedUserProfile || {}), ...(effTarget || {}) }
    );
    const isActualBandCard = viewedCategory === 'band';
    const isCurrentlyFollowed = Boolean(
      selectedUserProfile?.isFollowed ??
      isProfileFollowedGlobally(effTarget, undefined, userProfile?.id) ??
      isProfileFollowedGlobally(selectedUserProfile, undefined, userProfile?.id)
    );
    const nextFollowed = !isCurrentlyFollowed;

    const targetToFollow = isActualBandCard
      ? {
          ...selectedUserProfile,
          ...(fetchedBandData ? { band_id: fetchedBandData.id, raw_id: fetchedBandData.id } : {}),
          id: fetchedBandData?.id || selectedUserProfile?.raw_id || selectedUserProfile?.band_id || selectedUserProfile?.id,
          band_name: effTarget?.band_name || effTarget?.name || selectedUserProfile?.band_name || selectedUserProfile?.name,
          name: effTarget?.band_name || effTarget?.name || selectedUserProfile?.band_name || selectedUserProfile?.name,
          role: 'Band',
          portalRole: 'band',
          type: 'band',
          isBandProfile: true,
          isPersonal: false,
        }
      : {
          ...(targetProfile || {}),
          ...(selectedUserProfile || {}),
          id: targetProfile?.id || selectedUserProfile?.id || selectedUserProfile?.raw_id || effTarget?.id,
          raw_id: targetProfile?.id || selectedUserProfile?.id || selectedUserProfile?.raw_id || effTarget?.id,
          name: effTarget?.name || selectedUserProfile?.name || targetProfile?.name || targetProfile?.full_name,
          full_name: effTarget?.full_name || selectedUserProfile?.full_name || targetProfile?.full_name,
          type: 'user',
          isPersonal: true,
          isBandProfile: false,
          band_id: undefined,
          band_name: undefined,
          bandName: undefined,
        };

    if (handleFollowProfile) {
      await handleFollowProfile(targetToFollow, nextFollowed ? 'follow' : 'unfollow');
    } else {
      saveFollowStateGlobally(targetToFollow, nextFollowed, userProfile?.id);
      const diff = nextFollowed ? 1 : -1;
      setSelectedUserProfile((prev: any) => {
        if (!prev) return null;
        return {
          ...prev,
          isFollowed: nextFollowed,
          followersCount: Math.max(0, (prev.followersCount ?? prev.followers ?? 0) + diff),
          followers: Math.max(0, (prev.followersCount ?? prev.followers ?? 0) + diff)
        };
      });
      if (setLiveProfileStats) {
        setLiveProfileStats((prev: any) => prev ? {
          ...prev,
          followers: Math.max(0, (prev.followers || 0) + diff),
          isFollowedByMe: nextFollowed
        } : {
          followers: Math.max(0, diff),
          following: 0,
          shares: 0,
          isFollowedByMe: nextFollowed
        });
      }
    }
  };

  const handleShareProfile = async () => {
    const cleanHandle = String(cardHandle || 'user').replace(/^@+/, '');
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
              {/* Soft unclipped ambient role-colored radial aura behind hero */}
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
                      const avatarImg = effTarget.logo_url || effTarget.avatar_url || effTarget.avatar || selectedUserProfile.logo_url || selectedUserProfile.avatar_url || selectedUserProfile.avatar;
                      triggerPictureViewer?.({
                        photoId: `avatar_${effTarget.id || selectedUserProfile.id || 'avatar'}`,
                        profileId: effTarget.id || selectedUserProfile.id,
                        username: effTarget.band_name || effTarget.name || selectedUserProfile.name || 'User',
                        avatarUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        imageUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        title: 'Profile Picture / Logo',
                        caption: `Logo/Avatar of ${effTarget.band_name || effTarget.name || selectedUserProfile.name}`
                      });
                    }}
                  >
                    <div 
                      className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-zinc-950 flex items-center justify-center text-3xl font-black text-white shrink-0 overflow-hidden border-2 relative shadow-2xl"
                      style={{
                        borderColor: '#09090b'
                      }}
                    >
                      {(() => {
                        const activeAvatar = isBandTarget 
                          ? (effTarget.logo_url || effTarget.avatar_url || effTarget.avatar || selectedUserProfile?.logo_url || selectedUserProfile?.avatar_url || selectedUserProfile?.avatar)
                          : (effTarget.avatar_url || effTarget.avatar || selectedUserProfile?.avatar_url || selectedUserProfile?.avatar || (isExplicitPersonal ? null : (effTarget.logo_url || selectedUserProfile?.logo_url)));
                        const fallbackName = isBandTarget 
                          ? (effTarget.band_name || effTarget.name || 'B') 
                          : (effTarget.full_name || effTarget.legalName || (effTarget.name && !effTarget.name.startsWith('@') ? effTarget.name : null) || 'Miguel Goregrinder Medina');
                        const fallbackInitials = fallbackName
                          .replace(/^@+/, '')
                          .trim()
                          .split(/\s+/)
                          .map((part: string) => part[0])
                          .filter(Boolean)
                          .join('')
                          .slice(0, 2)
                          .toUpperCase() || 'M';
                        return activeAvatar && typeof activeAvatar === 'string' && (activeAvatar.startsWith('http') || activeAvatar.startsWith('data:image') || activeAvatar.startsWith('/')) ? (
                          <img 
                            src={activeAvatar} 
                            className="w-full h-full object-cover" 
                            alt="" 
                            referrerPolicy="no-referrer" 
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.style.display = 'none';
                              const parent = e.currentTarget.parentElement;
                              if (parent && !parent.querySelector('.avatar-fallback-initials')) {
                                const span = document.createElement('span');
                                span.className = 'font-bold avatar-fallback-initials';
                                span.innerText = fallbackInitials;
                                parent.appendChild(span);
                              }
                            }}
                          />
                        ) : (
                          <span className="font-bold">{activeAvatar || fallbackInitials}</span>
                        );
                      })()}
                      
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

                    {/* Live Online Status Indicator — hidden on unclaimed Fan-Curated Archive & pending band pages */}
                    {!(isUnclaimedArchiveCard || isPendingBandCard) && (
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
                    )}
                  </div>
                </div>

                {/* Identity: Display Name, Copyable Handle & Clean Inline Metadata */}
                <div className="w-full mt-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-2xl font-black text-white uppercase tracking-tight font-display leading-tight">
                      {(() => {
                        const words = String(cardDisplayName || 'User').trim().split(/\s+/);
                        const leading = words.length > 1 ? `${words.slice(0, -1).join(' ')} ` : '';
                        const lastWord = words[words.length - 1] || cardDisplayName;
                        const isSelfProfile = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);
                        const birthdayTarget = isSelfProfile
                          ? { ...effTarget, ...userProfile }
                          : { ...selectedUserProfile, ...effTarget };
                        const mutualWithTarget =
                          !isSelfProfile &&
                          (isMutualConnection(birthdayTarget, userProfile) ||
                            Boolean(selectedUserProfile?.isFollowed || isProfileFollowedGlobally(effTarget)));
                        const targetDisplayName =
                          effTarget?.full_name ||
                          effTarget?.name ||
                          selectedUserProfile?.full_name ||
                          selectedUserProfile?.name ||
                          'Scene Member';

                        return (
                          <>
                            {leading}
                            <span className="inline-flex items-baseline whitespace-nowrap">
                              <span>{lastWord}</span>
                              {selectedUserProfile.isYou && (
                                <Shield className={`inline-block self-center ml-1.5 w-4 h-4 shrink-0 ${cardTheme.accentIconClass}`} />
                              )}
                            </span>
                            <BirthdayShoutoutBadge
                              className="ml-2 align-middle"
                              profile={birthdayTarget}
                              currentUserProfile={userProfile}
                              isOwnProfile={isSelfProfile}
                              isMutual={mutualWithTarget}
                              onSendBirthdayHorns={async () => {
                                const hornsText = buildBirthdayHornsMessage(targetDisplayName);
                                const targetId =
                                  effTarget?.id ||
                                  selectedUserProfile?.id ||
                                  targetDisplayName;
                                if (userProfile?.id && targetId && userProfile.id !== targetId) {
                                  await sendDirectMessage(userProfile.id, String(targetId), hornsText, {
                                    senderName:
                                      userProfile?.full_name ||
                                      userProfile?.name ||
                                      userProfile?.console_handle,
                                  }).catch(() => {});
                                }
                                window.dispatchEvent(
                                  new CustomEvent('nexus_open_chat', {
                                    detail: {
                                      profile_id: targetId,
                                      name: targetDisplayName,
                                      username: targetDisplayName,
                                      avatar_url: effTarget?.avatar || effTarget?.avatar_url || null,
                                      message: hornsText,
                                    },
                                  })
                                );
                                triggerNotification?.(
                                  `🤘 Sent Birthday Horns to ${targetDisplayName}!`
                                );
                              }}
                            />
                          </>
                        );
                      })()}
                    </h2>
                  </div>

                  {(() => {
                    const prof = effTarget;
                    const r = (prof?.portalRole || prof?.role || prof?.account_type || '').toLowerCase();
                    const isBandProfile = !isExplicitPersonal && !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));
                    const cleanLoc = formatLocationDisplay(effTarget);
                    const rawStructuredFoundedYear = isBandProfile
                      ? (effTarget?.founded_year || bData?.founded_year || communityArchiveMatch?.founded_year || null)
                      : null;
                    const bioDerivedFoundedYear = isBandProfile ? extractBioFormationYear(resolvedBandBio) : null;
                    const foundedYear = isBandProfile
                      ? (bioDerivedFoundedYear && (!rawStructuredFoundedYear || (!selectedUserProfile?.isYou && String(rawStructuredFoundedYear).trim() !== bioDerivedFoundedYear))
                          ? bioDerivedFoundedYear
                          : rawStructuredFoundedYear)
                      : null;
                    const resolvedStatus = isBandProfile
                      ? resolveBandStatus({ ...communityArchiveMatch, ...bData, ...effTarget, ...selectedUserProfile })
                      : null;
                    const statusLabel = resolvedStatus ? getBandStatusLabel(resolvedStatus) : null;
                    const labelName = isBandProfile
                      ? (prof?.record_label || prof?.label_name || prof?.labelName || prof?.label || bData?.record_label || bData?.label_name || selectedUserProfile?.record_label || selectedUserProfile?.label_name || selectedUserProfile?.labelName || selectedUserProfile?.label || '')
                      : '';
                    const linkedLabelId = isBandProfile
                      ? (prof?.label_id || bData?.label_id || communityArchiveMatch?.label_id || selectedUserProfile?.label_id || null)
                      : null;
                    const trimmedLabelName = typeof labelName === 'string' ? labelName.trim() : '';

                    let rawList: string[] = [];
                    if (isBandProfile) {
                      const micro = prof?.micro_genres || prof?.profileMicroGenres;
                      if (Array.isArray(micro) && micro.length > 0) {
                        rawList.push(...micro);
                      } else if (typeof micro === 'string' && micro.trim()) {
                        rawList.push(...micro.split(/[\/,•]/).map((s: string) => s.trim()).filter(Boolean));
                      }
                      if (rawList.length === 0) {
                        const tags = prof?.genre_tags || prof?.genres;
                        if (Array.isArray(tags) && tags.length > 0) {
                          rawList.push(...tags);
                        } else if (typeof tags === 'string' && tags.trim()) {
                          rawList.push(...tags.split(/[\/,•]/).map((s: string) => s.trim()).filter(Boolean));
                        }
                      }
                      if (rawList.length === 0 && prof?.genre) {
                        if (typeof prof.genre === 'string') {
                          rawList.push(...prof.genre.split(/[\/,•]/).map((s: string) => s.trim()).filter(Boolean));
                        } else if (Array.isArray(prof.genre)) {
                          rawList.push(...prof.genre);
                        }
                      }
                    }
                    const genresList = dedupeGenresCaseInsensitive(rawList).slice(0, 4);

                    return (
                      <>
                        <ProfileHandleAndMeta
                          theme={cardTheme}
                          handle={cardHandle}
                          metaItems={[
                            cleanLoc,
                            foundedYear ? `Est. ${foundedYear}` : null,
                            statusLabel,
                            trimmedLabelName || linkedLabelId
                              ? {
                                  label: trimmedLabelName || 'Record Label',
                                  title: `View ${trimmedLabelName || 'label'} profile`,
                                  onClick: async () => {
                                    const resolved = await resolveLabelByIdOrName(linkedLabelId, trimmedLabelName);
                                    openLabelPublicProfile(
                                      resolved || {
                                        id: linkedLabelId || undefined,
                                        label_name: trimmedLabelName || 'Record Label',
                                      },
                                      { triggerNotification }
                                    );
                                  },
                                }
                              : null,
                          ]}
                          triggerNotification={triggerNotification}
                        />

                        {genresList.length > 0 && (
                          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-mono text-zinc-300">
                            <Music className={`w-3.5 h-3.5 shrink-0 ${cardTheme.accentIconClass}`} />
                            <span className="truncate font-semibold">{genresList.join(' · ')}</span>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Verification Status Badge or Claim/Curate Action */}
                  {isBandTarget && (
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      {(() => {
                        const effectiveClaimBand = {
                          ...(selectedUserProfile || {}),
                          ...(fetchedBandData || {}),
                          ...(communityArchiveMatch || {}),
                          ...(remoteClaimStatus
                            ? {
                                verification_status: remoteClaimStatus.verification_status,
                                is_verified: remoteClaimStatus.is_verified,
                                owner_id: remoteClaimStatus.owner_id,
                              }
                            : {}),
                        };
                        const isVerifiedBand = isBandVerified(effectiveClaimBand);
                        const isPendingBand = isBandClaimPending(effectiveClaimBand);
                        const canEditPendingOrOwned = canUserEditBand(effectiveClaimBand, userProfile);

                        const openClaimModalSafely = () => {
                          openBandClaimForSlot(null);
                        };

                        if (isVerifiedBand) {
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md border ${cardTheme.roleTagClass}`}>
                                <ShieldCheck className="w-3 h-3" />
                                Official Verified
                              </span>
                              {isBandOwnerOrAdmin && pendingLineupClaimsForBand.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openBandClaimForSlot(null)}
                                  className="px-2 py-0.5 rounded-md font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300"
                                >
                                  <Users className="w-3 h-3" />
                                  <span>Review Lineup Claims ({pendingLineupClaimsForBand.length})</span>
                                </button>
                              )}
                            </div>
                          );
                        }

                        if (isPendingBand) {
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-md bg-violet-950/70 text-violet-300 border border-violet-500/40 cursor-not-allowed"
                                title="An ownership verification claim is currently under review. Public claiming and edits are locked."
                              >
                                <Clock className="w-3 h-3 text-violet-400" />
                                Verification Pending
                              </span>
                              {canEditPendingOrOwned && (
                                <button
                                  type="button"
                                  onClick={() => handleCurateBandClick()}
                                  className="px-2 py-0.5 rounded-md font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white"
                                  title="Admin archive moderation"
                                >
                                  <Edit2 className="w-2.5 h-2.5" />
                                  <span>Curate</span>
                                </button>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-white/[0.04] text-zinc-300 border border-white/[0.09]">
                              <Users className="w-3 h-3 text-zinc-400" />
                              Fan-Curated Archive
                            </span>

                            <button
                              type="button"
                              onClick={openClaimModalSafely}
                              className={`px-2.5 py-0.5 rounded-md font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors ${cardTheme.primaryCtaClass}`}
                              title="Are you in this band? Submit proof to claim official ownership and start your 14-day Touring Pro trial"
                            >
                              <ShieldCheck className="w-3 h-3" /> Claim Band Page
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCurateBandClick()}
                              className="px-2 py-0.5 rounded-md font-mono font-bold text-[10px] uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 hover:text-white"
                              title="Edit fan archive info & discography"
                            >
                              <Edit2 className="w-2.5 h-2.5" />
                              <span>Curate</span>
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* External Artist & Archive Links (Spotify, Bandcamp, Metal Archives) */}
                  {(() => {
                    if (!isBandTarget) return null;

                    const toValidExternalHref = (raw: any): string | null => {
                      if (typeof raw !== 'string') return null;
                      const trimmed = raw.trim();
                      if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
                      return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
                    };

                    const rawStream =
                      effTarget?.streaming_url ||
                      bData?.streaming_url ||
                      selectedUserProfile?.streaming_url ||
                      '';

                    const spotifyHref = toValidExternalHref(
                      effTarget?.spotify_url ||
                      effTarget?.spotify ||
                      bData?.spotify_url ||
                      bData?.spotify ||
                      communityArchiveMatch?.spotify_url ||
                      (communityArchiveMatch as any)?.spotify ||
                      selectedUserProfile?.spotify_url ||
                      (selectedUserProfile as any)?.spotify ||
                      (typeof rawStream === 'string' && rawStream.toLowerCase().includes('spotify.com') ? rawStream : '')
                    );

                    const bandcampHref = toValidExternalHref(
                      effTarget?.bandcamp_url ||
                      effTarget?.bandcamp ||
                      bData?.bandcamp_url ||
                      bData?.bandcamp ||
                      communityArchiveMatch?.bandcamp_url ||
                      (communityArchiveMatch as any)?.bandcamp ||
                      selectedUserProfile?.bandcamp_url ||
                      (selectedUserProfile as any)?.bandcamp ||
                      (typeof rawStream === 'string' && rawStream.toLowerCase().includes('bandcamp.com') ? rawStream : '')
                    );

                    const maHref = toValidExternalHref(
                      effTarget?.metal_archives_url ||
                      bData?.metal_archives_url ||
                      communityArchiveMatch?.metal_archives_url ||
                      selectedUserProfile?.metal_archives_url ||
                      (selectedUserProfile as any)?.metal_archives
                    );

                    if (!spotifyHref && !bandcampHref && !maHref) return null;

                    return (
                      <div className="mt-2.5 mb-1 flex flex-wrap items-center gap-2">
                        {spotifyHref && (
                          <a
                            href={spotifyHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 hover:text-white rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider transition-all shadow-sm group cursor-pointer"
                            title="Listen on Spotify"
                          >
                            <svg className="w-3.5 h-3.5 text-[#1DB954] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
                            </svg>
                            <span>Spotify</span>
                            <ArrowUpRight className="w-3 h-3 text-emerald-400" />
                          </a>
                        )}
                        {bandcampHref && (
                          <a
                            href={bandcampHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-950/40 hover:bg-cyan-900/60 border border-cyan-500/40 hover:border-cyan-400 text-cyan-300 hover:text-white rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider transition-all shadow-sm group cursor-pointer"
                            title="Support on Bandcamp"
                          >
                            <svg className="w-3.5 h-3.5 text-[#1DA0C3] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M0 18.75l7.437-13.5H24l-7.438 13.5H0z" />
                            </svg>
                            <span>Bandcamp</span>
                            <ArrowUpRight className="w-3 h-3 text-cyan-400" />
                          </a>
                        )}
                        {maHref && (
                          <a
                            href={maHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-600/40 hover:border-rose-500 text-rose-300 hover:text-white rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider transition-all shadow-sm group cursor-pointer"
                            title="View on Encyclopaedia Metallum (Metal Archives)"
                          >
                            <Disc className="w-3.5 h-3.5 text-rose-400 group-hover:rotate-45 transition-transform shrink-0" />
                            <span>Metal Archives</span>
                            <ArrowUpRight className="w-3 h-3 text-rose-400" />
                          </a>
                        )}
                      </div>
                    );
                  })()}

                  {/* Tiered Action Hierarchy: 1 Primary Role-Accent CTA + Unified Dark-Glass Utility Rail */}
                  {(() => {
                    const isYou = isCardYou;
                    const r = (effTarget?.portalRole || effTarget?.role || effTarget?.account_type || selectedUserProfile?.role || selectedUserProfile?.portalRole || selectedUserProfile?.account_type || '').toLowerCase();
                    const isPersonalOrFan = effTarget?.isPersonal === true || 
                      selectedUserProfile?.isPersonal === true || 
                      effTarget?.type === 'user' || 
                      selectedUserProfile?.type === 'user' || 
                      r === 'fan' || 
                      r.includes('fan listener') || 
                      r.includes('industry pro') || 
                      r === 'industry' || 
                      r === 'listener';

                    const isTargetPromoter = !isPersonalOrFan && (
                      effTarget?.type === 'promoter' ||
                      effTarget?.account_type === 'promoter' ||
                      effTarget?.isPromoterProfile === true ||
                      effTarget?.is_promoter === true ||
                      r.includes('promoter') ||
                      r.includes('venue') ||
                      Boolean(effTarget?.promoter_metadata) ||
                      Boolean(effTarget?.promoter_agency) ||
                      (typeof effTarget?.name === 'string' && (effTarget.name.toLowerCase().includes('nexus live') || effTarget.name.toLowerCase().includes('pure domination') || effTarget.name.toLowerCase().includes('domination fest'))) ||
                      (typeof selectedUserProfile?.name === 'string' && (selectedUserProfile.name.toLowerCase().includes('nexus live') || selectedUserProfile.name.toLowerCase().includes('pure domination') || selectedUserProfile.name.toLowerCase().includes('domination fest')))
                    );

                    const showStorefront = !isPersonalOrFan && !isTargetPromoter && (
                      effTarget?.isBandProfile || 
                      effTarget?.type === 'band' || 
                      r.includes('band') || 
                      r.includes('artist') || 
                      r.includes('creative') || 
                      r.includes('label') || 
                      effTarget?.hasStorefront === true || 
                      effTarget?.has_storefront === true
                    );

                    const openDirectMessage = async (e: React.MouseEvent) => {
                      e.stopPropagation();
                      e.preventDefault();
                      if (isYou) return;

                      if (isUnclaimedArchiveCard) {
                        triggerNotification?.(
                          `This is an unclaimed Fan-Curated Archive — direct messaging activates once ${cardDisplayName} claims the page.`
                        );
                        openBandClaimForSlot(null);
                        return;
                      }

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

                    const statsItems = isBandTarget || isTargetPromoter
                      ? [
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
                            value: upcomingMatchedCount,
                            onClick: () => (isBandTarget ? jumpToEventsTab('upcoming') : setShowEventsModal(true)),
                          },
                        ]
                      : [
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
                        ];

                    return (
                      <div className="mt-4 space-y-2.5 w-full">
                        {/* Primary Row: Dominant Follow CTA + Direct Message */}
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
                              className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer active:scale-[0.98] ${
                                isUnclaimedArchiveCard
                                  ? 'bg-zinc-900/70 hover:bg-zinc-800/80 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
                                  : cardTheme.utilityBtnClass
                              }`}
                              title={
                                isUnclaimedArchiveCard
                                  ? 'Unclaimed archive — claim this band page to enable direct messaging'
                                  : 'Secure Direct Message'
                              }
                            >
                              <MessageSquare className={`w-3.5 h-3.5 ${isUnclaimedArchiveCard ? 'text-zinc-500' : cardTheme.accentIconClass}`} />
                              <span>{isUnclaimedArchiveCard ? 'Unclaimed' : 'Message'}</span>
                            </button>
                          )}
                        </div>

                        {/* Secondary Unified Dark-Glass Utility Rail */}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (isBandTarget) {
                                jumpToEventsTab('upcoming');
                              } else {
                                setShowEventsModal(true);
                              }
                            }}
                            className={`flex-1 min-h-[40px] px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer ${cardTheme.utilityBtnClass}`}
                            title="Jump to upcoming shows, tours, and festivals"
                          >
                            <Calendar className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                            <span>Events</span>
                            {upcomingMatchedCount > 0 && (
                              <span className={`text-[10px] font-mono font-black ${cardTheme.accentTextClass}`}>
                                ({upcomingMatchedCount})
                              </span>
                            )}
                          </button>

                          {isTargetPromoter && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                setShowArchivesModal(true);
                              }}
                              className={`flex-1 min-h-[40px] px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer ${cardTheme.utilityBtnClass}`}
                              title="All past shows and historic festival archives"
                            >
                              <History className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                              <span>Archives</span>
                            </button>
                          )}

                          {showStorefront && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                const targetData = effTarget || selectedUserProfile;
                                setStorefrontBandData(targetData);
                                setIsIsolatedStorefrontOpen(true);
                              }}
                              className={`flex-1 min-h-[40px] px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer ${cardTheme.utilityBtnClass}`}
                            >
                              <ShoppingCart className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                              <span>Storefront</span>
                            </button>
                          )}
                        </div>

                        {/* Machined Recessed Stats Strip */}
                        <ProfileStatsStrip theme={cardTheme} items={statsItems} className="mt-1" />
                      </div>
                    );
                  })()}
                </div>
              </div>

                {/* Dynamic Workspace / Pro Badges */}
                {(() => {
                  const prof = effTarget;
                  const isTargetSelf = Boolean(
                    effTarget?.isYou ||
                    baseTarget?.isYou ||
                    selectedUserProfile?.isYou ||
                    (userProfile?.id && effTarget?.id && String(effTarget.id).toLowerCase() === String(userProfile.id).toLowerCase()) ||
                    (userProfile?.id && baseTarget?.id && String(baseTarget.id).toLowerCase() === String(userProfile.id).toLowerCase()) ||
                    (userProfile?.email && effTarget?.email && String(effTarget.email).toLowerCase() === String(userProfile.email).toLowerCase()) ||
                    (userProfile?.email && baseTarget?.email && String(baseTarget.email).toLowerCase() === String(userProfile.email).toLowerCase())
                  );
                  const rawWs = prof?.registered_workspaces || prof?.workspaces || (isTargetSelf ? (userProfile?.registered_workspaces || userProfile?.workspaces) : []) || [];
                  const workspaces = Array.isArray(rawWs)
                    ? rawWs.map((w: any) => (typeof w === 'string' ? w.toLowerCase() : w?.type?.toLowerCase() || ''))
                    : [];
                  const isPro = prof?.is_pro === true;
                  const badgesToRender: Array<{ label: string; classes: string }> = [];

                  const r = (prof?.portalRole || prof?.role || prof?.account_type || '').toLowerCase();
                  const isProfExplicitFan = (prof?.account_type === 'fan' || prof?.account_type === 'fan_only' || r === 'fan' || r === 'fan_only' || r === 'fan listener') && !isPro;
                  const isBandProfile = !isExplicitPersonal && !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

                  if (isBandProfile || isBandTarget) {
                    return null;
                  }

                  if (isProAccount) {
                    badgesToRender.push({
                      label: '⚡ INDUSTRY PRO',
                      classes: 'bg-violet-950/80 border border-violet-500/50 text-violet-300'
                    });
                  } else {
                    badgesToRender.push({
                      label: '🤘 FAN SUPPORTER',
                      classes: 'bg-cyan-950/80 border border-cyan-500/50 text-cyan-300'
                    });
                  }

                  const isMiguelProfile = !selectedUserProfile.isBandProfile && selectedUserProfile.type !== 'band' && isMiguelNameOrProfile(selectedUserProfile);

                  if (isMiguelProfile) {
                    badgesToRender.push({
                      label: '👑 Founder',
                      classes: 'bg-rose-950/85 border border-rose-500 text-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.4)]'
                    });
                    badgesToRender.push({
                      label: '🌀 Nexus Overlord',
                      classes: 'bg-amber-950/85 border border-amber-500 text-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.4)]'
                    });
                  }

                  const confirmedBandId = prof?.band_id && String(prof.band_id) !== String(prof?.id || '') ? prof.band_id : null;
                  const confirmedBandProfileId = prof?.band_profile_id && String(prof.band_profile_id) !== String(prof?.id || '') ? prof.band_profile_id : null;

                  // 🎸 Musician Badge: Associated with anyone tied to a confirmed band profile
                  const isTiedToBand = Boolean(
                    (!isProfExplicitFan && workspaces.includes('band')) ||
                    confirmedBandId ||
                    confirmedBandProfileId ||
                    (typeof prof?.band_name === 'string' && prof.band_name.trim()) ||
                    prof?.is_musician === true ||
                    prof?.isMusician === true ||
                    (prof?.role && typeof prof.role === 'string' && (
                      prof.role.toLowerCase() === 'musician' ||
                      prof.role.toLowerCase().includes('guitar') ||
                      prof.role.toLowerCase().includes('drum') ||
                      prof.role.toLowerCase().includes('vocal') ||
                      prof.role.toLowerCase().includes('bass')
                    )) ||
                    (isTargetSelf && ((userProfile?.band_id && String(userProfile.band_id) !== String(userProfile?.id || '')) || (typeof userProfile?.band_name === 'string' && userProfile.band_name.trim()) || userProfile?.band_profile_id)) ||
                    (isTargetSelf && isMiguelProfile)
                  );

                  if (isTiedToBand) {
                    badgesToRender.push({
                      label: '🎸 Musician',
                      classes: 'bg-emerald-950/80 border border-emerald-500 text-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.25)]'
                    });
                  }

                  const isProfMiguel = isMiguelNameOrProfile(prof);
                  const cleanBadgeName = (val: any, forbidden: string) => {
                    const s = typeof val === 'string' ? val.trim() : '';
                    if (!s) return '';
                    if (!isProfMiguel && s.toLowerCase() === forbidden.toLowerCase()) return '';
                    return s;
                  };
                  const validPromoterMetaBrand = cleanBadgeName(prof?.promoter_metadata?.brand_name || prof?.promoter_metadata?.agency_name || prof?.promoter_metadata?.promoter_name, 'Nexus Live Productions');
                  const validPromoterTopName = cleanBadgeName(prof?.promoter_name || prof?.promoter_agency || prof?.promoter_brand || prof?.agency_name, 'Nexus Live Productions');
                  const confirmedPromoterIdBadge = prof?.promoter_id && String(prof.promoter_id) !== String(prof?.id || '') ? prof.promoter_id : null;

                  const hasPromoterBadge = !isBandProfile && Boolean(
                    prof?.account_type === 'promoter' ||
                    prof?.active_workspace === 'promoter' ||
                    isProfMiguel ||
                    (prof?.promoter_metadata && typeof prof.promoter_metadata === 'object' && (
                      Boolean(validPromoterMetaBrand) ||
                      (!isProfExplicitFan && prof.promoter_metadata.is_registered === true && prof.promoter_metadata.brand_name !== 'Nexus Live Productions' && prof.promoter_metadata.agency_name !== 'Nexus Live Productions')
                    )) ||
                    Boolean(validPromoterTopName) ||
                    Boolean(confirmedPromoterIdBadge) ||
                    (!isProfExplicitFan && workspaces.includes('promoter') && (Boolean(validPromoterMetaBrand) || Boolean(validPromoterTopName) || Boolean(confirmedPromoterIdBadge)))
                  );

                  if (hasPromoterBadge) {
                    badgesToRender.push({
                      label: '🏟️ Promoter',
                      classes: 'bg-yellow-950/80 border border-yellow-500 text-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
                    });
                  }

                  const confirmedLabelIdBadge = prof?.label_id && String(prof.label_id) !== String(prof?.id || '') ? prof.label_id : null;
                  const validLabelNameBadge = (typeof prof?.label_name === 'string' && prof.label_name.trim()) || (typeof prof?.labelName === 'string' && prof.labelName.trim()) || (typeof prof?.label_metadata?.label_name === 'string' && prof.label_metadata.label_name.trim()) || '';

                  const hasLabelBadge = !isBandProfile && Boolean(
                    (!isProfExplicitFan && workspaces.includes('label')) ||
                    confirmedLabelIdBadge ||
                    validLabelNameBadge ||
                    (!isProfExplicitFan && prof?.label_metadata && typeof prof.label_metadata === 'object' && prof.label_metadata.is_registered === true)
                  );

                  if (hasLabelBadge) {
                    badgesToRender.push({
                      label: '💿 Record Label',
                      classes: 'bg-amber-950/80 border border-amber-500/60 text-amber-300'
                    });
                  }

                  const validCreativeMetaBrand = cleanBadgeName(prof?.creative_metadata?.business_name || prof?.creative_metadata?.creative_name, 'Vortex Graphics');
                  const validCreativeTopName = cleanBadgeName(prof?.creative_name || prof?.creative_business_name || prof?.business_name, 'Vortex Graphics');
                  const confirmedCreativeIdBadge = prof?.creative_id && String(prof.creative_id) !== String(prof?.id || '') ? prof.creative_id : null;

                  const hasCreativeBadge = !isBandProfile && Boolean(
                    isProfMiguel ||
                    Boolean(validCreativeTopName) ||
                    Boolean(validCreativeMetaBrand) ||
                    Boolean(confirmedCreativeIdBadge) ||
                    (prof?.category === 'creative') ||
                    (!isProfExplicitFan && prof?.creative_metadata && typeof prof.creative_metadata === 'object' && prof.creative_metadata.is_registered === true && prof.creative_metadata.business_name !== 'Vortex Graphics' && prof.creative_metadata.creative_name !== 'Vortex Graphics') ||
                    (!isProfExplicitFan && workspaces.includes('creative') && (Boolean(validCreativeTopName) || Boolean(validCreativeMetaBrand) || Boolean(confirmedCreativeIdBadge)))
                  );

                  if (hasCreativeBadge) {
                    badgesToRender.push({
                      label: '🎨 Creative',
                      classes: 'bg-fuchsia-950/80 border border-fuchsia-500 text-fuchsia-400 shadow-[0_0_8px_rgba(217,70,239,0.2)]'
                    });
                  }

                  const uniqueBadges = Array.from(new Map(badgesToRender.map((b) => [b.label.toLowerCase(), b])).values());
                  if (uniqueBadges.length === 0) return null;

                  return (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {uniqueBadges.map((b, idx) => (
                        <span 
                          key={`badge-${b.label || ''}-${idx}`} 
                          className={`inline-flex items-center gap-1 text-[9px] font-mono font-black px-2 py-0.5 rounded uppercase tracking-wider ${b.classes}`}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* PERSONAL BIO & SCENE PROFILE DETAILS (Rendered cleanly above Associated Entities for non-band profiles) */}
                {!isBandProfile && !isBandTarget && (
                  <>
                    {selectedUserProfile.isYou && isEditingBio ? (
                      <div className="mt-3 bg-zinc-950/20 border border-zinc-900 rounded-xl p-3 relative">
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[10px] uppercase font-bold text-[#39ff14] font-mono tracking-wider flex items-center gap-1">
                            ✍️ EDIT BIO
                          </label>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-mono text-zinc-500 font-bold">{(profileBlurb || '').length}/500</span>
                            <button
                              type="button"
                              onClick={() => {
                                saveProfileData(true);
                                setIsEditingBio(false);
                              }}
                              className="px-2 py-0.5 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/40 text-[#39ff14] text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> Save Bio
                            </button>
                          </div>
                        </div>
                        <textarea
                          maxLength={500}
                          value={profileBlurb}
                          onChange={(e) => {
                            const val = e.target.value.slice(0, 500);
                            setProfileBlurb(val);
                            setSelectedUserProfile((prev: any) => prev ? { ...prev, bio: val, profileBlurb: val } : null);
                            if (setUserProfile) { queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, bio: val } : null); }); }
                            try {
                              localStorage.setItem("nexus_user_bio", val);
                            } catch {}
                          }}
                          onBlur={() => {
                            saveProfileData(true);
                          }}
                          className="w-full bg-black/60 border border-zinc-850 hover:border-[#39ff14]/30 focus:border-[#39ff14]/60 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#39ff14]/20 font-mono italic"
                          rows={3}
                          autoFocus
                        />
                      </div>
                    ) : (
                      <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between px-0.5">
                          <span className="text-[10px] font-bold text-zinc-400 font-mono tracking-wider uppercase flex items-center gap-1">
                            📖 BIO
                          </span>
                          {selectedUserProfile.isYou && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!profileBlurb && resolvedPersonalBio) {
                                  setProfileBlurb(resolvedPersonalBio);
                                }
                                setIsEditingBio(true);
                              }}
                              title="Edit Bio"
                              className="px-2 py-0.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-300 hover:text-[#39ff14] rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                            >
                              <Pencil className="w-3 h-3 text-zinc-400" /> Edit Bio
                            </button>
                          )}
                        </div>
                        <div className="bg-zinc-950/40 border border-zinc-900/60 rounded-xl p-3.5 text-xs text-zinc-300 leading-relaxed italic relative">
                          {(() => {
                            const isOwner = Boolean(
                              selectedUserProfile?.isYou ||
                              effTarget?.isYou ||
                              baseTarget?.isYou ||
                              (userProfile?.id && (selectedUserProfile?.id === userProfile.id || effTarget?.id === userProfile.id || baseTarget?.id === userProfile.id))
                            );
                            const promoterBio = (userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio;
                            if (isOwner) {
                              const savedUserBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
                              let b = '';
                              if (savedUserBio && savedUserBio !== promoterBio) {
                                b = savedUserBio;
                              } else if (effTarget?.bio && effTarget.bio !== promoterBio) {
                                b = effTarget.bio;
                              } else if ((userProfile as any)?.bio && (userProfile as any)?.bio !== promoterBio) {
                                b = (userProfile as any).bio;
                              } else if (profileBlurb && profileBlurb !== promoterBio) {
                                b = profileBlurb;
                              }
                              b = b.trim();
                              if (!b || (promoterBio && b === promoterBio)) {
                                const isTargetMiguel = isMiguelNameOrProfile(effTarget) || isMiguelNameOrProfile(baseTarget) || isMiguelNameOrProfile(selectedUserProfile) || isMiguelNameOrProfile(userProfile);
                                b = isTargetMiguel
                                  ? 'Extreme metal musician, archivist, and underground pit warrior.'
                                  : 'Extreme music enthusiast and underground supporter navigating the Nexus.';
                                try { localStorage.setItem('nexus_user_bio', b); } catch {}
                              }
                              return b ? `"${b}"` : '"Click edit to add your bio."';
                            }
                            let b = (fetchedProfileData?.bio || effTarget?.bio || baseTarget?.bio || '').trim();
                            if (promoterBio && b === promoterBio.trim()) {
                              b = '';
                            }
                            if (!b && (isMiguelNameOrProfile(effTarget) || isMiguelNameOrProfile(baseTarget) || isMiguelNameOrProfile(fetchedProfileData))) {
                              b = 'Extreme metal musician, archivist, and underground pit warrior.';
                            }
                            return b ? `"${b}"` : '"no bio written yet"';
                          })()}
                        </div>
                      </div>
                    )}

                    {/* Added Scene Profile Info Grid */}
                    {(() => {
                      const cleanLoc = formatLocationDisplay(effTarget);
                      const sceneRoleLabel =
                        effTarget?.role ||
                        (effTarget?.account_type === 'fan_only' ? 'Fan Listener' : 'Industry Pro');
                      const createdRaw = effTarget?.created_at || (isSelfTarget ? userProfile?.created_at : null);
                      let memberSinceLabel: string | null = null;
                      if (createdRaw) {
                        const dt = new Date(createdRaw);
                        if (!Number.isNaN(dt.getTime())) {
                          memberSinceLabel = dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                        }
                      }
                      const songLabel = (() => {
                        if (effTarget?.top_song_artist && effTarget?.top_song_title) {
                          return `${effTarget.top_song_artist} - ${effTarget.top_song_title}`;
                        }
                        if (effTarget?.top_song_title) return effTarget.top_song_title;
                        if (effTarget?.favoriteSong && effTarget.favoriteSong !== 'None Selected') {
                          return effTarget.favoriteSong;
                        }
                        if (isSelfTarget && profileTopSongArtist && profileTopSongTitle) {
                          return `${profileTopSongArtist} - ${profileTopSongTitle}`;
                        }
                        return '';
                      })();

                      const genrePreviewList = Array.from(
                        new Set([
                          ...(Array.isArray(effTarget?.genres) ? effTarget.genres : []),
                          ...(Array.isArray(effTarget?.genre_tags) ? effTarget.genre_tags : []),
                          ...(Array.isArray(effTarget?.fan_genres) ? effTarget.fan_genres : []),
                          ...(isSelfTarget ? selfMergedGenres : []),
                        ].filter(Boolean))
                      );

                      const bdayResolved = resolveEffectiveBirthdayProfile(
                        isSelfTarget ? { ...effTarget, ...userProfile } : effTarget,
                        userProfile
                      );
                      const birthdayLabel =
                        hasValidBirthday(bdayResolved) && bdayResolved.show_birthday_shoutout !== false
                          ? formatBirthdayMonthDay(bdayResolved.birthday_month, bdayResolved.birthday_day)
                          : null;

                      const detailItems: Array<{ label: string; value: string; icon: React.ReactNode }> = [];
                      if (cleanLoc && cleanLoc !== 'Global') {
                        detailItems.push({
                          label: 'Location',
                          value: cleanLoc,
                          icon: <MapPin className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }
                      if (sceneRoleLabel) {
                        detailItems.push({
                          label: 'Scene Role',
                          value: String(sceneRoleLabel),
                          icon: <Shield className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }
                      if (memberSinceLabel) {
                        detailItems.push({
                          label: 'Member Since',
                          value: memberSinceLabel,
                          icon: <Clock className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }
                      if (genrePreviewList.length > 0) {
                        detailItems.push({
                          label: 'Genres',
                          value:
                            genrePreviewList.length <= 2
                              ? genrePreviewList.join(' · ')
                              : `${genrePreviewList.slice(0, 2).join(' · ')} +${genrePreviewList.length - 2}`,
                          icon: <Tag className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }
                      if (songLabel) {
                        detailItems.push({
                          label: 'Top Anthem',
                          value: songLabel,
                          icon: <Music className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }
                      if (birthdayLabel) {
                        detailItems.push({
                          label: 'Birthday',
                          value: birthdayLabel,
                          icon: <Calendar className={`w-3 h-3 shrink-0 ${cardTheme.accentIconClass}`} />,
                        });
                      }

                      if (detailItems.length === 0) return null;

                      return (
                        <div className="mt-3 bg-[#0e1017] border border-white/[0.08] rounded-xl p-3">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono">
                              PROFILE INFO
                            </span>
                            {selectedUserProfile.isYou && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUserProfile(null);
                                  setLeftDrawerOpen?.(true);
                                  setDrawerCurrentView?.('profile');
                                }}
                                className="px-2 py-0.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-300 hover:text-white rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold"
                              >
                                <Pencil className="w-2.5 h-2.5" /> Edit Info
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {detailItems.map((item) => (
                              <div
                                key={item.label}
                                className="bg-[#090a0f]/80 border border-white/[0.05] rounded-lg px-2.5 py-2 min-w-0"
                              >
                                <div className="flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                                  {item.icon}
                                  <span className="truncate">{item.label}</span>
                                </div>
                                <div className="mt-0.5 text-[11px] font-semibold text-zinc-200 truncate">
                                  {item.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* DISCOGRAPHY & LINEUP SECTIONS (BANDS ONLY) / ASSOCIATED ENTITIES (INDUSTRY PROS & PERSONAL) */}
                {isBandProfile ? (() => {
                  const communityList = communityArchiveMatch?.discography || [];
                  const rawResolved = dbReleases.length > 0
                    ? dbReleases.map((dbRel: any) => {
                        const commRel = communityList.find(
                          (c: any) => c.id === dbRel.id || (c.title && dbRel.title && c.title.toLowerCase().trim() === dbRel.title.toLowerCase().trim())
                        );
                        if (!getReleaseCoverUrl(dbRel) && commRel) {
                          const cover = getReleaseCoverUrl(commRel);
                          return { ...dbRel, coverUrl: cover, cover_url: cover, coverImage: cover, cover_image: cover, image_url: cover };
                        }
                        return dbRel;
                      })
                    : communityList;

                  const filteredRawResolved = rawResolved.filter((r: any) => {
                    if (!r) return false;
                    const title = (r.title || '').toLowerCase().trim();
                    const year = String(r.year || r.release_year || r.release_date || r.date || '').trim();
                    if (title.includes('drug-induced psychosis') && (year === '2019' || r.id === 'rel-ve-2019')) return false;
                    return true;
                  });

                  const seenTitles = new Set<string>();
                  const uniqueResolvedDiscography: any[] = [];
                  for (const rel of filteredRawResolved) {
                    const normTitle = (rel.title || '').toLowerCase().trim();
                    if (normTitle && !seenTitles.has(normTitle)) {
                      seenTitles.add(normTitle);
                      uniqueResolvedDiscography.push(rel);
                    } else if (!normTitle) {
                      uniqueResolvedDiscography.push(rel);
                    }
                  }

                  const resolvedDiscography = [...uniqueResolvedDiscography].sort((a: any, b: any) => {
                    const parseY = (r: any) => {
                      const raw = r.year || r.release_year || r.release_date || r.date || '0';
                      const num = parseInt(String(raw).replace(/\D/g, ''), 10);
                      return isNaN(num) ? 0 : num;
                    };
                    return parseY(b) - parseY(a);
                  });

                  return (
                    <div className="space-y-6 text-left">
                      {/* Upcoming Shows Rotating Carousel (Directly above Official Discography; hidden when no upcoming shows) */}
                      {upcomingMatchedShows.length > 0 && (
                        <BandUpcomingShowsCarousel
                          upcomingShows={upcomingMatchedShows}
                          bandName={rawResolvedBandName || bData?.band_name || bData?.name || baseTarget?.name}
                          isModalOpen={showEventsModal}
                          onOpenShowCalendar={() => setShowEventsModal(true)}
                          onJumpToEvents={() => jumpToEventsTab('upcoming')}
                        />
                      )}

                      {/* Discography Section (Horizontal Scroll) */}
                      <div className="mt-4">
                        <div className="flex items-center justify-between mb-2 pb-1 border-b border-zinc-800/80">
                          <span className="text-[10px] font-mono font-black text-amber-300 uppercase tracking-widest flex items-center gap-1.5">
                            <Disc className="w-3.5 h-3.5 text-amber-400" />
                            Official Discography
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-semibold flex items-center gap-2">
                            {resolvedDiscography.length > 2 && (
                              <span className="text-[8px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400/90 border border-amber-500/25 tracking-widest">
                                AUTO-SCROLL
                              </span>
                            )}
                            <span>{resolvedDiscography.length} {resolvedDiscography.length === 1 ? 'Release' : 'Releases'}</span>
                          </span>
                        </div>

                        {resolvedDiscography.length === 0 ? (
                          <div className="border border-zinc-900/60 rounded-xl p-6 text-center space-y-2 bg-zinc-950/20">
                            <Disc className="w-6 h-6 text-zinc-600 mx-auto" />
                            <p className="text-[10px] text-zinc-400 font-mono font-bold uppercase tracking-wider">No Catalog Releases Published</p>
                            <p className="text-[9px] text-zinc-500 font-sans">The band has not added any detailed records to their discography yet.</p>
                          </div>
                        ) : (
                          <div
                            ref={discoScrollRef}
                            data-no-swipe-back="true"
                            onMouseEnter={() => { isDiscoPausedRef.current = true; }}
                            onMouseLeave={() => { isDiscoPausedRef.current = false; }}
                            onTouchStart={() => {
                              if (discoTouchResumeTimerRef.current) clearTimeout(discoTouchResumeTimerRef.current);
                              isDiscoPausedRef.current = true;
                            }}
                            onTouchEnd={() => {
                              if (discoTouchResumeTimerRef.current) clearTimeout(discoTouchResumeTimerRef.current);
                              discoTouchResumeTimerRef.current = setTimeout(() => {
                                isDiscoPausedRef.current = false;
                              }, 2200);
                            }}
                            className="flex gap-3 overflow-x-auto pb-3 pt-1 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent snap-x snap-mandatory"
                          >
                            {resolvedDiscography.map((release: any, rIdx: number) => {
                              const coverSrc = getReleaseCoverUrl(release);
                              return (
                                <div
                                  key={release.id ? `disco-${release.id}-${rIdx}` : `disco-${rIdx}`}
                                  onClick={() => setSelectedRelease(release)}
                                  className="w-[145px] shrink-0 bg-gradient-to-br from-zinc-900 to-zinc-950 border border-zinc-850 hover:border-amber-500/40 rounded-xl p-2.5 transition-all duration-200 cursor-pointer group snap-start shadow-md hover:shadow-amber-950/15"
                                >
                                  <div className="aspect-square w-full rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden relative mb-2 flex items-center justify-center">
                                    {coverSrc ? (
                                      <img
                                        src={coverSrc}
                                        alt={release.title}
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          const target = e.currentTarget;
                                          const master = findMasterReleaseCover(release.title, fetchedBandData?.name || targetProfile?.name);
                                          if (master && target.src !== master) {
                                            target.src = master;
                                            target.style.display = 'block';
                                          } else {
                                            target.style.display = 'none';
                                          }
                                        }}
                                      />
                                    ) : (
                                      <Disc className="w-7 h-7 text-zinc-600 group-hover:text-amber-400 transition-colors" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <h4
                                      className="text-[11px] leading-[1.25] font-black text-white line-clamp-2 min-h-[27px] font-display group-hover:text-amber-300 transition-colors uppercase tracking-tight"
                                      title={release.title}
                                    >
                                      {release.title}
                                    </h4>
                                    <div className="flex items-center justify-between mt-1.5 text-[9px] font-mono text-zinc-400">
                                      <span className="uppercase tracking-wider text-[8px] bg-amber-500/10 text-amber-400 px-1.5 py-0.2 rounded border border-amber-500/20">
                                        {release.type || 'LP'}
                                      </span>
                                      <span>{resolveAuthenticReleaseYear(release) || release.year || '2024'}</span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Band Lineup Section */}
                      {hasLineup && isBandProfile && (
                        <div className="mt-4 text-left">
                          <div className="flex items-center justify-between gap-2 mb-2 pb-1 border-b border-zinc-800/80">
                            <span className="text-[10px] font-mono font-black text-amber-300 uppercase tracking-widest flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-amber-400" />
                              Band Lineup &amp; Musician Roster ({displayLineup.length})
                            </span>
                            {isBandOwnerOrAdmin && pendingLineupClaimsForBand.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => openBandClaimForSlot(null)}
                                className="text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition-colors cursor-pointer"
                              >
                                Review Claims ({pendingLineupClaimsForBand.length})
                              </button>
                            ) : (
                              displayLineup.some((m: any) => !matchLineupMemberToProfile(m) && !isLineupMemberClaimed(m)) && (
                                <button
                                  type="button"
                                  onClick={() => openBandClaimForSlot(null)}
                                  className="text-[9px] font-mono font-bold uppercase text-emerald-400/90 hover:text-emerald-300 transition-colors cursor-pointer"
                                >
                                  Claim Slot →
                                </button>
                              )
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                            {displayLineup.map((mem: any, mIdx: number) => {
                              const matchedProf = matchLineupMemberToProfile(mem);
                              const isClaimed = Boolean(matchedProf || isLineupMemberClaimed(mem));
                              const avatarUrl = resolveLineupMemberAvatar(mem, matchedProf);

                              const initials = mem.name
                                ? mem.name
                                    .split(' ')
                                    .map((n: string) => n[0])
                                    .join('')
                                    .slice(0, 2)
                                    .toUpperCase()
                                : '?';
                              return (
                                <div
                                  key={mem.id ? `roster-${mem.id}-${mIdx}` : `roster-${mIdx}-${mem.name || 'member'}`}
                                  onClick={() => {
                                    if (matchedProf) {
                                      handleLineupMemberClick(mem);
                                    } else {
                                      openBandClaimForSlot({
                                        id: mem.id || null,
                                        index: mIdx,
                                        name: mem.name || null,
                                      });
                                    }
                                  }}
                                  title={
                                    isClaimed
                                      ? `View ${mem.name}'s profile`
                                      : `Are you ${mem.name}? Click to claim this roster slot`
                                  }
                                  className={`p-1.5 sm:p-2 bg-gradient-to-r from-zinc-900/90 to-zinc-950 border transition-all relative overflow-hidden flex items-center gap-1.5 sm:gap-2.5 shadow-md cursor-pointer group ${
                                    isClaimed
                                      ? 'border-emerald-500/35 hover:border-emerald-400/75 hover:shadow-emerald-950/25 hover:scale-[1.01]'
                                      : 'border-zinc-800/80 hover:border-emerald-500/40'
                                  } rounded-lg sm:rounded-xl`}
                                >
                                  {/* Avatar image with initials fallback */}
                                  <div className={`relative w-7 h-7 sm:w-9 sm:h-9 rounded-md sm:rounded-lg bg-zinc-950 border overflow-hidden shrink-0 transition-colors shadow-inner flex items-center justify-center font-mono text-[10px] sm:text-xs font-black ${
                                    isClaimed
                                      ? 'border-emerald-500/45 text-emerald-400 group-hover:border-emerald-400'
                                      : 'border-zinc-700/80 text-zinc-300 group-hover:border-emerald-500/40'
                                  }`}>
                                    <span>{initials}</span>
                                    {avatarUrl && (
                                      <img
                                        src={avatarUrl}
                                        alt={mem.name}
                                        className="absolute inset-0 w-full h-full object-cover rounded-md sm:rounded-lg"
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          e.currentTarget.onerror = null;
                                          e.currentTarget.style.display = 'none';
                                        }}
                                      />
                                    )}
                                  </div>

                                  {/* Info */}
                                  <div className="min-w-0 flex-1">
                                    {/* Hide status pill on unclaimed Fan-Curated Archive roster slots; never stamp active musicians as INACTIVE */}
                                    {(isClaimed || !isUnclaimedArchiveCard) && (
                                      <div className="flex items-center gap-1">
                                        <span className={`text-[7px] sm:text-[8px] font-mono font-black uppercase px-1 sm:px-1.5 py-0.2 rounded border ${
                                          isClaimed
                                            ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                                            : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-400 group-hover:border-emerald-500/40 group-hover:text-emerald-300'
                                        }`}>
                                          {isClaimed ? '⚡ Verified' : 'Unclaimed'}
                                        </span>
                                      </div>
                                    )}
                                    <h5 className={`text-[10.5px] sm:text-xs font-black truncate tracking-tight ${
                                      isClaimed || !isUnclaimedArchiveCard ? 'mt-0.5' : ''
                                    } font-display ${
                                      isClaimed ? 'text-white group-hover:text-emerald-300' : 'text-zinc-100 group-hover:text-emerald-300'
                                    }`}>
                                      {mem.name}
                                    </h5>
                                    <p className="text-[8px] sm:text-[9px] font-mono text-zinc-400 truncate leading-tight">
                                      {mem.role || 'Member'}
                                    </p>
                                  </div>

                                  {/* Arrow */}
                                  <div className="shrink-0 pr-0.5 sm:pr-1 text-zinc-500 group-hover:text-emerald-300 transition-colors text-[10px] sm:text-xs font-bold hidden xs:block sm:block">
                                    →
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })() : (() => {
                  const isTargetSelf = Boolean(
                    effTarget?.isYou ||
                    baseTarget?.isYou ||
                    selectedUserProfile?.isYou ||
                    (userProfile?.id && effTarget?.id && String(effTarget.id).toLowerCase() === String(userProfile.id).toLowerCase()) ||
                    (userProfile?.id && baseTarget?.id && String(baseTarget.id).toLowerCase() === String(userProfile.id).toLowerCase()) ||
                    (userProfile?.email && effTarget?.email && String(effTarget.email).toLowerCase() === String(userProfile.email).toLowerCase()) ||
                    (userProfile?.email && baseTarget?.email && String(baseTarget.email).toLowerCase() === String(userProfile.email).toLowerCase())
                  );
                  const registeredWorkspaces = isTargetSelf
                    ? (userProfile?.registered_workspaces || effTarget?.registered_workspaces || effTarget?.workspaces || [])
                    : (effTarget?.registered_workspaces || effTarget?.workspaces || []);

                  const hasWorkspaceType = (type: string) => {
                    if (!registeredWorkspaces || !Array.isArray(registeredWorkspaces)) return false;
                    const targetType = type.toLowerCase();
                    return registeredWorkspaces.some((w: any) => {
                      if (!w) return false;
                      if (typeof w === 'string') return w.toLowerCase() === targetType;
                      if (typeof w === 'object' && w.type) return w.type.toLowerCase() === targetType;
                      return false;
                    });
                  };
                  
                  const bandWsRef = Array.isArray(registeredWorkspaces) 
                    ? registeredWorkspaces.find((w: any) => (typeof w === 'object' && w?.type?.toLowerCase() === 'band') || (typeof w === 'string' && w.toLowerCase() === 'band')) 
                    : null;
                  const promoterWsRef = Array.isArray(registeredWorkspaces) 
                    ? registeredWorkspaces.find((w: any) => (typeof w === 'object' && w?.type?.toLowerCase() === 'promoter') || (typeof w === 'string' && w.toLowerCase() === 'promoter')) 
                    : null;
                  const creativeWsRef = Array.isArray(registeredWorkspaces) 
                    ? registeredWorkspaces.find((w: any) => (typeof w === 'object' && w?.type?.toLowerCase() === 'creative') || (typeof w === 'string' && w.toLowerCase() === 'creative')) 
                    : null;
                  const labelWsRef = Array.isArray(registeredWorkspaces) 
                    ? registeredWorkspaces.find((w: any) => (typeof w === 'object' && w?.type?.toLowerCase() === 'label') || (typeof w === 'string' && w.toLowerCase() === 'label')) 
                    : null;

                  const entities: Array<{
                    key: string;
                    icon: string;
                    badgeClass: string;
                    borderHoverClass: string;
                    typeLabel: string;
                    name: string;
                    logo: string;
                    subtitle: string;
                    onClick: () => void;
                  }> = [];

                  // 1. BAND / ARTIST WORKSPACE
                  const isCurrentProfileBand = Boolean(
                    effTarget?.type === 'band' || 
                    effTarget?.isBandProfile || 
                    effTarget?.account_type === 'band' ||
                    (targetRole && targetRole.toLowerCase() === 'band')
                  );

                  const isEffTargetMiguel = (isTargetSelf && isMiguelNameOrProfile(userProfile)) || (!isTargetSelf && (isMiguelNameOrProfile(effTarget) || isMiguelNameOrProfile(baseTarget) || isMiguelNameOrProfile(selectedUserProfile)));
                  const targetAccTypeLower = String(effTarget?.account_type || baseTarget?.account_type || '').toLowerCase();
                  const isTargetFanAccount = (targetAccTypeLower === 'fan' || targetAccTypeLower === 'fan_only' || targetAccTypeLower === 'listener') && effTarget?.is_pro !== true;
                  const cleanNonMiguelPromoterName = (val: any) => {
                    const s = typeof val === 'string' ? val.trim() : '';
                    if (!s) return '';
                    if (!isEffTargetMiguel && s.toLowerCase() === 'nexus live productions') return '';
                    return s;
                  };
                  const cleanNonMiguelCreativeName = (val: any) => {
                    const s = typeof val === 'string' ? val.trim() : '';
                    if (!s) return '';
                    if (!isEffTargetMiguel && s.toLowerCase() === 'vortex graphics') return '';
                    return s;
                  };

                  const rawTargetBandId =
                    effTarget?.band_id ||
                    (isTargetSelf ? userProfile?.band_id : null) ||
                    (isEffTargetMiguel ? 'cbddb810-259b-4230-9968-3d402dfdb872' : null);
                  const targetBandId = rawTargetBandId && String(rawTargetBandId) !== String(effTarget?.id || '') ? rawTargetBandId : null;

                  const targetBandNameDirect = (
                    effTarget?.band_name ||
                    effTarget?.bandName ||
                    selectedUserProfile?.band_name ||
                    selectedUserProfile?.bandName ||
                    baseTarget?.band_name ||
                    baseTarget?.bandName ||
                    (isTargetSelf ? (userProfile?.band_name || userProfile?.bandName) : null) ||
                    ''
                  ).trim();

                  const targetFullName = (
                    effTarget?.full_name ||
                    effTarget?.name ||
                    effTarget?.display_name ||
                    selectedUserProfile?.full_name ||
                    selectedUserProfile?.name ||
                    baseTarget?.full_name ||
                    baseTarget?.name ||
                    (isTargetSelf ? (userProfile?.full_name || userProfile?.name || userProfile?.display_name) : null) ||
                    ''
                  ).trim();

                  let matchingBandProfile: any = null;

                  if (isEffTargetMiguel) {
                    matchingBandProfile = Array.isArray(allProfiles) ? allProfiles.find((p: any) => {
                      const isBandType = p.type === 'band' || p.isBandProfile || p.category === 'bands' || (p.role && p.role.toLowerCase() === 'band') || (p.portalRole && p.portalRole.toLowerCase() === 'band');
                      if (!isBandType) return false;
                      const pId = String(p.id || '').toLowerCase().trim();
                      const rawId = String(p.raw_id || p.band_id || '').toLowerCase().trim();
                      const cleanName = (p.name || p.band_name || '').toLowerCase().trim();
                      return pId === 'cbddb810-259b-4230-9968-3d402dfdb872' || pId === 'real-b-cbddb810-259b-4230-9968-3d402dfdb872' || rawId === 'cbddb810-259b-4230-9968-3d402dfdb872' || cleanName === 'virulent excision';
                    }) : null;
                  } else if (targetBandNameDirect) {
                    const commBand = communityBandManager.findByName(targetBandNameDirect) || communityBandManager.findMatch(targetBandNameDirect);
                    if (commBand) {
                      matchingBandProfile = commBand;
                    } else if (Array.isArray(allProfiles)) {
                      matchingBandProfile = allProfiles.find((p: any) => {
                        const isBandType = p.type === 'band' || p.isBandProfile || p.category === 'bands' || (p.role && p.role.toLowerCase() === 'band') || (p.portalRole && p.portalRole.toLowerCase() === 'band');
                        if (!isBandType) return false;
                        return (p.name?.toLowerCase() === targetBandNameDirect.toLowerCase() || p.band_name?.toLowerCase() === targetBandNameDirect.toLowerCase());
                      });
                    }
                  } else if (targetBandId) {
                    const commBand = communityBandManager.getById(targetBandId);
                    if (commBand) {
                      matchingBandProfile = commBand;
                    } else if (Array.isArray(allProfiles)) {
                      matchingBandProfile = allProfiles.find((p: any) => {
                        const isBandType = p.type === 'band' || p.isBandProfile || p.category === 'bands' || (p.role && p.role.toLowerCase() === 'band') || (p.portalRole && p.portalRole.toLowerCase() === 'band');
                        if (!isBandType) return false;
                        return p.id === targetBandId || p.band_id === targetBandId || p.id === `real-b-${targetBandId}`;
                      });
                    }
                  } else if (typeof bandWsRef === 'object' && bandWsRef?.name) {
                    const commBand = communityBandManager.findByName(bandWsRef.name) || communityBandManager.findMatch(bandWsRef.name);
                    if (commBand) {
                      matchingBandProfile = commBand;
                    } else if (Array.isArray(allProfiles)) {
                      matchingBandProfile = allProfiles.find((p: any) => (p.type === 'band' || p.isBandProfile || p.category === 'bands' || p.role === 'Band') && p.name?.toLowerCase() === bandWsRef.name.toLowerCase());
                    }
                  }

                  // Only apply verified email/account band overrides for confirmed members (no unconfirmed name-based auto-assignment)
                  if (!matchingBandProfile && !isEffTargetMiguel) {
                    const targetEmailLower = (effTarget?.email || baseTarget?.email || selectedUserProfile?.email || (isTargetSelf ? userProfile?.email : '') || '').toLowerCase();
                    if (targetEmailLower.includes('exposedentrails')) {
                      matchingBandProfile = communityBandManager.findByName('Cordyceps');
                    } else if (targetEmailLower.includes('wirstrom84')) {
                      matchingBandProfile = communityBandManager.findByName('Cranial Impalement');
                    }
                  }

                  let localSavedBand: any = null;
                  if (isTargetSelf && targetBandId) {
                    try {
                      const regRaw = localStorage.getItem('nexus_registered_bands');
                      if (regRaw) {
                        const reg = JSON.parse(regRaw);
                        if (Array.isArray(reg)) {
                          localSavedBand = reg.find((b: any) => String(b?.id || '').trim().toLowerCase() === String(targetBandId).trim().toLowerCase()) || null;
                        }
                      }
                    } catch (e) {}
                  }

                  const lbd = matchingBandProfile || (
                    isTargetSelf && (userProfile?.band_name || (userProfile?.band_id && String(userProfile.band_id) !== String(userProfile?.id || ''))) ? (
                      (typeof fetchedBandData !== 'undefined' && fetchedBandData && (!targetBandId || String(fetchedBandData.id || '').trim().toLowerCase() === String(targetBandId).trim().toLowerCase()))
                        ? fetchedBandData
                        : localSavedBand
                    ) : null
                  );

                  let rawBandName = isEffTargetMiguel
                    ? 'Virulent Excision'
                    : (
                      matchingBandProfile?.name ||
                      matchingBandProfile?.band_name ||
                      targetBandNameDirect ||
                      lbd?.band_name ||
                      lbd?.name ||
                      (isTargetSelf ? (localSavedBand?.name || userProfile?.band_name || userProfile?.bandName) : null) ||
                      (typeof bandWsRef === 'object' && bandWsRef?.name ? bandWsRef.name : null) ||
                      null
                    );

                  const hasBandWorkspace = (
                    isEffTargetMiguel ||
                    Boolean(matchingBandProfile) ||
                    Boolean(targetBandNameDirect) ||
                    Boolean(targetBandId) ||
                    (typeof bandWsRef === 'object' && Boolean(bandWsRef?.name)) ||
                    (isTargetSelf && Boolean(userProfile?.band_name || (userProfile?.band_id && String(userProfile.band_id) !== String(userProfile?.id || ''))))
                  ) && Boolean(rawBandName) && String(rawBandName).trim() !== '';

                   const hasBand = !isCurrentProfileBand && hasBandWorkspace;

                   const promoterRefLogo = effTarget?.promoter_logo || effTarget?.promoter_metadata?.logo_url || (isTargetSelf ? (userProfile?.promoter_logo || userProfile?.promoter_metadata?.logo_url) : null) || (isTargetSelf && typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_logo') : null);

                   const isLogoPromoterLogo = (candidateLogo?: string | null) => {
                     if (!candidateLogo) return false;
                     if (promoterRefLogo && candidateLogo === promoterRefLogo) return true;
                     if (effTarget?.promoter_logo && candidateLogo === effTarget.promoter_logo) return true;
                     if (effTarget?.promoter_metadata?.logo_url && candidateLogo === effTarget.promoter_metadata.logo_url) return true;
                     if (isTargetSelf && userProfile?.promoter_logo && candidateLogo === userProfile.promoter_logo) return true;
                     if (isTargetSelf && userProfile?.promoter_metadata?.logo_url && candidateLogo === userProfile.promoter_metadata.logo_url) return true;
                     if (isTargetSelf && typeof window !== 'undefined' && localStorage.getItem('nexus_promoter_logo') === candidateLogo) return true;
                     return false;
                   };

                   const isPersonalOrOtherAvatar = (candidateLogo?: string | null) => {
                     if (!candidateLogo) return false;
                     if (effTarget?.avatar && candidateLogo === effTarget.avatar) return true;
                     if (effTarget?.avatar_url && candidateLogo === effTarget.avatar_url) return true;
                     if (baseTarget?.avatar && candidateLogo === baseTarget.avatar) return true;
                     if (baseTarget?.avatar_url && candidateLogo === baseTarget.avatar_url) return true;
                     if (selectedUserProfile?.avatar && candidateLogo === selectedUserProfile.avatar) return true;
                     if (selectedUserProfile?.avatar_url && candidateLogo === selectedUserProfile.avatar_url) return true;
                     if (isTargetSelf && userProfile?.avatar && candidateLogo === userProfile.avatar) return true;
                     if (isTargetSelf && userProfile?.avatar_url && candidateLogo === userProfile.avatar_url) return true;
                     if (isTargetSelf && userProfile?.creative_avatar && candidateLogo === userProfile.creative_avatar) return true;
                     if (isTargetSelf && userProfile?.label_avatar && candidateLogo === userProfile.label_avatar) return true;
                     if (isTargetSelf && typeof window !== 'undefined' && localStorage.getItem('nexus_user_avatar') === candidateLogo) return true;
                     if (isTargetSelf && typeof window !== 'undefined' && localStorage.getItem('nexus_creative_avatar') === candidateLogo) return true;
                     if (isTargetSelf && typeof window !== 'undefined' && localStorage.getItem('nexus_label_avatar') === candidateLogo) return true;
                     return false;
                   };

                   const isValidBandLogo = (candidateLogo?: string | null) => {
                     if (!isValidBandImageUrl(candidateLogo, false)) return false;
                     if ((candidateLogo as string).includes('default') || (candidateLogo as string).includes('photo-')) return false;
                     if (isLogoPromoterLogo(candidateLogo)) return false;
                     if (isPersonalOrOtherAvatar(candidateLogo)) return false;
                     return true;
                   };

                   if (hasBand) {
                    const normalizedRawBandName = typeof rawBandName === 'string' ? rawBandName.trim().toLowerCase() : '';
                    const isVeOverride = normalizedRawBandName === 'virulent excision' || (isEffTargetMiguel && (!normalizedRawBandName || normalizedRawBandName === 'band' || normalizedRawBandName === 'band / artist'));
                    const name = isVeOverride ? 'Virulent Excision' : String(rawBandName).trim();
                    const isVirulentExcision = name.toLowerCase() === 'virulent excision' || isVeOverride;
                    const veLogo = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396';
                    const veBanner = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_1787467851123.jpg?t=1787467851123';
                    const commBandFallback = !isVirulentExcision ? (communityBandManager.findByName(name) || communityBandManager.findMatch(name)) : null;
                    const resolvedCardBandId = isVirulentExcision
                      ? 'cbddb810-259b-4230-9968-3d402dfdb872'
                      : (matchingBandProfile?.id || targetBandId || lbd?.id || '');
                    const userPrimaryMatchesCardBand = Boolean(
                      isTargetSelf &&
                      userProfile?.band_id &&
                      resolvedCardBandId &&
                      String(userProfile.band_id).trim().toLowerCase() === String(resolvedCardBandId).trim().toLowerCase()
                    );

                    const savedCoreBandLogo = (typeof window !== 'undefined' && resolvedCardBandId) ? (
                      localStorage.getItem(`nexus_core_band_logo_${resolvedCardBandId}`)
                    ) : null;

                    const candidateBandLogo = (
                      (!isVirulentExcision && matchingBandProfile?.logo_url && isValidBandLogo(matchingBandProfile.logo_url) ? matchingBandProfile.logo_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar_url && isValidBandLogo(matchingBandProfile.avatar_url) ? matchingBandProfile.avatar_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar && isValidBandLogo(matchingBandProfile.avatar) ? matchingBandProfile.avatar : null) ||
                      (lbd?.logo_url && isValidBandLogo(lbd.logo_url) ? lbd.logo_url : null) ||
                      (lbd?.avatar_url && isValidBandLogo(lbd.avatar_url) ? lbd.avatar_url : null) ||
                      (lbd?.avatar && isValidBandLogo(lbd.avatar) ? lbd.avatar : null) ||
                      (savedCoreBandLogo && isValidBandLogo(savedCoreBandLogo) ? savedCoreBandLogo : null) ||
                      (userPrimaryMatchesCardBand && userProfile?.band_logo && isValidBandLogo(userProfile.band_logo) ? userProfile.band_logo : null) ||
                      (userPrimaryMatchesCardBand && userProfile?.band_metadata?.logo_url && isValidBandLogo(userProfile.band_metadata.logo_url) ? userProfile.band_metadata.logo_url : null) ||
                      (isTargetSelf && localSavedBand?.logo_url && isValidBandLogo(localSavedBand.logo_url) ? localSavedBand.logo_url : null) ||
                      (commBandFallback?.logo_url && isValidBandLogo(commBandFallback.logo_url) ? commBandFallback.logo_url : null) ||
                      (commBandFallback?.avatar_url && isValidBandLogo(commBandFallback.avatar_url) ? commBandFallback.avatar_url : null) ||
                      (isGorgasmBand(name) ? GORGASM_OFFICIAL_LOGO : null) ||
                      null
                    );

                    const logo = isVirulentExcision
                      ? ((candidateBandLogo && isValidBandLogo(candidateBandLogo) && (candidateBandLogo.includes('band-logo') || candidateBandLogo.includes('cbddb810') || candidateBandLogo.includes('virulent'))) ? candidateBandLogo : veLogo)
                      : (candidateBandLogo || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=300');
                    const subtitle = (matchingBandProfile?.micro_genres && Array.isArray(matchingBandProfile.micro_genres) && matchingBandProfile.micro_genres.length > 0)
                      ? matchingBandProfile.micro_genres.filter((g: any) => typeof g === 'string' && !g.includes('•')).join(' • ') || matchingBandProfile.micro_genres.join(' • ')
                      : (matchingBandProfile?.genre || (Array.isArray(lbd?.micro_genres) && lbd.micro_genres.length > 0 ? lbd.micro_genres.join(' • ') : (lbd?.genre || 'Metal / Hardcore')));

                    entities.push({
                      key: 'band',
                      icon: '🎸',
                      badgeClass: 'bg-purple-950/80 border border-purple-500/50 text-purple-300',
                      borderHoverClass: 'hover:border-purple-400/80',
                      typeLabel: 'Band',
                      name,
                      logo,
                      subtitle,
                      onClick: () => {
                        const targetBandProfile = matchingBandProfile || lbd;

                        const bandProfileObj = {
                          ...(isVirulentExcision ? {} : (targetBandProfile || {})),
                          id: isVirulentExcision ? 'cbddb810-259b-4230-9968-3d402dfdb872' : (targetBandProfile?.id || targetBandId || `band_${effTarget?.id || Date.now()}`),
                          name,
                          band_name: name,
                          bandName: name,
                          type: 'band',
                          role: 'Band',
                          portalRole: 'band',
                          account_type: 'band',
                          isBandProfile: true,
                          isPersonal: false,
                          avatar: logo,
                          avatar_url: logo,
                          banner: isVirulentExcision ? veBanner : (matchingBandProfile?.cover_url || matchingBandProfile?.banner_url || lbd?.cover_url || lbd?.banner_url || targetBandProfile?.banner_url || effTarget.banner_url),
                          banner_url: isVirulentExcision ? veBanner : (matchingBandProfile?.cover_url || matchingBandProfile?.banner_url || lbd?.cover_url || lbd?.banner_url || targetBandProfile?.banner_url || effTarget.banner_url),
                          cover_url: isVirulentExcision ? veBanner : (matchingBandProfile?.cover_url || lbd?.cover_url || targetBandProfile?.cover_url),
                          logo_url: logo,
                          genre: matchingBandProfile?.genre || lbd?.genre || (isVirulentExcision ? 'Brutal Death Metal' : subtitle),
                          micro_genres: (Array.isArray(matchingBandProfile?.micro_genres) && matchingBandProfile.micro_genres.length > 0)
                            ? matchingBandProfile.micro_genres
                            : (Array.isArray(lbd?.micro_genres) && lbd.micro_genres.length > 0)
                              ? lbd.micro_genres
                              : (Array.isArray(targetBandProfile?.micro_genres) && targetBandProfile.micro_genres.length > 0)
                                ? targetBandProfile.micro_genres
                                : (isVirulentExcision ? ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'] : ['Brutal Death Metal']),
                          subgenres: undefined,
                          genre_tags: undefined,
                          homebase: lbd?.homebase || targetBandProfile?.homebase || effTarget.homebase || (isVirulentExcision ? 'Denison, TX, USA' : 'Global Scene'),
                          city: lbd?.city || targetBandProfile?.city || (isVirulentExcision ? 'Denison' : undefined),
                          state_province: lbd?.state_province || targetBandProfile?.state_province || (isVirulentExcision ? 'TX' : undefined),
                          country: lbd?.country || targetBandProfile?.country || (isVirulentExcision ? 'USA' : undefined),
                          custom_slug: lbd?.custom_slug || targetBandProfile?.custom_slug || (isVirulentExcision ? 'virulent-excision' : undefined),
                          handle: (lbd?.custom_slug || targetBandProfile?.custom_slug)
                            ? `@${lbd?.custom_slug || targetBandProfile?.custom_slug}`
                            : (isVirulentExcision ? '@virulent-excision' : undefined),
                          console_handle: (lbd?.custom_slug || targetBandProfile?.custom_slug)
                            ? `@${lbd?.custom_slug || targetBandProfile?.custom_slug}`
                            : (isVirulentExcision ? '@virulent-excision' : undefined),
                          record_label: lbd?.record_label || targetBandProfile?.record_label || (isVirulentExcision ? 'Comatose Music' : undefined),
                          label: lbd?.record_label || targetBandProfile?.record_label || (isVirulentExcision ? 'Comatose Music' : undefined),
                          metal_archives_url: lbd?.metal_archives_url || targetBandProfile?.metal_archives_url || (isVirulentExcision ? 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437' : undefined),
                          bio: (lbd && Object.prototype.hasOwnProperty.call(lbd, 'bio') && lbd.bio !== undefined && lbd.bio !== null)
                            ? lbd.bio
                            : (targetBandProfile && Object.prototype.hasOwnProperty.call(targetBandProfile, 'bio') && targetBandProfile.bio !== undefined && targetBandProfile.bio !== null)
                              ? targetBandProfile.bio
                              : (lbd?.description || (isVirulentExcision ? 'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam. Driven by themes of biological reconfiguration and systemic depopulation, the project stands as an uncompromising, heavy-hitting soundtrack to humanity’s extinction..' : `Official Nexus Artist Profile for ${name}.`))
                        };
                        setSelectedUserProfile(bandProfileObj);
                      }
                    });
                  }

                  // 2. PROMOTER WORKSPACE
                  const isCurrentProfilePromoter = Boolean(
                    effTarget?.type === 'promoter' || 
                    effTarget?.account_type === 'promoter' ||
                    (targetRole && targetRole.toLowerCase() === 'promoter')
                  );

                  const rawMatchingPromoterProfile = Array.isArray(allProfiles) ? allProfiles.find((p: any) => {
                    const isPromoterType = p.type === 'promoter' || p.role === 'Promoter' || p.category === 'venues' || p.account_type === 'promoter';
                    if (!isPromoterType) return false;
                    if (effTarget.promoter_id && String(effTarget.promoter_id) !== String(effTarget.id || '') && (p.id === effTarget.promoter_id || p.promoter_id === effTarget.promoter_id)) return true;
                    if (effTarget.id && (p.user_id === effTarget.id || p.owner_id === effTarget.id)) return true;
                    if (typeof promoterWsRef === 'object' && promoterWsRef?.workspace_id && (p.id === promoterWsRef.workspace_id || p.promoter_id === promoterWsRef.workspace_id)) return true;
                    return false;
                  }) : null;
                  const matchingPromoterProfile = rawMatchingPromoterProfile && (
                    isEffTargetMiguel ||
                    cleanNonMiguelPromoterName(rawMatchingPromoterProfile.brand_name || rawMatchingPromoterProfile.promoter_name || rawMatchingPromoterProfile.agency_name || rawMatchingPromoterProfile.name) !== ''
                  ) ? rawMatchingPromoterProfile : null;

                  const confirmedPromoterId = effTarget.promoter_id && String(effTarget.promoter_id) !== String(effTarget.id || '') ? effTarget.promoter_id : null;
                  const rawPromoterName = 
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.brand_name) ||
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.promoter_name) || 
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.promoterName) || 
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.agency_name) || 
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.company_name) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_agency) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_brand) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_name) || 
                    cleanNonMiguelPromoterName(effTarget.promoterName) || 
                    cleanNonMiguelPromoterName(effTarget.agency_name) || 
                    cleanNonMiguelPromoterName(effTarget.company_name) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_metadata?.brand_name) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_metadata?.agency_name) ||
                    cleanNonMiguelPromoterName(effTarget.promoter_metadata?.promoter_name) ||
                    (isTargetSelf ? (cleanNonMiguelPromoterName(userProfile?.promoter_metadata?.brand_name) || cleanNonMiguelPromoterName(userProfile?.promoter_metadata?.agency_name) || cleanNonMiguelPromoterName(userProfile?.promoter_agency) || cleanNonMiguelPromoterName(userProfile?.promoter_brand) || cleanNonMiguelPromoterName(userProfile?.promoter_name)) : '') ||
                    (typeof promoterWsRef === 'object' && promoterWsRef?.name ? cleanNonMiguelPromoterName(promoterWsRef.name) : '') ||
                    cleanNonMiguelPromoterName(matchingPromoterProfile?.name) ||
                    (isEffTargetMiguel ? 'Nexus Live Productions' : '');

                  const hasPromoterWorkspace = (
                    isEffTargetMiguel ||
                    Boolean(matchingPromoterProfile) ||
                    (!isTargetFanAccount && (
                      hasWorkspaceType('promoter') ||
                      Boolean(confirmedPromoterId) ||
                      Boolean(cleanNonMiguelPromoterName(effTarget.agency_name || effTarget.promoter_name || effTarget.promoter_agency || effTarget.promoter_brand || effTarget.promoter_metadata?.brand_name || effTarget.promoter_metadata?.agency_name))
                    ))
                  ) && Boolean(rawPromoterName) && String(rawPromoterName).trim() !== '';

                  const hasPromoter = !isCurrentProfilePromoter && hasPromoterWorkspace;

                  if (hasPromoter) {
                    const name = String(rawPromoterName).trim();
                    const logo = 
                      (isTargetSelf && typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_logo') : null) || 
                      matchingPromoterProfile?.promoter_logo || 
                      (matchingPromoterProfile?.logo_url && !matchingPromoterProfile.logo_url.includes('unsplash') && (!isTargetSelf || matchingPromoterProfile.logo_url !== userProfile?.avatar_url) ? matchingPromoterProfile.logo_url : null) || 
                      effTarget?.promoter_logo || 
                      effTarget?.promoter_metadata?.logo_url || 
                      (isTargetSelf ? (userProfile?.promoter_logo || userProfile?.promoter_metadata?.logo_url) : null) || 
                      resolvePromoterLogo(effTarget);
                    const rawSub = effTarget?.promoter_metadata?.region || effTarget?.target_region || (isTargetSelf ? (userProfile?.promoter_metadata?.region || userProfile?.target_region) : null) || effTarget.venue || effTarget.location || 'Promoter & Venue Booking';
                    const subtitle = rawSub && rawSub !== 'Promoter & Venue Booking' ? (formatCleanLocation(rawSub) || rawSub) : rawSub;

                    entities.push({
                      key: 'promoter',
                      icon: '🎪',
                      badgeClass: 'bg-emerald-950/80 border border-emerald-500/50 text-emerald-300',
                      borderHoverClass: 'hover:border-emerald-400/80',
                      typeLabel: 'Promoter',
                      name,
                      logo,
                      subtitle,
                      onClick: () => {
                        const promMeta = effTarget?.promoter_metadata || (isTargetSelf ? (userProfile as any)?.promoter_metadata : null) || {};
                        const resolvedPromId = confirmedPromoterId || (typeof promoterWsRef === 'object' && promoterWsRef?.id) || promMeta?.id || promMeta?.promoter_id || undefined;
                        const promoterProfileObj = {
                          id: resolvedPromId || `promoter_${effTarget.id || Date.now()}`,
                          ...(resolvedPromId ? { promoter_id: resolvedPromId } : {}),
                          user_id: effTarget?.user_id || effTarget?.id || (isTargetSelf ? userProfile?.id : undefined),
                          email: effTarget?.email || (isTargetSelf ? userProfile?.email : ''),
                          name,
                          agency_name: name,
                          promoter_agency: name,
                          promoter_brand: name,
                          promoter_name: name,
                          brand_name: name,
                          entity_name: name,
                          type: 'promoter',
                          role: 'Promoter',
                          portalRole: 'promoter',
                          workspace_type: 'promoter',
                          account_type: 'promoter',
                          isPersonal: false,
                          isBandProfile: false,
                          isBand: false,
                          isIndustryProPersonal: false,
                          isPromoterProfile: true,
                          is_promoter: true,
                          isYou: Boolean(isTargetSelf),
                          avatar: logo,
                          avatar_url: logo,
                          logo,
                          logo_url: logo,
                          promoter_logo: logo,
                          promoter_metadata: promMeta,
                          bio: effTarget.promoter_bio || promMeta?.bio || (isTargetSelf ? (userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio) : null) || `Official Promoter & Booking entity for ${name}.`
                        };
                        setSelectedUserProfile(promoterProfileObj);
                      }
                    });
                  }

                  // 3. CREATIVE WORKSPACE
                  const isCurrentProfileCreative = Boolean(
                    effTarget?.type === 'creative' || 
                    effTarget?.account_type === 'creative' ||
                    (targetRole && targetRole.toLowerCase() === 'creative')
                  );

                  const rawMatchingCreativeProfile = Array.isArray(allProfiles) ? allProfiles.find((p: any) => {
                    const isCreativeType = p.type === 'creative' || p.role === 'Creative' || p.category === 'creatives' || p.account_type === 'creative';
                    if (!isCreativeType) return false;
                    if (effTarget.creative_id && String(effTarget.creative_id) !== String(effTarget.id || '') && (p.id === effTarget.creative_id || p.creative_id === effTarget.creative_id)) return true;
                    if (effTarget.id && (p.user_id === effTarget.id || p.owner_id === effTarget.id)) return true;
                    if (typeof creativeWsRef === 'object' && creativeWsRef?.workspace_id && (p.id === creativeWsRef.workspace_id || p.creative_id === creativeWsRef.workspace_id)) return true;
                    return false;
                  }) : null;
                  const matchingCreativeProfile = rawMatchingCreativeProfile && (
                    isEffTargetMiguel ||
                    cleanNonMiguelCreativeName(rawMatchingCreativeProfile.creative_name || rawMatchingCreativeProfile.creative_business_name || rawMatchingCreativeProfile.business_name || rawMatchingCreativeProfile.name) !== ''
                  ) ? rawMatchingCreativeProfile : null;

                  const confirmedCreativeId = effTarget.creative_id && String(effTarget.creative_id) !== String(effTarget.id || '') ? effTarget.creative_id : null;
                  const rawCreativeName = 
                    cleanNonMiguelCreativeName(matchingCreativeProfile?.creative_name) || 
                    cleanNonMiguelCreativeName(matchingCreativeProfile?.creative_business_name) || 
                    cleanNonMiguelCreativeName(matchingCreativeProfile?.business_name) || 
                    cleanNonMiguelCreativeName(effTarget.creative_name) || 
                    cleanNonMiguelCreativeName(effTarget.creative_business_name) || 
                    cleanNonMiguelCreativeName(effTarget.business_name) || 
                    cleanNonMiguelCreativeName(effTarget.creative_metadata?.business_name) ||
                    cleanNonMiguelCreativeName(effTarget.creative_metadata?.creative_name) ||
                    (isTargetSelf ? (cleanNonMiguelCreativeName(userProfile?.creative_business_name) || cleanNonMiguelCreativeName(userProfile?.creative_name) || cleanNonMiguelCreativeName(userProfile?.creative_metadata?.business_name)) : '') ||
                    (typeof creativeWsRef === 'object' && creativeWsRef?.name ? cleanNonMiguelCreativeName(creativeWsRef.name) : '') || 
                    (isEffTargetMiguel ? 'Vortex Graphics' : '');
                  const hasCreativeWorkspace = (
                    isEffTargetMiguel ||
                    Boolean(matchingCreativeProfile) ||
                    (!isTargetFanAccount && (
                      hasWorkspaceType('creative') ||
                      Boolean(confirmedCreativeId) ||
                      Boolean(cleanNonMiguelCreativeName(effTarget.business_name || effTarget.creative_name || effTarget.creative_business_name || effTarget.creative_metadata?.business_name)) ||
                      (isTargetSelf && Boolean((userProfile?.creative_id && String(userProfile.creative_id) !== String(userProfile?.id || '')) || cleanNonMiguelCreativeName(userProfile?.creative_name || userProfile?.creative_business_name)))
                    ))
                  ) && Boolean(rawCreativeName) && String(rawCreativeName).trim() !== '';

                  const hasCreative = !isCurrentProfileCreative && hasCreativeWorkspace;

                  if (hasCreative) {
                    const name = String(rawCreativeName).trim();
                    const logo = 
                      (isTargetSelf && typeof window !== 'undefined' ? localStorage.getItem('nexus_creative_avatar') : null) || 
                      matchingCreativeProfile?.creative_avatar || 
                      effTarget?.creative_avatar || 
                      effTarget?.creative_metadata?.avatar_url || 
                      (isTargetSelf ? (userProfile?.creative_avatar || userProfile?.creative_metadata?.avatar_url) : null) || 
                      resolveCreativeLogo(effTarget);
                    const subtitle = effTarget.primary_specialty || effTarget.specialty || 'Creative Media & Sound Design';

                    entities.push({
                      key: 'creative',
                      icon: '🎨',
                      badgeClass: 'bg-amber-950/80 border border-amber-500/50 text-amber-300',
                      borderHoverClass: 'hover:border-amber-400/80',
                      typeLabel: 'Creative',
                      name,
                      logo,
                      subtitle,
                      onClick: () => {
                        const creativeBanner = matchingCreativeProfile?.creative_banner || (isTargetSelf && typeof window !== 'undefined' ? (localStorage.getItem('nexus_creative_banner') || localStorage.getItem('nexus_creative_cover')) : null) || effTarget?.creative_banner || (isTargetSelf ? userProfile?.creative_banner : null) || VORTEX_GRAPHICS_DEFAULT_COVER;
                        const creativeHandle = matchingCreativeProfile?.creative_handle || matchingCreativeProfile?.console_handle || matchingCreativeProfile?.handle || effTarget?.creative_handle || (isTargetSelf ? userProfile?.creative_handle : null) || (isEffTargetMiguel ? 'vortexgraphics' : name.toLowerCase().replace(/[^a-z0-9]/g, ''));
                        const creativeName = name;

                        const creativeProfileObj = {
                          ...(matchingCreativeProfile || {}),
                          ...(!matchingCreativeProfile ? effTarget : {}),
                          id: matchingCreativeProfile?.id || confirmedCreativeId || (typeof creativeWsRef === 'object' && creativeWsRef?.id) || (isEffTargetMiguel ? 'c-vortex' : `creative_${effTarget.id || Date.now()}`),
                          name: creativeName,
                          business_name: creativeName,
                          creative_name: creativeName,
                          creative_business_name: creativeName,
                          type: 'creative',
                          role: 'Creative',
                          portalRole: 'creative',
                          account_type: 'creative',
                          isPersonal: false,
                          isBandProfile: false,
                          isBand: false,
                          isIndustryProPersonal: false,
                          isCreativeProfile: true,
                          avatar: logo,
                          avatar_url: logo,
                          logo,
                          logo_url: logo,
                          creative_avatar: logo,
                          creative_banner: creativeBanner,
                          banner: creativeBanner,
                          banner_url: creativeBanner,
                          cover_url: creativeBanner,
                          creative_handle: creativeHandle,
                          console_handle: creativeHandle,
                          handle: creativeHandle,
                          specialty: subtitle,
                          bio: matchingCreativeProfile?.bio || effTarget?.creative_bio || effTarget?.creative_metadata?.bio || (isTargetSelf ? (userProfile?.creative_metadata?.bio || userProfile?.creative_bio) : null) || effTarget.bio || `Official Creative Specialist Profile for ${creativeName}.`
                        };
                        setSelectedUserProfile(creativeProfileObj);
                      }
                    });
                  }

                  // 4. RECORD LABEL WORKSPACE
                  const isCurrentProfileLabel = Boolean(
                    effTarget?.type === 'label' || 
                    effTarget?.account_type === 'label' ||
                    (targetRole && targetRole.toLowerCase() === 'label')
                  );

                  const matchingLabelProfile = Array.isArray(allProfiles) ? allProfiles.find((p: any) => {
                    const isLabelType = p.type === 'label' || p.role === 'Label' || p.category === 'labels' || p.account_type === 'label';
                    if (!isLabelType) return false;
                    if (effTarget.label_id && String(effTarget.label_id) !== String(effTarget.id || '') && (p.id === effTarget.label_id || p.label_id === effTarget.label_id)) return true;
                    if (effTarget.id && (p.user_id === effTarget.id || p.owner_id === effTarget.id)) return true;
                    if (typeof labelWsRef === 'object' && labelWsRef?.workspace_id && (p.id === labelWsRef.workspace_id || p.label_id === labelWsRef.workspace_id)) return true;
                    return false;
                  }) : null;

                  const confirmedLabelId = effTarget.label_id && String(effTarget.label_id) !== String(effTarget.id || '') ? effTarget.label_id : null;
                  const rawLabelName = 
                    matchingLabelProfile?.label_company_name || 
                    matchingLabelProfile?.label_name || 
                    matchingLabelProfile?.labelName || 
                    effTarget.label_company_name || 
                    effTarget.label_name || 
                    effTarget.labelName || 
                    effTarget.label_metadata?.label_name ||
                    (isTargetSelf ? userProfile?.label_company_name : null) ||
                    matchingLabelProfile?.name || 
                    (typeof labelWsRef === 'object' && labelWsRef?.name ? labelWsRef.name : null) || 
                    null;
                  const hasLabelWorkspace = (
                    Boolean(matchingLabelProfile) ||
                    (!isTargetFanAccount && (
                      Boolean(effTarget?.label_name) ||
                      Boolean(effTarget?.labelName) ||
                      Boolean(effTarget?.label_company_name) ||
                      Boolean(effTarget?.label_metadata?.label_name) ||
                      Boolean(confirmedLabelId) ||
                      (typeof labelWsRef === 'object' && Boolean(labelWsRef?.name)) ||
                      (isTargetSelf && Boolean((userProfile?.label_id && String(userProfile.label_id) !== String(userProfile?.id || '')) || userProfile?.label_company_name))
                    ))
                  ) && Boolean(rawLabelName) && String(rawLabelName).trim() !== '';

                  const hasLabel = !isCurrentProfileLabel && hasLabelWorkspace;

                  if (hasLabel) {
                    const name = String(rawLabelName).trim();
                    const resolvedLabelId =
                      matchingLabelProfile?.label_id ||
                      matchingLabelProfile?.id ||
                      effTarget?.label_id ||
                      (isTargetSelf ? userProfile?.label_id : null) ||
                      (typeof labelWsRef === 'object' && labelWsRef?.id) ||
                      `label_${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
                    const cleanLogo =
                      matchingLabelProfile?.label_avatar ||
                      (isTargetSelf ? resolveLabelLogo(userProfile) : effTarget?.label_avatar) ||
                      'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=300';
                    const cleanBanner =
                      matchingLabelProfile?.label_banner ||
                      (isTargetSelf ? resolveLabelCover(userProfile) : effTarget?.label_banner) ||
                      null;
                    const cleanSlug =
                      matchingLabelProfile?.label_url_slug ||
                      (isTargetSelf ? userProfile?.label_url_slug : effTarget?.label_url_slug) ||
                      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
                    const labelHandle = cleanSlug ? `@${cleanSlug.replace(/^@/, '')}` : `@${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
                    const subtitle =
                      matchingLabelProfile?.label_headquarters ||
                      (isTargetSelf ? userProfile?.label_headquarters : effTarget?.label_headquarters) ||
                      effTarget.label_region ||
                      'Independent Label Group';

                    entities.push({
                      key: 'label',
                      icon: '🏷️',
                      badgeClass: 'bg-fuchsia-950/80 border border-fuchsia-500/50 text-fuchsia-300',
                      borderHoverClass: 'hover:border-fuchsia-400/80',
                      typeLabel: 'Record Label',
                      name,
                      logo: cleanLogo,
                      subtitle,
                      onClick: () => {
                        const labelProfileObj = {
                          id: resolvedLabelId,
                          label_id: resolvedLabelId,
                          owner_user_id: isTargetSelf ? userProfile?.id : (matchingLabelProfile?.owner_id || effTarget?.id),
                          name,
                          label_name: name,
                          labelName: name,
                          label_company_name: name,
                          slug: cleanSlug,
                          label_url_slug: cleanSlug,
                          handle: labelHandle,
                          console_handle: labelHandle,
                          type: 'label',
                          role: 'Label',
                          portalRole: 'label',
                          account_type: 'label',
                          isLabelProfile: true,
                          isBandProfile: false,
                          isPersonal: false,
                          isYou: isTargetSelf,
                          avatar: cleanLogo,
                          avatar_url: cleanLogo,
                          label_avatar: cleanLogo,
                          banner: cleanBanner,
                          banner_url: cleanBanner,
                          cover_url: cleanBanner,
                          label_banner: cleanBanner,
                          location: subtitle,
                          label_headquarters: subtitle,
                          founded_year: (isTargetSelf ? userProfile?.label_founded_year : matchingLabelProfile?.founded_year) || '',
                          genres: (isTargetSelf ? userProfile?.label_genres : matchingLabelProfile?.genres) || [],
                          bio:
                            matchingLabelProfile?.label_bio ||
                            (isTargetSelf ? ((userProfile as any)?.label_bio || userProfile?.label_metadata?.bio) : '') ||
                            `Official Record Label Profile for ${name}.`
                        };
                        setSelectedUserProfile(labelProfileObj);
                      }
                    });
                  }

                  if (entities.length === 0) return null;

                  return (
                    <div className="mt-4 text-left">
                      <div className="flex items-center justify-between mb-2 pb-1 border-b border-zinc-800/80">
                        <span className="text-[10px] font-mono font-black text-purple-300 uppercase tracking-widest flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse shadow-[0_0_8px_rgba(168,85,247,0.8)]" />
                          Associated Entities
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-semibold">
                          {entities.length} {entities.length === 1 ? 'Workspace' : 'Workspaces'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                        {entities.map((item, idx) => (
                          <div
                            key={`assoc-${item.key}-${idx}`}
                            onClick={item.onClick}
                            className={`p-1.5 sm:p-2 bg-gradient-to-r from-zinc-900/90 to-zinc-950 border border-zinc-800 ${item.borderHoverClass} rounded-lg sm:rounded-xl transition-all cursor-pointer group relative overflow-hidden flex items-center gap-1.5 sm:gap-2.5 shadow-md hover:shadow-purple-950/30 hover:scale-[1.01]`}
                          >
                            {/* Logo */}
                            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-md sm:rounded-lg bg-zinc-950 border border-zinc-700/60 overflow-hidden shrink-0 group-hover:border-purple-400/80 transition-colors shadow-inner flex items-center justify-center">
                              <img
                                src={item.logo}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            </div>

                            {/* Info */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className={`text-[7px] sm:text-[8px] font-mono font-black uppercase px-1 sm:px-1.5 py-0.2 rounded ${item.badgeClass}`}>
                                  {item.icon} {item.typeLabel}
                                </span>
                              </div>
                              <h5 className="text-[10px] sm:text-xs font-black text-white group-hover:text-purple-300 truncate tracking-tight mt-0.5 font-display">
                                {item.name}
                              </h5>
                              <p className="text-[7.5px] sm:text-[9px] font-mono text-zinc-400 truncate leading-tight">
                                {item.subtitle}
                              </p>
                            </div>

                            {/* Arrow */}
                            <div className="shrink-0 pr-0.5 sm:pr-1 text-zinc-500 group-hover:text-purple-300 transition-colors text-[10px] sm:text-xs font-bold hidden xs:block sm:block">
                              →
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {(() => {
                  const targetRoleStr = (effTarget?.portalRole || effTarget?.role || effTarget?.account_type || '').toLowerCase();
                  const isTargetBand = !!(
                    effTarget?.isBandProfile ||
                    effTarget?.type === 'band' ||
                    ((targetRoleStr.includes('artist') || targetRoleStr.includes('band')) && !effTarget?.isPersonal && effTarget?.type !== 'user' && !targetRoleStr.includes('industry') && !targetRoleStr.includes('creative') && !targetRoleStr.includes('pro'))
                  );
                  if (isTargetBand) return null;
                  return (
                    <AffiliatedEntitiesSection
                      variant="cards"
                      userProfile={userProfile}
                      targetProfile={effTarget}
                      isOwnProfile={Boolean(effTarget?.isYou)}
                      triggerNotification={triggerNotification}
                    />
                  );
                })()}

                {/* Custom badges (Non-Band profiles only — Band badges are consolidated once above Discography) */}
                {!isBandProfile && !isBandTarget && selectedUserProfile.customBadges && selectedUserProfile.customBadges.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedUserProfile.customBadges
                      .filter((badge: string) => {
                        const bLower = badge.toLowerCase();
                        if ((selectedUserProfile?.role || '').toLowerCase().includes('label')) {
                          return !bLower.includes('overlord') && !bLower.includes('founder');
                        }
                        if (
                          bLower.includes('fan') ||
                          bLower.includes('supporter') ||
                          bLower.includes('industry') ||
                          bLower.includes('pro') ||
                          bLower.includes('member') ||
                          bLower === 'fan_only' ||
                          bLower === 'fan only' ||
                          bLower === 'listener' ||
                          bLower === 'operator' ||
                          bLower === selectedUserProfile.role?.toLowerCase()
                        ) {
                          return false;
                        }
                        return true;
                      })
                      .map((badge: string, idx: number) => (
                        <span key={`badge-${badge}-${idx}`} className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full uppercase tracking-widest ${
                          (selectedUserProfile?.role || '').toLowerCase().includes('label') 
                            ? 'bg-orange-500/5 text-orange-400 border border-orange-950' 
                            : 'bg-rose-500/5 text-rose-400 border border-rose-950'
                        }`}>
                          {badge}
                        </span>
                      ))}
                  </div>
                )}

                {/* Glowing Scrolling Marquee Text Box for Live Updates — hidden completely when empty for public visitors & Fan-Curated Archives */}
                {(() => {
                  const trimmedUpdate = (tickerUpdateText || '').trim();
                  if (!isEditingTicker && !trimmedUpdate && (!selectedUserProfile.isYou || isUnclaimedArchiveCard)) {
                    return null;
                  }

                  const isTargetPromoter = Boolean(
                    effTarget?.isPromoterProfile ||
                    effTarget?.type === 'promoter' ||
                    effTarget?.account_type === 'promoter' ||
                    effTarget?.portalRole === 'promoter' ||
                    (effTarget?.role || '').toLowerCase().includes('promoter') ||
                    (effTarget?.role || '').toLowerCase().includes('venue')
                  );

                  const tickerColorClass = isTargetPromoter ? 'text-yellow-400' : isBandTarget ? 'text-emerald-400' : 'text-cyan-400';
                  const tickerBgPing = isTargetPromoter ? 'bg-yellow-400' : isBandTarget ? 'bg-emerald-400' : 'bg-cyan-400';
                  const tickerBgDot = isTargetPromoter ? 'bg-yellow-500' : isBandTarget ? 'bg-emerald-500' : 'bg-cyan-500';
                  const editBtnClass = isTargetPromoter 
                    ? 'bg-yellow-950/60 hover:bg-yellow-900/80 border-yellow-800/60 text-yellow-300' 
                    : isBandTarget
                      ? 'bg-emerald-950/60 hover:bg-emerald-900/80 border-emerald-800/60 text-emerald-300'
                      : 'bg-cyan-950/60 hover:bg-cyan-900/80 border-cyan-800/60 text-cyan-300';
                  const editBoxBorder = isTargetPromoter 
                    ? 'border-yellow-500/50 shadow-[0_0_15px_rgba(234,179,8,0.15)]' 
                    : isBandTarget
                      ? 'border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                      : 'border-cyan-500/50 shadow-[0_0_15px_rgba(6,182,212,0.15)]';
                  const marqueeContainer = isTargetPromoter
                    ? 'bg-yellow-950/20 border-yellow-500/40 shadow-[0_0_15px_rgba(234,179,8,0.15)]'
                    : isBandTarget
                      ? 'bg-emerald-950/20 border-emerald-500/35 shadow-[0_0_15px_rgba(16,185,129,0.12)]'
                      : 'bg-cyan-950/20 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.15)]';
                  const marqueeTextClass = isTargetPromoter
                    ? 'text-yellow-300 drop-shadow-[0_0_6px_rgba(234,179,8,0.6)]'
                    : isBandTarget
                      ? 'text-emerald-300 drop-shadow-[0_0_6px_rgba(16,185,129,0.5)]'
                      : 'text-cyan-300 drop-shadow-[0_0_6px_rgba(6,182,212,0.6)]';

                  return (
                    <div className="mt-3.5 space-y-1">
                      <div className="flex items-center justify-between px-0.5">
                        <span className={`text-[10px] font-bold ${tickerColorClass} font-mono tracking-wider uppercase flex items-center gap-1.5`}>
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${tickerBgPing} opacity-75`}></span>
                            <span className={`relative inline-flex rounded-full h-2 w-2 ${tickerBgDot}`}></span>
                          </span>
                          📢 LIVE UPDATE
                        </span>
                        {selectedUserProfile.isYou && !isEditingTicker && (
                          <button
                            type="button"
                            onClick={() => setIsEditingTicker(true)}
                            title="Edit Marquee Update"
                            className={`px-2 py-0.5 ${editBtnClass} hover:text-white rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold group`}
                          >
                            <Pencil className={`w-3 h-3 ${tickerColorClass} group-hover:text-white`} /> {trimmedUpdate ? 'Edit Update' : 'Add Update'}
                          </button>
                        )}
                      </div>

                      {isEditingTicker ? (
                        <div className={`bg-zinc-950/90 border ${editBoxBorder} rounded-xl p-3 space-y-2 relative`}>
                          <div className="flex items-center justify-between">
                            <span className={`text-[9.5px] font-mono ${tickerColorClass} font-bold uppercase tracking-wider flex items-center gap-1`}>
                              ✍️ EDIT TICKER
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] font-mono text-zinc-400 font-bold">
                                {tickerUpdateText.length}/200
                              </span>
                              <button
                                type="button"
                                onClick={() => handleSaveTickerUpdate(tickerUpdateText)}
                                className={`px-2.5 py-1 ${isTargetPromoter ? 'bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-400/50 text-yellow-300' : isBandTarget ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-300' : 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-300'} border text-[9.5px] font-mono font-bold rounded-lg flex items-center gap-1 transition-all cursor-pointer`}
                              >
                                <Check className="w-3 h-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsEditingTicker(false)}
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
                            placeholder="Post a quick live update, gig news, tape drop, or announcement (max 200 chars)..."
                            className={`w-full bg-black/80 border border-zinc-800 ${isTargetPromoter ? 'focus:border-yellow-400 focus:ring-yellow-400/30 text-yellow-200' : isBandTarget ? 'focus:border-emerald-400 focus:ring-emerald-400/30 text-emerald-200' : 'focus:border-cyan-400 focus:ring-cyan-400/30 text-cyan-200'} rounded-lg p-2.5 text-xs font-mono tracking-wide focus:outline-none focus:ring-1 resize-none`}
                            rows={2.5}
                            autoFocus
                          />
                        </div>
                      ) : trimmedUpdate ? (
                        <div className={`flex items-center border rounded-xl overflow-hidden ${marqueeContainer} py-2.5 px-1 relative group/marquee cursor-default`}>
                          <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#0b0c0e] to-transparent z-[5] pointer-events-none" />
                          <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#0b0c0e] to-transparent z-[5] pointer-events-none" />
                          <div className="w-full relative flex items-center overflow-hidden">
                            <div className="flex whitespace-nowrap animate-[marquee_28s_linear_infinite] group-hover/marquee:[animation-play-state:paused] items-center">
                              <span className={`text-[10.5px] font-mono font-bold tracking-widest uppercase ${marqueeTextClass} px-6 flex items-center gap-2`}>
                                ⚡ {trimmedUpdate}
                              </span>
                              <span className={`text-[10.5px] font-mono font-bold tracking-widest uppercase ${marqueeTextClass} px-6 flex items-center gap-2`}>
                                ⚡ {trimmedUpdate}
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsEditingTicker(true)}
                          className="w-full text-left border border-dashed border-zinc-800 hover:border-zinc-700 rounded-xl px-3 py-2 text-[11px] font-mono text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                        >
                          Click to post a live status update...
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Label action buttons: Message and Submit EPK */}
                {(selectedUserProfile?.role || '').toLowerCase().includes('label') && (
                  <div className="mt-4 grid grid-cols-2 gap-2 w-full">
                    <button
                      onClick={() => {
                        const targetUser = selectedUserProfile;
                        setSelectedUserProfile(null);
                        const chatPayload = { profile_id: targetUser?.email || targetUser?.name, name: targetUser?.name, username: targetUser?.name, avatar_url: targetUser?.avatar };
                        window.dispatchEvent(new CustomEvent('nexus_open_chat', { detail: chatPayload }));
                        useChatStore.getState().openFloatingThread(chatPayload);
                        useChatStore.getState().openInboxThread(chatPayload);
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-3 bg-orange-600/10 hover:bg-orange-600/20 border border-orange-500/30 hover:border-orange-500/60 text-orange-400 text-[10px] font-black rounded-xl uppercase tracking-wider font-mono transition-all cursor-pointer shadow-sm"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Message Label
                    </button>
                    <button
                      onClick={() => {
                        setShowSubmitEpkModal?.(true);
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-3 bg-emerald-600/10 hover:bg-emerald-600/20 border border-emerald-500/30 hover:border-emerald-500/60 text-emerald-400 text-[10px] font-black rounded-xl uppercase tracking-wider font-mono transition-all cursor-pointer shadow-sm"
                    >
                      <FileUp className="w-3.5 h-3.5" /> Submit EPK
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const targetData = selectedUserProfile || effTarget;
                        setStorefrontBandData(targetData);
                        setIsIsolatedStorefrontOpen(true);
                      }}
                      className="col-span-2 mt-2 w-full flex items-center justify-center gap-2 py-2 px-3 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white text-[10px] font-black rounded-xl uppercase tracking-widest font-mono transition-all cursor-pointer shadow-[0_0_15px_rgba(249,115,22,0.3)] border border-orange-400/40 hover:scale-[1.01]"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Enter Official Storefront
                    </button>
                  </div>
                )}

                 {/* ACTIVE PIT/RITUAL PORTAL STATE OR SCROLLING BANNER (Bands keep Bio below lineup/discography; Personal Bio renders above Associated Entities) */}
                 {(isBandProfile || isBandTarget) && (selectedUserProfile.isYou && isEditingBio ? (
                   <div className="mt-3 bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3 relative">
                     <div className="flex items-center justify-between mb-1.5 gap-2">
                       <label className="text-[10px] uppercase font-bold text-[#39ff14] font-mono tracking-wider flex items-center gap-1">
                         ✍️ EDIT BAND BIO
                       </label>
                       <div className="flex items-center gap-2">
                         <span className="text-[9px] font-mono text-zinc-500 font-bold">{bandBioDraft.length}/500</span>
                         <button
                           type="button"
                           onClick={() => {
                             setIsEditingBio(false);
                           }}
                           className="px-2 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-white/[0.08] text-zinc-400 hover:text-zinc-200 text-[9.5px] font-mono font-bold rounded transition-colors cursor-pointer"
                         >
                           Cancel
                         </button>
                         <button
                           type="button"
                           onClick={async () => {
                             const val = bandBioDraft.trim();
                             setFetchedBandData((prev: any) => prev ? { ...prev, bio: val } : { bio: val });
                             setSelectedUserProfile((prev: any) => prev ? { ...prev, bio: val, band_bio: val } : null);
                             setCommunityArchiveMatch((prev) => prev ? { ...prev, bio: val } : prev);

                             const candidateName = effTarget?.band_name || effTarget?.name || rawResolvedBandName;
                             if (candidateName) {
                               communityBandManager.upsertCommunityBand({
                                 name: candidateName,
                                 bio: val
                               }, { isNew: false, skipRemoteSync: true });
                             }

                             if (doesUserPrimaryBandMatchTarget) {
                               if (setProfileBlurb) setProfileBlurb(val);
                               if (setUserProfile) {
                                 setUserProfile((pPrev: any) => pPrev ? { ...pPrev, band_bio: val } : null);
                               }
                             }

                             const targetBandId =
                               bData?.id ||
                               fetchedBandData?.id ||
                               selectedUserProfile?.band_id ||
                               baseTarget?.band_id ||
                               (baseTarget?.id && baseTarget.id !== userProfile?.id ? baseTarget.id : null);

                             try {
                               if (targetBandId) {
                                 if (val) {
                                   localStorage.setItem(`nexus_band_bio_${targetBandId}`, val);
                                 } else {
                                   localStorage.removeItem(`nexus_band_bio_${targetBandId}`);
                                 }
                               }
                               const localStr = localStorage.getItem("nexus_my_band_profile");
                               if (localStr) {
                                 const parsed = JSON.parse(localStr);
                                 if (!parsed?.id || (targetBandId && String(parsed.id) === String(targetBandId))) {
                                   localStorage.setItem("nexus_my_band_profile", JSON.stringify({ ...parsed, bio: val }));
                                 }
                               }
                             } catch(err){}

                             const bandUUID = targetBandId || (isCurrentUserBand ? userProfile?.band_id : null);
                             let resolvedBandId = bandUUID;
                             if (bandUUID) {
                               const res = await patchBandFields(bandUUID, { bio: val }, {
                                 customSlug: bData?.custom_slug || effTarget?.custom_slug || effTarget?.slug || undefined,
                                 triggerNotification,
                               });
                               if (res?.data?.id) {
                                 resolvedBandId = res.data.id;
                                 setFetchedBandData((prev: any) => prev ? { ...prev, id: res.data.id, bio: val, updated_at: res.data.updated_at || prev.updated_at } : { ...res.data, bio: val });
                               }
                               if (res?.error) {
                                 triggerNotification?.(res.error || 'Failed to save band bio.');
                                 return;
                               }
                             }
                             if (typeof window !== 'undefined') {
                               window.dispatchEvent(new CustomEvent('nexus_band_updated', {
                                 detail: {
                                   id: resolvedBandId,
                                   name: candidateName,
                                   band_name: candidateName,
                                   bio: val,
                                 }
                               }));
                             }
                             setIsEditingBio(false);
                           }}
                           className="px-2 py-0.5 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/40 text-[#39ff14] text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
                         >
                           <Check className="w-3 h-3" /> Save Bio
                         </button>
                       </div>
                     </div>
                     <textarea
                       maxLength={500}
                       value={bandBioDraft}
                       placeholder="Write your band bio (or leave empty to clear)..."
                       onChange={(e) => {
                         const val = e.target.value.slice(0, 500);
                         setBandBioDraft(val);
                       }}
                       className="w-full bg-[#070709] border border-white/[0.08] hover:border-[#39ff14]/30 focus:border-[#39ff14]/60 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#39ff14]/20 font-mono"
                       rows={4}
                       autoFocus
                     />
                   </div>
                 ) : (
                   <div className="mt-3 space-y-1">
                     <div className="flex items-center justify-between px-0.5">
                       <span className="text-[10px] font-bold text-zinc-400 font-mono tracking-wider uppercase flex items-center gap-1">
                         📖 BAND BIO
                       </span>
                       {selectedUserProfile.isYou && (
                         <button
                           type="button"
                           onClick={() => {
                             const seedBio =
                               resolvedBandBio && resolvedBandBio !== 'Not written yet.'
                                 ? resolvedBandBio
                                 : '';
                             setBandBioDraft(seedBio);
                             setIsEditingBio(true);
                           }}
                           title="Edit Bio"
                           className="px-2 py-0.5 bg-zinc-900/80 hover:bg-zinc-800 border border-white/[0.08] text-zinc-300 hover:text-[#39ff14] rounded-md transition-colors cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                         >
                           <Pencil className="w-3 h-3 text-zinc-400 group-hover:text-[#39ff14]" /> Edit Bio
                         </button>
                       )}
                     </div>
                     <div className="bg-[#0d0d11] border border-white/[0.08] rounded-xl p-3.5 text-xs text-zinc-300 leading-relaxed italic relative">
                       {(() => {
                         const isOwner = Boolean(
                           selectedUserProfile?.isYou ||
                           effTarget?.isYou ||
                           baseTarget?.isYou ||
                           (userProfile?.id && (selectedUserProfile?.id === userProfile.id || effTarget?.id === userProfile.id || baseTarget?.id === userProfile.id))
                         );
                         const rawBio = String(resolvedBandBio ?? '').trim();
                         const hasRealBio = Boolean(rawBio && rawBio !== 'Not written yet.');
                         const displayBio = hasRealBio
                           ? `"${rawBio}"`
                           : (isOwner ? '"Click edit to add your band bio."' : '"No bio written yet."');
                         const isLongBio = hasRealBio && (rawBio.length > 220 || rawBio.split('\n').length > 4);

                         return (
                           <>
                             <p className={isLongBio && !isBioExpanded ? 'line-clamp-5 sm:line-clamp-none' : ''}>
                               {displayBio}
                             </p>
                             {isLongBio && (
                               <button
                                 type="button"
                                 onClick={() => setIsBioExpanded((prev) => !prev)}
                                 className="sm:hidden mt-2 inline-flex items-center gap-1 text-[11px] font-mono font-bold not-italic text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
                               >
                                 <span>{isBioExpanded ? 'Show less' : 'Read more'}</span>
                               </button>
                             )}
                           </>
                         );
                       })()}
                     </div>
                   </div>
                  ))}

                  {/* Stats are surfaced in the machined hero ProfileStatsStrip above */}

                {/* Unlimited "My Favorite Genres" Badge Section for Fan Only and Industry Pro Profiles */}
                {(() => {
                  const targetRoleStr = (effTarget?.portalRole || effTarget?.role || effTarget?.account_type || '').toLowerCase();
                  const isTargetBand = !!(
                    effTarget?.isBandProfile ||
                    effTarget?.type === 'band' ||
                    ((targetRoleStr.includes('artist') || targetRoleStr.includes('band')) && !effTarget?.isPersonal && effTarget?.type !== 'user' && !targetRoleStr.includes('industry') && !targetRoleStr.includes('creative') && !targetRoleStr.includes('pro'))
                  );

                  // Band profiles do NOT render 'My Favorite Genres' badge block here
                  if (isTargetBand) return null;

                  let rawList: string[] = [];

                  if (effTarget?.isYou) {
                    rawList = [
                      ...(userProfile?.promoter_metadata?.genres || []),
                      ...(userProfile?.genres || []),
                      ...(userProfile?.genre_tags || []),
                      ...(userProfile?.fan_genres || []),
                      ...(profileMicroGenres || []),
                      ...(profilePrimaryGenres || []),
                      ...(profileGenres || []),
                      ...(effTarget?.promoter_metadata?.genres || []),
                      ...(effTarget?.genres || []),
                      ...(effTarget?.genre_tags || []),
                    ];
                  }
                  if (rawList.length === 0 && (effTarget?.promoter_metadata?.genres || (effTarget as any)?.genres_booked || (effTarget as any)?.genres_served)) {
                    const pg = effTarget?.promoter_metadata?.genres || (effTarget as any)?.genres_booked || (effTarget as any)?.genres_served;
                    if (Array.isArray(pg)) rawList = [...pg];
                  }
                  if (rawList.length === 0 && effTarget?.fan_genres && Array.isArray(effTarget.fan_genres)) {
                    rawList = [...effTarget.fan_genres];
                  }
                  if (rawList.length === 0 && effTarget?.genres && Array.isArray(effTarget.genres)) {
                    rawList = [...effTarget.genres];
                  }
                  if (rawList.length === 0 && effTarget?.genre_tags && Array.isArray(effTarget.genre_tags)) {
                    rawList = [...effTarget.genre_tags];
                  }
                  if (rawList.length === 0 && effTarget?.genre) {
                    if (typeof effTarget.genre === 'string') {
                      rawList = effTarget.genre.split(/[\/,]/).map((s: string) => s.trim()).filter(Boolean);
                    } else if (Array.isArray(effTarget.genre)) {
                      rawList = effTarget.genre;
                    }
                  }
                  if (rawList.length === 0 && effTarget?.profileMicroGenres && Array.isArray(effTarget.profileMicroGenres)) {
                    rawList = [...rawList, ...effTarget.profileMicroGenres];
                  }
                  if (rawList.length === 0 && effTarget?.profilePrimaryGenres && Array.isArray(effTarget.profilePrimaryGenres)) {
                    rawList = [...rawList, ...effTarget.profilePrimaryGenres];
                  }
                  if (rawList.length === 0 && typeof window !== 'undefined') {
                    try {
                      const stored = localStorage.getItem('nexus_promoter_genres') || localStorage.getItem('nexus_user_genres');
                      if (stored) {
                        const parsed = JSON.parse(stored);
                        if (Array.isArray(parsed)) rawList = [...parsed];
                      }
                    } catch (e) {}
                  }

                  const allGenres = Array.from(new Set(rawList.filter(Boolean)));
                  if (allGenres.length === 0) return null;

                  const isPromoter = Boolean(
                    effTarget?.isPromoterProfile ||
                    effTarget?.type === 'promoter' ||
                    effTarget?.account_type === 'promoter' ||
                    effTarget?.portalRole === 'promoter' ||
                    targetRoleStr.includes('promoter') ||
                    targetRoleStr.includes('venue') ||
                    targetRoleStr.includes('booking')
                  );

                  const isFanOnly = !isPromoter && (targetRoleStr.includes('fan') || targetRoleStr.includes('listener') || effTarget?.name === 'Fan Listener') && !effTarget?.isBandProfile && !isTargetBand;

                  return (
                    <div className="mt-3 bg-[#0e1017] border border-white/[0.08] rounded-xl p-3 transition-colors">
                      <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Tag className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                          <span>{isPromoter ? 'Genres We Book' : 'My Genres'}</span>
                        </span>
                        <span className="text-[9px] text-zinc-500 font-mono font-medium">
                          {allGenres.length} {allGenres.length === 1 ? 'Genre' : 'Genres'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto custom-scrollbar p-0.5">
                        {allGenres.map((genre, idx) => (
                          <span
                            key={`genre-${genre}-${idx}`}
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] leading-tight font-mono font-semibold border transition-colors ${
                              isPromoter
                                ? 'bg-yellow-950/35 border-yellow-500/30 text-yellow-300'
                                : isFanOnly
                                  ? 'bg-cyan-950/35 border-cyan-500/30 text-cyan-300'
                                  : 'bg-violet-950/35 border-violet-500/30 text-violet-300'
                            }`}
                          >
                            #{genre}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

              {/* Ever-Present Embedded Player Card */}
              {(() => {
                const r = (selectedUserProfile?.role || '').toLowerCase();
                const isArtist = r.includes('artist') || r.includes('band');
                const isLabel = r.includes('label');
                const isPromoter = r.includes('promoter');
                const isCreative = r.includes('creative');

                let playerTitle = 'CURRENT TOP SONG / ANTHEM';
                let badgeTheme = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
                let cardBorder = 'border-cyan-500/30 hover:border-cyan-500/60';
                let glowEffect = 'shadow-[0_0_15px_rgba(6,182,212,0.12)]';

                if (isArtist) {
                  playerTitle = 'NEWEST VIDEO / HIGHLIGHTED TRACK';
                  badgeTheme = 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
                  cardBorder = 'border-emerald-500/30 hover:border-emerald-500/60';
                  glowEffect = 'shadow-[0_0_15px_rgba(16,185,129,0.12)]';
                } else if (isLabel) {
                  playerTitle = 'FEATURED RELEASE / HIGHLIGHTED VIDEO';
                  badgeTheme = 'bg-orange-500/10 text-orange-400 border-orange-500/20';
                  cardBorder = 'border-orange-500/30 hover:border-orange-500/60';
                  glowEffect = 'shadow-[0_0_15px_rgba(249,115,22,0.12)]';
                } else if (isCreative) {
                  playerTitle = 'CURRENT HIGHLIGHT TRACK';
                  badgeTheme = 'bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/20';
                  cardBorder = 'border-fuchsia-500/30 hover:border-fuchsia-500/60';
                  glowEffect = 'shadow-[0_0_15px_rgba(217,70,239,0.12)]';
                } else if (isPromoter) {
                  playerTitle = 'FEATURED PROMO TRACK / TEASER';
                  badgeTheme = 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20';
                  cardBorder = 'border-yellow-500/30 hover:border-yellow-500/60';
                  glowEffect = 'shadow-[0_0_15px_rgba(234,179,8,0.12)]';
                }

                const isBandTypeCard = selectedUserProfile?.isBandProfile || effTarget?.isBandProfile || effTarget?.type === 'band' || isArtistOrBand;

                const songUrl = String(
                  isBandTypeCard
                    ? (
                        fetchedBandData?.featured_youtube_url ||
                        bData?.featured_youtube_url ||
                        effTarget?.featured_youtube_url ||
                        (bData as any)?.youtube_url ||
                        effTarget?.youtube_url ||
                        (communityArchiveMatch as any)?.featured_youtube_url ||
                        (communityArchiveMatch as any)?.youtube_url ||
                        effTarget?.streaming_url ||
                        effTarget?.top_song_url ||
                        ''
                      )
                    : (effTarget?.top_song_url || (effTarget?.isYou ? ((selectedUserProfile as any)?.top_song_url || (userProfile as any)?.top_song_url || '') : ''))
                ).trim();
                const embedUrl = getEmbedUrl(songUrl);
                const isBandcampSong = Boolean(
                  (songUrl && typeof songUrl === 'string' && songUrl.includes('bandcamp.com')) ||
                  (embedUrl && typeof embedUrl === 'string' && embedUrl.includes('bandcamp.com'))
                );
                
                const explicitVideoTrackName = String(
                  effTarget?.featured_video_track_name ||
                    bData?.featured_video_track_name ||
                    fetchedBandData?.featured_video_track_name ||
                    (communityArchiveMatch as any)?.featured_video_track_name ||
                    ''
                ).trim();
                const explicitVideoBandName = String(
                  effTarget?.featured_video_band_name ||
                    bData?.featured_video_band_name ||
                    fetchedBandData?.featured_video_band_name ||
                    (communityArchiveMatch as any)?.featured_video_band_name ||
                    ''
                ).trim();
                const isGenericTrackPlaceholder = (val: string) =>
                  /^(featured track|featured release video|none selected)$/i.test(val.trim()) ||
                  /-\s*featured track$/i.test(val.trim());

                let songTitle = '';
                if (explicitVideoTrackName && !isGenericTrackPlaceholder(explicitVideoTrackName)) {
                  songTitle =
                    explicitVideoBandName && !explicitVideoTrackName.toLowerCase().includes(explicitVideoBandName.toLowerCase())
                      ? `${explicitVideoBandName} - ${explicitVideoTrackName}`
                      : explicitVideoTrackName;
                } else if (effTarget?.top_song_artist && effTarget?.top_song_title && !isGenericTrackPlaceholder(effTarget.top_song_title)) {
                  songTitle = `${effTarget.top_song_artist} - ${effTarget.top_song_title}`;
                } else if (effTarget?.top_song_title && !isGenericTrackPlaceholder(effTarget.top_song_title)) {
                  songTitle = effTarget.top_song_title;
                } else if (effTarget?.favoriteSong && !isGenericTrackPlaceholder(effTarget.favoriteSong)) {
                  songTitle = effTarget.favoriteSong;
                } else if (resolvedOembedTitle && songUrl && extractYoutubeVideoId(songUrl)) {
                  songTitle = resolvedOembedTitle;
                } else if ((selectedUserProfile?.isYou || effTarget?.isYou) && profileTopSongArtist && profileTopSongTitle) {
                  songTitle = `${profileTopSongArtist} - ${profileTopSongTitle}`;
                } else {
                  songTitle = '';
                }

                return (
                  <div className="mt-4 mb-2 flex flex-col relative transition-all">
                    <ProfileAnthemHeader
                      theme={cardTheme}
                      label={playerTitle}
                      trackTitle={songTitle || undefined}
                      songUrl={songUrl || undefined}
                      isActive={Boolean(embedUrl || songUrl)}
                    />

                    {isBandcampSong ? (
                      <div className="w-full my-1 max-w-full overflow-hidden">
                        <BandcampEmbedCard
                          embedUrl={embedUrl || songUrl}
                          pageUrl={songUrl}
                          trackTitle={songTitle}
                          artist={effTarget?.top_song_artist || effTarget?.name || selectedUserProfile?.name}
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
                                  key={embedUrl}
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
                                  key={embedUrl}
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
                                  key={embedUrl}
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
                              <div className="flex items-center gap-3 p-2 h-full bg-zinc-950/80">
                                <Disc className="w-8 h-8 text-emerald-400 animate-spin-slow shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-[9px] font-mono uppercase text-zinc-500 tracking-wider">AUDIO MATRIX READY</div>
                                  <div className="text-xs font-bold text-white truncate">{songTitle || ((selectedUserProfile?.isYou || effTarget?.isYou) ? "No Anthem Selected (Click Edit Anthem to add your top song)" : "No Anthem Selected")}</div>
                                </div>
                              </div>
                            )}
                          </div>
                        </CrtTvFrame>
                      </div>
                    )}

                    {songTitle && (
                      <div className="w-full overflow-hidden bg-zinc-950/60 border border-zinc-900/80 rounded px-2 py-1 mb-1">
                        <MarqueeText
                          text={`CURRENT TRACK: ${songTitle}`}
                          className="text-[9.5px] font-mono text-zinc-300 font-bold uppercase tracking-wide"
                        />
                      </div>
                    )}

                    {selectedUserProfile.isYou && (
                      <div className="mt-2 pt-2 border-t border-zinc-900/80 text-left relative">
                        {!isEditingTopSong ? (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                if (isBandTypeCard) {
                                  setBandAnthemUrlDraft(songUrl);
                                  setBandAnthemArtistDraft(
                                    explicitVideoBandName ||
                                    String(effTarget?.band_name || effTarget?.name || '').trim()
                                  );
                                  setBandAnthemTitleDraft(
                                    explicitVideoTrackName && !isGenericTrackPlaceholder(explicitVideoTrackName)
                                      ? explicitVideoTrackName
                                      : ''
                                  );
                                }
                                setIsEditingTopSong(true);
                              }}
                              className="px-2 py-1 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-400 hover:text-[#39ff14] rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-widest"
                              title="Edit Top Song"
                            >
                              <Pencil className="w-3 h-3" /> Edit Anthem
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex justify-between items-center mb-1 gap-2">
                              <span className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest">Update Anthem Matrix</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setIsEditingTopSong(false)}
                                  className="px-2 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-white/[0.08] text-zinc-400 hover:text-zinc-200 text-[9.5px] font-mono font-bold rounded transition-colors cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingAnthem}
                                  onClick={async () => {
                                    if (!isBandTypeCard) {
                                      saveProfileData(true);
                                      setIsEditingTopSong(false);
                                      return;
                                    }
                                    const cleanUrl = bandAnthemUrlDraft.trim();
                                    const cleanArtist = bandAnthemArtistDraft.trim();
                                    const cleanTitle = bandAnthemTitleDraft.trim();
                                    const candidateName = effTarget?.band_name || effTarget?.name || rawResolvedBandName;
                                    const targetBandId =
                                      bData?.id ||
                                      fetchedBandData?.id ||
                                      selectedUserProfile?.band_id ||
                                      baseTarget?.band_id ||
                                      (baseTarget?.id && baseTarget.id !== userProfile?.id ? baseTarget.id : null);
                                    const bandUUID = targetBandId || (isCurrentUserBand ? userProfile?.band_id : null);

                                    setIsSavingAnthem(true);
                                    try {
                                      setFetchedBandData((prev: any) => ({
                                        ...(prev || {}),
                                        featured_youtube_url: cleanUrl,
                                        youtube_url: cleanUrl,
                                        top_song_url: cleanUrl,
                                        featured_video_band_name: cleanArtist,
                                        featured_video_track_name: cleanTitle,
                                      }));
                                      setSelectedUserProfile((prev: any) => prev ? {
                                        ...prev,
                                        featured_youtube_url: cleanUrl,
                                        youtube_url: cleanUrl,
                                        top_song_url: cleanUrl,
                                        featured_video_band_name: cleanArtist,
                                        featured_video_track_name: cleanTitle,
                                      } : null);
                                      setCommunityArchiveMatch((prev) => prev ? {
                                        ...prev,
                                        featured_youtube_url: cleanUrl,
                                        youtube_url: cleanUrl,
                                        featured_video_band_name: cleanArtist,
                                        featured_video_track_name: cleanTitle,
                                      } : prev);

                                      if (candidateName) {
                                        communityBandManager.upsertCommunityBand({
                                          name: candidateName,
                                          featured_youtube_url: cleanUrl,
                                          youtube_url: cleanUrl,
                                          featured_video_band_name: cleanArtist,
                                          featured_video_track_name: cleanTitle,
                                        } as any, { isNew: false, skipRemoteSync: true });
                                      }

                                      let resolvedBandId = bandUUID;
                                      if (bandUUID) {
                                        const res = await patchBandFields(
                                          bandUUID,
                                          {
                                            featured_youtube_url: cleanUrl || null,
                                            featured_video_band_name: cleanArtist || null,
                                            featured_video_track_name: cleanTitle || null,
                                          },
                                          {
                                            customSlug: bData?.custom_slug || effTarget?.custom_slug || effTarget?.slug || undefined,
                                            triggerNotification,
                                          }
                                        );
                                        if (res?.data?.id) {
                                          resolvedBandId = res.data.id;
                                          setFetchedBandData((prev: any) => ({
                                            ...(prev || {}),
                                            id: res.data.id,
                                            updated_at: res.data.updated_at || prev?.updated_at,
                                            featured_youtube_url: cleanUrl,
                                            youtube_url: cleanUrl,
                                            featured_video_band_name: cleanArtist,
                                            featured_video_track_name: cleanTitle,
                                          }));
                                        }
                                        if (res?.error) {
                                          triggerNotification?.(res.error || 'Failed to save featured video.');
                                          return;
                                        }
                                      }

                                      if (typeof window !== 'undefined') {
                                        window.dispatchEvent(new CustomEvent('nexus_band_updated', {
                                          detail: {
                                            id: resolvedBandId,
                                            name: candidateName,
                                            band_name: candidateName,
                                            featured_youtube_url: cleanUrl,
                                            youtube_url: cleanUrl,
                                            featured_video_band_name: cleanArtist,
                                            featured_video_track_name: cleanTitle,
                                          }
                                        }));
                                      }
                                      triggerNotification?.('Featured video saved.');
                                      setIsEditingTopSong(false);
                                    } finally {
                                      setIsSavingAnthem(false);
                                    }
                                  }}
                                  className="px-2 py-0.5 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/40 text-[#39ff14] text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3" /> {isSavingAnthem ? 'Saving...' : 'Save Anthem'}
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <div className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest mb-1">
                              🎸 Band / Artist Name
                            </div>
                            <input
                              type="text"
                              value={isBandTypeCard ? bandAnthemArtistDraft : profileTopSongArtist}
                              onChange={(e) => {
                                const artist = e.target.value;
                                if (isBandTypeCard) {
                                  setBandAnthemArtistDraft(artist);
                                  return;
                                }
                                if (setProfileTopSongArtist) setProfileTopSongArtist(artist);
                                const fullTitle = artist && profileTopSongTitle ? `${artist} - ${profileTopSongTitle}` : (artist || profileTopSongTitle || 'None Selected');
                                setProfileFavoriteSong(fullTitle);
                                setSelectedUserProfile((prev: any) => prev ? { ...prev, favoriteSong: fullTitle, top_song_artist: artist, top_song_title: profileTopSongTitle || fullTitle } : null);
                                if (setUserProfile) { 
                                  queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, favoriteSong: fullTitle, top_song_artist: artist, top_song_title: profileTopSongTitle || fullTitle } : null); }); 
                                }
                                try {
                                  localStorage.setItem('nexus_favorite_song', fullTitle);
                                } catch(err){}
                              }}
                              onBlur={() => {
                                if (!isBandTypeCard) saveProfileData(true);
                              }}
                              placeholder="e.g. Dying Fetus"
                              className="w-full bg-black/80 border border-zinc-800 focus:border-emerald-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                            />
                          </div>

                          <div>
                            <div className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest mb-1">
                              🎵 Song / Track Name
                            </div>
                            <input
                              type="text"
                              value={isBandTypeCard ? bandAnthemTitleDraft : profileTopSongTitle}
                              onChange={(e) => {
                                const title = e.target.value;
                                if (isBandTypeCard) {
                                  setBandAnthemTitleDraft(title);
                                  return;
                                }
                                if (setProfileTopSongTitle) setProfileTopSongTitle(title);
                                const fullTitle = profileTopSongArtist && title ? `${profileTopSongArtist} - ${title}` : (profileTopSongArtist || title || 'None Selected');
                                setProfileFavoriteSong(fullTitle);
                                setSelectedUserProfile((prev: any) => prev ? { ...prev, favoriteSong: fullTitle, top_song_artist: profileTopSongArtist, top_song_title: title } : null);
                                if (setUserProfile) { 
                                  queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, favoriteSong: fullTitle, top_song_artist: profileTopSongArtist, top_song_title: title } : null); }); 
                                }
                                try {
                                  localStorage.setItem('nexus_favorite_song', fullTitle);
                                } catch(err){}
                              }}
                              onBlur={() => {
                                if (!isBandTypeCard) saveProfileData(true);
                              }}
                              placeholder="e.g. Liege of Inveracity"
                              className="w-full bg-black/80 border border-zinc-800 focus:border-emerald-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest mb-1">
                            🔗 Embed URL (YouTube / Spotify / SoundCloud)
                          </div>
                          <input
                            type="text"
                            value={isBandTypeCard ? bandAnthemUrlDraft : (effTarget?.top_song_url || effTarget?.featured_youtube_url || (selectedUserProfile as any)?.top_song_url || '')}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (isBandTypeCard) {
                                setBandAnthemUrlDraft(val);
                                return;
                              }
                              setSelectedUserProfile((prev: any) => prev ? { ...prev, top_song_url: val, featured_youtube_url: val } : null);
                              if (setFetchedProfileData) {
                                setFetchedProfileData((prev: any) => prev ? { ...prev, top_song_url: val, featured_youtube_url: val } : null);
                              }
                              if (setProfileTopSongUrl) setProfileTopSongUrl(val);
                              if (setUserProfile) { 
                                queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, top_song_url: val, featured_youtube_url: val } : null); }); 
                              }
                            }}
                            onBlur={() => {
                              if (!isBandTypeCard) saveProfileData(true);
                            }}
                            placeholder="https://www.youtube.com/watch?v=... or Spotify link"
                            className="w-full bg-black/80 border border-zinc-800 focus:border-emerald-500 rounded px-2 py-1 text-xs text-white font-mono outline-none"
                          />
                        </div>
                      </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Label specific: Upcoming Tours/Shows */}
              {(selectedUserProfile?.role || '').toLowerCase().includes('label') && (
                <div className="mt-4">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-500 font-mono mb-2 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-orange-400" /> Upcoming Roster Tours
                  </h3>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between bg-zinc-950/60 border border-zinc-900 rounded-lg p-2.5">
                      <div>
                        <p className="text-xs font-bold text-white">European Annihilation Tour</p>
                        <p className="text-[10px] text-zinc-500 font-mono uppercase mt-0.5">feat. Devourment, Gorgasm & Putrid Pile</p>
                      </div>
                      <span className="text-[10px] text-orange-400 font-bold bg-orange-950/30 px-2 py-1 rounded">AUG 2026</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-950/60 border border-zinc-900 rounded-lg p-2.5">
                      <div>
                        <p className="text-xs font-bold text-white">East Coast Deathfest Showcase</p>
                        <p className="text-[10px] text-zinc-500 font-mono uppercase mt-0.5">feat. Putrid Pile, Cephalotripsy & Lust of Decay</p>
                      </div>
                      <span className="text-[10px] text-orange-400 font-bold bg-orange-950/30 px-2 py-1 rounded">SEP 2026</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-950/60 border border-zinc-900 rounded-lg p-2.5">
                      <div>
                        <p className="text-xs font-bold text-white">Asian Sickness Campaign</p>
                        <p className="text-[10px] text-zinc-500 font-mono uppercase mt-0.5">feat. Devourment & Virulent Excision</p>
                      </div>
                      <span className="text-[10px] text-orange-400 font-bold bg-orange-950/30 px-2 py-1 rounded">OCT 2026</span>
                    </div>
                  </div>
                </div>
              )}

              {/* VIBE ENDORSEMENTS - GAMIFIED ENGAGEMENT */}
              {!(selectedUserProfile?.role || '').toLowerCase().includes('label') && (
                <div className="mt-4">
                  {(() => {
                    const r = (selectedUserProfile?.role || selectedUserProfile?.account_type || selectedUserProfile?.portalRole || selectedUserProfile?.type || '').toLowerCase();
                    const isArtist = r.includes('artist') || r.includes('band') || selectedUserProfile?.isBandProfile === true || selectedUserProfile?.isBand === true;
                    const isPersonal = selectedUserProfile?.isIndustryProPersonal === true || 
                      selectedUserProfile?.isPersonal === true || 
                      selectedUserProfile?.isYou === true || 
                      (selectedUserProfile?.email && String(selectedUserProfile.email).includes('goregrindsickness')) ||
                      (selectedUserProfile?.name && String(selectedUserProfile.name).toLowerCase().includes('miguel')) ||
                      (selectedUserProfile?.username && String(selectedUserProfile.username).toLowerCase().includes('miguel')) ||
                      (selectedUserProfile?.full_name && String(selectedUserProfile.full_name).toLowerCase().includes('miguel'));

                    const isWorkspace = !isPersonal && (isArtist || 
                      selectedUserProfile?.isCreativeProfile === true || 
                      selectedUserProfile?.isLabelProfile === true || 
                      selectedUserProfile?.isPromoterProfile === true || 
                      r.includes('creative') || 
                      r.includes('designer') || 
                      r.includes('photographer') || 
                      r.includes('videographer') || 
                      r.includes('label') || 
                      r.includes('promoter') || 
                      r.includes('venue'));
                    
                    const isPromoter = r.includes('promoter') || r.includes('venue') || selectedUserProfile?.isPromoterProfile === true || selectedUserProfile?.type === 'promoter';

                    return (
                      <div className="space-y-3">
                        {isPromoter && (
                          <>
                            <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center gap-1.5 flex-wrap">
                              <Radio className="w-3.5 h-3.5 text-yellow-400 animate-pulse" />
                              Gig Booking & Show Submissions
                            </h3>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-yellow-950/20 border border-yellow-800/40 p-3 rounded-xl shadow-[0_0_20px_rgba(234,179,8,0.08)]">
                              <div className="min-w-0 flex-1">
                                <div className="text-[9.5px] font-black uppercase tracking-wider text-yellow-400 leading-none flex items-center gap-1.5">
                                  <Flame className="w-3.5 h-3.5 text-yellow-400" />
                                  Submit Band To Play
                                </div>
                                <p className="text-zinc-400 text-[10px] font-mono mt-1 leading-snug">
                                  Pitch your band to play upcoming local gigs, festival lineups, or tour support with this promoter.
                                </p>
                                <p className="text-[9px] text-yellow-500/80 font-mono mt-1 italic">
                                  * All submissions will be reviewed but not guaranteed to result in an offer.
                                </p>
                              </div>
                              <button 
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setShowSubmitBandModal(true);
                                }}
                                className="bg-yellow-400 hover:bg-yellow-300 text-black font-black text-[10.5px] px-3.5 py-2 rounded-lg transition-all uppercase tracking-wider font-mono shrink-0 shadow-[0_0_15px_rgba(250,204,21,0.3)] hover:shadow-[0_0_20px_rgba(250,204,21,0.5)] flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 relative z-20"
                              >
                                🎸 Submit Band to Play
                              </button>
                            </div>
                          </>
                        )}

                        {isArtist && (
                          <>
                            <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-500 font-mono mb-2 flex items-center gap-1.5 flex-wrap">
                              <Award className="w-3.5 h-3.5 text-emerald-500" />
                              EPK Analytics & Booking
                            </h3>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-zinc-900/30 border border-zinc-900/60 p-2.5 rounded-xl">
                              <button
                                type="button"
                                onClick={() => jumpToEventsTab('upcoming')}
                                className="min-w-0 flex-1 text-left group cursor-pointer"
                                title="View Events & Tour Schedule"
                              >
                                <div className="text-[9px] font-black uppercase tracking-wider text-zinc-500 group-hover:text-yellow-400 transition-colors leading-none flex items-center gap-1">
                                  <span>Live Routing Status</span>
                                  {upcomingMatchedCount > 0 && <span className="text-yellow-400">→</span>}
                                </div>
                                <div className="text-zinc-300 text-[10px] font-mono mt-1 font-bold">
                                  {upcomingMatchedCount > 0
                                    ? `${upcomingToursCount || liveRoutingStats.toursCount} ${(upcomingToursCount || liveRoutingStats.toursCount) === 1 ? 'Tour' : 'Tours'} • ${upcomingMatchedCount} Upcoming ${upcomingMatchedCount === 1 ? 'Date' : 'Dates'}`
                                    : '0 Tours • No Upcoming Dates'}
                                </div>
                              </button>
                              <div className="flex items-center gap-1.5 flex-wrap shrink-0 relative z-20">
                                {(hasStructuredTechRider(prof?.tech_rider_json) || Boolean(prof?.tech_rider_url)) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      e.preventDefault();
                                      setShowTechRiderPanel((prev) => !prev);
                                    }}
                                    className="bg-[#18181b] hover:bg-zinc-800 text-[#00ffcc] border border-[#00ffcc]/35 font-black text-[10px] px-2.5 py-1.5 rounded-lg transition-colors uppercase tracking-wider font-mono shrink-0 flex items-center gap-1 cursor-pointer active:scale-95"
                                  >
                                    <span>{showTechRiderPanel ? 'Hide Rider' : 'Tech Rider'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isExportingEpk}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    if (isExportingEpk) return;
                                    setIsExportingEpk(true);
                                    try {
                                      const { filename } = await generateBandEpkPdf({
                                        band: {
                                          ...prof,
                                          band_name: rawResolvedBandName || prof?.band_name || prof?.name || 'Artist',
                                          name: rawResolvedBandName || prof?.name || 'Artist',
                                          micro_genres: Array.isArray(prof?.micro_genres) ? prof.micro_genres : [],
                                        },
                                        releases: dbReleases,
                                        shows: profileMatchedShows,
                                      });
                                      triggerNotification?.(`EPK PDF downloaded (${filename})`);
                                    } catch (err: any) {
                                      triggerNotification?.(`Failed to generate EPK PDF: ${err?.message || 'Error'}`);
                                    } finally {
                                      setIsExportingEpk(false);
                                    }
                                  }}
                                  className="bg-[#18181b] hover:bg-zinc-800 text-[#A855F7] border border-[#A855F7]/40 font-black text-[10px] px-2.5 py-1.5 rounded-lg transition-colors uppercase tracking-wider font-mono shrink-0 flex items-center gap-1 cursor-pointer active:scale-95 disabled:opacity-50"
                                  title={
                                    isUnclaimedArchiveCard
                                      ? 'Download Archive EPK PDF compiled from community discography & bio'
                                      : 'Download Official Band EPK PDF'
                                  }
                                >
                                  <Download className="w-3 h-3" />
                                  <span>{isExportingEpk ? 'Building...' : isUnclaimedArchiveCard ? 'Archive EPK' : 'EPK PDF'}</span>
                                </button>
                                <button 
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    if (isUnclaimedArchiveCard) {
                                      triggerNotification?.(
                                        `Booking inquiries activate once ${cardDisplayName} claims this archive page.`
                                      );
                                      openBandClaimForSlot(null);
                                      return;
                                    }
                                    setShowBandBookingModal(true);
                                  }}
                                  className={
                                    isUnclaimedArchiveCard
                                      ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700/80 font-bold text-[10px] px-3 py-1.5 rounded-lg transition-colors uppercase tracking-wider font-mono shrink-0 flex items-center gap-1 cursor-pointer active:scale-95'
                                      : 'bg-emerald-600 hover:bg-emerald-500 text-neutral-950 font-black text-[10px] px-3 py-1.5 rounded-lg transition-colors uppercase tracking-wider font-mono shrink-0 shadow-md flex items-center gap-1 cursor-pointer active:scale-95'
                                  }
                                  title={
                                    isUnclaimedArchiveCard
                                      ? 'Unclaimed archive — claim this band page to enable direct booking inquiries'
                                      : 'Send booking inquiry to band management'
                                  }
                                >
                                  {isUnclaimedArchiveCard ? '🔒 Claim to Book' : '📥 Book Band'}
                                </button>
                              </div>
                            </div>

                            {showTechRiderPanel && (hasStructuredTechRider(prof?.tech_rider_json) || Boolean(prof?.tech_rider_url)) && (() => {
                              const rider = normalizeTechRiderSpecs(prof?.tech_rider_json);
                              return (
                                <div className="mt-2.5 bg-[#09090b] border border-zinc-800 rounded-xl p-3 space-y-2.5 text-left">
                                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-1.5">
                                    <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#00ffcc]">
                                      Technical &amp; Hospitality Rider
                                    </span>
                                    {prof?.tech_rider_url && (
                                      <span className="text-[9px] font-mono text-[#A855F7] truncate max-w-[200px]">
                                        {prof.tech_rider_url}
                                      </span>
                                    )}
                                  </div>
                                  {rider.stagePlotNotes && (
                                    <div>
                                      <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-bold">Stage Plot</div>
                                      <div className="text-[11px] text-zinc-200 font-sans mt-0.5">{rider.stagePlotNotes}</div>
                                    </div>
                                  )}
                                  {rider.backlineRequirements && (
                                    <div>
                                      <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-bold">Backline &amp; Monitors</div>
                                      <div className="text-[11px] text-zinc-200 font-sans mt-0.5">{rider.backlineRequirements}</div>
                                    </div>
                                  )}
                                  {rider.inputList.length > 0 && (
                                    <div className="space-y-1">
                                      <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-bold">
                                        Input Patch ({rider.inputList.length} Channels)
                                      </div>
                                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                                        {rider.inputList.map((ch, idx) => (
                                          <div key={`epk-ch-${idx}`} className="grid grid-cols-12 gap-1 text-[10px] font-mono bg-[#121216] px-2 py-1 rounded border border-zinc-800/70">
                                            <span className="col-span-2 text-[#00ffcc] font-bold">{ch.channel}</span>
                                            <span className="col-span-4 text-zinc-100 truncate">{ch.instrument}</span>
                                            <span className="col-span-3 text-zinc-300 truncate">{ch.micOrDi}</span>
                                            <span className="col-span-3 text-zinc-500 truncate">{ch.standOrNotes}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {(rider.merchTableNeeds || rider.hospitalityLodgingSpecs) && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-zinc-800/80">
                                      {rider.merchTableNeeds && (
                                        <div>
                                          <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-bold">Merch Table</div>
                                          <div className="text-[10.5px] text-zinc-300 font-sans mt-0.5">{rider.merchTableNeeds}</div>
                                        </div>
                                      )}
                                      {rider.hospitalityLodgingSpecs && (
                                        <div>
                                          <div className="text-[8.5px] font-mono uppercase text-zinc-500 font-bold">Hospitality / Lodging</div>
                                          <div className="text-[10.5px] text-zinc-300 font-sans mt-0.5">{rider.hospitalityLodgingSpecs}</div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </>
                        )}
                        
                        {/* Personal Sonic Footprint - Strictly Fan & Industry Pro personal cards only */}
                        {(cardTheme.roleKey === 'fan' || cardTheme.roleKey === 'industry_pro') && !isArtist && !isBandTarget && !isPromoter && (
                          <div className="mt-2">
                            <SonicFootprint 
                              profile={selectedUserProfile} 
                              onActionClick={() => {}} 
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Full-Bleed Profile Tabs & Content Section (edge-to-edge up to card border) */}
              <div className="mt-5 -mx-5">
                {(() => {
                  const r = (selectedUserProfile?.role || '').toLowerCase();
                  const isArtist = r.includes('artist') || r.includes('band');
                  const isLabel = r.includes('label');
                  const isPromoter = r.includes('promoter');
                  const isCreative = r.includes('creative');

                  let tabButtons = [];
                  if (isArtist || isLabel) {
                    tabButtons = [
                      { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'music', label: 'MUSIC', icon: <Disc className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'events', label: upcomingMatchedCount > 0 ? `EVENTS (${upcomingMatchedCount})` : 'EVENTS', icon: <Calendar className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'shop', label: 'MERCH', icon: <ShoppingCart className="w-3.5 h-3.5 shrink-0" /> }
                    ];
                  } else if (isPromoter) {
                    tabButtons = [
                      { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'tickets', label: 'TICKETS', icon: <Ticket className="w-3.5 h-3.5 shrink-0" /> }
                    ];
                  } else if (isCreative) {
                    tabButtons = [
                      { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'portfolio', label: 'PORTFOLIO', icon: <Briefcase className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> }
                    ];
                  } else {
                    tabButtons = [
                      { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 shrink-0" /> },
                      { id: 'collection', label: 'COLLECTION', icon: <ShoppingBag className="w-3.5 h-3.5 shrink-0" /> }
                    ];
                  }

                  return (
                    <ProfileTabBar
                      theme={cardTheme}
                      fullBleed
                      tabs={tabButtons}
                      activeTab={profileActiveTab}
                      onSelectTab={setProfileActiveTab}
                      layoutGroupId="band-profile-tabs"
                      tabBarRef={tabsSectionRef}
                    />
                  );
                })()}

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
                        <div key={`project-${project.title}-${idx}`} className="bg-zinc-950 border border-zinc-900 hover:border-fuchsia-500/40 rounded-xl overflow-hidden transition-all group">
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

                {profileActiveTab === 'tickets' && (
                  <div className="space-y-4 text-left">
                    <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                      <div>
                        <h3 className="text-xs font-mono font-black uppercase text-yellow-400 tracking-wider flex items-center gap-2">
                          <Ticket className="w-4 h-4 text-yellow-500" /> Confirmed Shows & Event Passes
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                          Get official presale tickets, general admission, and VIP pass packages.
                        </p>
                      </div>
                      {selectedUserProfile.isYou && (
                        <button
                          onClick={() => {}}
                          className="px-2.5 py-1 bg-yellow-600/20 hover:bg-yellow-600/30 text-yellow-400 border border-yellow-500/30 rounded text-[10px] font-mono font-bold transition-colors flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> List Event Tickets
                        </button>
                      )}
                    </div>

                    <div className="space-y-3">
                      {[
                        {
                          title: "Brutal Deathfest IX 2026",
                          lineup: "Devourment, Gorgasm, Cephalotripsy, Putrid Pile",
                          venue: "The Palladium, Worcester MA",
                          date: "OCT 24, 2026 • 6:00 PM",
                          price: "$45.00",
                          status: "Selling Fast",
                          thumbnail: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=200"
                        }
                      ].map((event, idx) => (
                        <div key={`event-${event.title}-${idx}`} className="bg-zinc-950 border border-zinc-900 hover:border-yellow-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 transition-all">
                          <img src={event.thumbnail} alt={event.title} className="w-20 h-20 rounded-lg object-cover border border-zinc-800 shrink-0" />
                          <div className="flex-1 min-w-0 text-left">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 rounded text-[8px] font-mono font-bold uppercase">{event.status}</span>
                              <span className="text-[10px] font-mono text-zinc-500">{event.date}</span>
                            </div>
                            <h4 className="text-sm font-bold text-white uppercase tracking-wider mt-1 truncate">{event.title}</h4>
                            <div className="text-[11px] text-zinc-300 font-mono mt-0.5 truncate">{event.lineup}</div>
                            <div className="text-[10px] text-zinc-500 font-mono mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-yellow-500" /> {event.venue}
                            </div>
                          </div>
                          <div className="flex flex-col items-center sm:items-end justify-between w-full sm:w-auto border-t sm:border-t-0 border-zinc-900 pt-2 sm:pt-0">
                            <span className="text-sm font-mono font-black text-yellow-400">{event.price}</span>
                            <button
                              onClick={() => {
                                const eventId = (event as any).id;
                                openCheckout?.('ticket', { id: eventId, showId: eventId, name: event.title, price: parseFloat(event.price.replace('$','')), venue: event.venue, date: event.date });
                              }}
                              className="mt-1.5 px-3 py-1.5 bg-yellow-500 hover:bg-yellow-400 text-black font-black rounded text-[10px] uppercase font-mono transition-colors shadow-lg"
                            >
                              Buy Tickets
                            </button>
                          </div>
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

                {profileActiveTab === 'timeline' && (() => {
                  const cardCategory = resolveProfileEntityCategory({
                    ...(targetProfile || {}),
                    ...(selectedUserProfile || {}),
                    ...(effTarget || {}),
                  });
                  const resolvedTabWorkspace = cardCategory === 'band' ? 'band' : 'industry_pro';
                  const resolvedProfileId =
                    cardCategory === 'band'
                      ? (fetchedBandData?.id || selectedUserProfile?.band_id || selectedUserProfile?.id || targetProfile?.id)
                      : (fetchedProfileData?.id || targetProfile?.id || selectedUserProfile?.id);
                  const resolvedProfileName =
                    cardCategory === 'band'
                      ? (fetchedBandData?.band_name || fetchedBandData?.name || selectedUserProfile?.band_name || selectedUserProfile?.name || targetProfile?.name)
                      : (fetchedProfileData?.full_name || targetProfile?.full_name || targetProfile?.name || selectedUserProfile?.name);
                  const hydratedProfile = {
                    ...(targetProfile || {}),
                    ...(fetchedProfileData && cardCategory !== 'band' ? fetchedProfileData : {}),
                    ...(selectedUserProfile || {}),
                    ...(cardCategory !== 'band'
                      ? { isPersonal: true, isBandProfile: false, type: 'user' }
                      : { isBandProfile: true, type: 'band' }),
                  };
                  return (
                    <TimelineTab
                      profileId={resolvedProfileId}
                      userId={resolvedProfileId}
                      profileName={resolvedProfileName}
                      isYou={Boolean(selectedUserProfile?.isYou || targetProfile?.isYou)}
                      selectedUserProfile={hydratedProfile}
                      targetProfile={targetProfile || fetchedProfileData}
                      workspaceType={resolvedTabWorkspace}
                      portalRole={resolvedTabWorkspace}
                      triggerPictureViewer={triggerPictureViewer}
                      triggerNotification={triggerNotification}
                      feed={feed}
                    />
                  );
                })()}

                {profileActiveTab === 'gallery' && (() => {
                  const cardCategory = resolveProfileEntityCategory({
                    ...(targetProfile || {}),
                    ...(selectedUserProfile || {}),
                    ...(effTarget || {}),
                  });
                  const resolvedTabWorkspace = cardCategory === 'band' ? 'band' : 'industry_pro';
                  return (
                    <GalleryTab 
                      workspaceType={resolvedTabWorkspace}
                      portalRole={resolvedTabWorkspace}
                      profileId={cardCategory === 'band' ? (fetchedBandData?.id || selectedUserProfile?.id || targetProfile?.id || bData?.id) : (fetchedProfileData?.id || targetProfile?.id || selectedUserProfile?.id)}
                      profileName={selectedUserProfile?.name || bData?.name}
                      selectedUserProfile={selectedUserProfile}
                      userProfile={userProfile}
                      triggerPictureViewer={triggerPictureViewer}
                      setSelectedGalleryItem={setSelectedGalleryItem}
                      feed={feed}
                    />
                  );
                })()}

                {profileActiveTab === 'events' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProfileEventsFilter('upcoming')}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer ${
                            profileEventsFilter === 'upcoming'
                              ? 'bg-yellow-500 text-black shadow-md'
                              : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                          }`}
                        >
                          Upcoming ({upcomingMatchedShows.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setProfileEventsFilter('past')}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer ${
                            profileEventsFilter === 'past'
                              ? 'bg-amber-500 text-black shadow-md'
                              : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                          }`}
                        >
                          Past Shows ({pastMatchedShows.length})
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowEventsModal(true)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-yellow-500/30 text-yellow-400 text-[10px] font-mono font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" /> Full Calendar & Guest Passes
                      </button>
                    </div>

                    {(() => {
                      const activeList = profileEventsFilter === 'upcoming' ? upcomingMatchedShows : pastMatchedShows;
                      if (activeList.length === 0) {
                        return (
                          <div className="bg-zinc-950/60 border border-zinc-900 rounded-xl p-8 text-center space-y-3">
                            <Calendar className="w-8 h-8 text-zinc-600 mx-auto" />
                            <div>
                              <h4 className="text-zinc-300 font-mono text-xs uppercase tracking-widest font-black">
                                {profileEventsFilter === 'upcoming'
                                  ? 'No Upcoming Shows Scheduled'
                                  : 'No Concluded Shows Recorded'}
                              </h4>
                              <p className="text-zinc-500 text-[10px] font-mono mt-1 max-w-xs mx-auto">
                                Any community or tour show featuring {rawResolvedBandName || 'this band'} as headliner or support automatically appears here.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowEventsModal(true)}
                              className="px-3.5 py-2 rounded-xl bg-yellow-500/15 hover:bg-yellow-500/25 border border-yellow-500/40 text-yellow-300 text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" /> Open Full Archive & Calendar
                            </button>
                          </div>
                        );
                      }

                      const todayStr = getLocalTodayIso();

                      return (
                        <div className="space-y-3">
                          {activeList.map((ev: any, idx: number) => {
                            const badgeParts = getShowDateBadgeParts(ev._startRaw || ev.date, ev._endRaw, ev._formattedDate);
                            const isHappeningNow = Boolean(
                              ev._isMultiDay &&
                              ev._startRaw &&
                              ev._endRaw &&
                              todayStr >= ev._startRaw.slice(0, 10) &&
                              todayStr <= ev._endRaw.slice(0, 10)
                            );
                            const title =
                              ev.festival_name ||
                              ev.tour_name ||
                              ev.name ||
                              ev.show_name ||
                              ev.title ||
                              ev.headliner ||
                              'Live Show';
                            const venueName = ev.venue_name || ev.venue || 'TBA Venue';
                            const cityLabel = ev.city ? (ev.state_province ? `${ev.city}, ${ev.state_province}` : ev.city) : '';
                            const lineupList: string[] = Array.isArray(ev._lineup) ? ev._lineup : [];

                            return (
                              <div
                                key={ev.id ? `band-ev-${ev.id}-${idx}` : `band-ev-${idx}`}
                                onClick={() => setShowEventsModal(true)}
                                className="bg-zinc-950/70 hover:bg-zinc-900/90 border border-zinc-800/90 hover:border-yellow-500/40 rounded-xl p-3.5 transition-all cursor-pointer group"
                              >
                                <div className="flex items-start gap-3">
                                  <div className="shrink-0 min-w-[64px] text-center bg-zinc-900 border border-zinc-800 group-hover:border-yellow-500/40 rounded-lg px-2 py-2">
                                    <div className="text-[9px] font-mono font-black uppercase text-yellow-400 leading-none">
                                      {badgeParts.month}
                                    </div>
                                    <div className="text-sm font-black text-white font-mono leading-tight mt-0.5 whitespace-nowrap">
                                      {badgeParts.day}
                                    </div>
                                    <div className="text-[8px] font-mono text-zinc-500">
                                      {badgeParts.year}
                                    </div>
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-1.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {ev._billingRole === 'headliner' && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                                          ★ HEADLINER
                                        </span>
                                      )}
                                      {ev._billingRole === 'support' && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/40">
                                          SUPPORT ACT
                                        </span>
                                      )}
                                      {ev._isMultiDay && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase bg-amber-500/15 text-amber-300 border border-amber-500/40">
                                          {ev._spanDays}-DAY FEST
                                        </span>
                                      )}
                                      {isHappeningNow && (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase bg-red-500/20 text-red-300 border border-red-500/40 animate-pulse">
                                          🔥 HAPPENING NOW
                                        </span>
                                      )}
                                      <span className="text-[10px] font-mono text-zinc-400">
                                        {ev._formattedDate}
                                      </span>
                                    </div>

                                    <h4 className="text-sm font-black text-white uppercase tracking-tight font-mono group-hover:text-yellow-300 transition-colors truncate">
                                      {title}
                                    </h4>

                                    <div className="text-xs font-mono text-zinc-300 flex items-center gap-1.5 min-w-0 flex-nowrap">
                                      <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                      <span className="truncate min-w-0 flex-1">
                                        <span className="font-bold text-amber-300">{venueName}</span>
                                        {cityLabel && (
                                          <>
                                            <span className="text-zinc-400 mx-1.5">•</span>
                                            <span className="text-zinc-200">{cityLabel}</span>
                                          </>
                                        )}
                                      </span>
                                    </div>

                                    {lineupList.length > 0 && (
                                      <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                        {lineupList.slice(0, 8).map((act, actIdx) => {
                                          const isSelf = Boolean(
                                            rawResolvedBandName &&
                                            act.toLowerCase().trim() === rawResolvedBandName.toLowerCase().trim()
                                          );
                                          return (
                                            <span
                                              key={`${ev.id || idx}-act-${actIdx}`}
                                              className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold ${
                                                isSelf
                                                  ? 'bg-yellow-500/20 text-yellow-200 border border-yellow-500/40'
                                                  : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
                                              }`}
                                            >
                                              {actIdx === 0 ? `★ ${act}` : act}
                                            </span>
                                          );
                                        })}
                                        {lineupList.length > 8 && (
                                          <span className="text-[9px] font-mono text-zinc-500">
                                            +{lineupList.length - 8} more
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  <div className="shrink-0 flex flex-col items-end justify-between gap-2">
                                    {(ev.ticket_price || ev.price) && (
                                      <span className="text-[11px] font-mono font-black text-emerald-400">
                                        {String(ev.ticket_price || ev.price).startsWith('$')
                                          ? (ev.ticket_price || ev.price)
                                          : `$${ev.ticket_price || ev.price}`}
                                      </span>
                                    )}
                                    <span className="text-[9px] font-mono uppercase text-zinc-500 group-hover:text-yellow-400 flex items-center gap-1">
                                      RSVP / Info <ArrowUpRight className="w-3 h-3" />
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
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
                                    key={track.id ? `track-${track.id}-${trackIdx}` : `track-${trackIdx}`}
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
                    (() => {
                      const commList = communityArchiveMatch?.discography || [];
                      const rawCommunityDiscography = dbReleases.length > 0 ? dbReleases : (commList || []);
                      const userCatalog = selectedUserProfile.musicCatalog || [];
                      
                      // Combine userCatalog and rawCommunityDiscography, prioritizing unique releases
                      const combinedReleases: any[] = [];
                      [...userCatalog, ...rawCommunityDiscography].forEach((cr: any) => {
                        if (!cr) return;
                        const title = (cr.title || '').toLowerCase().trim();
                        const year = String(cr.year || cr.release_year || cr.release_date || cr.date || '').trim();
                        if (title.includes('drug-induced psychosis') && (year === '2019' || cr.id === 'rel-ve-2019')) return;
                        const exists = combinedReleases.some((ur: any) => ur.id === cr.id || (ur.title && cr.title && ur.title.toLowerCase().trim() === cr.title.toLowerCase().trim()));
                        if (!exists) {
                          combinedReleases.push(cr);
                        }
                      });

                      const sortedReleases = [...combinedReleases].sort((a: any, b: any) => {
                        const parseY = (r: any) => {
                          const raw = r.year || r.release_year || r.release_date || r.date || '0';
                          const num = parseInt(String(raw).replace(/\D/g, ''), 10);
                          return isNaN(num) ? 0 : num;
                        };
                        return parseY(b) - parseY(a);
                      });

                      // When no official releases are in the catalog, provide a default release with pending audio state
                      // so the music player and tracklist always render on the band public profile card.
                      const displayReleases = sortedReleases.length > 0
                        ? sortedReleases
                        : [
                            {
                              id: `fallback-rel-${selectedUserProfile.id || 'band'}`,
                              title: `${selectedUserProfile.name || selectedUserProfile.username || 'Official'} Catalog`,
                              format: 'DIGITAL STREAM',
                              type: 'Album',
                              isPendingCatalog: true,
                              tracks: [
                                { id: 'fallback-trk-1', title: 'Featured Track 01', duration: '3:30', hasAudio: false },
                                { id: 'fallback-trk-2', title: 'Live Performance Cut', duration: '4:15', hasAudio: false },
                                { id: 'fallback-trk-3', title: 'Studio Rehearsal Take', duration: '3:45', hasAudio: false }
                              ]
                            }
                          ];

                      return (
                        <div className="space-y-6">
                          {/* Band Lineup Section */}
                          {hasLineup && (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between px-1">
                                <span className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                                  <Users className="w-3.5 h-3.5 text-amber-400" />
                                  Band Lineup & Musician Roster ({displayLineup.length})
                                </span>
                                <button
                                  onClick={() => setShowCuratorModal(true)}
                                  className="text-[9px] font-mono font-bold text-zinc-400 hover:text-amber-300 flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-2.5 h-2.5" /> Edit Lineup
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                                {displayLineup.map((mem: any, mIdx: number) => {
                                  const matchedProf = matchLineupMemberToProfile(mem);
                                  const isClaimed = Boolean(matchedProf || isLineupMemberClaimed(mem));
                                  const avatarUrl = resolveLineupMemberAvatar(mem, matchedProf);

                                  const initials = mem.name
                                    ? mem.name
                                        .split(' ')
                                        .map((n: string) => n[0])
                                        .join('')
                                        .slice(0, 2)
                                        .toUpperCase()
                                    : '?';
                                  return (
                                    <div
                                      key={mem.id ? `roster-tab-${mem.id}-${mIdx}` : `roster-tab-${mIdx}-${mem.name || 'member'}`}
                                      onClick={() => {
                                        if (matchedProf) {
                                          handleLineupMemberClick(mem);
                                        } else {
                                          openBandClaimForSlot({
                                            id: mem.id || null,
                                            index: mIdx,
                                            name: mem.name || null,
                                          });
                                        }
                                      }}
                                      title={
                                        isClaimed
                                          ? `View ${mem.name}'s profile`
                                          : `Are you ${mem.name}? Click to claim this roster slot`
                                      }
                                      className={`p-1.5 sm:p-2 bg-gradient-to-r from-zinc-900/90 to-zinc-950 border transition-all relative overflow-hidden flex items-center gap-1.5 sm:gap-2.5 shadow-md cursor-pointer group ${
                                        isClaimed
                                          ? 'border-emerald-500/35 hover:border-emerald-400/75 hover:shadow-emerald-950/25 hover:scale-[1.01]'
                                          : 'border-zinc-800/80 hover:border-emerald-500/40'
                                      } rounded-lg sm:rounded-xl`}
                                    >
                                      {/* Avatar image with initials fallback */}
                                      <div className={`relative w-7 h-7 sm:w-9 sm:h-9 rounded-md sm:rounded-lg bg-zinc-950 border overflow-hidden shrink-0 transition-colors shadow-inner flex items-center justify-center font-mono text-[10px] sm:text-xs font-black ${
                                        isClaimed
                                          ? 'border-emerald-500/45 text-emerald-400 group-hover:border-emerald-400'
                                          : 'border-zinc-700/80 text-zinc-300 group-hover:border-emerald-500/40'
                                      }`}>
                                        <span>{initials}</span>
                                        {avatarUrl && (
                                          <img
                                            src={avatarUrl}
                                            alt={mem.name}
                                            className="absolute inset-0 w-full h-full object-cover rounded-md sm:rounded-lg"
                                            referrerPolicy="no-referrer"
                                            onError={(e) => {
                                              e.currentTarget.onerror = null;
                                              e.currentTarget.style.display = 'none';
                                            }}
                                          />
                                        )}
                                      </div>

                                      {/* Info */}
                                      <div className="min-w-0 flex-1">
                                        {(isClaimed || !isUnclaimedArchiveCard) && (
                                          <div className="flex items-center gap-1">
                                            <span className={`text-[7px] sm:text-[8px] font-mono font-black uppercase px-1 sm:px-1.5 py-0.2 rounded border ${
                                              isClaimed
                                                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                                                : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-400 group-hover:border-emerald-500/40 group-hover:text-emerald-300'
                                            }`}>
                                              {isClaimed ? '⚡ Verified' : 'Unclaimed'}
                                            </span>
                                          </div>
                                        )}
                                        <h5 className={`text-[10.5px] sm:text-xs font-black truncate tracking-tight ${
                                          isClaimed || !isUnclaimedArchiveCard ? 'mt-0.5' : ''
                                        } font-display ${
                                          isClaimed ? 'text-white group-hover:text-emerald-300' : 'text-zinc-100 group-hover:text-emerald-300'
                                        }`}>
                                          {mem.name}
                                        </h5>
                                        <p className="text-[8px] sm:text-[9px] font-mono text-zinc-400 truncate leading-tight">
                                          {mem.role || 'Member'}
                                        </p>
                                      </div>

                                      {/* Arrow */}
                                      <div className="shrink-0 pr-0.5 sm:pr-1 text-zinc-500 group-hover:text-emerald-300 transition-colors text-[10px] sm:text-xs font-bold hidden xs:block sm:block">
                                        →
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Discography Releases - Fully Featured Stereo Player */}
                          <div className="space-y-4">
                            <div className="flex items-center justify-between px-1">
                              <span className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                                <Disc className="w-3.5 h-3.5 text-amber-400" />
                                Official Discography & Audio Player ({displayReleases.length})
                              </span>
                              
                              <div className="flex items-center gap-2">
                                {(selectedUserProfile?.isYou || isSelfTarget || isOwnBand || isCurrentUserBand || Boolean(userProfile?.id && selectedUserProfile?.id && userProfile.id === selectedUserProfile.id) || Boolean(userProfile?.band_name && selectedUserProfile?.name && userProfile.band_name.toLowerCase().trim() === selectedUserProfile.name.toLowerCase().trim())) && (
                                  <button
                                    onClick={() => setIsAudioUploaderOpen(true)}
                                    className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-black text-[9px] font-mono font-black uppercase rounded-lg transition cursor-pointer flex items-center gap-1 shadow-md shadow-emerald-950/40 shrink-0"
                                  >
                                    <FileUp className="w-3.5 h-3.5 text-black" /> Upload WAV/MP3
                                  </button>
                                )}
                                {sortedReleases.length === 0 && (
                                  <span className="text-[9px] font-mono text-amber-500/90 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded flex items-center gap-1">
                                    <span>*</span> audio files not loaded yet
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="space-y-6">
                              {displayReleases.map((release: any, rIdx: number) => {
                                const matchedDbRel = dbReleases.find((d: any) => d.id === release.id || (d.title && release.title && d.title.toLowerCase().trim() === release.title.toLowerCase().trim()));
                                const matchedCommRel = commList.find((c: any) => c.id === release.id || (c.title && release.title && c.title.toLowerCase().trim() === release.title.toLowerCase().trim()));
                                const fullRel = matchedDbRel || matchedCommRel || release;
                                const coverSrc = getReleaseCoverUrl(release) || getReleaseCoverUrl(fullRel);

                                const relUniqueId = String(release.id || fullRel?.id || `rel-${rIdx}-${(release.title || fullRel?.title || 'album').replace(/[^a-zA-Z0-9]/g, '_')}`);

                                const rawTracks = (Array.isArray(release.tracks) && release.tracks.length > 0)
                                  ? release.tracks
                                  : (Array.isArray(fullRel?.tracks) && fullRel.tracks.length > 0 ? fullRel.tracks : []);

                                const releaseTracks = (rawTracks.length > 0
                                  ? rawTracks
                                  : (release.title || fullRel?.title ? [{ title: `${release.title || fullRel?.title} (Full Audio)`, duration: '3:45' }] : [])
                                ).map((t: any, tIdx: number) => {
                                  const tTitle = typeof t === 'string' ? t : (t.title || t.name || `Track ${tIdx + 1}`);
                                  const tDuration = (typeof t === 'object' && (t.duration || t.length)) ? (t.duration || t.length) : '3:30';
                                  const rawId = typeof t === 'object' && t.id ? t.id : `trk-${tIdx + 1}`;
                                  const uId = `${relUniqueId}_${rawId}`;
                                  const hasRealAudio = Boolean(t?.audio_url || t?.stream_url || t?.file_url || t?.url);
                                  return {
                                    ...(typeof t === 'object' ? t : {}),
                                    id: uId,
                                    originalId: rawId,
                                    title: tTitle,
                                    duration: tDuration,
                                    hasAudio: hasRealAudio,
                                    trackNumber: (typeof t === 'object' && t.number) ? t.number : tIdx + 1
                                  };
                                });

                                const hasAnyAudio = releaseTracks.some((t: any) => t.hasAudio || t.audio_url || t.stream_url || t.url);

                                const isPlayingRelease = Boolean(
                                  profileActivePlaybackTrackId &&
                                  releaseTracks.some((t: any) => t.id === profileActivePlaybackTrackId)
                                );
                                const activeTrackObj = isPlayingRelease
                                  ? (releaseTracks.find((t: any) => t.id === profileActivePlaybackTrackId) || releaseTracks[0])
                                  : releaseTracks[0];
                                
                                return (
                                  <div key={release.id ? `rel-${release.id}-${rIdx}` : `rel-${rIdx}`} className="bg-[#0c0e12] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-2xl relative flex flex-col">
                                    <div className="flex items-center justify-between p-3 border-b border-zinc-800/80 bg-black/40 gap-3 min-w-0 w-full">
                                      <div 
                                        className="flex flex-col items-start gap-1 cursor-pointer group/title min-w-0 flex-1 overflow-hidden"
                                        onClick={() => setSelectedRelease(fullRel)}
                                        title="View Release Details & Full Tracklist"
                                      >
                                        <div className="flex items-center gap-2 min-w-0 w-full overflow-hidden">
                                          <span
                                            className={`px-1.5 py-0.5 rounded border text-[8px] font-mono font-black uppercase tracking-widest shrink-0 ${
                                              String(release.type || fullRel.type || '').toLowerCase() === 'split'
                                                ? 'bg-purple-950/70 text-purple-200 border-purple-500/45'
                                                : 'bg-[#FF9900]/10 text-[#FF9900] border-[#FF9900]/20'
                                            }`}
                                          >
                                            {release.format || release.type || fullRel.type || 'Release'}
                                          </span>
                                          <h4 className="text-xs font-bold text-white uppercase tracking-wider group-hover/title:text-[#FF9900] transition-colors truncate min-w-0 flex-1">
                                            {release.title || fullRel.title}
                                          </h4>
                                        </div>
                                        {(() => {
                                          const coArtists = getCoArtistNames(
                                            fullRel,
                                            selectedUserProfile?.band_id || selectedUserProfile?.id,
                                            selectedUserProfile?.band_name || selectedUserProfile?.name
                                          );
                                          if (coArtists.length === 0) return null;
                                          return (
                                            <span className="text-[9px] font-mono text-purple-300/90 truncate max-w-full">
                                              Split w/ {coArtists.join(' / ')}
                                            </span>
                                          );
                                        })()}
                                        {!hasAnyAudio && (
                                          <span className="text-[9px] font-mono text-amber-500/90 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded inline-flex items-center gap-1 shrink-0">
                                            <span className="text-amber-400 font-bold">*</span> audio files not loaded yet
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <button className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-900/90 hover:bg-purple-800 text-white rounded-md text-[10px] font-black uppercase tracking-wider transition-colors shadow-lg border border-purple-600/40 shrink-0">
                                          <ShoppingCart className="w-3 h-3 shrink-0" />
                                          <span className="whitespace-nowrap">BUY • {release.price || fullRel.price ? (String(release.price || fullRel.price).startsWith('$') ? String(release.price || fullRel.price) : `$${release.price || fullRel.price}`) : '$9.99'}</span>
                                        </button>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4 items-center bg-zinc-950">
                                      <div className="md:col-span-4 flex justify-center">
                                        <div 
                                          onClick={() => setSelectedRelease(fullRel)}
                                          title="View Release Details & Tracklist"
                                          className="relative w-36 h-36 rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 shadow-2xl flex items-center justify-center group cursor-pointer hover:border-[#FF9900]/50 transition-colors shrink-0"
                                        >
                                          {coverSrc ? (
                                            <img 
                                              src={coverSrc} 
                                              alt={release.title || fullRel.title || 'Album Cover'} 
                                              className="w-full h-full object-cover transition-all duration-500 group-hover:scale-105" 
                                              referrerPolicy="no-referrer"
                                              onError={(e) => {
                                                const target = e.currentTarget;
                                                const master = findMasterReleaseCover(release.title || fullRel.title, fetchedBandData?.name || targetProfile?.name);
                                                if (master && target.src !== master) {
                                                  target.src = master;
                                                  target.style.display = 'block';
                                                } else {
                                                  target.style.display = 'none';
                                                }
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
                                                    <div className="flex items-center gap-2 shrink-0 ml-2">
                                                      {!trk.hasAudio && (
                                                        <span className="text-[8px] text-zinc-600 font-mono">* pending file</span>
                                                      )}
                                                      {trk.duration && (
                                                        <span className="text-[9px] text-zinc-500">{trk.duration}</span>
                                                      )}
                                                    </div>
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
                          </div>
                        </div>
                      );

                      return (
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
                      );
                    })()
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
                        key={`format-${link.format || 'opt'}-${idx}`}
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

    {/* Community Band Curator Modal (Lightweight Fan Archiving - No forms required) */}
    <CommunityBandCuratorModal
      key="community-band-curator-modal"
      isOpen={showCuratorModal}
      onClose={() => setShowCuratorModal(false)}
      initialBand={
        communityArchiveMatch ||
        (rawResolvedBandName && rawResolvedBandName !== 'Band' ? (communityBandManager.findMatch(rawResolvedBandName) || communityBandManager.findByName(rawResolvedBandName)) : null) ||
        null
      }
      userProfile={userProfile}
      triggerNotification={triggerNotification}
      onSaved={(updatedBand) => {
        setCommunityArchiveMatch(updatedBand);
        triggerNotification?.(`Community archive for "${updatedBand.name}" updated!`);
      }}
    />

    {/* Band Claim Handover & Alias-Safe Lineup Slot Modal */}
    {communityArchiveMatch && (
      <BandClaimHandoverModal
        key="band-claim-handover-modal"
        isOpen={showClaimModal}
        onClose={() => {
          setShowClaimModal(false);
          setClaimInitialSlot(null);
        }}
        bandRecord={
          {
            ...communityArchiveMatch,
            lineup:
              Array.isArray(displayLineup) && displayLineup.length > 0
                ? displayLineup
                : communityArchiveMatch.lineup || [],
            ...(remoteClaimStatus
              ? {
                  verification_status: remoteClaimStatus.verification_status,
                  is_verified: remoteClaimStatus.is_verified,
                  owner_id: remoteClaimStatus.owner_id,
                }
              : {}),
          }
        }
        currentUserId={userProfile?.id || ''}
        userProfile={userProfile}
        triggerNotification={triggerNotification}
        initialLineupSlotId={claimInitialSlot?.id ?? null}
        initialLineupSlotIndex={claimInitialSlot?.index ?? null}
        initialLineupSlotName={claimInitialSlot?.name ?? null}
        isBandOwner={isBandOwnerOrAdmin}
        pendingLineupClaims={pendingLineupClaimsForBand}
        onClaimSuccess={(claimedBand) => {
          setCommunityArchiveMatch(claimedBand);
          if (isBandVerified(claimedBand)) {
            setRemoteClaimStatus((prev: any) => ({
              ...(prev || {}),
              band_id: claimedBand.id,
              verification_status: claimedBand.verification_status,
              is_verified: true,
              owner_id: claimedBand.owner_id || prev?.owner_id || null,
              pending_lineup_claims: (claimedBand as any).pending_lineup_claims || prev?.pending_lineup_claims || [],
            }));
          } else {
            setRemoteClaimStatus((prev: any) => ({
              ...(prev || {}),
              band_id: claimedBand.id,
              verification_status: claimedBand.verification_status,
              is_verified: false,
              has_pending_claim: true,
              claim_submitted_at: claimedBand.claim_submitted_at || new Date().toISOString(),
              owner_id: null,
            }));
          }
        }}
      />
    )}

    {/* DISCOGRAPHY DETAILS MODAL */}
    <ReleaseDetailsModal
      key="band-release-details-modal"
      release={selectedRelease}
      onClose={() => setSelectedRelease(null)}
      bandName={bData?.name || communityArchiveMatch?.name || selectedUserProfile?.name || fetchedBandData?.name || 'Band'}
    />

    {/* FORMAL BAND BOOKING TRANSMISSION MODAL */}
    <BandBookingModal
      key="band-booking-transmission-modal"
      isOpen={showBandBookingModal}
      onClose={() => setShowBandBookingModal(false)}
      targetProfile={selectedUserProfile || targetProfile || bData || communityArchiveMatch}
      userProfile={userProfile}
      triggerNotification={triggerNotification}
    />

    {/* SUBMIT BAND TO PROMOTER GIG MODAL */}
    <SubmitBandToPromoterModal
      key="promoter-gig-submission-modal-band-view"
      isOpen={showSubmitBandModal}
      onClose={() => setShowSubmitBandModal(false)}
      promoterProfile={selectedUserProfile || targetProfile}
      userProfile={userProfile}
      activeBand={bData || fetchedBandData}
      triggerNotification={triggerNotification}
    />

    {/* PROMOTER EVENTS MODAL (UPCOMING SHOWS, TOURS, FESTIVALS) */}
    <PromoterEventsModal
      key="promoter-events-modal-band-view"
      isOpen={showEventsModal}
      onClose={() => setShowEventsModal(false)}
      promoterProfile={{
        ...(selectedUserProfile || targetProfile || {}),
        band_id: bData?.id || fetchedBandData?.id || (selectedUserProfile || targetProfile)?.band_id,
        band_name: rawResolvedBandName || bData?.band_name || bData?.name || (selectedUserProfile || targetProfile)?.band_name,
        name: rawResolvedBandName || (selectedUserProfile || targetProfile)?.name,
      }}
      userProfile={userProfile}
      shows={allLoadedShowsForProfile.length > 0 ? allLoadedShowsForProfile : shows}
      triggerNotification={triggerNotification}
      openCheckout={openCheckout}
    />

    {/* PROMOTER ARCHIVES MODAL (HISTORIC PAST SHOWS & FESTIVALS) */}
    <PromoterArchivesModal
      key="promoter-archives-modal-band-view"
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
          labelName={storefrontBandData?.band_name || storefrontBandData?.name || selectedUserProfile?.name || 'Band Store'}
          activeBandId={storefrontBandData?.id || selectedUserProfile?.id}
          activeBand={storefrontBandData || selectedUserProfile}
          userProfile={userProfile}
          onClose={() => setIsIsolatedStorefrontOpen(false)}
          triggerNotification={triggerNotification}
          isInline={false}
        />
      </div>
    )}

    {/* MASTER AUDIO UPLOADER MODAL */}
    <MasterAudioUploaderModal
      isOpen={isAudioUploaderOpen}
      onClose={() => setIsAudioUploaderOpen(false)}
      bandId={selectedUserProfile?.band_id || selectedUserProfile?.id || fetchedBandData?.id}
      bandName={selectedUserProfile?.band_name || selectedUserProfile?.name || fetchedBandData?.band_name || 'Band'}
      triggerNotification={triggerNotification}
    />
  </>
);
};
