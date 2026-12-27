import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_CLIP_GENRE_TAGS,
  MAX_CLIP_TAG_LENGTH,
  PRESET_CLIP_GENRE_TAGS,
  UploadClipModal,
  addClipGenreTag,
  normalizeClipGenreTag,
  parseClipGenreTags,
  removeClipGenreTag,
  resolveUploadClipWorkspaceAccent,
  resolveUrlMediaPreview,
  togglePresetClipGenreTag,
} from '../components/social/modals/UploadClipModal';

const baseModalProps = {
  showUploadClipModal: true,
  setShowUploadClipModal: vi.fn(),
  newClipVideoUrl: '',
  setNewClipVideoUrl: vi.fn(),
  selectedClipFile: null,
  setSelectedClipFile: vi.fn(),
  newClipCaption: '',
  setNewClipCaption: vi.fn(),
  newClipSongTitle: '',
  setNewClipSongTitle: vi.fn(),
  newClipBandName: '',
  setNewClipBandName: vi.fn(),
  newClipTags: 'SLAM, LIVE',
  setNewClipTags: vi.fn(),
  setClips: vi.fn(),
  portalRole: 'industry_pro',
  userProfile: {
    id: 'u-composer-1',
    full_name: 'Alex Rivera',
    console_handle: 'bdmCEO',
    active_workspace: 'industry_pro',
  },
};

