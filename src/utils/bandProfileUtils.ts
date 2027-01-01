import { isMiguelNameOrProfile } from '../components/social/utils/profileUtils';
import {
  VIRULENT_EXCISION_SVG_LOGO,
  VIRULENT_EXCISION_SVG_COVER,
  PROMOTER_SVG_AVATAR,
  PROMOTER_SVG_COVER,
  VORTEX_GRAPHICS_SVG_AVATAR,
  VORTEX_GRAPHICS_SVG_COVER,
  getResilientFallback,
  handleImageFallbackError
} from './imageFallbacks';
import type { CommunityBandRecord, DiscographyRelease, LineupMember } from '../lib/communityBands';
import { getOfflineQueue, getQuarantinedOfflineQueue } from '../services/offlineSyncService';
import { resolvePublicBandData } from '../services/bandEnrichmentService';

/**
 * Central utility for resolving band and role assets (logo, cover, handle, name, bio, location).
 * Ensures that band and creative workspaces NEVER inadvertently display personal user avatars/banners.
 */

export const VIRULENT_EXCISION_DEFAULT_LOGO = VIRULENT_EXCISION_SVG_LOGO;
export const VIRULENT_EXCISION_DEFAULT_COVER = VIRULENT_EXCISION_SVG_COVER;
export { getResilientFallback, handleImageFallbackError };

export const VIRULENT_EXCISION_BAND_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';

export const doesActiveBandMatchUserPrimaryBand = (activeBand: any, userProfile: any): boolean => {
  if (!activeBand || typeof activeBand !== 'object') return true;
  const activeId = String(activeBand?.id || activeBand?.band_id || '').trim().toLowerCase();
  const activeName = String(activeBand?.name || activeBand?.band_name || '').trim().toLowerCase();
  const userBandId = String(userProfile?.band_id || '').trim().toLowerCase();
  const userBandName = String(userProfile?.band_name || userProfile?.bandName || '').trim().toLowerCase();

  const hasConcreteActiveId = Boolean(
    activeId &&
    activeId !== 'band:active' &&
    activeId !== 'my_band_id' &&
    activeId !== 'default'
  );
  const hasConcreteActiveName = Boolean(
    activeName &&
    activeName !== 'band' &&
    activeName !== 'band / artist' &&
    activeName !== 'artist'
  );

  if (hasConcreteActiveId && userBandId && activeId !== userBandId) {
    return false;
  }
  if (hasConcreteActiveName && userBandName && activeName !== userBandName) {
    return false;
  }
  if (hasConcreteActiveId && !userBandId) {
    return false;
  }
  if (hasConcreteActiveName && !userBandName) {
    return false;
  }
  // For the founder profile, never allow a non-Virulent Excision band to inherit unscoped legacy userProfile.band_* fields
  if (isMiguelNameOrProfile(userProfile)) {
    if (hasConcreteActiveId && activeId !== VIRULENT_EXCISION_BAND_ID && (!userBandId || userBandId === VIRULENT_EXCISION_BAND_ID)) {
      return false;
    }
    if (hasConcreteActiveName && !activeName.includes('virulent') && (!userBandName || userBandName.includes('virulent'))) {
      return false;
    }
  }
  return true;
};

const isConcreteBandStorageId = (bandId?: string | null): bandId is string => {
  const clean = String(bandId || '').trim().toLowerCase();
  return Boolean(
    clean &&
    clean !== 'band:active' &&
    clean !== 'my_band_id' &&
    clean !== 'default' &&
    clean !== 'undefined' &&
    clean !== 'null' &&
    clean !== 'band' &&
    clean !== 'artist'
  );
};

export const isVirulentExcisionProfile = (activeBand: any, userProfile: any): boolean => {
  const activeId = String(activeBand?.id || activeBand?.band_id || '').trim().toLowerCase();
  const activeName = String(activeBand?.name || activeBand?.band_name || '').trim().toLowerCase();
  const activeSlug = String(activeBand?.custom_slug || activeBand?.slug || activeBand?.handle || '').trim().toLowerCase();

  if (activeId === VIRULENT_EXCISION_BAND_ID) return true;
  if (activeName.includes('virulent') || activeSlug.includes('virulent')) return true;

  // If a concrete non-Virulent Excision band is explicitly active, never hijack it as Virulent Excision
  const hasExplicitOtherName = Boolean(
    activeName &&
    activeName !== 'band / artist' &&
    activeName !== 'band' &&
    activeName !== 'artist'
  );
  const hasExplicitOtherSlug = Boolean(
    activeSlug &&
    activeSlug !== 'band' &&
    activeSlug !== '@band' &&
    activeSlug !== 'band_artist'
  );
  const hasExplicitOtherId = Boolean(
    activeId &&
    activeId !== 'band:active' &&
    activeId !== 'my_band_id' &&
    activeId !== 'default'
  );
  if (hasExplicitOtherName || hasExplicitOtherSlug || hasExplicitOtherId) {
    return false;
  }

  const userBandName = String(userProfile?.band_name || userProfile?.bandName || '').toLowerCase().trim();
  if (userBandName.includes('virulent')) return true;
  if ((!userBandName || userBandName === 'band / artist' || userBandName === 'band') && isMiguelNameOrProfile(userProfile)) {
    return true;
  }
  return false;
};

export const resolveBandLogo = (activeBand: any, userProfile: any, profileAvatarUrl?: string | null): string => {
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const matchesPrimaryBand = doesActiveBandMatchUserPrimaryBand(activeBand, userProfile);
  const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  const activeBandIdStr = isConcreteBandStorageId(activeBand?.id) ? String(activeBand.id).trim() : '';
  const hasConcreteActiveBand = Boolean(activeBandIdStr || (activeBand && (activeBand.name || activeBand.band_name)));

  const personalAvatars = new Set(
    [
      userProfile?.personal_avatar_url,
      userProfile?.profile_avatar,
      userProfile?.user_avatar,
      userProfile?.account_type !== 'band' ? userProfile?.avatar_url : null,
      userProfile?.account_type !== 'band' ? userProfile?.avatar : null,
      canReadLocal ? localStorage.getItem('nexus_user_avatar') : null,
      canReadLocal ? localStorage.getItem('nexus_avatar') : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  const isDedicatedBandLogo = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || isPlaceholderAvatarUrl(trimmed)) return false;
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('profile-avatar') ||
      lower.includes('profile_avatar') ||
      lower.includes('user-avatar') ||
      lower.includes('user_avatar') ||
      lower.includes('personal-avatar') ||
      lower.includes('personal_avatar')
    ) {
      return false;
    }
    if (isPromoterAvatarUrl(trimmed) || isCreativeAvatarUrl(trimmed) || isLabelAvatarUrl(trimmed, userProfile)) {
      return false;
    }
    const isExplicitBandAsset =
      lower.includes('band-logo') ||
      lower.includes('band_logo') ||
      lower.includes('band-avatar') ||
      lower.includes('band_avatar');
    if (!isExplicitBandAsset && personalAvatars.has(trimmed)) {
      return false;
    }
    return true;
  };

  if (isDedicatedBandLogo(activeBand?.logo_url)) return activeBand.logo_url.trim();
  if (isDedicatedBandLogo(activeBand?.avatar_url)) return activeBand.avatar_url.trim();
  if (isDedicatedBandLogo(activeBand?.avatar)) return activeBand.avatar.trim();
  if (isDedicatedBandLogo(activeBand?.image)) return activeBand.image.trim();

  const hasExplicitEmptyRemoteLogo = Boolean(
    isOnlineNow &&
    activeBand &&
    (Object.prototype.hasOwnProperty.call(activeBand, 'logo_url') ||
      Object.prototype.hasOwnProperty.call(activeBand, 'avatar_url')) &&
    !activeBand.logo_url &&
    !activeBand.avatar_url &&
    !activeBand.avatar &&
    !activeBand.image
  );

  if (activeBandIdStr && typeof window !== 'undefined' && !hasExplicitEmptyRemoteLogo) {
    if (!isOnlineNow || activeBand?.logo_url === undefined || activeBand?.logo_url === null) {
      const saved =
        localStorage.getItem(`nexus_core_band_logo_${activeBandIdStr}`) ||
        localStorage.getItem(`nexus_core_band_avatar_${activeBandIdStr}`);
      if (isDedicatedBandLogo(saved)) return saved.trim();
    }
  }

  if (hasExplicitEmptyRemoteLogo) {
    if (isVirulentExcisionProfile(activeBand, userProfile)) {
      return VIRULENT_EXCISION_DEFAULT_LOGO;
    }
    return '';
  }

  if (matchesPrimaryBand && isDedicatedBandLogo(profileAvatarUrl) && (!activeBandIdStr || activeBandIdStr.toLowerCase() === String(userProfile?.band_id || '').trim().toLowerCase())) {
    return profileAvatarUrl.trim();
  }
  if (matchesPrimaryBand && (!hasConcreteActiveBand || (activeBandIdStr && activeBandIdStr.toLowerCase() === String(userProfile?.band_id || '').trim().toLowerCase()))) {
    const userLogo = userProfile?.band_logo || userProfile?.bandLogo || (userProfile?.account_type === 'band' ? userProfile?.avatar_url : null);
    if (isDedicatedBandLogo(userLogo)) {
      return userLogo.trim();
    }
    if (isDedicatedBandLogo(userProfile?.band_metadata?.logo_url)) {
      return userProfile.band_metadata.logo_url.trim();
    }
  }

  if ((activeBand?.logo_url === null || activeBand?.logo_url === undefined) && isVirulentExcisionProfile(activeBand, userProfile)) {
    return VIRULENT_EXCISION_DEFAULT_LOGO;
  }
  return '';
};

