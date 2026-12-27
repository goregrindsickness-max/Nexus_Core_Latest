import { MatchedVenueCandidate, splitCityState } from './tourRoutingEngine';
import { venuesStore } from '../utils/indexedDB';
import { isEgressCircuitBreakerActive } from './egressCircuitBreaker';

export interface ParsedItineraryStopDraft {
  id: string;
  selected: boolean;
  date: string;
  city: string;
  state_province: string;
  country?: string;
  venue_name: string;
  notes?: string;
  rawLine: string;
  matchedVenue?: MatchedVenueCandidate | null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export type ItineraryDateOrder = 'MDY' | 'DMY';

const NON_US_ISO2_SUFFIXES = new Set([
  'GB', 'UK', 'FR', 'NL', 'BE', 'CH', 'AT', 'CZ', 'PL', 'HU', 'SE', 'NO',
  'DK', 'FI', 'ES', 'PT', 'IT', 'IE', 'GR', 'JP', 'AU', 'NZ', 'KR', 'SG',
  'MX', 'BR', 'CL', 'ZA',
]);

const KNOWN_GERMAN_CITIES = new Set([
  'berlin', 'hamburg', 'munich', 'münchen', 'cologne', 'köln', 'frankfurt',
  'stuttgart', 'essen', 'dortmund', 'bochum', 'oberhausen', 'leipzig',
  'dresden', 'nuremberg', 'nürnberg', 'hannover', 'wacken', 'dusseldorf',
  'düsseldorf', 'bremen', 'karlsruhe', 'wiesbaden', 'bocholt', 'munster', 'münster',
]);

const FULL_COUNTRY_NAMES_TO_ISO2: Record<string, string> = {
  'united kingdom': 'GB',
  'uk': 'GB',
  'england': 'GB',
  'scotland': 'GB',
  'wales': 'GB',
  'germany': 'DE',
  'deutschland': 'DE',
  'france': 'FR',
  'netherlands': 'NL',
  'holland': 'NL',
  'belgium': 'BE',
  'switzerland': 'CH',
  'austria': 'AT',
  'czechia': 'CZ',
  'czech republic': 'CZ',
  'poland': 'PL',
  'hungary': 'HU',
  'sweden': 'SE',
  'norway': 'NO',
  'denmark': 'DK',
  'finland': 'FI',
  'spain': 'ES',
  'portugal': 'PT',
  'italy': 'IT',
  'ireland': 'IE',
  'greece': 'GR',
  'japan': 'JP',
  'australia': 'AU',
  'new zealand': 'NZ',
  'south korea': 'KR',
  'singapore': 'SG',
  'mexico': 'MX',
  'brazil': 'BR',
  'argentina': 'AR',
  'chile': 'CL',
  'colombia': 'CO',
  'south africa': 'ZA',
  'india': 'IN',
  'canada': 'CA',
  'usa': 'US',
  'united states': 'US',
};

function formatIsoDate(year: number, month: number, day: number): string {
  const m = Math.min(12, Math.max(1, month));
  const d = Math.min(31, Math.max(1, day));
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function extractDateToken(
  line: string,
  defaultYear: number,
  dateOrder: ItineraryDateOrder = 'MDY'
): { dateIso: string; remainder: string } {
  const clean = line.trim();

  // 1. ISO format YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[\s\-–—·|:,@]+)?(.*)$/);
  if (isoMatch) {
    return {
      dateIso: formatIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])),
      remainder: isoMatch[4].trim(),
    };
  }

  // 2. Numeric DD.MM(.YYYY) [European dot format] or MM/DD(.YYYY) / DD/MM(.YYYY)
  const numericMatch = clean.match(/^(\d{1,2})([-/.])(\d{1,2})(?:[-/.](\d{2,4}))?(?:[\s\-–—·|:,@]+)?(.*)$/);
  if (numericMatch) {
    const first = Number(numericMatch[1]);
    const sep = numericMatch[2];
    const second = Number(numericMatch[3]);
    let yr = defaultYear;
    if (numericMatch[4]) {
      const rawYr = Number(numericMatch[4]);
      yr = rawYr < 100 ? 2000 + rawYr : rawYr;
    }
    // European dot dates (e.g. 12.03.2026) always default to DD.MM; also auto-flip if first > 12
    const useDayFirst = sep === '.' || first > 12 || (dateOrder === 'DMY' && second <= 12);
    const month = useDayFirst ? second : first;
    const day = useDayFirst ? first : second;
    return {
      dateIso: formatIsoDate(yr, month, day),
      remainder: numericMatch[5].trim(),
    };
  }

  // 3a. Day-first Month Name: e.g. "14 Jun 2026", "Fri 14 June", "3rd Nov 2026"
  const dayFirstMonthMatch = clean.match(
    /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[\s,]+)?(\d{1,2})(?:st|nd|rd|th)?\.?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:[\s,]+(\d{4}))?(?:[\s\-–—·|:,@]+)?(.*)$/i
  );
  if (dayFirstMonthMatch) {
    const dNum = Number(dayFirstMonthMatch[1]);
    const mNum = MONTH_MAP[dayFirstMonthMatch[2].toLowerCase()] || 1;
    const yr = dayFirstMonthMatch[3] ? Number(dayFirstMonthMatch[3]) : defaultYear;
    return {
      dateIso: formatIsoDate(yr, mNum, dNum),
      remainder: dayFirstMonthMatch[4].trim(),
    };
  }

  // 3b. Month Name + Day (+ optional Year): e.g. "Jun 14", "Oct 22, 2026", "Fri Nov 3"
  const monthMatch = clean.match(
    /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[\s,]+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:[\s,]+(\d{4}))?(?:[\s\-–—·|:,@]+)?(.*)$/i
  );
  if (monthMatch) {
    const mNum = MONTH_MAP[monthMatch[1].toLowerCase()] || 1;
    const dNum = Number(monthMatch[2]);
    const yr = monthMatch[3] ? Number(monthMatch[3]) : defaultYear;
    return {
      dateIso: formatIsoDate(yr, mNum, dNum),
      remainder: monthMatch[4].trim(),
    };
  }

  return { dateIso: '', remainder: clean };
}

