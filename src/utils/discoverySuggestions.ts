export type NormalizedEntityType =
  | 'band'
  | 'label'
  | 'promoter'
  | 'venue'
  | 'creative'
  | 'fan'
  | 'other';

export interface DiscoverySuggestionEntity {
  id: string;
  raw_id?: string;
  band_id?: string;
  user_id?: string;
  name: string;
  brand_name?: string;
  category?: string;
  type?: string;
  account_type?: string;
  portalRole?: string;
  role?: string;
  genre?: string;
  genres?: string[] | string;
  micro_genres?: string[] | string;
  subgenres?: string[] | string;
  location?: string;
  city?: string;
  state?: string;
  state_province?: string;
  country?: string;
  avatar?: string;
  avatar_url?: string;
  logo_url?: string;
  image?: string;
  created_at?: string | number | Date | null;
  isBandProfile?: boolean;
  isRealBand?: boolean;
  is_seeded?: boolean;
  is_community_archive?: boolean;
  is_provisional?: boolean;
  verification_status?: string;
  is_verified?: boolean;
  followed?: boolean;
  [key: string]: any;
}

export const NEW_TO_SCENE_WINDOW_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ENTITY_ID_PREFIX_RE =
  /^(?:db-band-|db-p-band-|db-p-c-|db-p-|db-c-|db-l-|db-pr-|real-b-|real-p-band-|real-p-c-|real-p-|p-band-|band-|user-|creative-|label-|promoter-|venue-|target-|profile-)/i;

export interface EntityAccentMeta {
  type: NormalizedEntityType;
  label: string;
  hex: string;
  textClass: string;
  badgeClass: string;
  borderClass: string;
}

export const ENTITY_TYPE_ACCENTS: Record<NormalizedEntityType, EntityAccentMeta> = {
  band: {
    type: 'band',
    label: 'Band',
    hex: '#10b981',
    textClass: 'text-emerald-300',
    badgeClass: 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300',
    borderClass: 'border-emerald-500/40',
  },
  label: {
    type: 'label',
    label: 'Label',
    hex: '#f97316',
    textClass: 'text-orange-300',
    badgeClass: 'bg-orange-500/12 border-orange-500/35 text-orange-300',
    borderClass: 'border-orange-500/40',
  },
  promoter: {
    type: 'promoter',
    label: 'Promoter',
    hex: '#f59e0b',
    textClass: 'text-amber-300',
    badgeClass: 'bg-amber-500/12 border-amber-500/35 text-amber-300',
    borderClass: 'border-amber-500/40',
  },
  venue: {
    type: 'venue',
    label: 'Venue',
    hex: '#f59e0b',
    textClass: 'text-amber-300',
    badgeClass: 'bg-amber-500/12 border-amber-500/35 text-amber-300',
    borderClass: 'border-amber-500/40',
  },
  creative: {
    type: 'creative',
    label: 'Creative',
    hex: '#ec4899',
    textClass: 'text-pink-300',
    badgeClass: 'bg-pink-500/12 border-pink-500/35 text-pink-300',
    borderClass: 'border-pink-500/40',
  },
  fan: {
    type: 'fan',
    label: 'Fan',
    hex: '#06b6d4',
    textClass: 'text-cyan-300',
    badgeClass: 'bg-cyan-500/12 border-cyan-500/35 text-cyan-300',
    borderClass: 'border-cyan-500/40',
  },
  other: {
    type: 'other',
    label: 'Industry Pro',
    hex: '#a855f7',
    textClass: 'text-purple-300',
    badgeClass: 'bg-purple-500/12 border-purple-500/35 text-purple-300',
    borderClass: 'border-purple-500/40',
  },
};

export interface WorkspaceChipAccent {
  hex: string;
  activeClass: string;
  badgeClass: string;
}

