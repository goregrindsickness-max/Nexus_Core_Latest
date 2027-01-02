/**
 * Shared single-source-of-truth helpers for Community Shows across Web, Feed, and Directory.
 *
 * Ensures:
 * 1. Public Community Shows counts come strictly from Supabase `public.shows` (never inflated by
 *    un-synced device-local drafts or auth-only `public.nexus_events` rows).
 * 2. UniversalSocialFeed, EventsDirectoryModal, and showEventsLoader share identical canonical
 *    deduplication using `canonicalTourStopUtils.ts` (date + city + venue + headliner) rather than
 *    collapsing distinct multi-venue shows with `headliner__date`.
 * 3. Caller-side views surface a clear warning whenever protected `fetchCachedShowsList` hits its
 *    500-row cap (since `src/lib/supabaseQueryCache.ts` is read-only and has no `gte('date', today)`).
 */

import {
  areSameCanonicalStop,
  deduplicateCanonicalShows,
  mergeCanonicalShowRecords,
  normalizeCityName,
  normalizeIsoDate,
  normalizeVenueName,
} from './canonicalTourStopUtils';

export const SHOWS_QUERY_CAP = 500;

export function isPendingLocalShow(show: any): boolean {
  if (!show || typeof show !== 'object') return false;
  return Boolean(show._pendingCloudSync === true);
}

/**
 * Returns a caller-side warning message when `fetchCachedShowsList` hits the 500-row cap.
 * Because `src/lib/supabaseQueryCache.ts` is protected and orders ascending without a
 * `gte('date', today)` filter, hitting 500 rows means newer upcoming dates may be truncated.
 */
export function getShowsCapWarning(returnedRowCount: number): string | null {
  if (!Number.isFinite(returnedRowCount) || returnedRowCount < SHOWS_QUERY_CAP) {
    return null;
  }
  return `Loaded ${returnedRowCount} shows (hits the ${SHOWS_QUERY_CAP}-row query cap without a date lower bound). Some newer upcoming shows may be truncated until the server/cache query adds a date filter or pagination.`;
}

/**
 * Builds a deterministic canonical stop key preferring (date | city | venue | headliner)
 * for logging, diagnostics, and fast index lookups.
 */
export function buildCanonicalCommunityStopKey(show: Record<string, any> | null | undefined): string {
  if (!show || typeof show !== 'object') return '';
  const dateKey = normalizeIsoDate(show);
  const cityKey = normalizeCityName(show.city || show.state_province || '');
  const venueKey = normalizeVenueName(show.venue_name || show.venue || '', show.city);
  const headlinerKey = String(show.headliner || show.band_name || show.name || show.show_name || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!dateKey && !cityKey && !venueKey && !headlinerKey) return '';
  return `${dateKey}|${cityKey}|${venueKey}|${headlinerKey}`;
}

/**
 * Unified canonical deduplication shared by UniversalSocialFeed, EventsDirectoryModal, and loaders.
 * Uses `deduplicateCanonicalShows` so distinct multi-venue shows by the same headliner on the same
 * date are preserved, while true duplicates across sources merge rich metadata (flyer, address, etc.).
 */
export function deduplicateCommunityShowsCanonical<T extends Record<string, any>>(
  shows: T[],
  options?: { allowVenueHeadlinerFallback?: boolean }
): T[] {
  if (!Array.isArray(shows) || shows.length === 0) return [];
  return deduplicateCanonicalShows(shows, {
    allowVenueHeadlinerFallback: options?.allowVenueHeadlinerFallback ?? true,
  });
}

/**
 * Separates authoritative public shows from device-local un-synced drafts (`_pendingCloudSync: true`)
 * so un-synced records are surfaced in a pending badge/section rather than inflating public counts.
 */
export function partitionPublicAndPendingShows<T extends Record<string, any>>(
  shows: T[]
): { publicShows: T[]; pendingLocalShows: T[] } {
  const publicShows: T[] = [];
  const pendingLocalShows: T[] = [];
  for (const show of shows || []) {
    if (!show || typeof show !== 'object') continue;
    if (isPendingLocalShow(show)) {
      pendingLocalShows.push(show);
    } else {
      publicShows.push(show);
    }
  }
  return { publicShows, pendingLocalShows };
}

/**
 * Enriches authoritative remote `public.shows` rows with local-only metadata (e.g., locally attached
 * flyers, guest lists, or end dates) strictly for matching show IDs or canonical stops—never
 * appending un-synced local rows into the public list.
 */
export function enrichRemoteShowsWithLocalMetadata<T extends Record<string, any>>(
  remoteShows: T[],
  localMap: Record<string, any> | null | undefined
): T[] {
  if (!Array.isArray(remoteShows) || remoteShows.length === 0) return [];
  if (!localMap || typeof localMap !== 'object') return remoteShows;

  const localValues = Object.values(localMap).filter(
    (entry: any) => entry && typeof entry === 'object'
  );
  if (localValues.length === 0) return remoteShows;

  return remoteShows.map((remote) => {
    if (!remote || typeof remote !== 'object') return remote;
    const remoteId = String(remote.id || '').trim();
    const direct = remoteId ? localMap[remoteId] : undefined;
    const match =
      (direct && typeof direct === 'object' ? direct : undefined) ||
      localValues.find((loc: any) =>
        areSameCanonicalStop(remote, loc, { allowVenueHeadlinerFallback: true })
      );
    if (!match) return remote;
    // Strip local-only pending flags when enriching an authoritative remote row
    const { _pendingCloudSync, _lastSyncError, ...safeLocalMeta } = match;
    return mergeCanonicalShowRecords(
      { ...remote, _pendingCloudSync: false },
      safeLocalMeta
    ) as T;
  });
}

/**
 * Checks whether a local candidate already exists in the authoritative remote `public.shows` list
 * using either matching UUID/ID or canonical `(date, city, venue, headliner)` stop equality.
 */
export function isLocalShowAlreadyInRemote(
  candidate: Record<string, any>,
  remoteShows: Record<string, any>[]
): boolean {
  if (!candidate || !Array.isArray(remoteShows) || remoteShows.length === 0) return false;
  const candId = String(candidate.id || '').toLowerCase().trim();
  return remoteShows.some((remote) => {
    if (!remote || typeof remote !== 'object') return false;
    const remId = String(remote.id || '').toLowerCase().trim();
    if (candId && remId && candId === remId) return true;
    return areSameCanonicalStop(remote, candidate, { allowVenueHeadlinerFallback: true });
  });
}
