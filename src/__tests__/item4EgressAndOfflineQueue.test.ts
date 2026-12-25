import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  EVENT_TICKET_COLUMNS,
  EVENT_TICKET_CORE_COLUMNS,
  BOOKING_OFFER_COLUMNS,
  BOOKING_OFFER_CORE_COLUMNS,
  ROUTING_BEACON_COLUMNS,
  ROUTING_BEACON_CORE_COLUMNS,
  FLIGHT_LIST_COLUMNS,
  FLIGHT_LIST_CORE_COLUMNS,
  PROFILE_UNLOCK_COLUMNS,
  runProjectedQuery,
} from '../lib/queryProjections';
import {
  CIRCUIT_BREAKER_COOLDOWN_MS,
  MAX_REST_REQUESTS_PER_WINDOW,
  MAX_SESSION_REST_BYTES,
  QUOTA_RESTRICTED_COOLDOWN_MS,
  createEgressMonitoredFetch,
  dismissEgressCircuitBreakerBanner,
  getEgressCircuitBreakerSnapshot,
  isCircuitBreakerOrQuotaError,
  isEgressCircuitBreakerActive,
  isSupabaseQuotaRestrictedError,
  resetEgressCircuitBreaker,
} from '../lib/egressCircuitBreaker';
import {
  enqueueOfflineAction,
  getOfflineQueue,
  getQuarantinedOfflineQueue,
  clearQuarantinedOfflineQueue,
  saveOfflineQueue,
  processOfflineQueue,
  normalizeArrayPayload,
  isNetworkOrConnectivityError,
} from '../services/offlineSyncService';
import * as clientService from '../services/clientService';

