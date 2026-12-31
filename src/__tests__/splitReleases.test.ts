import { describe, it, expect, beforeEach } from 'vitest';
import {
  RELEASE_TYPES,
  computeEqualSplitShares,
  computeSplitPayoutAllocations,
  extractCollaboratorBandIds,
  formatSplitArtistCredit,
  getCoArtistNames,
  getReleaseSplitShares,
  getSplitSharesTotal,
  releaseIncludesBand,
} from '@/src/utils/splitReleaseUtils';
import {
  fetchReleasesFromDatabase,
  sanitizeReleaseForDb,
} from '@/src/services/releasesService';
import { invalidateSupabaseQueryCache } from '@/src/lib/supabaseQueryCache';
import { seedSupabaseTable } from '@/src/__tests__/mocks';

describe('First-class Split Releases & Proportional Payout Shares', () => {
  const BAND_A_ID = '11111111-1111-4111-8111-111111111111';
  const BAND_B_ID = '22222222-2222-4222-8222-222222222222';
  const BAND_C_ID = '33333333-3333-4333-8333-333333333333';
  const UNRELATED_ID = '99999999-9999-4999-8999-999999999999';

  beforeEach(() => {
    invalidateSupabaseQueryCache('releases:');
  });

  it('includes Split in RELEASE_TYPES and computes exact equal splits (50/50 and 33.34/33.33/33.33)', () => {
    expect(RELEASE_TYPES).toContain('Split');

    const twoWay = computeEqualSplitShares([
      { band_id: BAND_A_ID, band_name: 'Virulent Excision', is_primary: true },
      { band_id: BAND_B_ID, band_name: 'Mortician' },
    ]);
    expect(twoWay.map((s) => s.share_percent)).toEqual([50, 50]);
    expect(getSplitSharesTotal(twoWay)).toBe(100);
    expect(extractCollaboratorBandIds(twoWay)).toEqual([BAND_A_ID, BAND_B_ID]);

    const threeWay = computeEqualSplitShares([
      { band_id: BAND_B_ID, band_name: 'Mortician' },
      { band_id: BAND_A_ID, band_name: 'Virulent Excision', is_primary: true },
      { band_id: null, band_name: 'Off-Platform Gore Band', is_external: true },
    ]);
    // Primary band is placed first and absorbs the 0.01 rounding remainder
    expect(threeWay[0].band_name).toBe('Virulent Excision');
    expect(threeWay[0].is_primary).toBe(true);
    expect(threeWay.map((s) => s.share_percent)).toEqual([33.34, 33.33, 33.33]);
    expect(getSplitSharesTotal(threeWay)).toBe(100);
    expect(threeWay[2].band_id).toBeNull();
    expect(threeWay[2].is_external).toBe(true);
    expect(extractCollaboratorBandIds(threeWay)).toEqual([BAND_A_ID, BAND_B_ID]);
  });

  it('computes exact integer-cent proportional payout allocations without losing a penny', () => {
    const splitRelease = {
      id: 'rel-split-1',
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      type: 'Split',
      split_shares: computeEqualSplitShares([
        { band_id: BAND_A_ID, band_name: 'Virulent Excision', is_primary: true },
        { band_id: BAND_B_ID, band_name: 'Mortician' },
        { band_id: BAND_C_ID, band_name: 'Nile' },
      ]),
    };

    const alloc = computeSplitPayoutAllocations(1000, splitRelease);
    expect(alloc).toHaveLength(3);
    expect(alloc.reduce((sum, a) => sum + a.amount_cents, 0)).toBe(1000);
    expect(alloc.map((a) => a.amount_cents)).toEqual([334, 333, 333]);

    // Custom 60/40 split on $14.99 (1499 cents)
    const customAlloc = computeSplitPayoutAllocations(1499, {
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      type: 'Split',
      split_shares: [
        { band_id: BAND_A_ID, band_name: 'Virulent Excision', share_percent: 60, is_primary: true },
        { band_id: BAND_B_ID, band_name: 'Mortician', share_percent: 40 },
      ],
    });
    expect(customAlloc.reduce((sum, a) => sum + a.amount_cents, 0)).toBe(1499);
    expect(customAlloc.map((a) => a.amount_cents)).toEqual([899, 600]);
  });

  it('sanitizes split_shares & collaborator_band_ids and mirrors inside formats for pre-migration compatibility', () => {
    const sanitized = sanitizeReleaseForDb({
      id: 'rel-split-db-1',
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      title: 'Split From The Morgue',
      type: 'Split',
      split_shares: [
        { band_id: BAND_A_ID, band_name: 'Virulent Excision', share_percent: 50, is_primary: true },
        { band_id: BAND_B_ID, band_name: 'Mortician', share_percent: 50 },
        { band_id: null, band_name: 'Demo Grinder', share_percent: 0, is_external: true },
      ],
    });

    expect(sanitized.type).toBe('Split');
    expect(sanitized.split_shares).toHaveLength(3);
    expect(sanitized.collaborator_band_ids).toEqual([BAND_A_ID, BAND_B_ID]);
    expect(sanitized.formats.split_shares).toHaveLength(3);
    expect(sanitized.formats.collaborator_band_ids).toEqual([BAND_A_ID, BAND_B_ID]);

    // Pre-migration fallback: row has NO top-level split_shares column, only formats.split_shares
    const preMigrationRow = {
      id: 'rel-pre-mig',
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      type: 'Split',
      formats: {
        split_shares: sanitized.split_shares,
        collaborator_band_ids: sanitized.collaborator_band_ids,
      },
    };
    const hydratedShares = getReleaseSplitShares(preMigrationRow);
    expect(hydratedShares).toHaveLength(3);
    expect(formatSplitArtistCredit('Virulent Excision', hydratedShares)).toBe(
      'Virulent Excision / Mortician / Demo Grinder'
    );
    expect(getCoArtistNames(preMigrationRow, BAND_A_ID, 'Virulent Excision')).toEqual([
      'Mortician',
      'Demo Grinder',
    ]);
    expect(getCoArtistNames(preMigrationRow, BAND_B_ID, 'Mortician')).toEqual([
      'Virulent Excision',
      'Demo Grinder',
    ]);
  });

  it('surfaces Split releases in fetchReleasesFromDatabase and releaseIncludesBand for EVERY participating band', async () => {
    const splitRow = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      title: 'Two-Way Carnage',
      type: 'Split',
      release_date: '2026-06-01',
      split_shares: [
        { band_id: BAND_A_ID, band_name: 'Virulent Excision', share_percent: 50, is_primary: true },
        { band_id: BAND_B_ID, band_name: 'Mortician', share_percent: 50 },
      ],
      collaborator_band_ids: [BAND_A_ID, BAND_B_ID],
      formats: {
        split_shares: [
          { band_id: BAND_A_ID, band_name: 'Virulent Excision', share_percent: 50, is_primary: true },
          { band_id: BAND_B_ID, band_name: 'Mortician', share_percent: 50 },
        ],
        collaborator_band_ids: [BAND_A_ID, BAND_B_ID],
      },
      created_at: '2026-06-01T00:00:00.000Z',
    };

    const soloRow = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      band_id: BAND_A_ID,
      band: 'Virulent Excision',
      title: 'Solo EP',
      type: 'EP',
      release_date: '2025-01-01',
      created_at: '2025-01-01T00:00:00.000Z',
    };

    expect(releaseIncludesBand(splitRow, BAND_A_ID, 'Virulent Excision')).toBe(true);
    expect(releaseIncludesBand(splitRow, BAND_B_ID, 'Mortician')).toBe(true);
    expect(releaseIncludesBand(splitRow, UNRELATED_ID, 'Other Band')).toBe(false);

    seedSupabaseTable('releases', [splitRow, soloRow]);

    // Primary uploader sees both
    const bandAReleases = await fetchReleasesFromDatabase(undefined, BAND_A_ID);
    expect(bandAReleases.map((r) => r.title)).toEqual(
      expect.arrayContaining(['Two-Way Carnage', 'Solo EP'])
    );

    // Co-artist band sees the Split release too (but NOT the uploader's solo EP)
    const bandBReleases = await fetchReleasesFromDatabase(undefined, BAND_B_ID);
    expect(bandBReleases.map((r) => r.title)).toEqual(['Two-Way Carnage']);

    // Unrelated band sees neither
    const unrelatedReleases = await fetchReleasesFromDatabase(undefined, UNRELATED_ID);
    expect(unrelatedReleases).toHaveLength(0);
  });
});
