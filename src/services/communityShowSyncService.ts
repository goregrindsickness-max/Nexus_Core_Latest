import { getSupabase, ensureValidSupabaseAuthSession } from './clientService';
import {
  sanitizeShowForDb,
  executeWithSchemaResilience,
  generateUUID,
  ensureUUID,
} from './schemaResilienceService';
import { enqueueOfflineAction } from './offlineSyncService';
import { uploadShowFlyerToStorage } from './storageService';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import { useShowsStore } from '../store/useShowsStore';
import { showsStore } from '../utils/indexedDB';
import { isShowEmbargoedOrDraft } from '../utils/showDisplayUtils';
import {
  areSameCanonicalStop,
  isShowInCanonicalDeletedSet,
} from '../utils/canonicalTourStopUtils';
import { upsertVenueStubFromShow, upsertVenueStubsFromTourStops } from './venueStubService';

const EXTENDED_SHOWS_KEY = 'nexus_core_shows_extended';
const CREATED_SHOW_IDS_KEY = 'nexus_created_show_ids';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER_CREATOR_IDS = new Set([
  '00000000-0000-4000-a000-000000000000',
  '00000000-0000-4000-a000-000000000001',
  '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
  ensureUUID('community_curator'),
]);

function safeReadExtendedMap(): Record<string, any> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(EXTENDED_SHOWS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function safeWriteExtendedMap(map: Record<string, any>) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(EXTENDED_SHOWS_KEY, JSON.stringify(map));
  } catch (e) {
    console.warn('[CommunityShowSync] Failed writing nexus_core_shows_extended:', e);
  }
}

function safeReadCreatedIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CREATED_SHOW_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function applyExtendedSyncStateToMap(
  map: Record<string, any>,
  showId: string,
  showPayload: any,
  pending: boolean,
  errorMsg?: string
) {
  const existing = map[showId] || {};
  const merged = {
    ...existing,
    ...showPayload,
    id: showId,
    _pendingCloudSync: pending,
  };
  if (pending) {
    merged._lastSyncError = errorMsg || 'Pending cloud sync';
  } else {
    delete merged._lastSyncError;
    merged._syncedToCloudAt = new Date().toISOString();
  }
  map[showId] = merged;
}

function markExtendedSyncState(showId: string, showPayload: any, pending: boolean, errorMsg?: string) {
  const map = safeReadExtendedMap();
  applyExtendedSyncStateToMap(map, showId, showPayload, pending, errorMsg);
  safeWriteExtendedMap(map);
}

/**
 * PostgREST requires every object in a multi-row upsert array to share identical keys (PGRST102).
 * Normalizes a chunk so every row contains the union of keys present in that chunk.
 */
function normalizeBatchChunkKeys(rows: Record<string, any>[]): Record<string, any>[] {
  if (rows.length <= 1) return rows;
  const allKeys = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      allKeys.add(k);
    }
  }
  const keyList = Array.from(allKeys);
  return rows.map((row) => {
    const normalized: Record<string, any> = {};
    for (const k of keyList) {
      normalized[k] = row[k] !== undefined ? row[k] : null;
    }
    return normalized;
  });
}

async function resolveAuthenticatedCreatorId(
  sb: any,
  preferredCreatorId?: string
): Promise<{ authUserId: string | null; hasActiveSession: boolean }> {
  try {
    const session = await ensureValidSupabaseAuthSession(sb);
    const sessionUid = session?.user?.id || null;
    if (sessionUid && UUID_REGEX.test(sessionUid)) {
      return { authUserId: sessionUid, hasActiveSession: true };
    }
  } catch (_) {}

  try {
    const { data } = await sb.auth.getUser();
    const uid = data?.user?.id || null;
    if (uid && UUID_REGEX.test(uid)) {
      return { authUserId: uid, hasActiveSession: true };
    }
  } catch (_) {}

  if (preferredCreatorId && UUID_REGEX.test(preferredCreatorId) && !PLACEHOLDER_CREATOR_IDS.has(preferredCreatorId.toLowerCase())) {
    return { authUserId: preferredCreatorId, hasActiveSession: false };
  }

  return { authUserId: null, hasActiveSession: false };
}

