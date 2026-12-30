/**
 * Black Book Backfill, Normalization & Claim-Lock Engine
 *
 * Pure, deterministic helpers shared by:
 * - scripts/backfill-blackbook-from-shows.ts (CLI snapshot / dry-run / gated wipe & backfill)
 * - src/services/venueStubService.ts (automatic idempotent upsertVenueStubFromShow)
 * - src/utils/blackBookHelpers.ts (community edit vs. claimed/locked permission guards)
 */

export interface ShowStopVenueInput {
  venueName?: string | null;
  venue?: string | null;
  venue_name?: string | null;
  city?: string | null;
  state?: string | null;
  state_province?: string | null;
  region?: string | null;
  country?: string | null;
  address?: string | null;
  venue_address?: string | null;
  capacity?: number | string | null;
  sourceRef?: string;
}

export interface GeneratedVenueStub {
  id: string;
  name: string;
  city: string;
  state_province: string;
  state: string;
  country: string;
  address: string;
  full_address: string;
  capacity?: number;
  place_type: 'venue';
  metal_friendly: true;
  source: 'community_show_seed';
  needs_enrichment: true;
  status: 'unclaimed';
  claim_status: 'unclaimed';
  is_locked: false;
  locked_by: null;
  claimed_by: null;
  normalized_key: string;
  show_count: number;
}

export interface BackfillPlanInput {
  shows: any[];
  tourPackages?: any[];
  existingVenues?: any[];
}

export interface BackfillPlanReport {
  totalShowsScanned: number;
  totalTourStopsScanned: number;
  totalRecordsScanned: number;
  validStopsScanned: number;
  skippedInvalidOrPlaceholder: number;
  uniqueVenuesGenerated: number;
  duplicatesCollapsed: number;
  matchedPreservedClaimedCount: number;
  existingVenuesTotal: number;
  existingClaimedOrLockedCount: number;
  existingUnclaimedToDeleteCount: number;
  preservedClaimedVenueIds: string[];
  unclaimedVenueIdsToDelete: string[];
  stubsToInsert: GeneratedVenueStub[];
}

const PLACEHOLDER_VENUE_PATTERNS: RegExp[] = [
  /^tba$/i,
  /^tbd$/i,
  /^n\/a$/i,
  /^none$/i,
  /^unknown$/i,
  /^venue\s*tba$/i,
  /^venue\s*tbd$/i,
  /^to\s+be\s+announced$/i,
  /^to\s+be\s+determined$/i,
  /^secret\s+location$/i,
  /^private\s+location$/i,
  /^ask\s+a\s+punk$/i,
  /^live\s+stage$/i,
  /^local\s+stage$/i,
  /\blocal\s+stage$/i,
  /^online$/i,
  /^livestream$/i,
  /^virtual$/i,
  /^off\s*day$/i,
  /^travel\s*day$/i,
  /^day\s*off$/i,
];

/**
 * Checks if a venue name is empty or a generic placeholder that should not seed a Black Book card.
 */
