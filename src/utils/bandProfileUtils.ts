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

/**
 * Central utility for resolving band and role assets (logo, cover, handle, name, bio, location).
 * Ensures that band and creative workspaces NEVER inadvertently display personal user avatars/banners.
 */

export const VIRULENT_EXCISION_DEFAULT_LOGO = VIRULENT_EXCISION_SVG_LOGO;
export const VIRULENT_EXCISION_DEFAULT_COVER = VIRULENT_EXCISION_SVG_COVER;
export { getResilientFallback, handleImageFallbackError };

export const isVirulentExcisionProfile = (activeBand: any, userProfile: any): boolean => {
  const bName = (
    activeBand?.name || 
    activeBand?.band_name || 
    userProfile?.band_name || 
    userProfile?.bandName || 
    ''
  ).toLowerCase().trim();
  
  if (bName.includes('virulent')) return true;
  if ((!bName || bName === 'band / artist' || bName === 'band') && isMiguelNameOrProfile(userProfile)) {
    return true;
  }
  return false;
};

export const resolveBandLogo = (activeBand: any, userProfile: any, profileAvatarUrl?: string | null): string => {
  if (profileAvatarUrl && typeof profileAvatarUrl === 'string' && profileAvatarUrl.trim()) {
    return profileAvatarUrl;
  }
  if (activeBand?.logo_url && typeof activeBand.logo_url === 'string' && activeBand.logo_url.trim()) return activeBand.logo_url;
  if (activeBand?.avatar_url && typeof activeBand.avatar_url === 'string' && activeBand.avatar_url.trim()) return activeBand.avatar_url;
  if (activeBand?.avatar && typeof activeBand.avatar === 'string' && activeBand.avatar.trim()) return activeBand.avatar;
  if (activeBand?.image && typeof activeBand.image === 'string' && activeBand.image.trim()) return activeBand.image;
  const userLogo = userProfile?.band_logo || userProfile?.bandLogo || (userProfile?.account_type === 'band' ? userProfile?.avatar_url : null);
  if (userLogo && typeof userLogo === 'string' && userLogo.trim()) {
    return userLogo;
  }
  if (userProfile?.band_metadata?.logo_url && typeof userProfile.band_metadata.logo_url === 'string' && userProfile.band_metadata.logo_url.trim()) {
    return userProfile.band_metadata.logo_url;
  }
  if (activeBand?.id && typeof window !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine === false || activeBand.logo_url === undefined)) {
    const saved = localStorage.getItem(`nexus_core_band_logo_${activeBand.id}`) || localStorage.getItem(`nexus_band_logo_${activeBand.id}`);
    if (saved && typeof saved === 'string' && saved.trim()) return saved;
  }

  if ((activeBand?.logo_url === null || activeBand?.logo_url === undefined) && isVirulentExcisionProfile(activeBand, userProfile)) {
    return VIRULENT_EXCISION_DEFAULT_LOGO;
  }
  return '';
};

export const resolveBandCover = (activeBand: any, userProfile: any, profileCoverUrl?: string | null): string => {
  if (profileCoverUrl && typeof profileCoverUrl === 'string' && profileCoverUrl.trim()) {
    return profileCoverUrl;
  }
  if (activeBand?.cover_url && typeof activeBand.cover_url === 'string' && activeBand.cover_url.trim()) return activeBand.cover_url;
  if (activeBand?.banner_url && typeof activeBand.banner_url === 'string' && activeBand.banner_url.trim()) return activeBand.banner_url;
  if (activeBand?.banner && typeof activeBand.banner === 'string' && activeBand.banner.trim()) return activeBand.banner;
  const userCover = userProfile?.band_cover || userProfile?.bandCover || (userProfile?.account_type === 'band' ? (userProfile?.banner_url || userProfile?.banner) : null);
  if (userCover && typeof userCover === 'string' && userCover.trim()) {
    return userCover;
  }
  if (activeBand?.id && typeof window !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine === false || activeBand.cover_url === undefined)) {
    const saved = localStorage.getItem(`nexus_core_band_cover_${activeBand.id}`) || localStorage.getItem(`nexus_band_cover_${activeBand.id}`);
    if (saved && typeof saved === 'string' && saved.trim()) return saved;
  }

  if ((activeBand?.cover_url === null || activeBand?.cover_url === undefined) && isVirulentExcisionProfile(activeBand, userProfile)) {
    return VIRULENT_EXCISION_DEFAULT_COVER;
  }
  return '';
};