export const resolveBandCover = (activeBand: any, userProfile: any, profileCoverUrl?: string | null): string => {
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const matchesPrimaryBand = doesActiveBandMatchUserPrimaryBand(activeBand, userProfile);
  const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
  const activeBandIdStr = isConcreteBandStorageId(activeBand?.id) ? String(activeBand.id).trim() : '';
  const hasConcreteActiveBand = Boolean(activeBandIdStr || (activeBand && (activeBand.name || activeBand.band_name)));

  const personalCovers = new Set(
    [
      userProfile?.profile_cover,
      userProfile?.user_banner,
      userProfile?.account_type !== 'band' ? userProfile?.banner_url : null,
      userProfile?.account_type !== 'band' ? userProfile?.banner : null,
      DEFAULT_PERSONAL_COVER,
      canReadLocal ? localStorage.getItem('nexus_user_banner') : null,
      canReadLocal ? localStorage.getItem('nexus_banner') : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  const isDedicatedBandCover = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed.includes('undefined') || trimmed.includes('null')) return false;
    const lower = trimmed.toLowerCase();
    if (isPromoterCoverUrl(trimmed) || isCreativeCoverUrl(trimmed) || isLabelCoverUrl(trimmed, userProfile)) {
      return false;
    }
    const isExplicitBandAsset =
      lower.includes('band-cover') ||
      lower.includes('band_cover') ||
      lower.includes('band-banner') ||
      lower.includes('band_banner');
    if (!isExplicitBandAsset && personalCovers.has(trimmed)) {
      return false;
    }
    return true;
  };

  if (isDedicatedBandCover(activeBand?.cover_url)) return activeBand.cover_url.trim();
  if (isDedicatedBandCover(activeBand?.banner_url)) return activeBand.banner_url.trim();
  if (isDedicatedBandCover(activeBand?.banner)) return activeBand.banner.trim();

  const hasExplicitEmptyRemoteCover = Boolean(
    isOnlineNow &&
    activeBand &&
    (Object.prototype.hasOwnProperty.call(activeBand, 'cover_url') ||
      Object.prototype.hasOwnProperty.call(activeBand, 'banner_url')) &&
    !activeBand.cover_url &&
    !activeBand.banner_url &&
    !activeBand.banner
  );

  if (activeBandIdStr && typeof window !== 'undefined' && !hasExplicitEmptyRemoteCover) {
    if (!isOnlineNow || activeBand?.cover_url === undefined || activeBand?.cover_url === null) {
      const saved = localStorage.getItem(`nexus_core_band_cover_${activeBandIdStr}`);
      if (isDedicatedBandCover(saved)) return saved.trim();
    }
  }

  if (hasExplicitEmptyRemoteCover) {
    if (isVirulentExcisionProfile(activeBand, userProfile)) {
      return VIRULENT_EXCISION_DEFAULT_COVER;
    }
    return '';
  }

  if (matchesPrimaryBand && isDedicatedBandCover(profileCoverUrl) && (!activeBandIdStr || activeBandIdStr.toLowerCase() === String(userProfile?.band_id || '').trim().toLowerCase())) {
    return profileCoverUrl.trim();
  }
  if (matchesPrimaryBand && (!hasConcreteActiveBand || (activeBandIdStr && activeBandIdStr.toLowerCase() === String(userProfile?.band_id || '').trim().toLowerCase()))) {
    const userCover = userProfile?.band_cover || userProfile?.bandCover || (userProfile?.account_type === 'band' ? (userProfile?.banner_url || userProfile?.banner) : null);
    if (isDedicatedBandCover(userCover)) {
      return userCover.trim();
    }
  }

  if ((activeBand?.cover_url === null || activeBand?.cover_url === undefined) && isVirulentExcisionProfile(activeBand, userProfile)) {
    return VIRULENT_EXCISION_DEFAULT_COVER;
  }
  return '';
};

export const resolveBandHandle = (activeBand: any, userProfile: any): string => {
  const matchesPrimaryBand = doesActiveBandMatchUserPrimaryBand(activeBand, userProfile);
  const raw =
    activeBand?.custom_slug ||
    activeBand?.handle ||
    activeBand?.slug ||
    activeBand?.name ||
    activeBand?.band_name ||
    (matchesPrimaryBand ? (userProfile?.band_slug || userProfile?.band_name || userProfile?.bandName) : null);
  if (raw && typeof raw === 'string' && raw.trim() !== '') {
    return raw.replace(/^@+/, '').replace(/\s+/g, '_');
  }
  if (isVirulentExcisionProfile(activeBand, userProfile)) {
    return 'Virulent_Excision';
  }
  return 'Band_Artist';
};

export const resolveBandName = (activeBand: any, userProfile: any): string => {
  const matchesPrimaryBand = doesActiveBandMatchUserPrimaryBand(activeBand, userProfile);
  if (activeBand?.name && typeof activeBand.name === 'string' && activeBand.name.trim()) {
    return activeBand.name.trim();
  }
  if (activeBand?.band_name && typeof activeBand.band_name === 'string' && activeBand.band_name.trim()) {
    return activeBand.band_name.trim();
  }
  if (matchesPrimaryBand) {
    if (userProfile?.band_name && typeof userProfile.band_name === 'string' && userProfile.band_name.trim()) {
      return userProfile.band_name.trim();
    }
    if (userProfile?.bandName && typeof userProfile.bandName === 'string' && userProfile.bandName.trim()) {
      return userProfile.bandName.trim();
    }
  }
  if (isVirulentExcisionProfile(activeBand, userProfile)) {
    return 'Virulent Excision';
  }
  return 'Band / Artist';
};

const isAllCapsGenre = (val: string): boolean => val === val.toUpperCase() && val !== val.toLowerCase();

export const dedupeGenresCaseInsensitive = (list: string[]): string[] => {
  const indexByLower = new Map<string, number>();
  const out: string[] = [];
  for (const item of list || []) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const existingIdx = indexByLower.get(key);
    if (existingIdx !== undefined) {
      if (isAllCapsGenre(out[existingIdx]) && !isAllCapsGenre(trimmed)) {
        out[existingIdx] = trimmed;
      }
      continue;
    }
    indexByLower.set(key, out.length);
    out.push(trimmed);
  }
  return out;
};

export const resolveBandBio = (activeBand: any, userProfile: any): string => {
  const matchesPrimaryBand = doesActiveBandMatchUserPrimaryBand(activeBand, userProfile);
  if (
    activeBand &&
    typeof activeBand === 'object' &&
    Object.prototype.hasOwnProperty.call(activeBand, 'bio') &&
    activeBand.bio !== undefined &&
    activeBand.bio !== null
  ) {
    return String(activeBand.bio);
  }
  if (activeBand?.description) return activeBand.description;
  if (activeBand?.id && typeof window !== 'undefined') {
    const saved = localStorage.getItem(`nexus_band_bio_${activeBand.id}`);
    if (saved !== null) return saved;
  }
  if (matchesPrimaryBand) {
    if (userProfile?.band_bio) return userProfile.band_bio;
    if (userProfile?.bandBio) return userProfile.bandBio;
  }

  if (isVirulentExcisionProfile(activeBand, userProfile)) {
    return 'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam. Driven by themes of biological reconfiguration and systemic depopulation, the project stands as an uncompromising, heavy-hitting soundtrack to humanity’s extinction..';
  }
  return 'Official Nexus Artist Profile.';
};

