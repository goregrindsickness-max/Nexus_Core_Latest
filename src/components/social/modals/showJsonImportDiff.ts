/**
 * Smart Upsert / Diff-Merge helpers for the Post Show Console JSON importer.
 *
 * Matches incoming JSON entries against existing show rows by:
 *   1) Explicit `id` (when provided)
 *   2) Canonical key (normalized `title` + `date` + `city`/`state`, reusing canonicalTourStopUtils)
 *
 * Guarantees non-destructive merging: null / empty incoming fields never overwrite
 * populated values on existing shows or form state.
 * Also computes bidirectional non-destructive `street_address` fill against `public.venues`.
 */

import {
  areSameCanonicalStop,
  normalizeCityName,
  normalizeIsoDate as normalizeCanonicalIsoDate,
  sanitizeHeadlinerFormatting,
} from '../../../utils/canonicalTourStopUtils';
import {
  cleanAddressPart,
  extractStreetAddress,
  findMatchingVenueByAddressKey,
  resolveBidirectionalVenueAddress,
  type VenueLocationLike,
} from '../../../utils/venueAddressUtils';
import type { NormalizedShowImport } from './showJsonImportUtils';
import type { TicketTier } from '../../../types';

export type ShowImportDiffStatus = 'new' | 'update' | 'unchanged';

export interface ShowImportDiffEntry {
  index: number;
  status: ShowImportDiffStatus;
  matchedBy: 'id' | 'canonical' | 'none';
  matchedShow: Record<string, any> | null;
  matchedVenue: VenueLocationLike | null;
  changedFields: string[];
  /** True when the effective show street_address was filled from the matching venue stub. */
  filledAddressFromVenue: boolean;
  /** True when the incoming show has a street_address and the matching venue stub lacks one. */
  willUpdateVenueAddress: boolean;
  /** Effective street address after bidirectional non-destructive resolution. */
  effectiveStreetAddress: string;
  /** Non-destructively merged import payload ready for applying to form/batch state. */
  mergedImport: NormalizedShowImport;
}

export interface ShowImportPreviewSummary {
  items: ShowImportDiffEntry[];
  newCount: number;
  updateCount: number;
  unchangedCount: number;
  venueFillCount: number;
  venueStubUpdateCount: number;
}

