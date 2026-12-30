import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  AVATAR_LOGO_MAX_DIMENSION,
  GENERAL_IMAGE_MAX_DIMENSION,
  IMAGE_COMPRESSION_QUALITY,
  MAX_UPLOAD_SIZE_BYTES,
  compressImageViaCanvas,
  guardAndPrepareUpload,
  resolveImageMaxDimension,
} from '../lib/uploadGuard';
import {
  CIRCUIT_BREAKER_COOLDOWN_MS,
  EGRESS_BREAKER_STORAGE_KEY,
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

describe('Client-Side Bandwidth Guardrails', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    resetEgressCircuitBreaker();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('1. Image Compression & Upload Size Guard', () => {
    it('selects 512px max edge for avatars/logos and 1600px for general flyers/photos', () => {
      expect(resolveImageMaxDimension('avatars', 'user1/avatar.png')).toBe(AVATAR_LOGO_MAX_DIMENSION);
      expect(resolveImageMaxDimension('community-bands', 'band-logo_123.png')).toBe(AVATAR_LOGO_MAX_DIMENSION);
      expect(resolveImageMaxDimension('community-bands', 'promoter-logo.jpg')).toBe(AVATAR_LOGO_MAX_DIMENSION);
      expect(resolveImageMaxDimension('archives', 'flyer_fest_2026.png')).toBe(GENERAL_IMAGE_MAX_DIMENSION);
      expect(resolveImageMaxDimension('photo-pit', 'gallery-post-1.jpg')).toBe(GENERAL_IMAGE_MAX_DIMENSION);
      expect(resolveImageMaxDimension('marketplace', 'merch_shirt.png')).toBe(GENERAL_IMAGE_MAX_DIMENSION);
    });

    it('downscales images via HTML5 canvas to WebP at 0.82 quality and falls back to JPEG when WebP fails', async () => {
      const drawImageSpy = vi.fn();
      const toBlobCalls: Array<{ type: string; quality: number }> = [];
      let simulateWebpUnsupported = false;

      const fakeCanvas: any = {
        width: 0,
        height: 0,
        getContext: () => ({
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
          drawImage: drawImageSpy,
        }),
        toBlob: (cb: (b: Blob | null) => void, mime: string, quality: number) => {
          toBlobCalls.push({ type: mime, quality });
          if (mime === 'image/webp' && simulateWebpUnsupported) {
            cb(null);
            return;
          }
          cb(new Blob(['compressed-bytes'], { type: mime }));
        },
      };

      vi.stubGlobal('document', {
        createElement: (tag: string) => (tag === 'canvas' ? fakeCanvas : {}),
      });

      class FakeFileReader {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        readAsDataURL() {
          this.result = 'data:image/png;base64,iVBORw0KGgo=';
          setTimeout(() => this.onload?.(), 0);
        }
      }
      vi.stubGlobal('FileReader', FakeFileReader);

      class FakeImage {
        naturalWidth = 3200;
        naturalHeight = 1600;
        width = 3200;
        height = 1600;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_val: string) {
          setTimeout(() => this.onload?.(), 0);
        }
      }
      vi.stubGlobal('Image', FakeImage);

      // 1) General flyer image -> 1600x800 WebP at 0.82
      const flyerFile = new File([new Uint8Array(1024)], 'big_flyer.png', { type: 'image/png' });
      const flyerPromise = compressImageViaCanvas(flyerFile, { bucketName: 'archives', pathOrToken: 'flyer.png' });
      await vi.runAllTimersAsync();
      const compressedFlyer = (await flyerPromise) as File;

      expect(fakeCanvas.width).toBe(1600);
      expect(fakeCanvas.height).toBe(800);
      expect(drawImageSpy).toHaveBeenCalledTimes(1);
      expect(toBlobCalls[0]).toEqual({ type: 'image/webp', quality: IMAGE_COMPRESSION_QUALITY });
      expect(compressedFlyer.type).toBe('image/webp');
      expect(compressedFlyer.name).toBe('big_flyer.webp');

      // 2) Avatar/logo image when WebP unsupported -> 512x256 JPEG fallback at 0.82
      simulateWebpUnsupported = true;
      toBlobCalls.length = 0;
      const logoFile = new File([new Uint8Array(1024)], 'band_logo.png', { type: 'image/png' });
      const logoPromise = compressImageViaCanvas(logoFile, { bucketName: 'avatars', pathOrToken: 'band-logo.png' });
      await vi.runAllTimersAsync();
      const compressedLogo = (await logoPromise) as File;

      expect(fakeCanvas.width).toBe(512);
      expect(fakeCanvas.height).toBe(256);
      expect(toBlobCalls).toEqual([
        { type: 'image/webp', quality: IMAGE_COMPRESSION_QUALITY },
        { type: 'image/jpeg', quality: IMAGE_COMPRESSION_QUALITY },
      ]);
      expect(compressedLogo.type).toBe('image/jpeg');
      expect(compressedLogo.name).toBe('band_logo.jpg');
    });

    it('hard-rejects non-image or compressed files over 5 MB and emits an error toast', async () => {
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      const oversizedPdf = new Blob([new Uint8Array(MAX_UPLOAD_SIZE_BYTES + 1024)], {
        type: 'application/pdf',
      });

      const res = await guardAndPrepareUpload(oversizedPdf, {
        bucketName: 'archives',
        pathOrToken: 'rider.pdf',
      });

      expect(res.ok).toBe(false);
      expect(res.payload).toBeNull();
      expect(res.errorMessage).toMatch(/5 MB limit/i);
      expect(dispatchSpy).toHaveBeenCalled();
      const lastCallArg = dispatchSpy.mock.calls.at(-1)?.[0] as CustomEvent;
      expect(lastCallArg.type).toBe('nexus_core_toast');
      expect(lastCallArg.detail?.type).toBe('error');

      // Small non-image under 5 MB is allowed
      const smallPdf = new Blob([new Uint8Array(1024)], { type: 'application/pdf' });
      const okRes = await guardAndPrepareUpload(smallPdf, {
        bucketName: 'archives',
        pathOrToken: 'small_rider.pdf',
      });
      expect(okRes.ok).toBe(true);
    });
  });

  describe('2. Session Egress & Request Burst Circuit-Breaker', () => {
    it('trips a 30s cooldown after >120 /rest/v1/ requests in 60s and pauses non-critical GETs', async () => {
      const baseFetch = vi.fn(async () =>
        new Response(JSON.stringify([{ id: 1 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);

      // Fire 120 requests within 60s — should NOT trip yet
      for (let i = 0; i < MAX_REST_REQUESTS_PER_WINDOW; i++) {
        const res = await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
        expect(res.status).toBe(200);
      }
      expect(isEgressCircuitBreakerActive()).toBe(false);

      // 121st request trips the circuit-breaker
      const trippedRes = await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
      expect(trippedRes.status).toBe(429);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      const snapshot = getEgressCircuitBreakerSnapshot();
      expect(snapshot.isTripped).toBe(true);
      expect(snapshot.showBanner).toBe(true);
      expect(snapshot.trippedReason).toBe('burst');
      expect(snapshot.bannerMessage).toBe('High API traffic detected — background sync paused');

      // Verify state is persisted in sessionStorage
      const storedRaw = sessionStorage.getItem(EGRESS_BREAKER_STORAGE_KEY);
      expect(storedRaw).toBeTruthy();
      expect(JSON.parse(storedRaw!).sessionRequests).toBe(MAX_REST_REQUESTS_PER_WINDOW + 1);

      // Subsequent GET /rest/v1/ call during cooldown is short-circuited without hitting baseFetch
      const callCountBeforeBlocked = (baseFetch as any).mock.calls.length;
      const blockedRes = await monitoredFetch('https://example.supabase.co/rest/v1/bands?select=id');
      expect(blockedRes.status).toBe(429);
      expect((baseFetch as any).mock.calls.length).toBe(callCountBeforeBlocked);

      // Dismissing the warning banner hides it while cooldown remains active
      dismissEgressCircuitBreakerBanner();
      expect(getEgressCircuitBreakerSnapshot().showBanner).toBe(false);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      // Non-REST requests still pass through untouched
      const apiRes = await monitoredFetch('https://example.com/api/health');
      expect(apiRes.status).toBe(200);

      // After 30s cooldown expires, background reads resume
      vi.advanceTimersByTime(CIRCUIT_BREAKER_COOLDOWN_MS + 100);
      expect(isEgressCircuitBreakerActive()).toBe(false);
    });

    it('trips a 30s cooldown when session PostgREST JSON volume exceeds 5 MB', async () => {
      const chunkBytes = 1_100_000; // ~1.1 MB per response
      const baseFetch = vi.fn(async () =>
        new Response('{}', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(chunkBytes),
          },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);

      // 4 responses = 4.4 MB (below 5 MB threshold)
      for (let i = 0; i < 4; i++) {
        await monitoredFetch('https://example.supabase.co/rest/v1/nexus_posts?select=id');
      }
      expect(isEgressCircuitBreakerActive()).toBe(false);

      // 5th response = 5.5 MB (> 5 MB threshold) -> trips byte breaker
      await monitoredFetch('https://example.supabase.co/rest/v1/nexus_posts?select=id');
      const snapshot = getEgressCircuitBreakerSnapshot();
      expect(snapshot.isTripped).toBe(true);
      expect(snapshot.trippedReason).toBe('bytes');
      expect(snapshot.sessionBytes).toBeGreaterThan(MAX_SESSION_REST_BYTES);
    });

    it('uses a rolling 60s byte window so steady browsing across minutes does not accumulate into endless trips', async () => {
      const chunkBytes = 1_500_000; // 1.5 MB per response
      const baseFetch = vi.fn(async () =>
        new Response('{}', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(chunkBytes),
          },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);

      // 3 MB in minute 1 (below 5 MB/60s)
      await monitoredFetch('https://example.supabase.co/rest/v1/releases?select=id');
      await monitoredFetch('https://example.supabase.co/rest/v1/releases?select=id');
      expect(isEgressCircuitBreakerActive()).toBe(false);

      // Advance 61 seconds — minute 1 samples roll out of the 60s window
      vi.advanceTimersByTime(61_000);

      // Another 3 MB in minute 2 (6 MB total session, only 3 MB in window) -> does NOT trip
      await monitoredFetch('https://example.supabase.co/rest/v1/releases?select=id');
      await monitoredFetch('https://example.supabase.co/rest/v1/releases?select=id');
      expect(isEgressCircuitBreakerActive()).toBe(false);
      expect(getEgressCircuitBreakerSnapshot().sessionBytes).toBe(6_000_000);
      expect(getEgressCircuitBreakerSnapshot().bytesInWindow).toBe(3_000_000);
    });

    it('does not throw when window.fetch is defined as a non-configurable getter-only property', async () => {
      vi.resetModules();
      const fakeFetch = vi.fn();
      const fakeWin: Record<string, any> = {};
      Object.defineProperty(fakeWin, 'fetch', {
        get: () => fakeFetch,
        configurable: false,
      });
      vi.stubGlobal('window', fakeWin);

      const mod = await import('../lib/egressCircuitBreaker');
      expect(() => mod.installGlobalEgressCircuitBreaker()).not.toThrow();
    });

    it('counts each /rest/v1/ request exactly once when both global patch and getEgressMonitoredFetch are used', async () => {
      vi.resetModules();
      const rawNativeFetch = vi.fn(async () =>
        new Response(JSON.stringify([{ id: 1 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Content-Length': '100' },
        })
      );
      const fakeWin: Record<string, any> = { fetch: rawNativeFetch };
      vi.stubGlobal('window', fakeWin);

      const mod = await import('../lib/egressCircuitBreaker');
      mod.resetEgressCircuitBreaker();
      mod.installGlobalEgressCircuitBreaker();

      const clientFetch = mod.getEgressMonitoredFetch();
      expect(clientFetch).toBeDefined();
      expect(clientFetch).toBe(fakeWin.fetch);

      await clientFetch!('https://example.supabase.co/rest/v1/shows?select=id');
      await fakeWin.fetch('https://example.supabase.co/rest/v1/bands?select=id');

      const snap = mod.getEgressCircuitBreakerSnapshot();
      expect(rawNativeFetch).toHaveBeenCalledTimes(2);
      expect(snap.requestsInWindow).toBe(2);
      expect(snap.sessionRequests).toBe(2);
      expect(snap.bytesInWindow).toBe(200);
    });

    it('immediately trips a quota cooldown on exceed_cached_egress_quota and blocks subsequent retries', async () => {
      const quotaPayload = JSON.stringify({
        message:
          'Service for this project is restricted due to the following violations: exceed_cached_egress_quota. The project owner must upgrade their plan or remove spend caps to restore service.',
      });
      const baseFetch = vi.fn(async () =>
        new Response(quotaPayload, {
          status: 402,
          headers: { 'Content-Type': 'application/json' },
        })
      ) as unknown as typeof fetch;

      const monitoredFetch = createEgressMonitoredFetch(baseFetch);

      // Attempt 1 hits Supabase and detects exceed_cached_egress_quota synchronously
      const firstRes = await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
      expect(firstRes.status).toBe(402);
      expect(isEgressCircuitBreakerActive()).toBe(true);

      const snap = getEgressCircuitBreakerSnapshot();
      expect(snap.trippedReason).toBe('quota');
      expect(snap.bannerMessage).toMatch(/Supabase egress quota exceeded/i);
      expect(isSupabaseQuotaRestrictedError(quotaPayload)).toBe(true);
      expect(isCircuitBreakerOrQuotaError(quotaPayload)).toBe(true);

      // Attempt 2 is immediately short-circuited without calling baseFetch again
      const retryRes = await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
      expect(retryRes.status).toBe(429);
      expect((baseFetch as any).mock.calls.length).toBe(1);
      const retryBody = await retryRes.json();
      expect(retryBody.code).toBe('EGRESS_QUOTA_RESTRICTED');
      expect(isCircuitBreakerOrQuotaError(retryBody)).toBe(true);

      // Cooldown clears after QUOTA_RESTRICTED_COOLDOWN_MS
      vi.advanceTimersByTime(QUOTA_RESTRICTED_COOLDOWN_MS + 100);
      expect(isEgressCircuitBreakerActive()).toBe(false);
    });
  });

  describe('3. Shows Query Schema Resilience & Admin-Only Banner Gating', () => {
    it('falls back to wildcard select if SHOW_LIST_COLUMNS hits 42703 and does not cache failed empty responses', async () => {
      const { fetchCachedShowsList, invalidateSupabaseQueryCache, SHOW_LIST_COLUMNS } = await import('../lib/supabaseQueryCache');
      invalidateSupabaseQueryCache();

      expect(SHOW_LIST_COLUMNS).not.toContain('tour_id');
      expect(SHOW_LIST_COLUMNS).not.toContain('load_in_time');
      expect(SHOW_LIST_COLUMNS).not.toContain('curfew_time');
      expect(SHOW_LIST_COLUMNS).not.toContain('is_settled');
      expect(SHOW_LIST_COLUMNS).not.toContain('settled_at');

      let callCount = 0;
      const fakeClient = {
        from: () => ({
          select: (cols: string) => ({
            order: () => ({
              limit: async () => {
                callCount += 1;
                if (cols !== '*') {
                  return {
                    data: null,
                    error: { code: '42703', message: 'column shows.missing_col does not exist' },
                  };
                }
                return {
                  data: [
                    { id: 'show-1', headliner: 'Nervosa', city: 'Dallas', state_province: 'TX', date: '2027-02-05' },
                    { id: 'show-2', headliner: 'Nile', city: 'Dallas', state_province: 'TX', date: '2027-03-05' },
                  ],
                  error: null,
                };
              },
            }),
          }),
        }),
      };

      const rows = await fetchCachedShowsList(fakeClient, { limit: 500, ascending: true });
      expect(callCount).toBe(2);
      expect(rows).toHaveLength(2);
    });

    it('intercepts EGRESS_CIRCUIT_BREAKER on shows reads in wrapQueryBuilder with zero console.error and zero fallback retries', async () => {
      const { fetchCachedShowsList, invalidateSupabaseQueryCache } = await import('../lib/supabaseQueryCache');
      const { wrapQueryBuilder } = await import('../services/offlineSyncService');
      invalidateSupabaseQueryCache();

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      let callCount = 0;

      const makeBuilder = () => {
        const builder: any = {
          select: () => builder,
          order: () => builder,
          limit: () => builder,
          then: (onFulfilled: any, onRejected: any) => {
            callCount += 1;
            return Promise.resolve({
              data: null,
              error: {
                message: 'High API traffic detected — background sync paused',
                code: 'EGRESS_CIRCUIT_BREAKER',
                hint: 'Non-critical background reads paused for 30s cooldown.',
              },
            }).then(onFulfilled, onRejected);
          },
        };
        return wrapQueryBuilder(builder, 'shows');
      };

      const wrappedClient = { from: () => makeBuilder() };

      const rows = await fetchCachedShowsList(wrappedClient, { limit: 500, ascending: true });
      expect(rows).toEqual([]);
      expect(callCount).toBe(1);
      expect(errorSpy).not.toHaveBeenCalled();

      // Also verify transient Envoy upstream connect reset (delayed connect error: 111)
      callCount = 0;
      const upstreamResetClient = {
        from: () => {
          const builder: any = {
            select: () => builder,
            order: () => builder,
            limit: () => builder,
            then: (onFulfilled: any, onRejected: any) => {
              callCount += 1;
              return Promise.resolve({
                data: null,
                error: {
                  message:
                    'upstream connect error or disconnect/reset before headers. retried and the latest reset reason: remote connection failure, transport failure reason: delayed connect error: 111',
                },
              }).then(onFulfilled, onRejected);
            },
          };
          return wrapQueryBuilder(builder, 'shows');
        },
      };

      const rows2 = await fetchCachedShowsList(upstreamResetClient, { limit: 500, ascending: true });
      expect(rows2).toEqual([]);
      expect(callCount).toBe(1);
      expect(errorSpy).not.toHaveBeenCalled();

      errorSpy.mockRestore();
    });

    it('restricts admin/owner banner visibility to admin profiles while keeping throttling active', async () => {
      const { isClientAdmin } = await import('../utils/apiConfig');
      expect(isClientAdmin(null)).toBe(false);
      expect(isClientAdmin({ id: 'fan-1', email: 'fan@example.com', account_type: 'fan' })).toBe(false);
      expect(isClientAdmin({ id: 'band-1', email: 'band@example.com', account_type: 'band' })).toBe(false);
      expect(isClientAdmin({ id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80', email: 'goregrindsickness@gmail.com' })).toBe(true);
      expect(isClientAdmin({ id: 'admin-2', email: 'mod@nexus.com', is_admin: true })).toBe(true);
    });
  });

  describe('4. Explicit Column Projections & Schema-Safe Fallback', () => {
    it('exports explicit column projections without wildcards for offers, tickets, beacons, flights, and unlock', async () => {
      const projections = await import('../lib/queryProjections');
      const lists = [
        projections.EVENT_TICKET_COLUMNS,
        projections.EVENT_TICKET_CORE_COLUMNS,
        projections.BOOKING_OFFER_COLUMNS,
        projections.BOOKING_OFFER_CORE_COLUMNS,
        projections.ROUTING_BEACON_COLUMNS,
        projections.ROUTING_BEACON_CORE_COLUMNS,
        projections.FLIGHT_LIST_COLUMNS,
        projections.FLIGHT_LIST_CORE_COLUMNS,
        projections.PROFILE_UNLOCK_COLUMNS,
      ];
      for (const cols of lists) {
        expect(typeof cols).toBe('string');
        expect(cols.length).toBeGreaterThan(10);
        expect(cols).not.toContain('*');
      }
      expect(projections.PROFILE_UNLOCK_COLUMNS).toContain('pin');
      expect(projections.PROFILE_UNLOCK_COLUMNS).toContain('password');
    });

    it('falls back to core projection only on missing-column schema errors, not quota/RLS errors', async () => {
      const { runProjectedQuery } = await import('../lib/queryProjections');
      const seenCols: string[] = [];

      // Case 1: Missing column 42703 -> retries once with fallbackColumns
      const res1 = await runProjectedQuery(
        async (cols) => {
          seenCols.push(cols);
          if (cols === 'id, extra_col') {
            return { data: null, error: { code: '42703', message: 'column extra_col does not exist' } };
          }
          return { data: [{ id: '1' }], error: null };
        },
        'id, extra_col',
        'id'
      );
      expect(seenCols).toEqual(['id, extra_col', 'id']);
      expect(res1.error).toBeNull();
      expect(res1.data).toEqual([{ id: '1' }]);

      // Case 2: Non-schema error (e.g. quota restriction) -> does NOT retry
      seenCols.length = 0;
      const res2 = await runProjectedQuery(
        async (cols) => {
          seenCols.push(cols);
          return { data: null, error: { code: '402', message: 'exceed_cached_egress_quota' } };
        },
        'id, extra_col',
        'id'
      );
      expect(seenCols).toEqual(['id, extra_col']);
      expect(res2.error?.message).toBe('exceed_cached_egress_quota');
    });
  });
});
