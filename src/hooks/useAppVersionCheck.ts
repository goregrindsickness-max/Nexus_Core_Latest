import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { canAttemptChunkReload, markChunkReloadAttempted } from '../utils/lazyWithRetry';

declare const __APP_BUILD_VERSION__: string | undefined;

const THROTTLE_INTERVAL_MS = 120_000;
const RELOAD_GUARD_SESSION_KEY = 'nexus_reloaded_for_version';
const LEGACY_RELOAD_GUARD_SESSION_KEY = 'nexus_reloaded_for_build_version';

function isNativeCapacitorRuntime(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
    if (typeof window === 'undefined') return false;
    const proto = window.location?.protocol || '';
    const origin = window.location?.origin || '';
    const port = window.location?.port || '';
    return (
      proto === 'capacitor:' ||
      proto === 'ionic:' ||
      proto === 'file:' ||
      (origin === 'https://localhost' && !port)
    );
  } catch {
    return false;
  }
}

function resolveVersionJsonUrl(timestamp: number): string {
  const rawBase =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${normalizedBase}version.json?t=${timestamp}`;
}

export function useAppVersionCheck(): void {
  const lastCheckTimeRef = useRef<number>(0);
  const isCheckingRef = useRef<boolean>(false);

  useEffect(() => {
    const isViteDev = Boolean(
      typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV
    );
    if (typeof window === 'undefined' || isViteDev || isNativeCapacitorRuntime()) {
      return;
    }

    const currentVersion =
      typeof __APP_BUILD_VERSION__ === 'string' ? __APP_BUILD_VERSION__.trim() : '';
    if (!currentVersion) {
      return;
    }

    const checkVersionAndUpdate = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckTimeRef.current < THROTTLE_INTERVAL_MS) {
        return;
      }
      if (isCheckingRef.current) return;

      isCheckingRef.current = true;
      lastCheckTimeRef.current = now;

      try {
        // 1. Fetch latest build version manifest bypassing all browser/iOS caches
        const res = await fetch(resolveVersionJsonUrl(now), {
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
          },
        });

        if (!res.ok || res.status !== 200) return;

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          return;
        }

        const data = await res.json();
        if (typeof data?.version !== 'string' || data.version.trim().length === 0) {
          return;
        }

        const remoteVersion = data.version.trim();
        if (remoteVersion === currentVersion) {
          return;
        }

        // Guard reloads in sessionStorage so a mismatched or cached index.html can NEVER reload more than once per version
        try {
          const alreadyReloadedFor =
            sessionStorage.getItem(RELOAD_GUARD_SESSION_KEY) ||
            sessionStorage.getItem(LEGACY_RELOAD_GUARD_SESSION_KEY);
          if (alreadyReloadedFor === remoteVersion || !canAttemptChunkReload(now)) {
            return;
          }
          sessionStorage.setItem(RELOAD_GUARD_SESSION_KEY, remoteVersion);
          sessionStorage.setItem(LEGACY_RELOAD_GUARD_SESSION_KEY, remoteVersion);
          markChunkReloadAttempted(now);
        } catch {
          // If sessionStorage is blocked (e.g. strict privacy mode), abort reload to avoid infinite reload loops
          return;
        }

        // 2. Prompt Service Worker registration to check for an updated sw.js only when a new build exists
        if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.allSettled(
              regs.map((reg) => {
                if (reg.waiting) {
                  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                }
                return typeof reg.update === 'function' ? reg.update() : Promise.resolve();
              })
            );
          } catch (_) {}
        }

        // 3. Purge all Cache Storage entries before reloading onto the new build
        if ('caches' in window) {
          try {
            const cacheKeys = await caches.keys();
            await Promise.all(cacheKeys.map((key) => caches.delete(key)));
          } catch (_) {}
        }

        // 4. Reload to boot the latest deployed HTML & bundle
        window.location.reload();
      } catch (_) {
        // Network offline or transient error — ignore silently
      } finally {
        isCheckingRef.current = false;
      }
    };

    // Initial check on mount
    void checkVersionAndUpdate(true);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkVersionAndUpdate(false);
      }
    };

    const handleWindowFocus = () => {
      void checkVersionAndUpdate(false);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      // iOS Safari BFCache restoration
      if (event.persisted || document.visibilityState === 'visible') {
        void checkVersionAndUpdate(Boolean(event.persisted));
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);
}
