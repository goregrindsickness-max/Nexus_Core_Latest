import { getSupabase } from './clientService';
import { executeWithSchemaResilience, generateUUID } from './schemaResilienceService';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { authFetch, getSupabaseAccessToken } from '../utils/apiConfig';
import { venuesStore } from '../utils/indexedDB';
import { VENUE_BASE_COLUMNS, geocodePlacePhoton } from './venueSearchService';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import {
  buildNormalizedVenueStubKey,
  isPlaceholderOrInvalidVenueName,
  parseCityAndRegion,
} from './blackBookBackfillService';
import {
  cleanAddressPart,
  extractStreetAddress,
} from '../utils/venueAddressUtils';

export const BLACK_BOOK_VENUES_UPDATED_EVENT = 'BLACK_BOOK_VENUES_UPDATED';

const VENUE_SUFFIX_WORDS = new Set([
  'theater',
  'theatre',
  'club',
  'bar',
  'live',
  'hall',
  'room',
]);

const PLACEHOLDER_VENUE_NAMES = new Set([
  'tba',
  'tbd',
  'unknown',
  'venue',
  'none',
  'n/a',
  'live venue',
  'live stage',
  'underground venue',
  'local stage',
  'tour stop',
]);

export function isPlaceholderVenueNameClient(rawName?: string | null): boolean {
  const lower = String(rawName || '').trim().toLowerCase();
  if (!lower) return true;
  if (PLACEHOLDER_VENUE_NAMES.has(lower)) return true;
  if (lower.endsWith(' local stage')) return true;
  return false;
}

export function normalizeVenueNameClient(rawName?: string | null): string {
  const input = String(rawName || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!input) return '';

  const withoutLeadingThe = input.replace(/^the\s+/i, '').trim();
  const tokens = withoutLeadingThe.split(' ').filter(Boolean);
  if (tokens.length === 0) return '';

  const strippedTokens = [...tokens];
  while (
    strippedTokens.length > 1 &&
    VENUE_SUFFIX_WORDS.has(strippedTokens[strippedTokens.length - 1])
  ) {
    strippedTokens.pop();
  }

  return strippedTokens.join(' ').trim() || withoutLeadingThe;
}

