/**
 * Session Egress & Request Burst Circuit-Breaker
 *
 * - Tracks rolling /rest/v1/ request timestamps (60-second window) and cumulative
 *   estimated PostgREST response byte volume in sessionStorage.
 * - Trips a temporary 30-second cooldown flag on non-critical background fetches if:
 *   1. More than 120 Supabase REST requests are fired within any 60-second window, OR
 *   2. More than 5 MB of PostgREST JSON is transferred in a single session.
 * - Emits reactive events so the UI can display a subtle dismissible warning banner.
 */

export const EGRESS_BREAKER_STORAGE_KEY = 'nexus_rest_egress_breaker_v1';
export const EGRESS_BREAKER_SCHEMA_VERSION = 2;
export const REST_REQUEST_WINDOW_MS = 60_000;
export const REST_BYTE_WINDOW_MS = 60_000;
export const MAX_REST_REQUESTS_PER_WINDOW = 120;
export const MAX_SESSION_REST_BYTES = 5 * 1024 * 1024; // 5 MB within rolling 60s window
export const CIRCUIT_BREAKER_COOLDOWN_MS = 30_000; // 30s
export const QUOTA_RESTRICTED_COOLDOWN_MS = 120_000; // 2m when Supabase project hits egress quota restriction
export const BANNER_DISMISS_SUPPRESS_MS = 10 * 60_000; // 10m quiet period after manual dismiss

export type EgressTripReason = 'burst' | 'bytes' | 'quota' | null;

export interface EgressByteSample {
  ts: number;
  bytes: number;
}

export interface EgressBreakerStoredState {
  schemaVersion: number;
  timestamps: number[];
  byteSamples: EgressByteSample[];
  sessionBytes: number;
  sessionRequests: number;
  nextByteTripAt: number;
  cooldownUntil: number;
  windowResetAt: number;
  trippedReason: EgressTripReason;
  lastTripAt: number;
  bannerDismissedForTripAt: number;
  bannerDismissedAt: number;
}

export interface EgressBreakerSnapshot {
  isTripped: boolean;
  showBanner: boolean;
  cooldownRemainingMs: number;
  trippedReason: EgressTripReason;
  requestsInWindow: number;
  bytesInWindow: number;
  sessionBytes: number;
  sessionRequests: number;
  bannerMessage: string;
}

const DEFAULT_BANNER_MESSAGE = 'High API traffic detected — background sync paused';
const QUOTA_BANNER_MESSAGE = 'Supabase egress quota exceeded — showing cached data';

export function isSupabaseQuotaRestrictedError(errOrText: unknown): boolean {
  if (!errOrText) return false;
  let text = '';
  if (typeof errOrText === 'string') {
    text = errOrText;
  } else if (typeof errOrText === 'object') {
    try {
      text = JSON.stringify(errOrText);
    } catch {
      text = String(errOrText);
    }
  } else {
    text = String(errOrText);
  }
  const lower = text.toLowerCase();
  return (
    lower.includes('exceed_cached_egress_quota') ||
    lower.includes('exceed_egress_quota') ||
    lower.includes('service for this project is restricted') ||
    lower.includes('egress_quota_restricted') ||
    lower.includes('supabase egress quota exceeded')
  );
}

export function isCircuitBreakerOrQuotaError(errOrText: unknown): boolean {
  if (isSupabaseQuotaRestrictedError(errOrText)) return true;
  if (!errOrText) return false;
  let text = '';
  if (typeof errOrText === 'string') {
    text = errOrText;
  } else if (typeof errOrText === 'object') {
    try {
      text = JSON.stringify(errOrText);
    } catch {
      text = String(errOrText);
    }
  } else {
    text = String(errOrText);
  }
  const lower = text.toLowerCase();
  return (
    lower.includes('egress_circuit_breaker') ||
    lower.includes('high api traffic detected')
  );
}

let memoryState: EgressBreakerStoredState = createDefaultState();
const listeners = new Set<(snapshot: EgressBreakerSnapshot) => void>();
let cooldownExpiryTimer: ReturnType<typeof setTimeout> | null = null;
let fetchPatchInstalled = false;
let installedMonitoredFetch: typeof fetch | null = null;

