import { describe, it, expect } from 'vitest';
import {
  resolvePhotoPitScope,
  isPostInPhotoPitVault,
  getDeletedFoldersStorageKey,
} from '@/src/components/social/utils/photoPitAlbums';

describe('Invariant 9: Photo Pit Vault Scope & Cross-Workspace Isolation', () => {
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
});
