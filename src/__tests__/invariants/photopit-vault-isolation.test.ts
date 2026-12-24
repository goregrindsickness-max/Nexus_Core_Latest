import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolvePhotoPitScope,
  isPostInPhotoPitVault,
  getDeletedFoldersStorageKey,
  readDeletedPhotoPitFolders,
  recordDeletedPhotoPitFolder,
  unrecordDeletedPhotoPitFolder,
  persistPhotoPitFolders,
  pruneEmptyGhostFolders,
  purgeDeletedFolderFromAllCaches,
  copyPhotoPitItemsToCreativePortfolio,
  CREATIVE_PORTFOLIO_UPDATED_EVENT,
} from '@/src/components/social/utils/photoPitAlbums';

describe('Invariant 9: Photo Pit Vault Scope & Cross-Workspace Isolation', () => {
  beforeEach(() => {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.clear();
    }
  });

  const userProfile = {
    id: 'user-1',
    name: 'Miguel',
    band_name: 'Shadow Rift',
    creative_id: 'creative-1',
    promoter_id: 'promoter-1',
  };

  const activeBand = { id: 'band-1', name: 'Shadow Rift' };

  it('resolves distinct scope keys per workspace without bleeding band_name into personal/creative', () => {
    const bandScope = resolvePhotoPitScope(userProfile, 'band', activeBand);
    expect(bandScope.workspaceType).toBe('band');
    expect(bandScope.isBandWorkspace).toBe(true);
    expect(bandScope.activeBandId).toBe('band-1');
    expect(bandScope.scopeKey).toBe('band_band-1');

    const creativeScope = resolvePhotoPitScope(userProfile, 'creative', activeBand);
    expect(creativeScope.workspaceType).toBe('creative');
    expect(creativeScope.isBandWorkspace).toBe(false);
    expect(creativeScope.activeBandId).toBe('');
    expect(creativeScope.scopeKey).toBe('creative_creative-1');

    const personalScope = resolvePhotoPitScope(userProfile, 'fan', activeBand);
    expect(personalScope.workspaceType).toBe('personal');
    expect(personalScope.isBandWorkspace).toBe(false);
    expect(personalScope.activeBandId).toBe('');
    expect(personalScope.scopeKey).toBe('personal_user-1');

    expect(getDeletedFoldersStorageKey(bandScope.scopeKey)).toBe('nexus_deleted_folders_band_band-1');
    expect(getDeletedFoldersStorageKey(personalScope.scopeKey)).toBe('nexus_deleted_folders_personal_user-1');
  });

  it('strictly isolates Band vault posts from personal, creative, and other bands', () => {
    const bandPost = {
      id: 'post-band-1',
      profile_id: 'user-1',
      data: { band_id: 'band-1', workspace_type: 'band' },
    };
    const otherBandPost = {
      id: 'post-band-2',
      profile_id: 'user-1',
      data: { band_id: 'band-2', workspace_type: 'band' },
    };
    const personalPost = {
      id: 'post-personal',
      profile_id: 'user-1',
      data: { workspace_type: 'personal' },
    };
    const creativePost = {
      id: 'post-creative',
      profile_id: 'user-1',
      data: { workspace_type: 'creative' },
    };
    const taggedBandPost = {
      id: 'post-tagged-band',
      profile_id: 'user-1',
      data: { workspace_type: 'creative', tagged_band: 'Shadow Rift' },
    };
    const taggedByIdPost = {
      id: 'post-tagged-id',
      profile_id: 'other-photog',
      data: { tagged_band_id: 'band-1' },
    };

    const bandOpts = { currentUserId: 'user-1', portalRole: 'band', activeBand, userProfile };

    expect(isPostInPhotoPitVault(bandPost, bandOpts)).toBe(true);
    expect(isPostInPhotoPitVault(taggedBandPost, bandOpts)).toBe(true);
    expect(isPostInPhotoPitVault(taggedByIdPost, bandOpts)).toBe(true);
    expect(isPostInPhotoPitVault(otherBandPost, bandOpts)).toBe(false);
    expect(isPostInPhotoPitVault(personalPost, bandOpts)).toBe(false);
    expect(isPostInPhotoPitVault(creativePost, bandOpts)).toBe(false);
  });

  it('excludes band-scoped uploads from Personal and Creative vaults', () => {
    const bandPost = {
      id: 'post-band-1',
      profile_id: 'user-1',
      data: { band_id: 'band-1', workspace_type: 'band' },
    };
    const personalPost = {
      id: 'post-personal',
      profile_id: 'user-1',
      data: { workspace_type: 'personal' },
    };
    const creativePost = {
      id: 'post-creative',
      profile_id: 'user-1',
      data: { workspace_type: 'creative' },
    };

    const personalOpts = { currentUserId: 'user-1', portalRole: 'fan', activeBand, userProfile };
    expect(isPostInPhotoPitVault(bandPost, personalOpts)).toBe(false);
    expect(isPostInPhotoPitVault(creativePost, personalOpts)).toBe(false);
    expect(isPostInPhotoPitVault(personalPost, personalOpts)).toBe(true);

    const creativeOpts = { currentUserId: 'user-1', portalRole: 'creative', activeBand, userProfile };
    expect(isPostInPhotoPitVault(bandPost, creativeOpts)).toBe(false);
    expect(isPostInPhotoPitVault(personalPost, creativeOpts)).toBe(false);
    expect(isPostInPhotoPitVault(creativePost, creativeOpts)).toBe(true);
  });

  it('keeps Industry Pro personal vault isolated from Creative Studio and Promoter assets while retaining social albums', () => {
    const industryScope = resolvePhotoPitScope(userProfile, 'industry_pro', activeBand);
    expect(industryScope.workspaceType).toBe('personal');
    expect(industryScope.isCreativeWorkspace).toBe(false);
    expect(industryScope.scopeKey).toBe('personal_user-1');

    const industryOpts = { currentUserId: 'user-1', portalRole: 'industry_pro', activeBand, userProfile };

    const logosAlbumPost = {
      id: 'post-logo-1',
      profile_id: 'user-1',
      workspace_type: 'social',
      media_url: 'https://cdn.example.com/storage/v1/object/public/photo-pit/user-1/logo.webp',
      data: { workspace_type: 'social', gallery_folder: "Logos I've Designed/ Revamped" },
    };
    const vortexCreativePost = {
      id: 'post-vortex-1',
      profile_id: 'user-1',
      workspace_type: 'creative',
      media_url: 'https://cdn.example.com/storage/v1/object/public/avatars/user-1/creative-avatar_123.webp',
      data: { workspace_type: 'creative' },
    };
    const promoterBannerArchive = {
      id: 'post-promoter-arch',
      profile_id: 'user-1',
      workspace_type: 'fan',
      content: 'Archived Cover Photo',
      media_url: 'https://cdn.example.com/storage/v1/object/public/bannersv2/user-1/promoter-banner_123.webp',
      data: { gallery_folder: 'Cover Images', is_archived_asset: true },
    };

    expect(isPostInPhotoPitVault(logosAlbumPost, industryOpts)).toBe(true);
    expect(isPostInPhotoPitVault(vortexCreativePost, industryOpts)).toBe(false);
    expect(isPostInPhotoPitVault(promoterBannerArchive, industryOpts)).toBe(false);
  });

  it('tracks deleted empty folder tombstones across scoped + legacy keys and clears them on recreate', () => {
    const scopeKey = 'personal_user-1';
    recordDeletedPhotoPitFolder(scopeKey, "Logo's I've Created/ Revamped", 'user-1');

    const deletedList = readDeletedPhotoPitFolders(scopeKey, 'user-1');
    expect(deletedList.includes("logo's i've created/ revamped")).toBe(true);

    unrecordDeletedPhotoPitFolder(scopeKey, "Logo's I've Created/ Revamped", 'user-1');
    const afterRecreate = readDeletedPhotoPitFolders(scopeKey, 'user-1');
    expect(afterRecreate.includes("logo's i've created/ revamped")).toBe(false);
  });

  it('persists personal photo_folders to profiles without invalid updated_at column and reports DB errors', async () => {
    const supabaseModule = await import('@/src/supabase');
    const updatePayloads: any[] = [];
    const eqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn((payload: any) => {
      updatePayloads.push(payload);
      return { eq: eqMock };
    });
    const supabaseMock: any = {
      from: vi.fn(() => ({ update: updateMock })),
    };

    const getSupabaseSpy = vi.spyOn(supabaseModule, 'getSupabase').mockReturnValue(supabaseMock);
    try {
      const onSyncError = vi.fn();
      await persistPhotoPitFolders(
        ['All Photos', "Logo's I've Designed/ Revamped"],
        userProfile,
        'industry_pro',
        undefined,
        activeBand,
        onSyncError
      );

      expect(supabaseMock.from).toHaveBeenCalledWith('profiles');
      expect(updatePayloads).toHaveLength(1);
      expect(updatePayloads[0]).toEqual({
        photo_folders: ['All Photos', "Logo's I've Designed/ Revamped"],
      });
      expect(updatePayloads[0]).not.toHaveProperty('updated_at');
      expect(onSyncError).not.toHaveBeenCalled();

      // Ensure DB errors surface via onSyncError rather than failing silently
      const failingSupabase: any = {
        from: vi.fn(() => ({
          update: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: { message: 'permission denied for table profiles' } }),
          })),
        })),
      };
      getSupabaseSpy.mockReturnValue(failingSupabase);
      const onFail = vi.fn();
      await persistPhotoPitFolders(
        ['All Photos'],
        userProfile,
        'industry_pro',
        undefined,
        activeBand,
        onFail
      );
      expect(onFail).toHaveBeenCalledTimes(1);
    } finally {
      getSupabaseSpy.mockRestore();
    }
  });

  it('prunes empty ghost folders at hydration and purges deleted folders across scoped + legacy caches (including smart-quote variants)', async () => {
    const folders = [
      'All Photos',
      'Profile Pics',
      'Cover Images',
      "Logo's I've Created/ Revamped",
      "Logo's I've Designed/ Revamped",
      'Fresh Session Album',
    ];
    const items = [
      { folder: "Logo's I've Designed/ Revamped" },
    ];

    const { folders: cleaned, pruned } = pruneEmptyGhostFolders(
      folders,
      items,
      new Set(['Fresh Session Album'])
    );
    expect(pruned).toEqual(["Logo's I've Created/ Revamped"]);
    expect(cleaned).toContain("Logo's I've Designed/ Revamped");
    expect(cleaned).toContain('Fresh Session Album');
    expect(cleaned).not.toContain("Logo's I've Created/ Revamped");

    // Seed scoped + legacy localStorage keys with smart-apostrophe variant and verify full purge
    const scope = resolvePhotoPitScope(userProfile, 'industry_pro', activeBand);
    localStorage.setItem(
      `nexus_photo_folders_${scope.scopeKey}`,
      JSON.stringify(['All Photos', "Logo’s I’ve Created/ Revamped", "Logo's I've Designed/ Revamped"])
    );
    localStorage.setItem(
      `nexus_photo_folders_${userProfile.id}`,
      JSON.stringify(['All Photos', "Logo's I've Created/ Revamped"])
    );
    localStorage.setItem(
      'nexus_core_user_profile',
      JSON.stringify({ id: userProfile.id, photo_folders: ['All Photos', "Logo's I've Created/ Revamped"] })
    );
    localStorage.setItem(
      'nexus_dbUserPosts',
      JSON.stringify([{ id: 'p-1', gallery_folder: "Logo's I've Created/ Revamped" }])
    );

    await purgeDeletedFolderFromAllCaches("Logo's I've Created/ Revamped", scope, userProfile.id);

    expect(JSON.parse(localStorage.getItem(`nexus_photo_folders_${scope.scopeKey}`) || '[]')).toEqual([
      'All Photos',
      "Logo's I've Designed/ Revamped",
    ]);
    expect(JSON.parse(localStorage.getItem(`nexus_photo_folders_${userProfile.id}`) || '[]')).toEqual([
      'All Photos',
    ]);
    expect(JSON.parse(localStorage.getItem('nexus_core_user_profile') || '{}').photo_folders).toEqual([
      'All Photos',
    ]);
    expect(JSON.parse(localStorage.getItem('nexus_dbUserPosts') || '[]')[0].gallery_folder).toBe('All Photos');
    expect(readDeletedPhotoPitFolders(scope.scopeKey, userProfile.id)).toContain(
      "logo's i've created/ revamped"
    );
  });

  it('persists Copy to Creative slides to creatives + profiles, dispatches refresh event, and refuses false success on DB failure', async () => {
    const supabaseModule = await import('@/src/supabase');
    const capturedCreativesUpserts: any[] = [];
    const capturedProfileUpdates: any[] = [];
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

    const okSupabase: any = {
      from: vi.fn((table: string) => {
        if (table === 'creatives') {
          return {
            select: vi.fn(() => ({
              or: vi.fn(() => ({
                limit: vi.fn().mockResolvedValue({ data: [{ id: 'creative-1', gallery_items: [] }], error: null }),
              })),
            })),
            upsert: vi.fn((payload: any) => {
              capturedCreativesUpserts.push(payload);
              return {
                select: vi.fn().mockResolvedValue({
                  data: [{ id: 'creative-1', gallery_items: payload.gallery_items }],
                  error: null,
                }),
              };
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { creative_id: 'creative-1', creative_metadata: {} }, error: null }),
              })),
            })),
            update: vi.fn((payload: any) => {
              capturedProfileUpdates.push(payload);
              return {
                eq: vi.fn(() => ({
                  select: vi.fn().mockResolvedValue({ data: [{ id: 'user-1' }], error: null }),
                })),
              };
            }),
          };
        }
        return {
          upsert: vi.fn().mockResolvedValue({ error: null }),
        };
      }),
    };

    const getSupabaseSpy = vi.spyOn(supabaseModule, 'getSupabase').mockReturnValue(okSupabase);
    try {
      const res = await copyPhotoPitItemsToCreativePortfolio({
        sourcePhotos: [
          {
            url: 'https://cdn.example.com/photo-pit/user-1/vortex-logo-1.webp',
            content: 'Vortex Death Metal Logo',
            folder: "Logo's I've Designed/ Revamped",
            timestamp: '2026-08-12T10:00:00.000Z',
          },
        ],
        sourceFolder: "Logo's I've Designed/ Revamped",
        targetFolder: "Logo's I've Designed/ Revamped",
        userProfile,
        currentUserId: 'user-1',
        creativeName: 'Vortex Graphics',
      });

      expect(res.ok).toBe(true);
      expect(res.insertedCount).toBe(1);
      expect(res.galleryItems).toHaveLength(1);
      expect(res.galleryItems[0]).toMatchObject({
        title: 'Vortex Death Metal Logo',
        imageUrl: 'https://cdn.example.com/photo-pit/user-1/vortex-logo-1.webp',
        year: '2026',
        importedFromPhotoPit: true,
      });
      expect(capturedCreativesUpserts).toHaveLength(1);
      expect(capturedCreativesUpserts[0].creator_id).toBe('user-1');
      expect(capturedCreativesUpserts[0].gallery_items).toHaveLength(1);
      expect(capturedProfileUpdates).toHaveLength(1);
      expect(capturedProfileUpdates[0].creative_metadata.gallery_items).toHaveLength(1);
      const portfolioEventCall = dispatchSpy.mock.calls.find(
        (call) => (call[0] as any)?.type === CREATIVE_PORTFOLIO_UPDATED_EVENT
      );
      expect(portfolioEventCall).toBeTruthy();
      expect((portfolioEventCall?.[0] as any)?.detail?.userId).toBe('user-1');
      expect((portfolioEventCall?.[0] as any)?.detail?.galleryItems).toHaveLength(1);

      // Simulate DB write failure on BOTH creatives and profiles -> must NOT report ok: true
      const failingSupabase: any = {
        from: vi.fn((table: string) => {
          if (table === 'creatives') {
            return {
              select: vi.fn(() => ({
                or: vi.fn(() => ({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                })),
              })),
              upsert: vi.fn(() => ({
                select: vi.fn().mockResolvedValue({ data: [], error: { message: 'RLS policy violation' } }),
              })),
            };
          }
          if (table === 'profiles') {
            return {
              select: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                })),
              })),
              update: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn().mockResolvedValue({ data: [], error: { message: 'RLS denied' } }),
                })),
              })),
            };
          }
          return { upsert: vi.fn().mockResolvedValue({ error: null }) };
        }),
      };
      getSupabaseSpy.mockReturnValue(failingSupabase);

      const failRes = await copyPhotoPitItemsToCreativePortfolio({
        sourcePhotos: [
          {
            url: 'https://cdn.example.com/photo-pit/user-1/brand-new-logo.webp',
            content: 'New Logo',
          },
        ],
        sourceFolder: 'Logos',
        targetFolder: 'Logos',
        userProfile,
        currentUserId: 'user-1',
        creativeName: 'Vortex Graphics',
      });
      expect(failRes.ok).toBe(false);
      expect(failRes.insertedCount).toBe(0);
      expect(failRes.errorMessage).toContain('RLS');
    } finally {
      dispatchSpy.mockRestore();
      getSupabaseSpy.mockRestore();
    }
  });
});
