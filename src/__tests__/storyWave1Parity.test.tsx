import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_STORY_PRESET_BG,
  DEFAULT_STORY_TEXT_STYLE,
  getStoryEmojiStickerFontSizeCss,
  getStoryFilterClass,
  getStoryProportionalFontSizeCss,
  getStoryTextInlineColor,
  getStoryTextStyleClasses,
  normalizeStoryPresetBg,
  normalizeStoryTextAlign,
  normalizeStoryTextStyle,
  resolveStickerPlacement,
  serializeStoryStickers,
  STORY_CREATOR_TEXT_STYLES,
  validateStoryHttpUrl,
} from '../components/social/utils/storyStyleUtils';
import {
  isGenuineActiveStory,
  normalizeStory,
} from '../components/social/utils/storiesPersistenceService';

describe('Wave 1 Story Creator & Viewer Truth & Parity', () => {
  it('maps all 5 creator text styles + legacy metal/cyber consistently without forcing cyan on neon', () => {
    const expectedIds = ['neon', 'bold', 'subtle', 'gothic', 'sticker_tag', 'metal', 'cyber'];
    for (const id of expectedIds) {
      expect(normalizeStoryTextStyle(id)).toBe(id);
      const cls = getStoryTextStyleClasses(id);
      expect(cls.length).toBeGreaterThan(0);
      expect(cls).not.toContain('font-sans');
    }

    // Neon must honor the user's selected color rather than forcing text-cyan-300
    expect(getStoryTextStyleClasses('neon')).not.toContain('text-cyan-300');
    expect(getStoryTextStyleClasses('neon')).toContain('border-current');
    expect(getStoryTextInlineColor('neon', '#f43f5e')).toBe('#f43f5e');

    // Yellow sticker_tag switches default white to readable dark ink
    expect(getStoryTextInlineColor('sticker_tag', '#ffffff')).toBe('#111111');
    expect(getStoryTextInlineColor('sticker_tag', '#123456')).toBe('#123456');

    // Default style is a valid creator option (not legacy 'metal')
    expect(STORY_CREATOR_TEXT_STYLES.map((s) => s.id)).toContain(DEFAULT_STORY_TEXT_STYLE);
    expect(DEFAULT_STORY_TEXT_STYLE).not.toBe('metal');

    // Proportional sizing uses cqw relative to 240px baseline
    expect(getStoryProportionalFontSizeCss(16)).toBe('6.67cqw');
    expect(getStoryProportionalFontSizeCss(24)).toBe('10.00cqw');
    expect(getStoryEmojiStickerFontSizeCss()).toBe('10cqw');
    expect(getStoryFilterClass('vhs')).toContain('contrast-125');
  });

  it('normalizes and preserves textAlign and presetBg cleanly, including preset-only stories', () => {
    expect(normalizeStoryTextAlign('left')).toBe('left');
    expect(normalizeStoryTextAlign('right')).toBe('right');
    expect(normalizeStoryTextAlign('invalid')).toBe('center');

    expect(normalizeStoryPresetBg(DEFAULT_STORY_PRESET_BG)).toBe(DEFAULT_STORY_PRESET_BG);
    expect(normalizeStoryPresetBg('javascript:alert(1)')).toBeUndefined();

    const nowIso = new Date().toISOString();
    const rawPresetStory = {
      id: 'story_wave1_preset',
      name: 'Devourment',
      textOverlay: 'LIVE TONIGHT',
      textStyle: 'gothic',
      textAlign: 'left',
      presetBg: DEFAULT_STORY_PRESET_BG,
      created_at: nowIso,
      timestamp: nowIso,
    };

    expect(isGenuineActiveStory(rawPresetStory)).toBe(true);

    const normalized = normalizeStory(rawPresetStory);
    expect(normalized.textStyle).toBe('gothic');
    expect(normalized.textAlign).toBe('left');
    expect(normalized.presetBg).toBe(DEFAULT_STORY_PRESET_BG);
    expect(normalized.interactiveData?.textAlign).toBe('left');
    expect(normalized.interactiveData?.presetBg).toBe(DEFAULT_STORY_PRESET_BG);

    // Fallback when fields live only inside DB interactive_data column
    const fromDb = normalizeStory({
      id: 'story_wave1_db',
      username: 'Cryptopsy',
      preset_only: true,
      interactive_data: {
        textAlign: 'right',
        presetBg: DEFAULT_STORY_PRESET_BG,
      },
      created_at: nowIso,
    });
    expect(isGenuineActiveStory(fromDb)).toBe(true);
    expect(fromDb.textAlign).toBe('right');
    expect(fromDb.presetBg).toBe(DEFAULT_STORY_PRESET_BG);
    expect(fromDb.textStyle).toBe(DEFAULT_STORY_TEXT_STYLE);
  });

  it('validates http(s) URLs strictly for media and Bandcamp links', () => {
    expect(validateStoryHttpUrl('').valid).toBe(true);
    expect(validateStoryHttpUrl('https://example.com/photo.jpg', 'Image URL').valid).toBe(true);
    expect(validateStoryHttpUrl('http://example.com/clip.mp4', 'Video URL').valid).toBe(true);

    expect(validateStoryHttpUrl('javascript:alert(1)', 'Image URL').valid).toBe(false);
    expect(validateStoryHttpUrl('data:image/png;base64,abc', 'Image URL').valid).toBe(false);
    expect(validateStoryHttpUrl('not-a-url', 'Bandcamp URL').valid).toBe(false);
    expect(validateStoryHttpUrl('ftp://example.com/file.mp4', 'Video URL').valid).toBe(false);
  });

  it('preserves per-sticker x, y, and scale instead of clobbering with global story values', () => {
    const bandcampSticker = {
      id: 'bc_1',
      type: 'bandcamp',
      trackTitle: 'Babykiller',
      x: 22,
      y: 74,
      scale: 0.85,
    };
    const globalFallback = { x: 50, y: 30, scale: 1.8 };

    expect(resolveStickerPlacement(bandcampSticker, globalFallback)).toEqual({
      x: 22,
      y: 74,
      scale: 0.85,
    });

    // Legacy string stickers fall back cleanly
    expect(resolveStickerPlacement('🔥 PIT LORD', globalFallback)).toEqual(globalFallback);

    const serialized = serializeStoryStickers([bandcampSticker, '🤘 SLAM SQUAD'], globalFallback);
    expect(serialized[0].x).toBe(22);
    expect(serialized[0].y).toBe(74);
    expect(serialized[0].scale).toBe(0.85);
    expect(serialized[1]).toMatchObject({
      type: 'emoji',
      emoji: '🤘 SLAM SQUAD',
      x: 50,
      y: 30,
      scale: 1.8,
    });
  });

  it('renders 3-tab media switcher, clears uploaded file on URL/preset changes, removes foley placeholders, and guards AnimatePresence', async () => {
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
    const { UploadStoryModal } = await import('../components/social/modals/UploadStoryModal');
    const noop = () => {};
    const html = renderToStaticMarkup(
      <UploadStoryModal
        showUploadStoryModal={true}
        setShowUploadStoryModal={noop}
        newStoryImage=""
        setNewStoryImage={noop}
        newStoryVideo=""
        setNewStoryVideo={noop}
        newStoryMusic=""
        setNewStoryMusic={noop}
        newStoryCaption=""
        setNewStoryCaption={noop}
        newStoryTextOverlay="SLAM FEST"
        setNewStoryTextOverlay={noop}
        newStoryTextStyle="neon"
        setNewStoryTextStyle={noop}
        newStoryTextColorHex="#f43f5e"
        setNewStoryTextColorHex={noop}
        newStoryTextSize={16}
        setNewStoryTextSize={noop}
        newStoryTextX={50}
        setNewStoryTextX={noop}
        newStoryTextY={50}
        setNewStoryTextY={noop}
        newStoryBorder="none"
        setNewStoryBorder={noop}
        newStoryStickers={[]}
        setNewStoryStickers={noop as any}
        selectedStorySticker=""
        setSelectedStorySticker={noop}
        newStoryStickerScale={1}
        setNewStoryStickerScale={noop}
        newStoryStickerX={50}
        setNewStoryStickerX={noop}
        newStoryStickerY={30}
        setNewStoryStickerY={noop}
        setStories={noop as any}
      />
    );

    expect(html).toContain('Upload File');
    expect(html).toContain('Image URL');
    expect(html).toContain('Video URL');
    expect(html).toContain('font-size:6.67cqw');
    expect(html).toContain('color:#f43f5e');

    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/UploadStoryModal.tsx'),
      'utf8'
    );
    expect(modalSource).not.toContain('actions.google.com/sounds');
    expect(modalSource).not.toContain('if (!showUploadStoryModal) return null;');
    expect(modalSource).toContain('Preview unavailable offline');
    expect(modalSource).toContain('playsInline');
    expect(modalSource).toContain('clearSelectedFile();');

    const viewerSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/StoryViewerModal.tsx'),
      'utf8'
    );
    expect(viewerSource).not.toContain('text-cyan-300 drop-shadow-[0_0_15px_rgba(0,255,255,0.9)]');
    expect(viewerSource).toContain('resolveStickerPlacement');
    expect(viewerSource).toContain('getStoryTextStyleClasses');
    expect(viewerSource).toContain('getStoryProportionalFontSizeCss');
    expect(viewerSource).toContain('activePresetBg');
    expect(viewerSource).toContain('onError={() => setMediaLoadError(true)}');
  });
});
