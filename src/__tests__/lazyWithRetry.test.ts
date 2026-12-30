import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_GUARD_KEY,
  canAttemptChunkReload,
  clearOutdatedBrowserCaches,
  extractChunkErrorDetails,
  importWithRetry,
  isCapacitorNativeRuntime,
  isChunkLoadError,
  recoverFromChunkLoadError,
} from '../utils/lazyWithRetry';

describe('lazyWithRetry & Stale Chunk Auto-Recovery', () => {
  beforeEach(() => {
    sessionStorage.clear();
    delete (window as any).Capacitor;
    vi.restoreAllMocks();
  });

  it('detects all standard dynamic import and chunk-load errors while ignoring normal runtime errors', () => {
    expect(
      isChunkLoadError(
        new TypeError('Failed to fetch dynamically imported module: https://app.example/assets/EventsWorkspace-abc123.js')
      )
    ).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);

    const chunkErr = new Error('Loading chunk 42 failed.');
    chunkErr.name = 'ChunkLoadError';
    expect(isChunkLoadError(chunkErr)).toBe(true);

    expect(
      isChunkLoadError(
        new TypeError('Failed to load module script: Expected a JavaScript-or-Wasm module script')
      )
    ).toBe(true);

    expect(isChunkLoadError(new ReferenceError('foo is not defined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('extracts error message and failing chunk URL for diagnostics', () => {
    const details = extractChunkErrorDetails(
      new TypeError('Failed to fetch dynamically imported module: https://localhost/assets/UniversalSocialFeed-Ab12Cd34.js')
    );
    expect(details.message).toContain('UniversalSocialFeed-Ab12Cd34.js');
    expect(details.failingUrl).toBe('https://localhost/assets/UniversalSocialFeed-Ab12Cd34.js');

    const relativeDetails = extractChunkErrorDetails(
      new Error('Error loading /assets/EventsDirectoryModal-xyz987.js')
    );
    expect(relativeDetails.failingUrl).toBe('/assets/EventsDirectoryModal-xyz987.js');
  });

  it('retries a failed chunk import once and succeeds without reloading if retry resolves', async () => {
    const reloadSpy = vi.fn();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    const importer = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new TypeError('Failed to fetch dynamically imported module: https://localhost/assets/SettingsView-111.js');
      }
      return { default: () => null };
    });

    const mod = await importWithRetry(importer, {
      retryDelayMs: 5,
      reloadFn: reloadSpy,
    });

    expect(calls).toBe(2);
    expect(mod.default).toBeTypeOf('function');
    expect(reloadSpy).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY)).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      '[lazyWithRetry] Initial chunk load failed; retrying once:',
      expect.objectContaining({
        failingUrl: 'https://localhost/assets/SettingsView-111.js',
      })
    );
  });

  it('clears Cache Storage, records sessionStorage guard, and reloads once when retry also fails', async () => {
    const deleteSpy = vi.fn(async () => true);
    const keysSpy = vi.fn(async () => ['nexus-v1', 'stale-html-cache']);
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: { keys: keysSpy, delete: deleteSpy },
    });

    const reloadSpy = vi.fn();
    const now = 1_700_000_000_000;

    const recovered = await recoverFromChunkLoadError(
      new TypeError('Failed to fetch dynamically imported module'),
      { now, reloadFn: reloadSpy }
    );

    expect(recovered).toBe(true);
    expect(keysSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledWith('nexus-v1');
    expect(deleteSpy).toHaveBeenCalledWith('stale-html-cache');
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY)).toBe(String(now));
  });

  it('unregisters stray service workers instead of updating them inside Capacitor native runtime', async () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    expect(isCapacitorNativeRuntime()).toBe(true);

    const unregisterSpy = vi.fn(async () => true);
    const updateSpy = vi.fn(async () => {});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: null,
        getRegistrations: vi.fn(async () => [{ unregister: unregisterSpy, update: updateSpy }]),
      },
    });

    await clearOutdatedBrowserCaches();

    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('enforces the 15-second cooldown guard to prevent reload loops and re-allows after cooldown', async () => {
    const reloadSpy = vi.fn();
    const t0 = 1_700_000_000_000;

    expect(canAttemptChunkReload(t0)).toBe(true);
    const first = await recoverFromChunkLoadError(
      new Error('ChunkLoadError: Loading chunk 12 failed'),
      { now: t0, reloadFn: reloadSpy }
    );
    expect(first).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // 5 seconds later -> blocked by 15s cooldown
    expect(canAttemptChunkReload(t0 + 5_000)).toBe(false);
    const second = await recoverFromChunkLoadError(
      new Error('ChunkLoadError: Loading chunk 12 failed'),
      { now: t0 + 5_000, reloadFn: reloadSpy }
    );
    expect(second).toBe(false);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // When retry fails during cooldown, importWithRetry rejects cleanly so fallback UI can render
    const failingImporter = vi.fn(async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    await expect(
      importWithRetry(failingImporter, {
        retryDelayMs: 5,
        now: t0 + 5_000,
        reloadFn: reloadSpy,
      })
    ).rejects.toThrow('Failed to fetch dynamically imported module');
    expect(failingImporter).toHaveBeenCalledTimes(2);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    // After 15s cooldown expires -> allowed again
    expect(canAttemptChunkReload(t0 + CHUNK_RELOAD_COOLDOWN_MS)).toBe(true);
    const third = await recoverFromChunkLoadError(
      new Error('Importing a module script failed'),
      { now: t0 + CHUNK_RELOAD_COOLDOWN_MS, reloadFn: reloadSpy }
    );
    expect(third).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(2);
  });

  it('immediately rethrows non-chunk errors without retrying or reloading', async () => {
    const reloadSpy = vi.fn();
    const importer = vi.fn(async () => {
      throw new SyntaxError('Unexpected token');
    });

    await expect(
      importWithRetry(importer, { retryDelayMs: 5, reloadFn: reloadSpy })
    ).rejects.toThrow('Unexpected token');

    expect(importer).toHaveBeenCalledTimes(1);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('guards index.html boot notice with immediate Capacitor SW purge and collapsible diagnostics', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('isCapacitorNativeShell()');
    expect(html).toContain('clearSwAndBrowserCachesOnly()');
    expect(html).toContain("document.createElement('details')");
    expect(html).toContain('Technical details');
    expect(html).toContain('attemptSingleShotBootRetry');
  });
});

