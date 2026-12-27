import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'fs';
import path from 'path';

const { mockVenuesStoreGet, mockGetAllBlackBookVenues, mockIsBreakerActive } = vi.hoisted(() => ({
  mockVenuesStoreGet: vi.fn(),
  mockGetAllBlackBookVenues: vi.fn(),
  mockIsBreakerActive: vi.fn(() => false),
}));

vi.mock('../utils/indexedDB', () => ({
  venuesStore: {
    getItem: (...args: any[]) => mockVenuesStoreGet(...args),
    setItem: vi.fn(),
  },
}));

vi.mock('../lib/egressCircuitBreaker', () => ({
  isEgressCircuitBreakerActive: () => mockIsBreakerActive(),
}));

vi.mock('../services/venueSearchService', async () => {
  const actual = await vi.importActual<typeof import('../services/venueSearchService')>(
    '../services/venueSearchService'
  );
  return {
    ...actual,
    getAllBlackBookVenues: (...args: any[]) => mockGetAllBlackBookVenues(...args),
    BUILT_IN_BLACK_BOOK_VENUES: [],
  };
});

import {
  extractVenueSocialLinks,
  formatVenueAgePolicy,
  getVenueContactFreshness,
  getVenueOperationalStatus,
  normalizeSafeExternalUrl,
} from '../utils/blackBookHelpers';
import VenueReputationCard from '../components/portals/Band/VenueReputationCard';
import {
  loadAllCachedScoutVenues,
  SmartVenueScoutModal,
} from '../components/portals/Band/tourPackage/SmartVenueScoutModal';
import { writeScopedStorageItem } from '../utils/scopedStorage';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

const baseCardProps = {
  userReviews: [],
  savedVenueIds: [],
  bookmarkMutating: null,
  toggleSavedVenue: vi.fn(),
  handleOpenSuggestion: vi.fn(),
  handleGeneratePitch: vi.fn(),
  setIntelVenueId: vi.fn(),
  activeIntelIndex: {},
  setActiveIntelIndex: vi.fn(),
  onTouchStart: vi.fn(),
  onTouchMove: vi.fn(),
  onTouchEndHandler: vi.fn(),
  onBuyerClick: vi.fn(),
  onReportClosed: vi.fn(),
  onClaimVenue: vi.fn(),
};

describe('Black Book Batch 2 trust & formatting helpers', () => {
  const NOW = Date.parse('2026-06-01T12:00:00Z');

  it('derives operational status from explicit status or recent last_show_at', () => {
    expect(getVenueOperationalStatus({ operational_status: 'open' }, NOW)).toEqual({
      key: 'active',
      label: 'Active',
    });
    expect(
      getVenueOperationalStatus({ last_show_at: '2025-11-10T00:00:00Z' }, NOW)
    ).toEqual({
      key: 'active',
      label: 'Active',
    });
    expect(
      getVenueOperationalStatus({ last_show_at: '2022-01-01T00:00:00Z' }, NOW)
    ).toEqual({
      key: 'unverified',
      label: 'Unverified',
    });
    expect(getVenueOperationalStatus({ operational_status: 'temp_closed' }, NOW)).toEqual({
      key: 'temp_closed',
      label: 'Temp Closed',
    });
    expect(getVenueOperationalStatus({ operational_status: 'closed' }, NOW)).toEqual({
      key: 'closed',
      label: 'Closed',
    });
    expect(getVenueOperationalStatus({}, NOW)).toEqual({
      key: 'unverified',
      label: 'Unverified',
    });
  });

  it('formats age policy cleanly and returns null when empty', () => {
    expect(formatVenueAgePolicy('all_ages')).toBe('All Ages');
    expect(formatVenueAgePolicy('All Ages')).toBe('All Ages');
    expect(formatVenueAgePolicy('18+')).toBe('18+');
    expect(formatVenueAgePolicy('21_plus')).toBe('21+');
    expect(formatVenueAgePolicy(null)).toBeNull();
    expect(formatVenueAgePolicy('   ')).toBeNull();
  });

  it('evaluates contact freshness at 180-day threshold only when contact exists', () => {
    expect(getVenueContactFreshness({ name: 'No Contact Room' }, NOW)).toBeNull();

    const fresh = getVenueContactFreshness(
      { email: 'book@room.com', contact_verified_at: '2026-04-15T00:00:00Z' },
      NOW
    );
    expect(fresh?.status).toBe('fresh');

    const stale = getVenueContactFreshness(
      { booking_email: 'book@room.com', contact_verified_at: '2025-09-01T00:00:00Z' },
      NOW
    );
    expect(stale?.status).toBe('stale');
    expect(stale?.label).toBe('Stale >6mo');

    const unverified = getVenueContactFreshness(
      { phone: '555-123-4567', contact_verified_at: null },
      NOW
    );
    expect(unverified?.status).toBe('unverified');
    expect(unverified?.label).toBe('Unverified contact');
  });

  it('normalizes safe external URLs and rejects dangerous schemes', () => {
    expect(normalizeSafeExternalUrl('https://venue.example/book')).toBe(
      'https://venue.example/book'
    );
    expect(normalizeSafeExternalUrl('venue.example/book')).toBe('https://venue.example/book');
    expect(normalizeSafeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeSafeExternalUrl('data:text/html,hi')).toBeNull();
    expect(normalizeSafeExternalUrl('')).toBeNull();
  });

  it('extracts and deduplicates social links from objects or arrays', () => {
    const fromObj = extractVenueSocialLinks({
      instagram: 'https://instagram.com/cryptclub',
      linktree: 'https://linktr.ee/cryptclub',
      bad: 'javascript:evil()',
      duplicate: 'https://instagram.com/cryptclub',
    });
    expect(fromObj.map((x) => x.label)).toEqual(['IG', 'Linktree']);

    const fromArr = extractVenueSocialLinks([
      'https://facebook.com/cryptclub',
      'https://cryptclub.bandcamp.com',
    ]);
    expect(fromArr.map((x) => x.label)).toEqual(['FB', 'Bandcamp']);
  });
});

