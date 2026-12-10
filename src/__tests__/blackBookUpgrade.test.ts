import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mockGetSupabase = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock('../services/clientService', () => ({
  getSupabase: () => mockGetSupabase(),
}));

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (...args: any[]) => mockSupabaseFrom(...args),
  },
}));

import {
  VENUE_BASE_COLUMNS,
  VENUE_CARD_COLUMNS,
  filterVenuesByRadius,
  getAllBlackBookVenues,
  searchPhotonVenues,
} from '../services/venueSearchService';
import { queryPaginatedVenues } from '../hooks/useVenues';
import {
  batchResolveVenueBuyers,
  lookupResolvedBuyerForVenue,
} from '../components/portals/Band/TalentBuyerRow';

function createChainBuilder(resolver: (calls: Array<{ method: string; args: any[] }>) => Promise<any>) {
  const calls: Array<{ method: string; args: any[] }> = [];
  const builder: any = {
    select: (...args: any[]) => {
      calls.push({ method: 'select', args });
      return builder;
    },
    order: (...args: any[]) => {
      calls.push({ method: 'order', args });
      return builder;
    },
    range: (...args: any[]) => {
      calls.push({ method: 'range', args });
      return builder;
    },
    limit: (...args: any[]) => {
      calls.push({ method: 'limit', args });
      return builder;
    },
    is: (...args: any[]) => {
      calls.push({ method: 'is', args });
      return builder;
    },
    eq: (...args: any[]) => {
      calls.push({ method: 'eq', args });
      return builder;
    },
    ilike: (...args: any[]) => {
      calls.push({ method: 'ilike', args });
      return builder;
    },
    or: (...args: any[]) => {
      calls.push({ method: 'or', args });
      return builder;
    },
    not: (...args: any[]) => {
      calls.push({ method: 'not', args });
      return builder;
    },
    then: (resolve: (val: any) => any, reject?: (err: any) => any) =>
      resolver(calls).then(resolve, reject),
  };
  return { builder, calls };
}

