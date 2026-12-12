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

/**
 * Clears outdated Cache Storage entries and nudges any registered Service Worker to check for updates.
 */
export async function clearOutdatedBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;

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
 * Returns true if a reload was initiated, or false if the error is non-chunk or blocked by cooldown.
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

  const now = options?.now ?? Date.now();
  if (!canAttemptChunkReload(now)) {
    return false;
  }

  markChunkReloadAttempted(now);
  await clearOutdatedBrowserCaches();

  if (options?.reloadFn) {
    options.reloadFn();
  } else {
    window.location.reload();
  }
  return true;
}

/**
 * Retries a dynamic module import once after 400ms on chunk-load failures.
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
  const retryDelayMs = options?.retryDelayMs ?? CHUNK_RETRY_DELAY_MS;
  try {
    return await importer();
  } catch (firstError) {
    if (!isChunkLoadError(firstError)) {
      throw firstError;
    }

    await new Promise<void>((resolve) => setTimeout(resolve, retryDelayMs));

    try {
      return await importer();
    } catch (secondError) {
      if (isChunkLoadError(secondError)) {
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