describe('Item #4 — Egress Guards & Offline Sync Queue Tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    resetEgressCircuitBreaker();
    saveOfflineQueue([]);
    clearQuarantinedOfflineQueue();
    Object.defineProperty(globalThis.navigator, 'onLine', {
      value: true,
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetEgressCircuitBreaker();
  });

  describe('1. Explicit Column Projections (queryProjections.ts)', () => {
    it('exports explicit column projections with zero wildcard (*) selectors', () => {
      const projections = [
        EVENT_TICKET_COLUMNS,
        EVENT_TICKET_CORE_COLUMNS,
        BOOKING_OFFER_COLUMNS,
        BOOKING_OFFER_CORE_COLUMNS,
        ROUTING_BEACON_COLUMNS,
        ROUTING_BEACON_CORE_COLUMNS,
        FLIGHT_LIST_COLUMNS,
        FLIGHT_LIST_CORE_COLUMNS,
        PROFILE_UNLOCK_COLUMNS,
      ];
      for (const proj of projections) {
        expect(typeof proj).toBe('string');
        expect(proj.trim().length).toBeGreaterThan(5);
        expect(proj).not.toContain('*');
      }
    });

    it('falls back from primary to core projection on missing-column schema errors (42703 / PGRST204)', async () => {
      const attempted: string[] = [];
      const res = await runProjectedQuery(
        async (cols) => {
          attempted.push(cols);
          if (cols === BOOKING_OFFER_COLUMNS) {
            return { data: null, error: { code: 'PGRST204', message: 'Could not find column' } };
          }
          return { data: [{ id: 'offer-1' }], error: null };
        },
        BOOKING_OFFER_COLUMNS,
        BOOKING_OFFER_CORE_COLUMNS
      );

      expect(attempted).toEqual([BOOKING_OFFER_COLUMNS, BOOKING_OFFER_CORE_COLUMNS]);
      expect(res.error).toBeNull();
      expect(res.data).toEqual([{ id: 'offer-1' }]);
    });

    it('does NOT retry fallback projection on quota (402), RLS (42501), or network errors', async () => {
      for (const err of [
        { code: '402', message: 'exceed_cached_egress_quota' },
        { code: '42501', message: 'new row violates row-level security policy' },
        { code: 'FETCH_ERROR', message: 'Failed to fetch' },
      ]) {
        const attempted: string[] = [];
        const res = await runProjectedQuery(
          async (cols) => {
            attempted.push(cols);
            return { data: null, error: err };
          },
          EVENT_TICKET_COLUMNS,
          EVENT_TICKET_CORE_COLUMNS
        );
        expect(attempted).toEqual([EVENT_TICKET_COLUMNS]);
        expect(res.error).toEqual(err);
      }
    });
  });

  describe('2. Egress Circuit-Breaker Fetch Guard (egressCircuitBreaker.ts)', () => {
    it('allows x-nexus-critical reads and write methods (POST/PATCH/DELETE) while blocking non-critical GETs during cooldown', async () => {
      const baseFetch = vi.fn(async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Content-Length': '12' },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);

      // Trip via burst (> MAX_REST_REQUESTS_PER_WINDOW)
      for (let i = 0; i < MAX_REST_REQUESTS_PER_WINDOW; i++) {
        await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
      }
      const trippedRes = await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
      expect(trippedRes.status).toBe(429);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      const callsAtTrip = (baseFetch as any).mock.calls.length;

      // Non-critical GET is short-circuited
      const blockedGet = await monitoredFetch('https://example.supabase.co/rest/v1/bands?select=id');
      expect(blockedGet.status).toBe(429);
      expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip);

      // Non-critical HEAD is short-circuited
      const blockedHead = await monitoredFetch('https://example.supabase.co/rest/v1/bands?select=id', {
        method: 'HEAD',
      });
      expect(blockedHead.status).toBe(429);
      expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip);

      // Critical GET with x-nexus-critical: true passes through
      const criticalGet = await monitoredFetch('https://example.supabase.co/rest/v1/profiles?select=id', {
        headers: { 'x-nexus-critical': 'true' },
      });
      expect(criticalGet.status).toBe(200);
      expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip + 1);

      // Write methods (POST) pass through
      const writeRes = await monitoredFetch('https://example.supabase.co/rest/v1/shows', {
        method: 'POST',
        body: JSON.stringify({ headliner: 'Suffocation' }),
      });
      expect(writeRes.status).toBe(200);
      expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip + 2);

      // Banner dismissal hides banner without clearing cooldown
      dismissEgressCircuitBreakerBanner();
      expect(getEgressCircuitBreakerSnapshot().showBanner).toBe(false);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      // Cooldown clears after 30s
      vi.advanceTimersByTime(CIRCUIT_BREAKER_COOLDOWN_MS + 50);
      expect(isEgressCircuitBreakerActive()).toBe(false);
    });

    it('trips 120s quota cooldown on exceed_cached_egress_quota and classifies errors accurately', async () => {
      const quotaBody = JSON.stringify({
        message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.',
      });
      const baseFetch = vi.fn(async () =>
        new Response(quotaBody, {
          status: 402,
          headers: { 'Content-Type': 'application/json' },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);
      await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');

      expect(isEgressCircuitBreakerActive()).toBe(true);
      expect(getEgressCircuitBreakerSnapshot().trippedReason).toBe('quota');
      expect(isSupabaseQuotaRestrictedError(quotaBody)).toBe(true);
      expect(isCircuitBreakerOrQuotaError({ code: 'EGRESS_CIRCUIT_BREAKER' })).toBe(true);
      expect(isCircuitBreakerOrQuotaError({ code: 'EGRESS_QUOTA_RESTRICTED' })).toBe(true);
      expect(isCircuitBreakerOrQuotaError({ message: 'normal validation error' })).toBe(false);

      // Still tripped at 60s
      vi.advanceTimersByTime(60_000);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      // Cleared after 120s
      vi.advanceTimersByTime(QUOTA_RESTRICTED_COOLDOWN_MS - 60_000 + 100);
      expect(isEgressCircuitBreakerActive()).toBe(false);
    });

    it('trips byte cooldown when rolling 60s PostgREST bytes exceed 5 MB and resets cleanly', async () => {
      const baseFetch = vi.fn(async () =>
        new Response('{}', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(MAX_SESSION_REST_BYTES + 1),
          },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);
      await monitoredFetch('https://example.supabase.co/rest/v1/nexus_posts?select=id');
      expect(isEgressCircuitBreakerActive()).toBe(true);
      expect(getEgressCircuitBreakerSnapshot().trippedReason).toBe('bytes');

      resetEgressCircuitBreaker();
      expect(isEgressCircuitBreakerActive()).toBe(false);
      expect(getEgressCircuitBreakerSnapshot().bytesInWindow).toBe(0);
    });
  });

  describe('3. Offline Sync Queue Normalization, Dedup, Backoff & Quarantine', () => {
    it('normalizes numeric-keyed array payloads and deduplicates identical queued writes', () => {
      expect(normalizeArrayPayload({ 0: { id: 'a' }, 1: { id: 'b' } })).toEqual([
        { id: 'a' },
        { id: 'b' },
      ]);
      expect(normalizeArrayPayload({ id: 'single', name: 'Item' })).toEqual({
        id: 'single',
        name: 'Item',
      });

      enqueueOfflineAction({
        id: 'q1',
        table: 'shows',
        action: 'insert',
        payload: { 0: { id: 's1', venue: 'Club' } },
        eqFilters: [],
        timestamp: '2026-12-24T12:00:00Z',
      });
      // Exact duplicate with different id/timestamp -> ignored
      enqueueOfflineAction({
        id: 'q1-dup',
        table: 'shows',
        action: 'insert',
        payload: [{ id: 's1', venue: 'Club' }],
        eqFilters: [],
        timestamp: '2026-12-24T12:00:05Z',
      });
      // Different filter -> kept
      enqueueOfflineAction({
        id: 'q2',
        table: 'shows',
        action: 'update',
        payload: { status: 'Active' },
        eqFilters: [{ column: 'id', value: 's1' }],
        timestamp: '2026-12-24T12:00:10Z',
      });

      const q = getOfflineQueue();
      expect(q).toHaveLength(2);
      expect(Array.isArray(q[0].payload)).toBe(true);
    });

    it('classifies transient connectivity/quota errors vs permanent RLS/validation errors', () => {
      expect(isNetworkOrConnectivityError({ status: 402, message: 'exceed_cached_egress_quota' })).toBe(true);
      expect(isNetworkOrConnectivityError({ status: 429, message: 'rate limit' })).toBe(true);
      expect(isNetworkOrConnectivityError({ status: 503, message: 'service unavailable' })).toBe(true);
      expect(isNetworkOrConnectivityError({ message: 'Failed to fetch' })).toBe(true);
      expect(isNetworkOrConnectivityError({ code: '42501', message: 'row-level security' })).toBe(false);
      expect(isNetworkOrConnectivityError({ status: 400, message: 'bad request' })).toBe(false);

      // Offline navigator forces connectivity error classification
      Object.defineProperty(globalThis.navigator, 'onLine', {
        value: false,
        writable: true,
        configurable: true,
      });
      expect(isNetworkOrConnectivityError({ status: 400, message: 'anything' })).toBe(true);
    });

    it('pauses queue replay while egress circuit breaker is active', async () => {
      const fromSpy = vi.fn();
      vi.spyOn(clientService, 'getRawSupabase').mockReturnValue({
        from: fromSpy,
        auth: { getSession: async () => ({ data: { session: null } }) },
      } as any);

      enqueueOfflineAction({
        id: 'paused-1',
        table: 'shows',
        action: 'update',
        payload: { status: 'Active' },
        eqFilters: [{ column: 'id', value: 's1' }],
        timestamp: '2026-12-24T12:00:00Z',
      });

      // Trip quota circuit-breaker
      const quotaFetch = createEgressMonitoredFetch(
        vi.fn(async () =>
          new Response(JSON.stringify({ message: 'exceed_cached_egress_quota' }), { status: 402 })
        ) as unknown as typeof fetch
      );
      await quotaFetch('https://example.supabase.co/rest/v1/shows?select=id');
      expect(isEgressCircuitBreakerActive()).toBe(true);

      await processOfflineQueue();
      expect(fromSpy).not.toHaveBeenCalled();
      expect(getOfflineQueue()).toHaveLength(1);
    });

    it('applies exponential backoff on transient failures, skips deferred items, and quarantines permanent RLS errors (42501)', async () => {
      const callLog: string[] = [];
      const mockRawClient = {
        auth: { getSession: async () => ({ data: { session: null } }) },
        from: (table: string) => ({
          update: () => ({
            eq: async (_col: string, val: string) => {
              callLog.push(`${table}:${val}`);
              if (val === 'rls-fail') {
                return { error: { code: '42501', message: 'new row violates row-level security policy' } };
              }
              if (val === 'transient-fail') {
                return { error: { status: 503, message: 'Service Unavailable' } };
              }
              return { error: null };
            },
          }),
        }),
      };
      vi.spyOn(clientService, 'getRawSupabase').mockReturnValue(mockRawClient as any);
      vi.spyOn(clientService, 'ensureValidSupabaseAuthSession').mockResolvedValue(null as any);

      enqueueOfflineAction({
        id: 'act-rls',
        table: 'nexus_chats',
        action: 'update',
        payload: { is_read: true },
        eqFilters: [{ column: 'id', value: 'rls-fail' }],
        timestamp: '2026-12-24T12:00:00Z',
      });
      enqueueOfflineAction({
        id: 'act-deferred',
        table: 'shows',
        action: 'update',
        payload: { status: 'Active' },
        eqFilters: [{ column: 'id', value: 'deferred-1' }],
        timestamp: '2026-12-24T12:00:01Z',
        retryCount: 1,
        nextRetryAt: Date.now() + 60_000,
      });
      enqueueOfflineAction({
        id: 'act-transient',
        table: 'shows',
        action: 'update',
        payload: { status: 'Active' },
        eqFilters: [{ column: 'id', value: 'transient-fail' }],
        timestamp: '2026-12-24T12:00:02Z',
      });

      await processOfflineQueue();

      // Deferred item was NOT attempted yet
      expect(callLog).toEqual(['nexus_chats:rls-fail', 'shows:transient-fail']);

      // RLS failure quarantined immediately (not kept in retry queue)
      const quarantined = getQuarantinedOfflineQueue();
      expect(quarantined).toHaveLength(1);
      expect(quarantined[0].id).toBe('act-rls');
      expect(quarantined[0].reason).toMatch(/row-level security/i);

      // Transient failure retained with retryCount=1 and 15s backoff
      const remaining = getOfflineQueue();
      const transientItem = remaining.find((i) => i.id === 'act-transient');
      expect(transientItem?.retryCount).toBe(1);
      expect(transientItem?.nextRetryAt).toBe(Date.now() + 15_000);
      expect(remaining.find((i) => i.id === 'act-deferred')).toBeDefined();
    });
  });
});