export interface SyncCommunityShowResult {
  synced: boolean;
  error: any | null;
  showId: string;
  queuedOffline: boolean;
}

export interface SyncCommunityShowsBatchResult {
  total: number;
  syncedCount: number;
  queuedOfflineCount: number;
  results: SyncCommunityShowResult[];
}

/**
 * Authoritatively syncs a community-submitted show to Supabase `shows` with:
 * 1. Pre-flight session refresh (critical on Capacitor Android APK after resume)
 * 2. Real `auth.uid()` creator_id stamping so Harden RLS checks pass
 * 3. Flyer base64 upload fallback to allowed `feed_media` bucket
 * 4. `executeWithSchemaResilience` to tolerate schema drift
 * 5. Automatic offline queue & `_pendingCloudSync` flagging on any failure
 */
export async function syncCommunityShowToCloud(
  rawShow: any,
  options?: {
    userProfileId?: string;
    skipOfflineQueue?: boolean;
    deferInvalidation?: boolean;
    skipVenueStub?: boolean;
  }
): Promise<SyncCommunityShowResult> {
  const showId = ensureUUID(rawShow?.id || generateUUID());
  const sb = getSupabase();

  if (!sb) {
    markExtendedSyncState(showId, rawShow, true, 'Supabase client not configured');
    if (!options?.skipOfflineQueue) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'shows',
        action: 'upsert',
        payload: sanitizeShowForDb({ ...rawShow, id: showId }),
        eqFilters: [],
        timestamp: new Date().toISOString(),
      });
    }
    return {
      synced: false,
      error: { message: 'Supabase client unavailable' },
      showId,
      queuedOffline: !options?.skipOfflineQueue,
    };
  }

  const { authUserId, hasActiveSession } = await resolveAuthenticatedCreatorId(
    sb,
    rawShow?.creator_id || options?.userProfileId
  );

  // Use the authenticated user's UID whenever available so RLS creator_id = auth.uid() passes.
  const resolvedCreatorId = authUserId
    ? ensureUUID(authUserId)
    : ensureUUID(rawShow?.creator_id || options?.userProfileId || '00000000-0000-4000-a000-000000000000');

  let resolvedFlyerUrl: string | undefined =
    typeof rawShow?.flyer_url === 'string' && rawShow.flyer_url.trim()
      ? rawShow.flyer_url.trim()
      : undefined;
  if (resolvedFlyerUrl && resolvedFlyerUrl.startsWith('data:')) {
    try {
      const uploaded = await uploadShowFlyerToStorage(
        resolvedFlyerUrl,
        resolvedCreatorId,
        String(rawShow?.name || rawShow?.headliner || 'show_flyer')
      );
      resolvedFlyerUrl = uploaded && !uploaded.startsWith('data:') ? uploaded : undefined;
    } catch {
      resolvedFlyerUrl = undefined;
    }
  }

  const enrichedShow = {
    ...rawShow,
    id: showId,
    creator_id: resolvedCreatorId,
    flyer_url: resolvedFlyerUrl,
    status: rawShow?.status || 'Active',
    visibility: rawShow?.visibility || 'announced',
    is_published: rawShow?.is_published ?? true,
    publication_status: rawShow?.publication_status || 'public_announced',
    is_community_submitted: rawShow?.is_community_submitted ?? true,
  };

  const pruned = sanitizeShowForDb(enrichedShow);
  // Ensure creator_id matches the active authenticated UID rather than sanitizeShowForDb's hardcoded admin fallback
  if (authUserId) {
    pruned.creator_id = ensureUUID(authUserId);
  }

  if (!hasActiveSession) {
    markExtendedSyncState(showId, enrichedShow, true, 'Waiting for active Supabase auth session');
    if (!options?.skipOfflineQueue) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'shows',
        action: 'upsert',
        payload: pruned,
        eqFilters: [],
        timestamp: new Date().toISOString(),
      });
    }
    return {
      synced: false,
      error: { code: 'AUTH_REQUIRED', message: 'Active Supabase session required to publish globally' },
      showId,
      queuedOffline: !options?.skipOfflineQueue,
    };
  }

  try {
    const { error } = await executeWithSchemaResilience(
      async (payload) => await sb.from('shows').upsert([payload]),
      pruned
    );

    if (error) {
      markExtendedSyncState(showId, enrichedShow, true, error.message || 'Supabase upsert failed');
      if (!options?.skipOfflineQueue) {
        enqueueOfflineAction({
          id: generateUUID(),
          table: 'shows',
          action: 'upsert',
          payload: pruned,
          eqFilters: [],
          timestamp: new Date().toISOString(),
        });
      }
      return {
        synced: false,
        error,
        showId,
        queuedOffline: !options?.skipOfflineQueue,
      };
    }

    if (!options?.deferInvalidation && !isEgressCircuitBreakerActive()) {
      invalidateSupabaseQueryCache('shows:');
    }

    markExtendedSyncState(showId, enrichedShow, false);
    if (!options?.deferInvalidation) {
      useShowsStore.getState().invalidateShows('community');
    }
    if (!options?.skipVenueStub) {
      void upsertVenueStubFromShow(enrichedShow, {
        userId: resolvedCreatorId,
        source: 'community_show_seed',
      }).catch((stubErr) => {
        console.warn('[CommunityShowSync] Non-blocking Black Book venue stub warning:', stubErr);
      });
    }
    return {
      synced: true,
      error: null,
      showId,
      queuedOffline: false,
    };
  } catch (err: any) {
    markExtendedSyncState(showId, enrichedShow, true, err?.message || 'Supabase exception');
    if (!options?.skipOfflineQueue) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'shows',
        action: 'upsert',
        payload: pruned,
        eqFilters: [],
        timestamp: new Date().toISOString(),
      });
    }
    return {
      synced: false,
      error: err,
      showId,
      queuedOffline: !options?.skipOfflineQueue,
    };
  }
}

