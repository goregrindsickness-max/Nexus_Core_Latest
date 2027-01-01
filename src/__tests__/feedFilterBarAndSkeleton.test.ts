import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  FeedFilterBar,
  buildFeedCategoryOptions,
  getFeedFilterSelectedChipClass,
} from '../components/social/feed/FeedFilterBar';
import { FeedLoadingSkeleton } from '../components/social/feed/FeedLoadingSkeleton';
import { WORKSPACE_ACCENT_HEX } from '../components/social/feed/universalFeedConstants';

const ROOT = process.cwd();

describe('FeedFilterBar & FeedLoadingSkeleton stateless extractions', () => {
  it('keeps both extracted modules stateless with no hooks or Supabase references', () => {
    const filterPath = path.join(ROOT, 'src/components/social/feed/FeedFilterBar.tsx');
    const skeletonPath = path.join(ROOT, 'src/components/social/feed/FeedLoadingSkeleton.tsx');

    for (const filePath of [filterPath, skeletonPath]) {
      expect(fs.existsSync(filePath)).toBe(true);
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
      expect(src).not.toMatch(/getSupabase|supabase/i);
    }
  });

  it('wires FeedLoadingSkeleton into UniversalSocialFeed and FeedFilterBar into FeedViewRouter', () => {
    const feedSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/social/UniversalSocialFeed.tsx'),
      'utf8'
    );
    const routerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/social/FeedViewRouter.tsx'),
      'utf8'
    );

    expect(feedSrc).toContain('import { FeedLoadingSkeleton } from "./feed/FeedLoadingSkeleton";');
    expect(feedSrc).toContain('<FeedLoadingSkeleton />');
    expect(routerSrc).toContain("import { FeedFilterBar } from './feed/FeedFilterBar';");
    expect(routerSrc).toContain('<FeedFilterBar');
    expect(routerSrc).not.toContain('ArrowUpDown');
  });

  it('preserves canonical 6-workspace accent styling in getFeedFilterSelectedChipClass', () => {
    expect(WORKSPACE_ACCENT_HEX).toEqual({
      band: '#39ff14',
      promoter: '#facc15',
      label: '#f97316',
      creative: '#ec4899',
      fan_only: '#22d3ee',
      industry_pro: '#a855f7',
    });

    expect(getFeedFilterSelectedChipClass('band')).toContain('#39ff14');
    expect(getFeedFilterSelectedChipClass('fan_only', 'band')).toContain('#39ff14');
    expect(getFeedFilterSelectedChipClass('industry_pro', 'band')).toContain('#39ff14');
    expect(getFeedFilterSelectedChipClass('promoter')).toContain('amber-');
    expect(getFeedFilterSelectedChipClass('label')).toContain('orange-');
    expect(getFeedFilterSelectedChipClass('creative')).toContain('pink-');
    expect(getFeedFilterSelectedChipClass('fan_only')).toContain('cyan-');
    expect(getFeedFilterSelectedChipClass('industry_pro')).toContain('purple-');
  });

  it('removes All Stream and Followed pills and exposes the 6 remaining categories for the dropdown', () => {
    const options = buildFeedCategoryOptions(4);
    expect(options.map((opt) => opt.id)).toEqual([
      'saved',
      'bulletin',
      'tour',
      'merch',
      'audio',
      'photos',
    ]);
    expect(options.find((opt) => opt.id === 'saved')?.count).toBe(4);
  });

  it('renders FeedFilterBar cleanly as a single bar with scope toggle, active category dropdown trigger, saved count badge, and active search reset', () => {
    const html = renderToStaticMarkup(
      React.createElement(FeedFilterBar, {
        portalRole: 'band',
        feedSearchQuery: 'cryptopsy',
        onSearchChange: () => {},
        feedSortBy: 'hyped',
        onSortChange: () => {},
        activeCategoryFilter: 'saved',
        onCategoryChange: () => {},
        savedCount: 4,
        isFilterActive: true,
        filteredCount: 0,
        onResetFilters: () => {},
      })
    );

    expect(html).toContain('data-feed-single-bar="true"');
    expect(html).toContain('data-feed-scope-toggle="true"');
    expect(html).toContain('data-feed-category-dropdown="true"');
    expect(html).toContain('data-feed-category-trigger="true"');
    expect(html).not.toContain('>All Stream<');
    expect(html).not.toContain('>Followed<');
    expect(html).toContain('Saved');
    expect(html).toContain('>4<');
    expect(html).toContain('Reset');
    expect(html).toContain('No Results for &quot;cryptopsy&quot;');
    expect(html).toContain('Show All Stream');
    expect(html).toContain('#39ff14');
  });

  it('renders category-specific empty state when no search query is set', () => {
    const html = renderToStaticMarkup(
      React.createElement(FeedFilterBar, {
        portalRole: 'creative',
        feedSearchQuery: '',
        onSearchChange: () => {},
        feedSortBy: 'latest',
        onSortChange: () => {},
        activeCategoryFilter: 'tour',
        onCategoryChange: () => {},
        savedCount: 0,
        isFilterActive: true,
        filteredCount: 0,
        onResetFilters: () => {},
      })
    );

    expect(html).toContain('No Tour Dates Yet');
    expect(html).toContain('pink-');
  });

  it('removes the inline search input, native select, and second pill row in favor of a single bar', () => {
    const html = renderToStaticMarkup(
      React.createElement(FeedFilterBar, {
        portalRole: 'band',
        feedSearchQuery: '',
        onSearchChange: () => {},
        activeCategoryFilter: 'all',
        onCategoryChange: () => {},
        savedCount: 3,
        isFilterActive: false,
        filteredCount: 12,
        onResetFilters: () => {},
      })
    );

    // Inline feed search bar, native select, and duplicate horizontal pill strip are removed
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<select');
    expect(html).not.toContain('aria-label="Sort feed"');
    expect(html).not.toContain('Most Hyped');
    expect(html).not.toContain('Most Discussed');
    expect(html).not.toContain('overflow-x-auto no-scrollbar');
    expect(html).not.toContain('All Stream');
    expect(html).not.toContain('>Followed<');

    // Single bar renders scope toggle + custom Filter dropdown trigger
    expect(html).toContain('data-feed-single-bar="true"');
    expect(html).toContain('Following');
    expect(html).toContain('My Scene');
    expect(html).toContain('All Nexus');
    expect(html).toContain('Filter');
    expect(html).toContain('aria-haspopup="listbox"');
  });

  it('renders FeedLoadingSkeleton cleanly', () => {
    const html = renderToStaticMarkup(React.createElement(FeedLoadingSkeleton));
    expect(html).toContain('animate-pulse');
    expect(html).toContain('bg-[#121214]/50');
  });
});
