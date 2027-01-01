import { describe, expect, it } from 'vitest';
import {
  buildShowCanonicalUpsertKey,
  buildShowImportPreview,
  computeShowImportDiff,
  findExistingShowForImport,
  mergeNonDestructiveSingleForm,
} from '../components/social/modals/showJsonImportDiff';
import { parseShowImportJson } from '../components/social/modals/showJsonImportUtils';
import {
  buildAppleMapsUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  buildVenueMapsQuery,
  findMatchingVenueByAddressKey,
  normalizeVenueAddressKey,
  resolveBidirectionalVenueAddress,
} from '../utils/venueAddressUtils';
import { buildVenueGoogleMapsUrl } from '../utils/blackBookHelpers';

describe('venueAddressUtils', () => {
  it('formats Google Maps search query using street_address when present and avoids duplicates', () => {
    expect(
      buildVenueMapsQuery({
        venue_name: 'The Albatross',
        street_address: '123 Main St',
        city: 'Jacksonville',
        state: 'FL',
        country: 'United States',
      })
    ).toBe('123 Main St, Jacksonville, FL, United States');

    expect(
      buildVenueMapsQuery({
        venue_name: 'The Albatross',
        street_address: '123 Main St, Jacksonville, FL',
        city: 'Jacksonville',
        state: 'FL',
        country: 'United States',
      })
    ).toBe('123 Main St, Jacksonville, FL, United States');
  });

  it('falls back to venue_name + city + state + country when street_address is missing/null/placeholder', () => {
    const query = buildVenueMapsQuery({
      venue_name: 'Mohawk',
      street_address: null,
      city: 'Austin',
      state: 'TX',
      country: 'United States',
    });
    expect(query).toBe('Mohawk, Austin, TX, United States');
    expect(query).not.toMatch(/null|undefined/i);

    expect(
      buildVenueMapsQuery({
        venue_name: 'TBA',
        street_address: 'TBA Street',
        city: 'Portland',
        state: 'OR',
        country: undefined,
      })
    ).toBe('Portland, OR');

    expect(
      buildVenueMapsQuery({
        venue_name: 'Live Venue',
        street_address: 'null',
        city: '',
        state: 'undefined',
        country: '',
      })
    ).toBe('');
  });

  it('builds valid Google and Apple Maps URLs with coordinate priority and clean fallback', () => {
    expect(
      buildGoogleMapsSearchUrl({
        name: 'Saint Vitus Bar',
        address: null,
        city: 'Brooklyn',
        state_province: 'NY',
      })
    ).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Saint Vitus Bar, Brooklyn, NY')}`
    );

    expect(
      buildGoogleMapsDirectionsUrl({
        venue_name: 'The Observatory',
        city: 'Santa Ana',
        state: 'CA',
      })
    ).toBe(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('The Observatory, Santa Ana, CA')}`
    );

    expect(
      buildGoogleMapsSearchUrl({
        name: 'Pinned Venue',
        lat: 30.2672,
        lng: -97.7431,
      })
    ).toBe('https://www.google.com/maps/search/?api=1&query=30.2672,-97.7431');

    expect(
      buildAppleMapsUrl({ venue_name: 'Mohawk', city: 'Austin', state: 'TX' }, 'directions')
    ).toBe(`https://maps.apple.com/?daddr=${encodeURIComponent('Mohawk, Austin, TX')}`);

    expect(buildVenueGoogleMapsUrl({ name: 'Reggies', city: 'Chicago', state: 'IL' })).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Reggies, Chicago, IL')}`
    );
    expect(buildGoogleMapsSearchUrl({ name: 'TBA', address: null, city: '' })).toBeNull();
  });

  it('normalizes venue keys consistently across show and venue shapes', () => {
    const venueKey = normalizeVenueAddressKey({
      name: 'The Reggies Rock Club',
      city: 'Chicago',
      state_province: 'IL',
    });
    const showKey = normalizeVenueAddressKey({
      venue_name: 'Reggies Rock',
      city: 'chicago',
      state: 'il',
    });
    expect(venueKey).toBe(showKey);
    expect(venueKey).toContain('reggies rock|chicago|il');

    const venues = [
      { id: 'v-1', name: 'The Albatross', city: 'Jacksonville', state_province: 'FL', address: '456 Bay St' },
      { id: 'v-2', name: 'Mohawk', city: 'Austin', state_province: 'TX', address: null },
    ];
    expect(
      findMatchingVenueByAddressKey(venues, {
        venue_name: 'Albatross',
        city: 'Jacksonville',
        state: 'FL',
      })?.id
    ).toBe('v-1');
  });

  it('resolves bidirectional venue street address fill non-destructively', () => {
    expect(resolveBidirectionalVenueAddress('', '456 Bay St')).toEqual({
      effectiveShowAddress: '456 Bay St',
      shouldUpdateVenueAddress: false,
      nextVenueAddress: '456 Bay St',
      source: 'venue',
    });

    expect(resolveBidirectionalVenueAddress('912 Red River St', null)).toEqual({
      effectiveShowAddress: '912 Red River St',
      shouldUpdateVenueAddress: true,
      nextVenueAddress: '912 Red River St',
      source: 'show',
    });

    expect(resolveBidirectionalVenueAddress('912 Red River St', '111 Old St')).toEqual({
      effectiveShowAddress: '912 Red River St',
      shouldUpdateVenueAddress: false,
      nextVenueAddress: '111 Old St',
      source: 'show',
    });

    expect(resolveBidirectionalVenueAddress('null', 'TBA')).toEqual({
      effectiveShowAddress: '',
      shouldUpdateVenueAddress: false,
      nextVenueAddress: '',
      source: 'none',
    });
  });
});

