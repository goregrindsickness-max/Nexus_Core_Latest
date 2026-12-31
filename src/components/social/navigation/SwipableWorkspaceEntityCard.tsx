import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Ticket,
  Heart,
  Music,
  Building2,
  Wrench,
  Disc,
  Lock,
} from 'lucide-react';
import {
  handleImageErrorWithCache,
  getCachedProfileImage,
} from '../../../services/profileImageCacheService';
import {
  resolveBandLogo,
  resolveBandHandle,
  resolveBandName,
  resolvePromoterName,
  resolvePromoterHandle,
  resolvePromoterLogo,
  resolveCreativeName,
  resolveCreativeHandle,
  resolveCreativeLogo,
  resolveLabelLogo,
  resolveEffectiveAvatar,
  isPromoterAvatarUrl,
  isCreativeAvatarUrl,
  isLabelAvatarUrl,
  isPlaceholderAvatarUrl,
  MIGUEL_DEFAULT_AVATAR,
} from '../../../utils/bandProfileUtils';
import { loadProfileLocalStorageCache } from '../utils/feedCacheUtils';
import { isMiguelNameOrProfile } from '../utils/profileUtils';
import { isOwnedManagedBand } from '../../../services/bandService';

export type WorkspaceCardType =
  | 'industry_pro'
  | 'fan_only'
  | 'band'
  | 'promoter'
  | 'creative'
  | 'label';

export function normalizeLabelEntityKey(raw: string): string {
  const clean = String(raw || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const stripped = clean
    .replace(
      /\b(record\s*label|recordings|records|label|distro|distribution|music|productions|llc|inc|ltd)\b/g,
      ' '
    )
    .replace(/\s+/g, '')
    .trim();
  return stripped || clean.replace(/\s+/g, '').trim();
}

/**
 * Preserves mixed-case entity names as-is, and converts strictly ALL-CAPS names
 * (e.g. "APEX BRUTALITY RECORDINGS") into clean case-sensitive Title Case
 * ("Apex Brutality Recordings") while preserving short acronyms like "ABR" or "NYDM".
 */
export function formatCaseSensitiveEntityName(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const hasLower = /[a-z]/.test(trimmed);
  const hasUpper = /[A-Z]/.test(trimmed);
  // Already has intentional mixed casing — preserve it verbatim
  if (hasLower) return trimmed;
  if (!hasUpper) return trimmed;
  // Purely short acronym (e.g. "ABR", "HQ", "NYDM") without spaces — preserve it
  if (!trimmed.includes(' ') && trimmed.length <= 4) return trimmed;

  const SHORT_ACRONYMS = new Set(['ABR', 'HQ', 'LLC', 'INC', 'LTD', 'USA', 'UK', 'NYDM', 'BDM', 'DM', 'DIY', 'VIP', 'POS', 'EP', 'LP', 'CD']);
  return trimmed
    .split(/\s+/)
    .map((word) => {
      const bare = word.replace(/[^A-Za-z0-9]/g, '');
      if (SHORT_ACRONYMS.has(bare.toUpperCase())) return word.toUpperCase();
      return word
        .split('-')
        .map((seg) => (seg ? seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase() : ''))
        .join('-');
    })
    .join(' ');
}

export interface WorkspaceEntityItem {
  id: string;
  name: string;
  handle: string;
  logoUrl?: string | null;
  fallbackLogoUrls?: string[];
  subtitle?: string;
  rawEntity?: any;
}

export function isValidAvatarImageUrl(url?: string | null): url is string {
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
}

export function isExplicitPersonalAvatarUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('profile-avatar') ||
    lower.includes('profile_avatar') ||
    lower.includes('user-avatar') ||
    lower.includes('user_avatar') ||
    lower.includes('personal-avatar') ||
    lower.includes('personal_avatar')
  );
}

export function isExplicitWorkspaceAssetUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('band-logo') ||
    lower.includes('band_logo') ||
    lower.includes('band-cover') ||
    lower.includes('promoter-avatar') ||
    lower.includes('promoter-logo') ||
    lower.includes('creative-avatar') ||
    lower.includes('creative-logo') ||
    lower.includes('label-avatar') ||
    lower.includes('label-logo') ||
    lower.includes('label_avatar') ||
    lower.includes('nexus%20icon%20circuits') ||
    lower.includes('nexus icon circuits') ||
    isPromoterAvatarUrl(url) ||
    isCreativeAvatarUrl(url)
  );
}

export function isCleanPersonalAvatarCandidate(
  url?: string | null,
  userProfile?: any,
  activeBand?: any,
  bands?: any[]
): url is string {
  if (!isValidAvatarImageUrl(url)) return false;
  const trimmed = url.trim();
  if (isPlaceholderAvatarUrl(trimmed)) return false;
  if (isExplicitWorkspaceAssetUrl(trimmed)) return false;
  if (isExplicitPersonalAvatarUrl(trimmed)) return true;

  const workspaceLogos = new Set(
    [
      userProfile?.label_avatar,
      userProfile?.label_logo,
      userProfile?.label_metadata?.logo_url,
      userProfile?.label_metadata?.avatar_url,
      userProfile?.band_logo,
      userProfile?.bandLogo,
      userProfile?.band_metadata?.logo_url,
      activeBand?.logo_url,
      activeBand?.avatar_url,
      ...(Array.isArray(userProfile?.bands)
        ? userProfile.bands.flatMap((b: any) => [b?.logo_url, b?.avatar_url])
        : []),
      ...(Array.isArray(bands)
        ? bands.flatMap((b: any) => [b?.logo_url, b?.avatar_url])
        : []),
      userProfile?.promoter_logo,
      userProfile?.promoter_metadata?.logo_url,
      userProfile?.creative_logo,
      userProfile?.creative_avatar,
      userProfile?.creative_metadata?.logo_url,
      userProfile?.creative_metadata?.avatar_url,
    ]
      .filter((v): v is string => isValidAvatarImageUrl(v))
      .map((v) => v.trim())
      .filter((v) => !isExplicitPersonalAvatarUrl(v))
  );

  if (workspaceLogos.has(trimmed)) return false;
  if (isLabelAvatarUrl(trimmed, userProfile)) return false;
  return true;
}

