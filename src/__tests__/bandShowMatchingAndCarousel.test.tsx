import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  areShowListsEquivalent,
  countDistinctToursForShows,
  doesShowFeatureBandEnhanced,
  getBandBillingRoleInShowEnhanced,
  normalizeBandNameLoose,
  splitCoHeadlinerSegments,
} from '../utils/bandShowMatching';
import {
  RETIRED_CLEANUP_SHOW_IDS,
  RETIRED_CLEANUP_SHOW_ID_SET,
  cleanupRetiredShowsFromCloudOnce,
} from '../services/communityShowSyncService';
import { loadAllMergedShows } from '../services/showEventsLoader';
import { BandUpcomingShowsCarousel } from '../components/profile/BandUpcomingShowsCarousel';
import { resetEgressCircuitBreaker } from '../lib/egressCircuitBreaker';
import {
  seedSupabaseTable,
  getSupabaseTableRows,
  setMockAuthSession,
  resetSupabaseMockStore,
} from './mocks/supabaseMock';

describe('bandShowMatching enhanced co-headliner & diacritics matching', () => {
  it('splits co-headliner bills accurately across common separators', () => {
    expect(splitCoHeadlinerSegments('Extermination Dismemberment & Organectomy')).toEqual(
      expect.arrayContaining(['Extermination Dismemberment', 'Organectomy'])
    );
    expect(splitCoHeadlinerSegments('Nile & Coroner')).toEqual(
      expect.arrayContaining(['Nile', 'Coroner'])
    );
    expect(splitCoHeadlinerSegments('Dying Fetus / Cradle of Filth')).toEqual(
      expect.arrayContaining(['Dying Fetus', 'Cradle of Filth'])
    );
    expect(splitCoHeadlinerSegments('Meshuggah (Milwaukee Metal Fest)')).toContain('Meshuggah');
  });

  it('matches co-headliners as headliners for both bands', () => {
    const edOrgShow = {
      id: 'show-ed-org-1',
      headliner: 'Extermination Dismemberment & Organectomy',
      support_lineup: ['PeelingFlesh', 'Corpse Pile'],
      date: '2027-06-15',
    };
    const nileCoronerShow = {
      id: 'show-nile-coroner-1',
      headliner: 'Nile & Coroner',
      support_lineup: ['Suffocation'],
      date: '2027-09-12',
    };

    expect(doesShowFeatureBandEnhanced(edOrgShow, { band_name: 'Extermination Dismemberment' })).toBe(true);
    expect(getBandBillingRoleInShowEnhanced(edOrgShow, { band_name: 'Extermination Dismemberment' })).toBe('headliner');
    expect(doesShowFeatureBandEnhanced(edOrgShow, { band_name: 'Organectomy' })).toBe(true);
    expect(getBandBillingRoleInShowEnhanced(edOrgShow, { band_name: 'Organectomy' })).toBe('headliner');
    expect(getBandBillingRoleInShowEnhanced(edOrgShow, { band_name: 'PeelingFlesh' })).toBe('support');

    expect(doesShowFeatureBandEnhanced(nileCoronerShow, { band_name: 'Nile' })).toBe(true);
    expect(getBandBillingRoleInShowEnhanced(nileCoronerShow, { band_name: 'Nile' })).toBe('headliner');
    expect(doesShowFeatureBandEnhanced(nileCoronerShow, { band_name: 'Coroner' })).toBe(true);
    expect(getBandBillingRoleInShowEnhanced(nileCoronerShow, { band_name: 'Coroner' })).toBe('headliner');
  });

  it('handles diacritics and initialism punctuation without false positives', () => {
    expect(normalizeBandNameLoose('Motörhead')).toBe('motorhead');
    expect(normalizeBandNameLoose('Mgła')).toBe('mgla');
    expect(normalizeBandNameLoose('D.R.I.')).toBe('d r i');

    const diacriticShow = {
      id: 'show-diacritic-1',
      headliner: 'Motörhead & Mgła',
      support_lineup: ['D.R.I.'],
    };
    expect(doesShowFeatureBandEnhanced(diacriticShow, { band_name: 'Motorhead' })).toBe(true);
    expect(doesShowFeatureBandEnhanced(diacriticShow, { band_name: 'Mgla' })).toBe(true);
    expect(getBandBillingRoleInShowEnhanced(diacriticShow, { band_name: 'DRI' })).toBe('support');

    // Negative boundary guards
    const boundaryShow = {
      id: 'show-boundary-1',
      headliner: 'Immortal Suffering',
      support_lineup: ['Unaborted', 'Nile River'],
    };
    expect(doesShowFeatureBandEnhanced(boundaryShow, { band_name: 'Immortal' })).toBe(false);
    expect(doesShowFeatureBandEnhanced(boundaryShow, { band_name: 'Aborted' })).toBe(false);
    expect(doesShowFeatureBandEnhanced(boundaryShow, { band_name: 'Nile' })).toBe(false);
  });

  it('counts distinct tours and festivals accurately across metadata fields', () => {
    const shows = [
      { id: '1', tour_group_slug: 'nile-coroner-2027', tour_name: 'Nile & Coroner 2027' },
      { id: '2', tour_group_slug: 'nile-coroner-2027', tour_name: 'Nile & Coroner 2027' },
      { id: '3', festival_name: 'Northwest Terror Fest 2027' },
      { id: '4', additional_notes: JSON.stringify({ tour_name: 'European Siege 2027' }) },
      { id: '5', headliner: 'One-Off Club Gig' },
    ];
    expect(countDistinctToursForShows(shows)).toBe(3);
  });

  it('detects list equivalence cleanly for state sync guards', () => {
    const a = [{ id: '1', date: '2027-01-01', flyer_url: 'a.jpg', headliner: 'Nile' }];
    const b = [{ id: '1', date: '2027-01-01', flyer_url: 'a.jpg', headliner: 'Nile' }];
    const c = [{ id: '1', date: '2027-01-01', flyer_url: 'b.jpg', headliner: 'Nile' }];
    expect(areShowListsEquivalent(a, b)).toBe(true);
    expect(areShowListsEquivalent(a, c)).toBe(false);
  });
});

