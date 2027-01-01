import { useState, useEffect, useRef } from 'react';
import { profileStore } from '../utils/indexedDB';
import { isMiguelNameOrProfile } from '../components/social/utils/profileUtils';
import { getSupabase, executeWithSchemaResilience, sanitizeCreativePayload, formatCreativePayload, ensureValidSupabaseAuthSession } from '../supabase';
import { executeSanitizedProfileUpsert, extractGlobalProfilePayload } from '../services/profileService';
import { patchLabelFields } from '../services/labelService';
import { patchBandFields, sanitizeMicroGenres } from '../services/bandService';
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
  resolvePromoterName, 
  resolvePromoterHandle, 
  resolvePromoterLogo, 
  resolvePromoterCover, 
  resolvePromoterBio, 
  resolvePromoterLocation, 
  resolveEffectiveAvatar,
  resolveEffectiveCover,
  isLabelAvatarUrl,
  isLabelCoverUrl,
  formatCleanLocation 
} from '../utils/bandProfileUtils';
import {
  normalizeBirthdayMonth,
  normalizeBirthdayDay,
  loadBirthdayPrefsFromStorage,
  saveBirthdayPrefsToStorage,
  resolveBirthdayUserKey,
} from '../utils/birthdayUtils';
import { getProfileCacheKey, getActiveProfileCacheKey } from '../components/social/utils/feedCacheUtils';
import { cacheBandImage } from '../services/profileImageCacheService';

export interface UseUserProfileStateProps {
  portalRole: string;
  userProfile?: any;
  activeBand?: any;
  setUserProfile?: (u: any) => void;
}

