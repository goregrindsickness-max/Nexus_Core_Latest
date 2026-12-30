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
  deduplicateCanonicalShows,
  isShowInCanonicalDeletedSet,
  mergeCanonicalShowRecords,
} from '../utils/canonicalTourStopUtils';

/**
 * Loads and merges all shows from Supabase, IndexedDB showsStore, localStorage extended cache,
 * and optional prop-passed shows, preserving multi-day end_date, tour_group_slug, tour_id,
 * and full support lineups while deduplicating canonically by (date | city | venue).
 */
export async function loadAllMergedShows(
  supabase?: any,
  passedShows?: any[]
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
      if (Array.isArray(rows)) remoteShows = rows;
    } catch (err) {
      if (isCircuitBreakerOrQuotaError(err) || isTransientUpstreamError(err)) {
        console.warn('[showEventsLoader] Remote shows sync paused/unavailable:', err);
      } else {
        console.error('[showEventsLoader] Failed to fetch remote shows:', err);
      }
      remoteShows = [];
    }
  }

  const localShows: any[] = [];
  try {
    const extRaw = localStorage.getItem('nexus_core_shows_extended');
    if (extRaw) {
      const extMap = JSON.parse(extRaw);
      if (extMap && typeof extMap === 'object') {
        Object.values(extMap).forEach((item) => {
          if (item && typeof item === 'object') localShows.push(item);
        });
      }
    }
  } catch {
    // ignore
  }

  try {
    await showsStore.iterate((val: any) => {
      if (val && typeof val === 'object') {
        localShows.push(val);
      }
    });
  } catch {
    // ignore
  }

  const activeTours = tourPackageManager.getAllTours();
  const combined = [
    ...(Array.isArray(passedShows) ? passedShows : []),
    ...remoteShows,
    ...localShows,
  ];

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

  const finalShows = deduplicateCanonicalShows(hydratedCandidates, {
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

