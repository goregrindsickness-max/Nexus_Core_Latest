import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

const {
  mockGetSupabase,
  mockSupabaseFrom,
  mockVenuesStoreGet,
  mockVenuesStoreSet,
  mockAuthFetch,
  mockGetAccessToken,
} = vi.hoisted(() => ({
  mockGetSupabase: vi.fn(),
  mockSupabaseFrom: vi.fn(),
  mockVenuesStoreGet: vi.fn(),
  mockVenuesStoreSet: vi.fn(),
  mockAuthFetch: vi.fn(),
  mockGetAccessToken: vi.fn(),
}));

vi.mock('../services/clientService', () => ({
  getSupabase: () => mockGetSupabase(),
  setQueryBuilderWrapper: vi.fn(),
  getQueryBuilderWrapper: vi.fn(() => undefined),
  createSupabaseClient: vi.fn(() => mockGetSupabase()),
  isSupabaseConfigured: vi.fn(() => true),
}));

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (...args: any[]) => mockSupabaseFrom(...args),
  },
}));

vi.mock('../utils/indexedDB', () => ({
  venuesStore: {
    getItem: (...args: any[]) => mockVenuesStoreGet(...args),
    setItem: (...args: any[]) => mockVenuesStoreSet(...args),
  },
}));

vi.mock('../utils/apiConfig', () => ({
  authFetch: (...args: any[]) => mockAuthFetch(...args),
  getSupabaseAccessToken: () => mockGetAccessToken(),
  getApiFallbackEndpoints: (p: string) => [p],
}));

import {
  resetEgressCircuitBreaker,
  tripEgressQuotaCooldown,
} from '../lib/egressCircuitBreaker';
import { queryPaginatedVenues, queryDeletedVenues } from '../hooks/useVenues';
import {
  getAllBlackBookVenues,
  saveVenueToBlackBook,
} from '../services/venueSearchService';
import { ensureBlackBookVenueStub } from '../services/venueStubService';
import { batchResolveVenueBuyers } from '../components/portals/Band/TalentBuyerRow';
import { matchDraftStopsWithVenues } from '../lib/itineraryImporter';
import { matchVenuesForStop } from '../lib/tourRoutingEngine';
import {
  VENUE_UPSERT_CHUNK_SIZE,
  chunkArray,
  upsertVenuesInChunks,
  fetchVenuesFromMusicBrainz,
  seedVenuesForCities,
} from '../services/musicBrainzSeederService';
import {
  normalizeSeedMusicBrainzRequest,
  buildSeedMusicBrainzResponse,
  mapMusicBrainzPlaceToSeededVenue,
} from '../../server/routes/shows';

const CACHED_VENUES = [
  {
    id: 'cached-1',
    name: 'Reggies Rock Club',
    city: 'Chicago',
    state_province: 'IL',
    country: 'USA',
    capacity: 400,
    place_type: 'venue',
    is_standby_open: true,
    deleted_at: null,
  },
  {
    id: 'cached-2',
    name: 'Hi-Dive',
    city: 'Denver',
    state_province: 'CO',
    country: 'USA',
    capacity: 350,
    place_type: 'venue',
    is_standby_open: false,
    deleted_at: null,
  },
  {
    id: 'cached-deleted',
    name: 'Closed Basement',
    city: 'Chicago',
    state_province: 'IL',
    country: 'USA',
    capacity: 150,
    place_type: 'venue',
    deleted_at: '2026-01-01T00:00:00.000Z',
  },
];

