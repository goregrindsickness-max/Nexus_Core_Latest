import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

vi.mock('../lib/tourPackageManager', () => ({
  tourPackageManager: {
    getAllTours: vi.fn(() => []),
  },
}));

vi.mock('../utils/indexedDB', () => ({
  showsStore: {
    iterate: vi.fn(async () => {}),
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
  },
}));

vi.mock('../supabase', () => ({
  getSupabase: vi.fn(() => null),
}));

vi.mock('../lib/supabaseQueryCache', () => ({
  cachedSupabaseQuery: vi.fn(async () => ({ data: [], error: null })),
  fetchCachedShowsList: vi.fn(async () => []),
  getLastShowsLoadError: vi.fn(() => null),
  invalidateSupabaseQueryCache: vi.fn(),
}));

import {
  extractParentheticalFestivalName,
  isFestivalStopCandidate,
  isStandaloneSingleCityFestivalGroup,
  resolveCanonicalTourGroupMeta,
  sanitizeHeadlinerFormatting,
  selectPrimaryTourHeadliner,
} from '../utils/canonicalTourStopUtils';
import {
  findMatchingTourGroupForShow,
  groupShowsIntoExistingTours,
} from '../components/social/modals/tourBatchEditUtils';
import { EventsDirectoryModal } from '../components/social/modals/EventsDirectoryModal';

const COSMIC_DECAY_STOPS = [
  {
    id: 'cd-stop-1',
    headliner: 'Wormed',
    tour_name: 'Cosmic Decay 2027',
    date: '2027-05-05',
    rawDate: '2027-05-05',
    venue: 'Backstage Club',
    city: 'Munich, Germany',
    price: '$28',
    support_bands: 'Unmerciful, Rottenness',
    genre: 'Brutal Technical Death Metal',
  },
  {
    id: 'cd-stop-2',
    headliner: 'Unmerciful & Rottenness (Obliteration Fest',
    tour_name: 'Cosmic Decay 2027',
    date: '2027-05-06',
    rawDate: '2027-05-06',
    venue: 'Jugendhaus Zinsholz',
    city: 'Ostfildern-Ruit, Germany',
    price: '$30',
    support_bands: 'Wormed, Anal Stabwound',
    genre: 'Brutal Death Metal',
  },
  {
    id: 'cd-stop-3',
    headliner: 'Wormed',
    tour_name: 'Cosmic Decay 2027',
    date: '2027-05-07',
    rawDate: '2027-05-07',
    venue: 'Baroeg',
    city: 'Rotterdam, Netherlands',
    price: '$28',
    support_bands: 'Unmerciful, Rottenness',
    genre: 'Brutal Technical Death Metal',
  },
];

const HELSINKI_FESTIVAL_SHOW = {
  id: 'fest-helsinki-2027',
  headliner: 'Dimmu Borgir & Edguy',
  tour_name: 'Helsinki Metal Festival 2027',
  festival_name: 'Helsinki Metal Festival 2027',
  date: '2027-08-06',
  rawDate: '2027-08-06',
  end_date: '2027-08-07',
  venue: 'Helsinki Ice Hall (Nordis)',
  city: 'Helsinki, Finland',
  price: '€165',
  support_bands: 'Biohazard, Carcass, Sodom',
  genre: 'Extreme Metal',
  is_festival: true,
};

