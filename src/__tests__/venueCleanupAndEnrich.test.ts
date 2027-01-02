import { describe, expect, it } from 'vitest';
import {
  areCitiesInSameMetro,
  detectDuplicateVenueMerges,
  inferVenueCountry,
  normalizeCityTypo,
  selectHighConfidenceMapboxFeature,
  shouldSkipGeocodingVenue,
  trimAddressPunctuation,
} from '../utils/venueCleanupUtils';

describe('venueCleanupUtils', () => {
  describe('inferVenueCountry', () => {
    it('re-tags Canadian provinces mistakenly labeled United States to Canada', () => {
      for (const prov of ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']) {
        const res = inferVenueCountry({
          city: 'Some City',
          state_province: prov,
          country: 'United States',
        });
        expect(res?.nextCountry).toBe('Canada');
      }
      expect(
        inferVenueCountry({ city: 'Montreal', state_province: 'Quebec', country: 'United States' })
          ?.nextCountry
      ).toBe('Canada');
    });

    it('infers United Kingdom for Glasgow and Netherlands for Leeuwarden', () => {
      expect(
        inferVenueCountry({ city: 'Glasgow', state_province: null, country: 'United States' })
          ?.nextCountry
      ).toBe('United Kingdom');
      expect(
        inferVenueCountry({ city: 'Leeuwarden', state_province: null, country: 'United States' })
          ?.nextCountry
      ).toBe('Netherlands');
    });

    it('uses unanimous non-US linked show countries without overriding conflicting signals', () => {
      expect(
        inferVenueCountry(
          { city: 'Oslo', state_province: null, country: 'United States' },
          ['Norway', 'Norway']
        )?.nextCountry
      ).toBe('Norway');

      // Conflicting linked show countries should fall back only if city is unambiguous
      expect(
        inferVenueCountry(
          { city: 'Springfield', state_province: null, country: 'United States' },
          ['Canada', 'United States']
        )
      ).toBeNull();
    });

    it('leaves valid US states and already-international countries untouched', () => {
      expect(
        inferVenueCountry({ city: 'Austin', state_province: 'TX', country: 'United States' })
      ).toBeNull();
      expect(
        inferVenueCountry({ city: 'London', state_province: null, country: 'United States' })
      ).toBeNull();
      expect(
        inferVenueCountry({ city: 'Glasgow', state_province: 'Scotland', country: 'United Kingdom' })
      ).toBeNull();
    });
  });

  describe('normalizeCityTypo', () => {
    it('fixes known city spelling typos and leaves clean names untouched', () => {
      expect(normalizeCityTypo('Colorodo Springs')).toBe('Colorado Springs');
      expect(normalizeCityTypo('Ausbury Park')).toBe('Asbury Park');
      expect(normalizeCityTypo('colorodo springs')).toBe('Colorado Springs');
      expect(normalizeCityTypo('Glasgow')).toBeNull();
      expect(normalizeCityTypo('Colorado Springs')).toBeNull();
    });
  });

  describe('trimAddressPunctuation', () => {
    it('trims trailing commas and stray whitespace without dropping internal commas', () => {
      expect(trimAddressPunctuation('1950 Market Center Blvd,')).toBe('1950 Market Center Blvd');
      expect(trimAddressPunctuation('  6700 Aloma Ave , ,  ')).toBe('6700 Aloma Ave');
      expect(trimAddressPunctuation('123 Main St, Suite 4B,')).toBe('123 Main St, Suite 4B');
      expect(trimAddressPunctuation('TBA')).toBe('');
      expect(trimAddressPunctuation(null)).toBe('');
    });
  });

  describe('detectDuplicateVenueMerges', () => {
    it('matches Conduit (Orlando vs Winter Park) and picks the stub with street_address as canonical', () => {
      expect(areCitiesInSameMetro('Orlando', 'FL', 'Winter Park', 'FL')).toBe(true);
      const { merges, conflicts } = detectDuplicateVenueMerges(
        [
          {
            id: 'conduit-orlando',
            name: 'Conduit',
            city: 'Orlando',
            state_province: 'FL',
            country: 'United States',
            address: null,
          },
          {
            id: 'conduit-wp',
            name: 'Conduit',
            city: 'Winter Park',
            state_province: 'FL',
            country: 'United States',
            address: '6700 Aloma Ave',
          },
        ],
        new Map([['conduit-orlando', ['show-1', 'show-2']]])
      );

      expect(conflicts).toHaveLength(0);
      expect(merges).toHaveLength(1);
      expect(merges[0].canonicalId).toBe('conduit-wp');
      expect(merges[0].duplicateId).toBe('conduit-orlando');
      expect(merges[0].showsReferencingDuplicate).toEqual(['show-1', 'show-2']);
    });

    it('matches Brushy Street vs Brushy Street Commons in Austin', () => {
      const { merges } = detectDuplicateVenueMerges([
        {
          id: 'brushy-short',
          name: 'Brushy Street',
          city: 'Austin',
          state_province: 'TX',
          address: null,
        },
        {
          id: 'brushy-full',
          name: 'Brushy Street Commons',
          city: 'Austin',
          state_province: 'TX',
          address: '501 Brushy St',
        },
      ]);

      expect(merges).toHaveLength(1);
      expect(merges[0].canonicalId).toBe('brushy-full');
      expect(merges[0].duplicateId).toBe('brushy-short');
    });

    it('refuses to merge venues with different populated street addresses or two protected stubs', () => {
      const diffAddr = detectDuplicateVenueMerges([
        { id: 'v1', name: 'The Warehouse', city: 'Dallas', state_province: 'TX', address: '100 Main St' },
        { id: 'v2', name: 'The Warehouse', city: 'Dallas', state_province: 'TX', address: '999 Oak Ave' },
      ]);
      expect(diffAddr.merges).toHaveLength(0);

      const twoProtected = detectDuplicateVenueMerges([
        { id: 'p1', name: 'Conduit', city: 'Orlando', state_province: 'FL', is_locked: true },
        { id: 'p2', name: 'Conduit', city: 'Winter Park', state_province: 'FL', claimed_by: 'user-1' },
      ]);
      expect(twoProtected.merges).toHaveLength(0);
      expect(twoProtected.conflicts).toHaveLength(1);
    });
  });

  describe('geocoding eligibility & Mapbox selection', () => {
    it('skips populated addresses, missing cities, and vague festival-only names', () => {
      expect(
        shouldSkipGeocodingVenue({ id: '1', name: 'Reggies', city: 'Chicago', address: '2105 S State St' }).skip
      ).toBe(true);
      expect(shouldSkipGeocodingVenue({ id: '2', name: 'Secret Club', city: '' }).skip).toBe(true);
      expect(
        shouldSkipGeocodingVenue({ id: '3', name: 'Maryland Deathfest', city: 'Baltimore' }).skip
      ).toBe(true);
      expect(
        shouldSkipGeocodingVenue({ id: '4', name: 'Reggies Rock Club', city: 'Chicago' }).skip
      ).toBe(false);
    });

    it('accepts only high-confidence poi/address features matching the city and trims commas', () => {
      const venue = { name: 'Conduit', city: 'Winter Park', state_province: 'FL', country: 'United States' };

      // Low relevance rejected
      expect(
        selectHighConfidenceMapboxFeature(
          [{ place_type: ['poi'], relevance: 0.65, place_name: 'Conduit, 6700 Aloma Ave, Winter Park, FL', center: [-81.3, 28.6] }],
          venue
        )
      ).toBeNull();

      // Bare city/place rejected
      expect(
        selectHighConfidenceMapboxFeature(
          [{ place_type: ['place'], relevance: 1.0, place_name: 'Winter Park, FL', center: [-81.3, 28.6] }],
          venue
        )
      ).toBeNull();

      // High-confidence POI accepted & trimmed
      const hit = selectHighConfidenceMapboxFeature(
        [
          {
            place_type: ['poi'],
            relevance: 0.96,
            place_name: 'Conduit, 6700 Aloma Ave, Winter Park, FL 32792',
            center: [-81.2981, 28.6062],
            context: [{ id: 'place.123', text: 'Winter Park' }],
          },
        ],
        venue
      );
      expect(hit).toEqual({
        address: '6700 Aloma Ave',
        lat: 28.6062,
        lng: -81.2981,
        relevance: 0.96,
        placeType: 'poi',
      });
    });
  });
});
