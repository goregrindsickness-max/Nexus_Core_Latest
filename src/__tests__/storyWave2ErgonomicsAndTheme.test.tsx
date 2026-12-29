import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OBSIDIAN_WORKSPACE_THEMES, ObsidianWorkspaceKey } from '../utils/obsidianWorkspaceTheme';
import { StoriesBar } from '../components/feed/StoriesBar';
import { publishStoryAuthoritative } from '../components/social/utils/storiesPersistenceService';
import * as supabaseModule from '../supabase';

const stubAudioForNode = () => {
  vi.stubGlobal(
    'Audio',
    class {
      preload = 'auto';
      src = '';
      pause() {}
      play() {
        return Promise.resolve();
      }
      addEventListener() {}
      removeEventListener() {}
    }
  );
};

const baseModalProps = () => {
  const noop = () => {};
  return {
    showUploadStoryModal: true,
    setShowUploadStoryModal: noop,
    newStoryImage: '',
    setNewStoryImage: noop,
    newStoryVideo: '',
    setNewStoryVideo: noop,
    newStoryMusic: '',
    setNewStoryMusic: noop,
    newStoryCaption: '',
    setNewStoryCaption: noop,
    newStoryTextOverlay: 'PIT CHECK',
    setNewStoryTextOverlay: noop,
    newStoryTextStyle: 'neon',
    setNewStoryTextStyle: noop,
    newStoryTextColorHex: '#ffffff',
    setNewStoryTextColorHex: noop,
    newStoryTextSize: 16,
    setNewStoryTextSize: noop,
    newStoryTextX: 50,
    setNewStoryTextX: noop,
    newStoryTextY: 50,
    setNewStoryTextY: noop,
    newStoryBorder: 'none',
    setNewStoryBorder: noop,
    newStoryStickers: [] as any[],
    setNewStoryStickers: noop as any,
    selectedStorySticker: '',
    setSelectedStorySticker: noop,
    newStoryStickerScale: 1,
    setNewStoryStickerScale: noop,
    newStoryStickerX: 50,
    setNewStoryStickerX: noop,
    newStoryStickerY: 30,
    setNewStoryStickerY: noop,
    setStories: noop as any,
  };
};

