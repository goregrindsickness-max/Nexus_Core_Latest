/**
 * Shared venue street-address normalization, bidirectional fill, and Google Maps fallback helpers.
 *
 * Leaf module (imports only canonicalTourStopUtils) so browser components,
 * server routes, importers, and CLI backfill scripts share identical matching and query logic.
 */

import { normalizeCityName, normalizeVenueName } from './canonicalTourStopUtils';

const PLACEHOLDER_ADDRESS_VALUES = new Set([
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
  'address tba',
  'tba street',
  'street tba',
  'pending',
]);

const GENERIC_VENUE_LABELS = new Set([
  '',
  'null',
  'undefined',
  'tba',
  'tbd',
  'n/a',
  'na',
  'none',
  'unknown',
  'venue',
  'live venue',
  'live stage',
  'underground venue',
  'music venue',
  'local stage',
  'local venue',
  'tour stop',
]);

export interface VenueLocationLike {
  id?: string | null;
  venue_id?: string | null;
  name?: string | null;
  venue_name?: string | null;
  venue?: string | null;
  street_address?: string | null;
  venue_address?: string | null;
  address?: string | null;
  full_address?: string | null;
  fullAddress?: string | null;
  city?: string | null;
  state?: string | null;
  state_province?: string | null;
  country?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
}

export interface BidirectionalAddressResult {
  effectiveShowAddress: string;
  shouldUpdateVenueAddress: boolean;
  nextVenueAddress: string;
  source: 'show' | 'venue' | 'none';
}

export function isPopulatedAddressValue(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_ADDRESS_VALUES.has(trimmed.toLowerCase());
}

