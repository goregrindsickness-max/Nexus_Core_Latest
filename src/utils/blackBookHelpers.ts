import { Band } from '../types';
import { haversineMiles } from './showDisplayUtils';

export const BLACK_BOOK_PAGE_SIZE = 20;

export type BlackBookSortMode = 'genre_match' | 'nearest' | 'alpha';

export interface GenreFitResult {
  score: number | null;
  label: string;
  tier: 'high' | 'medium' | 'low' | 'verified';
  hasMetadata: boolean;
  matchedTerms: string[];
}

export interface PaginatedBlackBookResult<T> {
  visibleItems: T[];
  totalCount: number;
  shownCount: number;
  hasMoreLocal: boolean;
  remainingCount: number;
}

export interface VenueContactAction {
  type: 'email' | 'phone';
  value: string;
  href: string;
  label: string;
}

const GENERIC_CATEGORY_LABELS = new Set([
  'venue',
  'venues',
  'stage',
  'stages',
  'live stage',
  'studio',
  'studios',
  'rehearsal',
  'rehearsal space',
  'other',
  'landmark',
  'blackbook',
  'musicbrainz',
  'openstreetmap',
  'usersubmission',
]);

const BOILERPLATE_INTEL_PREFIXES = [
  'gps:',
  'verified place directory',
  'verified place.',
  'community submitted place',
  'discovered via openstreetmap',
];

const GENRE_FAMILIES: Record<string, string[]> = {
  metal: [
    'metal',
    'heavy metal',
    'death metal',
    'black metal',
    'thrash',
    'thrash metal',
    'doom',
    'doom metal',
    'sludge',
    'grindcore',
    'deathcore',
    'metalcore',
    'progressive metal',
    'prog metal',
    'power metal',
    'groove metal',
    'nu metal',
    'nu-metal',
    'djent',
    'extreme',
    'heavy',
  ],
  hardcore_punk: [
    'hardcore',
    'punk',
    'post-hardcore',
    'post hardcore',
    'crust',
    'd-beat',
    'pop punk',
    'skate punk',
    'screamo',
    'emo',
    'diy',
    'underground',
  ],
  rock_indie: [
    'rock',
    'alt-rock',
    'alt rock',
    'alternative',
    'indie',
    'indie rock',
    'shoegaze',
    'post-rock',
    'post rock',
    'garage',
    'grunge',
    'stoner',
    'psychedelic',
    'psych',
    'prog',
  ],
  electronic: [
    'electronic',
    'edm',
    'synth',
    'synthwave',
    'darkwave',
    'industrial',
    'ebm',
    'techno',
    'house',
    'dubstep',
    'dnb',
    'drum and bass',
    'ambient',
    'electro',
  ],
  hiphop_rnb: [
    'hip hop',
    'hip-hop',
    'rap',
    'trap',
    'r&b',
    'rnb',
    'soul',
    'funk',
    'boom bap',
  ],
  roots_jazz: [
    'jazz',
    'blues',
    'country',
    'americana',
    'folk',
    'bluegrass',
    'acoustic',
    'singer-songwriter',
    'roots',
  ],
  pop_latin: [
    'pop',
    'synthpop',
    'dance',
    'reggae',
    'ska',
    'latin',
    'afrobeat',
  ],
};

const ALL_KNOWN_GENRE_PHRASES = Array.from(
  new Set(Object.values(GENRE_FAMILIES).flat())
).sort((a, b) => b.length - a.length);

function splitGenreTerms(raw: unknown): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const terms: string[] = [];

  for (const item of items) {
    if (typeof item !== 'string') continue;
    const parts = item
      .toLowerCase()
      .split(/[,/|;&•·\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && !GENERIC_CATEGORY_LABELS.has(s));

    for (const part of parts) {
      terms.push(part);
      // Also push individual words for compound tags like "brutal death metal"
      const words = part
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3);
      for (const word of words) {
        if (!terms.includes(word)) terms.push(word);
      }
    }
  }

  return Array.from(new Set(terms));
}

