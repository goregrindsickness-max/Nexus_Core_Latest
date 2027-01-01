import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  patchBandFields,
  VIRULENT_EXCISION_BAND_ID,
} from '../services/bandService';
import {
  seedSupabaseTable,
  getSupabaseTableRows,
  mockSupabaseClient,
  ensureValidSupabaseAuthSession,
} from './mocks';

const MIGUEL_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';

describe('patchBandFields 0-row resilience', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('rejects placeholder band IDs with INVALID_ID without hitting Supabase', async () => {
    for (const badId of ['', 'band:active', 'my_band_id', 'band-1', 'undefined', 'null']) {
      const res = await patchBandFields(badId, { bio: 'Should not write' });
      expect(res.success).toBe(false);
      expect(res.code).toBe('INVALID_ID');
    }
    expect(mockSupabaseClient.from).not.toHaveBeenCalled();
  });

  it('strips display prefixes like real-b- before updating the real UUID row', async () => {
    seedSupabaseTable('bands', [
      {
        id: VIRULENT_EXCISION_BAND_ID,
        creator_id: MIGUEL_ID,
        band_name: 'Virulent Excision',
        custom_slug: 'virulent-excision',
        bio: 'Old bio',
      },
    ]);

    const res = await patchBandFields(`real-b-${VIRULENT_EXCISION_BAND_ID}`, {
      bio: 'Updated via prefixed ID',
    });

    expect(ensureValidSupabaseAuthSession).toHaveBeenCalled();
    expect(res.success).toBe(true);
    expect(res.data?.id).toBe(VIRULENT_EXCISION_BAND_ID);
    const row = getSupabaseTableRows('bands').find((r) => r.id === VIRULENT_EXCISION_BAND_ID);
    expect(row?.bio).toBe('Updated via prefixed ID');
  });

  it('resolves the real DB row by custom_slug when the provided UUID does not match', async () => {
    const staleId = '11111111-2222-4333-8444-555555555555';
    seedSupabaseTable('bands', [
      {
        id: VIRULENT_EXCISION_BAND_ID,
        creator_id: MIGUEL_ID,
        band_name: 'Virulent Excision',
        custom_slug: 'virulent-excision',
        bio: 'Before slug fallback',
      },
    ]);

    const res = await patchBandFields(
      staleId,
      { bio: 'After slug fallback' },
      { customSlug: 'virulent-excision' }
    );

    expect(res.success).toBe(true);
    expect(res.data?.id).toBe(VIRULENT_EXCISION_BAND_ID);
    const row = getSupabaseTableRows('bands').find((r) => r.id === VIRULENT_EXCISION_BAND_ID);
    expect(row?.bio).toBe('After slug fallback');
  });

  it('returns NOT_FOUND when neither id nor custom_slug matches any row in public.bands', async () => {
    seedSupabaseTable('bands', []);

    const res = await patchBandFields(
      '99999999-8888-4777-8666-555555555555',
      { bio: 'Ghost band bio' },
      { customSlug: 'does-not-exist-band' }
    );

    expect(res.success).toBe(false);
    expect(res.code).toBe('NOT_FOUND');
  });

  it('refreshes auth session and retries once when an existing row initially returns 0 updated rows', async () => {
    seedSupabaseTable('bands', [
      {
        id: VIRULENT_EXCISION_BAND_ID,
        creator_id: MIGUEL_ID,
        band_name: 'Virulent Excision',
        custom_slug: 'virulent-excision',
        bio: 'Original',
      },
    ]);

    const origFrom = mockSupabaseClient.from.getMockImplementation();
    let updateAttempts = 0;

    mockSupabaseClient.from.mockImplementation((table: string) => {
      const builder = origFrom ? origFrom(table) : null;
      if (table === 'bands' && builder) {
        const origUpdate = builder.update;
        builder.update = vi.fn((payload: any) => {
          updateAttempts += 1;
          if (updateAttempts === 1) {
            // Simulate stale JWT silently filtering first UPDATE to 0 rows
            const emptyChain: any = {
              eq: () => emptyChain,
              select: () => Promise.resolve({ data: [], error: null }),
            };
            return emptyChain;
          }
          return origUpdate(payload);
        });
      }
      return builder;
    });

    try {
      const res = await patchBandFields(VIRULENT_EXCISION_BAND_ID, {
        bio: 'Retried after refresh',
      });

      expect(res.success).toBe(true);
      expect(mockSupabaseClient.auth.refreshSession).toHaveBeenCalledTimes(1);
      expect(updateAttempts).toBe(2);
      const row = getSupabaseTableRows('bands').find((r) => r.id === VIRULENT_EXCISION_BAND_ID);
      expect(row?.bio).toBe('Retried after refresh');
    } finally {
      if (origFrom) {
        mockSupabaseClient.from.mockImplementation(origFrom);
      }
    }
  });
});
