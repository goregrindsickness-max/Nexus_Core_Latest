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
import {
  areSameCanonicalStop,
  buildCanonicalDeletionKeys,
  buildCanonicalStopKey,
  deduplicateCanonicalShows,
  findCanonicalMatchingShow,
  isShowInCanonicalDeletedSet,
  mergeCanonicalShowRecords,
  normalizeCityName,
  normalizeIsoDate,
  normalizeVenueName,
  resolveCanonicalTourGroupMeta,
} from '../utils/canonicalTourStopUtils';
import {
  findMatchingTourGroupForShow,
  groupShowsIntoExistingTours,
} from '../components/social/modals/tourBatchEditUtils';
import {
  buildUpcomingShowsAndCities,
  findMatchingExistingShowForBatchStop,
} from '../utils/showDisplayUtils';

describe('Canonical tour-stop normalization & matching', () => {
  it('normalizes dates, city names, and venue variants consistently', () => {
    expect(normalizeIsoDate('2027-03-05')).toBe('2027-03-05');
    expect(normalizeIsoDate('Mar 5, 2027')).toBe('2027-03-05');
    expect(normalizeCityName('Dallas, TX')).toBe('dallas');
    expect(normalizeCityName('Portland, OR (All Ages)')).toBe('portland');
    expect(normalizeVenueName('Sonia Live Music Venue', 'Cambridge')).toBe('sonia');
    expect(normalizeVenueName('The Black Sheep', 'Colorado Springs')).toBe('black sheep');
    expect(normalizeVenueName('The Masquerade (Purgatory)', 'Atlanta')).toBe('masquerade');
    expect(normalizeVenueName('Knitting Factory Spokane', 'Spokane, WA')).toBe('knitting factory');
  });

  it('matches co-headliner duplicates (Nile vs Nile & Coroner, Extermination Dismemberment vs & Organectomy)', () => {
    const nileSingle: Record<string, any> = {
      id: '06955f46-b129-49b1-abf1-50418ce0bdbb',
      headliner: 'Nile',
      show_date: '2027-03-05',
      city: 'Dallas',
      venue_name: 'AM/FM',
    };
    const nileTourStop: Record<string, any> = {
      id: '0064664c-2e3b-4a06-a414-0018cc6c3184',
      headliner: 'Nile & Coroner',
      show_date: '2027-03-05',
      city: 'Dallas, TX',
      venue_name: 'AM/FM',
      tour_group_slug: 'underworld-dissonance-tour',
    };

    expect(buildCanonicalStopKey(nileSingle)).toBe('2027-03-05|dallas|am fm');
    expect(buildCanonicalStopKey(nileTourStop)).toBe('2027-03-05|dallas|am fm');
    expect(areSameCanonicalStop(nileSingle, nileTourStop)).toBe(true);
    expect(findCanonicalMatchingShow([nileTourStop], nileSingle)?.id).toBe(nileTourStop.id);

    const extSingle: Record<string, any> = {
      id: 'f82f1d1e-943a-4a12-8351-bb1588fe01ff',
      headliner: 'Extermination Dismemberment',
      show_date: '2027-03-30',
      city: 'Dallas',
      venue_name: 'Three Links Deep Ellum',
    };
    const extTour: Record<string, any> = {
      id: 'c62d6928-3793-477a-80cd-b2129e849ad6',
      headliner: 'Extermination Dismemberment & Organectomy',
      show_date: '2027-03-30',
      city: 'Dallas, TX',
      venue_name: 'Three Links Deep Ellum',
      tour_group_slug: 'slam-annihilation-2027',
    };
    expect(areSameCanonicalStop(extSingle, extTour)).toBe(true);
  });

  it('catches Dying Fetus suburb/typo duplicates via co-headliner token + non-generic venue fallback', () => {
    const pairs = [
      [
        { headliner: 'Dying Fetus', show_date: '2027-02-14', city: 'Asbury Park', venue_name: 'House of Independents' },
        { headliner: 'Dying Fetus', show_date: '2027-02-14', city: 'Ausbury Park', venue_name: 'House of Independents' },
      ],
      [
        { headliner: 'Dying Fetus', show_date: '2027-02-17', city: 'Cambridge', venue_name: 'Sonia Live Music Venue' },
        { headliner: 'Dying Fetus', show_date: '2027-02-17', city: 'Boston', venue_name: 'Sonia' },
      ],
      [
        { headliner: 'Dying Fetus', show_date: '2027-02-20', city: 'New Kensington', venue_name: 'Preserving Underground' },
        { headliner: 'Dying Fetus', show_date: '2027-02-20', city: 'Pittsburgh', venue_name: 'Preserving Underground' },
      ],
      [
        { headliner: 'Dying Fetus', show_date: '2027-02-21', city: 'Lakewood', venue_name: "Mahall's" },
        { headliner: 'Dying Fetus', show_date: '2027-02-21', city: 'Cleveland', venue_name: "Mahall's" },
      ],
      [
        { headliner: 'Dying Fetus', show_date: '2027-02-26', city: 'Colorado Springs', venue_name: 'The Black Sheep' },
        { headliner: 'Dying Fetus', show_date: '2027-02-26', city: 'Colorodo Springs', venue_name: 'The Black Sheep' },
      ],
    ];

    for (const [canonical, dupe] of pairs) {
      expect(areSameCanonicalStop(canonical, dupe)).toBe(true);
    }
  });

  it('does not falsely merge unrelated bands at generic venues or different dates', () => {
    const showA = {
      id: 'a',
      headliner: 'Nile',
      show_date: '2027-03-05',
      city: 'Dallas',
      venue_name: 'TBA',
    };
    const showB = {
      id: 'b',
      headliner: 'Meshuggah',
      show_date: '2027-03-05',
      city: 'Dallas',
      venue_name: 'TBA',
    };
    expect(areSameCanonicalStop(showA, showB)).toBe(false);

    const diffDay = {
      id: 'c',
      headliner: 'Nile',
      show_date: '2027-03-06',
      city: 'Dallas',
      venue_name: 'AM/FM',
    };
    expect(areSameCanonicalStop(showA, diffDay)).toBe(false);
  });
});

