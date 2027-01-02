import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  flushLocalShowsToCloud,
  isNonRowBatchError,
  pruneSyncedLocalShowFlags,
  reconcilePendingCommunityShows,
  resetAutoReconcileGuard,
  syncCommunityShowsBatchToCloud,
} from '../services/communityShowSyncService';
import { resetEgressCircuitBreaker } from '../lib/egressCircuitBreaker';
import { ensureUUID } from '../services/schemaResilienceService';
import { getSupabase } from '../services/clientService';
import {
  getSupabaseTableRows,
  resetSupabaseMockStore,
  seedSupabaseTable,
  setMockAuthSession,
} from './mocks/supabaseMock';
import { UpcomingShowsCarousel } from '../components/feed/UpcomingShowsCarousel';

vi.hoisted(() => {
  if (typeof globalThis.Audio === 'undefined') {
    (globalThis as any).Audio = class MockAudio {
      preload = 'none';
      src = '';
      addEventListener() {}
      removeEventListener() {}
      pause() {}
      load() {}
    };
  }
});

vi.mock('../services/locationService', () => ({
  getCurrentCoordinates: vi.fn().mockResolvedValue(null),
}));

describe('Non-blocking Upcoming Shows & resilient batch sync', () => {
  const OWNER_UID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';

  beforeEach(() => {
    resetSupabaseMockStore();
    resetEgressCircuitBreaker();
    resetAutoReconcileGuard();
    localStorage.clear();
    setMockAuthSession({
      user: { id: OWNER_UID, email: 'owner@example.com' },
      access_token: 'mock-jwt-token',
    });
  });

  it('prunes stale _pendingCloudSync flags for matching IDs and canonical stops while keeping genuine drafts', async () => {
    const idMatch = ensureUUID('prune_id_match_1');
    const canonicalMatch = ensureUUID('prune_canonical_match_1');
    const genuineDraft = ensureUUID('prune_genuine_draft_1');

    const remoteShows = [
      {
        id: idMatch,
        headliner: 'Cannibal Corpse',
        date: '2027-03-10',
        city: 'Berlin, DE',
        venue_name: 'Huxleys Neue Welt',
      },
      {
        id: ensureUUID('remote_different_id_for_canonical'),
        headliner: 'Jungle Rot',
        date: '2027-04-12',
        city: 'Chicago, IL',
        venue_name: 'Reggies Rock Club',
      },
    ];

    localStorage.setItem(
      'nexus_core_shows_extended',
      JSON.stringify({
        [idMatch]: {
          id: idMatch,
          headliner: 'Cannibal Corpse',
          date: '2027-03-10',
          city: 'Berlin, DE',
          venue_name: 'Huxleys Neue Welt',
          is_community_submitted: true,
          _pendingCloudSync: true,
          _lastSyncError: 'Old stale error',
        },
        legacy_key_canonical: {
          id: canonicalMatch,
          headliner: 'Jungle Rot',
          date: '2027-04-12',
          city: 'Chicago, IL',
          venue_name: 'The Reggies Rock Club',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
        [genuineDraft]: {
          id: genuineDraft,
          headliner: 'Brand New Local Gig',
          date: '2027-06-20',
          city: 'Austin, TX',
          venue_name: 'Mohawk',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
      })
    );

    const res = await pruneSyncedLocalShowFlags(remoteShows);
    expect(res.clearedCount).toBe(2);
    expect(res.remainingPendingCount).toBe(1);

    const extAfter = JSON.parse(localStorage.getItem('nexus_core_shows_extended') || '{}');
    expect(extAfter[idMatch]._pendingCloudSync).toBe(false);
    expect(extAfter[idMatch]._lastSyncError).toBeUndefined();
    expect(extAfter.legacy_key_canonical._pendingCloudSync).toBe(false);
    expect(extAfter[genuineDraft]._pendingCloudSync).toBe(true);
  });

  it('classifies global/session/network errors as non-row batch errors', () => {
    expect(isNonRowBatchError({ code: '429', message: 'Too Many Requests' })).toBe(true);
    expect(isNonRowBatchError({ status: 401, message: 'JWT expired' })).toBe(true);
    expect(isNonRowBatchError({ status: 503, message: 'Service Unavailable' })).toBe(true);
    expect(isNonRowBatchError({ message: 'Failed to fetch' })).toBe(true);
    expect(isNonRowBatchError({ message: 'Background sync paused by circuit breaker.' })).toBe(true);
    expect(isNonRowBatchError({ code: '42501', message: 'new row violates row-level security policy for table "shows"' })).toBe(false);
    expect(isNonRowBatchError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe(false);
  });

  it('aborts batch immediately on non-row errors instead of sending serial 1-by-1 row requests', async () => {
    const upsertSpy = vi.fn().mockResolvedValue({
      error: { code: '429', message: 'Too many requests — rate limited' },
    });
    const client = getSupabase() as any;
    const origFrom = client.from.bind(client);
    const fromSpy = vi.spyOn(client, 'from').mockImplementation((table: string) => {
      if (table === 'shows') {
        return { upsert: upsertSpy } as any;
      }
      return origFrom(table);
    });

    const progressEvents: string[] = [];
    const shows = Array.from({ length: 12 }, (_, idx) => ({
      id: ensureUUID(`batch_abort_show_${idx}`),
      headliner: 'Test Band',
      date: `2027-05-${String(idx + 1).padStart(2, '0')}`,
      city: `City ${idx}`,
      venue_name: `Venue ${idx}`,
      is_community_submitted: true,
    }));

    try {
      const result = await syncCommunityShowsBatchToCloud(shows, {
        chunkSize: 5,
        skipOfflineQueue: true,
        onProgress: (info) => {
          if (info.message) progressEvents.push(info.message);
        },
      });

      expect(result.syncedCount).toBe(0);
      expect(result.results.every((r) => !r.synced)).toBe(true);
      // Only 1 chunk call should have been attempted (not 5 or 12 serial single-row calls!)
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(progressEvents.some((m) => m.includes('Preparing') || m.includes('Paused'))).toBe(true);
    } finally {
      fromSpy.mockRestore();
    }
  });

  it('deduplicates concurrent flushLocalShowsToCloud calls and skips identical failing auto-reconcile retries within cooldown', async () => {
    const remoteShow = {
      id: ensureUUID('conc_remote_1'),
      headliner: 'Existing Band',
      date: '2027-07-01',
      city: 'Seattle, WA',
      venue_name: 'El Corazon',
    };
    const localShow = {
      id: ensureUUID('conc_local_1'),
      headliner: 'New Band',
      date: '2027-07-02',
      city: 'Portland, OR',
      venue_name: 'Dantes',
      is_community_submitted: true,
      _pendingCloudSync: true,
    };
    seedSupabaseTable('shows', [remoteShow]);
    localStorage.setItem('nexus_core_shows_extended', JSON.stringify({ [localShow.id]: localShow }));

    const [a, b] = await Promise.all([
      flushLocalShowsToCloud({ remoteShows: [remoteShow], force: true, deferInvalidation: true }),
      flushLocalShowsToCloud({ remoteShows: [remoteShow], force: true, deferInvalidation: true }),
    ]);

    expect(a).toBe(b);
    expect(a.syncedCount).toBe(1);
    expect(getSupabaseTableRows('shows')).toHaveLength(2);

    // Simulate a failing set remaining pending to verify auto-reconcile cooldown
    const failingShow = {
      id: ensureUUID('cooldown_fail_1'),
      headliner: 'Retry Guard Band',
      date: '2027-08-01',
      city: 'Denver, CO',
      venue_name: 'HQ',
      is_community_submitted: true,
      _pendingCloudSync: true,
    };
    localStorage.setItem('nexus_core_shows_extended', JSON.stringify({ [failingShow.id]: failingShow }));
    setMockAuthSession(null);
    const { ensureValidSupabaseAuthSession } = await import('../lib/supabaseClient');
    (ensureValidSupabaseAuthSession as any).mockResolvedValue(null);

    const firstAttempt = await reconcilePendingCommunityShows([remoteShow]);
    const secondAttempt = await reconcilePendingCommunityShows([remoteShow]);
    expect(firstAttempt.attempted).toBe(1);
    expect(secondAttempt.attempted).toBe(0);
    expect(secondAttempt.remainingPendingCount).toBe(1);
  });

  it('unblocks Upcoming Shows rendering from reconcilePendingCommunityShows and handles sync errors cleanly', () => {
    const feedSource = readFileSync(
      resolve(process.cwd(), 'src/components/social/UniversalSocialFeed.tsx'),
      'utf8'
    );
    const setLiveEventsIdx = feedSource.indexOf('setLiveEvents(deduplicatedGigs)');
    const loadingDoneIdx = feedSource.indexOf('setIsLoadingShows(false);', setLiveEventsIdx);
    const reconcileIdx = feedSource.indexOf('await reconcilePendingCommunityShows(');
    expect(setLiveEventsIdx).toBeGreaterThan(-1);
    expect(loadingDoneIdx).toBeGreaterThan(setLiveEventsIdx);
    expect(reconcileIdx).toBeGreaterThan(loadingDoneIdx);
    expect(feedSource).toContain('pruneSyncedLocalShowFlags(showsDataForBg, deletedShowIds)');
    expect(feedSource).toContain('showsFetchSucceeded && !isEgressCircuitBreakerActive()');
    expect(feedSource).toContain('setSyncStatusError(msg)');

    const htmlLoading = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        isLoadingShows: true,
      })
    );
    expect(htmlLoading).toContain('Loading upcoming shows');
    expect(htmlLoading).not.toContain('No upcoming shows listed yet');

    const htmlSyncing = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        pendingLocalCount: 40,
        isSyncingPending: true,
        syncProgressText: 'Synced 25/40…',
        onSyncPendingShows: () => {},
      })
    );
    expect(htmlSyncing).toContain('Synced 25/40…');

    const htmlErr = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        pendingLocalCount: 40,
        isSyncingPending: false,
        syncStatusError: 'Rate limited',
        onSyncPendingShows: () => {},
      })
    );
    expect(htmlErr).toContain('Last sync failed: Rate limited');
    expect(htmlErr).toContain('40 local drafts pending cloud sync (excluded from public count)');

    const htmlViewDrafts = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        pendingLocalCount: 3,
        pendingLocalShows: [
          {
            id: ensureUUID('draft_ui_1'),
            headliner: 'Broken Date Band',
            venue_name: 'Old Club',
            city: 'Austin, TX',
            date: 'Sept 14',
            _lastSyncError: 'invalid input syntax for type date: "Sept 14"',
          },
        ],
        onSyncPendingShows: () => {},
      })
    );
    expect(htmlViewDrafts).toContain('View 1');
  });

  it('detects invalid non-ISO show dates, discards local drafts cleanly, and does not strip date column on value syntax errors', async () => {
    const {
      discardPendingLocalShow,
      getInvalidShowDateInfo,
    } = await import('../services/communityShowSyncService');
    const { executeWithSchemaResilience } = await import('../services/schemaResilienceService');

    expect(getInvalidShowDateInfo({ date: 'Sept 14' })).toEqual({ invalid: true, rawValue: 'Sept 14' });
    expect(getInvalidShowDateInfo({ date: '2027-09-14' })).toEqual({ invalid: false, rawValue: '2027-09-14' });

    const draftId = ensureUUID('discard_me_1');
    localStorage.setItem(
      'nexus_core_shows_extended',
      JSON.stringify({
        [draftId]: {
          id: draftId,
          headliner: 'Discard Band',
          date: 'Sept 14',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
      })
    );
    localStorage.setItem('nexus_created_show_ids', JSON.stringify([draftId]));

    const removed = await discardPendingLocalShow(draftId);
    expect(removed.removed).toBe(true);
    expect(JSON.parse(localStorage.getItem('nexus_core_shows_extended') || '{}')).toEqual({});
    expect(JSON.parse(localStorage.getItem('nexus_created_show_ids') || '[]')).toEqual([]);

    const op = vi.fn().mockResolvedValue({
      error: { code: '22007', message: 'invalid input syntax for type date: "Sept 14"' },
    });
    const res = await executeWithSchemaResilience(op, {
      id: draftId,
      date: 'Sept 14',
      show_date: 'Sept 14',
      headliner: 'Bad Date',
    });
    expect(op).toHaveBeenCalledTimes(1);
    expect(res.error?.message).toContain('Sept 14');
    expect(localStorage.getItem('NEXUS_CORE_MISSING_COLUMN_DATE')).toBeNull();
  });
});
