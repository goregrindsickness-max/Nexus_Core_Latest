import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolvePersonalPortalAvatar,
  resolvePersonalPortalAvatarCandidates,
  resolvePreservedPersonalAvatarForHydration,
  isCleanPersonalAvatarCandidate,
  buildWorkspaceEntityItems,
  isValidAvatarImageUrl,
} from '../components/social/navigation/SwipableWorkspaceEntityCard';
import { MIGUEL_DEFAULT_AVATAR } from '../utils/bandProfileUtils';
import {
  cacheProfileImage,
  handleImageErrorWithCache,
} from '../services/profileImageCacheService';
import {
  fetchUserBands,
  filterOwnedManagedBands,
  isOwnedManagedBand,
} from '../services/bandService';
import { INITIAL_COMMUNITY_BANDS } from '../../server/seeds/seedBandsData';
import { seedSupabaseTable } from './mocks';
import { invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';

describe('Portal Switcher personal profile avatar resolution', () => {
  const userId = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
  const personalPhoto =
    'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/profile-avatar_1790309999999.webp';
  const bandLogo =
    'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg';
  const promoterLogo =
    'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/promoter-avatar_1790307456601.webp';
  const labelLogo =
    'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/label-avatar_1790308888888.webp';

  beforeEach(() => {
    localStorage.clear();
  });

  it('rejects emoji and initials placeholders as invalid avatar image URLs', () => {
    expect(isValidAvatarImageUrl('👤')).toBe(false);
    expect(isValidAvatarImageUrl('MG')).toBe(false);
    expect(isValidAvatarImageUrl('FL')).toBe(false);
    expect(isValidAvatarImageUrl('')).toBe(false);
    expect(isValidAvatarImageUrl('undefined')).toBe(false);
    expect(isValidAvatarImageUrl(personalPhoto)).toBe(true);
    expect(isValidAvatarImageUrl('data:image/png;base64,abc')).toBe(true);
  });

  it('resolves personal avatar when active portal is band and explicitPersonalAvatarUrl is undefined', () => {
    const userProfile = {
      id: userId,
      full_name: 'Miguel Goregrinder Medina',
      console_handle: 'bdmCEO',
      active_workspace: 'band',
      avatar_url: personalPhoto,
      band_logo: bandLogo,
      promoter_logo: promoterLogo,
      label_avatar: labelLogo,
    };
    const activeBand = { id: 'band-1', name: 'Virulent Excision', logo_url: bandLogo };

    const items = buildWorkspaceEntityItems('industry_pro', {
      userProfile,
      activeBand,
      personalAvatarUrl: undefined,
    });

    expect(items[0].logoUrl).toBe(personalPhoto);
    expect(items[0].name).toBe('Miguel Goregrinder Medina');
    expect(items[0].fallbackLogoUrls).toContain(MIGUEL_DEFAULT_AVATAR);
  });

  it('does not blacklist an explicit profile-avatar upload even if legacy code copied it into nexus_label_avatar or label_avatar', () => {
    localStorage.setItem('nexus_core_user_profile', JSON.stringify({ id: userId }));
    localStorage.setItem('nexus_label_avatar', personalPhoto);

    const userProfile = {
      id: userId,
      full_name: 'Miguel Goregrinder Medina',
      avatar_url: personalPhoto,
      label_avatar: personalPhoto,
      band_logo: bandLogo,
    };

    expect(resolvePersonalPortalAvatar(userProfile, undefined, { logo_url: bandLogo })).toBe(
      personalPhoto
    );
  });

  it('never leaks workspace logos into personal cards and recovers personal avatar from industry_pro local cache', () => {
    localStorage.setItem('nexus_core_user_profile', JSON.stringify({ id: userId }));
    localStorage.setItem(
      `nexus_industry_pro_profile_v1_${userId}`,
      JSON.stringify({ profileAvatarUrl: personalPhoto })
    );

    const userProfile = {
      id: userId,
      full_name: 'Miguel Goregrinder Medina',
      avatar_url: bandLogo, // polluted with band logo
      avatar: '👤', // emoji fallback from normalizeLoadedProfile
      band_logo: bandLogo,
      promoter_logo: promoterLogo,
    };

    const resolved = resolvePersonalPortalAvatar(userProfile, undefined, { logo_url: bandLogo });
    expect(resolved).toBe(personalPhoto);
  });

  it('prioritizes authoritative userProfile.avatar_url ahead of stale localStorage nexus_user_avatar while keeping fallback candidates', () => {
    const staleAvatar = 'https://example.com/old-avatar.jpg';
    const freshAvatar = 'https://example.com/fresh-avatar.jpg';
    localStorage.setItem('nexus_core_user_profile', JSON.stringify({ id: userId }));
    localStorage.setItem('nexus_user_avatar', staleAvatar);

    const userProfile = {
      id: userId,
      full_name: 'Miguel Goregrinder Medina',
      avatar_url: freshAvatar,
      profile_avatar: staleAvatar,
    };

    const candidates = resolvePersonalPortalAvatarCandidates(userProfile, undefined, null);
    expect(candidates[0]).toBe(freshAvatar);
    expect(candidates).toContain(staleAvatar);
  });

  it('preserves clean personal avatar across remote Supabase hydration when remote avatar_url is null or a workspace logo', () => {
    const prevProfile = {
      id: userId,
      full_name: 'Miguel Goregrinder Medina',
      avatar_url: personalPhoto,
      personal_avatar_url: personalPhoto,
    };

    expect(
      resolvePreservedPersonalAvatarForHydration(prevProfile, {
        id: userId,
        avatar_url: bandLogo,
        band_logo: bandLogo,
      })
    ).toBe(personalPhoto);

    expect(
      resolvePreservedPersonalAvatarForHydration(prevProfile, {
        id: userId,
        avatar_url: null,
      })
    ).toBe(personalPhoto);

    expect(
      isCleanPersonalAvatarCandidate(
        'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Nexus%20Icon%20Circuits.png',
        prevProfile
      )
    ).toBe(false);
  });

  it('does not treat a cached self-referencing HTTP URL as an offline image payload in handleImageErrorWithCache', async () => {
    const brokenHttpUrl = 'https://example.com/missing-avatar.webp?t=1';
    await cacheProfileImage(brokenHttpUrl, 'https://example.com/missing-avatar.webp?t=2');

    const imgTarget = {
      src: brokenHttpUrl,
      style: { display: '' },
      onerror: () => {},
    };

    await handleImageErrorWithCache(
      { currentTarget: imgTarget } as unknown as React.SyntheticEvent<HTMLImageElement, Event>,
      brokenHttpUrl,
      undefined
    );

    expect(imgTarget.style.display).toBe('none');
    expect(imgTarget.src).toBe(brokenHttpUrl);

    const inlineDataUri = 'data:image/png;base64,iVBORw0KGgo=';
    await cacheProfileImage(brokenHttpUrl, inlineDataUri);

    const imgTarget2 = {
      src: brokenHttpUrl,
      style: { display: '' },
      onerror: () => {},
    };

    await handleImageErrorWithCache(
      { currentTarget: imgTarget2 } as unknown as React.SyntheticEvent<HTMLImageElement, Event>,
      brokenHttpUrl,
      undefined
    );

    expect(imgTarget2.style.display).toBe('block');
    expect(imgTarget2.src).toBe(inlineDataUri);
  });
});

describe('Portal Switcher owned band filtering (excludes seeded community archives)', () => {
  const miguelId = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
  const virulentId = 'cbddb810-259b-4230-9968-3d402dfdb872';
  const miguelProfile = {
    id: miguelId,
    email: 'goregrindsickness@gmail.com',
    full_name: 'Miguel Goregrinder Medina',
    console_handle: '@bdmCEO',
    band_id: virulentId,
    band_name: 'Virulent Excision',
    registered_workspaces: ['band', 'promoter', 'creative', 'label'],
  };

  beforeEach(() => {
    localStorage.clear();
    invalidateSupabaseQueryCache('user_bands:');
  });

  it('excludes all seeded and unverified community archive bands even when creator_id matches the logged-in user', async () => {
    const seededRowsWithMiguelCreator = INITIAL_COMMUNITY_BANDS.filter(
      (seed) => seed.id !== virulentId
    ).map((seed) => ({
      id: seed.id,
      band_name: seed.name,
      custom_slug: seed.custom_slug,
      creator_id: miguelId,
      is_verified: false,
      verification_platform: null,
      logo_url: seed.logo_url,
    }));

    const extraCuratedArchive = {
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001',
      band_name: 'Unclaimed Underground Archive Band',
      custom_slug: 'unclaimed-underground-archive-band',
      creator_id: miguelId,
      is_verified: false,
      verification_platform: null,
    };

    const virulentRow = {
      id: virulentId,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      creator_id: miguelId,
      is_verified: true,
      verification_platform: 'Official Band Direct Registration',
      logo_url: 'https://example.com/ve-logo.jpg',
    };

    seedSupabaseTable('bands', [
      virulentRow,
      extraCuratedArchive,
      ...seededRowsWithMiguelCreator,
    ]);

    const fetched = await fetchUserBands(miguelId, miguelProfile);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe(virulentId);
    expect(fetched[0].band_name).toBe('Virulent Excision');

    // Even if an unfiltered 58-band cache is passed directly to buildWorkspaceEntityItems,
    // only the user's owned band appears (so swipe controls do not render).
    const switcherItems = buildWorkspaceEntityItems('band', {
      userProfile: miguelProfile,
      activeBand: extraCuratedArchive,
      bands: [virulentRow, extraCuratedArchive, ...seededRowsWithMiguelCreator],
    });
    expect(switcherItems).toHaveLength(1);
    expect(switcherItems[0].id).toBe(virulentId);
    expect(switcherItems[0].name).toBe('Virulent Excision');
  });

  it('preserves multi-band swipe switching for genuinely owned, claimed, or managed bands while excluding community archives', () => {
    const otherUserId = '33333333-4444-4555-8666-777777777777';
    const ownedBand1 = {
      id: '11111111-1111-4111-8111-111111111111',
      band_name: 'Cryptic Rot',
      custom_slug: 'cryptic-rot',
      creator_id: otherUserId,
      is_verified: true,
      verification_platform: 'Official Band Direct Registration',
    };
    const managedBand2 = {
      id: '22222222-2222-4222-8222-222222222222',
      band_name: 'Vile Necrosis',
      custom_slug: 'vile-necrosis',
      creator_id: otherUserId,
      is_verified: true,
      is_managed_client: true,
    };
    const claimedArchive = {
      id: INITIAL_COMMUNITY_BANDS[0].id,
      band_name: INITIAL_COMMUNITY_BANDS[0].name,
      custom_slug: INITIAL_COMMUNITY_BANDS[0].custom_slug,
      creator_id: otherUserId,
      is_verified: true,
      verification_status: 'verified_official',
      claimed_by_user_id: otherUserId,
    };
    const unclaimedArchive = {
      id: INITIAL_COMMUNITY_BANDS[1].id,
      band_name: INITIAL_COMMUNITY_BANDS[1].name,
      custom_slug: INITIAL_COMMUNITY_BANDS[1].custom_slug,
      creator_id: otherUserId,
      is_verified: false,
      verification_status: 'community_archive',
    };

    const userProfile = {
      id: otherUserId,
      email: 'artist@scene.org',
      full_name: 'Jordan Steel',
      band_id: ownedBand1.id,
      band_name: ownedBand1.band_name,
      registered_workspaces: [{ type: 'band', id: ownedBand1.id, name: ownedBand1.band_name }],
    };

    expect(isOwnedManagedBand(ownedBand1, userProfile)).toBe(true);
    expect(isOwnedManagedBand(managedBand2, userProfile)).toBe(true);
    expect(isOwnedManagedBand(claimedArchive, userProfile)).toBe(true);
    expect(isOwnedManagedBand(unclaimedArchive, userProfile)).toBe(false);

    const filtered = filterOwnedManagedBands(
      [ownedBand1, managedBand2, claimedArchive, unclaimedArchive],
      userProfile
    );
    expect(filtered.map((b) => b.band_name)).toEqual([
      ownedBand1.band_name,
      managedBand2.band_name,
      claimedArchive.band_name,
    ]);

    const switcherItems = buildWorkspaceEntityItems('band', {
      userProfile,
      activeBand: ownedBand1,
      bands: [ownedBand1, managedBand2, unclaimedArchive],
    });
    expect(switcherItems.map((i) => i.name)).toEqual(['Cryptic Rot', 'Vile Necrosis']);
  });
});