export function isPlaceholderOrInvalidVenueName(rawName?: string | null): boolean {
  const trimmed = String(rawName || '').trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (/^[0-9\W_]+$/.test(trimmed)) return true;
  return PLACEHOLDER_VENUE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Normalizes a text segment for exact deduplication: lowercase(trim(value)) with collapsed inner whitespace.
 */
export function normalizeSegment(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Extracts normalized region from state_province / state / region / country.
 * Also splits "City, ST" formatted city strings cleanly if region is omitted.
 */
export function parseCityAndRegion(input: {
  city?: string | null;
  state?: string | null;
  state_province?: string | null;
  region?: string | null;
  country?: string | null;
}): { city: string; stateProvince: string; country: string; region: string } {
  let rawCity = String(input.city || '').trim();
  let rawState = String(input.state_province || input.state || input.region || '').trim();
  let rawCountry = String(input.country || '').trim();

  if (rawCity.includes(',')) {
    const parts = rawCity
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      rawCity = parts[0];
      const secondPart = parts[1];
      const secondMatchesCountry =
        rawCountry && secondPart.toLowerCase() === rawCountry.toLowerCase();
      if (!rawState && !secondMatchesCountry) {
        rawState = secondPart;
      }
      if (!rawCountry && parts.length >= 3) {
        rawCountry = parts[2];
      }
    }
  }

  if (rawState && rawCountry && rawState.toLowerCase() === rawCountry.toLowerCase()) {
    rawState = '';
  }

  const effectiveRegion = rawState || rawCountry || '';
  return {
    city: rawCity,
    stateProvince: rawState,
    country: rawCountry,
    region: effectiveRegion,
  };
}

/**
 * Canonical deduplication key:
 * (lowercase(trim(venueName)), lowercase(trim(city)), lowercase(trim(region)))
 */
export function buildNormalizedVenueStubKey(
  venueName?: string | null,
  city?: string | null,
  region?: string | null
): string {
  const nName = normalizeSegment(venueName);
  const parsed = parseCityAndRegion({ city, region });
  const nCity = normalizeSegment(parsed.city);
  const nRegion = normalizeSegment(parsed.region);
  return `${nName}|${nCity}|${nRegion}`;
}

/**
 * Deterministic UUID-safe or slug-safe ID for seeded community show stubs so repeated runs remain idempotent.
 */
export function buildDeterministicStubId(normalizedKey: string): string {
  // Deterministic 32-bit FNV-1a dual-lane hash -> stable stub ID
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalizedKey.length; i++) {
    const c = normalizedKey.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `bb_seed_${hex1}${hex2}`;
}

/**
 * Canonical check: returns true if a Black Book venue card is claimed or locked by an official entity.
 * Reuses existing claim/lock columns (`is_locked`, `locked_by`, `claimed_by`, `claimed_by_user_id`,
 * `claim_status`, `status === 'claimed'`).
 */
export function isVenueClaimedOrLocked(venue: any): boolean {
  if (!venue || typeof venue !== 'object') return false;
  if (venue.is_locked === true) return true;
  if (String(venue.locked_by || '').trim().length > 0) return true;
  if (String(venue.claimed_by || '').trim().length > 0) return true;
  if (String(venue.claimed_by_user_id || '').trim().length > 0) return true;
  const claimStatus = String(venue.claim_status || '').trim().toLowerCase();
  if (claimStatus === 'claimed' || claimStatus === 'verified') return true;
  const status = String(venue.status || '').trim().toLowerCase();
  if (status === 'claimed') return true;
  return false;
}

/**
 * Extracts a venue stop record from a public.shows row.
 */
export function extractVenueInputFromShowRow(row: any): ShowStopVenueInput | null {
  if (!row || typeof row !== 'object') return null;
  if (row.deleted_at) return null;

  const venueName = String(row.venue_name || row.venue || '').trim();
  const city = String(row.city || '').trim();
  if (!venueName || !city) return null;

  const stateProvince = String(row.state_province || row.state || '').trim();
  const country = String(row.country || '').trim();
  const address = String(row.venue_address || row.address || '').trim();
  const rawCap = row.capacity ?? row.venue_capacity ?? row.expected_attendance;
  const capNum = rawCap !== undefined && rawCap !== null && rawCap !== '' ? Number(rawCap) : undefined;

  return {
    venueName,
    city,
    state: stateProvince,
    state_province: stateProvince,
    region: stateProvince || country,
    country,
    address,
    capacity: Number.isFinite(capNum) && (capNum as number) > 0 ? Math.round(capNum as number) : undefined,
    sourceRef: row.id ? `show:${row.id}` : undefined,
  };
}

/**
 * Extracts venue stop records from a tour_packages row (supports both top-level `stops` and `data.stops`).
 */
export function extractVenueInputsFromTourPackage(tourRow: any): ShowStopVenueInput[] {
  if (!tourRow || typeof tourRow !== 'object') return [];
  if (tourRow.deleted_at) return [];

  let payload = tourRow;
  if (tourRow.data) {
    try {
      payload = typeof tourRow.data === 'string' ? JSON.parse(tourRow.data) : tourRow.data;
    } catch {
      payload = tourRow;
    }
  }

  const rawStops = Array.isArray(payload?.stops)
    ? payload.stops
    : Array.isArray(tourRow.stops)
    ? tourRow.stops
    : [];

  const results: ShowStopVenueInput[] = [];
  for (const stop of rawStops) {
    if (!stop || typeof stop !== 'object') continue;
    if (stop.isOffDay || stop.is_off_day) continue;
    const venueName = String(stop.venueName || stop.venue_name || stop.venue || '').trim();
    const city = String(stop.city || '').trim();
    const state = String(stop.state || stop.state_province || '').trim();
    const country = String(stop.country || '').trim();
    const address = String(stop.address || stop.venue_address || '').trim();
    const rawCap = stop.capacity ?? stop.venue_capacity;
    const capNum = rawCap !== undefined && rawCap !== null && rawCap !== '' ? Number(rawCap) : undefined;

    results.push({
      venueName,
      city,
      state,
      state_province: state,
      region: state || country,
      country,
      address,
      capacity: Number.isFinite(capNum) && (capNum as number) > 0 ? Math.round(capNum as number) : undefined,
      sourceRef: tourRow.id ? `tour:${tourRow.id}` : undefined,
    });
  }

  return results;
}

/**
 * Computes a complete, deterministic dry-run or execution plan for replacing unclaimed
 * Black Book seed entries with deduplicated venue stubs built from saved shows & tour stops.
 */
export function buildBlackBookBackfillPlan(input: BackfillPlanInput): BackfillPlanReport {
  const shows = Array.isArray(input.shows) ? input.shows : [];
  const tourPackages = Array.isArray(input.tourPackages) ? input.tourPackages : [];
  const existingVenues = Array.isArray(input.existingVenues) ? input.existingVenues : [];

  const preservedClaimedVenueIds: string[] = [];
  const preservedClaimedKeys = new Set<string>();
  const unclaimedVenueIdsToDelete: string[] = [];

  for (const venue of existingVenues) {
    if (!venue || !venue.id) continue;
    if (isVenueClaimedOrLocked(venue)) {
      preservedClaimedVenueIds.push(String(venue.id));
      const key = buildNormalizedVenueStubKey(
        venue.name,
        venue.city,
        venue.state_province || venue.state || venue.country
      );
      if (key && !key.startsWith('|')) {
        preservedClaimedKeys.add(key);
      }
    } else {
      unclaimedVenueIdsToDelete.push(String(venue.id));
    }
  }

  const allInputs: ShowStopVenueInput[] = [];
  let totalShowsScanned = 0;
  let totalTourStopsScanned = 0;

  for (const show of shows) {
    totalShowsScanned++;
    const extracted = extractVenueInputFromShowRow(show);
    if (extracted) {
      allInputs.push(extracted);
    } else {
      allInputs.push({ venueName: '', city: '' });
    }
  }

  for (const tour of tourPackages) {
    const stops = extractVenueInputsFromTourPackage(tour);
    totalTourStopsScanned += stops.length;
    allInputs.push(...stops);
  }

  const stubMap = new Map<string, GeneratedVenueStub>();
  let validStopsScanned = 0;
  let skippedInvalidOrPlaceholder = 0;
  let duplicatesCollapsed = 0;
  let matchedPreservedClaimedCount = 0;

  for (const item of allInputs) {
    const rawName = String(item.venueName || item.venue_name || item.venue || '').trim();
    const parsed = parseCityAndRegion({
      city: item.city,
      state: item.state,
      state_province: item.state_province,
      region: item.region,
      country: item.country,
    });

    if (isPlaceholderOrInvalidVenueName(rawName) || !parsed.city) {
      skippedInvalidOrPlaceholder++;
      continue;
    }

    validStopsScanned++;

    const normalizedKey = buildNormalizedVenueStubKey(rawName, parsed.city, parsed.region);

    if (preservedClaimedKeys.has(normalizedKey)) {
      matchedPreservedClaimedCount++;
      duplicatesCollapsed++;
      continue;
    }

    const existingStub = stubMap.get(normalizedKey);
    if (existingStub) {
      duplicatesCollapsed++;
      existingStub.show_count += 1;
      // Fill missing optional metadata without overwriting already-captured values
      if (!existingStub.address && item.address && String(item.address).trim()) {
        const cleanAddr = String(item.address).trim();
        existingStub.address = cleanAddr;
        existingStub.full_address = [cleanAddr, existingStub.city, existingStub.state_province, existingStub.country]
          .filter(Boolean)
          .join(', ');
      }
      if (!existingStub.country && parsed.country) {
        existingStub.country = parsed.country;
      }
      if (!existingStub.capacity && item.capacity && Number(item.capacity) > 0) {
        existingStub.capacity = Math.round(Number(item.capacity));
      }
      continue;
    }

    const cleanAddress = String(item.address || item.venue_address || '').trim();
    const fullAddress = [cleanAddress, parsed.city, parsed.stateProvince, parsed.country]
      .filter(Boolean)
      .join(', ');
    const capNum = item.capacity !== undefined && item.capacity !== null ? Number(item.capacity) : undefined;

    stubMap.set(normalizedKey, {
      id: buildDeterministicStubId(normalizedKey),
      name: rawName,
      city: parsed.city,
      state_province: parsed.stateProvince,
      state: parsed.stateProvince,
      country: parsed.country,
      address: cleanAddress,
      full_address: fullAddress,
      ...(Number.isFinite(capNum) && (capNum as number) > 0 ? { capacity: Math.round(capNum as number) } : {}),
      place_type: 'venue',
      metal_friendly: true,
      source: 'community_show_seed',
      needs_enrichment: true,
      status: 'unclaimed',
      claim_status: 'unclaimed',
      is_locked: false,
      locked_by: null,
      claimed_by: null,
      normalized_key: normalizedKey,
      show_count: 1,
    });
  }

  const stubsToInsert = Array.from(stubMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name) || a.city.localeCompare(b.city)
  );

  return {
    totalShowsScanned,
    totalTourStopsScanned,
    totalRecordsScanned: totalShowsScanned + totalTourStopsScanned,
    validStopsScanned,
    skippedInvalidOrPlaceholder,
    uniqueVenuesGenerated: stubsToInsert.length,
    duplicatesCollapsed,
    matchedPreservedClaimedCount,
    existingVenuesTotal: existingVenues.length,
    existingClaimedOrLockedCount: preservedClaimedVenueIds.length,
    existingUnclaimedToDeleteCount: unclaimedVenueIdsToDelete.length,
    preservedClaimedVenueIds,
    unclaimedVenueIdsToDelete,
    stubsToInsert,
  };
}