describe('Black Book Upgrade', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('1. Schema, Search & Egress Pagination', () => {
    it('getAllBlackBookVenues queries state_province.ilike (never state.ilike) and filters deleted_at IS NULL', async () => {
      const recordedCalls: Array<Array<{ method: string; args: any[] }>> = [];
      const fakeClient = {
        from: (table: string) => {
          expect(table).toBe('venues');
          const { builder } = createChainBuilder(async (calls) => {
            recordedCalls.push(calls);
            return {
              data: [
                {
                  id: 'v1',
                  name: 'Cobra Lounge',
                  city: 'Chicago',
                  state_province: 'IL',
                  country: 'USA',
                  capacity: 250,
                },
              ],
              error: null,
            };
          });
          return builder;
        },
      };
      mockGetSupabase.mockReturnValue(fakeClient);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ success: false, venues: [] }), { status: 404 }))
      );

      const results = await getAllBlackBookVenues({ query: 'IL', page: 0, pageSize: 20 });

      expect(results).toHaveLength(1);
      expect(results[0].name).toBe('Cobra Lounge');
      expect(results[0].state_province).toBe('IL');

      const calls = recordedCalls[0];
      const selectCall = calls.find((c) => c.method === 'select');
      expect(selectCall?.args[0]).toBe(VENUE_CARD_COLUMNS);

      const deletedFilter = calls.find((c) => c.method === 'is');
      expect(deletedFilter?.args).toEqual(['deleted_at', null]);

      const orCall = calls.find((c) => c.method === 'or');
      expect(orCall?.args[0]).toContain('state_province.ilike.%IL%');
      expect(orCall?.args[0]).not.toMatch(/(^|,)state\.ilike/);
    });

    it('queryPaginatedVenues projects VENUE_CARD_COLUMNS, excludes deleted rows, and falls back to VENUE_BASE_COLUMNS on 42703', async () => {
      const recordedCalls: Array<Array<{ method: string; args: any[] }>> = [];
      let callCount = 0;

      mockSupabaseFrom.mockImplementation((table: string) => {
        expect(table).toBe('venues');
        const { builder } = createChainBuilder(async (calls) => {
          recordedCalls.push(calls);
          callCount += 1;
          if (callCount === 1) {
            return {
              data: null,
              error: { code: '42703', message: 'column venues.deleted_at does not exist' },
            };
          }
          return {
            data: [
              {
                id: 'v2',
                name: 'The Sanctuary',
                city: 'Detroit',
                state_province: 'MI',
                country: 'USA',
                capacity: 350,
              },
            ],
            error: null,
          };
        });
        return builder;
      });

      const res = await queryPaginatedVenues({
        search: 'Detroit',
        page: 0,
        pageSize: 30,
        standbyOnly: true,
        placeType: 'venue',
      });

      expect(callCount).toBe(2);
      expect(res.venues).toHaveLength(1);
      expect(res.venues[0].name).toBe('The Sanctuary');
      expect(res.hasMore).toBe(false);

      // First attempt used full VENUE_CARD_COLUMNS + deleted_at IS NULL + standby filter
      expect(recordedCalls[0].find((c) => c.method === 'select')?.args[0]).toBe(VENUE_CARD_COLUMNS);
      expect(recordedCalls[0].find((c) => c.method === 'is')?.args).toEqual(['deleted_at', null]);
      expect(recordedCalls[0].find((c) => c.method === 'eq')?.args).toEqual(['is_standby_open', true]);

      // Fallback attempt used safe VENUE_BASE_COLUMNS without extended filters
      expect(recordedCalls[1].find((c) => c.method === 'select')?.args[0]).toBe(VENUE_BASE_COLUMNS);
      expect(recordedCalls[1].find((c) => c.method === 'is')).toBeUndefined();
    });
  });

  describe('2. Batched Buyer & Promoter Resolution', () => {
    it('batches profiles and promoters queries once for a page and resolves by promoter_id, email, and name', async () => {
      const queriedTables: string[] = [];

      const fakeClient = {
        from: (table: string) => {
          queriedTables.push(table);
          const { builder } = createChainBuilder(async () => {
            if (table === 'profiles') {
              return {
                data: [
                  {
                    id: 'prof-1',
                    full_name: 'Sam Talent',
                    email: 'sam@cobralounge.com',
                    avatar_url: 'https://cdn.example.com/sam.webp',
                    promoter_id: 'prom-1',
                    creative_metadata: null,
                    promoter_metadata: { verified: true },
                  },
                ],
                error: null,
              };
            }
            if (table === 'promoters') {
              return {
                data: [
                  {
                    id: 'prom-2',
                    user_id: 'user-2',
                    name: 'Pat Promoter',
                    entity_name: 'Rust Belt Booking',
                    email: 'pat@rustbelt.org',
                    city: 'Cleveland',
                    state_province: 'OH',
                    country: 'USA',
                    promoter_logo: null,
                  },
                ],
                error: null,
              };
            }
            return { data: [], error: null };
          });
          return builder;
        },
      };

      const venues = [
        {
          id: 'v1',
          name: 'Cobra Lounge',
          talent_buyer: 'Sam Talent',
          booking_email: 'sam@cobralounge.com',
          promoter_id: 'prom-1',
        },
        {
          id: 'v2',
          name: 'Grog Shop',
          buyers: 'Booking Dept.', // generic placeholder name should be ignored
          email: 'bookings@grogshop.gs',
          promoter_id: 'prom-2',
        },
        {
          id: 'v3',
          name: 'DIY Basement',
          buyers: 'Lizzy & Mark', // previously hardcoded name should NOT resolve unless in DB
          email: 'diy@example.org',
        },
      ];

      const map = await batchResolveVenueBuyers(fakeClient, venues);

      // Should have fired at most 1 profiles query and 1 promoters query for the entire batch
      expect(queriedTables.sort()).toEqual(['profiles', 'promoters']);

      const resolvedByProfile = lookupResolvedBuyerForVenue(map, venues[0]);
      expect(resolvedByProfile?.id).toBe('prof-1');
      expect(resolvedByProfile?.source).toBe('profile');

      const resolvedByPromoterId = lookupResolvedBuyerForVenue(map, venues[1]);
      expect(resolvedByPromoterId?.promoter_id).toBe('prom-2');
      expect(resolvedByPromoterId?.entity_name).toBe('Rust Belt Booking');

      const unverified = lookupResolvedBuyerForVenue(map, venues[2]);
      expect(unverified).toBeNull();
    });
  });

  describe('3. Photon OSM Coordinates & Haversine Radius Filtering', () => {
    it('extracts lat/lng from Photon geometry.coordinates and filters/sorts venues by radius', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(
            JSON.stringify({
              features: [
                {
                  geometry: { coordinates: [-87.6642, 41.8842] },
                  properties: {
                    osm_id: 101,
                    name: 'Bottom Lounge',
                    city: 'Chicago',
                    state: 'Illinois',
                    country: 'United States',
                    street: 'W Lake St',
                    housenumber: '1375',
                    osm_value: 'nightclub',
                  },
                },
                {
                  geometry: { coordinates: [-87.658, 41.9103] },
                  properties: {
                    osm_id: 202,
                    name: 'Electrical Audio',
                    city: 'Chicago',
                    state: 'Illinois',
                    country: 'United States',
                    osm_value: 'studio',
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
      );

      const osmResults = await searchPhotonVenues('Chicago');
      expect(osmResults).toHaveLength(2);
      expect(osmResults[0]).toMatchObject({
        name: 'Bottom Lounge',
        lat: 41.8842,
        lng: -87.6642,
        place_type: 'venue',
      });
      expect(osmResults[1]).toMatchObject({
        name: 'Electrical Audio',
        place_type: 'studio',
      });

      // Center near downtown Chicago (~41.8781, -87.6298)
      const center = { lat: 41.8781, lng: -87.6298 };
      const candidates = [
        { id: 'far', name: 'Milwaukee Venue', lat: 43.0389, lng: -87.9065, city: 'Milwaukee', state: 'WI' }, // ~82 mi
        { id: 'near', name: 'Bottom Lounge', lat: 41.8842, lng: -87.6642, city: 'Chicago', state: 'IL' }, // ~2 mi
        { id: 'mid', name: 'South Bend Room', lat: 41.6764, lng: -86.252, city: 'South Bend', state: 'IN' }, // ~72 mi
      ];

      const within25 = filterVenuesByRadius(candidates, center, 25);
      expect(within25.map((v) => v.id)).toEqual(['near']);
      expect(within25[0].distanceMiles).toBeLessThan(5);

      const within100 = filterVenuesByRadius(candidates, center, 100);
      expect(within100.map((v) => v.id)).toEqual(['near', 'mid', 'far']);
      expect(within100[0].distanceMiles!).toBeLessThan(within100[1].distanceMiles!);
      expect(within100[1].distanceMiles!).toBeLessThan(within100[2].distanceMiles!);
    });
  });
});