function createDefaultState(): EgressBreakerStoredState {
  return {
    schemaVersion: EGRESS_BREAKER_SCHEMA_VERSION,
    timestamps: [],
    byteSamples: [],
    sessionBytes: 0,
    sessionRequests: 0,
    nextByteTripAt: MAX_SESSION_REST_BYTES,
    cooldownUntil: 0,
    windowResetAt: 0,
    trippedReason: null,
    lastTripAt: 0,
    bannerDismissedForTripAt: 0,
    bannerDismissedAt: 0,
  };
}

function getSafeSessionStorage(): Storage | null {
  if (typeof window !== 'undefined') {
    try {
      if (window.sessionStorage) return window.sessionStorage;
    } catch {}
  }
  if (typeof globalThis !== 'undefined') {
    try {
      if ((globalThis as any).sessionStorage) return (globalThis as any).sessionStorage;
    } catch {}
  }
  return null;
}

function pruneStateWindows(state: EgressBreakerStoredState, now: number): EgressBreakerStoredState {
  const effectiveResetFloor = state.windowResetAt > 0 && now >= state.windowResetAt ? state.windowResetAt : 0;
  if (effectiveResetFloor > 0) {
    state.windowResetAt = 0;
  }

  const reqCutoff = Math.max(now - REST_REQUEST_WINDOW_MS, effectiveResetFloor);
  state.timestamps = state.timestamps.filter((t) => typeof t === 'number' && t >= reqCutoff);

  const byteCutoff = Math.max(now - REST_BYTE_WINDOW_MS, effectiveResetFloor);
  state.byteSamples = state.byteSamples.filter(
    (s) => s && typeof s.ts === 'number' && typeof s.bytes === 'number' && s.ts >= byteCutoff
  );

  if (state.cooldownUntil <= now) {
    state.cooldownUntil = 0;
    state.trippedReason = null;
  }

  return state;
}

function readState(now: number = Date.now()): EgressBreakerStoredState {
  const storage = getSafeSessionStorage();
  if (storage) {
    try {
      const raw = storage.getItem(EGRESS_BREAKER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          // Reset legacy v1 state so stale lifetime byte totals don't keep tripping
          if (parsed.schemaVersion !== EGRESS_BREAKER_SCHEMA_VERSION) {
            const migrated = createDefaultState();
            memoryState = migrated;
            storage.setItem(EGRESS_BREAKER_STORAGE_KEY, JSON.stringify(migrated));
            return memoryState;
          }

          const cooldownUntil =
            typeof parsed.cooldownUntil === 'number' ? parsed.cooldownUntil : 0;

          memoryState = pruneStateWindows(
            {
              schemaVersion: EGRESS_BREAKER_SCHEMA_VERSION,
              timestamps: Array.isArray(parsed.timestamps) ? parsed.timestamps : [],
              byteSamples: Array.isArray(parsed.byteSamples) ? parsed.byteSamples : [],
              sessionBytes:
                typeof parsed.sessionBytes === 'number' && parsed.sessionBytes >= 0
                  ? parsed.sessionBytes
                  : 0,
              sessionRequests:
                typeof parsed.sessionRequests === 'number' && parsed.sessionRequests >= 0
                  ? parsed.sessionRequests
                  : 0,
              nextByteTripAt:
                typeof parsed.nextByteTripAt === 'number' &&
                parsed.nextByteTripAt >= MAX_SESSION_REST_BYTES
                  ? parsed.nextByteTripAt
                  : MAX_SESSION_REST_BYTES,
              cooldownUntil,
              windowResetAt:
                typeof parsed.windowResetAt === 'number' ? parsed.windowResetAt : 0,
              trippedReason: cooldownUntil > now ? parsed.trippedReason || null : null,
              lastTripAt: typeof parsed.lastTripAt === 'number' ? parsed.lastTripAt : 0,
              bannerDismissedForTripAt:
                typeof parsed.bannerDismissedForTripAt === 'number'
                  ? parsed.bannerDismissedForTripAt
                  : 0,
              bannerDismissedAt:
                typeof parsed.bannerDismissedAt === 'number' ? parsed.bannerDismissedAt : 0,
            },
            now
          );
          return memoryState;
        }
      }
    } catch {
      // Fallback to in-memory state if JSON/storage fails
    }
  }

  return pruneStateWindows(memoryState, now);
}

