/**
 * Pure, side-effect-free helpers for venue country/city normalization, trailing-comma
 * address trimming, near-duplicate stub detection, and geocoding eligibility/scoring.
 *
 * Shared by `scripts/cleanup-and-enrich-venues.ts` and Vitest unit tests.
 */

import { cleanAddressPart, extractStreetAddress } from './venueAddressUtils';

export interface CleanupVenueRecord {
  id: string;
  name?: string | null;
  city?: string | null;
  state_province?: string | null;
  country?: string | null;
  address?: string | null;
  full_address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  status?: string | null;
  deleted_at?: string | null;
  is_locked?: boolean | null;
  claimed_by?: string | null;
  claim_status?: string | null;
  created_at?: string | null;
  website?: string | null;
  phone?: string | null;
  booking_email?: string | null;
  capacity?: number | null;
}

export interface DuplicateVenueMergePlan {
  canonicalId: string;
  canonicalName: string;
  canonicalLocation: string;
  canonicalAddress: string;
  duplicateId: string;
  duplicateName: string;
  duplicateLocation: string;
  duplicateAddress: string;
  reason: string;
  showsReferencingDuplicate: string[];
  fillCanonicalAddress: string | null;
  fillCanonicalCoords: { lat: number; lng: number } | null;
}

export interface SkippedDuplicateConflict {
  firstId: string;
  firstName: string;
  secondId: string;
  secondName: string;
  reason: string;
}

export interface MapboxFeatureLike {
  place_name?: string;
  text?: string;
  address?: string;
  relevance?: number;
  place_type?: string[];
  center?: [number, number];
  context?: Array<{ id?: string; text?: string; short_code?: string }>;
}

const US_COUNTRY_ALIASES = new Set([
  'united states',
  'united states of america',
  'usa',
  'u.s.a.',
  'u.s.',
  'us',
]);

// Disjoint from all 50 US states + DC/territories.
export const CANADIAN_PROVINCE_CODES = new Set([
  'AB',
  'BC',
  'MB',
  'NB',
  'NL',
  'NS',
  'NT',
  'NU',
  'ON',
  'PE',
  'QC',
  'SK',
  'YT',
]);

const CANADIAN_PROVINCE_NAMES = new Set([
  'alberta',
  'british columbia',
  'manitoba',
  'new brunswick',
  'newfoundland',
  'newfoundland and labrador',
  'nova scotia',
  'northwest territories',
  'nunavut',
  'ontario',
  'prince edward island',
  'quebec',
  'québec',
  'saskatchewan',
  'yukon',
]);

