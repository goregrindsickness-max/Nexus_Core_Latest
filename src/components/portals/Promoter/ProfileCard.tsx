import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Pencil, X, ArrowLeft, Edit2, AlertTriangle, Briefcase, Plus, Ticket, MapPin, Disc, Tag, Pause, Play, Search, Volume2, ChevronDown, Music, Download, PlayCircle, ShoppingCart, SkipBack, Square, SkipForward, UserCheck, UserPlus, MessageSquare, Shield, ShoppingBag, Calendar, Award, Network, Activity, Camera, ArrowUpRight, FileUp, Users, CheckCircle, Flame, Shirt, Building2, Radio, History, Archive } from 'lucide-react';
import { hasRegisteredWorkspace } from '../../../types';
import { getProfileGlowInfo } from '../../../utils/profileGlow';
import { formatLocationDisplay } from '../../../constants/location';
import { useUserPresence } from '../../../lib/presence';
import { ROSTER_CATALOGS } from '../../../data/socialFeedMockData';
import { normalizeLoadedProfile, getSupabase, executeWithSchemaResilience, executeSanitizedProfileUpsert, ensureValidSupabaseAuthSession } from '../../../supabase';
import { BAND_DETAIL_COLUMNS, PROFILE_CARD_COLUMNS, PROMOTER_CARD_COLUMNS, cachedSupabaseQuery, fetchCachedShowsList, hasAuthenticatedSupabaseSession } from '../../../lib/supabaseQueryCache';
import { resolvePromoterHandle, resolvePromoterLogo, resolvePromoterCover, resolvePromoterLocation, formatCleanLocation } from '../../../utils/bandProfileUtils';
import { getEmbedUrl, getCollectionsTrackDuration, extractUUID } from '../../../utils/socialFeedUtils';
import { communityBandManager, isCommunityBandRecord } from '../../../lib/communityBands';
import { isMiguelNameOrProfile } from '../../social/utils/profileUtils';
import { isProfileFollowedGlobally, saveFollowStateGlobally, FOLLOW_EVENT_NAME } from '../../../utils/followSyncService';
import MarqueeText from '../../MarqueeText';
import BandBookingModal from '../../social/modals/BandBookingModal';
import SubmitBandToPromoterModal from '../../social/modals/SubmitBandToPromoterModal';
import PromoterEventsModal from '../../social/modals/PromoterEventsModal';
import PromoterArchivesModal from '../../social/modals/PromoterArchivesModal';
import { SonicFootprint, ListenerMetric, calculateListenerMetrics } from '../../profile/SonicFootprint';
import { TimelineTab } from '../../profile/TimelineTab';
import { BandcampEmbedCard } from '../../social/embeds/BandcampEmbedCard';
import { ProfileMarketplaceTab } from '../../profile/ProfileMarketplaceTab';
import { GalleryTab } from '../../profile/GalleryTab';
import { CrtTvFrame } from '../../profile/CrtTvFrame';
import PublicStorefrontView from '../../sales/PublicStorefrontView';
import { AffiliatedEntitiesSection } from '../../social/cards/AffiliatedEntitiesSection';
import { FestivalLineupCard } from '../../social/cards/FestivalLineupCard';
import { getEntityByIdOrSlug } from '../../../services/networkEntitiesService';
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
  feed,
  shows
}) => {
  const { prefs: localePrefs } = useLocalePreferences();
  const [liveRoutingStats, setLiveRoutingStats] = React.useState<{ toursCount: number; showsCount: number }>({ toursCount: 0, showsCount: 0 });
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
  const [isEditingBio, setIsEditingBio] = React.useState(false);
  const [promoterBioText, setPromoterBioText] = React.useState<string>(() => {
    const defaultPromoterBio = 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.';
    const personalBio = (userProfile as any)?.bio;
    const fromProfile = selectedUserProfile?.promoter_metadata?.bio || selectedUserProfile?.promoter_bio || (userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio;
    if (fromProfile && fromProfile !== personalBio && !fromProfile.toLowerCase().includes('booking management')) return fromProfile;
    const stored = typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null;
    if (stored && stored !== personalBio && !stored.toLowerCase().includes('booking management')) return stored;
    return defaultPromoterBio;
  });

  React.useEffect(() => {
    const personalBio = (userProfile as any)?.bio;
    const fromProfile = fetchedPromoterRecord?.bio || fetchedProfileData?.promoter_metadata?.bio || fetchedProfileData?.promoter_bio || selectedUserProfile?.promoter_metadata?.bio || selectedUserProfile?.promoter_bio || (userProfile as any)?.promoter_metadata?.bio || (userProfile as any)?.promoter_bio;
    if (fromProfile && fromProfile !== personalBio && !fromProfile.toLowerCase().includes('booking management')) {
      setPromoterBioText(fromProfile);
      return;
    }
    const stored = typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null;
    if (stored && stored !== personalBio && !stored.toLowerCase().includes('booking management')) {
      setPromoterBioText(stored);
    }
  }, [fetchedPromoterRecord?.bio, fetchedProfileData?.promoter_metadata?.bio, fetchedProfileData?.promoter_bio, selectedUserProfile?.promoter_metadata?.bio, selectedUserProfile?.promoter_bio, userProfile?.promoter_metadata?.bio, userProfile?.promoter_bio]);
  const [isEditingTopSong, setIsEditingTopSong] = React.useState(false);

  const initialAnthemUrl = (fetchedPromoterRecord?.top_song_url || fetchedProfileData?.top_song_url || selectedUserProfile?.top_song_url || selectedUserProfile?.featured_youtube_url || selectedUserProfile?.promoter_metadata?.top_song_url || selectedUserProfile?.promoter_metadata?.featured_video_url || (userProfile as any)?.promoter_metadata?.top_song_url || (userProfile as any)?.promoter_metadata?.featured_video_url || (userProfile as any)?.top_song_url || (userProfile as any)?.featured_youtube_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_url') : '') || '') as string;
  const initialAnthemArtist = (fetchedPromoterRecord?.top_song_artist || fetchedProfileData?.top_song_artist || selectedUserProfile?.top_song_artist || selectedUserProfile?.promoter_metadata?.top_song_artist || (userProfile as any)?.promoter_metadata?.top_song_artist || profileTopSongArtist || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_artist') : '') || '') as string;
  const initialAnthemTitle = (fetchedPromoterRecord?.top_song_title || fetchedProfileData?.top_song_title || selectedUserProfile?.top_song_title || selectedUserProfile?.promoter_metadata?.top_song_title || (userProfile as any)?.promoter_metadata?.top_song_title || profileTopSongTitle || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_title') : '') || '') as string;

  const [localAnthemArtist, setLocalAnthemArtist] = React.useState(initialAnthemArtist);
  const [localAnthemTitle, setLocalAnthemTitle] = React.useState(initialAnthemTitle);
  const [localAnthemUrl, setLocalAnthemUrl] = React.useState(initialAnthemUrl);

  React.useEffect(() => {
    // Never overwrite local state while user is actively editing
    if (isEditingTopSong) return;
    const url = fetchedPromoterRecord?.top_song_url || fetchedProfileData?.top_song_url || selectedUserProfile?.top_song_url || selectedUserProfile?.featured_youtube_url || selectedUserProfile?.promoter_metadata?.top_song_url || selectedUserProfile?.promoter_metadata?.featured_video_url || (userProfile as any)?.promoter_metadata?.top_song_url || (userProfile as any)?.top_song_url || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_url') : '') || '';
    const artist = fetchedPromoterRecord?.top_song_artist || fetchedProfileData?.top_song_artist || selectedUserProfile?.top_song_artist || selectedUserProfile?.promoter_metadata?.top_song_artist || (userProfile as any)?.promoter_metadata?.top_song_artist || profileTopSongArtist || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_artist') : '') || '';
    const title = fetchedPromoterRecord?.top_song_title || fetchedProfileData?.top_song_title || selectedUserProfile?.top_song_title || selectedUserProfile?.promoter_metadata?.top_song_title || (userProfile as any)?.promoter_metadata?.top_song_title || profileTopSongTitle || (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_top_song_title') : '') || '';
    if (url !== undefined && url !== null) setLocalAnthemUrl(url);
    if (artist !== undefined && artist !== null) setLocalAnthemArtist(artist);
    if (title !== undefined && title !== null) setLocalAnthemTitle(title);
  }, [isEditingTopSong, fetchedPromoterRecord?.top_song_url, fetchedPromoterRecord?.top_song_artist, fetchedPromoterRecord?.top_song_title, fetchedProfileData?.top_song_url, fetchedProfileData?.top_song_artist, fetchedProfileData?.top_song_title, selectedUserProfile?.top_song_url, selectedUserProfile?.featured_youtube_url, selectedUserProfile?.top_song_artist, selectedUserProfile?.top_song_title]);

  const handleAnthemUrlChange = (val: string) => {
    setLocalAnthemUrl(val);
  };

  const handleAnthemArtistChange = (artist: string) => {
    setLocalAnthemArtist(artist);
  };

  const handleAnthemTitleChange = (title: string) => {
    setLocalAnthemTitle(title);
  };

  const handleSaveAnthem = () => {
    const url = (localAnthemUrl || '').trim();
    const artist = (localAnthemArtist || '').trim();
    const title = (localAnthemTitle || '').trim();
    const fullTitle = artist && title ? `${artist} - ${title}` : (artist || title || 'None Selected');

    setLocalAnthemUrl(url);
    setLocalAnthemArtist(artist);
    setLocalAnthemTitle(title);
    if (setProfileTopSongUrl) setProfileTopSongUrl(url);
    if (setProfileTopSongArtist) setProfileTopSongArtist(artist);
    if (setProfileTopSongTitle) setProfileTopSongTitle(title);
    if (setProfileFavoriteSong) setProfileFavoriteSong(fullTitle);

    setSelectedUserProfile((prev: any) => prev ? {
      ...prev,
      top_song_url: url,
      featured_youtube_url: url,
      top_song_artist: artist,
      top_song_title: title,
      favoriteSong: fullTitle,
      promoter_metadata: {
        ...(prev?.promoter_metadata || {}),
        top_song_url: url,
        featured_video_url: url,
        top_song_artist: artist,
        top_song_title: title
      }
    } : null);

    setFetchedProfileData((prev: any) => prev ? {
      ...prev,
      top_song_url: url,
      featured_youtube_url: url,
      top_song_artist: artist,
      top_song_title: title,
      favoriteSong: fullTitle
    } : null);

    if (setUserProfile) {
      setUserProfile((prev: any) => prev ? {
        ...prev,
        top_song_url: url,
        featured_youtube_url: url,
        top_song_artist: artist,
        top_song_title: title,
        favoriteSong: fullTitle,
        promoter_metadata: {
          ...(prev?.promoter_metadata || {}),
          top_song_url: url,
          featured_video_url: url,
          top_song_artist: artist,
          top_song_title: title
        }
      } : null);
    }

    try {
      localStorage.setItem('nexus_promoter_top_song_url', url);
      localStorage.setItem('nexus_promoter_top_song_artist', artist);
      localStorage.setItem('nexus_promoter_top_song_title', title);
      localStorage.setItem('nexus_user_top_song_url', url);
      localStorage.setItem('nexus_user_top_song_artist', artist);
      localStorage.setItem('nexus_user_top_song_title', title);
      localStorage.setItem('nexus_favorite_song', fullTitle);
      const targetId = selectedUserProfile?.id || userProfile?.id;
      if (targetId) {
        localStorage.setItem(`nexus_top_song_url_${targetId}`, url);
      }
    } catch (e) {}

    if (supabase && userProfile?.id) {
      const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id;
      if (promoterId) {
        supabase.from('promoters').update({
          top_song_url: url,
          featured_youtube_url: url,
          top_song_title: title,
          top_song_artist: artist
        }).eq('id', promoterId).then(() => {}).catch(() => {});
      }
      supabase.from('profiles').update({
        top_song_url: url,
        featured_youtube_url: url,
        top_song_title: title,
        top_song_artist: artist,
        favoriteSong: fullTitle
      }).eq('id', userProfile.id).then(() => {}).catch(() => {});
    }

    if (saveProfileData) {
      saveProfileData(true);
    }
    setIsEditingTopSong(false);
  };

  const [isEditingTicker, setIsEditingTicker] = React.useState(false);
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
    if (stored && stored !== "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES") {
      setTickerUpdateText(stored);
    } else if (currentTicker && !currentTicker.includes('NAVIGATING THE NEXUS MATRIX') && !currentTicker.includes('EXTREME SONIC') && !currentTicker.includes('SEWER GASKET')) {
      setTickerUpdateText(currentTicker);
    } else {
      setTickerUpdateText("No updates posted yet");
    }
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

    if (targetId && targetId !== 'guest') {
      const supabase = getSupabase();
      if (supabase) {
        executeSanitizedProfileUpsert(
          supabase,
          { id: targetId, update_ticker: cleanText }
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
      if (supabase && isBand) {
        try {
          let showsList: any[] = [];
          const validUUID = targetId && extractUUID(targetId);
          if (validUUID || targetName) {
            const data = await fetchCachedShowsList(supabase, { limit: 200, ascending: false });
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

              if (!found && validUUID) {
                try {
                  const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).eq('creator_id', validUUID).order('created_at', { ascending: false }).limit(1).maybeSingle();
                  if (data && data.band_name?.toLowerCase() !== 'dying fetus') found = data;
                } catch (_) {}
              }

              if (!found && queryName) {
                try {
                  const { data } = await supabase.from('bands').select(BAND_DETAIL_COLUMNS).ilike('band_name', `%${queryName.trim()}%`).limit(1).maybeSingle();
                  if (data) found = data;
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
                  const { data } = await supabase.from('profiles').select(PROFILE_CARD_COLUMNS).eq('id', validUUID).maybeSingle();
                  if (data) found = data;
                }
                if (!found && targetEmail) {
                  const { data } = await supabase.from('profiles').select(PROFILE_CARD_COLUMNS).ilike('email', targetEmail.trim()).limit(1).maybeSingle();
                  if (data) found = data;
                }
                if (!found && targetHandle) {
                  const cleanHandle = targetHandle.replace('@', '').trim();
                  const { data } = await supabase.from('profiles').select(PROFILE_CARD_COLUMNS).ilike('console_handle', cleanHandle).limit(1).maybeSingle();
                  if (data) found = data;
                }
                if (!found && targetName) {
                  const { data } = await supabase.from('profiles').select(PROFILE_CARD_COLUMNS).or(`full_name.ilike.%${targetName.trim()}%,console_handle.ilike.%${targetName.trim()}%`).limit(1).maybeSingle();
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
            if (normProf.top_song_url) {
              setLocalAnthemUrl(normProf.top_song_url);
              if (setProfileTopSongUrl && (base?.isYou || selectedUserProfile?.isYou)) {
                setProfileTopSongUrl(normProf.top_song_url);
              }
            }
            if (normProf.top_song_title) {
              setLocalAnthemTitle(normProf.top_song_title);
            }
            if (normProf.top_song_artist) {
              setLocalAnthemArtist(normProf.top_song_artist);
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

        // D) Fetch Promoter Record directly from Supabase 'promoters' table
        try {
          const hasSession = await hasAuthenticatedSupabaseSession(supabase);
          const targetId = base?.id || selectedUserProfile?.id || targetProfile?.id;
          const targetEmail = base?.email || selectedUserProfile?.email;
          const validUUID = targetId && extractUUID(targetId);
          const promoterKey = validUUID || targetEmail?.trim()?.toLowerCase() || '';

          const promRecord: any = hasSession && promoterKey
            ? await cachedSupabaseQuery(`promoters:detail:${promoterKey}`, async () => {
                let found: any = null;
                if (validUUID) {
                  const { data: pData } = await supabase.from('promoters').select(PROMOTER_CARD_COLUMNS).or(`id.eq.${validUUID},user_id.eq.${validUUID}`).limit(1).maybeSingle();
                  if (pData) found = pData;
                }
                if (!found && targetEmail) {
                  const { data: pData } = await supabase.from('promoters').select(PROMOTER_CARD_COLUMNS).ilike('email', targetEmail.trim()).limit(1).maybeSingle();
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
            if (promRecord.top_song_url) {
              setLocalAnthemUrl(promRecord.top_song_url);
              if (setProfileTopSongUrl && (base?.isYou || selectedUserProfile?.isYou)) {
                setProfileTopSongUrl(promRecord.top_song_url);
              }
            }
            if (promRecord.top_song_title) {
              setLocalAnthemTitle(promRecord.top_song_title);
            }
            if (promRecord.top_song_artist) {
              setLocalAnthemArtist(promRecord.top_song_artist);
            }
          }
        } catch (_) {}
      }
    }

    loadProfileBandDataAndShows();
    return () => { isMounted = false; };
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.console_handle, selectedUserProfile?.name, targetProfile?.id, targetProfile?.name, supabase]);

  if (!selectedUserProfile) return null;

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
    (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_logo') : null) ||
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

  const effTarget = {
    ...baseTarget,
    portalRole: 'promoter',
    account_type: 'promoter',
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
    ...(fetchedProfileData ? {
      city: fetchedProfileData.city || baseTarget.city,
      state_province: fetchedProfileData.state_province || baseTarget.state_province,
      country: fetchedProfileData.country || baseTarget.country,
      registered_workspaces: fetchedProfileData.registered_workspaces || baseTarget.registered_workspaces,
      allowed_workspaces: fetchedProfileData.allowed_workspaces || baseTarget.allowed_workspaces,
      homebase: fetchedProfileData.homebase || baseTarget.homebase,
      location: formatLocationDisplay(fetchedProfileData) || baseTarget.location,
      top_song_url: (selectedUserProfile?.isYou || baseTarget?.isYou) ? (localAnthemUrl || fetchedProfileData.top_song_url || baseTarget?.top_song_url) : (fetchedProfileData.top_song_url !== undefined && fetchedProfileData.top_song_url !== null && fetchedProfileData.top_song_url !== '' ? fetchedProfileData.top_song_url : baseTarget?.top_song_url),
      top_song_title: (selectedUserProfile?.isYou || baseTarget?.isYou) ? (localAnthemTitle || fetchedProfileData.top_song_title || baseTarget?.top_song_title) : (fetchedProfileData.top_song_title || fetchedProfileData.favoriteSong || baseTarget?.top_song_title || baseTarget?.favoriteSong),
      favoriteSong: (selectedUserProfile?.isYou || baseTarget?.isYou) ? (localAnthemTitle ? (localAnthemArtist ? `${localAnthemArtist} - ${localAnthemTitle}` : localAnthemTitle) : fetchedProfileData.favoriteSong || baseTarget?.favoriteSong) : (fetchedProfileData.favoriteSong || fetchedProfileData.top_song_title || baseTarget?.favoriteSong || baseTarget?.top_song_title),
      top_song_artist: (selectedUserProfile?.isYou || baseTarget?.isYou) ? (localAnthemArtist || fetchedProfileData.top_song_artist || baseTarget?.top_song_artist) : (fetchedProfileData.top_song_artist || baseTarget?.top_song_artist),
      featured_youtube_url: (selectedUserProfile?.isYou || baseTarget?.isYou) ? (localAnthemUrl || fetchedProfileData.featured_youtube_url || fetchedProfileData.top_song_url || baseTarget?.featured_youtube_url) : (fetchedProfileData.featured_youtube_url || fetchedProfileData.top_song_url || baseTarget?.featured_youtube_url),
    } : {}),
    ...(bData ? {
      band_name: bData.band_name || bData.name,
      genre: bData.genre || baseTarget.genre,
      genre_tags: bData.genre_tags || (bData.genre ? [bData.genre] : baseTarget.genre_tags),
      lineup: bData.lineup || baseTarget.lineup,
      streaming_url: bData.streaming_url || baseTarget.streaming_url,
      featured_youtube_url: bData.featured_youtube_url || baseTarget.featured_youtube_url,
      metal_archives_url: bData.metal_archives_url || baseTarget.metal_archives_url,
      booking_email: bData.booking_email || baseTarget.booking_email,
      booking_phone: bData.booking_phone || baseTarget.booking_phone,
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
          onClick={() => setSelectedUserProfile(null)}
        >
          <motion.div
            key="public-profile-modal-card"
            initial={{ scale: 0.95, y: 15, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: 15, opacity: 0 }}
            transition={{ type: "spring", damping: 25, stiffness: 350 }}
            className="relative w-full max-w-md bg-[#0b0c0e] rounded-2xl overflow-hidden shrink-0 transition-all border"
            style={getProfileGlowInfo(effTarget).cardStyle}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cover Banner */}
            <div className="h-48 w-full bg-gradient-to-r from-rose-950/60 via-zinc-900 to-purple-950/60 relative overflow-hidden flex items-center justify-center group">
              {(effTarget.banner_url || effTarget.cover_url || effTarget.banner) ? (
                <img 
                  src={effTarget.banner_url || effTarget.cover_url || effTarget.banner} 
                  className="absolute inset-0 w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-300" 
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
                  <div className={`absolute inset-0 bg-[radial-gradient(circle_at_top,_var(--tw-gradient-stops))] ${(selectedUserProfile?.role || '').toLowerCase().includes('label') ? 'from-orange-900/20' : 'from-rose-900/10'} via-transparent to-transparent`} />
                  <div className="absolute inset-0 opacity-[0.05] bg-[linear-gradient(to_right,#808080_1px,transparent_1px),linear-gradient(to_bottom,#808080_1px,transparent_1px)] bg-[size:14px_24px]" />
                </>
              )}
              
              {selectedUserProfile.isYou && (
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <button 
                    onClick={() => {
                      setSelectedUserProfile(null);
                      setLeftDrawerOpen?.(true);
                      setDrawerCurrentView?.('profile');
                    }} 
                    className="px-3 py-1.5 bg-black/80 hover:bg-black text-white text-[10px] font-bold uppercase font-mono tracking-widest rounded border border-zinc-700 flex items-center gap-1.5 transition-colors"
                  >
                    <Edit2 className="w-3 h-3" /> Edit Cover Image
                  </button>
                </div>
              )}

              {/* Top Left: Back Button to previous profile card */}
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
                className="absolute top-4 left-4 bg-black/60 hover:bg-black/90 text-white rounded-full p-1.5 transition-all border border-zinc-800 hover:border-zinc-600 hover:scale-105 z-10 flex items-center justify-center group shadow-md"
                title="Go back to previous profile card"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4 text-zinc-300 group-hover:text-white transition-colors" />
              </button>

              <button
                type="button"
                onClick={() => setSelectedUserProfile(null)}
                className="absolute top-4 right-4 bg-black/60 hover:bg-black/90 text-white rounded-full p-1.5 transition-all border border-zinc-800 z-10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Profile Body */}
            <div className="px-5 pb-6 pt-2 relative transform-gpu isolate">
              {selectedUserProfile.isYou && (
                <span className="absolute top-2 right-5 text-[10px] uppercase tracking-widest font-mono text-rose-500 font-bold bg-rose-500/5 px-2.5 py-1 rounded border border-rose-950/40 shadow-[0_0_10px_rgba(244,63,94,0.05)] z-20">
                  Your Profile
                </span>
              )}
              {/* Avatar section */}
              <div className="flex flex-col items-start mb-2 relative z-10 transform-gpu isolate">
                <div className="relative group/avatar -mt-14 flex flex-col items-start">
                  <div 
                    className="relative p-[3px] rounded-full mb-2 cursor-pointer transition-transform duration-200 hover:scale-105"
                    style={{
                      backgroundColor: getProfileGlowInfo(effTarget).color,
                      boxShadow: `0 0 20px ${getProfileGlowInfo(effTarget).color}88, 0 0 36px ${getProfileGlowInfo(effTarget).color}33`
                    }}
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

                {/* Identity: Band Name, Handle, Location right under avatar */}
                <div className="w-full mt-1">
                  <h2 className="text-xl font-black text-white uppercase tracking-tight font-display flex items-center gap-1.5">
                    {(() => {
                      const promoterCompanyName = 
                        effTarget?.promoter_metadata?.brand_name ||
                        effTarget?.promoter_metadata?.agency_name ||
                        effTarget?.promoter_agency ||
                        effTarget?.promoter_brand ||
                        effTarget?.promoter_name ||
                        effTarget?.agency_name ||
                        effTarget?.company_name ||
                        (isTargetExplicitSelf ? (
                          userProfile?.promoter_metadata?.brand_name ||
                          userProfile?.promoter_metadata?.agency_name ||
                          userProfile?.promoter_agency ||
                          userProfile?.promoter_brand ||
                          userProfile?.promoter_name
                        ) : null);
                      const isPromoterAccount = Boolean(
                        effTarget?.type === 'promoter' || 
                        effTarget?.account_type === 'promoter' || 
                        effTarget?.role === 'Promoter' || 
                        effTarget?.portalRole === 'promoter' || 
                        targetRole === 'promoter' || 
                        isTargetExplicitSelf
                      );
                      if (isPromoterAccount && promoterCompanyName) {
                        return promoterCompanyName;
                      }
                      return effTarget.name || effTarget.full_name || effTarget.legalName || effTarget.band_name || (selectedUserProfile as any)?.full_name || selectedUserProfile.name || 'Nexus Live Productions';
                    })()}
                    {selectedUserProfile.isYou && <Shield className={`w-4 h-4 ${(selectedUserProfile?.role || '').toLowerCase().includes('label') ? 'text-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.4)]' : 'text-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.4)]'}`} />}
                  </h2>

                  <div className="text-xs font-mono text-[#39ff14] font-bold mt-0.5">
                    <span className="text-green-400 font-mono text-sm">
                      {effTarget?.console_handle 
                        ? `@${effTarget.console_handle.replace('@', '')}` 
                        : effTarget?.handle 
                        ? `@${effTarget.handle.replace('@', '')}` 
                        : '@user'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-zinc-400 text-xs font-mono mt-1">
                    <span className="flex items-center gap-1">
                      <MapPin className={`w-3.5 h-3.5 ${(selectedUserProfile?.role || '').toLowerCase().includes('label') ? 'text-orange-500' : 'text-purple-500'}`} /> 
                      {formatLocationDisplay(effTarget)}
                    </span>
                  </div>

                  {/* Genres / Genre Tags & Label Name (Bands only) */}
                  {(() => {
                    const prof = effTarget;
                    const r = (prof?.portalRole || prof?.role || prof?.account_type || '').toLowerCase();
                    const isBandProfile = !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

                    if (!isBandProfile) return null;

                    let rawList: string[] = [];

                    const micro = prof?.micro_genres || prof?.profileMicroGenres;
                    if (Array.isArray(micro) && micro.length > 0) {
                      rawList.push(...micro);
                    } else if (typeof micro === 'string' && micro.trim()) {
                      rawList.push(...micro.split(/[\/,]/).map((s: string) => s.trim()).filter(Boolean));
                    }

                    const tags = prof?.genre_tags || prof?.genres;
                    if (Array.isArray(tags) && tags.length > 0) {
                      rawList.push(...tags);
                    } else if (typeof tags === 'string' && tags.trim()) {
                      rawList.push(...tags.split(/[\/,]/).map((s: string) => s.trim()).filter(Boolean));
                    }

                    if (rawList.length === 0 && prof?.genre) {
                      if (typeof prof.genre === 'string') {
                        rawList.push(...prof.genre.split(/[\/,]/).map((s: string) => s.trim()).filter(Boolean));
                      } else if (Array.isArray(prof.genre)) {
                        rawList.push(...prof.genre);
                      }
                    }

                    const genresList = Array.from(new Set(rawList.filter(Boolean))).slice(0, 4);

                    const labelName = 
                      prof?.record_label || 
                      prof?.label_name || 
                      prof?.labelName || 
                      prof?.label || 
                      selectedUserProfile?.record_label || 
                      selectedUserProfile?.label_name || 
                      selectedUserProfile?.labelName || 
                      selectedUserProfile?.label;

                    if (genresList.length === 0 && (!labelName || typeof labelName !== 'string' || !labelName.trim())) return null;

                    return (
                      <div className="mt-2.5 mb-1 space-y-1">
                        {genresList.length > 0 && (
                          <div className="flex items-center text-zinc-400 text-xs">
                            <Music className="w-3.5 h-3.5 mr-1.5 flex-shrink-0 text-emerald-500" />
                            <div className="truncate font-mono text-[11px] text-zinc-300 font-bold">
                              {genresList.join(' • ')}
                            </div>
                          </div>
                        )}

                        {labelName && typeof labelName === 'string' && labelName.trim() && (
                          <div className="flex items-center text-zinc-400 text-xs">
                            <Building2 className="w-3.5 h-3.5 mr-1.5 flex-shrink-0 text-violet-400" />
                            <span className="font-mono text-[11px] text-violet-300 font-bold truncate">
                              Label: {labelName.trim()}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Action Buttons Grid: Follow, Message, Join Team (conditional), Storefront (conditional) */}
                  {(() => {
                    const isYou = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);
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
                      r.includes('label') || 
                      r.includes('promoter')
                    );

                    const showStorefront = !isPersonalOrFan && (
                      effTarget?.isBandProfile || 
                      effTarget?.type === 'band' || 
                      r.includes('band') || 
                      r.includes('artist') || 
                      r.includes('creative') || 
                      r.includes('label') || 
                      r.includes('promoter') || 
                      effTarget?.hasStorefront === true || 
                      effTarget?.has_storefront === true
                    );

                    return (
                      <div className="mt-3 grid grid-cols-2 gap-2 w-full">
                        {/* 1. Follow Button */}
                        <button
                          onClick={async () => {
                            if (isYou) {
                              return;
                            }
                            const isCurrentlyFollowed = isProfileFollowedGlobally(effTarget) || isProfileFollowedGlobally(selectedUserProfile);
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
                            if (handleFollowProfile) {
                              const targetToFollow = {
                                ...selectedUserProfile,
                                id: selectedUserProfile?.raw_id || selectedUserProfile?.id,
                                name: effTarget?.name || selectedUserProfile?.name || selectedUserProfile?.promoter_name,
                                role: 'Promoter',
                                type: 'promoter'
                              };
                              await handleFollowProfile(targetToFollow, nextFollowed ? 'follow' : 'unfollow');
                            }
                          }}
                          className={`w-full py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors uppercase font-mono cursor-pointer ${
                            selectedUserProfile?.isFollowed 
                              ? 'bg-zinc-900 border border-purple-500/30 text-purple-400 hover:bg-zinc-800' 
                              : 'bg-rose-600 text-white hover:bg-rose-500 shadow-md'
                          }`}
                        >
                          {selectedUserProfile?.isFollowed ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" /> Followed
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" /> Follow
                            </>
                          )}
                        </button>

                        {/* 2. EVENTS Button (Upcoming shows, tours, festivals) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setShowEventsModal(true);
                          }}
                          className="w-full py-2.5 px-3 bg-gradient-to-r from-yellow-500 to-amber-500 hover:from-yellow-400 hover:to-amber-400 text-black text-xs font-black rounded-xl flex items-center justify-center gap-1.5 transition-all uppercase font-mono shadow-[0_0_15px_rgba(234,179,8,0.25)] hover:shadow-[0_0_20px_rgba(234,179,8,0.4)] cursor-pointer active:scale-95 border border-yellow-300/40"
                          title="Upcoming shows, tours, and festivals"
                        >
                          <Calendar className="w-3.5 h-3.5 text-black" /> EVENTS
                        </button>

                        {/* 3. Message Button (Full width col-span-2 with Purple Glow) */}
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            e.preventDefault();

                            if (isYou) {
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

                            if (!targetId) {
                              targetId = effTarget?.name || 'user';
                            }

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
                          }}
                          className="col-span-2 w-full py-2.5 px-4 bg-gradient-to-r from-purple-950/60 via-[#180a29] to-purple-950/60 hover:from-purple-900/70 hover:to-purple-900/70 border border-purple-500/50 hover:border-purple-400 text-purple-200 hover:text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all uppercase font-mono cursor-pointer shadow-[0_0_15px_rgba(168,85,247,0.3)] hover:shadow-[0_0_22px_rgba(168,85,247,0.55)] active:scale-98"
                          title="Secure Direct Message"
                        >
                          <MessageSquare className="w-4 h-4 text-purple-400" /> Message
                        </button>

                        {/* 4. ARCHIVES Button (All past shows & historic festivals) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setShowArchivesModal(true);
                          }}
                          className="col-span-2 w-full py-2.5 px-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 hover:border-yellow-500/40 text-yellow-400 hover:text-yellow-300 text-xs font-black rounded-xl flex items-center justify-center gap-1.5 transition-all uppercase font-mono shadow-md cursor-pointer active:scale-95"
                          title="All past shows and historic festival archives"
                        >
                          <History className="w-3.5 h-3.5 text-yellow-400" /> ARCHIVES
                        </button>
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
                  const isBandProfile = !!(prof?.isBandProfile || prof?.type === 'band' || ((r.includes('artist') || r.includes('band')) && !prof?.isPersonal && prof?.type !== 'user' && !r.includes('industry') && !r.includes('creative') && !r.includes('pro')));

                  if (!isBandProfile) {
                    if (isProAccount) {
                      badgesToRender.push({
                        label: '⚡ INDUSTRY PRO',
                        classes: 'bg-purple-950/85 border border-purple-500/60 text-purple-300 shadow-[0_0_8px_rgba(168,85,247,0.3)]'
                      });
                    } else {
                      badgesToRender.push({
                        label: '🤘 FAN SUPPORTER',
                        classes: 'bg-emerald-950/85 border border-emerald-500/60 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                      });
                    }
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
                      classes: 'bg-yellow-950/80 border border-yellow-500 text-yellow-400 shadow-[0_0_8px_rgba(245,158,11,0.2)]'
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
                      classes: 'bg-orange-950/80 border border-orange-500 text-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.2)]'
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
                      classes: 'bg-fuchsia-950/80 border border-fuchsia-500 text-fuchsia-400 shadow-[0_0_8px_rgba(217,70,239,0.2)]'
                    });
                  }

                  const uniqueBadges = Array.from(new Map(badgesToRender.map(b => [b.label, b])).values());
                  if (uniqueBadges.length === 0) return null;

                  return (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {uniqueBadges.map((b, idx) => (
                        <span 
                          key={`promoter-badge-${b.label || ''}-${idx}`} 
                          className={`inline-flex items-center gap-1 text-[9px] font-mono font-black px-2 py-0.5 rounded uppercase tracking-wider ${b.classes}`}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* ASSOCIATED ENTITIES (2x2 GRID) */}
                {(() => {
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
                     if (!candidateLogo || typeof candidateLogo !== 'string') return false;
                     if (candidateLogo.trim() === '') return false;
                     if (candidateLogo.includes('unsplash')) return false;
                     if (candidateLogo.startsWith('data:image')) return false;
                     if (candidateLogo.includes('default') || candidateLogo.includes('photo-')) return false;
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
                    
                    const savedCoreBandLogo = (typeof window !== 'undefined') ? (
                      (isVirulentExcision ? (localStorage.getItem('nexus_core_band_logo_cbddb810-259b-4230-9968-3d402dfdb872') || localStorage.getItem('nexus_band_logo_cbddb810-259b-4230-9968-3d402dfdb872')) : null) ||
                      (isTargetSelf && targetBandId ? localStorage.getItem(`nexus_core_band_logo_${targetBandId}`) : null)
                    ) : null;

                    const candidateBandLogo = (
                      (!isVirulentExcision && matchingBandProfile?.logo_url && isValidBandLogo(matchingBandProfile.logo_url) ? matchingBandProfile.logo_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar_url && isValidBandLogo(matchingBandProfile.avatar_url) ? matchingBandProfile.avatar_url : null) ||
                      (!isVirulentExcision && matchingBandProfile?.avatar && isValidBandLogo(matchingBandProfile.avatar) ? matchingBandProfile.avatar : null) ||
                      (savedCoreBandLogo && isValidBandLogo(savedCoreBandLogo) ? savedCoreBandLogo : null) ||
                      (isTargetSelf && userProfile?.band_logo && isValidBandLogo(userProfile.band_logo) ? userProfile.band_logo : null) ||
                      (isTargetSelf && userProfile?.band_metadata?.logo_url && isValidBandLogo(userProfile.band_metadata.logo_url) ? userProfile.band_metadata.logo_url : null) ||
                      (isTargetSelf && localSavedBand?.logo_url && isValidBandLogo(localSavedBand.logo_url) ? localSavedBand.logo_url : null) ||
                      (lbd?.logo_url && isValidBandLogo(lbd.logo_url) ? lbd.logo_url : null) ||
                      (lbd?.avatar_url && isValidBandLogo(lbd.avatar_url) ? lbd.avatar_url : null) ||
                      (lbd?.avatar && isValidBandLogo(lbd.avatar) ? lbd.avatar : null) ||
                      null
                    );

                    const logo = isVirulentExcision
                      ? ((candidateBandLogo && isValidBandLogo(candidateBandLogo) && (candidateBandLogo.includes('band-logo') || candidateBandLogo.includes('cbddb810') || candidateBandLogo.includes('virulent'))) ? candidateBandLogo : veLogo)
                      : (candidateBandLogo || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=300');
                    const subtitle = isVirulentExcision
                      ? 'Brutal Death Metal • Slamming BDM • Death Metal'
                      : (matchingBandProfile?.genre || (matchingBandProfile?.micro_genres && Array.isArray(matchingBandProfile.micro_genres) && matchingBandProfile.micro_genres.length > 0 ? matchingBandProfile.micro_genres.join(' • ') : (lbd?.genre || 'Metal / Hardcore')));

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
                          genre: isVirulentExcision ? 'Brutal Death Metal' : subtitle,
                          micro_genres: isVirulentExcision ? ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'] : (matchingBandProfile?.micro_genres || lbd?.micro_genres || targetBandProfile?.micro_genres || []),
                          subgenres: isVirulentExcision ? ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'] : undefined,
                          genre_tags: isVirulentExcision ? ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'] : undefined,
                          homebase: isVirulentExcision ? 'Denison, TX, USA' : (lbd?.homebase || targetBandProfile?.homebase || effTarget.homebase || 'Global Scene'),
                          city: isVirulentExcision ? 'Denison' : undefined,
                          state_province: isVirulentExcision ? 'TX' : undefined,
                          country: isVirulentExcision ? 'USA' : undefined,
                          custom_slug: isVirulentExcision ? 'virulent-excision' : (lbd?.custom_slug || targetBandProfile?.custom_slug),
                          handle: isVirulentExcision ? '@virulent-excision' : (lbd?.custom_slug ? `@${lbd.custom_slug}` : undefined),
                          console_handle: isVirulentExcision ? '@virulent-excision' : undefined,
                          record_label: isVirulentExcision ? 'Comatose Music' : undefined,
                          label: isVirulentExcision ? 'Comatose Music' : undefined,
                          metal_archives_url: isVirulentExcision ? 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437' : undefined,
                          bio: isVirulentExcision ? 'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam. Driven by themes of biological reconfiguration and systemic depopulation, the project stands as an uncompromising, heavy-hitting soundtrack to humanity’s extinction..' : (lbd?.bio || lbd?.description || targetBandProfile?.bio || `Official Nexus Artist Profile for ${name}.`)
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
                    const logo = matchingPromoterProfile?.promoter_logo || matchingPromoterProfile?.logo_url || effTarget?.promoter_logo || effTarget?.promoter_metadata?.logo_url || (isTargetSelf ? (userProfile?.promoter_logo || userProfile?.promoter_metadata?.logo_url) : null) || resolvePromoterLogo(effTarget);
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
                        const promoterProfileObj = {
                          ...effTarget,
                          id: confirmedPromoterId || (typeof promoterWsRef === 'object' && promoterWsRef?.id) || (isEffTargetMiguel ? '5403162d-1947-43aa-b5f6-38a1bd2a1b80' : `promoter_${effTarget.id || Date.now()}`),
                          name,
                          agency_name: name,
                          type: 'promoter',
                          role: 'Promoter',
                          portalRole: 'promoter',
                          account_type: 'promoter',
                          isPersonal: false,
                          avatar: logo,
                          avatar_url: logo,
                          location: subtitle,
                          bio: effTarget.bio || `Official Promoter & Booking entity for ${name}.`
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
                    const logo = matchingLabelProfile?.label_avatar || effTarget?.label_avatar || (isTargetSelf ? userProfile?.label_avatar : null) || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=300';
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
                        const labelId =
                          matchingLabelProfile?.id ||
                          confirmedLabelId ||
                          rawLabelObj?.id ||
                          `label_${effTarget.id || Date.now()}`;
                        const labelSlugRaw =
                          matchingLabelProfile?.slug ||
                          matchingLabelProfile?.label_url_slug ||
                          effTarget?.label_url_slug ||
                          effTarget?.label_metadata?.label_url_slug ||
                          (isTargetSelf ? userProfile?.label_url_slug : null) ||
                          name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
                          'record-label';
                        const labelSlug = String(labelSlugRaw).replace(/^@+/, '').trim();
                        const labelHandle = `@${labelSlug}`;
                        const labelBanner =
                          matchingLabelProfile?.banner_url ||
                          matchingLabelProfile?.label_banner ||
                          effTarget?.label_banner ||
                          effTarget?.label_metadata?.banner_url ||
                          (isTargetSelf ? userProfile?.label_banner : null) ||
                          null;
                        const labelBio =
                          matchingLabelProfile?.bio ||
                          effTarget?.label_bio ||
                          effTarget?.label_metadata?.bio ||
                          (isTargetSelf ? (userProfile as any)?.label_bio || (userProfile as any)?.label_metadata?.bio : null) ||
                          `Official Record Label Profile for ${name}.`;
                        const labelProfileObj = {
                          id: labelId,
                          label_id: labelId,
                          owner_user_id: effTarget?.id || undefined,
                          name,
                          label_company_name: name,
                          label_name: name,
                          labelName: name,
                          handle: labelHandle,
                          console_handle: labelHandle,
                          slug: labelSlug,
                          label_url_slug: labelSlug,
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
                          banner: labelBanner,
                          banner_url: labelBanner,
                          cover_url: labelBanner,
                          label_banner: labelBanner,
                          location: subtitle,
                          headquarters: subtitle,
                          founded_year: effTarget?.label_founded_year || effTarget?.label_metadata?.founded_year,
                          genres: effTarget?.label_genres || effTarget?.label_metadata?.genres || [],
                          bio: labelBio,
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

                <AffiliatedEntitiesSection
                  variant="cards"
                  userProfile={userProfile}
                  targetProfile={effTarget}
                  isOwnProfile={Boolean(selectedUserProfile?.isYou)}
                  triggerNotification={triggerNotification}
                />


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
                        <span key={`promoter-secbadge-${badge}-${idx}`} className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full uppercase tracking-widest ${
                          (selectedUserProfile?.role || '').toLowerCase().includes('label') 
                            ? 'bg-orange-500/5 text-orange-400 border border-orange-950' 
                            : 'bg-rose-500/5 text-rose-400 border border-rose-950'
                        }`}>
                          {badge}
                        </span>
                      ))}
                  </div>
                )}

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

                {/* Positioned directly under Associated Entities */}
                                   {/* Glowing Scrolling Marquee Text Box for Live Updates */}
                  <div className="mt-3.5 space-y-1">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-[10px] font-bold text-yellow-400 font-mono tracking-wider uppercase flex items-center gap-1.5">
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"></span>
                        </span>
                        📢 LIVE UPDATE
                      </span>
                      {selectedUserProfile.isYou && !isEditingTicker && (
                        <button
                          type="button"
                          onClick={() => setIsEditingTicker(true)}
                          title="Edit Marquee Update"
                          className="px-2 py-0.5 bg-yellow-950/60 hover:bg-yellow-900/80 border border-yellow-800/60 text-yellow-300 hover:text-white rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold group"
                        >
                          <Pencil className="w-3 h-3 text-yellow-400 group-hover:text-yellow-300" /> Edit Update
                        </button>
                      )}
                    </div>

                    {isEditingTicker ? (
                      <div className="bg-zinc-950/90 border border-yellow-500/50 rounded-xl p-3 space-y-2 shadow-[0_0_15px_rgba(234,179,8,0.15)] relative">
                        <div className="flex items-center justify-between">
                          <span className="text-[9.5px] font-mono text-yellow-400 font-bold uppercase tracking-wider flex items-center gap-1">
                            ✍️ EDIT TICKER
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-mono text-zinc-400 font-bold">
                              {tickerUpdateText.length}/200
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSaveTickerUpdate(tickerUpdateText)}
                              className="px-2.5 py-1 bg-yellow-500/20 hover:bg-yellow-500/30 border border-yellow-400/50 text-yellow-300 hover:text-yellow-200 text-[9.5px] font-mono font-bold rounded-lg flex items-center gap-1 transition-all cursor-pointer"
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
                          className="w-full bg-black/80 border border-zinc-800 focus:border-yellow-400 rounded-lg p-2.5 text-xs text-yellow-200 font-mono tracking-wide focus:outline-none focus:ring-1 focus:ring-yellow-400/30 resize-none"
                          rows={2.5}
                          autoFocus
                        />
                      </div>
                    ) : (
                      <div className="flex items-center border rounded-xl overflow-hidden bg-yellow-950/20 border-yellow-500/40 shadow-[0_0_15px_rgba(234,179,8,0.15)] py-2.5 px-1 relative group/marquee cursor-default">
                        <div className="absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-[#0b0c0e] to-transparent z-[5] pointer-events-none" />
                        <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[#0b0c0e] to-transparent z-[5] pointer-events-none" />
                        <div className="w-full relative flex items-center overflow-hidden">
                          <div className="flex whitespace-nowrap animate-[marquee_28s_linear_infinite] group-hover/marquee:[animation-play-state:paused] items-center">
                            <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-yellow-300 px-6 drop-shadow-[0_0_6px_rgba(234,179,8,0.6)] flex items-center gap-2">
                              ⚡ {tickerUpdateText || "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES"}
                            </span>
                            <span className="text-[10.5px] font-mono font-bold tracking-widest uppercase text-yellow-300 px-6 drop-shadow-[0_0_6px_rgba(234,179,8,0.6)] flex items-center gap-2">
                              ⚡ {tickerUpdateText || "NAVIGATING THE NEXUS MATRIX • STAY TUNED FOR LIVE SHOWS & RELEASES"}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>


                {/* Label action buttons: Message and Submit EPK */}
                {(selectedUserProfile?.role || '').toLowerCase().includes('label') && (
                  <div className="mt-4 grid grid-cols-2 gap-2 w-full">
                    <button
                      onClick={() => {
                        const targetUser = selectedUserProfile;
                        setSelectedUserProfile(null);
                        window.dispatchEvent(new CustomEvent('nexus_open_chat', { detail: { profile_id: targetUser?.email || targetUser?.name, name: targetUser?.name, username: targetUser?.name, avatar_url: targetUser?.avatar } }));
                        window.dispatchEvent(new CustomEvent('nexus_open_chat_thread', { detail: { profile_id: targetUser?.email || targetUser?.name, name: targetUser?.name, username: targetUser?.name, avatar_url: targetUser?.avatar } }));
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
                        setStorefrontPromoterData(targetData);
                        setIsIsolatedStorefrontOpen(true);
                      }}
                      className="col-span-2 mt-2 w-full flex items-center justify-center gap-2 py-2 px-3 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white text-[10px] font-black rounded-xl uppercase tracking-widest font-mono transition-all cursor-pointer shadow-[0_0_15px_rgba(249,115,22,0.3)] border border-orange-400/40 hover:scale-[1.01]"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Enter Official Storefront
                    </button>
                  </div>
                )}

                 {/* ACTIVE PIT/RITUAL PORTAL STATE OR SCROLLING BANNER */}
                 {selectedUserProfile.isYou && isEditingBio ? (
                   <div className="mt-3 bg-zinc-950/20 border border-zinc-900 rounded-xl p-3 relative">
                     <div className="flex items-center justify-between mb-1.5">
                       <label className="text-[10px] uppercase font-bold text-[#39ff14] font-mono tracking-wider flex items-center gap-1">
                         ✍️ EDIT PROMOTER BIO
                       </label>
                       <div className="flex items-center gap-2">
                         <span className="text-[9px] font-mono text-zinc-500 font-bold">{(promoterBioText || '').length}/500</span>
                         <button
                           onClick={() => {
                             setIsEditingBio(false);
                             const cleanVal = (promoterBioText || '').trim();
                             try {
                               localStorage.setItem('nexus_promoter_bio', cleanVal);
                             } catch(e) {}
                             const supabase = getSupabase();
                             if (supabase && userProfile?.id) {
                               const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
                               if (promoterId) {
                                 supabase.from('promoters').update({ bio: cleanVal, description: cleanVal }).eq('id', promoterId).then();
                               }
                               supabase.from('profiles').update({
                                 promoter_metadata: {
                                   ...(userProfile?.promoter_metadata || {}),
                                   bio: cleanVal
                                 }
                               }).eq('id', userProfile.id).then();
                             }
                           }}
                           className="px-2 py-0.5 bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/40 text-[#39ff14] text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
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
                           localStorage.setItem('nexus_promoter_bio', val);
                         } catch(err){}
                       }}
                       onBlur={() => {
                         const cleanVal = (promoterBioText || '').trim();
                         const supabase = getSupabase();
                         if (supabase && userProfile?.id) {
                           const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
                           if (promoterId) {
                             supabase.from('promoters').update({ bio: cleanVal, description: cleanVal }).eq('id', promoterId).then();
                           }
                           supabase.from('profiles').update({
                             promoter_metadata: {
                               ...(userProfile?.promoter_metadata || {}),
                               bio: cleanVal
                             }
                           }).eq('id', userProfile.id).then();
                         }
                       }}
                       placeholder="Promoter & booking management for underground extreme music festivals and venue tours across North America."
                       className="w-full bg-black/60 border border-zinc-850 hover:border-[#39ff14]/30 focus:border-[#39ff14]/60 rounded-lg p-2.5 text-xs text-zinc-200 leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#39ff14]/20 font-mono italic"
                       rows={3}
                       autoFocus
                     />
                   </div>
                 ) : (
                   <div className="mt-3 space-y-1">
                     <div className="flex items-center justify-between px-0.5">
                       <span className="text-[10px] font-bold text-zinc-400 font-mono tracking-wider uppercase flex items-center gap-1">
                         📖 PROMOTER BIO
                       </span>
                       {selectedUserProfile.isYou && (
                         <button
                           onClick={() => setIsEditingBio(true)}
                           title="Edit Bio"
                           className="px-2 py-0.5 bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-700/60 text-zinc-300 hover:text-[#39ff14] rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[10px] font-mono font-semibold"
                         >
                           <Pencil className="w-3 h-3 text-zinc-400 group-hover:text-[#39ff14]" /> Edit Bio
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
                         const defaultPromoterBio = 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.';
                         const personalBio = (userProfile as any)?.bio || (typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null) || 'Extreme metal musician, archivist, and underground pit warrior.';

                         let b = (
                           promoterBioText ||
                           effTarget?.promoter_metadata?.bio ||
                           effTarget?.promoter_bio ||
                           effTarget?.bio ||
                           (userProfile as any)?.promoter_metadata?.bio ||
                           (userProfile as any)?.promoter_bio ||
                           (typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null) ||
                           ''
                         ).trim();

                         if (!b || b === personalBio || b.toLowerCase().includes('booking management for underground')) {
                           b = defaultPromoterBio;
                         }
                         return `"${b}"`;
                       })()}
                     </div>
                   </div>
                 )}

                  {/* Stats Ledger Row */}
                {(() => {
                  const followersVal = liveProfileStats?.followers !== undefined ? liveProfileStats.followers : (effTarget.followersCount !== undefined ? effTarget.followersCount : (effTarget.followers || 0));
                  const followingVal = liveProfileStats?.following !== undefined ? liveProfileStats.following : (effTarget.followingCount !== undefined ? effTarget.followingCount : (effTarget.following || 0));

                  return (
                    <div className="bg-zinc-950/80 border border-zinc-800/80 rounded-xl p-3 mt-4 transition-all duration-200 hover:border-yellow-500/40 shadow-inner">
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-900/80 px-1">
                        <span className="text-[9px] font-mono font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                          <Activity className="w-3 h-3 text-yellow-400 animate-pulse" />
                          Network Telemetry
                        </span>
                        <span className="text-[8px] font-mono text-emerald-400 bg-emerald-950/50 border border-emerald-800/50 px-1.5 py-0.5 rounded-full flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                          Live Node
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-center">
                        <div 
                          onClick={() => setViewingFollowersOrFollowing?.('followers')}
                          className="rounded-lg p-2 transition-all border border-zinc-900/60 bg-zinc-900/40 flex flex-col items-center justify-center hover:bg-yellow-950/40 cursor-pointer group/stat hover:border-yellow-700/40 hover:shadow-lg hover:shadow-yellow-950/30"
                        >
                          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono uppercase tracking-wider group-hover/stat:text-yellow-300 transition-colors">
                            <Users className="w-3.5 h-3.5 text-yellow-400 group-hover/stat:scale-110 transition-transform" />
                            Followers
                          </div>
                          <div className="text-base font-black text-white font-mono mt-1 group-hover/stat:text-yellow-200 group-hover/stat:scale-105 transition-all">
                            {followersVal.toLocaleString()}
                          </div>
                          <div className="text-[8px] text-zinc-500 font-mono uppercase tracking-tight mt-1 group-hover/stat:text-yellow-400 flex items-center gap-0.5 transition-colors">
                            View Roster <ArrowUpRight className="w-2.5 h-2.5 opacity-60 group-hover/stat:opacity-100 group-hover/stat:translate-x-0.5 transition-all" />
                          </div>
                        </div>

                        <div 
                          onClick={() => setViewingFollowersOrFollowing?.('following')}
                          className="rounded-lg p-2 transition-all border border-zinc-900/60 bg-zinc-900/40 flex flex-col items-center justify-center hover:bg-yellow-950/40 cursor-pointer group/stat hover:border-yellow-700/40 hover:shadow-lg hover:shadow-yellow-950/30"
                        >
                          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono uppercase tracking-wider group-hover/stat:text-yellow-300 transition-colors">
                            <UserCheck className="w-3.5 h-3.5 text-yellow-400 group-hover/stat:scale-110 transition-transform" />
                            Following
                          </div>
                          <div className="text-base font-black text-white font-mono mt-1 group-hover/stat:text-yellow-200 group-hover/stat:scale-105 transition-all">
                            {followingVal.toLocaleString()}
                          </div>
                          <div className="text-[8px] text-zinc-500 font-mono uppercase tracking-tight mt-1 group-hover/stat:text-yellow-400 flex items-center gap-0.5 transition-colors">
                            View List <ArrowUpRight className="w-2.5 h-2.5 opacity-60 group-hover/stat:opacity-100 group-hover/stat:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Genres We Book Section for Promoter Profiles */}
                {(() => {
                  const targetRoleStr = (effTarget?.portalRole || effTarget?.role || effTarget?.account_type || '').toLowerCase();
                  const isTargetBand = !!(
                    effTarget?.isBandProfile ||
                    effTarget?.type === 'band' ||
                    ((targetRoleStr.includes('artist') || targetRoleStr.includes('band')) && !effTarget?.isPersonal && effTarget?.type !== 'user' && !targetRoleStr.includes('industry') && !targetRoleStr.includes('creative') && !targetRoleStr.includes('pro'))
                  );

                  // Band profiles do NOT render badge block here
                  if (isTargetBand) return null;

                  let rawList: string[] = [];

                  if (effTarget?.isYou || isTargetExplicitSelf) {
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

                  return (
                    <div className="mt-3 bg-zinc-950/80 border border-zinc-900 hover:border-yellow-500/30 rounded-xl p-3 transition-colors">
                      <div className="text-[10px] font-black uppercase tracking-widest text-zinc-400 font-mono mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-yellow-400" />
                          <span>Genres We Book</span>
                        </span>
                        <span className="text-[9px] text-zinc-500 font-mono font-medium">
                          {allGenres.length} {allGenres.length === 1 ? 'Genre' : 'Genres'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 max-h-48 overflow-y-auto custom-scrollbar p-0.5">
                        {allGenres.map((genre, idx) => (
                          <span
                            key={`promoter-profile-item-${idx}`}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] leading-tight font-mono font-bold tracking-tight border transition-all shadow-sm bg-yellow-950/40 border-yellow-800/40 text-yellow-300 hover:border-yellow-500 hover:text-yellow-200"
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

                const isSelf = Boolean(selectedUserProfile?.isYou || effTarget?.isYou);
                const songUrl = isSelf
                  ? (localAnthemUrl !== undefined ? localAnthemUrl : '')
                  : (effTarget?.top_song_url || effTarget?.featured_youtube_url || selectedUserProfile?.top_song_url || selectedUserProfile?.featured_youtube_url || (selectedUserProfile as any)?.promoter_metadata?.top_song_url || (userProfile as any)?.promoter_metadata?.top_song_url || '');
                const embedUrl = getEmbedUrl(songUrl);
                
                let songTitle = '';
                if (localAnthemArtist && localAnthemTitle) {
                  songTitle = `${localAnthemArtist} - ${localAnthemTitle}`;
                } else if (localAnthemTitle) {
                  songTitle = localAnthemTitle;
                } else if (effTarget?.top_song_artist && effTarget?.top_song_title) {
                  songTitle = `${effTarget.top_song_artist} - ${effTarget.top_song_title}`;
                } else if (effTarget?.top_song_title) {
                  songTitle = effTarget.top_song_title;
                } else if (effTarget?.favoriteSong && effTarget.favoriteSong !== 'None Selected') {
                  songTitle = effTarget.favoriteSong;
                } else if (effTarget?.isBandProfile || effTarget?.type === 'band' || isArtistOrBand) {
                  songTitle = effTarget?.name ? `${effTarget.name} - Newest Release` : 'Newest Release Video';
                } else if (isSelf && profileTopSongArtist && profileTopSongTitle) {
                  songTitle = `${profileTopSongArtist} - ${profileTopSongTitle}`;
                } else {
                  songTitle = '';
                }

                return (
                  <div className="mt-3 mb-2 flex flex-col relative transition-all">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`px-2 py-0.5 rounded text-[8.5px] font-mono font-black uppercase tracking-wider border ${badgeTheme}`}>
                        🎬 {playerTitle}
                      </span>
                      {songUrl && (
                        <a
                          href={songUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[9px] font-mono text-zinc-400 hover:text-white transition-colors flex items-center gap-0.5 hover:underline"
                        >
                          Open <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {((songUrl && songUrl.includes('bandcamp.com')) || (embedUrl && embedUrl.includes('bandcamp.com'))) ? (
                      <div className="w-full my-1 max-w-full overflow-hidden">
                        <BandcampEmbedCard
                          embedUrl={embedUrl || songUrl}
                          pageUrl={songUrl}
                          trackTitle={songTitle}
                          artist={localAnthemArtist || effTarget?.top_song_artist || effTarget?.name || selectedUserProfile?.name}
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
                                <Disc className="w-8 h-8 text-yellow-400 animate-spin-slow shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-[9px] font-mono uppercase text-zinc-500 tracking-wider">FEATURED PROMO VIDEO MATRIX</div>
                                  <div className="text-xs font-bold text-white truncate">{songTitle || ((selectedUserProfile?.isYou || effTarget?.isYou) ? "No Anthem / Video Selected (Click Edit Anthem to add YouTube or promo link)" : "No Anthem Selected")}</div>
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
                              className="px-2 py-1 bg-yellow-950/40 hover:bg-yellow-950/70 border border-yellow-700/60 text-yellow-300 hover:text-yellow-200 rounded-md transition-all shadow-sm cursor-pointer flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-widest"
                              title="Edit Featured Video / Anthem"
                            >
                              <Pencil className="w-3 h-3" /> Edit Anthem
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-[9px] text-yellow-400 font-mono uppercase tracking-widest">Update Anthem / Featured Video Matrix</span>
                              <button
                                onClick={handleSaveAnthem}
                                className="px-2 py-0.5 bg-yellow-500/20 hover:bg-yellow-500/30 border border-yellow-500/50 text-yellow-300 text-[9.5px] font-mono font-bold rounded flex items-center gap-1 transition-all cursor-pointer"
                              >
                                <Check className="w-3 h-3" /> Save Anthem
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                  <span>🎸 Band / Artist Name</span>
                                  {localAnthemArtist && (
                                    <button 
                                      type="button" 
                                      onClick={() => handleAnthemArtistChange('')}
                                      className="text-zinc-500 hover:text-red-400 text-[8.5px] cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                                <div className="relative">
                                  <input
                                    type="text"
                                    value={localAnthemArtist}
                                    onChange={(e) => handleAnthemArtistChange(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                    placeholder="e.g. Excrescence"
                                    className="w-full bg-black/80 border border-zinc-800 focus:border-yellow-500 rounded px-2 py-1 text-xs text-white font-mono outline-none pr-6"
                                  />
                                  {localAnthemArtist && (
                                    <button
                                      type="button"
                                      onClick={() => handleAnthemArtistChange('')}
                                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 p-0.5"
                                      title="Clear"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div>
                                <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                  <span>🎵 Song / Track Name</span>
                                  {localAnthemTitle && (
                                    <button 
                                      type="button" 
                                      onClick={() => handleAnthemTitleChange('')}
                                      className="text-zinc-500 hover:text-red-400 text-[8.5px] cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                                <div className="relative">
                                  <input
                                    type="text"
                                    value={localAnthemTitle}
                                    onChange={(e) => handleAnthemTitleChange(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                    placeholder="e.g. Masticated Labia Coagulation"
                                    className="w-full bg-black/80 border border-zinc-800 focus:border-yellow-500 rounded px-2 py-1 text-xs text-white font-mono outline-none pr-6"
                                  />
                                  {localAnthemTitle && (
                                    <button
                                      type="button"
                                      onClick={() => handleAnthemTitleChange('')}
                                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 p-0.5"
                                      title="Clear"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div>
                              <div className="flex justify-between items-center text-[9px] text-zinc-400 font-mono uppercase tracking-widest mb-1">
                                <span>🔗 Embed URL (YouTube / Spotify / SoundCloud)</span>
                                {localAnthemUrl && (
                                  <button 
                                    type="button" 
                                    onClick={() => handleAnthemUrlChange('')}
                                    className="text-zinc-500 hover:text-red-400 text-[8.5px] cursor-pointer font-bold"
                                  >
                                    Erase URL
                                  </button>
                                )}
                              </div>
                              <div className="relative">
                                <input
                                  type="text"
                                  value={localAnthemUrl}
                                  onChange={(e) => handleAnthemUrlChange(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveAnthem(); }}
                                  placeholder="Paste YouTube, Spotify or SoundCloud URL (or leave blank to clear)"
                                  className="w-full bg-black/80 border border-zinc-800 focus:border-yellow-500 rounded px-2 py-1.5 text-xs text-white font-mono outline-none pr-7"
                                />
                                {localAnthemUrl && (
                                  <button
                                    type="button"
                                    onClick={() => handleAnthemUrlChange('')}
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-red-400 p-1 cursor-pointer transition-colors"
                                    title="Erase and clear URL"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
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
                    const isPromoter = r.includes('promoter') || r.includes('venue') || selectedUserProfile?.isPromoterProfile === true || selectedUserProfile?.type === 'promoter';
                    const isWorkspace = isArtist || 
                      isPromoter ||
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
                    
                    if (isPromoter) {
                      return (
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
                      );
                    }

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
                    
                    // Sonic Footprint only on user accounts, not on any workspace profiles
                    if (!isWorkspace) {
                      return (
                        <div className="mt-2">
                          <SonicFootprint 
                            profile={selectedUserProfile} 
                            onActionClick={() => {}} 
                          />
                        </div>
                      );
                    }

                    return null;
                  })()}
                </div>
              )}

              {/* Profile Tabs Navigation */}
              {(() => {
                const r = (selectedUserProfile?.role || '').toLowerCase();
                const isArtist = r.includes('artist') || r.includes('band');
                const isLabel = r.includes('label');
                const isPromoter = r.includes('promoter');
                const isCreative = r.includes('creative');

                let tabButtons = [];
                if (isArtist || isLabel) {
                  tabButtons = [
                    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'music', label: 'MUSIC', icon: <Disc className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'shop', label: 'MERCH', icon: <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> }
                  ];
                } else if (isPromoter) {
                  tabButtons = [
                    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'events', label: 'EVENTS', icon: <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'archives', label: 'ARCHIVES', icon: <History className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> }
                  ];
                } else if (isCreative) {
                  tabButtons = [
                    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'portfolio', label: 'PORTFOLIO', icon: <Briefcase className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> }
                  ];
                } else {
                  tabButtons = [
                    { id: 'timeline', label: 'TIMELINE', icon: <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'gallery', label: 'PHOTO PIT', icon: <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> },
                    { id: 'collection', label: 'COLLECTION', icon: <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> }
                  ];
                }

                return (
                  <div className="mt-6 flex flex-nowrap overflow-x-auto hide-scrollbar items-center justify-start sm:justify-around border-b border-zinc-800 bg-zinc-950/60 p-1 sm:p-2 w-full gap-1 sm:gap-2">
                    {tabButtons.map((tab, idx) => {
                      const isActive = profileActiveTab === tab.id;
                      return (
                        <button
                          key={`${tab.id}-${idx}`}
                          onClick={() => setProfileActiveTab(tab.id)}
                          className={`flex items-center justify-center space-x-1.5 sm:space-x-2 px-2.5 sm:px-3 py-2.5 text-[10px] sm:text-xs font-bold tracking-tight sm:tracking-wider uppercase transition-all border-b-2 sm:flex-1 text-center ${
                            isActive
                              ? 'border-purple-500 text-purple-300 shadow-[0_10px_15px_-3px_rgba(168,85,247,0.3)] font-black'
                              : 'border-transparent text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {tab.icon}
                          <span className="whitespace-nowrap">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Profile Tabs Content */}
              <div className="mt-4 min-h-[200px]">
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
                        let customStored: any[] = [];
                        try {
                          const stored = localStorage.getItem('nexus_promoter_custom_events');
                          if (stored) customStored = JSON.parse(stored);
                        } catch (_) {}

                        let dbShowsStored: any[] = [];
                        try {
                          const dbRaw = localStorage.getItem('nexus_db_shows') || localStorage.getItem('nexus_community_shows_cache');
                          if (dbRaw) dbShowsStored = JSON.parse(dbRaw);
                        } catch (_) {}

                        const activeLiveShows = [
                          ...customStored,
                          ...(Array.isArray(dbShowsStored) ? dbShowsStored : []).filter((s: any) => {
                            if (s.is_published === false || s.publication_status === 'embargoed_private' || s.publication_status === 'draft' || s.status === 'Draft' || s.status === 'Embargoed') {
                              return false;
                            }
                            return true;
                          }).map((s: any) => {
                            const lineupStr = Array.isArray(s.lineup) ? s.lineup.join(', ') : (s.lineup || s.headliner || s.name || 'Live Lineup');
                            return {
                              title: s.festival_name || s.tour_name || s.name || s.title || 'Upcoming Live Show',
                              lineup: lineupStr,
                              venue: `${s.venue_address || s.venue_name || s.venue || 'Underground Venue'}${s.city ? `, ${s.city}` : ''}`,
                              date: `${s.date || s.show_date || 'TBA'}${s.doors_time ? ` • ${s.doors_time}` : ''}`,
                              currency: s.currency || s.settlement_currency || localePrefs.currency,
                              price: s.price != null && !isNaN(Number(String(s.price).replace(/[^0-9.]/g, '')))
                                ? formatCurrency(Number(String(s.price).replace(/[^0-9.]/g, '')), s.currency || s.settlement_currency || localePrefs.currency)
                                : formatCurrency(25, s.currency || s.settlement_currency || localePrefs.currency),
                              status: s.ticket_status ? String(s.ticket_status).replace('_', ' ').toUpperCase() : 'ON SALE',
                              thumbnail: s.flyer_url || s.image_url || s.cover_url || 'https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?auto=format&fit=crop&q=80&w=200'
                            };
                          })
                        ];

                        if (activeLiveShows.length === 0) {
                          return (
                            <div className="bg-zinc-950/60 border border-zinc-900 rounded-xl p-8 text-center space-y-3">
                              <Calendar className="w-10 h-10 text-zinc-600 mx-auto animate-pulse" />
                              <h4 className="text-xs font-mono font-bold text-zinc-400 uppercase tracking-wider">No Upcoming Shows Currently Listed</h4>
                              <p className="text-[10px] text-zinc-500 font-mono max-w-sm mx-auto">
                                Confirmed tour dates, club gigs, and festival appearances will appear here once announced.
                              </p>
                              <button
                                type="button"
                                onClick={() => setShowEventsModal(true)}
                                className="mt-2 px-3 py-1.5 bg-yellow-500 hover:bg-yellow-400 text-black font-black text-[10px] uppercase font-mono rounded-lg transition-colors shadow-md cursor-pointer"
                              >
                                Open Live Calendar
                              </button>
                            </div>
                          );
                        }

                        return activeLiveShows.map((event, idx) => (
                          <div key={`promoter-ticket-${event.title}-${idx}`} className="bg-zinc-950 border border-zinc-900 hover:border-yellow-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4 transition-all">
                            {event.thumbnail && (
                              <img src={event.thumbnail} alt={event.title} className="w-20 h-20 rounded-lg object-cover border border-zinc-800 shrink-0" />
                            )}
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
                                  openCheckout?.('ticket', { id: event.id, showId: event.id, name: event.title, price: parseFloat(String(event.price).replace(/[^0-9.]/g, '')) || 25, currency: event.currency || localePrefs.currency, venue: event.venue, date: event.date });
                                }}
                                className="mt-1.5 px-3 py-1.5 bg-yellow-500 hover:bg-yellow-400 text-black font-black rounded text-[10px] uppercase font-mono transition-colors shadow-lg cursor-pointer"
                              >
                                Buy Tickets
                              </button>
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
                    profileId={selectedUserProfile?.promoter_id || selectedUserProfile?.id}
                    userId={selectedUserProfile?.promoter_id || selectedUserProfile?.id}
                    profileName={selectedUserProfile?.name}
                    isYou={selectedUserProfile?.isYou}
                    selectedUserProfile={selectedUserProfile}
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
