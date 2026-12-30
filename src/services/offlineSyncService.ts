import localforage from 'localforage';
import { getRawSupabase, setQueryBuilderWrapper, ensureValidSupabaseAuthSession } from './clientService';
import { generateUUID, ensureUUID, sanitizeShowForDb, sanitizeInventoryItemForDb } from './schemaResilienceService';
import { sanitizeBandPayload } from './bandService';
import { sanitizeReleaseForDb } from './releasesService';
import { sanitizeBandExpenseForDb } from './financeService';
import {
  isCircuitBreakerOrQuotaError,
  isEgressCircuitBreakerActive,
} from '../lib/egressCircuitBreaker';

export interface OfflineAction {
  id: string;
  table: string;
  action: 'insert' | 'update' | 'upsert' | 'delete';
  payload: any;
  eqFilters: { column: string; value: any }[];
  timestamp: string;
  retryCount?: number;
  nextRetryAt?: number;
  lastError?: string;
}

export interface QuarantinedOfflineAction extends OfflineAction {
  quarantinedAt: string;
  reason: string;
}

const OFFLINE_RETRY_BACKOFF_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000] as const;
const MAX_OFFLINE_RETRY_ATTEMPTS = OFFLINE_RETRY_BACKOFF_MS.length;

// Helper to resolve and ensure band_name is present
export const resolveBandName = (item: any, bandIdFallback?: string): any => {
  if (!item || typeof item !== 'object') return item;
  let bName = (item.band_name || item.name || '').trim();
  const lookupId = item.id || bandIdFallback;
  const rawSlugCandidate = (item.custom_slug || item.slug || '').trim().toLowerCase();

  const KNOWN_SEEDED_NAMES: Record<string, string> = {
    'cordyceps': 'Cordyceps',
    'mortician': 'Mortician',
    'sanguisugabogg': 'Sanguisugabogg',
    'necrophagist': 'Necrophagist',
    'dying-fetus': 'Dying Fetus',
    'devourment': 'Devourment',
    'origin': 'Origin',
    'peelingflesh': 'PeelingFlesh',
    'putrid-pile': 'Putrid Pile',
    'lividity': 'Lividity',
    'birdflesh': 'Birdflesh',
    'gorgasm': 'Gorgasm'
  };

  if ((!bName || bName.toLowerCase() === 'underground label' || bName.toLowerCase() === 'nexus artist') && rawSlugCandidate) {
    bName = KNOWN_SEEDED_NAMES[rawSlugCandidate] || rawSlugCandidate
      .split('-')
      .filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  item.band_name = bName || 'Nexus Artist';
  delete item.name;
  return sanitizeBandPayload(item);
};

export function isTransientUpstreamError(err: any, outerStatus?: number): boolean {
  if (!err && !outerStatus) return false;
  const status = Number(outerStatus || err?.status || err?.statusCode);
  if (status === 502 || status === 503 || status === 504) {
    return true;
  }
  const rawText =
    typeof err === 'string'
      ? err
      : [err?.message, err?.details, err?.hint, err?.code].filter(Boolean).join(' ');
  const lower = String(rawText || '').toLowerCase();
  return (
    lower.includes('upstream connect error') ||
    lower.includes('disconnect/reset before headers') ||
    lower.includes('remote connection failure') ||
    lower.includes('delayed connect error') ||
    lower.includes('transport failure reason') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable') ||
    lower.includes('gateway timeout') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset')
  );
}

export function isNetworkOrConnectivityError(err: any): boolean {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (isTransientUpstreamError(err)) {
    return true;
  }

  const message = (err.message || '').toLowerCase();
  const code = (err.code || '').toLowerCase();
  const status = Number(err.status || err.statusCode);

  if (
    message.includes('fetch') ||
    message.includes('network') ||
    message.includes('load failed') ||
    message.includes('failed to fetch') ||
    message.includes('cors') ||
    message.includes('unreachable') ||
    message.includes('egress') ||
    message.includes('quota') ||
    message.includes('exceed') ||
    message.includes('rate limit') ||
    message.includes('bypass') ||
    status === 0 ||
    status === 402 || // Payment Required / Egress Limit
    status === 429 || // Too Many Requests / Rate Limited
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status >= 500 || // Server-side retryable errors
    code === 'fetch_error' ||
    code === 'network_error' ||
    code.includes('egress') ||
    code.includes('quota')
  ) {
    return true;
  }
  return false;
}

export const offlineQueueStore = localforage.createInstance({
  name: 'NexusCore_Offline_DB',
  storeName: 'offline_queue',
});

let memoryQueue: OfflineAction[] = [];
let quarantinedQueue: QuarantinedOfflineAction[] = [];
let memoryQueueInitialized = false;

export async function initOfflineQueue() {
  if (memoryQueueInitialized) return;
  try {
    const [fromIdb, quarantinedFromIdb] = await Promise.all([
      offlineQueueStore.getItem<OfflineAction[]>('queue'),
      offlineQueueStore.getItem<QuarantinedOfflineAction[]>('quarantined_queue'),
    ]);
    if (Array.isArray(quarantinedFromIdb)) {
      quarantinedQueue = quarantinedFromIdb;
    }
    if (fromIdb) {
      memoryQueue = fromIdb;
    } else {
      let raw = null;
      try {
        raw = localStorage.getItem('nexus_core_offline_write_queue');
      } catch (e) {}
      if (raw) {
        memoryQueue = JSON.parse(raw);
        await offlineQueueStore.setItem('queue', memoryQueue);
        try {
          localStorage.removeItem('nexus_core_offline_write_queue');
        } catch (e) {}
      }
    }
  } catch (e) {
    console.error('Failed to init offline queue from IDB', e);
  }
  memoryQueueInitialized = true;
}

export function getOfflineQueue(): OfflineAction[] {
  return memoryQueue;
}

export function getQuarantinedOfflineQueue(): QuarantinedOfflineAction[] {
  return quarantinedQueue;
}

export function clearQuarantinedOfflineQueue(): void {
  quarantinedQueue = [];
  offlineQueueStore
    .setItem('quarantined_queue', [])
    .catch((e) => console.error('Error clearing quarantined queue in IDB:', e));
}

export function saveOfflineQueue(queue: OfflineAction[]) {
  memoryQueue = queue;
  offlineQueueStore
    .setItem('queue', queue)
    .catch((e) => console.error('Error saving offline write queue to IDB:', e));
}

function saveQuarantinedQueue(queue: QuarantinedOfflineAction[]) {
  quarantinedQueue = queue.slice(-50); // Keep bounded history
  offlineQueueStore
    .setItem('quarantined_queue', quarantinedQueue)
    .catch((e) => console.error('Error saving quarantined offline queue to IDB:', e));
}

function quarantineAction(action: OfflineAction, reason: string): void {
  const entry: QuarantinedOfflineAction = {
    ...action,
    quarantinedAt: new Date().toISOString(),
    reason,
    lastError: reason,
  };
  const alreadyLogged = quarantinedQueue.some((q) => q.id === action.id);
  saveQuarantinedQueue([...quarantinedQueue.filter((q) => q.id !== action.id), entry]);
  if (!alreadyLogged) {
    console.warn(
      `[Offline Sync Queue] Quarantined ${action.action} on '${action.table}' (${reason}). Will not retry in background.`
    );
  }
}

export function normalizeArrayPayload(raw: any): any {
  if (!raw) return raw;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'object') {
    const keys = Object.keys(raw);
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      return keys.sort((a, b) => Number(a) - Number(b)).map((k) => raw[k]);
    }
  }
  return raw;
}