/**
 * Syncs a batch of community-submitted shows (e.g. a multi-stop tour) using chunked multi-row
 * Supabase upserts so a 35+ stop tour consumes 1–2 REST calls and triggers a single cache/store
 * invalidation instead of hammering `/rest/v1/shows` and tripping the Egress Circuit Breaker.
 */
export async function syncCommunityShowsBatchToCloud(
  rawShows: any[],
  options?: {
    userProfileId?: string;
    skipOfflineQueue?: boolean;
    chunkSize?: number;
    deferInvalidation?: boolean;
    skipVenueStub?: boolean;
  }
): Promise<SyncCommunityShowsBatchResult> {
  const validShows = Array.isArray(rawShows) ? rawShows.filter((s) => s && typeof s === 'object') : [];
  if (validShows.length === 0) {
    return { total: 0, syncedCount: 0, queuedOfflineCount: 0, results: [] };
  }

  if (validShows.length === 1) {
    const single = await syncCommunityShowToCloud(validShows[0], {
      userProfileId: options?.userProfileId,
      skipOfflineQueue: options?.skipOfflineQueue,
      deferInvalidation: options?.deferInvalidation,
      skipVenueStub: options?.skipVenueStub,
    });
    return {
      total: 1,
      syncedCount: single.synced ? 1 : 0,
      queuedOfflineCount: single.queuedOffline ? 1 : 0,
      results: [single],
    };
  }

  const sb = getSupabase();
  const chunkSize = Math.max(1, Math.min(50, options?.chunkSize ?? 25));
  const results: SyncCommunityShowResult[] = [];
  const extendedMap = safeReadExtendedMap();

  if (!sb) {
    for (const rawShow of validShows) {
      const showId = ensureUUID(rawShow?.id || generateUUID());
      applyExtendedSyncStateToMap(extendedMap, showId, rawShow, true, 'Supabase client not configured');
      if (!options?.skipOfflineQueue) {
        enqueueOfflineAction({
          id: generateUUID(),
          table: 'shows',
          action: 'upsert',
          payload: sanitizeShowForDb({ ...rawShow, id: showId }),
          eqFilters: [],
          timestamp: new Date().toISOString(),
        });
      }
      results.push({
        synced: false,
        error: { message: 'Supabase client unavailable' },
        showId,
        queuedOffline: !options?.skipOfflineQueue,
      });
    }
    safeWriteExtendedMap(extendedMap);
    return {
      total: validShows.length,
      syncedCount: 0,
      queuedOfflineCount: options?.skipOfflineQueue ? 0 : validShows.length,
      results,
    };
  }

  const { authUserId, hasActiveSession } = await resolveAuthenticatedCreatorId(
    sb,
    validShows[0]?.creator_id || options?.userProfileId
  );

  const uploadedFlyerCache = new Map<string, string | undefined>();
  const prepared: Array<{ showId: string; enrichedShow: any; pruned: Record<string, any> }> = [];

  for (const rawShow of validShows) {
    const showId = ensureUUID(rawShow?.id || generateUUID());
    const resolvedCreatorId = authUserId
      ? ensureUUID(authUserId)
      : ensureUUID(rawShow?.creator_id || options?.userProfileId || '00000000-0000-4000-a000-000000000000');

    let resolvedFlyerUrl: string | undefined =
      typeof rawShow?.flyer_url === 'string' && rawShow.flyer_url.trim()
        ? rawShow.flyer_url.trim()
        : undefined;
    if (resolvedFlyerUrl && resolvedFlyerUrl.startsWith('data:')) {
      if (uploadedFlyerCache.has(resolvedFlyerUrl)) {
        resolvedFlyerUrl = uploadedFlyerCache.get(resolvedFlyerUrl);
      } else {
        const rawDataUri = resolvedFlyerUrl;
        try {
          const uploaded = await uploadShowFlyerToStorage(
            rawDataUri,
            resolvedCreatorId,
            String(rawShow?.name || rawShow?.headliner || 'show_flyer')
          );
          resolvedFlyerUrl = uploaded && !uploaded.startsWith('data:') ? uploaded : undefined;
        } catch {
          resolvedFlyerUrl = undefined;
        }
        uploadedFlyerCache.set(rawDataUri, resolvedFlyerUrl);
      }
    }

    const enrichedShow = {
      ...rawShow,
      id: showId,
      creator_id: resolvedCreatorId,
      flyer_url: resolvedFlyerUrl,
      status: rawShow?.status || 'Active',
      visibility: rawShow?.visibility || 'announced',
      is_published: rawShow?.is_published ?? true,
      publication_status: rawShow?.publication_status || 'public_announced',
      is_community_submitted: rawShow?.is_community_submitted ?? true,
    };

    const pruned = sanitizeShowForDb(enrichedShow);
    if (authUserId) {
      pruned.creator_id = ensureUUID(authUserId);
    }

    prepared.push({ showId, enrichedShow, pruned });
  }

  if (!hasActiveSession) {
    for (const item of prepared) {
      applyExtendedSyncStateToMap(
        extendedMap,
        item.showId,
        item.enrichedShow,
        true,
        'Waiting for active Supabase auth session'
      );
      if (!options?.skipOfflineQueue) {
        enqueueOfflineAction({
          id: generateUUID(),
          table: 'shows',
          action: 'upsert',
          payload: item.pruned,
          eqFilters: [],
          timestamp: new Date().toISOString(),
        });
      }
      results.push({
        synced: false,
        error: { code: 'AUTH_REQUIRED', message: 'Active Supabase session required to publish globally' },
        showId: item.showId,
        queuedOffline: !options?.skipOfflineQueue,
      });
    }
    safeWriteExtendedMap(extendedMap);
    return {
      total: prepared.length,
      syncedCount: 0,
      queuedOfflineCount: options?.skipOfflineQueue ? 0 : prepared.length,
      results,
    };
  }

  let syncedCount = 0;
  let queuedOfflineCount = 0;

  for (let start = 0; start < prepared.length; start += chunkSize) {
    const chunk = prepared.slice(start, start + chunkSize);
    const chunkRows = normalizeBatchChunkKeys(chunk.map((item) => item.pruned));

    let chunkErr: any = null;
    try {
      const { error } = await executeWithSchemaResilience(
        async (rows) => await sb.from('shows').upsert(rows),
        chunkRows
      );
      chunkErr = error || null;
    } catch (err: any) {
      chunkErr = err;
    }

    if (!chunkErr) {
      for (const item of chunk) {
        applyExtendedSyncStateToMap(extendedMap, item.showId, item.enrichedShow, false);
        syncedCount++;
        results.push({
          synced: true,
          error: null,
          showId: item.showId,
          queuedOffline: false,
        });
      }
      continue;
    }

    // Fallback: isolate any single failing row (e.g. RLS on one pre-existing row) without failing the whole tour.
    for (const item of chunk) {
      let rowErr: any = null;
      if (!isEgressCircuitBreakerActive()) {
        try {
          const { error } = await executeWithSchemaResilience(
            async (payload) => await sb.from('shows').upsert([payload]),
            item.pruned
          );
          rowErr = error || null;
        } catch (err: any) {
          rowErr = err;
        }
      } else {
        rowErr = chunkErr;
      }

      if (!rowErr) {
        applyExtendedSyncStateToMap(extendedMap, item.showId, item.enrichedShow, false);
        syncedCount++;
        results.push({
          synced: true,
          error: null,
          showId: item.showId,
          queuedOffline: false,
        });
      } else {
        applyExtendedSyncStateToMap(
          extendedMap,
          item.showId,
          item.enrichedShow,
          true,
          rowErr?.message || 'Supabase upsert failed'
        );
        if (!options?.skipOfflineQueue) {
          enqueueOfflineAction({
            id: generateUUID(),
            table: 'shows',
            action: 'upsert',
            payload: item.pruned,
            eqFilters: [],
            timestamp: new Date().toISOString(),
          });
          queuedOfflineCount++;
        }
        results.push({
          synced: false,
          error: rowErr,
          showId: item.showId,
          queuedOffline: !options?.skipOfflineQueue,
        });
      }
    }
  }

  safeWriteExtendedMap(extendedMap);

  if (syncedCount > 0 && !options?.deferInvalidation) {
    if (!isEgressCircuitBreakerActive()) {
      invalidateSupabaseQueryCache('shows:');
    }
    useShowsStore.getState().invalidateShows('community');
  }

  if (!options?.skipVenueStub && prepared.length > 0) {
    void upsertVenueStubsFromTourStops(
      prepared.map((item) => item.enrichedShow),
      {
        userId: authUserId || options?.userProfileId,
        source: 'community_show_seed',
        preferLocalCache: true,
      }
    ).catch((stubErr) => {
      console.warn('[CommunityShowSync] Non-blocking batch Black Book venue stub warning:', stubErr);
    });
  }

  return {
    total: prepared.length,
    syncedCount,
    queuedOfflineCount,
    results,
  };
}

