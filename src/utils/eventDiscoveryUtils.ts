export const EXTREME_METAL_GENRES = [
  'Brutal Death Metal',
  'Death Metal',
  'Slam',
  'Technical Death',
  'Black Metal',
  'Grindcore',
  'Doom / Sludge',
  'Thrash',
  'Hardcore / Punk',
] as const;

export type ExtremeMetalGenre = (typeof EXTREME_METAL_GENRES)[number];

export type DiscoveryDateRange =
  | 'all'
  | 'this_weekend'
  | 'this_week'
  | 'this_month'
  | 'next_7_days'
  | 'next_30_days'
  | 'next_60_days';

export const DISCOVERY_DATE_RANGE_OPTIONS: Array<{ value: DiscoveryDateRange; label: string }> = [
  { value: 'all', label: 'All Dates' },
  { value: 'this_weekend', label: 'This Weekend' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'next_7_days', label: 'Next 7 Days' },
  { value: 'next_30_days', label: 'Next 30 Days' },
  { value: 'next_60_days', label: 'Next 60 Days' },
];

export function normalizeExtremeMetalGenre(rawGenre?: string | null, fallbackText?: string | null): ExtremeMetalGenre {
  const combined = `${rawGenre || ''} ${fallbackText || ''}`.toLowerCase();
  if (/brutal\s*death|bdm/.test(combined)) return 'Brutal Death Metal';
  if (/slam/.test(combined)) return 'Slam';
  if (/tech(nical)?\s*death/.test(combined)) return 'Technical Death';
  if (/death\s*metal|deathcore|osdm/.test(combined)) return 'Death Metal';
  if (/black\s*metal|dsbm|war\s*metal|blackened/.test(combined)) return 'Black Metal';
  if (/grind(core)?|goregrind|mince|powerviolence/.test(combined)) return 'Grindcore';
  if (/doom|sludge|stoner|drone/.test(combined)) return 'Doom / Sludge';
  if (/thrash|speed\s*metal|crossover/.test(combined)) return 'Thrash';
  if (/hardcore|punk|crust|d-beat|beatdown/.test(combined)) return 'Hardcore / Punk';
  if (rawGenre && (EXTREME_METAL_GENRES as readonly string[]).includes(rawGenre)) {
    return rawGenre as ExtremeMetalGenre;
  }
  return 'Death Metal';
}

export function buildTourGroupSlug(headliner?: string | null, tourName?: string | null): string {
  const base = String(tourName || headliner || 'underground-show')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'underground-show';
}

