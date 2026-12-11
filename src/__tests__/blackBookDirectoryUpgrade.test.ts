import { describe, it, expect } from 'vitest';
import {
  BLACK_BOOK_PAGE_SIZE,
  buildVenueContactAction,
  buildVenueGoogleMapsUrl,
  computeVenueGenreFit,
  paginateBlackBookItems,
  sortBlackBookVenues,
} from '../utils/blackBookHelpers';

describe('Black Book Directory Upgrade Helpers', () => {
  const metalBand = {
    genre: 'Death Metal',
    micro_genres: ['Technical Death Metal', 'Slam'],
  };

  describe('computeVenueGenreFit', () => {
    it('returns VERIFIED HUB instead of fake 85% when venue lacks genuine genre metadata', () => {
      const legacySeededVenue = {
        id: 'v-seeded',
        name: 'MVP Sports Bar',
        city: 'Cincinnati',
        state: 'OH',
        genreFit: 85,
        genre_fit: 85,
        intelEntries: ['Verified place directory.', 'GPS: [39.10, -84.51] calibrated for tour routing.'],
      };

      const res = computeVenueGenreFit(legacySeededVenue, metalBand);
      expect(res.score).toBeNull();
      expect(res.label).toBe('VERIFIED HUB');
      expect(res.tier).toBe('verified');
      expect(res.hasMetadata).toBe(false);
    });

    it('computes high emerald fit when band genre overlaps venue tags or specs', () => {
      const heavyRoom = {
        id: 'v-heavy',
        name: 'The Sanctuary',
        genreFit: 85,
        sound_specs: 'Line array PA, sub-heavy room for Death Metal and Thrash tours',
      };

      const res = computeVenueGenreFit(heavyRoom, metalBand);
      expect(res.score).toBeGreaterThanOrEqual(80);
      expect(res.tier).toBe('high');
      expect(res.hasMetadata).toBe(true);
      expect(res.label).toBe(`${res.score}% FIT`);
    });

    it('computes medium violet fit for related heavy-adjacent rooms and low cyan fit for mismatches', () => {
      const hardcoreRoom = {
        id: 'v-hc',
        name: 'DIY Basement',
        genres: ['Hardcore', 'Punk'],
      };
      const jazzClub = {
        id: 'v-jazz',
        name: 'Velvet Jazz Lounge',
        genres: ['Jazz', 'Blues'],
      };

      const hcFit = computeVenueGenreFit(hardcoreRoom, metalBand);
      expect(hcFit.score).toBeGreaterThanOrEqual(60);
      expect(hcFit.score).toBeLessThan(80);
      expect(hcFit.tier).toBe('medium');

      const jazzFit = computeVenueGenreFit(jazzClub, metalBand);
      expect(jazzFit.score).toBeLessThan(60);
      expect(jazzFit.tier).toBe('low');
    });

    it('honors explicitly curated genreFit scores when genre_fit_verified is true', () => {
      const curated = {
        id: 'v-curated',
        name: 'Swine City Brewing',
        genreFit: 91,
        genre_fit_verified: true,
      };

      const res = computeVenueGenreFit(curated, null);
      expect(res.score).toBe(91);
      expect(res.tier).toBe('high');
      expect(res.label).toBe('91% FIT');
    });
  });

  describe('sortBlackBookVenues', () => {
    const anchor = { lat: 39.1031, lng: -84.512 }; // Cincinnati
    const sample = [
      {
        id: 'a',
        name: 'Zebra Room',
        city: 'Columbus',
        lat: 39.9612,
        lng: -82.9988, // ~100 mi
        genres: ['Jazz'],
        payoutRating: 4.0,
      },
      {
        id: 'b',
        name: 'Alpha Pit',
        city: 'Cincinnati',
        lat: 39.11,
        lng: -84.52, // < 2 mi
        genres: ['Death Metal', 'Metal'],
        payoutRating: 4.8,
      },
      {
        id: 'c',
        name: 'MVP Sports Bar',
        city: 'Hamilton',
        // no coordinates
        is_standby_open: true,
        payoutRating: 4.5,
      },
    ];

    it('sorts by genre_match putting strongest band-matched rooms first', () => {
      const sorted = sortBlackBookVenues(sample, 'genre_match', metalBand, anchor);
      expect(sorted.map((v) => v.id)).toEqual(['b', 'a', 'c']);
    });

    it('sorts by nearest using Haversine distance and places unlocated rooms last', () => {
      const sorted = sortBlackBookVenues(sample, 'nearest', metalBand, anchor);
      expect(sorted.map((v) => v.id)).toEqual(['b', 'a', 'c']);
    });

    it('sorts alphabetically A-Z by venue name', () => {
      const sorted = sortBlackBookVenues(sample, 'alpha', metalBand, anchor);
      expect(sorted.map((v) => v.id)).toEqual(['b', 'c', 'a']);
    });
  });

  describe('paginateBlackBookItems', () => {
    it('renders 20 items per page and increments cleanly on load more', () => {
      const items = Array.from({ length: 55 }, (_, i) => ({ id: `v-${i}` }));
      const page1 = paginateBlackBookItems(items, BLACK_BOOK_PAGE_SIZE);
      expect(page1.visibleItems).toHaveLength(20);
      expect(page1.shownCount).toBe(20);
      expect(page1.totalCount).toBe(55);
      expect(page1.hasMoreLocal).toBe(true);
      expect(page1.remainingCount).toBe(35);

      const page2 = paginateBlackBookItems(items, BLACK_BOOK_PAGE_SIZE * 2);
      expect(page2.visibleItems).toHaveLength(40);
      expect(page2.remainingCount).toBe(15);

      const page3 = paginateBlackBookItems(items, BLACK_BOOK_PAGE_SIZE * 3);
      expect(page3.visibleItems).toHaveLength(55);
      expect(page3.hasMoreLocal).toBe(false);
      expect(page3.remainingCount).toBe(0);
    });
  });

  describe('buildVenueGoogleMapsUrl & buildVenueContactAction', () => {
    it('prefers lat/lng coordinates for Google Maps links and falls back to address', () => {
      expect(
        buildVenueGoogleMapsUrl({ name: 'Bogarts', lat: 39.1292, lng: -84.5091 })
      ).toBe('https://www.google.com/maps/search/?api=1&query=39.1292,-84.5091');

      expect(
        buildVenueGoogleMapsUrl({
          name: 'Swine City Brewing',
          address: '4614 Industry Dr',
          city: 'Fairfield',
          state: 'OH',
        })
      ).toContain('Swine%20City%20Brewing');
    });

    it('builds mailto or tel links when contact data exists and returns null otherwise', () => {
      expect(
        buildVenueContactAction({ booking_email: 'book@venue.org', phone: '513-555-0100' })
      ).toEqual({
        type: 'email',
        value: 'book@venue.org',
        href: 'mailto:book@venue.org',
        label: 'Contact',
      });

      expect(buildVenueContactAction({ phone: '(513) 555-0199' })).toEqual({
        type: 'phone',
        value: '(513) 555-0199',
        href: 'tel:5135550199',
        label: 'Call',
      });

      expect(buildVenueContactAction({ name: 'No Contact Room' })).toBeNull();
    });
  });
});
