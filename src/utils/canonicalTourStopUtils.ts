/**
 * Canonical tour-stop deduplication, rich-field merging, and tour-grouping helpers.
 *
 * Leaf module (zero imports from showDisplayUtils / bandShowMatching / festivalDisplayHelpers)
 * so every loader, sync service, batch editor, and directory view can share the exact same rules
 * without circular dependencies.
 */

const GENERIC_VENUE_LABELS = new Set([
  '',
  'tba',
  'tbd',
  'venue tba',
  'venue tbd',
  'live venue',
  'live stage',
  'underground venue',
  'local stage',
  'local venue',
  'tba local venue',
  'tba / local venue',
  'unknown',
  'unknown venue',
]);

const GENERIC_TOUR_LABELS = new Set([
  '',
  'tour show',
  'live show',
  'show',
  'gig',
  'single',
  'live act',
  'underground show',
  'headliner',
  'live event',
  'untitled show',
]);

const GENERIC_PRICE_LABELS = new Set([
  '',
  'cover at door',
  'door admission',
  'free',
  'free / diy',
  'external tickets',
  'tba',
  'tbd',
]);

const GENERIC_ACT_TOKENS = new Set([
  '',
  'tba',
  'tbd',
  'local support',
  'support',
  'various',
  'none',
  'n/a',
  'na',
  '-',
  'live show',
  'tour show',
  'live act',
  'headliner',
  'special guests',
  'and more',
  'more',
]);

const STOCK_FLYER_SUBSTRINGS = [
  'photo-1514525253161-7a46d19cd819',
  'photo-1470225620780-dba8ba36b745',
  'photo-1516450360452-9312f5e86fc7',
];

