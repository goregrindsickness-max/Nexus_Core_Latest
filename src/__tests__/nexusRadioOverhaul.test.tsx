import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getTrackFormatOptions,
  isFormatInStock,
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

    it('matches Drug-Induced Psychosis EP digital tracks strictly by id/title/trackNumber without positional stealing', () => {
      const catalog = buildNexusRadioCatalog({
        bands: [
          {
            id: 'band-ve',
            band_name: 'Virulent Excision',
            micro_genres: ['Brutal Death Metal'],
            is_verified: false,
          },
        ],
        releases: [
          {
            id: 'f631cf6a-2b30-43fc-82f7-4084301da692',
            band_id: 'band-ve',
            title: 'Drug-Induced Psychosis - EP',
            formats: {},
            tracks: [
              { id: 't1', num: 1, title: 'Ephemeral Eradication', duration: '3:10' },
              {
                id: 't2',
                num: 2,
                title: 'Psychoactive Pathogenesis (feat. Josh Welshman)',
                duration: '4:15',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Drug-Induced%20Psychosis/1786776223037_2._Psychoactive_Pathogenesis_ft._Josh_Welshman__Defeated_Sanity_.mp3',
              },
              { id: 't3', num: 3, title: 'Visceral Halluncinations', duration: '3:30' },
              {
                id: 't4',
                num: 4,
                title: 'Deranged Rampage',
                duration: '3:48',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Drug-Induced%20Psychosis/1786776365064_4._Deranged_Rampage.mp3',
              },
              { id: 't5', num: 5, title: 'Apocalyptic Transcendence', duration: '4:05' },
            ],
            digital: [
              {
                id: 't2',
                num: 2,
                title: 'Psychoactive Pathogenesis (feat. Josh Welshman)',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Drug-Induced%20Psychosis/1786776223037_2._Psychoactive_Pathogenesis_ft._Josh_Welshman__Defeated_Sanity_.mp3',
              },
              {
                id: 't4',
                num: 4,
                title: 'Deranged Rampage',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Drug-Induced%20Psychosis/1786776365064_4._Deranged_Rampage.mp3',
              },
            ],
          },
        ],
        musicTracks: [],
        vaultRootFiles: [],
      });

      const titles = catalog.tracks.map((t) => t.title);
      expect(titles).toContain('Psychoactive Pathogenesis (feat. Josh Welshman)');
      expect(titles).toContain('Deranged Rampage');
      expect(titles).not.toContain('Ephemeral Eradication');
      expect(titles).not.toContain('Visceral Halluncinations');
      expect(titles).not.toContain('Apocalyptic Transcendence');
      expect(catalog.tracks).toHaveLength(2);
    });

    it('extracts all configured physical formats including sold-out Vinyl/Cassette stock and variant labels', () => {
      const meta = extractReleaseCommerceMetadata({
        id: 'bf6f47db-f8e7-4b98-bcae-4162c904bae5',
        formats: {
          cd: { warehouse_qty: 25 },
          meta: { retailPrice: 10, wholesalePrice: 5, pressingRunTotal: 300 },
          vinyl: {
            variants: [{ id: 'v1', qty: 0, name: 'Pitch Black Wax', pressingLabel: '1st Pressing' }],
            warehouse_qty: 0,
          },
          cassette: { warehouse_qty: 0 },
        },
      });

      expect(meta.isForSale).toBe(true);
      expect(meta.price).toBe(10);
      expect(meta.purchasableFormats).toHaveLength(3);

      const cd = meta.purchasableFormats.find((f) => f.format === 'CD')!;
      const vinyl = meta.purchasableFormats.find((f) => f.format === 'Vinyl')!;
      const cassette = meta.purchasableFormats.find((f) => f.format === 'Cassette')!;

      expect(cd.stock).toBe(25);
      expect(isFormatInStock(cd)).toBe(true);
      expect(vinyl.stock).toBe(0);
      expect(vinyl.label).toBe('Pitch Black Wax');
      expect(isFormatInStock(vinyl)).toBe(false);
      expect(cassette.stock).toBe(0);
      expect(isFormatInStock(cassette)).toBe(false);
    });

    it('includes Digital alongside CD/Vinyl/Cassette when a release has downloadable audio-vault/masters/ tracks', () => {
      const catalog = buildNexusRadioCatalog({
        bands: [
          {
            id: 'band-ve',
            band_name: 'Virulent Excision',
            micro_genres: ['Brutal Death Metal'],
            is_verified: true,
          },
        ],
        releases: [
          {
            id: 'bf6f47db-f8e7-4b98-bcae-4162c904bae5',
            band_id: 'band-ve',
            title: 'Heinous Interstellar Malformations',
            formats: {
              cd: { warehouse_qty: 25 },
              meta: { retailPrice: 10, wholesalePrice: 5, pressingRunTotal: 300 },
              vinyl: {
                variants: [{ id: 'v1', qty: 0, name: 'Pitch Black Wax', pressingLabel: '1st Pressing' }],
                warehouse_qty: 0,
              },
              cassette: { warehouse_qty: 0 },
            },
            tracks: [
              {
                id: 't1',
                title: 'Symbiotic Voracity',
                duration: '4:04',
                audioUrl:
                  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/masters/Heinous%20Interstellar%20Malformations/01.mp3',
              },
            ],
          },
        ],
        musicTracks: [],
        vaultRootFiles: [],
      });

      expect(catalog.tracks).toHaveLength(1);
      const track = catalog.tracks[0];
      const options = getTrackFormatOptions(track);
      expect(options.map((f) => f.format)).toEqual(['Digital', 'CD', 'Vinyl', 'Cassette']);

      const digital = options[0];
      expect(digital.price).toBe(10);
      expect(digital.stock).toBeNull();
      expect(digital.shipping_class).toBe('digital');
      expect(isFormatInStock(digital)).toBe(true);

      expect(options.find((f) => f.format === 'CD')?.stock).toBe(25);
      expect(options.find((f) => f.format === 'Vinyl')?.label).toBe('Pitch Black Wax');
      expect(isFormatInStock(options.find((f) => f.format === 'Vinyl'))).toBe(false);
      expect(isFormatInStock(options.find((f) => f.format === 'Cassette'))).toBe(false);
    });

    it('respects formats.digital.enabled === false, supports enabled:true without vault masters, and avoids inventing a price on unpriced releases', () => {
      // Explicitly disabled Digital stays excluded even when audio-vault masters exist
      const disabledMeta = extractReleaseCommerceMetadata(
        {
          id: 'rel-disabled-dig',
          formats: {
            digital: { enabled: false, price: 8 },
            cd: { price: 14, warehouse_qty: 10 },
          },
        },
        undefined,
        { hasVaultMasters: true }
      );
      expect(disabledMeta.purchasableFormats.map((f) => f.format)).toEqual(['CD']);

      // Explicit enabled Digital is included alongside physical formats even without vault masters
      const enabledMeta = extractReleaseCommerceMetadata(
        {
          id: 'rel-enabled-dig',
          formats: {
            digital: { enabled: true, price: 7, label: 'FLAC / MP3' },
            meta: {
              retailPrice: 15,
              variants: [
                { id: 'cd-1', format: 'CD', label: 'Digipak', price: 15, stock: 5, shipping_class: 'standard', enabled: true },
              ],
            },
          },
        },
        undefined,
        { hasVaultMasters: false }
      );
      expect(enabledMeta.purchasableFormats.map((f) => f.format)).toEqual(['Digital', 'CD']);
      expect(enabledMeta.purchasableFormats[0].price).toBe(7);
      expect(enabledMeta.purchasableFormats[0].label).toBe('FLAC / MP3');

      // Release with vault masters but zero price anywhere does NOT invent a fake $10 Digital option
      const unpricedMeta = extractReleaseCommerceMetadata(
        {
          id: 'f631cf6a-2b30-43fc-82f7-4084301da692',
          formats: {},
        },
        undefined,
        { hasVaultMasters: true }
      );
      expect(unpricedMeta.purchasableFormats).toHaveLength(0);
      expect(unpricedMeta.price).toBeUndefined();
      expect(unpricedMeta.isForSale).toBe(false);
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
        scope: 'release',
        label: 'Buy Release · From $8',
        price: 8,
      });

      expect(
        resolveNexusPurchaseAction({
          ...base,
          trackPrice: 2,
          releasePrice: 10,
          purchasableFormats: [
            { id: 'cd', format: 'CD', price: 10, stock: 25, scope: 'release' },
          ],
        })
      ).toMatchObject({
        kind: 'in_app_buy',
        scope: 'track',
        label: 'Buy Track $2',
        price: 2,
        hasMultipleFormats: true,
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

    it('renders Buy Release · From $X, hides release-level price on queue rows, shows explicit trackPrice, and renders All Bands dropdown', () => {
      const theme = getRoleAccentTheme('band', 'social');
      const releaseOnlyTrack: NexusRadioTrack = {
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
        price: 10,
        releasePrice: 10,
        isForSale: true,
        stripeEnabled: true,
        purchasableFormats: [
          { id: 'cd', format: 'CD', price: 10, stock: 25, scope: 'release' },
          { id: 'vinyl', format: 'Vinyl', label: 'Pitch Black Wax', price: 10, stock: 0, scope: 'release' },
        ],
      };
      const pricedSingleTrack: NexusRadioTrack = {
        id: 't2',
        title: 'Extermination Protocol',
        bandName: 'Virulent Excision',
        bandId: 'band-ve',
        releaseTitle: 'Single',
        releaseId: 'rel-single',
        durationSec: 195,
        genreKey: 'Brutal Death Metal',
        artworkUrl: '',
        audioUrl: 'https://example.com/single.mp3',
        verified: true,
        price: 2,
        trackPrice: 2,
        isForSale: true,
        stripeEnabled: true,
      };
      const otherBandTrack: NexusRadioTrack = {
        id: 't3',
        title: 'Rotting Abyss',
        bandName: 'Cryptic Rot',
        bandId: 'band-cr',
        releaseTitle: 'Tomb Demo',
        releaseId: 'rel-cr',
        durationSec: 200,
        genreKey: 'Death Metal',
        artworkUrl: '',
        audioUrl: 'https://example.com/cr.mp3',
        verified: false,
      };

      const options = getTrackFormatOptions(releaseOnlyTrack);
      expect(options).toHaveLength(2);
      expect(options[0].format).toBe('CD');
      expect(options[1].label).toBe('Pitch Black Wax');

      const html = renderToStaticMarkup(
        <NexusRadioPanel
          theme={theme}
          tracks={[releaseOnlyTrack, pricedSingleTrack, otherBandTrack]}
          currentIndex={0}
          currentTrack={releaseOnlyTrack}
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
      expect(html).toContain('Buy Release · From $10');
      // Release-only track shows subtle bag icon instead of stamping "$10" in the queue
      expect(html).toContain('data-queue-release-available="true"');
      // Explicit single-track price shows "$2" in the queue
      expect(html).toContain('data-queue-track-price="true"');
      expect(html).toContain('>$2<');
      // Band filter dropdown lists All Bands (3) and per-band counts
      expect(html).toContain('data-nexus-band-filter="true"');
      expect(html).toContain('All Bands (3)');
      expect(html).toContain('Virulent Excision (2)');
      expect(html).toContain('Cryptic Rot (1)');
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