function extractGenreKeywordsFromFreeText(rawText: string): string[] {
  const lower = rawText.toLowerCase();
  const found: string[] = [];
  for (const phrase of ALL_KNOWN_GENRE_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (regex.test(lower)) {
      found.push(phrase);
    }
  }
  return Array.from(new Set(found));
}

function getFamiliesForTerms(terms: string[]): Set<string> {
  const matchedFamilies = new Set<string>();
  for (const [family, keywords] of Object.entries(GENRE_FAMILIES)) {
    for (const term of terms) {
      if (
        keywords.some(
          (kw) => term === kw || term.includes(kw) || kw.includes(term)
        )
      ) {
        matchedFamilies.add(family);
      }
    }
  }
  return matchedFamilies;
}

function collectBandGenreTerms(
  activeBand?: Pick<Band, 'genre' | 'micro_genres'> | null
): string[] {
  if (!activeBand) return [];
  const primary = splitGenreTerms(activeBand.genre);
  const micro = splitGenreTerms(activeBand.micro_genres);
  return Array.from(new Set([...primary, ...micro]));
}

function collectVenueGenreTerms(venue: any): string[] {
  if (!venue) return [];

  const explicitTerms = [
    ...splitGenreTerms(venue.genre),
    ...splitGenreTerms(venue.genres),
    ...splitGenreTerms(venue.genre_tags),
    ...splitGenreTerms(venue.music_genres),
    ...splitGenreTerms(venue.tags),
    ...splitGenreTerms(venue.category),
  ];

  const intelRaw = Array.isArray(venue.intelEntries)
    ? venue.intelEntries
    : Array.isArray(venue.intel_entries)
      ? venue.intel_entries
      : [];

  const meaningfulIntel = intelRaw
    .filter((entry: unknown): entry is string => typeof entry === 'string')
    .filter((entry: string) => {
      const lower = entry.trim().toLowerCase();
      if (!lower) return false;
      return !BOILERPLATE_INTEL_PREFIXES.some((prefix) => lower.startsWith(prefix));
    });

  const freeText = [
    venue.sound_specs,
    venue.notes,
    venue.load_in_notes,
    ...meaningfulIntel,
  ]
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .join(' ');

  const textKeywords = freeText ? extractGenreKeywordsFromFreeText(freeText) : [];

  return Array.from(new Set([...explicitTerms, ...textKeywords]));
}

export function computeVenueGenreFit(
  venue: any,
  activeBand?: Pick<Band, 'genre' | 'micro_genres'> | null
): GenreFitResult {
  const bandTerms = collectBandGenreTerms(activeBand);
  const venueTerms = collectVenueGenreTerms(venue);

  // If the user explicitly curated a custom fit score for this venue via Edit modal, honor it
  if (venue?.genre_fit_verified === true && typeof venue?.genreFit === 'number' && Number.isFinite(venue.genreFit)) {
    const score = Math.max(0, Math.min(100, Math.round(venue.genreFit)));
    return {
      score,
      label: `${score}% FIT`,
      tier: score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low',
      hasMetadata: true,
      matchedTerms: [],
    };
  }

  // Without both band genres and genuine venue genre metadata, avoid fake repeated 85% badges
  if (bandTerms.length === 0 || venueTerms.length === 0) {
    return {
      score: null,
      label: 'VERIFIED HUB',
      tier: 'verified',
      hasMetadata: false,
      matchedTerms: [],
    };
  }

  const exactMatches: string[] = [];
  for (const bt of bandTerms) {
    if (
      venueTerms.some(
        (vt) => vt === bt || (bt.length >= 4 && vt.includes(bt)) || (vt.length >= 4 && bt.includes(vt))
      )
    ) {
      exactMatches.push(bt);
    }
  }

  const bandFamilies = getFamiliesForTerms(bandTerms);
  const venueFamilies = getFamiliesForTerms(venueTerms);
  const sharedFamilies = Array.from(bandFamilies).filter((f) => venueFamilies.has(f));

  // Related heavy-adjacent crossover (metal <-> hardcore_punk, rock_indie <-> hardcore_punk)
  const hasAdjacentCrossover =
    (bandFamilies.has('metal') && venueFamilies.has('hardcore_punk')) ||
    (bandFamilies.has('hardcore_punk') && venueFamilies.has('metal')) ||
    (bandFamilies.has('rock_indie') && venueFamilies.has('hardcore_punk')) ||
    (bandFamilies.has('hardcore_punk') && venueFamilies.has('rock_indie'));

  let score: number;
  if (exactMatches.length >= 2) {
    score = Math.min(98, 88 + exactMatches.length * 3);
  } else if (exactMatches.length === 1) {
    score = sharedFamilies.length > 0 ? 86 : 82;
  } else if (sharedFamilies.length > 0) {
    score = Math.min(84, 72 + sharedFamilies.length * 6);
  } else if (hasAdjacentCrossover) {
    score = 68;
  } else {
    score = 44;
  }

  return {
    score,
    label: `${score}% FIT`,
    tier: score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low',
    hasMetadata: true,
    matchedTerms: exactMatches,
  };
}

