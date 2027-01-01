import crypto from 'crypto';

export const VENUE_MATCH_RADIUS_METERS = 150;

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

export function isPlaceholderVenueName(rawName?: string | null): boolean {
  const lower = String(rawName || '').trim().toLowerCase();
  if (!lower) return true;
  if (PLACEHOLDER_VENUE_NAMES.has(lower)) return true;
  if (lower.endsWith(' local stage')) return true;
  return false;
}

const FULL_VENUE_SELECT_COLUMNS = [
  'id',
  'name',
  'city',
  'state_province',
  'country',
  'address',
  'capacity',
  'place_type',
  'lat',
  'lng',
  'status',
  'source',
  'intel_entries',
  'created_by',
  'promoter_id',
  'calendar_source_url',
  'deleted_at',
].join(',');

const FALLBACK_VENUE_SELECT_COLUMNS = [
  'id',
  'name',
  'city',
  'state_province',
  'address',
  'lat',
  'lng',
  'source',
  'created_by',
  'promoter_id',
].join(',');

export interface ResolveVenueInput {
  venueName?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  capacity?: number | null;
  intelEntries?: string[] | null;
  createdByUserId?: string | null;
  existingVenueId?: string | null;
  source?: string;
}

export interface ResolveVenueResult {
  venueId: string | null;
  venue: Record<string, any> | null;
  matched: boolean;
  created: boolean;
  addressBackfilled?: boolean;
  matchReason:
    | 'existing_id'
    | 'normalized_name'
    | 'coordinates'
    | 'auto_created'
    | 'insufficient_data'
    | 'unavailable';
}

/**
 * Normalizes a venue name for Black Book deduplication:
 * - Lowercases and strips punctuation
 * - Strips leading "the "
 * - Strips common venue suffixes (theater/theatre, club, bar, live, hall, room)
 */
export function normalizeVenueName(rawName?: string | null): string {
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

  const candidate = strippedTokens.join(' ').trim();
  return candidate || withoutLeadingThe;
}

export function normalizeGeoToken(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCoordinate(val?: number | string | null): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : null;
}

