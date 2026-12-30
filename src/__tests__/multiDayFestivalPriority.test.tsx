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

vi.mock('../services/locationService', () => ({
  getCurrentCoordinates: vi.fn(async () => null),
}));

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
  venuesStore: {
    iterate: vi.fn(async () => {}),
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
  },
}));

vi.mock('../supabase', () => ({
  getSupabase: vi.fn(() => null),
  generateUUID: vi.fn(() => '11111111-1111-4111-8111-111111111111'),
  ensureUUID: vi.fn((val: string) => val || '11111111-1111-4111-8111-111111111111'),
  uploadShowFlyerToStorage: vi.fn(async () => ''),
  syncCommunityShowToCloud: vi.fn(async () => ({ synced: false })),
}));

vi.mock('../services/venueStubService', () => ({
  ensureBlackBookVenueStub: vi.fn(async () => ({ venueId: null, venue: null, created: false })),
  flushBlackBookVenuesInvalidation: vi.fn(),
  isPlaceholderVenueNameClient: vi.fn(() => false),
}));

import {
  getCleanHeadlinerForShow,
  getCommunityShowDisplayTitle,
  getCommunityShowPreviewLineup,
  getEffectiveFestivalName,
  isMultiDayFestivalShow,
} from '../utils/festivalDisplayHelpers';
import { getBandBillingRoleInShow } from '../utils/showDisplayUtils';
import { UpcomingShowsCarousel } from '../components/feed/UpcomingShowsCarousel';
import { CreateCommunityShowModal } from '../components/social/modals/CreateCommunityShowModal';