export function getVenueDistanceMiles(
  venue: any,
  anchor?: { lat: number; lng: number } | null
): number | null {
  if (typeof venue?.distanceMiles === 'number' && Number.isFinite(venue.distanceMiles)) {
    return venue.distanceMiles;
  }
  if (!anchor || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lng)) {
    return null;
  }
  const lat = typeof venue?.lat === 'number' ? venue.lat : Number(venue?.lat);
  const lng = typeof venue?.lng === 'number' ? venue.lng : Number(venue?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }
  return haversineMiles(anchor, { lat, lng });
}

export function sortBlackBookVenues<T extends Record<string, any>>(
  venues: T[],
  sortBy: BlackBookSortMode,
  activeBand?: Pick<Band, 'genre' | 'micro_genres'> | null,
  anchor?: { lat: number; lng: number } | null
): T[] {
  const list = [...venues];

  if (sortBy === 'alpha') {
    return list.sort((a, b) => {
      const nameCmp = String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
        sensitivity: 'base',
      });
      if (nameCmp !== 0) return nameCmp;
      return String(a?.city || '').localeCompare(String(b?.city || ''), undefined, {
        sensitivity: 'base',
      });
    });
  }

  if (sortBy === 'nearest') {
    return list.sort((a, b) => {
      const distA = getVenueDistanceMiles(a, anchor);
      const distB = getVenueDistanceMiles(b, anchor);
      if (distA !== null && distB !== null) {
        if (distA !== distB) return distA - distB;
      } else if (distA !== null) {
        return -1;
      } else if (distB !== null) {
        return 1;
      }
      return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
        sensitivity: 'base',
      });
    });
  }

  // Default: 'genre_match'
  return list.sort((a, b) => {
    const fitA = computeVenueGenreFit(a, activeBand);
    const fitB = computeVenueGenreFit(b, activeBand);
    const scoreA = fitA.score ?? -1;
    const scoreB = fitB.score ?? -1;
    if (scoreA !== scoreB) return scoreB - scoreA;

    const standbyA = a?.is_standby_open ? 1 : 0;
    const standbyB = b?.is_standby_open ? 1 : 0;
    if (standbyA !== standbyB) return standbyB - standbyA;

    const ratingA = Number(a?.payoutRating ?? a?.payout_rating ?? 0);
    const ratingB = Number(b?.payoutRating ?? b?.payout_rating ?? 0);
    if (ratingA !== ratingB) return ratingB - ratingA;

    return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, {
      sensitivity: 'base',
    });
  });
}