export const formatCleanLocation = (rawLoc?: string | null, rawState?: string | null, rawCountry?: string | null): string => {
  if (!rawLoc && !rawState && !rawCountry) return '';
  const combined = `${rawLoc || ''}, ${rawState || ''}, ${rawCountry || ''}`;
  const rawParts = combined
    .split(/[,/|]+/)
    .map(p => p.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const parts: string[] = [];

  const STATE_MAP: Record<string, string> = {
    'texas': 'tx',
    'california': 'ca',
    'illinois': 'il',
    'michigan': 'mi',
    'new york': 'ny',
    'florida': 'fl',
    'ohio': 'oh',
    'pennsylvania': 'pa',
    'tennessee': 'tn',
    'georgia': 'ga',
    'colorado': 'co',
    'washington': 'wa',
    'massachusetts': 'ma',
    'arizona': 'az',
    'indiana': 'in',
    'missouri': 'mo',
    'maryland': 'md',
    'wisconsin': 'wi',
    'minnesota': 'mn',
    'louisiana': 'la',
    'alabama': 'al',
    'kentucky': 'ky',
    'oregon': 'or',
    'oklahoma': 'ok',
    'connecticut': 'ct',
    'utah': 'ut',
    'nevada': 'nv',
    'iowa': 'ia',
    'arkansas': 'ar',
    'mississippi': 'ms',
    'kansas': 'ks',
    'new mexico': 'nm',
    'nebraska': 'ne',
    'west virginia': 'wv',
    'idaho': 'id',
    'hawaii': 'hi',
    'new hampshire': 'nh',
    'maine': 'me',
    'rhode island': 'ri',
    'montana': 'mt',
    'delaware': 'de',
    'south dakota': 'sd',
    'north dakota': 'nd',
    'alaska': 'ak',
    'vermont': 'vt',
    'wyoming': 'wy'
  };

  for (let rawPart of rawParts) {
    let clean = rawPart.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    // Eliminate repeated words within a single segment (e.g. "TX TX" or "Denison TX TX")
    const words = clean.split(' ');
    const dedupedWords: string[] = [];
    for (const w of words) {
      if (dedupedWords.length > 0 && dedupedWords[dedupedWords.length - 1].toLowerCase() === w.toLowerCase()) {
        continue;
      }
      dedupedWords.push(w);
    }
    clean = dedupedWords.join(' ');

    const lower = clean.toLowerCase();
    const normalizedState = STATE_MAP[lower] || (lower.length === 2 ? lower : null);

    if (normalizedState && seen.has(normalizedState)) {
      continue;
    }

    if (!seen.has(lower)) {
      // Check if this part is a state that is already at the end of the previous city part
      const isAlreadyInCity = parts.some(existing => {
        const exLower = existing.toLowerCase();
        if (clean.length === 2 && (exLower.endsWith(` ${lower}`) || exLower.endsWith(`, ${lower}`))) {
          return true;
        }
        if (normalizedState && (exLower.endsWith(` ${normalizedState}`) || exLower.endsWith(`, ${normalizedState}`))) {
          return true;
        }
        return false;
      });

      if (!isAlreadyInCity) {
        seen.add(lower);
        if (normalizedState) seen.add(normalizedState);
        parts.push(clean);
      }
    }
  }

  // Ensure if first part already has the 2-letter state at end, remove a standalone duplicate second part
  if (parts.length >= 2) {
    const firstLower = parts[0].toLowerCase();
    const secondLower = parts[1].toLowerCase();
    if (secondLower.length === 2 && (firstLower.endsWith(` ${secondLower}`) || firstLower.endsWith(`, ${secondLower}`))) {
      parts.splice(1, 1);
    }
  }

  return parts.join(', ');
};

export const resolveBandLocation = (activeBand: any, userProfile: any): string => {
  if (activeBand?.city || activeBand?.state || activeBand?.state_province || activeBand?.homebase || activeBand?.location) {
    const rawCity = activeBand?.city || '';
    const rawState = activeBand?.state || activeBand?.state_province || '';
    const rawCountry = activeBand?.country || '';
    const rawHomebase = activeBand?.homebase || activeBand?.location || '';
    const clean = formatCleanLocation(rawCity || rawHomebase, rawState, rawCountry);
    if (clean) return clean;
  }
  if (userProfile?.city || userProfile?.state_province) {
    const clean = formatCleanLocation(userProfile.city, userProfile.state_province, userProfile.country);
    if (clean) return clean;
  }
  return 'Denison, TX, USA';
};

const isSameLocalUserProfile = (userProfile: any): boolean => {
  if (!userProfile || typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem('nexus_core_user_profile');
    if (!raw) return false;
    const localProf = JSON.parse(raw);
    if (!localProf) return false;
    if (localProf.id && userProfile.id && String(localProf.id).toLowerCase() === String(userProfile.id).toLowerCase()) return true;
    if (localProf.email && userProfile.email && String(localProf.email).toLowerCase() === String(userProfile.email).toLowerCase()) return true;
  } catch (_) {}
  return false;
};

export const resolvePromoterName = (userProfile: any): string => {
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const pm = userProfile?.promoter_metadata;

  const candidate =
    pm?.brand_name ||
    pm?.agency_name ||
    pm?.entity_name ||
    userProfile?.promoter_agency ||
    userProfile?.promoter_brand ||
    userProfile?.promoter_name ||
    userProfile?.entity_name ||
    userProfile?.corporate_name ||
    '';

  if (candidate && typeof candidate === 'string' && candidate.trim()) {
    if (isOwnerMiguel || !candidate.toLowerCase().includes('nexus live')) {
      return candidate.trim();
    }
  }

  const canReadLocal = isSameLocalUserProfile(userProfile);
  const saved = canReadLocal ? (localStorage.getItem('nexus_promoter_brand') || localStorage.getItem('nexus_promoter_name')) : null;
  if (saved && typeof saved === 'string' && saved.trim() && (isOwnerMiguel || !saved.toLowerCase().includes('nexus live'))) {
    return saved.trim();
  }

  return isOwnerMiguel ? 'Nexus Live Productions' : '';
};

export const resolvePromoterHandle = (userProfile: any): string => {
  const nameCandidate = resolvePromoterName(userProfile);
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const raw =
    userProfile?.promoter_handle ||
    userProfile?.promoter_metadata?.brand_name ||
    userProfile?.promoter_metadata?.agency_name ||
    userProfile?.promoter_agency ||
    userProfile?.promoter_brand ||
    userProfile?.promoter_name ||
    (nameCandidate ? nameCandidate.replace(/\s+/g, '_').toLowerCase() : (isOwnerMiguel ? 'nexus_live_productions' : 'promoter'));
  return String(raw).replace(/^@+/, '').replace(/\s+/g, '_');
};

export const PROMOTER_DEFAULT_AVATAR = PROMOTER_SVG_AVATAR;
export const PROMOTER_DEFAULT_COVER = PROMOTER_SVG_COVER;

export const VORTEX_GRAPHICS_DEFAULT_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400' viewBox='0 0 400 400'><rect width='400' height='400' fill='%23050505'/><circle cx='200' cy='200' r='180' fill='none' stroke='%2310b981' stroke-width='6' stroke-dasharray='12 6'/><circle cx='200' cy='200' r='140' fill='none' stroke='%23d946ef' stroke-width='4' opacity='0.7'/><g transform='translate(200,200)'><path d='M0,-110 C60,-110 110,-60 110,0 C110,60 60,110 0,110 C-60,110 -110,60 -110,0' fill='none' stroke='%2310b981' stroke-width='8' stroke-linecap='round'/><path d='M0,-75 C40,-75 75,-40 75,0 C75,40 40,75 0,75 C-40,75 -75,40 -75,0' fill='none' stroke='%23d946ef' stroke-width='6' stroke-linecap='round'/><path d='M0,-40 C20,-40 40,-20 40,0 C40,20 20,40 0,40 C-20,40 -40,20 -40,0' fill='none' stroke='%2322c55e' stroke-width='5'/><circle cx='0' cy='0' r='14' fill='%2310b981'/></g><text x='200' y='360' font-family='monospace' font-size='22' font-weight='900' fill='%2310b981' text-anchor='middle' letter-spacing='4'>VORTEX GRAPHICS</text></svg>";
export const VORTEX_GRAPHICS_DEFAULT_COVER = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1600&q=80';
export const CREATIVE_GENERIC_DEFAULT_AVATAR = VORTEX_GRAPHICS_DEFAULT_AVATAR;
export const CREATIVE_GENERIC_DEFAULT_COVER = VORTEX_GRAPHICS_DEFAULT_COVER;

export const DEFAULT_PERSONAL_AVATAR = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256' viewBox='0 0 256 256'><defs><linearGradient id='g' x1='0%25' y1='0%25' x2='100%25' y2='100%25'><stop offset='0%25' stop-color='%2310b981'/><stop offset='100%25' stop-color='%238b5cf6'/></linearGradient></defs><rect width='256' height='256' fill='%23090a0f'/><circle cx='128' cy='128' r='118' fill='%2311131b' stroke='url(%23g)' stroke-width='4' stroke-opacity='0.65'/><circle cx='128' cy='98' r='38' fill='%2327272a' stroke='%2352525b' stroke-width='3'/><path d='M56 212c10-38 38-60 72-60s62 22 72 60' fill='%2327272a' stroke='%2352525b' stroke-width='3' stroke-linecap='round'/></svg>";
export const DEFAULT_PERSONAL_COVER = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=80';

export const isFallbackPersonalCover = (url?: string | null): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed === DEFAULT_PERSONAL_COVER ||
    trimmed.includes('photo-1511671782779-c97d3d27a1d4')
  );
};