export function resolveDiscoveryWorkspaceAccent(
  portalRole?: string,
  activeWorkspace?: string
): WorkspaceChipAccent {
  const role = String(portalRole || '').toLowerCase().trim();
  const ws = String(activeWorkspace || '').toLowerCase().trim();
  const effective = role && role !== 'industry_pro' ? role : ws || role || 'industry_pro';

  if (effective === 'band' || effective === 'bands') {
    return {
      hex: '#10b981',
      activeClass: 'bg-emerald-500/18 text-emerald-200 border-emerald-400/75 shadow-[0_0_12px_rgba(16,185,129,0.2)]',
      badgeClass: 'bg-emerald-500/20 text-emerald-200',
    };
  }
  if (effective === 'label' || effective === 'labels') {
    return {
      hex: '#f97316',
      activeClass: 'bg-orange-500/18 text-orange-200 border-orange-400/75 shadow-[0_0_12px_rgba(249,115,22,0.2)]',
      badgeClass: 'bg-orange-500/20 text-orange-200',
    };
  }
  if (effective === 'promoter' || effective === 'venue' || effective === 'venues') {
    return {
      hex: '#f59e0b',
      activeClass: 'bg-amber-500/18 text-amber-200 border-amber-400/75 shadow-[0_0_12px_rgba(245,158,11,0.2)]',
      badgeClass: 'bg-amber-500/20 text-amber-200',
    };
  }
  if (effective === 'creative' || effective === 'creatives') {
    return {
      hex: '#ec4899',
      activeClass: 'bg-pink-500/18 text-pink-200 border-pink-400/75 shadow-[0_0_12px_rgba(236,72,153,0.2)]',
      badgeClass: 'bg-pink-500/20 text-pink-200',
    };
  }
  if (effective === 'fan' || effective === 'fan_only' || effective === 'fans') {
    return {
      hex: '#06b6d4',
      activeClass: 'bg-cyan-500/18 text-cyan-200 border-cyan-400/75 shadow-[0_0_12px_rgba(6,182,212,0.2)]',
      badgeClass: 'bg-cyan-500/20 text-cyan-200',
    };
  }
  return {
    hex: '#a855f7',
    activeClass: 'bg-purple-500/18 text-purple-200 border-purple-400/75 shadow-[0_0_12px_rgba(168,85,247,0.22)]',
    badgeClass: 'bg-purple-500/20 text-purple-200',
  };
}

export function normalizeEntityType(entity?: DiscoverySuggestionEntity | null): NormalizedEntityType {
  if (!entity || typeof entity !== 'object') return 'other';

  const cat = String(entity.category || '').toLowerCase().trim();
  const type = String(entity.type || '').toLowerCase().trim();
  const portal = String(entity.portalRole || '').toLowerCase().trim();
  const acct = String(entity.account_type || '').toLowerCase().trim();
  const role = String(entity.role || '').toLowerCase().trim();

  if (
    entity.isBandProfile ||
    entity.isRealBand ||
    cat === 'bands' ||
    cat === 'band' ||
    type === 'band' ||
    portal === 'band' ||
    acct === 'band' ||
    role.includes('band')
  ) {
    return 'band';
  }

  if (
    cat === 'labels' ||
    cat === 'label' ||
    type === 'label' ||
    portal === 'label' ||
    acct === 'label' ||
    role.includes('label')
  ) {
    return 'label';
  }

  if (
    cat === 'creatives' ||
    cat === 'creative' ||
    type === 'creative' ||
    portal === 'creative' ||
    acct === 'creative' ||
    role.includes('creative')
  ) {
    return 'creative';
  }

  if (type === 'venue' || acct === 'venue' || (role.includes('venue') && !role.includes('promoter'))) {
    return 'venue';
  }

  if (
    cat === 'venues' ||
    cat === 'promoters' ||
    cat === 'promoter' ||
    type === 'promoter' ||
    portal === 'promoter' ||
    acct === 'promoter' ||
    role.includes('promoter') ||
    role.includes('venue')
  ) {
    return 'promoter';
  }

  if (
    cat === 'fans' ||
    cat === 'fan' ||
    type === 'fan' ||
    portal === 'fan' ||
    portal === 'fan_only' ||
    acct === 'fan' ||
    acct === 'fan_only' ||
    role.includes('fan') ||
    role.includes('listener')
  ) {
    return 'fan';
  }

  return 'other';
}