export function enqueueOfflineAction(action: OfflineAction) {
  const queue = getOfflineQueue();
  const normalizedPayload = normalizeArrayPayload(action.payload);
  const cleanAction: OfflineAction = {
    ...action,
    payload: normalizedPayload
  };

  const isDuplicate = (queue || []).some(
    (q) =>
      q.table === cleanAction.table &&
      q.action === cleanAction.action &&
      JSON.stringify(q.eqFilters) === JSON.stringify(cleanAction.eqFilters) &&
      JSON.stringify(q.payload) === JSON.stringify(cleanAction.payload)
  );
  if (!isDuplicate) {
    queue.push(cleanAction);
    saveOfflineQueue(queue);
    console.log(
      `[Offline Sync Queue] Enqueued action: ${cleanAction.action} on ${cleanAction.table}. Total actions pending: ${queue.length}`
    );

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nexus_core_offline_queue_changed', { detail: { queueLength: queue.length } })
      );
    }
  }
}

let isSyncing = false;

function isPermanentClientOrRlsError(err: any): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  const code = String(err.code || '').toUpperCase();
  const status = Number(err.status || err.statusCode);

  if (
    code === '42501' || // PostgreSQL insufficient_privilege / RLS policy denial
    code === '23505' || // unique_violation
    code.startsWith('22') || // data_exception (invalid UUID, syntax, type)
    code.startsWith('23') || // integrity_constraint_violation
    code.startsWith('42') || // syntax_error_or_access_rule_violation (42703 missing column, etc.)
    code.startsWith('PGRST')
  ) {
    return true;
  }

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 409 ||
    status === 422
  ) {
    return true;
  }

  if (
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('not authorized') ||
    msg.includes('violates') ||
    msg.includes('constraint') ||
    msg.includes('does not exist') ||
    msg.includes('invalid input syntax') ||
    msg.includes('jwt')
  ) {
    return true;
  }

  return false;
}