export const isPromoterAvatarUrl = (url?: string | null, _userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  return clean.includes('promoter-avatar_') || clean.includes('promoter-logo_') || clean.includes('NEXUS LIVE') || clean.includes('PROMOTER');
};

export const isPromoterCoverUrl = (url?: string | null, _userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  return clean.includes('promoter-banner_') || clean.includes('promoter-cover_');
};

export const isCreativeAvatarUrl = (url?: string | null, _userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  return clean.includes('creative-avatar') || clean.includes('creative-logo') || clean.includes('VORTEX GRAPHICS');
};

export const isCreativeCoverUrl = (url?: string | null, _userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  return clean.includes('creative-banner') || clean.includes('creative-cover') || clean.includes('creative_banner');
};

export const isPlaceholderAvatarUrl = (url?: string | null): boolean => {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed || trimmed === '👤' || trimmed === 'U' || trimmed === 'Anon') return true;
  const lower = trimmed.toLowerCase();
  return (
    trimmed === DEFAULT_PERSONAL_AVATAR ||
    lower.includes('undefined') ||
    lower.includes('null') ||
    lower.includes('ui-avatars.com') ||
    lower.includes('photo-1534528741775-53994a69daeb') ||
    lower.includes('photo-1570295999919-56ceb5ecca61') ||
    lower.includes('nexus%20icon%20circuits') ||
    lower.includes('nexus icon circuits')
  );
};

export const isLabelAvatarUrl = (url?: string | null, userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  const lower = clean.toLowerCase();
  if (
    lower.includes('profile-avatar') ||
    lower.includes('profile_avatar') ||
    lower.includes('user-avatar') ||
    lower.includes('user_avatar') ||
    lower.includes('personal-avatar') ||
    lower.includes('personal_avatar')
  ) {
    return false;
  }
  if (clean.includes('label-avatar') || clean.includes('label-logo') || clean.includes('label_avatar')) return true;
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const labelAvatar = userProfile?.label_avatar || userProfile?.label_metadata?.logo_url || userProfile?.label_logo;
  const savedLabelAvatar = canReadLocal ? localStorage.getItem('nexus_label_avatar') : null;
  const personalAvatar =
    userProfile?.personal_avatar_url ||
    userProfile?.profile_avatar ||
    userProfile?.user_avatar ||
    userProfile?.avatar_url ||
    (canReadLocal ? localStorage.getItem('nexus_user_avatar') : null);
  if (labelAvatar && clean === String(labelAvatar).trim() && clean !== String(personalAvatar || '').trim()) return true;
  if (savedLabelAvatar && clean === savedLabelAvatar.trim() && clean !== String(personalAvatar || '').trim()) return true;
  return false;
};

export const isLabelCoverUrl = (url?: string | null, userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  if (clean.includes('label-banner') || clean.includes('label-cover') || clean.includes('label_banner') || clean.includes('label_cover')) return true;
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const labelBanner = userProfile?.label_banner || userProfile?.label_metadata?.banner_url;
  const savedLabelBanner = canReadLocal ? (localStorage.getItem('nexus_label_banner') || localStorage.getItem('nexus_label_cover')) : null;
  const personalBanner =
    userProfile?.profile_cover ||
    userProfile?.user_banner ||
    (canReadLocal ? localStorage.getItem('nexus_user_banner') : null);
  if (labelBanner && clean === String(labelBanner).trim() && clean !== String(personalBanner || '').trim()) return true;
  if (savedLabelBanner && clean === savedLabelBanner.trim() && clean !== String(personalBanner || '').trim()) return true;
  return false;
};

