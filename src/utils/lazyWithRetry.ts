import React from 'react';

export const CHUNK_RELOAD_GUARD_KEY = 'nexus_chunk_reload_attempted';
export const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
export const CHUNK_RETRY_DELAY_MS = 400;

const CHUNK_ERROR_PATTERNS: RegExp[] = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /chunkloaderror/i,
  /loading chunk [\w-]+ failed/i,
  /loading css chunk [\w-]+ failed/i,
  /unable to preload css/i,
  /expected a javascript(?:-or-wasm)? module script/i,
];

/**
 * Returns true when an error represents a stale Vite/ESM dynamic import or chunk-load failure.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;

  if (typeof error === 'object') {
    const errObj = error as { name?: unknown; message?: unknown };
    if (typeof errObj.name === 'string' && /chunkloaderror/i.test(errObj.name)) {
      return true;
    }
    if (typeof errObj.message === 'string') {
      if (CHUNK_ERROR_PATTERNS.some((re) => re.test(errObj.message as string))) {
        return true;
      }
    }
  }

  const text = typeof error === 'string' ? error : String(error);
  return CHUNK_ERROR_PATTERNS.some((re) => re.test(text));
}

/**
 * Checks whether a single-shot chunk reload is permitted (not within the 15s cooldown window).
 */
export function canAttemptChunkReload(now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
    if (!raw) return true;
    const lastAttempt = Number(raw);
    if (!Number.isFinite(lastAttempt)) return true;
    return now - lastAttempt >= CHUNK_RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function markChunkReloadAttempted(now: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
  } catch {
    // Ignore restricted sessionStorage environments
  }
}

export function isCapacitorNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as any).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return true;
    }
    const proto = window.location?.protocol || '';
    const origin = window.location?.origin || '';
    const port = window.location?.port || '';
    return (
      proto === 'capacitor:' ||
      proto === 'ionic:' ||
      proto === 'file:' ||
      ((origin === 'https://localhost' || origin === 'http://localhost') && !port)
    );
  } catch {
    return false;
  }
}

export function extractChunkErrorDetails(error: unknown): {
  message: string;
  failingUrl?: string;
} {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && typeof (error as any).message === 'string'
      ? (error as any).message
      : String(error ?? 'Unknown chunk load error');

  const urlMatch = message.match(/(?:https?:\/\/[^\s"'()]+|\/assets\/[^\s"'()]+)/i);
  return {
    message,
    failingUrl: urlMatch ? urlMatch[0] : undefined,
  };
}

export function isDevPreviewRuntime(): boolean {
  if (typeof window === 'undefined' || isCapacitorNativeRuntime()) return false;
  try {
    const host = (window.location?.hostname || '').toLowerCase();
    return (
      host.startsWith('ais-dev-') ||
      /\.run\.app$/i.test(host) ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

let isChunkReloadInFlight = false;

function buildCacheBustedReloadUrl(): string {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_nexus_retry', String(Date.now()));
    return url.toString();
  } catch {
    const sep = window.location.href.includes('?') ? '&' : '?';
    const base = window.location.href.split('#')[0];
    return `${base}${sep}_nexus_retry=${Date.now()}${window.location.hash || ''}`;
  }
}

/**
 * Clears outdated Cache Storage entries and either unregisters stray Service Workers in Capacitor native
 * / dev preview hosts or nudges registered web Service Workers to check for updates.
 */
export async function clearOutdatedBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;

  const shouldUnregisterSw = isCapacitorNativeRuntime() || isDevPreviewRuntime();
  const tasks: Promise<unknown>[] = [];

  try {
    if ('caches' in window && window.caches && typeof window.caches.keys === 'function') {
      tasks.push(
        window.caches
          .keys()
          .then((keys) => Promise.allSettled(keys.map((key) => window.caches.delete(key))))
          .catch(() => {})
      );
    }
  } catch {
    // ignore
  }

  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker) {
      if (navigator.serviceWorker.controller) {
        try {
          navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
        } catch {
          // ignore
        }
      }
      if (typeof navigator.serviceWorker.getRegistrations === 'function') {
        tasks.push(
          navigator.serviceWorker
            .getRegistrations()
            .then((regs) =>
              Promise.allSettled(
                regs.map((reg) => {
                  if (shouldUnregisterSw) {
                    return typeof reg.unregister === 'function' ? reg.unregister() : Promise.resolve();
                  }
                  if (reg.waiting) {
                    try {
                      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                    } catch {
                      // ignore
                    }
                  }
                  return typeof reg.update === 'function' ? reg.update() : Promise.resolve();
                })
              )
            )
            .catch(() => {})
        );
      }
    }
  } catch {
    // ignore
  }

  if (tasks.length === 0) return;

  // Never let a stalled Cache Storage / SW call block reload beyond 800ms
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise<void>((resolve) => setTimeout(resolve, 800)),
  ]);
}

