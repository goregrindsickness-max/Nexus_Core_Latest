import { fetchCachedShowsList, getLastShowsLoadError } from '../lib/supabaseQueryCache';
import {
  isCircuitBreakerOrQuotaError,
  isEgressCircuitBreakerActive,
} from '../lib/egressCircuitBreaker';
import { isTransientUpstreamError } from './offlineSyncService';
import { RETIRED_CLEANUP_SHOW_ID_SET } from './communityShowSyncService';
import { tourPackageManager } from '../lib/tourPackageManager';
import { showsStore } from '../utils/indexedDB';
import {
  getEffectiveShowEndDate,
  isShowEmbargoedOrDraft,
  parseShowExtraNotes,
} from '../utils/showDisplayUtils';
import {
  areSameCanonicalStop,
  isShowInCanonicalDeletedSet,
  mergeCanonicalShowRecords,
} from '../utils/canonicalTourStopUtils';
import {
  deduplicateCommunityShowsCanonical,
  enrichRemoteShowsWithLocalMetadata,
  getShowsCapWarning,
  isPendingLocalShow,
} from '../utils/communityShowSourceUtils';

export interface LoadAllMergedShowsOptions {
  /**
   * When true, includes un-synced device-local rows (`_pendingCloudSync: true` / stranded local entries)
   * alongside authoritative `public.shows`. Defaults to `false` so public Community Shows counts
   * match identically across Web and Android APK.
   */
  includePendingLocal?: boolean;
}

/**
 * Loads and merges shows from authoritative Supabase `public.shows` (plus optional `passedShows`),
 * enriching matching records with local metadata (flyer/end_date/tour_group_slug) from
 * `nexus_core_shows_extended` without inflating public counts with un-synced device-local drafts.
 * Deduplicates canonically by (date | city | venue | headliner).
 */