function normalizeGeoTokenClient(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface EnsureBlackBookVenueInput {
  name?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  address?: string | null;
  capacity?: number | string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  userId?: string | null;
  existingVenueId?: string | null;
  source?: string;
  preferLocalCache?: boolean;
  deferBroadcast?: boolean;
}

export interface EnsureBlackBookVenueResult {
  venueId: string | null;
  venue: Record<string, any> | null;
  matched: boolean;
  created: boolean;
  skipped: boolean;
}

function parseMasterVenuesList(stored: any): any[] {
  if (!stored) return [];
  if (Array.isArray(stored)) return stored;
  if (typeof stored === 'string') {
    try {
      const parsed = JSON.parse(stored);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function findMatchingVenueInList(
  list: any[],
  cleanName: string,
  cleanCity: string,
  cleanState: string,
  existingVenueId?: string | null,
  cleanCountry?: string | null
): Record<string, any> | null {
  const existingIdTrimmed = String(existingVenueId || '').trim();
  const targetName = normalizeVenueNameClient(cleanName);
  const targetCity = normalizeGeoTokenClient(cleanCity);
  const targetState = normalizeGeoTokenClient(cleanState);
  const targetExactKey = buildNormalizedVenueStubKey(
    cleanName,
    cleanCity,
    cleanState || cleanCountry || ''
  );

  if (existingIdTrimmed) {
    const byId = list.find((v) => v && !v.deleted_at && String(v.id || '') === existingIdTrimmed);
    if (byId) {
      const idNameNorm = normalizeVenueNameClient(byId.name);
      if (!targetName || idNameNorm === targetName) {
        return byId;
      }
    }
  }

  if (!targetName || !targetCity) return null;

  // 1. Exact normalized (lowercase(trim(name)), lowercase(trim(city)), lowercase(trim(region))) match
  const exactMatch = list.find((row) => {
    if (!row || row.deleted_at) return false;
    const rowRegion = row.state_province ?? row.state ?? row.country ?? '';
    return buildNormalizedVenueStubKey(row.name, row.city, rowRegion) === targetExactKey;
  });
  if (exactMatch) return exactMatch;

  // 2. Suffix-normalized fallback match within same city/region
  return (
    list.find((row) => {
      if (!row || row.deleted_at) return false;
      if (normalizeVenueNameClient(row.name) !== targetName) return false;
      if (normalizeGeoTokenClient(row.city) !== targetCity) return false;
      const rowState = normalizeGeoTokenClient(row.state_province ?? row.state ?? '');
      if (targetState && rowState && rowState !== targetState) return false;
      return true;
    }) || null
  );
}

/**
 * Merges a venue into IndexedDB `nexus_master_venues`.
 * When `options.overwriteCurated` is false (default for automatic show/tour stubs),
 * existing curated notes, contacts, ratings, and claim/lock fields are NEVER overwritten.
 */
export async function mergeVenueIntoIndexedDbCache(
  venue: Record<string, any>,
  options?: { overwriteCurated?: boolean }
): Promise<void> {
  if (!venue || !venue.name) return;
  const overwriteCurated = options?.overwriteCurated !== false;
  try {
    const stored = await venuesStore.getItem<any>('nexus_master_venues');
    const current = parseMasterVenuesList(stored);
    const normName = normalizeVenueNameClient(venue.name);
    const normCity = normalizeGeoTokenClient(venue.city);
    const normExactKey = buildNormalizedVenueStubKey(
      venue.name,
      venue.city,
      venue.state_province ?? venue.state ?? venue.country ?? ''
    );

    let replaced = false;
    const nextList = current.map((item) => {
      if (!item) return item;
      const sameId = venue.id && item.id === venue.id;
      const itemExactKey = buildNormalizedVenueStubKey(
        item.name,
        item.city,
        item.state_province ?? item.state ?? item.country ?? ''
      );
      const sameIdentity =
        (normExactKey && itemExactKey === normExactKey) ||
        (normName &&
          normCity &&
          normalizeVenueNameClient(item.name) === normName &&
          normalizeGeoTokenClient(item.city) === normCity);
      if (sameId || sameIdentity) {
        replaced = true;
        if (!overwriteCurated) {
          // Preserve existing curated notes, contacts, ratings, and lock/claim status,
          // while still filling a missing street address non-destructively.
          const existingAddr = extractStreetAddress(item);
          const incomingAddr = extractStreetAddress(venue);
          const merged = { ...venue, ...item };
          if (!existingAddr && incomingAddr) {
            merged.address = incomingAddr;
          }
          return merged;
        }
        return { ...item, ...venue };
      }
      return item;
    });

    if (!replaced) {
      nextList.unshift(venue);
    }

    await venuesStore.setItem('nexus_master_venues', JSON.stringify(nextList));
  } catch (err) {
    console.warn('[venueStubService] Failed updating IndexedDB nexus_master_venues:', err);
  }
}

function dispatchBlackBookVenueUpdate(venue: Record<string, any> | null, created: boolean) {
  if (!isEgressCircuitBreakerActive()) {
    invalidateSupabaseQueryCache('venues:');
  }
  if (typeof window === 'undefined' || !venue) return;
  try {
    const CustomEvt =
      typeof CustomEvent !== 'undefined'
        ? CustomEvent
        : (window as any).CustomEvent;
    if (typeof CustomEvt === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvt(BLACK_BOOK_VENUES_UPDATED_EVENT, {
          detail: { venue, created },
        })
      );
    }
  } catch (_) {}
}

export function flushBlackBookVenuesInvalidation(lastVenue?: Record<string, any> | null, created = true) {
  if (!isEgressCircuitBreakerActive()) {
    invalidateSupabaseQueryCache('venues:');
  }
  if (lastVenue) {
    dispatchBlackBookVenueUpdate(lastVenue, created);
  }
}

function buildStubVenuePayload(params: {
  id?: string;
  name: string;
  city: string;
  state: string;
  country: string;
  address: string;
  capacity?: number;
  lat?: number | null;
  lng?: number | null;
  userId?: string | null;
  source?: string;
}): Record<string, any> {
  const nowIso = new Date().toISOString();
  const id = params.id || `v-auto-${generateUUID()}`;
  const fullAddress = [params.address, params.city, params.state].filter(Boolean).join(', ');

  return {
    id,
    name: params.name,
    city: params.city,
    state: params.state,
    state_province: params.state || null,
    country: params.country || 'USA',
    address: params.address || '',
    full_address: fullAddress,
    place_type: 'venue',
    capacity: params.capacity && params.capacity > 0 ? params.capacity : 0,
    metal_friendly: true,
    needs_enrichment: true,
    status: 'unclaimed',
    claim_status: 'unclaimed',
    is_locked: false,
    locked_by: null,
    claimed_by: null,
    source: params.source || 'auto_show_entry',
    payout_rating: 0,
    load_in_rating: 0,
    intel_entries: [
      'Auto-created stub from Community Shows — open Edit Place to add buyer contact, stage specs, and ratings.',
    ],
    created_by: params.userId || null,
    created_at: nowIso,
    updated_at: nowIso,
    ...(typeof params.lat === 'number' && Number.isFinite(params.lat) ? { lat: params.lat } : {}),
    ...(typeof params.lng === 'number' && Number.isFinite(params.lng) ? { lng: params.lng } : {}),
  };
}

/**
 * Resolves an existing Black Book venue or creates an unclaimed Black Book stub
 * so user-submitted Community Shows organically grow the Black Book directory.
 */
/**
 * Non-destructively updates a venue stub's `address` field (Supabase + local IndexedDB cache)
 * only when the existing venue has no populated address and `incomingAddress` is valid.
 * Never overwrites curated notes, contacts, ratings, or lock/claim fields.
 */
export async function fillMissingVenueStubAddress(
  venue: Record<string, any> | null | undefined,
  incomingAddress: string
): Promise<{ updated: boolean; venue: Record<string, any> | null }> {
  const cleanIncoming = cleanAddressPart(incomingAddress);
  if (!venue?.id || !cleanIncoming) {
    return { updated: false, venue: venue ?? null };
  }
  const existingAddr = extractStreetAddress(venue);
  if (existingAddr) {
    return { updated: false, venue };
  }

  const nextVenue = { ...venue, address: cleanIncoming };
  await mergeVenueIntoIndexedDbCache(nextVenue, { overwriteCurated: false });

  const breakerActive = isEgressCircuitBreakerActive();
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const supabase = getSupabase();

  if (!breakerActive && supabase && isOnline && !String(venue.id).startsWith('ven_')) {
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        const res = await authFetch('/api/venues/check-or-stub', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            existingVenueId: String(venue.id),
            name: String(venue.name || venue.venue_name || '').trim(),
            city: String(venue.city || '').trim(),
            state: String(venue.state_province || venue.state || '').trim() || undefined,
            country: String(venue.country || '').trim() || undefined,
            address: cleanIncoming,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.venue) {
            await mergeVenueIntoIndexedDbCache(data.venue, { overwriteCurated: false });
            dispatchBlackBookVenueUpdate(data.venue, false);
            return { updated: true, venue: data.venue };
          }
        }
      }
      // Fallback: direct non-destructive address update on public.venues
      const { error } = await supabase
        .from('venues')
        .update({ address: cleanIncoming })
        .eq('id', venue.id);
      if (!error) {
        dispatchBlackBookVenueUpdate(nextVenue, false);
      }
    } catch (_) {
      // Non-blocking: local cache already has the filled address
    }
  } else {
    dispatchBlackBookVenueUpdate(nextVenue, false);
  }

  return { updated: true, venue: nextVenue };
}

