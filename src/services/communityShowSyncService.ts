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
import {
  getShowsCapWarning,
  isLocalShowAlreadyInRemote,
  isPendingLocalShow,
} from '../utils/communityShowSourceUtils';
import { fetchCachedShowsList } from '../lib/supabaseQueryCache';
import { upsertVenueStubFromShow, upsertVenueStubsFromTourStops } from './venueStubService';

const EXTENDED_SHOWS_KEY = 'nexus_core_shows_extended';
const CREATED_SHOW_IDS_KEY = 'nexus_created_show_ids';
export const COMMUNITY_SHOWS_SYNC_STATUS_EVENT = 'COMMUNITY_SHOWS_SYNC_STATUS_CHANGED';

export interface SyncBatchProgress {
  done: number;
  total: number;
  synced: number;
  failed: number;
  phase: 'preparing' | 'uploading' | 'syncing' | 'cleaning' | 'done';
  message?: string;
}

function emitSyncStatusChanged(detail?: { pendingCount?: number; syncedCount?: number }) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(COMMUNITY_SHOWS_SYNC_STATUS_EVENT, { detail }));
  } catch {
    // ignore in non-DOM test envs
  }
}

/**
 * Classifies errors that affect the entire request/session/backend rather than a single row.
 * When a chunk fails with one of these, falling back to serial 1-by-1 row upserts only
 * amplifies traffic, triggers the egress circuit breaker, and stalls the UI for minutes.
 */
export function isNonRowBatchError(err: any): boolean {
  if (!err) return false;
  const code = String(err?.code || err?.status || err?.statusCode || '').toUpperCase().trim();
  const msg = String(err?.message || err?.details || err?.error_description || err || '').toLowerCase();

  if (
    code === 'AUTH_REQUIRED' ||
    code === '401' ||
    code === '403' ||
    code === '429' ||
    code === '500' ||
    code === '502' ||
    code === '503' ||
    code === '504' ||
    code === 'PGRST301' ||
    code === 'PGRST302'
  ) {
    return true;
  }

  return (
    msg.includes('circuit breaker') ||
    msg.includes('egress') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('jwt') ||
    msg.includes('unauthorized') ||
    msg.includes('session required') ||
    msg.includes('not authenticated') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('aborted') ||
    msg.includes('econnreset') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('bad gateway') ||
    msg.includes('service unavailable') ||
    msg.includes('gateway timeout')
  );
}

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
  emitSyncStatusChanged({ pendingCount: countPendingExtendedShows() });
}

/**
 * Fast synchronous count of records currently flagged `_pendingCloudSync: true` in localStorage.
 * Used for instant Obsidian 2.0 badge rendering before async IndexedDB scanning finishes.
 */