export function cleanAddressPart(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_ADDRESS_VALUES.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

function cleanVenueNamePart(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (GENERIC_VENUE_LABELS.has(lower) || lower.endsWith(' local stage')) {
    return '';
  }
  return trimmed;
}

export function extractStreetAddress(input: VenueLocationLike | null | undefined): string {
  if (!input || typeof input !== 'object') return '';
  const candidates = [
    input.street_address,
    input.venue_address,
    input.address,
    input.full_address,
    input.fullAddress,
  ];
  for (const candidate of candidates) {
    const cleaned = cleanAddressPart(candidate);
    if (cleaned) return cleaned;
  }
  return '';
}

const VENUE_SUFFIX_WORDS = new Set([
  'theater',
  'theatre',
  'club',
  'bar',
  'live',
  'hall',
  'room',
]);

function normalizeStateToken(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeVenueKeyToken(rawName: string, rawCity: string): string {
  const base = normalizeVenueName(rawName, rawCity)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';
  const withoutThe = base.replace(/^the\s+/i, '').trim();
  const tokens = withoutThe.split(' ').filter(Boolean);
  while (tokens.length > 1 && VENUE_SUFFIX_WORDS.has(tokens[tokens.length - 1])) {
    tokens.pop();
  }
  return tokens.join(' ').trim() || withoutThe;
}

/**
 * Normalizes `(venue_name, city, state)` into a deterministic cross-matching key
 * shared between `public.venues` and `public.shows`.
 */
export function normalizeVenueAddressKey(input: {
  venue_name?: string | null;
  venue?: string | null;
  name?: string | null;
  city?: string | null;
  state?: string | null;
  state_province?: string | null;
}): string {
  const rawName = cleanVenueNamePart(input.venue_name ?? input.name ?? input.venue);
  const rawCity = cleanAddressPart(input.city);
  const normName = normalizeVenueKeyToken(rawName, rawCity);
  const normCity = normalizeCityName(rawCity);
  const normState = normalizeStateToken(input.state ?? input.state_province);
  if (!normName || !normCity) return '';
  return `${normName}|${normCity}|${normState}`;
}

export function normalizeVenueCityOnlyKey(input: {
  venue_name?: string | null;
  venue?: string | null;
  name?: string | null;
  city?: string | null;
}): string {
  const rawName = cleanVenueNamePart(input.venue_name ?? input.name ?? input.venue);
  const rawCity = cleanAddressPart(input.city);
  const normName = normalizeVenueKeyToken(rawName, rawCity);
  const normCity = normalizeCityName(rawCity);
  if (!normName || !normCity) return '';
  return `${normName}|${normCity}`;
}

/**
 * Finds the best matching venue stub for a show location:
 * 1) Explicit venue_id match
 * 2) Exact normalized `venue_name|city|state` match
 * 3) Normalized `venue_name|city` match when either side lacks state
 */
export function findMatchingVenueByAddressKey<T extends VenueLocationLike>(
  venues: T[],
  input: VenueLocationLike
): T | null {
  if (!Array.isArray(venues) || venues.length === 0) return null;

  const targetId = cleanAddressPart(input.venue_id ?? input.id).toLowerCase();
  if (targetId) {
    const idMatch = venues.find(
      (v) => v && cleanAddressPart(v.id ?? v.venue_id).toLowerCase() === targetId
    );
    if (idMatch) return idMatch;
  }

  const exactKey = normalizeVenueAddressKey(input);
  const targetState = normalizeStateToken(input.state ?? input.state_province);
  const cityKey = normalizeVenueCityOnlyKey(input);

  if (exactKey) {
    const exactMatch = venues.find((v) => v && normalizeVenueAddressKey(v) === exactKey);
    if (exactMatch) return exactMatch;
  }

  if (cityKey) {
    const looseMatch = venues.find((v) => {
      if (!v) return false;
      if (normalizeVenueCityOnlyKey(v) !== cityKey) return false;
      const vState = normalizeStateToken(v.state ?? v.state_province);
      if (targetState && vState && targetState !== vState) return false;
      return true;
    });
    if (looseMatch) return looseMatch;
  }

  return null;
}

/**
 * Resolves bidirectional non-destructive street address backfill between a show and its venue stub.
 * - Show missing, venue populated -> fill show from venue.
 * - Show populated, venue missing -> signal update to venue stub.
 * - Never overwrites an already-populated address on either side.
 */
export function resolveBidirectionalVenueAddress(
  showAddress: unknown,
  venueAddress: unknown
): BidirectionalAddressResult {
  const cleanShow = cleanAddressPart(showAddress);
  const cleanVenue = cleanAddressPart(venueAddress);

  if (cleanShow) {
    return {
      effectiveShowAddress: cleanShow,
      shouldUpdateVenueAddress: !cleanVenue,
      nextVenueAddress: cleanVenue || cleanShow,
      source: 'show',
    };
  }

  if (cleanVenue) {
    return {
      effectiveShowAddress: cleanVenue,
      shouldUpdateVenueAddress: false,
      nextVenueAddress: cleanVenue,
      source: 'venue',
    };
  }

  return {
    effectiveShowAddress: '',
    shouldUpdateVenueAddress: false,
    nextVenueAddress: '',
    source: 'none',
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendIfNotIncluded(parts: string[], candidate: string) {
  if (!candidate) return;
  const candidateLower = candidate.toLowerCase();
  const boundaryRe = new RegExp(`(^|[^a-z0-9])${escapeRegex(candidateLower)}([^a-z0-9]|$)`, 'i');
  const alreadyPresent = parts.some((p) => {
    const pLower = p.toLowerCase();
    return pLower === candidateLower || boundaryRe.test(pLower);
  });
  if (!alreadyPresent) {
    parts.push(candidate);
  }
}

function parseValidCoords(input: VenueLocationLike | null | undefined): { lat: number; lng: number } | null {
  if (!input) return null;
  const lat = typeof input.lat === 'number' ? input.lat : Number(input.lat);
  const lng = typeof input.lng === 'number' ? input.lng : Number(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export interface BuildVenueMapsQueryOptions {
  /** When true, prepend venue_name even when street_address is populated (used by Black Book links). */
  includeVenueNameWithAddress?: boolean;
}

/**
 * Formats a clean Google Maps search/directions query string:
 * - Prefers `street_address` (appending city/state/country if missing from the string)
 * - Falls back gracefully to `venue_name, city, state, country`
 * - Never emits blank, `null`, `undefined`, or placeholder fragments.
 */
export function buildVenueMapsQuery(
  input: VenueLocationLike | string | null | undefined,
  options?: BuildVenueMapsQueryOptions
): string {
  if (!input) return '';
  if (typeof input === 'string') {
    return cleanAddressPart(input);
  }

  const venueName = cleanVenueNamePart(input.venue_name ?? input.name ?? input.venue);
  const streetAddress = extractStreetAddress(input);
  const city = cleanAddressPart(input.city);
  const state = cleanAddressPart(input.state ?? input.state_province);
  const country = cleanAddressPart(input.country);

  const parts: string[] = [];

  if (streetAddress) {
    if (options?.includeVenueNameWithAddress) {
      appendIfNotIncluded(parts, venueName);
    }
    appendIfNotIncluded(parts, streetAddress);
    appendIfNotIncluded(parts, city);
    appendIfNotIncluded(parts, state);
    appendIfNotIncluded(parts, country);
    return parts.join(', ');
  }

  appendIfNotIncluded(parts, venueName);
  appendIfNotIncluded(parts, city);
  appendIfNotIncluded(parts, state);
  appendIfNotIncluded(parts, country);

  return parts.join(', ');
}

export function buildGoogleMapsSearchUrl(
  input: VenueLocationLike | string | null | undefined,
  options?: BuildVenueMapsQueryOptions
): string | null {
  if (!input) return null;
  if (typeof input !== 'string') {
    const coords = parseValidCoords(input);
    if (coords) {
      return `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`;
    }
  }
  const query = buildVenueMapsQuery(input, options);
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildGoogleMapsDirectionsUrl(
  input: VenueLocationLike | string | null | undefined
): string | null {
  if (!input) return null;
  if (typeof input !== 'string') {
    const coords = parseValidCoords(input);
    if (coords) {
      return `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`;
    }
  }
  const query = buildVenueMapsQuery(input);
  if (!query) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

export function buildAppleMapsUrl(
  input: VenueLocationLike | string | null | undefined,
  mode: 'search' | 'directions' = 'search'
): string | null {
  const query = buildVenueMapsQuery(input);
  if (!query) return null;
  const param = mode === 'directions' ? 'daddr' : 'q';
  return `https://maps.apple.com/?${param}=${encodeURIComponent(query)}`;
}
