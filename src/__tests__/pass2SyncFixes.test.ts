import { describe, it, expect, beforeEach } from 'vitest';
import {
  sanitizeBandPayload,
  patchBandFields,
  upsertBandToDatabase,
} from '@/src/services/bandService';
import {
  normalizeLoadedProfile,
  extractGlobalProfilePayload,
} from '@/src/services/profileService';
import { fetchReleasesFromDatabase } from '@/src/services/releasesService';
import { invalidateSupabaseQueryCache } from '@/src/lib/supabaseQueryCache';
import {
  seedSupabaseTable,
  getSupabaseTableRows,
  mockSupabaseClient,
} from '@/src/__tests__/mocks';

describe('Pass 2 APK/Preview Sync Root Cause Fixes', () => {
  const OWNER_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
  const VE_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';
  const VE_COVER =
    'https://mock.supabase.co/storage/v1/object/public/bannersv2/band-cover_1797464515926.webp';
  const VE_LOGO =
    'https://mock.supabase.co/storage/v1/object/public/avatars/band-logo_1797460204899.webp';

  beforeEach(() => {
    invalidateSupabaseQueryCache('releases:');
    localStorage.clear();
  });

  it('partial sanitizeBandPayload and patchBandFields preserve cover_url, logo_url, is_verified, micro_genres, creator_id, and featured_youtube_url on a bio-only save', async () => {
    const partialPayload = sanitizeBandPayload({ bio: 'Updated brutal bio' }, { partial: true });

    expect(partialPayload.bio).toBe('Updated brutal bio');
    expect('cover_url' in partialPayload).toBe(false);
    expect('logo_url' in partialPayload).toBe(false);
    expect('is_verified' in partialPayload).toBe(false);
    expect('micro_genres' in partialPayload).toBe(false);
    expect('creator_id' in partialPayload).toBe(false);
    expect('featured_youtube_url' in partialPayload).toBe(false);

    const existingBand = {
      id: VE_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      creator_id: OWNER_ID,
      user_id: OWNER_ID,
      owner_id: OWNER_ID,
      cover_url: VE_COVER,
      logo_url: VE_LOGO,
      featured_youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      micro_genres: ['Brutal Death Metal', 'Slam'],
      is_verified: true,
      bio: 'Original bio',
    };

    seedSupabaseTable('bands', [existingBand]);
    localStorage.setItem('nexus_active_band', JSON.stringify(existingBand));
    localStorage.setItem('nexus_registered_bands', JSON.stringify([existingBand]));
    localStorage.setItem('nexus_community_bands_v2', JSON.stringify([existingBand]));

    const res = await patchBandFields(VE_ID, { bio: 'New bio via patch' });
    expect(res.success).toBe(true);

    const dbRow = getSupabaseTableRows('bands').find((r) => r.id === VE_ID);
    expect(dbRow).toBeDefined();
    expect(dbRow?.bio).toBe('New bio via patch');
    expect(dbRow?.cover_url).toBe(VE_COVER);
    expect(dbRow?.logo_url).toBe(VE_LOGO);
    expect(dbRow?.is_verified).toBe(true);
    expect(dbRow?.creator_id).toBe(OWNER_ID);
    expect(dbRow?.featured_youtube_url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(dbRow?.micro_genres).toEqual(['Brutal Death Metal', 'Slam']);

    const cachedActive = JSON.parse(localStorage.getItem('nexus_active_band') || '{}');
    expect(cachedActive.bio).toBe('New bio via patch');
    expect(cachedActive.cover_url).toBe(VE_COVER);
    expect(cachedActive.logo_url).toBe(VE_LOGO);
    expect(cachedActive.is_verified).toBe(true);

    // Also verify upsertBandToDatabase updating an existing row preserves omitted fields
    await upsertBandToDatabase({ id: VE_ID, band_name: 'Virulent Excision', bio: 'Bio via upsert' });
    const dbRowAfterUpsert = getSupabaseTableRows('bands').find((r) => r.id === VE_ID);
    expect(dbRowAfterUpsert?.bio).toBe('Bio via upsert');
    expect(dbRowAfterUpsert?.cover_url).toBe(VE_COVER);
    expect(dbRowAfterUpsert?.logo_url).toBe(VE_LOGO);
    expect(dbRowAfterUpsert?.is_verified).toBe(true);
  });

  it('normalizes genre_tags <-> genres bidirectionally and keeps genre_tags synced on profile save', () => {
    const tags = ['Brutal Death Metal', 'Slam Death Metal', 'Goregrind'];

    const fromTags = normalizeLoadedProfile({
      id: OWNER_ID,
      console_handle: 'bdmCEO',
      genre_tags: tags,
    });
    expect(fromTags.genres).toEqual(tags);
    expect(fromTags.genre_tags).toEqual(tags);

    const fromGenresWhenTagsEmpty = normalizeLoadedProfile({
      id: OWNER_ID,
      genre_tags: [],
      genres: tags,
    });
    expect(fromGenresWhenTagsEmpty.genres).toEqual(tags);
    expect(fromGenresWhenTagsEmpty.genre_tags).toEqual(tags);

    const saveFromGenres = extractGlobalProfilePayload({
      genre_tags: [],
      genres: tags,
      banner_url: 'https://mock.supabase.co/storage/v1/object/public/bannersv2/profile-banner_1.jpg',
      avatar_url: 'https://mock.supabase.co/storage/v1/object/public/avatars/profile-avatar_1.jpg',
      bio: 'Extreme metal CEO',
    });
    expect(saveFromGenres.genre_tags).toEqual(tags);
    expect(saveFromGenres.banner_url).toContain('profile-banner_1.jpg');
    expect(saveFromGenres.avatar_url).toContain('profile-avatar_1.jpg');
    expect(saveFromGenres.bio).toBe('Extreme metal CEO');

    const saveFromTags = extractGlobalProfilePayload({
      genre_tags: tags,
      genres: [],
    });
    expect(saveFromTags.genre_tags).toEqual(tags);
  });

  it('paginates fetchReleasesFromDatabase via .range() so all 388+ releases (and >500 across multiple pages) are returned without .limit(200) truncation', async () => {
    const makeRows = (count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const n = String(idx + 1).padStart(4, '0');
        return {
          id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
          band_id: `10000000-0000-4000-8000-${String((idx % 61) + 1).padStart(12, '0')}`,
          band: `Test Band ${(idx % 61) + 1}`,
          title: `Release ${n}`,
          type: 'Album',
          status: 'active',
          release_date: '2025-01-01',
          created_at: new Date(Date.UTC(2025, 0, 1, 0, 0, idx)).toISOString(),
        };
      });

    // Exact live dataset size: 388 releases across 61 bands
    seedSupabaseTable('releases', makeRows(388));
    const fetched388 = await fetchReleasesFromDatabase();
    expect(fetched388).toHaveLength(388);

    // Multi-page verification: 620 rows (> PAGE_SIZE 500) forces a second .range(500, 999) call
    invalidateSupabaseQueryCache('releases:');
    mockSupabaseClient.from.mockClear();
    seedSupabaseTable('releases', makeRows(620));
    const fetched620 = await fetchReleasesFromDatabase();
    expect(fetched620).toHaveLength(620);
    const releaseBuilders = mockSupabaseClient.from.mock.results
      .map((r: any) => r.value)
      .filter((b: any) => b?.range?.mock?.calls?.length > 0);
    expect(releaseBuilders.length).toBeGreaterThanOrEqual(2);
    expect(releaseBuilders[0].range).toHaveBeenCalledWith(0, 499);
    expect(releaseBuilders[1].range).toHaveBeenCalledWith(500, 999);
  });
});