export function paginateBlackBookItems<T>(
  items: T[],
  visibleCount: number
): PaginatedBlackBookResult<T> {
  const safeCount = Math.max(BLACK_BOOK_PAGE_SIZE, visibleCount);
  const totalCount = items.length;
  const visibleItems = items.slice(0, safeCount);
  const shownCount = visibleItems.length;
  const remainingCount = Math.max(0, totalCount - shownCount);
  return {
    visibleItems,
    totalCount,
    shownCount,
    hasMoreLocal: remainingCount > 0,
    remainingCount,
  };
}

export function buildVenueGoogleMapsUrl(venue: any): string | null {
  if (!venue) return null;
  const lat = typeof venue.lat === 'number' ? venue.lat : Number(venue.lat);
  const lng = typeof venue.lng === 'number' ? venue.lng : Number(venue.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const address = venue.address || venue.full_address || venue.fullAddress || '';
  const state = venue.state || venue.state_province || '';
  const query = [venue.name, address, venue.city, state, venue.country]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join(', ');
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildVenueContactAction(
  venue: any,
  resolvedBuyer?: { email?: string | null } | null
): VenueContactAction | null {
  const email = String(
    venue?.booking_email || venue?.email || resolvedBuyer?.email || ''
  ).trim();
  if (email && email.includes('@')) {
    return {
      type: 'email',
      value: email,
      href: `mailto:${email}`,
      label: 'Contact',
    };
  }
  const phone = String(venue?.phone || venue?.contactPhone || '').trim();
  if (phone) {
    const cleaned = phone.replace(/[^\d+]/g, '');
    if (cleaned.length >= 7) {
      return {
        type: 'phone',
        value: phone,
        href: `tel:${cleaned}`,
        label: 'Call',
      };
    }
  }
  return null;
}

export interface VenueOperationalStatusResult {
  key: 'active' | 'temp_closed' | 'closed' | 'unverified';
  label: 'Active' | 'Temp Closed' | 'Closed' | 'Unverified';
}

export interface VenueContactFreshnessResult {
  status: 'fresh' | 'stale' | 'unverified';
  label: 'Verified' | 'Stale >6mo' | 'Unverified contact';
  daysSinceVerified: number | null;
}

export interface VenueSocialLinkItem {
  platform: 'instagram' | 'linktree' | 'facebook' | 'bandcamp' | 'x' | 'tiktok' | 'youtube' | 'website' | 'social';
  label: string;
  url: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const CONTACT_FRESHNESS_MAX_DAYS = 180;
export const RECENT_SHOW_PROOF_MAX_DAYS = 730;

export function getVenueOperationalStatus(
  venue: any,
  nowMs: number = Date.now()
): VenueOperationalStatusResult {
  const raw = String(venue?.operational_status ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (raw === 'closed' || raw === 'permanently_closed' || raw === 'permanent_closed') {
    return { key: 'closed', label: 'Closed' };
  }
  if (raw === 'temp_closed' || raw === 'temporarily_closed' || raw === 'temporary_closed') {
    return { key: 'temp_closed', label: 'Temp Closed' };
  }
  if (raw === 'open' || raw === 'active') {
    return { key: 'active', label: 'Active' };
  }

  const lastShowRaw = venue?.last_show_at;
  if (typeof lastShowRaw === 'string' && lastShowRaw.trim().length > 0) {
    const parsed = Date.parse(lastShowRaw);
    if (Number.isFinite(parsed)) {
      const diffDays = (nowMs - parsed) / DAY_MS;
      if (diffDays <= RECENT_SHOW_PROOF_MAX_DAYS && diffDays >= -365) {
        return { key: 'active', label: 'Active' };
      }
    }
  }

  return { key: 'unverified', label: 'Unverified' };
}

export function formatVenueAgePolicy(agePolicy: unknown): string | null {
  if (typeof agePolicy !== 'string') return null;
  const trimmed = agePolicy.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/[\s_-]+/g, '');
  if (normalized === 'allages' || normalized === 'aa') return 'All Ages';
  if (normalized === '18+' || normalized === '18plus' || normalized === '18') return '18+';
  if (normalized === '21+' || normalized === '21plus' || normalized === '21') return '21+';
  return trimmed.length <= 16 ? trimmed : null;
}

export function getVenueContactFreshness(
  venue: any,
  nowMs: number = Date.now(),
  hasResolvedContact: boolean = false
): VenueContactFreshnessResult | null {
  const hasContactField = Boolean(
    hasResolvedContact ||
      String(venue?.booking_email ?? '').trim() ||
      String(venue?.email ?? '').trim() ||
      String(venue?.contactEmail ?? '').trim() ||
      String(venue?.phone ?? '').trim() ||
      String(venue?.contactPhone ?? '').trim() ||
      String(venue?.booking_form_url ?? '').trim() ||
      String(venue?.talent_buyer ?? '').trim() ||
      String(venue?.buyers ?? '').trim() ||
      String(venue?.contactName ?? '').trim()
  );

  if (!hasContactField) return null;

  const verifiedRaw = venue?.contact_verified_at;
  if (typeof verifiedRaw !== 'string' || !verifiedRaw.trim()) {
    return { status: 'unverified', label: 'Unverified contact', daysSinceVerified: null };
  }

  const parsed = Date.parse(verifiedRaw);
  if (!Number.isFinite(parsed)) {
    return { status: 'unverified', label: 'Unverified contact', daysSinceVerified: null };
  }

  const daysSince = Math.max(0, Math.floor((nowMs - parsed) / DAY_MS));
  if (daysSince <= CONTACT_FRESHNESS_MAX_DAYS) {
    return { status: 'fresh', label: 'Verified', daysSinceVerified: daysSince };
  }
  return { status: 'stale', label: 'Stale >6mo', daysSinceVerified: daysSince };
}

export function normalizeSafeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  let candidate = trimmed;

  if (hasScheme) {
    if (!/^https?:\/\//i.test(trimmed)) return null;
  } else {
    if (!trimmed.includes('.') || /\s/.test(trimmed)) return null;
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function classifySocialPlatform(
  url: string,
  hintKey?: string
): Pick<VenueSocialLinkItem, 'platform' | 'label'> {
  const hay = `${hintKey || ''} ${url}`.toLowerCase();
  if (hay.includes('instagram.com') || hintKey?.toLowerCase() === 'instagram' || hintKey?.toLowerCase() === 'ig') {
    return { platform: 'instagram', label: 'IG' };
  }
  if (hay.includes('linktr.ee') || hintKey?.toLowerCase() === 'linktree') {
    return { platform: 'linktree', label: 'Linktree' };
  }
  if (hay.includes('facebook.com') || hay.includes('fb.com') || hintKey?.toLowerCase() === 'facebook' || hintKey?.toLowerCase() === 'fb') {
    return { platform: 'facebook', label: 'FB' };
  }
  if (hay.includes('bandcamp.com') || hintKey?.toLowerCase() === 'bandcamp') {
    return { platform: 'bandcamp', label: 'Bandcamp' };
  }
  if (hay.includes('twitter.com') || hay.includes('x.com') || hintKey?.toLowerCase() === 'twitter' || hintKey?.toLowerCase() === 'x') {
    return { platform: 'x', label: 'X' };
  }
  if (hay.includes('tiktok.com') || hintKey?.toLowerCase() === 'tiktok') {
    return { platform: 'tiktok', label: 'TikTok' };
  }
  if (hay.includes('youtube.com') || hay.includes('youtu.be') || hintKey?.toLowerCase() === 'youtube') {
    return { platform: 'youtube', label: 'YouTube' };
  }
  if (hintKey?.toLowerCase() === 'website') {
    return { platform: 'website', label: 'Web' };
  }
  return { platform: 'social', label: hintKey ? hintKey.slice(0, 12) : 'Social' };
}

export function extractVenueSocialLinks(socialLinks: unknown): VenueSocialLinkItem[] {
  if (!socialLinks) return [];

  let parsed: unknown = socialLinks;
  if (typeof socialLinks === 'string') {
    const trimmed = socialLinks.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        const single = normalizeSafeExternalUrl(trimmed);
        return single ? [{ ...classifySocialPlatform(single), url: single }] : [];
      }
    } else {
      const single = normalizeSafeExternalUrl(trimmed);
      return single ? [{ ...classifySocialPlatform(single), url: single }] : [];
    }
  }

  const results: VenueSocialLinkItem[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      const safe = normalizeSafeExternalUrl(entry);
      if (!safe || seenUrls.has(safe)) continue;
      seenUrls.add(safe);
      results.push({ ...classifySocialPlatform(safe), url: safe });
    }
    return results;
  }

  if (parsed && typeof parsed === 'object') {
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const safe = normalizeSafeExternalUrl(value);
      if (!safe || seenUrls.has(safe)) continue;
      seenUrls.add(safe);
      results.push({ ...classifySocialPlatform(safe, key), url: safe });
    }
  }

  return results;
}

export { isVenueClaimedOrLocked } from '../services/blackBookBackfillService';
import { isVenueClaimedOrLocked as checkVenueClaimedOrLocked } from '../services/blackBookBackfillService';

export interface BlackBookEditActor {
  userId?: string | null;
  isAdmin?: boolean;
  ownedEntityIds?: string[] | Set<string>;
}

export interface BlackBookEditPermissionResult {
  allowed: boolean;
  isLocked: boolean;
  reason: 'unlocked_community' | 'owner_or_admin' | 'claimed_locked';
}

function normalizeOwnerIdentifier(raw?: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^(user|band|promoter|creative|label|festival|venue):/i, '')
    .toLowerCase();
}