describe('Multi-day festival title priority', () => {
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

  it('prioritizes the festival name over headliners for multi-day festivals and leads lineup preview with headliners', () => {
    const hellsinkiFest = {
      id: 'fest-hellsinki-2027',
      headliner: 'Dimmu Borgir & Edguy',
      festival_name: 'Hellsinki Metal Festival 2027',
      date: '2027-08-06',
      rawDate: '2027-08-06',
      end_date: '2027-08-07',
      venue: 'Helsinki Ice Hall area (Nordis)',
      city: 'Helsinki',
      time: 'Doors 1:00 PM',
      price: 'Free',
      support_bands:
        'Biohazard, Raised Fist, Carcass, Sodom, Hypocrisy, Marduk, Unleashed, Immolation, Vader, Suffocation, Nile, Incantation, Kataklysm, Aborted, Decapitated, Gorguts, Bloodbath, Benediction, Asphyx, Pestilence',
    };

    expect(isMultiDayFestivalShow(hellsinkiFest)).toBe(true);
    expect(getEffectiveFestivalName(hellsinkiFest)).toBe('Hellsinki Metal Festival 2027');
    expect(getCommunityShowDisplayTitle(hellsinkiFest)).toBe('Hellsinki Metal Festival 2027');
    expect(getCommunityShowPreviewLineup(hellsinkiFest, 2)).toBe(
      'ft. Dimmu Borgir & Edguy, Biohazard +19'
    );
  });

  it('extracts and prioritizes festival name from additional_notes JSON on multi-day shows', () => {
    const notesFest = {
      id: 'fest-notes-1',
      headliner: 'Dimmu Borgir & Edguy',
      date: '2027-08-06',
      additional_notes: JSON.stringify({
        festival_name: 'Hellsinki Metal Festival 2027',
        end_date: '2027-08-07',
        format: 'multi_day',
      }),
      support_bands: 'Biohazard, Raised Fist',
    };

    expect(isMultiDayFestivalShow(notesFest)).toBe(true);
    expect(getCommunityShowDisplayTitle(notesFest)).toBe('Hellsinki Metal Festival 2027');
    expect(getCommunityShowPreviewLineup(notesFest, 2)).toBe(
      'ft. Dimmu Borgir & Edguy, Biohazard +1'
    );
  });

  it('extracts and prioritizes festival name from legacy multi-day parenthetical titles', () => {
    const legacyFest = {
      id: 'fest-legacy-1',
      name: 'Dimmu Borgir & Edguy (Hellsinki Metal Festival 2027)',
      headliner: 'Dimmu Borgir & Edguy',
      date: '2027-08-06',
      end_date: '2027-08-07',
      venue: 'Helsinki Ice Hall',
      city: 'Helsinki',
      support_bands: 'Biohazard, Raised Fist',
    };

    expect(isMultiDayFestivalShow(legacyFest)).toBe(true);
    expect(getEffectiveFestivalName(legacyFest)).toBe('Hellsinki Metal Festival 2027');
    expect(getCleanHeadlinerForShow(legacyFest)).toBe('Dimmu Borgir & Edguy');
    expect(getCommunityShowDisplayTitle(legacyFest)).toBe('Hellsinki Metal Festival 2027');
    expect(getCommunityShowPreviewLineup(legacyFest, 2)).toBe(
      'ft. Dimmu Borgir & Edguy, Biohazard +1'
    );
  });

  it('keeps prioritizing the headliner for single-night tour stops with a tour_name', () => {
    const singleNightStop = {
      id: 'single-stop-1',
      headliner: 'Suffocation',
      tour_name: 'Hymns from the Apocrypha Tour',
      date: '2027-03-14',
      venue: 'The Albatross',
      city: 'Jacksonville, FL',
      support_bands: 'Incantation, Mortician',
    };

    expect(isMultiDayFestivalShow(singleNightStop)).toBe(false);
    expect(getCommunityShowDisplayTitle(singleNightStop)).toBe('Suffocation');
    expect(getCommunityShowPreviewLineup(singleNightStop, 2)).toBe('w/ Incantation, Mortician');
  });

  it('preserves headliner band matching in showDisplayUtils when show name is the festival name', () => {
    const payload = {
      name: 'Hellsinki Metal Festival 2027',
      show_name: 'Hellsinki Metal Festival 2027',
      headliner: 'Dimmu Borgir & Edguy',
      festival_name: 'Hellsinki Metal Festival 2027',
      date: '2027-08-06',
      end_date: '2027-08-07',
      support_bands: 'Biohazard, Raised Fist',
    };

    expect(getBandBillingRoleInShow(payload, 'Dimmu Borgir & Edguy')).toBe('headliner');
    expect(getBandBillingRoleInShow(payload, 'Biohazard')).toBe('support');
  });

  it('renders the festival name instead of the headliner on UpcomingShowsCarousel preview cards for multi-day festivals', () => {
    const html = renderToStaticMarkup(
      <UpcomingShowsCarousel
        isLiveTonightOpen={true}
        setIsLiveTonightOpen={vi.fn()}
        onSelectLiveTonight={vi.fn()}
        liveEvents={[
          {
            id: 'fest-hellsinki-2027',
            headliner: 'Dimmu Borgir & Edguy',
            festival_name: 'Hellsinki Metal Festival 2027',
            venue: 'Helsinki Ice Hall area (Nordis)',
            city: 'Helsinki',
            time: 'Doors 1:00 PM',
            date: 'Aug 6 - 7, 2027',
            rawDate: '2027-08-06',
            end_date: '2027-08-07',
            price: 'Free',
            support_bands: 'Biohazard, Raised Fist, Carcass',
          } as any,
          {
            id: 'single-show-1',
            headliner: 'Suffocation',
            tour_name: 'Death Tour 2027',
            venue: 'The Albatross',
            city: 'Jacksonville, FL',
            time: 'Doors 7:30 PM',
            date: '2027-09-10',
            rawDate: '2027-09-10',
            price: '$25',
            support_bands: 'Incantation, Mortician',
          } as any,
        ]}
      />
    );

    // Multi-day festival card prioritizes festival name as headline & features headliner in lineup line
    expect(html).toContain('title="Hellsinki Metal Festival 2027"');
    expect(html).toContain('>Hellsinki Metal Festival 2027<');
    expect(html).toContain('ft. Dimmu Borgir &amp; Edguy, Biohazard +2');
    expect(html).toContain('Aug 6 – 7, 2027 (2d)');

    // Single-night tour stop still prioritizes the headliner
    expect(html).toContain('title="Suffocation"');
    expect(html).toContain('w/ Incantation, Mortician');
  });

  it('renders CreateCommunityShowModal cleanly without errors', () => {
    const html = renderToStaticMarkup(
      <CreateCommunityShowModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );
    expect(html).toContain('Live Preview');
    expect(html).toContain('Post Show Console');
  });
});