export function countPendingExtendedShows(): number {
  const map = safeReadExtendedMap();
  let count = 0;
  for (const [key, item] of Object.entries(map)) {
    if (!item || typeof item !== 'object') continue;
    if (key === 'sh_batch_completed' || (item as any)._isBatch) continue;
    if (RETIRED_CLEANUP_SHOW_ID_SET.has(String((item as any).id || key).toLowerCase().trim())) continue;
    if (isPendingLocalShow(item)) count++;
  }
  return count;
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
    onProgress?: (info: SyncBatchProgress) => void;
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

  // Bail out before uploading base64 flyers when there is no active auth session.
  if (!hasActiveSession) {
    for (const rawShow of validShows) {
      const showId = ensureUUID(rawShow?.id || generateUUID());
      const resolvedCreatorId = ensureUUID(
        rawShow?.creator_id || options?.userProfileId || '00000000-0000-4000-a000-000000000000'
      );
      const enrichedShow = {
        ...rawShow,
        id: showId,
        creator_id: resolvedCreatorId,
        status: rawShow?.status || 'Active',
        visibility: rawShow?.visibility || 'announced',
        is_published: rawShow?.is_published ?? true,
        publication_status: rawShow?.publication_status || 'public_announced',
        is_community_submitted: rawShow?.is_community_submitted ?? true,
      };
      const pruned = sanitizeShowForDb(enrichedShow);
      applyExtendedSyncStateToMap(
        extendedMap,
        showId,
        enrichedShow,
        true,
        'Waiting for active Supabase auth session'
      );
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
      results.push({
        synced: false,
        error: { code: 'AUTH_REQUIRED', message: 'Active Supabase session required to publish globally' },
        showId,
        queuedOffline: !options?.skipOfflineQueue,
      });
    }
    safeWriteExtendedMap(extendedMap);
    emitSyncStatusChanged({ pendingCount: countPendingExtendedShows(), syncedCount: 0 });
    return {
      total: validShows.length,
      syncedCount: 0,
      queuedOfflineCount: options?.skipOfflineQueue ? 0 : validShows.length,
      results,
    };
  }

  options?.onProgress?.({
    done: 0,
    total: validShows.length,
    synced: 0,
    failed: 0,
    phase: 'preparing',
    message: `Preparing ${validShows.length} show${validShows.length === 1 ? '' : 's'}…`,
  });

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

  let syncedCount = 0;
  let failedCount = 0;
  let queuedOfflineCount = 0;
  let abortedError: any = null;

  for (let start = 0; start < prepared.length; start += chunkSize) {
    const chunk = prepared.slice(start, start + chunkSize);

    // If a previous chunk hit a global error (auth/quota/network/circuit breaker),
    // stop sending HTTP requests immediately and record the remaining rows cleanly.
    if (abortedError || isEgressCircuitBreakerActive()) {
      const reason = abortedError || { message: 'Background sync paused by circuit breaker.' };
      for (const item of chunk) {
        applyExtendedSyncStateToMap(
          extendedMap,
          item.showId,
          item.enrichedShow,
          true,
          reason?.message || 'Supabase upsert paused'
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
        failedCount++;
        results.push({
          synced: false,
          error: reason,
          showId: item.showId,
          queuedOffline: !options?.skipOfflineQueue,
        });
      }
      continue;
    }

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
      options?.onProgress?.({
        done: results.length,
        total: prepared.length,
        synced: syncedCount,
        failed: failedCount,
        phase: 'syncing',
        message: `Synced ${syncedCount}/${prepared.length}…`,
      });
      continue;
    }

    console.warn(
      `[CommunityShowSync] Batch chunk upsert (${start + 1}-${start + chunk.length}/${prepared.length}) failed:`,
      chunkErr
    );

    // Do NOT fan out into serial 1-by-1 HTTP requests on quota/auth/network/circuit-breaker errors.
    if (isEgressCircuitBreakerActive() || isNonRowBatchError(chunkErr)) {
      abortedError = chunkErr;
      for (const item of chunk) {
        applyExtendedSyncStateToMap(
          extendedMap,
          item.showId,
          item.enrichedShow,
          true,
          chunkErr?.message || 'Supabase batch upsert failed'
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
        failedCount++;
        results.push({
          synced: false,
          error: chunkErr,
          showId: item.showId,
          queuedOffline: !options?.skipOfflineQueue,
        });
      }
      options?.onProgress?.({
        done: results.length,
        total: prepared.length,
        synced: syncedCount,
        failed: failedCount,
        phase: 'syncing',
        message: `Paused after ${syncedCount}/${prepared.length} (${chunkErr?.message || 'network/auth error'})`,
      });
      continue;
    }

    // Fallback: isolate a genuine single-row error (e.g. RLS/constraint on one pre-existing row).
    // Cap consecutive failures so a systematic error never hammers 300+ serial requests.
    let consecutiveFailures = 0;
    const MAX_CONSECUTIVE_ROW_FAILURES = 3;

    for (const item of chunk) {
      let rowErr: any = null;
      if (!abortedError && !isEgressCircuitBreakerActive() && consecutiveFailures < MAX_CONSECUTIVE_ROW_FAILURES) {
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
        rowErr = abortedError || chunkErr;
      }

      if (!rowErr) {
        consecutiveFailures = 0;
        applyExtendedSyncStateToMap(extendedMap, item.showId, item.enrichedShow, false);
        syncedCount++;
        results.push({
          synced: true,
          error: null,
          showId: item.showId,
          queuedOffline: false,
        });
      } else {
        consecutiveFailures++;
        if (isNonRowBatchError(rowErr) || isEgressCircuitBreakerActive()) {
          abortedError = rowErr;
        } else if (consecutiveFailures >= MAX_CONSECUTIVE_ROW_FAILURES) {
          abortedError = rowErr;
        }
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
        failedCount++;
        results.push({
          synced: false,
          error: rowErr,
          showId: item.showId,
          queuedOffline: !options?.skipOfflineQueue,
        });
      }
    }

    options?.onProgress?.({
      done: results.length,
      total: prepared.length,
      synced: syncedCount,
      failed: failedCount,
      phase: 'syncing',
      message: `Synced ${syncedCount}/${prepared.length} (${failedCount} failed)…`,
    });
  }

  safeWriteExtendedMap(extendedMap);
  emitSyncStatusChanged({ pendingCount: countPendingExtendedShows(), syncedCount });

  if (syncedCount > 0 && !options?.deferInvalidation) {
    if (!isEgressCircuitBreakerActive()) {
      invalidateSupabaseQueryCache('shows:');
    }
    useShowsStore.getState().invalidateShows('community');
  }

  if (!options?.skipVenueStub && syncedCount > 0) {
    const syncedEnriched = prepared
      .filter((_, idx) => results[idx]?.synced)
      .map((item) => item.enrichedShow);
    if (syncedEnriched.length > 0) {
      void upsertVenueStubsFromTourStops(syncedEnriched, {
        userId: authUserId || options?.userProfileId,
        source: 'community_show_seed',
        preferLocalCache: true,
      }).catch((stubErr) => {
        console.warn('[CommunityShowSync] Non-blocking batch Black Book venue stub warning:', stubErr);
      });
    }
  }

  options?.onProgress?.({
    done: prepared.length,
    total: prepared.length,
    synced: syncedCount,
    failed: failedCount,
    phase: 'done',
  });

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

export interface FlushLocalShowsResult {
  attempted: number;
  syncedCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  remainingPendingCount: number;
  capWarning: string | null;
  error: string | null;
  syncedShows: any[];
}

function readCanonicalDeletedIds(extraDeleted?: Set<string>): Set<string> {
  const merged = new Set<string>();
  if (extraDeleted) {
    extraDeleted.forEach((id) => merged.add(String(id).toLowerCase().trim()));
  }
  if (typeof localStorage !== 'undefined') {
    for (const key of ['nexus_deleted_community_shows', 'nexus_promoter_deleted_shows']) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach((id) => merged.add(String(id).toLowerCase().trim()));
          }
        }
      } catch {
        // ignore storage errors
      }
    }
  }
  return merged;
}