function writeState(state: EgressBreakerStoredState): void {
  memoryState = state;
  const storage = getSafeSessionStorage();
  if (storage) {
    try {
      storage.setItem(EGRESS_BREAKER_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }
}

function scheduleCooldownExpiryCheck(cooldownUntil: number): void {
  if (cooldownExpiryTimer) {
    clearTimeout(cooldownExpiryTimer);
    cooldownExpiryTimer = null;
  }
  const delay = Math.max(0, cooldownUntil - Date.now()) + 50;
  cooldownExpiryTimer = setTimeout(() => {
    cooldownExpiryTimer = null;
    const now = Date.now();
    const current = readState(now);
    if (current.cooldownUntil === 0) {
      writeState(current);
      notifyListeners(buildSnapshot(current, now));
    }
  }, delay);
}

function sumByteSamples(samples: EgressByteSample[]): number {
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    total += samples[i].bytes;
  }
  return total;
}

function buildSnapshot(
  state: EgressBreakerStoredState,
  now: number = Date.now()
): EgressBreakerSnapshot {
  const cooldownRemainingMs = Math.max(0, state.cooldownUntil - now);
  const isTripped = cooldownRemainingMs > 0;
  const dismissedRecently =
    state.bannerDismissedAt > 0 && now - state.bannerDismissedAt < BANNER_DISMISS_SUPPRESS_MS;
  const showBanner =
    isTripped &&
    state.lastTripAt > 0 &&
    state.bannerDismissedForTripAt !== state.lastTripAt &&
    !dismissedRecently;

  const effectiveReason = isTripped ? state.trippedReason : null;
  const bannerMessage =
    effectiveReason === 'quota' ? QUOTA_BANNER_MESSAGE : DEFAULT_BANNER_MESSAGE;

  return {
    isTripped,
    showBanner,
    cooldownRemainingMs,
    trippedReason: effectiveReason,
    requestsInWindow: state.timestamps.length,
    bytesInWindow: sumByteSamples(state.byteSamples),
    sessionBytes: state.sessionBytes,
    sessionRequests: state.sessionRequests,
    bannerMessage,
  };
}

function notifyListeners(snapshot: EgressBreakerSnapshot): void {
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });

  if (typeof window !== 'undefined') {
    try {
      const EventCtor =
        typeof CustomEvent === 'function' ? CustomEvent : (window as any).CustomEvent;
      if (typeof EventCtor === 'function' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
          new EventCtor('nexus_egress_breaker_changed', { detail: snapshot })
        );
      }
    } catch {}
  }
}

export function getEgressCircuitBreakerSnapshot(): EgressBreakerSnapshot {
  const now = Date.now();
  const state = readState(now);
  return buildSnapshot(state, now);
}

export function isEgressCircuitBreakerActive(): boolean {
  const now = Date.now();
  const state = readState(now);
  return state.cooldownUntil > now;
}

