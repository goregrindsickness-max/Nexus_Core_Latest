import type { TicketTier } from '../../../types';

export type CanonicalShowFormat = 'single_night' | 'multi_day';

export interface CanonicalShowJsonInput {
  id?: string | null;
  title?: string | null;
  subgenres?: string[] | string | null;
  package_name?: string | null;
  format?: string | null;
  date?: string | null;
  end_date?: string | null;
  doors_time?: string | null;
  show_time?: string | null;
  support_lineup?: Array<string | { name?: string; band_name?: string }> | string | null;
  venue_name?: string | null;
  street_address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  capacity?: number | string | null;
  door_price?: number | string | null;
  presale_price?: number | string | null;
  age_policy?: string | null;
  ticket_url?: string | null;
  custom_ticket_tiers?: Array<Record<string, unknown>> | null;
  flyer_url?: string | null;
  source_url?: string | null;
  notes?: string | null;
}

export interface NormalizedShowImport {
  id?: string;
  title: string;
  subgenres: string[];
  packageName: string;
  format: CanonicalShowFormat;
  isMultiDayFest: boolean;
  date: string;
  endDate: string;
  doorsTime: string;
  showTime: string;
  supportLineup: string[];
  venueName: string;
  streetAddress: string;
  city: string;
  state: string;
  country: string;
  capacity: string;
  doorPrice: string;
  presalePrice: string;
  agePolicy: string;
  ticketUrl: string;
  customTicketTiers: TicketTier[];
  flyerUrl: string;
  sourceUrl: string;
  notes: string;
  warnings: string[];
}

export interface ParseShowJsonResult {
  ok: boolean;
  shows: NormalizedShowImport[];
  warnings: string[];
  error?: string;
}

export interface DerivedTourBatchImport {
  headliner: string;
  packageName: string;
  supportBands: string[];
  subgenres: string[];
  flyerUrl: string;
  sourceUrl: string;
  notes: string;
  stops: Array<{
    id: string;
    existingShowId?: string;
    title?: string;
    show_date: string;
    end_date?: string;
    city: string;
    state: string;
    country?: string;
    venue_name: string;
    street_address?: string;
    capacity?: string;
    doors_time?: string;
    set_time?: string;
    door_price?: string;
    presale_price?: string;
    age_policy?: string;
    ticket_url?: string;
    ticket_tiers?: TicketTier[];
    flyer_url?: string;
    source_url?: string;
    notes?: string;
    subgenres?: string[];
    support_lineup?: string[];
  }>;
  skippedCount: number;
  warnings: string[];
}

export const CANONICAL_SHOW_JSON_TEMPLATE: CanonicalShowJsonInput = {
  title: 'Headliner / Event Title',
  subgenres: ['death metal'],
  package_name: null,
  format: 'single_night',
  date: '2027-01-09',
  end_date: null,
  doors_time: null,
  show_time: null,
  support_lineup: ['Band 1', 'Band 2'],
  venue_name: 'The Albatross',
  street_address: null,
  city: 'Jacksonville',
  state: 'FL',
  country: 'United States',
  capacity: null,
  door_price: null,
  presale_price: null,
  age_policy: null,
  ticket_url: null,
  custom_ticket_tiers: [],
  flyer_url: null,
  source_url: 'https://example.com/announcement',
  notes: '1-2 sentence announcement/update summary',
};

const RECOGNIZED_KEYS = new Set([
  'id',
  'title',
  'headliner',
  'name',
  'subgenres',
  'genre',
  'package_name',
  'tour_name',
  'festival_name',
  'format',
  'date',
  'show_date',
  'end_date',
  'doors_time',
  'show_time',
  'set_time',
  'support_lineup',
  'support_bands',
  'venue_name',
  'venue',
  'street_address',
  'venue_address',
  'city',
  'state',
  'state_province',
  'country',
  'capacity',
  'door_price',
  'day_of_show_price',
  'presale_price',
  'age_policy',
  'age_restriction',
  'ticket_url',
  'external_ticket_url',
  'custom_ticket_tiers',
  'ticket_tiers',
  'flyer_url',
  'source_url',
  'notes',
]);