/**
 * Preserves a verified personal avatar across remote Supabase profile hydration so a null
 * or workspace-polluted `profiles.avatar_url` (e.g. a band/promoter/label logo) never
 * overwrites a clean personal avatar in memory or `localStorage.nexus_user_avatar`.
 */
export function resolvePreservedPersonalAvatarForHydration(
  prevProfile: any,
  incomingProfile: any
): string {
  const combinedContext = { ...(prevProfile || {}), ...(incomingProfile || {}) };
  const incomingCandidates = [
    incomingProfile?.personal_avatar_url,
    incomingProfile?.avatar_url,
    incomingProfile?.user_avatar,
    incomingProfile?.profile_avatar,
  ];
  for (const cand of incomingCandidates) {
    if (isCleanPersonalAvatarCandidate(cand, combinedContext)) {
      return cand.trim();
    }
  }

  let localStoredAvatar: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      const candidate = localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar');
      if (isCleanPersonalAvatarCandidate(candidate, combinedContext)) {
        localStoredAvatar = candidate.trim();
      }
    } catch {
      localStoredAvatar = null;
    }
  }

  const fallbackCandidates = [
    prevProfile?.personal_avatar_url,
    prevProfile?.profile_avatar,
    prevProfile?.user_avatar,
    prevProfile?.avatar_url,
    prevProfile?.avatar,
    localStoredAvatar,
  ];
  for (const cand of fallbackCandidates) {
    if (isCleanPersonalAvatarCandidate(cand, combinedContext)) {
      return cand.trim();
    }
  }

  return '';
}

/**
 * Returns an ordered, deduplicated list of clean personal avatar URLs so the switcher card
 * can seamlessly fall back to the next valid URL if a primary URL fails to load.
 */
export function resolvePersonalPortalAvatarCandidates(
  userProfile?: any,
  explicitPersonalAvatarUrl?: string | null,
  activeBand?: any,
  bands?: any[]
): string[] {
  const sameLocalUser = (() => {
    if (typeof window === 'undefined') return false;
    if (!userProfile?.id && !userProfile?.email) return true;
    try {
      const raw = localStorage.getItem('nexus_core_user_profile');
      if (!raw) return true;
      const parsed = JSON.parse(raw);
      if (!parsed) return true;
      if (parsed.id && userProfile?.id && String(parsed.id).toLowerCase() === String(userProfile.id).toLowerCase()) {
        return true;
      }
      if (parsed.email && userProfile?.email && String(parsed.email).toLowerCase() === String(userProfile.email).toLowerCase()) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  })();

  // Only treat URLs as workspace logos if they are NOT explicitly personal avatar uploads
  // (protects against legacy uploads that wrote a personal profile-avatar URL into workspace keys).
  const workspaceLogoSet = new Set(
    [
      userProfile?.label_avatar,
      userProfile?.label_logo,
      userProfile?.label_metadata?.logo_url,
      userProfile?.label_metadata?.avatar_url,
      userProfile?.band_logo,
      userProfile?.bandLogo,
      userProfile?.band_metadata?.logo_url,
      activeBand?.logo_url,
      activeBand?.avatar_url,
      ...(Array.isArray(userProfile?.bands)
        ? userProfile.bands.flatMap((b: any) => [b?.logo_url, b?.avatar_url])
        : []),
      ...(Array.isArray(bands)
        ? bands.flatMap((b: any) => [b?.logo_url, b?.avatar_url])
        : []),
      userProfile?.promoter_logo,
      userProfile?.promoter_metadata?.logo_url,
      userProfile?.creative_logo,
      userProfile?.creative_avatar,
      userProfile?.creative_metadata?.logo_url,
      userProfile?.creative_metadata?.avatar_url,
      sameLocalUser && typeof window !== 'undefined' ? localStorage.getItem('nexus_label_avatar') : null,
      sameLocalUser && typeof window !== 'undefined' ? localStorage.getItem('nexus_promoter_logo') : null,
      sameLocalUser && typeof window !== 'undefined' ? localStorage.getItem('nexus_creative_avatar') : null,
      sameLocalUser && typeof window !== 'undefined' && activeBand?.id ? localStorage.getItem(`nexus_core_band_logo_${activeBand.id}`) : null,
    ]
      .filter((v): v is string => isValidAvatarImageUrl(v))
      .map((v) => v.trim())
      .filter((v) => !isExplicitPersonalAvatarUrl(v))
  );

  const isCleanPersonalUrl = (url?: string | null): url is string => {
    if (!isValidAvatarImageUrl(url)) return false;
    const trimmed = url.trim();
    if (isPlaceholderAvatarUrl(trimmed)) return false;
    if (isExplicitWorkspaceAssetUrl(trimmed)) return false;
    if (!isExplicitPersonalAvatarUrl(trimmed)) {
      if (workspaceLogoSet.has(trimmed)) return false;
      if (isLabelAvatarUrl(trimmed, userProfile)) return false;
    }
    return true;
  };

  let storedCoreProfile: any = null;
  let industryCacheAvatar: string | null = null;
  let fanCacheAvatar: string | null = null;
  if (typeof window !== 'undefined' && sameLocalUser) {
    try {
      const rawCore = localStorage.getItem('nexus_core_user_profile');
      if (rawCore) storedCoreProfile = JSON.parse(rawCore);
    } catch {
      storedCoreProfile = null;
    }
    const uid = userProfile?.id || storedCoreProfile?.id;
    industryCacheAvatar = loadProfileLocalStorageCache('industry_pro', uid)?.profileAvatarUrl || null;
    fanCacheAvatar = loadProfileLocalStorageCache('fan_only', uid)?.profileAvatarUrl || null;
  }

  const rawCandidates: Array<string | null | undefined> = [
    explicitPersonalAvatarUrl,
    userProfile?.personal_avatar_url,
    userProfile?.avatar_url,
    userProfile?.user_avatar,
    userProfile?.profile_avatar,
    userProfile?.user_metadata?.avatar_url,
    userProfile?.user_metadata?.picture,
    industryCacheAvatar,
    fanCacheAvatar,
    sameLocalUser && typeof window !== 'undefined' ? localStorage.getItem('nexus_user_avatar') : null,
    userProfile?.avatar,
    sameLocalUser && typeof window !== 'undefined' ? localStorage.getItem('nexus_avatar') : null,
    storedCoreProfile?.personal_avatar_url,
    storedCoreProfile?.avatar_url,
    storedCoreProfile?.profile_avatar,
    resolveEffectiveAvatar('industry_pro', null, userProfile, null),
  ];

  const cleanList: string[] = [];
  const seen = new Set<string>();
  for (const cand of rawCandidates) {
    if (isCleanPersonalUrl(cand)) {
      const trimmed = cand.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        cleanList.push(trimmed);
      }
    }
  }

  // If a primary candidate exists for Miguel and fails at runtime, ensure MIGUEL_DEFAULT_AVATAR
  // is present as a final fallback in `fallbackLogoUrls` instead of dropping to initials.
  if (
    cleanList.length > 0 &&
    isMiguelNameOrProfile(userProfile) &&
    !seen.has(MIGUEL_DEFAULT_AVATAR)
  ) {
    cleanList.push(MIGUEL_DEFAULT_AVATAR);
  }

  return cleanList;
}

