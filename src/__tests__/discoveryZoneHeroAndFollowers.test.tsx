import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  DiscoveryProfile,
  DiscoveryZone,
  getRealFollowerProof,
  isDiscoveryBandProfile,
  resolveHeroImage,
} from '../components/social/timeline/DiscoveryZone';
import {
  fetchCachedFollowersForTargets,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';

describe('Suggested Pages (DiscoveryZone) — Display Image Priority & Real Follower Counts', () => {
  describe('resolveHeroImage', () => {
    it('defaults band profiles to their cover image / band photo instead of discography album covers', () => {
      const seededBand = {
        id: 'db-band-1',
        name: 'Virulent Excision',
        category: 'bands',
        role: 'Band',
        isBandProfile: true,
        cover_url: 'https://cdn.example.com/bands/virulent-band-photo.webp',
        logo_url: 'https://cdn.example.com/bands/virulent-logo.webp',
        avatar_url: 'https://cdn.example.com/bands/virulent-logo.webp',
        discography: [
          {
            title: 'Surgical Putrefaction',
            cover_url: 'https://cdn.example.com/albums/album-cover.webp',
          },
        ],
      };

      expect(isDiscoveryBandProfile(seededBand)).toBe(true);
      expect(resolveHeroImage(seededBand)).toBe(
        'https://cdn.example.com/bands/virulent-band-photo.webp'
      );
    });

    it('falls back to band logo/avatar when band has no cover image, still skipping discography album covers', () => {
      const bandWithoutCover = {
        id: 'db-band-2',
        name: 'Cranial Impalement',
        category: 'bands',
        isBandProfile: true,
        cover_url: '',
        banner_url: '',
        logo_url: 'https://cdn.example.com/bands/cranial-logo.webp',
        discography: [
          {
            title: 'Demo 2025',
            cover_url: 'https://cdn.example.com/albums/cranial-album.webp',
          },
        ],
      };

      expect(resolveHeroImage(bandWithoutCover)).toBe(
        'https://cdn.example.com/bands/cranial-logo.webp'
      );
    });

    it('defaults Fan / Listener profiles to their main profile avatar instead of banner', () => {
      const fanProfile: DiscoveryProfile = {
        id: 'db-p-fan-1',
        name: 'Christopher Wirstrom',
        role: 'Fan / Listener',
        account_type: 'fan',
        category: 'fans',
        avatar_url: 'https://cdn.example.com/avatars/christopher-avatar.webp',
        avatar: 'https://cdn.example.com/avatars/christopher-avatar.webp',
        banner_url: 'https://cdn.example.com/banners/cranial-impalement-banner.webp',
        banner: 'https://cdn.example.com/banners/cranial-impalement-banner.webp',
      };

      expect(isDiscoveryBandProfile(fanProfile)).toBe(false);
      expect(resolveHeroImage(fanProfile)).toBe(
        'https://cdn.example.com/avatars/christopher-avatar.webp'
      );
    });

    it('defaults Industry Pro, Record Label, Creative Pro, and Promoter profiles to their main profile avatar', () => {
      const industryPro = {
        id: 'db-p-pro-1',
        name: 'Miguel Medina',
        role: 'Industry Pro',
        account_type: 'industry_pro',
        category: 'fans',
        avatar_url: 'https://cdn.example.com/avatars/miguel.webp',
        banner_url: 'https://cdn.example.com/banners/miguel-banner.webp',
      };

      const recordLabel = {
        id: 'db-l-1',
        name: 'Comatose Music',
        role: 'Record Label',
        category: 'labels',
        logo_url: 'https://cdn.example.com/labels/comatose-logo.webp',
        cover_url: 'https://cdn.example.com/labels/comatose-banner.webp',
        banner_url: 'https://cdn.example.com/labels/comatose-banner.webp',
      };

      const creativePro = {
        id: 'db-c-1',
        name: 'Gore Graphics Studio',
        role: 'Creative Pro',
        category: 'creatives',
        avatar_url: 'https://cdn.example.com/creatives/gore-avatar.webp',
        banner_url: 'https://cdn.example.com/creatives/gore-banner.webp',
      };

      const promoter = {
        id: 'db-pr-1',
        name: 'Texas Domination Fest',
        role: 'Promoter / Venue',
        category: 'venues',
        promoter_logo: 'https://cdn.example.com/promoters/tdf-logo.webp',
        banner_url: 'https://cdn.example.com/promoters/tdf-banner.webp',
      };

      const nexusLive = {
        id: 'promoter-nexus-live-official',
        name: 'Nexus Live Productions',
        role: 'Promoter / Venue',
        category: 'venues',
        avatar_url: 'https://cdn.example.com/avatars/promoter-avatar_official.webp',
        banner_url: 'https://cdn.example.com/banners/promoter-banner_official.webp',
      };

      expect(resolveHeroImage(industryPro)).toBe('https://cdn.example.com/avatars/miguel.webp');
      expect(resolveHeroImage(recordLabel)).toBe('https://cdn.example.com/labels/comatose-logo.webp');
      expect(resolveHeroImage(creativePro)).toBe('https://cdn.example.com/creatives/gore-avatar.webp');
      expect(resolveHeroImage(promoter)).toBe('https://cdn.example.com/promoters/tdf-logo.webp');
      expect(resolveHeroImage(nexusLive)).toBe(
        'https://cdn.example.com/avatars/promoter-avatar_official.webp'
      );
    });
  });

  describe('getRealFollowerProof', () => {
    const directoryUsers = [
      { id: '11111111-1111-4111-8111-111111111111', name: 'Christopher Wirstrom' },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Miguel Medina' },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Jessica Rivera' },
    ];

    const sampleBand: DiscoveryProfile = {
      id: 'db-band-1',
      raw_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Medical Malpractice',
      category: 'bands',
      isBandProfile: true,
    };

    it('never fabricates 2.9K or fake names when follower count is 0 or missing', () => {
      const zeroResult = getRealFollowerProof(sampleBand, directoryUsers, undefined, {
        count: 0,
        followerIds: [],
      });
      expect(zeroResult.count).toBe(0);
      expect(zeroResult.users).toEqual([]);
      expect(zeroResult.text).toBe('0 followers');
      expect(zeroResult.text).not.toContain('2.9K');

      const missingResult = getRealFollowerProof(sampleBand, directoryUsers);
      expect(missingResult.count).toBe(0);
      expect(missingResult.users).toEqual([]);
      expect(missingResult.text).toBe('0 followers');
    });

    it('renders exact small real counts (1 or 2) without inventing random community names', () => {
      const oneUnknown = getRealFollowerProof(sampleBand, directoryUsers, undefined, {
        count: 1,
        followerIds: ['99999999-9999-4999-8999-999999999999'],
      });
      expect(oneUnknown.users).toEqual([]);
      expect(oneUnknown.text).toBe('1 follower');

      const oneKnown = getRealFollowerProof(sampleBand, directoryUsers, undefined, {
        count: 1,
        followerIds: ['11111111-1111-4111-8111-111111111111'],
      });
      expect(oneKnown.users.map((u) => u.name)).toEqual(['Christopher Wirstrom']);
      expect(oneKnown.text).toBe('Christopher follows this');

      const twoKnown = getRealFollowerProof(sampleBand, directoryUsers, undefined, {
        count: 2,
        followerIds: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
        ],
      });
      expect(twoKnown.users.map((u) => u.name)).toEqual([
        'Christopher Wirstrom',
        'Miguel Medina',
      ]);
      expect(twoKnown.text).toBe('Christopher and Miguel follow this');

      const fiveWithTwoKnown = getRealFollowerProof(sampleBand, directoryUsers, undefined, {
        count: 5,
        followerIds: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
          '99999999-9999-4999-8999-999999999991',
          '99999999-9999-4999-8999-999999999992',
          '99999999-9999-4999-8999-999999999993',
        ],
      });
      expect(fiveWithTwoKnown.text).toBe('Christopher, Miguel and 3 others follow this');
    });

    it('renders DiscoveryZone cards with band cover photo, non-band avatar, and real counts (no 2.9K)', () => {
      const profiles: DiscoveryProfile[] = [
        {
          id: 'band-card-1',
          name: 'Surgical Gore',
          category: 'bands',
          isBandProfile: true,
          cover_url: 'https://cdn.example.com/bands/surgical-band-photo.webp',
          logo_url: 'https://cdn.example.com/bands/surgical-logo.webp',
          followers_count: 2,
        },
        {
          id: 'fan-card-1',
          name: 'Alex Listener',
          category: 'fans',
          role: 'Fan / Listener',
          avatar_url: 'https://cdn.example.com/avatars/alex.webp',
          banner_url: 'https://cdn.example.com/banners/wrong-banner.webp',
          followers_count: 1,
        },
      ];

      const html = renderToStaticMarkup(<DiscoveryZone discoverProfiles={profiles} />);

      expect(html).toContain('https://cdn.example.com/bands/surgical-band-photo.webp');
      expect(html).toContain('https://cdn.example.com/avatars/alex.webp');
      expect(html).not.toContain('https://cdn.example.com/banners/wrong-banner.webp');
      expect(html).toContain('2 followers');
      expect(html).toContain('1 follower');
      expect(html).not.toContain('2.9K');
    });
  });

  describe('fetchCachedFollowersForTargets', () => {
    it('batches and deduplicates real follows rows from public.follows and returns 0 for targets with no rows', async () => {
      invalidateSupabaseQueryCache('follows:');
      const targetA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const targetB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const follower1 = '11111111-1111-4111-8111-111111111111';
      const follower2 = '22222222-2222-4222-8222-222222222222';

      const mockClient = {
        from: () => ({
          select: () => ({
            in: () => ({
              limit: async () => ({
                data: [
                  { followed_id: targetA, follower_id: follower1 },
                  { followed_id: targetA, follower_id: follower1 }, // duplicate row
                  { followed_id: targetA, follower_id: follower2 },
                ],
                error: null,
              }),
            }),
          }),
        }),
      };

      const result = await fetchCachedFollowersForTargets(mockClient, [targetA, targetB]);
      expect(result[targetA]).toEqual({
        count: 2,
        followerIds: [follower1, follower2],
      });
      expect(result[targetB]).toEqual({
        count: 0,
        followerIds: [],
      });
    });
  });
});
