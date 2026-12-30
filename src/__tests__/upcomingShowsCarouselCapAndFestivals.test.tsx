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

vi.mock('../services/locationService', () => ({
  getCurrentCoordinates: vi.fn().mockResolvedValue(null),
}));

import {
  buildUpcomingShowsAndCities,
  isUpcomingFestivalShow,
  UPCOMING_CAROUSEL_MAX_FEATURED,
} from '../utils/showDisplayUtils';
import { UpcomingShowsCarousel, type LiveTonightGig } from '../components/feed/UpcomingShowsCarousel';

function makeShow(overrides: Partial<LiveTonightGig> & { id: string }): LiveTonightGig {
  return {
    headliner: `Band ${overrides.id}`,
    venue: `Venue ${overrides.id}`,
    city: 'Dallas, TX',
    time: 'Doors 7:00 PM',
    rawDate: '2027-06-15',
    date: 'Jun 15, 2027',
    ...overrides,
  };
}

describe('Upcoming Shows carousel cap (50), festival inclusion, and ordering', () => {
  const dallasGps = { lat: 32.7767, lng: -96.797 };

  it('detects festivals via is_festival, category, multi-day flag/range, without falsely flagging tours', () => {
    expect(isUpcomingFestivalShow({ is_festival: true, headliner: 'Act' })).toBe(true);
    expect(isUpcomingFestivalShow({ category: 'festival', headliner: 'Act' })).toBe(true);
    expect(isUpcomingFestivalShow({ isMultiDayFest: true, headliner: 'Act' })).toBe(true);
    expect(
      isUpcomingFestivalShow({
        headliner: 'Dimmu Borgir',
        rawDate: '2027-08-13',
        end_date: '2027-08-15',
      })
    ).toBe(true);
    expect(
      isUpcomingFestivalShow({
        headliner: 'Dying Fetus',
        festival_name: 'Winter 2027 North American Tour',
        rawDate: '2027-02-14',
      })
    ).toBe(false);
  });

  it('caps featured upcoming events at 50 while guaranteeing remote festivals are included and not buried', () => {
    expect(UPCOMING_CAROUSEL_MAX_FEATURED).toBe(50);

    // 55 local Dallas shows + 2 far-away upcoming festivals
    const localDallasShows = Array.from({ length: 55 }, (_, i) =>
      makeShow({
        id: `local-${i + 1}`,
        headliner: `Local Band ${i + 1}`,
        venue: `Club ${i + 1}`,
        city: 'Dallas, TX',
        rawDate: `2027-06-${String(1 + (i % 28)).padStart(2, '0')}`,
      })
    );

    const remoteFest1 = makeShow({
      id: 'fest-hellsinki',
      headliner: 'Dimmu Borgir',
      festival_name: 'Hellsinki Metal Festival 2027',
      is_festival: true,
      venue: 'Helsinki Ice Hall',
      city: 'Helsinki, Finland',
      rawDate: '2027-08-13',
      end_date: '2027-08-15',
    });

    const remoteFest2 = makeShow({
      id: 'fest-mdf',
      headliner: 'Carcass',
      festival_name: 'Maryland Deathfest 2027',
      category: 'festival',
      venue: 'Power Plant Live',
      city: 'Baltimore, MD',
      rawDate: '2027-05-27',
      end_date: '2027-05-30',
    });

    const result = buildUpcomingShowsAndCities({
      liveEvents: [...localDallasShows, remoteFest1, remoteFest2],
      gpsCoords: dallasGps,
      selectedCity: 'ALL',
    });

    expect(result.totalFeaturedCount).toBe(57);
    expect(result.featuredByProximityGigs).toHaveLength(50);
    expect(result.filteredGigs).toHaveLength(50);

    const ids = result.featuredByProximityGigs.map((g) => g.id);
    // Both remote festivals MUST be included inside the 50-card cap
    expect(ids).toContain('fest-hellsinki');
    expect(ids).toContain('fest-mdf');

    // Clean balanced ordering: top 3 nearest local shows first, immediately followed by the 2 soonest festivals
    expect(ids.slice(0, 3).every((id) => id.startsWith('local-'))).toBe(true);
    expect(ids[3]).toBe('fest-mdf'); // May 2027 (sooner)
    expect(ids[4]).toBe('fest-hellsinki'); // Aug 2027
  });

  it('renders dynamic Nearest to You count up to 50, trailing See All Events card on >50, and lazy/async flyer images', () => {
    const shows60 = Array.from({ length: 60 }, (_, i) =>
      ({
        ...makeShow({
          id: `evt-${i + 1}`,
          headliner: `Metal Act ${i + 1}`,
          venue: `Stage ${i + 1}`,
          city: 'Dallas, TX',
          rawDate: `2027-07-${String(1 + (i % 28)).padStart(2, '0')}`,
        }),
        flyer_url: `https://cdn.example.com/flyer-${i + 1}.webp`,
      }) as LiveTonightGig
    );

    const htmlOver50 = renderToStaticMarkup(
      <UpcomingShowsCarousel
        isLiveTonightOpen={true}
        setIsLiveTonightOpen={() => {}}
        liveEvents={shows60}
        onSelectLiveTonight={() => {}}
        onOpenMapModal={() => {}}
        portalRole="band"
      />
    );

    expect(htmlOver50).toContain('50 Featured / 60 Dates');
    expect(htmlOver50).toContain('See All Events →');
    expect(htmlOver50).toContain('+10 more');
    expect(htmlOver50).toContain('loading="lazy"');
    expect(htmlOver50).toContain('decoding="async"');

    // When <= 50 upcoming events, do not render trailing overflow card
    const htmlUnder50 = renderToStaticMarkup(
      <UpcomingShowsCarousel
        isLiveTonightOpen={true}
        setIsLiveTonightOpen={() => {}}
        liveEvents={shows60.slice(0, 24)}
        onSelectLiveTonight={() => {}}
        onOpenMapModal={() => {}}
        portalRole="band"
      />
    );

    expect(htmlUnder50).toContain('24 Featured / 24 Dates');
    expect(htmlUnder50).not.toContain('See All Events →');
  });
});