export const resolveBandHandle = (activeBand: any, userProfile: any): string => {
  const raw = activeBand?.custom_slug || activeBand?.handle || activeBand?.slug || activeBand?.name || userProfile?.band_slug || userProfile?.band_name || userProfile?.bandName;
  if (raw && typeof raw === 'string' && raw.trim() !== '') {
    return raw.replace(/^@+/, '').replace(/\s+/g, '_');
  }
  if (isVirulentExcisionProfile(activeBand, userProfile)) {
    return 'Virulent_Excision';
  }
  return 'Band_Artist';
};

export const resolveBandName = (activeBand: any, userProfile: any): string => {
  if (activeBand?.name && typeof activeBand.name === 'string' && activeBand.name.trim()) {
    return activeBand.name.trim();
  }
  if (activeBand?.band_name && typeof activeBand.band_name === 'string' && activeBand.band_name.trim()) {
    return activeBand.band_name.trim();
  }
  if (userProfile?.band_name && typeof userProfile.band_name === 'string' && userProfile.band_name.trim()) {
    return userProfile.band_name.trim();
  }
  if (userProfile?.bandName && typeof userProfile.bandName === 'string' && userProfile.bandName.trim()) {
    return userProfile.bandName.trim();
  }
  if (isVirulentExcisionProfile(activeBand, userProfile)) {
    return 'Virulent Excision';
  }
  return 'Band / Artist';
};