describe('retired canceled & duplicate show cleanup', () => {
  beforeEach(() => {
    resetSupabaseMockStore();
    resetEgressCircuitBreaker();
    localStorage.clear();
  });

  it('contains all 12 retired show UUIDs (9 Molested Divinity, 1 Virulent Excision, 2 duplicate fest shells)', () => {
    expect(RETIRED_CLEANUP_SHOW_IDS).toHaveLength(12);
    expect(RETIRED_CLEANUP_SHOW_ID_SET.size).toBe(12);
    // Spot-check Molested Divinity, Virulent Excision, and the two duplicate shells
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('17902344-3943-4000-a000-000000000000')).toBe(true);
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('e1000000-0000-4000-a000-000000000000')).toBe(true);
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('70ad26f5-03aa-4c2a-a3ab-2137b19b78c3')).toBe(true);
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('6c9699c7-78e2-4b7b-aa6f-acd0e5d25076')).toBe(true);
    // Ensure real public festival rows are NEVER in the retired cleanup set
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('70ad26f5-03aa-4c2a-83ab-2137b19b78c3')).toBe(false);
    expect(RETIRED_CLEANUP_SHOW_ID_SET.has('6c9699c7-78e2-4b7b-9a6f-acd0e5d25076')).toBe(false);
  });

  it('excludes retired show IDs immediately in loadAllMergedShows', async () => {
    const merged = await loadAllMergedShows(null, [
      { id: '17902344-3943-4000-a000-000000000000', headliner: 'Molested Divinity', date: '2026-07-01' },
      { id: '70ad26f5-03aa-4c2a-83ab-2137b19b78c3', headliner: 'Northwest Terror Fest 2027', date: '2027-05-06' },
    ]);
    expect(merged.map((s) => s.id)).toEqual(['70ad26f5-03aa-4c2a-83ab-2137b19b78c3']);
  });

  it('runs cloud cleanup only for the owner UID and persists the one-time guard', async () => {
    const publicKeepId = '70ad26f5-03aa-4c2a-83ab-2137b19b78c3';
    seedSupabaseTable('shows', [
      ...RETIRED_CLEANUP_SHOW_IDS.map((id) => ({ id, headliner: 'Retired Show', date: '2026-07-01' })),
      { id: publicKeepId, headliner: 'Northwest Terror Fest 2027', date: '2027-05-06' },
    ]);

    // Non-owner should skip without deleting anything
    setMockAuthSession({
      user: { id: '22222222-2222-4222-8222-222222222222', email: 'other@example.com' },
      access_token: 'mock-other-jwt',
    });
    const skippedRes = await cleanupRetiredShowsFromCloudOnce();
    expect(skippedRes.ran).toBe(false);
    expect(getSupabaseTableRows('shows')).toHaveLength(13);

    // Owner should delete all 12 retired IDs while keeping the real public festival row intact
    setMockAuthSession({
      user: { id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80', email: 'owner@example.com' },
      access_token: 'mock-owner-jwt',
    });
    const ownerRes = await cleanupRetiredShowsFromCloudOnce();
    expect(ownerRes.ran).toBe(true);
    expect(ownerRes.deletedCount).toBe(12);
    expect(getSupabaseTableRows('shows').map((r: any) => r.id)).toEqual([publicKeepId]);
    expect(localStorage.getItem('nexus_retired_shows_cleanup_v1')).toBe('done');

    // Second run is a no-op because of the persisted one-time guard
    const repeatRes = await cleanupRetiredShowsFromCloudOnce();
    expect(repeatRes.ran).toBe(false);
  });
});

