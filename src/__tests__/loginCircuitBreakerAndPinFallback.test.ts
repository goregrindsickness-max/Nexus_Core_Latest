import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  MAX_REST_REQUESTS_PER_WINDOW,
  createEgressMonitoredFetch,
  isEgressCircuitBreakerActive,
  resetEgressCircuitBreaker,
} from '../lib/egressCircuitBreaker';
import {
  getAuthUnavailableMessage,
  isAuthServiceUnavailableError,
  isPinOrPasswordMatch,
  resolveUnlockProfileFromSupabaseOrFallback,
  withCriticalEgressHeader,
} from '../components/auth/unlockHelper';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function createMockProfilesSupabase(params: {
  profileResult: { data: any; error: any };
  signInResult?: { data: any; error: any };
  onHeader?: (name: string, value: string) => void;
}) {
  const queryBuilder: any = {
    select: () => queryBuilder,
    ilike: () => queryBuilder,
    limit: () => queryBuilder,
    setHeader: vi.fn((name: string, value: string) => {
      params.onHeader?.(name, value);
      return queryBuilder;
    }),
    maybeSingle: vi.fn(async () => params.profileResult),
  };

  return {
    from: vi.fn(() => queryBuilder),
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      signOut: vi.fn(async () => ({ error: null })),
      signInWithPassword: vi.fn(
        async () => params.signInResult ?? { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } }
      ),
    },
    _queryBuilder: queryBuilder,
  };
}