function cleanString(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim();
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function normalizeIsoDate(raw: unknown): string {
  const str = cleanString(raw);
  if (!str) return '';

  // ISO date or ISO datetime: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return '';
  }

  // US slash format: MM/DD/YYYY
  const usMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usMatch) {
    const m = Number(usMatch[1]);
    const d = Number(usMatch[2]);
    const y = Number(usMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return '';
  }

  return '';
}

export function normalizeTime24(raw: unknown): string {
  const str = cleanString(raw);
  if (!str) return '';

  // 12-hour format e.g. "7:00 PM", "7pm", "12:30 a.m."
  const ampmMatch = str.match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)$/i);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = ampmMatch[2] ? Number(ampmMatch[2]) : 0;
    const isPm = ampmMatch[3].toLowerCase().startsWith('p');
    if (h < 1 || h > 12 || m < 0 || m > 59) return '';
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  // 24-hour format e.g. "19:00", "7:30", "19:00:00"
  const h24Match = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const h = Number(h24Match[1]);
    const m = Number(h24Match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return '';
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  return '';
}

export function normalizeSafeHttpUrl(raw: unknown): { url: string; invalid: boolean } {
  const str = cleanString(raw);
  if (!str) return { url: '', invalid: false };
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { url: parsed.toString(), invalid: false };
    }
    return { url: '', invalid: true };
  } catch {
    return { url: '', invalid: true };
  }
}

export function normalizePriceDisplay(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return '';
    if (raw === 0) return 'Free';
    return Number.isInteger(raw) ? `$${raw}` : `$${raw.toFixed(2)}`;
  }
  const str = cleanString(raw);
  if (!str) return '';
  if (/^\d+(?:\.\d{1,2})?$/.test(str)) {
    const num = Number(str);
    if (num === 0) return 'Free';
    return `$${str}`;
  }
  return str;
}

export function normalizeAgePolicy(raw: unknown): string {
  const str = cleanString(raw);
  if (!str) return '';
  const lower = str.toLowerCase();
  if (lower === 'all ages' || lower === 'all-ages' || lower === 'aa' || /all\s*ages/.test(lower)) {
    return 'All Ages';
  }
  if (/^21\s*\+?$/.test(lower) || /21\s*(?:and\s*(?:over|up)|only|\+)/.test(lower)) {
    return '21+';
  }
  if (/^18\s*\+?$/.test(lower) || /18\s*(?:and\s*(?:over|up)|only|\+)/.test(lower)) {
    return '18+';
  }
  if (/^16\s*\+?$/.test(lower) || /16\s*(?:and\s*(?:over|up)|only|\+)/.test(lower)) {
    return '16+';
  }
  return str;
}

export function normalizeStringList(raw: unknown): string[] {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed) items.push(trimmed);
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const candidate = cleanString(obj.band_name ?? obj.name ?? obj.title);
        if (candidate) items.push(candidate);
      }
    }
  } else if (typeof raw === 'string') {
    raw
      .split(/[,;\n]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach((part) => items.push(part));
  }

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }
  return deduped;
}