describe('BandUpcomingShowsCarousel', () => {
  const sampleShows = [
    {
      id: 'show-1',
      _startRaw: '2027-06-15',
      _billingRole: 'headliner' as const,
      _lineup: ['Nile', 'Coroner', 'Suffocation'],
      _formattedDate: 'Tue, Jun 15, 2027',
      tour_name: 'Nile & Coroner 2027',
      venue_name: 'Reggies Rock Club',
      city: 'Chicago',
      state_province: 'IL',
    },
    {
      id: 'show-2',
      _startRaw: '2027-06-17',
      _billingRole: 'headliner' as const,
      _lineup: ['Nile', 'Coroner'],
      _formattedDate: 'Thu, Jun 17, 2027',
      tour_name: 'Nile & Coroner 2027',
      venue_name: 'Saint Vitus Bar',
      city: 'Brooklyn',
      state_province: 'NY',
    },
  ];

  it('renders nothing when there are no upcoming shows', () => {
    const html = renderToStaticMarkup(
      <BandUpcomingShowsCarousel
        upcomingShows={[]}
        bandName="Nile"
        onOpenShowCalendar={vi.fn()}
        onJumpToEvents={vi.fn()}
      />
    );
    expect(html).toBe('');
  });

  it('renders all upcoming show cards and navigation controls cleanly', () => {
    const html = renderToStaticMarkup(
      <BandUpcomingShowsCarousel
        upcomingShows={sampleShows}
        bandName="Nile"
        onOpenShowCalendar={vi.fn()}
        onJumpToEvents={vi.fn()}
      />
    );

    expect(html).toContain('Upcoming Shows');
    expect(html).toContain('1 / 2');
    expect(html).toContain('2 Dates');
    expect(html).toContain('Reggies Rock Club');
    expect(html).toContain('Saint Vitus Bar');
    expect(html).toContain('Previous upcoming show');
    expect(html).toContain('Next upcoming show');
    expect(html).toContain('data-no-swipe-back="true"');
  });

  it('omits prev/next arrows when only one upcoming show is present', () => {
    const html = renderToStaticMarkup(
      <BandUpcomingShowsCarousel
        upcomingShows={[sampleShows[0]]}
        bandName="Nile"
        onOpenShowCalendar={vi.fn()}
        onJumpToEvents={vi.fn()}
      />
    );

    expect(html).toContain('Next Upcoming Show');
    expect(html).not.toContain('Previous upcoming show');
    expect(html).not.toContain('Next upcoming show');
  });
});