describe('LoginView Circuit-Breaker Bypass & Blackout/PIN Fallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T16:00:00Z'));
    localStorage.clear();
    resetEgressCircuitBreaker();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetEgressCircuitBreaker();
  });

  it('bypasses active egress circuit breaker when x-nexus-critical: true is passed via Headers, case-insensitive object, tuple array, or Request', async () => {
    const baseFetch = vi.fn(async () =>
      new Response(JSON.stringify([{ id: 'u1' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const monitoredFetch = createEgressMonitoredFetch(baseFetch);

    // Trip the burst circuit breaker
    for (let i = 0; i < MAX_REST_REQUESTS_PER_WINDOW + 1; i++) {
      await monitoredFetch('https://example.supabase.co/rest/v1/shows?select=id');
    }
    expect(isEgressCircuitBreakerActive()).toBe(true);
    const callsAtTrip = (baseFetch as any).mock.calls.length;

    // Non-critical GET stays blocked with 429
    const blockedRes = await monitoredFetch('https://example.supabase.co/rest/v1/profiles?select=id');
    expect(blockedRes.status).toBe(429);
    expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip);

    // 1. Headers instance
    const resHeaders = await monitoredFetch('https://example.supabase.co/rest/v1/profiles?select=id', {
      headers: new Headers({ 'x-nexus-critical': 'true' }),
    });
    expect(resHeaders.status).toBe(200);

    // 2. Mixed-case plain object
    const resObj = await monitoredFetch('https://example.supabase.co/rest/v1/profiles?select=id', {
      headers: { 'X-Nexus-Critical': 'true' },
    });
    expect(resObj.status).toBe(200);

    // 3. Tuple array
    const resTuple = await monitoredFetch('https://example.supabase.co/rest/v1/profiles?select=id', {
      headers: [['X-Nexus-Critical', 'true']],
    });
    expect(resTuple.status).toBe(200);

    // 4. Request object carrying header
    const req = new Request('https://example.supabase.co/rest/v1/profiles?select=id', {
      headers: { 'x-nexus-critical': 'true' },
    });
    const resReq = await monitoredFetch(req);
    expect(resReq.status).toBe(200);

    expect((baseFetch as any).mock.calls.length).toBe(callsAtTrip + 4);
  });

  it('attaches x-nexus-critical: true via withCriticalEgressHeader and wires it into LoginView', () => {
    const spy = vi.fn().mockReturnThis();
    const builder = { setHeader: spy };
    withCriticalEgressHeader(builder);
    expect(spy).toHaveBeenCalledWith('x-nexus-critical', 'true');

    // Graceful no-op when query builder lacks setHeader
    const plain = { ok: true };
    expect(withCriticalEgressHeader(plain)).toBe(plain);

    const loginSrc = readSource('src/components/LoginView.tsx');
    expect(loginSrc).toContain('resolveUnlockProfileFromSupabaseOrFallback');
    expect(loginSrc).toContain('withCriticalEgressHeader(');
  });

  it('distinguishes circuit-breaker / quota blackout / network errors from real invalid credentials', () => {
    expect(isAuthServiceUnavailableError({ code: 'EGRESS_CIRCUIT_BREAKER', status: 429 })).toBe(true);
    expect(isAuthServiceUnavailableError({ code: 'EGRESS_QUOTA_RESTRICTED', status: 429 })).toBe(true);
    expect(isAuthServiceUnavailableError({ status: 402, message: 'exceed_cached_egress_quota' })).toBe(true);
    expect(isAuthServiceUnavailableError({ message: 'Failed to fetch' })).toBe(true);
    expect(isAuthServiceUnavailableError({ status: 503, message: 'Service Unavailable' })).toBe(true);
    expect(isAuthServiceUnavailableError({ status: 400, message: 'Invalid login credentials' })).toBe(false);

    expect(getAuthUnavailableMessage({ code: 'EGRESS_QUOTA_RESTRICTED' })).toMatch(/egress quota blackout/i);
    expect(getAuthUnavailableMessage({ code: 'EGRESS_CIRCUIT_BREAKER' })).toMatch(/temporarily unavailable/i);
    expect(getAuthUnavailableMessage({ code: 'EGRESS_QUOTA_RESTRICTED' })).not.toMatch(/Invalid credentials/i);
  });

  it('falls back cleanly to cached local profile PIN unlock during an egress blackout (including 4-to-6-digit padding & case-insensitive email)', async () => {
    const cachedProfile = {
      id: 'd89ba094-d209-484c-aaa9-8312ba11b496',
      email: '123@abc.com',
      full_name: 'James McRuff',
      pin: '1234',
      active_workspace: 'fan_only',
    };
    localStorage.setItem('nexus_core_user_profile', JSON.stringify(cachedProfile));

    const headerSpy = vi.fn();
    const sb = createMockProfilesSupabase({
      profileResult: {
        data: null,
        error: {
          code: 'EGRESS_QUOTA_RESTRICTED',
          status: 429,
          message: 'Supabase egress quota exceeded',
        },
      },
      onHeader: headerSpy,
    });

    const result = await resolveUnlockProfileFromSupabaseOrFallback({
      supabase: sb,
      cleanEmail: '123@abc.com',
      enteredPin: '123400',
      currentUserProfile: undefined,
      isOnline: true,
    });

    expect(headerSpy).toHaveBeenCalledWith('x-nexus-critical', 'true');
    expect(result.mode).toBe('cached_pin');
    expect(result.data.id).toBe(cachedProfile.id);
    expect(isPinOrPasswordMatch(cachedProfile, '1234')).toBe(true);
    expect(isPinOrPasswordMatch(cachedProfile, '123400')).toBe(true);
    expect(isPinOrPasswordMatch(cachedProfile, '999999')).toBe(false);
  });

  it('surfaces accurate blackout error instead of "Invalid credentials or account not found." when no cached profile matches', async () => {
    const sb = createMockProfilesSupabase({
      profileResult: {
        data: null,
        error: {
          status: 402,
          message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.',
        },
      },
    });

    await expect(
      resolveUnlockProfileFromSupabaseOrFallback({
        supabase: sb,
        cleanEmail: 'newuser@abc.com',
        enteredPin: '123456',
        currentUserProfile: undefined,
        isOnline: true,
      })
    ).rejects.toThrow(/egress quota blackout/i);

    const sb429 = createMockProfilesSupabase({
      profileResult: {
        data: null,
        error: {
          code: 'EGRESS_CIRCUIT_BREAKER',
          status: 429,
          message: 'High API traffic detected — background sync paused',
        },
      },
    });

    await expect(
      resolveUnlockProfileFromSupabaseOrFallback({
        supabase: sb429,
        cleanEmail: 'newuser@abc.com',
        enteredPin: '123456',
        currentUserProfile: undefined,
        isOnline: true,
      })
    ).rejects.toThrow(/temporarily unavailable/i);
  });

  it('preserves Supabase-first signInWithPassword JWT auth when /rest/v1/profiles is throttled but /auth/v1/ is reachable', async () => {
    const liveSession = {
      access_token: 'live-jwt-token',
      user: {
        id: 'd89ba094-d209-484c-aaa9-8312ba11b496',
        email: '123@abc.com',
        user_metadata: { full_name: 'James McRuff', account_type: 'fan' },
      },
    };
    const sb = createMockProfilesSupabase({
      profileResult: {
        data: null,
        error: { code: 'EGRESS_CIRCUIT_BREAKER', status: 429, message: 'Paused' },
      },
      signInResult: { data: { session: liveSession, user: liveSession.user }, error: null },
    });

    const result = await resolveUnlockProfileFromSupabaseOrFallback({
      supabase: sb,
      cleanEmail: '123@abc.com',
      enteredPin: 'RealPassword123!',
      currentUserProfile: undefined,
      isOnline: true,
    });

    expect(sb.auth.signInWithPassword).toHaveBeenCalledWith({
      email: '123@abc.com',
      password: 'RealPassword123!',
    });
    expect(result.mode).toBe('auth_only');
    expect(result.establishedSession).toBe(liveSession);
    expect(result.data.id).toBe(liveSession.user.id);
    expect(result.data.full_name).toBe('James McRuff');
  });

  it('still returns "Invalid credentials or account not found." when lookup succeeds with no matching profile', async () => {
    const sb = createMockProfilesSupabase({
      profileResult: { data: null, error: null },
    });

    await expect(
      resolveUnlockProfileFromSupabaseOrFallback({
        supabase: sb,
        cleanEmail: 'missing@abc.com',
        enteredPin: '123456',
        currentUserProfile: undefined,
        isOnline: true,
      })
    ).rejects.toThrow('Invalid credentials or account not found.');
  });
});