// Unambiguous international city names (excludes US namesakes like London, Birmingham, Paris, Melbourne).
const KNOWN_CITY_COUNTRY_MAP: Record<string, string> = {
  // United Kingdom
  glasgow: 'United Kingdom',
  edinburgh: 'United Kingdom',
  manchester: 'United Kingdom',
  bristol: 'United Kingdom',
  cardiff: 'United Kingdom',
  belfast: 'United Kingdom',
  leeds: 'United Kingdom',
  nottingham: 'United Kingdom',
  sheffield: 'United Kingdom',
  liverpool: 'United Kingdom',
  'newcastle upon tyne': 'United Kingdom',
  brighton: 'United Kingdom',
  southampton: 'United Kingdom',
  // Netherlands
  leeuwarden: 'Netherlands',
  amsterdam: 'Netherlands',
  rotterdam: 'Netherlands',
  eindhoven: 'Netherlands',
  tilburg: 'Netherlands',
  utrecht: 'Netherlands',
  groningen: 'Netherlands',
  arnhem: 'Netherlands',
  nijmegen: 'Netherlands',
  // Canada
  toronto: 'Canada',
  montreal: 'Canada',
  montréal: 'Canada',
  vancouver: 'Canada',
  calgary: 'Canada',
  edmonton: 'Canada',
  ottawa: 'Canada',
  winnipeg: 'Canada',
  halifax: 'Canada',
  'quebec city': 'Canada',
  saskatoon: 'Canada',
  regina: 'Canada',
  // Continental Europe
  berlin: 'Germany',
  munich: 'Germany',
  münchen: 'Germany',
  hamburg: 'Germany',
  cologne: 'Germany',
  köln: 'Germany',
  frankfurt: 'Germany',
  stuttgart: 'Germany',
  leipzig: 'Germany',
  dortmund: 'Germany',
  bochum: 'Germany',
  oberhausen: 'Germany',
  dresden: 'Germany',
  nuremberg: 'Germany',
  nürnberg: 'Germany',
  stockholm: 'Sweden',
  gothenburg: 'Sweden',
  göteborg: 'Sweden',
  malmo: 'Sweden',
  malmö: 'Sweden',
  oslo: 'Norway',
  bergen: 'Norway',
  copenhagen: 'Denmark',
  helsinki: 'Finland',
  tampere: 'Finland',
  turku: 'Finland',
  prague: 'Czech Republic',
  brno: 'Czech Republic',
  vienna: 'Austria',
  wien: 'Austria',
  zurich: 'Switzerland',
  zürich: 'Switzerland',
  geneva: 'Switzerland',
  basel: 'Switzerland',
  brussels: 'Belgium',
  antwerp: 'Belgium',
  ghent: 'Belgium',
  barcelona: 'Spain',
  madrid: 'Spain',
  bilbao: 'Spain',
  milan: 'Italy',
  milano: 'Italy',
  rome: 'Italy',
  roma: 'Italy',
  bologna: 'Italy',
  turin: 'Italy',
  lisbon: 'Portugal',
  porto: 'Portugal',
  warsaw: 'Poland',
  krakow: 'Poland',
  kraków: 'Poland',
  gdansk: 'Poland',
  wroclaw: 'Poland',
  // Asia / Oceania / Latin America
  tokyo: 'Japan',
  osaka: 'Japan',
  nagoya: 'Japan',
  kyoto: 'Japan',
  sydney: 'Australia',
  brisbane: 'Australia',
  perth: 'Australia',
  adelaide: 'Australia',
  auckland: 'New Zealand',
  wellington: 'New Zealand',
  'mexico city': 'Mexico',
  cdmx: 'Mexico',
  guadalajara: 'Mexico',
  monterrey: 'Mexico',
  bogota: 'Colombia',
  bogotá: 'Colombia',
  'sao paulo': 'Brazil',
  'são paulo': 'Brazil',
  'buenos aires': 'Argentina',
  santiago: 'Chile',
};

const CITY_TYPO_ENTRIES: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /^colorodo springs$/i, replacement: 'Colorado Springs' },
  { pattern: /^colorodo\b/i, replacement: 'Colorado' },
  { pattern: /^ausbury park$/i, replacement: 'Asbury Park' },
  { pattern: /^philidelphia$/i, replacement: 'Philadelphia' },
  { pattern: /^minneaplis$/i, replacement: 'Minneapolis' },
  { pattern: /^seatle$/i, replacement: 'Seattle' },
  { pattern: /^chigaco$/i, replacement: 'Chicago' },
  { pattern: /^chicgo$/i, replacement: 'Chicago' },
  { pattern: /^detriot$/i, replacement: 'Detroit' },
  { pattern: /^pheonix$/i, replacement: 'Phoenix' },
  { pattern: /^los angelos$/i, replacement: 'Los Angeles' },
  { pattern: /^san fransisco$/i, replacement: 'San Francisco' },
  { pattern: /^san franciso$/i, replacement: 'San Francisco' },
  { pattern: /^indinapolis$/i, replacement: 'Indianapolis' },
  { pattern: /^indianpolis$/i, replacement: 'Indianapolis' },
  { pattern: /^cincinatti$/i, replacement: 'Cincinnati' },
  { pattern: /^cincinati$/i, replacement: 'Cincinnati' },
  { pattern: /^albuqurque$/i, replacement: 'Albuquerque' },
  { pattern: /^albequerque$/i, replacement: 'Albuquerque' },
  { pattern: /^nashvile$/i, replacement: 'Nashville' },
  { pattern: /^portand$/i, replacement: 'Portland' },
  { pattern: /^broolyn$/i, replacement: 'Brooklyn' },
  { pattern: /^baltimor$/i, replacement: 'Baltimore' },
  { pattern: /^oklahoma cty$/i, replacement: 'Oklahoma City' },
  { pattern: /^tornto$/i, replacement: 'Toronto' },
  { pattern: /^monteal$/i, replacement: 'Montreal' },
  { pattern: /^vanscouver$/i, replacement: 'Vancouver' },
  { pattern: /^glasow$/i, replacement: 'Glasgow' },
  { pattern: /^leewarden$/i, replacement: 'Leeuwarden' },
  { pattern: /^leewaurden$/i, replacement: 'Leeuwarden' },
];