const CO_HEADLINER_SPLIT_REGEX =
  /\s*(?:&|\+|\/|\||•|;|,|\bw\/|\bwith\b|\bfeat\.?|\bft\.?)\s*/i;

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function foldDiacritics(input: string): string {
  return input
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .replace(/[ß]/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function safeParseNotes(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function isValidCustomFlyerUrl(url?: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return !STOCK_FLYER_SUBSTRINGS.some((stock) => trimmed.includes(stock));
}

export function normalizeIsoDate(val?: unknown): string {
  if (!val) return '';
  if (typeof val === 'object' && val !== null) {
    const obj = val as Record<string, any>;
    const extra = safeParseNotes(obj.additional_notes);
    return normalizeIsoDate(
      obj.rawDate ||
        obj.show_date ||
        obj.start_date ||
        obj.startDate ||
        obj.date ||
        extra.show_date ||
        extra.start_date ||
        extra.date ||
        ''
    );
  }
  const str = String(val).trim();
  if (!str) return '';

  const isoMatch = str.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const monDayYear = str.match(
    /\b(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\.?\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(20\d{2})\b/i
  );
  if (monDayYear) {
    const m = MONTH_MAP[monDayYear[1].toLowerCase()];
    if (m) {
      return `${monDayYear[3]}-${m}-${monDayYear[2].padStart(2, '0')}`;
    }
  }

  const dayMonYear = str.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\.?\s+(20\d{2})\b/i
  );
  if (dayMonYear) {
    const m = MONTH_MAP[dayMonYear[2].toLowerCase()];
    if (m) {
      return `${dayMonYear[3]}-${m}-${dayMonYear[1].padStart(2, '0')}`;
    }
  }

  return '';
}

export function normalizeCityName(city?: unknown): string {
  if (typeof city !== 'string') return '';
  const trimmed = city.trim();
  if (!trimmed) return '';

  // Strip trailing ", ST" / ", State" / ", Country" or parentheticals
  const primary = trimmed.split(',')[0].split('(')[0].trim();
  return foldDiacritics(primary)
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeVenueName(venue?: unknown, cityHint?: unknown): string {
  if (typeof venue !== 'string') return '';
  const trimmed = venue.trim();
  if (!trimmed) return '';

  // Drop trailing room parentheticals like "(Purgatory)" or "(Heaven)" only if base remains meaningful
  const withoutParens = trimmed.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  const baseSource = withoutParens.length >= 3 ? withoutParens : trimmed;

  let norm = foldDiacritics(baseSource)
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading "the "
  norm = norm.replace(/^the\s+/, '').trim();

  // Strip common trailing venue descriptors when a distinct core name remains
  const strippedSuffix = norm
    .replace(/\s+(live music venue|music venue|music hall|concert hall|music club|live club|nightclub|theatre|theater|music)$/i, '')
    .trim();
  if (strippedSuffix.length >= 3) {
    norm = strippedSuffix;
  }

  // Strip trailing city name suffix (e.g. "knitting factory spokane" -> "knitting factory")
  const normCity = normalizeCityName(cityHint);
  if (normCity && normCity.length >= 3 && norm.endsWith(` ${normCity}`)) {
    const withoutCity = norm.slice(0, -(normCity.length + 1)).trim();
    if (withoutCity.length >= 3) {
      norm = withoutCity;
    }
  }

  return norm;
}

export function isGenericVenueName(venue?: unknown): boolean {
  if (!venue) return true;
  const raw = String(venue).toLowerCase().trim();
  if (!raw) return true;
  if (GENERIC_VENUE_LABELS.has(raw)) return true;
  const norm = normalizeVenueName(raw);
  if (!norm || GENERIC_VENUE_LABELS.has(norm)) return true;
  if (norm.endsWith(' local stage') || norm.endsWith(' live venue')) return true;
  return false;
}

export function isGenericTourLabel(label?: unknown): boolean {
  if (typeof label !== 'string') return true;
  const norm = label.trim().toLowerCase();
  return GENERIC_TOUR_LABELS.has(norm);
}

export function extractHeadlinerTokens(raw?: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const variants = new Set<string>([trimmed]);
  const beforeParen = trimmed.split(/\s*\(/)[0].trim();
  if (beforeParen.length >= 2) variants.add(beforeParen);
  const beforeAt = trimmed.split(/\s+at\s+/i)[0].trim();
  if (beforeAt.length >= 2) variants.add(beforeAt);
  const beforeDash = trimmed.split(/\s+[-–—]\s+/)[0].trim();
  if (beforeDash.length >= 2) variants.add(beforeDash);

  const tokens = new Set<string>();
  for (const variant of variants) {
    const pieces = variant.split(CO_HEADLINER_SPLIT_REGEX);
    for (const piece of [variant, ...pieces]) {
      const norm = foldDiacritics(piece)
        .toLowerCase()
        .replace(/[’'`]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (norm.length >= 2 && !GENERIC_ACT_TOKENS.has(norm)) {
        tokens.add(norm);
      }
    }
  }

  return Array.from(tokens);
}

export function hasOverlappingHeadlinerToken(headlinerA?: unknown, headlinerB?: unknown): boolean {
  const tokensA = extractHeadlinerTokens(headlinerA);
  const tokensB = extractHeadlinerTokens(headlinerB);
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setB = new Set(tokensB);
  return tokensA.some((t) => setB.has(t));
}

function extractShowHeadlinerRaw(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  return String(
    show.headliner ||
      show.band_name ||
      show.bandName ||
      show.artist_name ||
      extra.headliner ||
      show.name ||
      show.show_name ||
      show.title ||
      ''
  ).trim();
}

function extractShowVenueRaw(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  return String(show.venue_name || show.venue || extra.venue_name || extra.venue || '').trim();
}

function extractShowCityRaw(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  return String(show.city || extra.city || '').trim();
}

export function extractCanonicalTourSlug(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  return String(show.tour_group_slug || extra.tour_group_slug || '')
    .trim()
    .toLowerCase();
}

export function extractCanonicalTourId(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  return String(show.tour_id || show.tourId || extra.tour_id || '')
    .trim()
    .toLowerCase();
}

export function extractCanonicalTourTitle(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  const candidates = [
    show.tour_name,
    show.tourName,
    extra.tour_name,
    extra.tour_title,
    extra.tourTitle,
    show.festival_name,
    show.festivalName,
    extra.festival_name,
    extra.festivalName,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && !isGenericTourLabel(c)) {
      return c.trim();
    }
  }
  return '';
}

export function buildCanonicalStopKey(input: {
  date?: unknown;
  show_date?: unknown;
  rawDate?: unknown;
  city?: unknown;
  venue?: unknown;
  venue_name?: unknown;
  additional_notes?: unknown;
}): string {
  const isoDate = normalizeIsoDate(input);
  if (!isoDate) return '';
  const cityRaw = extractShowCityRaw(input);
  const venueRaw = extractShowVenueRaw(input);
  const normCity = normalizeCityName(cityRaw);
  const normVenue = isGenericVenueName(venueRaw) ? '' : normalizeVenueName(venueRaw, cityRaw);
  return `${isoDate}|${normCity}|${normVenue}`;
}

export function areSameCanonicalStop(
  a: any,
  b: any,
  options?: { allowVenueHeadlinerFallback?: boolean }
): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;

  const dateA = normalizeIsoDate(a);
  const dateB = normalizeIsoDate(b);
  if (!dateA || !dateB || dateA !== dateB) return false;

  const cityRawA = extractShowCityRaw(a);
  const cityRawB = extractShowCityRaw(b);
  const cityA = normalizeCityName(cityRawA);
  const cityB = normalizeCityName(cityRawB);

  const venueRawA = extractShowVenueRaw(a);
  const venueRawB = extractShowVenueRaw(b);
  const venueGenericA = isGenericVenueName(venueRawA);
  const venueGenericB = isGenericVenueName(venueRawB);
  const venueA = venueGenericA ? '' : normalizeVenueName(venueRawA, cityRawA);
  const venueB = venueGenericB ? '' : normalizeVenueName(venueRawB, cityRawB);

  // Rule 1: Exact canonical (date + normalized city + non-generic normalized venue)
  // Catches co-headliner billing changes (Nile vs Nile & Coroner, Extermination Dismemberment vs & Organectomy)
  if (cityA && cityB && cityA === cityB && venueA && venueB && venueA === venueB) {
    return true;
  }

  const headlinerA = extractShowHeadlinerRaw(a);
  const headlinerB = extractShowHeadlinerRaw(b);
  const headlinerOverlaps = hasOverlappingHeadlinerToken(headlinerA, headlinerB);

  // Rule 2: Same date + same non-generic venue + overlapping headliner token
  // Catches city typos & suburb aliases (Ausbury Park/Asbury Park, Boston/Cambridge @ Sonia,
  // Pittsburgh/New Kensington @ Preserving Underground, Cleveland/Lakewood @ Mahall's, etc.)
  if (
    options?.allowVenueHeadlinerFallback !== false &&
    venueA &&
    venueB &&
    venueA === venueB &&
    headlinerOverlaps
  ) {
    return true;
  }

  // Rule 3: Same date + same normalized city + overlapping headliner when one side lacks a real venue
  if (
    cityA &&
    cityB &&
    cityA === cityB &&
    (venueGenericA || venueGenericB) &&
    headlinerOverlaps
  ) {
    return true;
  }

  return false;
}

function isConcretePrice(val?: unknown): boolean {
  if (val === null || val === undefined) return false;
  const str = String(val).trim();
  if (!str) return false;
  return !GENERIC_PRICE_LABELS.has(str.toLowerCase());
}

function extractSupportNames(show: any): string[] {
  if (!show || typeof show !== 'object') return [];
  const extra = safeParseNotes(show.additional_notes);
  const sources = [
    show.support_lineup,
    show.supportLineup,
    show.support_bands,
    show.supportBands,
    show.support,
    extra.support_lineup,
    extra.support_bands,
  ];
  const out: string[] = [];
  const seen = new Set<string>();

  const pushName = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim();
    const norm = foldDiacritics(clean).toLowerCase();
    if (!clean || GENERIC_ACT_TOKENS.has(norm) || seen.has(norm)) return;
    seen.add(norm);
    out.push(clean);
  };

  const walk = (item: unknown) => {
    if (!item) return;
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          walk(JSON.parse(trimmed));
          return;
        } catch {
          // fall through
        }
      }
      trimmed.split(/\s*(?:,|\/|\||•|;|\n)\s*/).forEach(pushName);
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(walk);
      return;
    }
    if (typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      pushName(obj.band_name ?? obj.bandName ?? obj.name ?? obj.band ?? obj.title ?? obj.artist);
    }
  };

  sources.forEach(walk);
  return out;
}

