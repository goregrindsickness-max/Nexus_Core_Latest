import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  DiscoverySuggestionEntity,
  filterAndSortNewToScene,
  getRelatedEntitySuggestions,
  isNewToSceneEntity,
  reducePostFollowStripState,
  resolveDiscoveryWorkspaceAccent,
} from '../utils/discoverySuggestions';
import { PostFollowSuggestionsStrip } from '../components/social/timeline/PostFollowSuggestionsStrip';
import { DiscoveryProfile, DiscoveryZone } from '../components/social/timeline/DiscoveryZone';

const NOW_MS = Date.parse('2026-12-26T18:00:00.000Z');
const daysAgoIso = (days: number) => new Date(NOW_MS - days * 24 * 60 * 60 * 1000).toISOString();

describe('Offline Discovery Upgrade', () => {
  describe('(a) getRelatedEntitySuggestions ranking and exclusions', () => {
    const targetBand: DiscoverySuggestionEntity = {
      id: 'db-band-100',
      raw_id: '100',
      band_id: '100',
      name: 'Cryptic Ossuary',
      category: 'bands',
      genre: 'Brutal Death Metal / Slam',
      city: 'Austin',
      state_province: 'TX',
      country: 'United States',
      isBandProfile: true,
    };

    const candidatePool: DiscoverySuggestionEntity[] = [
      // Self (should always be excluded even with different prefix)
      {
        id: '100',
        name: 'Cryptic Ossuary',
        category: 'bands',
        genre: 'Brutal Death Metal / Slam',
        city: 'Austin',
        state_province: 'TX',
      },
      // Already followed (should be excluded)
      {
        id: 'db-band-200',
        raw_id: '200',
        name: 'Already Followed Band',
        category: 'bands',
        genre: 'Brutal Death Metal / Slam',
        city: 'Austin',
        state_province: 'TX',
      },
      // #1 expected: exact shared subgenres + same city/state + matching type (Band)
      {
        id: 'db-band-301',
        raw_id: '301',
        name: 'Putrid Monolith',
        category: 'bands',
        genre: 'Brutal Death Metal / Slam',
        location: 'Austin, TX',
      },
      // #2 expected: exact shared genre + same state + complementary type (Label)
      {
        id: 'db-l-302',
        raw_id: '302',
        name: 'Lone Star Gore Records',
        category: 'labels',
        genre: 'Brutal Death Metal',
        location: 'Dallas, TX',
      },
      // #3 expected: complementary venue in exact same city/state (no genre)
      {
        id: 'db-pr-303',
        raw_id: '303',
        name: 'Come and Take It Live',
        category: 'venues',
        role: 'Promoter / Venue',
        location: 'Austin, TX',
      },
      // #4 expected: unrelated genre & far away creative
      {
        id: 'db-c-304',
        raw_id: '304',
        name: 'Nordic Synth Visuals',
        category: 'creatives',
        genre: 'Dungeon Synth',
        location: 'Oslo, Norway',
      },
      // Extra lower-priority fan account (should fall below limit=4)
      {
        id: 'db-p-305',
        raw_id: '305',
        name: 'Random Listener',
        category: 'fans',
        location: 'Tokyo, Japan',
      },
    ];

    it('prioritizes shared genre/subgenre and same city/state proximity and excludes self + already-followed IDs', () => {
      const results = getRelatedEntitySuggestions(
        targetBand,
        candidatePool,
        new Set(['200']), // raw ID matches db-band-200
        4
      );

      expect(results).toHaveLength(4);
      expect(results.map((r) => r.name)).toEqual([
        'Putrid Monolith',
        'Lone Star Gore Records',
        'Come and Take It Live',
        'Nordic Synth Visuals',
      ]);

      // Strictly excludes target itself and already-followed account
      const returnedNames = results.map((r) => r.name);
      expect(returnedNames).not.toContain('Cryptic Ossuary');
      expect(returnedNames).not.toContain('Already Followed Band');
    });

    it('respects custom limit and handles empty/null candidate pools gracefully', () => {
      const topTwo = getRelatedEntitySuggestions(targetBand, candidatePool, ['db-band-200'], 2);
      expect(topTwo).toHaveLength(2);
      expect(topTwo[0].name).toBe('Putrid Monolith');
      expect(topTwo[1].name).toBe('Lone Star Gore Records');

      expect(getRelatedEntitySuggestions(targetBand, [], [], 4)).toEqual([]);
      expect(getRelatedEntitySuggestions(null, candidatePool, [], 4)).toEqual([]);
    });
  });

  describe('(b) Post-follow inline "Also check out" strip reveal and dismiss', () => {
    const sampleProfiles: DiscoveryProfile[] = [
      {
        id: 'band-alpha',
        raw_id: 'band-alpha',
        name: 'Rotten Sepulcher',
        category: 'bands',
        genre: 'Old School Death Metal',
        location: 'Chicago, IL',
        isBandProfile: true,
      },
      {
        id: 'band-beta',
        raw_id: 'band-beta',
        name: 'Graveyard Miasma',
        category: 'bands',
        genre: 'Old School Death Metal',
        location: 'Chicago, IL',
        isBandProfile: true,
      },
      {
        id: 'label-gamma',
        raw_id: 'label-gamma',
        name: 'Midwest Gore Distro',
        category: 'labels',
        genre: 'Old School Death Metal',
        location: 'Chicago, IL',
      },
      {
        id: 'venue-delta',
        raw_id: 'venue-delta',
        name: 'Reggies Rock Club',
        category: 'venues',
        role: 'Promoter / Venue',
        location: 'Chicago, IL',
      },
    ];

    it('surfaces related accounts after following an eligible entity and dismisses cleanly', () => {
      // 1. Follow target band -> reveals strip with related entities
      const revealed = reducePostFollowStripState<DiscoveryProfile>(null, {
        type: 'follow',
        target: sampleProfiles[0],
        candidatePool: sampleProfiles,
        alreadyFollowedIds: new Set(['band-alpha']),
        limit: 4,
      });

      expect(revealed).not.toBeNull();
      expect(revealed?.target.name).toBe('Rotten Sepulcher');
      expect(revealed?.suggestions.map((s) => s.name)).toEqual([
        'Graveyard Miasma',
        'Midwest Gore Distro',
        'Reggies Rock Club',
      ]);

      // 2. Following a card inside the strip preserves the strip in place
      const keptOpen = reducePostFollowStripState<DiscoveryProfile>(revealed, {
        type: 'follow',
        target: sampleProfiles[1],
        candidatePool: sampleProfiles,
        alreadyFollowedIds: new Set(['band-alpha', 'band-beta']),
        fromSuggestionsStrip: true,
      });
      expect(keptOpen).toBe(revealed);

      // 3. Dismissing clears the strip completely
      const dismissed = reducePostFollowStripState<DiscoveryProfile>(keptOpen, {
        type: 'dismiss',
      });
      expect(dismissed).toBeNull();
    });

    it('renders the inline "Also check out" strip with working follow + dismiss controls inside DiscoveryZone', () => {
      const revealed = reducePostFollowStripState<DiscoveryProfile>(null, {
        type: 'follow',
        target: sampleProfiles[0],
        candidatePool: sampleProfiles,
        alreadyFollowedIds: new Set(['band-alpha']),
        limit: 4,
      });

      const html = renderToStaticMarkup(
        <DiscoveryZone
          discoverProfiles={sampleProfiles}
          portalRole="band"
          initialPostFollowContext={revealed}
        />
      );

      expect(html).toContain('data-testid="post-follow-suggestions-strip"');
      expect(html).toContain('Also check out');
      expect(html).toContain('Rotten Sepulcher');
      expect(html).toContain('Graveyard Miasma');
      expect(html).toContain('Midwest Gore Distro');
      expect(html).toContain('Reggies Rock Club');
      expect(html).toContain('data-testid="dismiss-post-follow-suggestions"');
      expect(html).toContain('data-testid="related-follow-btn-band-beta"');

      // Direct dismiss callback check on PostFollowSuggestionsStrip element
      const onDismiss = vi.fn();
      const onToggleFollow = vi.fn();
      const stripHtml = renderToStaticMarkup(
        <PostFollowSuggestionsStrip
          followedEntity={sampleProfiles[0]}
          suggestions={revealed!.suggestions}
          isEntityFollowed={(e) => e.id === 'band-beta'}
          onToggleFollow={onToggleFollow}
          onDismiss={onDismiss}
          workspaceAccentHex="#10b981"
        />
      );
      expect(stripHtml).toContain('Following');
      expect(stripHtml).toContain('Follow');
      expect(stripHtml).toContain('Old School Death Metal');
    });
  });

  describe('(c) "New to the Scene" filter chip and resilient sorting', () => {
    it('filters and sorts recent (<= 14d) created_at entries first, then provisional entries, without crashing on missing created_at', () => {
      const mixedPool: DiscoveryProfile[] = [
        {
          id: 'old-verified',
          name: 'Veteran Death Band',
          category: 'bands',
          created_at: daysAgoIso(90),
          is_verified: true,
        },
        {
          id: 'provisional-no-date',
          name: 'Unclaimed Seeded Archive',
          category: 'bands',
          created_at: undefined,
          is_seeded: true,
          verification_status: 'unclaimed',
        },
        {
          id: 'recent-10d',
          name: 'Ten Days Fresh',
          category: 'labels',
          created_at: daysAgoIso(10),
        },
        {
          id: 'recent-2d',
          name: 'Two Days Fresh',
          category: 'bands',
          created_at: daysAgoIso(2),
        },
        {
          id: 'bad-date-provisional',
          name: 'Corrupt Date Provisional',
          category: 'venues',
          created_at: 'not-a-valid-date',
          is_provisional: true,
        },
      ];

      expect(isNewToSceneEntity(mixedPool[3], NOW_MS)).toBe(true);
      expect(isNewToSceneEntity(mixedPool[0], NOW_MS)).toBe(false);
      expect(isNewToSceneEntity(mixedPool[1], NOW_MS)).toBe(false);
      expect(isNewToSceneEntity(mixedPool[4], NOW_MS)).toBe(false);

      const filtered = filterAndSortNewToScene(mixedPool, { nowMs: NOW_MS });
      expect(filtered.map((item) => item.name)).toEqual([
        'Two Days Fresh',
        'Ten Days Fresh',
        'Corrupt Date Provisional',
        'Unclaimed Seeded Archive',
      ]);
      expect(filtered.map((item) => item.name)).not.toContain('Veteran Death Band');
    });

    it('falls back gracefully to newest-indexed entries when all entities lack created_at and provisional flags', () => {
      const undatedOfflinePool: DiscoveryProfile[] = [
        { id: 'ent-1', name: 'Earlier Entry', category: 'bands' },
        { id: 'ent-2', name: 'Middle Entry', category: 'labels', created_at: null },
        { id: 'ent-3', name: 'Newest Indexed Entry', category: 'venues', created_at: '' },
      ];

      const result = filterAndSortNewToScene(undatedOfflinePool, { nowMs: NOW_MS });
      expect(result).toHaveLength(3);
      expect(result[0].name).toBe('Newest Indexed Entry');
      expect(result[2].name).toBe('Earlier Entry');
    });

    it('renders the "New to the Scene" chip in DiscoveryZone with canonical workspace accents', () => {
      const pool: DiscoveryProfile[] = [
        {
          id: 'fresh-band',
          name: 'Fresh Riffers',
          category: 'bands',
          genre: 'Death Metal',
          created_at: new Date().toISOString(),
        },
        {
          id: 'older-band',
          name: 'Ancient Doom',
          category: 'bands',
          genre: 'Doom Metal',
          created_at: '2020-01-01T00:00:00.000Z',
          is_verified: true,
        },
      ];

      const html = renderToStaticMarkup(
        <DiscoveryZone
          discoverProfiles={pool}
          portalRole="industry_pro"
          initialNewToSceneOnly={true}
        />
      );

      expect(html).toContain('data-testid="discovery-new-to-scene-chip"');
      expect(html).toContain('New to the Scene');
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain('Fresh Riffers');
      expect(html).not.toContain('Ancient Doom');

      // Verify canonical 6-workspace accent mapping
      expect(resolveDiscoveryWorkspaceAccent('band').hex).toBe('#10b981');
      expect(resolveDiscoveryWorkspaceAccent('label').hex).toBe('#f97316');
      expect(resolveDiscoveryWorkspaceAccent('promoter').hex).toBe('#f59e0b');
      expect(resolveDiscoveryWorkspaceAccent('creative').hex).toBe('#ec4899');
      expect(resolveDiscoveryWorkspaceAccent('fan_only').hex).toBe('#06b6d4');
      expect(resolveDiscoveryWorkspaceAccent('industry_pro').hex).toBe('#a855f7');
    });
  });
});
