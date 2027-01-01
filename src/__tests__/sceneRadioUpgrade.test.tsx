import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRONTEND_FALLBACK_PLAYLISTS, RADIO_PLAYLISTS } from '../data/socialFeedMockData';
import { SCENE_RADIO_KNOWN_BANDS } from '../data/sceneRadioKnownBands';
import {
  ALL_MIX_GENRE_KEY,
  AUTO_SKIP_COUNTDOWN_SECONDS,
  LAST_TRACK_STORAGE_KEY,
  PILL_DRAG_THRESHOLD_PX,
  PILL_POSITION_STORAGE_KEY,
  applyAntiRepeatOpeningSeed,
  buildSceneRadioQueue,
  clampPillPosition,
  drawNextDeckIndex,
  findLocalBandMatch,
  fisherYatesShuffle,
  formatYoutubeEmbedError,
  getTrackMetrics,
  isDragMovementExceeded,
  isPillOverDismissZone,
  pickNextRotatedTrackIndex,
  readLastPlayedTrackId,
  readRecentPlayedTrackIds,
  readSavedPillPosition,
  readTrackLikesMap,
  recordTrackPlay,
  rotateTracksAcrossPlaylists,
  shouldCollapseSheetOnDrag,
  toggleTrackLike,
  writeLastPlayedTrackId,
  writeRecentPlayedTrackId,
  writeSavedPillPosition,
  type BaseRadioTrack,
} from '../components/social/player/sceneRadioHelpers';
import { SceneRadioDock } from '../components/social/player/SceneRadioDock';
import { SceneRadioSheet } from '../components/social/player/SceneRadioSheet';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';