describe('Rich-field merge policy', () => {
  it('keeps canonical tour_group_slug UUID & co-headliner billing while preserving richer fields and unioning support', () => {
    const singleShow: Record<string, any> = {
      id: '06955f46-b129-49b1-abf1-50418ce0bdbb',
      headliner: 'Nile',
      show_date: '2027-03-05',
      city: 'Dallas',
      venue_name: 'AM/FM',
      venue_address: '2614 Elm St, Dallas, TX',
      capacity: 650,
      price: '$35',
      day_of_show_price: '$40',
      flyer_url: 'https://cdn.example.com/nile-dallas-custom.webp',
      ticket_url: 'https://tickets.example.com/nile-dallas',
      ticket_tiers: [{ name: 'GA', price: 35 }],
      venue_id: 'venue-amfm-uuid',
      support_lineup: [{ band_name: 'Coroner' }, { band_name: 'Skeletal Remains' }],
    };

    const tourStop: Record<string, any> = {
      id: '0064664c-2e3b-4a06-a414-0018cc6c3184',
      headliner: 'Nile & Coroner',
      show_date: '2027-03-05',
      city: 'Dallas, TX',
      venue_name: 'AM/FM',
      tour_group_slug: 'underworld-dissonance-tour',
      festival_name: 'Underworld Dissonance Tour',
      price: 'Cover at Door',
      flyer_url: '',
      support_lineup: [{ band_name: 'Six Feet Under' }],
    };

    const merged = mergeCanonicalShowRecords<Record<string, any>>(singleShow, tourStop);
    expect(merged.id).toBe(tourStop.id);
    expect(merged.headliner).toBe('Nile & Coroner');
    expect(merged.tour_group_slug).toBe('underworld-dissonance-tour');
    expect(merged.venue_address).toBe('2614 Elm St, Dallas, TX');
    expect(merged.capacity).toBe(650);
    expect(merged.price).toBe('$35');
    expect(merged.day_of_show_price).toBe('$40');
    expect(merged.flyer_url).toBe('https://cdn.example.com/nile-dallas-custom.webp');
    expect(merged.ticket_url).toBe('https://tickets.example.com/nile-dallas');
    expect(merged.ticket_tiers).toEqual([{ name: 'GA', price: 35 }]);
    expect(merged.venue_id).toBe('venue-amfm-uuid');

    const supportNames = (merged.support_lineup || []).map((s: any) => s.band_name);
    expect(supportNames).toContain('Six Feet Under');
    expect(supportNames).toContain('Skeletal Remains');
    // Coroner is already in the co-headliner string, so it is excluded from support_lineup
    expect(supportNames).not.toContain('Coroner');
  });
});