function normalizeStateForKey(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleForKey(raw?: unknown, venueHint?: unknown): string {
  const sanitized = sanitizeHeadlinerFormatting(raw, venueHint);
  return sanitized
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readExistingString(show: Record<string, any>, ...keys: string[]): string {
  for (const key of keys) {
    const val = show[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function readExistingArray(show: Record<string, any>, ...keys: string[]): string[] {
  for (const key of keys) {
    const val = show[key];
    if (Array.isArray(val)) {
      const items = val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object') {
            return String(item.band_name ?? item.name ?? item.title ?? '').trim();
          }
          return '';
        })
        .filter(Boolean);
      if (items.length > 0) return items;
    } else if (typeof val === 'string' && val.trim()) {
      const items = val
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length > 0) return items;
    }
  }
  return [];
}

function readExistingTiers(show: Record<string, any>): TicketTier[] {
  const raw = show.ticket_tiers ?? show.custom_ticket_tiers;
  if (Array.isArray(raw)) return raw;
  return [];
}

function normalizeStringForDiff(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizePriceForDiff(val: string): string {
  const cleaned = val.trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned === 'free' || cleaned === '$0' || cleaned === '0') return 'free';
  return cleaned.replace(/[^0-9.a-z$]/g, '');
}

function normalizeListSignature(items: string[]): string {
  return items
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join('|');
}

function normalizeTiersSignature(tiers: TicketTier[]): string {
  return tiers
    .map((t) => `${String(t.name || '').trim().toLowerCase()}:${Number(t.price || 0)}:${Number(t.capacity || 0)}`)
    .sort()
    .join('|');
}

/**
 * Builds canonical matching key: `normalizedTitle|isoDate|normalizedCity|normalizedState`.
 */
export function buildShowCanonicalUpsertKey(input: {
  title?: unknown;
  headliner?: unknown;
  name?: unknown;
  date?: unknown;
  show_date?: unknown;
  city?: unknown;
  state?: unknown;
  state_province?: unknown;
  venue_name?: unknown;
  venue?: unknown;
}): string {
  const date = normalizeCanonicalIsoDate(input.date ?? input.show_date);
  const city = normalizeCityName(input.city);
  const state = normalizeStateForKey(input.state ?? input.state_province);
  const title = normalizeTitleForKey(
    input.headliner ?? input.title ?? input.name,
    input.venue_name ?? input.venue
  );
  if (!date || !city || !title) return '';
  return `${title}|${date}|${city}|${state}`;
}

export function findExistingShowForImport(
  imported: NormalizedShowImport,
  existingShows: Array<Record<string, any>>
): { show: Record<string, any> | null; matchedBy: 'id' | 'canonical' | 'none' } {
  if (!Array.isArray(existingShows) || existingShows.length === 0) {
    return { show: null, matchedBy: 'none' };
  }

  // 1) Explicit ID match takes highest priority
  const explicitId = (imported.id || '').trim().toLowerCase();
  if (explicitId) {
    const byId = existingShows.find(
      (row) => row && String(row.id || '').trim().toLowerCase() === explicitId
    );
    if (byId) {
      return { show: byId, matchedBy: 'id' };
    }
  }

  // 2) Canonical key match: normalized title + date + city/state
  const targetKey = buildShowCanonicalUpsertKey({
    title: imported.title,
    date: imported.date,
    city: imported.city,
    state: imported.state,
    venue_name: imported.venueName,
  });

  if (targetKey) {
    const targetState = normalizeStateForKey(imported.state);
    const byCanonicalKey = existingShows.find((row) => {
      if (!row) return false;
      const rowKey = buildShowCanonicalUpsertKey(row);
      if (rowKey && rowKey === targetKey) return true;
      // Allow matching when one record is missing state
      if (rowKey) {
        const [tTitle, tDate, tCity] = targetKey.split('|');
        const [rTitle, rDate, rCity, rState] = rowKey.split('|');
        if (tTitle === rTitle && tDate === rDate && tCity === rCity && (!targetState || !rState)) {
          return true;
        }
      }
      return false;
    });
    if (byCanonicalKey) {
      return { show: byCanonicalKey, matchedBy: 'canonical' };
    }
  }

  // 3) Fallback to shared canonical stop matching (handles co-headliners / venue wording differences)
  if (imported.date && imported.city) {
    const incomingCandidate = {
      headliner: imported.title,
      title: imported.title,
      name: imported.title,
      date: imported.date,
      show_date: imported.date,
      city: imported.city,
      state: imported.state,
      venue_name: imported.venueName,
      venue: imported.venueName,
    };
    const byCanonicalStop = existingShows.find((row) => {
      if (!row) return false;
      if (!areSameCanonicalStop(row, incomingCandidate, { allowVenueHeadlinerFallback: true })) {
        return false;
      }
      const rowState = normalizeStateForKey(row.state ?? row.state_province);
      const targetState = normalizeStateForKey(imported.state);
      if (rowState && targetState && rowState !== targetState) return false;
      return true;
    });
    if (byCanonicalStop) {
      return { show: byCanonicalStop, matchedBy: 'canonical' };
    }
  }

  return { show: null, matchedBy: 'none' };
}

function isVenueNamePlaceholder(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower === 'live venue' ||
    lower === 'live stage' ||
    lower === 'tba' ||
    lower === 'tbd' ||
    lower === 'unknown' ||
    lower === 'venue tba' ||
    lower === 'venue tbd'
  );
}

/**
 * Computes a non-destructive diff between an incoming normalized JSON show entry,
 * its matched existing show row (if any), and any matching `public.venues` stub.
 */
