import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  bugMonitor,
  isExpectedDiagnosticNoise,
  BugReport,
} from '../services/bugMonitorService';

const CACHE_KEY = 'nexus_bug_reports_cache';

function makeReport(overrides: Partial<BugReport>): BugReport {
  const now = new Date().toISOString();
  return {
    id: `bug-${Math.random().toString(36).slice(2, 8)}`,
    fingerprint: `fp-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Sample Bug',
    message: 'Something went wrong',
    category: 'silent_api',
    severity: 'medium',
    isNonUiBreaking: true,
    occurrences: 1,
    firstSeenAt: now,
    lastSeenAt: now,
    status: 'new',
    url: 'http://localhost:3000/',
    routeOrTab: 'feed',
    userAgent: 'vitest',
    viewport: { width: 1280, height: 800 },
    online: true,
    breadcrumbs: [],
    ...overrides,
  };
}

describe('Bug Diagnostics noise filter & Obsidian 2.0 upgrade', () => {
  beforeEach(() => {
    localStorage.clear();
    bugMonitor.setUserContext({ isOfflineMode: false });
  });

  it('suppresses expected blackout, oEmbed, 502 restart, third-party offline, and background 401 noise', () => {
    // 1. Supabase egress blackout / circuit breaker
    expect(
      isExpectedDiagnosticNoise({
        category: 'console_error',
        title: 'Console Error: [fetchCachedShowsList] Failed to load shows from Supabase:',
        message:
          '{"message":"Supabase egress quota exceeded — showing cached data","code":"EGRESS_QUOTA_RESTRICTED"}',
      })
    ).toBe(true);

    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        httpStatus: 402,
        endpoint: 'https://proj.supabase.co/rest/v1/shows',
        httpResponseBody: '{"code":"exceed_cached_egress_quota"}',
      })
    ).toBe(true);

    // 2. oEmbed 403/404 for deleted or non-embeddable videos
    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        title: 'API Error 404: GET /api/oembed',
        endpoint: '/api/oembed?url=https://youtube.com/watch?v=deleted',
        httpStatus: 404,
      })
    ).toBe(true);

    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        title: 'API Error 403: GET /api/oembed',
        endpoint: '/api/oembed?url=https://youtube.com/watch?v=private',
        httpStatus: 403,
      })
    ).toBe(true);

    // 3. Transient 502 Bad Gateway during dev server restart
    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        title: 'API Error 502: GET shows/123/pitwall',
        endpoint: '/api/shows/123/pitwall',
        httpStatus: 502,
        httpResponseBody: '<html>502 Bad Gateway</html>',
      })
    ).toBe(true);

    // 4. Best-effort third-party lookups failing offline
    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        title: 'Network Failure: GET https://itunes.apple.com/search',
        endpoint: 'https://itunes.apple.com/search?term=test',
        message: 'Failed to execute fetch to https://itunes.apple.com/search: Failed to fetch',
      })
    ).toBe(true);

    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        endpoint: 'https://api.open-meteo.com/v1/forecast',
        message: 'Failed to fetch',
      })
    ).toBe(true);

    // 5. Background unauthenticated 401 polling
    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        endpoint: '/api/emails/dispatch-logs',
        httpStatus: 401,
      })
    ).toBe(true);

    expect(
      isExpectedDiagnosticNoise(
        {
          category: 'silent_api',
          endpoint: '/api/any-protected-endpoint',
          httpStatus: 401,
        },
        { isOfflineMode: true }
      )
    ).toBe(true);
  });

  it('never suppresses real API 500 errors, runtime exceptions, or React console errors', () => {
    expect(
      isExpectedDiagnosticNoise({
        category: 'silent_api',
        title: 'API Error 500: POST /api/releases/sync-band',
        endpoint: '/api/releases/sync-band',
        httpStatus: 500,
        message: 'Database lock timeout during sync',
      })
    ).toBe(false);

    expect(
      isExpectedDiagnosticNoise({
        category: 'runtime_exception',
        title: 'Uncaught Error: Cannot read properties of undefined',
        message: 'Cannot read properties of undefined (reading "id")',
      })
    ).toBe(false);

    expect(
      isExpectedDiagnosticNoise({
        category: 'console_error',
        title: 'Console Error: Cannot update a component while rendering',
        message: 'Cannot update a component (UploadStoryModal) while rendering UniversalSocialFeed',
      })
    ).toBe(false);
  });

  it('auto-cleans stale expected noise from localStorage while keeping real reports', () => {
    const noise1 = makeReport({
      id: 'noise-oembed',
      title: 'API Error 404: GET /api/oembed',
      endpoint: '/api/oembed?url=https://youtube.com/watch?v=gone',
      httpStatus: 404,
    });
    const noise2 = makeReport({
      id: 'noise-egress',
      category: 'console_error',
      title: 'Console Error: egress',
      message: 'Supabase egress quota exceeded — non-critical background reads paused.',
    });
    const realBug = makeReport({
      id: 'real-500',
      title: 'API Error 500: POST /api/shows',
      endpoint: '/api/shows',
      httpStatus: 500,
      message: 'Unexpected database error',
    });

    localStorage.setItem(CACHE_KEY, JSON.stringify([noise1, noise2, realBug]));

    const loaded = bugMonitor.getCachedReports();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('real-500');

    // Verify localStorage itself was pruned
    const persisted = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
    expect(persisted).toHaveLength(1);
    expect(persisted[0].id).toBe('real-500');
  });

  it('does not record noise via recordBug, but does record real errors', async () => {
    bugMonitor.setUserContext({ isOfflineMode: true });

    await bugMonitor.recordBug({
      title: 'API Error 404: GET /api/oembed',
      message: 'Network request to /api/oembed failed with status 404',
      category: 'silent_api',
      endpoint: '/api/oembed?url=https://youtube.com/watch?v=gone',
      httpStatus: 404,
    });

    expect(bugMonitor.getCachedReports()).toHaveLength(0);

    await bugMonitor.recordBug({
      title: 'API Error 500: POST /api/releases/sync-band',
      message: 'Internal server error',
      category: 'silent_api',
      endpoint: '/api/releases/sync-band',
      httpStatus: 500,
    });

    const cached = bugMonitor.getCachedReports();
    expect(cached).toHaveLength(1);
    expect(cached[0].httpStatus).toBe(500);
  });

  it('uses Obsidian 2.0 surfaces, canonical workspace theme, and clean 2-row controls in BugMonitorDrawer', () => {
    const drawerPath = path.resolve(process.cwd(), 'src/components/common/BugMonitorDrawer.tsx');
    const source = fs.readFileSync(drawerPath, 'utf8');

    expect(source).toContain('resolveObsidianWorkspaceTheme');
    expect(source).toContain('#070709');
    expect(source).toContain('Copy Summary');
    expect(source).toContain('Resolve All');
    expect(source).toContain('Clear Log');
    expect(source).toContain('Confirm Clear All');
    expect(source).toContain('Simulate Test Error');
    expect(source).toContain('Migrate Base64 Images');

    // Legacy visual clutter & cramped all-caps labels removed
    expect(source).not.toContain('MIGRATE INLINE BASE64 TO STORAGE');
    expect(source).not.toContain('animate-pulse');
    expect(source).not.toContain('window.confirm');
  });
});
