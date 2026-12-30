import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  buildBlackBookBackfillPlan,
  buildNormalizedVenueStubKey,
  isVenueClaimedOrLocked,
} from '../services/blackBookBackfillService';
import { canUserEditBlackBookVenue } from '../utils/blackBookHelpers';

// In-memory IndexedDB mock for venueStubService tests
const memoryVenuesStore = new Map<string, any>();

vi.mock('../utils/indexedDB', () => ({
  venuesStore: {
    getItem: vi.fn(async (key: string) => memoryVenuesStore.get(key) ?? null),
    setItem: vi.fn(async (key: string, val: any) => {
      memoryVenuesStore.set(key, val);
      return val;
    }),
  },
}));

vi.mock('../services/clientService', () => ({
  getSupabase: vi.fn(() => null),
}));

vi.mock('../utils/apiConfig', () => ({
  authFetch: vi.fn(async () => {
    throw new Error('Network offline in test');
  }),
  getSupabaseAccessToken: vi.fn(async () => null),
}));

vi.mock('../services/venueSearchService', () => ({
  VENUE_BASE_COLUMNS: 'id, name, city, state_province',
  geocodePlacePhoton: vi.fn(async () => null),
}));

vi.mock('../lib/supabaseQueryCache', () => ({
  invalidateSupabaseQueryCache: vi.fn(),
}));

vi.mock('../lib/egressCircuitBreaker', () => ({
  isEgressCircuitBreakerActive: vi.fn(() => false),
}));

import {
  upsertVenueStubFromShow,
  upsertVenueStubsFromTourStops,
  mergeVenueIntoIndexedDbCache,
} from '../services/venueStubService';
import { venuesStore } from '../utils/indexedDB';

