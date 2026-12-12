import { describe, it, expect } from 'vitest';
import {
  SEED_TOURS,
  isLegacyMockSeedTour,
  isTourVisibleToBand,
  isTourVisibleToPromoter,
  tourPackageManager,
  TourPackageRecord,
} from '../lib/tourPackageManager';
import { resolveLocationCoordinates } from '../lib/geoResolution';

describe('Tour package mock layer removal & cleanup', () => {
  it('does not bundle built-in mock seed tours', () => {
    expect(SEED_TOURS).toEqual([]);
  });

  it('flags retired mock seed tours while keeping real custom tours', () => {
    const legacyEuroMock: Partial<TourPackageRecord> = {
      id: 'tour-pkg-europe-summer',
      title: 'European Festival & Club Siege 2026',
      headlinerClientName: 'Virulent Excision',
      status: 'ACTIVE',
      bands: [{ id: 'pkg-ve1', name: 'Virulent Excision', role: 'headliner' } as any],
      stops: [{ id: 'pkg-eu1', venueName: 'Turock Essen', city: 'Essen', state: 'NRW' } as any],
    };

    const legacyWestCoastMock: Partial<TourPackageRecord> = {
      id: 'tour-pkg-fall-2026',
      title: 'West Coast Heavy Package 2026',
      headlinerClientName: 'Sanguisugabogg',
      status: 'ACTIVE',
    };

    const realUserTour: Partial<TourPackageRecord> = {
      id: 'tour-pkg-1765432100000',
      title: 'Autumn Euro Run 2026',
      headlinerClientName: 'Virulent Excision',
      status: 'ACTIVE',
      lineup_band_ids: ['band-123'],
      bands: [{ id: 'pkg-b-1', bandId: 'band-123', name: 'Virulent Excision', role: 'headliner' } as any],
      stops: [{ id: 'stop-1', venueName: 'Turock', city: 'Essen', state: 'NRW' } as any],
    };

    expect(isLegacyMockSeedTour(legacyEuroMock)).toBe(true);
    expect(isLegacyMockSeedTour(legacyWestCoastMock)).toBe(true);
    expect(isLegacyMockSeedTour(realUserTour)).toBe(false);

    expect(
      isTourVisibleToBand(legacyEuroMock, {
        bandId: 'band-123',
        bandName: 'Virulent Excision',
      })
    ).toBe(false);

    expect(
      isTourVisibleToPromoter(legacyEuroMock, {
        promoterId: 'prom-1',
        userId: 'user-1',
      })
    ).toBe(false);

    expect(
      isTourVisibleToBand(realUserTour, {
        bandId: 'band-123',
        bandName: 'Virulent Excision',
      })
    ).toBe(true);
  });

  it('ignores legacy mock seed show rows during DB show incorporation', () => {
    const targetList: TourPackageRecord[] = [];
    tourPackageManager.incorporateShowsFromDb(
      [
        {
          id: 'show-legacy-eu-1',
          show_name: 'European Festival & Club Siege 2026 - Essen',
          headliner: 'Virulent Excision',
          venue_name: 'Turock Essen',
          city: 'Essen',
          state_province: 'NRW',
          additional_notes: JSON.stringify({
            tour_id: 'tour-pkg-europe-summer',
            tour_title: 'European Festival & Club Siege 2026',
            stop_id: 'pkg-eu1',
          }),
        },
      ],
      targetList
    );

    expect(targetList).toHaveLength(0);
  });
});

describe('International & European geo coordinate resolution', () => {
  it('resolves Essen, NRW to Germany instead of the Gulf of Mexico', () => {
    const geo = resolveLocationCoordinates({
      city: 'Essen',
      state: 'NRW',
      venueName: 'Turock Essen',
    });

    expect(geo.lat).toBeGreaterThan(50);
    expect(geo.lat).toBeLessThan(53);
    expect(geo.lng).toBeGreaterThan(6);
    expect(geo.lng).toBeLessThan(8.5);
  });

  it('resolves country DE to Germany instead of Delaware (US)', () => {
    const geo = resolveLocationCoordinates({
      city: 'Bielefeld',
      country: 'DE',
      venueName: 'Forum Bielefeld',
    });

    expect(geo.lat).toBeGreaterThan(47);
    expect(geo.lng).toBeGreaterThan(5);
  });

  it('does not falsely match lowercase English stop words as US state codes', () => {
    const geo = resolveLocationCoordinates({
      city: 'Duisburg',
      state: 'NRW',
      venueName: 'Live in the Bunker or Hall',
    });

    expect(geo.lat).toBeGreaterThan(49);
    expect(geo.lng).toBeGreaterThan(5);
  });
});