export function matchesDiscoveryDateRange(
  rawDate: string | null | undefined,
  range: DiscoveryDateRange,
  now = new Date()
): boolean {
  if (range === 'all') return true;
  if (!rawDate) return false;
  const isoDay = String(rawDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return false;

  const todayIso = now.toISOString().slice(0, 10);
  const showMs = Date.parse(`${isoDay}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(showMs)) return false;

  const diffDays = (showMs - todayMs) / (24 * 60 * 60 * 1000);
  if (diffDays < 0) return false;

  switch (range) {
    case 'next_7_days':
    case 'this_week':
      return diffDays <= 7;
    case 'next_30_days':
      return diffDays <= 30;
    case 'next_60_days':
      return diffDays <= 60;
    case 'this_month': {
      const d = new Date(showMs);
      return d.getUTCMonth() === now.getUTCMonth() && d.getUTCFullYear() === now.getUTCFullYear();
    }
    case 'this_weekend': {
      const dow = new Date(showMs).getUTCDay();
      return diffDays <= 7 && (dow === 5 || dow === 6 || dow === 0);
    }
    default:
      return true;
  }
}

export interface DiscoveryAttractionGroup {
  tour_group_slug: string;
  headliner: string;
  tour_name: string | null;
  genre: ExtremeMetalGenre;
  nextStop: any;
  totalDates: number;
  moreDatesCount: number;
  dates: any[];
}

export function groupShowsByAttraction(shows: any[], now = new Date()): DiscoveryAttractionGroup[] {
  const map = new Map<string, any[]>();
  for (const show of shows) {
    const headliner = String(show.headliner || show.band_name || show.name || 'Underground Live').trim();
    const slug =
      String(show.tour_group_slug || '').trim() ||
      buildTourGroupSlug(headliner, show.tour_name || show.festival_name || headliner);
    const list = map.get(slug) || [];
    list.push({
      ...show,
      headliner,
      tour_group_slug: slug,
      genre: normalizeExtremeMetalGenre(show.genre, `${headliner} ${show.name || ''} ${show.festival_name || ''}`),
    });
    map.set(slug, list);
  }

  const todayIso = now.toISOString().slice(0, 10);
  const groups: DiscoveryAttractionGroup[] = Array.from(map.entries()).map(([slug, stops]) => {
    const sorted = [...stops].sort((a, b) =>
      String(a.rawDate || a.date || a.show_date || '9999-12-31').localeCompare(
        String(b.rawDate || b.date || b.show_date || '9999-12-31')
      )
    );
    const upcoming = sorted.filter((s) => String(s.rawDate || s.date || s.show_date || '') >= todayIso);
    const nextStop = upcoming[0] || sorted[0];
    return {
      tour_group_slug: slug,
      headliner: nextStop.headliner || nextStop.name || 'Underground Live',
      tour_name: nextStop.tour_name || nextStop.festival_name || null,
      genre: normalizeExtremeMetalGenre(nextStop.genre, `${nextStop.headliner || ''} ${nextStop.name || ''}`),
      nextStop,
      totalDates: sorted.length,
      moreDatesCount: Math.max(0, sorted.length - 1),
      dates: sorted,
    };
  });

  groups.sort((a, b) =>
    String(a.nextStop?.rawDate || a.nextStop?.date || a.nextStop?.show_date || '9999-12-31').localeCompare(
      String(b.nextStop?.rawDate || b.nextStop?.date || b.nextStop?.show_date || '9999-12-31')
    )
  );

  return groups;
}

export interface ClientResaleBreakdown {
  faceValueCents: number;
  resalePriceCents: number;
  markupCents: number;
  platformFeeCents: number;
  artistCutCents: number;
  promoterCutCents: number;
  sellerNetCents: number;
}

export function computeResaleBreakdownClient(
  faceValueCents: number,
  resalePriceDollars: number
): ClientResaleBreakdown {
  const safeFace = Math.max(0, Math.round(Number(faceValueCents) || 0));
  const safeResale = Math.max(0, Math.round((Number(resalePriceDollars) || 0) * 100));
  const platformFeeCents = Math.round(safeResale * 0.0777);
  const markupCents = Math.max(0, safeResale - safeFace);
  const artistCutCents = markupCents > 0 ? Math.round(markupCents * 0.03) : 0;
  const promoterCutCents = markupCents > 0 ? Math.round(markupCents * 0.02) : 0;
  const sellerNetCents = Math.max(0, safeResale - platformFeeCents - artistCutCents - promoterCutCents);
  return {
    faceValueCents: safeFace,
    resalePriceCents: safeResale,
    markupCents,
    platformFeeCents,
    artistCutCents,
    promoterCutCents,
    sellerNetCents,
  };
}

const AFFILIATE_REF_STORAGE_KEY = 'nexus_affiliate_ref_v1';

export interface StoredAffiliateRef {
  showId: string;
  refHandle: string;
  capturedAt: string;
}

export function saveAffiliateRef(showId: string, refHandle: string): void {
  const cleanHandle = String(refHandle || '').trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '');
  const cleanShowId = String(showId || '').trim();
  if (!cleanHandle || !cleanShowId) return;
  try {
    const payload: StoredAffiliateRef = {
      showId: cleanShowId,
      refHandle: cleanHandle,
      capturedAt: new Date().toISOString(),
    };
    sessionStorage.setItem(AFFILIATE_REF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
}

export function getActiveAffiliateRefForShow(showId?: string | null): string | null {
  try {
    const raw = sessionStorage.getItem(AFFILIATE_REF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAffiliateRef;
    if (!parsed?.refHandle) return null;
    if (showId && parsed.showId && parsed.showId !== showId) return null;
    return parsed.refHandle;
  } catch {
    return null;
  }
}

export function parseShareLinkFromLocation(pathname: string, search: string): { showId: string; refHandle: string | null } | null {
  const match = pathname.match(/^\/s\/([^/?#]+)/);
  if (!match) return null;
  const showId = decodeURIComponent(match[1]);
  const params = new URLSearchParams(search);
  const ref = params.get('ref');
  const cleanRef = ref ? ref.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '') : null;
  return { showId, refHandle: cleanRef || null };
}

export function parseDoorScanRouteFromLocation(pathname: string): { showId: string; token: string } | null {
  const match = pathname.match(/^\/door-scan\/([^/?#]+)\/([^/?#]+)/);
  if (!match) return null;
  return {
    showId: decodeURIComponent(match[1]),
    token: decodeURIComponent(match[2]),
  };
}