const METRO_AREA_GROUPS: string[][] = [
  ['orlando', 'winter park', 'casselberry', 'altamonte springs', 'kissimmee'],
  ['austin', 'round rock', 'cedar park', 'pflugerville'],
  ['dallas', 'fort worth', 'arlington', 'denton', 'irving', 'plano', 'garland'],
  ['minneapolis', 'st paul', 'saint paul'],
  ['los angeles', 'hollywood', 'west hollywood', 'north hollywood', 'santa ana', 'anaheim', 'pomona'],
  ['chicago', 'joliet', 'evanston', 'berwyn', 'oak park', 'west chicago'],
  ['boston', 'cambridge', 'somerville', 'allston'],
  ['seattle', 'tacoma', 'bellevue'],
  ['miami', 'fort lauderdale', 'hialeah', 'pompano beach', 'west palm beach'],
  ['tampa', 'st petersburg', 'saint petersburg', 'clearwater', 'ybor city'],
  ['denver', 'englewood', 'aurora', 'lakewood'],
  ['detroit', 'ferndale', 'royal oak', 'pontiac', 'hamtramck'],
  ['new york', 'nyc', 'brooklyn', 'queens', 'manhattan', 'bronx', 'ridgewood'],
  ['phoenix', 'mesa', 'tempe', 'scottsdale', 'glendale'],
  ['san francisco', 'oakland', 'berkeley', 'san jose'],
  ['atlanta', 'decatur', 'marietta'],
  ['baltimore', 'towson', 'dundalk'],
  ['washington', 'silver spring', 'arlington'],
  ['raleigh', 'durham', 'chapel hill', 'carrboro'],
  ['salt lake city', 'murray', 'south salt lake'],
];

const METRO_GROUP_BY_CITY = new Map<string, number>();
METRO_AREA_GROUPS.forEach((group, idx) => {
  for (const city of group) {
    METRO_GROUP_BY_CITY.set(city, idx);
  }
});

const STEM_STOP_WORDS = new Set([
  'the',
  'club',
  'bar',
  'venue',
  'live',
  'hall',
  'room',
  'theater',
  'theatre',
  'commons',
  'lounge',
  'house',
  'tavern',
  'saloon',
  'brewery',
  'brewing',
  'music',
  'center',
  'centre',
  'pavilion',
  'amphitheater',
  'amphitheatre',
  'stage',
  'space',
]);

const CONCRETE_VENUE_WORDS_RE =
  /\b(hall|club|bar|theater|theatre|arena|stadium|center|centre|amphitheater|amphitheatre|pavilion|commons|brewery|brewing|saloon|lounge|tavern|ballroom|room|house|warehouse|garage|auditorium|arcade|cafe|café|grill|pub|taproom|garden|gardens|park|bowl|coliseum|palace|ballroom|opera|factory|foundry|mill|loft|basement|cellar|lodge|legion|vfw|hallway|shrine|civic|convention|fairgrounds?)\b/i;

const VAGUE_NAME_RE =
  /\b(tba|tbd|secret\s+location|various\s+venues?|multiple\s+venues?|private\s+party|house\s+show|diy\s+space|unknown|local\s+stage|local\s+venue|tour\s+stop|pending)\b/i;

const FEST_ONLY_NAME_RE = /\b(deathfest|metalfest|gorefest|slamfest|thrashfest|blackfest|fest|festival|open\s*air)\b/i;

export function isUsCountryValue(val: unknown): boolean {
  const cleaned = cleanAddressPart(val).toLowerCase();
  if (!cleaned) return false;
  return US_COUNTRY_ALIASES.has(cleaned);
}

/**
 * Strips trailing commas, semicolons, and stray whitespace from populated street addresses
 * while leaving internal commas intact (e.g., `"1950 Market Center Blvd,"` -> `"1950 Market Center Blvd"`).
 */