export function getEntityAccentMeta(entity?: DiscoverySuggestionEntity | null): EntityAccentMeta {
  return ENTITY_TYPE_ACCENTS[normalizeEntityType(entity)] || ENTITY_TYPE_ACCENTS.other;
}

export function isEligibleForPostFollowSuggestions(
  entity?: DiscoverySuggestionEntity | null
): boolean {
  const type = normalizeEntityType(entity);
  return (
    type === 'band' ||
    type === 'label' ||
    type === 'promoter' ||
    type === 'venue' ||
    type === 'creative'
  );
}

function normalizeIdToken(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const lower = raw.trim().toLowerCase();
  if (!lower) return [];
  const out = [lower];
  if (ENTITY_ID_PREFIX_RE.test(lower)) {
    const stripped = lower.replace(ENTITY_ID_PREFIX_RE, '').trim();
    if (stripped && stripped !== lower) out.push(stripped);
  }
  return out;
}

export function getEntityMatchKeys(entity?: DiscoverySuggestionEntity | null): Set<string> {
  const keys = new Set<string>();
  if (!entity || typeof entity !== 'object') return keys;

  for (const field of [entity.id, entity.raw_id, entity.band_id]) {
    for (const token of normalizeIdToken(field)) {
      keys.add(token);
    }
  }
  return keys;
}

function normalizeFollowedIds(
  alreadyFollowedIds?: Iterable<string> | Record<string, boolean> | null
): Set<string> {
  const followed = new Set<string>();
  if (!alreadyFollowedIds) return followed;

  if (typeof (alreadyFollowedIds as Iterable<string>)[Symbol.iterator] === 'function') {
    for (const raw of alreadyFollowedIds as Iterable<string>) {
      for (const token of normalizeIdToken(raw)) {
        followed.add(token);
      }
    }
    return followed;
  }

  if (typeof alreadyFollowedIds === 'object') {
    for (const [k, v] of Object.entries(alreadyFollowedIds)) {
      if (v) {
        for (const token of normalizeIdToken(k)) {
          followed.add(token);
        }
      }
    }
  }

  return followed;
}

export function extractGenreTokens(entity?: DiscoverySuggestionEntity | null): string[] {
  if (!entity || typeof entity !== 'object') return [];
  const rawValues: string[] = [];

  const collect = (val: unknown) => {
    if (!val) return;
    if (Array.isArray(val)) {
      val.forEach(collect);
      return;
    }
    if (typeof val === 'string') {
      val
        .split(/[/,•|&;]+/)
        .map((part) => part.trim().toLowerCase())
        .filter((part) => part.length > 1)
        .forEach((part) => rawValues.push(part));
    }
  };

  collect(entity.subgenres);
  collect(entity.micro_genres);
  collect(entity.genres);
  collect(entity.genre);

  return Array.from(new Set(rawValues));
}

export function getPrimaryGenreTag(entity?: DiscoverySuggestionEntity | null): string {
  if (!entity || typeof entity !== 'object') return '';
  const collectFirst = (val: unknown): string => {
    if (!val) return '';
    if (Array.isArray(val)) {
      for (const item of val) {
        const hit = collectFirst(item);
        if (hit) return hit;
      }
      return '';
    }
    if (typeof val === 'string') {
      const first = val
        .split(/[/,•|;]+/)
        .map((s) => s.trim())
        .find(Boolean);
      return first || '';
    }
    return '';
  };

  return (
    collectFirst(entity.subgenres) ||
    collectFirst(entity.micro_genres) ||
    collectFirst(entity.genres) ||
    collectFirst(entity.genre)
  );
}