export function normalizeCustomTicketTiers(raw: unknown): TicketTier[] {
  if (!Array.isArray(raw)) return [];
  const tiers: TicketTier[] = [];

  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const tierName = cleanString(obj.name ?? obj.title ?? obj.label);
    if (!tierName) return;

    const rawPrice = obj.price ?? obj.amount;
    let parsedPrice = Number.NaN;
    if (typeof rawPrice === 'number') {
      parsedPrice = rawPrice;
    } else if (typeof rawPrice === 'string') {
      const cleaned = rawPrice.replace(/[^0-9.]/g, '');
      parsedPrice = cleaned ? Number(cleaned) : Number.NaN;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) return;

    const rawCap = obj.capacity ?? obj.quantity ?? 0;
    const parsedCap = Number(rawCap);
    const rawSold = obj.sold ?? 0;
    const parsedSold = Number(rawSold);

    tiers.push({
      id: cleanString(obj.id) || `tier_json_${idx}_${tierName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 18)}`,
      name: tierName,
      price: parsedPrice,
      capacity: Number.isFinite(parsedCap) && parsedCap > 0 ? Math.floor(parsedCap) : 0,
      sold: Number.isFinite(parsedSold) && parsedSold >= 0 ? Math.floor(parsedSold) : 0,
      description: cleanString(obj.description) || undefined,
      includesMerch: Boolean(obj.includesMerch ?? obj.includes_merch ?? false),
    });
  });

  return tiers;
}

function normalizeStateCode(raw: unknown): string {
  const str = cleanString(raw);
  if (!str) return '';
  if (str.length <= 3 && /^[A-Za-z]+$/.test(str)) {
    return str.toUpperCase();
  }
  return str;
}

function normalizeCapacity(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return '';
    return String(Math.round(raw));
  }
  const str = cleanString(raw).replace(/,/g, '');
  if (!str) return '';
  const num = parseInt(str, 10);
  if (!Number.isFinite(num) || num <= 0) return '';
  return String(num);
}