const RETIRED_CLEANUP_FLAG_KEY = 'nexus_retired_shows_cleanup_v1';
const RETIRED_CLEANUP_OWNER_UID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';

/**
 * Exact IDs of canceled Molested Divinity shows (9), retired Virulent Excision seed test (1),
 * and stale duplicate embargoed festival tour-package shells (2, while preserving the live public
 * Northwest Terror Fest 2027 and Deathfeast Open Air community records).
 */
export const RETIRED_CLEANUP_SHOW_IDS: readonly string[] = [
  // Canceled Molested Divinity dates (Primordial Hatred Tour 2026)
  '17902344-3943-4000-a000-000000000000',
  '17902345-0611-4000-a000-000000000000',
  '17902348-4134-4000-a000-000000000000',
  '17902348-7015-4000-a000-000000000000',
  '17902349-2012-4000-a000-000000000000',
  '17902349-6014-4000-a000-000000000000',
  '17902349-8882-4000-a000-000000000000',
  '17902350-7944-4000-a000-000000000000',
  '17902351-3724-4000-a000-000000000000',
  // Retired Virulent Excision demo/test seed (European Festival & Club Siege 2026)
  'e1000000-0000-4000-a000-000000000000',
  // Stale bare embargoed duplicate shells for festivals that already have full public community entries
  '70ad26f5-03aa-4c2a-a3ab-2137b19b78c3',
  '6c9699c7-78e2-4b7b-aa6f-acd0e5d25076',
];

