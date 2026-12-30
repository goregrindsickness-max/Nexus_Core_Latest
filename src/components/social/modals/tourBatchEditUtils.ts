import type { TicketTier } from '../../../types';
import { buildTourGroupSlug } from '../../../utils/eventDiscoveryUtils';
import {
  getCleanHeadlinerForShow,
  getEffectiveFestivalName,
} from '../../../utils/festivalDisplayHelpers';
import {
  getEffectiveShowEndDate,
  getEffectiveShowStartDate,
  isShowPastOrEnded,
  parseShowExtraNotes,
} from '../../../utils/showDisplayUtils';
import { getShowTicketTiers } from '../../../utils/socialFeedUtils';
import {
  areSameCanonicalStop,
  deduplicateCanonicalShows,
  extractCanonicalTourId,
  extractCanonicalTourSlug,
  hasOverlappingHeadlinerToken,
  isGenericTourLabel,
  normalizeTourNameForGrouping,
  resolveCanonicalTourGroupMeta,
  selectPrimaryTourHeadliner,
} from '../../../utils/canonicalTourStopUtils';

export type TourPosterApplyMode = 'overwrite-all' | 'fill-missing';

export interface HydratedTourStop {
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
}

export interface ExistingTourGroup {
  key: string;
  tourGroupSlug: string;
  headliner: string;
  tourName: string;
  flyerUrl: string;
  missingPosterCount: number;
  supportBands: string[];
  subgenres: string[];
  sourceUrl: string;
  notes: string;
  stops: HydratedTourStop[];
  dateRangeLabel: string;
  earliestDate: string;
  latestDate: string;
}

function normalizeKeyPart(val?: string | null): string {
  return String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function extractShowTourName(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = parseShowExtraNotes(show);
  const candidate =
    show.tour_name ||
    show.tourName ||
    extra.tour_name ||
    extra.tour_title ||
    getEffectiveFestivalName({ ...show, additional_notes: extra }) ||
    show.festival_name ||
    '';
  return String(candidate || '').trim();
}

export function extractShowHeadliner(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = parseShowExtraNotes(show);
  const tourName = extractShowTourName(show);
  const clean =
    getCleanHeadlinerForShow({
      ...show,
      festival_name: tourName || show.festival_name,
    }) ||
    show.headliner ||
    show.band_name ||
    show.artist_name ||
    extra.headliner ||
    show.name ||
    show.show_name ||
    show.title ||
    '';
  return String(clean || '').trim();
}

export function extractShowFlyerUrl(show: any): string {
  if (!show || typeof show !== 'object') return '';
  const extra = parseShowExtraNotes(show);
  const raw =
    show.flyer_url ||
    show.flyerUrl ||
    show.poster_url ||
    extra.flyer_url ||
    '';
  return typeof raw === 'string' ? raw.trim() : '';
}

export function extractShowSupportBands(show: any): string[] {
  if (!show || typeof show !== 'object') return [];
  const list: string[] = [];
  const seen = new Set<string>();
  const addBand = (raw?: string | null) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(clean);
    }
  };

  if (Array.isArray(show.support_lineup)) {
    for (const item of show.support_lineup) {
      addBand(typeof item === 'string' ? item : item?.band_name || item?.name || '');
    }
  }
  if (typeof show.support_bands === 'string') {
    show.support_bands
      .split(/[,;\n]+/)
      .map((b: string) => b.trim())
      .filter(Boolean)
      .forEach(addBand);
  }
  return list;
}

export function extractShowSubgenres(show: any): string[] {
  if (!show || typeof show !== 'object') return [];
  const extra = parseShowExtraNotes(show);
  const rawList: string[] = [];
  if (Array.isArray(extra.subgenres)) {
    extra.subgenres.forEach((g: any) => rawList.push(String(g || '')));
  } else if (Array.isArray(show.subgenres)) {
    show.subgenres.forEach((g: any) => rawList.push(String(g || '')));
  } else if (typeof show.genre === 'string') {
    show.genre.split(/[,;\n]+/).forEach((g: string) => rawList.push(g));
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const g of rawList) {
    const clean = g.trim();
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  }
  return out;
}