export function computeShowImportDiff(
  imported: NormalizedShowImport,
  index: number,
  existingShows: Array<Record<string, any>>,
  venues: VenueLocationLike[] = []
): ShowImportDiffEntry {
  const match = findExistingShowForImport(imported, existingShows);
  const existing = match.show;

  const existingVenueName = existing ? readExistingString(existing, 'venue_name', 'venue') : '';
  const existingCity = existing ? readExistingString(existing, 'city') : '';
  const existingState = existing ? readExistingString(existing, 'state', 'state_province') : '';
  const existingCountry = existing ? readExistingString(existing, 'country') : '';
  const existingAddress = existing ? cleanAddressPart(existing.venue_address ?? existing.street_address ?? existing.address) : '';
  const existingVenueId = existing ? readExistingString(existing, 'venue_id') : '';

  const lookupVenueName =
    (!isVenueNamePlaceholder(imported.venueName) ? imported.venueName : '') || existingVenueName;
  const lookupCity = imported.city || existingCity;
  const lookupState = imported.state || existingState;

  const matchedVenue =
    lookupVenueName && lookupCity
      ? findMatchingVenueByAddressKey(venues, {
          venue_id: existingVenueId || undefined,
          venue_name: lookupVenueName,
          city: lookupCity,
          state: lookupState,
        })
      : existingVenueId
      ? findMatchingVenueByAddressKey(venues, { venue_id: existingVenueId })
      : null;

  const venueStubAddress = extractStreetAddress(matchedVenue);
  const incomingAddress = cleanAddressPart(imported.streetAddress);

  // Bidirectional address fill:
  // 1. If incoming show has address, keep it (and mark venue stub update if stub lacks one).
  // 2. Else if existing show has address, preserve it (and mark venue stub update if stub lacks one).
  // 3. Else if venue stub has address, fill the show's street_address from the stub.
  const bidi = resolveBidirectionalVenueAddress(
    incomingAddress || existingAddress,
    venueStubAddress
  );

  const filledAddressFromVenue = !incomingAddress && !existingAddress && bidi.source === 'venue';
  const willUpdateVenueAddress = Boolean(matchedVenue && bidi.shouldUpdateVenueAddress);
  const effectiveStreetAddress = bidi.effectiveShowAddress;

  if (!existing) {
    const mergedImport: NormalizedShowImport = {
      ...imported,
      streetAddress: effectiveStreetAddress,
    };
    return {
      index,
      status: 'new',
      matchedBy: 'none',
      matchedShow: null,
      matchedVenue,
      changedFields: [],
      filledAddressFromVenue,
      willUpdateVenueAddress,
      effectiveStreetAddress,
      mergedImport,
    };
  }

  const changedFields: string[] = [];

  const mergeStringField = (
    fieldLabel: string,
    incomingVal: string,
    existingVal: string,
    normalizer: (s: string) => string = normalizeStringForDiff
  ): string => {
    const cleanInc = incomingVal.trim();
    if (!cleanInc) return existingVal;
    if (normalizer(cleanInc) !== normalizer(existingVal)) {
      changedFields.push(fieldLabel);
    }
    return cleanInc;
  };

  const existingTitle = readExistingString(existing, 'headliner', 'title', 'name');
  const existingPackage = readExistingString(existing, 'festival_name', 'tour_name', 'package_name');
  const existingDate = normalizeCanonicalIsoDate(existing.show_date ?? existing.date);
  const existingEndDate = normalizeCanonicalIsoDate(existing.end_date ?? existing.endDate);
  const existingDoors = readExistingString(existing, 'doors_time');
  const existingShowTime = readExistingString(existing, 'set_time', 'show_time');
  const existingCapacity = readExistingString(existing, 'capacity', 'venue_capacity');
  const existingDoorPrice = readExistingString(existing, 'day_of_show_price', 'door_price');
  const existingPresalePrice = readExistingString(existing, 'presale_price');
  const existingAge = readExistingString(existing, 'age_restriction', 'age_policy', 'age');
  const existingTicketUrl = readExistingString(existing, 'external_ticket_url', 'ticket_url');
  const existingFlyerUrl = readExistingString(existing, 'flyer_url');
  const existingSourceUrl = readExistingString(existing, 'source_url');
  const existingNotes = readExistingString(existing, 'notes');
  const existingSubgenres = readExistingArray(existing, 'subgenres', 'genre');
  const existingSupport = readExistingArray(existing, 'support_lineup', 'support_bands');
  const existingTiers = readExistingTiers(existing);

  const mergedTitle = mergeStringField('title', imported.title, existingTitle);
  const mergedPackage = mergeStringField('package_name', imported.packageName, existingPackage);
  const mergedDate = mergeStringField('date', imported.date, existingDate);
  const mergedEndDate = mergeStringField('end_date', imported.endDate, existingEndDate);
  const mergedDoors = mergeStringField('doors_time', imported.doorsTime, existingDoors);
  const mergedShowTime = mergeStringField('show_time', imported.showTime, existingShowTime);

  const effectiveIncomingVenue = !isVenueNamePlaceholder(imported.venueName)
    ? imported.venueName
    : isVenueNamePlaceholder(existingVenueName)
    ? imported.venueName
    : '';
  const mergedVenueName = mergeStringField('venue_name', effectiveIncomingVenue, existingVenueName);

  // Address: non-destructive, plus fill from venue stub if both show records are blank
  let mergedStreetAddress = existingAddress;
  if (incomingAddress) {
    if (normalizeStringForDiff(incomingAddress) !== normalizeStringForDiff(existingAddress)) {
      changedFields.push('street_address');
    }
    mergedStreetAddress = incomingAddress;
  } else if (filledAddressFromVenue && effectiveStreetAddress) {
    changedFields.push('street_address');
    mergedStreetAddress = effectiveStreetAddress;
  }

  const mergedCity = mergeStringField('city', imported.city, existingCity);
  const mergedState = mergeStringField('state', imported.state, existingState);
  const mergedCountry = mergeStringField('country', imported.country, existingCountry);
  const mergedCapacity = mergeStringField('capacity', imported.capacity, existingCapacity);
  const mergedDoorPrice = mergeStringField(
    'door_price',
    imported.doorPrice,
    existingDoorPrice,
    normalizePriceForDiff
  );
  const mergedPresalePrice = mergeStringField(
    'presale_price',
    imported.presalePrice,
    existingPresalePrice,
    normalizePriceForDiff
  );
  const mergedAge = mergeStringField('age_policy', imported.agePolicy, existingAge);
  const mergedTicketUrl = mergeStringField('ticket_url', imported.ticketUrl, existingTicketUrl);
  const mergedFlyerUrl = mergeStringField('flyer_url', imported.flyerUrl, existingFlyerUrl);
  const mergedSourceUrl = mergeStringField('source_url', imported.sourceUrl, existingSourceUrl);
  const mergedNotes = mergeStringField('notes', imported.notes, existingNotes);

  let mergedSubgenres = existingSubgenres;
  if (imported.subgenres.length > 0) {
    if (normalizeListSignature(imported.subgenres) !== normalizeListSignature(existingSubgenres)) {
      changedFields.push('subgenres');
    }
    mergedSubgenres = imported.subgenres;
  }

  let mergedSupport = existingSupport;
  if (imported.supportLineup.length > 0) {
    if (normalizeListSignature(imported.supportLineup) !== normalizeListSignature(existingSupport)) {
      changedFields.push('support_lineup');
    }
    mergedSupport = imported.supportLineup;
  }

  let mergedTiers = existingTiers;
  if (imported.customTicketTiers.length > 0) {
    if (normalizeTiersSignature(imported.customTicketTiers) !== normalizeTiersSignature(existingTiers)) {
      changedFields.push('custom_ticket_tiers');
    }
    mergedTiers = imported.customTicketTiers;
  }

  const isMultiDay =
    imported.isMultiDayFest || Boolean(mergedDate && mergedEndDate && mergedEndDate > mergedDate);

  const mergedImport: NormalizedShowImport = {
    id: String(existing.id || imported.id || '').trim() || undefined,
    title: mergedTitle,
    subgenres: mergedSubgenres,
    packageName: mergedPackage,
    format: isMultiDay ? 'multi_day' : 'single_night',
    isMultiDayFest: isMultiDay,
    date: mergedDate,
    endDate: mergedEndDate,
    doorsTime: mergedDoors,
    showTime: mergedShowTime,
    supportLineup: mergedSupport,
    venueName: mergedVenueName,
    streetAddress: mergedStreetAddress,
    city: mergedCity,
    state: mergedState,
    country: mergedCountry,
    capacity: mergedCapacity,
    doorPrice: mergedDoorPrice,
    presalePrice: mergedPresalePrice,
    agePolicy: mergedAge,
    ticketUrl: mergedTicketUrl,
    customTicketTiers: mergedTiers,
    flyerUrl: mergedFlyerUrl,
    sourceUrl: mergedSourceUrl,
    notes: mergedNotes,
    warnings: imported.warnings,
  };

  const hasChanges = changedFields.length > 0 || willUpdateVenueAddress;

  return {
    index,
    status: hasChanges ? 'update' : 'unchanged',
    matchedBy: match.matchedBy,
    matchedShow: existing,
    matchedVenue,
    changedFields,
    filledAddressFromVenue,
    willUpdateVenueAddress,
    effectiveStreetAddress: mergedStreetAddress,
    mergedImport,
  };
}