export function subscribeEgressCircuitBreaker(
  listener: (snapshot: EgressBreakerSnapshot) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissEgressCircuitBreakerBanner(): void {
  const now = Date.now();
  const state = readState(now);
  state.bannerDismissedForTripAt = state.lastTripAt || now;
  state.bannerDismissedAt = now;
  writeState(state);
  notifyListeners(buildSnapshot(state, now));
}

export function resetEgressCircuitBreaker(): void {
  if (cooldownExpiryTimer) {
    clearTimeout(cooldownExpiryTimer);
    cooldownExpiryTimer = null;
  }
  const fresh = createDefaultState();
  writeState(fresh);
  notifyListeners(buildSnapshot(fresh, Date.now()));
}

function tripCooldown(
  state: EgressBreakerStoredState,
  reason: 'burst' | 'bytes' | 'quota',
  now: number
): void {
  const durationMs =
    reason === 'quota' ? QUOTA_RESTRICTED_COOLDOWN_MS : CIRCUIT_BREAKER_COOLDOWN_MS;
  const wasAlreadyTripped = state.cooldownUntil > now;
  const prevReason = state.trippedReason;
  state.cooldownUntil = Math.max(state.cooldownUntil, now + durationMs);
  state.windowResetAt = state.cooldownUntil;
  state.trippedReason = reason;

  if (!wasAlreadyTripped || (reason === 'quota' && prevReason !== 'quota')) {
    state.lastTripAt = now;
    console.warn(
      `[EgressCircuitBreaker] Tripped (${reason}) — pausing non-critical background sync for ${durationMs / 1000}s.`,
      {
        requestsInWindow: state.timestamps.length,
        bytesInWindow: sumByteSamples(state.byteSamples),
        sessionBytes: state.sessionBytes,
      }
    );
  }

  scheduleCooldownExpiryCheck(state.cooldownUntil);
}

export function tripEgressQuotaCooldown(now: number = Date.now()): EgressBreakerSnapshot {
  const state = readState(now);
  const previouslyTripped = state.cooldownUntil > now;
  const prevReason = state.trippedReason;
  tripCooldown(state, 'quota', now);
  writeState(state);
  const snapshot = buildSnapshot(state, now);
  if (!previouslyTripped || prevReason !== 'quota') {
    notifyListeners(snapshot);
  }
  return snapshot;
}

export function recordRestRequest(now: number = Date.now()): EgressBreakerSnapshot {
  const state = readState(now);
  state.timestamps.push(now);
  state.sessionRequests += 1;

  const previouslyTripped = state.cooldownUntil > now;
  if (state.timestamps.length > MAX_REST_REQUESTS_PER_WINDOW) {
    tripCooldown(state, 'burst', now);
  }

  writeState(state);
  const snapshot = buildSnapshot(state, now);
  if (!previouslyTripped && snapshot.isTripped) {
    notifyListeners(snapshot);
  }
  return snapshot;
}

export function recordRestResponseBytes(
  byteCount: number,
  now: number = Date.now()
): EgressBreakerSnapshot {
  if (!Number.isFinite(byteCount) || byteCount <= 0) {
    return getEgressCircuitBreakerSnapshot();
  }

  const state = readState(now);
  const previouslyTripped = state.cooldownUntil > now;
  const roundedBytes = Math.round(byteCount);
  state.sessionBytes += roundedBytes;

  const bucketTs = Math.floor(now / 1000) * 1000;
  const lastSample = state.byteSamples[state.byteSamples.length - 1];
  if (lastSample && lastSample.ts === bucketTs) {
    lastSample.bytes += roundedBytes;
  } else {
    state.byteSamples.push({ ts: bucketTs, bytes: roundedBytes });
  }

  const windowBytes = sumByteSamples(state.byteSamples);
  if (windowBytes > MAX_SESSION_REST_BYTES) {
    tripCooldown(state, 'bytes', now);
  }

  writeState(state);
  const snapshot = buildSnapshot(state, now);
  if (!previouslyTripped && snapshot.isTripped) {
    notifyListeners(snapshot);
  }
  return snapshot;
}

export function isSupabaseRestRequestUrl(input: RequestInfo | URL): boolean {
  let url = '';
  if (typeof input === 'string') {
    url = input;
  } else if (typeof URL !== 'undefined' && input instanceof URL) {
    url = input.href;
  } else if (input && typeof input === 'object' && 'url' in input && typeof input.url === 'string') {
    url = input.url;
  }
  return url.includes('/rest/v1/');
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  const method =
    init?.method ||
    (input && typeof input === 'object' && 'method' in input && typeof input.method === 'string'
      ? input.method
      : 'GET');
  return String(method || 'GET').toUpperCase();
}

function createCircuitBreakerBlockedResponse(reason: EgressTripReason = null): Response {
  const isQuota = reason === 'quota';
  const payload = JSON.stringify({
    message: isQuota ? QUOTA_BANNER_MESSAGE : DEFAULT_BANNER_MESSAGE,
    code: isQuota ? 'EGRESS_QUOTA_RESTRICTED' : 'EGRESS_CIRCUIT_BREAKER',
    hint: isQuota
      ? 'Supabase egress quota exceeded — non-critical background reads paused.'
      : 'Non-critical background reads paused for 30s cooldown.',
  });
  if (typeof Response === 'function') {
    return new Response(payload, {
      status: 429,
      statusText: 'Too Many Requests',
      headers: {
        'Content-Type': 'application/json',
        'X-Nexus-Circuit-Breaker': isQuota ? 'quota-paused' : 'paused',
      },
    });
  }
  return {
    ok: false,
    status: 429,
    statusText: 'Too Many Requests',
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: async () => JSON.parse(payload),
    text: async () => payload,
    clone: () => createCircuitBreakerBlockedResponse(reason),
  } as unknown as Response;
}

function readHeaderValueCaseInsensitive(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name);
  }
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      if (String(k).toLowerCase() === target) {
        return String(v);
      }
    }
    return null;
  }
  if (typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers as Record<string, string>)) {
      if (k.toLowerCase() === target) {
        return String(v);
      }
    }
  }
  return null;
}