/**
 * Strictly resolves the user's PERSONAL avatar URL for Industry Pro and Fan / Supporter
 * switcher cards, guaranteeing workspace logos (label, band, promoter, creative) never leak in.
 */
export function resolvePersonalPortalAvatar(
  userProfile?: any,
  explicitPersonalAvatarUrl?: string | null,
  activeBand?: any,
  bands?: any[]
): string | null {
  const candidates = resolvePersonalPortalAvatarCandidates(
    userProfile,
    explicitPersonalAvatarUrl,
    activeBand,
    bands
  );
  return candidates[0] || null;
}

/**
 * Resolves the user's personal display name and @handle for Industry Pro & Fan / Supporter cards.
 * Strictly rejects workspace names (label, band, promoter, creative) so switching workspaces
 * never labels the personal Industry Pro / Fan cards with a company or band name.
 */
export function resolvePersonalPortalIdentity(
  userProfile?: any,
  profileFullLegalName?: string | null,
  activeBand?: any
): { name: string; handle: string } {
  const isOwnerMiguel = isMiguelNameOrProfile(userProfile);

  const rawWorkspaceNames = [
    userProfile?.label_company_name,
    userProfile?.label_name,
    userProfile?.label_metadata?.label_company_name,
    userProfile?.label_metadata?.label_name,
    userProfile?.band_name,
    userProfile?.bandName,
    activeBand?.name,
    activeBand?.band_name,
    userProfile?.promoter_agency,
    userProfile?.promoter_metadata?.brand_name,
    userProfile?.promoter_metadata?.business_name,
    userProfile?.promoter_metadata?.agency_name,
    userProfile?.creative_name,
    userProfile?.creative_metadata?.business_name,
    userProfile?.business_name,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  const workspaceNameSet = new Set(rawWorkspaceNames);
  const labelStemSet = new Set(
    [
      userProfile?.label_company_name,
      userProfile?.label_name,
      userProfile?.label_metadata?.label_company_name,
      userProfile?.label_metadata?.label_name,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => normalizeLabelEntityKey(v))
      .filter((s) => s.length >= 3)
  );

  const PLACEHOLDER_NAMES = new Set([
    'pro account',
    'record label',
    'my record label',
    'band / artist',
    'user',
    'user name',
    'scene member',
    'nexus label hq',
    'nexus core records',
    'promoter operations',
    'creative studio',
  ]);

  const isWorkspaceOrPlaceholderName = (candidate?: string | null): boolean => {
    if (!candidate || typeof candidate !== 'string') return true;
    const clean = candidate.trim();
    if (!clean) return true;
    const lower = clean.toLowerCase();
    if (PLACEHOLDER_NAMES.has(lower)) return true;
    if (workspaceNameSet.has(lower)) return true;
    const stem = normalizeLabelEntityKey(clean);
    if (stem && labelStemSet.has(stem)) return true;
    return false;
  };

  // Prioritize personal profile fields BEFORE caller-supplied profileFullLegalName
  // (since FeedTopHeader's profileFullLegalName holds the active workspace name when in label/band/promoter/creative)
  const nameCandidates = [
    userProfile?.personal_name,
    userProfile?.full_name,
    userProfile?.legal_name,
    userProfile?.name,
    userProfile?.display_name,
    profileFullLegalName,
  ];

  const resolvedPersonalName =
    nameCandidates.find((cand) => !isWorkspaceOrPlaceholderName(cand))?.trim() ||
    (isOwnerMiguel
      ? 'Miguel Goregrinder Medina'
      : userProfile?.email
      ? String(userProfile.email).split('@')[0]
      : 'Scene Member');

  const workspaceHandleSet = new Set(
    [
      userProfile?.label_url_slug,
      userProfile?.label_handle,
      userProfile?.label_metadata?.label_url_slug,
      userProfile?.label_metadata?.handle,
      userProfile?.band_handle,
      userProfile?.band_slug,
      activeBand?.custom_slug,
      activeBand?.handle,
      userProfile?.promoter_handle,
      userProfile?.creative_handle,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.replace(/^@+/, '').trim().toLowerCase())
  );

  const handleCandidates = [
    userProfile?.personal_handle,
    userProfile?.console_handle,
    userProfile?.username,
    userProfile?.handle,
  ];

  const fallbackHandle = isOwnerMiguel
    ? 'bdmCEO'
    : resolvedPersonalName && !resolvedPersonalName.toLowerCase().includes('miguel')
    ? resolvedPersonalName.replace(/\s+/g, '_').toLowerCase()
    : userProfile?.email
    ? String(userProfile.email).split('@')[0]
    : 'member';

  const isCleanPersonalHandle = (cand?: string | null): boolean => {
    if (!cand || typeof cand !== 'string') return false;
    const clean = cand.replace(/^@+/, '').trim();
    if (!clean) return false;
    const lower = clean.toLowerCase();
    if (lower === 'user' || lower === 'pro_account') return false;
    if (workspaceHandleSet.has(lower)) return false;
    if (isOwnerMiguel && lower.includes('virulent')) return false;
    if (!isOwnerMiguel && (lower.includes('bdmceo') || lower.includes('goregrinder'))) return false;
    return true;
  };

  const resolvedHandle =
    handleCandidates.find((cand) => isCleanPersonalHandle(cand))?.replace(/^@+/, '').trim() ||
    fallbackHandle;

  return {
    name: resolvedPersonalName,
    handle: resolvedHandle,
  };
}

export function buildWorkspaceEntityItems(
  workspaceType: WorkspaceCardType,
  options: {
    userProfile?: any;
    activeBand?: any;
    bands?: any[];
    managedEntities?: any[];
    personalAvatarUrl?: string | null;
    profileFullLegalName?: string | null;
  }
): WorkspaceEntityItem[] {
  const {
    userProfile,
    activeBand,
    bands = [],
    managedEntities = [],
    personalAvatarUrl,
    profileFullLegalName,
  } = options;
  const items: WorkspaceEntityItem[] = [];
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();
  const seenHandles = new Set<string>();
  const seenLabelStems = new Set<string>();

  if (workspaceType === 'industry_pro' || workspaceType === 'fan_only') {
    const identity = resolvePersonalPortalIdentity(userProfile, profileFullLegalName, activeBand);
    const personalCandidates = resolvePersonalPortalAvatarCandidates(
      userProfile,
      personalAvatarUrl,
      activeBand,
      bands
    );
    return [
      {
        id: String(userProfile?.id || `${workspaceType}:personal`),
        name: identity.name,
        handle: identity.handle,
        logoUrl: personalCandidates[0] || null,
        fallbackLogoUrls: personalCandidates.slice(1),
        rawEntity: userProfile,
      },
    ];
  }

  const pushUnique = (item: WorkspaceEntityItem) => {
    const cleanName = String(item.name || '').trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    const cleanId = String(item.id || '').trim().toLowerCase();
    const cleanHandle = String(item.handle || cleanName.replace(/\s+/g, '_'))
      .replace(/^@+/, '')
      .trim();
    const normalizedHandleKey = cleanHandle.toLowerCase().replace(/[^a-z0-9]/g, '');
    const isSyntheticId =
      !cleanId ||
      cleanId.startsWith('band-') ||
      cleanId.startsWith('promoter-') ||
      cleanId.startsWith('creative-') ||
      cleanId.startsWith('label-') ||
      cleanId.includes(':');

    if (seenNames.has(key)) return;
    if (!isSyntheticId && seenIds.has(cleanId)) return;
    if (workspaceType === 'label') {
      const stem = normalizeLabelEntityKey(cleanName);
      if (stem && seenLabelStems.has(stem)) return;
      if (normalizedHandleKey.length >= 3 && seenHandles.has(normalizedHandleKey)) return;
      if (stem) seenLabelStems.add(stem);
    }

    seenNames.add(key);
    if (!isSyntheticId) seenIds.add(cleanId);
    if (normalizedHandleKey.length >= 3) seenHandles.add(normalizedHandleKey);

    items.push({
      ...item,
      name: cleanName,
      handle: cleanHandle,
    });
  };

  if (workspaceType === 'band') {
    const rawCandidates: any[] = [];
    if (Array.isArray(bands) && bands.length > 0) {
      rawCandidates.push(...bands);
    }
    if (Array.isArray(userProfile?.bands) && userProfile.bands.length > 0) {
      userProfile.bands.forEach((b: any) => {
        if (typeof b === 'string') {
          rawCandidates.push({ id: `band:${b}`, name: b });
        } else if (b && typeof b === 'object') {
          rawCandidates.push(b);
        }
      });
    }
    if (Array.isArray(managedEntities)) {
      managedEntities
        .filter((e: any) => e?.category === 'band')
        .forEach((e: any) => {
          rawCandidates.push({
            id: e.id,
            name: e.display_name,
            custom_slug: e.slug,
            logo_url: e.avatar_url,
            bio: e.bio,
            homebase: e.location,
            is_verified: true,
          });
        });
    }
    if (activeBand && (activeBand.name || activeBand.band_name || activeBand.id)) {
      rawCandidates.push(activeBand);
    }

    const ownedCandidates = rawCandidates.filter((b) =>
      isOwnedManagedBand(b, userProfile, userProfile?.id)
    );

    ownedCandidates.forEach((b, idx) => {
      const resolvedName = resolveBandName(b, userProfile);
      if (resolvedName && resolvedName !== 'Band / Artist') {
        pushUnique({
          id: String(b?.id || userProfile?.band_id || `band-${idx}`),
          name: resolvedName,
          handle: resolveBandHandle(b, userProfile),
          logoUrl: resolveBandLogo(b, userProfile),
          rawEntity: b,
        });
      }
    });

    if (items.length === 0) {
      const safeFallbackBand =
        activeBand && isOwnedManagedBand(activeBand, userProfile, userProfile?.id)
          ? activeBand
          : null;
      const fallbackName = resolveBandName(safeFallbackBand, userProfile);
      pushUnique({
        id: String(safeFallbackBand?.id || userProfile?.band_id || 'band:active'),
        name: fallbackName,
        handle: resolveBandHandle(safeFallbackBand, userProfile),
        logoUrl: resolveBandLogo(safeFallbackBand, userProfile),
        rawEntity: safeFallbackBand || { id: userProfile?.band_id || 'band:active', name: fallbackName },
      });
    }

    return items;
  }

  if (workspaceType === 'promoter') {
    const primaryName =
      resolvePromoterName(userProfile) ||
      (userProfile?.name ? `${userProfile.name} Productions` : 'Promoter Operations');
    pushUnique({
      id: String(userProfile?.promoter_id || userProfile?.id || 'promoter:primary'),
      name: primaryName,
      handle: resolvePromoterHandle(userProfile),
      logoUrl: resolvePromoterLogo(userProfile),
      rawEntity: userProfile,
    });

    if (Array.isArray(userProfile?.promoter_entities)) {
      userProfile.promoter_entities.forEach((p: any, idx: number) => {
        if (!p) return;
        const pName = p.brand_name || p.agency_name || p.name || p.display_name;
        if (pName) {
          pushUnique({
            id: String(p.id || `promoter-${idx}`),
            name: pName,
            handle: p.handle || p.slug || pName.replace(/\s+/g, '_').toLowerCase(),
            logoUrl: p.logo_url || p.avatar_url || resolvePromoterLogo(userProfile),
            rawEntity: p,
          });
        }
      });
    }

    if (Array.isArray(managedEntities)) {
      managedEntities
        .filter((e: any) => e?.category === 'venue' || e?.category === 'booking_agency')
        .forEach((e: any) => {
          pushUnique({
            id: String(e.id),
            name: e.display_name,
            handle: e.slug,
            logoUrl: e.avatar_url,
            rawEntity: e,
          });
        });
    }

    return items;
  }

  if (workspaceType === 'creative') {
    const primaryName =
      resolveCreativeName(userProfile) ||
      (userProfile?.name ? `${userProfile.name} Studio` : 'Creative Studio');
    pushUnique({
      id: String(userProfile?.creative_id || userProfile?.id || 'creative:primary'),
      name: primaryName,
      handle: resolveCreativeHandle(userProfile) || primaryName.replace(/\s+/g, '_').toLowerCase(),
      logoUrl: resolveCreativeLogo(userProfile),
      rawEntity: userProfile,
    });

    if (Array.isArray(userProfile?.creative_entities)) {
      userProfile.creative_entities.forEach((c: any, idx: number) => {
        if (!c) return;
        const cName = c.business_name || c.creative_name || c.name || c.display_name;
        if (cName) {
          pushUnique({
            id: String(c.id || `creative-${idx}`),
            name: cName,
            handle: c.handle || c.slug || cName.replace(/\s+/g, '_').toLowerCase(),
            logoUrl: c.logo_url || c.avatar_url || resolveCreativeLogo(userProfile),
            rawEntity: c,
          });
        }
      });
    }

    return items;
  }

  if (workspaceType === 'label') {
    const rawPrimaryName = String(
      userProfile?.label_company_name ||
        userProfile?.label_name ||
        userProfile?.label_metadata?.label_company_name ||
        userProfile?.label_metadata?.label_name ||
        ''
    ).trim();
    const hasValidLabelName =
      rawPrimaryName.length > 0 &&
      rawPrimaryName.toUpperCase() !== 'NEXUS LABEL HQ' &&
      rawPrimaryName.toUpperCase() !== 'NEXUS CORE RECORDS' &&
      rawPrimaryName.toUpperCase() !== 'RECORD LABEL';
    const hasValidLabelId =
      typeof userProfile?.label_id === 'string' &&
      userProfile.label_id.trim() !== '' &&
      userProfile.label_id !== userProfile.id;

    const primaryLogo = resolveLabelLogo(userProfile) || null;

    if (hasValidLabelName || hasValidLabelId) {
      const primaryName = hasValidLabelName
        ? formatCaseSensitiveEntityName(rawPrimaryName)
        : 'My Record Label';
      const primaryHandle =
        userProfile?.label_url_slug ||
        userProfile?.label_handle ||
        userProfile?.label_metadata?.label_url_slug ||
        userProfile?.label_metadata?.handle ||
        primaryName.replace(/\s+/g, '-').toLowerCase();

      pushUnique({
        id: String(
          (hasValidLabelId ? userProfile?.label_id : null) ||
            userProfile?.label_metadata?.label_id ||
            userProfile?.label_metadata?.id ||
            `label:${primaryHandle}`
        ),
        name: primaryName,
        handle: primaryHandle,
        logoUrl: primaryLogo,
        rawEntity: userProfile,
      });
    }

    if (Array.isArray(userProfile?.label_entities)) {
      userProfile.label_entities.forEach((l: any, idx: number) => {
        if (!l) return;
        const lName = l.label_company_name || l.label_name || l.name || l.display_name;
        if (lName) {
          pushUnique({
            id: String(l.id || `label-${idx}`),
            name: formatCaseSensitiveEntityName(lName),
            handle: l.handle || l.slug || lName.replace(/\s+/g, '-').toLowerCase(),
            logoUrl: l.logo_url || l.avatar_url || primaryLogo,
            rawEntity: l,
          });
        }
      });
    }

    if (Array.isArray(managedEntities)) {
      managedEntities
        .filter((e: any) => e?.category === 'label' || e?.category === 'label_distro')
        .forEach((e: any) => {
          pushUnique({
            id: String(e.id),
            name: formatCaseSensitiveEntityName(e.display_name),
            handle: e.slug,
            logoUrl: e.avatar_url || primaryLogo,
            rawEntity: e,
          });
        });
    }

    return items;
  }

  return items;
}

export interface SwipableWorkspaceEntityCardProps {
  workspaceType: WorkspaceCardType;
  entities: WorkspaceEntityItem[];
  activeEntityId?: string | null;
  isWorkspaceActive: boolean;
  onSelectEntity: (entity: WorkspaceEntityItem) => void;
  /** When true, renders the card in a locked state (e.g., Fan downgrade locked for Industry Pro). */
  isLocked?: boolean;
  /** Secondary subtitle shown when locked (e.g. "downgrade not possible"). */
  lockedSublabel?: string;
  /** Badge text shown on the right when locked (defaults to "LOCKED"). */
  lockedBadge?: string;
  /** Allows clicking a locked card (for example, to trigger a notification or registration). */
  onLockedClick?: () => void;
  /** Optional compact inline action strip docked to the bottom of the card. */
  footerSlot?: React.ReactNode;
}

export const WORKSPACE_STYLE_META: Record<
  WorkspaceCardType,
  {
    Icon: React.ComponentType<{ className?: string }>;
    typeLabel: string;
    activeBg: string;
    activeBorder: string;
    idleBg: string;
    idleBorder: string;
    accentText: string;
    dotClass: string;
    avatarBorder: string;
  }
> = {
  industry_pro: {
    Icon: Ticket,
    typeLabel: 'INDUSTRY PRO',
    activeBg: 'bg-gradient-to-r from-[#291244]/95 via-[#1b0b30]/85 to-zinc-900/95',
    activeBorder: 'border-[#a268ff]/80 shadow-[0_0_14px_rgba(162,104,255,0.28)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-[#6601BB]/40 hover:border-[#a268ff]/70',
    accentText: 'text-[#a268ff]',
    dotClass: 'bg-[#a268ff] shadow-[0_0_8px_rgba(162,104,255,0.9)]',
    avatarBorder: 'border-[#a268ff]/55',
  },
  fan_only: {
    Icon: Heart,
    typeLabel: 'FAN / SUPPORTER',
    activeBg: 'bg-gradient-to-r from-[#0d2d40]/95 via-[#0a2233]/85 to-zinc-900/95',
    activeBorder: 'border-cyan-400/80 shadow-[0_0_14px_rgba(34,211,238,0.24)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-cyan-500/35 hover:border-cyan-400/65',
    accentText: 'text-cyan-400',
    dotClass: 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]',
    avatarBorder: 'border-cyan-400/55',
  },
  band: {
    Icon: Music,
    typeLabel: 'BAND / ARTIST',
    activeBg: 'bg-gradient-to-r from-emerald-950/60 via-[#132a24]/70 to-zinc-900/90',
    activeBorder: 'border-[#00ffcc]/70 shadow-[0_0_14px_rgba(0,255,204,0.2)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-emerald-500/35 hover:border-[#00ffcc]/65',
    accentText: 'text-[#00ffcc]',
    dotClass: 'bg-[#00ffcc] shadow-[0_0_8px_rgba(0,255,204,0.85)]',
    avatarBorder: 'border-[#00ffcc]/50',
  },
  promoter: {
    Icon: Building2,
    typeLabel: 'VENUE PROMOTER',
    activeBg: 'bg-gradient-to-r from-yellow-950/55 via-amber-950/40 to-zinc-900/90',
    activeBorder: 'border-yellow-400/75 shadow-[0_0_14px_rgba(234,179,8,0.2)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-yellow-500/35 hover:border-yellow-400/65',
    accentText: 'text-yellow-400',
    dotClass: 'bg-yellow-400 shadow-[0_0_8px_rgba(234,179,8,0.85)]',
    avatarBorder: 'border-yellow-400/50',
  },
  creative: {
    Icon: Wrench,
    typeLabel: 'CREATIVE HUB',
    activeBg: 'bg-gradient-to-r from-pink-950/60 via-fuchsia-950/45 to-[#090a0f]',
    activeBorder: 'border-pink-500/80 shadow-[0_0_14px_rgba(236,72,153,0.26)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-pink-500/40 hover:border-fuchsia-400/70',
    accentText: 'text-pink-400',
    dotClass: 'bg-pink-500 shadow-[0_0_8px_rgba(236,72,153,0.9)]',
    avatarBorder: 'border-pink-400/60',
  },
  label: {
    Icon: Disc,
    typeLabel: 'RECORD LABEL',
    activeBg: 'bg-gradient-to-r from-orange-950/55 via-amber-950/45 to-zinc-900/90',
    activeBorder: 'border-orange-400/75 shadow-[0_0_14px_rgba(249,115,22,0.2)]',
    idleBg: 'bg-zinc-900/75 hover:bg-zinc-900',
    idleBorder: 'border-orange-500/35 hover:border-orange-400/65',
    accentText: 'text-orange-400',
    dotClass: 'bg-orange-400 shadow-[0_0_8px_rgba(249,115,22,0.85)]',
    avatarBorder: 'border-orange-400/50',
  },
};