function scheduleRetryOrQuarantine(
  action: OfflineAction,
  err: any,
  activeQueue: OfflineAction[]
): void {
  const reason = String(err?.message || err?.code || `status:${err?.status || 'unknown'}`);
  if (isPermanentClientOrRlsError(err)) {
    quarantineAction(action, reason);
    return;
  }

  const nextAttempt = (action.retryCount ?? 0) + 1;
  if (nextAttempt > MAX_OFFLINE_RETRY_ATTEMPTS) {
    quarantineAction(action, `Exceeded ${MAX_OFFLINE_RETRY_ATTEMPTS} retries (${reason})`);
    return;
  }

  const backoffMs =
    OFFLINE_RETRY_BACKOFF_MS[Math.min(nextAttempt - 1, OFFLINE_RETRY_BACKOFF_MS.length - 1)];
  activeQueue.push({
    ...action,
    retryCount: nextAttempt,
    nextRetryAt: Date.now() + backoffMs,
    lastError: reason,
  });
}

export async function processOfflineQueue(): Promise<void> {
  if (isSyncing) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (isEgressCircuitBreakerActive()) return;

  await initOfflineQueue();
  const queue = getOfflineQueue();
  if (queue.length === 0) return;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  const now = Date.now();
  const dueActions: OfflineAction[] = [];
  const deferredActions: OfflineAction[] = [];
  for (const item of queue) {
    if (item.nextRetryAt && item.nextRetryAt > now) {
      deferredActions.push(item);
    } else {
      dueActions.push(item);
    }
  }

  if (dueActions.length === 0) {
    return;
  }

  const rawSupabase = getRawSupabase();
  if (!rawSupabase) return;

  await ensureValidSupabaseAuthSession(rawSupabase).catch(() => {});

  isSyncing = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('nexus_core_offline_sync_status_changed', { detail: { syncing: true } })
    );
  }
  console.log(`[Offline Sync Queue] Syncing ${dueActions.length} due action(s) (${deferredActions.length} backed off)...`);

  const activeQueue: OfflineAction[] = [...deferredActions];

  for (let idx = 0; idx < dueActions.length; idx++) {
    if (isEgressCircuitBreakerActive()) {
      activeQueue.push(...dueActions.slice(idx));
      break;
    }

    const action = dueActions[idx];
    try {
      let builder = rawSupabase.from(action.table);
      let payload = normalizeArrayPayload(action.payload);

      if (action.table === 'shows' && payload) {
        payload = Array.isArray(payload) ? payload.map(sanitizeShowForDb) : sanitizeShowForDb(payload);
      } else if (action.table === 'inventory' && payload) {
        payload = Array.isArray(payload) ? payload.map(sanitizeInventoryItemForDb) : sanitizeInventoryItemForDb(payload);
      } else if (action.table === 'bands' && payload) {
        const filterId = action.eqFilters?.find((f) => f.column === 'id')?.value;
        payload = Array.isArray(payload)
          ? payload.map((item) => resolveBandName(item, filterId))
          : resolveBandName(payload, filterId);
      } else if (action.table === 'releases' && payload) {
        payload = Array.isArray(payload) ? payload.map(sanitizeReleaseForDb) : sanitizeReleaseForDb(payload);
      } else if (action.table === 'band_expenses' && payload) {
        payload = Array.isArray(payload) ? payload.map(sanitizeBandExpenseForDb) : sanitizeBandExpenseForDb(payload);
      }

      // Handle Array payloads with bulk execution + bounded chunked upsert fallback (no per-item sequential storm)
      if (Array.isArray(payload)) {
        let cleanArray = payload.filter(Boolean);
        if (cleanArray.length === 0) continue;

        // Deduplicate array items by ID to prevent PostgreSQL "ON CONFLICT DO UPDATE command cannot affect row a second time" error
        const seenIds = new Set<string>();
        const dedupedArray: any[] = [];
        for (const item of cleanArray) {
          if (item && typeof item === 'object' && item.id) {
            if (seenIds.has(item.id)) {
              continue;
            }
            seenIds.add(item.id);
          }
          dedupedArray.push(item);
        }
        cleanArray = dedupedArray;

        let batchError: any = null;

        if (action.action === 'insert') {
          const { error } = await rawSupabase.from(action.table).insert(cleanArray);
          batchError = error;
        } else if (action.action === 'upsert') {
          const { error } = await rawSupabase.from(action.table).upsert(cleanArray, { onConflict: 'id' });
          batchError = error;
        }

        if (batchError) {
          if (isPermanentClientOrRlsError(batchError)) {
            quarantineAction(action, String(batchError.message || batchError.code || 'Batch rejected by RLS/schema'));
            continue;
          }

          if (isNetworkOrConnectivityError(batchError)) {
            scheduleRetryOrQuarantine(action, batchError, activeQueue);
            // Defer remaining due actions with backoff as well when network is down
            for (const rem of dueActions.slice(idx + 1)) {
              scheduleRetryOrQuarantine(rem, batchError, activeQueue);
            }
            break;
          }

          // Bounded chunked upsert retry (at most 2-3 chunks, never 1 REST call per item)
          const CHUNK_SIZE = Math.max(5, Math.ceil(cleanArray.length / 2));
          const failedChunks: any[] = [];
          let lastChunkErr: any = batchError;
          for (let c = 0; c < cleanArray.length; c += CHUNK_SIZE) {
            if (isEgressCircuitBreakerActive()) {
              failedChunks.push(...cleanArray.slice(c));
              break;
            }
            const chunk = cleanArray.slice(c, c + CHUNK_SIZE);
            const chunkRes =
              action.action === 'insert'
                ? await rawSupabase.from(action.table).upsert(chunk, { onConflict: 'id', ignoreDuplicates: true })
                : await rawSupabase.from(action.table).upsert(chunk, { onConflict: 'id' });
            if (chunkRes?.error) {
              lastChunkErr = chunkRes.error;
              if (isPermanentClientOrRlsError(chunkRes.error)) {
                quarantineAction({ ...action, payload: chunk }, String(chunkRes.error.message || chunkRes.error.code));
              } else {
                failedChunks.push(...chunk);
              }
            }
          }

          if (failedChunks.length > 0) {
            scheduleRetryOrQuarantine({ ...action, payload: failedChunks }, lastChunkErr, activeQueue);
          }
        } else {
          console.log(`[Offline Sync Queue] Synchronized batch action successfully: ${action.action} on table ${action.table} (${cleanArray.length} items)`);
        }

        continue;
      }

      // Single object processing
      let resPromise: any;
      if (action.action === 'insert') {
        resPromise = builder.insert(payload);
      } else if (action.action === 'update') {
        resPromise = builder.update(payload);
      } else if (action.action === 'upsert') {
        resPromise = builder.upsert(payload);
      } else if (action.action === 'delete') {
        resPromise = builder.delete();
      } else {
        continue;
      }

      if (action.eqFilters && action.eqFilters.length > 0) {
        action.eqFilters.forEach((filter) => {
          resPromise = resPromise.eq(filter.column, filter.value);
        });
      }

      const { error } = await resPromise;

      if (error) {
        if (isPermanentClientOrRlsError(error)) {
          quarantineAction(action, String(error.message || error.code || 'RLS/Schema error'));
          continue;
        }
        if (isNetworkOrConnectivityError(error)) {
          scheduleRetryOrQuarantine(action, error, activeQueue);
          for (const rem of dueActions.slice(idx + 1)) {
            scheduleRetryOrQuarantine(rem, error, activeQueue);
          }
          break;
        }
        scheduleRetryOrQuarantine(action, error, activeQueue);
      } else {
        console.log(`[Offline Sync Queue] Synchronized action successfully: ${action.action} on table ${action.table}`);
      }
    } catch (err) {
      if (isPermanentClientOrRlsError(err)) {
        quarantineAction(action, String((err as any)?.message || 'Permanent sync exception'));
      } else {
        scheduleRetryOrQuarantine(action, err, activeQueue);
      }
      if (isNetworkOrConnectivityError(err)) {
        for (const rem of dueActions.slice(idx + 1)) {
          scheduleRetryOrQuarantine(rem, err, activeQueue);
        }
        break;
      }
    }
  }

  saveOfflineQueue(activeQueue);
  isSyncing = false;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('nexus_core_offline_queue_changed', { detail: { queueLength: activeQueue.length } })
    );
    window.dispatchEvent(
      new CustomEvent('nexus_core_offline_sync_status_changed', { detail: { syncing: false } })
    );
  }
}