describe('VenueReputationCard Batch 2 rendering', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);
    vi.stubGlobal('window', {
      localStorage: mem,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it('renders active status, age policy, fresh contact, booking form, and social chips', () => {
    const recentIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const html = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        venue={{
          id: 'v-active-1',
          name: 'The Iron Vault',
          city: 'Denver',
          state_province: 'CO',
          capacity: 450,
          operational_status: 'open',
          age_policy: 'all_ages',
          booking_email: 'book@ironvault.example',
          contact_verified_at: recentIso,
          booking_form_url: 'https://ironvault.example/booking',
          social_links: {
            instagram: 'https://instagram.com/ironvaultdenver',
            linktree: 'https://linktr.ee/ironvaultdenver',
          },
          intelEntries: ['SECRET_EXPANDED_ONLY_INTEL_NOTE'],
        }}
      />
    );

    expect(html).toContain('Active');
    expect(html).toContain('All Ages');
    expect(html).toContain('Verified Contact');
    expect(html).toContain('Booking Form');
    expect(html).toContain('href="https://ironvault.example/booking"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('IG');
    expect(html).toContain('Linktree');
    // Collapsed card must keep Crew Intel & intel_entries strictly inside expanded drawer
    expect(html).not.toContain('SECRET_EXPANDED_ONLY_INTEL_NOTE');
    expect(html).not.toContain('Crew Intel');
  });

  it('renders stale contact warning, temp closed status, and 18+ badge', () => {
    const oldIso = new Date(Date.now() - 240 * 24 * 60 * 60 * 1000).toISOString();
    const html = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        venue={{
          id: 'v-stale-1',
          name: 'Rusty Amp Room',
          city: 'Detroit',
          state: 'MI',
          operational_status: 'temp_closed',
          age_policy: '18+',
          email: 'old@rustyamp.example',
          contact_verified_at: oldIso,
        }}
      />
    );

    expect(html).toContain('Temp Closed');
    expect(html).toContain('18+');
    expect(html).toContain('Stale &gt;6mo');
  });

  it('handles closed status, nullable new fields, no fake buyer labels, and neutral N/A ratings', () => {
    const html = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        defaultExpanded={true}
        venue={{
          id: 'v-closed-null',
          name: 'Shuttered Basement',
          city: 'Columbus',
          state: 'OH',
          operational_status: 'closed',
          age_policy: null,
          booking_form_url: null,
          social_links: null,
          contact_verified_at: null,
          last_show_at: null,
          claim_status: null,
          payoutRating: null,
          loadInRating: null,
          email: null,
          buyers: null,
          talent_buyer: null,
          intelEntries: ['EXPANDED_INTEL_VISIBLE'],
        }}
      />
    );

    expect(html).toContain('Closed');
    expect(html).toContain('EXPANDED_INTEL_VISIBLE');
    expect(html).toContain('No contact listed');
    expect(html).not.toContain('Studio Manager');
    expect(html).not.toContain('Booking Dept.');
    expect(html).not.toContain('Verified Contact');
    // Load-in N/A must NOT be colored rose/red (previously null <= 3.0 evaluated true)
    expect(html).not.toContain('text-rose-400">N/A<');
  });

  it('renders unverified default cleanly when all new fields are absent', () => {
    const html = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        venue={{
          id: 'v-legacy-row',
          name: 'Legacy Hall',
          city: 'Omaha',
          state: 'NE',
          payoutRating: null,
          loadInRating: null,
        }}
      />
    );

    expect(html).toContain('Unverified');
    expect(html).not.toContain('Booking Form');
    expect(html).not.toContain('All Ages');
    expect(html).not.toContain('18+');
    expect(html).not.toContain('21+');
  });

  it('surfaces collapsed pitch status and date from scopedStorage', () => {
    writeScopedStorageItem('nexus_pitch_status_v-pitched-1', 'user-abc', 'offered');
    writeScopedStorageItem('nexus_pitch_date_v-pitched-1', 'user-abc', '12/20');

    const html = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        userId="user-abc"
        venue={{
          id: 'v-pitched-1',
          name: 'The Catacomb',
          city: 'Seattle',
          state: 'WA',
        }}
      />
    );

    expect(html).toContain('Offered · 12/20');
  });

  it('renders Fix Contact, Report Closed, and Claim Venue upkeep chips on unclaimed/stub venues and pending badges when queued', () => {
    const stubHtml = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        venue={{
          id: 'v-stub-1',
          name: 'DIY VFW Post 44',
          city: 'Richmond',
          state: 'VA',
          status: 'unclaimed',
          claim_status: 'unclaimed',
        }}
      />
    );

    expect(stubHtml).toContain('Fix Contact');
    expect(stubHtml).toContain('Report Closed');
    expect(stubHtml).toContain('Claim Venue');

    const pendingHtml = renderToStaticMarkup(
      <VenueReputationCard
        {...baseCardProps}
        closureReportPending={true}
        claimPending={true}
        venue={{
          id: 'v-stub-2',
          name: 'Old Lodge',
          city: 'Portland',
          state: 'OR',
          status: 'unclaimed',
        }}
      />
    );

    expect(pendingHtml).toContain('Closure Pending');
    expect(pendingHtml).toContain('Claim Pending');
  });
});

