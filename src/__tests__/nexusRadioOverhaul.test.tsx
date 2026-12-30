import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  stripLeadingArtistPrefix,
  resolveNexusPurchaseAction,
  type NexusRadioTrack,
} from '../components/social/player/nexusRadioTypes';
import {
  buildNexusRadioCatalog,
  isFullBandMasterAudioUrl,
  extractReleaseCommerceMetadata,
} from '../services/nexusRadioCatalogService';
import { formatAudioPlaybackError } from '../components/social/player/useNexusRadioPlayer';
import { NexusRadioPanel } from '../components/social/player/NexusRadioPanel';
import { SceneRadioSheet } from '../components/social/player/SceneRadioSheet';
import { SceneRadioQueue } from '../components/social/player/SceneRadioQueue';
import { ALL_MIX_GENRE_KEY } from '../components/social/player/sceneRadioHelpers';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';
import { encodePcmChannelsToMp3 } from '../utils/audioTranscoder';
import {
  validateAudioFileFormat,
  MAX_AUDIO_UPLOAD_SIZE_BYTES,
  MAX_LOCAL_RAW_AUDIO_SIZE_BYTES,
} from '../lib/uploadGuard';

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

describe('Nexus Radio & Band Audio Pipeline Overhaul', () => {
  beforeEach(() => {
    const mockStorage = createMockStorage();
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

  describe('1. Title deduplication, header declutter, genre fade mask, and Play/Pause active state', () => {
    it('strips redundant leading Artist prefixes when matching artist name underneath', () => {
      expect(stripLeadingArtistPrefix('DUST BOLT - Soul Erazor', 'DUST BOLT')).toBe('Soul Erazor');
      expect(stripLeadingArtistPrefix('Dust Bolt — Soul Erazor', 'DUST BOLT')).toBe('Soul Erazor');
      expect(stripLeadingArtistPrefix('Virulent Excision – Symbiotic Voracity', 'Virulent Excision')).toBe('Symbiotic Voracity');
      expect(stripLeadingArtistPrefix('Soul Erazor', 'DUST BOLT')).toBe('Soul Erazor');
      expect(stripLeadingArtistPrefix('Other Band - Soul Erazor', 'DUST BOLT')).toBe('Other Band - Soul Erazor');
    });

    it('renders decluttered SceneRadioSheet header, separate Tuck/Minimize targets, Clip + Buy in Now Playing, genre fade mask, and Play/Pause state shift', () => {
      const theme = getRoleAccentTheme('fan', 'social');
      const baseProps = {
        theme,
        selectedRadioGenre: ALL_MIX_GENRE_KEY,
        stationName: 'All Mix · Thrash Metal',
        playlistVideos: [
          { videoId: 'v1', title: 'DUST BOLT - Soul Erazor', genreKey: 'thrash' as const },
          { videoId: 'v2', title: 'Aeon - Aeons Black', genreKey: 'death' as const },
        ],
        currentVideoIndex: 0,
        currentTrack: { videoId: 'v1', title: 'DUST BOLT - Soul Erazor', genreKey: 'thrash' as const },
        parsedArtistName: 'DUST BOLT',
        youtubeWatchUrl: 'https://www.youtube.com/watch?v=v1',
        isLoadingPlaylist: false,
        radioPlayerError: null,
        showVideo: false,
        searchPlaylistQuery: '',
        matchedBandProfile: {
          id: 'band-dust-bolt',
          raw_id: 'dust-bolt',
          name: 'DUST BOLT',
          role: 'Band',
          category: 'bands',
        },
        isFollowingMatched: false,
        currentTime: 24,
        duration: 210,
        radioVolume: 80,
        isShuffle: true,
        isNativeAndroid: false,
        videoSlotRef: { current: null },
        showNexusRadioTab: true,
        activeMode: 'video_vault' as const,
        onSelectMode: vi.fn(),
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
        onToggleFollowMatched: vi.fn(),
        onOpenMatchedProfile: vi.fn(),
        onTuckToMiniPill: vi.fn(),
        onHideRadio: vi.fn(),
        onRequestBatteryExemption: vi.fn(),
      };

      const pausedHtml = renderToStaticMarkup(<SceneRadioSheet {...baseProps} isPlaying={false} />);
      expect(pausedHtml).toContain('max-h-[90dvh]');
      expect(pausedHtml).toContain('data-genre-fade-mask="true"');
      expect(pausedHtml).toContain('data-playback-state="paused"');
      expect(pausedHtml).toContain('min-h-[38px]');
      expect(pausedHtml).toContain('min-w-[38px]');
      expect(pausedHtml).toContain('aria-label="Collapse Scene Radio sheet"');
      // Stripped visible title
      expect(pausedHtml).toContain('>Soul Erazor<');
      // Clip and Buy appear inside the Now Playing action row
      expect(pausedHtml).toContain('Clip');
      expect(pausedHtml).toContain('Buy');

      const playingHtml = renderToStaticMarkup(<SceneRadioSheet {...baseProps} isPlaying={true} />);
      expect(playingHtml).toContain('data-playback-state="playing"');
      expect(playingHtml).toContain('aria-label="Pause"');
    });

    it('strips redundant artist prefix in SceneRadioQueue rows', () => {
      const theme = getRoleAccentTheme('fan', 'social');
      const html = renderToStaticMarkup(
        <SceneRadioQueue
          tracks={[{ videoId: 'v1', title: 'DUST BOLT - Soul Erazor', genreKey: 'thrash' as const }]}
          currentVideoIndex={0}
          isPlaying={true}
          isLoading={false}
          searchQuery=""
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          theme={theme}
        />
      );
      expect(html).toContain('>Soul Erazor<');
      expect(html).toContain('DUST BOLT');
    });
  });

  describe('2. Shared Nexus Radio Catalog Service & 30s Preview Exclusion', () => {
    it('strictly rejects 30s iTunes previews and blob URLs while accepting full band masters', () => {
      expect(
        isFullBandMasterAudioUrl(
          'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/track.mp3'
        )
      ).toBe(true);
      expect(
        isFullBandMasterAudioUrl(
          'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview125/v4/track.m4a'
        )
      ).toBe(false);
      expect(
        isFullBandMasterAudioUrl('https://is1-ssl.mzstatic.com/preview/sample.m4p')
      ).toBe(false);
      expect(isFullBandMasterAudioUrl('blob:https://example.com/1234')).toBe(false);
      expect(isFullBandMasterAudioUrl('', true)).toBe(false);
    });

    it('builds live catalog from releases + music_tracks + audio-vault, joins band commerce & pricing, and excludes previews', () => {
      const catalog = buildNexusRadioCatalog({
        bands: [
          {
            id: 'band-ve',
            name: 'Virulent Excision',
            bandcamp: 'https://virulentexcision.bandcamp.com',
            stripe_charges_enabled: true,
            is_verified: true,
            logo_url: 'https://cdn.example.com/ve-logo.jpg',
          },
        ],
        releases: [
          {
            id: 'rel-him',
            band_id: 'band-ve',
            title: 'Heinous Interstellar Malformations',
            genre: 'Brutal Death Metal',
            cover_url: 'https://cdn.example.com/him.jpg',
            formats: {
              digital: { enabled: true, price: 8 },
              meta: { retailPrice: 12 },
            },
            tracks: [
              {
                id: 't1',
                title: 'Symbiotic Voracity',
                duration: '4:04',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Heinous%20Interstellar%20Malformations/01.mp3',
              },
              {
                id: 't2-itunes',
                title: 'Preview Only Track',
                duration: '0:30',
                previewUrl:
                  'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview115/preview.m4a',
              },
            ],
          },
        ],
        musicTracks: [
          {
            id: 'mt-1',
            band_id: 'band-ve',
            title: 'Virulent Excision - Extermination Protocol',
            audio_url:
              'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/ve_ext.mp3',
            duration: '3:15',
            price: 2,
          },
        ],
        vaultRootFiles: [],
      });

      expect(catalog.tracks.map((t) => t.title)).toContain('Symbiotic Voracity');
      expect(catalog.tracks.map((t) => t.title)).toContain('Virulent Excision - Extermination Protocol');
      // 30s iTunes preview MUST NOT enter Nexus Radio
      expect(catalog.tracks.some((t) => t.title === 'Preview Only Track')).toBe(false);

      const symbiotic = catalog.tracks.find((t) => t.title === 'Symbiotic Voracity')!;
      expect(symbiotic.bandName).toBe('Virulent Excision');
      expect(symbiotic.verified).toBe(true);
      expect(symbiotic.stripeEnabled).toBe(true);
      expect(symbiotic.bandcampUrl).toBe('https://virulentexcision.bandcamp.com');
      expect(symbiotic.price).toBe(8);
      expect(symbiotic.isForSale).toBe(true);
    });

    it('extracts digital and physical format pricing from release formats metadata', () => {
      const meta = extractReleaseCommerceMetadata({
        formats: {
          digital: { enabled: true, price: 7 },
          vinyl: { enabled: true, price: 28 },
        },
      });
      expect(meta.isForSale).toBe(true);
      expect(meta.price).toBe(7);
      expect(meta.purchasableFormats).toHaveLength(2);
    });
  });

  describe('3. Real Error Surfacing & Listen → Purchase CTAs in NexusRadioPanel', () => {
    it('formats real browser/WebView playback errors cleanly', () => {
      expect(formatAudioPlaybackError({ name: 'NotAllowedError' }).toLowerCase()).toContain('tap play again');
      expect(formatAudioPlaybackError({ name: 'NotSupportedError' }).toLowerCase()).toContain('format');
      expect(formatAudioPlaybackError(null, { code: 2 } as MediaError)).toContain('Network error');
    });

    it('resolves contextual purchase actions (in-app cart vs Bandcamp fallback vs none)', () => {
      const base: NexusRadioTrack = {
        id: 't1',
        title: 'Symbiotic Voracity',
        bandName: 'Virulent Excision',
        bandId: 'band-ve',
        releaseTitle: 'Heinous Interstellar Malformations',
        releaseId: 'rel-him',
        durationSec: 244,
        genreKey: 'Brutal Death Metal',
        artworkUrl: '',
        audioUrl: 'https://example.com/master.mp3',
        verified: true,
        price: 8,
        isForSale: true,
        stripeEnabled: true,
        bandcampUrl: 'https://virulentexcision.bandcamp.com',
      };

      expect(resolveNexusPurchaseAction(base)).toMatchObject({
        kind: 'in_app_buy',
        label: 'Buy $8',
        price: 8,
      });

      expect(
        resolveNexusPurchaseAction({
          ...base,
          isForSale: false,
          price: null,
          stripeEnabled: false,
        })
      ).toMatchObject({
        kind: 'bandcamp',
        label: 'Buy on Bandcamp',
        url: 'https://virulentexcision.bandcamp.com',
      });

      expect(
        resolveNexusPurchaseAction({
          ...base,
          isForSale: false,
          price: null,
          stripeEnabled: false,
          bandcampUrl: null,
        })
      ).toMatchObject({ kind: 'none' });
    });

    it('renders Buy $X CTA and real playback error banner with Retry inside NexusRadioPanel', () => {
      const theme = getRoleAccentTheme('band', 'social');
      const track: NexusRadioTrack = {
        id: 't1',
        title: 'Virulent Excision - Symbiotic Voracity',
        bandName: 'Virulent Excision',
        bandId: 'band-ve',
        releaseTitle: 'Heinous Interstellar Malformations',
        releaseId: 'rel-him',
        durationSec: 244,
        genreKey: 'Brutal Death Metal',
        artworkUrl: '',
        audioUrl: 'https://example.com/master.mp3',
        verified: true,
        price: 8,
        isForSale: true,
        stripeEnabled: true,
      };

      const html = renderToStaticMarkup(
        <NexusRadioPanel
          theme={theme}
          tracks={[track]}
          currentIndex={0}
          currentTrack={track}
          isPlaying={false}
          isShuffle={false}
          searchQuery=""
          currentTime={0}
          duration={244}
          radioVolume={85}
          isLiked={false}
          likeCount={3}
          playCount={12}
          playbackError="Network error while loading audio stream."
          onSearchChange={vi.fn()}
          onSelectTrack={vi.fn()}
          onTogglePlayPause={vi.fn()}
          onNextTrack={vi.fn()}
          onPrevTrack={vi.fn()}
          onToggleShuffle={vi.fn()}
          onSeekStart={vi.fn()}
          onSeekEnd={vi.fn()}
          onSeek={vi.fn()}
          onVolumeChange={vi.fn()}
          onToggleMute={vi.fn()}
          onToggleLike={vi.fn()}
          onViewBand={vi.fn()}
          onGoToRelease={vi.fn()}
          onBuyTrack={vi.fn()}
          onRetryPlayback={vi.fn()}
        />
      );

      expect(html).toContain('>Symbiotic Voracity<');
      expect(html).toContain('Buy $8');
      expect(html).toContain('data-nexus-playback-error="true"');
      expect(html).toContain('Network error while loading audio stream.');
      expect(html).toContain('Retry');
      expect(html).toContain('data-playback-state="paused"');
    });
  });

  describe('4. Browser MP3 Transcoding & Pre-Transcode Size Guard', () => {
    it('encodes PCM audio into valid MP3 frames with @breezystack/lamejs', () => {
      const sampleRate = 44100;
      const samples = new Float32Array(sampleRate / 2); // 0.5s sine wave
      for (let i = 0; i < samples.length; i++) {
        samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
      }
      const chunks = encodePcmChannelsToMp3([samples, samples], sampleRate, 192);
      const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
      expect(totalBytes).toBeGreaterThan(2000);
      // MP3 sync word starts with 0xFF and top 3 bits of byte 1 set (0xE0)
      expect(chunks[0][0]).toBe(0xff);
      expect((chunks[0][1] & 0xe0) === 0xe0).toBe(true);
    });

    it('allows 90MB WAV locally when allowPreTranscodeSize is enabled, and rejects >50MB for direct cloud upload', () => {
      const fakeBigWav = {
        name: 'master_track.wav',
        type: 'audio/wav',
        size: 90 * 1024 * 1024,
      } as File;

      expect(MAX_AUDIO_UPLOAD_SIZE_BYTES).toBe(50 * 1024 * 1024);
      expect(MAX_LOCAL_RAW_AUDIO_SIZE_BYTES).toBe(150 * 1024 * 1024);

      expect(validateAudioFileFormat(fakeBigWav, fakeBigWav.name, { allowPreTranscodeSize: true }).ok).toBe(true);
      expect(validateAudioFileFormat(fakeBigWav, fakeBigWav.name).ok).toBe(false);
    });
  });
});