interface QueryChainState {
  action: 'insert' | 'update' | 'upsert' | 'delete' | 'select' | null;
  payload: any;
  eqFilters: { column: string; value: any }[];
}

export function wrapQueryBuilder(
  realBuilder: any,
  table: string,
  sharedState?: QueryChainState
): any {
  const state: QueryChainState = sharedState || {
    action: null,
    payload: null,
    eqFilters: [],
  };

  const handler: ProxyHandler<any> = {
    get(target, prop, receiver) {
      if (prop === 'then') {
        return (onfulfilled?: any, onrejected?: any) => {
          const isWrite =
            state.action && ['insert', 'update', 'upsert', 'delete'].includes(state.action);

          // For non-write shows reads, avoid firing against an already-active egress circuit breaker
          // (prevents redundant select(*) retries and noisy console.error logs; callers fall back to local cache).
          if (!isWrite && table === 'shows' && isEgressCircuitBreakerActive()) {
            const pausedResult = { data: [], error: null };
            return Promise.resolve(onfulfilled ? onfulfilled(pausedResult) : pausedResult);
          }

          const promise = target;
          return promise.then(
            (result: any) => {
              if (
                !isWrite &&
                table === 'shows' &&
                result?.error &&
                (isCircuitBreakerOrQuotaError(result.error) ||
                  isTransientUpstreamError(result.error, result?.status) ||
                  isNetworkOrConnectivityError(result.error))
              ) {
                console.warn(
                  '[Offline Queue] Shows read temporarily unavailable; falling back to local cached shows:',
                  result.error?.message || result.error?.code || 'upstream unavailable'
                );
                const pausedResult = { data: [], error: null };
                return onfulfilled ? onfulfilled(pausedResult) : pausedResult;
              }
              if (isWrite && isNetworkOrConnectivityError(result?.error)) {
                console.warn(
                  `[Offline Queue] Direct connection failed for ${state.action} on '${table}'. Enqueuing offline write packet.`
                );

                enqueueOfflineAction({
                  id: generateUUID(),
                  table,
                  action: state.action as any,
                  payload: state.payload,
                  eqFilters: [...state.eqFilters],
                  timestamp: new Date().toISOString(),
                });

                const dummyResult = { error: null, data: state.payload, count: 1 };
                return onfulfilled ? onfulfilled(dummyResult) : dummyResult;
              }
              return onfulfilled ? onfulfilled(result) : result;
            },
            (err: any) => {
              if (
                !isWrite &&
                table === 'shows' &&
                (isCircuitBreakerOrQuotaError(err) ||
                  isTransientUpstreamError(err) ||
                  isNetworkOrConnectivityError(err))
              ) {
                console.warn(
                  '[Offline Queue] Shows read network/upstream failure; falling back to local cached shows:',
                  err?.message || err
                );
                const pausedResult = { data: [], error: null };
                return onfulfilled ? onfulfilled(pausedResult) : pausedResult;
              }
              if (isWrite && isNetworkOrConnectivityError(err)) {
                console.warn(
                  `[Offline Queue] Intercepted throwing connectivity issue for ${state.action} on '${table}'. Enqueuing offline write packet.`,
                  err
                );

                enqueueOfflineAction({
                  id: generateUUID(),
                  table,
                  action: state.action as any,
                  payload: state.payload,
                  eqFilters: [...state.eqFilters],
                  timestamp: new Date().toISOString(),
                });

                const dummyResult = { error: null, data: state.payload, count: 1 };
                return onfulfilled ? onfulfilled(dummyResult) : dummyResult;
              }
              return onrejected ? onrejected(err) : Promise.reject(err);
            }
          );
        };
      }

      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function') {
        return (...args: any[]) => {
          if (prop === 'insert') {
            state.action = 'insert';
            state.payload = Array.isArray(args[0]) ? [...args[0]] : normalizeArrayPayload(args[0]);
          } else if (prop === 'update') {
            state.action = 'update';
            state.payload = Array.isArray(args[0]) ? [...args[0]] : normalizeArrayPayload(args[0]);
          } else if (prop === 'upsert') {
            state.action = 'upsert';
            state.payload = Array.isArray(args[0]) ? [...args[0]] : normalizeArrayPayload(args[0]);
          } else if (prop === 'delete') {
            state.action = 'delete';
          } else if (prop === 'eq') {
            state.eqFilters.push({ column: args[0], value: args[1] });
          }

          if (
            table === 'bands' &&
            state.payload &&
            (prop === 'insert' || prop === 'update' || prop === 'upsert')
          ) {
            const filterId = state.eqFilters.find((f) => f.column === 'id')?.value;
            state.payload = Array.isArray(state.payload)
              ? state.payload.map((item) => resolveBandName(item, filterId))
              : resolveBandName(state.payload, filterId);
          }

          const nextResult = val.apply(target, args);
          if (nextResult && (typeof nextResult === 'object' || typeof nextResult === 'function')) {
            return wrapQueryBuilder(nextResult, table, state);
          }
          return nextResult;
        };
      }

      return val;
    }
  };

  return new Proxy(realBuilder, handler);
}