export const resolveLabelLogo = (userProfile: any, profileAvatarUrl?: string | null): string => {
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const lm = userProfile?.label_metadata;
  const personalAvatars = new Set(
    [
      userProfile?.avatar_url,
      userProfile?.avatar,
      userProfile?.profile_avatar,
      userProfile?.user_avatar,
      canReadLocal ? localStorage.getItem('nexus_user_avatar') : null,
      canReadLocal ? localStorage.getItem('nexus_avatar') : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  const isDedicatedLabelLogo = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return false;
    if (isPromoterAvatarUrl(trimmed) || isCreativeAvatarUrl(trimmed)) return false;
    if (trimmed.includes('label-avatar') || trimmed.includes('label-logo') || trimmed.includes('label_avatar')) return true;
    if (personalAvatars.has(trimmed)) return false;
    return true;
  };

  if (isDedicatedLabelLogo(profileAvatarUrl)) {
    return profileAvatarUrl.trim();
  }

  const directCandidates = [
    userProfile?.label_avatar,
    lm?.logo_url,
    lm?.avatar_url,
    userProfile?.label_logo,
    canReadLocal ? localStorage.getItem('nexus_label_avatar') : null,
  ];

  for (const cand of directCandidates) {
    if (cand && typeof cand === 'string' && cand.trim() && !isPromoterAvatarUrl(cand) && !isCreativeAvatarUrl(cand) && !cand.includes('undefined') && !cand.includes('null')) {
      return cand.trim();
    }
  }

  return '';
};

export const resolveLabelCover = (userProfile: any, profileCoverUrl?: string | null): string | null => {
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const lm = userProfile?.label_metadata;
  const personalCovers = new Set(
    [
      userProfile?.banner_url,
      userProfile?.banner,
      userProfile?.cover_url,
      userProfile?.profile_cover,
      userProfile?.user_banner,
      canReadLocal ? localStorage.getItem('nexus_user_banner') : null,
      canReadLocal ? localStorage.getItem('nexus_banner') : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  if (
    profileCoverUrl &&
    typeof profileCoverUrl === 'string' &&
    profileCoverUrl.trim() &&
    !isPromoterCoverUrl(profileCoverUrl) &&
    !isCreativeCoverUrl(profileCoverUrl) &&
    (!personalCovers.has(profileCoverUrl.trim()) || profileCoverUrl.includes('label-banner') || profileCoverUrl.includes('label-cover'))
  ) {
    return profileCoverUrl.trim();
  }

  const directCandidates = [
    userProfile?.label_banner,
    lm?.banner_url,
    lm?.cover_url,
    canReadLocal ? (localStorage.getItem('nexus_label_banner') || localStorage.getItem('nexus_label_cover')) : null,
  ];

  for (const cand of directCandidates) {
    if (cand && typeof cand === 'string' && cand.trim() && !isPromoterCoverUrl(cand) && !isCreativeCoverUrl(cand) && !cand.includes('undefined') && !cand.includes('null')) {
      return cand.trim();
    }
  }

  return null;
};

export const resolveCreativeName = (userProfile: any): string => {
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const cm = userProfile?.creative_metadata;

  const cand =
    cm?.business_name ||
    cm?.creative_name ||
    userProfile?.creative_business_name ||
    userProfile?.creative_name ||
    userProfile?.creative_profile?.business_name ||
    userProfile?.creative_profile?.name;

  if (cand && typeof cand === 'string' && cand.trim() && !['pro creative', 'creative pro', 'creative hub', 'creative studio'].includes(cand.toLowerCase().trim())) {
    if (isOwnerMiguel || !cand.toLowerCase().includes('vortex graphics')) {
      return cand.trim();
    }
  }

  const canReadLocal = isSameLocalUserProfile(userProfile);
  const saved = canReadLocal ? (localStorage.getItem('nexus_creative_business_name') || localStorage.getItem('nexus_creative_name')) : null;
  if (saved && typeof saved === 'string' && saved.trim() && !['pro creative', 'creative pro', 'creative hub', 'creative studio'].includes(saved.toLowerCase().trim())) {
    if (isOwnerMiguel || !saved.toLowerCase().includes('vortex graphics')) {
      return saved.trim();
    }
  }

  return isOwnerMiguel ? 'Vortex Graphics' : '';
};

export const resolveCreativeHandle = (userProfile: any): string => {
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const cm = userProfile?.creative_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const raw =
    userProfile?.creative_handle ||
    userProfile?.creative_slug ||
    cm?.creative_handle ||
    cm?.handle ||
    (canReadLocal ? localStorage.getItem('nexus_creative_handle') : null);

  if (raw && typeof raw === 'string' && raw.trim() && !['creative_pro', 'creativepro', 'user', '@user'].includes(raw.toLowerCase().trim())) {
    if (isOwnerMiguel || raw.toLowerCase().trim() !== 'vortexgraphics') {
      return raw.replace(/^@+/, '').replace(/\s+/g, '_');
    }
  }

  return isOwnerMiguel ? 'vortexgraphics' : '';
};

export const resolveCreativeLogo = (userProfile: any, profileAvatarUrl?: string | null): string => {
  const cm = userProfile?.creative_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const personalAvatar = userProfile?.avatar_url || (canReadLocal ? localStorage.getItem('nexus_user_avatar') : null);

  if (profileAvatarUrl && typeof profileAvatarUrl === 'string' && profileAvatarUrl.trim() && !isPromoterAvatarUrl(profileAvatarUrl)) {
    if (profileAvatarUrl !== personalAvatar || profileAvatarUrl.includes('vortex') || profileAvatarUrl.includes('creative') || profileAvatarUrl.includes('data:image')) {
      return profileAvatarUrl.trim();
    }
  }

  const cand =
    userProfile?.creative_avatar ||
    cm?.avatar_url ||
    cm?.image ||
    cm?.logo_url ||
    userProfile?.creative_profile?.avatar ||
    userProfile?.creative_profile?.avatar_url;

  if (cand && typeof cand === 'string' && cand.trim() && !isPromoterAvatarUrl(cand)) {
    if (cand !== personalAvatar || cand.includes('vortex') || cand.includes('creative') || cand.includes('data:image')) {
      return cand.trim();
    }
  }

  const saved = canReadLocal ? localStorage.getItem('nexus_creative_avatar') : null;
  if (saved && typeof saved === 'string' && saved.trim() && !isPromoterAvatarUrl(saved)) {
    return saved.trim();
  }

  return isMiguelNameOrProfile(userProfile) ? VORTEX_GRAPHICS_DEFAULT_AVATAR : '';
};

export const resolveCreativeCover = (userProfile: any, profileCoverUrl?: string | null): string | null => {
  const cm = userProfile?.creative_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const personalCover = userProfile?.banner_url || (canReadLocal ? localStorage.getItem('nexus_user_banner') : null);

  if (profileCoverUrl && typeof profileCoverUrl === 'string' && profileCoverUrl.trim() && profileCoverUrl !== personalCover && profileCoverUrl !== DEFAULT_PERSONAL_COVER) {
    return profileCoverUrl.trim();
  }

  const cand =
    userProfile?.creative_banner ||
    cm?.banner_url ||
    cm?.cover_url ||
    userProfile?.creative_profile?.banner ||
    userProfile?.creative_profile?.cover_url;

  if (cand && typeof cand === 'string' && cand.trim() && cand !== personalCover && cand !== DEFAULT_PERSONAL_COVER) {
    return cand.trim();
  }

  const saved = canReadLocal ? (localStorage.getItem('nexus_creative_banner') || localStorage.getItem('nexus_creative_cover')) : null;
  if (saved && typeof saved === 'string' && saved.trim()) {
    return saved.trim();
  }

  return VORTEX_GRAPHICS_DEFAULT_COVER;
};

export const resolveCreativeBio = (userProfile: any): string => {
  const cm = userProfile?.creative_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const cand =
    cm?.bio ||
    cm?.biography ||
    userProfile?.creative_bio ||
    (canReadLocal ? localStorage.getItem('nexus_creative_bio') : null);

  if (cand && typeof cand === 'string' && cand.trim()) {
    return cand.trim();
  }

  return isMiguelNameOrProfile(userProfile)
    ? 'Heavy vector specialist, halftone master, custom punk typography and production-ready CMYK separated files.'
    : 'Independent creative specialist on the Nexus network.';
};

export const resolveCreativeLocation = (userProfile: any): string => {
  const cm = userProfile?.creative_metadata;
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);
  const loc = cm?.city || cm?.base_location || userProfile?.creative_city || (isOwnerMiguel ? 'Denison' : userProfile?.city || '');
  const state = cm?.state || cm?.state_province || userProfile?.creative_state || (isOwnerMiguel ? 'TX' : userProfile?.state_province || '');

  const clean = formatCleanLocation(loc, state);
  if (clean) return clean;
  return isOwnerMiguel ? 'Denison, Texas' : '';
};

export const OFFICIAL_NEXUS_LIVE_LOGO = 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp?t=1790307456601';

export const resolvePromoterLogo = (userProfile: any, profileAvatarUrl?: string | null): string => {
  const pm = userProfile?.promoter_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);

  const personalAvatars = new Set(
    [
      userProfile?.avatar_url,
      userProfile?.avatar,
      userProfile?.profile_avatar,
      userProfile?.user_avatar,
      MIGUEL_DEFAULT_AVATAR,
      DEFAULT_PERSONAL_AVATAR,
      canReadLocal ? localStorage.getItem('nexus_user_avatar') : null,
      canReadLocal ? localStorage.getItem('nexus_avatar') : null,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
  );

  const isDedicatedPromoterLogo = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return false;
    if (isCreativeAvatarUrl(trimmed)) return false;
    if (isPromoterAvatarUrl(trimmed)) return true;
    if (personalAvatars.has(trimmed)) return false;
    return true;
  };

  if (isDedicatedPromoterLogo(profileAvatarUrl)) {
    return profileAvatarUrl.trim();
  }

  const directCandidates = [
    (userProfile as any)?.promoter_logo,
    pm?.promoter_logo,
    pm?.logo_url,
    pm?.avatar_url,
    userProfile?.logo_url,
    userProfile?.logo,
  ];

  for (const cand of directCandidates) {
    if (isDedicatedPromoterLogo(cand)) {
      return cand.trim();
    }
  }

  const saved = canReadLocal ? localStorage.getItem('nexus_promoter_logo') : null;
  if (isDedicatedPromoterLogo(saved)) {
    return saved.trim();
  }

  const brandLower = String(
    pm?.brand_name || pm?.agency_name || pm?.business_name || userProfile?.promoter_agency || userProfile?.name || ''
  ).toLowerCase();
  if (isOwnerMiguel || brandLower.includes('nexus live')) {
    return OFFICIAL_NEXUS_LIVE_LOGO;
  }

  return PROMOTER_DEFAULT_AVATAR;
};

export const resolvePromoterCover = (userProfile: any, profileCoverUrl?: string | null): string | null => {
  const pm = userProfile?.promoter_metadata;
  const canReadLocal = isSameLocalUserProfile(userProfile);
  const personalCover = userProfile?.banner_url || (canReadLocal ? localStorage.getItem('nexus_user_banner') : null);

  if (profileCoverUrl && typeof profileCoverUrl === 'string' && profileCoverUrl.trim() && profileCoverUrl !== personalCover) {
    return profileCoverUrl.trim();
  }

  const cand =
    (userProfile as any)?.promoter_cover_image ||
    pm?.banner_url ||
    pm?.cover_url;

  if (cand && typeof cand === 'string' && cand.trim() && cand !== personalCover) {
    return cand.trim();
  }

  const saved = canReadLocal ? localStorage.getItem('nexus_promoter_cover') : null;
  if (saved && typeof saved === 'string' && saved.trim()) {
    return saved.trim();
  }

  return PROMOTER_DEFAULT_COVER;
};

export const resolvePromoterBio = (userProfile: any): string => {
  const pm = userProfile?.promoter_metadata;
  const cand = pm?.bio || userProfile?.promoter_bio;
  if (cand && !cand.toLowerCase().includes('booking management for underground')) {
    return cand;
  }
  return isMiguelNameOrProfile(userProfile)
    ? 'While Nexus Live Productions itself is new the history behind it is anything but. Having gone through several iterations since 2002. I have a lengthy history in the underground extreme metal scene with several festivals under my name most notably the Chicago/ Texas Domination Fest that ran from 2014-2024. The next evolution is set to move to another new market more details on that in the near future.'
    : 'Independent concert promoter and live events coordinator.';
};

export const resolvePromoterLocation = (userProfile: any): string => {
  const pm = userProfile?.promoter_metadata;
  const promoterCity = pm?.city || pm?.base_location || (userProfile as any)?.promoter_city || '';
  const promoterState = pm?.state || pm?.state_province || (userProfile as any)?.promoter_state || '';
  const promoterCountry = pm?.country || (userProfile as any)?.promoter_country || '';
  const promoterRegion = pm?.region || pm?.location || (userProfile as any)?.promoter_location || '';

  if (promoterCity || promoterState || promoterCountry) {
    const clean = formatCleanLocation(promoterCity, promoterState, promoterCountry);
    if (clean) return clean;
  }
  if (promoterRegion) {
    const clean = formatCleanLocation(promoterRegion);
    if (clean) return clean;
  }

  // Only read top-level city/state/country when the object is an isolated promoter row (not a personal user profile)
  const isDedicatedPromoterRow =
    Boolean(
      userProfile?.agency_name ||
      userProfile?.company_name ||
      userProfile?.isPromoterProfile ||
      userProfile?.type === 'promoter'
    ) && !userProfile?.console_handle;

  if (isDedicatedPromoterRow && (userProfile?.city || userProfile?.state || userProfile?.state_province || userProfile?.country)) {
    const clean = formatCleanLocation(
      userProfile.city,
      userProfile.state || userProfile.state_province,
      userProfile.country
    );
    if (clean) return clean;
  }

  return '';
};

export const resolveEffectiveAvatar = (portalRole: string, activeBand: any, userProfile: any, profileAvatarUrl?: string | null): string => {
  const effectiveRole = (portalRole || userProfile?.active_workspace || userProfile?.account_type || '').toLowerCase();
  if (effectiveRole === 'band') {
    return resolveBandLogo(activeBand, userProfile, profileAvatarUrl);
  }
  if (effectiveRole === 'label') {
    return resolveLabelLogo(userProfile, profileAvatarUrl);
  }
  if (effectiveRole === 'creative') {
    return resolveCreativeLogo(userProfile, profileAvatarUrl);
  }
  if (effectiveRole === 'promoter') {
    return resolvePromoterLogo(userProfile, profileAvatarUrl);
  }

  const isValidPersonalUrl = (url?: string | null): url is string => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    if (lower.includes('undefined') || lower.includes('null')) return false;
    return (
      /^https?:\/\//i.test(trimmed) ||
      /^data:image\//i.test(trimmed) ||
      /^blob:/i.test(trimmed) ||
      /^\/(?!\/)/.test(trimmed)
    );
  };

  // Personal / Industry Pro / Fan Role candidate filtering:
  if (
    isValidPersonalUrl(profileAvatarUrl) &&
    !isPromoterAvatarUrl(profileAvatarUrl) &&
    !isCreativeAvatarUrl(profileAvatarUrl) &&
    !isLabelAvatarUrl(profileAvatarUrl, userProfile)
  ) {
    return profileAvatarUrl.trim();
  }

  const rawCandidates = [
    userProfile?.personal_avatar_url,
    userProfile?.avatar_url,
    userProfile?.profile_avatar,
    userProfile?.user_avatar,
    userProfile?.user_metadata?.avatar_url,
    userProfile?.user_metadata?.picture,
    typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null,
    userProfile?.avatar,
    typeof window !== 'undefined' ? localStorage.getItem('nexus_avatar') : null,
  ];

  for (const cand of rawCandidates) {
    if (
      isValidPersonalUrl(cand) &&
      !isPromoterAvatarUrl(cand) &&
      !isCreativeAvatarUrl(cand) &&
      !isLabelAvatarUrl(cand, userProfile)
    ) {
      return cand.trim();
    }
  }

  return '';
};

