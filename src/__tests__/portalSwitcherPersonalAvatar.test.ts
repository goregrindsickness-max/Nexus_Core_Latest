import { describe, it, expect, beforeEach } from 'vitest';
import {
  resolvePersonalPortalAvatar,
  resolvePersonalPortalAvatarCandidates,
  buildWorkspaceEntityItems,
  isValidAvatarImageUrl,
} from '../components/social/navigation/SwipableWorkspaceEntityCard';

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
});