describe('Black Book Batch 1 Offline, Egress & Correctness Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetEgressCircuitBreaker();
    mockVenuesStoreGet.mockResolvedValue(JSON.stringify(CACHED_VENUES));
    mockVenuesStoreSet.mockResolvedValue(undefined);
    mockGetAccessToken.mockResolvedValue('fake-token');
    mockAuthFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  });

  afterEach(() => {
    resetEgressCircuitBreaker();
    vi.unstubAllGlobals();
  });

  describe('1. Egress Circuit Breaker Fallbacks', () => {
    it('queryPaginatedVenues falls back to IndexedDB without querying Supabase when breaker is active', async () => {
      tripEgressQuotaCooldown();
      const result = await queryPaginatedVenues({ search: 'Chicago', page: 0, pageSize: 10 });

      expect(mockSupabaseFrom).not.toHaveBeenCalled();
      expect(result.venues).toHaveLength(1);
      expect(result.venues[0].name).toBe('Reggies Rock Club');
      expect(result.hasMore).toBe(false);
    });

    it('queryDeletedVenues returns [] without querying Supabase when breaker is active', async () => {
      tripEgressQuotaCooldown();
      const deleted = await queryDeletedVenues(50);

      expect(mockSupabaseFrom).not.toHaveBeenCalled();
      expect(deleted).toEqual([]);
    });

    it('getAllBlackBookVenues skips Supabase and /api/venues when breaker is active', async () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const fakeSb = { from: vi.fn() };
      mockGetSupabase.mockReturnValue(fakeSb);

      tripEgressQuotaCooldown();
      const venues = await getAllBlackBookVenues({ query: 'Denver', page: 0, pageSize: 10 });

      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(venues).toHaveLength(1);
      expect(venues[0].name).toBe('Hi-Dive');
    });

    it('saveVenueToBlackBook skips Supabase upsert and /api/venues POST when breaker is active', async () => {
      const fakeSb = { from: vi.fn() };
      mockGetSupabase.mockReturnValue(fakeSb);

      tripEgressQuotaCooldown();
      const saved = saveVenueToBlackBook({
        name: 'Offline Test Room',
        city: 'Austin',
        state: 'TX',
      });

      expect(saved.name).toBe('Offline Test Room');
      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(mockAuthFetch).not.toHaveBeenCalled();
    });

    it('ensureBlackBookVenueStub skips server, Supabase, and Photon calls when breaker is active', async () => {
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const fakeSb = { from: vi.fn() };
      mockGetSupabase.mockReturnValue(fakeSb);

      tripEgressQuotaCooldown();

      // Existing IndexedDB match
      const matched = await ensureBlackBookVenueStub({
        name: 'Reggies Rock Club',
        city: 'Chicago',
        state: 'IL',
      });
      expect(matched.matched).toBe(true);
      expect(matched.venueId).toBe('cached-1');

      // New local stub creation without remote calls
      const created = await ensureBlackBookVenueStub({
        name: 'Brand New DIY Space',
        city: 'Pittsburgh',
        state: 'PA',
      });
      expect(created.created).toBe(true);
      expect(mockAuthFetch).not.toHaveBeenCalled();
      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockVenuesStoreSet).toHaveBeenCalled();
    });

    it('batchResolveVenueBuyers returns empty result when breaker is active', async () => {
      const fakeSb = { from: vi.fn() };
      tripEgressQuotaCooldown();

      const res = await batchResolveVenueBuyers(fakeSb, [
        { email: 'buyer@club.com', buyers: 'Jane Doe', promoter_id: 'p1' },
      ]);
      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(res).toEqual({ byEmail: {}, byName: {}, byPromoterId: {} });
    });

    it('matchDraftStopsWithVenues falls back to IndexedDB without querying Supabase when breaker is active', async () => {
      const fakeSb = { from: vi.fn() };
      tripEgressQuotaCooldown();

      const matched = await matchDraftStopsWithVenues(fakeSb, [
        {
          id: 'd1',
          selected: true,
          date: '2026-10-10',
          city: 'Chicago',
          state_province: 'IL',
          venue_name: 'Reggies Rock Club',
          rawLine: '10/10 Chicago, IL - Reggies Rock Club',
          matchedVenue: null,
        },
      ]);

      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(matched[0].matchedVenue?.id).toBe('cached-1');
    });

    it('matchVenuesForStop skips direct Supabase query and uses IndexedDB when breaker is active', async () => {
      const fakeSb = { from: vi.fn() };
      tripEgressQuotaCooldown();

      const matches = await matchVenuesForStop(fakeSb, 'Denver, CO');
      expect(fakeSb.from).not.toHaveBeenCalled();
      expect(matches).toHaveLength(1);
      expect(matches[0].name).toBe('Hi-Dive');
    });
  });

  describe('2. Deferred Trash Query & Zero Raw localStorage Pollution', () => {
    it('defers queryDeletedVenues out of loadInitialDirectory until isRestoreModalOpen opens', () => {
      const bbSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/portals/Band/BlackBookView.tsx'),
        'utf-8'
      );

      const loadFnStart = bbSource.indexOf('const loadInitialDirectory = async () =>');
      const loadFnEnd = bbSource.indexOf('loadInitialDirectory();', loadFnStart);
      expect(loadFnStart).toBeGreaterThan(-1);
      expect(loadFnEnd).toBeGreaterThan(loadFnStart);

      const loadInitialBody = bbSource.slice(loadFnStart, loadFnEnd);
      expect(loadInitialBody).not.toContain('queryDeletedVenues');
      expect(bbSource).toMatch(/if\s*\(\s*!isRestoreModalOpen[\s\S]{0,120}\)\s*\{\s*return;\s*\}[\s\S]{0,200}queryDeletedVenues\(50\)/);
    });

    it('contains zero raw localStorage calls in migrated Black Book files', () => {
      const files = [
        'src/components/portals/Band/BlackBookView.tsx',
        'src/components/portals/Band/BlackBookCard.tsx',
        'src/components/portals/Band/VenueReputationCard.tsx',
        'src/services/musicBrainzSeederService.ts',
      ];
      for (const rel of files) {
        const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf-8');
        expect(content, `${rel} should not reference raw localStorage`).not.toContain('localStorage');
      }
    });

    it('seedVenuesForCities never writes nexus_musicbrainz_venues to localStorage', async () => {
      const setItemSpy = vi.fn();
      vi.stubGlobal('localStorage', {
        getItem: vi.fn(() => null),
        setItem: setItemSpy,
        removeItem: vi.fn(),
        clear: vi.fn(),
      });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            places: [
              {
                id: 'mb-1',
                name: 'The Empty Bottle',
                type: 'Club',
                address: '1035 N Western Ave',
                area: { 'iso-3166-2-codes': ['US-IL'] },
                coordinates: { latitude: '41.9005', longitude: '-87.6867' },
              },
            ],
          }),
        })
      );

      await seedVenuesForCities(['Chicago, IL'], undefined, null);
      expect(setItemSpy).not.toHaveBeenCalledWith(
        'nexus_musicbrainz_venues',
        expect.anything()
      );
    });
  });

  describe('3. Chunked Upserts, Seeder Contract & Seed Column Typo', () => {
    it('chunkArray and upsertVenuesInChunks batch 120 venues into chunks of 50, 50, 20', async () => {
      expect(VENUE_UPSERT_CHUNK_SIZE).toBe(50);
      const records = Array.from({ length: 120 }, (_, i) => ({
        id: `mb-${i}`,
        name: `Venue ${i}`,
        city: 'Chicago',
      }));
      expect(chunkArray(records).map((c) => c.length)).toEqual([50, 50, 20]);

      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const fakeSb = {
        from: (table: string) => {
          expect(table).toBe('venues');
          return { upsert: upsertSpy };
        },
      };

      const synced = await upsertVenuesInChunks(fakeSb, records);
      expect(synced).toBe(120);
      expect(upsertSpy).toHaveBeenCalledTimes(3);
      expect(upsertSpy.mock.calls.map((c) => c[0].length)).toEqual([50, 50, 20]);
      expect(upsertSpy.mock.calls[0][1]).toEqual({ onConflict: 'id' });
    });

    it('normalizeSeedMusicBrainzRequest accepts both { cities } and { query, city, country }', () => {
      const multi = normalizeSeedMusicBrainzRequest({
        cities: ['Chicago, IL', 'Denver, CO', 'Chicago, IL', '  '],
        limit: 50,
      });
      expect(multi.targets).toEqual([
        { query: '', city: 'Chicago, IL', country: 'US' },
        { query: '', city: 'Denver, CO', country: 'US' },
      ]);
      expect(multi.limit).toBe(50);

      const single = normalizeSeedMusicBrainzRequest({
        query: 'Metro',
        city: 'Chicago',
        country: 'US',
      });
      expect(single.targets).toEqual([
        { query: 'Metro', city: 'Chicago', country: 'US' },
      ]);
    });

    it('buildSeedMusicBrainzResponse returns importedVenues and omits full venues cache', () => {
      const payload = buildSeedMusicBrainzResponse({
        importedVenues: [{ id: 'mb-1', name: 'Metro' }],
        totalVenues: 420,
        citiesProcessed: ['Chicago, IL'],
      });
      expect(payload.success).toBe(true);
      expect(payload.importedCount).toBe(1);
      expect(payload.importedVenues).toEqual([{ id: 'mb-1', name: 'Metro' }]);
      expect(payload.totalVenues).toBe(420);
      expect('venues' in payload).toBe(false);
    });

    it('server/seeds/seedDatabase.ts uses state_province instead of state', () => {
      const seedSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'server/seeds/seedDatabase.ts'),
        'utf-8'
      );
      expect(seedSrc).toContain('state_province: v.state || null');
      expect(seedSrc).not.toMatch(/^\s*state:\s*v\.state/m);
    });
  });

  describe('4. created_by UUID Handling & Null Defaults', () => {
    it('fetchVenuesFromMusicBrainz emits null for unknown ratings, email, and buyers', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            places: [
              {
                id: 'mb-test-1',
                name: 'Subterranean',
                type: 'Club',
                address: '2011 W North Ave',
                area: { 'iso-3166-2-codes': ['US-IL'] },
                coordinates: { latitude: '41.9102', longitude: '-87.6776' },
              },
            ],
          }),
        })
      );

      const venues = await fetchVenuesFromMusicBrainz('Chicago, IL');
      expect(venues).toHaveLength(1);
      expect(venues[0].genre_fit).toBeNull();
      expect(venues[0].payout_rating).toBeNull();
      expect(venues[0].load_in_rating).toBeNull();
      expect(venues[0].buyers).toBeNull();
      expect(venues[0].email).toBeNull();
    });

    it('mapMusicBrainzPlaceToSeededVenue sets contact to null (no fake placeholder string)', () => {
      const mapped = mapMusicBrainzPlaceToSeededVenue(
        {
          id: 'abc-123',
          name: 'Cobra Lounge',
          type: 'Club',
          address: '235 N Ashland Ave, Chicago, IL 60607',
        },
        'Chicago',
        'US'
      );
      expect(mapped.contact).toBeNull();
      expect(mapped.status).toBe('Unverified');
      expect(mapped.state).toBe('IL');
    });

    it('BlackBookView writes userProfile?.id UUID into created_by and consumes importedVenues', () => {
      const bbSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/portals/Band/BlackBookView.tsx'),
        'utf-8'
      );
      expect(bbSource).not.toMatch(/created_by:\s*actor/);
      expect(bbSource).toContain('const creatorUserId = userProfile?.id || null;');
      expect(bbSource).toContain('created_by: creatorUserId');
      expect(bbSource).toContain('data?.importedVenues');
      expect(bbSource).not.toContain('data.venues');
    });
  });
});