export function isValidCoordinatePair(
  lat?: number | string | null,
  lng?: number | string | null
): boolean {
  const la = parseCoordinate(lat);
  const lo = parseCoordinate(lng);
  if (la === null || lo === null) return false;
  if (la === 0 && lo === 0) return false;
  return la >= -90 && la <= 90 && lo >= -180 && lo <= 180;
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getRowState(row: Record<string, any>): string {
  return normalizeGeoToken(row.state_province ?? row.state ?? '');
}

function isMissingColumnError(err: any): boolean {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

const PLACEHOLDER_ADDRESS_TOKENS = new Set([
  '',
  'null',
  'undefined',
  'tba',
  'tbd',
  'n/a',
  'na',
  'none',
  'unknown',
  'address tbd',
  'tba street',
]);

function isCleanPopulatedAddress(raw?: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_ADDRESS_TOKENS.has(trimmed.toLowerCase());
}

/**
 * Non-destructively fills `address` on a matched venue stub if and only if
 * the existing row has no populated address and the incoming show supplies one.
 * Never touches curated notes, contacts, ratings, or lock/claim fields.
 */
async function backfillMissingVenueAddress(
  supabase: any,
  row: Record<string, any>,
  incomingAddress: string
): Promise<{ venue: Record<string, any>; updated: boolean }> {
  if (!row?.id || !isCleanPopulatedAddress(incomingAddress)) {
    return { venue: row, updated: false };
  }
  const existingAddr = row.address ?? row.full_address ?? '';
  if (isCleanPopulatedAddress(existingAddr)) {
    return { venue: row, updated: false };
  }
  try {
    const { data, error } = await supabase
      .from('venues')
      .update({ address: incomingAddress.trim() })
      .eq('id', row.id)
      .select(FULL_VENUE_SELECT_COLUMNS)
      .maybeSingle();

    if (!error && data) {
      return { venue: { ...row, ...data, address: incomingAddress.trim() }, updated: true };
    }
    // Retry without optional select columns if schema differs
    if (error && isMissingColumnError(error)) {
      const retry = await supabase
        .from('venues')
        .update({ address: incomingAddress.trim() })
        .eq('id', row.id)
        .select(FALLBACK_VENUE_SELECT_COLUMNS)
        .maybeSingle();
      if (!retry.error && retry.data) {
        return { venue: { ...row, ...retry.data, address: incomingAddress.trim() }, updated: true };
      }
    }
  } catch {
    // Non-blocking: return existing row unchanged
  }
  return { venue: row, updated: false };
}

async function selectVenueById(supabase: any, venueId: string): Promise<Record<string, any> | null> {
  const primary = await supabase
    .from('venues')
    .select(FULL_VENUE_SELECT_COLUMNS)
    .eq('id', venueId)
    .maybeSingle();

  if (!primary.error) {
    return primary.data && !primary.data.deleted_at ? primary.data : null;
  }
  if (!isMissingColumnError(primary.error)) {
    return null;
  }

  const fallback = await supabase
    .from('venues')
    .select(FALLBACK_VENUE_SELECT_COLUMNS)
    .eq('id', venueId)
    .maybeSingle();

  return !fallback.error && fallback.data ? fallback.data : null;
}

async function selectVenuesByCity(supabase: any, city: string): Promise<Record<string, any>[]> {
  const primary = await supabase
    .from('venues')
    .select(FULL_VENUE_SELECT_COLUMNS)
    .ilike('city', city)
    .limit(150);

  if (!primary.error) {
    return Array.isArray(primary.data)
      ? primary.data.filter((r: any) => r && !r.deleted_at)
      : [];
  }
  if (!isMissingColumnError(primary.error)) {
    return [];
  }

  const fallback = await supabase
    .from('venues')
    .select(FALLBACK_VENUE_SELECT_COLUMNS)
    .ilike('city', city)
    .limit(150);

  return !fallback.error && Array.isArray(fallback.data) ? fallback.data : [];
}

async function selectVenuesByBoundingBox(
  supabase: any,
  lat: number,
  lng: number
): Promise<Record<string, any>[]> {
  // ~0.003 deg is ~330m latitude, comfortably enclosing the 150m radius
  const deltaLat = 0.003;
  const deltaLng = 0.004;

  const queryWithCols = async (cols: string) =>
    supabase
      .from('venues')
      .select(cols)
      .gte('lat', lat - deltaLat)
      .lte('lat', lat + deltaLat)
      .gte('lng', lng - deltaLng)
      .lte('lng', lng + deltaLng)
      .limit(50);

  const primary = await queryWithCols(FULL_VENUE_SELECT_COLUMNS);
  if (!primary.error) {
    return Array.isArray(primary.data)
      ? primary.data.filter((r: any) => r && !r.deleted_at)
      : [];
  }
  if (!isMissingColumnError(primary.error)) {
    return [];
  }

  const fallback = await queryWithCols(FALLBACK_VENUE_SELECT_COLUMNS);
  return !fallback.error && Array.isArray(fallback.data) ? fallback.data : [];
}

/**
 * Matches an incoming show/tour/flyer venue against public.venues using:
 *   1. Direct existingVenueId lookup
 *   2. Normalized (name + lower(city) + lower(state)) match
 *   3. Coordinate proximity match within 150 meters (when lat/lng exist)
 *
 * If no match exists and both venueName and city are present, auto-creates
 * an unclaimed Black Book listing (`status = 'unclaimed'`, `source = 'auto_show_entry'`)
 * without downloading or uploading any external images.
 */
export async function resolveOrCreateBlackBookVenue(
  supabase: any,
  input: ResolveVenueInput
): Promise<ResolveVenueResult> {
  if (!supabase) {
    return {
      venueId: input.existingVenueId || null,
      venue: null,
      matched: false,
      created: false,
      matchReason: 'unavailable',
    };
  }

  const cleanName = String(input.venueName || '').trim();
  const cleanCity = String(input.city || '').trim();
  const cleanState = String(input.state || '').trim();
  const cleanCountry = String(input.country || '').trim();
  const cleanAddress = isCleanPopulatedAddress(input.address) ? input.address.trim() : '';

  const existingId = String(input.existingVenueId || '').trim();
  if (existingId) {
    const existingRow = await selectVenueById(supabase, existingId);
    if (existingRow) {
      const { venue: resolvedRow, updated } = await backfillMissingVenueAddress(
        supabase,
        existingRow,
        cleanAddress
      );
      return {
        venueId: String(resolvedRow.id),
        venue: resolvedRow,
        matched: true,
        created: false,
        addressBackfilled: updated,
        matchReason: 'existing_id',
      };
    }
  }

  const targetNormName = normalizeVenueName(cleanName);
  const targetCity = normalizeGeoToken(cleanCity);
  const targetState = normalizeGeoToken(cleanState);

  const hasCoords = isValidCoordinatePair(input.lat, input.lng);
  const inputLat = hasCoords ? parseCoordinate(input.lat)! : null;
  const inputLng = hasCoords ? parseCoordinate(input.lng)! : null;

  if ((!targetNormName || isPlaceholderVenueName(cleanName)) && !hasCoords) {
    return {
      venueId: null,
      venue: null,
      matched: false,
      created: false,
      matchReason: 'insufficient_data',
    };
  }

  // Gather bounded candidate rows from public.venues
  const candidateMap = new Map<string, Record<string, any>>();
  if (cleanCity) {
    const cityRows = await selectVenuesByCity(supabase, cleanCity);
    for (const row of cityRows) {
      if (row?.id) candidateMap.set(String(row.id), row);
    }
  }
  if (hasCoords && inputLat !== null && inputLng !== null) {
    const geoRows = await selectVenuesByBoundingBox(supabase, inputLat, inputLng);
    for (const row of geoRows) {
      if (row?.id) candidateMap.set(String(row.id), row);
    }
  }

  const candidates = Array.from(candidateMap.values());

  // 1) Exact normalized identity match: normalized_name + lower(city) + lower(state)
  if (targetNormName && targetCity && !isPlaceholderVenueName(cleanName)) {
    const nameMatch = candidates.find((row) => {
      if (normalizeVenueName(row.name) !== targetNormName) return false;
      if (normalizeGeoToken(row.city) !== targetCity) return false;
      const rowState = getRowState(row);
      if (targetState && rowState && rowState !== targetState) return false;
      return true;
    });

    if (nameMatch) {
      const { venue: resolvedRow, updated } = await backfillMissingVenueAddress(
        supabase,
        nameMatch,
        cleanAddress
      );
      return {
        venueId: String(resolvedRow.id),
        venue: resolvedRow,
        matched: true,
        created: false,
        addressBackfilled: updated,
        matchReason: 'normalized_name',
      };
    }
  }

  // 2) Coordinate proximity match (~150m Haversine)
  if (hasCoords && inputLat !== null && inputLng !== null) {
    let bestRow: Record<string, any> | null = null;
    let bestDistance = Infinity;

    for (const row of candidates) {
      if (!isValidCoordinatePair(row.lat, row.lng)) continue;
      const rowLat = parseCoordinate(row.lat)!;
      const rowLng = parseCoordinate(row.lng)!;
      const dist = haversineMeters(inputLat, inputLng, rowLat, rowLng);
      if (dist <= VENUE_MATCH_RADIUS_METERS && dist < bestDistance) {
        bestDistance = dist;
        bestRow = row;
      }
    }

    if (bestRow) {
      const { venue: resolvedRow, updated } = await backfillMissingVenueAddress(
        supabase,
        bestRow,
        cleanAddress
      );
      return {
        venueId: String(resolvedRow.id),
        venue: resolvedRow,
        matched: true,
        created: false,
        addressBackfilled: updated,
        matchReason: 'coordinates',
      };
    }
  }

  // 3) Auto-create unclaimed Black Book venue when name + city are present
  if (
    !cleanName ||
    !cleanCity ||
    isPlaceholderVenueName(cleanName)
  ) {
    return {
      venueId: null,
      venue: null,
      matched: false,
      created: false,
      matchReason: 'insufficient_data',
    };
  }

  const newVenueId = `v-auto-${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const defaultIntel = [
    'Auto-created stub from Community Shows — open Edit Place to add buyer contact, stage specs, and ratings.',
  ];
  const insertPayload: Record<string, any> = {
    id: newVenueId,
    name: cleanName,
    city: cleanCity,
    state_province: cleanState || null,
    country: cleanCountry || 'USA',
    address: cleanAddress || null,
    place_type: 'venue',
    metal_friendly: true,
    needs_enrichment: true,
    status: 'unclaimed',
    claim_status: 'unclaimed',
    is_locked: false,
    source: input.source || 'auto_show_entry',
    intel_entries:
      Array.isArray(input.intelEntries) && input.intelEntries.length > 0
        ? input.intelEntries
        : defaultIntel,
    created_by: input.createdByUserId || null,
    created_at: nowIso,
  };

  if (hasCoords && inputLat !== null && inputLng !== null) {
    insertPayload.lat = inputLat;
    insertPayload.lng = inputLng;
  }
  if (typeof input.capacity === 'number' && Number.isFinite(input.capacity) && input.capacity > 0) {
    insertPayload.capacity = Math.round(input.capacity);
  }

  const primaryInsert = await supabase
    .from('venues')
    .insert(insertPayload)
    .select(FULL_VENUE_SELECT_COLUMNS)
    .single();

  if (!primaryInsert.error && primaryInsert.data) {
    return {
      venueId: String(primaryInsert.data.id),
      venue: { ...insertPayload, ...primaryInsert.data },
      matched: false,
      created: true,
      matchReason: 'auto_created',
    };
  }

  // Graceful fallback if optional stub/lock columns haven't been migrated yet
  if (primaryInsert.error && isMissingColumnError(primaryInsert.error)) {
    const corePayload: Record<string, any> = {
      id: newVenueId,
      name: cleanName,
      city: cleanCity,
      state_province: cleanState || null,
      country: cleanCountry || 'USA',
      address: cleanAddress || null,
      place_type: 'venue',
      status: 'unclaimed',
      source: insertPayload.source,
      intel_entries: insertPayload.intel_entries,
      created_by: insertPayload.created_by,
      created_at: nowIso,
    };
    if (hasCoords && inputLat !== null && inputLng !== null) {
      corePayload.lat = inputLat;
      corePayload.lng = inputLng;
    }
    if (insertPayload.capacity) {
      corePayload.capacity = insertPayload.capacity;
    }

    const coreInsert = await supabase
      .from('venues')
      .insert(corePayload)
      .select(FULL_VENUE_SELECT_COLUMNS)
      .single();

    if (!coreInsert.error && coreInsert.data) {
      return {
        venueId: String(coreInsert.data.id),
        venue: { ...insertPayload, ...coreInsert.data },
        matched: false,
        created: true,
        matchReason: 'auto_created',
      };
    }

    const minimalPayload: Record<string, any> = {
      id: newVenueId,
      name: cleanName,
      city: cleanCity,
      state_province: cleanState || null,
      created_at: nowIso,
    };
    if (cleanAddress) minimalPayload.address = cleanAddress;
    if (hasCoords && inputLat !== null && inputLng !== null) {
      minimalPayload.lat = inputLat;
      minimalPayload.lng = inputLng;
    }

    const fallbackInsert = await supabase
      .from('venues')
      .insert(minimalPayload)
      .select('id,name,city,state_province')
      .single();

    if (!fallbackInsert.error && fallbackInsert.data) {
      return {
        venueId: String(fallbackInsert.data.id),
        venue: { ...insertPayload, ...fallbackInsert.data },
        matched: false,
        created: true,
        matchReason: 'auto_created',
      };
    }
  }

  return {
    venueId: null,
    venue: null,
    matched: false,
    created: false,
    matchReason: 'unavailable',
  };
}