const US_STATE_ABBR_TO_NAME: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california',
  co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia',
  hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
  ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri',
  mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
  nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio',
  ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont',
  va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};

function normalizeStateToken(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  return US_STATE_ABBR_TO_NAME[clean] || clean;
}

export interface ExtractedLocation {
  cities: Set<string>;
  states: Set<string>;
  countries: Set<string>;
}

export function extractLocationTokens(entity?: DiscoverySuggestionEntity | null): ExtractedLocation {
  const cities = new Set<string>();
  const states = new Set<string>();
  const countries = new Set<string>();

  if (!entity || typeof entity !== 'object') {
    return { cities, states, countries };
  }

  if (typeof entity.city === 'string' && entity.city.trim()) {
    cities.add(entity.city.trim().toLowerCase());
  }
  const explicitState = normalizeStateToken(entity.state_province || entity.state);
  if (explicitState) {
    states.add(explicitState);
  }
  if (typeof entity.country === 'string' && entity.country.trim()) {
    countries.add(entity.country.trim().toLowerCase());
  }

  if (typeof entity.location === 'string' && entity.location.trim()) {
    const segments = entity.location.split('/').map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const parts = seg.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        cities.add(parts[0].toLowerCase());
        const st = normalizeStateToken(parts[1]);
        if (st) states.add(st);
        if (parts[2]) countries.add(parts[2].toLowerCase());
      } else if (parts.length === 1) {
        const single = parts[0].toLowerCase();
        const st = normalizeStateToken(single);
        if (US_STATE_ABBR_TO_NAME[single] || Object.values(US_STATE_ABBR_TO_NAME).includes(st)) {
          states.add(st);
        } else {
          cities.add(single);
        }
      }
    }
  }

  return { cities, states, countries };
}

const COMPLEMENTARY_ENTITY_MAP: Record<NormalizedEntityType, Set<NormalizedEntityType>> = {
  band: new Set(['label', 'venue', 'promoter', 'creative']),
  label: new Set(['band', 'promoter', 'venue', 'creative']),
  promoter: new Set(['band', 'venue', 'label', 'creative']),
  venue: new Set(['band', 'promoter', 'label', 'creative']),
  creative: new Set(['band', 'label', 'promoter', 'venue']),
  fan: new Set(['band', 'venue', 'promoter', 'label']),
  other: new Set(['band', 'label', 'promoter', 'venue', 'creative']),
};

export function parseEntityTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Handle unix seconds vs milliseconds
    return value < 1e12 ? value * 1000 : value;
  }
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Pure ranking helper for Post-Follow "Also check out" suggestions.
 * Weights:
 *  1. Shared subgenre / genre tags (highest weight)
 *  2. Same city / state proximity
 *  3. Matching or complementary account type
 * Excludes targetEntity itself and any IDs present in alreadyFollowedIds.
 */
