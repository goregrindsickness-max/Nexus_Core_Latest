import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockQueryBuilder, mockGetSupabase, queryLog } = vi.hoisted(() => {
  const queryLog: Array<{ method: string; args: any[] }> = [];
  const state = {
    responses: [] as Array<{ data: any; error: any }>,
  };

  const nextResponse = () => state.responses.shift() ?? { data: null, error: null };

  const builder: any = {
    select: vi.fn((...args: any[]) => {
      queryLog.push({ method: 'select', args });
      return builder;
    }),
    or: vi.fn((...args: any[]) => {
      queryLog.push({ method: 'or', args });
      return builder;
    }),
    eq: vi.fn((...args: any[]) => {
      queryLog.push({ method: 'eq', args });
      return builder;
    }),
    order: vi.fn((...args: any[]) => {
      queryLog.push({ method: 'order', args });
      return builder;
    }),
    limit: vi.fn((...args: any[]) => {
      queryLog.push({ method: 'limit', args });
      return builder;
    }),
    maybeSingle: vi.fn(async () => {
      queryLog.push({ method: 'maybeSingle', args: [] });
      return nextResponse();
    }),
    __queueResponse: (res: { data: any; error: any }) => {
      state.responses.push(res);
    },
    __reset: () => {
      queryLog.length = 0;
      state.responses.length = 0;
    },
  };

  const mockSupabase = {
    from: vi.fn(() => builder),
  };

  return {
    mockQueryBuilder: builder,
    mockGetSupabase: vi.fn(() => mockSupabase),
    queryLog,
  };
});

vi.mock('../services/clientService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/clientService')>();
  return {
    ...actual,
    getSupabase: mockGetSupabase,
  };
});

import {
  hydrateLabelOwnershipForProfile,
  fetchLabelWorkspaceSnapshot,
} from '../services/labelWorkspaceService';

const USER_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
const LABEL_ID = '35c8bdfa-ea2a-4928-bb97-af0d514b63f4';

describe('Label Workspace Hardening Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQueryBuilder.__reset();
  });

  it('hydrateLabelOwnershipForProfile queries owner_id/creator_id/user_id via .or() and prefers label_name, custom_slug, and cover_url', async () => {
    mockQueryBuilder.__queueResponse({
      data: {
        id: LABEL_ID,
        name: 'Legacy Name',
        company_name: 'Legacy Company',
        label_name: 'Apex Brutality Recordings',
        slug: 'old-slug',
        custom_slug: 'apex-brutality-recordings',
        logo_url: 'https://cdn.example.com/logo.webp',
        avatar_url: 'https://cdn.example.com/avatar.webp',
        cover_url: 'https://cdn.example.com/cover.webp',
        banner_url: 'https://cdn.example.com/banner.webp',
        bio: 'Underground brutal death metal label.',
        metadata: {},
      },
      error: null,
    });

    const result = await hydrateLabelOwnershipForProfile({ id: USER_ID });

    expect(queryLog.some((e) => e.method === 'or' && e.args[0] === `owner_id.eq.${USER_ID},creator_id.eq.${USER_ID},user_id.eq.${USER_ID}`)).toBe(true);
    expect(result).toMatchObject({
      label_id: LABEL_ID,
      label_name: 'Apex Brutality Recordings',
      label_company_name: 'Apex Brutality Recordings',
      label_url_slug: 'apex-brutality-recordings',
      label_avatar: 'https://cdn.example.com/logo.webp',
      label_banner: 'https://cdn.example.com/cover.webp',
      label_bio: 'Underground brutal death metal label.',
    });
    expect(result?.label_metadata?.is_registered).toBe(true);
  });

  it('hydrateLabelOwnershipForProfile falls back to userProfile.label_id when ownership columns return no row', async () => {
    mockQueryBuilder.__queueResponse({ data: null, error: null });
    mockQueryBuilder.__queueResponse({
      data: {
        id: LABEL_ID,
        name: 'Apex Brutality Recordings',
        label_name: 'Apex Brutality Recordings',
        custom_slug: 'apex-brutality-recordings',
        logo_url: 'https://cdn.example.com/label-logo.webp',
        cover_url: 'https://cdn.example.com/label-cover.webp',
        metadata: {},
      },
      error: null,
    });

    const result = await hydrateLabelOwnershipForProfile({ id: USER_ID, label_id: LABEL_ID });

    expect(queryLog.some((e) => e.method === 'or')).toBe(true);
    expect(queryLog.some((e) => e.method === 'eq' && e.args[0] === 'id' && e.args[1] === LABEL_ID)).toBe(true);
    expect(result?.label_id).toBe(LABEL_ID);
    expect(result?.label_name).toBe('Apex Brutality Recordings');
    expect(result?.label_avatar).toBe('https://cdn.example.com/label-logo.webp');
    expect(result?.label_banner).toBe('https://cdn.example.com/label-cover.webp');
  });

  it('fetchLabelWorkspaceSnapshot uses owner_id/creator_id/user_id .or() fallback when labelId is omitted', async () => {
    mockQueryBuilder.__queueResponse({
      data: {
        id: LABEL_ID,
        metadata: {
          workspace_snapshot: {
            roster: [{ id: 'band-1', bandName: 'Virulent Excision' }],
          },
        },
      },
      error: null,
    });

    const snap = await fetchLabelWorkspaceSnapshot(USER_ID, null);

    expect(queryLog.some((e) => e.method === 'or' && e.args[0] === `owner_id.eq.${USER_ID},creator_id.eq.${USER_ID},user_id.eq.${USER_ID}`)).toBe(true);
    expect(snap?.roster?.[0]?.bandName).toBe('Virulent Excision');
  });

  it('useUserProfileState sets owner_id, creator_id, and user_id and uses partial-safe patchLabelFields', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useUserProfileState.ts'), 'utf8');
    expect(src).toContain('import { patchLabelFields } from \'../services/labelService\';');
    expect(src).toContain('owner_id: userProfile.id,');
    expect(src).toContain('creator_id: userProfile.id,');
    expect(src).toContain('user_id: userProfile.id,');
    expect(src).toContain('patchLabelFields(labelId, labelPayload)');
  });
});