export const resolveEffectiveCover = (portalRole: string, activeBand: any, userProfile: any, profileCoverUrl?: string | null): string | null => {
  const effectiveRole = (portalRole || userProfile?.active_workspace || userProfile?.account_type || '').toLowerCase();
  if (effectiveRole === 'band') {
    return resolveBandCover(activeBand, userProfile, profileCoverUrl);
  }
  if (effectiveRole === 'label') {
    return resolveLabelCover(userProfile, profileCoverUrl);
  }
  if (effectiveRole === 'creative') {
    return resolveCreativeCover(userProfile, profileCoverUrl);
  }
  if (effectiveRole === 'promoter') {
    return resolvePromoterCover(userProfile, profileCoverUrl);
  }

  // Personal / Industry Pro / Fan Role cover candidate filtering:
  if (
    profileCoverUrl &&
    typeof profileCoverUrl === 'string' &&
    profileCoverUrl.trim() &&
    !isFallbackPersonalCover(profileCoverUrl) &&
    !isPromoterCoverUrl(profileCoverUrl) &&
    !isCreativeCoverUrl(profileCoverUrl) &&
    !isLabelCoverUrl(profileCoverUrl, userProfile)
  ) {
    return profileCoverUrl.trim();
  }

  const rawCandidates = [
    userProfile?.profile_cover,
    userProfile?.user_banner,
    userProfile?.banner_url,
    userProfile?.banner,
    userProfile?.cover_url,
    typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_banner') || localStorage.getItem('nexus_banner')) : null,
  ];

  for (const cand of rawCandidates) {
    if (
      cand &&
      typeof cand === 'string' &&
      cand.trim() &&
      !isFallbackPersonalCover(cand) &&
      !isPromoterCoverUrl(cand) &&
      !isCreativeCoverUrl(cand) &&
      !isLabelCoverUrl(cand, userProfile) &&
      !cand.includes('undefined') &&
      !cand.includes('null')
    ) {
      return cand.trim();
    }
  }

  return null;
};

export const MIGUEL_DEFAULT_AVATAR = DEFAULT_PERSONAL_AVATAR;

export const KNOWN_USER_AVATARS: Record<string, string> = {};

const isValidDisplayAvatarUrl = (raw: unknown): raw is string => {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || isPlaceholderAvatarUrl(trimmed)) return false;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/')
  );
};

export const resolveCommentAvatar = (
  comment: any,
  userProfile?: any,
  currentUserId?: string,
  _currentUserName?: string,
  allProfiles?: any[],
  bands?: any[]
): string => {
  if (!comment) return DEFAULT_PERSONAL_AVATAR;

  const commentUserId = String(comment.user_id || comment.userId || '').trim();
  const commentBandId = String(comment.band_id || comment.bandId || '').trim();

  // 1. Live band logo resolution when comment is band-scoped
  if (commentBandId && Array.isArray(bands)) {
    const matchedBand = bands.find((b) => String(b?.id || '') === commentBandId);
    const bandLogo = matchedBand?.logo || matchedBand?.logo_url || matchedBand?.avatar || matchedBand?.avatar_url;
    if (isValidDisplayAvatarUrl(bandLogo)) {
      return bandLogo.trim();
    }
  }

  // 2. Live resolution for active userProfile when IDs match strictly
  if (commentUserId && userProfile?.id && commentUserId === String(userProfile.id)) {
    const myLiveAvatar = [
      userProfile?.personal_avatar_url,
      userProfile?.profile_avatar,
      userProfile?.avatar_url,
      userProfile?.avatar,
      typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null,
    ].find(
      (cand) =>
        isValidDisplayAvatarUrl(cand) &&
        !isLabelAvatarUrl(cand, userProfile) &&
        !isPromoterAvatarUrl(cand, userProfile) &&
        !isCreativeAvatarUrl(cand, userProfile)
    );
    if (myLiveAvatar) {
      return myLiveAvatar.trim();
    }
  }

  // 3. Live resolution from loaded directory profiles (allProfiles)
  if (commentUserId && Array.isArray(allProfiles)) {
    const matchedProfile = allProfiles.find(
      (p) => String(p?.id || p?.profile_id || '') === commentUserId
    );
    const liveProfileAvatar = [
      matchedProfile?.personal_avatar_url,
      matchedProfile?.avatar_url,
      matchedProfile?.avatar,
      matchedProfile?.profile_avatar,
    ].find(
      (cand) =>
        isValidDisplayAvatarUrl(cand) &&
        !isLabelAvatarUrl(cand, matchedProfile) &&
        !isPromoterAvatarUrl(cand, matchedProfile) &&
        !isCreativeAvatarUrl(cand, matchedProfile)
    );
    if (liveProfileAvatar) {
      return liveProfileAvatar.trim();
    }
  }

  // 4. Explicit comment avatar if present and valid on the comment object itself
  const explicitAvatar =
    comment.avatar ||
    comment.userAvatar ||
    comment.user_avatar ||
    comment.authorAvatar ||
    comment.author_avatar;
  if (isValidDisplayAvatarUrl(explicitAvatar)) {
    return explicitAvatar.trim();
  }

  // 5. Fallback for current user if userProfile wasn't passed
  if (currentUserId && commentUserId && commentUserId === currentUserId) {
    const localAvatar =
      typeof window !== 'undefined'
        ? localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')
        : null;
    if (isValidDisplayAvatarUrl(localAvatar)) {
      return localAvatar.trim();
    }
  }

  return DEFAULT_PERSONAL_AVATAR;
};