describe('Cosmic Decay 2027 tour merging & dedicated Festivals routing', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    vi.stubGlobal('window', {
      localStorage: {
        getItem: vi.fn(() => null),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
  });

  it('merges Cosmic Decay 2027 stops sharing normalized tourName and eraBucket despite different headliner strings', () => {
    const meta1 = resolveCanonicalTourGroupMeta(COSMIC_DECAY_STOPS[0], { eraBucket: 'upcoming' });
    const meta2 = resolveCanonicalTourGroupMeta(COSMIC_DECAY_STOPS[1], { eraBucket: 'upcoming' });
    const meta3 = resolveCanonicalTourGroupMeta(COSMIC_DECAY_STOPS[2], { eraBucket: 'upcoming' });

    expect(meta1?.hasExplicitTour).toBe(true);
    expect(meta2?.hasExplicitTour).toBe(true);
    expect(meta1?.key).toBe(meta2?.key);
    expect(meta2?.key).toBe(meta3?.key);

    // Past era stays separated from upcoming era
    const metaPast = resolveCanonicalTourGroupMeta(COSMIC_DECAY_STOPS[0], { eraBucket: 'past' });
    expect(metaPast?.key).not.toBe(meta1?.key);

    expect(selectPrimaryTourHeadliner(COSMIC_DECAY_STOPS)).toBe('Wormed');
  });

  it('cleans unclosed parenthesis and redundant venue parentheticals on headliner formatting', () => {
    expect(
      sanitizeHeadlinerFormatting('Unmerciful & Rottenness (Obliteration Fest', 'Jugendhaus Zinsholz')
    ).toBe('Unmerciful & Rottenness (Obliteration Fest)');

    expect(
      sanitizeHeadlinerFormatting('Unmerciful & Rottenness (Jugendhaus Zinsholz', 'Jugendhaus Zinsholz')
    ).toBe('Unmerciful & Rottenness');

    expect(extractParentheticalFestivalName(COSMIC_DECAY_STOPS[1])).toBe('Obliteration Fest');
    expect(isFestivalStopCandidate(COSMIC_DECAY_STOPS[1])).toBe(true);
  });

  it('groups Cosmic Decay 2027 into one tour in tourBatchEditUtils and matches the festival stop to the tour', () => {
    const tours = groupShowsIntoExistingTours(COSMIC_DECAY_STOPS);
    expect(tours).toHaveLength(1);
    expect(tours[0].tourName).toBe('Cosmic Decay 2027');
    expect(tours[0].headliner).toBe('Wormed');
    expect(tours[0].stops).toHaveLength(3);

    const matched = findMatchingTourGroupForShow(COSMIC_DECAY_STOPS[1], tours);
    expect(matched?.tourName).toBe('Cosmic Decay 2027');
  });

  it('identifies standalone single-city festivals vs multi-city tours containing a festival date', () => {
    expect(isStandaloneSingleCityFestivalGroup([HELSINKI_FESTIVAL_SHOW], 'Helsinki Metal Festival 2027')).toBe(true);
    expect(isStandaloneSingleCityFestivalGroup(COSMIC_DECAY_STOPS, 'Cosmic Decay 2027')).toBe(false);
  });

  it('renders Cosmic Decay 2027 as one tour in Tours tab and excludes standalone Helsinki Metal Festival 2027', () => {
    const html = renderToStaticMarkup(
      <EventsDirectoryModal
        isOpen={true}
        onClose={vi.fn()}
        selectedMapEvent={null}
        setSelectedMapEvent={vi.fn()}
        selectedCityFilter="all"
        setSelectedCityFilter={vi.fn()}
        mapFilterGenre="all"
        setMapFilterGenre={vi.fn()}
        userProfile={null}
        initialViewMode="tours"
        liveEvents={[...COSMIC_DECAY_STOPS, HELSINKI_FESTIVAL_SHOW]}
      />
    );

    // Tab counts reflect 1 tour package and 2 discoverable festivals (Helsinki + Obliteration Fest)
    expect(html).toContain('Tours (1)');
    expect(html).toContain('Festivals (2)');

    // Cosmic Decay 2027 is unified as 1 Multi-City Tour with 3 Dates and Wormed as headliner
    expect(html).toContain('Cosmic Decay 2027');
    expect(html).toContain('3 Dates');
    expect(html).toContain('Headliner: Wormed');
    expect(html).toContain('1 tour packages');

    // Helsinki Metal Festival 2027 is NOT rendered inside the Tours tab
    expect(html).not.toContain('Helsinki Metal Festival 2027');
  });

  it('routes Helsinki Metal Festival 2027 and tour-date Obliteration Fest into the dedicated Festivals tab with Festival badges', () => {
    const html = renderToStaticMarkup(
      <EventsDirectoryModal
        isOpen={true}
        onClose={vi.fn()}
        selectedMapEvent={null}
        setSelectedMapEvent={vi.fn()}
        selectedCityFilter="all"
        setSelectedCityFilter={vi.fn()}
        mapFilterGenre="all"
        setMapFilterGenre={vi.fn()}
        userProfile={null}
        initialViewMode="festivals"
        liveEvents={[...COSMIC_DECAY_STOPS, HELSINKI_FESTIVAL_SHOW]}
      />
    );

    expect(html).toContain('Upcoming Festivals &amp; Open Airs');
    expect(html).toContain('2 festivals');

    // Standalone Helsinki Metal Festival 2027 renders with Festival badge, NOT Multi-City Tour
    expect(html).toContain('Helsinki Metal Festival 2027');
    expect(html).toContain('Headlining: Dimmu Borgir &amp; Edguy');
    expect(html).toContain('Festival');
    expect(html).not.toContain('Multi-City Tour');

    // Tour-date festival stop (Obliteration Fest) is also discoverable in Festivals with a parent tour jump button
    expect(html).toContain('Obliteration Fest');
    expect(html).toContain('Featuring: Unmerciful &amp; Rottenness');
    expect(html).toContain('Cosmic Decay 2027 (3 Dates)');
    // Unclosed parenthesis formatting is cleaned up
    expect(html).not.toContain('Unmerciful &amp; Rottenness (Obliteration Fest<');
  });
});