export function useUserProfileState({
  portalRole,
  userProfile,
  activeBand,
  setUserProfile,
}: UseUserProfileStateProps) {
  const isLoadedRef = useRef(false);

  // User Profile PIN Protection States
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinEntered, setPinEntered] = useState('');
  const [pinError, setPinError] = useState('');

  // User Profile Custom States
  const [profileFullLegalName, setProfileFullLegalName] = useState(() => {
    if (portalRole === 'band') {
      return resolveBandName(activeBand, userProfile);
    }
    if (portalRole === 'creative') {
      return resolveCreativeName(userProfile);
    }
    if (portalRole === 'promoter') {
      return resolvePromoterName(userProfile);
    }
    if (portalRole === 'label') {
      return userProfile?.label_company_name || 'Pro Label';
    }

    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    const savedLegalName = typeof window !== 'undefined' ? (localStorage.getItem('nexus_full_legal_name') || localStorage.getItem('nexus_user_full_name')) : null;
    if (savedLegalName && savedLegalName.trim() !== '') {
      const isSavedMiguel = savedLegalName.toLowerCase().includes('miguel') || savedLegalName.toLowerCase().includes('goregrinder');
      if (isOwnerMiguel || !isSavedMiguel) {
        return savedLegalName;
      }
    }

    if (portalRole === 'fan_only') {
      return userProfile?.full_name || userProfile?.legal_name || userProfile?.screen_name || userProfile?.name || 'Fan Listener';
    }
    if (portalRole === 'industry_pro') {
      return userProfile?.full_name || userProfile?.legal_name || userProfile?.name || 'Industry Pro';
    }

    if (userProfile?.full_name || userProfile?.legal_name) {
      const cand = userProfile.full_name || userProfile.legal_name || '';
      if (isOwnerMiguel || (!cand.toLowerCase().includes('miguel') && !cand.toLowerCase().includes('goregrinder'))) {
        return cand;
      }
    }
    if (userProfile?.name && userProfile.name !== 'New User' && userProfile.name !== '') {
      if (isOwnerMiguel || (!userProfile.name.toLowerCase().includes('miguel') && !userProfile.name.toLowerCase().includes('goregrinder'))) {
        return userProfile.name;
      }
    }
    return userProfile?.email ? userProfile.email.split('@')[0] : 'Scene Member';
  });

  const [profileHandle, setProfileHandle] = useState(() => {
    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    if (portalRole === 'band') {
      return resolveBandHandle(activeBand, userProfile);
    }
    if (portalRole === 'creative') {
      return resolveCreativeHandle(userProfile);
    }
    if (portalRole === 'promoter') {
      return resolvePromoterHandle(userProfile);
    }
    if (portalRole === 'label') {
      const rawL = userProfile?.label_url_slug || userProfile?.label_company_name || 'label_pro';
      return rawL.replace(/^@+/, '').replace(/\s+/g, '_');
    }

    if (userProfile?.console_handle && userProfile.console_handle !== '') {
      const cleanH = userProfile.console_handle.replace(/^@+/, '');
      if (isOwnerMiguel || (!cleanH.toLowerCase().includes('bdmceo') && !cleanH.toLowerCase().includes('goregrinder'))) {
        return cleanH;
      }
    }
    if (portalRole === 'fan_only') {
      const fHandle = userProfile?.screen_name?.replace(/^@+/, '').replace(/\s+/g, '');
      if (fHandle && (isOwnerMiguel || (!fHandle.toLowerCase().includes('bdmceo') && !fHandle.toLowerCase().includes('goregrinder')))) {
        return fHandle;
      }
    }
    if (userProfile?.screen_name && userProfile.screen_name !== '') {
      const sHandle = userProfile.screen_name.replace(/^@+/, '').replace(/\s+/g, '');
      if (isOwnerMiguel || (!sHandle.toLowerCase().includes('bdmceo') && !sHandle.toLowerCase().includes('goregrinder'))) {
        return sHandle;
      }
    }
    if (userProfile?.name && userProfile.name !== 'New User' && userProfile.name !== '') {
      if (isOwnerMiguel || !userProfile.name.toLowerCase().includes('miguel')) {
        return userProfile.name.replace(/^@+/, '').replace(/\s+/g, '_').toLowerCase();
      }
    }
    if (userProfile?.email) {
      return userProfile.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '');
    }
    return isOwnerMiguel ? 'bdmCEO' : 'scene_member';
  });

  const [profileEmail, setProfileEmail] = useState(userProfile?.email || '');
  const [profilePassword, setProfilePassword] = useState('hardcore123');
  const [profilePin, setProfilePin] = useState(userProfile?.pin || '123456');
  const [profileLocation, setProfileLocation] = useState(() => {
    const isOwner = isMiguelNameOrProfile(userProfile) || userProfile?.email?.toLowerCase() === 'goregrindsickness@gmail.com';
    if (portalRole === 'band') {
      return resolveBandLocation(activeBand, userProfile);
    }
    if (portalRole === 'label' && (userProfile?.label_headquarters || userProfile?.city)) {
      return formatCleanLocation(userProfile.label_headquarters || userProfile.city, userProfile.state_province || userProfile.state);
    }
    if (portalRole === 'creative') {
      return resolveCreativeLocation(userProfile);
    }
    if (portalRole === 'promoter') {
      return resolvePromoterLocation(userProfile);
    }
    const savedUserLoc = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_location') : null;
    if (savedUserLoc && (!isOwner || !savedUserLoc.toLowerCase().includes('detroit'))) {
      return formatCleanLocation(savedUserLoc);
    }
    const signupLocation = (userProfile?.city && userProfile?.state_province) ? formatCleanLocation(userProfile.city, userProfile.state_province) : (userProfile?.city ? userProfile.city : null);
    const candidateLoc = signupLocation || formatCleanLocation(userProfile?.city_state || userProfile?.location_code || userProfile?.location);
    if (candidateLoc && (!isOwner || !candidateLoc.toLowerCase().includes('detroit'))) {
      return candidateLoc;
    }
    return 'Denison, TX';
  });

  const [profileZip, setProfileZip] = useState(userProfile?.zip_code || '');
  const [profileGenres, setProfileGenres] = useState<string[]>(() => {
    if (portalRole === 'band') {
      const bandG = sanitizeMicroGenres(activeBand?.micro_genres || activeBand?.genres || activeBand?.genre_tags);
      if (bandG.length > 0) return bandG;
      return [];
    }
    const rawG = userProfile?.promoter_metadata?.genres || userProfile?.genres || userProfile?.genre_tags || userProfile?.fan_genres;
    if (Array.isArray(rawG) && rawG.length > 0) return rawG;
    if (portalRole === 'fan_only') return ['Goregrind', 'Slam', 'Brutal Death Metal', 'Death Metal'];
    return ['Death Metal', 'Technical Death Metal', 'Grindcore'];
  });

  const [expandedClusters, setExpandedClusters] = useState<Record<string, boolean>>({});
  const [genreClusterExpanded, setGenreClusterExpanded] = useState(false);
  const [profilePrimaryGenres, setProfilePrimaryGenres] = useState<string[]>(() => {
    if (portalRole === 'band') {
      return sanitizeMicroGenres(activeBand?.micro_genres || activeBand?.genres || activeBand?.genre_tags).slice(0, 3);
    }
    const rawG = userProfile?.promoter_metadata?.genres || userProfile?.genres || userProfile?.genre_tags || userProfile?.fan_genres;
    if (Array.isArray(rawG) && rawG.length > 0) return rawG.slice(0, 3);
    return ['Goregrind', 'Slamming BDM'];
  });
  const [profileMicroGenres, setProfileMicroGenres] = useState<string[]>(() => {
    if (portalRole === 'band') {
      return sanitizeMicroGenres(activeBand?.micro_genres || activeBand?.genre_tags);
    }
    const rawG = userProfile?.micro_genres || userProfile?.promoter_metadata?.micro_genres;
    if (Array.isArray(rawG) && rawG.length > 0) return rawG;
    return ['Groovy Goregrind', 'Cybergrind'];
  });

  const activeBandGenresKey = Array.isArray(activeBand?.micro_genres)
    ? activeBand.micro_genres.join('::')
    : '';

  const userProfileGenresKey = [
    Array.isArray(userProfile?.promoter_metadata?.genres) ? userProfile.promoter_metadata.genres.join('::') : '',
    Array.isArray(userProfile?.genres) ? userProfile.genres.join('::') : '',
    Array.isArray(userProfile?.genre_tags) ? userProfile.genre_tags.join('::') : '',
    Array.isArray(userProfile?.fan_genres) ? userProfile.fan_genres.join('::') : ''
  ].join('|');

  useEffect(() => {
    if (portalRole === 'band') {
      const bandGenres = sanitizeMicroGenres(
        activeBand?.micro_genres || activeBand?.genres || activeBand?.genre_tags
      );
      setProfileGenres(bandGenres);
      setProfilePrimaryGenres(bandGenres.slice(0, 3));
      setProfileMicroGenres(bandGenres);
      const bandLoc = resolveBandLocation(activeBand, userProfile);
      if (bandLoc) {
        setProfileLocation(prev => (prev === bandLoc ? prev : bandLoc));
      }
      return;
    }

    const rawG = userProfile?.promoter_metadata?.genres || userProfile?.genres || userProfile?.genre_tags || userProfile?.fan_genres;
    if (Array.isArray(rawG) && rawG.length > 0) {
      setProfileGenres(prev => {
        if (prev.length === rawG.length && prev.every((g, idx) => g === rawG[idx])) {
          return prev;
        }
        return rawG;
      });
      setProfilePrimaryGenres(prev => {
        const primary = rawG.slice(0, 3);
        if (prev.length === primary.length && prev.every((g, idx) => g === primary[idx])) {
          return prev;
        }
        return primary;
      });
    }
  }, [portalRole, activeBand?.id, activeBandGenresKey, activeBand?.city, activeBand?.state_province, activeBand?.country, userProfileGenresKey]);

  const parseSongParts = (raw: string) => {
    if (!raw || raw === 'None Selected') return { artist: '', title: '' };
    if (raw.includes(' - ')) {
      const parts = raw.split(' - ');
      return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { artist: '', title: raw.trim() };
  };

  const initialSongParts = parseSongParts(userProfile?.top_song_title || userProfile?.favoriteSong || '');
  const [profileTopSongArtist, setProfileTopSongArtist] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('nexus_user_top_song_artist');
      if (saved) return saved;
    }
    return initialSongParts.artist;
  });
  const [profileTopSongTitle, setProfileTopSongTitle] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('nexus_user_top_song_title');
      if (saved) return saved;
    }
    return initialSongParts.title;
  });

  const [profileFavoriteSong, setProfileFavoriteSong] = useState<string>(() => {
    return userProfile?.top_song_title || userProfile?.favoriteSong || (typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_favorite_song') || localStorage.getItem('nexus_favorite_song')) : '') || '';
  });
  const [profileTopSongUrl, setProfileTopSongUrl] = useState<string>(() => {
    return userProfile?.top_song_url || userProfile?.featured_youtube_url || (typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_top_song_url') || localStorage.getItem('nexus_top_song_url')) : '') || '';
  });

  useEffect(() => {
    if (userProfile?.top_song_url && userProfile.top_song_url !== profileTopSongUrl && !localStorage.getItem('nexus_user_top_song_url')) {
      setProfileTopSongUrl(userProfile.top_song_url);
    }
    const titleVal = userProfile?.top_song_title || userProfile?.favoriteSong;
    if (titleVal && titleVal !== profileFavoriteSong && !localStorage.getItem('nexus_user_favorite_song')) {
      setProfileFavoriteSong(titleVal);
      const parts = parseSongParts(titleVal);
      if (parts.artist) setProfileTopSongArtist(parts.artist);
      if (parts.title) setProfileTopSongTitle(parts.title);
    }
  }, [userProfile?.top_song_url, userProfile?.top_song_title, userProfile?.favoriteSong]);
  const [profileMetalArchivesUrl, setProfileMetalArchivesUrl] = useState<string>(() => {
    return userProfile?.metal_archives_url || userProfile?.metal_archives || '';
  });

  const [profileSceneCred, setProfileSceneCred] = useState(0);
  const [digitalTicketsScanned, setDigitalTicketsScanned] = useState(0);
  const [physicalMerchBought, setPhysicalMerchBought] = useState(0);
  const [bandsDiscovered, setBandsDiscovered] = useState(0);

  useEffect(() => {
    setProfileSceneCred(digitalTicketsScanned * 20 + physicalMerchBought * 50 + bandsDiscovered * 30);
  }, [digitalTicketsScanned, physicalMerchBought, bandsDiscovered]);

  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(() => {
    return resolveEffectiveAvatar(portalRole, activeBand, userProfile) || null;
  });

  const [profileCoverUrl, setProfileCoverUrl] = useState<string | null>(() => {
    return resolveEffectiveCover(portalRole, activeBand, userProfile) || null;
  });

  // Image Cropper & Adjuster States
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperImageSrc, setCropperImageSrc] = useState<string | null>(null);
  const [cropperType, setCropperType] = useState<'avatar' | 'cover'>('avatar');

  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  const currentEntityScope = `${portalRole}:${portalRole === 'band' ? (activeBand?.id || '') : (userProfile?.id || '')}`;
  const userAvatarManualRef = useRef<boolean>(false);
  const userCoverManualRef = useRef<boolean>(false);
  const avatarScopeRef = useRef<string>(currentEntityScope);
  const coverScopeRef = useRef<string>(currentEntityScope);

  const customSetProfileAvatarUrl = (val: string | null) => {
    userAvatarManualRef.current = true;
    avatarScopeRef.current = currentEntityScope;
    setProfileAvatarUrl(val);
  };

  const customSetProfileCoverUrl = (val: string | null) => {
    userCoverManualRef.current = true;
    coverScopeRef.current = currentEntityScope;
    setProfileCoverUrl(val);
  };

  useEffect(() => {
    userAvatarManualRef.current = false;
    userCoverManualRef.current = false;
    avatarScopeRef.current = currentEntityScope;
    coverScopeRef.current = currentEntityScope;
  }, [currentEntityScope]);

  useEffect(() => {
    // Only auto-sync avatar from props if user has NOT manually set a new avatar for this entity scope
    const isManualForCurrentScope = userAvatarManualRef.current && avatarScopeRef.current === currentEntityScope;
    if (!isManualForCurrentScope) {
      const avatar = resolveEffectiveAvatar(portalRole, activeBand, userProfile);
      avatarScopeRef.current = currentEntityScope;
      if (avatar) {
        setProfileAvatarUrl(prev => (prev === avatar ? prev : avatar));
      } else if (portalRole === 'label' || portalRole === 'band') {
        setProfileAvatarUrl('');
      }
    }
  }, [
    portalRole, 
    activeBand?.id, 
    activeBand?.logo_url, 
    activeBand?.avatar_url, 
    activeBand?.avatar, 
    activeBand?.image, 
    activeBand?.name,
    userProfile?.id,
    userProfile?.band_id,
    userProfile?.band_logo, 
    userProfile?.avatar_url, 
    userProfile?.avatar,
    userProfile?.profile_avatar,
    userProfile?.label_avatar, 
    userProfile?.creative_avatar, 
    userProfile?.creative_metadata?.avatar_url,
    userProfile?.creative_metadata?.image,
    (userProfile as any)?.promoter_logo, 
    (userProfile as any)?.promoter_metadata?.logo_url,
    userProfile?.email,
    userProfile?.active_workspace
  ]);

  useEffect(() => {
    // Only auto-sync cover from props if user has NOT manually set a new cover for this entity scope
    const isManualForCurrentScope = userCoverManualRef.current && coverScopeRef.current === currentEntityScope;
    if (!isManualForCurrentScope) {
      const cover = resolveEffectiveCover(portalRole, activeBand, userProfile);
      coverScopeRef.current = currentEntityScope;
      if (cover) {
        setProfileCoverUrl(prev => (prev === cover ? prev : cover));
      } else if (portalRole === 'label' || portalRole === 'band') {
        setProfileCoverUrl(null);
      }
    }
  }, [
    portalRole, 
    activeBand?.id, 
    activeBand?.cover_url, 
    activeBand?.banner_url, 
    activeBand?.name,
    userProfile?.id,
    userProfile?.band_id,
    userProfile?.band_cover, 
    userProfile?.banner_url, 
    userProfile?.banner,
    userProfile?.cover_url,
    userProfile?.label_banner, 
    userProfile?.creative_banner, 
    (userProfile as any)?.promoter_cover_image, 
    (userProfile as any)?.promoter_metadata?.banner_url,
    userProfile?.email,
    userProfile?.active_workspace
  ]);

  useEffect(() => {
    const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
    let name = '';
    if (portalRole === 'band') {
      name = resolveBandName(activeBand, userProfile);
    } else if (portalRole === 'creative') {
      name = resolveCreativeName(userProfile);
    } else if (portalRole === 'promoter') {
      name = resolvePromoterName(userProfile);
    } else if (portalRole === 'label') {
      name = userProfile?.label_company_name || 'Pro Label';
    } else if (portalRole === 'fan_only') {
      name = userProfile?.full_name || userProfile?.legal_name || userProfile?.screen_name || userProfile?.name || 'Fan Listener';
    } else if (portalRole === 'industry_pro') {
      name = userProfile?.full_name || userProfile?.legal_name || userProfile?.name || 'Industry Pro';
    } else if (userProfile?.full_name || userProfile?.legal_name) {
      name = userProfile.full_name || userProfile.legal_name || '';
    } else if (userProfile?.name && userProfile.name !== 'New User' && userProfile.name !== '') {
      name = userProfile.name;
    } else {
      name = userProfile?.name || '';
    }

    if (!isOwnerMiguel && (name.toLowerCase().includes('miguel') || name.toLowerCase().includes('goregrinder'))) {
      name = userProfile?.screen_name || userProfile?.username || (userProfile?.email ? userProfile.email.split('@')[0] : 'Scene Member');
    }

    if (name) {
      setProfileFullLegalName(prev => (prev === name ? prev : name));
    }

    let handle = '';
    if (portalRole === 'band') {
      handle = resolveBandHandle(activeBand, userProfile);
    } else if (portalRole === 'creative') {
      handle = resolveCreativeHandle(userProfile);
    } else if (portalRole === 'promoter') {
      handle = resolvePromoterHandle(userProfile);
    } else if (portalRole === 'label') {
      const rawL = userProfile?.label_url_slug || userProfile?.label_company_name || 'label_pro';
      handle = rawL.replace(/^@+/, '').replace(/\s+/g, '_');
    } else if (portalRole === 'fan_only') {
      handle = (userProfile?.screen_name || userProfile?.console_handle || userProfile?.name || (userProfile?.email ? userProfile.email.split('@')[0] : 'fan_core')).replace(/^@+/, '').replace(/\s+/g, '');
    } else if (userProfile?.console_handle && userProfile.console_handle !== '') {
      handle = userProfile.console_handle.replace(/^@+/, '');
    } else if (userProfile?.screen_name && userProfile.screen_name !== '') {
      handle = userProfile.screen_name.replace(/^@+/, '').replace(/\s+/g, '');
    } else if (userProfile?.name && userProfile.name !== 'New User' && userProfile.name !== '') {
      handle = userProfile.name.replace(/^@+/, '').replace(/\s+/g, '_').toLowerCase();
    } else if (userProfile?.email) {
      handle = userProfile.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '');
    } else {
      handle = isOwnerMiguel ? 'bdmCEO' : 'scene_member';
    }

    if (!isOwnerMiguel && (handle.toLowerCase().includes('bdmceo') || handle.toLowerCase().includes('goregrinder'))) {
      handle = userProfile?.screen_name || userProfile?.username || (userProfile?.email ? userProfile.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') : 'scene_member');
    }

    if (handle) {
      setProfileHandle(prev => (prev === handle ? prev : handle));
    }
  }, [
    portalRole,
    userProfile?.name,
    userProfile?.screen_name,
    userProfile?.console_handle,
    userProfile?.bandName,
    userProfile?.band_name,
    activeBand?.id,
    activeBand?.name,
    activeBand?.custom_slug,
    activeBand?.handle,
    userProfile?.creative_metadata?.business_name,
    userProfile?.promoter_metadata?.brand_name,
    userProfile?.label_company_name,
    userProfile?.label_url_slug,
    userProfile?.email
  ]);

  const [profileSceneRoles, setProfileSceneRoles] = useState<string[]>(() => {
    if (portalRole === 'band') return ['Artist'];
    if (portalRole === 'creative') return ['Creative'];
    if (portalRole === 'promoter') return ['Promoter'];
    if (portalRole === 'label') return ['Record Label'];
    return ['Purely a Supporter'];
  });

  useEffect(() => {
    if (portalRole === 'band') setProfileSceneRoles(['Artist']);
    else if (portalRole === 'creative') setProfileSceneRoles(['Creative']);
    else if (portalRole === 'promoter') setProfileSceneRoles(['Promoter']);
    else if (portalRole === 'label') setProfileSceneRoles(['Record Label']);
    else setProfileSceneRoles(['Purely a Supporter']);
  }, [portalRole]);

  const [profileBlurb, setProfileBlurb] = useState(() => {
    if (portalRole === 'band') {
      return resolveBandBio(activeBand, userProfile);
    }
    if (portalRole === 'creative') {
      return (typeof window !== 'undefined' ? localStorage.getItem('nexus_creative_bio') : null) || userProfile?.creative_metadata?.bio || userProfile?.creative_bio || 'Professional creative specialist on the Nexus network.';
    }
    if (portalRole === 'promoter') {
      const isOwner = isMiguelNameOrProfile(userProfile) || userProfile?.email?.toLowerCase() === 'goregrindsickness@gmail.com';
      const stored = typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null;
      const cleanStored = (stored && !stored.toLowerCase().includes('booking management') && !stored.toLowerCase().includes('event organizer on nexus')) ? stored : null;
      return userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio || cleanStored || (isOwner ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.' : 'Independent concert promoter and live events coordinator.');
    }
    if (portalRole === 'label') {
      return (typeof window !== 'undefined' ? localStorage.getItem('nexus_label_bio') : null) || userProfile?.label_bio || 'Official record label on Nexus.';
    }
    const savedPersonalBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
    if (savedPersonalBio) return savedPersonalBio;
    if (userProfile?.bio && userProfile.bio !== userProfile?.promoter_metadata?.bio && userProfile.bio !== userProfile?.promoter_bio) return userProfile.bio;
    if (userProfile?.profileBlurb && userProfile.profileBlurb !== userProfile?.promoter_metadata?.bio && userProfile.profileBlurb !== userProfile?.promoter_bio) return userProfile.profileBlurb;
    return 'Extreme metal musician, archivist, and underground pit warrior.';
  });

  useEffect(() => {
    let freshBio = '';
    if (portalRole === 'band') {
      freshBio = resolveBandBio(activeBand, userProfile);
    } else if (portalRole === 'creative') {
      freshBio = (typeof window !== 'undefined' ? localStorage.getItem('nexus_creative_bio') : null) || userProfile?.creative_metadata?.bio || userProfile?.creative_bio || 'Professional creative specialist on the Nexus network.';
    } else if (portalRole === 'promoter') {
      const isOwner = isMiguelNameOrProfile(userProfile) || userProfile?.email?.toLowerCase() === 'goregrindsickness@gmail.com';
      const stored = typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_bio') : null;
      const cleanStored = (stored && !stored.toLowerCase().includes('booking management') && !stored.toLowerCase().includes('event organizer on nexus')) ? stored : null;
      freshBio = userProfile?.promoter_metadata?.bio || userProfile?.promoter_bio || cleanStored || (isOwner ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.' : 'Independent concert promoter and live events coordinator.');
    } else if (portalRole === 'label') {
      freshBio = (typeof window !== 'undefined' ? localStorage.getItem('nexus_label_bio') : null) || userProfile?.label_bio || 'Official record label on Nexus.';
    } else {
      const savedUserBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
      if (savedUserBio && savedUserBio !== userProfile?.promoter_metadata?.bio && savedUserBio !== userProfile?.promoter_bio) {
        freshBio = savedUserBio;
      } else if (userProfile?.bio && userProfile.bio !== userProfile?.promoter_metadata?.bio && userProfile.bio !== userProfile?.promoter_bio) {
        freshBio = userProfile.bio;
      } else if (userProfile?.profileBlurb && userProfile.profileBlurb !== userProfile?.promoter_metadata?.bio && userProfile.profileBlurb !== userProfile?.promoter_bio) {
        freshBio = userProfile.profileBlurb;
      } else {
        freshBio = 'Extreme metal musician, archivist, and underground pit warrior.';
      }
    }

    if (portalRole === 'band' || freshBio) {
      setProfileBlurb(prev => (prev === freshBio ? prev : freshBio));
    }
  }, [
    portalRole, 
    activeBand?.id, 
    activeBand?.name, 
    activeBand?.bio, 
    activeBand?.description, 
    userProfile?.band_bio, 
    userProfile?.creative_metadata?.bio, 
    userProfile?.creative_bio, 
    userProfile?.promoter_metadata?.bio, 
    userProfile?.promoter_bio, 
    userProfile?.label_bio
  ]);

  const [profileStealthMode, setProfileStealthMode] = useState(false);
  const [filterHideTicketPresales, setFilterHideTicketPresales] = useState(false);
  const [filterShowMerchDropsOnlyFromFollowed, setFilterShowMerchDropsOnlyFromFollowed] = useState(false);
  const [filterShowFollowedOnly, setFilterShowFollowedOnly] = useState(false);
  const [prefPushNotifications, setPrefPushNotifications] = useState(true);
  const [prefLocationServices, setPrefLocationServices] = useState(false);

  const initialBdayStored = loadBirthdayPrefsFromStorage(userProfile);
  const [profileBirthdayMonth, setProfileBirthdayMonth] = useState<number | null>(() => {
    const m = normalizeBirthdayMonth(userProfile?.birthday_month ?? initialBdayStored.birthday_month);
    return m;
  });
  const [profileBirthdayDay, setProfileBirthdayDay] = useState<number | null>(() => {
    const m = normalizeBirthdayMonth(userProfile?.birthday_month ?? initialBdayStored.birthday_month);
    return normalizeBirthdayDay(userProfile?.birthday_day ?? initialBdayStored.birthday_day, m);
  });
  const [profileShowBirthdayShoutout, setProfileShowBirthdayShoutout] = useState<boolean>(() => {
    if (typeof userProfile?.show_birthday_shoutout === 'boolean') {
      return userProfile.show_birthday_shoutout;
    }
    return initialBdayStored.show_birthday_shoutout;
  });

  useEffect(() => {
    const stored = loadBirthdayPrefsFromStorage(userProfile);
    const m = normalizeBirthdayMonth(userProfile?.birthday_month ?? stored.birthday_month);
    const d = normalizeBirthdayDay(userProfile?.birthday_day ?? stored.birthday_day, m);
    const show =
      typeof userProfile?.show_birthday_shoutout === 'boolean'
        ? userProfile.show_birthday_shoutout
        : stored.show_birthday_shoutout;
    setProfileBirthdayMonth((prev) => (prev === m ? prev : m));
    setProfileBirthdayDay((prev) => (prev === d ? prev : d));
    setProfileShowBirthdayShoutout((prev) => (prev === show ? prev : show));
  }, [
    userProfile?.id,
    userProfile?.email,
    userProfile?.console_handle,
    userProfile?.birthday_month,
    userProfile?.birthday_day,
    userProfile?.show_birthday_shoutout,
  ]);

  useEffect(() => {
    const handleBirthdayEvent = (e: any) => {
      const prefs = e?.detail?.prefs || loadBirthdayPrefsFromStorage(userProfile);
      if (prefs) {
        const m = normalizeBirthdayMonth(prefs.birthday_month);
        const d = normalizeBirthdayDay(prefs.birthday_day, m);
        const show = prefs.show_birthday_shoutout !== false;
        setProfileBirthdayMonth((prev) => (prev === m ? prev : m));
        setProfileBirthdayDay((prev) => (prev === d ? prev : d));
        setProfileShowBirthdayShoutout((prev) => (prev === show ? prev : show));
      }
    };
    window.addEventListener('nexus_birthday_updated', handleBirthdayEvent);
    return () => window.removeEventListener('nexus_birthday_updated', handleBirthdayEvent);
  }, [userProfile]);

  const saveProfileData = (finalSave: boolean = false) => {
    const isOwner = isMiguelNameOrProfile(userProfile) || userProfile?.email?.toLowerCase() === 'goregrindsickness@gmail.com';
    const cleanLoc = formatCleanLocation(profileLocation) || (isOwner ? 'Denison, TX' : '');
    const locParts = cleanLoc ? cleanLoc.split(',').map(s => s.trim()) : [];
    const resolvedCity = locParts[0] || (isOwner ? 'Denison' : '');
    const resolvedState = locParts[1] || (isOwner ? 'TX' : '');

    const combinedGenres = Array.from(new Set([
      ...profilePrimaryGenres,
      ...profileMicroGenres,
      ...profileGenres
    ])).filter(Boolean);

    const dataToSave = {
      profileFullLegalName,
      profileHandle,
      profileEmail,
      profilePassword,
      profilePin,
      profileLocation: cleanLoc,
      city: resolvedCity,
      state_province: resolvedState,
      profileGenres: combinedGenres,
      profilePrimaryGenres,
      profileMicroGenres,
      profileFavoriteSong,
      profileTopSongArtist,
      profileTopSongTitle,
      profileTopSongUrl,
      profileAvatarUrl,
      profileCoverUrl,
      profileSceneRoles,
      profileBlurb,
      profileStealthMode,
      filterHideTicketPresales,
      filterShowMerchDropsOnlyFromFollowed,
      filterShowFollowedOnly,
      prefPushNotifications,
      prefLocationServices,
      birthday_month: profileBirthdayMonth,
      birthday_day: profileBirthdayDay,
      show_birthday_shoutout: profileShowBirthdayShoutout,
      timestamp: Date.now()
    };

    saveBirthdayPrefsToStorage(userProfile, {
      birthday_month: profileBirthdayMonth,
      birthday_day: profileBirthdayDay,
      show_birthday_shoutout: profileShowBirthdayShoutout,
    });

    const profileCacheKey = getProfileCacheKey(portalRole, userProfile?.id, activeBand?.id);
    const activeProfileCacheKey = getActiveProfileCacheKey(portalRole, userProfile?.id, activeBand?.id);

    const isScopeMismatchForAvatar =
      portalRole === 'band' && avatarScopeRef.current !== currentEntityScope;
    const isScopeMismatchForCover =
      portalRole === 'band' && coverScopeRef.current !== currentEntityScope;
    const scopedAvatarUrl = isScopeMismatchForAvatar
      ? (resolveEffectiveAvatar(portalRole, activeBand, userProfile) || null)
      : profileAvatarUrl;
    const scopedCoverUrl = isScopeMismatchForCover
      ? (resolveEffectiveCover(portalRole, activeBand, userProfile) || null)
      : profileCoverUrl;

    const isManualAvatarForBand =
      portalRole === 'band' &&
      userAvatarManualRef.current &&
      avatarScopeRef.current === currentEntityScope;
    const isManualCoverForBand =
      portalRole === 'band' &&
      userCoverManualRef.current &&
      coverScopeRef.current === currentEntityScope;

    try {
      localStorage.setItem(profileCacheKey, JSON.stringify({
        ...dataToSave,
        profileAvatarUrl: scopedAvatarUrl,
        profileCoverUrl: scopedCoverUrl,
      }));
      if (portalRole !== 'band' && portalRole !== 'label' && portalRole !== 'creative' && portalRole !== 'promoter') {
        localStorage.setItem('nexus_user_location', cleanLoc);
        localStorage.setItem('nexus_user_city', resolvedCity);
        localStorage.setItem('nexus_user_state', resolvedState);
        localStorage.setItem('nexus_user_location_code', cleanLoc);
        if (profileTopSongUrl) localStorage.setItem('nexus_user_top_song_url', profileTopSongUrl);
        if (profileTopSongArtist) localStorage.setItem('nexus_user_top_song_artist', profileTopSongArtist);
        if (profileTopSongTitle) localStorage.setItem('nexus_user_top_song_title', profileTopSongTitle);
        if (profileFavoriteSong) localStorage.setItem('nexus_user_favorite_song', profileFavoriteSong);
        if (combinedGenres.length > 0) localStorage.setItem('nexus_user_genres', JSON.stringify(combinedGenres));
      }

      if (portalRole === 'band') {
        if (activeBand?.id) {
          if (isManualAvatarForBand && scopedAvatarUrl) {
            localStorage.setItem(`nexus_core_band_logo_${activeBand.id}`, scopedAvatarUrl);
            cacheBandImage(activeBand.id, 'logo', scopedAvatarUrl).catch(() => {});
          }
          if (isManualCoverForBand && scopedCoverUrl) {
            localStorage.setItem(`nexus_core_band_cover_${activeBand.id}`, scopedCoverUrl);
            cacheBandImage(activeBand.id, 'cover', scopedCoverUrl).catch(() => {});
          }
          if (profileBlurb && profileBlurb !== 'Official Nexus Artist Profile.') {
            localStorage.setItem(`nexus_band_bio_${activeBand.id}`, profileBlurb);
          }
          if (profileTopSongUrl) localStorage.setItem(`nexus_band_top_song_url_${activeBand.id}`, profileTopSongUrl);
        }
      } else if (portalRole === 'promoter') {
        if (profileAvatarUrl) localStorage.setItem('nexus_promoter_logo', profileAvatarUrl);
        if (profileCoverUrl) localStorage.setItem('nexus_promoter_cover', profileCoverUrl);
        localStorage.setItem('nexus_promoter_bio', profileBlurb);
        if (profileTopSongUrl) localStorage.setItem('nexus_promoter_top_song_url', profileTopSongUrl);
        if (profileTopSongArtist) localStorage.setItem('nexus_promoter_top_song_artist', profileTopSongArtist);
        if (profileTopSongTitle) localStorage.setItem('nexus_promoter_top_song_title', profileTopSongTitle);
        if (combinedGenres.length > 0) localStorage.setItem('nexus_promoter_genres', JSON.stringify(combinedGenres));
      } else if (portalRole === 'creative') {
        if (profileAvatarUrl) localStorage.setItem('nexus_creative_avatar', profileAvatarUrl);
        if (profileCoverUrl) localStorage.setItem('nexus_creative_cover', profileCoverUrl);
        localStorage.setItem('nexus_creative_bio', profileBlurb);
      } else if (portalRole === 'label') {
        if (profileAvatarUrl) localStorage.setItem('nexus_label_avatar', profileAvatarUrl);
        if (profileCoverUrl) localStorage.setItem('nexus_label_banner', profileCoverUrl);
        localStorage.setItem('nexus_label_bio', profileBlurb);
      } else if (portalRole === 'fan_only' || portalRole === 'industry_pro') {
        if (profileAvatarUrl) localStorage.setItem('nexus_user_avatar', profileAvatarUrl);
        if (profileCoverUrl) localStorage.setItem('nexus_user_banner', profileCoverUrl);
        localStorage.setItem('nexus_user_bio', profileBlurb);
      }
    } catch (err) {
      console.error("Failed to write to localStorage:", err);
    }

    try {
      profileStore.setItem(activeProfileCacheKey, dataToSave).catch(e => console.warn("profileStore write warning:", e));
    } catch (err) {
      console.warn("Failed to write to IndexedDB profileStore:", err);
    }

    if (setUserProfile) {
      setUserProfile((prev: any) => {
        if (!prev) return prev;
        const sharedUpdates = {
          city: resolvedCity,
          state_province: resolvedState,
          city_state: cleanLoc,
          location_code: cleanLoc,
          location: cleanLoc,
          top_song_url: profileTopSongUrl || prev?.top_song_url,
          featured_youtube_url: profileTopSongUrl || prev?.featured_youtube_url,
          top_song_artist: profileTopSongArtist || prev?.top_song_artist,
          top_song_title: profileTopSongTitle || prev?.top_song_title,
          favoriteSong: profileFavoriteSong || prev?.favoriteSong,
          genres: combinedGenres.length > 0 ? combinedGenres : (prev?.genres || []),
          genre_tags: combinedGenres.length > 0 ? combinedGenres : (prev?.genre_tags || []),
          fan_genres: combinedGenres.length > 0 ? combinedGenres : (prev?.fan_genres || []),
          birthday_month: profileBirthdayMonth,
          birthday_day: profileBirthdayDay,
          show_birthday_shoutout: profileShowBirthdayShoutout,
        };

        let nextProfile: any;
        if (portalRole === 'promoter') {
          nextProfile = {
            ...prev,
            ...sharedUpdates,
            promoter_logo: profileAvatarUrl || prev?.promoter_logo,
            promoter_cover_image: profileCoverUrl || prev?.promoter_cover_image,
            promoter_bio: profileBlurb || prev?.promoter_bio,
            promoter_metadata: {
              ...(prev.promoter_metadata || {}),
              bio: profileBlurb || prev?.promoter_metadata?.bio,
              logo_url: profileAvatarUrl || prev?.promoter_metadata?.logo_url,
              banner_url: profileCoverUrl || prev?.promoter_metadata?.banner_url,
              top_song_url: profileTopSongUrl || prev?.promoter_metadata?.top_song_url,
              featured_video_url: profileTopSongUrl || prev?.promoter_metadata?.featured_video_url,
              top_song_artist: profileTopSongArtist || prev?.promoter_metadata?.top_song_artist,
              top_song_title: profileTopSongTitle || prev?.promoter_metadata?.top_song_title,
              genres: combinedGenres.length > 0 ? combinedGenres : (prev?.promoter_metadata?.genres || prev?.genres || []),
              birthday_month: profileBirthdayMonth,
              birthday_day: profileBirthdayDay,
              show_birthday_shoutout: profileShowBirthdayShoutout,
            }
          };
        } else if (portalRole === 'band') {
          const isSamePrimaryBand =
            activeBand?.id &&
            prev?.band_id &&
            String(prev.band_id).trim().toLowerCase() === String(activeBand.id).trim().toLowerCase();
          nextProfile = {
            ...prev,
            band_id: activeBand?.id || prev?.band_id,
            band_logo: (isManualAvatarForBand && scopedAvatarUrl) ? scopedAvatarUrl : ((isSamePrimaryBand ? (prev?.band_logo || activeBand?.logo_url) : '') || ''),
            band_cover: (isManualCoverForBand && scopedCoverUrl) ? scopedCoverUrl : ((isSamePrimaryBand ? (prev?.band_cover || activeBand?.cover_url) : '') || ''),
            band_bio: profileBlurb || (isSamePrimaryBand ? prev?.band_bio : '') || '',
            birthday_month: profileBirthdayMonth,
            birthday_day: profileBirthdayDay,
            show_birthday_shoutout: profileShowBirthdayShoutout,
          };
        } else if (portalRole === 'creative') {
          nextProfile = {
            ...prev,
            ...sharedUpdates,
            creative_avatar: profileAvatarUrl || prev?.creative_avatar,
            creative_banner: profileCoverUrl || prev?.creative_banner,
            creative_bio: profileBlurb || prev?.creative_bio,
            creative_metadata: {
              ...(prev.creative_metadata || {}),
              bio: profileBlurb || prev?.creative_metadata?.bio,
              avatar_url: profileAvatarUrl || prev?.creative_metadata?.avatar_url,
              banner_url: profileCoverUrl || prev?.creative_metadata?.banner_url,
              genres: combinedGenres.length > 0 ? combinedGenres : (prev?.creative_metadata?.genres || []),
              birthday_month: profileBirthdayMonth,
              birthday_day: profileBirthdayDay,
              show_birthday_shoutout: profileShowBirthdayShoutout,
            }
          };
        } else if (portalRole === 'label') {
          nextProfile = {
            ...prev,
            ...sharedUpdates,
            label_avatar: profileAvatarUrl || prev?.label_avatar,
            label_banner: profileCoverUrl || prev?.label_banner,
            label_bio: profileBlurb || prev?.label_bio,
            label_metadata: {
              ...(prev.label_metadata || {}),
              logo_url: profileAvatarUrl || prev?.label_metadata?.logo_url || prev?.label_avatar,
              banner_url: profileCoverUrl || prev?.label_metadata?.banner_url || prev?.label_banner,
              bio: profileBlurb || prev?.label_metadata?.bio || prev?.label_bio,
            },
          };
        } else {
          nextProfile = {
            ...prev,
            ...sharedUpdates,
            avatar: profileAvatarUrl || prev?.avatar,
            avatar_url: profileAvatarUrl || prev?.avatar_url,
            logo_url: profileAvatarUrl || prev?.logo_url,
            banner: profileCoverUrl || prev?.banner,
            banner_url: profileCoverUrl || prev?.banner_url,
            cover_url: profileCoverUrl || prev?.cover_url,
            bio: profileBlurb || prev?.bio,
            profileBlurb: profileBlurb || prev?.profileBlurb
          };
        }

        try {
          localStorage.setItem('nexus_core_user_profile', JSON.stringify(nextProfile));
          profileStore.setItem('nexus_core_user_profile', nextProfile).catch(() => {});
        } catch (_) {}

        return nextProfile;
      });
    }

    const resolvedEventEntityId =
      portalRole === 'label'
        ? (userProfile?.label_id || userProfile?.registered_label_id || undefined)
        : portalRole === 'band'
        ? (activeBand?.id || userProfile?.band_id || undefined)
        : portalRole === 'creative'
        ? (userProfile?.creative_id || userProfile?.registered_creative_id || undefined)
        : portalRole === 'promoter'
        ? (userProfile?.promoter_id || userProfile?.registered_promoter_id || undefined)
        : undefined;

    if (scopedAvatarUrl && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_avatar_updated', {
        detail: {
          id: userProfile?.id,
          entityId: resolvedEventEntityId,
          avatarUrl: scopedAvatarUrl,
          avatar_url: scopedAvatarUrl,
          logo_url: scopedAvatarUrl,
          logoUrl: scopedAvatarUrl,
          authorName: profileFullLegalName || userProfile?.name || 'User',
          authorRole: portalRole || 'industry_pro'
        }
      }));
    }

    if (scopedCoverUrl && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_cover_updated', {
        detail: {
          id: userProfile?.id,
          entityId: resolvedEventEntityId,
          coverUrl: scopedCoverUrl,
          cover_url: scopedCoverUrl,
          banner_url: scopedCoverUrl,
          bannerUrl: scopedCoverUrl,
          authorName: profileFullLegalName || userProfile?.name || 'User',
          authorRole: portalRole || 'industry_pro'
        }
      }));
    }

    if (userProfile?.id && userProfile?.id !== 'guest') {
      const supabase = getSupabase();
      if (supabase) {
        const fullTopSong = profileTopSongTitle
          ? (profileTopSongArtist ? `${profileTopSongArtist} - ${profileTopSongTitle}` : profileTopSongTitle)
          : profileFavoriteSong;

        const finalTopSongUrl = profileTopSongUrl.trim() || userProfile?.top_song_url || '';

        // 1. Separate Workspace Save: Save ONLY explicitly owned partial fields when in a professional portal
        if (portalRole === 'band') {
          const bandId = activeBand?.id ? String(activeBand.id).trim() : '';
          const invalidBandIds = new Set(['', 'undefined', 'null', 'band', 'artist', 'default', 'band:active', 'my_band_id', 'band-1']);
          const bandOwnerId = String(activeBand?.creator_id || activeBand?.owner_id || activeBand?.user_id || '').trim().toLowerCase();
          const currentUserId = String(userProfile?.id || '').trim().toLowerCase();
          const isExplicitlyOtherOwner =
            Boolean(bandOwnerId) &&
            Boolean(currentUserId) &&
            bandOwnerId !== currentUserId &&
            !isMiguelNameOrProfile(userProfile) &&
            userProfile?.email?.toLowerCase() !== 'goregrindsickness@gmail.com';
          if (bandId && !invalidBandIds.has(bandId.toLowerCase()) && bandId !== userProfile.id && !isExplicitlyOtherOwner) {
            const bandPatch: Record<string, any> = {};
            const trimmedBio = String(profileBlurb || '').trim();
            if (trimmedBio && trimmedBio !== 'Official Nexus Artist Profile.' && trimmedBio !== String(activeBand?.bio || '').trim()) {
              bandPatch.bio = trimmedBio;
            }
            if (isManualAvatarForBand && scopedAvatarUrl && !String(scopedAvatarUrl).startsWith('data:')) {
              bandPatch.logo_url = scopedAvatarUrl;
            }
            if (isManualCoverForBand && scopedCoverUrl && !String(scopedCoverUrl).startsWith('data:')) {
              bandPatch.cover_url = scopedCoverUrl;
            }
            if (finalTopSongUrl && finalTopSongUrl !== String(activeBand?.featured_youtube_url || '').trim()) {
              bandPatch.featured_youtube_url = finalTopSongUrl;
            }
            if (Object.keys(bandPatch).length > 0) {
              const bandSlug = activeBand?.custom_slug || activeBand?.slug || undefined;
              patchBandFields(bandId, bandPatch, { customSlug: bandSlug }).then(({ success, data, error, code }) => {
                if (!success || error) {
                  if (code === 'NOT_FOUND') {
                    console.warn('[Supabase Band Profile Sync Notice]: Band row not found in database; changes kept locally.');
                  } else {
                    console.error('[Supabase Band Profile Sync Error]:', error);
                  }
                } else {
                  console.log('[Supabase Band Profile Sync Success] Partial band profile patched.');
                  window.dispatchEvent(new CustomEvent('nexus_band_updated', { detail: { id: data?.id || bandId, ...bandPatch } }));
                }
              });
            }
          }
        } else if (portalRole === 'creative') {
          const creativeId = userProfile?.creative_id || userProfile?.registered_creative_id;
          if (creativeId) {
            const creativePayload = sanitizeCreativePayload({
              id: creativeId,
              business_name: profileFullLegalName,
              avatar_url: profileAvatarUrl,
              banner_url: profileCoverUrl,
              bio: profileBlurb,
              genres: combinedGenres,
              city: profileLocation,
            });
            executeWithSchemaResilience(
              async (payload) => await supabase.from('creatives').upsert(payload, { onConflict: 'id' }),
              creativePayload
            ).then(({ error }) => {
              if (error) console.error('[Supabase Creative Profile Sync Error]:', error);
              else console.log('[Supabase Creative Profile Sync Success] Creative profile saved.');
            });
          }
        } else if (portalRole === 'promoter') {
          const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
          const promoterId = userProfile?.promoter_id || userProfile?.registered_promoter_id || userProfile?.id;
          if (promoterId && userProfile?.id) {
            const promoterPayload = {
              id: promoterId,
              user_id: userProfile.id,
              name: profileFullLegalName || userProfile?.full_name || userProfile?.name || (isOwnerMiguel ? 'Miguel Goregrinder Medina' : 'Promoter User'),
              entity_name: profileFullLegalName || userProfile?.corporate_name || userProfile?.promoter_name || userProfile?.name || (isOwnerMiguel ? 'Nexus Live Productions' : 'Promoter Operations'),
              corporate_name: profileFullLegalName || userProfile?.corporate_name || userProfile?.promoter_name || userProfile?.name || (isOwnerMiguel ? 'Nexus Live Productions' : 'Promoter Operations'),
              brand_name: profileFullLegalName || userProfile?.corporate_name || userProfile?.promoter_name || userProfile?.name || (isOwnerMiguel ? 'Nexus Live Productions' : 'Promoter Operations'),
              email: userProfile?.email || (isOwnerMiguel ? 'goregrindsickness@gmail.com' : ''),
              phone: userProfile?.phone || (isOwnerMiguel ? '(580)952-2047' : ''),
              location: profileLocation || userProfile?.city || (isOwnerMiguel ? 'Denison, TX' : 'USA / Global'),
              active_venues: isOwnerMiguel ? [
                'Reggies Rock Club',
                'Subterranean',
                'Cobra Lounge',
                'WC Social Club',
                'Live Wire Lounge',
                'Empty Bottle',
                'Beat Kitchen'
              ] : ['Local DIY & Club Venues'],
              social_links: isOwnerMiguel ? {
                instagram: 'https://instagram.com/nexusliveproductions',
                facebook: 'https://facebook.com/nexuslive'
              } : {},
              notes: isOwnerMiguel ? 'Primary underground death metal, slam, and grindcore tour operations (Chicago/Texas Domination Fest iterations).' : 'Concert & show booking gateway.',
              promoter_logo: profileAvatarUrl,
              promoter_cover_image: profileCoverUrl,
              bio: profileBlurb || (isOwnerMiguel ? 'While Nexus Live Productions itself is new the history behind it is anything but...' : 'Independent concert promoter and live events coordinator.'),
              genres: combinedGenres,
              city: profileLocation,
              top_song_url: finalTopSongUrl,
              featured_youtube_url: finalTopSongUrl,
              top_song_title: fullTopSong,
              top_song_artist: profileTopSongArtist,
            };
            ensureValidSupabaseAuthSession(supabase).catch(() => {});
            executeWithSchemaResilience(
              async (payload) => {
                const targetUid = payload.user_id || userProfile.id;
                const targetPid = payload.id;
                const targetEmail = payload.email;

                // Try targeted UPDATE first (passes RLS when authenticated user owns the row)
                let updateQuery = supabase.from('promoters').update(payload);
                if (targetPid && targetUid) {
                  updateQuery = updateQuery.or(`id.eq.${targetPid},user_id.eq.${targetUid}`);
                } else if (targetPid) {
                  updateQuery = updateQuery.eq('id', targetPid);
                } else if (targetUid) {
                  updateQuery = updateQuery.eq('user_id', targetUid);
                } else if (targetEmail) {
                  updateQuery = updateQuery.ilike('email', targetEmail);
                }

                const { error: updateErr, data: updateRes } = await updateQuery;
                if (!updateErr) {
                  return { error: null, data: updateRes };
                }

                // If update returned an error (e.g. row not existing yet), attempt upsert
                return await supabase.from('promoters').upsert([payload], { onConflict: 'id' });
              },
              promoterPayload
            ).then(({ error }) => {
              if (error) {
                if (error.code === '42501' || String(error.message || '').includes('row-level security')) {
                  console.warn('[Supabase Promoter Profile Sync Notice] Promoter profile synced to profiles ledger; promoters table RLS handled gracefully.');
                } else {
                  console.error('[Supabase Promoter Profile Sync Error]:', error);
                }
              } else {
                console.log('[Supabase Promoter Profile Sync Success] Promoter profile saved to public.promoters.');
              }
            });
          }
        } else if (portalRole === 'label') {
          const labelId = userProfile?.label_id || userProfile?.registered_label_id;
          if (labelId && labelId !== userProfile.id) {
            const labelName = String(userProfile?.label_company_name || profileFullLegalName || '').trim();
            const labelPayload: Record<string, any> = {
              owner_id: userProfile.id,
              creator_id: userProfile.id,
              user_id: userProfile.id,
              updated_at: new Date().toISOString(),
            };
            if (labelName) {
              labelPayload.label_name = labelName;
              labelPayload.name = labelName;
              labelPayload.company_name = labelName;
            }
            if (profileAvatarUrl) {
              labelPayload.logo_url = profileAvatarUrl;
              labelPayload.avatar_url = profileAvatarUrl;
            }
            if (profileCoverUrl) {
              labelPayload.cover_url = profileCoverUrl;
              labelPayload.banner_url = profileCoverUrl;
            }
            if (typeof profileBlurb === 'string' && profileBlurb.trim()) {
              labelPayload.bio = profileBlurb;
            }
            if (Array.isArray(combinedGenres) && combinedGenres.length > 0) {
              labelPayload.genres = combinedGenres;
            }
            if (typeof profileLocation === 'string' && profileLocation.trim()) {
              labelPayload.headquarters = profileLocation;
              labelPayload.location = profileLocation;
            }

            patchLabelFields(labelId, labelPayload)
              .then(async (res) => {
                if (!res.success && String(res.error || '').includes('0 rows')) {
                  const insertRes = await executeWithSchemaResilience(
                    async (payload) =>
                      await supabase.from('labels').upsert(payload, { onConflict: 'id' }),
                    { id: labelId, ...labelPayload }
                  );
                  if (insertRes?.error) {
                    console.error('[Supabase Label Profile Sync Error]:', insertRes.error);
                  } else {
                    console.log('[Supabase Label Profile Sync Success] Label profile created.');
                  }
                  return;
                }
                if (!res.success) {
                  console.error('[Supabase Label Profile Sync Error]:', res.error);
                } else {
                  console.log('[Supabase Label Profile Sync Success] Label profile patched.');
                }
              })
              .catch((err) => {
                console.error('[Supabase Label Profile Sync Error]:', err);
              });
          }
        }

        // 2. Profiles Table Save: ALWAYS preserve user's global/personal identity if in a professional portal!
        const isProfessionalPortal = ['band', 'creative', 'promoter', 'label'].includes(portalRole);
        
        let personalName = profileFullLegalName || userProfile?.full_name || userProfile?.name || '';
        let personalHandle = profileHandle || userProfile?.console_handle || userProfile?.handle || '';
        let personalAvatar = profileAvatarUrl || userProfile?.avatar_url || userProfile?.avatar || (typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null);
        let personalBanner = profileCoverUrl || userProfile?.banner_url || userProfile?.banner || (typeof window !== 'undefined' ? localStorage.getItem('nexus_user_banner') : null);
        let personalBio = profileBlurb || userProfile?.bio || '';
        let personalGenres = combinedGenres.length > 0 ? combinedGenres : (userProfile?.genre_tags || userProfile?.genres || []);
        let personalTopSong = fullTopSong || profileFavoriteSong || userProfile?.top_song_title || '';
        let personalTopSongUrl = finalTopSongUrl || profileTopSongUrl || userProfile?.top_song_url || '';

        if (isProfessionalPortal) {
          // Use original userProfile / localStorage values to keep personal rows strictly untouched by professional details!
          personalName = userProfile?.full_name || userProfile?.name || '';
          personalHandle = userProfile?.console_handle || userProfile?.handle || '';
          const rawPersonalAv = [
            userProfile?.profile_avatar,
            userProfile?.user_avatar,
            userProfile?.avatar_url,
            userProfile?.avatar,
            typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null,
          ].find((c) => typeof c === 'string' && c.trim() && !isLabelAvatarUrl(c, userProfile));
          personalAvatar = rawPersonalAv || undefined;
          const rawPersonalBan = [
            userProfile?.profile_cover,
            userProfile?.user_banner,
            userProfile?.banner_url,
            userProfile?.banner,
            typeof window !== 'undefined' ? localStorage.getItem('nexus_user_banner') : null,
          ].find((c) => typeof c === 'string' && c.trim() && !isLabelCoverUrl(c, userProfile));
          personalBanner = rawPersonalBan || undefined;
          const savedUserBio = typeof window !== 'undefined' ? localStorage.getItem('nexus_user_bio') : null;
          personalBio = (savedUserBio && savedUserBio !== userProfile?.promoter_metadata?.bio && savedUserBio !== userProfile?.promoter_bio)
            ? savedUserBio
            : ((userProfile?.bio && userProfile.bio !== userProfile?.promoter_metadata?.bio && userProfile.bio !== userProfile?.promoter_bio)
              ? userProfile.bio
              : 'Extreme metal musician, archivist, and underground pit warrior.');
          personalGenres = combinedGenres.length > 0 ? combinedGenres : (userProfile?.genre_tags || userProfile?.genres || []);
          personalTopSong = fullTopSong || profileFavoriteSong || userProfile?.top_song_title || '';
          personalTopSongUrl = finalTopSongUrl || profileTopSongUrl || userProfile?.top_song_url || '';
        }

        const isCreative = portalRole === 'creative' || userProfile?.account_type === 'creative';

        const globalProfilePayload = extractGlobalProfilePayload({
          id: userProfile.id,
          email: userProfile.email || profileEmail,
          full_name: personalName,
          name: personalName,
          console_handle: personalHandle,
          bio: personalBio,
          genre_tags: personalGenres,
          genres: personalGenres,
          top_song_title: personalTopSong,
          favoriteSong: personalTopSong,
          top_song_url: personalTopSongUrl,
          avatar_url: personalAvatar,
          banner_url: personalBanner,
          city: resolvedCity,
          state_province: resolvedState,
          country: userProfile?.country || 'USA',
          zip_code: profileZip || userProfile?.zip_code,
          pin: profilePin,
          update_ticker: userProfile?.update_ticker || userProfile?.rosterTicker || 'No updates posted yet',
          creative_id: isCreative ? (userProfile?.creative_id || userProfile?.registered_creative_id) : undefined,
          birthday_month: profileBirthdayMonth,
          birthday_day: profileBirthdayDay,
          show_birthday_shoutout: profileShowBirthdayShoutout,
        }, userProfile.id);

        executeSanitizedProfileUpsert(
          supabase,
          globalProfilePayload
        ).then(({ error }) => {
          if (error) {
            console.error('[Supabase Profile Sync Error]:', error);
          } else {
            console.log('[Supabase Profile Sync Success] Global user profile saved.');
          }
        });
      }
    }
  };

  return {
    isLoadedRef,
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
    setProfileAvatarUrl: customSetProfileAvatarUrl,
    profileCoverUrl,
    setProfileCoverUrl: customSetProfileCoverUrl,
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
    saveProfileData
  };
}