export const isUuidString = (str?: string | null): boolean => {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());
};

export const resolveCommentAuthorName = (
  comment: any,
  userProfile?: any,
  currentUserId?: string,
  currentUserName?: string,
  allProfiles?: any[],
  bands?: any[]
): string => {
  if (!comment) return 'Scene Member';

  const rawUserId = String(comment.user_id || comment.userId || '').trim();
  const rawBandId = String(comment.band_id || comment.bandId || '').trim();
  const rawUsername = String(
    comment.username ||
      comment.author ||
      comment.author_name ||
      comment.user_name ||
      comment.full_name ||
      comment.name ||
      ''
  ).trim();

  // 1. Live band name resolution when comment is band-scoped
  if (rawBandId && Array.isArray(bands)) {
    const matchedBand = bands.find((b) => String(b?.id || '') === rawBandId);
    if (matchedBand?.name && String(matchedBand.name).trim()) {
      return String(matchedBand.name).trim();
    }
  }

  // 2. Comment authored strictly by current logged-in user (strict ID match)
  const isCurrentUserComment = Boolean(
    currentUserId && rawUserId && rawUserId === currentUserId && !rawBandId
  );

  if (isCurrentUserComment) {
    const isUserProfileCurrentUser = Boolean(userProfile?.id && userProfile.id === currentUserId);
    if (isUserProfileCurrentUser && (userProfile?.full_name || userProfile?.name)) {
      return userProfile.full_name || userProfile.name;
    }
    if (currentUserName && currentUserName.toLowerCase() !== 'you' && currentUserName.toLowerCase() !== 'user') {
      return currentUserName;
    }
    if (rawUsername && !isUuidString(rawUsername) && rawUsername.toLowerCase() !== 'you' && rawUsername.toLowerCase() !== 'user') {
      return rawUsername;
    }
    return 'You';
  }

  // 3. Comment authored by target profile owner (userProfile)
  if (rawUserId && userProfile?.id && rawUserId === String(userProfile.id) && !rawBandId) {
    if (userProfile?.full_name || userProfile?.name) {
      return userProfile.full_name || userProfile.name;
    }
  }

  // 4. Live lookup in allProfiles by strict ID
  if (rawUserId && Array.isArray(allProfiles) && !rawBandId) {
    const matchedProfile = allProfiles.find(
      (p) => String(p?.id || p?.profile_id || '') === rawUserId
    );
    const liveName = matchedProfile?.full_name || matchedProfile?.name || matchedProfile?.console_handle;
    if (liveName && typeof liveName === 'string' && !isUuidString(liveName)) {
      return liveName.trim();
    }
  }

  // 5. Fallback to stored author string on comment object
  const cleanUsernameLower = rawUsername.toLowerCase();
  const isGenericPlaceholder = (
    !rawUsername ||
    cleanUsernameLower === 'scene member' ||
    cleanUsernameLower === 'fan' ||
    cleanUsernameLower === 'user' ||
    cleanUsernameLower === 'anonymous' ||
    cleanUsernameLower === 'guest' ||
    cleanUsernameLower === 'you'
  );

  if (rawUsername && !isUuidString(rawUsername) && !isGenericPlaceholder) {
    return rawUsername;
  }
  if (comment.author && typeof comment.author === 'string' && !isUuidString(comment.author) && comment.author.toLowerCase() !== 'scene member' && comment.author.toLowerCase() !== 'user') {
    return comment.author.trim();
  }
  if (comment.author_name && typeof comment.author_name === 'string' && !isUuidString(comment.author_name) && comment.author_name.toLowerCase() !== 'scene member' && comment.author_name.toLowerCase() !== 'user') {
    return comment.author_name.trim();
  }
  if (comment.full_name && typeof comment.full_name === 'string' && !isUuidString(comment.full_name)) {
    return comment.full_name.trim();
  }
  if (comment.name && typeof comment.name === 'string' && !isUuidString(comment.name)) {
    return comment.name.trim();
  }

  return 'Scene Member';
};

export type BandActivityStatus = 'active' | 'split-up' | 'on-hold' | 'unknown';

/**
 * Resolves a band's current activity status ('active' | 'split-up' | 'on-hold' | 'unknown').
 * Defaults to 'active' as requested.
 */
export const resolveBandStatus = (target: any): BandActivityStatus => {
  if (!target) return 'active';

  const statusStr = String(
    target.status ||
    target.band_status ||
    target.activity_status ||
    target.bandStatus ||
    ''
  ).toLowerCase().trim();

  if (
    target.is_split_up === true ||
    target.isSplitUp === true ||
    statusStr === 'split-up' ||
    statusStr === 'split_up' ||
    statusStr === 'split up' ||
    statusStr === 'disbanded' ||
    statusStr === 'dissolved'
  ) {
    return 'split-up';
  }

  const candidateName = String(
    target.band_name ||
    target.name ||
    target.bandName ||
    target.title ||
    ''
  ).toLowerCase().trim();

  if (candidateName === 'abnormality' || candidateName.includes('abnormality')) {
    return 'split-up';
  }

  const yearStr = String(
    target.founded_year ||
    target.year_formed ||
    target.yearFormed ||
    ''
  ).toLowerCase();

  if (yearStr.includes('split') || yearStr.includes('disbanded')) {
    return 'split-up';
  }

  if (
    statusStr === 'on-hold' ||
    statusStr === 'on_hold' ||
    statusStr === 'on hold' ||
    statusStr === 'hiatus' ||
    yearStr.includes('on-hold') ||
    yearStr.includes('on hold') ||
    yearStr.includes('hiatus')
  ) {
    return 'on-hold';
  }

  if (
    statusStr === 'unknown' ||
    yearStr.includes('unknown')
  ) {
    return 'unknown';
  }

  return 'active';
};

/**
 * Returns formatted text label e.g. "(active)", "(split-up)", "(on-hold)", "(unknown)".
 */
export const getBandStatusLabel = (status: BandActivityStatus | string): string => {
  const norm = String(status || '').toLowerCase().trim();
  if (norm === 'split-up' || norm === 'split_up' || norm === 'split up' || norm === 'disbanded') {
    return '(split-up)';
  }
  if (norm === 'on-hold' || norm === 'on_hold' || norm === 'on hold' || norm === 'hiatus') {
    return '(on-hold)';
  }
  if (norm === 'unknown') {
    return '(unknown)';
  }
  return '(active)';
};

/**
 * Returns styling classes for band activity badges.
 */
export const getBandStatusBadgeClass = (status: BandActivityStatus | string): string => {
  const norm = String(status || '').toLowerCase().trim();
  if (norm === 'split-up' || norm === 'split_up' || norm === 'split up' || norm === 'disbanded') {
    return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
  }
  if (norm === 'on-hold' || norm === 'on_hold' || norm === 'on hold' || norm === 'hiatus') {
    return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
  }
  if (norm === 'unknown') {
    return 'text-zinc-400 border-zinc-700/50 bg-zinc-800/40';
  }
  return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
};

/**
 * Determines if a band is split up / disbanded.
 */
export const isBandSplitUp = (target: any): boolean => {
  return resolveBandStatus(target) === 'split-up';
};

// ─────────────────────────────────────────────────────────────────────────────
// Community Band Archive Helpers (Duplicate Guard, Local Drafts, Sync & URL Fill)
// ─────────────────────────────────────────────────────────────────────────────

export const COMMUNITY_BAND_DRAFT_KEY = 'nexus_community_band_new_draft_v1';

export interface CommunityBandDraft {
  name: string;
  genre: string;
  microGenres: string[];
  foundedYear: string;
  bandStatus: BandActivityStatus;
  city: string;
  stateProvince: string;
  country: string;
  recordLabel: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  spotifyUrl: string;
  bandcampUrl: string;
  metalArchivesUrl: string;
  youtubeUrl: string;
  lineup: LineupMember[];
  albums: DiscographyRelease[];
  savedAt: string;
}

export interface DuplicateBandMatch {
  band: CommunityBandRecord;
  score: number;
  reason: 'Exact match' | 'Same name & country' | 'Similar name';
}