export const resolveBandBio = (activeBand: any, userProfile: any): string => {
  if (activeBand?.bio) return activeBand.bio;
  if (activeBand?.description) return activeBand.description;
  if (userProfile?.band_bio) return userProfile.band_bio;
  if (userProfile?.bandBio) return userProfile.bandBio;
  if (activeBand?.id && typeof window !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine === false)) {
    const saved = localStorage.getItem(`nexus_band_bio_${activeBand.id}`);
    if (saved) return saved;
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

export const DEFAULT_PERSONAL_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80';
export const DEFAULT_PERSONAL_COVER = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=80';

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

export const isLabelAvatarUrl = (url?: string | null, userProfile?: any): boolean => {
  if (!url || typeof url !== 'string' || !url.trim()) return false;
  const clean = url.trim();
  if (clean.includes('label-avatar') || clean.includes('label-logo') || clean.includes('label_avatar')) return true;
  const canReadLocal = typeof window !== 'undefined' && isSameLocalUserProfile(userProfile);
  const labelAvatar = userProfile?.label_avatar || userProfile?.label_metadata?.logo_url || userProfile?.label_logo;
  const savedLabelAvatar = canReadLocal ? localStorage.getItem('nexus_label_avatar') : null;
  const personalAvatar =
    userProfile?.profile_avatar ||
    userProfile?.user_avatar ||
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
  const loc = pm?.city || pm?.base_location || (userProfile as any)?.promoter_city || userProfile?.city || '';
  const state = pm?.state || (userProfile as any)?.promoter_state || userProfile?.state_province || userProfile?.state || '';

  const clean = formatCleanLocation(loc, state);
  if (clean) return clean;
  return userProfile?.location_code || userProfile?.city_state || 'Denison, TX';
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
    !isPromoterCoverUrl(profileCoverUrl) &&
    !isCreativeCoverUrl(profileCoverUrl) &&
    !isLabelCoverUrl(profileCoverUrl, userProfile)
  ) {
    return profileCoverUrl;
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

export const MIGUEL_DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150&auto=format&fit=crop&q=80';

export const KNOWN_USER_AVATARS: Record<string, string> = {
  'miguel goregrinder medina': MIGUEL_DEFAULT_AVATAR,
  'miguel "goregrinder" medina': MIGUEL_DEFAULT_AVATAR,
  'miguel medina': MIGUEL_DEFAULT_AVATAR,
  'miguel': MIGUEL_DEFAULT_AVATAR,
  'goregrinder': MIGUEL_DEFAULT_AVATAR,
  'goregrindsickness': MIGUEL_DEFAULT_AVATAR,
  'bdmceo': MIGUEL_DEFAULT_AVATAR,
  'scene member': MIGUEL_DEFAULT_AVATAR,
  'fan': MIGUEL_DEFAULT_AVATAR,
  'you': MIGUEL_DEFAULT_AVATAR,
  'tyler slamson': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
  'goregrindslayer': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
  'zachary blaster': 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80',
  'blastfiend999': 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80',
  'marcus cassette': 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=400&q=80',
  'tapetrader99': 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=400&q=80',
  'derek riff': 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?auto=format&fit=crop&w=400&q=80',
  'slamnation': 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?auto=format&fit=crop&w=400&q=80',
  'dustin shutter': 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=400&q=80',
  'scene photographer': 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=400&q=80',
  'shutterbug_live': 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=400&q=80',
  'alex mercer': 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80',
  'deathmetalfan99': 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80',
  'leo lens': 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=400&q=80',
  'chris diver': 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=400&q=80',
  'stagediver_99': 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=400&q=80',
  'eric circle': 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
  'circlepitking': 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
  'travis gore': 'https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?auto=format&fit=crop&w=400&q=80',
  'texasgore': 'https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?auto=format&fit=crop&w=400&q=80',
  'dave shredder': 'https://images.unsplash.com/photo-1527980965255-d3b416303d12?auto=format&fit=crop&w=400&q=80',
  'riffmaster': 'https://images.unsplash.com/photo-1527980965255-d3b416303d12?auto=format&fit=crop&w=400&q=80',
  'goth_girl99': 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80',
  'nexus promoters': 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp?t=1790307456601',
  'devourment': 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80',
  'origin': 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=400&q=80',
  'pathology': 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=400&q=80'
};

export const resolveCommentAvatar = (
  comment: any,
  userProfile?: any,
  currentUserId?: string,
  currentUserName?: string
): string => {
  if (!comment) return MIGUEL_DEFAULT_AVATAR;

  const commentUsername = String(comment.username || comment.author || comment.author_name || comment.user_name || '').trim().toLowerCase();
  const commentUserId = String(comment.user_id || comment.userId || '').trim();
  const commentText = String(comment.text || comment.content || '').toLowerCase();

  const isGlenBentonComment = commentText.includes('glen benton') || commentText.includes("that's life, but now you get be");

  const isAuthorMiguel = Boolean(
    isGlenBentonComment ||
    commentUserId === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
    commentUsername === 'miguel goregrinder medina' ||
    commentUsername === 'miguel medina' ||
    commentUsername === 'goregrinder' ||
    commentUsername === 'bdmceo' ||
    isMiguelNameOrProfile(commentUserId) ||
    isMiguelNameOrProfile(commentUsername)
  );

  // 1. Comment authored by Miguel:
  if (isAuthorMiguel) {
    const isUserProfileMiguel = Boolean(
      userProfile?.id === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
      (userProfile?.email && userProfile.email.toLowerCase() === 'goregrindsickness@gmail.com') ||
      isMiguelNameOrProfile(userProfile)
    );

    if (isUserProfileMiguel) {
      const myLiveAvatar =
        userProfile?.avatar_url ||
        userProfile?.avatar ||
        userProfile?.profile_avatar;
      if (myLiveAvatar && typeof myLiveAvatar === 'string' && myLiveAvatar.trim() && myLiveAvatar !== '👤' && !myLiveAvatar.includes('ui-avatars.com') && !myLiveAvatar.includes('photo-1534528741775-53994a69daeb')) {
        return myLiveAvatar.trim();
      }
    }

    const localMiguelAvatar = typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null;
    if (localMiguelAvatar && typeof localMiguelAvatar === 'string' && localMiguelAvatar.trim() && localMiguelAvatar !== '👤' && !localMiguelAvatar.includes('ui-avatars.com') && !localMiguelAvatar.includes('photo-1534528741775-53994a69daeb')) {
      return localMiguelAvatar.trim();
    }
    return MIGUEL_DEFAULT_AVATAR;
  }

  // 2. Is this comment written strictly by the current logged-in user?
  const isCurrentUserComment = Boolean(
    currentUserId && commentUserId && commentUserId === currentUserId
  );

  if (isCurrentUserComment) {
    const rawCommentAvatar = comment.avatar || comment.user_avatar || comment.userAvatar || comment.authorAvatar;
    const isBadAvatar = !rawCommentAvatar ||
      typeof rawCommentAvatar !== 'string' ||
      rawCommentAvatar.includes('ui-avatars.com') ||
      rawCommentAvatar.includes('photo-1534528741775-53994a69daeb') ||
      rawCommentAvatar === '👤' ||
      rawCommentAvatar.includes('undefined') ||
      rawCommentAvatar.includes('null');

    const isUserProfileCurrentUser = Boolean(userProfile?.id && userProfile.id === currentUserId);
    const myLiveAvatar =
      (isUserProfileCurrentUser ? (userProfile?.avatar_url || userProfile?.avatar || userProfile?.profile_avatar) : null) ||
      (typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null) ||
      (!isBadAvatar ? rawCommentAvatar : null);

    if (myLiveAvatar && typeof myLiveAvatar === 'string' && myLiveAvatar.trim() && myLiveAvatar !== '👤' && !myLiveAvatar.includes('ui-avatars.com') && !myLiveAvatar.includes('photo-1534528741775-53994a69daeb')) {
      return myLiveAvatar.trim();
    }
    return DEFAULT_PERSONAL_AVATAR;
  }

  // 3. Comment authored by target profile owner (userProfile)?
  const isUserProfileAuthor = Boolean(
    commentUserId && userProfile?.id && commentUserId === userProfile.id
  );
  if (isUserProfileAuthor) {
    const targetAvatar = userProfile?.avatar_url || userProfile?.avatar || userProfile?.profile_avatar;
    if (targetAvatar && typeof targetAvatar === 'string' && targetAvatar.trim() && targetAvatar !== '👤' && !targetAvatar.includes('ui-avatars.com') && !targetAvatar.includes('photo-1534528741775-53994a69daeb')) {
      return targetAvatar.trim();
    }
  }

  // 4. Explicit comment avatar if present on the comment object itself
  const explicitAvatar = comment.avatar || comment.userAvatar || comment.user_avatar || comment.authorAvatar;
  if (
    explicitAvatar &&
    typeof explicitAvatar === 'string' &&
    explicitAvatar.trim() &&
    !explicitAvatar.includes('undefined') &&
    !explicitAvatar.includes('null') &&
    !explicitAvatar.includes('ui-avatars.com') &&
    !explicitAvatar.includes('photo-1534528741775-53994a69daeb') &&
    (explicitAvatar.startsWith('http') || explicitAvatar.startsWith('data:') || explicitAvatar.startsWith('/'))
  ) {
    return explicitAvatar.trim();
  }

  // 5. Check known user avatar registry
  if (commentUsername && KNOWN_USER_AVATARS[commentUsername]) {
    return KNOWN_USER_AVATARS[commentUsername];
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
  currentUserName?: string
): string => {
  if (!comment) return 'Scene Member';

  const rawUserId = String(comment.user_id || comment.userId || '').trim();
  const rawUsername = String(comment.username || comment.author || comment.author_name || comment.user_name || comment.full_name || comment.name || '').trim();
  const commentText = String(comment.text || comment.content || '').toLowerCase();

  const isGlenBentonComment = commentText.includes('glen benton') || commentText.includes("that's life, but now you get be");

  const isAuthorMiguel = Boolean(
    isGlenBentonComment ||
    rawUserId === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
    isMiguelNameOrProfile(rawUserId) ||
    isMiguelNameOrProfile(rawUsername) ||
    rawUsername.toLowerCase() === 'bdmceo' ||
    rawUsername.toLowerCase() === 'goregrinder' ||
    rawUsername.toLowerCase() === 'miguel medina' ||
    rawUsername.toLowerCase() === 'miguel goregrinder medina'
  );

  // 1. Comment authored by Miguel:
  if (isAuthorMiguel) {
    const isUserProfileMiguel = Boolean(
      userProfile?.id === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
      (userProfile?.email && userProfile.email.toLowerCase() === 'goregrindsickness@gmail.com') ||
      isMiguelNameOrProfile(userProfile)
    );
    if (isUserProfileMiguel) {
      return userProfile?.full_name || userProfile?.name || 'Miguel Goregrinder Medina';
    }
    return 'Miguel Goregrinder Medina';
  }

  // 2. Comment authored strictly by current logged-in user:
  const isCurrentUserComment = Boolean(
    currentUserId && rawUserId && rawUserId === currentUserId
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

  // 3. Comment authored by target profile owner (userProfile)?
  const isUserProfileAuthor = Boolean(
    rawUserId && userProfile?.id && rawUserId === userProfile.id
  );
  if (isUserProfileAuthor && (userProfile?.full_name || userProfile?.name)) {
    return userProfile.full_name || userProfile.name;
  }

  // 4. Comment authored by another user:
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