/**
 * Performs single-shot guarded cache clear + window reload when a stale dynamic import error occurs.
 * Returns true if a reload was initiated (or is already in flight on the current page), or false
 * if the error is non-chunk or blocked by cooldown.
 */
export async function recoverFromChunkLoadError(
  error: unknown,
  options?: {
    now?: number;
    reloadFn?: () => void;
  }
): Promise<boolean> {
  if (!isChunkLoadError(error)) return false;
  if (typeof window === 'undefined') return false;

  // When a sibling lazy import already started a real page reload in this session,
  // keep concurrent callers suspended instead of crashing ErrorBoundary.
  if (isChunkReloadInFlight && !options?.reloadFn) {
    return true;
  }

  const details = extractChunkErrorDetails(error);
  console.error('[lazyWithRetry] Recovering from chunk load error:', details);

  const now = options?.now ?? Date.now();
  if (!canAttemptChunkReload(now)) {
    return false;
  }

  markChunkReloadAttempted(now);
  if (!options?.reloadFn) {
    isChunkReloadInFlight = true;
  }
  await clearOutdatedBrowserCaches();

  if (options?.reloadFn) {
    options.reloadFn();
  } else if (isDevPreviewRuntime()) {
    window.location.replace(buildCacheBustedReloadUrl());
  } else {
    window.location.reload();
  }
  return true;
}

/**
 * Retries a dynamic module import on chunk-load failures (400ms default; 1500ms on dev preview hosts).
 * If the retry also fails, clears stale caches and reloads once (guarded by 15s cooldown).
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options?: {
    retryDelayMs?: number;
    now?: number;
    reloadFn?: () => void;
  }
): Promise<T> {
  const retryDelayMs =
    options?.retryDelayMs ?? (isDevPreviewRuntime() ? 1500 : CHUNK_RETRY_DELAY_MS);
  try {
    return await importer();
  } catch (firstError) {
    if (!isChunkLoadError(firstError)) {
      throw firstError;
    }

    if (isChunkReloadInFlight && !options?.reloadFn) {
      return new Promise<T>(() => {});
    }

    const firstDetails = extractChunkErrorDetails(firstError);
    console.warn('[lazyWithRetry] Initial chunk load failed; retrying once:', firstDetails);

    await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));

    try {
      return await importer();
    } catch (secondError) {
      if (isChunkLoadError(secondError)) {
        if (isChunkReloadInFlight && !options?.reloadFn) {
          return new Promise<T>(() => {});
        }
        const secondDetails = extractChunkErrorDetails(secondError);
        console.error('[lazyWithRetry] Retry chunk load failed:', secondDetails);
        const reloaded = await recoverFromChunkLoadError(secondError, {
          now: options?.now,
          reloadFn: options?.reloadFn,
        });
        if (reloaded) {
          // Keep React Suspense in its loading fallback while the browser reloads cleanly
          return new Promise<T>(() => {});
        }
      }
      throw secondError;
    }
  }
}

/**
 * Drop-in replacement for React.lazy with automatic stale-chunk retry and guarded cache-bust reload.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() => importWithRetry(importer));
}

export default lazyWithRetry;
