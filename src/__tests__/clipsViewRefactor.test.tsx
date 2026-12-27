import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipsView, resolveClipsWorkspaceAccent } from '../components/social/ClipsView';
import { SingleClipPlayerCard } from '../components/social/clips/SingleClipPlayerCard';
import type { ClipItem } from '../components/social/clips/clipsTypesAndData';
import { shouldHideSceneRadioForClips } from '../components/social/player/sceneRadioHelpers';
import { SceneRadioDock } from '../components/social/player/SceneRadioDock';
import { SceneRadioPlayer } from '../components/social/player/SceneRadioPlayer';
import { getRoleAccentTheme } from '../components/social/player/useSceneRadioPlayer';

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

const SAMPLE_YOUTUBE_CLIP: ClipItem = {
  id: 'clip-yt-1',
  creator: 'Virulent Excision',
  role: 'Band',
  caption: 'Live slam breakdown in Portland #SLAM #LIVE',
  title: 'Virulent Excision Live Breakdown',
  videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  avatar: '',
  audio: 'Virulent Excision - Symbiotic Voracity',
  likes: 42,
  comments: 7,
  reposts: 3,
  shares: 5,
  views: 310,
  hasLiked: false,
  tags: ['SLAM', 'LIVE'],
  breakdownDropSec: 8,
  pinnedAttachment: {
    type: 'show',
    id: 'show-1',
    title: 'Dante’s Portland — Sat Oct 18',
    subtitle: 'w/ Stabbing, Cordyceps',
    price: '$20',
    ctaLabel: 'RSVP / Tickets',
  },
};