function hasCriticalEgressHeader(input: RequestInfo | URL, init?: RequestInit): boolean {
  const fromInit = readHeaderValueCaseInsensitive(init?.headers, 'x-nexus-critical');
  if (fromInit && fromInit.trim().toLowerCase() === 'true') {
    return true;
  }
  if (input && typeof input === 'object' && 'headers' in input && (input as Request).headers) {
    const fromInput = readHeaderValueCaseInsensitive((input as Request).headers, 'x-nexus-critical');
    if (fromInput && fromInput.trim().toLowerCase() === 'true') {
      return true;
    }
  }
  return false;
}

/**
 * Wraps a fetch implementation to monitor /rest/v1/ request bursts and byte egress,
 * pausing non-critical background GET/HEAD reads during cooldown or Supabase quota restriction.
 */
export function createEgressMonitoredFetch(baseFetch: typeof fetch): typeof fetch {
  if ((baseFetch as any)?.__nexusEgressMonitored) {
    return baseFetch;
  }

  const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!isSupabaseRestRequestUrl(input)) {
      return baseFetch(input, init);
    }

    const method = getRequestMethod(input, init);
    const isReadRequest = method === 'GET' || method === 'HEAD';
    const isCriticalOverride = hasCriticalEgressHeader(input, init);

    // If cooldown is already active, short-circuit non-critical background reads immediately
    if (isReadRequest && !isCriticalOverride && isEgressCircuitBreakerActive()) {
      return createCircuitBreakerBlockedResponse(getEgressCircuitBreakerSnapshot().trippedReason);
    }

    const snapshot = recordRestRequest();
    if (isReadRequest && !isCriticalOverride && snapshot.isTripped) {
      return createCircuitBreakerBlockedResponse(snapshot.trippedReason);
    }

    const response = await baseFetch(input, init);

    // Detect Supabase project egress quota restriction synchronously before returning
    // so retry loops immediately short-circuit on attempt #1 instead of hammering the API.
    let inspectedErrorBody: string | null = null;
    if (response && !response.ok && typeof response.clone === 'function') {
      try {
        inspectedErrorBody = await response.clone().text();
        if (inspectedErrorBody && isSupabaseQuotaRestrictedError(inspectedErrorBody)) {
          tripEgressQuotaCooldown();
        }
      } catch {
        // Ignore clone/read errors on non-OK responses
      }
    }

    try {
      const contentLengthHeader = response?.headers?.get?.('content-length');
      const parsedLength = contentLengthHeader ? parseInt(contentLengthHeader, 10) : NaN;
      if (Number.isFinite(parsedLength) && parsedLength > 0) {
        recordRestResponseBytes(parsedLength);
      } else if (inspectedErrorBody !== null) {
        if (inspectedErrorBody) {
          const bytes =
            typeof TextEncoder !== 'undefined'
              ? new TextEncoder().encode(inspectedErrorBody).length
              : inspectedErrorBody.length;
          recordRestResponseBytes(bytes);
        }
      } else if (response && typeof response.clone === 'function') {
        const cloned = response.clone();
        cloned
          .text()
          .then((bodyText) => {
            if (bodyText) {
              const bytes =
                typeof TextEncoder !== 'undefined'
                  ? new TextEncoder().encode(bodyText).length
                  : bodyText.length;
              recordRestResponseBytes(bytes);
            }
          })
          .catch(() => {});
      }
    } catch {
      // Never let response size estimation break a real fetch
    }

    return response;
  };

  (wrappedFetch as any).__nexusEgressMonitored = true;
  return wrappedFetch;
}