export const SwipableWorkspaceEntityCard: React.FC<SwipableWorkspaceEntityCardProps> = ({
  workspaceType,
  entities,
  activeEntityId,
  isWorkspaceActive,
  onSelectEntity,
  isLocked = false,
  lockedSublabel = 'downgrade not possible',
  lockedBadge = 'LOCKED',
  onLockedClick,
  footerSlot,
}) => {
  const meta = WORKSPACE_STYLE_META[workspaceType];
  const TypeIcon = meta.Icon;
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (!activeEntityId || entities.length <= 1) return 0;
    const foundIdx = entities.findIndex(
      (e) => String(e.id).toLowerCase() === String(activeEntityId).toLowerCase()
    );
    return foundIdx >= 0 ? foundIdx : 0;
  });
  const [imgErrorMap, setImgErrorMap] = useState<Record<string, boolean>>({});
  const [fallbackIndexMap, setFallbackIndexMap] = useState<Record<string, number>>({});
  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);
  const didSwipeRef = useRef<boolean>(false);
  const lastSyncedActiveIdRef = useRef<string | undefined>(activeEntityId);
  const entityIdsKey = entities.map((e) => String(e.id || '')).join('|');

  useEffect(() => {
    if (currentIndex >= entities.length) {
      setCurrentIndex(0);
    }
  }, [entities.length, currentIndex]);

  useEffect(() => {
    if (!activeEntityId || entities.length <= 1) return;
    if (lastSyncedActiveIdRef.current === activeEntityId) return;
    lastSyncedActiveIdRef.current = activeEntityId;
    const foundIdx = entities.findIndex(
      (e) => String(e.id).toLowerCase() === String(activeEntityId).toLowerCase()
    );
    if (foundIdx >= 0) {
      setCurrentIndex(foundIdx);
    }
  }, [activeEntityId, entityIdsKey]);

  // Clear image errors and fallback index if entity logo URLs change
  const currentLogoKey = entities
    .map((e) => `${e.id}:${e.logoUrl || ''}:${(e.fallbackLogoUrls || []).join(',')}`)
    .join('|');
  useEffect(() => {
    setImgErrorMap({});
    setFallbackIndexMap({});
  }, [currentLogoKey]);

  if (!entities || entities.length === 0) return null;

  const safeIndex = Math.min(currentIndex, entities.length - 1);
  const currentEntity = entities[safeIndex];
  const hasMultiple = entities.length > 1 && !isLocked;

  const isThisEntityActive =
    !isLocked &&
    isWorkspaceActive &&
    (!hasMultiple ||
      !activeEntityId ||
      String(currentEntity.id).toLowerCase() === String(activeEntityId).toLowerCase());

  const goPrev = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCurrentIndex((prev) => (prev - 1 + entities.length) % entities.length);
  };

  const goNext = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % entities.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasMultiple) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchDeltaXRef.current = 0;
    didSwipeRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!hasMultiple || touchStartXRef.current === null) return;
    touchDeltaXRef.current = e.touches[0].clientX - touchStartXRef.current;
    if (Math.abs(touchDeltaXRef.current) > 12) {
      didSwipeRef.current = true;
    }
  };

  const handleTouchEnd = () => {
    if (!hasMultiple || touchStartXRef.current === null) return;
    const delta = touchDeltaXRef.current;
    touchStartXRef.current = null;
    touchDeltaXRef.current = 0;
    if (Math.abs(delta) >= 35) {
      if (delta < 0) {
        goNext();
      } else {
        goPrev();
      }
    }
  };

  const formattedHandle = currentEntity.handle.startsWith('@')
    ? currentEntity.handle
    : `@${currentEntity.handle}`;

  const initials =
    currentEntity.name
      .replace(/^@+/, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'W';

  const candidateLogos = [
    ...(currentEntity.logoUrl ? [currentEntity.logoUrl] : []),
    ...(currentEntity.fallbackLogoUrls || []),
  ];
  const activeLogoIdx = fallbackIndexMap[currentEntity.id] || 0;
  const activeLogoUrl = candidateLogos[activeLogoIdx] || null;
  const showImg = Boolean(activeLogoUrl && !imgErrorMap[currentEntity.id]);

  return (
    <div
      data-no-swipe-back={hasMultiple ? 'true' : undefined}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onClick={() => {
        if (isLocked) {
          onLockedClick?.();
          return;
        }
        if (didSwipeRef.current) {
          didSwipeRef.current = false;
          return;
        }
        onSelectEntity(currentEntity);
      }}
      role="button"
      tabIndex={isLocked && !onLockedClick ? -1 : 0}
      aria-disabled={isLocked && !onLockedClick ? true : undefined}
      onKeyDown={(e) => {
        if (isLocked) {
          if ((e.key === 'Enter' || e.key === ' ') && onLockedClick) {
            e.preventDefault();
            onLockedClick();
          }
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectEntity(currentEntity);
        } else if (hasMultiple && e.key === 'ArrowLeft') {
          e.preventDefault();
          goPrev();
        } else if (hasMultiple && e.key === 'ArrowRight') {
          e.preventDefault();
          goNext();
        }
      }}
      className={`w-full rounded-xl p-2.5 border transition-all duration-200 select-none group relative overflow-hidden ${
        isLocked
          ? 'bg-zinc-950/35 border-zinc-800/60 text-zinc-500 opacity-50 cursor-not-allowed'
          : isThisEntityActive
          ? `${meta.activeBg} ${meta.activeBorder} text-white cursor-pointer`
          : `${meta.idleBg} ${meta.idleBorder} text-zinc-200 cursor-pointer`
      }`}
    >
      <div className="flex items-center justify-between gap-2.5">
        {/* Left: Entity Avatar/Logo + Name & Handle */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-9 h-9 rounded-lg bg-zinc-950 border ${
              isLocked ? 'border-zinc-800 grayscale' : meta.avatarBorder
            } overflow-hidden flex items-center justify-center shrink-0 shadow-sm`}
          >
            {showImg ? (
              <img
                key={`${currentEntity.id}:${activeLogoIdx}`}
                src={activeLogoUrl!}
                alt={currentEntity.name}
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover ${isLocked ? 'grayscale opacity-70' : ''}`}
                onError={(e) => {
                  // Capture DOM node synchronously before async work (React nullifies e.currentTarget after dispatch)
                  const imgEl = e.currentTarget;
                  const failedUrl = activeLogoUrl!;
                  const entityId = currentEntity.id;
                  const nextIdx = activeLogoIdx + 1;
                  const isPersonalCard =
                    workspaceType === 'industry_pro' || workspaceType === 'fan_only';

                  const advanceOrHide = () => {
                    if (nextIdx < candidateLogos.length) {
                      setFallbackIndexMap((prev) => ({ ...prev, [entityId]: nextIdx }));
                    } else {
                      setImgErrorMap((prev) => ({ ...prev, [entityId]: true }));
                    }
                  };

                  handleImageErrorWithCache(e, failedUrl, undefined)
                    .then(async () => {
                      const currentSrc = imgEl?.getAttribute('src') || imgEl?.src || '';
                      const isInlineCachedPayload =
                        currentSrc.startsWith('data:image/') || currentSrc.startsWith('blob:');
                      if (
                        imgEl &&
                        imgEl.style.display !== 'none' &&
                        isInlineCachedPayload
                      ) {
                        return;
                      }
                      // For personal cards, also check the user-scoped IndexedDB avatar key
                      if (isPersonalCard && entityId && !entityId.includes(':')) {
                        const cachedByUserId = await getCachedProfileImage(
                          `profile_avatar_${entityId}`
                        ).catch(() => null);
                        const isInlineUserImg = Boolean(
                          cachedByUserId &&
                            (cachedByUserId.startsWith('data:image/') ||
                              cachedByUserId.startsWith('blob:'))
                        );
                        const isDistinctCleanUrl = Boolean(
                          cachedByUserId &&
                            isValidAvatarImageUrl(cachedByUserId) &&
                            !isExplicitWorkspaceAssetUrl(cachedByUserId) &&
                            cachedByUserId.split('?')[0] !== failedUrl.split('?')[0] &&
                            !candidateLogos.slice(0, nextIdx).some((u) => u.split('?')[0] === cachedByUserId.split('?')[0])
                        );
                        if (cachedByUserId && imgEl && (isInlineUserImg || isDistinctCleanUrl)) {
                          imgEl.onerror = () => {
                            imgEl.onerror = null;
                            advanceOrHide();
                          };
                          imgEl.src = cachedByUserId;
                          imgEl.style.display = 'block';
                          return;
                        }
                      }
                      advanceOrHide();
                    })
                    .catch(() => {
                      advanceOrHide();
                    });
                }}
              />
            ) : (
              <span
                className={`text-xs font-black font-mono ${
                  isLocked ? 'text-zinc-500' : meta.accentText
                }`}
              >
                {initials}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 text-left">
            <div className="flex items-center gap-1.5">
              <TypeIcon
                className={`w-3 h-3 shrink-0 ${isLocked ? 'text-zinc-500' : meta.accentText}`}
              />
              <span
                className={`text-[8.5px] font-mono font-black uppercase tracking-wider ${
                  isLocked ? 'text-zinc-500' : meta.accentText
                }`}
              >
                {meta.typeLabel}
              </span>
              {hasMultiple && (
                <span className="px-1.5 py-0.2 rounded-full bg-zinc-950/80 border border-zinc-700/80 text-[8px] font-mono font-bold text-zinc-300">
                  {safeIndex + 1}/{entities.length} • SWIPE
                </span>
              )}
            </div>
            <div
              className={`text-xs font-black tracking-tight truncate mt-0.5 transition-colors ${
                isLocked ? 'text-zinc-400' : 'text-white group-hover:text-teal-200'
              }`}
            >
              {currentEntity.name}
            </div>
            <div
              className={`text-[9px] font-mono truncate leading-none mt-0.5 ${
                isLocked ? 'text-zinc-500' : 'text-zinc-400'
              }`}
            >
              {isLocked
                ? `${formattedHandle} • ${lockedSublabel}`
                : `${formattedHandle} • ${
                    isThisEntityActive ? 'Active Environment' : 'Tap to Switch'
                  }`}
            </div>
          </div>
        </div>

        {/* Right: Swipe Controls (if multiple) + Active Dot / Switch Arrow / Lock */}
        <div className="flex items-center gap-1 shrink-0">
          {hasMultiple && (
            <div className="flex items-center gap-0.5 mr-0.5">
              <button
                type="button"
                onClick={goPrev}
                title="Previous workspace"
                aria-label="Previous workspace"
                className="w-5 h-5 rounded-md bg-zinc-950/80 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={goNext}
                title="Next workspace"
                aria-label="Next workspace"
                className="w-5 h-5 rounded-md bg-zinc-950/80 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}

          {isLocked ? (
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-900/90 border border-zinc-800 shrink-0">
              <Lock className="w-2.5 h-2.5 text-zinc-500" />
              <span className="text-[7.5px] font-mono font-bold uppercase tracking-wider text-zinc-500">
                {lockedBadge}
              </span>
            </div>
          ) : isThisEntityActive ? (
            <div className={`w-2 h-2 rounded-full ${meta.dotClass} shrink-0`} />
          ) : (
            <div className="w-6 h-6 rounded-full bg-zinc-950/70 group-hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center transition-colors">
              <ArrowRight className="w-3 h-3 text-zinc-400 group-hover:text-white" />
            </div>
          )}
        </div>
      </div>

      {/* Pagination Dots when user has multiple entities of the same workspace type */}
      {hasMultiple && (
        <div className="flex items-center justify-center gap-1.5 mt-2 pt-1.5 border-t border-zinc-800/60">
          {entities.map((ent, idx) => (
            <button
              key={`dot-${ent.id}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCurrentIndex(idx);
              }}
              aria-label={`View ${ent.name}`}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === safeIndex ? `w-4 ${meta.dotClass}` : 'w-1.5 bg-zinc-700 hover:bg-zinc-500'
              }`}
            />
          ))}
        </div>
      )}
      {/* Optional docked inline controls (e.g. Band Member / Tour Manager toggle & Add Band) */}
      {footerSlot && (
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className={`mt-2.5 pt-2 border-t ${
            isWorkspaceActive && workspaceType === 'band'
              ? 'border-emerald-500/20'
              : 'border-zinc-800/70'
          }`}
        >
          {footerSlot}
        </div>
      )}
    </div>
  );
};

export default SwipableWorkspaceEntityCard;
