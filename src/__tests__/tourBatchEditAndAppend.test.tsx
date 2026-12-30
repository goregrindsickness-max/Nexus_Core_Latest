import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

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

vi.mock('../supabase', () => ({
  getSupabase: () => null,
  generateUUID: () => '00000000-0000-4000-8000-000000000099',
  ensureUUID: (id?: string) => id || '00000000-0000-4000-8000-000000000099',
  uploadShowFlyerToStorage: vi.fn(),
  syncCommunityShowToCloud: vi.fn(),
}));

import {
  findMatchingTourGroupForShow,
  groupShowsIntoExistingTours,
  resolveBatchStopFlyer,
} from '../components/social/modals/tourBatchEditUtils';
import { CreateCommunityShowModal } from '../components/social/modals/CreateCommunityShowModal';

describe('Tour Batch Edit & Non-Destructive Date Appending', () => {
  const sampleTourShows = [
    {
      id: 'show-1',
      headliner: 'Dying Fetus',
      tour_name: 'Fall Carnage Tour 2027',
      tour_group_slug: 'fall-carnage-tour-2027',
      date: '2027-10-01',
      city: 'Austin',
      state: 'TX',
      venue_name: 'Come and Take It Live',
      support_bands: 'Cryptopsy, Gorgasm',
      flyer_url: '',
      genre: 'Brutal Death Metal',
    },
    {
      id: 'show-2',
      headliner: 'Dying Fetus',
      tour_name: 'Fall Carnage Tour 2027',
      tour_group_slug: 'fall-carnage-tour-2027',
      date: '2027-10-02',
      city: 'Dallas',
      state: 'TX',
      venue_name: 'Trees',
      support_bands: 'Cryptopsy, Gorgasm',
      flyer_url: 'https://cdn.example.com/dallas-custom.jpg',
      genre: 'Brutal Death Metal',
    },
    {
      id: 'show-3',
      headliner: 'Dying Fetus',
      tour_name: 'Fall Carnage Tour 2027',
      tour_group_slug: 'fall-carnage-tour-2027',
      date: '2027-10-04',
      city: 'Houston',
      state: 'TX',
      venue_name: 'White Oak Music Hall',
      support_bands: 'Cryptopsy, Gorgasm',
      flyer_url: '',
      genre: 'Brutal Death Metal',
    },
    {
      id: 'show-partial-1',
      headliner: 'Suffocation',
      tour_name: 'Hymns North America 2027',
      date: '2027-11-10',
      city: 'Chicago',
      state: 'IL',
      venue_name: 'Reggies',
      flyer_url: '',
    },
    {
      id: 'show-standalone',
      headliner: 'Local Opener',
      date: '2027-09-12',
      city: 'San Antonio',
      state: 'TX',
      venue_name: 'Paper Tiger',
      flyer_url: 'https://cdn.example.com/local.jpg',
    },
  ];

  it('groups multi-stop tours and single-stop named tours while skipping unrelated standalone shows', () => {
    const groups = groupShowsIntoExistingTours(sampleTourShows);
    expect(groups).toHaveLength(2);

    const dyingFetusTour = groups.find((g) => g.headliner === 'Dying Fetus');
    expect(dyingFetusTour).toBeTruthy();
    expect(dyingFetusTour?.stops).toHaveLength(3);
    expect(dyingFetusTour?.missingPosterCount).toBe(2);
    expect(dyingFetusTour?.flyerUrl).toBe('https://cdn.example.com/dallas-custom.jpg');
    expect(dyingFetusTour?.supportBands).toEqual(['Cryptopsy', 'Gorgasm']);
    expect(dyingFetusTour?.dateRangeLabel).toBe('2027-10-01 → 2027-10-04');
    expect(dyingFetusTour?.stops.map((s) => s.existingShowId)).toEqual([
      'show-1',
      'show-2',
      'show-3',
    ]);

    // Single-stop tour with explicit tour_name is included so remaining dates can be appended later
    const suffocationTour = groups.find((g) => g.headliner === 'Suffocation');
    expect(suffocationTour).toBeTruthy();
    expect(suffocationTour?.stops).toHaveLength(1);
    expect(suffocationTour?.stops[0].existingShowId).toBe('show-partial-1');
    expect(suffocationTour?.missingPosterCount).toBe(1);
  });

  it('finds all connected stops for an edited show and seeds a 1-stop group for standalone shows', () => {
    const connected = findMatchingTourGroupForShow(sampleTourShows[0], sampleTourShows);
    expect(connected).toBeTruthy();
    expect(connected?.stops).toHaveLength(3);
    expect(connected?.tourGroupSlug).toBe('fall-carnage-tour-2027');
    expect(connected?.missingPosterCount).toBe(2);

    // Even a standalone show produces a 1-stop seed so user can expand it into a tour batch
    const standaloneSeed = findMatchingTourGroupForShow(sampleTourShows[4], sampleTourShows);
    expect(standaloneSeed).toBeTruthy();
    expect(standaloneSeed?.stops).toHaveLength(1);
    expect(standaloneSeed?.stops[0].existingShowId).toBe('show-standalone');
  });

  it('applies tour posters accurately in both overwrite-all and fill-missing modes', () => {
    const newTourPoster = 'https://cdn.example.com/new-tour-poster.jpg';
    const customStopPoster = 'https://cdn.example.com/dallas-custom.jpg';

    // overwrite-all pushes the shared tour poster across every connected stop
    expect(
      resolveBatchStopFlyer({
        stopFlyer: customStopPoster,
        sharedTourFlyer: newTourPoster,
        existingShowFlyer: customStopPoster,
        posterApplyMode: 'overwrite-all',
      })
    ).toBe(newTourPoster);

    // fill-missing keeps custom stop flyer and fills stops missing a flyer
    expect(
      resolveBatchStopFlyer({
        stopFlyer: customStopPoster,
        sharedTourFlyer: newTourPoster,
        existingShowFlyer: customStopPoster,
        posterApplyMode: 'fill-missing',
      })
    ).toBe(customStopPoster);

    expect(
      resolveBatchStopFlyer({
        stopFlyer: '',
        sharedTourFlyer: newTourPoster,
        existingShowFlyer: '',
        posterApplyMode: 'fill-missing',
      })
    ).toBe(newTourPoster);
  });

  it('renders CreateCommunityShowModal with Tour Batch tab unlocked during show editing', () => {
    const editHtml = renderToStaticMarkup(
      <CreateCommunityShowModal
        isOpen={true}
        onClose={() => {}}
        onSubmit={() => {}}
        editingShow={sampleTourShows[0]}
        portalRole="promoter"
      />
    );
    expect(editHtml).toContain('This Stop Only');
    expect(editHtml).toContain('Tour Dates (Batch)');
  });
});
