import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  ForumFilterHeader,
  FORUM_WORKSPACE_ACCENT_HEX,
  getForumAccentClasses,
} from '../components/forum/ForumFilterHeader';
import { ForumEmptyState } from '../components/forum/ForumEmptyState';

const ROOT = process.cwd();

describe('ForumFilterHeader & ForumEmptyState stateless extractions', () => {
  it('keeps both extracted modules stateless with no hooks or Supabase references', () => {
    const headerPath = path.join(ROOT, 'src/components/forum/ForumFilterHeader.tsx');
    const emptyPath = path.join(ROOT, 'src/components/forum/ForumEmptyState.tsx');

    for (const filePath of [headerPath, emptyPath]) {
      expect(fs.existsSync(filePath)).toBe(true);
      const src = fs.readFileSync(filePath, 'utf8');
      expect(src).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
      expect(src).not.toMatch(/getSupabase|supabase/i);
    }
  });

  it('wires ForumFilterHeader and ForumEmptyState into ForumView.tsx', () => {
    const forumSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/social/ForumView.tsx'),
      'utf8'
    );

    expect(forumSrc).toContain("import { ForumFilterHeader } from '../forum/ForumFilterHeader';");
    expect(forumSrc).toContain("import { ForumEmptyState } from '../forum/ForumEmptyState';");
    expect(forumSrc).toContain('<ForumFilterHeader');
    expect(forumSrc).toContain('<ForumEmptyState');
  });

  it('preserves all 6 canonical workspace accents', () => {
    expect(FORUM_WORKSPACE_ACCENT_HEX).toEqual({
      band: '#39ff14',
      promoter: '#facc15',
      label: '#f97316',
      creative: '#ec4899',
      fan_only: '#22d3ee',
      industry_pro: '#a855f7',
    });

    expect(getForumAccentClasses('band').accentHex).toBe('#39ff14');
    expect(getForumAccentClasses('promoter').accentHex).toBe('#facc15');
    expect(getForumAccentClasses('label').accentHex).toBe('#f97316');
    expect(getForumAccentClasses('creative').accentHex).toBe('#ec4899');
    expect(getForumAccentClasses('fan_only').accentHex).toBe('#22d3ee');
    expect(getForumAccentClasses('industry_pro').accentHex).toBe('#a855f7');
    expect(getForumAccentClasses().accentHex).toBe('#00ffcc');
  });

  it('renders ForumFilterHeader cleanly with search input, tabs, and workspace accent', () => {
    const html = renderToStaticMarkup(
      React.createElement(ForumFilterHeader, {
        activeCircleLabel: 'All Brutal Death Metal',
        onOpenCircleSheet: () => {},
        showInlineSearch: true,
        onToggleInlineSearch: () => {},
        forumSearch: 'gorguts',
        onSearchChange: () => {},
        showCreateThread: false,
        onToggleCreateThread: () => {},
        expandedThreadId: null,
        subscribedSpacesCount: 5,
        isTopicTabActive: (id) => id === 'Hot',
        onSelectTopicTab: () => {},
        workspaceRole: 'band',
      })
    );

    expect(html).toContain('bg-[#090a0f]/95');
    expect(html).toContain('All Brutal Death Metal');
    expect(html).toContain('value="gorguts"');
    expect(html).toContain('aria-label="Clear search"');
    expect(html).toContain('Hot');
    expect(html).toContain('Subscriptions (5)');
    expect(html).toContain('Gear &amp; Rig');
    expect(html).toContain('Recommendations');
    expect(html).toContain('#39ff14');
  });

  it('renders ForumEmptyState cleanly with CTA and workspace accent', () => {
    const html = renderToStaticMarkup(
      React.createElement(ForumEmptyState, {
        onStartDiscussion: () => {},
        workspaceRole: 'creative',
      })
    );

    expect(html).toContain('No Discussions Found');
    expect(html).toContain('+ Start New Discussion');
    expect(html).toContain('#ec4899');
  });
});
