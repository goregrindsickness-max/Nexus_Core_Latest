import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockIndexedDbState: Record<string, any> = {};
const mockSupabaseRows: any[] = [];
const mockInsertedPayloads: any[] = [];
const mockAuthFetch = vi.fn();
const mockGetToken = vi.fn();
const mockInvalidateCache = vi.fn();

vi.mock('../utils/indexedDB', () => ({
  venuesStore: {
    getItem: vi.fn(async (key: string) => mockIndexedDbState[key] ?? null),
    setItem: vi.fn(async (key: string, val: any) => {
      mockIndexedDbState[key] = val;
      return val;
    }),
  },
}));

vi.mock('../utils/apiConfig', () => ({
  authFetch: (...args: any[]) => mockAuthFetch(...args),
  getSupabaseAccessToken: () => mockGetToken(),
}));

vi.mock('../lib/supabaseQueryCache', () => ({
  invalidateSupabaseQueryCache: (...args: any[]) => mockInvalidateCache(...args),
}));

vi.mock('../services/venueSearchService', () => ({
  VENUE_BASE_COLUMNS: 'id, name, city, state_province, country',
  geocodePlacePhoton: vi.fn(async () => ({ lat: 39.3292, lng: -84.5603 })),
}));

vi.mock('../services/clientService', () => ({
  getSupabase: () => ({
    from: () => ({
      select: () => ({
        ilike: (_col: string, val: string) => ({
          limit: async () => ({
            data: mockSupabaseRows.filter(
              (r) => String(r.city || '').toLowerCase() === String(val || '').toLowerCase()
            ),
            error: null,
          }),
        }),
      }),
      insert: async (payload: any) => {
        mockInsertedPayloads.push(payload);
        mockSupabaseRows.push(payload);
        return { data: [payload], error: null };
      },
    }),
  }),
}));

import {
  BLACK_BOOK_VENUES_UPDATED_EVENT,
  ensureBlackBookVenueStub,
  isPlaceholderVenueNameClient,
  normalizeVenueNameClient,
} from '../services/venueStubService';
import { sanitizeShowForDb } from '../services/schemaResilienceService';
import {
  isPlaceholderVenueName,
  resolveOrCreateBlackBookVenue,
} from '../../server/lib/venueResolver';

