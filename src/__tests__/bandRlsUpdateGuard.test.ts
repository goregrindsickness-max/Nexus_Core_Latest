import { beforeEach, describe, expect, it } from 'vitest';
import { sanitizeBandPayload, upsertBandToDatabase } from '../services/bandService';
import { communityBandManager } from '../lib/communityBands';
import {
  getSupabaseTableRows,
  resetSupabaseMockStore,
  seedSupabaseTable,
  setMockAuthSession,
} from './mocks/supabaseMock';

describe('band RLS update guards', () => {
  const OWNER_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
  const BAND_ID = '48dccd8a-6732-464b-9c4b-5df1bed82128';

  beforeEach(() => {
    resetSupabaseMockStore();
    localStorage.clear();
  });

  it('omits null creator_id in partial sanitizeBandPayload so existing owners are never nulled', () => {
    const cleaned = sanitizeBandPayload(
      {
        id: BAND_ID,
        band_name: '1349',
        creator_id: null,
        bio: 'Updated bio',
      },
      { partial: true }
    );
    expect('creator_id' in cleaned).toBe(false);
    expect(cleaned.bio).toBe('Updated bio');
  });

  it('preserves existing creator_id in public.bands during upsertBandToDatabase partial UPDATE', async () => {
    seedSupabaseTable('bands', [
      {
        id: BAND_ID,
        band_name: '1349',
        custom_slug: '1349',
        creator_id: OWNER_ID,
        bio: 'Original bio',
      },
    ]);

    setMockAuthSession({
      access_token: 'mock-jwt',
      user: { id: OWNER_ID, email: 'owner@example.com' },
    });

    const res = await upsertBandToDatabase({
      id: BAND_ID,
      band_name: '1349',
      custom_slug: '1349',
      creator_id: null,
      bio: 'Updated bio without wiping creator',
    });

    expect(res.success).toBe(true);
    const rows = getSupabaseTableRows('bands');
    expect(rows).toHaveLength(1);
    expect(rows[0].creator_id).toBe(OWNER_ID);
    expect(rows[0].bio).toBe('Updated bio without wiping creator');
  });

  it('skips remote writes cleanly when there is no active auth session', async () => {
    seedSupabaseTable('bands', [
      {
        id: BAND_ID,
        band_name: '1349',
        custom_slug: '1349',
        creator_id: OWNER_ID,
        bio: 'Original bio',
      },
    ]);

    setMockAuthSession(null);

    const res = await upsertBandToDatabase({
      id: BAND_ID,
      band_name: '1349',
      custom_slug: '1349',
      bio: 'Attempted unauth edit',
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('Sign in required');
    const rows = getSupabaseTableRows('bands');
    expect(rows[0].bio).toBe('Original bio');
  });

  it('short-circuits syncAllToSupabase cleanly when unauthenticated', async () => {
    setMockAuthSession(null);
    const res = await communityBandManager.syncAllToSupabase();
    expect(res.success).toBe(false);
    expect(res.syncedCount).toBe(0);
    expect(res.errors[0]).toContain('Sign in required');
  });
});