function classifyRegionOrCountry(
  city: string,
  regionRaw: string
): { state_province: string; country?: string } {
  const trimmed = (regionRaw || '').trim();
  if (!trimmed) return { state_province: '' };

  const upper = trimmed.toUpperCase();
  const lower = trimmed.toLowerCase();
  const cityLower = (city || '').trim().toLowerCase();

  // Check full country name first (e.g. "Berlin, Germany", "Tokyo, Japan")
  if (FULL_COUNTRY_NAMES_TO_ISO2[lower]) {
    return { state_province: '', country: FULL_COUNTRY_NAMES_TO_ISO2[lower] };
  }

  // Disambiguate 'DE' (Germany vs Delaware) using known German cities
  if (upper === 'DE' && KNOWN_GERMAN_CITIES.has(cityLower)) {
    return { state_province: '', country: 'DE' };
  }

  // Check unambiguous non-US ISO-2 suffixes (e.g. UK, GB, FR, JP, NL, SE, PL, CZ, CH, AT, etc.)
  if (NON_US_ISO2_SUFFIXES.has(upper)) {
    return { state_province: '', country: upper === 'UK' ? 'GB' : upper };
  }

  return { state_province: trimmed };
}

function parseLocationAndVenue(segment: string): {
  city: string;
  state_province: string;
  country?: string;
  venue_name: string;
} {
  const clean = segment.trim();
  if (!clean) return { city: '', state_province: '', venue_name: '' };

  // Split by explicit separators first: -, –, —, ·, |, @
  const parts = clean
    .split(/\s*(?:·|\||@|\s+[-–—]\s+)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const locParsed = splitCityState(parts[0]);
    const venueName = parts.slice(1).join(' - ').trim();
    const classified = classifyRegionOrCountry(locParsed.city, locParsed.state);
    return {
      city: locParsed.city,
      state_province: classified.state_province,
      country: classified.country,
      venue_name: venueName,
    };
  }

  // Handle "Fort Wayne IN" or "Berlin, DE" or "London, UK" followed by optional venue
  const stateSplit = clean.match(/^(.+?)[,\s]+([A-Z]{2})(?:\s+(.*))?$/);
  if (stateSplit) {
    const cityVal = stateSplit[1].replace(/,$/, '').trim();
    const classified = classifyRegionOrCountry(cityVal, stateSplit[2]);
    return {
      city: cityVal,
      state_province: classified.state_province,
      country: classified.country,
      venue_name: (stateSplit[3] || '').trim(),
    };
  }

  const fallbackLoc = splitCityState(clean);
  const classified = classifyRegionOrCountry(fallbackLoc.city, fallbackLoc.state);
  return {
    city: fallbackLoc.city,
    state_province: classified.state_province,
    country: classified.country,
    venue_name: '',
  };
}

