import { describe, it, expect } from 'vitest';
import {
  resolveBandScopeKey,
  getCreativesContractsKey,
  getCreativesRfpsKey,
  getCreativesFavoritesKey,
  getCreativesFollowedKey,
  getCreativesChatKey,
  deduplicateCreativeTalents,
  buildBandRoutingStopsFromShows,
  isSchemaCacheOrMissingTableError,
  toCreativeContractDbPayload,
  fromCreativeContractDbRow,
} from '../utils/creativesHubHelpers';

describe('Creatives Hub Band Scoping & Helpers', () => {
  it('namespaces all localStorage keys strictly per activeBandId', () => {
    const bandA = 'band-101';
    const bandB = 'band-202';

    expect(resolveBandScopeKey(bandA)).toBe('band-101');
    expect(resolveBandScopeKey('')).toBe('unscoped');
    expect(resolveBandScopeKey(undefined)).toBe('unscoped');

    expect(getCreativesContractsKey(bandA)).toBe('nexus_core_creative_contracts_v1_band-101');
    expect(getCreativesContractsKey(bandB)).toBe('nexus_core_creative_contracts_v1_band-202');
    expect(getCreativesContractsKey(bandA)).not.toBe(getCreativesContractsKey(bandB));

    expect(getCreativesRfpsKey(bandA)).not.toBe(getCreativesRfpsKey(bandB));
    expect(getCreativesFavoritesKey(bandA)).not.toBe(getCreativesFavoritesKey(bandB));
    expect(getCreativesFollowedKey(bandA)).not.toBe(getCreativesFollowedKey(bandB));
    expect(getCreativesChatKey(bandA)).not.toBe(getCreativesChatKey(bandB));
  });

  it('deduplicates talents by normalized id and normalized name (prevents duplicate Vortex Graphics)', () => {
    const deduped = deduplicateCreativeTalents([
      { id: 'db-uuid-1', name: 'Vortex Graphics', category: 'visual' },
      { id: 'c-vortex', name: '  vortex   graphics  ', category: 'visual' },
      { id: 'db-uuid-1', name: 'Vortex Other', category: 'visual' },
      { id: 'c-abyssal', name: 'Abyssal Mastering', category: 'audio' },
    ]);

    expect(deduped).toHaveLength(2);
    expect(deduped.map((t) => t.id)).toEqual(['db-uuid-1', 'c-abyssal']);
  });

  it('builds Tour Routing Intersect stops strictly from active band scheduled shows with zero hardcoded mock cities', () => {
    // Empty shows -> empty stops (never Berlin/Detroit/Chicago leaks)
    expect(buildBandRoutingStopsFromShows([], 'band-alpha', 'Alpha')).toEqual([]);
    expect(buildBandRoutingStopsFromShows(undefined, 'band-alpha', 'Alpha')).toEqual([]);

    const mixedShows = [
      { id: 's1', bandId: 'band-alpha', city: 'Austin', state: 'TX', date: '2026-10-15', venue: 'Mohawk' },
      { id: 's2', bandId: 'band-beta', city: 'Berlin', state: 'DE', date: '2026-10-18', venue: 'SO36' },
      { id: 's3', bandId: 'band-alpha', city: 'Denver, CO', date: '2026-10-12', venue: 'Hi-Dive' },
      { id: 's4', bandId: 'band-alpha', city: 'Austin', state: 'TX', date: '2026-10-15', venue: 'Mohawk' },
    ];

    const stops = buildBandRoutingStopsFromShows(mixedShows, 'band-alpha', 'Nightshade');
    expect(stops).toHaveLength(2);
    expect(stops[0]).toMatchObject({
      band_id: 'band-alpha',
      band_name: 'Nightshade',
      target_region: 'Denver, CO',
      start_date: '2026-10-12',
      venue_name: 'Hi-Dive',
    });
    expect(stops[1]).toMatchObject({
      band_id: 'band-alpha',
      band_name: 'Nightshade',
      target_region: 'Austin, TX',
      start_date: '2026-10-15',
      venue_name: 'Mohawk',
    });
  });

  it('detects Supabase schema-cache and missing-table error messages reliably', () => {
    expect(
      isSchemaCacheOrMissingTableError(
        "Could not find the table 'public.creative_package_orders' in the schema cache"
      )
    ).toBe(true);
    expect(isSchemaCacheOrMissingTableError('PGRST205: missing relation')).toBe(true);
    expect(isSchemaCacheOrMissingTableError('ERROR: 42P01: relation "creative_contracts_v1" does not exist')).toBe(true);
    expect(isSchemaCacheOrMissingTableError('Network timeout')).toBe(false);
    expect(isSchemaCacheOrMissingTableError('')).toBe(false);
  });

  it('attaches band_id, client_id, payer_id, created_by and round-trips contract payloads cleanly', () => {
    const uiContract = {
      id: 'contract-99',
      created_at: '2026-12-01T00:00:00.000Z',
      project_title: 'Tour Poster Pack',
      creative_id: 'c-vortex',
      creative_name: 'Vortex Graphics',
      creative_category: 'visual',
      band_name: 'Nightshade',
      fee: 450,
      timeline_days: 7,
      enforced_protocols: { vectorMaster: true },
      verified_protocols: {},
      status: 'production',
      payment_intent_id: 'pi_12345',
      useMilestones: true,
      milestones: [
        { id: 'm1', title: 'Sketch', percent: 50, amount: 225, status: 'locked' },
        { id: 'm2', title: 'Final', percent: 50, amount: 225, status: 'locked' },
      ],
      isRental: false,
    };

    const dbPayload = toCreativeContractDbPayload(uiContract, {
      activeBandId: 'band-alpha',
      userId: 'user-77',
    });

    expect(dbPayload.band_id).toBe('band-alpha');
    expect(dbPayload.client_id).toBe('user-77');
    expect(dbPayload.payer_id).toBe('user-77');
    expect(dbPayload.created_by).toBe('user-77');
    expect(dbPayload.payment_intent_id).toBe('pi_12345');
    expect(dbPayload.payout_funded_amount).toBe(450);
    expect(dbPayload.use_milestones).toBe(true);
    expect(dbPayload.is_rental).toBe(false);

    const hydrated = fromCreativeContractDbRow(dbPayload);
    expect(hydrated.useMilestones).toBe(true);
    expect(hydrated.isRental).toBe(false);
    expect(hydrated.fee).toBe(450);
    expect(hydrated.milestones).toHaveLength(2);
  });
});