// Register offline query builder wrapper with client service
setQueryBuilderWrapper(wrapQueryBuilder);

/**
 * Checks if a Supabase error or throw suggests that a database egress/network bypass is required
 */
export function isBypassRequiredError(error: any): boolean {
  if (!error) return false;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  if (isTransientUpstreamError(error)) {
    return true;
  }

  const msg = String(error.message || '').toLowerCase();
  const status = Number(error.status || error.statusCode);
  const code = String(error.code || '');

  if (
    status === 402 || // Payment Required
    status === 411 || // Length Required (blocked by Cloudflare/gateway constraints)
    status === 429 || // Too many requests or rate-limited limits
    status === 0 || // Failed network socket connection
    status >= 400 || // ANY gateway / client limitation or error in this sandbox
    status >= 500 || // Gateway timeout / server failures
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('cors') ||
    msg.includes('blocked') ||
    msg.includes('lock') ||
    msg.includes('failed to fetch') ||
    msg.includes('egress') ||
    msg.includes('quota') ||
    msg.includes('exceed') ||
    msg.includes('rate limit') ||
    msg.includes('bypass') ||
    code.includes('network') ||
    code.includes('fetch') ||
    code.includes('egress') ||
    code.includes('quota')
  ) {
    return true;
  }
  return false;
}