export function getRelatedEntitySuggestions<T extends DiscoverySuggestionEntity>(
  targetEntity: DiscoverySuggestionEntity | null | undefined,
  candidatePool: T[] | null | undefined,
  alreadyFollowedIds: Iterable<string> | Record<string, boolean> | null | undefined = [],
  limit = 4
): T[] {
  if (!targetEntity || !Array.isArray(candidatePool) || candidatePool.length === 0 || limit <= 0) {
    return [];
  }

  const targetKeys = getEntityMatchKeys(targetEntity);
  const targetNameLower = String(targetEntity.name || '').trim().toLowerCase();
  const followedSet = normalizeFollowedIds(alreadyFollowedIds);

  const targetType = normalizeEntityType(targetEntity);
  const targetGenres = extractGenreTokens(targetEntity);
  const targetGenreSet = new Set(targetGenres);
  const targetLoc = extractLocationTokens(targetEntity);
  const complementaryTypes = COMPLEMENTARY_ENTITY_MAP[targetType] || new Set<NormalizedEntityType>();

  const seenCanonicalKeys = new Set<string>();
  const scored: Array<{ entity: T; score: number; createdAtMs: number; originalIndex: number }> = [];

  candidatePool.forEach((candidate, index) => {
    if (!candidate || typeof candidate !== 'object' || !candidate.name) return;

    const candNameLower = String(candidate.name).trim().toLowerCase();
    const candKeys = getEntityMatchKeys(candidate);

    // Exclude target entity itself
    if (targetNameLower && candNameLower === targetNameLower) return;
    for (const k of candKeys) {
      if (targetKeys.has(k)) return;
    }

    // Exclude already-followed entities
    for (const k of candKeys) {
      if (followedSet.has(k)) return;
    }
    if (candNameLower && followedSet.has(candNameLower)) return;

    // Deduplicate candidate pool entries
    const canonicalDedupKey = candNameLower || Array.from(candKeys)[0] || `idx-${index}`;
    if (seenCanonicalKeys.has(canonicalDedupKey)) return;
    seenCanonicalKeys.add(canonicalDedupKey);

    let score = 0;

    // 1. Shared subgenre / genre tags (highest weight)
    const candGenres = extractGenreTokens(candidate);
    let exactGenreMatches = 0;
    let partialGenreMatches = 0;

    for (const cg of candGenres) {
      if (targetGenreSet.has(cg)) {
        exactGenreMatches += 1;
      } else if (
        targetGenres.some(
          (tg) =>
            (tg.length >= 4 && cg.includes(tg)) ||
            (cg.length >= 4 && tg.includes(cg))
        )
      ) {
        partialGenreMatches += 1;
      }
    }
    score += Math.min(exactGenreMatches, 3) * 12;
    score += Math.min(partialGenreMatches, 2) * 5;

    // 2. Same city / state proximity
    const candLoc = extractLocationTokens(candidate);
    let hasCityMatch = false;
    let hasStateMatch = false;

    for (const city of candLoc.cities) {
      if (targetLoc.cities.has(city)) {
        hasCityMatch = true;
        break;
      }
    }
    for (const state of candLoc.states) {
      if (targetLoc.states.has(state)) {
        hasStateMatch = true;
        break;
      }
    }

    if (hasCityMatch) score += 8;
    if (hasStateMatch) score += 4;
    if (!hasCityMatch && !hasStateMatch) {
      for (const country of candLoc.countries) {
        if (targetLoc.countries.has(country)) {
          score += 1;
          break;
        }
      }
    }

    // 3. Matching or complementary account type
    const candType = normalizeEntityType(candidate);
    if (candType === targetType && candType !== 'other') {
      score += 5;
    } else if (complementaryTypes.has(candType)) {
      score += 3;
    }

    const createdAtMs = parseEntityTimestampMs(candidate.created_at) ?? 0;

    scored.push({
      entity: candidate,
      score,
      createdAtMs,
      originalIndex: index,
    });
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return a.originalIndex - b.originalIndex;
  });

  return scored.slice(0, limit).map((item) => item.entity);
}

export function isProvisionalOrUnclaimedEntity(
  entity?: DiscoverySuggestionEntity | null
): boolean {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.is_provisional === true) return true;
  if (entity.is_verified === true) return false;
  if (entity.is_seeded === true || entity.is_community_archive === true) return true;
  const status = String(entity.verification_status || '').toLowerCase().trim();
  return (
    status === 'unclaimed' ||
    status === 'community_archive' ||
    status === 'pending_verification' ||
    status === 'claim_pending' ||
    status === 'provisional'
  );
}

export function isNewToSceneEntity(
  entity?: DiscoverySuggestionEntity | null,
  nowMs: number = Date.now(),
  windowDays: number = NEW_TO_SCENE_WINDOW_DAYS
): boolean {
  if (!entity || typeof entity !== 'object') return false;
  const ts = parseEntityTimestampMs(entity.created_at);
  if (ts === null) return false;
  const cutoffMs = nowMs - Math.max(1, windowDays) * MS_PER_DAY;
  return ts >= cutoffMs && ts <= nowMs + MS_PER_DAY;
}

