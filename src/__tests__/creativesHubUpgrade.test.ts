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
import {
  parseTurnaroundDays,
  computeDefaultDueDate,
  getDeadlineUrgency,
  deriveContractPipelineStage,
  mapDbPitchStatus,
  expandDateRangeIso,
} from '../components/portals/Creative/CreativeJobsWorkflow';
import {
  CREATIVE_PACKAGE_PUBLISH_CATEGORIES,
  CREATIVE_PACKAGE_STARTER_PRESETS,
  buildCreativePackageShareUrl,
} from '../components/creatives/CreativeServicePackagesView';
import {
  calculateSplitPayoutAmount,
  sanitizeHandleSearchToken,
  parseBudgetAmount,
} from '../components/portals/Creative/CreativeAlliancesView';
import {
  CREATIVE_BILLING_MATRIX,
  CREATIVE_GEAR_PRESETS,
  resolveCreativePlanTier,
  getCreativeTierButtonAction,
} from '../components/portals/Creative/CreativeSettingsTab';
import { computeSettingsSectionNumbers } from '../components/SettingsView';
import { CREATIVE_HELP_TOPIC_IDS } from '../components/HelpDeskView';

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

  it('computes turnaround default due dates, 48h deadline warnings, pipeline stages, and pitch statuses accurately', () => {
    expect(parseTurnaroundDays('3–7 Days')).toBe(7);
    expect(parseTurnaroundDays('2 Weeks')).toBe(14);
    expect(parseTurnaroundDays('48 Hours')).toBe(2);

    const anchor = new Date(2026, 11, 20, 12, 0, 0); // Dec 20, 2026
    expect(computeDefaultDueDate('5 Days', anchor)).toBe('2026-12-25');

    // Due tomorrow (<48h) triggers warning
    const dueTomorrow = getDeadlineUrgency('2026-12-21', false, anchor);
    expect(dueTomorrow.isDueSoon).toBe(true);
    expect(dueTomorrow.isOverdue).toBe(false);

    // Due in 6 days does not trigger warning
    const dueLater = getDeadlineUrgency('2026-12-26', false, anchor);
    expect(dueLater.isDueSoon).toBe(false);
    expect(dueLater.isOverdue).toBe(false);

    // Past due triggers overdue warning unless already delivered
    const overdue = getDeadlineUrgency('2026-12-18', false, anchor);
    expect(overdue.isDueSoon).toBe(true);
    expect(overdue.isOverdue).toBe(true);
    expect(getDeadlineUrgency('2026-12-18', true, anchor).isDueSoon).toBe(false);

    // Pipeline stage derivation
    expect(deriveContractPipelineStage(undefined, false, false)).toBe('awaiting_deposit');
    expect(deriveContractPipelineStage(undefined, true, false)).toBe('in_progress');
    expect(deriveContractPipelineStage(undefined, true, true)).toBe('final_delivered');
    expect(
      deriveContractPipelineStage(
        {
          currentRound: 'Round 1',
          proofs: [],
          finalApproved: false,
          techPresets: [],
          techCheckedItems: {},
          pipelineStage: 'revisions',
        },
        true,
        false
      )
    ).toBe('revisions');

    // Pitch status normalization
    expect(mapDbPitchStatus('submitted')).toBe('sent');
    expect(mapDbPitchStatus('viewed')).toBe('viewed');
    expect(mapDbPitchStatus('shortlisted')).toBe('shortlisted');
    expect(mapDbPitchStatus('rejected')).toBe('declined');
  });

  it('expands single-day and multi-day availability lockout ranges safely across month boundaries', () => {
    expect(expandDateRangeIso('2026-12-23')).toEqual(['2026-12-23']);
    expect(expandDateRangeIso('2026-12-23', '')).toEqual(['2026-12-23']);
    // End date before start date safely falls back to single day
    expect(expandDateRangeIso('2026-12-23', '2026-12-20')).toEqual(['2026-12-23']);
    // Multi-day range across year boundary
    expect(expandDateRangeIso('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    // Respects maxDays cap
    expect(expandDateRangeIso('2026-01-01', '2026-04-01', 5)).toHaveLength(5);
    expect(expandDateRangeIso('invalid')).toEqual([]);
  });

  it('provides valid Creative Package starter presets and clean shareable package links', () => {
    expect(CREATIVE_PACKAGE_STARTER_PRESETS.length).toBeGreaterThanOrEqual(3);
    for (const preset of CREATIVE_PACKAGE_STARTER_PRESETS) {
      expect(CREATIVE_PACKAGE_PUBLISH_CATEGORIES).toContain(preset.category);
      expect(preset.title.trim().length).toBeGreaterThan(3);
      expect(preset.turnaroundDays).toBeGreaterThanOrEqual(1);
      expect(preset.revisionsIncluded).toBeGreaterThanOrEqual(0);
      expect(preset.description.trim().length).toBeGreaterThan(10);
    }

    expect(buildCreativePackageShareUrl({ id: 'pkg-123' }, '@vortexgraphics')).toBe(
      'https://nexus-core.app/vortexgraphics?package=pkg-123'
    );
    expect(buildCreativePackageShareUrl({ id: 'pkg-123' }, '')).toBe(
      'https://nexus-core.app/creatives?package=pkg-123'
    );
  });

  it('calculates collaborator dollar payouts, sanitizes handle searches, and parses fee strings cleanly', () => {
    expect(calculateSplitPayoutAmount(500, 60)).toBe(300);
    expect(calculateSplitPayoutAmount(500, 40)).toBe(200);
    expect(calculateSplitPayoutAmount(333.33, 33.33)).toBe(111.1);
    expect(calculateSplitPayoutAmount(0, 50)).toBe(0);
    expect(calculateSplitPayoutAmount(-100, 50)).toBe(0);

    expect(sanitizeHandleSearchToken('@@vortex_art')).toBe('vortex_art');
    expect(sanitizeHandleSearchToken('test,or(id.eq.1)%*')).toBe('testorid.eq.1');

    expect(parseBudgetAmount('$1,250.50')).toBe(1250.5);
    expect(parseBudgetAmount(450)).toBe(450);
    expect(parseBudgetAmount('TBD')).toBe(0);
  });

  it('normalizes Creative seat license tiers, computes sequential settings section numbers, and scopes Creative Help & Gear presets', () => {
    // Non-creative or unknown sub_tier must fall back to crew_syndicate (5 seats), preventing 1/1 FULL CAPACITY bug
    expect(resolveCreativePlanTier('pro')).toBe('crew_syndicate');
    expect(resolveCreativePlanTier('free')).toBe('crew_syndicate');
    expect(resolveCreativePlanTier(undefined)).toBe('crew_syndicate');
    expect(resolveCreativePlanTier('freelance_specialist')).toBe('freelance_specialist');
    expect(resolveCreativePlanTier('sovereign_creative')).toBe('sovereign_creative');
    expect(CREATIVE_BILLING_MATRIX.tiers[resolveCreativePlanTier('pro')].adminSeatLimit).toBe(5);

    // Tier CTA labels distinguish CURRENT PLAN, UPGRADE, and SWITCH
    expect(getCreativeTierButtonAction('crew_syndicate', 'crew_syndicate')).toEqual({
      isCurrent: true,
      label: 'CURRENT PLAN',
    });
    expect(getCreativeTierButtonAction('sovereign_creative', 'crew_syndicate')).toEqual({
      isCurrent: false,
      label: 'UPGRADE',
    });
    expect(getCreativeTierButtonAction('freelance_specialist', 'crew_syndicate')).toEqual({
      isCurrent: false,
      label: 'SWITCH',
    });

    // Sequential numbering in SettingsView when Processors and POS Tools are hidden in Creative Workspace
    expect(
      computeSettingsSectionNumbers({ hideSectionProcessors: true, hideSectionTools: true })
    ).toEqual({
      processors: null,
      notifications: 1,
      preferences: 2,
      security: 3,
      tools: null,
      advanced: 4,
      dangerZone: 5,
    });
    // Full Band/Label numbering stays 1..7
    expect(
      computeSettingsSectionNumbers({ hideSectionProcessors: false, hideSectionTools: false })
    ).toEqual({
      processors: 1,
      notifications: 2,
      preferences: 3,
      security: 4,
      tools: 5,
      advanced: 6,
      dangerZone: 7,
    });

    // Quick-add studio/rig gear presets & Creative Help Desk modules
    expect(CREATIVE_GEAR_PRESETS).toEqual([
      'Photoshop',
      'Vector / Illustrator',
      'Pen Display',
      'CMYK Print',
      'X32 / Sub-Mix',
    ]);
    expect(CREATIVE_HELP_TOPIC_IDS).toContain('creative-jobs');
    expect(CREATIVE_HELP_TOPIC_IDS).toContain('creative-bookings');
    expect(CREATIVE_HELP_TOPIC_IDS).toContain('creative-packages');
    expect(CREATIVE_HELP_TOPIC_IDS).not.toContain('cash-drawer');
  });
});