function tryAssignMonitoredFetch(target: any, monitoredFetch: typeof fetch): boolean {
  if (!target) return false;
  try {
    const desc = Object.getOwnPropertyDescriptor(target, 'fetch');
    if (desc) {
      if (desc.writable) {
        target.fetch = monitoredFetch;
        return true;
      }
      if (desc.configurable) {
        Object.defineProperty(target, 'fetch', {
          value: monitoredFetch,
          writable: true,
          configurable: true,
        });
        return true;
      }
      return false;
    }

    // Inherited getter-only property (e.g. Window.prototype) -> define own data property if extensible
    Object.defineProperty(target, 'fetch', {
      value: monitoredFetch,
      writable: true,
      configurable: true,
    });
    return true;
  } catch {
    try {
      target.fetch = monitoredFetch;
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Installs the /rest/v1/ egress circuit-breaker onto globalThis.fetch once.
 * Gracefully no-ops if the host Window exposes a non-configurable getter-only fetch
 * (Supabase clients also receive monitoredFetch directly via createClient global.fetch).
 */
export function installGlobalEgressCircuitBreaker(): void {
  if (fetchPatchInstalled) return;
  fetchPatchInstalled = true;

  try {
    const target: any = typeof window !== 'undefined' ? window : globalThis;
    if (!target || typeof target.fetch !== 'function') return;
    if ((target.fetch as any).__nexusEgressMonitored) {
      installedMonitoredFetch = target.fetch;
      return;
    }

    const originalFetch = target.fetch.bind(target);
    const monitoredFetch = createEgressMonitoredFetch(originalFetch);
    installedMonitoredFetch = monitoredFetch;
    tryAssignMonitoredFetch(target, monitoredFetch);

    if (
      typeof globalThis !== 'undefined' &&
      globalThis !== target &&
      typeof globalThis.fetch === 'function' &&
      !(globalThis.fetch as any).__nexusEgressMonitored
    ) {
      tryAssignMonitoredFetch(globalThis, monitoredFetch);
    }
  } catch {
    // Non-fatal: Supabase clients still wrap fetch directly via getEgressMonitoredFetch
  }
}

/**
 * Returns the single shared egress-monitored fetch function wrapping the raw native fetch.
 * Prevents double-wrapping (and 2x double-counting) when globalThis.fetch is already patched.
 */
export function getEgressMonitoredFetch(): typeof fetch | undefined {
  installGlobalEgressCircuitBreaker();
  if (installedMonitoredFetch) {
    return installedMonitoredFetch;
  }
  if (typeof fetch !== 'function') return undefined;
  if ((fetch as any).__nexusEgressMonitored) {
    installedMonitoredFetch = fetch;
    return fetch;
  }
  installedMonitoredFetch = createEgressMonitoredFetch(fetch.bind(globalThis));
  return installedMonitoredFetch;
}

// Auto-install on module import in browser environments
if (typeof window !== 'undefined') {
  installGlobalEgressCircuitBreaker();
}