export function hydrateTourStopFromShow(show: any): HydratedTourStop {
  const extra = parseShowExtraNotes(show);
  const showId = String(show?.id || '').trim();
  const startDate =
    getEffectiveShowStartDate(show) ||
    String(show?.rawDate || show?.show_date || show?.date || '').split('T')[0];
  const endDate = getEffectiveShowEndDate(show) || '';
  const venueRaw = String(show?.venue_name || show?.venue || '').trim();
  const cityRaw = String(show?.city || '').trim();
  const stateRaw = String(show?.state_province || show?.state || '').trim();
  const countryRaw = String(show?.country || '').trim();
  const flyer = extractShowFlyerUrl(show);
  const support = extractShowSupportBands(show);
  const subgenres = extractShowSubgenres(show);
  const tiers = getShowTicketTiers(show);
  const capRaw = show?.venue_capacity || show?.capacity || '';

  return {
    id: showId ? `existing_${showId}` : `stop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    existingShowId: showId || undefined,
    title: extractShowHeadliner(show) || undefined,
    show_date: startDate,
    end_date: endDate && endDate > startDate ? endDate : undefined,
    city: cityRaw,
    state: stateRaw,
    country: countryRaw || undefined,
    venue_name: venueRaw || 'TBA / Local Venue',
    street_address: String(show?.venue_address || '').trim() || undefined,
    capacity: capRaw ? String(capRaw) : undefined,
    doors_time: String(show?.doors_time || '').trim() || undefined,
    set_time: String(show?.set_time || '').trim() || undefined,
    door_price: show?.day_of_show_price ? String(show.day_of_show_price) : undefined,
    presale_price: show?.presale_price ? String(show.presale_price) : undefined,
    age_policy: String(show?.age_restriction || show?.age || '').trim() || undefined,
    ticket_url: String(show?.external_ticket_url || show?.ticket_url || '').trim() || undefined,
    ticket_tiers: tiers.length > 0 ? tiers : undefined,
    flyer_url: flyer || undefined,
    source_url: String(extra.source_url || show?.source_url || '').trim() || undefined,
    notes: String(extra.notes || (typeof show?.notes === 'string' ? show.notes : '') || '').trim() || undefined,
    subgenres: subgenres.length > 0 ? subgenres : undefined,
    support_lineup: support.length > 0 ? support : undefined,
  };
}

function buildGroupKeyForShow(show: any): {
  key: string;
  tourGroupSlug: string;
  headliner: string;
  tourName: string;
  hasExplicitTour: boolean;
} | null {
  const eraBucket = isShowPastOrEnded(show) ? 'past' : 'upcoming';
  const meta = resolveCanonicalTourGroupMeta(show, { eraBucket });
  if (!meta) return null;

  const headliner = extractShowHeadliner(show) || meta.headliner;
  const tourName = extractShowTourName(show) || meta.tourName;
  const tourGroupSlug = meta.tourGroupSlug || buildTourGroupSlug(headliner, tourName);

  return {
    key: meta.key,
    tourGroupSlug,
    headliner,
    tourName,
    hasExplicitTour: meta.hasExplicitTour,
  };
}

function buildTourGroupFromBucket(
  key: string,
  tourGroupSlug: string,
  headliner: string,
  tourName: string,
  rawShows: any[]
): ExistingTourGroup {
  // Collapse duplicate stops canonically across distinct UUIDs (preserving richest fields)
  const canonicalShows = deduplicateCanonicalShows(rawShows, {
    allowVenueHeadlinerFallback: true,
  });

  const dedupedStops: HydratedTourStop[] = [];
  const seenIds = new Set<string>();

  for (const show of canonicalShows) {
    const hydrated = hydrateTourStopFromShow(show);
    const idKey = hydrated.existingShowId ? hydrated.existingShowId.toLowerCase() : '';
    if (idKey && seenIds.has(idKey)) continue;

    // Also guard against any hydrated stop colliding canonically regardless of UUID presence
    const hasCanonicalDuplicate = dedupedStops.some((existing) =>
      areSameCanonicalStop(existing, hydrated, { allowVenueHeadlinerFallback: true })
    );
    if (hasCanonicalDuplicate) continue;

    if (idKey) seenIds.add(idKey);
    dedupedStops.push(hydrated);
  }

  dedupedStops.sort((a, b) => {
    if (!a.show_date && !b.show_date) return 0;
    if (!a.show_date) return 1;
    if (!b.show_date) return -1;
    return a.show_date.localeCompare(b.show_date);
  });

  // Derive shared tour metadata across stops
  let flyerUrl = '';
  let missingPosterCount = 0;
  const supportSeen = new Set<string>();
  const supportBands: string[] = [];
  const subgenreSeen = new Set<string>();
  const subgenres: string[] = [];
  let sourceUrl = '';
  let notes = '';

  for (const stop of dedupedStops) {
    if (stop.flyer_url) {
      if (!flyerUrl) flyerUrl = stop.flyer_url;
    } else {
      missingPosterCount++;
    }
    if (Array.isArray(stop.support_lineup)) {
      for (const band of stop.support_lineup) {
        const k = band.toLowerCase();
        if (!supportSeen.has(k)) {
          supportSeen.add(k);
          supportBands.push(band);
        }
      }
    }
    if (Array.isArray(stop.subgenres)) {
      for (const g of stop.subgenres) {
        const k = g.toLowerCase();
        if (!subgenreSeen.has(k)) {
          subgenreSeen.add(k);
          subgenres.push(g);
        }
      }
    }
    if (!sourceUrl && stop.source_url) sourceUrl = stop.source_url;
    if (!notes && stop.notes) notes = stop.notes;
  }

  const datedStops = dedupedStops.filter((s) => Boolean(s.show_date));
  const earliestDate = datedStops[0]?.show_date || '';
  const latestDate = datedStops[datedStops.length - 1]?.show_date || earliestDate;
  const dateRangeLabel =
    earliestDate && latestDate && earliestDate !== latestDate
      ? `${earliestDate} → ${latestDate}`
      : earliestDate || 'Date TBA';

  return {
    key,
    tourGroupSlug,
    headliner,
    tourName,
    flyerUrl,
    missingPosterCount,
    supportBands,
    subgenres,
    sourceUrl,
    notes,
    stops: dedupedStops,
    dateRangeLabel,
    earliestDate,
    latestDate,
  };
}

/**
 * Groups existing community shows into editable tour packages.
 * Includes any multi-stop run (2+ stops) as well as single stops that have an explicit
 * tour name or tour_group_slug so partially-entered tours can be resumed and expanded.
 */
export function groupShowsIntoExistingTours(shows: any[]): ExistingTourGroup[] {
  if (!Array.isArray(shows) || shows.length === 0) return [];

  const buckets = new Map<
    string,
    {
      tourGroupSlug: string;
      headliner: string;
      tourName: string;
      hasExplicitTour: boolean;
      shows: any[];
    }
  >();
  const normTourEraToKey = new Map<string, string>();

  for (const show of shows) {
    if (!show || typeof show !== 'object') continue;
    const info = buildGroupKeyForShow(show);
    if (!info) continue;

    const eraBucket = isShowPastOrEnded(show) ? 'past' : 'upcoming';
    const normTour = !isGenericTourLabel(info.tourName)
      ? normalizeTourNameForGrouping(info.tourName)
      : '';
    const normTourEraKey = info.hasExplicitTour && normTour ? `${normTour}|${eraBucket}` : '';

    const resolvedKey =
      (buckets.has(info.key) ? info.key : '') ||
      (normTourEraKey ? normTourEraToKey.get(normTourEraKey) || '' : '') ||
      info.key;

    const existing = buckets.get(resolvedKey);
    if (existing) {
      existing.shows.push(show);
      if (info.hasExplicitTour) existing.hasExplicitTour = true;
      if (info.tourName && existing.tourName.endsWith(' Tour') && !info.tourName.endsWith(' Tour')) {
        existing.tourName = info.tourName;
      }
      if (normTourEraKey && !normTourEraToKey.has(normTourEraKey)) {
        normTourEraToKey.set(normTourEraKey, resolvedKey);
      }
    } else {
      buckets.set(resolvedKey, {
        tourGroupSlug: info.tourGroupSlug,
        headliner: info.headliner,
        tourName: info.tourName,
        hasExplicitTour: info.hasExplicitTour,
        shows: [show],
      });
      if (normTourEraKey) {
        normTourEraToKey.set(normTourEraKey, resolvedKey);
      }
    }
  }

  const groups: ExistingTourGroup[] = [];
  for (const [key, bucket] of buckets.entries()) {
    // Include if it has 2+ stops OR an explicit tour name/slug (even 1 stop entered so far)
    if (bucket.shows.length < 2 && !bucket.hasExplicitTour) continue;
    const primaryHeadliner = selectPrimaryTourHeadliner(bucket.shows, bucket.headliner);
    groups.push(
      buildTourGroupFromBucket(
        key,
        bucket.tourGroupSlug,
        primaryHeadliner,
        bucket.tourName,
        bucket.shows
      )
    );
  }

  // Sort: newest/upcoming runs first, with multi-stop tours favored on tie
  groups.sort((a, b) => {
    if (a.latestDate !== b.latestDate) {
      if (!a.latestDate) return 1;
      if (!b.latestDate) return -1;
      return b.latestDate.localeCompare(a.latestDate);
    }
    return b.stops.length - a.stops.length;
  });

  return groups;
}

/**
 * Finds all connected tour stops for a show being edited.
 * Always returns at least a 1-stop seed group for the target show so the user can
 * seamlessly add remaining tour dates to a single already-entered stop.
 */
export function findMatchingTourGroupForShow(
  targetShow: any,
  allShows: any[]
): ExistingTourGroup | null {
  if (!targetShow || typeof targetShow !== 'object') return null;

  const targetIsPast = isShowPastOrEnded(targetShow);
  const canonicalAll = Array.isArray(allShows)
    ? deduplicateCanonicalShows([targetShow, ...allShows], {
        allowVenueHeadlinerFallback: true,
      })
    : [targetShow];

  const resolvedTarget =
    canonicalAll.find(
      (s) =>
        (targetShow.id &&
          s.id &&
          String(s.id).trim().toLowerCase() === String(targetShow.id).trim().toLowerCase()) ||
        areSameCanonicalStop(s, targetShow, { allowVenueHeadlinerFallback: true })
    ) || targetShow;

  const targetInfo = buildGroupKeyForShow(resolvedTarget);
  if (!targetInfo) return null;

  const targetId = String(resolvedTarget.id || '').trim().toLowerCase();
  const targetSlug = extractCanonicalTourSlug(resolvedTarget);
  const targetTourId = extractCanonicalTourId(resolvedTarget);
  const targetHeadliner = extractShowHeadliner(resolvedTarget);
  const targetHeadlinerNorm = normalizeKeyPart(targetHeadliner);
  const targetTourNorm = normalizeKeyPart(extractShowTourName(resolvedTarget));

  const matchedShows: any[] = [resolvedTarget];
  const seenIds = new Set<string>(targetId ? [targetId] : []);

  for (const candidate of canonicalAll) {
    if (!candidate || typeof candidate !== 'object') continue;
    const candId = String(candidate.id || '').trim().toLowerCase();
    if (candId && seenIds.has(candId)) continue;

    const candIsPast = isShowPastOrEnded(candidate);
    const candSlug = extractCanonicalTourSlug(candidate);
    const candTourId = extractCanonicalTourId(candidate);
    const candHeadliner = extractShowHeadliner(candidate);
    const candHeadlinerNorm = normalizeKeyPart(candHeadliner);
    const candTourNorm = normalizeKeyPart(extractShowTourName(candidate));

    let isMatch = false;
    if (targetSlug && candSlug && targetSlug === candSlug) {
      isMatch = candIsPast === targetIsPast;
    } else if (targetTourId && candTourId && targetTourId === candTourId) {
      isMatch = candIsPast === targetIsPast;
    } else if (
      targetTourNorm &&
      candTourNorm &&
      targetTourNorm === candTourNorm &&
      candIsPast === targetIsPast &&
      !isGenericTourLabel(extractShowTourName(resolvedTarget))
    ) {
      isMatch = true;
    } else if (
      !targetTourNorm &&
      !candTourNorm &&
      candIsPast === targetIsPast &&
      targetHeadlinerNorm &&
      (candHeadlinerNorm === targetHeadlinerNorm ||
        hasOverlappingHeadlinerToken(targetHeadliner, candHeadliner))
    ) {
      // Group same-headliner untitled stops within 120 days of each other as one tour run
      const tDate = getEffectiveShowStartDate(resolvedTarget);
      const cDate = getEffectiveShowStartDate(candidate);
      if (tDate && cDate) {
        const diffDays = Math.abs(
          (new Date(`${cDate}T12:00:00Z`).getTime() - new Date(`${tDate}T12:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24)
        );
        if (Number.isFinite(diffDays) && diffDays <= 120) {
          isMatch = true;
        }
      }
    }

    if (isMatch) {
      if (candId) seenIds.add(candId);
      matchedShows.push(candidate);
    }
  }

  return buildTourGroupFromBucket(
    targetInfo.key,
    targetInfo.tourGroupSlug,
    selectPrimaryTourHeadliner(matchedShows, targetInfo.headliner),
    targetInfo.tourName,
    matchedShows
  );
}

/**
 * Resolves the effective flyer URL for a tour stop during batch creation/update.
 * - 'overwrite-all': applies sharedTourFlyer across every connected stop when set.
 * - 'fill-missing': preserves any existing/per-stop flyer and fills sharedTourFlyer only on stops missing one.
 */
export function resolveBatchStopFlyer(params: {
  stopFlyer?: string;
  sharedTourFlyer?: string;
  existingShowFlyer?: string;
  posterApplyMode: TourPosterApplyMode;
}): string | undefined {
  const stopFlyer = typeof params.stopFlyer === 'string' ? params.stopFlyer.trim() : '';
  const shared = typeof params.sharedTourFlyer === 'string' ? params.sharedTourFlyer.trim() : '';
  const existing =
    typeof params.existingShowFlyer === 'string' ? params.existingShowFlyer.trim() : '';

  if (params.posterApplyMode === 'overwrite-all') {
    if (shared) return shared;
    return stopFlyer || existing || undefined;
  }

  // 'fill-missing': prefer existing/stop-specific poster, fall back to shared tour poster
  return stopFlyer || existing || shared || undefined;
}