describe('Tour grouping parity & single-card proximity dedup', () => {
  it('reconciles Dying Fetus 25 Winter 2027 stops + 5 Feb dupes + 8 mistyped 2026-03 past rows to 25 in both directory & Edit Full Tour', () => {
    const winter2027Stops: Record<string, any>[] = Array.from({ length: 25 }, (_, i) => ({
      id: `winter-2027-${String(i + 1).padStart(2, '0')}`,
      headliner: 'Dying Fetus',
      festival_name: 'Winter 2027 North American Tour',
      tour_group_slug: 'winter-2027-north-american-tour',
      show_date: `2027-02-${String(Math.min(28, 1 + i)).padStart(2, '0')}`,
      city:
        i === 0
          ? 'Asbury Park'
          : i === 1
          ? 'Cambridge'
          : i === 2
          ? 'New Kensington'
          : i === 3
          ? 'Lakewood'
          : i === 4
          ? 'Colorado Springs'
          : `City ${i + 1}`,
      venue_name:
        i === 0
          ? 'House of Independents'
          : i === 1
          ? 'Sonia Live Music Venue'
          : i === 2
          ? 'Preserving Underground'
          : i === 3
          ? "Mahall's"
          : i === 4
          ? 'The Black Sheep'
          : `Venue ${i + 1}`,
    }));

    const febDupes: Record<string, any>[] = [
      { id: 'eb8be76e-1', headliner: 'Dying Fetus', festival_name: 'Dying Fetus Tour', show_date: '2027-02-01', city: 'Ausbury Park', venue_name: 'House of Independents' },
      { id: '3c26e39a-2', headliner: 'Dying Fetus', festival_name: 'Dying Fetus Tour', show_date: '2027-02-02', city: 'Boston', venue_name: 'Sonia' },
      { id: 'd1530b9e-3', headliner: 'Dying Fetus', festival_name: 'Dying Fetus Tour', show_date: '2027-02-03', city: 'Pittsburgh', venue_name: 'Preserving Underground' },
      { id: 'ae8f4393-4', headliner: 'Dying Fetus', festival_name: 'Dying Fetus Tour', show_date: '2027-02-04', city: 'Cleveland', venue_name: "Mahall's" },
      { id: '3be381c7-5', headliner: 'Dying Fetus', festival_name: 'Dying Fetus Tour', show_date: '2027-02-05', city: 'Colorodo Springs', venue_name: 'The Black Sheep' },
    ];

    const mistypedPast2026: Record<string, any>[] = Array.from({ length: 8 }, (_, i) => ({
      id: `past-2026-03-${i + 1}`,
      headliner: 'Dying Fetus',
      festival_name: 'Dying Fetus Tour',
      show_date: `2026-03-${String(4 + i).padStart(2, '0')}`,
      city: `Past City ${i + 1}`,
      venue_name: `Past Venue ${i + 1}`,
    }));

    const rawDataset = [...winter2027Stops, ...febDupes, ...mistypedPast2026];
    const deduped = deduplicateCanonicalShows(rawDataset);

    // 25 Winter 2027 stops + 8 distinct past 2026-03 dates = 33 (the 5 Feb dupes collapsed cleanly)
    expect(deduped).toHaveLength(33);

    // Directory canonical grouping for winter-2027-north-american-tour
    const winterGroup = deduped.filter(
      (s) =>
        resolveCanonicalTourGroupMeta(s, { eraBucket: 'upcoming' })?.tourGroupSlug ===
        'winter-2027-north-american-tour'
    );
    expect(winterGroup).toHaveLength(25);

    // Edit Full Tour badge matching any Winter 2027 stop also sees exactly 25 stops (not 38!)
    const matchedTour = findMatchingTourGroupForShow(winter2027Stops[0], rawDataset);
    expect(matchedTour).not.toBeNull();
    expect(matchedTour?.stops).toHaveLength(25);
    expect(matchedTour?.tourGroupSlug).toBe('winter-2027-north-american-tour');
  });

  it('collapses distinct UUIDs for the same canonical stop inside groupShowsIntoExistingTours', () => {
    const bucket: Record<string, any>[] = [
      {
        id: 'uuid-1',
        headliner: 'Nile & Coroner',
        show_date: '2027-03-05',
        city: 'Dallas, TX',
        venue_name: 'AM/FM',
        tour_group_slug: 'underworld-dissonance-tour',
        festival_name: 'Underworld Dissonance Tour',
      },
      {
        id: 'uuid-2',
        headliner: 'Nile',
        show_date: '2027-03-05',
        city: 'Dallas',
        venue_name: 'AM/FM',
        tour_group_slug: 'underworld-dissonance-tour',
        day_of_show_price: '$35',
      },
    ];

    const groups = groupShowsIntoExistingTours(bucket);
    expect(groups).toHaveLength(1);
    expect(groups[0].stops).toHaveLength(1);
    expect(groups[0].stops[0].existingShowId).toBe('uuid-1');
    expect(groups[0].stops[0].door_price).toBe('$35');
  });

  it('emits only one proximity card for Nile when standalone single overlaps with Nile & Coroner tour stop', () => {
    const nileTourStops: Record<string, any>[] = Array.from({ length: 31 }, (_, idx) => ({
      id: idx === 4 ? '0064664c-2e3b-4a06-a414-0018cc6c3184' : `nile-tour-${idx + 1}`,
      headliner: 'Nile & Coroner',
      festival_name: 'Underworld Dissonance Tour',
      tour_group_slug: 'underworld-dissonance-tour',
      show_date: idx === 4 ? '2027-03-05' : `2027-03-${String(Math.min(31, idx + 1)).padStart(2, '0')}`,
      city: idx === 4 ? 'Dallas, TX' : `Tour City ${idx + 1}`,
      venue_name: idx === 4 ? 'AM/FM' : `Tour Venue ${idx + 1}`,
      status: 'Active',
    }));

    const standaloneNileSingle: Record<string, any> = {
      id: '06955f46-b129-49b1-abf1-50418ce0bdbb',
      headliner: 'Nile',
      show_date: '2027-03-05',
      city: 'Dallas',
      venue_name: 'AM/FM',
      price: '$35',
      status: 'Active',
    };

    const { featuredByProximityGigs, allValidUpcomingGigs } = buildUpcomingShowsAndCities<Record<string, any>>({
      liveEvents: [standaloneNileSingle, ...nileTourStops],
      userProfile: { city: 'Dallas, TX' },
    });

    expect(allValidUpcomingGigs).toHaveLength(31);
    expect(featuredByProximityGigs).toHaveLength(1);
    expect(featuredByProximityGigs[0].id).toBe('0064664c-2e3b-4a06-a414-0018cc6c3184');
    expect(featuredByProximityGigs[0].price).toBe('$35');
  });

  it('matches batch stop imports against existing standalone singles cleanly', () => {
    const existing = [
      {
        id: '06955f46-b129-49b1-abf1-50418ce0bdbb',
        headliner: 'Nile',
        show_date: '2027-03-05',
        city: 'Dallas',
        venue_name: 'AM/FM',
      },
    ];

    const match = findMatchingExistingShowForBatchStop(
      existing,
      'Nile & Coroner',
      '2027-03-05',
      'Dallas, TX',
      'AM/FM'
    );
    expect(match?.id).toBe('06955f46-b129-49b1-abf1-50418ce0bdbb');
  });
});