export function buildShowImportPreview(
  importedShows: NormalizedShowImport[],
  existingShows: Array<Record<string, any>>,
  venues: VenueLocationLike[] = []
): ShowImportPreviewSummary {
  const items = importedShows.map((show, idx) =>
    computeShowImportDiff(show, idx, existingShows, venues)
  );

  let newCount = 0;
  let updateCount = 0;
  let unchangedCount = 0;
  let venueFillCount = 0;
  let venueStubUpdateCount = 0;

  for (const item of items) {
    if (item.status === 'new') newCount += 1;
    else if (item.status === 'update') updateCount += 1;
    else unchangedCount += 1;
    if (item.filledAddressFromVenue) venueFillCount += 1;
    if (item.willUpdateVenueAddress) venueStubUpdateCount += 1;
  }

  return {
    items,
    newCount,
    updateCount,
    unchangedCount,
    venueFillCount,
    venueStubUpdateCount,
  };
}

/**
 * Non-destructively merges a normalized JSON import into existing single-show form strings/lists
 * so null / empty incoming fields never clear already-populated values.
 */
export function mergeNonDestructiveSingleForm(
  current: {
    name: string;
    subgenresInput: string;
    festivalName: string;
    isMultiDayFest: boolean;
    date: string;
    endDate: string;
    doorsTime: string;
    setTime: string;
    supportBands: string[];
    venueName: string;
    venueAddress: string;
    city: string;
    stateProvince: string;
    country: string;
    capacity: string;
    dayOfShowPrice: string;
    presalePrice: string;
    ageRestriction: string;
    externalTicketUrl: string;
    ticketTiers: TicketTier[];
    flyerUrl: string;
    sourceUrl: string;
    showNotes: string;
  },
  incoming: NormalizedShowImport,
  defaultCountry = 'United States'
) {
  const pick = (inc: string, prev: string) => (inc && inc.trim() ? inc.trim() : prev);
  const nextDate = pick(incoming.date, current.date);
  const nextEndDate = pick(incoming.endDate, current.endDate);
  return {
    name: pick(incoming.title, current.name),
    subgenresInput:
      incoming.subgenres.length > 0 ? incoming.subgenres.join(', ') : current.subgenresInput,
    festivalName: pick(incoming.packageName, current.festivalName),
    isMultiDayFest:
      incoming.isMultiDayFest ||
      current.isMultiDayFest ||
      Boolean(nextDate && nextEndDate && nextEndDate > nextDate),
    date: nextDate,
    endDate: nextEndDate,
    doorsTime: pick(incoming.doorsTime, current.doorsTime || '19:00'),
    setTime: pick(incoming.showTime, current.setTime || '20:00'),
    supportBands:
      incoming.supportLineup.length > 0 ? incoming.supportLineup : current.supportBands,
    venueName: pick(incoming.venueName, current.venueName),
    venueAddress: pick(incoming.streetAddress, current.venueAddress),
    city: pick(incoming.city, current.city),
    stateProvince: pick(incoming.state, current.stateProvince),
    country: pick(incoming.country, current.country || defaultCountry),
    capacity: pick(incoming.capacity, current.capacity),
    dayOfShowPrice: pick(incoming.doorPrice, current.dayOfShowPrice),
    presalePrice: pick(incoming.presalePrice, current.presalePrice),
    ageRestriction: pick(incoming.agePolicy, current.ageRestriction || 'All Ages'),
    externalTicketUrl: pick(incoming.ticketUrl, current.externalTicketUrl),
    ticketTiers:
      incoming.customTicketTiers.length > 0 ? incoming.customTicketTiers : current.ticketTiers,
    flyerUrl: pick(incoming.flyerUrl, current.flyerUrl),
    sourceUrl: pick(incoming.sourceUrl, current.sourceUrl),
    showNotes: pick(incoming.notes, current.showNotes),
  };
}