function scoreCanonicalAnchor(show: any): number {
  let score = 0;
  if (extractCanonicalTourSlug(show)) score += 100;
  if (extractCanonicalTourId(show)) score += 60;
  if (extractCanonicalTourTitle(show)) score += 20;
  const headliner = extractShowHeadlinerRaw(show);
  // Prefer co-headliner billing ("Nile & Coroner") over single-act billing ("Nile")
  if (extractHeadlinerTokens(headliner).length > 1) score += 15;
  if (!isGenericVenueName(extractShowVenueRaw(show))) score += 5;
  if (show.venue_id) score += 5;
  if (show.state_province || show.state) score += 3;
  return score;
}

/**
 * Merges two records representing the same concert stop using the rich-field policy:
 * - Keeps the canonical `tour_group_slug` UUID & tour billing as the anchor
 * - Preserves non-empty `flyer_url`, `venue_address`, `capacity`, non-"Cover at Door" `price`,
 *   `ticket_url`, `ticket_tiers`, `venue_id`, and unioned `support_lineup` (excluding headliner acts)
 */
export function mergeCanonicalShowRecords<T extends Record<string, any>>(a: T, b: T): T {
  const scoreA = scoreCanonicalAnchor(a);
  const scoreB = scoreCanonicalAnchor(b);
  const anchor = scoreB > scoreA ? b : a;
  const donor = scoreB > scoreA ? a : b;

  const anchorExtra = safeParseNotes(anchor.additional_notes);
  const donorExtra = safeParseNotes(donor.additional_notes);

  const pickFlyer = (): string | undefined => {
    const candidates = [
      anchor.flyer_url,
      anchor.flyerUrl,
      anchorExtra.flyer_url,
      anchorExtra.flyerUrl,
      donor.flyer_url,
      donor.flyerUrl,
      donorExtra.flyer_url,
      donorExtra.flyerUrl,
      anchor.image_url,
      donor.image_url,
      anchor.cover_url,
      donor.cover_url,
    ];
    for (const c of candidates) {
      if (isValidCustomFlyerUrl(c)) return String(c).trim();
    }
    return undefined;
  };

  const resolvedFlyer = pickFlyer();
  const resolvedVenueAddress =
    String(anchor.venue_address || '').trim() ||
    String(donor.venue_address || '').trim() ||
    undefined;

  const resolvedCapacity =
    anchor.capacity ||
    anchor.venue_capacity ||
    anchor.expected_attendance ||
    donor.capacity ||
    donor.venue_capacity ||
    donor.expected_attendance ||
    undefined;

  const resolvedPrice = isConcretePrice(anchor.price)
    ? anchor.price
    : isConcretePrice(donor.price)
    ? donor.price
    : anchor.price || donor.price;

  const resolvedDosPrice = isConcretePrice(anchor.day_of_show_price)
    ? anchor.day_of_show_price
    : isConcretePrice(donor.day_of_show_price)
    ? donor.day_of_show_price
    : anchor.day_of_show_price || donor.day_of_show_price;

  const resolvedPresalePrice = isConcretePrice(anchor.presale_price)
    ? anchor.presale_price
    : isConcretePrice(donor.presale_price)
    ? donor.presale_price
    : anchor.presale_price || donor.presale_price;

  const resolvedTicketPrice = anchor.ticket_price ?? donor.ticket_price;

  const resolvedTicketUrl =
    String(anchor.external_ticket_url || anchor.ticket_url || anchor.ticketUrl || '').trim() ||
    String(donor.external_ticket_url || donor.ticket_url || donor.ticketUrl || '').trim() ||
    undefined;

  const resolvedTicketTiers =
    Array.isArray(anchor.ticket_tiers) && anchor.ticket_tiers.length > 0
      ? anchor.ticket_tiers
      : Array.isArray(donor.ticket_tiers) && donor.ticket_tiers.length > 0
      ? donor.ticket_tiers
      : Array.isArray(anchorExtra.ticket_tiers) && anchorExtra.ticket_tiers.length > 0
      ? anchorExtra.ticket_tiers
      : Array.isArray(donorExtra.ticket_tiers) && donorExtra.ticket_tiers.length > 0
      ? donorExtra.ticket_tiers
      : undefined;

  const resolvedVenueId = anchor.venue_id || donor.venue_id || undefined;
  const resolvedTourSlug = extractCanonicalTourSlug(anchor) || extractCanonicalTourSlug(donor) || undefined;
  const resolvedTourId = extractCanonicalTourId(anchor) || extractCanonicalTourId(donor) || undefined;
  const resolvedTourTitle = extractCanonicalTourTitle(anchor) || extractCanonicalTourTitle(donor) || undefined;
  const resolvedEndDate =
    anchor.end_date ||
    anchor.endDate ||
    anchorExtra.end_date ||
    donor.end_date ||
    donor.endDate ||
    donorExtra.end_date ||
    undefined;

  const mergedHeadliner = extractShowHeadlinerRaw(anchor) || extractShowHeadlinerRaw(donor);
  const headlinerTokenSet = new Set(extractHeadlinerTokens(mergedHeadliner));

  const supportUnion: string[] = [];
  const supportSeen = new Set<string>();
  for (const act of [...extractSupportNames(anchor), ...extractSupportNames(donor)]) {
    const norm = foldDiacritics(act)
      .toLowerCase()
      .replace(/[’'`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!norm || headlinerTokenSet.has(norm) || supportSeen.has(norm)) continue;
    supportSeen.add(norm);
    supportUnion.push(act);
  }

  const mergedSupportLineup =
    supportUnion.length > 0
      ? supportUnion.map((band_name) => ({ band_name, set_duration: '35 mins' }))
      : anchor.support_lineup || donor.support_lineup;

  const mergedExtra: Record<string, any> = {
    ...donorExtra,
    ...anchorExtra,
    ...(resolvedTourTitle ? { tour_name: resolvedTourTitle, tour_title: resolvedTourTitle } : {}),
    ...(resolvedTourSlug ? { tour_group_slug: resolvedTourSlug } : {}),
    ...(resolvedFlyer && !resolvedFlyer.startsWith('data:image/') ? { flyer_url: resolvedFlyer } : {}),
    ...(resolvedEndDate ? { end_date: resolvedEndDate } : {}),
    ...(resolvedTicketTiers ? { ticket_tiers: resolvedTicketTiers } : {}),
  };

  return {
    ...donor,
    ...anchor,
    id: anchor.id ?? donor.id,
    headliner: mergedHeadliner || anchor.headliner || donor.headliner,
    ...(resolvedTourSlug ? { tour_group_slug: resolvedTourSlug } : {}),
    ...(resolvedTourId ? { tour_id: resolvedTourId } : {}),
    ...(resolvedTourTitle
      ? {
          festival_name: anchor.festival_name || resolvedTourTitle,
          tour_name: anchor.tour_name || resolvedTourTitle,
        }
      : {}),
    ...(resolvedFlyer ? { flyer_url: resolvedFlyer, flyerUrl: resolvedFlyer } : {}),
    ...(resolvedVenueAddress ? { venue_address: resolvedVenueAddress } : {}),
    ...(resolvedCapacity
      ? {
          capacity: resolvedCapacity,
          venue_capacity: anchor.venue_capacity || donor.venue_capacity || resolvedCapacity,
        }
      : {}),
    ...(resolvedPrice !== undefined ? { price: resolvedPrice } : {}),
    ...(resolvedDosPrice !== undefined ? { day_of_show_price: resolvedDosPrice } : {}),
    ...(resolvedPresalePrice !== undefined ? { presale_price: resolvedPresalePrice } : {}),
    ...(resolvedTicketPrice !== undefined ? { ticket_price: resolvedTicketPrice } : {}),
    ...(resolvedTicketUrl
      ? {
          ticket_url: resolvedTicketUrl,
          external_ticket_url: resolvedTicketUrl,
          ticketUrl: resolvedTicketUrl,
        }
      : {}),
    ...(resolvedTicketTiers ? { ticket_tiers: resolvedTicketTiers } : {}),
    ...(resolvedVenueId ? { venue_id: resolvedVenueId } : {}),
    ...(resolvedEndDate ? { end_date: resolvedEndDate, endDate: resolvedEndDate } : {}),
    ...(supportUnion.length > 0
      ? {
          support_lineup: mergedSupportLineup,
          support_bands: supportUnion.join(', '),
          ...(Array.isArray(anchor.support) || Array.isArray(donor.support)
            ? { support: supportUnion }
            : {}),
        }
      : {}),
    additional_notes:
      Object.keys(mergedExtra).length > 0
        ? JSON.stringify(mergedExtra)
        : anchor.additional_notes ?? donor.additional_notes,
  } as T;
}

export function findCanonicalMatchingShow<T extends Record<string, any>>(
  existingShows: T[],
  candidate: {
    id?: string;
    existingShowId?: string;
    headliner?: string;
    date?: string;
    show_date?: string;
    rawDate?: string;
    city?: string;
    venue?: string;
    venue_name?: string;
    additional_notes?: unknown;
  },
  options?: { allowVenueHeadlinerFallback?: boolean }
): T | undefined {
  if (!Array.isArray(existingShows) || existingShows.length === 0 || !candidate) {
    return undefined;
  }

  const targetId = String(candidate.existingShowId || candidate.id || '')
    .trim()
    .toLowerCase();
  if (targetId) {
    const byId = existingShows.find(
      (item) => item && String(item.id || '').trim().toLowerCase() === targetId
    );
    if (byId) return byId;
  }

  const matches = existingShows.filter((item) =>
    areSameCanonicalStop(item, candidate, {
      allowVenueHeadlinerFallback: options?.allowVenueHeadlinerFallback ?? true,
    })
  );
  if (matches.length === 0) return undefined;
  if (matches.length === 1) return matches[0];

  // Prefer the richest/canonical anchor when multiple legacy copies exist
  return [...matches].sort((a, b) => scoreCanonicalAnchor(b) - scoreCanonicalAnchor(a))[0];
}

export function deduplicateCanonicalShows<T extends Record<string, any>>(
  shows: T[],
  options?: { allowVenueHeadlinerFallback?: boolean }
): T[] {
  if (!Array.isArray(shows) || shows.length === 0) return [];

  const result: T[] = [];
  const idToIdx = new Map<string, number>();

  for (const item of shows) {
    if (!item || typeof item !== 'object') continue;
    const itemId = String(item.id || '').trim().toLowerCase();

    let matchIdx: number | undefined = itemId ? idToIdx.get(itemId) : undefined;
    if (matchIdx === undefined) {
      const foundIdx = result.findIndex((existing) =>
        areSameCanonicalStop(existing, item, {
          allowVenueHeadlinerFallback: options?.allowVenueHeadlinerFallback ?? true,
        })
      );
      if (foundIdx !== -1) matchIdx = foundIdx;
    }

    if (matchIdx === undefined) {
      const nextIdx = result.length;
      result.push(item);
      if (itemId) idToIdx.set(itemId, nextIdx);
    } else {
      const merged = mergeCanonicalShowRecords(result[matchIdx], item);
      result[matchIdx] = merged;
      const mergedId = String(merged.id || '').trim().toLowerCase();
      if (itemId) idToIdx.set(itemId, matchIdx);
      if (mergedId) idToIdx.set(mergedId, matchIdx);
    }
  }

  return result;
}

export interface CanonicalTourGroupMeta {
  key: string;
  tourGroupSlug: string;
  tourId: string;
  headliner: string;
  tourName: string;
  hasExplicitTour: boolean;
}

export const FESTIVAL_TITLE_KEYWORD_REGEX =
  /\b(festival|fest|open[\s-]?air|metalfest|deathfest|deathfeast|thrashfest|doomfest|grindfest|blackfest)\b/i;

export function normalizeTourNameForGrouping(val?: unknown): string {
  return foldDiacritics(String(val || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeTourKeyPart(val?: string | null): string {
  return normalizeTourNameForGrouping(val);
}

/**
 * Returns true when a title/label represents a festival (and not a tour title).
 */
export function isFestivalTitleLabel(text?: unknown): boolean {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/\btour\b/i.test(trimmed)) return false;
  return FESTIVAL_TITLE_KEYWORD_REGEX.test(trimmed);
}

/**
 * Cleans up malformed headliner strings:
 * - Closes or strips unclosed trailing parentheses (e.g. "Unmerciful & Rottenness (Obliteration Fest"
 *   -> "Unmerciful & Rottenness (Obliteration Fest)" or strips redundant venue suffix when it matches venueName).
 * - Strips redundant trailing "(Venue Name)" suffixes that duplicate the stop's venue (while preserving
 *   distinct festival names like "(Obliteration Fest)" or "(Milwaukee Metal Fest)").
 */
export function sanitizeHeadlinerFormatting(rawHeadliner?: unknown, venueName?: unknown): string {
  if (typeof rawHeadliner !== 'string') return '';
  let text = rawHeadliner.trim().replace(/\s+/g, ' ');
  if (!text) return '';

  const normVenue = isGenericVenueName(venueName) ? '' : normalizeVenueName(venueName);
  const rawVenueLower = typeof venueName === 'string' ? venueName.trim().toLowerCase() : '';

  const matchesVenue = (fragment: string): boolean => {
    const cleanFrag = fragment.trim();
    if (!cleanFrag) return false;
    const fragLower = cleanFrag.toLowerCase();
    if (rawVenueLower && (fragLower === rawVenueLower || rawVenueLower.includes(fragLower))) {
      return true;
    }
    const normFrag = normalizeVenueName(cleanFrag);
    return Boolean(normVenue && normFrag && (normFrag === normVenue || normVenue.includes(normFrag)));
  };

  // Handle unclosed trailing "(" (e.g. "Unmerciful & Rottenness (Obliteration Fest" or "Band (Venue Name")
  const lastOpen = text.lastIndexOf('(');
  const lastClose = text.lastIndexOf(')');
  if (lastOpen !== -1 && lastOpen > lastClose) {
    const before = text.slice(0, lastOpen).trim();
    const inside = text.slice(lastOpen + 1).trim();
    if (!inside || /^[-–—,:;./\s]+$/.test(inside)) {
      text = before || text.slice(0, lastOpen).trim();
    } else if (before && matchesVenue(inside)) {
      text = before;
    } else if (before) {
      text = `${before} (${inside})`;
    } else {
      text = inside;
    }
  }

  // Strip redundant closed trailing "(Venue Name)" when it duplicates venueName and is NOT a distinct festival tag
  const closedMatch = text.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (closedMatch) {
    const base = closedMatch[1].trim();
    const inside = closedMatch[2].trim();
    if (base && matchesVenue(inside)) {
      text = base;
    }
  }

  return text.trim();
}

/**
 * Extracts a festival name embedded in a show's headliner/title parenthetical (including
 * malformed unclosed parentheticals like "Unmerciful & Rottenness (Obliteration Fest"
 * or "Meshuggah (Milwaukee Metal Fest)").
 */
export function extractParentheticalFestivalName(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = safeParseNotes(show.additional_notes);
  const candidates = [
    show.headliner,
    extra.headliner,
    show.show_name,
    show.name,
    show.title,
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Closed parenthetical e.g. "Meshuggah (Milwaukee Metal Fest)"
    const closedMatch = trimmed.match(/\(([^()]{3,})\)/);
    if (closedMatch && isFestivalTitleLabel(closedMatch[1])) {
      return closedMatch[1].trim();
    }

    // Unclosed trailing parenthetical e.g. "Unmerciful & Rottenness (Obliteration Fest"
    const lastOpen = trimmed.lastIndexOf('(');
    const lastClose = trimmed.lastIndexOf(')');
    if (lastOpen !== -1 && lastOpen > lastClose) {
      const inside = trimmed.slice(lastOpen + 1).trim();
      if (inside.length >= 3 && isFestivalTitleLabel(inside)) {
        return inside;
      }
    }
  }
  return '';
}

/**
 * Returns true when a show/stop is a festival (either standalone festival or a tour date
 * occurring at a festival such as Obliteration Fest or Milwaukee Metal Fest).
 */
export function isFestivalStopCandidate(show: any): boolean {
  if (!show || typeof show !== 'object') return false;
  const extra = safeParseNotes(show.additional_notes);

  if (
    show.is_festival === true ||
    extra.is_festival === true ||
    show.isFestival === true ||
    extra.isFestival === true ||
    show.isMultiDayFest === true ||
    extra.isMultiDayFest === true
  ) {
    return true;
  }

  const categoryCandidates = [
    show.show_type,
    extra.show_type,
    show.category,
    extra.category,
    show.event_type,
    extra.event_type,
    show.event_scope,
    extra.event_scope,
    show.format,
    extra.format,
  ];
  for (const raw of categoryCandidates) {
    const norm = String(raw || '').toLowerCase().trim();
    if (
      norm === 'festival' ||
      norm === 'fest' ||
      norm === 'multi_day' ||
      norm === 'multiday' ||
      norm.includes('festival')
    ) {
      return true;
    }
  }

  // Multi-day span (end_date > start_date)
  const startIso = normalizeIsoDate(show);
  const endRaw =
    show.end_date ||
    show.endDate ||
    extra.end_date ||
    extra.endDate ||
    extra.festival_end_date ||
    '';
  const endIso = normalizeIsoDate(endRaw);
  if (startIso && endIso && endIso > startIso) {
    return true;
  }

  // Festival keywords in festival_name, headliner, show_name, name, title, or venue
  const titleCandidates = [
    show.festival_name,
    show.festivalName,
    extra.festival_name,
    extra.festivalName,
    show.headliner,
    extra.headliner,
    show.show_name,
    show.name,
    show.title,
    show.venue_name,
    show.venue,
  ];
  for (const raw of titleCandidates) {
    if (isFestivalTitleLabel(raw)) {
      return true;
    }
  }

  return Boolean(extractParentheticalFestivalName(show));
}

/**
 * Returns true when a grouped event bucket represents a standalone single-city festival
 * (like Helsinki Metal Festival 2027, Northwest Terror Fest 2027, or Deathfeast Open Air)
 * rather than a multi-city tour package.
 */
export function isStandaloneSingleCityFestivalGroup(stops: any[], tourName?: string): boolean {
  if (!Array.isArray(stops) || stops.length === 0) return false;

  const uniqueNormCities = new Set<string>();
  for (const s of stops) {
    const c = normalizeCityName(extractShowCityRaw(s));
    if (c) uniqueNormCities.add(c);
  }

  // Multi-city routing is a tour package, never a standalone single-city festival
  if (uniqueNormCities.size > 1) return false;

  // Explicit festival title on the group itself (e.g. "Helsinki Metal Festival 2027")
  if (isFestivalTitleLabel(tourName)) return true;

  // Every stop in the single-city bucket is a festival, and none is merely a festival stop
  // nested inside a distinct non-festival tour title (e.g. "Obliteration Fest" inside "Cosmic Decay 2027")
  const allStopsAreFestivals = stops.every((s) => isFestivalStopCandidate(s));
  if (!allStopsAreFestivals) return false;

  const normGroupTitle = normalizeTourNameForGrouping(tourName);
  if (normGroupTitle && !isGenericTourLabel(tourName)) {
    const hasNestedParentheticalTourStop = stops.some((s) => {
      const parenFest = extractParentheticalFestivalName(s);
      if (!parenFest) return false;
      return normalizeTourNameForGrouping(parenFest) !== normGroupTitle;
    });
    if (hasNestedParentheticalTourStop) {
      return false;
    }
  }

  return true;
}

/**
 * Chooses the primary billing headliner for a multi-stop tour by preferring the most frequent
 * non-festival stop headliner (so a festival stop like "Unmerciful & Rottenness (Obliteration Fest)"
 * does not override the main tour headliner "Wormed").
 */
export function selectPrimaryTourHeadliner(stops: any[], fallback = ''): string {
  if (!Array.isArray(stops) || stops.length === 0) return fallback;

  const counts = new Map<string, { label: string; count: number; nonFestCount: number }>();
  for (const stop of stops) {
    const clean = sanitizeHeadlinerFormatting(
      extractShowHeadlinerRaw(stop),
      extractShowVenueRaw(stop)
    );
    if (!clean || isGenericTourLabel(clean)) continue;
    const key = normalizeTourNameForGrouping(clean);
    if (!key) continue;
    const isFestStop = isFestivalStopCandidate(stop);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
      if (!isFestStop) existing.nonFestCount += 1;
    } else {
      counts.set(key, { label: clean, count: 1, nonFestCount: isFestStop ? 0 : 1 });
    }
  }

  let best: { label: string; count: number; nonFestCount: number } | null = null;
  for (const entry of counts.values()) {
    if (
      !best ||
      entry.nonFestCount > best.nonFestCount ||
      (entry.nonFestCount === best.nonFestCount && entry.count > best.count)
    ) {
      best = entry;
    }
  }

  return best?.label || fallback;
}

export function buildCanonicalTourSlugFromNames(headliner?: string | null, tourName?: string | null): string {
  const base = String(tourName || headliner || 'tour')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'community-tour';
}

/**
 * Shared canonical tour grouping resolver used by EventsDirectoryModal,
 * tourBatchEditUtils, CreateCommunityShowModal, and showDisplayUtils so the
 * tour card, expanded schedule, and Edit Full Tour badge all group identically.
 *
 * Stops that share the exact same normalized tourName and eraBucket (or tour_group_slug)
 * always group into the same tour even when a festival stop carries a different headliner string.
 */
export function resolveCanonicalTourGroupMeta(
  show: any,
  options?: { eraBucket?: 'upcoming' | 'past' }
): CanonicalTourGroupMeta | null {
  if (!show || typeof show !== 'object') return null;

  const headliner = sanitizeHeadlinerFormatting(
    extractShowHeadlinerRaw(show),
    extractShowVenueRaw(show)
  );
  const tourName = extractCanonicalTourTitle(show);
  const rawSlug = extractCanonicalTourSlug(show);
  const rawTourId = extractCanonicalTourId(show);

  if (!headliner && !tourName && !rawSlug && !rawTourId) return null;

  const primaryHeadlinerToken =
    extractHeadlinerTokens(headliner)[0] || normalizeTourKeyPart(headliner);
  const normTour = normalizeTourKeyPart(tourName);
  const eraSuffix = options?.eraBucket ? `|${options.eraBucket}` : '';

  if (rawSlug) {
    return {
      key: `slug:${rawSlug}${eraSuffix}`,
      tourGroupSlug: rawSlug,
      tourId: rawTourId,
      headliner: headliner || tourName,
      tourName: tourName || `${headliner} Tour`,
      hasExplicitTour: true,
    };
  }

  if (rawTourId) {
    return {
      key: `tour_id:${rawTourId}${eraSuffix}`,
      tourGroupSlug: buildCanonicalTourSlugFromNames(headliner, tourName),
      tourId: rawTourId,
      headliner: headliner || tourName,
      tourName: tourName || `${headliner} Tour`,
      hasExplicitTour: true,
    };
  }

  if (normTour) {
    const slug = buildCanonicalTourSlugFromNames(headliner, tourName);
    return {
      key: `slug:${slug}${eraSuffix}`,
      tourGroupSlug: slug,
      tourId: '',
      headliner: headliner || tourName,
      tourName,
      hasExplicitTour: true,
    };
  }

  if (primaryHeadlinerToken) {
    const slug = buildCanonicalTourSlugFromNames(headliner, `${headliner} Tour`);
    return {
      key: `hl:${primaryHeadlinerToken}${eraSuffix}`,
      tourGroupSlug: slug,
      tourId: '',
      headliner,
      tourName: `${headliner} Tour`,
      hasExplicitTour: false,
    };
  }

  return null;
}

/**
 * Builds precise deletion blacklist keys (ID + canonical stop key) so deleting
 * a duplicate row never hides a valid replacement stop on the same date.
 */
export function buildCanonicalDeletionKeys(show: any): string[] {
  if (!show || typeof show !== 'object') return [];
  const keys: string[] = [];
  const idStr = String(show.id || '').trim().toLowerCase();
  if (idStr) keys.push(idStr);
  const stopKey = buildCanonicalStopKey(show);
  if (stopKey) {
    const [, cityPart, venuePart] = stopKey.split('|');
    if (cityPart || venuePart) {
      keys.push(`stop:${stopKey}`);
    }
  }
  return keys;
}

/**
 * Checks whether a show is explicitly blacklisted by ID or canonical `stop:date|city|venue`.
 * Intentionally ignores legacy bare `headliner` or `headliner__date` blacklist entries
 * that previously hid valid replacement stops on the same date.
 */
export function isShowInCanonicalDeletedSet(show: any, deletedSet: Set<string>): boolean {
  if (!show || typeof show !== 'object' || !deletedSet || deletedSet.size === 0) return false;
  const idStr = String(show.id || '').trim().toLowerCase();
  if (idStr && deletedSet.has(idStr)) return true;

  const stopKey = buildCanonicalStopKey(show);
  if (stopKey) {
    const [, cityPart, venuePart] = stopKey.split('|');
    if (cityPart && venuePart && (deletedSet.has(`stop:${stopKey}`) || deletedSet.has(stopKey))) {
      return true;
    }
  }
  return false;
}
