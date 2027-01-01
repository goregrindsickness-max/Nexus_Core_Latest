import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useChatStore } from '../../../store/useChatStore';
import { Check, Pencil, X, ArrowLeft, Edit2, AlertTriangle, Briefcase, Plus, Ticket, MapPin, Disc, Tag, Pause, Play, Search, Volume2, ChevronDown, Music, Download, PlayCircle, ShoppingCart, SkipBack, Square, SkipForward, UserCheck, UserPlus, MessageSquare, Shield, ShoppingBag, Calendar, Award, Network, Activity, Camera, ArrowUpRight, FileUp, Users, CheckCircle, Flame, Shirt, Building2, Share2 } from 'lucide-react';
import { hasRegisteredWorkspace } from '../../../types';
import { getProfileGlowInfo } from '../../../utils/profileGlow';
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
import { getSupabase, executeWithSchemaResilience } from '../../../supabase';
import { normalizeLoadedProfile, executeSanitizedProfileUpsert } from '../../../services/profileService';
import { BAND_DETAIL_COLUMNS, LABEL_DETAIL_COLUMNS, isMissingColumnQueryError, selectProfilesSafe, cachedSupabaseQuery, fetchCachedShowsList } from '../../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { getEmbedUrl, getCollectionsTrackDuration, extractUUID } from '../../../utils/socialFeedUtils';
import { communityBandManager, isCommunityBandRecord } from '../../../lib/communityBands';
import { isBandUnclaimedSeeded, isBandClaimPending, isBandVerified } from '../../../utils/bandClaimUtils';
import { isMiguelNameOrProfile } from '../../social/utils/profileUtils';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import MarqueeText from '../../MarqueeText';
import BandBookingModal from '../../social/modals/BandBookingModal';
import { ListenerMetric, calculateListenerMetrics } from '../../profile/SonicFootprint';
import { TimelineTab } from '../../profile/TimelineTab';
import { BandcampEmbedCard } from '../../social/embeds/BandcampEmbedCard';
import { ProfileMarketplaceTab } from '../../profile/ProfileMarketplaceTab';
import { GalleryTab } from '../../profile/GalleryTab';
import { CrtTvFrame } from '../../profile/CrtTvFrame';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { resolveLabelLogo, resolveLabelCover } from '../../../utils/bandProfileUtils';
import {
  getLocalLabelSnapshot,
  fetchLabelWorkspaceSnapshot,
  isLabelVerified,
  normalizeVerificationStatus,
} from '../../../services/labelService';
import { formatCaseSensitiveEntityName } from '../../social/navigation/SwipableWorkspaceEntityCard';
import { useLocalePreferences, formatCurrency } from '../../../utils/localePreferences';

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
  feed
}) => {
  const localePrefs = useLocalePreferences();
  const [liveRoutingStats, setLiveRoutingStats] = React.useState<{ toursCount: number; showsCount: number }>({ toursCount: 0, showsCount: 0 });
  const [showBandBookingModal, setShowBandBookingModal] = React.useState(false);
  const [isIsolatedStorefrontOpen, setIsIsolatedStorefrontOpen] = React.useState(false);
  const [storefrontLabelData, setStorefrontLabelData] = React.useState<any>(null);
  const [fetchedBandData, setFetchedBandData] = React.useState<any>(null);
  const [linkedBandData, setLinkedBandData] = React.useState<any>(null);
  const [fetchedProfileData, setFetchedProfileData] = React.useState<any>(null);
  const [fetchedLabelData, setFetchedLabelData] = React.useState<any>(null);
  const [fetchedLabelRoster, setFetchedLabelRoster] = React.useState<any[]>([]);
  const [fetchedLabelCatalog, setFetchedLabelCatalog] = React.useState<any[]>([]);
  const [fetchedLabelTours, setFetchedLabelTours] = React.useState<any[]>([]);
  const [isLabelDataLoading, setIsLabelDataLoading] = React.useState(false);
  const [labelLoadError, setLabelLoadError] = React.useState<string | null>(null);
  const [labelRetryNonce, setLabelRetryNonce] = React.useState(0);
  const [isEditingBio, setIsEditingBio] = React.useState(false);
  const [isEditingTopSong, setIsEditingTopSong] = React.useState(false);
  const [isEditingTicker, setIsEditingTicker] = React.useState(false);
  const [showStickyHeader, setShowStickyHeader] = React.useState(false);
  const [copiedShare, setCopiedShare] = React.useState(false);

  React.useEffect(() => {
    setShowStickyHeader(false);
    setCopiedShare(false);
  }, [selectedUserProfile?.id]);
  const [tickerUpdateText, setTickerUpdateText] = React.useState<string>(() => {
    const targetId = selectedUserProfile?.label_id || selectedUserProfile?.id || 'guest';
    const stored = localStorage.getItem(`nexus_active_ticker_${targetId}`);
    if (stored && stored !== "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES") return stored;
    const ticker = selectedUserProfile?.rosterTicker || selectedUserProfile?.update_ticker || labelRosterTicker;
    if (!ticker || ticker.includes('NAVIGATING THE NEXUS MATRIX') || ticker.includes('EXTREME SONIC') || ticker.includes('SEWER GASKET')) {
      return "No updates posted yet";
    }
    return ticker;
  });

  React.useEffect(() => {
    const targetId = selectedUserProfile?.label_id || selectedUserProfile?.id || 'guest';
    const stored = localStorage.getItem(`nexus_active_ticker_${targetId}`);
    const currentTicker = selectedUserProfile?.rosterTicker || selectedUserProfile?.update_ticker || labelRosterTicker;
    let nextTicker = "No updates posted yet";
    if (stored && stored !== "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES") {
      nextTicker = stored;
    } else if (currentTicker && !currentTicker.includes('NAVIGATING THE NEXUS MATRIX') && !currentTicker.includes('EXTREME SONIC') && !currentTicker.includes('SEWER GASKET')) {
      nextTicker = currentTicker;
    }
    setTickerUpdateText((prev) => (prev === nextTicker ? prev : nextTicker));
  }, [selectedUserProfile?.id, selectedUserProfile?.label_id, labelRosterTicker]);

  const handleSaveTickerUpdate = (newText: string) => {
    const cleanText = newText.slice(0, 200);
    setTickerUpdateText(cleanText);
    const targetId = selectedUserProfile?.label_id || selectedUserProfile?.id || userProfile?.id || 'guest';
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

    const isLabelCtx = Boolean(
      selectedUserProfile?.type === 'label' ||
      selectedUserProfile?.account_type === 'label' ||
      selectedUserProfile?.isLabelProfile === true ||
      (selectedUserProfile?.role || '').toLowerCase().includes('label')
    );

    const ownProfileId = userProfile?.id && userProfile.id !== 'guest' ? String(userProfile.id) : null;
    const isOwnProfileTarget = Boolean(
      ownProfileId && (
        selectedUserProfile?.isYou ||
        String(targetId) === ownProfileId
      )
    );
    if (!isLabelCtx && isOwnProfileTarget && ownProfileId) {
      const supabaseClient = getSupabase();
      if (supabaseClient) {
        executeSanitizedProfileUpsert(
          supabaseClient,
          { id: ownProfileId, update_ticker: cleanText }
        ).catch(err => console.error('[Supabase update_ticker error]:', err));
      }
    }

    if (saveProfileData) {
      saveProfileData(true);
    }
  };

  const baseForRole = selectedUserProfile || targetProfile;
  const baseRoleLower = (baseForRole?.role || baseForRole?.portalRole || baseForRole?.account_type || baseForRole?.type || '').toLowerCase();
  const isLabelContextTarget = Boolean(
    baseForRole?.type === 'label' ||
    baseForRole?.account_type === 'label' ||
    baseForRole?.isLabelProfile === true ||
    baseForRole?.workspace_type === 'label' ||
    baseForRole?.portalRole === 'label' ||
    (baseForRole?.isPersonal !== true && (baseRoleLower === 'label' || baseRoleLower.includes('record label')))
  );

  const isTargetExplicitSelf = Boolean(
    selectedUserProfile?.isYou ||
    targetProfile?.isYou ||
    (isLabelContextTarget && userProfile?.label_id && (selectedUserProfile?.label_id === userProfile.label_id || selectedUserProfile?.id === userProfile.label_id)) ||
    (isLabelContextTarget && userProfile?.id && (selectedUserProfile?.owner_user_id === userProfile.id || targetProfile?.owner_user_id === userProfile.id)) ||
    (!isLabelContextTarget && selectedUserProfile?.id && userProfile?.id && String(selectedUserProfile.id) === String(userProfile.id)) ||
    (selectedUserProfile?.email && userProfile?.email && selectedUserProfile.email.toLowerCase() === userProfile.email.toLowerCase())
  );

  const isOwnerMiguel = !isLabelContextTarget && (
    (isTargetExplicitSelf && isMiguelNameOrProfile(userProfile)) ||
    (!isTargetExplicitSelf && (isMiguelNameOrProfile(selectedUserProfile) || isMiguelNameOrProfile(targetProfile)))
  );

  React.useEffect(() => {
    let isMounted = true;
    async function loadProfileBandDataAndShows() {
      const base = selectedUserProfile || targetProfile;
      if (!base) return;

      if (isMounted) {
        setFetchedBandData(null);
      }

      const initialRoleStr = (base?.role || base?.portalRole || base?.account_type || base?.type || '').toLowerCase();
      const isLabelTarget = Boolean(
        base?.type === 'label' ||
        base?.account_type === 'label' ||
        base?.isLabelProfile === true ||
        base?.workspace_type === 'label' ||
        base?.portalRole === 'label' ||
        (base?.isPersonal !== true && (initialRoleStr === 'label' || initialRoleStr.includes('record label')))
      );

      if (isLabelTarget) {
        if (isMounted) {
          setFetchedProfileData(null);
          setLinkedBandData(null);
          setIsLabelDataLoading(true);
          setLabelLoadError(null);
        }

        const candidateLabelId = base?.label_id || (base?.type === 'label' ? base?.id : null) || null;
        const candidateOwnerId = base?.owner_user_id || (base?.isYou ? userProfile?.id : null) || null;
        const candidateLabelName = base?.label_company_name || base?.label_name || base?.name || '';
        const candidateSlug = String(base?.label_url_slug || base?.slug || base?.handle || '').replace(/^@+/, '').trim();
        const validLabelUUID = candidateLabelId ? extractUUID(candidateLabelId) : null;
        const validOwnerUUID = candidateOwnerId ? extractUUID(candidateOwnerId) : null;
        let hadFetchError = false;

        let labelRow: any = null;
        if (supabase) {
          const LABEL_SELECT_WITH_SCENE = `${LABEL_DETAIL_COLUMNS}, scene_category`;
          const LABEL_SAFE_FALLBACK_COLUMNS =
            'id, owner_id, name, company_name, label_name, slug, custom_slug, handle, headquarters, founded_year, genres, logo_url, avatar_url, banner_url, cover_url, bio, verification_status, is_verified, scene_category, metadata';
          const selectLabelWithFallback = async (applyFilter: (q: any) => any) => {
            let res = await applyFilter(supabase.from('labels').select(LABEL_SELECT_WITH_SCENE));
            if (res?.error && isMissingColumnQueryError(res.error)) {
              res = await applyFilter(supabase.from('labels').select(LABEL_SAFE_FALLBACK_COLUMNS));
              if (res?.error && isMissingColumnQueryError(res.error)) {
                res = await applyFilter(
                  supabase
                    .from('labels')
                    .select('id, owner_id, name, company_name, slug, handle, headquarters, founded_year, genres, logo_url, avatar_url, banner_url, bio, metadata')
                );
              }
            }
            if (res?.error) throw res.error;
            return res?.data || null;
          };

          const labelCacheKey =
            validLabelUUID || validOwnerUUID || candidateSlug.toLowerCase() || candidateLabelName.trim().toLowerCase() || '';
          try {
            if (labelCacheKey) {
              const wrapped = await cachedSupabaseQuery(
                `labels:profile:${labelCacheKey}`,
                async () => {
                  let found: any = null;
                  if (validLabelUUID) {
                    const data = await selectLabelWithFallback((q) => q.eq('id', validLabelUUID).maybeSingle());
                    if (data) found = data;
                  }
                  if (!found && validOwnerUUID) {
                    const data = await selectLabelWithFallback((q) =>
                      q.eq('owner_id', validOwnerUUID).order('updated_at', { ascending: false }).limit(1).maybeSingle()
                    );
                    if (data) found = data;
                  }
                  if (!found && candidateSlug) {
                    const data = await selectLabelWithFallback((q) =>
                      q.or(`slug.eq.${candidateSlug},handle.eq.${candidateSlug}`).limit(1).maybeSingle()
                    );
                    if (data) found = data;
                  }
                  if (!found && candidateLabelName) {
                    const safeName = candidateLabelName.trim();
                    const data = await selectLabelWithFallback((q) =>
                      q.or(`company_name.ilike.%${safeName}%,name.ilike.%${safeName}%`).limit(1).maybeSingle()
                    );
                    if (data) found = data;
                  }
                  return { __cached: true, row: found };
                },
                30_000,
                (val) => Boolean(val && val.__cached)
              );
              labelRow = wrapped?.row || null;
            }
          } catch (_) {
            hadFetchError = true;
          }
        }

        const effectiveLabelId = labelRow?.id || validLabelUUID || candidateLabelId || '';
        const effectiveOwnerId = labelRow?.owner_id || validOwnerUUID || '';
        const effectiveLabelName = labelRow?.company_name || labelRow?.name || candidateLabelName || 'Record Label';

        // Load signed roster artists from `label_roster` + workspace snapshot + userProfile.label_band_roster
        const rosterMap = new Map<string, any>();
        const pushRosterBand = (rb: any) => {
          if (!rb) return;
          const bName = String(rb.band_name || rb.bandName || rb.name || '').trim();
          if (!bName) return;
          const key = bName.toLowerCase();
          if (rosterMap.has(key)) return;
          const matchedComm = communityBandManager.findByName(bName) || communityBandManager.findMatch(bName);
          const matchedAll = Array.isArray(allProfiles)
            ? allProfiles.find((p: any) => (p.type === 'band' || p.isBandProfile) && String(p.name || p.band_name || '').toLowerCase() === key)
            : null;
          rosterMap.set(key, {
            id: rb.band_id || rb.id || matchedComm?.id || matchedAll?.id || `band_${key.replace(/[^a-z0-9]/g, '_')}`,
            band_id: rb.band_id || matchedComm?.id || matchedAll?.id,
            name: bName,
            band_name: bName,
            logo: rb.logo_url || rb.avatar_url || matchedComm?.logo_url || matchedAll?.avatar_url || matchedAll?.avatar || '',
            banner: rb.cover_url || rb.banner_url || matchedComm?.cover_url || matchedComm?.banner_url || matchedAll?.banner_url || null,
            genre: rb.genre || rb.imprint || matchedComm?.genre || matchedAll?.genre || rb.deal_scope || 'Signed Roster Artist',
            homebase: rb.homebase || matchedAll?.homebase || [matchedComm?.city, matchedComm?.state || matchedComm?.state_province, matchedComm?.country].filter(Boolean).join(', ') || '',
            custom_slug: rb.custom_slug || rb.handle || matchedComm?.custom_slug || '',
            bio: rb.bio || matchedComm?.bio || '',
            imprint: rb.imprint || '',
            cycle_status: rb.cycle_status || rb.status || 'Active',
          });
        };

        if (supabase && (effectiveLabelId || effectiveOwnerId)) {
          try {
            const rosterUuid = effectiveLabelId ? extractUUID(effectiveLabelId) : null;
            const ownerUuid = effectiveOwnerId ? extractUUID(effectiveOwnerId) : null;
            if (rosterUuid || ownerUuid) {
              const rosterRows = await cachedSupabaseQuery(
                `labels:roster:${rosterUuid || ownerUuid}`,
                async () => {
                  const rosterQuery = rosterUuid
                    ? supabase.from('label_roster').select('id, label_id, owner_id, band_id, band_name, handle, imprint, deal_scope, cycle_status, status, active_lp').eq('label_id', rosterUuid).limit(50)
                    : supabase.from('label_roster').select('id, label_id, owner_id, band_id, band_name, handle, imprint, deal_scope, cycle_status, status, active_lp').eq('owner_id', ownerUuid).limit(50);
                  const { data, error } = await rosterQuery;
                  if (error) throw error;
                  return Array.isArray(data) ? data : [];
                },
                30_000,
                (val) => Array.isArray(val)
              );
              if (Array.isArray(rosterRows)) rosterRows.forEach(pushRosterBand);
            }
          } catch (_) {
            hadFetchError = true;
          }
        }

        const localSnap = effectiveLabelId ? getLocalLabelSnapshot(effectiveLabelId) : null;
        let wsSnapshot: any = localSnap;
        if (!wsSnapshot && (effectiveOwnerId || userProfile?.id) && effectiveLabelId) {
          try {
            wsSnapshot = await fetchLabelWorkspaceSnapshot(effectiveOwnerId || userProfile?.id, effectiveLabelId);
          } catch (_) {}
        }
        if (Array.isArray(wsSnapshot?.roster)) wsSnapshot.roster.forEach(pushRosterBand);
        if (Array.isArray(labelRow?.metadata?.band_roster)) labelRow.metadata.band_roster.forEach(pushRosterBand);
        if ((base?.isYou || (userProfile?.label_id && effectiveLabelId === userProfile.label_id)) && Array.isArray(userProfile?.label_band_roster)) {
          userProfile.label_band_roster.forEach(pushRosterBand);
        }
        if (Array.isArray(base?.associatedProfiles)) {
          base.associatedProfiles.forEach(pushRosterBand);
        }

        // Also include Community Label Hub bands linked via public.bands.label_id or matching record_label text
        if (supabase && (effectiveLabelId || effectiveLabelName)) {
          try {
            const effLabelUuid = effectiveLabelId ? extractUUID(effectiveLabelId) : null;
            if (effLabelUuid) {
              const byLabelRows = await cachedSupabaseQuery(
                `bands:by_label_id:${effLabelUuid}`,
                async () => {
                  const res = await supabase
                    .from('bands')
                    .select('id, band_name, custom_slug, logo_url, cover_url, city, state_province, country, micro_genres, bio, record_label, label_id')
                    .eq('label_id', effLabelUuid)
                    .limit(60);
                  if (res.error) throw res.error;
                  return Array.isArray(res.data) ? res.data : [];
                },
                60_000,
                (val) => Array.isArray(val)
              );
              if (Array.isArray(byLabelRows)) byLabelRows.forEach(pushRosterBand);
            }
            if (effectiveLabelName) {
              const cleanLabelName = effectiveLabelName.trim();
              const byRecordLabelRows = await cachedSupabaseQuery(
                `bands:by_record_label:${cleanLabelName.toLowerCase()}`,
                async () => {
                  const res = await supabase
                    .from('bands')
                    .select('id, band_name, custom_slug, logo_url, cover_url, city, state_province, country, micro_genres, bio, record_label')
                    .ilike('record_label', cleanLabelName)
                    .limit(60);
                  if (res.error) throw res.error;
                  return Array.isArray(res.data) ? res.data : [];
                },
                60_000,
                (val) => Array.isArray(val)
              );
              if (Array.isArray(byRecordLabelRows)) byRecordLabelRows.forEach(pushRosterBand);
            }
          } catch (_) {
            hadFetchError = true;
          }
        }

        // Local community bands fallback (instantaneous offline/seeded display)
        const targetLabelLower = effectiveLabelName.trim().toLowerCase();
        communityBandManager.getAll().forEach((cb: any) => {
          const cbLid = String(cb?.label_id || '').trim().toLowerCase();
          const cbRecordLabel = String(cb?.record_label || cb?.label_name || cb?.label || '').trim().toLowerCase();
          if (
            (effectiveLabelId && cbLid && cbLid === String(effectiveLabelId).trim().toLowerCase()) ||
            (targetLabelLower && cbRecordLabel && cbRecordLabel === targetLabelLower)
          ) {
            pushRosterBand(cb);
          }
        });

        const resolvedRoster = Array.from(rosterMap.values());
        const rosterBandUuids = Array.from(
          new Set(
            resolvedRoster
              .map((rb) => extractUUID(rb.band_id || rb.id))
              .filter((id): id is string => Boolean(id))
          )
        );

        // Load real label catalog releases (direct label matches + aggregated releases from linked roster bands)
        const catalogMap = new Map<string, any>();
        const pushRelease = (rel: any) => {
          if (!rel) return;
          const title = String(rel.title || rel.album_title || rel.name || '').trim();
          if (!title) return;
          const artist = String(rel.artist || rel.band_name || rel.band || effectiveLabelName || '').trim();
          const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
          if (catalogMap.has(key)) return;
          catalogMap.set(key, {
            ...rel,
            id: rel.id || `rel_${catalogMap.size + 1}`,
            title,
            artist,
            format: rel.format || rel.type || 'Release',
            releaseYear: rel.release_year || rel.releaseYear || rel.release_date || rel.year || '',
            cover_url: getReleaseCoverUrl(rel),
            price: rel.price ?? rel.retail_price ?? undefined,
          });
        };

        if (Array.isArray(wsSnapshot?.catalog)) wsSnapshot.catalog.forEach(pushRelease);
        if (Array.isArray(base?.musicCatalog)) base.musicCatalog.forEach(pushRelease);
        if (supabase && effectiveLabelName) {
          try {
            const effLabelUuid = effectiveLabelId ? extractUUID(effectiveLabelId) : null;
            const relRows = await cachedSupabaseQuery(
              `releases:by_label:${effLabelUuid || effectiveLabelName.trim().toLowerCase()}`,
              async () => {
                const { data, error } = await supabase
                  .from('releases')
                  .select('id, title, band, band_id, type, release_date, cover_url, cover_image, tracks, label, label_id')
                  .or(effLabelUuid ? `label_id.eq.${effLabelUuid},label.ilike.%${effectiveLabelName}%` : `label.ilike.%${effectiveLabelName}%`)
                  .limit(60);
                if (error) throw error;
                return Array.isArray(data) ? data : [];
              },
              60_000,
              (val) => Array.isArray(val)
            );
            if (Array.isArray(relRows)) relRows.forEach(pushRelease);
          } catch (_) {
            hadFetchError = true;
          }
        }
        if (supabase && rosterBandUuids.length > 0) {
          try {
            const sortedBandKey = [...rosterBandUuids].sort().join(',');
            const bandRelRows = await cachedSupabaseQuery(
              `releases:by_roster:${sortedBandKey}`,
              async () => {
                const { data, error } = await supabase
                  .from('releases')
                  .select('id, title, band, band_id, type, release_date, cover_url, cover_image, tracks, label, label_id')
                  .in('band_id', rosterBandUuids)
                  .limit(100);
                if (error) throw error;
                return Array.isArray(data) ? data : [];
              },
              60_000,
              (val) => Array.isArray(val)
            );
            if (Array.isArray(bandRelRows)) bandRelRows.forEach(pushRelease);
          } catch (_) {
            hadFetchError = true;
          }
        }

        // Load real upcoming shows for signed roster artists
        let matchingRosterShows: any[] = [];
        if (supabase && resolvedRoster.length > 0 && !isEgressCircuitBreakerActive()) {
          try {
            const allShows = await fetchCachedShowsList(supabase, { limit: 500, ascending: true });
            if (Array.isArray(allShows)) {
              const rosterNames = resolvedRoster.map((r) => r.name.toLowerCase());
              matchingRosterShows = allShows.filter((s: any) => {
                const hay = `${s.headliner || ''} ${s.band_name || ''} ${s.title || ''} ${s.lineup || ''}`.toLowerCase();
                return rosterNames.some((bn) => bn && hay.includes(bn));
              }).slice(0, 6);
            }
          } catch (_) {}
        }

        if (isMounted) {
          setFetchedLabelData(labelRow);
          setFetchedLabelRoster(resolvedRoster);
          setFetchedLabelCatalog(Array.from(catalogMap.values()));
          setFetchedLabelTours(matchingRosterShows);
          setLiveRoutingStats({ toursCount: resolvedRoster.length, showsCount: matchingRosterShows.length });
          setIsLabelDataLoading(false);
          setLabelLoadError(
            hadFetchError && !labelRow && resolvedRoster.length === 0 && catalogMap.size === 0
              ? 'Could not load record label data right now.'
              : null
          );
        }
        return;
      }

      if (isMounted) {
        setFetchedLabelData(null);
        setFetchedLabelRoster([]);
        setFetchedLabelCatalog([]);
        setFetchedLabelTours([]);
        setIsLabelDataLoading(false);
        setLabelLoadError(null);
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
                      (row: any) => !isBandUnclaimedSeeded(row) && !isBandClaimPending(row)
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
              if (base?.isYou || selectedUserProfile?.isYou) {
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
    return () => { isMounted = false; };
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.console_handle, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, supabase, labelRetryNonce]);

  const baseTarget = selectedUserProfile || targetProfile || {};

  const targetRole = (baseTarget?.role || baseTarget?.portalRole || baseTarget?.account_type || baseTarget?.type || '').toLowerCase();

  const isLabelProfileTarget = Boolean(
    baseTarget?.type === 'label' ||
    baseTarget?.account_type === 'label' ||
    baseTarget?.isLabelProfile === true ||
    baseTarget?.workspace_type === 'label' ||
    baseTarget?.portalRole === 'label' ||
    (baseTarget?.isPersonal !== true && (targetRole === 'label' || targetRole.includes('record label')))
  );

  const isExplicitPersonal = !!(
    baseTarget?.isPersonal ||
    baseTarget?.type === 'user' ||
    baseTarget?.isBandProfile === false ||
    targetRole === 'fan' ||
    targetRole.includes('industry') ||
    targetRole === 'member' ||
    targetRole === 'creative' ||
    targetRole === 'promoter' ||
    isLabelProfileTarget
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

  const isSelfLabelOwner = Boolean(
    isLabelProfileTarget && (
      baseTarget?.isYou ||
      selectedUserProfile?.isYou ||
      (userProfile?.label_id && (baseTarget?.label_id === userProfile.label_id || baseTarget?.id === userProfile.label_id)) ||
      (userProfile?.id && (baseTarget?.owner_user_id === userProfile.id || fetchedLabelData?.owner_id === userProfile.id))
    )
  );

  const effTarget = isLabelProfileTarget ? (() => {
    const lm = {
      ...((isSelfLabelOwner ? (userProfile as any)?.label_metadata : null) || {}),
      ...(fetchedLabelData?.metadata || {}),
      ...(baseTarget?.label_metadata || {}),
    };
    const resolvedName = String(
      fetchedLabelData?.company_name ||
      fetchedLabelData?.name ||
      baseTarget?.label_company_name ||
      baseTarget?.label_name ||
      baseTarget?.name ||
      (isSelfLabelOwner ? userProfile?.label_company_name : '') ||
      lm?.label_company_name ||
      lm?.label_name ||
      'Record Label'
    ).trim();
    const rawSlug = String(
      fetchedLabelData?.slug ||
      fetchedLabelData?.handle ||
      baseTarget?.label_url_slug ||
      baseTarget?.slug ||
      baseTarget?.handle ||
      (isSelfLabelOwner ? userProfile?.label_url_slug : '') ||
      lm?.label_url_slug ||
      lm?.handle ||
      resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
      'record-label'
    ).replace(/^@+/, '').trim();
    const resolvedHandle = `@${rawSlug}`;
    const resolvedLogo =
      fetchedLabelData?.logo_url ||
      fetchedLabelData?.avatar_url ||
      resolveLabelLogo(
        isSelfLabelOwner ? userProfile : { label_avatar: baseTarget?.label_avatar || baseTarget?.avatar, label_metadata: lm },
        baseTarget?.label_avatar || baseTarget?.avatar || baseTarget?.avatar_url
      ) ||
      '';
    const resolvedBanner =
      fetchedLabelData?.banner_url ||
      resolveLabelCover(
        isSelfLabelOwner ? userProfile : { label_banner: baseTarget?.label_banner || baseTarget?.banner, label_metadata: lm },
        baseTarget?.label_banner || baseTarget?.banner || baseTarget?.banner_url || baseTarget?.cover_url
      ) ||
      null;
    const resolvedHq = String(
      fetchedLabelData?.headquarters ||
      baseTarget?.headquarters ||
      baseTarget?.location ||
      (isSelfLabelOwner ? (userProfile as any)?.label_headquarters : '') ||
      lm?.headquarters ||
      'USA / Global'
    ).trim();
    const resolvedFounded =
      fetchedLabelData?.founded_year ||
      baseTarget?.founded_year ||
      (isSelfLabelOwner ? (userProfile as any)?.label_founded_year : undefined) ||
      lm?.founded_year ||
      undefined;
    const resolvedGenres = Array.isArray(fetchedLabelData?.genres) && fetchedLabelData.genres.length > 0
      ? fetchedLabelData.genres
      : Array.isArray(baseTarget?.genres) && baseTarget.genres.length > 0
        ? baseTarget.genres
        : (isSelfLabelOwner && Array.isArray((userProfile as any)?.label_genres) ? (userProfile as any).label_genres : (Array.isArray(lm?.genres) ? lm.genres : []));
    const resolvedBio = String(
      fetchedLabelData?.bio ||
      lm?.bio ||
      baseTarget?.bio ||
      (isSelfLabelOwner ? ((userProfile as any)?.label_bio || (portalRole === 'label' ? profileBlurb : '')) : '') ||
      `Official record label headquarters for ${resolvedName}.`
    ).trim();
    const resolvedId = fetchedLabelData?.id || baseTarget?.label_id || baseTarget?.id || (isSelfLabelOwner ? userProfile?.label_id : null) || null;

    const rawVerifStatus =
      fetchedLabelData?.verification_status ??
      lm?.verification_status ??
      baseTarget?.verification_status;
    const rawIsVerified =
      fetchedLabelData?.is_verified !== undefined
        ? fetchedLabelData.is_verified
        : lm?.is_verified !== undefined
        ? lm.is_verified
        : baseTarget?.is_verified;
    const resolvedVerifStatus = normalizeVerificationStatus(rawVerifStatus, rawIsVerified);
    const resolvedIsVerified = isLabelVerified({
      verification_status: resolvedVerifStatus,
      is_verified: rawIsVerified,
    });

    return {
      id: resolvedId,
      label_id: resolvedId,
      owner_user_id: fetchedLabelData?.owner_id || baseTarget?.owner_user_id || (isSelfLabelOwner ? userProfile?.id : undefined),
      name: resolvedName,
      full_name: resolvedName,
      label_company_name: resolvedName,
      label_name: resolvedName,
      slug: rawSlug,
      label_url_slug: rawSlug,
      handle: resolvedHandle,
      console_handle: resolvedHandle,
      avatar: resolvedLogo || null,
      avatar_url: resolvedLogo || null,
      logo_url: resolvedLogo || null,
      label_avatar: resolvedLogo || null,
      banner: resolvedBanner,
      banner_url: resolvedBanner,
      cover_url: resolvedBanner,
      label_banner: resolvedBanner,
      location: resolvedHq,
      headquarters: resolvedHq,
      homebase: resolvedHq,
      founded_year: resolvedFounded,
      genres: resolvedGenres,
      bio: resolvedBio,
      contact_email: fetchedLabelData?.contact_email || lm?.contact_email || baseTarget?.contact_email || null,
      website: fetchedLabelData?.website || lm?.website || baseTarget?.website || null,
      bandcamp: fetchedLabelData?.bandcamp || lm?.bandcamp || baseTarget?.bandcamp || null,
      instagram: fetchedLabelData?.instagram || lm?.instagram || baseTarget?.instagram || null,
      spotify: fetchedLabelData?.spotify || lm?.spotify || baseTarget?.spotify || null,
      verification_status: resolvedVerifStatus,
      is_verified: resolvedIsVerified,
      role: 'Record Label',
      account_type: 'label',
      type: 'label',
      portalRole: 'label',
      workspace_type: 'label',
      isLabelProfile: true,
      isPersonal: false,
      isBandProfile: false,
      isYou: isSelfLabelOwner,
      associatedProfiles: fetchedLabelRoster.length > 0 ? fetchedLabelRoster : (Array.isArray(baseTarget?.associatedProfiles) ? baseTarget.associatedProfiles : []),
      musicCatalog: fetchedLabelCatalog.length > 0 ? fetchedLabelCatalog : (Array.isArray(baseTarget?.musicCatalog) ? baseTarget.musicCatalog : []),
      followersCount: baseTarget?.followersCount ?? 0,
      followingCount: baseTarget?.followingCount ?? 0,
    };
  })() : {
    ...baseTarget,
    ...(fetchedProfileData ? {
      full_name: fetchedProfileData.full_name || fetchedProfileData.name || baseTarget.full_name || baseTarget.name,
      name: fetchedProfileData.full_name || fetchedProfileData.name || baseTarget.name,
      console_handle: (baseTarget?.isYou || selectedUserProfile?.isYou)
        ? (isOwnerMiguel ? '@bdmCEO' : (userProfile?.console_handle || userProfile?.handle || (userProfile?.name ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : '@member')))
        : (fetchedProfileData.console_handle || fetchedProfileData.username || fetchedProfileData.handle || baseTarget.console_handle || (isOwnerMiguel ? '@bdmCEO' : '@member')),
      handle: (baseTarget?.isYou || selectedUserProfile?.isYou)
        ? (isOwnerMiguel ? '@bdmCEO' : (userProfile?.console_handle || userProfile?.handle || (userProfile?.name ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : '@member')))
        : (fetchedProfileData.console_handle || fetchedProfileData.username || fetchedProfileData.handle || baseTarget.handle || (isOwnerMiguel ? '@bdmCEO' : '@member')),
      city: fetchedProfileData.city || baseTarget.city,
      state_province: fetchedProfileData.state_province || baseTarget.state_province,
      country: fetchedProfileData.country || baseTarget.country,
      registered_workspaces: fetchedProfileData.registered_workspaces || baseTarget.registered_workspaces,
      allowed_workspaces: fetchedProfileData.allowed_workspaces || baseTarget.allowed_workspaces,
      homebase: fetchedProfileData.homebase || baseTarget.homebase,
      location: formatLocationDisplay(fetchedProfileData) || baseTarget.location,
      bio: (fetchedProfileData.bio !== undefined && fetchedProfileData.bio !== null && fetchedProfileData.bio !== '')
        ? fetchedProfileData.bio
        : ((baseTarget?.isYou || selectedUserProfile?.isYou || (userProfile?.id && (baseTarget?.id === userProfile.id || selectedUserProfile?.id === userProfile.id)))
            ? (profileBlurb || (userProfile as any)?.bio || baseTarget?.bio || '')
            : (baseTarget?.bio || '')),
      avatar: fetchedProfileData.avatar_url || fetchedProfileData.avatar || baseTarget.avatar,
      avatar_url: fetchedProfileData.avatar_url || fetchedProfileData.avatar || baseTarget.avatar_url,
      top_song_url: fetchedProfileData.top_song_url !== undefined && fetchedProfileData.top_song_url !== null && fetchedProfileData.top_song_url !== '' ? fetchedProfileData.top_song_url : baseTarget?.top_song_url,
      top_song_title: fetchedProfileData.top_song_title || fetchedProfileData.favoriteSong || baseTarget?.top_song_title || baseTarget?.favoriteSong,
      favoriteSong: fetchedProfileData.favoriteSong || fetchedProfileData.top_song_title || baseTarget?.favoriteSong || baseTarget?.top_song_title,
      top_song_artist: fetchedProfileData.top_song_artist || baseTarget?.top_song_artist,
      featured_youtube_url: fetchedProfileData.featured_youtube_url || fetchedProfileData.top_song_url || baseTarget?.featured_youtube_url,
    } : {}),
    ...(bData ? {
      name: bData.band_name || bData.name || baseTarget.name,
      band_name: bData.band_name || bData.name || baseTarget.band_name,
      avatar: bData.logo_url || bData.avatar_url || baseTarget.avatar || baseTarget.avatar_url,
      avatar_url: bData.logo_url || bData.avatar_url || baseTarget.avatar_url || baseTarget.avatar,
      banner: bData.cover_url || bData.banner_url || baseTarget.banner || baseTarget.banner_url,
      banner_url: bData.cover_url || bData.banner_url || baseTarget.banner_url || baseTarget.banner,
      cover_url: bData.cover_url || baseTarget.cover_url,
      logo_url: bData.logo_url || baseTarget.logo_url,
      city: bData.city || baseTarget.city,
      state_province: bData.state_province || baseTarget.state_province,
      country: bData.country || baseTarget.country,
      homebase: bData.homebase || formatLocationDisplay(bData) || baseTarget.homebase,
      bio: bData.bio || baseTarget.bio,
      custom_slug: isArtistOrBand ? (bData.custom_slug || baseTarget.custom_slug) : (fetchedProfileData?.custom_slug || baseTarget.custom_slug),
      console_handle: (baseTarget?.isYou || selectedUserProfile?.isYou)
        ? (isOwnerMiguel ? '@bdmCEO' : (userProfile?.console_handle || userProfile?.handle || (userProfile?.name ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : '@member')))
        : (isArtistOrBand && bData.custom_slug ? `@${bData.custom_slug.replace('@', '')}` : (baseTarget.console_handle || baseTarget.handle || (isOwnerMiguel ? '@bdmCEO' : '@member'))),
      genre: bData.genre || baseTarget.genre,
      genre_tags: bData.genre_tags || (bData.genre ? [bData.genre] : baseTarget.genre_tags),
      lineup: bData.lineup || baseTarget.lineup,
      streaming_url: bData.streaming_url || baseTarget.streaming_url,
      featured_youtube_url: bData.featured_youtube_url || baseTarget.featured_youtube_url,
      metal_archives_url: bData.metal_archives_url || baseTarget.metal_archives_url,
      booking_email: bData.booking_email || baseTarget.booking_email,
      booking_phone: bData.booking_phone || baseTarget.booking_phone,
    } : {
      name: baseTarget?.name || baseTarget?.legalName || baseTarget?.full_name || 'User',
      console_handle: (baseTarget?.isYou || selectedUserProfile?.isYou)
        ? (isOwnerMiguel ? '@bdmCEO' : (userProfile?.console_handle || userProfile?.handle || (userProfile?.name ? `@${userProfile.name.replace(/\s+/g, '_').toLowerCase()}` : '@member')))
        : (baseTarget?.console_handle || baseTarget?.handle || (
            targetRole === 'industry_pro' 
              ? (userProfile?.console_handle || userProfile?.handle || (isOwnerMiguel ? '@bdmCEO' : '@pro_user'))
              : '@user'
          ))
    })
  };

  const prof = effTarget;

  // Sync follow state globally across all components
  React.useEffect(() => {
    const handleGlobalFollowUpdate = () => {
      if (!selectedUserProfile) return;
      const targetObj = { ...selectedUserProfile, ...baseTarget, ...effTarget };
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
  const userPresence = useUserPresence(effTarget?.id || effTarget?.email || effTarget?.handle || effTarget?.name || selectedUserProfile?.id || selectedUserProfile?.email || selectedUserProfile?.name);
  if (!selectedUserProfile) return null;
  const isOnline = selectedUserProfile?.isYou || userPresence?.isOnline || userPresence?.formatted?.statusType === 'online';
  const isRecentlyActive = userPresence?.formatted?.isRecentlyActive || userPresence?.formatted?.statusType === 'recent';
  const workspaces = isLabelProfileTarget ? [] : (prof?.registered_workspaces || prof?.workspaces || (prof?.isYou || prof?.id === userProfile?.id ? (userProfile?.registered_workspaces || userProfile?.workspaces) : []) || []);
  const isPro = prof?.is_pro === true;
  const r = (prof?.portalRole || prof?.role || prof?.account_type || targetRole || '').toLowerCase();
  const isBandProfile = !isLabelProfileTarget && !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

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
  
  const cardTheme = resolveProfileCardTheme(effTarget, 'label');
  const isCardYou = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);
  const rawLabelTitle =
    effTarget.full_name ||
    effTarget.name ||
    effTarget.legalName ||
    effTarget.band_name ||
    (selectedUserProfile as any)?.full_name ||
    selectedUserProfile?.name ||
    'Record Label';
  const cardDisplayName = isLabelProfileTarget
    ? formatCaseSensitiveEntityName(rawLabelTitle)
    : rawLabelTitle;
  const cardHandle =
    effTarget?.console_handle ||
    effTarget?.handle ||
    selectedUserProfile?.console_handle ||
    selectedUserProfile?.handle ||
    'label';
  const cardAvatarUrl =
    effTarget.avatar || effTarget.avatar_url || effTarget.label_avatar || selectedUserProfile?.avatar || '';
  const cardFallbackInitials =
    String(cardDisplayName)
      .replace(/^@+/, '')
      .trim()
      .split(/\s+/)
      .map((part: string) => part[0])
      .filter(Boolean)
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'L';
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
    const isCurrentlyFollowed =
      isProfileFollowedGlobally(effTarget) || isProfileFollowedGlobally(selectedUserProfile);
    const nextFollowed = !isCurrentlyFollowed;
    saveFollowStateGlobally(effTarget, nextFollowed);
    saveFollowStateGlobally(selectedUserProfile, nextFollowed);
    const diff = nextFollowed ? 1 : -1;
    setSelectedUserProfile((prev: any) => {
      if (!prev) return null;
      return {
        ...prev,
        isFollowed: nextFollowed,
        followersCount: Math.max(0, (prev.followersCount ?? prev.followers ?? 0) + diff),
        followers: Math.max(0, (prev.followersCount ?? prev.followers ?? 0) + diff),
      };
    });
    if (setLiveProfileStats) {
      setLiveProfileStats((prev: any) =>
        prev
          ? {
              ...prev,
              followers: Math.max(0, (prev.followers || 0) + diff),
              isFollowedByMe: nextFollowed,
            }
          : {
              followers: Math.max(0, diff),
              following: 0,
              shares: 0,
              isFollowedByMe: nextFollowed,
            }
      );
    }
    if (handleFollowProfile) {
      const targetToFollow = {
        ...selectedUserProfile,
        id: selectedUserProfile?.raw_id || selectedUserProfile?.id,
        name: effTarget?.name || selectedUserProfile?.name || selectedUserProfile?.label_company_name,
        role: 'Label',
        type: 'label',
      };
      await handleFollowProfile(targetToFollow, nextFollowed ? 'follow' : 'unfollow');
    }
  };

  const handleShareProfile = async () => {
    const cleanHandle = String(cardHandle || 'label').replace(/^@+/, '');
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
              {/* Soft unclipped ambient Amber radial aura behind hero */}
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
                      const avatarImg = effTarget.avatar || effTarget.avatar_url || effTarget.label_avatar || selectedUserProfile.avatar;
                      triggerPictureViewer?.({
                        photoId: `avatar_${effTarget.id || selectedUserProfile.id || 'avatar'}`,
                        profileId: effTarget.id || selectedUserProfile.id,
                        username: effTarget.name || selectedUserProfile.name || 'Record Label',
                        avatarUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        imageUrl: typeof avatarImg === 'string' ? avatarImg : undefined,
                        title: 'Profile Avatar Picture',
                        caption: `Profile avatar picture of ${effTarget.name || selectedUserProfile.name}`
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
                        const displayAvatar = effTarget.avatar || effTarget.avatar_url || effTarget.label_avatar || selectedUserProfile.avatar || '';
                        if (displayAvatar && typeof displayAvatar === 'string' && (displayAvatar.startsWith('http') || displayAvatar.startsWith('data:image') || displayAvatar.startsWith('/'))) {
                          return <img src={displayAvatar} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />;
                        }
                        return <span className="font-bold text-orange-400">{(effTarget.name || selectedUserProfile.name || 'L').slice(0, 2).toUpperCase()}</span>;
                      })()}
                      
                      {selectedUserProfile.isYou && (
                        <div 
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover/avatar:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                          onClick={() => {
                            setSelectedUserProfile(null);
                            setLeftDrawerOpen?.(true);
                            setDrawerCurrentView?.('profile');
                          }}
                        >
                          <Edit2 className="w-4 h-4 text-white" />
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
                        <span className={`relative inline-flex rounded-full h-4 w-4 sm:h-4.5 sm:w-4.5 border-2 border-[#070709] ${
                          isOnline
                            ? 'bg-emerald-500 ring-1 ring-emerald-400/60'
                            : isRecentlyActive
                            ? 'bg-amber-500 ring-1 ring-amber-400/50'
                            : 'bg-zinc-600'
                        }`} />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Identity: Display Name, Copyable Handle & Clean Inline Metadata */}
                <div className="w-full mt-0.5">
                  <h2 className={`text-2xl font-black text-white ${isLabelProfileTarget ? '' : 'uppercase'} tracking-tight font-display leading-tight`}>
                    <span>{cardDisplayName}</span>
                    {selectedUserProfile.isYou && (
                      <Shield className={`inline-block align-middle ml-2 -mt-0.5 w-4 h-4 shrink-0 ${cardTheme.accentIconClass}`} />
                    )}
                  </h2>

                  <ProfileHandleAndMeta
                    theme={cardTheme}
                    handle={cardHandle}
                    metaItems={[
                      formatLocationDisplay(effTarget),
                      effTarget?.founded_year ? `Est. ${effTarget.founded_year}` : null,
                      'Record Label',
                    ]}
                    triggerNotification={triggerNotification}
                  />

                  {isLabelProfileTarget && effTarget?.verification_status !== 'verified_official' && !effTarget?.is_verified && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-500/40 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
                        Unclaimed Label — Claim this page
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent('nexus_open_workspace_registration', {
                              detail: { role: 'label', claimLabelId: effTarget.id, claimLabelName: effTarget.name },
                            })
                          );
                          triggerNotification?.(`Start verification to claim ${effTarget.name}.`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-purple-600/20 hover:bg-purple-600/35 border border-purple-400/50 text-[10px] font-mono font-bold uppercase tracking-wider text-purple-200 transition-colors cursor-pointer"
                      >
                        Claim Page
                      </button>
                    </div>
                  )}

                  {isLabelProfileTarget &&
                    (effTarget?.contact_email ||
                      effTarget?.website ||
                      effTarget?.bandcamp ||
                      effTarget?.instagram ||
                      effTarget?.spotify) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {effTarget.website && (
                          <a
                            href={String(effTarget.website).startsWith('http') ? effTarget.website : `https://${effTarget.website}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-[10px] font-mono text-zinc-200 hover:text-white transition-colors"
                          >
                            Website
                          </a>
                        )}
                        {effTarget.bandcamp && (
                          <a
                            href={String(effTarget.bandcamp).startsWith('http') ? effTarget.bandcamp : `https://${effTarget.bandcamp}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-[10px] font-mono text-cyan-300 hover:text-cyan-200 transition-colors"
                          >
                            Bandcamp
                          </a>
                        )}
                        {effTarget.instagram && (
                          <a
                            href={
                              String(effTarget.instagram).startsWith('http')
                                ? effTarget.instagram
                                : `https://instagram.com/${String(effTarget.instagram).replace(/^@+/, '')}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-[10px] font-mono text-fuchsia-300 hover:text-fuchsia-200 transition-colors"
                          >
                            Instagram
                          </a>
                        )}
                        {effTarget.spotify && (
                          <a
                            href={String(effTarget.spotify).startsWith('http') ? effTarget.spotify : `https://${effTarget.spotify}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-0.5 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-[10px] font-mono text-emerald-300 hover:text-emerald-200 transition-colors"
                          >
                            Spotify
                          </a>
                        )}
                        {effTarget.contact_email && (
                          <a
                            href={`mailto:${effTarget.contact_email}`}
                            className="px-2 py-0.5 rounded-md bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700/80 text-[10px] font-mono text-amber-200 hover:text-amber-100 transition-colors"
                          >
                            Email
                          </a>
                        )}
                      </div>
                    )}

                  {/* Tiered Action Hierarchy: Dominant Amber Follow CTA + Unified Dark-Glass Utility Rail + Recessed Stats */}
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

                    const showJoinTeam = !isPersonalOrFan && (
                      effTarget?.isBandProfile || 
                      effTarget?.type === 'band' || 
                      r.includes('band') || 
                      r.includes('artist') || 
                      r.includes('creative') || 
                      r.includes('label')
                    );

                    const showStorefront = !isPersonalOrFan && (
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

                    const isPendingJoin = bandJoinRequests?.some((req: any) => req.band_name === selectedUserProfile.name && req.user_email === userProfile?.email && req.status === 'pending');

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

                        {(showStorefront || showJoinTeam) && (
                          <div className="flex flex-wrap items-center gap-2">
                            {showStorefront && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const targetData = effTarget || selectedUserProfile;
                                  setStorefrontLabelData(targetData);
                                  setIsIsolatedStorefrontOpen(true);
                                }}
                                className={`flex-1 min-h-[40px] px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer ${cardTheme.utilityBtnClass}`}
                              >
                                <ShoppingCart className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                                <span>Storefront</span>
                              </button>
                            )}

                            {showJoinTeam && !isYou && (
                              isPendingJoin ? (
                                <button
                                  type="button"
                                  disabled
                                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/[0.02] border border-white/[0.06] text-zinc-500 text-[11px] font-bold flex items-center justify-center gap-1.5 uppercase font-mono cursor-not-allowed"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  <span>Pending</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const newReq = {
                                      id: `join_req_${Date.now()}`,
                                      band_id: 'unknown_band_id',
                                      band_name: selectedUserProfile.name,
                                      user_id: userProfile?.id || `user_${Date.now()}`,
                                      user_name: userProfile?.name || 'Unknown User',
                                      user_email: userProfile?.email || 'unknown@example.com',
                                      role_requested: userProfile?.role || 'Crew',
                                      status: 'pending',
                                      created_at: new Date().toISOString()
                                    };
                                    if (setBandJoinRequests) {
                                      queueMicrotask(() => { setBandJoinRequests((prev: any) => [...(prev || []), newReq]); });
                                      triggerNotification?.(`Sent request to join ${selectedUserProfile.name}`);
                                    }
                                  }}
                                  className={`flex-1 min-h-[40px] px-3 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors uppercase font-mono tracking-wide cursor-pointer ${cardTheme.utilityBtnClass}`}
                                >
                                  <UserPlus className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                                  <span>Join Team</span>
                                </button>
                              )
                            )}
                          </div>
                        )}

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
                              label: 'Roster',
                              value: fetchedLabelRoster.length,
                            },
                          ]}
                          className="mt-1"
                        />
                      </div>
                    );
                  })()}
                </div>
              </div>

                {/* Dynamic Workspace / Label Badges */}
                {(() => {
                  const prof = effTarget;
                  if (isLabelProfileTarget) {
                    const labelBadges: Array<{ label: string; classes: string }> = [
                      {
                        label: '💿 RECORD LABEL',
                        classes: 'bg-amber-950/80 border border-amber-500/60 text-amber-300',
                      },
                    ];
                    if (Array.isArray(prof?.genres)) {
                      prof.genres.filter(Boolean).slice(0, 3).forEach((g: string) => {
                        labelBadges.push({
                          label: String(g).toUpperCase(),
                          classes: 'bg-white/[0.04] border border-white/[0.08] text-zinc-300',
                        });
                      });
                    }
                    return (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {labelBadges.map((b, idx) => (
                          <span
                            key={`label-badge-${b.label}-${idx}`}
                            className={`inline-flex items-center gap-1 text-[9px] font-mono font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${b.classes}`}
                          >
                            {b.label}
                          </span>
                        ))}
                      </div>
                    );
                  }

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
                  const isBandProfile = !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

                  if (!isBandProfile) {
                    if (isProAccount) {
                      badgesToRender.push({
                        label: '⚡ INDUSTRY PRO',
                        classes: 'bg-purple-950/80 border border-purple-500/50 text-purple-300'
                      });
                    } else {
                      badgesToRender.push({
                        label: '🤘 FAN SUPPORTER',
                        classes: 'bg-cyan-950/80 border border-cyan-500/50 text-cyan-300'
                      });
                    }
                  }

                  const isMiguelProfile = !selectedUserProfile.isBandProfile && selectedUserProfile.type !== 'band' && isMiguelNameOrProfile(selectedUserProfile);

                  if (isMiguelProfile) {
                    badgesToRender.push({
                      label: '👑 Founder',
                      classes: 'bg-rose-950/80 border border-rose-500/50 text-rose-300'
                    });
                    badgesToRender.push({
                      label: '🌀 Nexus Overlord',
                      classes: 'bg-amber-950/80 border border-amber-500/50 text-amber-300'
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
                    (() => {
                      const roleLower = String(prof?.role || '').toLowerCase();
                      return (
                        roleLower === 'musician' ||
                        roleLower.includes('guitar') ||
                        roleLower.includes('drum') ||
                        roleLower.includes('vocal') ||
                        roleLower.includes('bass')
                      );
                    })() ||
                    (isTargetSelf && ((userProfile?.band_id && String(userProfile.band_id) !== String(userProfile?.id || '')) || (typeof userProfile?.band_name === 'string' && userProfile.band_name.trim()) || userProfile?.band_profile_id)) ||
                    (isTargetSelf && isMiguelProfile)
                  );

                  if (isTiedToBand) {
                    badgesToRender.push({
                      label: '🎸 Musician',
                      classes: 'bg-[#39ff14]/10 border border-[#39ff14]/40 text-[#39ff14]'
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

                  const hasPromoterBadge = Boolean(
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
                      classes: 'bg-amber-950/80 border border-amber-500/50 text-amber-300'
                    });
                  }

                  const confirmedLabelIdBadge = prof?.label_id && String(prof.label_id) !== String(prof?.id || '') ? prof.label_id : null;
                  const validLabelNameBadge = (typeof prof?.label_name === 'string' && prof.label_name.trim()) || (typeof prof?.labelName === 'string' && prof.labelName.trim()) || (typeof prof?.label_metadata?.label_name === 'string' && prof.label_metadata.label_name.trim()) || '';

                  const hasLabelBadge = Boolean(
                    (!isProfExplicitFan && workspaces.includes('label')) ||
                    confirmedLabelIdBadge ||
                    validLabelNameBadge ||
                    (!isProfExplicitFan && prof?.label_metadata && typeof prof.label_metadata === 'object' && prof.label_metadata.is_registered === true)
                  );

                  if (hasLabelBadge) {
                    badgesToRender.push({
                      label: '💿 Record Label',
                      classes: 'bg-orange-950/80 border border-orange-500/50 text-orange-300'
                    });
                  }

                  const validCreativeMetaBrand = cleanBadgeName(prof?.creative_metadata?.business_name || prof?.creative_metadata?.creative_name, 'Vortex Graphics');
                  const validCreativeTopName = cleanBadgeName(prof?.creative_name || prof?.creative_business_name || prof?.business_name, 'Vortex Graphics');
                  const confirmedCreativeIdBadge = prof?.creative_id && String(prof.creative_id) !== String(prof?.id || '') ? prof.creative_id : null;

                  const hasCreativeBadge = Boolean(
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
                      classes: 'bg-pink-950/80 border border-pink-500/50 text-pink-300'
                    });
                  }

                  const uniqueBadges = Array.from(new Map(badgesToRender.map(b => [b.label, b])).values());
                  if (uniqueBadges.length === 0) return null;

                  return (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {uniqueBadges.map((b, idx) => (
                        <span 
                          key={`label-badge-${b.label || ''}-${idx}`} 
                          className={`inline-flex items-center gap-1 text-[9px] font-mono font-black px-2 py-0.5 rounded uppercase tracking-wider ${b.classes}`}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* SIGNED ROSTER ARTISTS (when standalone Label) OR ASSOCIATED ENTITIES (2x2 GRID) */}
                {isLabelProfileTarget ? (
                  <div className="mt-4 text-left">
                    <div className="flex items-center justify-between mb-2 pb-1 border-b border-orange-500/20">
                      <span className="text-[10px] font-mono font-black text-orange-300 uppercase tracking-widest flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
                        Signed Roster Artists
                      </span>
                      <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider font-semibold">
                        {(effTarget.associatedProfiles || []).length} {(effTarget.associatedProfiles || []).length === 1 ? 'Band' : 'Bands'}
                      </span>
                    </div>

                    {(effTarget.associatedProfiles || []).length > 0 ? (
                      <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                        {(effTarget.associatedProfiles || []).map((bandItem: any, bIdx: number) => (
                          <div
                            key={`label-roster-${bandItem.id || bandItem.name}-${bIdx}`}
                            onClick={() => {
                              setSelectedUserProfile({
                                id: bandItem.band_id || bandItem.id,
                                name: bandItem.name,
                                band_name: bandItem.band_name || bandItem.name,
                                bandName: bandItem.band_name || bandItem.name,
                                type: 'band',
                                role: 'Band / Artist',
                                portalRole: 'band',
                                account_type: 'band',
                                isBandProfile: true,
                                isPersonal: false,
                                avatar: bandItem.logo || null,
                                avatar_url: bandItem.logo || null,
                                logo_url: bandItem.logo || null,
                                banner: bandItem.banner || null,
                                banner_url: bandItem.banner || null,
                                cover_url: bandItem.banner || null,
                                genre: bandItem.genre || 'Extreme Metal',
                                homebase: bandItem.homebase || effTarget.headquarters,
                                custom_slug: bandItem.custom_slug,
                                handle: bandItem.custom_slug ? `@${String(bandItem.custom_slug).replace(/^@+/, '')}` : undefined,
                                label_id: effTarget.id,
                                record_label: effTarget.name,
                                label_name: effTarget.name,
                                bio: bandItem.bio || `Signed artist on ${effTarget.name}.`,
                              });
                            }}
                            className="p-1.5 sm:p-2 bg-gradient-to-r from-zinc-900/90 to-zinc-950 border border-zinc-800 hover:border-orange-400/70 rounded-lg sm:rounded-xl transition-all cursor-pointer group relative overflow-hidden flex items-center gap-1.5 sm:gap-2.5 shadow-md"
                          >
                            <div className="w-8 h-8 rounded-md bg-zinc-950 border border-orange-500/30 overflow-hidden shrink-0 flex items-center justify-center">
                              {bandItem.logo ? (
                                <img src={bandItem.logo} alt={bandItem.name} className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[10px] font-black text-orange-400">{(bandItem.name || 'B').slice(0, 2).toUpperCase()}</span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <h5 className="text-[10px] sm:text-xs font-black text-white group-hover:text-orange-300 truncate tracking-tight font-display">
                                {bandItem.name}
                              </h5>
                              <p className="text-[7.5px] sm:text-[9px] font-mono text-zinc-400 truncate leading-tight">
                                {bandItem.genre || bandItem.imprint || 'Roster Artist'}
                              </p>
                            </div>
                            <div className="shrink-0 pr-0.5 text-zinc-500 group-hover:text-orange-300 text-[10px] font-bold">→</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3 bg-zinc-950/60 border border-zinc-900 rounded-xl text-[10px] font-mono text-zinc-500 text-center">
                        No signed roster artists listed yet.
                      </div>
                    )}
                  </div>
                ) : (() => {
                  const isTargetSelf = Boolean(
                    effTarget?.isYou ||
                    baseTarget?.isYou ||
                    (userProfile?.id && effTarget?.id && String(effTarget.id) === String(userProfile.id))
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

                  const rawTargetBandId = isEffTargetMiguel ? 'cbddb810-259b-4230-9968-3d402dfdb872' : (effTarget?.band_id || (isTargetSelf ? userProfile?.band_id : null));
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
                    matchingBandProfile = allProfiles.find((p: any) => {
                      const pId = String(p.id || '').toLowerCase().trim();
                      const rawId = String(p.raw_id || p.band_id || '').toLowerCase().trim();
                      const cleanName = (p.name || p.band_name || '').toLowerCase().trim();
                      return pId === 'cbddb810-259b-4230-9968-3d402dfdb872' || pId === 'real-b-cbddb810-259b-4230-9968-3d402dfdb872' || rawId === 'cbddb810-259b-4230-9968-3d402dfdb872' || cleanName === 'virulent excision';
                    });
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

                  // Only apply verified email band overrides for confirmed accounts (no unconfirmed name-based auto-assignment)
                  if (!matchingBandProfile && !isEffTargetMiguel) {
                    const targetEmailLower = (effTarget?.email || baseTarget?.email || selectedUserProfile?.email || (isTargetSelf ? userProfile?.email : '') || '').toLowerCase();
                    if (targetEmailLower.includes('exposedentrails')) {
                      matchingBandProfile = communityBandManager.findByName('Cordyceps');
                    } else if (targetEmailLower.includes('wirstrom84')) {
                      matchingBandProfile = communityBandManager.findByName('Cranial Impalement');
                    }
                  }

                  let localSavedBand: any = null;
                  if (isTargetSelf) {
                    try {
                      const localStr = localStorage.getItem('nexus_my_band_profile');
                      if (localStr) localSavedBand = JSON.parse(localStr);
                    } catch (e) {}
                  }

                  const lbd = matchingBandProfile || (
                    isTargetSelf && (userProfile?.band_name || (userProfile?.band_id && String(userProfile.band_id) !== String(userProfile?.id || ''))) ? (
                      (typeof fetchedBandData !== 'undefined' && fetchedBandData) ? fetchedBandData : localSavedBand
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

                   const promoterRefLogo = effTarget?.promoter_logo || effTarget?.promoter_metadata?.logo_url || (isTargetSelf ? (userProfile?.promoter_logo || userProfile?.promoter_metadata?.logo_url) : null);

                   const isLogoPromoterLogo = (candidateLogo?: string | null) => {
                     if (!candidateLogo) return false;
                     if (promoterRefLogo && candidateLogo === promoterRefLogo) return true;
                     if (effTarget?.promoter_logo && candidateLogo === effTarget.promoter_logo) return true;
                     if (effTarget?.promoter_metadata?.logo_url && candidateLogo === effTarget.promoter_metadata.logo_url) return true;
                     if (isTargetSelf && userProfile?.promoter_logo && candidateLogo === userProfile.promoter_logo) return true;
                     if (isTargetSelf && userProfile?.promoter_metadata?.logo_url && candidateLogo === userProfile.promoter_metadata.logo_url) return true;
                     return false;
                   };

                   const isPersonalOrOtherAvatar = (candidateLogo?: string | null) => {
                     if (!candidateLogo) return false;
                     if (effTarget?.avatar && candidateLogo === effTarget.avatar) return true;
                     if (effTarget?.avatar_url && candidateLogo === effTarget.avatar_url) return true;
                     if (selectedUserProfile?.avatar && candidateLogo === selectedUserProfile.avatar) return true;
                     if (selectedUserProfile?.avatar_url && candidateLogo === selectedUserProfile.avatar_url) return true;
                     if (isTargetSelf && userProfile?.avatar && candidateLogo === userProfile.avatar) return true;
                     if (isTargetSelf && userProfile?.avatar_url && candidateLogo === userProfile.avatar_url) return true;
                     if (isTargetSelf && userProfile?.creative_avatar && candidateLogo === userProfile.creative_avatar) return true;
                     if (isTargetSelf && userProfile?.label_avatar && candidateLogo === userProfile.label_avatar) return true;
                     return false;
                   };

                   const isValidBandLogo = (candidateLogo?: string | null) => {
                     if (!candidateLogo || typeof candidateLogo !== 'string') return false;
                     if (candidateLogo.includes('unsplash')) return false;
                     if (isLogoPromoterLogo(candidateLogo)) return false;
                     if (isPersonalOrOtherAvatar(candidateLogo)) return false;
                     return true;
                   };

                   if (hasBand) {
                    const isVeOverride = isEffTargetMiguel || (typeof rawBandName === 'string' && rawBandName.toLowerCase() === 'virulent excision');
                    const name = isVeOverride ? 'Virulent Excision' : String(rawBandName).trim();
                    const isVirulentExcision = name.toLowerCase() === 'virulent excision' || isVeOverride;
                    const veLogo = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396';
                    const veBanner = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_1787467851123.jpg?t=1787467851123';
                    
                    const cardBandId = String(matchingBandProfile?.id || lbd?.id || targetBandId || '').trim();
                    const userPrimaryMatchesCardBand = Boolean(
                      isTargetSelf &&
                      (!cardBandId ||
                        (userProfile?.band_id && String(userProfile.band_id).trim() === cardBandId) ||
                        (!userProfile?.band_id && (userProfile?.band_name || userProfile?.bandName)?.toLowerCase() === name.toLowerCase()))
                    );

                    const savedCoreBandLogo = (typeof window !== 'undefined') ? (
                      (isVirulentExcision ? (localStorage.getItem('nexus_core_band_logo_cbddb810-259b-4230-9968-3d402dfdb872') || localStorage.getItem('nexus_band_logo_cbddb810-259b-4230-9968-3d402dfdb872')) : null) ||
                      (cardBandId ? localStorage.getItem(`nexus_core_band_logo_${cardBandId}`) : null)
                    ) : null;

                    const candidateBandLogo = (
                      (!isVirulentExcision && matchingBandProfile?.logo_url && isValidBandLogo(matchingBandProfile.logo_url) ? matchingBandProfile.logo_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar_url && isValidBandLogo(matchingBandProfile.avatar_url) ? matchingBandProfile.avatar_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar && isValidBandLogo(matchingBandProfile.avatar) ? matchingBandProfile.avatar : null) ||
                      (savedCoreBandLogo && isValidBandLogo(savedCoreBandLogo) ? savedCoreBandLogo : null) ||
                      (userPrimaryMatchesCardBand && userProfile?.band_logo && isValidBandLogo(userProfile.band_logo) ? userProfile.band_logo : null) ||
                      (userPrimaryMatchesCardBand && userProfile?.band_metadata?.logo_url && isValidBandLogo(userProfile.band_metadata.logo_url) ? userProfile.band_metadata.logo_url : null) ||
                      (userPrimaryMatchesCardBand && localSavedBand?.logo_url && isValidBandLogo(localSavedBand.logo_url) ? localSavedBand.logo_url : null) ||
                      (lbd?.logo_url && isValidBandLogo(lbd.logo_url) ? lbd.logo_url : null) ||
                      (lbd?.avatar_url && isValidBandLogo(lbd.avatar_url) ? lbd.avatar_url : null) ||
                      (lbd?.avatar && isValidBandLogo(lbd.avatar) ? lbd.avatar : null) ||
                      null
                    );

                    const logo = isVirulentExcision
                      ? (candidateBandLogo || veLogo)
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
                          id: isVirulentExcision ? 'cbddb810-259b-4230-9968-3d402dfdb872' : (targetBandProfile?.id || lbd?.id || targetBandId || `band_${effTarget?.id || Date.now()}`),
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
                                : (isVirulentExcision ? ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'] : []),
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
                    const logo = matchingPromoterProfile?.promoter_logo || matchingPromoterProfile?.logo_url || effTarget?.promoter_logo || effTarget?.promoter_metadata?.logo_url || (isTargetSelf ? (userProfile?.promoter_logo || userProfile?.promoter_metadata?.logo_url) : null) || 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&q=80&w=300';
                    const subtitle = effTarget?.promoter_metadata?.region || effTarget?.target_region || (isTargetSelf ? (userProfile?.promoter_metadata?.region || userProfile?.target_region) : null) || effTarget.venue || effTarget.location || 'Promoter & Venue Booking';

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
                    cleanNonMiguelCreativeName(matchingCreativeProfile?.name) || 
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
                    const logo = matchingCreativeProfile?.creative_avatar || effTarget?.creative_avatar || (isTargetSelf ? userProfile?.creative_avatar : null) || 'https://images.unsplash.com/photo-1626544827763-d516dce335e2?w=150';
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
                        const creativeBanner = matchingCreativeProfile?.creative_banner || matchingCreativeProfile?.banner_url || matchingCreativeProfile?.cover_url || effTarget?.creative_banner || (isTargetSelf ? userProfile?.creative_banner : null) || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200';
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
                          isIndustryProPersonal: false,
                          avatar: logo,
                          avatar_url: logo,
                          creative_avatar: logo,
                          creative_banner: creativeBanner,
                          banner: creativeBanner,
                          banner_url: creativeBanner,
                          cover_url: creativeBanner,
                          creative_handle: creativeHandle,
                          console_handle: creativeHandle,
                          handle: creativeHandle,
                          specialty: subtitle,
                          bio: matchingCreativeProfile?.bio || effTarget.bio || `Official Creative Specialist Profile for ${creativeName}.`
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
                    const logo = matchingLabelProfile?.label_avatar || effTarget?.label_avatar || (isTargetSelf ? userProfile?.label_avatar : null) || null;
                    const subtitle = effTarget.label_region || effTarget.location || 'Independent Label Group';

                    entities.push({
                      key: 'label',
                      icon: '🏷️',
                      badgeClass: 'bg-fuchsia-950/80 border border-fuchsia-500/50 text-fuchsia-300',
                      borderHoverClass: 'hover:border-fuchsia-400/80',
                      typeLabel: 'Record Label',
                      name,
                      logo,
                      subtitle,
                      onClick: () => {
                        const rawLabelObj = typeof labelWsRef === 'object' ? labelWsRef : null;
                        const labelId = matchingLabelProfile?.id || confirmedLabelId || rawLabelObj?.id || `label_${effTarget.id || Date.now()}`;
                        const labelSlug = String(
                          matchingLabelProfile?.slug ||
                          matchingLabelProfile?.label_url_slug ||
                          effTarget?.label_url_slug ||
                          (isTargetSelf ? userProfile?.label_url_slug : '') ||
                          name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
                          'record-label'
                        ).replace(/^@+/, '');
                        const labelProfileObj = {
                          id: labelId,
                          label_id: labelId,
                          owner_user_id: effTarget?.id || undefined,
                          name,
                          label_company_name: name,
                          label_name: name,
                          labelName: name,
                          slug: labelSlug,
                          label_url_slug: labelSlug,
                          handle: `@${labelSlug}`,
                          console_handle: `@${labelSlug}`,
                          type: 'label',
                          role: 'Record Label',
                          portalRole: 'label',
                          workspace_type: 'label',
                          account_type: 'label',
                          isLabelProfile: true,
                          isPersonal: false,
                          isBandProfile: false,
                          isYou: isTargetSelf,
                          avatar: logo,
                          avatar_url: logo,
                          logo_url: logo,
                          label_avatar: logo,
                          banner: matchingLabelProfile?.banner_url || effTarget?.label_banner || (isTargetSelf ? userProfile?.label_banner : null) || null,
                          banner_url: matchingLabelProfile?.banner_url || effTarget?.label_banner || (isTargetSelf ? userProfile?.label_banner : null) || null,
                          cover_url: matchingLabelProfile?.banner_url || effTarget?.label_banner || (isTargetSelf ? userProfile?.label_banner : null) || null,
                          label_banner: matchingLabelProfile?.banner_url || effTarget?.label_banner || (isTargetSelf ? userProfile?.label_banner : null) || null,
                          location: subtitle,
                          headquarters: subtitle,
                          bio: matchingLabelProfile?.bio || effTarget?.label_bio || (isTargetSelf ? (userProfile as any)?.label_bio : '') || `Official Record Label Profile for ${name}.`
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
                          <span className="w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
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
                              {item.logo ? (
                                <img
                                  src={item.logo}
                                  alt={item.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] font-black font-mono text-zinc-400">
                                  {String(item.name || 'L').charAt(0).toUpperCase()}
                                </span>
                              )}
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


                {/* Custom badges */}
                {selectedUserProfile.customBadges && selectedUserProfile.customBadges.length > 0 && (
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
                        <span key={`label-secbadge-${badge}-${idx}`} className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full uppercase tracking-widest ${
                          (selectedUserProfile?.role || '').toLowerCase().includes('label') 
                            ? 'bg-orange-500/5 text-orange-400 border border-orange-950' 
                            : 'bg-rose-500/5 text-rose-400 border border-rose-950'
                        }`}>
                          {badge}
                        </span>
                      ))}
                  </div>
                )}

                {/* Positioned directly under Associated Entities */}
                  {/* Glowing Scrolling Marquee Text Box for Live Updates */}
                  <div className="mt-3.5 space-y-1">
                    <div className="flex items-center justify-between px-0.5">
                      <span className={`text-[10px] font-bold font-mono tracking-wider uppercase flex items-center gap-1.5 ${isLabelProfileTarget ? 'text-orange-400' : 'text-cyan-400'}`}>
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isLabelProfileTarget ? 'bg-orange-400' : 'bg-cyan-400'}`}></span>
                          <span className={`relative inline-flex rounded-full h-2 w-2 ${isLabelProfileTarget ? 'bg-orange-500' : 'bg-cyan-500'}`}></span>
                        </span>
                        📢 LIVE UPDATE
                      </span>
                      {effTarget.isYou && !isEditingTicker && (
                        <button
                          type="button"
                          onClick={() => setIsEditingTicker(true)}
                          title="Edit Marquee Update"
                          className={`px-2 py-0.5 rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold group ${
                            isLabelProfileTarget
                              ? 'bg-orange-950/60 hover:bg-orange-900/80 border border-orange-500/40 text-orange-300 hover:text-white'
                              : 'bg-cyan-950/60 hover:bg-cyan-900/80 border border-cyan-800/60 text-cyan-300 hover:text-white'
                          }`}
                        >
                          <Pencil className={`w-3 h-3 ${isLabelProfileTarget ? 'text-orange-400 group-hover:text-orange-200' : 'text-cyan-400 group-hover:text-cyan-300'}`} /> Edit Update
                        </button>
                      )}
                    </div>

                    {isEditingTicker ? (
                      <div className={`bg-[#0d0d11] border rounded-xl p-3 space-y-2 relative ${isLabelProfileTarget ? 'border-orange-500/40' : 'border-cyan-500/40'}`}>
                        <div className="flex items-center justify-between">
                          <span className={`text-[9.5px] font-mono font-bold uppercase tracking-wider flex items-center gap-1 ${isLabelProfileTarget ? 'text-orange-400' : 'text-cyan-400'}`}>
                            ✍️ EDIT TICKER
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-mono text-zinc-400 font-bold">
                              {tickerUpdateText.length}/200
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSaveTickerUpdate(tickerUpdateText)}
                              className={`px-2.5 py-1 text-[9.5px] font-mono font-bold rounded-lg flex items-center gap-1 transition-all cursor-pointer ${
                                isLabelProfileTarget
                                  ? 'bg-orange-500/20 hover:bg-orange-500/30 border border-orange-400/50 text-orange-300 hover:text-orange-200'
                                  : 'bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-300 hover:text-cyan-200'
                              }`}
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
                          placeholder="Post a quick live update, release news, tape drop, or announcement (max 200 chars)..."
                          className={`w-full bg-black/80 border border-zinc-800 rounded-lg p-2.5 text-xs font-mono tracking-wide focus:outline-none focus:ring-1 resize-none ${
                            isLabelProfileTarget
                              ? 'focus:border-orange-400 text-orange-200 focus:ring-orange-400/30'
                              : 'focus:border-cyan-400 text-cyan-200 focus:ring-cyan-400/30'
                          }`}
                          rows={3}
                          autoFocus
                        />
                      </div>
                    ) : (
                      <div className={`flex items-center border rounded-xl overflow-hidden py-2.5 px-1 relative group/marquee cursor-default ${
                        isLabelProfileTarget
                          ? 'bg-[#0d0d11] border-orange-500/30'
                          : 'bg-[#0d0d11] border-cyan-500/30'
                      }`}>
                        <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#0d0d11] to-transparent z-[5] pointer-events-none" />
                        <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#0d0d11] to-transparent z-[5] pointer-events-none" />
                        <div className="w-full relative flex items-center overflow-hidden">
                          <div className="flex whitespace-nowrap animate-[marquee_28s_linear_infinite] group-hover/marquee:[animation-play-state:paused] items-center">
                            <span className={`text-[10.5px] font-mono font-bold tracking-widest uppercase px-6 flex items-center gap-2 ${
                              isLabelProfileTarget
                                ? 'text-orange-300'
                                : 'text-cyan-300'
                            }`}>
                              ⚡ {tickerUpdateText || "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES"}
                            </span>
                            <span className={`text-[10.5px] font-mono font-bold tracking-widest uppercase px-6 flex items-center gap-2 ${
                              isLabelProfileTarget
                                ? 'text-orange-300'
                                : 'text-cyan-300'
                            }`}>
                              ⚡ {tickerUpdateText || "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>


                {/* Label action buttons: Message and Submit EPK */}
                {isLabelProfileTarget && (
                  <div className="mt-4 grid grid-cols-2 gap-2 w-full">
                    <button
                      onClick={() => {
                        const targetUser = effTarget;
                        setSelectedUserProfile(null);
                        const chatId = targetUser?.owner_user_id || targetUser?.email || targetUser?.id || targetUser?.name;
                        const chatPayload = { profile_id: chatId, name: targetUser?.name, username: targetUser?.name, avatar_url: targetUser?.avatar };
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
                        const targetData = effTarget || selectedUserProfile;
                        setStorefrontLabelData(targetData);
                        setIsIsolatedStorefrontOpen(true);
                      }}
                      className="col-span-2 mt-2 w-full flex items-center justify-center gap-2 py-2 px-3 bg-orange-500 hover:bg-orange-400 text-[#070709] text-[10px] font-black rounded-xl uppercase tracking-widest font-mono transition-colors cursor-pointer border border-orange-400/50"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Enter Official Storefront
                    </button>
                  </div>
                )}

                 {/* ACTIVE BIO SECTION */}
                 {effTarget.isYou && isEditingBio ? (
                   <div className="mt-3 bg-zinc-950/20 border border-zinc-900 rounded-xl p-3 relative">
                     <div className="flex items-center justify-between mb-1.5">
                       <label className="text-[10px] uppercase font-bold text-orange-400 font-mono tracking-wider flex items-center gap-1">
                         ✍️ EDIT BIO
                       </label>
                       <div className="flex items-center gap-2">
                         <span className="text-[9px] font-mono text-zinc-500 font-bold">
                           {((isLabelProfileTarget ? effTarget?.bio : profileBlurb) || '').length}/500
                         </span>
                         <button
                           onClick={() => {
                             saveProfileData(true);
                             setIsEditingBio(false);
                           }}
                           className="px-2 py-0.5 bg-orange-500/15 hover:bg-orange-500/25 border border-orange-400/50 text-orange-300 text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
                         >
                           <Check className="w-3 h-3" /> Save Bio
                         </button>
                       </div>
                     </div>
                     <textarea
                       maxLength={500}
                       value={isLabelProfileTarget ? (effTarget?.bio || '') : profileBlurb}
                       onChange={(e) => {
                         const val = e.target.value.slice(0, 500);
                         if (!isLabelProfileTarget || portalRole === 'label') {
                           setProfileBlurb(val);
                         }
                         setSelectedUserProfile((prev: any) => prev ? { ...prev, bio: val, label_bio: val } : null);
                         setFetchedLabelData((prev: any) => prev ? { ...prev, bio: val } : prev);
                         if (setUserProfile && isLabelProfileTarget) {
                           queueMicrotask(() => {
                             setUserProfile((pPrev: any) => pPrev ? {
                               ...pPrev,
                               label_bio: val,
                               label_metadata: {
                                 ...((pPrev as any)?.label_metadata || {}),
                                 bio: val,
                               },
                             } : null);
                           });
                         }
                         try {
                           if (isLabelProfileTarget) {
                             localStorage.setItem('nexus_label_bio', val);
                           }
                         } catch(err){}
                       }}
                       onBlur={() => {
                         saveProfileData(true);
                       }}
                       placeholder={isLabelProfileTarget ? "Independent record label headquarters on Nexus Core." : "Currently navigating the Nexus."}
                       className="w-full bg-black/60 border border-zinc-850 hover:border-orange-400/40 focus:border-orange-400/70 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none focus:ring-1 focus:ring-orange-400/20 font-mono italic"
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
                       {effTarget.isYou && (
                         <button
                           onClick={() => setIsEditingBio(true)}
                           title="Edit Bio"
                           className="px-2 py-0.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-300 hover:text-orange-300 rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                         >
                           <Pencil className="w-3 h-3 text-zinc-400 group-hover:text-orange-300" /> Edit Bio
                         </button>
                       )}
                     </div>
                     <div className="bg-zinc-950/40 border border-zinc-900/60 rounded-xl p-3.5 text-xs text-zinc-300 leading-relaxed italic relative">
                       {(() => {
                         if (isLabelProfileTarget) {
                           const b = String(effTarget?.bio || '').trim();
                           return b ? `"${b}"` : '"Click edit to add your label bio."';
                         }
                         const isOwner = Boolean(
                           selectedUserProfile?.isYou ||
                           effTarget?.isYou ||
                           baseTarget?.isYou ||
                           (userProfile?.id && (selectedUserProfile?.id === userProfile.id || effTarget?.id === userProfile.id || baseTarget?.id === userProfile.id))
                         );
                         if (isOwner) {
                           const b = (profileBlurb || effTarget?.bio || (userProfile as any)?.bio || '').trim();
                           return b ? `"${b}"` : '"Click edit to add your bio."';
                         } else {
                           const b = (fetchedProfileData?.bio || effTarget?.bio || baseTarget?.bio || '').trim();
                           return b ? `"${b}"` : '"no bio written yet"';
                         }
                       })()}
                     </div>
                   </div>
                 )}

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

                  if (isLabelProfileTarget) {
                    rawList = [
                      ...(Array.isArray(effTarget?.genres) ? effTarget.genres : []),
                      ...(Array.isArray(effTarget?.genre_tags) ? effTarget.genre_tags : []),
                    ];
                  } else if (effTarget?.isYou) {
                    rawList = [
                      ...(profileMicroGenres || []),
                      ...(profilePrimaryGenres || []),
                      ...(profileGenres || []),
                      ...(userProfile?.fan_genres || []),
                      ...(effTarget?.genres || []),
                      ...(effTarget?.genre_tags || []),
                    ];
                  }
                  if (!isLabelProfileTarget && rawList.length === 0 && effTarget?.fan_genres && Array.isArray(effTarget.fan_genres)) {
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
                  if (!isLabelProfileTarget && rawList.length === 0 && effTarget?.profileMicroGenres && Array.isArray(effTarget.profileMicroGenres)) {
                    rawList = [...rawList, ...effTarget.profileMicroGenres];
                  }
                  if (!isLabelProfileTarget && rawList.length === 0 && effTarget?.profilePrimaryGenres && Array.isArray(effTarget.profilePrimaryGenres)) {
                    rawList = [...rawList, ...effTarget.profilePrimaryGenres];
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

                  const isFanOnly = !isPromoter && !isLabelProfileTarget && (targetRoleStr.includes('fan') || targetRoleStr.includes('listener') || effTarget?.name === 'Fan Listener') && !effTarget?.isBandProfile && !isTargetBand;

                  return (
                    <div className="mt-3 bg-[#0e1017] border border-white/[0.08] rounded-xl p-3 transition-colors">
                      <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Tag className={`w-3.5 h-3.5 ${cardTheme.accentIconClass}`} />
                          <span>{isLabelProfileTarget ? 'Label Roster Focus' : (isPromoter ? 'Genres We Book' : 'My Genres')}</span>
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
                              isLabelProfileTarget
                                ? 'bg-amber-950/35 border-amber-500/30 text-amber-300'
                                : isPromoter
                                  ? 'bg-amber-950/35 border-amber-500/30 text-amber-300'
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
                let cardBorder = 'border-cyan-500/30 hover:border-cyan-500/50';
                let glowEffect = '';

                if (isArtist) {
                  playerTitle = 'NEWEST VIDEO / HIGHLIGHTED TRACK';
                  badgeTheme = 'bg-[#39ff14]/10 text-[#39ff14] border-[#39ff14]/25';
                  cardBorder = 'border-[#39ff14]/30 hover:border-[#39ff14]/50';
                  glowEffect = '';
                } else if (isLabel) {
                  playerTitle = 'FEATURED RELEASE / HIGHLIGHTED VIDEO';
                  badgeTheme = 'bg-orange-500/10 text-orange-400 border-orange-500/20';
                  cardBorder = 'border-orange-500/30 hover:border-orange-500/50';
                  glowEffect = '';
                } else if (isCreative) {
                  playerTitle = 'CURRENT HIGHLIGHT TRACK';
                  badgeTheme = 'bg-pink-500/10 text-pink-400 border-pink-500/20';
                  cardBorder = 'border-pink-500/30 hover:border-pink-500/50';
                  glowEffect = '';
                } else if (isPromoter) {
                  playerTitle = 'FEATURED PROMO TRACK / TEASER';
                  badgeTheme = 'bg-amber-500/10 text-amber-400 border-amber-500/20';
                  cardBorder = 'border-amber-500/30 hover:border-amber-500/50';
                  glowEffect = '';
                }

                const songUrl = isLabelProfileTarget
                  ? ((effTarget as any)?.top_song_url || (effTarget as any)?.featured_youtube_url || '')
                  : (effTarget?.top_song_url || effTarget?.featured_youtube_url || ((selectedUserProfile?.isBandProfile || effTarget?.isBandProfile || effTarget?.type === 'band' || isArtistOrBand) ? '' : ((selectedUserProfile as any)?.top_song_url || (userProfile as any)?.top_song_url || '')));
                const embedUrl = getEmbedUrl(songUrl);

                if (isLabelProfileTarget && !songUrl && !embedUrl) {
                  return null;
                }
                
                let songTitle = '';
                if (effTarget?.top_song_artist && effTarget?.top_song_title) {
                  songTitle = `${effTarget.top_song_artist} - ${effTarget.top_song_title}`;
                } else if (effTarget?.top_song_title) {
                  songTitle = effTarget.top_song_title;
                } else if (!isLabelProfileTarget && effTarget?.favoriteSong && effTarget.favoriteSong !== 'None Selected') {
                  songTitle = effTarget.favoriteSong;
                } else if (effTarget?.isBandProfile || effTarget?.type === 'band' || isArtistOrBand) {
                  songTitle = effTarget?.name ? `${effTarget.name} - Newest Release` : 'Newest Release Video';
                } else if (!isLabelProfileTarget && (selectedUserProfile?.isYou || effTarget?.isYou) && profileTopSongArtist && profileTopSongTitle) {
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

                    {((songUrl && songUrl.includes('bandcamp.com')) || (embedUrl && embedUrl.includes('bandcamp.com'))) ? (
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
                              onClick={() => setIsEditingTopSong(true)}
                              className="px-2 py-1 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-400 hover:text-[#39ff14] rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-widest"
                              title="Edit Top Song"
                            >
                              <Pencil className="w-3 h-3" /> Edit Anthem
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest">Update Anthem Matrix</span>
                              <button
                                onClick={() => {
                                  saveProfileData(true);
                                  setIsEditingTopSong(false);
                                }}
                                className="px-2 py-0.5 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/40 text-[#39ff14] text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all"
                              >
                                <Check className="w-3 h-3" /> Save Anthem
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <div className="text-[9px] text-zinc-500 font-mono uppercase tracking-widest mb-1">
                              🎸 Band / Artist Name
                            </div>
                            <input
                              type="text"
                              value={profileTopSongArtist}
                              onChange={(e) => {
                                const artist = e.target.value;
                                if (setProfileTopSongArtist) setProfileTopSongArtist(artist);
                                const fullTitle = artist && profileTopSongTitle ? `${artist} - ${profileTopSongTitle}` : (artist || profileTopSongTitle || 'None Selected');
                                setProfileFavoriteSong(fullTitle);
                                setSelectedUserProfile((prev: any) => prev ? { ...prev, favoriteSong: fullTitle, top_song_artist: artist, top_song_title: profileTopSongTitle || fullTitle } : null);
                                if (setUserProfile) { queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, favoriteSong: fullTitle, top_song_artist: artist, top_song_title: profileTopSongTitle || fullTitle } : null); }); }
                                try {
                                  localStorage.setItem('nexus_favorite_song', fullTitle);
                                } catch(err){}
                              }}
                              onBlur={() => {
                                saveProfileData(true);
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
                              value={profileTopSongTitle}
                              onChange={(e) => {
                                const title = e.target.value;
                                if (setProfileTopSongTitle) setProfileTopSongTitle(title);
                                const fullTitle = profileTopSongArtist && title ? `${profileTopSongArtist} - ${title}` : (profileTopSongArtist || title || 'None Selected');
                                setProfileFavoriteSong(fullTitle);
                                setSelectedUserProfile((prev: any) => prev ? { ...prev, favoriteSong: fullTitle, top_song_artist: profileTopSongArtist, top_song_title: title } : null);
                                if (setUserProfile) { queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, favoriteSong: fullTitle, top_song_artist: profileTopSongArtist, top_song_title: title } : null); }); }
                                try {
                                  localStorage.setItem('nexus_favorite_song', fullTitle);
                                } catch(err){}
                              }}
                              onBlur={() => {
                                saveProfileData(true);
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
                            value={effTarget?.top_song_url || effTarget?.featured_youtube_url || (selectedUserProfile as any)?.top_song_url || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSelectedUserProfile((prev: any) => prev ? { ...prev, top_song_url: val, featured_youtube_url: val } : null);
                              if (setProfileTopSongUrl) setProfileTopSongUrl(val);
                              if (setUserProfile) { queueMicrotask(() => { setUserProfile((pPrev: any) => pPrev ? { ...pPrev, top_song_url: val, featured_youtube_url: val } : null); }); }
                            }}
                            onBlur={() => {
                              saveProfileData(true);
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

              {/* Label specific: Upcoming Roster Shows (live from Supabase shows matching roster) */}
              {isLabelProfileTarget && fetchedLabelTours.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-orange-400 font-mono mb-2 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-orange-400" /> Upcoming Roster Dates
                  </h3>
                  <div className="space-y-2">
                    {fetchedLabelTours.map((showItem: any, sIdx: number) => (
                      <div key={`lbl-show-${showItem.id || sIdx}`} className="flex items-center justify-between bg-zinc-950/60 border border-orange-500/20 rounded-lg p-2.5">
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-bold text-white truncate">{showItem.title || showItem.tour_name || showItem.headliner || 'Live Show'}</p>
                          <p className="text-[10px] text-zinc-400 font-mono uppercase mt-0.5 truncate">
                            {[showItem.headliner || showItem.band_name, showItem.venue, showItem.city].filter(Boolean).join(' • ')}
                          </p>
                        </div>
                        <span className="text-[10px] text-orange-400 font-bold bg-orange-950/30 border border-orange-500/30 px-2 py-1 rounded shrink-0">
                          {showItem.date ? new Date(showItem.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toUpperCase() : 'UPCOMING'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* VIBE ENDORSEMENTS - GAMIFIED ENGAGEMENT */}
              {!(selectedUserProfile?.role || '').toLowerCase().includes('label') && (
                <div className="mt-4">
                  {(() => {
                    const r = (selectedUserProfile?.role || selectedUserProfile?.account_type || selectedUserProfile?.portalRole || selectedUserProfile?.type || '').toLowerCase();
                    const isArtist = r.includes('artist') || r.includes('band') || selectedUserProfile?.isBandProfile === true || selectedUserProfile?.isBand === true;
                    const isWorkspace = isArtist || 
                      selectedUserProfile?.isCreativeProfile === true || 
                      selectedUserProfile?.isLabelProfile === true || 
                      selectedUserProfile?.isPromoterProfile === true || 
                      r.includes('creative') || 
                      r.includes('designer') || 
                      r.includes('photographer') || 
                      r.includes('videographer') || 
                      r.includes('label') || 
                      r.includes('promoter') || 
                      r.includes('venue');
                    
                    if (isArtist) {
                      return (
                        <>
                          <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-500 font-mono mb-2 flex items-center gap-1.5 flex-wrap">
                            <Award className="w-3.5 h-3.5 text-emerald-500" />
                            EPK Analytics & Booking
                          </h3>
                          <div className="flex items-center justify-between gap-3 bg-zinc-900/30 border border-zinc-900/60 p-2.5 rounded-xl">
                            <div className="min-w-0 flex-1">
                              <div className="text-[9px] font-black uppercase tracking-wider text-zinc-500 leading-none">Live Routing Status</div>
                              <div className="text-zinc-400 text-[10px] font-mono mt-1 font-bold">
                                {liveRoutingStats.toursCount} {liveRoutingStats.toursCount === 1 ? 'Tour' : 'Tours'} • {liveRoutingStats.showsCount} Active {liveRoutingStats.showsCount === 1 ? 'Date' : 'Dates'}
                              </div>
                            </div>
                            <button 
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                setShowBandBookingModal(true);
                              }}
                              className="bg-emerald-600 hover:bg-emerald-500 text-neutral-950 font-black text-[10px] px-3 py-1.5 rounded-lg transition-colors uppercase tracking-wider font-mono shrink-0 shadow-md flex items-center gap-1 cursor-pointer active:scale-95 relative z-20"
                            >
                              📥 Book Band
                            </button>
                          </div>
                        </>
                      );
                    }
                    
                    // Personal Sonic Footprint is strictly Fan & Industry Pro only (never Label workspace cards)
                    return null;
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
                      layoutGroupId="label-profile-tabs"
                    />
                  );
                })()}

                {/* Profile Tabs Content */}
                <div className="mt-3 px-1.5 sm:px-2 min-h-[200px]">
                {isLabelProfileTarget && isLabelDataLoading && (
                  <div className="mb-3 rounded-xl border border-white/[0.08] bg-[#0d0d11] px-3 py-2 text-[10px] font-mono text-zinc-400">
                    Loading label roster &amp; catalog...
                  </div>
                )}
                {isLabelProfileTarget && !isLabelDataLoading && labelLoadError && (
                  <div className="mb-3 rounded-xl border border-rose-500/35 bg-[#0d0d11] px-3 py-2 flex items-center justify-between gap-3">
                    <span className="text-[10px] font-mono text-rose-300">{labelLoadError}</span>
                    <button
                      type="button"
                      onClick={() => setLabelRetryNonce((n) => n + 1)}
                      className="px-2.5 py-1 rounded-md border border-white/[0.12] bg-[#111116] hover:bg-white/[0.08] text-[9px] font-mono font-bold uppercase text-zinc-200 cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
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
                        <h3 className="text-xs font-mono font-black uppercase text-amber-400 tracking-wider flex items-center gap-2">
                          <Ticket className="w-4 h-4 text-amber-500" /> Confirmed Shows & Event Passes
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
                          Get official presale tickets, general admission, and VIP pass packages.
                        </p>
                      </div>
                      {selectedUserProfile.isYou && (
                        <button
                          onClick={() => {}}
                          className="px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded text-[10px] font-mono font-bold transition-colors flex items-center gap-1"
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
                          price: formatCurrency(45, localePrefs.currency),
                          status: "Selling Fast",
                          thumbnail: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=200"
                        }
                      ].map((event, idx) => (
                        <div key={`ticket-event-${event.title}-${idx}`} className="bg-[#0d0d11] border border-white/[0.08] hover:border-amber-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 transition-colors">
                          <img src={event.thumbnail} alt={event.title} className="w-20 h-20 rounded-lg object-cover border border-white/[0.08] shrink-0" />
                          <div className="flex-1 min-w-0 text-left">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-300 border border-amber-500/25 rounded text-[8px] font-mono font-bold uppercase">{event.status}</span>
                              <span className="text-[10px] font-mono text-zinc-500">{event.date}</span>
                            </div>
                            <h4 className="text-sm font-bold text-white uppercase tracking-wider mt-1 truncate">{event.title}</h4>
                            <div className="text-[11px] text-zinc-300 font-mono mt-0.5 truncate">{event.lineup}</div>
                            <div className="text-[10px] text-zinc-500 font-mono mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-amber-500" /> {event.venue}
                            </div>
                          </div>
                          <div className="flex flex-col items-center sm:items-end justify-between w-full sm:w-auto border-t sm:border-t-0 border-white/[0.08] pt-2 sm:pt-0">
                            <span className="text-sm font-mono font-black text-amber-400">{event.price}</span>
                            <button
                              onClick={() => {
                                const eventId = (event as any).id;
                                openCheckout?.('ticket', { id: eventId, showId: eventId, name: event.title, price: parseFloat(event.price.replace('$','')), venue: event.venue, date: event.date });
                              }}
                              className="mt-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-[#070709] font-black rounded text-[10px] uppercase font-mono transition-colors"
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

                {profileActiveTab === 'timeline' && (
                  <TimelineTab
                    profileId={isLabelProfileTarget ? (effTarget?.id || effTarget?.label_id || selectedUserProfile?.label_id || selectedUserProfile?.id) : selectedUserProfile?.id}
                    userId={isLabelProfileTarget ? (effTarget?.id || effTarget?.label_id || selectedUserProfile?.label_id || selectedUserProfile?.id) : selectedUserProfile?.id}
                    profileName={effTarget?.name || selectedUserProfile?.name}
                    isYou={effTarget?.isYou}
                    selectedUserProfile={isLabelProfileTarget ? effTarget : selectedUserProfile}
                    targetProfile={targetProfile}
                    workspaceType={isLabelProfileTarget ? 'label' : (selectedUserProfile?.workspace_type || portalRole || 'industry_pro')}
                    portalRole={isLabelProfileTarget ? 'label' : (portalRole || 'industry_pro')}
                    triggerPictureViewer={triggerPictureViewer}
                    triggerNotification={triggerNotification}
                    feed={feed}
                  />
                )}

                {profileActiveTab === 'gallery' && (
                  <GalleryTab 
                    workspaceType={isLabelProfileTarget ? 'label' : (selectedUserProfile?.workspace_type || portalRole || 'industry_pro')}
                    portalRole={isLabelProfileTarget ? 'label' : (portalRole || 'industry_pro')}
                    profileId={isLabelProfileTarget ? (effTarget?.id || effTarget?.label_id || selectedUserProfile?.label_id || selectedUserProfile?.id) : selectedUserProfile?.id}
                    profileName={effTarget?.name || selectedUserProfile?.name}
                    selectedUserProfile={isLabelProfileTarget ? effTarget : selectedUserProfile}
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
                    selectedUserProfile={isLabelProfileTarget ? effTarget : selectedUserProfile} 
                    openCheckout={openCheckout} 
                    triggerNotification={triggerNotification} 
                  />
                )}

                {profileActiveTab === 'music' && (
                  isLabelProfileTarget ? (
                    <div className="border border-orange-500/25 rounded-2xl bg-[#050507]/90 p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                        <span className="text-[10px] font-black uppercase text-orange-400 tracking-wider flex items-center gap-1.5 font-display">
                          <Disc className="w-3.5 h-3.5 text-orange-500" /> Label Discography & Catalog
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500 uppercase">
                          {(effTarget.musicCatalog || []).length} {(effTarget.musicCatalog || []).length === 1 ? 'Release' : 'Releases'}
                        </span>
                      </div>

                      {(effTarget.musicCatalog || []).length > 0 ? (
                        <div className="space-y-2.5">
                          {(effTarget.musicCatalog || []).map((rel: any, rIdx: number) => {
                            const coverSrc = getReleaseCoverUrl(rel);
                            return (
                              <div
                                key={`label-rel-${rel.id || rIdx}`}
                                className="flex items-center gap-3 p-2.5 bg-zinc-950/70 border border-zinc-900 hover:border-orange-500/40 rounded-xl transition-all"
                              >
                                <div className="w-14 h-14 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                                  {coverSrc ? (
                                    <img src={coverSrc} alt={rel.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                  ) : (
                                    <Disc className="w-6 h-6 text-orange-500/70" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 text-left">
                                  <div className="flex items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-400 border border-orange-500/25 text-[8px] font-mono font-black uppercase">
                                      {rel.format || 'Release'}
                                    </span>
                                    {rel.releaseYear && (
                                      <span className="text-[9px] font-mono text-zinc-500">{rel.releaseYear}</span>
                                    )}
                                  </div>
                                  <h4 className="text-xs font-black text-white truncate mt-1">{rel.title}</h4>
                                  <p className="text-[10px] font-mono text-orange-400/90 truncate">{rel.artist || effTarget.name}</p>
                                </div>
                                {rel.price != null && Number(rel.price) > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openCheckout?.('music', { ...rel, name: rel.title, bandName: rel.artist || effTarget.name, price: Number(rel.price), currency: rel.currency || localePrefs.currency })}
                                    className="px-2.5 py-1.5 bg-orange-500 hover:bg-orange-400 text-black rounded-lg text-[9px] font-black font-mono uppercase shrink-0 cursor-pointer"
                                  >
                                    {formatCurrency(Number(rel.price), rel.currency || localePrefs.currency)}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="py-8 text-center text-zinc-500 text-xs font-mono">
                          No catalog releases published yet.
                        </div>
                      )}
                    </div>
                  ) : (
                    selectedUserProfile.musicCatalog && selectedUserProfile.musicCatalog.length > 0 ? (
                      <div className="space-y-6">
                        {selectedUserProfile.musicCatalog.map((release: any, rIdx: number) => {
                          const coverSrc = getReleaseCoverUrl(release);
                          const relUniqueId = String(release.id || `lbl-rel-${rIdx}-${(release.title || 'album').replace(/[^a-zA-Z0-9]/g, '_')}`);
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
                                  <span>Buy • {formatCurrency(Number(release.price || 9.99), release.currency || localePrefs.currency)}</span>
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
                className="relative w-full max-w-lg lg:max-w-xl xl:max-w-2xl shrink-0 bg-[#070709] rounded-[24px] border border-white/[0.08] p-5 md:p-6 font-mono overflow-hidden"
              >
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
                          className="bg-[#0d0d11] border border-orange-500/30 text-orange-400 text-[10px] uppercase font-bold tracking-widest pl-3 pr-7 py-1.5 rounded-full outline-none cursor-pointer appearance-none min-w-[120px] text-center"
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
                    <div className="absolute inset-0 bg-[#0d0d11] rounded-3xl border border-white/[0.08] overflow-hidden flex items-center justify-center group">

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
                        key={`format-${link.format || ''}-${idx}`}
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
      key="label-band-booking-modal"
      isOpen={showBandBookingModal}
      onClose={() => setShowBandBookingModal(false)}
      targetProfile={selectedUserProfile || targetProfile || fetchedBandData || linkedBandData}
      userProfile={userProfile}
      triggerNotification={triggerNotification}
    />

    {/* ISOLATED PUBLIC STOREFRONT MODAL */}
    {isIsolatedStorefrontOpen && (
      <div className="fixed inset-0 z-[10000000] bg-black/95 backdrop-blur-md flex flex-col animate-fadeIn pointer-events-auto">
        <PublicStorefrontView
          labelName={storefrontLabelData?.name || selectedUserProfile?.name || 'Label Store'}
          activeBandId={storefrontLabelData?.id || selectedUserProfile?.id}
          activeBand={storefrontLabelData || selectedUserProfile}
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