/**
 * Scans `nexus_core_shows_extended` and IndexedDB `showsStore` for stranded local shows
 * missing from authoritative `public.shows`, deduplicating canonically by
 * `(date, city, venue, headliner)` and ID.
 */
export async function listPendingLocalShows(
  remoteShows: any[] = [],
  deletedShowIds?: Set<string>
): Promise<{ pendingToSync: any[]; alreadyInRemote: any[] }> {
  const deletedSet = readCanonicalDeletedIds(deletedShowIds);
  const extendedMap = safeReadExtendedMap();
  const createdIds = new Set(safeReadCreatedIds().map((id) => String(id).toLowerCase().trim()));
  const candidatesById = new Map<string, any>();

  for (const [key, item] of Object.entries(extendedMap)) {
    if (!item || typeof item !== 'object') continue;
    if (key === 'sh_batch_completed' || (item as any)._isBatch) continue;
    const rawId = String((item as any).id || key || '').trim();
    if (!rawId) continue;
    const normId = rawId.toLowerCase();
    if (RETIRED_CLEANUP_SHOW_ID_SET.has(normId)) continue;
    const uid = ensureUUID(rawId);
    const isStrandedCandidate = Boolean(
      (item as any)._pendingCloudSync === true ||
        ((item as any).is_community_submitted &&
          (createdIds.has(normId) || createdIds.has(uid.toLowerCase()))) ||
        ((item as any).is_community_submitted === true &&
          (item as any)._syncedToCloudAt === undefined &&
          Boolean((item as any).date || (item as any).show_date))
    );
    if (!isStrandedCandidate) continue;
    candidatesById.set(uid, { ...item, id: uid });
  }

  // Scan IndexedDB `showsStore` for stranded community/pending show records (skip mirror arrays)
  try {
    await showsStore.iterate((val: any) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return;
      if ((val as any)._isBatch || val.id === 'sh_batch_completed') return;
      const shouldInspect = Boolean(
        val._pendingCloudSync === true || val.is_community_submitted === true
      );
      if (!shouldInspect || !val.id) return;
      const uid = ensureUUID(String(val.id));
      if (RETIRED_CLEANUP_SHOW_ID_SET.has(uid.toLowerCase())) return;
      if (!candidatesById.has(uid)) {
        candidatesById.set(uid, { ...val, id: uid });
      }
    });
  } catch {
    // ignore IndexedDB errors
  }

  const pendingToSync: any[] = [];
  const alreadyInRemote: any[] = [];

  for (const [uid, candidate] of candidatesById.entries()) {
    if (
      RETIRED_CLEANUP_SHOW_ID_SET.has(uid.toLowerCase()) ||
      isShowInCanonicalDeletedSet({ ...candidate, id: uid }, deletedSet)
    ) {
      continue;
    }
    if (isShowEmbargoedOrDraft(candidate)) {
      continue;
    }
    if (isLocalShowAlreadyInRemote({ ...candidate, id: uid }, remoteShows)) {
      alreadyInRemote.push({ ...candidate, id: uid });
      continue;
    }
    pendingToSync.push(candidate);
  }

  return { pendingToSync, alreadyInRemote };
}

