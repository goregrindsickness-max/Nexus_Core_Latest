import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  computeStoryDragPosition,
  DEFAULT_STORY_TEXT_EFFECTS,
  getContrastingInkColor,
  getStoryFilterClass,
  getStoryPresetColorSwatches,
  getStoryTextEffectStyles,
  normalizeStoryHexColor,
  normalizeStoryTextEffects,
  normalizeStoryTextStyle,
  resolveStickerPlacement,
  serializeStoryStickers,
  STORY_CREATOR_TEXT_STYLES,
  STORY_FILTER_OPTIONS,
} from '../components/social/utils/storyStyleUtils';
import { normalizeStory } from '../components/social/utils/storiesPersistenceService';
import { StickerPlayer } from '../components/stories/StickerPlayer';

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
    newStoryMusic: 'Soundcheck',
    setNewStoryMusic: noop,
    newStoryCaption: '',
    setNewStoryCaption: noop,
    newStoryTextOverlay: 'LIVE IN THE PIT',
    setNewStoryTextOverlay: noop,
    newStoryTextStyle: 'flyer_condensed',
    setNewStoryTextStyle: noop,
    newStoryTextColorHex: '#39ff14',
    setNewStoryTextColorHex: noop,
    newStoryTextSize: 20,
    setNewStoryTextSize: noop,
    newStoryTextX: 50,
    setNewStoryTextX: noop,
    newStoryTextY: 48,
    setNewStoryTextY: noop,
    newStoryBorder: 'none',
    setNewStoryBorder: noop,
    newStoryStickers: [
      {
        id: 'bc_wave3_1',
        type: 'bandcamp',
        trackTitle: 'Babykiller',
        artistName: 'DEVOURMENT',
        bandcampUrl: 'https://devourment.bandcamp.com',
        variant: 'merch_badge',
        x: 42,
        y: 68,
        scale: 1,
      },
      {
        id: 'emoji_wave3_1',
        type: 'emoji',
        emoji: '🔥 PIT LORD',
        x: 65,
        y: 28,
        scale: 1.1,
      },
    ],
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

