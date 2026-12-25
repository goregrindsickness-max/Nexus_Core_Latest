import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  StorefrontFilterHeader,
  STOREFRONT_WORKSPACE_ACCENT_HEX,
  getStorefrontAccentClasses,
} from '../components/storefront/StorefrontFilterHeader';
import { StorefrontEmptyState } from '../components/storefront/StorefrontEmptyState';

const ROOT = process.cwd();

describe('StorefrontFilterHeader & StorefrontEmptyState stateless extractions', () => {
  it('keeps both extracted modules stateless with no hooks or Supabase references', () => {
    const headerPath = path.join(ROOT, 'src/components/storefront/StorefrontFilterHeader.tsx');
    const emptyPath = path.join(ROOT, 'src/components/storefront/StorefrontEmptyState.tsx');

    for (const filePath of [headerPath, emptyPath]) {
      expect(fs.existsSync(filePath)).toBe(true);
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
      expect(src).not.toMatch(/getSupabase|supabase/i);
    }
  });

  it('wires StorefrontFilterHeader and StorefrontEmptyState into StorefrontView.tsx', () => {
    const storefrontSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/social/StorefrontView.tsx'),
      'utf8'
    );

    expect(storefrontSrc).toContain("import { StorefrontFilterHeader } from '../storefront/StorefrontFilterHeader';");
    expect(storefrontSrc).toContain("import { StorefrontEmptyState } from '../storefront/StorefrontEmptyState';");
    expect(storefrontSrc).toContain('<StorefrontFilterHeader');
    expect(storefrontSrc).toContain('<StorefrontEmptyState');
  });

  it('preserves all 6 canonical workspace accents', () => {
    expect(STOREFRONT_WORKSPACE_ACCENT_HEX).toEqual({
      band: '#39ff14',
      promoter: '#facc15',
      label: '#f97316',
      creative: '#ec4899',
      fan_only: '#22d3ee',
      industry_pro: '#a855f7',
    });

    expect(getStorefrontAccentClasses('band').accentHex).toBe('#39ff14');
    expect(getStorefrontAccentClasses('promoter').accentHex).toBe('#facc15');
    expect(getStorefrontAccentClasses('label').accentHex).toBe('#f97316');
    expect(getStorefrontAccentClasses('creative').accentHex).toBe('#ec4899');
    expect(getStorefrontAccentClasses('fan_only').accentHex).toBe('#22d3ee');
    expect(getStorefrontAccentClasses('industry_pro').accentHex).toBe('#a855f7');
    expect(getStorefrontAccentClasses().accentHex).toBe('#00ffcc');
  });

  it('renders StorefrontFilterHeader cleanly with brand banner, lanes, filters popover, and subcategories', () => {
    const html = renderToStaticMarkup(
      React.createElement(StorefrontFilterHeader, {
        portalRole: 'band',
        workspaceRole: 'band',
        shopBrandFilter: 'Cryptopsy',
        onClearBrandFilter: () => {},
        activeLane: 'official',
        onSelectLane: () => {},
        officialCount: 12,
        exchangeCount: 4,
        shopSearchQuery: 'vinyl',
        onSearchChange: () => {},
        sortBy: 'price_asc',
        onSortChange: () => {},
        isFiltersOpen: true,
        onToggleFilters: () => {},
        advancedFilterCount: 2,
        sizeFilter: 'Vinyl',
        onSizeFilterChange: () => {},
        hasAnyFilterActive: true,
        onResetAllFilters: () => {},
        activeFulfillmentPills: ['ships_to_me'],
        onToggleFulfillmentPill: () => {},
        subcategories: ['Vinyl & CDs', 'Apparel', 'Pedals'],
        selectedSubcategory: 'Vinyl & CDs',
        onSelectSubcategory: () => {},
      })
    );

    expect(html).toContain('Active Storefront Filter');
    expect(html).toContain('Cryptopsy');
    expect(html).toContain('Show All Sellers');
    expect(html).toContain('Official Drops');
    expect(html).toContain('Scene Exchange');
    expect(html).toContain('>12<');
    expect(html).toContain('>16<');
    expect(html).toContain('value="vinyl"');
    expect(html).toContain('Filters (2)');
    expect(html).toContain('Reset All Filters');
    expect(html).toContain('Ships to Me');
    expect(html).toContain('Vinyl &amp; CDs');
    expect(html).toContain('#39ff14');
  });

  it('renders StorefrontEmptyState cleanly for exchange and official lanes', () => {
    const exchangeHtml = renderToStaticMarkup(
      React.createElement(StorefrontEmptyState, {
        activeLane: 'exchange',
        onListInCloset: () => {},
        onViewEverything: () => {},
      })
    );
    expect(exchangeHtml).toContain('No Scene Exchange Listings Match');
    expect(exchangeHtml).toContain('List in Closet');
    expect(exchangeHtml).toContain('View Everything');

    const allHtml = renderToStaticMarkup(
      React.createElement(StorefrontEmptyState, {
        activeLane: 'everything',
        onListInCloset: () => {},
        onViewEverything: () => {},
      })
    );
    expect(allHtml).toContain('No Live Listings Match Your Filters');
    expect(allHtml).not.toContain('View Everything');
  });
});