export const RETIRED_CLEANUP_SHOW_ID_SET = new Set(
  RETIRED_CLEANUP_SHOW_IDS.map((id) => id.toLowerCase())
);

let retiredCleanupInFlight = false;

/**
 * Permanently deletes the retired/canceled show rows from Supabase `shows` and local caches
 * once the owner's authenticated Supabase session is active. Idempotent and guarded by a
 * versioned localStorage flag so it fires at most once per completed cleanup.
 */
export async function cleanupRetiredShowsFromCloudOnce(
  supabaseOverride?: any
): Promise<{
  ran: boolean;
  deletedCount: number;
}> {
  if (retiredCleanupInFlight) return { ran: false, deletedCount: 0 };
  if (typeof localStorage !== 'undefined') {
    try {
      if (localStorage.getItem(RETIRED_CLEANUP_FLAG_KEY) === 'done') {
        return { ran: false, deletedCount: 0 };
      }
    } catch {
      // ignore storage read errors
    }
  }

  const sb = supabaseOverride || getSupabase();
  if (!sb || isEgressCircuitBreakerActive()) {
    return { ran: false, deletedCount: 0 };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ran: false, deletedCount: 0 };
  }

  retiredCleanupInFlight = true;
  try {
    const { authUserId, hasActiveSession } = await resolveAuthenticatedCreatorId(sb);
    if (!hasActiveSession || !authUserId) {
      return { ran: false, deletedCount: 0 };
    }
    if (authUserId.toLowerCase() !== RETIRED_CLEANUP_OWNER_UID) {
      return { ran: false, deletedCount: 0 };
    }

    const { data, error } = await sb
      .from('shows')
      .delete()
      .in('id', [...RETIRED_CLEANUP_SHOW_IDS])
      .select('id');

    if (error) {
      console.warn('[CommunityShowSync] Retired shows cleanup deferred:', error);
      return { ran: false, deletedCount: 0 };
    }

    // Scrub local caches so deleted rows cannot re-appear offline
    try {
      const extMap = safeReadExtendedMap();
      let extMutated = false;
      for (const k of Object.keys(extMap)) {
        const entry = extMap[k];
        const entryId = String(entry?.id || k || '').toLowerCase().trim();
        if (RETIRED_CLEANUP_SHOW_ID_SET.has(entryId)) {
          delete extMap[k];
          extMutated = true;
        }
      }
      if (extMutated) {
        safeWriteExtendedMap(extMap);
      }
    } catch {
      // ignore
    }

    try {
      for (const id of RETIRED_CLEANUP_SHOW_IDS) {
        await showsStore.removeItem(id);
      }
    } catch {
      // ignore
    }

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RETIRED_CLEANUP_FLAG_KEY, 'done');
      }
    } catch {
      // ignore
    }

    const deletedCount = Array.isArray(data) ? data.length : 0;
    if (deletedCount > 0) {
      if (!isEgressCircuitBreakerActive()) {
        invalidateSupabaseQueryCache('shows:');
      }
      useShowsStore.getState().invalidateShows('community');
    }

    return { ran: true, deletedCount };
  } catch (err) {
    console.warn('[CommunityShowSync] Retired shows cleanup error:', err);
    return { ran: false, deletedCount: 0 };
  } finally {
    retiredCleanupInFlight = false;
  }
}