export async function ensureBlackBookVenueStub(
  input: EnsureBlackBookVenueInput
): Promise<EnsureBlackBookVenueResult> {
  const cleanName = String(input.name || '').trim();
  const cleanCity = String(input.city || '').trim();
  const cleanState = String(input.state || '').trim();
  const cleanCountry = String(input.country || '').trim() || 'USA';
  const cleanAddress = String(input.address || '').trim();

  if (!cleanName || !cleanCity || isPlaceholderVenueNameClient(cleanName)) {
    return {
      venueId: null,
      venue: null,
      matched: false,
      created: false,
      skipped: true,
    };
  }

  const parsedCapRaw =
    typeof input.capacity === 'number'
      ? input.capacity
      : typeof input.capacity === 'string' && input.capacity.trim()
        ? parseInt(input.capacity.trim(), 10)
        : undefined;
  const validCapacity =
    typeof parsedCapRaw === 'number' && Number.isFinite(parsedCapRaw) && parsedCapRaw > 0
      ? Math.round(parsedCapRaw)
      : undefined;

  // Check if already matched locally by existingVenueId + identical identity
  let cachedVenues: any[] = [];
  try {
    const stored = await venuesStore.getItem<any>('nexus_master_venues');
    cachedVenues = parseMasterVenuesList(stored);
  } catch (_) {}

  if (input.existingVenueId || input.preferLocalCache) {
    const existingLocal = findMatchingVenueInList(
      cachedVenues,
      cleanName,
      cleanCity,
      cleanState,
      input.existingVenueId,
      cleanCountry
    );
    if (existingLocal && !String(existingLocal.id || '').startsWith('ven_')) {
      let resolvedLocal = existingLocal;
      if (cleanAddress && !extractStreetAddress(existingLocal)) {
        const filled = await fillMissingVenueStubAddress(existingLocal, cleanAddress);
        if (filled.venue) resolvedLocal = filled.venue;
      }
      return {
        venueId: String(resolvedLocal.id),
        venue: resolvedLocal,
        matched: true,
        created: false,
        skipped: false,
      };
    }
  }

  const breakerActive = isEgressCircuitBreakerActive();

  // 1. Primary authoritative path: server POST /api/venues/check-or-stub (deduplicates across all users + coordinates)
  let token: string | null = null;
  if (!breakerActive) {
    try {
      token = await getSupabaseAccessToken();
    } catch (_) {}
  }

  if (!breakerActive && token) {
    try {
      const res = await authFetch('/api/venues/check-or-stub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingVenueId: input.existingVenueId || undefined,
          name: cleanName,
          city: cleanCity,
          state: cleanState || undefined,
          country: cleanCountry,
          address: cleanAddress || undefined,
          capacity: validCapacity,
          lat: input.lat ?? undefined,
          lng: input.lng ?? undefined,
          source: input.source || 'auto_show_entry',
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data?.status === 'skipped') {
          return {
            venueId: null,
            venue: null,
            matched: false,
            created: false,
            skipped: true,
          };
        }
        if (data?.venueId && data?.venue) {
          await mergeVenueIntoIndexedDbCache(data.venue, { overwriteCurated: false });
          if (!input.deferBroadcast) {
            dispatchBlackBookVenueUpdate(data.venue, Boolean(data.created));
          }
          return {
            venueId: String(data.venueId),
            venue: data.venue,
            matched: Boolean(data.matched),
            created: Boolean(data.created),
            skipped: false,
          };
        }
      }
    } catch (_) {
      // Fall through cleanly to direct Supabase / local fallback
    }
  }

  // 2. Fallback: Check Supabase directly if online, configured, and circuit breaker is inactive
  const supabase = getSupabase();
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!breakerActive && supabase && isOnline) {
    try {
      const { data: cityMatches, error: queryErr } = await supabase
        .from('venues')
        .select(VENUE_BASE_COLUMNS)
        .ilike('city', cleanCity)
        .limit(100);

      if (!queryErr && Array.isArray(cityMatches)) {
        const matchedSb = findMatchingVenueInList(
          cityMatches,
          cleanName,
          cleanCity,
          cleanState,
          input.existingVenueId,
          cleanCountry
        );
        if (matchedSb) {
          let resolvedSb = matchedSb;
          if (cleanAddress && !extractStreetAddress(matchedSb)) {
            const filled = await fillMissingVenueStubAddress(matchedSb, cleanAddress);
            if (filled.venue) resolvedSb = filled.venue;
          }
          await mergeVenueIntoIndexedDbCache(resolvedSb, { overwriteCurated: false });
          if (!input.deferBroadcast) {
            dispatchBlackBookVenueUpdate(resolvedSb, false);
          }
          return {
            venueId: String(resolvedSb.id),
            venue: resolvedSb,
            matched: true,
            created: false,
            skipped: false,
          };
        }
      }
    } catch (_) {}
  }

  // 3. Fallback: Check local IndexedDB Black Book cache before creating a new stub
  const localMatch = findMatchingVenueInList(
    cachedVenues,
    cleanName,
    cleanCity,
    cleanState,
    input.existingVenueId,
    cleanCountry
  );
  if (localMatch) {
    let resolvedLocal = localMatch;
    if (cleanAddress && !extractStreetAddress(localMatch)) {
      const filled = await fillMissingVenueStubAddress(localMatch, cleanAddress);
      if (filled.venue) resolvedLocal = filled.venue;
    }
    return {
      venueId: String(resolvedLocal.id),
      venue: resolvedLocal,
      matched: true,
      created: false,
      skipped: false,
    };
  }

  // 4. Create new unclaimed stub (best-effort geocode + direct Supabase insert if authenticated, plus IndexedDB persistence)
  let resolvedLat = typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : null;
  let resolvedLng = typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : null;
  if (!breakerActive && (resolvedLat === null || resolvedLng === null) && isOnline) {
    try {
      const geoQuery = [cleanAddress, cleanCity, cleanState, cleanCountry].filter(Boolean).join(', ');
      const geocoded = await geocodePlacePhoton(geoQuery);
      if (geocoded) {
        resolvedLat = geocoded.lat;
        resolvedLng = geocoded.lng;
      }
    } catch (_) {}
  }

  const stubVenue = buildStubVenuePayload({
    name: cleanName,
    city: cleanCity,
    state: cleanState,
    country: cleanCountry,
    address: cleanAddress,
    capacity: validCapacity,
    lat: resolvedLat,
    lng: resolvedLng,
    userId: input.userId,
    source: input.source || 'auto_show_entry',
  });

  if (!breakerActive && supabase && isOnline && token) {
    try {
      const { error: insertErr } = await executeWithSchemaResilience(
        async (cleanPayload) => await supabase.from('venues').insert(cleanPayload),
        {
          id: stubVenue.id,
          name: stubVenue.name,
          city: stubVenue.city,
          state_province: stubVenue.state_province,
          country: stubVenue.country,
          address: stubVenue.address || null,
          full_address: stubVenue.full_address || null,
          place_type: stubVenue.place_type,
          capacity: stubVenue.capacity > 0 ? stubVenue.capacity : null,
          metal_friendly: true,
          needs_enrichment: true,
          status: stubVenue.status,
          claim_status: 'unclaimed',
          is_locked: false,
          source: stubVenue.source,
          intel_entries: stubVenue.intel_entries,
          created_by: stubVenue.created_by,
          created_at: stubVenue.created_at,
          ...(stubVenue.lat !== undefined ? { lat: stubVenue.lat, lng: stubVenue.lng } : {}),
        }
      );
      if (insertErr) {
        console.warn('[venueStubService] Direct Supabase stub insert skipped/failed:', insertErr.message || insertErr);
      }
    } catch (_) {}
  }

  await mergeVenueIntoIndexedDbCache(stubVenue, { overwriteCurated: false });
  if (!input.deferBroadcast) {
    dispatchBlackBookVenueUpdate(stubVenue, true);
  }

  return {
    venueId: stubVenue.id,
    venue: stubVenue,
    matched: false,
    created: true,
    skipped: false,
  };
}