async function clearPendingFlagsInIndexedDb(idsToClear: Set<string>): Promise<void> {
  if (!idsToClear || idsToClear.size === 0) return;
  try {
    const updates: Array<{ key: string; val: any }> = [];
    await showsStore.iterate((val: any, key: string) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return;
      const rawId = String(val.id || key || '').trim();
      if (!rawId) return;
      const uid = ensureUUID(rawId).toLowerCase();
      if (idsToClear.has(rawId.toLowerCase()) || idsToClear.has(uid)) {
        if (val._pendingCloudSync || val._lastSyncError) {
          const next = { ...val, _pendingCloudSync: false, _syncedToCloudAt: new Date().toISOString() };
          delete next._lastSyncError;
          updates.push({ key: String(key), val: next });
        }
      }
    });
    for (const u of updates) {
      await showsStore.setItem(u.key, u.val);
    }
  } catch {
    // ignore IndexedDB errors
  }
}

/**
 * Local-only cleanup (zero network requests): clears stale `_pendingCloudSync: true` flags in
 * `nexus_core_shows_extended` and IndexedDB `showsStore` for shows confirmed in `public.shows`
 * (by UUID or canonical stop match) or in the deleted/retired sets.
 */
export async function pruneSyncedLocalShowFlags(
  remoteShows: any[] = [],
  deletedShowIds?: Set<string>
): Promise<{ clearedCount: number; remainingPendingCount: number; pendingShows: any[] }> {
  const deletedSet = readCanonicalDeletedIds(deletedShowIds);
  const extMap = safeReadExtendedMap();
  const idsToClearInIdb = new Set<string>();
  let clearedCount = 0;
  let extMutated = false;

  for (const [key, item] of Object.entries(extMap)) {
    if (!item || typeof item !== 'object') continue;
    if (key === 'sh_batch_completed' || (item as any)._isBatch) continue;
    const rawId = String((item as any).id || key || '').trim();
    if (!rawId) continue;
    const uid = ensureUUID(rawId);
    const normUid = uid.toLowerCase();

    const isRetiredOrDeleted =
      RETIRED_CLEANUP_SHOW_ID_SET.has(rawId.toLowerCase()) ||
      RETIRED_CLEANUP_SHOW_ID_SET.has(normUid) ||
      isShowInCanonicalDeletedSet({ ...(item as any), id: uid }, deletedSet);

    const matchedRemote =
      remoteShows.length > 0 && isLocalShowAlreadyInRemote({ ...(item as any), id: uid }, remoteShows);

    if ((item as any)._pendingCloudSync && (matchedRemote || isRetiredOrDeleted)) {
      if (isRetiredOrDeleted) {
        delete extMap[key];
      } else {
        applyExtendedSyncStateToMap(extMap, key, item, false);
      }
      idsToClearInIdb.add(rawId.toLowerCase());
      idsToClearInIdb.add(normUid);
      clearedCount++;
      extMutated = true;
    } else if (isRetiredOrDeleted && extMap[key]) {
      delete extMap[key];
      idsToClearInIdb.add(rawId.toLowerCase());
      idsToClearInIdb.add(normUid);
      extMutated = true;
    }
  }

  if (extMutated) {
    safeWriteExtendedMap(extMap);
  }

  if (idsToClearInIdb.size > 0) {
    await clearPendingFlagsInIndexedDb(idsToClearInIdb);
  }

  const { pendingToSync } = await listPendingLocalShows(remoteShows, deletedShowIds);
  const remainingPendingCount = pendingToSync.length;
  if (clearedCount > 0) {
    emitSyncStatusChanged({ pendingCount: remainingPendingCount, syncedCount: 0 });
  }
  return { clearedCount, remainingPendingCount, pendingShows: pendingToSync };
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

/**
 * Checks whether a show record's `date` / `show_date` field is malformed (not starting with YYYY-MM-DD),
 * which causes PostgreSQL `invalid input syntax for type date` errors during sync.
 */
export function getInvalidShowDateInfo(show: any): { invalid: boolean; rawValue: string } {
  const raw = String(show?.date || show?.show_date || '').trim();
  if (!raw) return { invalid: false, rawValue: '' };
  if (ISO_DATE_PREFIX_RE.test(raw)) return { invalid: false, rawValue: raw };
  return { invalid: true, rawValue: raw };
}

/**
 * Removes a single local-only pending show draft from `nexus_core_shows_extended`,
 * `nexus_created_show_ids`, and IndexedDB `showsStore` (zero network writes).
 */
export async function discardPendingLocalShow(showId: string): Promise<{ removed: boolean }> {
  const rawTarget = String(showId || '').trim();
  if (!rawTarget) return { removed: false };
  const targetLower = rawTarget.toLowerCase();
  const targetUid = ensureUUID(rawTarget).toLowerCase();
  let removed = false;

  const extMap = safeReadExtendedMap();
  for (const [k, entry] of Object.entries(extMap)) {
    const entryId = String((entry as any)?.id || k || '').trim();
    if (!entryId) continue;
    if (
      k.toLowerCase() === targetLower ||
      entryId.toLowerCase() === targetLower ||
      ensureUUID(entryId).toLowerCase() === targetUid
    ) {
      delete extMap[k];
      removed = true;
    }
  }
  if (removed) {
    safeWriteExtendedMap(extMap);
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const created = safeReadCreatedIds();
      const filtered = created.filter(
        (id) =>
          String(id).toLowerCase().trim() !== targetLower &&
          ensureUUID(String(id)).toLowerCase() !== targetUid
      );
      if (filtered.length !== created.length) {
        localStorage.setItem(CREATED_SHOW_IDS_KEY, JSON.stringify(filtered));
      }
    } catch {
      // ignore storage errors
    }
  }

  try {
    const keysToRemove: string[] = [];
    await showsStore.iterate((val: any, key: string) => {
      if (!val || typeof val !== 'object' || Array.isArray(val)) return;
      const recId = String(val.id || key || '').trim();
      if (!recId) return;
      if (
        String(key).toLowerCase() === targetLower ||
        recId.toLowerCase() === targetLower ||
        ensureUUID(recId).toLowerCase() === targetUid
      ) {
        keysToRemove.push(String(key));
      }
    });
    for (const key of keysToRemove) {
      await showsStore.removeItem(key);
      removed = true;
    }
  } catch {
    // ignore IndexedDB errors
  }

  return { removed };
}