describe('Canonical deletion blacklisting', () => {
  it('blocks exact id and canonical stop:date|city|venue while ignoring bare headliner or headliner__date keys', () => {
    const validShow = {
      id: '0064664c-2e3b-4a06-a414-0018cc6c3184',
      headliner: 'Nile & Coroner',
      show_date: '2027-03-05',
      city: 'Dallas, TX',
      venue_name: 'AM/FM',
    };

    const legacyBlacklist = new Set(['nile', 'nile & coroner', 'nile__2027-03-05', 'nile & coroner__2027-03-05']);
    expect(isShowInCanonicalDeletedSet(validShow, legacyBlacklist)).toBe(false);

    const canonicalKeys = buildCanonicalDeletionKeys(validShow);
    expect(canonicalKeys).toContain('0064664c-2e3b-4a06-a414-0018cc6c3184');
    expect(canonicalKeys).toContain('stop:2027-03-05|dallas|am fm');

    expect(isShowInCanonicalDeletedSet(validShow, new Set([canonicalKeys[0]]))).toBe(true);
    expect(isShowInCanonicalDeletedSet(validShow, new Set([canonicalKeys[1]]))).toBe(true);

    const otherCitySameDay = {
      id: 'different-uuid',
      headliner: 'Nile & Coroner',
      show_date: '2027-03-05',
      city: 'Austin, TX',
      venue_name: 'Come and Take It Live',
    };
    expect(isShowInCanonicalDeletedSet(otherCitySameDay, new Set(canonicalKeys))).toBe(false);
  });
});