/**
 * Reconciles stranded local community shows in `nexus_core_shows_extended` and IndexedDB `showsStore`
 * that were saved locally (e.g. on APK while offline or with an expired JWT) and are missing from
 * Supabase `showsData`. Automatically pushes them once a valid authenticated session is present.
 */
export async function reconcilePendingCommunityShows(
  remoteShows: any[],
  deletedShowIds: Set<string> = new Set()
): Promise<{ attempted: number; syncedCount: number; syncedShows: any[] }> {
  const sb = getSupabase();
  if (!sb || isEgressCircuitBreakerActive()) return { attempted: 0, syncedCount: 0, syncedShows: [] };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { attempted: 0, syncedCount: 0, syncedShows: [] };
  }

  // Trigger one-time owner-authenticated cleanup for canceled/retired shows if pending
  void cleanupRetiredShowsFromCloudOnce();

  const remoteIds = new Set<string>();
  const validRemoteShows: any[] = [];
  for (const s of remoteShows || []) {
    if (!s || typeof s !== 'object') continue;
    if (s.id) remoteIds.add(String(s.id).toLowerCase().trim());
    validRemoteShows.push(s);
  }

  const extendedMap = safeReadExtendedMap();
  const createdIds = new Set(safeReadCreatedIds().map((id) => String(id).toLowerCase().trim()));
  const candidatesById = new Map<string, any>();

  for (const [key, item] of Object.entries(extendedMap)) {
    if (!item || typeof item !== 'object') continue;
    if (key === 'sh_batch_completed' || (item as any)._isBatch) continue;
    const rawId = String((item as any).id || key || '').trim();
    const normId = rawId.toLowerCase();
    if (RETIRED_CLEANUP_SHOW_ID_SET.has(normId)) continue;
    const isLocallyAuthoredCommunity = Boolean(
      (item as any)._pendingCloudSync ||
      ((item as any).is_community_submitted && (createdIds.has(normId) || createdIds.has(ensureUUID(rawId))))
    );
    if (!isLocallyAuthoredCommunity) continue;
    candidatesById.set(ensureUUID(rawId), { ...item, id: ensureUUID(rawId) });
  }

  // Also scan IndexedDB `showsStore` for batch-created community shows that never reached Supabase
  try {
    await showsStore.iterate((val: any) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return;
      if ((val as any)._isBatch || val.id === 'sh_batch_completed') return;
      if (val.is_community_submitted === true && val.id) {
        const uid = ensureUUID(String(val.id));
        if (RETIRED_CLEANUP_SHOW_ID_SET.has(uid.toLowerCase())) return;
        if (!candidatesById.has(uid)) {
          candidatesById.set(uid, { ...val, id: uid });
        }
      }
    });
  } catch (_) {}

  const toSync: any[] = [];
  for (const [uid, candidate] of candidatesById.entries()) {
    if (
      RETIRED_CLEANUP_SHOW_ID_SET.has(uid.toLowerCase()) ||
      isShowInCanonicalDeletedSet({ ...candidate, id: uid }, deletedShowIds)
    ) {
      continue;
    }
    const alreadyExistsRemotely =
      remoteIds.has(uid.toLowerCase()) ||
      validRemoteShows.some((remote) =>
        areSameCanonicalStop(remote, candidate, { allowVenueHeadlinerFallback: true })
      );
    if (alreadyExistsRemotely) {
      // Already confirmed in Supabase — clear stale pending flag if present
      if (candidate._pendingCloudSync) {
        markExtendedSyncState(uid, candidate, false);
      }
      continue;
    }
    if (isShowEmbargoedOrDraft(candidate)) {
      continue;
    }
    toSync.push(candidate);
  }

  if (toSync.length === 0) {
    return { attempted: 0, syncedCount: 0, syncedShows: [] };
  }

  const { hasActiveSession } = await resolveAuthenticatedCreatorId(sb);
  if (!hasActiveSession) {
    return { attempted: toSync.length, syncedCount: 0, syncedShows: [] };
  }

  const batchRes = await syncCommunityShowsBatchToCloud(toSync, { skipOfflineQueue: true });
  const syncedIds = new Set(batchRes.results.filter((r) => r.synced).map((r) => r.showId));
  const syncedShows = toSync.filter((item) => syncedIds.has(ensureUUID(item.id)));

  return { attempted: toSync.length, syncedCount: batchRes.syncedCount, syncedShows };
}