let activeFlushPromise: Promise<FlushLocalShowsResult> | null = null;
let lastAutoReconcileSignature: string | null = null;
let lastAutoReconcileAt = 0;
const AUTO_RECONCILE_COOLDOWN_MS = 60_000;

export function resetAutoReconcileGuard() {
  lastAutoReconcileSignature = null;
  lastAutoReconcileAt = 0;
  activeFlushPromise = null;
}

/**
 * Safe one-time/manual "Sync Local Shows to Cloud" flush helper.
 * Deduplicates local candidates against `public.shows` by ID and canonical
 * `(date, city, venue, headliner)` before uploading so duplicates are never created.
 * Uses an in-flight promise lock so concurrent calls never send duplicate batch writes.
 */
export async function flushLocalShowsToCloud(options?: {
  remoteShows?: any[];
  deletedShowIds?: Set<string>;
  force?: boolean;
  deferInvalidation?: boolean;
  onProgress?: (info: SyncBatchProgress) => void;
}): Promise<FlushLocalShowsResult> {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }

  const run = async (): Promise<FlushLocalShowsResult> => {
    const sb = getSupabase();
    if (!sb) {
      return {
        attempted: 0,
        syncedCount: 0,
        skippedDuplicateCount: 0,
        failedCount: 0,
        remainingPendingCount: countPendingExtendedShows(),
        capWarning: null,
        error: 'Supabase client unavailable.',
        syncedShows: [],
      };
    }

    if (isEgressCircuitBreakerActive() && !options?.force) {
      return {
        attempted: 0,
        syncedCount: 0,
        skippedDuplicateCount: 0,
        failedCount: 0,
        remainingPendingCount: countPendingExtendedShows(),
        capWarning: null,
        error: 'Background sync paused by circuit breaker.',
        syncedShows: [],
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        attempted: 0,
        syncedCount: 0,
        skippedDuplicateCount: 0,
        failedCount: 0,
        remainingPendingCount: countPendingExtendedShows(),
        capWarning: null,
        error: 'Device is offline. Local drafts remain safely queued.',
        syncedShows: [],
      };
    }

    options?.onProgress?.({
      done: 0,
      total: 0,
      synced: 0,
      failed: 0,
      phase: 'preparing',
      message: 'Checking cloud shows…',
    });

    let remoteShows = Array.isArray(options?.remoteShows) ? options!.remoteShows : [];
    if (!options?.remoteShows) {
      try {
        const fetched = await fetchCachedShowsList(sb, { limit: 500, ascending: true });
        if (Array.isArray(fetched)) remoteShows = fetched;
      } catch {
        remoteShows = [];
      }
    }

    const capWarning = getShowsCapWarning(remoteShows.length);
    if (capWarning) {
      console.warn('[CommunityShowSync]', capWarning);
    }

    const { pendingToSync, alreadyInRemote } = await listPendingLocalShows(
      remoteShows,
      options?.deletedShowIds
    );

    // Clear stale `_pendingCloudSync` flags for records confirmed in Supabase (by ID OR canonical match)
    let skippedDuplicateCount = 0;
    const idsToClearInIdb = new Set<string>();
    const extMap = safeReadExtendedMap();
    let changed = false;

    for (const dup of alreadyInRemote) {
      const uid = ensureUUID(String(dup.id));
      idsToClearInIdb.add(String(dup.id).toLowerCase());
      idsToClearInIdb.add(uid.toLowerCase());
      const existing = extMap[uid] || extMap[String(dup.id)];
      if (existing && (existing._pendingCloudSync || dup._pendingCloudSync)) {
        applyExtendedSyncStateToMap(extMap, uid, existing, false);
        changed = true;
      }
      skippedDuplicateCount++;
    }

    // Also sweep any non-UUID / legacy key in extMap that canonically matches a remote row
    if (remoteShows.length > 0) {
      for (const [k, entry] of Object.entries(extMap)) {
        if (!entry || typeof entry !== 'object') continue;
        if (k === 'sh_batch_completed' || (entry as any)._isBatch) continue;
        if (!(entry as any)._pendingCloudSync) continue;
        if (isLocalShowAlreadyInRemote({ ...(entry as any), id: (entry as any).id || k }, remoteShows)) {
          applyExtendedSyncStateToMap(extMap, k, entry, false);
          idsToClearInIdb.add(k.toLowerCase());
          if ((entry as any).id) idsToClearInIdb.add(ensureUUID(String((entry as any).id)).toLowerCase());
          changed = true;
        }
      }
    }

    if (changed) safeWriteExtendedMap(extMap);
    if (idsToClearInIdb.size > 0) await clearPendingFlagsInIndexedDb(idsToClearInIdb);

    if (pendingToSync.length === 0) {
      emitSyncStatusChanged({ pendingCount: 0, syncedCount: 0 });
      return {
        attempted: 0,
        syncedCount: 0,
        skippedDuplicateCount,
        failedCount: 0,
        remainingPendingCount: 0,
        capWarning,
        error: null,
        syncedShows: [],
      };
    }

    const { hasActiveSession } = await resolveAuthenticatedCreatorId(sb);
    if (!hasActiveSession) {
      const remainingPendingCount = pendingToSync.length;
      emitSyncStatusChanged({ pendingCount: remainingPendingCount, syncedCount: 0 });
      return {
        attempted: pendingToSync.length,
        syncedCount: 0,
        skippedDuplicateCount,
        failedCount: pendingToSync.length,
        remainingPendingCount,
        capWarning,
        error: 'Sign in required to sync local shows to cloud.',
        syncedShows: [],
      };
    }

    const batchRes = await syncCommunityShowsBatchToCloud(pendingToSync, {
      skipOfflineQueue: true,
      skipVenueStub: false,
      deferInvalidation: options?.deferInvalidation,
      onProgress: options?.onProgress,
    });
    const syncedIds = new Set(batchRes.results.filter((r) => r.synced).map((r) => r.showId));
    if (syncedIds.size > 0) {
      await clearPendingFlagsInIndexedDb(new Set(Array.from(syncedIds).map((id) => id.toLowerCase())));
    }
    const syncedShows = pendingToSync.filter((item) => syncedIds.has(ensureUUID(item.id)));
    const failedCount = Math.max(0, pendingToSync.length - syncedShows.length);
    const firstError = batchRes.results.find((r) => !r.synced && r.error)?.error;
    const remainingPendingCount = failedCount;

    emitSyncStatusChanged({
      pendingCount: remainingPendingCount,
      syncedCount: batchRes.syncedCount,
    });

    return {
      attempted: pendingToSync.length,
      syncedCount: batchRes.syncedCount,
      skippedDuplicateCount,
      failedCount,
      remainingPendingCount,
      capWarning,
      error: failedCount > 0 ? firstError?.message || 'Some local shows failed to sync.' : null,
      syncedShows,
    };
  };

  activeFlushPromise = run().finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}