/**
 * Filters and sorts an entity list for the "New to the Scene" chip.
 * - Prefers accounts with valid `created_at` within the last 14 days (newest first).
 * - Also surfaces provisional / unclaimed / seeded accounts cleanly.
 * - Never crashes on missing, null, or malformed `created_at`.
 * - Falls back gracefully to newest-indexed entries when no timestamps or provisional flags exist offline.
 */
export function filterAndSortNewToScene<T extends DiscoverySuggestionEntity>(
  entities: T[] | null | undefined,
  options?: { nowMs?: number; windowDays?: number }
): T[] {
  if (!Array.isArray(entities) || entities.length === 0) return [];

  const nowMs = options?.nowMs ?? Date.now();
  const windowDays = options?.windowDays ?? NEW_TO_SCENE_WINDOW_DAYS;

  const annotated = entities.map((entity, index) => {
    const ts = parseEntityTimestampMs(entity?.created_at);
    const isRecent = isNewToSceneEntity(entity, nowMs, windowDays);
    const isProvisional = isProvisionalOrUnclaimedEntity(entity);
    return { entity, index, ts, isRecent, isProvisional };
  });

  const matching = annotated.filter((item) => item.isRecent || item.isProvisional);

  if (matching.length > 0) {
    matching.sort((a, b) => {
      // Recently created (within 14d) always ranked ahead of older/undated provisional entries
      if (a.isRecent !== b.isRecent) return a.isRecent ? -1 : 1;
      // Within same tier, sort newest created_at first
      const tsA = a.ts ?? -1;
      const tsB = b.ts ?? -1;
      if (tsB !== tsA) return tsB - tsA;
      // Graceful newest-indexed fallback when timestamps are missing
      return b.index - a.index;
    });
    return matching.map((item) => item.entity);
  }

  // Graceful offline/blackout fallback when no records have recent timestamps or provisional flags:
  // sort by valid timestamp desc first, then newest-indexed (later array position) first.
  const fallback = [...annotated].sort((a, b) => {
    const tsA = a.ts ?? -1;
    const tsB = b.ts ?? -1;
    if (tsB !== tsA) return tsB - tsA;
    return b.index - a.index;
  });

  return fallback.map((item) => item.entity);
}

export interface PostFollowStripState<T extends DiscoverySuggestionEntity = DiscoverySuggestionEntity> {
  target: T;
  suggestions: T[];
}

export type PostFollowStripAction<T extends DiscoverySuggestionEntity = DiscoverySuggestionEntity> =
  | {
      type: 'follow';
      target: T;
      candidatePool: T[];
      alreadyFollowedIds?: Iterable<string> | Record<string, boolean> | null;
      limit?: number;
      fromSuggestionsStrip?: boolean;
    }
  | { type: 'unfollow'; targetId: string }
  | { type: 'dismiss' };

/**
 * Pure state transition for the inline post-follow "Also check out" strip.
 * Keeps the strip open in-place when following an item inside the strip itself,
 * surfaces up to 4 related accounts when following an eligible entity, and clears cleanly on dismiss.
 */
export function reducePostFollowStripState<T extends DiscoverySuggestionEntity>(
  current: PostFollowStripState<T> | null,
  action: PostFollowStripAction<T>
): PostFollowStripState<T> | null {
  if (action.type === 'dismiss') {
    return null;
  }

  if (action.type === 'unfollow') {
    if (current && current.target.id === action.targetId) {
      return null;
    }
    return current;
  }

  if (action.fromSuggestionsStrip) {
    return current;
  }

  if (!isEligibleForPostFollowSuggestions(action.target)) {
    return current;
  }

  const suggestions = getRelatedEntitySuggestions(
    action.target,
    action.candidatePool,
    action.alreadyFollowedIds,
    action.limit ?? 4
  );

  return suggestions.length > 0 ? { target: action.target, suggestions } : null;
}

