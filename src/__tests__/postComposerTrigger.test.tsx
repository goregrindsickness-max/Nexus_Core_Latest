import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  PostComposerTrigger,
  resolveComposerWorkspaceAccent,
  type ComposerWorkspaceKey,
} from '../components/feed/PostComposerTrigger';

describe('PostComposerTrigger — workspace-accented lifted composer pill', () => {
  const cases: Array<{
    portalRole: string;
    activeWorkspace?: string;
    expectedKey: ComposerWorkspaceKey;
    expectedBorderToken: string;
    expectedMediaBorderToken: string;
  }> = [
    {
      portalRole: 'industry_pro',
      expectedKey: 'industry_pro',
      expectedBorderToken: 'border-purple-500/50',
      expectedMediaBorderToken: 'border-purple-500/60',
    },
    {
      portalRole: 'band',
      expectedKey: 'band',
      expectedBorderToken: 'border-[#39ff14]/50',
      expectedMediaBorderToken: 'border-[#39ff14]/60',
    },
    {
      portalRole: 'label',
      expectedKey: 'label',
      expectedBorderToken: 'border-orange-500/50',
      expectedMediaBorderToken: 'border-orange-500/60',
    },
    {
      portalRole: 'promoter',
      expectedKey: 'promoter',
      expectedBorderToken: 'border-amber-500/50',
      expectedMediaBorderToken: 'border-amber-500/60',
    },
    {
      portalRole: 'creative',
      expectedKey: 'creative',
      expectedBorderToken: 'border-pink-500/50',
      expectedMediaBorderToken: 'border-pink-500/60',
    },
    {
      portalRole: 'fan_only',
      expectedKey: 'fan',
      expectedBorderToken: 'border-cyan-500/50',
      expectedMediaBorderToken: 'border-cyan-500/60',
    },
    {
      portalRole: 'industry_pro',
      activeWorkspace: 'fan',
      expectedKey: 'fan',
      expectedBorderToken: 'border-cyan-500/50',
      expectedMediaBorderToken: 'border-cyan-500/60',
    },
  ];

  it.each(cases)(
    'applies canonical $expectedKey accent border, lifted surface, crisp placeholder text, and non-pulsing interactive glow',
    ({ portalRole, activeWorkspace, expectedKey, expectedBorderToken, expectedMediaBorderToken }) => {
      const accent = resolveComposerWorkspaceAccent(portalRole, activeWorkspace);
      expect(accent.key).toBe(expectedKey);
      expect(accent.pill).toContain(expectedBorderToken);
      expect(accent.pill).toContain('bg-[#161922]');
      expect(accent.mediaButton).toContain(expectedMediaBorderToken);

      const html = renderToStaticMarkup(
        <PostComposerTrigger
          personaName="Test User"
          postingLabel="bdmCEO"
          portalRole={portalRole}
          activeWorkspace={activeWorkspace}
          onOpenComposer={vi.fn()}
        />
      );

      expect(html).toContain('Drop an update, flyer or share');
      expect(html).toContain(`data-composer-workspace="${expectedKey}"`);
      expect(html).toContain('text-zinc-200');
      expect(html).toContain('bg-[#161922]');
      expect(html).toContain(expectedBorderToken);
      expect(html).toContain(expectedMediaBorderToken);
      expect(html).not.toContain('animate-pulse');
      expect(html).not.toContain('animate-bounce');
    }
  );
});