describe('Reel Composer UI upgrade (offline)', () => {
  describe('(a) Hybrid custom genre tag normalization, deduplication, cap & preset toggles', () => {
    it('normalizes tags by stripping leading #, trimming whitespace, uppercasing, and capping at 24 chars', () => {
      expect(normalizeClipGenreTag('  ###slam   death  ')).toBe('SLAM DEATH');
      expect(normalizeClipGenreTag('#goregrind')).toBe('GOREGRIND');
      expect(normalizeClipGenreTag('   ')).toBe('');

      const longTag = normalizeClipGenreTag('#ultra technical brutal slamming death metal');
      expect(longTag.length).toBeLessThanOrEqual(MAX_CLIP_TAG_LENGTH);
      expect(longTag).toBe('ULTRA TECHNICAL BRUTAL S');
    });

    it('deduplicates tags case-insensitively and caps total tags at 8', () => {
      const parsed = parseClipGenreTags(
        '#slam, SLAM, goregrind, #GoreGrind, deathcore, brutal death, hardcore, beatdown, tech death, black metal, war metal, grindcore'
      );
      expect(parsed).toHaveLength(MAX_CLIP_GENRE_TAGS);
      expect(parsed).toEqual([
        'SLAM',
        'GOREGRIND',
        'DEATHCORE',
        'BRUTAL DEATH',
        'HARDCORE',
        'BEATDOWN',
        'TECH DEATH',
        'BLACK METAL',
      ]);

      // Adding a 9th unique tag hits the cap cleanly
      const attempt = addClipGenreTag(parsed, '#war metal');
      expect(attempt.tags).toHaveLength(MAX_CLIP_GENRE_TAGS);
      expect(attempt.added).toEqual([]);
      expect(attempt.limitReached).toBe(true);

      // Removing a tag makes room to add another
      const afterRemove = removeClipGenreTag(parsed, 'slam');
      expect(afterRemove).toHaveLength(7);
      expect(afterRemove).not.toContain('SLAM');

      const added = addClipGenreTag(afterRemove, '  #war metal ');
      expect(added.tags).toHaveLength(8);
      expect(added.added).toEqual(['WAR METAL']);
      expect(added.limitReached).toBe(false);
    });

    it('toggles preset genre chips in and out and enforces the 8-tag cap', () => {
      const added = togglePresetClipGenreTag(['SLAM'], 'GOREGRIND');
      expect(added.active).toBe(true);
      expect(added.tags).toEqual(['SLAM', 'GOREGRIND']);

      const removed = togglePresetClipGenreTag(added.tags, 'goregrind');
      expect(removed.active).toBe(false);
      expect(removed.tags).toEqual(['SLAM']);

      const full = PRESET_CLIP_GENRE_TAGS.slice(0, MAX_CLIP_GENRE_TAGS);
      const blocked = togglePresetClipGenreTag(full, 'BREAKDOWN');
      expect(blocked.active).toBe(false);
      expect(blocked.limitReached).toBe(true);
      expect(blocked.tags).toHaveLength(MAX_CLIP_GENRE_TAGS);
    });
  });

  describe('(b) Upload File | Paste URL 2-tab switcher & custom cover picker', () => {
    it('renders the dashed dropzone in Upload File mode and omits the Paste URL panel', () => {
      const html = renderToStaticMarkup(
        <UploadClipModal {...baseModalProps} initialMediaSourceMode="file" />
      );

      expect(html).toContain('data-testid="media-source-switcher"');
      expect(html).toContain('>Upload File<');
      expect(html).toContain('>Paste URL<');
      expect(html).toContain('data-testid="upload-file-dropzone"');
      expect(html).toContain('MP4, MOV, or WEBM up to 50MB');
      expect(html).not.toContain('data-testid="paste-url-input"');

      // Lightweight optional cover picker
      expect(html).toContain('data-testid="custom-cover-picker"');
      expect(html).toContain('Upload custom cover');
    });

    it('renders the Paste URL input and live YouTube thumbnail preview when a valid URL is entered', () => {
      const ytUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
      const previewInfo = resolveUrlMediaPreview(ytUrl);
      expect(previewInfo.isValid).toBe(true);
      expect(previewInfo.kind).toBe('youtube');
      expect(previewInfo.youtubeId).toBe('dQw4w9WgXcQ');
      expect(previewInfo.thumbnailUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

      const html = renderToStaticMarkup(
        <UploadClipModal
          {...baseModalProps}
          initialMediaSourceMode="url"
          newClipVideoUrl={ytUrl}
        />
      );

      expect(html).toContain('data-testid="paste-url-input"');
      expect(html).toContain('data-testid="url-thumbnail-preview"');
      expect(html).toContain('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
      expect(html).toContain('YouTube Preview');
      expect(html).not.toContain('data-testid="upload-file-dropzone"');
    });
  });

  describe('(c) Header cleanup, Obsidian toggle switch, hybrid tag UI & sticky workspace footer', () => {
    it('renders POST CLIP header, compact @handle pill, shortened labels, Obsidian toggle switch, and workspace-accented sticky footer', () => {
      const html = renderToStaticMarkup(<UploadClipModal {...baseModalProps} />);

      // Shortened header & compact @handle pill
      expect(html).toContain('data-testid="upload-clip-header"');
      expect(html).toContain('POST CLIP');
      expect(html).not.toContain('New Reel Clip Studio');
      expect(html).toContain('data-testid="upload-clip-author-pill"');
      expect(html).toContain('@bdmCEO');

      // Shortened single-line side-by-side labels
      expect(html).toContain('GENRE TAGS');
      expect(html).toContain('Tap to toggle');
      expect(html).not.toContain('GENRE TAGS (COMMA SEPARATED)');
      expect(html).toContain('PIN TO CLIP');
      expect(html).not.toContain('PIN SHOW OR MERCH TO CLIP');

      // Hybrid tag chips, counter, input, Add button & horizontal preset strip
      expect(html).toContain('data-testid="genre-tag-counter"');
      expect(html).toContain('2/8');
      expect(html).toContain('data-testid="active-genre-tag-chip"');
      expect(html).toContain('#SLAM');
      expect(html).toContain('#LIVE');
      expect(html).toContain('data-testid="custom-genre-tag-input"');
      expect(html).toContain('data-testid="add-genre-tag-btn"');
      expect(html).toContain('data-testid="preset-genre-chips"');
      expect(html).toContain('overflow-x-auto');

      // Sleek Obsidian toggle switch (no white square checkbox) + single-line Fast publish
      expect(html).toContain('data-testid="clip-bg-upload-toggle"');
      expect(html).toContain('role="switch"');
      expect(html).toContain('aria-checked="false"');
      expect(html).not.toContain('type="checkbox"');
      expect(html).toContain('Fast publish');

      // Sticky footer with workspace-accented CTA (no loud cyan-to-purple gradient)
      expect(html).toContain('data-testid="upload-clip-sticky-footer"');
      expect(html).toContain('sticky bottom-0');
      expect(html).toContain('data-testid="post-reel-clip-btn"');
      expect(html).toContain('POST REEL CLIP');
      expect(html).toContain('bg-purple-700');
      expect(html).not.toContain('from-[#00ffcc] to-purple-600');
    });

    it('adapts sticky footer CTA accent across canonical workspaces', () => {
      expect(resolveUploadClipWorkspaceAccent('band').ctaButton).toContain('bg-[#39ff14]');
      expect(resolveUploadClipWorkspaceAccent('label').ctaButton).toContain('bg-orange-500');
      expect(resolveUploadClipWorkspaceAccent('promoter').ctaButton).toContain('bg-amber-500');
      expect(resolveUploadClipWorkspaceAccent('creative').ctaButton).toContain('bg-pink-600');
      expect(resolveUploadClipWorkspaceAccent('fan').ctaButton).toContain('bg-cyan-500');
      expect(resolveUploadClipWorkspaceAccent('industry_pro').ctaButton).toContain('bg-purple-700');

      const bandHtml = renderToStaticMarkup(
        <UploadClipModal
          {...baseModalProps}
          portalRole="band"
          activeBand={{ id: 'band-1', name: 'Virulent Excision' }}
          userProfile={{ id: 'u-1', active_workspace: 'band' }}
        />
      );
      expect(bandHtml).toContain('bg-[#39ff14]');
      expect(bandHtml).toContain('Virulent Excision');
    });
  });
});