function stripJsonCodeFence(rawText: string): string {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  const fenceMatch = trimmed.match(/^```(?:json|jsonc)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function normalizeSingleShowObject(
  raw: Record<string, unknown>,
  index: number
): NormalizedShowImport {
  const warnings: string[] = [];
  const labelPrefix = `Item #${index + 1}`;

  const id = cleanString(raw.id);
  const title = cleanString(raw.title ?? raw.headliner ?? raw.name);
  const subgenres = normalizeStringList(raw.subgenres ?? raw.genre);
  const packageName = cleanString(raw.package_name ?? raw.festival_name ?? raw.tour_name);

  const rawDate = raw.date ?? raw.show_date;
  const date = normalizeIsoDate(rawDate);
  if (cleanString(rawDate) && !date) {
    warnings.push(`${labelPrefix}: ignored unrecognized date "${cleanString(rawDate)}" (expected YYYY-MM-DD).`);
  }

  const rawEndDate = raw.end_date;
  let endDate = normalizeIsoDate(rawEndDate);
  if (cleanString(rawEndDate) && !endDate) {
    warnings.push(`${labelPrefix}: ignored unrecognized end_date "${cleanString(rawEndDate)}".`);
  }
  if (date && endDate && endDate < date) {
    warnings.push(`${labelPrefix}: end_date (${endDate}) is earlier than date (${date}) and was cleared.`);
    endDate = '';
  }

  const rawFormat = cleanString(raw.format).toLowerCase();
  const explicitMultiDay =
    rawFormat === 'multi_day' ||
    rawFormat === 'multi-day' ||
    rawFormat === 'multi_day_fest' ||
    rawFormat === 'festival' ||
    rawFormat === 'fest';
  const isMultiDayFest = explicitMultiDay || Boolean(date && endDate && endDate > date);
  const format: CanonicalShowFormat = isMultiDayFest ? 'multi_day' : 'single_night';

  const rawDoors = raw.doors_time;
  const doorsTime = normalizeTime24(rawDoors);
  if (cleanString(rawDoors) && !doorsTime) {
    warnings.push(`${labelPrefix}: ignored invalid doors_time "${cleanString(rawDoors)}".`);
  }

  const rawShowTime = raw.show_time ?? raw.set_time;
  const showTime = normalizeTime24(rawShowTime);
  if (cleanString(rawShowTime) && !showTime) {
    warnings.push(`${labelPrefix}: ignored invalid show_time "${cleanString(rawShowTime)}".`);
  }

  const supportLineup = normalizeStringList(raw.support_lineup ?? raw.support_bands);
  const venueName = cleanString(raw.venue_name ?? raw.venue);
  const streetAddress = cleanString(raw.street_address ?? raw.venue_address);
  const city = cleanString(raw.city);
  const state = normalizeStateCode(raw.state ?? raw.state_province);
  const country = cleanString(raw.country);
  const capacity = normalizeCapacity(raw.capacity);
  const doorPrice = normalizePriceDisplay(raw.door_price ?? raw.day_of_show_price);
  const presalePrice = normalizePriceDisplay(raw.presale_price);
  const agePolicy = normalizeAgePolicy(raw.age_policy ?? raw.age_restriction);

  const ticketUrlRes = normalizeSafeHttpUrl(raw.ticket_url ?? raw.external_ticket_url);
  if (ticketUrlRes.invalid) {
    warnings.push(`${labelPrefix}: ignored unsafe or invalid ticket_url (must start with http:// or https://).`);
  }

  const flyerUrlRes = normalizeSafeHttpUrl(raw.flyer_url);
  if (flyerUrlRes.invalid) {
    warnings.push(`${labelPrefix}: ignored unsafe or invalid flyer_url (must start with http:// or https://).`);
  }

  const sourceUrlRes = normalizeSafeHttpUrl(raw.source_url);
  if (sourceUrlRes.invalid) {
    warnings.push(`${labelPrefix}: ignored unsafe or invalid source_url (must start with http:// or https://).`);
  }

  const customTicketTiers = normalizeCustomTicketTiers(raw.custom_ticket_tiers ?? raw.ticket_tiers);
  const notes = cleanString(raw.notes);

  return {
    ...(id ? { id } : {}),
    title,
    subgenres,
    packageName,
    format,
    isMultiDayFest,
    date,
    endDate,
    doorsTime,
    showTime,
    supportLineup,
    venueName,
    streetAddress,
    city,
    state,
    country,
    capacity,
    doorPrice,
    presalePrice,
    agePolicy,
    ticketUrl: ticketUrlRes.url,
    customTicketTiers,
    flyerUrl: flyerUrlRes.url,
    sourceUrl: sourceUrlRes.url,
    notes,
    warnings,
  };
}

export function parseShowImportJson(rawText: string): ParseShowJsonResult {
  const cleaned = stripJsonCodeFence(rawText);
  if (!cleaned) {
    return { ok: false, shows: [], warnings: [], error: 'Paste a show JSON object or array of show objects.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return {
      ok: false,
      shows: [],
      warnings: [],
      error: `Invalid JSON: ${msg}`,
    };
  }

  let candidateList: unknown[] = [];
  if (Array.isArray(parsed)) {
    candidateList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.shows)) {
      candidateList = record.shows;
    } else if (Array.isArray(record.dates)) {
      candidateList = record.dates;
    } else if (Array.isArray(record.events)) {
      candidateList = record.events;
    } else {
      candidateList = [record];
    }
  } else {
    return {
      ok: false,
      shows: [],
      warnings: [],
      error: 'Expected a JSON object { ... } or an array of show objects [ { ... } ].',
    };
  }

  if (candidateList.length === 0) {
    return {
      ok: false,
      shows: [],
      warnings: [],
      error: 'The pasted JSON array is empty.',
    };
  }

  const shows: NormalizedShowImport[] = [];
  const allWarnings: string[] = [];

  candidateList.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      allWarnings.push(`Item #${idx + 1}: skipped non-object entry.`);
      return;
    }
    const obj = entry as Record<string, unknown>;
    const hasKnownKey = Object.keys(obj).some((k) => RECOGNIZED_KEYS.has(k));
    if (!hasKnownKey) {
      allWarnings.push(`Item #${idx + 1}: skipped object with no recognized show fields.`);
      return;
    }
    const normalized = normalizeSingleShowObject(obj, idx);
    shows.push(normalized);
    allWarnings.push(...normalized.warnings);
  });

  if (shows.length === 0) {
    return {
      ok: false,
      shows: [],
      warnings: allWarnings,
      error: 'No valid show objects were found in the pasted JSON.',
    };
  }

  return {
    ok: true,
    shows,
    warnings: allWarnings,
  };
}