describe('SmartVenueScoutModal search limit fix', () => {
  beforeEach(() => {
    mockVenuesStoreGet.mockReset();
    mockGetAllBlackBookVenues.mockReset();
    mockIsBreakerActive.mockReturnValue(false);
  });

  it('loads cached venues past index 20 and omits soft-deleted rows', async () => {
    const rows = Array.from({ length: 35 }, (_, idx) => ({
      id: `v-${idx}`,
      name: idx === 28 ? 'Deep Cache Metal Club' : `Venue ${idx}`,
      city: idx === 28 ? 'Spokane' : 'Chicago',
      state_province: idx === 28 ? 'WA' : 'IL',
      capacity: 400,
      deleted_at: idx === 30 ? '2026-01-01T00:00:00Z' : null,
    }));
    mockVenuesStoreGet.mockResolvedValue(rows);

    const loaded = await loadAllCachedScoutVenues();
    expect(loaded).toHaveLength(34);
    expect(loaded.find((v) => v.id === 'v-28')?.name).toBe('Deep Cache Metal Club');
    expect(loaded.find((v) => v.id === 'v-30')).toBeUndefined();
  });

  it('renders offline cache source hint when circuit breaker is active', () => {
    mockIsBreakerActive.mockReturnValue(true);
    const html = renderToStaticMarkup(
      <SmartVenueScoutModal isOpen={true} onClose={vi.fn()} targetCity="Spokane" />
    );

    expect(html).toContain('searched');
    expect(html).toContain('Offline cache');
  });

  it('passes explicit query and pageSize 100 in SmartVenueScoutModal instead of bare 20-row default', () => {
    const src = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/components/portals/Band/tourPackage/SmartVenueScoutModal.tsx'
      ),
      'utf8'
    );
    expect(src).toContain('SCOUT_LIVE_PAGE_SIZE = 100');
    expect(src).toContain('pageSize: SCOUT_LIVE_PAGE_SIZE');
    expect(src).toContain('query: searchQuery.trim()');
    expect(src).toContain('loadAllCachedScoutVenues');
    expect(src).not.toMatch(/getAllBlackBookVenues\(\s*\)/);
  });
});

describe('BlackBookView upkeep modal wiring & safety contracts', () => {
  it('forwards optional Batch 2 fields in normalizeDbVenueRow and queues upkeep actions locally without unmigrated table writes', () => {
    const bbSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/BlackBookView.tsx'),
      'utf8'
    );
    for (const field of [
      'operational_status',
      'age_policy',
      'booking_form_url',
      'social_links',
      'contact_verified_at',
      'last_show_at',
      'claim_status',
    ]) {
      expect(bbSrc).toContain(`${field}: v.${field} ?? null`);
    }

    expect(bbSrc).toContain("VENUE_CLOSURE_REPORTS_KEY = 'nexus_venue_closure_reports_v1'");
    expect(bbSrc).toContain("VENUE_CLAIMS_KEY = 'nexus_venue_claims_v1'");
    expect(bbSrc).toContain('Ownership Verification Claim');
    expect(bbSrc).toContain('Queue Closure Report');
    expect(bbSrc).not.toContain("from('venue_flags')");
    expect(bbSrc).not.toContain("from('venue_claims')");
  });
});
