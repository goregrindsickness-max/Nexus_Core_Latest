import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  PhotoPitFilterHeader,
  PHOTOPIT_WORKSPACE_ACCENT_HEX,
  getPhotoPitAccentClasses,
} from '../components/photopit/PhotoPitFilterHeader';
import { PhotoPitEmptyState } from '../components/photopit/PhotoPitEmptyState';

const ROOT = process.cwd();

describe('PhotoPitFilterHeader & PhotoPitEmptyState stateless extractions', () => {
  it('keeps both extracted modules stateless with no hooks or Supabase references', () => {
    const headerPath = path.join(ROOT, 'src/components/photopit/PhotoPitFilterHeader.tsx');
    const emptyPath = path.join(ROOT, 'src/components/photopit/PhotoPitEmptyState.tsx');

    for (const filePath of [headerPath, emptyPath]) {
      expect(fs.existsSync(filePath)).toBe(true);
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
      expect(src).not.toMatch(/getSupabase|supabase/i);
    }
  });

  it('wires PhotoPitFilterHeader and PhotoPitEmptyState into PhotoPitView.tsx', () => {
    const photoPitSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/social/PhotoPitView.tsx'),
      'utf8'
    );

    expect(photoPitSrc).toContain("import { PhotoPitFilterHeader } from '../photopit/PhotoPitFilterHeader';");
    expect(photoPitSrc).toContain("import { PhotoPitEmptyState } from '../photopit/PhotoPitEmptyState';");
    expect(photoPitSrc).toContain('<PhotoPitFilterHeader');
    expect(photoPitSrc).toContain('<PhotoPitEmptyState');
  });

  it('preserves all 6 canonical workspace accents', () => {
    expect(PHOTOPIT_WORKSPACE_ACCENT_HEX).toEqual({
      band: '#39ff14',
      promoter: '#facc15',
      label: '#f97316',
      creative: '#ec4899',
      fan_only: '#22d3ee',
      industry_pro: '#a855f7',
    });

    expect(getPhotoPitAccentClasses('band').accentHex).toBe('#39ff14');
    expect(getPhotoPitAccentClasses('promoter').accentHex).toBe('#facc15');
    expect(getPhotoPitAccentClasses('label').accentHex).toBe('#f97316');
    expect(getPhotoPitAccentClasses('creative').accentHex).toBe('#ec4899');
    expect(getPhotoPitAccentClasses('fan_only').accentHex).toBe('#22d3ee');
    expect(getPhotoPitAccentClasses('industry_pro').accentHex).toBe('#a855f7');
    expect(getPhotoPitAccentClasses().accentHex).toBe('#00ffcc');
  });

  it('renders PhotoPitFilterHeader cleanly with backdrop, search bar, upload button, and folder chips', () => {
    const html = renderToStaticMarkup(
      React.createElement(PhotoPitFilterHeader, {
        heroBackdropPhotos: [
          'https://example.com/photo1.jpg',
          'https://example.com/photo2.jpg',
        ],
        totalAssetCount: 14,
        gallerySearchQuery: 'flyer',
        onSearchChange: () => {},
        onUploadInit: () => {},
        foldersList: ['All Photos', 'Tour Flyers', 'Press Shots'],
        folderCounts: {
          'All Photos': 14,
          'Tour Flyers': 6,
          'Press Shots': 8,
        },
        selectedFolder: 'Tour Flyers',
        onSelectFolder: () => {},
        workspaceRole: 'band',
      })
    );

    expect(html).toContain('PHOTO');
    expect(html).toContain('PIT');
    expect(html).toContain('14 Assets');
    expect(html).toContain('value="flyer"');
    expect(html).toContain('aria-label="Clear search"');
    expect(html).toContain('Add Photos');
    expect(html).toContain('All Photos');
    expect(html).toContain('Tour Flyers');
    expect(html).toContain('Press Shots');
    expect(html).toContain('(14)');
    expect(html).toContain('(6)');
    expect(html).toContain('(8)');
    expect(html).toContain('#39ff14');
  });

  it('renders PhotoPitEmptyState cleanly for All Photos and specific folders', () => {
    const allPhotosHtml = renderToStaticMarkup(
      React.createElement(PhotoPitEmptyState, {
        selectedFolder: 'All Photos',
      })
    );
    expect(allPhotosHtml).toContain('No Images Found');
    expect(allPhotosHtml).toContain('No photos uploaded yet in the vault.');

    const folderHtml = renderToStaticMarkup(
      React.createElement(PhotoPitEmptyState, {
        selectedFolder: 'Tour Flyers',
      })
    );
    expect(folderHtml).toContain('No Images Found');
    expect(folderHtml).toContain('Tour Flyers');
    expect(folderHtml).toContain('is currently empty.');
  });
});