export function trimAddressPunctuation(val: unknown): string {
  const cleaned = cleanAddressPart(val);
  if (!cleaned) return '';
  return cleaned
    .replace(/\s*,\s*/g, ', ')
    .replace(/[,;\s]+$/g, '')
    .replace(/^[,;\s]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeCityTypo(city: unknown): string | null {
  const raw = typeof city === 'string' ? city.trim() : '';
  if (!raw) return null;
  let next = raw.replace(/\s+/g, ' ');
  for (const { pattern, replacement } of CITY_TYPO_ENTRIES) {
    if (pattern.test(next)) {
      next = next.replace(pattern, replacement);
    }
  }
  return next !== raw ? next : null;
}

export function inferVenueCountry(
  venue: Pick<CleanupVenueRecord, 'city' | 'state_province' | 'country'>,
  linkedShowCountries: Array<string | null | undefined> = []
): { nextCountry: string; reason: string } | null {
  const currentCountry = cleanAddressPart(venue.country);
  const canOverride = !currentCountry || isUsCountryValue(currentCountry);
  if (!canOverride) return null;

  const rawState = cleanAddressPart(venue.state_province);
  const upperState = rawState.replace(/[.,]/g, '').trim().toUpperCase();
  const lowerState = rawState.toLowerCase();

  // 1) Disjoint Canadian province codes & names
  if (CANADIAN_PROVINCE_CODES.has(upperState) || CANADIAN_PROVINCE_NAMES.has(lowerState)) {
    return { nextCountry: 'Canada', reason: `state_province=${rawState}` };
  }

  // 2) Linked shows country consensus (must be unanimous non-US across populated show countries)
  const populatedShowCountries = Array.from(
    new Set(
      linkedShowCountries
        .map((c) => cleanAddressPart(c))
        .filter(Boolean)
    )
  );
  if (populatedShowCountries.length === 1) {
    const showCountry = populatedShowCountries[0];
    if (!isUsCountryValue(showCountry) && showCountry.toLowerCase() !== currentCountry.toLowerCase()) {
      return { nextCountry: showCountry, reason: `linked shows country="${showCountry}"` };
    }
  }

  // 3) Unambiguous international city match (after typo normalization)
  const rawCity = cleanAddressPart(venue.city);
  const normalizedCity = (normalizeCityTypo(rawCity) || rawCity).toLowerCase();
  if (normalizedCity && KNOWN_CITY_COUNTRY_MAP[normalizedCity]) {
    const inferred = KNOWN_CITY_COUNTRY_MAP[normalizedCity];
    if (inferred.toLowerCase() !== currentCountry.toLowerCase()) {
      return { nextCountry: inferred, reason: `known city="${rawCity}"` };
    }
  }

  return null;
}

export function normalizeCityForMetro(city: unknown): string {
  const raw = cleanAddressPart(city);
  if (!raw) return '';
  const fixed = normalizeCityTypo(raw) || raw;
  return fixed
    .toLowerCase()
    .replace(/\b(st\.?|saint)\b/g, 'st')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function areCitiesInSameMetro(
  cityA: unknown,
  stateA: unknown,
  cityB: unknown,
  stateB: unknown
): boolean {
  const normA = normalizeCityForMetro(cityA);
  const normB = normalizeCityForMetro(cityB);
  if (!normA || !normB) return false;

  const sA = cleanAddressPart(stateA).toLowerCase().replace(/[.,]/g, '');
  const sB = cleanAddressPart(stateB).toLowerCase().replace(/[.,]/g, '');
  if (sA && sB && sA !== sB) return false;

  if (normA === normB) return true;

  const groupA = METRO_GROUP_BY_CITY.get(normA);
  const groupB = METRO_GROUP_BY_CITY.get(normB);
  return groupA !== undefined && groupA === groupB;
}

export function normalizeVenueStem(name: unknown): string {
  const raw = cleanAddressPart(name).toLowerCase();
  if (!raw) return '';
  const tokens = raw
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const filtered = tokens.filter((t) => !STEM_STOP_WORDS.has(t));
  if (filtered.length > 0) return filtered.join(' ');
  return tokens.join(' ');
}

function normalizeAddressForCompare(addr: unknown): string {
  return trimAddressPunctuation(addr)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(street|st)\b/g, 'st')
    .replace(/\b(avenue|ave)\b/g, 'ave')
    .replace(/\b(boulevard|blvd)\b/g, 'blvd')
    .replace(/\b(road|rd)\b/g, 'rd')
    .replace(/\b(drive|dr)\b/g, 'dr')
    .replace(/\s+/g, ' ')
    .trim();
}

function isProtectedVenue(v: CleanupVenueRecord): boolean {
  return Boolean(v.is_locked || v.claimed_by || String(v.claim_status || '').toLowerCase() === 'claimed');
}

function countPopulatedFields(v: CleanupVenueRecord): number {
  const fields = [v.address, v.full_address, v.lat, v.lng, v.website, v.phone, v.booking_email, v.capacity, v.state_province, v.country];
  return fields.filter((f) => f !== null && f !== undefined && String(f).trim() !== '').length;
}

function pickValidCoords(v: CleanupVenueRecord): { lat: number; lng: number } | null {
  const lat = typeof v.lat === 'number' ? v.lat : Number(v.lat);
  const lng = typeof v.lng === 'number' ? v.lng : Number(v.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function formatVenueLoc(v: CleanupVenueRecord): string {
  return [v.city, v.state_province, v.country].map((x) => cleanAddressPart(x)).filter(Boolean).join(', ') || 'Unknown location';
}

function matchVenuePairReason(a: CleanupVenueRecord, b: CleanupVenueRecord): string | null {
  if (!areCitiesInSameMetro(a.city, a.state_province, b.city, b.state_province)) {
    return null;
  }

  const nameA = cleanAddressPart(a.name).toLowerCase().replace(/\s+/g, ' ');
  const nameB = cleanAddressPart(b.name).toLowerCase().replace(/\s+/g, ' ');
  if (!nameA || !nameB) return null;

  const stemA = normalizeVenueStem(a.name);
  const stemB = normalizeVenueStem(b.name);
  if (!stemA || !stemB) return null;

  const sameCity = normalizeCityForMetro(a.city) === normalizeCityForMetro(b.city);

  // Guard against merging distinct physical locations in the same metro
  const addrA = normalizeAddressForCompare(extractStreetAddress(a));
  const addrB = normalizeAddressForCompare(extractStreetAddress(b));
  if (addrA && addrB && addrA !== addrB) {
    return null;
  }

  if (nameA === nameB) {
    return sameCity ? 'exact name + same city' : 'exact name + same metro';
  }

  if (stemA === stemB && stemA.length >= 4) {
    return sameCity ? `matching stem "${stemA}" + same city` : `matching stem "${stemA}" + same metro`;
  }

  // Stem prefix/containment (only when shorter stem has >= 6 chars to avoid noisy hits)
  const shorter = stemA.length <= stemB.length ? stemA : stemB;
  const longer = stemA.length <= stemB.length ? stemB : stemA;
  if (shorter.length >= 6 && (longer.startsWith(`${shorter} `) || longer.endsWith(` ${shorter}`))) {
    return sameCity ? `stem prefix "${shorter}" + same city` : `stem prefix "${shorter}" + same metro`;
  }

  return null;
}

function compareCanonicalPriority(
  a: CleanupVenueRecord,
  b: CleanupVenueRecord,
  showIdsByVenueId: Map<string, string[]>
): number {
  const protA = isProtectedVenue(a) ? 1 : 0;
  const protB = isProtectedVenue(b) ? 1 : 0;
  if (protA !== protB) return protB - protA;

  const addrA = trimAddressPunctuation(extractStreetAddress(a)) ? 1 : 0;
  const addrB = trimAddressPunctuation(extractStreetAddress(b)) ? 1 : 0;
  if (addrA !== addrB) return addrB - addrA;

  const showsA = (showIdsByVenueId.get(a.id) || []).length;
  const showsB = (showIdsByVenueId.get(b.id) || []).length;
  if (showsA !== showsB) return showsB - showsA;

  const popA = countPopulatedFields(a);
  const popB = countPopulatedFields(b);
  if (popA !== popB) return popB - popA;

  const timeA = a.created_at ? Date.parse(a.created_at) : Number.MAX_SAFE_INTEGER;
  const timeB = b.created_at ? Date.parse(b.created_at) : Number.MAX_SAFE_INTEGER;
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) return timeA - timeB;

  return String(a.id).localeCompare(String(b.id));
}

export function detectDuplicateVenueMerges(
  venues: CleanupVenueRecord[],
  showIdsByVenueId: Map<string, string[]> = new Map()
): { merges: DuplicateVenueMergePlan[]; conflicts: SkippedDuplicateConflict[] } {
  const active = venues.filter((v) => v && v.id && !v.deleted_at);
  const merges: DuplicateVenueMergePlan[] = [];
  const conflicts: SkippedDuplicateConflict[] = [];
  const consumedDuplicateIds = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (consumedDuplicateIds.has(a.id) || consumedDuplicateIds.has(b.id)) continue;

      const reason = matchVenuePairReason(a, b);
      if (!reason) continue;

      if (isProtectedVenue(a) && isProtectedVenue(b)) {
        conflicts.push({
          firstId: a.id,
          firstName: cleanAddressPart(a.name) || a.id,
          secondId: b.id,
          secondName: cleanAddressPart(b.name) || b.id,
          reason: `both venues are claimed/locked (${reason})`,
        });
        continue;
      }

      const [canonical, duplicate] =
        compareCanonicalPriority(a, b, showIdsByVenueId) <= 0 ? [a, b] : [b, a];

      const canonicalAddress = trimAddressPunctuation(extractStreetAddress(canonical));
      const duplicateAddress = trimAddressPunctuation(extractStreetAddress(duplicate));
      const fillCanonicalAddress = !canonicalAddress && duplicateAddress ? duplicateAddress : null;
      const canonicalCoords = pickValidCoords(canonical);
      const duplicateCoords = pickValidCoords(duplicate);
      const fillCanonicalCoords = !canonicalCoords && duplicateCoords ? duplicateCoords : null;

      consumedDuplicateIds.add(duplicate.id);
      merges.push({
        canonicalId: canonical.id,
        canonicalName: cleanAddressPart(canonical.name) || canonical.id,
        canonicalLocation: formatVenueLoc(canonical),
        canonicalAddress,
        duplicateId: duplicate.id,
        duplicateName: cleanAddressPart(duplicate.name) || duplicate.id,
        duplicateLocation: formatVenueLoc(duplicate),
        duplicateAddress,
        reason,
        showsReferencingDuplicate: showIdsByVenueId.get(duplicate.id) || [],
        fillCanonicalAddress,
        fillCanonicalCoords,
      });
    }
  }

  return { merges, conflicts };
}

export function shouldSkipGeocodingVenue(
  venue: CleanupVenueRecord
): { skip: boolean; reason?: string } {
  if (venue.deleted_at) {
    return { skip: true, reason: 'archived/deleted' };
  }
  if (trimAddressPunctuation(extractStreetAddress(venue))) {
    return { skip: true, reason: 'already has street_address' };
  }
  const city = cleanAddressPart(venue.city);
  if (!city) {
    return { skip: true, reason: 'missing city' };
  }
  const name = cleanAddressPart(venue.name);
  if (!name) {
    return { skip: true, reason: 'missing venue name' };
  }
  if (VAGUE_NAME_RE.test(name)) {
    return { skip: true, reason: 'vague/placeholder venue name' };
  }
  if (FEST_ONLY_NAME_RE.test(name) && !CONCRETE_VENUE_WORDS_RE.test(name)) {
    return { skip: true, reason: 'festival-only name without concrete venue' };
  }
  return { skip: false };
}

export function selectHighConfidenceMapboxFeature(
  features: MapboxFeatureLike[],
  venue: Pick<CleanupVenueRecord, 'name' | 'city' | 'state_province' | 'country'>
): { address: string; lat: number; lng: number; relevance: number; placeType: string } | null {
  if (!Array.isArray(features) || features.length === 0) return null;
  const targetCity = normalizeCityForMetro(venue.city);

  for (const feat of features) {
    const relevance = typeof feat.relevance === 'number' ? feat.relevance : 0;
    if (relevance < 0.8) continue;

    const types = Array.isArray(feat.place_type) ? feat.place_type : [];
    const primaryType = types.find((t) => t === 'poi' || t === 'address');
    if (!primaryType) continue;

    const center = feat.center;
    if (!Array.isArray(center) || center.length < 2) continue;
    const lng = Number(center[0]);
    const lat = Number(center[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    // Confirm city alignment when Mapbox provides place context
    const placeCtx = Array.isArray(feat.context)
      ? feat.context.find((c) => String(c.id || '').startsWith('place.'))
      : undefined;
    if (targetCity && placeCtx?.text) {
      const ctxCity = normalizeCityForMetro(placeCtx.text);
      if (ctxCity && ctxCity !== targetCity && !areCitiesInSameMetro(ctxCity, venue.state_province, targetCity, venue.state_province)) {
        continue;
      }
    }

    // Build clean street address string without venue-name duplication or trailing commas
    let rawStreet = '';
    if (primaryType === 'address') {
      rawStreet = [feat.address, feat.text].filter(Boolean).join(' ').trim();
    } else if (typeof feat.place_name === 'string') {
      const segments = feat.place_name.split(',').map((s) => s.trim()).filter(Boolean);
      // For POI results, segments[0] is typically venue name and segments[1] is street address
      if (segments.length >= 2 && /\d/.test(segments[1])) {
        rawStreet = segments[1];
      }
    }

    const cleanedStreet = trimAddressPunctuation(rawStreet);
    if (!cleanedStreet || !/\d/.test(cleanedStreet)) continue;

    return {
      address: cleanedStreet,
      lat,
      lng,
      relevance,
      placeType: primaryType,
    };
  }

  return null;
}
