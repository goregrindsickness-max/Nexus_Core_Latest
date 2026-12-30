import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { isEgressCircuitBreakerActive } from './lib/egressCircuitBreaker';
import App from './App.tsx';
import ErrorBoundary from './ErrorBoundary.tsx';
import { ThemeProvider } from './components/ThemeEngine.tsx';
import "./utils/resetApp";
import { purgeDeletedAndZombieBands, communityBandManager } from './lib/communityBands.ts';
import './index.css';
import './focus-overrides.css';
import { bugMonitor } from './services/bugMonitorService';
import {
  canAttemptChunkReload,
  extractChunkErrorDetails,
  isCapacitorNativeRuntime,
  markChunkReloadAttempted,
  recoverFromChunkLoadError,
} from './utils/lazyWithRetry';

// Initialize Shake & Instabug autonomous bug observation engine
try {
  bugMonitor.init();
} catch (e) {}

// Purge any stale mock/deleted bands from previous sessions and prefetch from Supabase
try {
  purgeDeletedAndZombieBands();
  if (!isEgressCircuitBreakerActive()) {
    communityBandManager.fetchFromSupabase().catch(() => {});
  }
} catch (e) {}

const isViteDev = Boolean(typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV);

// Immediate Service Worker update activation for production PWAs; unregister leftover SWs & caches in dev / Capacitor shells
try {
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    const isNativeCapacitor = isCapacitorNativeRuntime();

    if (isViteDev || isNativeCapacitor) {
      if (typeof navigator.serviceWorker.getRegistrations === 'function') {
        navigator.serviceWorker.getRegistrations()
          .then((regs) => regs.forEach((reg) => reg.unregister().catch(() => {})))
          .catch(() => {});
      }
      if ('caches' in window && window.caches && typeof window.caches.keys === 'function') {
        window.caches.keys()
          .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))))
          .catch(() => {});
      }
    } else {
      const hadInitialController = Boolean(navigator.serviceWorker.controller);
      let isRefreshing = false;

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadInitialController || isRefreshing) return;
        if (!canAttemptChunkReload()) return;
        isRefreshing = true;
        markChunkReloadAttempted();
        window.location.reload();
      });
    }
  }
} catch (_) {}

// Recover automatically from Vite dynamic module preload failures after a fresh production deploy
try {
  if (typeof window !== 'undefined') {
    window.addEventListener('vite:preloadError', (event: Event) => {
      const preloadEvent = event as Event & { payload?: unknown };
      event.preventDefault();
      const details = extractChunkErrorDetails(preloadEvent.payload);
      console.error('[Nexus Core] vite:preloadError:', details, preloadEvent.payload);
      if (isViteDev) {
        console.warn('[Vite dev preload notice] Dynamic module load interrupted:', details);
        return;
      }
      void recoverFromChunkLoadError(
        preloadEvent.payload || new Error('Failed to fetch dynamically imported module')
      );
    });
  }
} catch (_) {}


try {
  if (typeof window !== 'undefined' && window.performance && typeof window.performance.measure === 'function') {
    const originalMeasure = window.performance.measure.bind(window.performance);
    window.performance.measure = function(measureName: string, startMarkOrOptions?: string | PerformanceMeasureOptions, endMark?: string) {
      try {
        if (startMarkOrOptions && typeof startMarkOrOptions === 'object') {
          if ((startMarkOrOptions as any).detail !== undefined) {
            try {
              structuredClone((startMarkOrOptions as any).detail);
            } catch (err) {
              startMarkOrOptions = { ...startMarkOrOptions, detail: null };
            }
          }
        }
        return originalMeasure(measureName as any, startMarkOrOptions as any, endMark as any);
      } catch (err) {
        try {
          return originalMeasure(measureName);
        } catch (e2) {
          return {} as PerformanceMeasure;
        }
      }
    };
  }
} catch (e) {}

try {
  // Test if window.localStorage is accessible
  window.localStorage.getItem('__nexus_storage_test__');
} catch (e) {
  console.warn("Storage access restricted, installing in-memory fallback");
  try {
    const memStorage: Record<string, string> = {};
    const safeMemStorage = {
      getItem: (key: string) => memStorage[key] ?? null,
      setItem: (key: string, val: string) => { memStorage[key] = String(val); },
      removeItem: (key: string) => { delete memStorage[key]; },
      clear: () => { Object.keys(memStorage).forEach(k => delete memStorage[k]); },
      get length() { return Object.keys(memStorage).length; },
      key: (i: number) => Object.keys(memStorage)[i] ?? null
    };
    Object.defineProperty(window, 'localStorage', { 
      value: safeMemStorage,
      configurable: true,
      writable: true 
    });
  } catch (err) {}
}

try { 
  const invalidKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) { 
    const key = localStorage.key(i); 
    if (key) { 
      const val = localStorage.getItem(key); 
      if (val === "undefined" || val === "null") { 
        invalidKeys.push(key); 
      } else if (val && (val.trim().startsWith('[') || val.trim().startsWith('{'))) {
        try {
          JSON.parse(val);
        } catch (err) {
          invalidKeys.push(key);
        }
      }
    } 
  }
  invalidKeys.forEach(k => localStorage.removeItem(k));
} catch(e) {}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