export function deriveTourBatchFromImportedShows(
  shows: NormalizedShowImport[]
): DerivedTourBatchImport {
  const warnings: string[] = [];

  // Determine primary headliner by frequency (tie-break by first occurrence)
  const titleCounts = new Map<string, { label: string; count: number }>();
  for (const s of shows) {
    if (!s.title) continue;
    const key = s.title.toLowerCase();
    const existing = titleCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      titleCounts.set(key, { label: s.title, count: 1 });
    }
  }
  let headliner = '';
  let maxCount = 0;
  for (const entry of titleCounts.values()) {
    if (entry.count > maxCount) {
      maxCount = entry.count;
      headliner = entry.label;
    }
  }

  const packageName = shows.find((s) => s.packageName)?.packageName || '';
  const flyerUrl = shows.find((s) => s.flyerUrl)?.flyerUrl || '';
  const sourceUrl = shows.find((s) => s.sourceUrl)?.sourceUrl || '';
  const notes = shows.find((s) => s.notes)?.notes || '';

  const subgenres = normalizeStringList(shows.flatMap((s) => s.subgenres));
  const supportBands = normalizeStringList(shows.flatMap((s) => s.supportLineup));

  const stops: DerivedTourBatchImport['stops'] = [];
  let skippedCount = 0;

  shows.forEach((s, idx) => {
    if (!s.date && !s.city && !s.venueName) {
      skippedCount += 1;
      warnings.push(`Item #${idx + 1}: skipped stop missing date, city, and venue.`);
      return;
    }
    if (!s.date) {
      warnings.push(`Stop #${idx + 1} (${s.city || s.venueName || 'Untitled'}): date is blank — fill in before saving.`);
    }
    if (!s.city) {
      warnings.push(`Stop #${idx + 1} (${s.date || s.venueName || 'Untitled'}): city is blank — fill in before saving.`);
    }

    stops.push({
      id: `stop_json_${idx}_${Math.random().toString(36).slice(2, 8)}`,
      ...(s.id ? { existingShowId: s.id } : {}),
      title: s.title || undefined,
      show_date: s.date,
      end_date: s.endDate && (!s.date || s.endDate > s.date) ? s.endDate : undefined,
      city: s.city,
      state: s.state,
      country: s.country || undefined,
      venue_name: s.venueName || 'Live Venue',
      street_address: s.streetAddress || undefined,
      capacity: s.capacity || undefined,
      doors_time: s.doorsTime || '19:00',
      set_time: s.showTime || undefined,
      door_price: s.doorPrice || undefined,
      presale_price: s.presalePrice || undefined,
      age_policy: s.agePolicy || undefined,
      ticket_url: s.ticketUrl || undefined,
      ticket_tiers: s.customTicketTiers.length > 0 ? s.customTicketTiers : undefined,
      flyer_url: s.flyerUrl || undefined,
      source_url: s.sourceUrl || undefined,
      notes: s.notes || undefined,
      subgenres: s.subgenres.length > 0 ? s.subgenres : undefined,
      support_lineup: s.supportLineup.length > 0 ? s.supportLineup : undefined,
    });
  });

  stops.sort((a, b) => {
    if (!a.show_date && !b.show_date) return 0;
    if (!a.show_date) return 1;
    if (!b.show_date) return -1;
    return a.show_date.localeCompare(b.show_date);
  });

  return {
    headliner,
    packageName,
    supportBands,
    subgenres,
    flyerUrl,
    sourceUrl,
    notes,
    stops,
    skippedCount,
    warnings,
  };
}
