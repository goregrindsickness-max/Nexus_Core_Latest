import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  SCENE_CATEGORY_OPTIONS,
  normalizeSceneCategory,
  inferSceneCategoryFromGenres,
  resolveEntitySceneCategory,
  filterPostsByFeedScope,
  buildNexusRadioSceneGenreOptions,
  filterNexusRadioTracksBySceneOrGenre,
} from '../utils/sceneCategories';
import { PrimarySceneSelector } from '../components/shared/PrimarySceneSelector';
import { FeedFilterBar } from '../components/social/feed/FeedFilterBar';
import { NexusRadioPanel } from '../components/social/player/NexusRadioPanel';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';
import { buildNexusRadioCatalog } from '../services/nexusRadioCatalogService';
import type { NexusRadioTrack } from '../components/social/player/nexusRadioTypes';

const ROOT = process.cwd();

describe('Scene-scoped social feeds, settings selector & Nexus Radio multi-genre separation', () => {
  it('ships an idempotent SQL migration with NULL-only backfill on profiles, bands, and labels', () => {
    const migrationPath = path.join(ROOT, 'supabase/migrations/20261231_scene_category.sql');
    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf8');

    expect(sql).toContain('ALTER TABLE public.profiles');
    expect(sql).toContain('ALTER TABLE public.bands');
    expect(sql).toContain('ALTER TABLE public.labels');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS scene_category text DEFAULT NULL');
    expect(sql).toContain('idx_profiles_scene_category');
    expect(sql).toContain('idx_bands_scene_category');
    expect(sql).toContain('idx_labels_scene_category');
    expect(sql).toContain('WHERE scene_category IS NULL');
  });

  it('defines all 8 canonical scene options and honors explicit scene_category over inferred genres', () => {
    expect(SCENE_CATEGORY_OPTIONS.map((o) => o.id)).toEqual([
      'extreme_metal',
      'metal',
      'punk_hardcore',
      'hip_hop',
      'electronic',
      'comedy',
      'streetwear',
      'all_other',
    ]);

    expect(normalizeSceneCategory('Extreme Metal')).toBe('extreme_metal');
    expect(normalizeSceneCategory('punk_hardcore')).toBe('punk_hardcore');
    expect(normalizeSceneCategory('')).toBeNull();
    expect(normalizeSceneCategory(null)).toBeNull();

    // Safe genre fallback when scene_category is null/unset
    expect(inferSceneCategoryFromGenres(['Brutal Death Metal', 'Slam'])).toBe('extreme_metal');
    expect(inferSceneCategoryFromGenres(['Thrash Metal'])).toBe('metal');
    expect(inferSceneCategoryFromGenres(['Beatdown Hardcore'])).toBe('punk_hardcore');
    expect(inferSceneCategoryFromGenres(['Underground Rap', 'Boom Bap'])).toBe('hip_hop');
    expect(inferSceneCategoryFromGenres(['Darkwave', 'Synthwave'])).toBe('electronic');
    expect(inferSceneCategoryFromGenres(['Stand-Up Comedy'])).toBe('comedy');
    expect(inferSceneCategoryFromGenres(['Streetwear'])).toBe('streetwear');

    // Never overwrite explicit user choice even if legacy genre_tags say something else
    expect(
      resolveEntitySceneCategory({
        scene_category: 'comedy',
        micro_genres: ['Brutal Death Metal'],
      })
    ).toBe('comedy');

    // Null scene_category falls back safely to micro_genres
    expect(
      resolveEntitySceneCategory({
        scene_category: null,
        micro_genres: ['Goregrind'],
      })
    ).toBe('extreme_metal');
  });

  it('filters cached/offline social feed posts across Following, My Scene, and All Nexus scopes', () => {
    const bands = [
      { id: 'band-1', band_name: 'Virulent Excision', scene_category: 'extreme_metal', micro_genres: ['Brutal Death Metal'] },
      { id: 'band-2', band_name: 'Concrete Cipher', scene_category: 'hip_hop', micro_genres: ['Boom Bap'] },
      { id: 'band-3', band_name: 'Riot Static', scene_category: null, micro_genres: ['Hardcore Punk'] },
    ];

    const posts = [
      { id: 'p1', band_id: 'band-1', author: { id: 'u1', name: 'Virulent Excision' }, content: 'New slam single' },
      { id: 'p2', band_id: 'band-2', author: { id: 'u2', name: 'Concrete Cipher' }, content: 'Beat tape drop' },
      { id: 'p3', band_id: 'band-3', author: { id: 'u3', name: 'Riot Static' }, content: 'Basement matinee' },
    ];

    const followedSet = new Set(['u2']);
    const isFollowedOrSelf = (p: any) => followedSet.has(p.author.id);

    // All Nexus: unfiltered across all scenes
    const allRes = filterPostsByFeedScope({
      posts,
      feedScope: 'all_nexus',
      userSceneCategory: 'extreme_metal',
      isFollowedOrSelf,
      lookup: { bands },
    });
    expect(allRes.posts.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(allRes.usedUnsetSceneFallback).toBe(false);

    // Following: followed accounts only
    const followingRes = filterPostsByFeedScope({
      posts,
      feedScope: 'following',
      userSceneCategory: 'extreme_metal',
      isFollowedOrSelf,
      lookup: { bands },
    });
    expect(followingRes.posts.map((p) => p.id)).toEqual(['p2']);

    // My Scene (extreme_metal): strictly extreme metal posts
    const mySceneRes = filterPostsByFeedScope({
      posts,
      feedScope: 'my_scene',
      userSceneCategory: 'extreme_metal',
      isFollowedOrSelf,
      lookup: { bands },
    });
    expect(mySceneRes.posts.map((p) => p.id)).toEqual(['p1']);
    expect(mySceneRes.usedUnsetSceneFallback).toBe(false);

    // My Scene (punk_hardcore): matches inferred band when scene_category is null
    const inferredSceneRes = filterPostsByFeedScope({
      posts,
      feedScope: 'my_scene',
      userSceneCategory: 'punk_hardcore',
      isFollowedOrSelf,
      lookup: { bands },
    });
    expect(inferredSceneRes.posts.map((p) => p.id)).toEqual(['p3']);

    // My Scene with UNSET user scene_category: falls back gracefully to All Nexus
    const unsetRes = filterPostsByFeedScope({
      posts,
      feedScope: 'my_scene',
      userSceneCategory: null,
      isFollowedOrSelf,
      lookup: { bands },
    });
    expect(unsetRes.posts.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(unsetRes.effectiveScope).toBe('all_nexus');
    expect(unsetRes.usedUnsetSceneFallback).toBe(true);
  });

  it('renders FeedFilterBar scope toggle and unset-scene quick prompt without adding inputs or selects', () => {
    const html = renderToStaticMarkup(
      React.createElement(FeedFilterBar, {
        portalRole: 'band',
        activeWorkspace: 'band',
        feedScope: 'my_scene',
        userSceneCategory: null,
        onQuickSelectScene: () => {},
        onOpenSceneSettings: () => {},
        activeCategoryFilter: 'all',
        savedCount: 2,
        isFilterActive: false,
        filteredCount: 5,
        onResetFilters: () => {},
      })
    );

    expect(html).toContain('data-feed-scope-toggle="true"');
    expect(html).toContain('Following');
    expect(html).toContain('My Scene');
    expect(html).toContain('All Nexus');
    expect(html).toContain('data-unset-scene-prompt="true"');
    expect(html).toContain('No primary scene set yet');
    expect(html).toContain('data-quick-scene-option="extreme_metal"');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<select');
  });

  it('renders PrimarySceneSelector with Obsidian 2.0 elevation and active workspace accent', () => {
    const html = renderToStaticMarkup(
      React.createElement(PrimarySceneSelector, {
        value: 'extreme_metal',
        onChange: () => {},
        portalRole: 'band',
        activeWorkspace: 'band',
      })
    );

    expect(html).toContain("What&#x27;s your primary scene?");
    expect(html).toContain('Extreme Metal');
    expect(html).toContain('Hip-Hop / Rap');
    expect(html).toContain('Streetwear / Merch');
    expect(html).toContain('#39ff14');
    expect(html).toContain('aria-checked="true"');
  });

  it('attaches sceneCategory & genreTags in buildNexusRadioCatalog and filters Nexus Radio tracks client-side', () => {
    const catalog = buildNexusRadioCatalog({
      bands: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          band_name: 'Virulent Excision',
          scene_category: 'extreme_metal',
          micro_genres: ['Brutal Death Metal', 'Slam'],
          is_verified: true,
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          band_name: 'Metro Cipher',
          scene_category: 'hip_hop',
          micro_genres: ['Boom Bap'],
          is_verified: true,
        },
      ],
      releases: [
        {
          id: 'rel-1',
          band_id: '11111111-1111-4111-8111-111111111111',
          band: 'Virulent Excision',
          title: 'Surgical Putrefaction',
          genre: 'Brutal Death Metal',
          tracks: [
            {
              id: 't1',
              title: 'Incision',
              audioUrl: 'https://cdn.example.com/audio-vault/incision.mp3',
              duration: '3:12',
            },
          ],
        },
        {
          id: 'rel-2',
          band_id: '22222222-2222-4222-8222-222222222222',
          band: 'Metro Cipher',
          title: 'Subway Tapes',
          genre: 'Boom Bap',
          tracks: [
            {
              id: 't2',
              title: 'Midnight Concrete',
              audioUrl: 'https://cdn.example.com/audio-vault/midnight.mp3',
              duration: '2:55',
            },
          ],
        },
      ],
      musicTracks: [],
    });

    expect(catalog.tracks).toHaveLength(2);
    expect(catalog.tracks[0].sceneCategory).toBe('extreme_metal');
    expect(catalog.tracks[1].sceneCategory).toBe('hip_hop');

    const options = buildNexusRadioSceneGenreOptions(catalog.tracks);
    expect(options.scenes.map((s) => s.value)).toEqual(['scene:extreme_metal', 'scene:hip_hop']);

    const byScene = filterNexusRadioTracksBySceneOrGenre(catalog.tracks, 'scene:hip_hop');
    expect(byScene.map((t) => t.title)).toEqual(['Midnight Concrete']);

    const byGenre = filterNexusRadioTracksBySceneOrGenre(
      catalog.tracks,
      'genre:brutal death metal'
    );
    expect(byGenre.map((t) => t.title)).toEqual(['Incision']);

    // Render NexusRadioPanel with Scene / Genre filter pill active
    const radioTracks: NexusRadioTrack[] = catalog.tracks;
    const html = renderToStaticMarkup(
      React.createElement(NexusRadioPanel, {
        theme: getRoleAccentTheme('band'),
        tracks: radioTracks,
        currentIndex: 0,
        currentTrack: radioTracks[0],
        isPlaying: false,
        isShuffle: false,
        searchQuery: '',
        selectedBandFilter: 'all',
        selectedSceneGenreFilter: 'scene:hip_hop',
        currentTime: 0,
        duration: 180,
        radioVolume: 80,
        isLiked: false,
        likeCount: 0,
        playCount: 0,
        onSearchChange: () => {},
        onSelectTrack: () => {},
        onTogglePlayPause: () => {},
        onNextTrack: () => {},
        onPrevTrack: () => {},
        onToggleShuffle: () => {},
        onSeekStart: () => {},
        onSeekEnd: () => {},
        onSeek: () => {},
        onVolumeChange: () => {},
        onToggleMute: () => {},
        onToggleLike: () => {},
        onViewBand: () => {},
        onGoToRelease: () => {},
      })
    );

    expect(html).toContain('data-nexus-band-filter="true"');
    expect(html).toContain('data-nexus-scene-genre-filter="true"');
    expect(html).toContain('Scene / Genre');
    expect(html).toContain('Midnight Concrete');
    expect(html).toContain('1 / 2');
  });
});