/**
 * Enforces Black Book community-edit vs. claimed/locked permissions:
 * - Unlocked / unclaimed stubs: community additions & edits are allowed.
 * - Claimed / locked cards (`is_locked`, `locked_by`, `claimed_by`, `claimed_by_user_id`,
 *   `claim_status` = 'claimed'|'verified', or `status` = 'claimed'): only the claiming owner
 *   (or an admin) may edit or delete; non-owners are blocked.
 */
export function canUserEditBlackBookVenue(
  venue: any,
  actor?: BlackBookEditActor | null
): BlackBookEditPermissionResult {
  const locked = checkVenueClaimedOrLocked(venue);
  if (!locked) {
    return {
      allowed: true,
      isLocked: false,
      reason: 'unlocked_community',
    };
  }

  if (actor?.isAdmin) {
    return {
      allowed: true,
      isLocked: true,
      reason: 'owner_or_admin',
    };
  }

  const actorIds = new Set<string>();
  const cleanUserId = normalizeOwnerIdentifier(actor?.userId);
  if (cleanUserId) actorIds.add(cleanUserId);

  if (actor?.ownedEntityIds) {
    const iterable =
      actor.ownedEntityIds instanceof Set
        ? Array.from(actor.ownedEntityIds)
        : Array.isArray(actor.ownedEntityIds)
          ? actor.ownedEntityIds
          : [];
    for (const id of iterable) {
      const clean = normalizeOwnerIdentifier(id);
      if (clean) actorIds.add(clean);
    }
  }

  if (actorIds.size > 0 && venue && typeof venue === 'object') {
    const venueOwnerCandidates = [
      venue.claimed_by,
      venue.claimed_by_user_id,
      venue.locked_by,
      venue.promoter_id,
    ];
    for (const candidate of venueOwnerCandidates) {
      const cleanCandidate = normalizeOwnerIdentifier(candidate);
      if (cleanCandidate && actorIds.has(cleanCandidate)) {
        return {
          allowed: true,
          isLocked: true,
          reason: 'owner_or_admin',
        };
      }
    }
  }

  return {
    allowed: false,
    isLocked: true,
    reason: 'claimed_locked',
  };
}


