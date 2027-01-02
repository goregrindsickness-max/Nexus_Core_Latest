import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deduplicateCommunityShowsCanonical,
  enrichRemoteShowsWithLocalMetadata,
  getShowsCapWarning,
  isLocalShowAlreadyInRemote,
  partitionPublicAndPendingShows,
  SHOWS_QUERY_CAP,
} from '../utils/communityShowSourceUtils';
import {
  countPendingExtendedShows,
  flushLocalShowsToCloud,
  listPendingLocalShows,
} from '../services/communityShowSyncService';
import { loadAllMergedShows } from '../services/showEventsLoader';
import { resetEgressCircuitBreaker } from '../lib/egressCircuitBreaker';
import {
  getSupabaseTableRows,
  resetSupabaseMockStore,
  seedSupabaseTable,
  setMockAuthSession,
} from './mocks/supabaseMock';
import { UpcomingShowsCarousel } from '../components/feed/UpcomingShowsCarousel';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

describe('Community Shows Single Source of Truth', () => {
  beforeEach(() => {
    resetSupabaseMockStore();
    resetEgressCircuitBreaker();
    localStorage.clear();
  });

  it('preserves distinct multi-venue same-day shows under canonical dedupe while collapsing true duplicates', () => {
    const shows = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        headliner: 'Jungle Rot',
        date: '2027-05-10',
        city: 'Chicago, IL',
        venue_name: 'Reggies Rock Club',
      },
      {
        // Same headliner + date, DIFFERENT city & venue -> MUST be kept (not collapsed by headliner__date)
        id: '22222222-2222-4222-8222-222222222222',
        headliner: 'Jungle Rot',
        date: '2027-05-10',
        city: 'Milwaukee, WI',
        venue_name: 'X-Ray Arcade',
      },
      {
        // True duplicate of the first stop (same date, city, venue) carrying a flyer -> MUST merge
        id: '33333333-3333-4333-8333-333333333333',
        headliner: 'Jungle Rot',
        date: '2027-05-10',
        city: 'Chicago, IL',
        venue_name: 'The Reggies Rock Club',
        flyer_url: 'https://cdn.example.com/jungle-rot-chi.webp',
      },
    ];

    const deduped = deduplicateCommunityShowsCanonical(shows);
    expect(deduped).toHaveLength(2);
    const chicago = deduped.find((s) => String(s.city).includes('Chicago'));
    const milwaukee = deduped.find((s) => String(s.city).includes('Milwaukee'));
    expect(chicago).toBeDefined();
    expect(milwaukee).toBeDefined();
    expect(chicago?.flyer_url).toBe('https://cdn.example.com/jungle-rot-chi.webp');
  });

  it('separates pending local drafts from authoritative public shows and enriches matching remote rows only', () => {
    const remote: Record<string, any>[] = [
      {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        headliner: 'Nile',
        date: '2027-07-12',
        city: 'Dallas, TX',
        venue_name: 'Amplified Live',
      },
    ];

    const localMap = {
      'aaaa1111-1111-4111-8111-111111111111': {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        headliner: 'Nile',
        date: '2027-07-12',
        city: 'Dallas, TX',
        venue_name: 'Amplified Live',
        flyer_url: 'https://cdn.example.com/nile-dallas.jpg',
        _pendingCloudSync: true,
      },
      'bbbb2222-2222-4222-8222-222222222222': {
        id: 'bbbb2222-2222-4222-8222-222222222222',
        headliner: 'Stranded Local Act',
        date: '2027-08-01',
        city: 'Austin, TX',
        venue_name: 'Come and Take It Live',
        _pendingCloudSync: true,
      },
    };

    const enriched = enrichRemoteShowsWithLocalMetadata(remote, localMap);
    expect(enriched).toHaveLength(1);
    expect(enriched[0].flyer_url).toBe('https://cdn.example.com/nile-dallas.jpg');
    expect((enriched[0] as any)._pendingCloudSync).toBe(false);

    const partitioned = partitionPublicAndPendingShows(Object.values(localMap));
    expect(partitioned.publicShows).toHaveLength(0);
    expect(partitioned.pendingLocalShows).toHaveLength(2);
  });

  it('excludes un-synced local shows from loadAllMergedShows public counts by default', async () => {
    localStorage.setItem(
      'nexus_core_shows_extended',
      JSON.stringify({
        'bbbb2222-2222-4222-8222-222222222222': {
          id: 'bbbb2222-2222-4222-8222-222222222222',
          headliner: 'Stranded Local Act',
          date: '2027-08-01',
          city: 'Austin, TX',
          venue_name: 'Come and Take It Live',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
      })
    );

    const publicResult = await loadAllMergedShows(null, [
      {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        headliner: 'Cloud Confirmed Band',
        date: '2027-08-05',
        city: 'Austin, TX',
        venue_name: 'Mohawk',
      },
    ]);
    expect(publicResult.map((s) => s.id)).toEqual(['aaaa1111-1111-4111-8111-111111111111']);

    const withPendingResult = await loadAllMergedShows(
      null,
      [
        {
          id: 'aaaa1111-1111-4111-8111-111111111111',
          headliner: 'Cloud Confirmed Band',
          date: '2027-08-05',
          city: 'Austin, TX',
          venue_name: 'Mohawk',
        },
      ],
      { includePendingLocal: true }
    );
    expect(withPendingResult).toHaveLength(2);
  });

  it('flushes stranded local shows to cloud while canonically skipping duplicates already in public.shows', async () => {
    const existingRemote = {
      id: '10000000-0000-4000-8000-000000000001',
      headliner: 'Suffocation',
      date: '2027-09-12',
      city: 'Brooklyn, NY',
      venue_name: 'Saint Vitus',
      is_community_submitted: true,
    };
    const duplicateLocalId = '10000000-0000-4000-8000-000000000002';
    const newLocalId = '10000000-0000-4000-8000-000000000003';

    seedSupabaseTable('shows', [existingRemote]);
    localStorage.setItem(
      'nexus_core_shows_extended',
      JSON.stringify({
        [duplicateLocalId]: {
          id: duplicateLocalId,
          headliner: 'Suffocation',
          date: '2027-09-12',
          city: 'Brooklyn, NY',
          venue_name: 'Saint Vitus',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
        [newLocalId]: {
          id: newLocalId,
          headliner: 'Dying Fetus',
          date: '2027-09-15',
          city: 'Baltimore, MD',
          venue_name: 'Soundstage',
          is_community_submitted: true,
          _pendingCloudSync: true,
        },
      })
    );

    expect(isLocalShowAlreadyInRemote({ ...existingRemote, id: duplicateLocalId }, [existingRemote])).toBe(true);
    expect(countPendingExtendedShows()).toBe(2);

    const preview = await listPendingLocalShows([existingRemote]);
    expect(preview.alreadyInRemote.map((s) => s.id)).toEqual([duplicateLocalId]);
    expect(preview.pendingToSync.map((s) => s.id)).toEqual([newLocalId]);

    // Unauthenticated flush leaves the missing show flagged pending with clear error
    setMockAuthSession(null);
    const unauthRes = await flushLocalShowsToCloud({ remoteShows: [existingRemote], force: true });
    expect(unauthRes.syncedCount).toBe(0);
    expect(unauthRes.skippedDuplicateCount).toBe(1);
    expect(unauthRes.error).toContain('Sign in required');
    expect(unauthRes.remainingPendingCount).toBe(1);

    // Authenticated flush uploads only the truly missing show without duplicating Suffocation
    setMockAuthSession({
      user: { id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80', email: 'owner@example.com' },
      access_token: 'mock-jwt-token',
    });

    const authRes = await flushLocalShowsToCloud({ remoteShows: [existingRemote], force: true });
    expect(authRes.syncedCount).toBe(1);
    expect(authRes.remainingPendingCount).toBe(0);
    expect(authRes.error).toBeNull();

    const cloudRows = getSupabaseTableRows('shows');
    expect(cloudRows).toHaveLength(2);
    expect(cloudRows.map((r: any) => r.id).sort()).toEqual([existingRemote.id, newLocalId].sort());
  });

  it('emits a caller-side warning when fetchCachedShowsList hits the 500-row cap', () => {
    expect(getShowsCapWarning(295)).toBeNull();
    expect(getShowsCapWarning(499)).toBeNull();
    const warning = getShowsCapWarning(SHOWS_QUERY_CAP);
    expect(warning).not.toBeNull();
    expect(warning).toContain('500-row query cap');
  });

  it('renders the Obsidian 2.0 pending-sync badge and Sync button only when pendingLocalCount > 0', () => {
    const htmlHidden = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        pendingLocalCount: 0,
      })
    );
    expect(htmlHidden).not.toContain('pending cloud sync');

    const htmlShown = renderToStaticMarkup(
      React.createElement(UpcomingShowsCarousel, {
        isLiveTonightOpen: true,
        setIsLiveTonightOpen: () => {},
        liveEvents: [],
        onSelectLiveTonight: () => {},
        pendingLocalCount: 3,
        onSyncPendingShows: () => {},
      })
    );
    expect(htmlShown).toContain('3 local drafts pending cloud sync');
    expect(htmlShown).toContain('Sync Local Shows');
  });

  it('keeps auth-only nexus_events strictly separate from public Community Shows totals in UniversalSocialFeed', () => {
    const feedSource = readFileSync(
      resolve(process.cwd(), 'src/components/social/UniversalSocialFeed.tsx'),
      'utf8'
    );
    expect(feedSource).toContain('setPrivateOpsEvents(');
    expect(feedSource).toContain('deduplicateCommunityShowsCanonical(');
    expect(feedSource).not.toContain('compiledGigs = eventsData');
    expect(feedSource).not.toContain('`h_${sH}__${sD}`');
  });
});
