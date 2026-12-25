import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  ShowsFilterHeader,
  SHOWS_WORKSPACE_ACCENT_HEX,
  getShowsAccentClasses,
} from '../components/shows/ShowsFilterHeader';
import { ShowsEmptyState } from '../components/shows/ShowsEmptyState';

const ROOT = process.cwd();

describe('ShowsFilterHeader & ShowsEmptyState stateless extractions', () => {
  it('keeps both extracted modules stateless with no hooks or Supabase references', () => {
    const headerPath = path.join(ROOT, 'src/components/shows/ShowsFilterHeader.tsx');
    const emptyPath = path.join(ROOT, 'src/components/shows/ShowsEmptyState.tsx');

    for (const filePath of [headerPath, emptyPath]) {
      expect(fs.existsSync(filePath)).toBe(true);
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
      expect(src).not.toMatch(/getSupabase|supabase/i);
    }
  });

  it('wires extracted components into ShowsView.tsx while preserving Mapbox resize handling', () => {
    const showsViewSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/portals/Band/ShowsView.tsx'),
      'utf8'
    );

    expect(showsViewSrc).toContain("import { ShowsFilterHeader } from '../../shows/ShowsFilterHeader';");
    expect(showsViewSrc).toContain("import { ShowsEmptyState } from '../../shows/ShowsEmptyState';");
    expect(showsViewSrc).toContain('<ShowsFilterHeader');
    expect(showsViewSrc).toContain('<ShowsEmptyState mode="no_shows"');
    expect(showsViewSrc).toContain('<ShowsEmptyState mode="no_matches"');
    expect(showsViewSrc).toContain('mapRef.current.resize()');
    expect(showsViewSrc).toContain('}, 150);');
    expect(showsViewSrc).toContain('}, 500);');
    expect(showsViewSrc).toContain('}, 1200);');
  });

  it('preserves all 6 canonical workspace accents', () => {
    expect(SHOWS_WORKSPACE_ACCENT_HEX).toEqual({
      band: '#39ff14',
      promoter: '#facc15',
      label: '#f97316',
      creative: '#ec4899',
      fan_only: '#22d3ee',
      industry_pro: '#a855f7',
    });

    expect(getShowsAccentClasses('band').accentHex).toBe('#39ff14');
    expect(getShowsAccentClasses('band').activePill).toContain('bg-emerald-400');
    expect(getShowsAccentClasses('promoter').activePill).toContain('#facc15');
    expect(getShowsAccentClasses('label').activePill).toContain('#f97316');
    expect(getShowsAccentClasses('creative').activePill).toContain('#ec4899');
    expect(getShowsAccentClasses('fan_only').activePill).toContain('#22d3ee');
    expect(getShowsAccentClasses('industry_pro').activePill).toContain('#a855f7');
  });

  it('renders ShowsFilterHeader cleanly with Obsidian 2.0 styling and embargoed count badge', () => {
    const html = renderToStaticMarkup(
      React.createElement(ShowsFilterHeader, {
        searchQuery: 'brooklyn',
        onSearchChange: () => {},
        filterTab: 'embargoed',
        pipelineStage: 'all',
        onSelectFilterTab: () => {},
        embargoedCount: 3,
        sortBy: 'revenue',
        onSortChange: () => {},
        onRefresh: () => {},
        workspaceRole: 'band',
      })
    );

    expect(html).toContain('bg-[#13161d]');
    expect(html).toContain('id="filters-and-lists"');
    expect(html).toContain('value="brooklyn"');
    expect(html).toContain('aria-label="Clear search"');
    expect(html).toContain('Upcoming');
    expect(html).toContain('Past / Archives');
    expect(html).toContain('Embargoed');
    expect(html).toContain('>3<');
    expect(html).toContain('All Stops');
    expect(html).toContain('Discover');
    expect(html).toContain('By Date');
    expect(html).toContain('By Rev');
    expect(html).toContain('Refresh stop feeds');
  });

  it('renders ShowsEmptyState cleanly for both no_shows and no_matches modes', () => {
    const noShowsHtml = renderToStaticMarkup(
      React.createElement(ShowsEmptyState, {
        mode: 'no_shows',
        selectedDate: new Date('2026-12-25T12:00:00Z'),
      })
    );
    expect(noShowsHtml).toContain('No Shows Scheduled Yet');
    expect(noShowsHtml).toContain('Selected:');
    expect(noShowsHtml).toContain('bg-[#0e1014]');

    const noMatchesHtml = renderToStaticMarkup(
      React.createElement(ShowsEmptyState, { mode: 'no_matches' })
    );
    expect(noMatchesHtml).toContain('No matching shows found. Refine your search query.');
    expect(noMatchesHtml).toContain('bg-[#0e1014]');
  });
});