describe('Wave 3 Story Creator & Viewer: Canvas Dragging, Merged Audio/Bandcamp & Expanded Tools', () => {
  it('merges Sound & Bandcamp into one Audio workflow with honest offline preview state', () => {
    // StickerPlayer with no audioUrl shows honest offline indicator and no fake equalizer bars
    const offlineStickerHtml = renderToStaticMarkup(
      <StickerPlayer
        trackTitle="Rough Mix"
        artistName="CRYPTIC SLAM"
        bandcampUrl="https://example.bandcamp.com"
        variant="merch_badge"
      />
    );
    expect(offlineStickerHtml).toContain('Preview unavailable offline');
    expect(offlineStickerHtml).not.toContain('animate-ping');

    // Vinyl & Cassette variants also display honest offline status
    const vinylHtml = renderToStaticMarkup(
      <StickerPlayer trackTitle="Demo 94" artistName="GORE" variant="vinyl_sleeve" />
    );
    const cassetteHtml = renderToStaticMarkup(
      <StickerPlayer trackTitle="Demo 94" artistName="GORE" variant="cassette_jcard" />
    );
    expect(vinylHtml).toContain('Preview unavailable offline');
    expect(cassetteHtml).toContain('Preview unavailable offline');

    // UploadStoryModal AUDIO tab merges Track / Bandcamp Embed, Saved/Recent Tracks, and Note / Vibe Tag
    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/UploadStoryModal.tsx'),
      'utf8'
    );
    expect(modalSource).toContain('Track / Bandcamp Embed');
    expect(modalSource).toContain('SAVED / RECENT TRACKS');
    expect(modalSource).toContain('Note / Vibe Tag (Optional)');
    expect(modalSource).toContain('Preview unavailable offline');
    expect(modalSource).toContain('ATTACH TRACK CARD TO CANVAS');
    expect(modalSource).not.toContain('stickerCategory');
  });

  it('computes pointer drag coordinates with center snap guides, safe-zone flags, and serialization parity', async () => {
    const stageRect = { left: 100, top: 50, width: 240, height: 426 };

    // Near center X (51%) and center Y (49%) should snap cleanly to 50/50
    const snapped = computeStoryDragPosition(100 + 240 * 0.51, 50 + 426 * 0.49, stageRect);
    expect(snapped.x).toBe(50);
    expect(snapped.y).toBe(50);
    expect(snapped.snappedCenterX).toBe(true);
    expect(snapped.snappedCenterY).toBe(true);
    expect(snapped.inTopUnsafeZone).toBe(false);
    expect(snapped.inBottomUnsafeZone).toBe(false);

    // Dragging into top header chrome triggers top safe-zone warning
    const topEdge = computeStoryDragPosition(100 + 240 * 0.25, 50 + 426 * 0.09, stageRect);
    expect(topEdge.x).toBe(25);
    expect(topEdge.y).toBe(9);
    expect(topEdge.inTopUnsafeZone).toBe(true);
    expect(topEdge.inBottomUnsafeZone).toBe(false);

    // Dragging into bottom reply chrome triggers bottom safe-zone warning
    const bottomEdge = computeStoryDragPosition(100 + 240 * 0.72, 50 + 426 * 0.88, stageRect);
    expect(bottomEdge.x).toBe(72);
    expect(bottomEdge.y).toBe(88);
    expect(bottomEdge.inBottomUnsafeZone).toBe(true);

    // Coordinates clamp safely inside canvas bounds
    const clamped = computeStoryDragPosition(0, 9999, stageRect);
    expect(clamped.x).toBe(6);
    expect(clamped.y).toBe(94);

    // Dragged Bandcamp + emoji stickers preserve per-sticker coordinates through serialization & viewer placement
    const draggedStickers = [
      { id: 'bc_1', type: 'bandcamp', trackTitle: 'Track A', x: 34, y: 71, scale: 0.9 },
      { id: 'em_1', type: 'emoji', emoji: '🤘 SLAM', x: 76, y: 24, scale: 1.2 },
    ];
    const serialized = serializeStoryStickers(draggedStickers, { x: 50, y: 50, scale: 1 });
    expect(resolveStickerPlacement(serialized[0], { x: 50, y: 50, scale: 1 })).toEqual({
      x: 34,
      y: 71,
      scale: 0.9,
    });
    expect(resolveStickerPlacement(serialized[1], { x: 50, y: 50, scale: 1 })).toEqual({
      x: 76,
      y: 24,
      scale: 1.2,
    });

    // Creator markup wires touch-action:none on draggable layers + collapsible Fine tune disclosure
    stubAudioForNode();
    const { UploadStoryModal } = await import('../components/social/modals/UploadStoryModal');
    const html = renderToStaticMarkup(
      <UploadStoryModal {...baseModalProps()} portalRole="band" activeWorkspace="band" />
    );

    expect(html).toContain('data-story-canvas-stage="true"');
    expect(html).toContain('data-story-draggable="text"');
    expect(html).toContain('data-story-draggable="bandcamp"');
    expect(html).toContain('data-story-draggable="sticker"');
    expect(html).toContain('touch-action:none');
    expect(html).toContain('<details');
    expect(html).toContain('Fine tune');
    expect(html).toContain('aria-label="Text horizontal position"');
    expect(html).toContain('aria-label="Text vertical position"');
  });

  it('normalizes expanded fonts, custom hex/contrast colors, and stackable effects across creator, persistence, and viewer', async () => {
    // 10 curated creator presets + legacy aliases
    const creatorIds = STORY_CREATOR_TEXT_STYLES.map((s) => s.id);
    for (const expectedId of [
      'bold',
      'neon',
      'subtle',
      'gothic',
      'sticker_tag',
      'flyer_condensed',
      'stencil_grind',
      'clean_modern',
      'zine_mono',
      'neon_outline',
    ]) {
      expect(creatorIds).toContain(expectedId);
      expect(normalizeStoryTextStyle(expectedId)).toBe(expectedId);
    }

    // Expanded filter list includes xerox & crimson
    const filterIds = STORY_FILTER_OPTIONS.map((f) => f.id);
    expect(filterIds).toContain('xerox');
    expect(filterIds).toContain('crimson');
    expect(getStoryFilterClass('xerox')).toContain('grayscale');
    expect(getStoryFilterClass('crimson')).toContain('sepia');

    // Hex normalization & readable contrast helpers
    expect(normalizeStoryHexColor('#ABC')).toBe('#aabbcc');
    expect(normalizeStoryHexColor('not-a-color', '#ffffff')).toBe('#ffffff');
    expect(getContrastingInkColor('#ffffff')).toBe('#111111');
    expect(getContrastingInkColor('#090a0f')).toBe('#ffffff');

    const swatches = getStoryPresetColorSwatches('#f97316');
    expect(swatches).toHaveLength(6);
    expect(swatches).toContain('#f97316');

    // Stackable text effects clamp safely and produce matching CSS specs
    const normalizedEffects = normalizeStoryTextEffects({
      backing: 'frosted',
      backingOpacity: 150, // clamps to 100
      backingBlur: 10,
      strokeWidth: 2,
      strokeColor: '#000',
      shadowOffset: 4,
      shadowColor: '#112233',
    });
    expect(normalizedEffects).toEqual({
      backing: 'frosted',
      backingOpacity: 100,
      backingBlur: 10,
      strokeWidth: 2,
      strokeColor: '#000000',
      shadowOffset: 4,
      shadowColor: '#112233',
    });

    const spec = getStoryTextEffectStyles('flyer_condensed', '#39ff14', normalizedEffects);
    expect(spec.className).toContain('rounded-xl');
    expect(spec.style.fontFamily).toContain('Oswald');
    expect(spec.style.backdropFilter).toBe('blur(10px)');
    expect(spec.style.textShadow).toContain('4px 4px 8px #112233');

    // Persistence round-trip preserves textEffects, textStyle, and normalized hex color
    const nowIso = new Date().toISOString();
    const persisted = normalizeStory({
      id: 'story_wave3_fx',
      name: 'Cryptopsy',
      textOverlay: 'NEW LP OUT NOW',
      textStyle: 'stencil_grind',
      textColorHex: '#F97316',
      textAlign: 'left',
      textEffects: normalizedEffects,
      created_at: nowIso,
    });
    expect(persisted.textStyle).toBe('stencil_grind');
    expect(persisted.textColorHex).toBe('#f97316');
    expect(persisted.textEffects).toEqual(normalizedEffects);
    expect(persisted.interactiveData?.textEffects).toEqual(normalizedEffects);

    // Fallback defaults when textEffects is omitted
    const legacy = normalizeStory({
      id: 'story_wave3_legacy',
      name: 'Immolation',
      image: 'https://example.com/a.jpg',
      created_at: nowIso,
    });
    expect(legacy.textEffects).toEqual(DEFAULT_STORY_TEXT_EFFECTS);

    // Creator renders custom color picker + stackable effects controls, and Viewer consumes getStoryTextEffectStyles
    stubAudioForNode();
    const { UploadStoryModal } = await import('../components/social/modals/UploadStoryModal');
    const html = renderToStaticMarkup(
      <UploadStoryModal {...baseModalProps()} portalRole="label" activeWorkspace="label" />
    );
    expect(html).toContain('type="color"');
    expect(html).toContain('aria-label="Custom text color"');
    expect(html).toContain('TEXT EFFECTS &amp; BACKING');
    expect(html).toContain('aria-label="Text outline width"');
    expect(html).toContain('aria-label="Text shadow offset"');

    const viewerSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/social/modals/StoryViewerModal.tsx'),
      'utf8'
    );
    expect(viewerSource).toContain('getStoryTextEffectStyles');
    expect(viewerSource).toContain('normalizeStoryTextEffects');
  });
});