function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Scene Radio upgrade (offline helpers & SSR UI)', () => {
  const originalWindow = (globalThis as any).window;
  const originalLocalStorage = (globalThis as any).localStorage;
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMemoryStorage();
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).window = {
      localStorage: mockStorage,
      innerWidth: 390,
      innerHeight: 844,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout,
      clearTimeout,
    };
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    if (originalLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = originalLocalStorage;
    }
  });

  describe('draggable condensed pill helpers & rendering', () => {
    it('distinguishes taps (< 6px) from drags (>= 6px)', () => {
      expect(PILL_DRAG_THRESHOLD_PX).toBe(6);
      expect(isDragMovementExceeded(100, 100, 100, 100)).toBe(false);
      expect(isDragMovementExceeded(100, 100, 103, 104)).toBe(false); // 5px diagonal
      expect(isDragMovementExceeded(100, 100, 105.9, 100)).toBe(false);
      expect(isDragMovementExceeded(100, 100, 106, 100)).toBe(true);
      expect(isDragMovementExceeded(100, 100, 100, 106)).toBe(true);
      expect(isDragMovementExceeded(100, 100, 105, 105)).toBe(true); // ~7.07px diagonal
    });

    it('clamps coordinates strictly within viewport safe-area bounds and rounds integers', () => {
      const size = { width: 240, height: 48 };
      const viewport = {
        width: 390,
        height: 844,
        safeTop: 12,
        safeBottom: 76,
        safeLeft: 8,
        safeRight: 8,
      };

      expect(clampPillPosition({ x: -120, y: -40 }, size, viewport)).toEqual({ x: 8, y: 12 });
      expect(clampPillPosition({ x: 999, y: 1200 }, size, viewport)).toEqual({ x: 142, y: 720 });
      expect(clampPillPosition({ x: 45.4, y: 310.7 }, size, viewport)).toEqual({ x: 45, y: 311 });

      // Shrunk viewport (e.g., narrow/landscape split screen) keeps pill pinned to safe origin
      expect(
        clampPillPosition(
          { x: 200, y: 300 },
          { width: 320, height: 80 },
          { width: 260, height: 120, safeTop: 12, safeBottom: 20, safeLeft: 8, safeRight: 8 }
        )
      ).toEqual({ x: 8, y: 20 });

      // Non-finite coords fall back safely inside bounds
      expect(clampPillPosition({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, size, viewport)).toEqual({
        x: 8,
        y: 720,
      });
    });

    it('persists pill position per authenticated user and falls back to localStorage when unauthenticated', () => {
      const userA = '11111111-1111-4111-8111-111111111111';
      const userB = '22222222-2222-4222-8222-222222222222';

      writeSavedPillPosition({ x: 24, y: 180 }, userA);
      writeSavedPillPosition({ x: 112, y: 420 }, userB);
      writeSavedPillPosition({ x: 18, y: 650 }, null);

      expect(readSavedPillPosition(userA)).toEqual({ x: 24, y: 180 });
      expect(readSavedPillPosition(userB)).toEqual({ x: 112, y: 420 });
      expect(readSavedPillPosition(null)).toEqual({ x: 18, y: 650 });
      expect(mockStorage.getItem(PILL_POSITION_STORAGE_KEY)).toBe(JSON.stringify({ x: 18, y: 650 }));
    });

    it('renders condensed pill with touch-action none, controls, default anchor, and restored position', () => {
      const theme = getRoleAccentTheme('fan', 'social');
      const baseProps = {
        isAutoTucked: true,
        isSocialPortal: true,
        traysHiddenOnMobile: false,
        isPlaying: true,
        stationName: 'All Mix · Brutal Death',
        currentTrack: {
          videoId: 'abc123',
          title: 'Test Track',
          genreKey: 'brutal' as const,
        },
        hasTracks: true,
        currentTime: 12,
        duration: 180,
        radioVolume: 80,
        theme,
        onTogglePlayPause: vi.fn(),
        onNextSong: vi.fn(),
        onExpandSheet: vi.fn(),
        onRestoreFromPill: vi.fn(),
        onVolumeChange: vi.fn(),
        onToggleMute: vi.fn(),
      };

      const defaultMarkup = renderToStaticMarkup(<SceneRadioDock {...baseProps} userId={null} />);
      expect(defaultMarkup).toContain('data-scene-radio-pill="true"');
      expect(defaultMarkup).toContain('touch-action:none');
      expect(defaultMarkup).toContain('left-3 sm:left-5');
      expect(defaultMarkup).toContain('aria-label="Pause Scene Radio"');
      expect(defaultMarkup).toContain('aria-label="Expand Scene Radio"');
      expect(defaultMarkup).toContain('aria-label="Next track"');

      const userId = '33333333-3333-4333-8333-333333333333';
      writeSavedPillPosition({ x: 64, y: 240 }, userId);
      const positionedMarkup = renderToStaticMarkup(<SceneRadioDock {...baseProps} userId={userId} />);
      expect(positionedMarkup).toContain('left:64px');
      expect(positionedMarkup).toContain('top:240px');
      expect(positionedMarkup).not.toContain('left-3 sm:left-5');
    });
  });

  describe('Fisher-Yates shuffle, cross-playlist default mix & anti-repeat seed', () => {
    it('mixes deduplicated tracks across multiple playlists in default all mode with true shuffle order', () => {
      const queueSeedA = buildSceneRadioQueue(
        ALL_MIX_GENRE_KEY,
        RADIO_PLAYLISTS,
        FRONTEND_FALLBACK_PLAYLISTS,
        { rng: createDeterministicRng(42) }
      );
      const queueSeedB = buildSceneRadioQueue(
        ALL_MIX_GENRE_KEY,
        RADIO_PLAYLISTS,
        FRONTEND_FALLBACK_PLAYLISTS,
        { rng: createDeterministicRng(9001) }
      );

      expect(queueSeedA.length).toBeGreaterThan(20);
      const uniqueIds = new Set(queueSeedA.map((t) => t.videoId));
      expect(uniqueIds.size).toBe(queueSeedA.length);

      const distinctGenres = new Set(queueSeedA.map((t) => t.genreKey));
      expect(distinctGenres.size).toBeGreaterThanOrEqual(5);

      const orderA = queueSeedA.map((t) => t.videoId);
      const orderB = queueSeedB.map((t) => t.videoId);
      expect(orderA).not.toEqual(orderB);

      // Direct Fisher-Yates sanity check preserves exact multiset
      const sample = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
      const shuffled = fisherYatesShuffle(sample, createDeterministicRng(7));
      expect([...shuffled].sort()).toEqual([...sample].sort());
      expect(shuffled).not.toEqual(sample);
    });

    it('avoids opening on the persisted last-played track ID', () => {
      const initialQueue = buildSceneRadioQueue(
        ALL_MIX_GENRE_KEY,
        RADIO_PLAYLISTS,
        FRONTEND_FALLBACK_PLAYLISTS,
        { rng: createDeterministicRng(42) }
      );
      const openingVideoId = initialQueue[0].videoId;

      const reseededQueue = buildSceneRadioQueue(
        ALL_MIX_GENRE_KEY,
        RADIO_PLAYLISTS,
        FRONTEND_FALLBACK_PLAYLISTS,
        { lastPlayedVideoId: openingVideoId, rng: createDeterministicRng(42) }
      );

      expect(reseededQueue[0].videoId).not.toBe(openingVideoId);

      const twoItems: BaseRadioTrack[] = [
        { videoId: 'v1', title: 'Track 1', genreKey: 'brutal' },
        { videoId: 'v2', title: 'Track 2', genreKey: 'black' },
      ];
      expect(applyAntiRepeatOpeningSeed(twoItems, 'v1')[0].videoId).toBe('v2');

      const userId = '44444444-4444-4444-8444-444444444444';
      writeLastPlayedTrackId('last-vid-a', userId);
      writeLastPlayedTrackId('last-vid-anon', null);
      expect(readLastPlayedTrackId(userId)).toBe('last-vid-a');
      expect(readLastPlayedTrackId(null)).toBe('last-vid-anon');
      expect(mockStorage.getItem(LAST_TRACK_STORAGE_KEY)).toBe('last-vid-anon');
    });

    it('rotates consecutive tracks across playlists without clustering when balanced', () => {
      const genres = ['brutal', 'death', 'black', 'thrash'];
      const balancedTracks: BaseRadioTrack[] = [];
      for (const genreKey of genres) {
        for (let i = 0; i < 4; i++) {
          balancedTracks.push({
            videoId: `${genreKey}-${i}`,
            title: `${genreKey} #${i}`,
            genreKey,
          });
        }
      }

      const rotated = rotateTracksAcrossPlaylists(balancedTracks, createDeterministicRng(1337));
      expect(rotated).toHaveLength(balancedTracks.length);

      let consecutiveSameGenre = 0;
      for (let i = 1; i < rotated.length; i++) {
        if (rotated[i].genreKey === rotated[i - 1].genreKey) {
          consecutiveSameGenre++;
        }
      }
      expect(consecutiveSameGenre).toBe(0);

      for (let trial = 0; trial < 20; trial++) {
        const currentIndex = trial % rotated.length;
        const nextIndex = pickNextRotatedTrackIndex(
          rotated,
          currentIndex,
          createDeterministicRng(trial + 100)
        );
        expect(nextIndex).not.toBe(currentIndex);
        expect(rotated[nextIndex].genreKey).not.toBe(rotated[currentIndex].genreKey);
      }
    });

    it('does not let a single larger bucket dominate the opening run in All Mix', () => {
      const openingGenres = new Set<string>();
      let blackdeathInFirst18 = 0;
      const trials = 60;

      for (let seed = 1; seed <= trials; seed++) {
        const queue = buildSceneRadioQueue(
          ALL_MIX_GENRE_KEY,
          RADIO_PLAYLISTS,
          FRONTEND_FALLBACK_PLAYLISTS,
          { rng: createDeterministicRng(seed * 97) }
        );
        if (queue[0]?.genreKey) openingGenres.add(queue[0].genreKey);
        blackdeathInFirst18 += queue
          .slice(0, 18)
          .filter((t) => t.genreKey === 'blackdeath').length;
      }

      // Opening track must vary across many genres instead of always blackdeath
      expect(openingGenres.size).toBeGreaterThanOrEqual(6);
      // Average blackdeath tracks in first 18 should stay near fair (~2), nowhere near 9 (50%)
      const avgBlackdeath = blackdeathInFirst18 / trials;
      expect(avgBlackdeath).toBeLessThan(4.5);
    });

    it('tracks rolling recent-played history and visits every track once via drawNextDeckIndex', () => {
      const userId = '55555555-5555-4555-8555-555555555555';
      writeRecentPlayedTrackId('vid-a', userId);
      writeRecentPlayedTrackId('vid-b', userId);
      writeRecentPlayedTrackId('vid-a', userId);
      expect(readRecentPlayedTrackIds(userId)).toEqual(['vid-a', 'vid-b']);

      const three: BaseRadioTrack[] = [
        { videoId: 'vid-a', title: 'A', genreKey: 'brutal' },
        { videoId: 'vid-b', title: 'B', genreKey: 'black' },
        { videoId: 'vid-c', title: 'C', genreKey: 'death' },
      ];
      expect(applyAntiRepeatOpeningSeed(three, null, ['vid-a', 'vid-b'])[0].videoId).toBe('vid-c');

      const deck: number[] = [];
      const rng = createDeterministicRng(321);
      const length = 12;
      let current = 0;
      const visited = new Set<number>([current]);
      for (let i = 0; i < length - 1; i++) {
        current = drawNextDeckIndex(length, current, deck, rng);
        expect(visited.has(current)).toBe(false);
        visited.add(current);
      }
      expect(visited.size).toBe(length);
    });

    it('locks the queue strictly to the selected subgenre and renders the All Mix chip in SceneRadioSheet', () => {
      for (const genreKey of ['brutal', 'black'] as const) {
        const queue = buildSceneRadioQueue(
          genreKey,
          RADIO_PLAYLISTS,
          FRONTEND_FALLBACK_PLAYLISTS,
          { rng: createDeterministicRng(2026) }
        );
        expect(queue.length).toBeGreaterThan(0);
        expect(queue.every((t) => t.genreKey === genreKey)).toBe(true);
        expect(queue.every((t) => t.playlistId === RADIO_PLAYLISTS[genreKey].playlistId)).toBe(true);
      }

      const theme = getRoleAccentTheme('fan', 'social');
      const sheetMarkup = renderToStaticMarkup(
        <SceneRadioSheet
          theme={theme}
          isPlaying={false}
          selectedRadioGenre={ALL_MIX_GENRE_KEY}
          stationName="All Subgenres Mix"
          playlistVideos={[
            {
              videoId: 'v1',
              title: 'Track One',
              genreKey: 'brutal',
              playlistId: RADIO_PLAYLISTS.brutal.playlistId,
            },
          ]}
          currentVideoIndex={0}
          currentTrack={{
            videoId: 'v1',
            title: 'Track One',
            genreKey: 'brutal',
            playlistId: RADIO_PLAYLISTS.brutal.playlistId,
          }}
          parsedArtistName="Artist One"
          youtubeWatchUrl="https://www.youtube.com/watch?v=v1"
          isLoadingPlaylist={false}
          radioPlayerError={null}
          showVideo={false}
          searchPlaylistQuery=""
          matchedBandProfile={null}
          isFollowingMatched={false}
          currentTime={0}
          duration={180}
          radioVolume={80}
          isShuffle={true}
          isNativeAndroid={false}
          videoSlotRef={{ current: null }}
          onCloseSheet={vi.fn()}
          onToggleVideo={vi.fn()}
          onSelectGenre={vi.fn()}
          onTogglePlayPause={vi.fn()}
          onNextSong={vi.fn()}
          onPrevSong={vi.fn()}
          onToggleShuffle={vi.fn()}
          onSeekStart={vi.fn()}
          onSeekEnd={vi.fn()}
          onSeek={vi.fn()}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          onShareTrack={vi.fn()}
          onToggleFollowMatched={vi.fn()}
          onOpenMatchedProfile={vi.fn()}
          onTuckToMiniPill={vi.fn()}
          onHideRadio={vi.fn()}
          onRequestBatteryExemption={vi.fn()}
        />
      );

      expect(sheetMarkup).toContain('All Mix');
      expect(sheetMarkup).toContain(RADIO_PLAYLISTS.brutal.name);
      expect(sheetMarkup).toContain(RADIO_PLAYLISTS.black.name);
    });
  });

  describe('restricted-video countdown recovery & local band matching', () => {
    it('matches on-platform bands locally with exact/normalized equality and rejects loose substrings', () => {
      const bands = [
        { id: 'band-aeon', name: 'Aeon' },
        { id: 'band-bf', name: 'The Black Dahlia Murder' },
        { id: 'band-cc', band_name: 'Cannibal Corpse' },
      ];

      expect(findLocalBandMatch('Aeon', bands)?.id).toBe('band-aeon');
      expect(findLocalBandMatch('aeon', bands)?.id).toBe('band-aeon');
      expect(findLocalBandMatch('Black Dahlia Murder', bands)?.id).toBe('band-bf');
      expect(findLocalBandMatch('CANNIBAL CORPSE', bands)?.id).toBe('band-cc');
      expect(findLocalBandMatch('Aeonflux', bands)).toBeNull();
      expect(findLocalBandMatch('Ae', bands)).toBeNull();
    });

    it('formats YouTube embed error messages and renders Open on YouTube with countdown', () => {
      expect(AUTO_SKIP_COUNTDOWN_SECONDS).toBe(4);
      expect(formatYoutubeEmbedError(101)).toBe('Restricted or age-gated on YouTube');
      expect(formatYoutubeEmbedError(150)).toBe('Restricted or age-gated on YouTube');
      expect(formatYoutubeEmbedError(100)).toBe('Track unavailable on YouTube');
      expect(formatYoutubeEmbedError(5)).toBe('YouTube playback error');

      const theme = getRoleAccentTheme('fan', 'social');
      const markup = renderToStaticMarkup(
        <SceneRadioSheet
          theme={theme}
          isPlaying={false}
          selectedRadioGenre={ALL_MIX_GENRE_KEY}
          stationName="All Subgenres Mix"
          playlistVideos={[{ videoId: 'v1', title: 'Track One', genreKey: 'brutal' }]}
          currentVideoIndex={0}
          currentTrack={{ videoId: 'v1', title: 'Track One', genreKey: 'brutal' }}
          parsedArtistName="Aeon"
          youtubeWatchUrl="https://www.youtube.com/watch?v=v1"
          isLoadingPlaylist={false}
          radioPlayerError={formatYoutubeEmbedError(150)}
          autoSkipCountdown={4}
          showVideo={false}
          searchPlaylistQuery=""
          matchedBandProfile={{
            id: 'db-band-aeon',
            raw_id: 'aeon',
            name: 'Aeon',
            role: 'Band',
            category: 'bands',
          }}
          isFollowingMatched={false}
          currentTime={0}
          duration={180}
          radioVolume={80}
          isShuffle={true}
          isNativeAndroid={false}
          videoSlotRef={{ current: null }}
          onCloseSheet={vi.fn()}
          onToggleVideo={vi.fn()}
          onSelectGenre={vi.fn()}
          onTogglePlayPause={vi.fn()}
          onNextSong={vi.fn()}
          onPrevSong={vi.fn()}
          onToggleShuffle={vi.fn()}
          onSeekStart={vi.fn()}
          onSeekEnd={vi.fn()}
          onSeek={vi.fn()}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          onShareTrack={vi.fn()}
          onToggleFollowMatched={vi.fn()}
          onOpenMatchedProfile={vi.fn()}
          onOpenOnYoutube={vi.fn()}
          onTuckToMiniPill={vi.fn()}
          onHideRadio={vi.fn()}
          onRequestBatteryExemption={vi.fn()}
        />
      );

      expect(markup).toContain('Open on YouTube');
      expect(markup).toContain('Skipping in 4s');
      expect(markup).toContain('Follow');
      expect(markup).toContain('Aeon');
    });

    it('resolves Aeon and all 62 active bands from SCENE_RADIO_KNOWN_BANDS offline', () => {
      expect(SCENE_RADIO_KNOWN_BANDS).toHaveLength(62);
      const uniqueIds = new Set(SCENE_RADIO_KNOWN_BANDS.map((b) => b.id));
      const uniqueSlugs = new Set(SCENE_RADIO_KNOWN_BANDS.map((b) => b.custom_slug));
      expect(uniqueIds.size).toBe(62);
      expect(uniqueSlugs.size).toBe(62);

      const aeon = findLocalBandMatch('Aeon', SCENE_RADIO_KNOWN_BANDS);
      expect(aeon).not.toBeNull();
      expect(aeon?.name).toBe('Aeon');
      expect(aeon?.id).toBe('0f365267-3742-4ddb-a853-ad458a233c62');

      const addedBands = [
        'Carrion Throne',
        'Celestial Serpent',
        'Cephalotripsy',
        'Cerebral Incubation',
        'Immortal',
        'Malignancy',
        'Maximize Bestiality',
        'Medical Malpractice',
        'Nordjevel',
        'Stages of Decomposition',
        'Unnecessary Surgery',
        'Wormed',
      ];
      for (const bandName of addedBands) {
        const match = findLocalBandMatch(bandName, SCENE_RADIO_KNOWN_BANDS);
        expect(match, `Expected ${bandName} to match`).not.toBeNull();
        expect(match?.name).toBe(bandName);
        expect((match as any).provisional).toBe(true);
      }

      expect(findLocalBandMatch('Benighted', SCENE_RADIO_KNOWN_BANDS)).toBeNull();
      expect(findLocalBandMatch('Panzerchrist', SCENE_RADIO_KNOWN_BANDS)).toBeNull();
    });
  });

  describe('track likes (hearts) & play count metrics', () => {
    it('tracks account-scoped likes and aggregate plays without cross-user bleed', () => {
      const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const track = {
        videoId: '4F4R8r1223w',
        title: 'Aeon - Aeons Black (Lyric Video)',
        author: 'Aeon',
        genreKey: 'lyric',
      };

      recordTrackPlay(track, 1000);
      recordTrackPlay(track, 2000);
      expect(getTrackMetrics(track.videoId)).toEqual({ plays: 2, likes: 0 });

      const likeA = toggleTrackLike(track, userA);
      expect(likeA.liked).toBe(true);
      expect(likeA.entry).toMatchObject({ plays: 2, likes: 1, author: 'Aeon' });
      expect(readTrackLikesMap(userA)[track.videoId]).toBe(true);
      expect(readTrackLikesMap(userB)[track.videoId]).toBeUndefined();

      const likeB = toggleTrackLike(track, userB);
      expect(likeB.liked).toBe(true);
      expect(likeB.entry.likes).toBe(2);

      const unlikeA = toggleTrackLike(track, userA);
      expect(unlikeA.liked).toBe(false);
      expect(unlikeA.entry.likes).toBe(1);
      expect(readTrackLikesMap(userA)[track.videoId]).toBeUndefined();
      expect(readTrackLikesMap(userB)[track.videoId]).toBe(true);
    });

    it('renders Heart button on collapsed mini-pill, docked bar, and expanded sheet with counts', () => {
      const theme = getRoleAccentTheme('fan', 'social');
      const dockBase = {
        isSocialPortal: true,
        traysHiddenOnMobile: false,
        isPlaying: true,
        stationName: 'All Mix · Brutal Death',
        currentTrack: { videoId: '4F4R8r1223w', title: 'Aeon - Aeons Black', genreKey: 'lyric' as const },
        hasTracks: true,
        currentTime: 25,
        duration: 210,
        radioVolume: 80,
        theme,
        isLiked: true,
        onToggleLike: vi.fn(),
        onTogglePlayPause: vi.fn(),
        onNextSong: vi.fn(),
        onExpandSheet: vi.fn(),
        onRestoreFromPill: vi.fn(),
        onVolumeChange: vi.fn(),
        onToggleMute: vi.fn(),
      };

      const pillHtml = renderToStaticMarkup(<SceneRadioDock {...dockBase} isAutoTucked={true} />);
      expect(pillHtml).toContain('aria-label="Unlike track"');

      const barHtml = renderToStaticMarkup(<SceneRadioDock {...dockBase} isAutoTucked={false} />);
      expect(barHtml).toContain('aria-label="Unlike track"');

      const sheetHtml = renderToStaticMarkup(
        <SceneRadioSheet
          theme={theme}
          isPlaying={true}
          selectedRadioGenre={ALL_MIX_GENRE_KEY}
          stationName="All Mix · Lyric Videos"
          playlistVideos={[{ videoId: '4F4R8r1223w', title: 'Aeon - Aeons Black', genreKey: 'lyric' }]}
          currentVideoIndex={0}
          currentTrack={{ videoId: '4F4R8r1223w', title: 'Aeon - Aeons Black', genreKey: 'lyric' }}
          parsedArtistName="Aeon"
          youtubeWatchUrl="https://www.youtube.com/watch?v=4F4R8r1223w"
          isLoadingPlaylist={false}
          radioPlayerError={null}
          showVideo={false}
          searchPlaylistQuery=""
          matchedBandProfile={{ id: 'db-band-aeon', raw_id: '0f365267-3742-4ddb-a853-ad458a233c62', name: 'Aeon', role: 'Band', category: 'bands' }}
          isFollowingMatched={false}
          isLiked={true}
          likeCount={7}
          playCount={19}
          currentTime={25}
          duration={210}
          radioVolume={80}
          isShuffle={true}
          isNativeAndroid={false}
          videoSlotRef={{ current: null }}
          onCloseSheet={vi.fn()}
          onToggleVideo={vi.fn()}
          onSelectGenre={vi.fn()}
          onTogglePlayPause={vi.fn()}
          onNextSong={vi.fn()}
          onPrevSong={vi.fn()}
          onToggleShuffle={vi.fn()}
          onSeekStart={vi.fn()}
          onSeekEnd={vi.fn()}
          onSeek={vi.fn()}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          onShareTrack={vi.fn()}
          onToggleLike={vi.fn()}
          onToggleFollowMatched={vi.fn()}
          onOpenMatchedProfile={vi.fn()}
          onTuckToMiniPill={vi.fn()}
          onHideRadio={vi.fn()}
          onRequestBatteryExemption={vi.fn()}
        />
      );

      expect(sheetHtml).toContain('aria-label="Unlike track"');
      expect(sheetHtml).toContain('19 plays');
      expect(sheetHtml).toContain('>7<');
    });
  });

  describe('mobile ergonomics: swipe-down collapse, dismiss drop zone, and flush bottom bar', () => {
    it('evaluates swipe-down collapse thresholds and velocity flicks accurately', () => {
      expect(shouldCollapseSheetOnDrag(0, 0)).toBe(false);
      expect(shouldCollapseSheetOnDrag(-50, -1.2)).toBe(false);
      expect(shouldCollapseSheetOnDrag(50, 0.1)).toBe(false);
      expect(shouldCollapseSheetOnDrag(100, 0)).toBe(true);
      expect(shouldCollapseSheetOnDrag(140, 0.2)).toBe(true);
      // Fast downward flick collapses even below 100px
      expect(shouldCollapseSheetOnDrag(48, 0.7)).toBe(true);
      expect(shouldCollapseSheetOnDrag(20, 1.5)).toBe(false);
    });

    it('hit-tests dragged floating pill against bottom-center circular Dismiss drop zone', () => {
      // Viewport 390x844, dismiss zone center at (195, 796), hit radius 68
      expect(isPillOverDismissZone(195, 796, 390, 844)).toBe(true);
      expect(isPillOverDismissZone(220, 770, 390, 844)).toBe(true);
      expect(isPillOverDismissZone(60, 796, 390, 844)).toBe(false);
      expect(isPillOverDismissZone(195, 650, 390, 844)).toBe(false);
    });

    it('renders flush bottom-0 bar in non-feed workspaces when no bottom nav is mounted, and clears bottom nav when mounted', () => {
      const theme = getRoleAccentTheme('promoter', 'promoter');
      const baseProps = {
        isAutoTucked: false,
        isSocialPortal: false,
        traysHiddenOnMobile: false,
        isPlaying: false,
        stationName: 'All Mix · Brutal Death',
        currentTrack: { videoId: 'v1', title: 'Track One', genreKey: 'brutal' as const },
        hasTracks: true,
        currentTime: 0,
        duration: 180,
        radioVolume: 80,
        theme,
        onTogglePlayPause: vi.fn(),
        onNextSong: vi.fn(),
        onExpandSheet: vi.fn(),
        onRestoreFromPill: vi.fn(),
        onDismiss: vi.fn(),
        onVolumeChange: vi.fn(),
        onToggleMute: vi.fn(),
      };

      const flushBar = renderToStaticMarkup(
        <SceneRadioDock {...baseProps} hasBottomNavOverride={false} />
      );
      expect(flushBar).toContain('data-has-bottom-nav="false"');
      expect(flushBar).toContain('bottom-0 pb-[env(safe-area-inset-bottom)]');
      expect(flushBar).not.toContain('5.25rem');

      const clearedBar = renderToStaticMarkup(
        <SceneRadioDock {...baseProps} hasBottomNavOverride={true} />
      );
      expect(clearedBar).toContain('data-has-bottom-nav="true"');
      expect(clearedBar).toContain('calc(84px + env(safe-area-inset-bottom))');

      const flushPill = renderToStaticMarkup(
        <SceneRadioDock {...baseProps} isAutoTucked={true} hasBottomNavOverride={false} />
      );
      expect(flushPill).toContain('bottom-[calc(0.75rem+env(safe-area-inset-bottom))]');
      expect(flushPill).not.toContain('5.25rem');
    });

    it('marks the expanded sheet header with data-sheet-drag-handle for swipe-down collapse', () => {
      const theme = getRoleAccentTheme('fan', 'social');
      const html = renderToStaticMarkup(
        <SceneRadioSheet
          theme={theme}
          isPlaying={false}
          selectedRadioGenre={ALL_MIX_GENRE_KEY}
          stationName="All Subgenres Mix"
          playlistVideos={[{ videoId: 'v1', title: 'Track One', genreKey: 'brutal' }]}
          currentVideoIndex={0}
          currentTrack={{ videoId: 'v1', title: 'Track One', genreKey: 'brutal' }}
          parsedArtistName="Artist One"
          youtubeWatchUrl="https://www.youtube.com/watch?v=v1"
          isLoadingPlaylist={false}
          radioPlayerError={null}
          showVideo={false}
          searchPlaylistQuery=""
          matchedBandProfile={null}
          isFollowingMatched={false}
          currentTime={0}
          duration={180}
          radioVolume={80}
          isShuffle={true}
          isNativeAndroid={false}
          videoSlotRef={{ current: null }}
          onCloseSheet={vi.fn()}
          onToggleVideo={vi.fn()}
          onSelectGenre={vi.fn()}
          onTogglePlayPause={vi.fn()}
          onNextSong={vi.fn()}
          onPrevSong={vi.fn()}
          onToggleShuffle={vi.fn()}
          onSeekStart={vi.fn()}
          onSeekEnd={vi.fn()}
          onSeek={vi.fn()}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          onShareTrack={vi.fn()}
          onToggleFollowMatched={vi.fn()}
          onOpenMatchedProfile={vi.fn()}
          onTuckToMiniPill={vi.fn()}
          onHideRadio={vi.fn()}
          onRequestBatteryExemption={vi.fn()}
        />
      );
      expect(html).toContain('data-sheet-drag-handle="true"');
      expect(html).toContain('touch-action:none');
    });
  });
});