export function parseItineraryText(
  rawText: string,
  defaultYear: number = new Date().getFullYear(),
  dateOrder: ItineraryDateOrder = 'MDY'
): ParsedItineraryStopDraft[] {
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const drafts: ParsedItineraryStopDraft[] = [];

  lines.forEach((line, index) => {
    const { dateIso, remainder } = extractDateToken(line, defaultYear, dateOrder);
    if (!dateIso && !remainder.includes(',') && !remainder.includes('-')) {
      return;
    }
    const { city, state_province, country, venue_name } = parseLocationAndVenue(remainder);
    if (!city && !venue_name) return;

    drafts.push({
      id: `import-draft-${index + 1}-${Date.now()}`,
      selected: true,
      date: dateIso || `${defaultYear}-01-01`,
      city: city || 'TBD',
      state_province,
      country,
      venue_name: venue_name || 'Venue TBD',
      rawLine: line,
      matchedVenue: null,
    });
  });

  return drafts;
}

export async function matchDraftStopsWithVenues(
  supabaseClient: any,
  drafts: ParsedItineraryStopDraft[]
): Promise<ParsedItineraryStopDraft[]> {
  if (!drafts.length) return drafts;

  const uniqueCities = Array.from(new Set(drafts.map((d) => d.city.trim()).filter((c) => c && c !== 'TBD')));
  if (uniqueCities.length === 0) return drafts;

  try {
    let data: any[] = [];
    if (isEgressCircuitBreakerActive() || !supabaseClient) {
      const stored = await venuesStore.getItem<any>('nexus_master_venues');
      const localList: any[] = stored ? (typeof stored === 'string' ? JSON.parse(stored) : stored) : [];
      if (Array.isArray(localList)) {
        const cityNeedles = uniqueCities.map((c) => c.toLowerCase());
        data = localList.filter((v) => {
          if (!v || v.deleted_at) return false;
          const vCity = String(v.city || '').toLowerCase();
          return cityNeedles.some((needle) => vCity.includes(needle));
        });
      }
    } else {
      const orFilter = uniqueCities.map((c) => `city.ilike.%${c}%`).join(',');
      const res = await supabaseClient
        .from('venues')
        .select('id, name, city, state_province, country, address, capacity, genre_fit, payout_rating, email, buyers')
        .or(orFilter)
        .limit(100);
      if (!res.error && Array.isArray(res.data)) {
        data = res.data;
      }
    }

    if (!Array.isArray(data) || data.length === 0) {
      return drafts;
    }

    return drafts.map((draft) => {
      const targetCity = draft.city.toLowerCase();
      const targetVenue = draft.venue_name.toLowerCase();

      const cityCandidates = data.filter((v: any) =>
        String(v.city || '').toLowerCase().includes(targetCity)
      );

      if (cityCandidates.length === 0) return draft;

      // Prefer exact or substring venue name match in same city, else top genre_fit + payout_rating
      const exactVenueMatch = cityCandidates.find(
        (v: any) =>
          targetVenue &&
          targetVenue !== 'venue tbd' &&
          (String(v.name || '').toLowerCase().includes(targetVenue) ||
            targetVenue.includes(String(v.name || '').toLowerCase()))
      );

      const bestMatch =
        exactVenueMatch ||
        [...cityCandidates].sort((a: any, b: any) => (b.genre_fit || 0) - (a.genre_fit || 0))[0];

      return {
        ...draft,
        venue_name: exactVenueMatch ? exactVenueMatch.name : draft.venue_name || bestMatch?.name || 'Venue TBD',
        matchedVenue: bestMatch || null,
      };
    });
  } catch {
    return drafts;
  }
}
