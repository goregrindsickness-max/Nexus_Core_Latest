import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'fs';
import path from 'path';

import BlackBookCard from '../components/portals/Band/BlackBookCard';
import VenueReputationCard from '../components/portals/Band/VenueReputationCard';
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

const baseVenueCardProps = {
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
};

describe('BlackBookCard & VenueReputationCard account-scoped isolation', () => {
  beforeEach(() => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);
    vi.stubGlobal('window', {
      localStorage: mem,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it('isolates VenueReputationCard pitch status and date strictly between User A, User B, and null', () => {
    const sharedVenue = { id: 'venue-shared-1', name: 'The Foundry', city: 'Denver', state: 'CO' };

    // Simulate User A logged in via auth key AND having a saved pitch status/date
    localStorage.setItem('nexus_auth_user_id', 'user-a');
    writeScopedStorageItem('nexus_pitch_status_venue-shared-1', 'user-a', 'offered');
    writeScopedStorageItem('nexus_pitch_date_venue-shared-1', 'user-a', '12/15');

    // User B has a different pitch status/date
    writeScopedStorageItem('nexus_pitch_status_venue-shared-1', 'user-b', 'declined');
    writeScopedStorageItem('nexus_pitch_date_venue-shared-1', 'user-b', '12/22');

    const htmlA = renderToStaticMarkup(
      <VenueReputationCard {...baseVenueCardProps} venue={sharedVenue} userId="user-a" />
    );
    expect(htmlA).toContain('Offered · 12/15');
    expect(htmlA).not.toContain('Passed · 12/22');

    const htmlB = renderToStaticMarkup(
      <VenueReputationCard {...baseVenueCardProps} venue={sharedVenue} userId="user-b" />
    );
    expect(htmlB).toContain('Passed · 12/22');
    expect(htmlB).not.toContain('Offered · 12/15');

    // Explicit null userId (signed out) must NOT fall back to leftover nexus_auth_user_id
    const htmlSignedOut = renderToStaticMarkup(
      <VenueReputationCard {...baseVenueCardProps} venue={sharedVenue} userId={null} />
    );
    expect(htmlSignedOut).not.toContain('Offered · 12/15');
    expect(htmlSignedOut).not.toContain('Passed · 12/22');
  });

  it('isolates BlackBookCard routing beacons strictly between User A, User B, and null', () => {
    const band = { id: 'band-1', name: 'Crypt Rot' };
    localStorage.setItem('nexus_auth_user_id', 'user-a');

    writeScopedStorageItem(
      'nexus_core_routing_beacons_v1',
      'user-a',
      JSON.stringify([
        {
          id: 'beacon-a',
          band_id: 'band-1',
          band_name: 'Crypt Rot',
          target_region: 'PACIFIC_NORTHWEST_ONLY_A',
          start_date: '2026-10-01',
          end_date: '2026-10-10',
          is_active: true,
        },
      ])
    );

    writeScopedStorageItem(
      'nexus_core_routing_beacons_v1',
      'user-b',
      JSON.stringify([
        {
          id: 'beacon-b',
          band_id: 'band-1',
          band_name: 'Crypt Rot',
          target_region: 'SOUTHWEST_ONLY_B',
          start_date: '2026-11-01',
          end_date: '2026-11-10',
          is_active: true,
        },
      ])
    );

    const cardProps = {
      blackBookCardActiveSlot: 'A',
      setBlackBookCardActiveSlot: vi.fn(),
      setActiveTab: vi.fn(),
      activeBand: band,
    };

    const htmlA = renderToStaticMarkup(<BlackBookCard {...cardProps} userId="user-a" />);
    expect(htmlA).toContain('PACIFIC_NORTHWEST_ONLY_A');
    expect(htmlA).not.toContain('SOUTHWEST_ONLY_B');

    const htmlB = renderToStaticMarkup(<BlackBookCard {...cardProps} userId="user-b" />);
    expect(htmlB).toContain('SOUTHWEST_ONLY_B');
    expect(htmlB).not.toContain('PACIFIC_NORTHWEST_ONLY_A');

    // Explicit null userId must NOT leak leftover nexus_auth_user_id beacons
    const htmlSignedOut = renderToStaticMarkup(<BlackBookCard {...cardProps} userId={null} />);
    expect(htmlSignedOut).toContain('No active routing beacons');
    expect(htmlSignedOut).not.toContain('PACIFIC_NORTHWEST_ONLY_A');
    expect(htmlSignedOut).not.toContain('SOUTHWEST_ONLY_B');
  });

  it('wires userId reset effects and keys in VenueReputationCard, BlackBookCard, and BlackBookView', () => {
    const venueCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/VenueReputationCard.tsx'),
      'utf8'
    );
    expect(venueCardSrc).toContain('}, [pitchScopeId, venue.id]);');
    expect(venueCardSrc).toContain("removeScopedStorageItem(`nexus_pitch_date_${venue.id}`, activeScope)");
    expect(venueCardSrc).toContain('userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId()');

    const bbCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/BlackBookCard.tsx'),
      'utf8'
    );
    expect(bbCardSrc).toContain('bb-beacons-scope-');
    expect(bbCardSrc).toContain('normalizeScopeId(userId)');

    const bbViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/BlackBookView.tsx'),
      'utf8'
    );
    expect(bbViewSrc).toContain('userId={userProfile?.id || null}');
    expect(bbViewSrc).toContain('[resolvedBandId, activeBandName, getStorageScopeId]');
    expect(bbViewSrc).toContain("key={`bb-venue-${userProfile?.id || 'no-user'}-${venue.id || 'v'}-${idx}`}");
  });
});
