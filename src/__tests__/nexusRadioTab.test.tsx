import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NEXUS_RADIO_DEV_PREVIEW,
  NEXUS_RADIO_MIN_VERIFIED_BANDS,
  RADIO_MODE_STORAGE_KEY,
  getNexusRadioMetricKey,
  isNexusRadioAdminHandle,
  readSavedRadioMode,
  shouldShowNexusRadioTab,
  writeSavedRadioMode,
} from '../components/social/player/nexusRadioTypes';
import {
  NEXUS_RADIO_DEV_PREVIEW_CATALOG,
  countVerifiedBandsInCatalog,
} from '../components/social/player/nexusRadioFallback';
import {
  getTrackMetrics,
  readTrackLikesMap,
  readTrackMetricsMap,
  recordTrackPlay,
  toggleTrackLike,
  ALL_MIX_GENRE_KEY,
} from '../components/social/player/sceneRadioHelpers';
import { NexusRadioPanel } from '../components/social/player/NexusRadioPanel';
import { SceneRadioSheet } from '../components/social/player/SceneRadioSheet';
import { SceneRadioDock } from '../components/social/player/SceneRadioDock';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';

const createMockStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('Nexus Radio Tab & Shared Player Shell (offline-safe)', () => {
  let mockStorage: ReturnType<typeof createMockStorage>;

  beforeEach(() => {
    mockStorage = createMockStorage();
    vi.stubGlobal('window', {
      localStorage: mockStorage,
      innerWidth: 390,
      innerHeight: 844,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal('localStorage', mockStorage);
  });

  describe('10-Band Launch Gate helper logic', () => {
    it('exports expected launch gate defaults (min 10 bands, dev preview enabled)', () => {
      expect(NEXUS_RADIO_MIN_VERIFIED_BANDS).toBe(10);
      expect(NEXUS_RADIO_DEV_PREVIEW).toBe(true);
    });

    it('shows tab when devPreview is enabled regardless of verified band count', () => {
      expect(
        shouldShowNexusRadioTab({ verifiedBandCount: 0, devPreview: true })
      ).toBe(true);
    });

    it('enforces >= 10 verified bands when devPreview is false, with @bdmCEO admin bypass', () => {
      expect(
        shouldShowNexusRadioTab({ verifiedBandCount: 0, devPreview: false })
      ).toBe(false);
      expect(
        shouldShowNexusRadioTab({ verifiedBandCount: 9, devPreview: false })
      ).toBe(false);
      expect(
        shouldShowNexusRadioTab({ verifiedBandCount: 10, devPreview: false })
      ).toBe(true);
      expect(
        shouldShowNexusRadioTab({ verifiedBandCount: 25, devPreview: false })
      ).toBe(true);

      expect(isNexusRadioAdminHandle('@bdmCEO')).toBe(true);
      expect(isNexusRadioAdminHandle('bdmceo')).toBe(true);
      expect(isNexusRadioAdminHandle('@other_user')).toBe(false);
      expect(
        shouldShowNexusRadioTab({
          verifiedBandCount: 1,
          userHandle: '@bdmCEO',
          devPreview: false,
        })
      ).toBe(true);
      expect(
        shouldShowNexusRadioTab({
          verifiedBandCount: 1,
          userHandle: '@regular_fan',
          devPreview: false,
        })
      ).toBe(false);
    });

    it('counts unique verified bands accurately in dev preview catalog', () => {
      expect(NEXUS_RADIO_DEV_PREVIEW_CATALOG.length).toBeGreaterThanOrEqual(6);
      expect(
        NEXUS_RADIO_DEV_PREVIEW_CATALOG.some(
          (t) => t.bandName === 'Virulent Excision' && t.verified && t.isDevPreview
        )
      ).toBe(true);
      expect(countVerifiedBandsInCatalog(NEXUS_RADIO_DEV_PREVIEW_CATALOG)).toBeGreaterThanOrEqual(6);
    });
  });

  describe('Mode persistence & metric separation', () => {
    it('defaults to video_vault and persists mode per user with localStorage fallback when signed out', () => {
      const userA = '11111111-1111-4111-8111-111111111111';
      const userB = '22222222-2222-4222-8222-222222222222';

      expect(readSavedRadioMode(userA)).toBe('video_vault');
      expect(readSavedRadioMode(null)).toBe('video_vault');

      writeSavedRadioMode('nexus_radio', userA);
      expect(readSavedRadioMode(userA)).toBe('nexus_radio');
      expect(readSavedRadioMode(userB)).toBe('video_vault');
      expect(readSavedRadioMode(null)).toBe('video_vault');

      writeSavedRadioMode('nexus_radio', null);
      expect(readSavedRadioMode(null)).toBe('nexus_radio');
      expect(mockStorage.getItem(RADIO_MODE_STORAGE_KEY)).toBe('nexus_radio');

      writeSavedRadioMode('video_vault', userA);
      expect(readSavedRadioMode(userA)).toBe('video_vault');
    });

    it('tags Nexus Radio plays and likes with source nexus_radio without colliding with Video Vault', () => {
      const userId = '33333333-3333-4333-8333-333333333333';
      const nrTrack = NEXUS_RADIO_DEV_PREVIEW_CATALOG[0];
      const nrKey = getNexusRadioMetricKey(nrTrack.id);

      recordTrackPlay({
        videoId: nrKey,
        title: nrTrack.title,
        author: nrTrack.bandName,
        genreKey: nrTrack.genreKey,
        source: 'nexus_radio',
        bandId: nrTrack.bandId,
        releaseId: nrTrack.releaseId,
        releaseTitle: nrTrack.releaseTitle,
      });
      recordTrackPlay({
        videoId: '4F4R8r1223w',
        title: 'Aeon - Aeons Black',
        author: 'Aeon',
        genreKey: 'lyric',
      });

      const likeRes = toggleTrackLike(
        {
          videoId: nrKey,
          title: nrTrack.title,
          author: nrTrack.bandName,
          source: 'nexus_radio',
          bandId: nrTrack.bandId,
          releaseId: nrTrack.releaseId,
          releaseTitle: nrTrack.releaseTitle,
        },
        userId
      );

      expect(likeRes.liked).toBe(true);
      expect(readTrackLikesMap(userId)[nrKey]).toBe(true);
      expect(readTrackLikesMap(userId)['4F4R8r1223w']).toBeUndefined();

      const metrics = readTrackMetricsMap();
      expect(metrics[nrKey].source).toBe('nexus_radio');
      expect(metrics[nrKey].bandId).toBe(nrTrack.bandId);
      expect(metrics[nrKey].releaseId).toBe(nrTrack.releaseId);
      expect(metrics['4F4R8r1223w'].source).toBe('video_vault');
      expect(getTrackMetrics(nrKey, metrics)).toEqual({ plays: 1, likes: 1 });
    });
  });

  describe('NexusRadioPanel & shared Sheet/Dock structure', () => {
    const theme = getRoleAccentTheme('band', 'social');
    const veTrack = NEXUS_RADIO_DEV_PREVIEW_CATALOG[0];

    const nexusRadioProps = {
      theme,
      tracks: NEXUS_RADIO_DEV_PREVIEW_CATALOG,
      currentIndex: 0,
      currentTrack: veTrack,
      isPlaying: true,
      isShuffle: false,
      searchQuery: '',
      currentTime: 65,
      duration: veTrack.durationSec,
      radioVolume: 85,
      isLiked: true,
      likeCount: 14,
      playCount: 32,
      usingOfflineFallback: true,
      onSearchChange: vi.fn(),
      onSelectTrack: vi.fn(),
      onTogglePlayPause: vi.fn(),
      onNextTrack: vi.fn(),
      onPrevTrack: vi.fn(),
      onToggleShuffle: vi.fn(),
      onSeekStart: vi.fn(),
      onSeekEnd: vi.fn(),
      onSeek: vi.fn(),
      onVolumeChange: vi.fn(),
      onToggleMute: vi.fn(),
      onToggleLike: vi.fn(),
      onViewBand: vi.fn(),
      onGoToRelease: vi.fn(),
    };

    it('renders artwork fallback, track/release/band metadata, release actions, and verified queue cleanly', () => {
      const html = renderToStaticMarkup(<NexusRadioPanel {...nexusRadioProps} />);

      expect(html).toContain('data-nexus-radio-panel="true"');
      expect(html).toContain('Symbiotic Voracity');
      expect(html).toContain('Virulent Excision');
      expect(html).toContain('Heinous Interstellar Malformations');
      expect(html).toContain('Brutal Death Metal');
      expect(html).toContain('Verified');
      expect(html).toContain('View Band');
      expect(html).toContain('Go to Release');
      expect(html).toContain('aria-label="Unlike track"');
      expect(html).toContain('>14<');
      expect(html).toContain('32 plays');
      expect(html).toContain('Verified Queue');
      expect(html).toContain('1:05');
      expect(html).toContain('4:04');
      expect(html).toContain('Extirpated Mortal Process');
    });

    it('preserves shared SceneRadioSheet header/shell when switching between Video Vault and Nexus Radio', () => {
      const sheetBase = {
        theme,
        isPlaying: false,
        selectedRadioGenre: ALL_MIX_GENRE_KEY,
        stationName: 'All Mix · Brutal Death',
        playlistVideos: [
          { videoId: '4F4R8r1223w', title: 'Aeon - Aeons Black', genreKey: 'lyric' as const },
        ],
        currentVideoIndex: 0,
        currentTrack: {
          videoId: '4F4R8r1223w',
          title: 'Aeon - Aeons Black',
          genreKey: 'lyric' as const,
        },
        parsedArtistName: 'Aeon',
        youtubeWatchUrl: 'https://www.youtube.com/watch?v=4F4R8r1223w',
        isLoadingPlaylist: false,
        radioPlayerError: null,
        showVideo: false,
        searchPlaylistQuery: '',
        matchedBandProfile: null,
        isFollowingMatched: false,
        currentTime: 10,
        duration: 210,
        radioVolume: 85,
        isShuffle: true,
        isNativeAndroid: false,
        videoSlotRef: { current: null },
        showNexusRadioTab: true,
        onSelectMode: vi.fn(),
        nexusRadioProps,
        onCloseSheet: vi.fn(),
        onToggleVideo: vi.fn(),
        onSelectGenre: vi.fn(),
        onTogglePlayPause: vi.fn(),
        onNextSong: vi.fn(),
        onPrevSong: vi.fn(),
        onToggleShuffle: vi.fn(),
        onSeekStart: vi.fn(),
        onSeekEnd: vi.fn(),
        onSeek: vi.fn(),
        onVolumeChange: vi.fn(),
        onToggleMute: vi.fn(),
        onSearchChange: vi.fn(),
        onSelectTrack: vi.fn(),
        onShareTrack: vi.fn(),
        onToggleLike: vi.fn(),
        onToggleFollowMatched: vi.fn(),
        onOpenMatchedProfile: vi.fn(),
        onTuckToMiniPill: vi.fn(),
        onHideRadio: vi.fn(),
        onRequestBatteryExemption: vi.fn(),
      };

      const vaultMarkup = renderToStaticMarkup(
        <SceneRadioSheet {...sheetBase} activeMode="video_vault" />
      );
      expect(vaultMarkup).toContain('role="tablist"');
      expect(vaultMarkup).toContain('Video Vault');
      expect(vaultMarkup).toContain('Nexus Radio');
      expect(vaultMarkup).toContain('data-radio-mode="video_vault"');
      expect(vaultMarkup).toContain('Clip');
      expect(vaultMarkup).toContain('Tuck');
      expect(vaultMarkup).toContain('Aeon - Aeons Black');
      expect(vaultMarkup).not.toContain('data-nexus-radio-panel="true"');

      const nexusMarkup = renderToStaticMarkup(
        <SceneRadioSheet {...sheetBase} activeMode="nexus_radio" />
      );
      expect(nexusMarkup).toContain('role="tablist"');
      expect(nexusMarkup).toContain('Video Vault');
      expect(nexusMarkup).toContain('Nexus Radio');
      expect(nexusMarkup).toContain('data-radio-mode="nexus_radio"');
      expect(nexusMarkup).toContain('data-nexus-radio-panel="true"');
      expect(nexusMarkup).toContain('Tuck');
      expect(nexusMarkup).toContain('Collapse Scene Radio sheet');
      expect(nexusMarkup).not.toContain('>Clip<');
    });

    it('preserves draggable condensed pill and docked bar controls in Nexus Radio mode', () => {
      const dockProps = {
        isSocialPortal: true,
        traysHiddenOnMobile: false,
        isPlaying: true,
        stationName: 'Nexus Radio · Heinous Interstellar Malformations',
        currentTrack: {
          videoId: veTrack.id,
          title: 'Virulent Excision — Symbiotic Voracity',
          author: veTrack.bandName,
        },
        hasTracks: true,
        currentTime: 65,
        duration: veTrack.durationSec,
        radioVolume: 85,
        theme,
        activeMode: 'nexus_radio' as const,
        isLiked: true,
        onToggleLike: vi.fn(),
        onTogglePlayPause: vi.fn(),
        onNextSong: vi.fn(),
        onExpandSheet: vi.fn(),
        onRestoreFromPill: vi.fn(),
        onVolumeChange: vi.fn(),
        onToggleMute: vi.fn(),
      };

      const pillHtml = renderToStaticMarkup(
        <SceneRadioDock {...dockProps} isAutoTucked={true} />
      );
      expect(pillHtml).toContain('data-scene-radio-pill="true"');
      expect(pillHtml).toContain('data-radio-mode="nexus_radio"');
      expect(pillHtml).toContain('touch-action:none');
      expect(pillHtml).toContain('Virulent Excision — Symbiotic Voracity');
      expect(pillHtml).toContain('aria-label="Unlike track"');
      expect(pillHtml).toContain('aria-label="Next track"');

      const barHtml = renderToStaticMarkup(
        <SceneRadioDock {...dockProps} isAutoTucked={false} />
      );
      expect(barHtml).toContain('data-radio-mode="nexus_radio"');
      expect(barHtml).toContain('Nexus Radio · Heinous Interstellar Malformations');
      expect(barHtml).toContain('aria-label="Unlike track"');
      expect(barHtml).toContain('aria-label="Expand Scene Radio sheet"');
    });
  });
});