export interface ParsedBandSourceUrl {
  source: 'metal-archives' | 'bandcamp';
  normalizedUrl: string;
  extractedName: string;
  metalArchivesUrl?: string;
  bandcampUrl?: string;
}

export interface UrlPrefillMetadata {
  source: 'metal-archives' | 'bandcamp';
  name?: string;
  genre?: string;
  microGenres?: string[];
  foundedYear?: string;
  bandStatus?: BandActivityStatus;
  city?: string;
  stateProvince?: string;
  country?: string;
  recordLabel?: string;
  bio?: string;
  metalArchivesUrl?: string;
  bandcampUrl?: string;
  spotifyUrl?: string;
  youtubeUrl?: string;
}

export function normalizeBandNameForMatch(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function diceCoefficientForBandName(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigrams.set(gram, (bigrams.get(gram) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigrams.get(gram) || 0;
    if (count > 0) {
      bigrams.set(gram, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

export function findSimilarCommunityBands(
  inputName: string,
  inputCountry: string,
  bands: CommunityBandRecord[],
  excludeBandId?: string | null
): DuplicateBandMatch[] {
  const normInput = normalizeBandNameForMatch(inputName);
  if (normInput.length < 2) return [];

  const normCountry = String(inputCountry || '').trim().toLowerCase();
  const matches: DuplicateBandMatch[] = [];

  for (const band of bands) {
    if (excludeBandId && band.id && String(band.id) === String(excludeBandId)) {
      continue;
    }

    const candidateName = band.name || (band as any).band_name || '';
    const normCandidate = normalizeBandNameForMatch(candidateName);
    if (!normCandidate) continue;

    const candidateCountry = String(band.country || '').trim().toLowerCase();
    const sameCountry = Boolean(normCountry && candidateCountry && normCountry === candidateCountry);

    if (normCandidate === normInput) {
      matches.push({
        band,
        score: sameCountry ? 1.05 : 1.0,
        reason: sameCountry ? 'Same name & country' : 'Exact match',
      });
      continue;
    }

    const isSubstring =
      normInput.length >= 4 &&
      normCandidate.length >= 4 &&
      (normCandidate.includes(normInput) || normInput.includes(normCandidate));

    const similarity = diceCoefficientForBandName(normInput, normCandidate);
    if (isSubstring || similarity >= 0.74) {
      const score = Math.max(similarity, isSubstring ? 0.8 : 0) + (sameCountry ? 0.08 : 0);
      matches.push({
        band,
        score,
        reason: 'Similar name',
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 3);
}

export function hasMeaningfulDraftContent(draft: Partial<CommunityBandDraft> | null | undefined): boolean {
  if (!draft) return false;
  const cleanBio = String(draft.bio || '').trim();
  const hasRealBio = Boolean(
    cleanBio &&
      cleanBio !== 'Not written yet.' &&
      !cleanBio.startsWith('Community-curated archive')
  );
  return Boolean(
    String(draft.name || '').trim() ||
      hasRealBio ||
      String(draft.city || '').trim() ||
      String(draft.recordLabel || '').trim() ||
      String(draft.metalArchivesUrl || '').trim() ||
      String(draft.bandcampUrl || '').trim() ||
      String(draft.spotifyUrl || '').trim() ||
      String(draft.youtubeUrl || '').trim() ||
      (Array.isArray(draft.lineup) && draft.lineup.length > 0) ||
      (Array.isArray(draft.albums) && draft.albums.length > 0)
  );
}

export function loadCommunityBandDraft(): CommunityBandDraft | null {
  try {
    const raw = localStorage.getItem(COMMUNITY_BAND_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CommunityBandDraft;
    if (!hasMeaningfulDraftContent(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCommunityBandDraft(draft: CommunityBandDraft): boolean {
  if (!hasMeaningfulDraftContent(draft)) {
    clearCommunityBandDraft();
    return false;
  }
  try {
    const safeDraft: CommunityBandDraft = {
      ...draft,
      avatarUrl: draft.avatarUrl.startsWith('data:') && draft.avatarUrl.length > 150_000 ? '' : draft.avatarUrl,
      coverUrl: draft.coverUrl.startsWith('data:') && draft.coverUrl.length > 150_000 ? '' : draft.coverUrl,
      savedAt: draft.savedAt || new Date().toISOString(),
    };
    localStorage.setItem(COMMUNITY_BAND_DRAFT_KEY, JSON.stringify(safeDraft));
    return true;
  } catch {
    return false;
  }
}

export function clearCommunityBandDraft(): void {
  try {
    localStorage.removeItem(COMMUNITY_BAND_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getPendingSyncBandTokens(): Set<string> {
  const tokens = new Set<string>();
  const combined = [...getOfflineQueue(), ...getQuarantinedOfflineQueue()];

  for (const item of combined) {
    const table = String(item.table || '').toLowerCase();
    if (table !== 'bands' && table !== 'releases') continue;

    const payload = item.payload || {};
    const candidates = [
      table === 'bands' ? payload.id : payload.band_id,
      payload.band_id,
      table === 'bands' ? payload.name : undefined,
      table === 'bands' ? payload.band_name : undefined,
      ...(Array.isArray(item.eqFilters)
        ? item.eqFilters
            .filter((f) => f.column === 'id' || f.column === 'band_id')
            .map((f) => f.value)
        : []),
    ];

    for (const val of candidates) {
      if (typeof val === 'string' && val.trim()) {
        tokens.add(val.trim().toLowerCase());
      }
    }
  }

  return tokens;
}

export function isBandPendingOfflineSync(
  band: Pick<CommunityBandRecord, 'id' | 'name'> & { band_name?: string },
  pendingTokens: Set<string>
): boolean {
  if (pendingTokens.size === 0) return false;
  const idKey = String(band.id || '').trim().toLowerCase();
  const nameKey = String(band.name || band.band_name || '').trim().toLowerCase();
  return Boolean((idKey && pendingTokens.has(idKey)) || (nameKey && pendingTokens.has(nameKey)));
}

function titleCaseBandSlug(slug: string): string {
  const cleaned = decodeURIComponent(slug)
    .replace(/[_+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

export function parseBandSourceUrl(rawUrl: string): ParsedBandSourceUrl | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (host.includes('metal-archives.com')) {
    const match = parsed.pathname.match(/\/bands\/([^/]+)/i);
    const extractedName = match?.[1] ? titleCaseBandSlug(match[1]) : '';
    if (!extractedName) return null;
    return {
      source: 'metal-archives',
      normalizedUrl: parsed.toString(),
      extractedName,
      metalArchivesUrl: parsed.toString(),
    };
  }

  if (host.endsWith('.bandcamp.com')) {
    const sub = host.replace(/\.bandcamp\.com$/, '').split('.').pop() || '';
    if (!sub || sub === 'www' || sub === 'daily' || sub === 'bandcamp') return null;
    const extractedName = titleCaseBandSlug(sub);
    if (!extractedName) return null;
    const baseUrl = `https://${sub}.bandcamp.com`;
    return {
      source: 'bandcamp',
      normalizedUrl: baseUrl,
      extractedName,
      bandcampUrl: baseUrl,
    };
  }

  return null;
}

export function buildOfflineUrlPrefill(rawUrl: string): UrlPrefillMetadata | null {
  const parsed = parseBandSourceUrl(rawUrl);
  if (!parsed) return null;

  const known = resolvePublicBandData(parsed.extractedName);
  const rawStatus = String((known as any)?.status || '').toLowerCase();
  const normalizedStatus: BandActivityStatus | undefined =
    rawStatus.includes('split')
      ? 'split-up'
      : rawStatus.includes('hold') || rawStatus.includes('hiatus')
      ? 'on-hold'
      : rawStatus.includes('active')
      ? 'active'
      : undefined;

  return {
    source: parsed.source,
    name: parsed.extractedName,
    genre: known?.genre || undefined,
    microGenres: Array.isArray(known?.micro_genres) && known.micro_genres.length > 0 ? known.micro_genres : undefined,
    foundedYear: known?.founded_year ? String(known.founded_year) : undefined,
    bandStatus: normalizedStatus,
    city: known?.city || undefined,
    stateProvince: known?.state_province || undefined,
    country: known?.country || undefined,
    recordLabel: known?.record_label || known?.label || undefined,
    bio: known?.bio || undefined,
    metalArchivesUrl: parsed.metalArchivesUrl || known?.metal_archives_url || undefined,
    bandcampUrl: parsed.bandcampUrl || undefined,
    spotifyUrl: known?.spotify_url || undefined,
    youtubeUrl: known?.youtube_url || undefined,
  };
}