describe('Community Show -> Black Book Venue Stub Creation', () => {
  beforeEach(() => {
    for (const k of Object.keys(mockIndexedDbState)) delete mockIndexedDbState[k];
    mockSupabaseRows.length = 0;
    mockInsertedPayloads.length = 0;
    mockAuthFetch.mockReset();
    mockGetToken.mockReset();
    mockInvalidateCache.mockReset();
  });

  it('rejects generic placeholder venue names on both client and server', () => {
    for (const placeholder of [
      '',
      'TBA',
      'TBD',
      'Live Venue',
      'Live Stage',
      'Underground Venue',
      'Vader Local Stage',
      'N/A',
    ]) {
      expect(isPlaceholderVenueNameClient(placeholder)).toBe(true);
      expect(isPlaceholderVenueName(placeholder)).toBe(true);
    }

    expect(isPlaceholderVenueNameClient('Swine City Brewing')).toBe(false);
    expect(isPlaceholderVenueName('Swine City Brewing')).toBe(false);
    expect(normalizeVenueNameClient('The Nile Theater')).toBe('nile');
  });

  it('skips stub creation cleanly when venue name is a placeholder or city is missing', async () => {
    const res1 = await ensureBlackBookVenueStub({
      name: 'Live Venue',
      city: 'Cincinnati',
      state: 'OH',
    });
    expect(res1.skipped).toBe(true);
    expect(res1.created).toBe(false);
    expect(res1.venueId).toBeNull();
    expect(mockAuthFetch).not.toHaveBeenCalled();

    const res2 = await ensureBlackBookVenueStub({
      name: 'Swine City Brewing',
      city: '',
    });
    expect(res2.skipped).toBe(true);
    expect(res2.venueId).toBeNull();
  });

  it('calls /api/venues/check-or-stub when authenticated, caches stub in IndexedDB, and dispatches live update event', async () => {
    mockGetToken.mockResolvedValue('jwt-token-123');
    mockAuthFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'stub_created',
        venueId: 'v-auto-swine-1',
        created: true,
        matched: false,
        venue: {
          id: 'v-auto-swine-1',
          name: 'Swine City Brewing',
          city: 'Fairfield',
          state_province: 'OH',
          country: 'USA',
          capacity: 220,
          status: 'unclaimed',
          source: 'auto_show_entry',
        },
      }),
    });

    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

    const res = await ensureBlackBookVenueStub({
      name: 'Swine City Brewing',
      city: 'Fairfield',
      state: 'OH',
      capacity: 220,
      userId: 'user-1',
    });

    expect(mockAuthFetch).toHaveBeenCalledTimes(1);
    expect(mockAuthFetch.mock.calls[0][0]).toBe('/api/venues/check-or-stub');
    expect(res.created).toBe(true);
    expect(res.matched).toBe(false);
    expect(res.venueId).toBe('v-auto-swine-1');
    expect(mockInvalidateCache).toHaveBeenCalledWith('venues:');

    const savedList = JSON.parse(mockIndexedDbState['nexus_master_venues']);
    expect(savedList).toHaveLength(1);
    expect(savedList[0].name).toBe('Swine City Brewing');
    expect(savedList[0].status).toBe('unclaimed');
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    const emittedEvent = dispatchSpy.mock.calls[0][0] as CustomEvent;
    expect(emittedEvent.type).toBe(BLACK_BOOK_VENUES_UPDATED_EVENT);
    expect(emittedEvent.detail?.created).toBe(true);
    expect(emittedEvent.detail?.venue?.id).toBe('v-auto-swine-1');
    dispatchSpy.mockRestore();
  });

  it('matches existing venue in Supabase without duplicating when backend API is unavailable', async () => {
    mockGetToken.mockResolvedValue('jwt-token-123');
    mockAuthFetch.mockRejectedValue(new Error('Network offline'));
    mockSupabaseRows.push({
      id: 'v-existing-nile',
      name: 'The Nile Theater',
      city: 'Mesa',
      state_province: 'AZ',
      source: 'blackbook',
    });

    const res = await ensureBlackBookVenueStub({
      name: 'Nile Theatre',
      city: 'Mesa',
      state: 'AZ',
    });

    expect(res.matched).toBe(true);
    expect(res.created).toBe(false);
    expect(res.venueId).toBe('v-existing-nile');
    expect(mockInsertedPayloads).toHaveLength(0);
  });

  it('creates an editable unclaimed stub in Supabase + IndexedDB when uncached and backend API fails', async () => {
    mockGetToken.mockResolvedValue('jwt-token-123');
    mockAuthFetch.mockResolvedValue({ ok: false, status: 503 });

    const res = await ensureBlackBookVenueStub({
      name: 'Subterranean Crypt',
      city: 'Hamilton',
      state: 'OH',
      address: '123 Main St',
      capacity: 180,
      userId: 'user-42',
    });

    expect(res.created).toBe(true);
    expect(res.matched).toBe(false);
    expect(res.venueId).toMatch(/^v-auto-/);
    expect(res.venue?.status).toBe('unclaimed');
    expect(res.venue?.source).toBe('auto_show_entry');
    expect(res.venue?.lat).toBe(39.3292);
    expect(mockInsertedPayloads).toHaveLength(1);
    expect(mockInsertedPayloads[0].status).toBe('unclaimed');

    const savedList = JSON.parse(mockIndexedDbState['nexus_master_venues']);
    expect(savedList[0].id).toBe(res.venueId);
  });

  it('deduplicates against local IndexedDB cache when offline / unauthenticated', async () => {
    mockGetToken.mockResolvedValue(null);
    mockIndexedDbState['nexus_master_venues'] = JSON.stringify([
      {
        id: 'v-local-1',
        name: 'The Crypt Basement',
        city: 'Denver',
        state_province: 'CO',
        status: 'unclaimed',
        source: 'auto_show_entry',
      },
    ]);

    const res = await ensureBlackBookVenueStub({
      name: 'Crypt Basement',
      city: 'denver',
      state: 'CO',
    });

    expect(res.matched).toBe(true);
    expect(res.created).toBe(false);
    expect(res.venueId).toBe('v-local-1');
    expect(mockInsertedPayloads).toHaveLength(0);
  });

  it('preserves venue_id through sanitizeShowForDb for Supabase shows sync', () => {
    const sanitized = sanitizeShowForDb({
      headliner: 'Apex Brutality',
      date: '2026-10-31',
      venue_name: 'Swine City Brewing',
      venue_id: 'v-auto-swine-1',
      city: 'Fairfield',
      state_province: 'OH',
    });

    expect(sanitized.venue_id).toBe('v-auto-swine-1');
    expect(sanitized.venue_name).toBe('Swine City Brewing');
  });

  it('server resolveOrCreateBlackBookVenue refuses to auto-stub placeholder names', async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          ilike: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      }),
    };
    const res = await resolveOrCreateBlackBookVenue(fakeSupabase, {
      venueName: 'Live Venue',
      city: 'Austin',
      state: 'TX',
    });
    expect(res.created).toBe(false);
    expect(res.venueId).toBeNull();
    expect(res.matchReason).toBe('insufficient_data');
  });
});