describe('Clips view UI refactor & Scene Radio auto-hide (offline)', () => {
  const originalWindow = (globalThis as any).window;
  const originalLocalStorage = (globalThis as any).localStorage;
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMemoryStorage();
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).window = {
      localStorage: mockStorage,
      innerWidth: 375,
      innerHeight: 812,
      location: { search: '', href: 'http://localhost:3000/' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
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

  describe('(a) Top bar single-line tabs, workspace-accent underline & compact actions', () => {
    it('resolves canonical workspace accent underline classes across all 6 workspaces', () => {
      expect(resolveClipsWorkspaceAccent('band').key).toBe('band');
      expect(resolveClipsWorkspaceAccent('band').underline).toContain('bg-[#39ff14]');
      expect(resolveClipsWorkspaceAccent('label').underline).toContain('bg-orange-400');
      expect(resolveClipsWorkspaceAccent('promoter').underline).toContain('bg-amber-400');
      expect(resolveClipsWorkspaceAccent('creative').underline).toContain('bg-pink-400');
      expect(resolveClipsWorkspaceAccent('fan').underline).toContain('bg-cyan-400');
      expect(resolveClipsWorkspaceAccent('industry_pro').underline).toContain('bg-purple-400');
    });

    it('renders floating gradient header with single-line tabs, active underline, compact icons, and overflow menu', () => {
      const markup = renderToStaticMarkup(
        <ClipsView
          clips={[SAMPLE_YOUTUBE_CLIP]}
          portalRole="industry_pro"
          userProfile={{ id: 'u-1', active_workspace: 'industry_pro' }}
        />
      );

      // Floating dark gradient header without heavy boxed border wrapper
      expect(markup).toContain('data-testid="clips-top-bar"');
      expect(markup).toContain('bg-gradient-to-b from-black/80');
      expect(markup).not.toContain('border-[#00ffcc]/20 rounded-2xl');

      // Compact back icon button (no wide "Back" text pill)
      expect(markup).toContain('aria-label="Back to Feed"');
      expect(markup).not.toContain('<span>Back</span>');

      // Single-line For You / Following / Saved tabs with whitespace-nowrap shrink-0
      expect(markup).toContain('role="tablist"');
      expect(markup).toContain('>For You<');
      expect(markup).toContain('>Following<');
      expect(markup).toContain('>Saved<');
      expect(markup).toContain('whitespace-nowrap shrink-0');

      // Active tab workspace-accent underline
      expect(markup).toContain('aria-selected="true"');
      expect(markup).toContain('data-testid="clips-active-tab-underline"');
      expect(markup).toContain('data-workspace="industry_pro"');
      expect(markup).toContain('bg-purple-400');

      // Compact right-side controls: Upload (+), Grid toggle, and Overflow (⋯)
      expect(markup).toContain('aria-label="Upload New Clip"');
      expect(markup).toContain('aria-label="Switch to Grid Browser"');
      expect(markup).toContain('aria-label="More Clips Options"');
      expect(markup).not.toContain('title="Creator Clips Dashboard"');

      // Borderless reel stage
      expect(markup).toContain('data-testid="clips-reel-stage"');
      expect(markup).not.toContain('border-zinc-800/80');
    });
  });

  describe('(b) Ambient blurred backdrop, borderless 16:9 frame & frosted overlays', () => {
    const baseCardProps = {
      index: 0,
      isActive: true,
      isAdjacent: false,
      isMuted: true,
      playbackRate: 1,
      isBookmarked: false,
      isRsvped: false,
      isPinnedDismissed: false,
      onToggleDismissPinned: vi.fn(),
      resolvedAvatarUrl: '',
      defaultClips: [SAMPLE_YOUTUBE_CLIP],
      onToggleMute: vi.fn(),
      onForceMute: vi.fn(),
      onCyclePlaybackRate: vi.fn(),
      onToggleBookmark: vi.fn(),
      onOpenPinnedAttachment: vi.fn(),
      onSelectTagFilter: vi.fn(),
      onSelectAudioFilter: vi.fn(),
      handleLikeClip: vi.fn(),
      setActiveClipComments: vi.fn(),
      setActiveClipShare: vi.fn(),
      setActiveClipMetrics: vi.fn(),
      setClips: vi.fn(),
    };

    it('renders ambient blurred backdrop when thumbnail is present, with borderless 16:9 frame and frosted HUD/RSVP surfaces', () => {
      const html = renderToStaticMarkup(
        <SingleClipPlayerCard {...baseCardProps} clip={SAMPLE_YOUTUBE_CLIP} />
      );

      // Ambient blurred backdrop
      expect(html).toContain('data-testid="clip-ambient-backdrop"');
      expect(html).toContain('opacity-30 blur-3xl scale-125 pointer-events-none');
      expect(html).toContain('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

      // Borderless foreground 16:9 video frame with HUD anchored inside
      expect(html).toContain('data-testid="clip-video-frame"');
      expect(html).not.toContain('border-[#00ffcc]/20');
      expect(html).toContain('data-testid="clip-hud-pills"');
      expect(html).toContain('bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/10');
      expect(html).toContain('0:08');
      expect(html).toContain('Muted');

      // Frosted RSVP ticker
      expect(html).toContain('data-testid="clip-rsvp-ticker"');
      expect(html).toContain('bg-[#12141a]/85');
      expect(html).toContain('backdrop-blur-md border border-white/10');

      // Translucent right action rail circles
      expect(html).toContain('data-testid="clip-action-rail"');
      expect(html).toContain('bg-black/45');
      expect(html).not.toContain('border-zinc-700/80');
    });

    it('omits the ambient blurred backdrop when no thumbnail/poster/avatar URL is available', () => {
      const noThumbClip: ClipItem = {
        ...SAMPLE_YOUTUBE_CLIP,
        id: 'clip-no-thumb',
        videoUrl: 'https://cdn.example.com/live-cut.mp4',
        thumbnailUrl: '',
        avatar: '',
      };

      const html = renderToStaticMarkup(
        <SingleClipPlayerCard {...baseCardProps} clip={noThumbClip} resolvedAvatarUrl="" />
      );

      expect(html).not.toContain('data-testid="clip-ambient-backdrop"');
      // Non-YT clip shows playback speed pill (1x) in frosted HUD
      expect(html).toContain('1x');
    });
  });

  describe('(c) Scene Radio floating pill auto-hide in Clips & auto-restore on exit', () => {
    it('hides Scene Radio pill whenever Clips/Reels view is active and restores on other tabs', () => {
      expect(shouldHideSceneRadioForClips({ activeTab: 'social', socialSubTab: 'clips' })).toBe(true);
      expect(shouldHideSceneRadioForClips({ activeTab: 'social', socialSubTab: 'reels' })).toBe(true);
      expect(shouldHideSceneRadioForClips({ activeTab: 'clips', socialSubTab: null })).toBe(true);
      expect(
        shouldHideSceneRadioForClips({ activeTab: 'social', socialSubTab: 'feed', isClipsActive: true })
      ).toBe(true);

      // Restores automatically when navigating away from Clips
      expect(shouldHideSceneRadioForClips({ activeTab: 'social', socialSubTab: 'feed' })).toBe(false);
      expect(shouldHideSceneRadioForClips({ activeTab: 'social', socialSubTab: 'discover' })).toBe(false);
      expect(shouldHideSceneRadioForClips({ activeTab: 'band', socialSubTab: null })).toBe(false);
      expect(shouldHideSceneRadioForClips({ activeTab: 'shows', socialSubTab: null })).toBe(false);
    });

    it('suppresses SceneRadioDock markup when hiddenForClips is true and renders again when false', () => {
      const theme = getRoleAccentTheme('industry_pro', 'industry_pro');
      const dockProps = {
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
        currentTime: 10,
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

      const hiddenHtml = renderToStaticMarkup(
        <SceneRadioDock {...dockProps} hiddenForClips={true} />
      );
      expect(hiddenHtml).toBe('');

      const restoredHtml = renderToStaticMarkup(
        <SceneRadioDock {...dockProps} hiddenForClips={false} />
      );
      expect(restoredHtml).toContain('data-scene-radio-pill="true"');
    });

    it('suppresses floating pill in SceneRadioPlayer on socialSubTab="clips" while keeping audio hosts mounted, and restores on socialSubTab="feed"', () => {
      const clipsHtml = renderToStaticMarkup(
        <SceneRadioPlayer activeTab="social" socialSubTab="clips" showSceneRadio={true} />
      );
      expect(clipsHtml).toContain('data-nexus-radio-audio="true"');
      expect(clipsHtml).toContain('id="youtube-radio-player"');
      expect(clipsHtml).not.toContain('data-scene-radio-pill="true"');

      const feedHtml = renderToStaticMarkup(
        <SceneRadioPlayer activeTab="social" socialSubTab="feed" showSceneRadio={true} />
      );
      expect(feedHtml).toContain('data-nexus-radio-audio="true"');
      expect(feedHtml).toContain('id="youtube-radio-player"');
      expect(feedHtml).toContain('Scene Radio');
    });
  });
});