export async function loadAllMergedShows(
  supabase?: any,
  passedShows?: any[],
  options?: LoadAllMergedShowsOptions
): Promise<any[]> {
  const deletedIds = new Set<string>();
  try {
    const rawDel = localStorage.getItem('nexus_deleted_community_shows');
    if (rawDel) {
      const list = JSON.parse(rawDel);
      if (Array.isArray(list)) {
        list.forEach((d) => deletedIds.add(String(d).toLowerCase().trim()));
      }
    }
  } catch {
    // ignore storage errors
  }

  let remoteShows: any[] = [];
  if (supabase && !isEgressCircuitBreakerActive()) {
    try {
      const rows = await fetchCachedShowsList(supabase, { limit: 500, ascending: true });
      const loadErr = getLastShowsLoadError();
      if (loadErr) {
        if (isCircuitBreakerOrQuotaError(loadErr) || isTransientUpstreamError(loadErr)) {
          console.warn('[showEventsLoader] Remote shows sync paused/unavailable:', loadErr);
        } else {
          console.error('[showEventsLoader] Remote shows query returned error:', loadErr);
        }
      }
      if (Array.isArray(rows)) {
        remoteShows = rows;
        const capWarning = getShowsCapWarning(rows.length);
        if (capWarning) {
          console.warn('[showEventsLoader]', capWarning);
        }
      }
    } catch (err) {
      if (isCircuitBreakerOrQuotaError(err) || isTransientUpstreamError(err)) {
        console.warn('[showEventsLoader] Remote shows sync paused/unavailable:', err);
      } else {
        console.error('[showEventsLoader] Failed to fetch remote shows:', err);
      }
      remoteShows = [];
    }
  }

  let extendedMap: Record<string, any> = {};
  const localShows: any[] = [];
  try {
    const extRaw = localStorage.getItem('nexus_core_shows_extended');
    if (extRaw) {
      const parsed = JSON.parse(extRaw);
      if (parsed && typeof parsed === 'object') {
        extendedMap = parsed;
        Object.values(parsed).forEach((item) => {
          if (item && typeof item === 'object') localShows.push(item);
        });
      }
    }
  } catch {
    // ignore
  }

  if (options?.includePendingLocal || remoteShows.length === 0) {
    try {
      await showsStore.iterate((val: any) => {
        if (val && typeof val === 'object') {
          if (Array.isArray(val)) {
            if (options?.includePendingLocal) localShows.push(...val);
          } else {
            localShows.push(val);
          }
        }
      });
    } catch {
      // ignore
    }
  }

  const activeTours = tourPackageManager.getAllTours();

  // Enrich authoritative remote rows with local-only metadata (flyers, end_date, notes) for MATCHING stops only
  const enrichedRemoteShows = enrichRemoteShowsWithLocalMetadata(remoteShows, extendedMap);
  const safePassedShows = Array.isArray(passedShows)
    ? passedShows.filter((s) => options?.includePendingLocal || !isPendingLocalShow(s))
    : [];

  // Only append un-synced device-local rows when explicitly requested (or when offline fallback has zero remote rows)
  const shouldIncludeLocalFallback = Boolean(options?.includePendingLocal);
  const extraLocalRows = shouldIncludeLocalFallback
    ? localShows.filter(
        (loc) =>
          loc &&
          typeof loc === 'object' &&
          !enrichedRemoteShows.some((rem) =>
            areSameCanonicalStop(rem, loc, { allowVenueHeadlinerFallback: true })
          )
      )
    : [];

  const combined = [...safePassedShows, ...enrichedRemoteShows, ...extraLocalRows];

  const hydratedCandidates: any[] = [];
  const byId = new Map<string, number>();

  for (const rawItem of combined) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    if (isShowEmbargoedOrDraft(rawItem, activeTours)) continue;

    const sIdLower = String(rawItem.id || '').trim().toLowerCase();
    if (sIdLower && RETIRED_CLEANUP_SHOW_ID_SET.has(sIdLower)) continue;
    if (isShowInCanonicalDeletedSet(rawItem, deletedIds)) continue;

    const extra = parseShowExtraNotes(rawItem);
    const endDate = getEffectiveShowEndDate(rawItem);
    const hydrated = {
      ...rawItem,
      ...(endDate ? { end_date: endDate, endDate } : {}),
      ...(extra.flyer_url && !rawItem.flyer_url ? { flyer_url: extra.flyer_url } : {}),
      ...((extra.tour_name || extra.tour_title) && !rawItem.tour_name
        ? { tour_name: extra.tour_name || extra.tour_title }
        : {}),
      ...(extra.tour_group_slug && !rawItem.tour_group_slug
        ? { tour_group_slug: extra.tour_group_slug }
        : {}),
      ...(extra.tour_id && !rawItem.tour_id ? { tour_id: extra.tour_id } : {}),
    };

    if (sIdLower && byId.has(sIdLower)) {
      const idx = byId.get(sIdLower)!;
      hydratedCandidates[idx] = mergeCanonicalShowRecords(hydratedCandidates[idx], hydrated);
    } else {
      if (sIdLower) byId.set(sIdLower, hydratedCandidates.length);
      hydratedCandidates.push(hydrated);
    }
  }

  const finalShows = deduplicateCommunityShowsCanonical(hydratedCandidates, {
    allowVenueHeadlinerFallback: true,
  });

  // Propagate tour flyers across stops sharing the same tour_group_slug, tour_name, festival_name, or headliner
  const tourFlyerLookup = new Map<string, string>();
  for (const s of finalShows) {
    const f = s.flyer_url || s.flyerUrl || s.image_url || s.cover_url;
    if (!f) continue;
    const slugKey = String(s.tour_group_slug || '').toLowerCase().trim();
    const tKey = String(s.tour_name || s.festival_name || '').toLowerCase().trim();
    const hKey = String(s.headliner || s.band_name || '').toLowerCase().trim();
    if (slugKey && !tourFlyerLookup.has(`s:${slugKey}`)) tourFlyerLookup.set(`s:${slugKey}`, f);
    if (tKey && !tourFlyerLookup.has(`t:${tKey}`)) tourFlyerLookup.set(`t:${tKey}`, f);
    if (hKey && !tourFlyerLookup.has(`h:${hKey}`)) tourFlyerLookup.set(`h:${hKey}`, f);
  }

  for (const s of finalShows) {
    if (!(s.flyer_url || s.flyerUrl)) {
      const slugKey = String(s.tour_group_slug || '').toLowerCase().trim();
      const tKey = String(s.tour_name || s.festival_name || '').toLowerCase().trim();
      const hKey = String(s.headliner || s.band_name || s.name || s.show_name || '')
        .toLowerCase()
        .trim();
      const inherited =
        (slugKey && tourFlyerLookup.get(`s:${slugKey}`)) ||
        (tKey && tourFlyerLookup.get(`t:${tKey}`)) ||
        (hKey && tourFlyerLookup.get(`h:${hKey}`)) ||
        (hKey.includes('dying fetus') || tKey.includes('dying fetus')
          ? '/assets/aistudio/image_4f16032b.png'
          : undefined);
      if (inherited) {
        s.flyer_url = inherited;
        s.flyerUrl = inherited;
      }
    }
  }

  return finalShows;
}