/**
 * Handles database failover by returning fallback data.
 */
export function handleDatabaseFailover(tableName: string, fallbackData: any[]): any[] {
  return fallbackData;
}

/**
 * Dynamically serializes successfully loaded database records to local cache failover slots.
 */
export function saveToFailoverCache(tableName: string, freshData: any[]): void {
  // Disabled as per user request to remove fallback logic entirely
}

let offlineSyncIntervalId: ReturnType<typeof setInterval> | null = null;
let offlineSyncStartupTimeoutId: ReturnType<typeof setTimeout> | null = null;
let offlineSyncOnlineHandler: (() => void) | null = null;
let offlineSyncVisibilityHandler: (() => void) | null = null;

export function stopOfflineQueueSync(): void {
  if (offlineSyncIntervalId) {
    clearInterval(offlineSyncIntervalId);
    offlineSyncIntervalId = null;
  }
  if (offlineSyncStartupTimeoutId) {
    clearTimeout(offlineSyncStartupTimeoutId);
    offlineSyncStartupTimeoutId = null;
  }
  if (typeof window !== 'undefined' && offlineSyncOnlineHandler) {
    window.removeEventListener('online', offlineSyncOnlineHandler);
    offlineSyncOnlineHandler = null;
  }
  if (typeof document !== 'undefined' && offlineSyncVisibilityHandler) {
    document.removeEventListener('visibilitychange', offlineSyncVisibilityHandler);
    offlineSyncVisibilityHandler = null;
  }
}

// Background scheduling triggers for instant auto-resilience
if (typeof window !== 'undefined') {
  offlineSyncOnlineHandler = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    console.log('[Offline Sync Engine] Browser went online! Executing queue sync.');
    processOfflineQueue().then();
  };
  window.addEventListener('online', offlineSyncOnlineHandler);

  if (typeof document !== 'undefined') {
    offlineSyncVisibilityHandler = () => {
      if (!document.hidden && navigator.onLine) {
        processOfflineQueue().then();
      }
    };
    document.addEventListener('visibilitychange', offlineSyncVisibilityHandler);
  }

  offlineSyncIntervalId = setInterval(() => {
    if ((typeof document !== 'undefined' && document.hidden) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    processOfflineQueue().then();
  }, 15000);

  offlineSyncStartupTimeoutId = setTimeout(() => {
    offlineSyncStartupTimeoutId = null;
    if (typeof document !== 'undefined' && document.hidden) return;
    processOfflineQueue().then();
  }, 1000);
}