describe('Wave 2 Story Creator & Viewer Mobile Ergonomics & Canonical Workspace Accents', () => {
  it('applies canonical 6-workspace accents in UploadStoryModal and StoriesBar based on activeWorkspace / portalRole', async () => {
    stubAudioForNode();
    const { UploadStoryModal } = await import('../components/social/modals/UploadStoryModal');

    const workspaces: ObsidianWorkspaceKey[] = [
      'band',
      'label',
      'promoter',
      'creative',
      'fan',
      'industry_pro',
    ];

    for (const key of workspaces) {
      const expected = OBSIDIAN_WORKSPACE_THEMES[key];
      const modalHtml = renderToStaticMarkup(
        <UploadStoryModal
          {...baseModalProps()}
          portalRole={key}
          activeWorkspace={key}
        />
      );

      // Active CTA / subtab solid class, workspace text token, and slider accent hex
      expect(modalHtml).toContain(expected.ctaSolid);
      expect(modalHtml).toContain(expected.text);
      expect(modalHtml.toLowerCase()).toContain(`accent-color:${expected.hex.toLowerCase()}`);
      expect(modalHtml).not.toContain('#00ffcc');

      const barHtml = renderToStaticMarkup(
        <StoriesBar
          stories={[
            {
              id: `st_${key}`,
              name: `Artist ${key}`,
              image: 'https://example.com/pic.jpg',
            },
          ]}
          portalRole={key}
          activeWorkspace={key}
          onAddStory={() => {}}
          onSelectStory={() => {}}
        />
      );

      expect(barHtml).toContain(expected.badge);
      expect(barHtml).toContain(expected.border);
      expect(barHtml.toLowerCase()).toContain(expected.hex.toLowerCase());
      expect(barHtml).not.toContain('#00ffcc');
    }

    // Verify threading across SocialModalsOverlay, UniversalSocialFeed, FeedViewRouter, and StoryViewerModal
    const overlaySrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/SocialModalsOverlay.tsx'),
      'utf8'
    );
    expect(overlaySrc).toContain('portalRole={portalRole}');
    expect(overlaySrc).toContain('activeWorkspace={props.activeWorkspace || userProfile?.active_workspace}');

    const feedSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/UniversalSocialFeed.tsx'),
      'utf8'
    );
    expect(feedSrc).toContain('activeWorkspace={userProfile?.active_workspace}');

    const routerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/FeedViewRouter.tsx'),
      'utf8'
    );
    expect(routerSrc).toContain('activeWorkspace={userProfile?.active_workspace}');

    const viewerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/StoryViewerModal.tsx'),
      'utf8'
    );
    expect(viewerSrc).toContain('resolveObsidianWorkspaceTheme');
    expect(viewerSrc).not.toContain('bg-rose-600 hover:bg-rose-500');
    expect(viewerSrc).not.toContain('border-teal-400/60');
  });

  it('renders mobile-ergonomic TEXT tab with p-4 sm:p-6, POS X, POS Y, non-squished circular swatches, and compact 7-tab strip', async () => {
    stubAudioForNode();
    const { UploadStoryModal } = await import('../components/social/modals/UploadStoryModal');

    const html = renderToStaticMarkup(
      <UploadStoryModal
        {...baseModalProps()}
        portalRole="band"
        activeWorkspace="band"
      />
    );

    // Tighter horizontal padding on narrow viewports
    expect(html).toContain('p-4 sm:p-6');

    // Non-cramped font style + alignment layout and POS X / POS Y / TEXT SIZE sliders
    expect(html).toContain('grid-cols-1 sm:grid-cols-12');
    expect(html).toContain('FONT STYLE');
    expect(html).toContain('ALIGNMENT');
    expect(html).toContain('POS X');
    expect(html).toContain('POS Y');
    expect(html).toContain('TEXT SIZE');
    expect(html).toContain('aria-label="Text horizontal position"');
    expect(html).toContain('aria-label="Text vertical position"');

    // 6 crisp circular color swatches that never squish into ovals
    const swatchMatches = html.match(/w-7 h-7 rounded-full shrink-0/g) || [];
    expect(swatchMatches.length).toBe(6);

    // Compact 7-tab strip with right fade cue
    for (const label of ['TEXT', 'POLL/TAG', 'FX', 'AUDIO', 'STICKERS', 'AURA', 'BG']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('bg-gradient-to-l from-[#0b0c0f]');
  });

  it('wires header X and bottom Cancel to shared close handler and surfaces cloud insert failures', async () => {
    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/UploadStoryModal.tsx'),
      'utf8'
    );

    // Both X and Cancel call handleCloseModal (which calls resetStoryDraftState and closes the modal)
    const handleCloseMatches = modalSrc.match(/onClick=\{handleCloseModal\}/g) || [];
    expect(handleCloseMatches.length).toBeGreaterThanOrEqual(2);
    expect(modalSrc).toContain('aria-label="Close story studio"');
    expect(modalSrc).toContain('const handleCloseModal = () => {');
    expect(modalSrc).toContain('resetStoryDraftState();');
    expect(modalSrc).toContain('role="alert"');

    // Verify publishStoryAuthoritative throws when public.nexus_stories insert fails instead of pretending success
    const fakeFailingSupabase = {
      from: () => ({
        insert: async () => ({
          error: { message: 'row-level security policy violation' },
        }),
      }),
    };

    const supaSpy = vi.spyOn(supabaseModule, 'getSupabase').mockReturnValue(fakeFailingSupabase as any);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        publishStoryAuthoritative(
          {
            id: 'story_fail_test',
            profile_id: 'prof_123',
            name: 'Test Band',
            image: 'https://example.com/flyer.jpg',
          },
          null,
          { id: 'prof_123' }
        )
      ).rejects.toThrow(/Could not publish story to cloud/i);
    } finally {
      supaSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