describe('Black Book Backfill, Idempotent Upsert & Claim-Lock Guards', () => {
  beforeEach(() => {
    memoryVenuesStore.clear();
    vi.clearAllMocks();
  });

  describe('1. Dry-run backfill counts & duplicate collapsing', () => {
    it('deduplicates shows + tour stops by normalized (name, city, region), preserves claimed/locked venues, and populates required stub fields', () => {
      const existingVenues = [
        {
          id: 'v-seed-unclaimed-1',
          name: 'Legacy MusicBrainz Seed',
          city: 'Detroit',
          state_province: 'MI',
          status: 'unclaimed',
          is_locked: false,
        },
        {
          id: 'v-claimed-owner-1',
          name: 'Saint Vitus Bar',
          city: 'Brooklyn',
          state_province: 'NY',
          status: 'claimed',
          claim_status: 'claimed',
          is_locked: true,
          claimed_by: 'user-owner-1',
        },
      ];

      const shows = [
        {
          id: 'show-1',
          venue_name: '  Come and Take It Live  ',
          city: 'Austin',
          state_province: 'TX',
          country: 'United States',
          venue_address: '2015 E Riverside Dr',
        },
        {
          id: 'show-2',
          venue_name: 'come and take it live',
          city: '  austin ',
          state_province: 'tx',
          country: 'United States',
        },
        {
          id: 'show-3',
          venue_name: 'Saint Vitus Bar',
          city: 'Brooklyn',
          state_province: 'NY',
          country: 'United States',
        },
        {
          id: 'show-4',
          venue_name: 'Blaue Lagune',
          city: 'Wachtendonk, Germany',
          country: 'Germany',
        },
        {
          id: 'show-5',
          venue_name: 'TBA',
          city: 'Portland',
          state_province: 'OR',
        },
      ];

      const tourPackages = [
        {
          id: 'tour-1',
          stops: [
            {
              venueName: 'Brick by Brick',
              city: 'San Diego',
              state: 'CA',
              address: '1130 Buenos Ave',
            },
            {
              venueName: '  BRICK BY BRICK ',
              city: 'san diego',
              state: 'ca',
            },
            {
              venueName: 'Off Day',
              city: 'Phoenix',
              state: 'AZ',
              isOffDay: true,
            },
          ],
        },
      ];

      const plan = buildBlackBookBackfillPlan({
        shows,
        tourPackages,
        existingVenues,
      });

      expect(plan.totalShowsScanned).toBe(5);
      expect(plan.totalTourStopsScanned).toBe(2); // Off day skipped by extractor
      expect(plan.totalRecordsScanned).toBe(7);
      expect(plan.validStopsScanned).toBe(6); // TBA skipped
      expect(plan.skippedInvalidOrPlaceholder).toBe(1);
      expect(plan.existingClaimedOrLockedCount).toBe(1);
      expect(plan.preservedClaimedVenueIds).toEqual(['v-claimed-owner-1']);
      expect(plan.existingUnclaimedToDeleteCount).toBe(1);
      expect(plan.unclaimedVenueIdsToDelete).toEqual(['v-seed-unclaimed-1']);
      // Saint Vitus matched preserved claimed venue + 1 Austin dup + 1 San Diego dup = 3 collapsed
      expect(plan.duplicatesCollapsed).toBe(3);
      expect(plan.uniqueVenuesGenerated).toBe(3);

      const austinStub = plan.stubsToInsert.find((s) => s.city === 'Austin');
      expect(austinStub).toBeDefined();
      expect(austinStub?.name).toBe('Come and Take It Live');
      expect(austinStub?.address).toBe('2015 E Riverside Dr');
      expect(austinStub?.metal_friendly).toBe(true);
      expect(austinStub?.source).toBe('community_show_seed');
      expect(austinStub?.needs_enrichment).toBe(true);
      expect(austinStub?.status).toBe('unclaimed');
      expect(austinStub?.is_locked).toBe(false);
      expect(austinStub?.show_count).toBe(2);

      // Verify Germany is NOT duplicated into state_province
      const germanyStub = plan.stubsToInsert.find((s) => s.name === 'Blaue Lagune');
      expect(germanyStub).toBeDefined();
      expect(germanyStub?.city).toBe('Wachtendonk');
      expect(germanyStub?.state_province).toBe('');
      expect(germanyStub?.country).toBe('Germany');
    });

    it('normalizes venue stub keys using lowercase(trim(name)), lowercase(trim(city)), lowercase(trim(region))', () => {
      const k1 = buildNormalizedVenueStubKey('  El Corazon ', ' Seattle ', ' WA ');
      const k2 = buildNormalizedVenueStubKey('el corazon', 'seattle', 'wa');
      expect(k1).toBe('el corazon|seattle|wa');
      expect(k1).toBe(k2);
    });
  });

  describe('2. Saving a new show creates an unclaimed Black Book stub', () => {
    it('creates a minimal verified stub with metal_friendly, source, and needs_enrichment flags', async () => {
      const res = await upsertVenueStubFromShow({
        venue_name: 'The Lost Well',
        city: 'Austin',
        state_province: 'TX',
        country: 'United States',
        venue_address: '2421 Webberville Rd',
      });

      expect(res.created).toBe(true);
      expect(res.matched).toBe(false);
      expect(res.skipped).toBe(false);
      expect(res.venueId).toBeTruthy();
      expect(res.venue?.name).toBe('The Lost Well');
      expect(res.venue?.city).toBe('Austin');
      expect(res.venue?.state_province).toBe('TX');
      expect(res.venue?.address).toBe('2421 Webberville Rd');
      expect(res.venue?.metal_friendly).toBe(true);
      expect(res.venue?.source).toBe('community_show_seed');
      expect(res.venue?.needs_enrichment).toBe(true);
      expect(res.venue?.status).toBe('unclaimed');
      expect(res.venue?.is_locked).toBe(false);

      const stored = JSON.parse(memoryVenuesStore.get('nexus_master_venues'));
      expect(stored).toHaveLength(1);
      expect(stored[0].id).toBe(res.venueId);
    });

    it('stays strictly non-blocking and never throws even if cache/storage raises an error', async () => {
      vi.mocked(venuesStore.getItem).mockRejectedValueOnce(new Error('IndexedDB quota exceeded'));
      vi.mocked(venuesStore.setItem).mockRejectedValueOnce(new Error('IndexedDB write failed'));

      await expect(
        upsertVenueStubFromShow({
          venue_name: 'Reggies Rock Club',
          city: 'Chicago',
          state_province: 'IL',
        })
      ).resolves.toBeDefined();
    });
  });

  describe('3. Saving a second show at the same venue does not duplicate or overwrite curated fields', () => {
    it('matches by normalized (name, city, region) and preserves curated notes, contacts, ratings, and lock status', async () => {
      const curatedVenue = {
        id: 'v-curated-1',
        name: 'The Lost Well',
        city: 'Austin',
        state_province: 'TX',
        country: 'United States',
        email: 'booking@thelostwell.com',
        buyers: 'Curated Talent Buyer',
        payout_rating: 4.9,
        load_in_rating: 4.8,
        intel_entries: ['Curated backline note: bring breakables only'],
        is_locked: true,
        locked_by: 'owner-user-99',
        claimed_by: 'owner-user-99',
        claim_status: 'claimed',
        status: 'claimed',
      };

      memoryVenuesStore.set('nexus_master_venues', JSON.stringify([curatedVenue]));

      const secondShowRes = await upsertVenueStubFromShow({
        venue_name: '  the lost well  ',
        city: '  AUSTIN ',
        state_province: 'tx',
        venue_address: 'Different Unverified Address',
      });

      expect(secondShowRes.created).toBe(false);
      expect(secondShowRes.matched).toBe(true);
      expect(secondShowRes.venueId).toBe('v-curated-1');

      // Also verify cache merge with overwriteCurated: false preserves all curated fields
      await mergeVenueIntoIndexedDbCache(
        {
          id: 'v-curated-1',
          name: 'the lost well',
          city: 'Austin',
          state_province: 'TX',
          email: '',
          payout_rating: 0,
          intel_entries: ['Auto-created stub'],
          is_locked: false,
          claim_status: 'unclaimed',
        },
        { overwriteCurated: false }
      );

      const stored = JSON.parse(memoryVenuesStore.get('nexus_master_venues'));
      expect(stored).toHaveLength(1);
      expect(stored[0].email).toBe('booking@thelostwell.com');
      expect(stored[0].buyers).toBe('Curated Talent Buyer');
      expect(stored[0].payout_rating).toBe(4.9);
      expect(stored[0].load_in_rating).toBe(4.8);
      expect(stored[0].intel_entries).toEqual(['Curated backline note: bring breakables only']);
      expect(stored[0].is_locked).toBe(true);
      expect(stored[0].claimed_by).toBe('owner-user-99');
    });

    it('upserts every valid stop in a multi-stop tour and collapses duplicate stops', async () => {
      const tourRes = await upsertVenueStubsFromTourStops([
        { venueName: 'Subterranean', city: 'Chicago', state: 'IL' },
        { venueName: 'Cobra Lounge', city: 'Chicago', state: 'IL' },
        { venueName: '  subterranean ', city: 'CHICAGO', state: 'il' },
        { venueName: 'TBA', city: 'Milwaukee', state: 'WI' },
        { venueName: 'Off Day', city: 'Madison', state: 'WI', isOffDay: true },
      ]);

      expect(tourRes.created).toBe(2);
      expect(tourRes.matched).toBe(1);
      expect(tourRes.skipped).toBe(2);

      const stored = JSON.parse(memoryVenuesStore.get('nexus_master_venues'));
      expect(stored).toHaveLength(2);
    });
  });

  describe('4. Community-edit vs. claimed/locked card permissions', () => {
    it('allows community edits on unlocked / unclaimed stubs', () => {
      const unlockedStub = {
        id: 'bb_seed_123',
        name: 'Ace of Spades',
        city: 'Sacramento',
        state_province: 'CA',
        status: 'unclaimed',
        claim_status: 'unclaimed',
        is_locked: false,
        needs_enrichment: true,
      };

      expect(isVenueClaimedOrLocked(unlockedStub)).toBe(false);
      const perm = canUserEditBlackBookVenue(unlockedStub, { userId: 'random-band-member-42' });
      expect(perm.allowed).toBe(true);
      expect(perm.isLocked).toBe(false);
      expect(perm.reason).toBe('unlocked_community');
    });

    it('rejects non-owner edits on claimed/locked cards while permitting the claiming owner and admins', () => {
      const claimedLockedCard = {
        id: 'v-official-1',
        name: 'Saint Vitus Bar',
        city: 'Brooklyn',
        state_province: 'NY',
        status: 'claimed',
        claim_status: 'claimed',
        is_locked: true,
        locked_by: 'owner-uid-777',
        claimed_by: 'owner-uid-777',
        promoter_id: 'promoter-entity-55',
      };

      expect(isVenueClaimedOrLocked(claimedLockedCard)).toBe(true);

      // Non-owner is blocked
      const nonOwnerPerm = canUserEditBlackBookVenue(claimedLockedCard, {
        userId: 'other-user-123',
      });
      expect(nonOwnerPerm.allowed).toBe(false);
      expect(nonOwnerPerm.isLocked).toBe(true);
      expect(nonOwnerPerm.reason).toBe('claimed_locked');

      // Anonymous / unauthenticated actor is blocked
      const anonPerm = canUserEditBlackBookVenue(claimedLockedCard, null);
      expect(anonPerm.allowed).toBe(false);
      expect(anonPerm.reason).toBe('claimed_locked');

      // Claiming owner is allowed
      const ownerPerm = canUserEditBlackBookVenue(claimedLockedCard, {
        userId: 'owner-uid-777',
      });
      expect(ownerPerm.allowed).toBe(true);
      expect(ownerPerm.reason).toBe('owner_or_admin');

      // Entity-matched promoter owner is allowed
      const promoterEntityPerm = canUserEditBlackBookVenue(claimedLockedCard, {
        userId: 'staff-account-9',
        ownedEntityIds: ['promoter:promoter-entity-55'],
      });
      expect(promoterEntityPerm.allowed).toBe(true);
      expect(promoterEntityPerm.reason).toBe('owner_or_admin');

      // Admin is allowed
      const adminPerm = canUserEditBlackBookVenue(claimedLockedCard, {
        userId: 'admin-uid-1',
        isAdmin: true,
      });
      expect(adminPerm.allowed).toBe(true);
      expect(adminPerm.reason).toBe('owner_or_admin');
    });
  });
});