export interface UpsertVenueStubFromShowInput {
  venue_name?: string | null;
  venueName?: string | null;
  venue?: string | null;
  name?: string | null;
  city?: string | null;
  state_province?: string | null;
  state?: string | null;
  region?: string | null;
  country?: string | null;
  venue_address?: string | null;
  address?: string | null;
  capacity?: number | string | null;
  venue_capacity?: number | string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  venue_lat?: number | string | null;
  venue_lng?: number | string | null;
  venue_id?: string | null;
  venueId?: string | null;
  blackBookVenueId?: string | null;
  creator_id?: string | null;
  isOffDay?: boolean;
  is_off_day?: boolean;
}

export interface UpsertVenueStubFromShowOptions {
  userId?: string | null;
  source?: string;
  preferLocalCache?: boolean;
  deferBroadcast?: boolean;
}

/**
 * Canonical, idempotent, non-blocking Black Book venue stub helper triggered on show/tour save.
 * - Matches by normalized (lowercase(trim(name)), lowercase(trim(city)), lowercase(trim(region))).
 * - If a match exists, NEVER overwrites curated notes, contacts, ratings, or lock/claim status.
 * - If Black Book upsert fails, logs a warning and returns cleanly so the show/tour save succeeds.
 */
export async function upsertVenueStubFromShow(
  showOrStop: UpsertVenueStubFromShowInput | null | undefined,
  options?: UpsertVenueStubFromShowOptions
): Promise<EnsureBlackBookVenueResult> {
  if (!showOrStop || typeof showOrStop !== 'object' || showOrStop.isOffDay || showOrStop.is_off_day) {
    return { venueId: null, venue: null, matched: false, created: false, skipped: true };
  }

  const rawName = String(
    showOrStop.venue_name ?? showOrStop.venueName ?? showOrStop.venue ?? showOrStop.name ?? ''
  ).trim();

  const parsedGeo = parseCityAndRegion({
    city: showOrStop.city,
    state: showOrStop.state,
    state_province: showOrStop.state_province,
    region: showOrStop.region,
    country: showOrStop.country,
  });

  if (
    !rawName ||
    !parsedGeo.city ||
    isPlaceholderVenueNameClient(rawName) ||
    isPlaceholderOrInvalidVenueName(rawName)
  ) {
    return { venueId: null, venue: null, matched: false, created: false, skipped: true };
  }

  try {
    return await ensureBlackBookVenueStub({
      name: rawName,
      city: parsedGeo.city,
      state: parsedGeo.stateProvince || undefined,
      country: parsedGeo.country || undefined,
      address: String(showOrStop.venue_address ?? showOrStop.address ?? '').trim() || undefined,
      capacity: showOrStop.capacity ?? showOrStop.venue_capacity ?? undefined,
      lat: showOrStop.lat ?? showOrStop.venue_lat ?? undefined,
      lng: showOrStop.lng ?? showOrStop.venue_lng ?? undefined,
      userId: options?.userId ?? showOrStop.creator_id ?? undefined,
      existingVenueId:
        showOrStop.venue_id ?? showOrStop.venueId ?? showOrStop.blackBookVenueId ?? undefined,
      source: options?.source || 'community_show_seed',
      preferLocalCache: options?.preferLocalCache,
      deferBroadcast: options?.deferBroadcast,
    });
  } catch (err) {
    console.warn('[upsertVenueStubFromShow] Non-blocking Black Book upsert failed:', err);
    return { venueId: null, venue: null, matched: false, created: false, skipped: false };
  }
}

