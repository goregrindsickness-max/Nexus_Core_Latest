import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const {
  mockLabelsUpdateEqSelect,
  mockLabelsUpdate,
  mockGetSupabase,
} = vi.hoisted(() => {
  const mockLabelsUpdateEqSelect = vi.fn().mockResolvedValue({
    data: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        label_name: 'Comatose Music',
        name: 'Comatose Music',
        custom_slug: 'comatose-music',
        bio: 'Updated bio only',
        logo_url: 'https://cdn.example.com/logo.webp',
        cover_url: 'https://cdn.example.com/cover.webp',
        is_verified: true,
        verification_status: 'verified_official',
      },
    ],
    error: null,
  });
  const mockLabelsUpdate = vi.fn(() => ({
    eq: vi.fn(() => ({
      select: mockLabelsUpdateEqSelect,
    })),
  }));

  const mockSupabase = {
    from: vi.fn((table: string) => {
      if (table === 'labels') {
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn().mockResolvedValue({ data: [], error: null }),
            })),
            eq: vi.fn(() => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            })),
          })),
          update: mockLabelsUpdate,
          insert: vi.fn(() => ({
            select: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
          delete: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue({ data: [], error: null }),
          })),
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
          limit: vi.fn().mockResolvedValue({ data: [], error: null }),
        })),
        update: vi.fn(() => ({
          eq: vi.fn().mockResolvedValue({ error: null }),
          in: vi.fn().mockResolvedValue({ error: null }),
        })),
      };
    }),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  };

  return {
    mockLabelsUpdateEqSelect,
    mockLabelsUpdate,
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

import {
  sanitizeLabelPayload,
  patchLabelFields,
  suggestUnlinkedBandsForLabel,
  computeLabelSeedSuggestions,
  openLabelPublicProfile,
} from '../services/labelService';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { useModalStore } from '../store/useModalStore';
import { CommunityBandCuratorModal } from '../components/social/modals/CommunityBandCuratorModal';
import { CommunityLabelsTab } from '../components/social/modals/CommunityLabelsTab';
import { resolveObsidianWorkspaceTheme } from '../utils/obsidianWorkspaceTheme';

const createMockStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('Community Label Hub', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const mockStorage = createMockStorage();
    vi.stubGlobal('window', {
      localStorage: mockStorage,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('localStorage', mockStorage);
    invalidateSupabaseQueryCache();
    useModalStore.getState().consumePublicProfileRequest();
  });

  it('performs partial-safe label sanitization and patching without wiping omitted fields', async () => {
    const partialPayload = sanitizeLabelPayload({ bio: 'New brutal bio' }, { partial: true });

    expect(partialPayload.bio).toBe('New brutal bio');
    expect('logo_url' in partialPayload).toBe(false);
    expect('avatar_url' in partialPayload).toBe(false);
    expect('cover_url' in partialPayload).toBe(false);
    expect('banner_url' in partialPayload).toBe(false);
    expect('is_verified' in partialPayload).toBe(false);
    expect('verification_status' in partialPayload).toBe(false);
    expect('label_name' in partialPayload).toBe(false);
    expect('website' in partialPayload).toBe(false);

    const res = await patchLabelFields('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
      bio: 'Updated bio only',
    });
    expect(res.success).toBe(true);
    expect(mockLabelsUpdate).toHaveBeenCalledTimes(1);
    const sent = (mockLabelsUpdate.mock.calls as any[][])[0][0];
    expect(sent.bio).toBe('Updated bio only');
    expect('logo_url' in sent).toBe(false);
    expect('cover_url' in sent).toBe(false);
    expect('is_verified' in sent).toBe(false);
    expect('verification_status' in sent).toBe(false);
  });

  it('matches unlinked bands case-insensitively by record_label and computes seed suggestions', () => {
    const bands = [
      { id: '1', band_name: 'Virulent Excision', record_label: 'Comatose Music', label_id: null },
      { id: '2', band_name: 'Gorgasm', record_label: '  comatose music ', label_id: null },
      { id: '3', band_name: 'Already Linked', record_label: 'COMATOSE MUSIC', label_id: 'lbl-1' },
      { id: '4', band_name: 'Malignant', record_label: 'Unique Leader Records', label_id: null },
      { id: '5', band_name: 'Unsigned Act', record_label: 'Independent', label_id: null },
    ];

    const suggested = suggestUnlinkedBandsForLabel('comatose music', bands, 'lbl-1');
    expect(suggested.map((b) => b.band_name)).toEqual(['Gorgasm', 'Virulent Excision']);

    const seeds = computeLabelSeedSuggestions(bands, [
      {
        id: 'lbl-1',
        label_name: 'Comatose Music',
        custom_slug: 'comatose-music',
        verification_status: 'community_archive',
        is_verified: false,
      },
    ]);

    expect(seeds.map((s) => s.recordLabel)).toEqual([
      'Unique Leader Records',
      'Comatose Music',
    ]);
    expect(seeds[0].existingLabel).toBeNull();
    expect(seeds[0].matchingBands).toHaveLength(1);
    expect(seeds[1].existingLabel?.id).toBe('lbl-1');
    expect(seeds[1].unlinkedBands).toHaveLength(2);
  });

  it('renders the Bands | Labels switcher and Label cards with View Profile button', () => {
    const modalMarkup = renderToStaticMarkup(
      <CommunityBandCuratorModal
        isOpen={true}
        onClose={vi.fn()}
        userProfile={{ id: 'user-1', role: 'admin', email: 'goregrindsickness@gmail.com' }}
      />
    );

    expect(modalMarkup).toContain('role="tablist"');
    expect(modalMarkup).toContain('Bands');
    expect(modalMarkup).toContain('Labels');
    expect(modalMarkup).toContain('aria-selected="true"');

    const labelsTabMarkup = renderToStaticMarkup(
      <CommunityLabelsTab
        labelsList={[
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            label_name: 'Comatose Music',
            custom_slug: 'comatose-music',
            location: 'Syracuse, NY, USA',
            verification_status: 'community_archive',
            is_verified: false,
          },
        ]}
        setLabelsList={vi.fn()}
        bandsList={[
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Virulent Excision',
            band_name: 'Virulent Excision',
            genre: 'Brutal Death Metal',
            record_label: 'Comatose Music',
            label_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          } as any,
        ]}
        onBandsLinkedChange={vi.fn()}
        onRefreshLabels={vi.fn().mockResolvedValue(undefined)}
        isRefreshing={false}
        workspaceTheme={resolveObsidianWorkspaceTheme('band')}
        onCloseModal={vi.fn()}
      />
    );

    expect(labelsTabMarkup).toContain('Comatose Music');
    expect(labelsTabMarkup).toContain('1 band');
    expect(labelsTabMarkup).toContain('Unclaimed');
    expect(labelsTabMarkup).toContain('data-curator-view-label-profile="card"');
    expect(labelsTabMarkup).toContain('aria-label="View Comatose Music public profile"');
    expect(labelsTabMarkup).toContain('Seed from Bands');

    // Verify public profile opener routes into modal store with isLabelProfile: true
    openLabelPublicProfile({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      label_name: 'Comatose Music',
      verification_status: 'community_archive',
      is_verified: false,
    });
    const req = useModalStore.getState().publicProfileRequest;
    expect(req?.payload?.profile?.isLabelProfile).toBe(true);
    expect(req?.payload?.profile?.label_name).toBe('Comatose Music');
  });
});