/**
 * Reconciles stranded local community shows in `nexus_core_shows_extended` and IndexedDB `showsStore`
 * that were saved locally (e.g. on APK while offline or with an expired JWT) and are missing from
 * Supabase `showsData`. Runs safely in the background with loop-proof cooldown guards and
 * `deferInvalidation: true` so it can never re-trigger endless fetch loops or block UI rendering.
 */
export async function reconcilePendingCommunityShows(
  remoteShows: any[],
  deletedShowIds: Set<string> = new Set()
): Promise<{ attempted: number; syncedCount: number; syncedShows: any[]; remainingPendingCount?: number }> {
  const sb = getSupabase();
  if (!sb || isEgressCircuitBreakerActive()) return { attempted: 0, syncedCount: 0, syncedShows: [] };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { attempted: 0, syncedCount: 0, syncedShows: [] };
  }

  // Trigger one-time owner-authenticated cleanup for canceled/retired shows if pending
  void cleanupRetiredShowsFromCloudOnce();

  // Check candidate signature to prevent repeated background retries on the exact same failing set
  const { pendingToSync } = await listPendingLocalShows(remoteShows, deletedShowIds);
  if (pendingToSync.length === 0) {
    // Still prune stale `_pendingCloudSync` flags silently without network writes
    const pruned = await pruneSyncedLocalShowFlags(remoteShows, deletedShowIds);
    return {
      attempted: 0,
      syncedCount: 0,
      syncedShows: [],
      remainingPendingCount: pruned.remainingPendingCount,
    };
  }

  const signature = pendingToSync
    .map((s) => ensureUUID(String(s.id || '')))
    .sort()
    .join(',');
  const now = Date.now();
  if (
    lastAutoReconcileSignature === signature &&
    now - lastAutoReconcileAt < AUTO_RECONCILE_COOLDOWN_MS
  ) {
    return {
      attempted: 0,
      syncedCount: 0,
      syncedShows: [],
      remainingPendingCount: pendingToSync.length,
    };
  }

  lastAutoReconcileSignature = signature;
  lastAutoReconcileAt = now;

  const res = await flushLocalShowsToCloud({
    remoteShows,
    deletedShowIds,
    deferInvalidation: true,
  });

  if (res.syncedCount > 0 && res.failedCount === 0) {
    lastAutoReconcileSignature = null;
  }

  return {
    attempted: res.attempted,
    syncedCount: res.syncedCount,
    syncedShows: res.syncedShows,
    remainingPendingCount: res.remainingPendingCount,
  };
}