/**
 * Runs idempotent, non-blocking Black Book venue stub upserts for every valid stop in a multi-stop tour.
 * Deduplicates identical stops within the batch by normalized (name, city, region) and flushes once.
 */
export async function upsertVenueStubsFromTourStops(
  stops: Array<UpsertVenueStubFromShowInput | null | undefined>,
  options?: Omit<UpsertVenueStubFromShowOptions, 'deferBroadcast'>
): Promise<{ processed: number; created: number; matched: number; skipped: number; results: EnsureBlackBookVenueResult[] }> {
  if (!Array.isArray(stops) || stops.length === 0) {
    return { processed: 0, created: 0, matched: 0, skipped: 0, results: [] };
  }

  const seenKeys = new Set<string>();
  const results: EnsureBlackBookVenueResult[] = [];
  let created = 0;
  let matched = 0;
  let skipped = 0;
  let lastCreatedVenue: Record<string, any> | null = null;

  for (const stop of stops) {
    if (!stop || typeof stop !== 'object' || stop.isOffDay || stop.is_off_day) {
      skipped++;
      continue;
    }

    const rawName = String(
      stop.venue_name ?? stop.venueName ?? stop.venue ?? stop.name ?? ''
    ).trim();
    const parsedGeo = parseCityAndRegion({
      city: stop.city,
      state: stop.state,
      state_province: stop.state_province,
      region: stop.region,
      country: stop.country,
    });

    if (
      !rawName ||
      !parsedGeo.city ||
      isPlaceholderVenueNameClient(rawName) ||
      isPlaceholderOrInvalidVenueName(rawName)
    ) {
      skipped++;
      continue;
    }

    const key = buildNormalizedVenueStubKey(rawName, parsedGeo.city, parsedGeo.region);
    if (seenKeys.has(key)) {
      matched++;
      continue;
    }
    seenKeys.add(key);

    const res = await upsertVenueStubFromShow(stop, {
      ...options,
      deferBroadcast: true,
    });
    results.push(res);

    if (res.created) {
      created++;
      if (res.venue) lastCreatedVenue = res.venue;
    } else if (res.matched) {
      matched++;
    } else {
      skipped++;
    }
  }

  if (created > 0) {
    flushBlackBookVenuesInvalidation(lastCreatedVenue, true);
  }

  return {
    processed: results.length,
    created,
    matched,
    skipped,
    results,
  };
}