describe('showJsonImportDiff (Smart Upsert / Diff-Merge)', () => {
  const existingShows = [
    {
      id: 'show-100',
      headliner: 'Jungle Rot',
      title: 'Jungle Rot',
      date: '2027-03-14',
      show_date: '2027-03-14',
      city: 'Chicago',
      state_province: 'IL',
      country: 'United States',
      venue_name: 'Reggies Rock Club',
      venue_address: '2105 S State St',
      capacity: '400',
      day_of_show_price: '$25',
      presale_price: '$20',
      doors_time: '18:30',
      ticket_url: 'https://tickets.example.com/jr-chi',
      support_lineup: ['Exhumed', 'Gatecreeper'],
      notes: 'Original notes stay intact.',
    },
    {
      id: 'show-200',
      headliner: 'Necrot',
      title: 'Necrot',
      date: '2027-04-02',
      show_date: '2027-04-02',
      city: 'Austin',
      state_province: 'TX',
      country: 'United States',
      venue_name: 'Mohawk',
      venue_address: '',
      capacity: '600',
    },
  ];

  const existingVenues = [
    {
      id: 'v-chi',
      name: 'Reggies Rock Club',
      city: 'Chicago',
      state_province: 'IL',
      address: '2105 S State St',
    },
    {
      id: 'v-atx',
      name: 'Mohawk',
      city: 'Austin',
      state_province: 'TX',
      address: '912 Red River St',
    },
    {
      id: 'v-jax',
      name: 'The Albatross',
      city: 'Jacksonville',
      state_province: 'FL',
      address: null,
    },
  ];

  it('matches by explicit id before canonical key', () => {
    const parsed = parseShowImportJson(
      JSON.stringify({
        id: 'show-100',
        title: 'Jungle Rot (Special Set)',
        date: '2027-03-14',
        city: 'Chicago',
        state: 'IL',
        venue_name: null,
        capacity: null,
        street_address: null,
      })
    );
    expect(parsed.ok).toBe(true);
    const match = findExistingShowForImport(parsed.shows[0], existingShows);
    expect(match.matchedBy).toBe('id');
    expect(match.show?.id).toBe('show-100');
  });

  it('matches by canonical key (normalized title + date + city/state)', () => {
    const parsed = parseShowImportJson(
      JSON.stringify({
        title: 'jungle rot',
        date: '2027-03-14',
        city: 'Chicago',
        state: 'il',
        door_price: '$30',
      })
    );
    expect(parsed.ok).toBe(true);
    expect(buildShowCanonicalUpsertKey(parsed.shows[0])).toBe('jungle rot|2027-03-14|chicago|il');
    const match = findExistingShowForImport(parsed.shows[0], existingShows);
    expect(match.matchedBy).toBe('canonical');
    expect(match.show?.id).toBe('show-100');
  });

  it('never overwrites populated fields when incoming JSON has null/empty values and reports accurate diff count', () => {
    const parsed = parseShowImportJson(
      JSON.stringify({
        title: 'Jungle Rot',
        date: '2027-03-14',
        city: 'Chicago',
        state: 'IL',
        venue_name: null,
        street_address: null,
        capacity: null,
        door_price: '$30',
        presale_price: null,
        ticket_url: null,
        notes: 'Doors moved up 30 mins.',
      })
    );
    expect(parsed.ok).toBe(true);

    const diff = computeShowImportDiff(parsed.shows[0], 0, existingShows, existingVenues);
    expect(diff.status).toBe('update');
    expect(diff.changedFields).toEqual(['door_price', 'notes']);
    expect(diff.mergedImport.venueName).toBe('Reggies Rock Club');
    expect(diff.mergedImport.streetAddress).toBe('2105 S State St');
    expect(diff.mergedImport.capacity).toBe('400');
    expect(diff.mergedImport.presalePrice).toBe('$20');
    expect(diff.mergedImport.ticketUrl).toBe('https://tickets.example.com/jr-chi');
    expect(diff.mergedImport.doorPrice).toBe('$30');
    expect(diff.mergedImport.notes).toBe('Doors moved up 30 mins.');
    expect(diff.willUpdateVenueAddress).toBe(false);
  });

  it('classifies New, Update, Unchanged, and bidirectional venue stub address fills in preview summary', () => {
    const parsed = parseShowImportJson(
      JSON.stringify([
        // 1. Unchanged exact match
        {
          id: 'show-100',
          title: 'Jungle Rot',
          date: '2027-03-14',
          city: 'Chicago',
          state: 'IL',
          venue_name: 'Reggies Rock Club',
          door_price: '$25',
        },
        // 2. Update: show missing street_address, filled from Mohawk venue stub
        {
          title: 'Necrot',
          date: '2027-04-02',
          city: 'Austin',
          state: 'TX',
          venue_name: 'Mohawk',
          street_address: null,
        },
        // 3. New: has street_address for The Albatross stub which is missing one
        {
          title: 'Sanguisugabogg',
          date: '2027-05-01',
          city: 'Jacksonville',
          state: 'FL',
          venue_name: 'The Albatross',
          street_address: '456 Bay St',
        },
      ])
    );
    expect(parsed.ok).toBe(true);

    const preview = buildShowImportPreview(parsed.shows, existingShows, existingVenues);
    expect(preview.newCount).toBe(1);
    expect(preview.updateCount).toBe(1);
    expect(preview.unchangedCount).toBe(1);
    expect(preview.venueFillCount).toBe(1);
    expect(preview.venueStubUpdateCount).toBe(1);

    expect(preview.items[0].status).toBe('unchanged');

    expect(preview.items[1].status).toBe('update');
    expect(preview.items[1].filledAddressFromVenue).toBe(true);
    expect(preview.items[1].effectiveStreetAddress).toBe('912 Red River St');
    expect(preview.items[1].changedFields).toEqual(['street_address']);

    expect(preview.items[2].status).toBe('new');
    expect(preview.items[2].willUpdateVenueAddress).toBe(true);
    expect(preview.items[2].matchedVenue?.id).toBe('v-jax');
    expect(preview.items[2].effectiveStreetAddress).toBe('456 Bay St');
  });

  it('merges partial JSON into single-show form state without clearing existing fields', () => {
    const merged = mergeNonDestructiveSingleForm(
      {
        name: 'Jungle Rot',
        subgenresInput: 'death metal',
        festivalName: 'Winter Massacre',
        isMultiDayFest: false,
        date: '2027-03-14',
        endDate: '',
        doorsTime: '18:30',
        setTime: '20:00',
        supportBands: ['Exhumed'],
        venueName: 'Reggies Rock Club',
        venueAddress: '2105 S State St',
        city: 'Chicago',
        stateProvince: 'IL',
        country: 'United States',
        capacity: '400',
        dayOfShowPrice: '$25',
        presalePrice: '$20',
        ageRestriction: '21+',
        externalTicketUrl: 'https://tickets.example.com/jr',
        ticketTiers: [],
        flyerUrl: 'https://img.example.com/flyer.jpg',
        sourceUrl: 'https://source.example.com',
        showNotes: 'Keep me',
      },
      {
        title: '',
        subgenres: [],
        packageName: '',
        format: 'single_night',
        isMultiDayFest: false,
        date: '',
        endDate: '',
        doorsTime: '',
        showTime: '',
        supportLineup: [],
        venueName: '',
        streetAddress: '',
        city: '',
        state: '',
        country: '',
        capacity: '500',
        doorPrice: '',
        presalePrice: '',
        agePolicy: '',
        ticketUrl: '',
        customTicketTiers: [],
        flyerUrl: '',
        sourceUrl: '',
        notes: '',
        warnings: [],
      }
    );

    expect(merged.name).toBe('Jungle Rot');
    expect(merged.venueName).toBe('Reggies Rock Club');
    expect(merged.venueAddress).toBe('2105 S State St');
    expect(merged.capacity).toBe('500');
    expect(merged.showNotes).toBe('Keep me');
    expect(merged.supportBands).toEqual(['Exhumed']);
  });
});
