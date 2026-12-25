import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSettingsAccent } from '../components/settings/SettingsShell';
import { getComposerRoleTheme } from '../components/social/composer/composerThemes';
import { resolvePostRoleTheme } from '../components/profile/timeline/timelineHelpers';
import { WORKSPACE_ACCENT_HEX } from '../components/social/feed/universalFeedConstants';
import { formatSeconds, getCreatorInitials, isBrokenOrDeadAvatarUrl } from '../components/social/clips/clipsTypesAndData';
import { getShopCategoryFallback, resolveCanonicalSubcategory } from '../components/social/storefront/storefrontHelpers';
import { DEFAULT_FOLDERS, isActualImageUrl, extractSupabaseStorageLocation } from '../components/social/photopit/photoPitHelpers';
import { isUUID, isValidForumAvatarUrl } from '../components/social/forum/ForumAuthorAvatarAndHelpers';
import { getShowCoordinates, calculateHaversineDistance, CREATIVE_CORE_SKILLS, GENRE_CLUSTERS } from '../utils/appGeoAndTaxonomy';

const CANONICAL_ACCENTS: Record<string, string> = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
};

const RETIRED_EVENTS = [
  'nexus_core_user_profile_updated',
  'openPublicProfile',
  'nexus_open_chat_thread',
  'nexus_chats_updated',
  'nexus_community_bands_updated',
  'nexus_onboarding_checklist_updated',
];

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Item #3: Modularization, Zero Native Dialogs & Obsidian 2.0 Accents', () => {
  it('enforces all 6 canonical workspace accents across SettingsShell, composerThemes, timelineHelpers, and feed constants', () => {
    for (const [role, expectedHex] of Object.entries(CANONICAL_ACCENTS)) {
      expect(resolveSettingsAccent(role).hex.toLowerCase()).toBe(expectedHex);
      expect(getComposerRoleTheme(role).glowHex.toLowerCase()).toBe(expectedHex);
      expect((WORKSPACE_ACCENT_HEX as Record<string, string>)[role].toLowerCase()).toBe(expectedHex);
    }

    expect(resolvePostRoleTheme({ workspace_type: 'band' }).colorHex).toBe('#39ff14');
    expect(resolvePostRoleTheme({ workspace_type: 'promoter' }).colorHex).toBe('#facc15');
    expect(resolvePostRoleTheme({ workspace_type: 'label' }).colorHex).toBe('#f97316');
    expect(resolvePostRoleTheme({ workspace_type: 'creative' }).colorHex).toBe('#ec4899');
    expect(resolvePostRoleTheme({ workspace_type: 'fan_only' }).colorHex).toBe('#22d3ee');
    expect(resolvePostRoleTheme({ workspace_type: 'industry_pro' }).colorHex).toBe('#a855f7');
  });

  it('has zero native confirm()/alert()/prompt() calls in src/ production files', () => {
    const files = walkTsFiles(path.resolve(process.cwd(), 'src'));
    const offenders: string[] = [];
    const nativeDialogPattern = /(?<![.\w$])(?:window\.)?(confirm|alert|prompt)\s*\(/;

    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (nativeDialogPattern.test(line)) {
          offenders.push(`${path.relative(process.cwd(), file)}:${idx + 1}: ${trimmed}`);
        }
      });
    }

    expect(offenders).toEqual([]);
  });

  it('wires Obsidian ConfirmDialog into PromoterArchivesModal, SettingsDrawer, and ShowsView', () => {
    const targets = [
      'src/components/social/modals/PromoterArchivesModal.tsx',
      'src/components/modals/SettingsDrawer.tsx',
      'src/components/portals/Band/ShowsView.tsx',
    ];
    for (const rel of targets) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src).toContain("import { ConfirmDialog } from");
      expect(src).toContain('<ConfirmDialog');
    }
  });

  it('does not reintroduce any retired Item #2 window.dispatchEvent bridges in newly extracted or updated modules', () => {
    const files = [
      'src/components/social/clips/clipsTypesAndData.ts',
      'src/components/social/clips/SingleClipPlayerCard.tsx',
      'src/components/social/storefront/storefrontHelpers.ts',
      'src/components/social/photopit/photoPitHelpers.ts',
      'src/components/social/photopit/PhotoPitLightboxStage.tsx',
      'src/components/social/forum/ForumAuthorAvatarAndHelpers.tsx',
      'src/components/social/composer/composerThemes.ts',
      'src/components/profile/timeline/timelineHelpers.ts',
      'src/components/sales/SalesPosAlertBanners.tsx',
      'src/components/social/feed/universalFeedConstants.ts',
      'src/utils/appGeoAndTaxonomy.ts',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      for (const evt of RETIRED_EVENTS) {
        expect(src).not.toContain(`dispatchEvent`);
        expect(src).not.toContain(`addEventListener('${evt}'`);
        expect(src).not.toContain(`addEventListener("${evt}"`);
      }
    }
  });

  it('exports working pure utilities from all extracted monolith helper modules', () => {
    expect(formatSeconds(65)).toBe('1:05');
    expect(getCreatorInitials('Virulent Excision')).toBe('VE');
    expect(isBrokenOrDeadAvatarUrl('blob:abc')).toBe(true);

    expect(getShopCategoryFallback({ category: 'vinyl' })).toContain('unsplash.com');
    expect(resolveCanonicalSubcategory({ name: 'Custom Vinyl LP' })).toBe('Vinyl & CDs');

    expect(DEFAULT_FOLDERS).toContain('All Photos');
    expect(isActualImageUrl('https://images.unsplash.com/photo-123.jpg')).toBe(true);
    expect(isActualImageUrl('https://youtube.com/watch?v=abc')).toBe(false);
    expect(extractSupabaseStorageLocation('https://x.supabase.co/storage/v1/object/public/photos/a/b.png')).toEqual({
      bucket: 'photos',
      objectPath: 'a/b.png',
    });

    expect(isUUID('123e4567-e89b-42d3-a456-426614174000')).toBe(true);
    expect(isUUID('not-a-uuid')).toBe(false);
    expect(isValidForumAvatarUrl('https://example.com/pic.png')).toBe(true);

    expect(getShowCoordinates({ id: 'show_stop_102' } as any)).toEqual({ lat: 40.7358, lng: -73.9546 });
    expect(calculateHaversineDistance(41.8781, -87.6298, 40.7128, -74.006).miles).toBeGreaterThan(600);
    expect(Object.keys(CREATIVE_CORE_SKILLS).length).toBe(4);
    expect(GENRE_CLUSTERS.length).toBe(6);
  });
});
