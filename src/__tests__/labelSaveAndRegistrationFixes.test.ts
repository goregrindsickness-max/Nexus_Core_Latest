import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockLabelsUpsert, mockProfilesUpdate, mockGetSupabase } = vi.hoisted(() => {
  const mockLabelsUpsert = vi.fn().mockResolvedValue({ error: null, data: null });
  const mockProfilesUpdateEq = vi.fn().mockResolvedValue({ error: null, data: null });
  const mockProfilesUpdate = vi.fn().mockReturnValue({ eq: mockProfilesUpdateEq });

  const mockSupabase = {
    from: vi.fn((table: string) => {
      if (table === 'labels') {
        return {
          upsert: mockLabelsUpsert,
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          limit: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        };
      }
      if (table === 'profiles') {
        return {
          update: mockProfilesUpdate,
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        };
      }
      return {
        upsert: vi.fn().mockResolvedValue({ error: null, data: null }),
        update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null, data: null }) }),
      };
    }),
  };

  return {
    mockLabelsUpsert,
    mockProfilesUpdate,
    mockGetSupabase: vi.fn(() => mockSupabase),
  };
});

vi.mock('../services/clientService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/clientService')>();
  return {
    ...actual,
    getSupabase: mockGetSupabase,
  };
});

vi.mock('../services/schemaResilienceService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/schemaResilienceService')>();
  return {
    ...actual,
    executeWithSchemaResilience: vi.fn(async (op: (payload: any) => any, payload: any) => {
      return await op(payload);
    }),
  };
});

import { sanitizeProfilePayload } from '../services/profileService';
import { saveLabelProfileSettingsToSupabase } from '../services/labelService';

const ROOT = process.cwd();

describe('Offline Record Label save & registration fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves updated top-level label_* fields over stale label_metadata values in sanitizeProfilePayload', () => {
    const result = sanitizeProfilePayload({
      id: '11111111-1111-4111-8111-111111111111',
      label_id: '22222222-2222-4222-8222-222222222222',
      label_company_name: 'APEX BRUTALITY RECORDINGS',
      label_url_slug: 'apex-brutality-recordings',
      label_avatar: 'https://cdn.example.com/new-logo.webp',
      label_banner: 'https://cdn.example.com/new-banner.webp',
      label_headquarters: 'Chicago, IL',
      label_genres: ['BRUTAL DEATH METAL', 'SLAMMING BDM'],
      label_bio: 'Updated underground brutal death metal imprint.',
      label_metadata: {
        label_company_name: 'OLD STALE LABEL',
        label_url_slug: 'old-slug',
        label_avatar: 'https://cdn.example.com/stale-logo.webp',
        label_banner: 'https://cdn.example.com/stale-banner.webp',
        label_headquarters: 'Nowhere, TX',
        label_genres: ['OLD GENRE'],
        preserved_extra_key: 'keep-me',
      },
    });

    expect(result.label_metadata.label_company_name).toBe('APEX BRUTALITY RECORDINGS');
    expect(result.label_metadata.label_url_slug).toBe('apex-brutality-recordings');
    expect(result.label_metadata.label_avatar).toBe('https://cdn.example.com/new-logo.webp');
    expect(result.label_metadata.label_banner).toBe('https://cdn.example.com/new-banner.webp');
    expect(result.label_metadata.label_headquarters).toBe('Chicago, IL');
    expect(result.label_metadata.label_genres).toEqual(['BRUTAL DEATH METAL', 'SLAMMING BDM']);
    expect(result.label_metadata.label_bio).toBe('Updated underground brutal death metal imprint.');
    expect(result.label_metadata.preserved_extra_key).toBe('keep-me');
  });

  it('includes bio and optional links in saveLabelProfileSettingsToSupabase payloads', async () => {
    const labelLinks = {
      website: 'https://apexbrutality.example.com',
      bandcamp: 'https://apexbrutality.bandcamp.com',
    };

    const ok = await saveLabelProfileSettingsToSupabase({
      id: '11111111-1111-4111-8111-111111111111',
      label_id: '22222222-2222-4222-8222-222222222222',
      label_company_name: 'APEX BRUTALITY RECORDINGS',
      label_url_slug: 'apex-brutality-recordings',
      label_avatar: 'https://cdn.example.com/logo.webp',
      label_banner: 'https://cdn.example.com/banner.webp',
      label_bio: 'Independent slamming brutal death metal label.',
      label_links: labelLinks,
    } as any);

    expect(ok).toBe(true);
    expect(mockLabelsUpsert).toHaveBeenCalledTimes(1);
    const labelPayload = mockLabelsUpsert.mock.calls[0][0];
    expect(labelPayload.bio).toBe('Independent slamming brutal death metal label.');
    expect(labelPayload.links).toEqual(labelLinks);
    expect(labelPayload.metadata.bio).toBe('Independent slamming brutal death metal label.');
    expect(labelPayload.metadata.links).toEqual(labelLinks);

    expect(mockProfilesUpdate).toHaveBeenCalledTimes(1);
    const profilePayload = mockProfilesUpdate.mock.calls[0][0];
    expect(profilePayload.label_bio).toBe('Independent slamming brutal death metal label.');
    expect(profilePayload.label_links).toEqual(labelLinks);
    expect(profilePayload.label_metadata.bio).toBe('Independent slamming brutal death metal label.');
    expect(profilePayload.label_metadata.links).toEqual(labelLinks);
  });

  it('wires hasLabel -> registerOrUpdateLabelEntity on signup in LoginView.tsx', () => {
    const loginSrc = fs.readFileSync(path.join(ROOT, 'src/components/LoginView.tsx'), 'utf8');
    expect(loginSrc).toContain("import { registerOrUpdateLabelEntity } from '../services/labelService';");
    expect(loginSrc).toMatch(/if\s*\(\s*hasLabel\s*&&[\s\S]*?registerOrUpdateLabelEntity\(/);
  });

  it('uses an OR filter covering owner_id, creator_id, and optional label_id when deleting labels in SettingsView.tsx', () => {
    const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/SettingsView.tsx'), 'utf8');
    expect(settingsSrc).not.toContain("from('labels').delete().eq('creator_id', userProfile.id)");
    expect(settingsSrc).toContain('owner_id.eq.${userProfile.id},creator_id.eq.${userProfile.id}');
    expect(settingsSrc).toContain('userProfile.label_id ? `,id.eq.${userProfile.label_id}`');
  });

  it('removes the unused LabelSettingsDrawer import from LabelDashboardViewV2.tsx', () => {
    const dashboardSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/portals/Label/LabelDashboardViewV2.tsx'),
      'utf8'
    );
    expect(dashboardSrc).not.toContain('LabelSettingsDrawer');
  });
});
