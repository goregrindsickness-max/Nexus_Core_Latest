import { MatchedVenueCandidate, splitCityState } from './tourRoutingEngine';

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

function formatIsoDate(year: number, month: number, day: number): string {
  const m = Math.min(12, Math.max(1, month));
  const d = Math.min(31, Math.max(1, day));
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function extractDateToken(line: string, defaultYear: number): { dateIso: string; remainder: string } {
  const clean = line.trim();

  // 1. ISO format YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\s\-–—·|:,@]+)?(.*)$/);
  if (isoMatch) {
    return {
      dateIso: formatIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])),
      remainder: isoMatch[4].trim(),
    };
  }

  // 2. Numeric MM/DD or MM/DD/YYYY or MM-DD
  const slashMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?(?:[\s\-–—·|:,@]+)?(.*)$/);
  if (slashMatch) {
    let yr = defaultYear;
    if (slashMatch[3]) {
      const rawYr = Number(slashMatch[3]);
      yr = rawYr < 100 ? 2000 + rawYr : rawYr;
    }
    return {
      dateIso: formatIsoDate(yr, Number(slashMatch[1]), Number(slashMatch[2])),
      remainder: slashMatch[4].trim(),
    };
  }

  // 3. Month Name + Day (+ optional Year): e.g. "Jun 14", "Oct 22, 2026", "Fri Nov 3"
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

function parseLocationAndVenue(segment: string): { city: string; state_province: string; venue_name: string } {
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
    return {
      city: locParsed.city,
      state_province: locParsed.state,
      venue_name: venueName,
    };
  }

  // Handle "Fort Wayne IN" followed by nothing or comma
  const stateSplit = clean.match(/^(.+?)[,\s]+([A-Z]{2})(?:\s+(.*))?$/);
  if (stateSplit) {
    return {
      city: stateSplit[1].replace(/,$/, '').trim(),
      state_province: stateSplit[2],
      venue_name: (stateSplit[3] || '').trim(),
    };
  }

  const fallbackLoc = splitCityState(clean);
  return {
    city: fallbackLoc.city,
    state_province: fallbackLoc.state,
    venue_name: '',
  };
}

export function parseItineraryText(
  rawText: string,
  defaultYear: number = new Date().getFullYear()
): ParsedItineraryStopDraft[] {
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const drafts: ParsedItineraryStopDraft[] = [];

  lines.forEach((line, index) => {
    const { dateIso, remainder } = extractDateToken(line, defaultYear);
    if (!dateIso && !remainder.includes(',') && !remainder.includes('-')) {
      return;
    }
    const { city, state_province, venue_name } = parseLocationAndVenue(remainder);
    if (!city && !venue_name) return;

    drafts.push({
      id: `import-draft-${index + 1}-${Date.now()}`,
      selected: true,
      date: dateIso || `${defaultYear}-01-01`,
      city: city || 'TBD',
      state_province,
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
  if (!drafts.length || !supabaseClient) return drafts;

  const uniqueCities = Array.from(new Set(drafts.map((d) => d.city.trim()).filter((c) => c && c !== 'TBD')));
  if (uniqueCities.length === 0) return drafts;

  try {
    const orFilter = uniqueCities.map((c) => `city.ilike.%${c}%`).join(',');
    const { data, error } = await supabaseClient
      .from('venues')
      .select('id, name, city, state_province, country, address, capacity, genre_fit, payout_rating, email, buyers')
      .or(orFilter)
      .limit(100);

    if (error || !Array.isArray(data) || data.length === 0) {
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
