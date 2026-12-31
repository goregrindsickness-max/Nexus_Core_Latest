import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  cacheBandImage,
  getCachedBandImage,
  getBandLogoStorageKey,
  getBandCoverStorageKey,
  getBandLogoCacheKey,
  getBandCoverCacheKey,
  syncBandCachedMediaWithRemote,
  clearBandImageCache,
  clearLegacyUnscopedBandImageCaches,
  LEGACY_UNSCOPED_BAND_IMAGE_LOCAL_KEYS,
} from '../services/profileImageCacheService';
import {
  resolveBandLogo,
  resolveBandCover,
  doesActiveBandMatchUserPrimaryBand,
} from '../utils/bandProfileUtils';
import {
  getProfileCacheKey,
  getActiveProfileCacheKey,
  loadProfileLocalStorageCache,
} from '../components/social/utils/feedCacheUtils';

const VIRULENT_EXCISION_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';
const MEDICAL_MALPRACTICE_ID = 'ca689dd7-25a9-4aa0-9d27-31af1ab47634';

const VIRULENT_LOGO =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_virulent.jpg';
const VIRULENT_COVER =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_virulent.jpg';
const MEDICAL_LOGO =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_medical.jpg';
const MEDICAL_COVER =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_medical.jpg';

describe('Band Image Cache Isolation & Header Switcher Pill Regression', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearBandImageCache(VIRULENT_EXCISION_ID);
    await clearBandImageCache(MEDICAL_MALPRACTICE_ID);
    await clearLegacyUnscopedBandImageCaches({ clearMigrationFlag: true });
  });

  it('keys localStorage and IndexedDB band artwork strictly by concrete band.id', async () => {
    expect(getBandLogoStorageKey(VIRULENT_EXCISION_ID)).toBe(
      `nexus_core_band_logo_${VIRULENT_EXCISION_ID}`
    );
    expect(getBandCoverStorageKey(MEDICAL_MALPRACTICE_ID)).toBe(
      `nexus_core_band_cover_${MEDICAL_MALPRACTICE_ID}`
    );
    expect(getBandLogoCacheKey(VIRULENT_EXCISION_ID)).not.toBe(
      getBandLogoCacheKey(MEDICAL_MALPRACTICE_ID)
    );
    expect(getBandCoverCacheKey('band:active')).toBe('');

    await cacheBandImage(VIRULENT_EXCISION_ID, 'logo', VIRULENT_LOGO);
    await cacheBandImage(VIRULENT_EXCISION_ID, 'cover', VIRULENT_COVER);
    await cacheBandImage(MEDICAL_MALPRACTICE_ID, 'logo', MEDICAL_LOGO);
    await cacheBandImage(MEDICAL_MALPRACTICE_ID, 'cover', MEDICAL_COVER);

    expect(localStorage.getItem(`nexus_core_band_logo_${VIRULENT_EXCISION_ID}`)).toBe(VIRULENT_LOGO);
    expect(localStorage.getItem(`nexus_core_band_cover_${VIRULENT_EXCISION_ID}`)).toBe(VIRULENT_COVER);
    expect(localStorage.getItem(`nexus_core_band_logo_${MEDICAL_MALPRACTICE_ID}`)).toBe(MEDICAL_LOGO);
    expect(localStorage.getItem(`nexus_core_band_cover_${MEDICAL_MALPRACTICE_ID}`)).toBe(MEDICAL_COVER);

    expect(await getCachedBandImage(VIRULENT_EXCISION_ID, 'logo')).toBe(VIRULENT_LOGO);
    expect(await getCachedBandImage(VIRULENT_EXCISION_ID, 'cover')).toBe(VIRULENT_COVER);
    expect(await getCachedBandImage(MEDICAL_MALPRACTICE_ID, 'logo')).toBe(MEDICAL_LOGO);
    expect(await getCachedBandImage(MEDICAL_MALPRACTICE_ID, 'cover')).toBe(MEDICAL_COVER);
  });

  it('prefers fresh Supabase public.bands URLs over stale local caches when they differ', async () => {
    localStorage.setItem(`nexus_core_band_logo_${VIRULENT_EXCISION_ID}`, MEDICAL_LOGO);
    localStorage.setItem(`nexus_core_band_cover_${VIRULENT_EXCISION_ID}`, MEDICAL_COVER);
    await cacheBandImage(VIRULENT_EXCISION_ID, 'logo', MEDICAL_LOGO);
    await cacheBandImage(VIRULENT_EXCISION_ID, 'cover', MEDICAL_COVER);

    await syncBandCachedMediaWithRemote({
      id: VIRULENT_EXCISION_ID,
      logo_url: VIRULENT_LOGO,
      cover_url: VIRULENT_COVER,
    });

    expect(localStorage.getItem(`nexus_core_band_logo_${VIRULENT_EXCISION_ID}`)).toBe(VIRULENT_LOGO);
    expect(localStorage.getItem(`nexus_core_band_cover_${VIRULENT_EXCISION_ID}`)).toBe(VIRULENT_COVER);
    expect(await getCachedBandImage(VIRULENT_EXCISION_ID, 'logo')).toBe(VIRULENT_LOGO);
    expect(await getCachedBandImage(VIRULENT_EXCISION_ID, 'cover')).toBe(VIRULENT_COVER);
  });

  it('clears stale non-data caches when Supabase band returns explicit empty artwork', async () => {
    localStorage.setItem(`nexus_core_band_logo_${MEDICAL_MALPRACTICE_ID}`, VIRULENT_LOGO);
    localStorage.setItem(`nexus_core_band_cover_${MEDICAL_MALPRACTICE_ID}`, VIRULENT_COVER);
    await cacheBandImage(MEDICAL_MALPRACTICE_ID, 'logo', VIRULENT_LOGO);
    await cacheBandImage(MEDICAL_MALPRACTICE_ID, 'cover', VIRULENT_COVER);

    await syncBandCachedMediaWithRemote({
      id: MEDICAL_MALPRACTICE_ID,
      logo_url: null,
      cover_url: '',
    });

    expect(localStorage.getItem(`nexus_core_band_logo_${MEDICAL_MALPRACTICE_ID}`)).toBeNull();
    expect(localStorage.getItem(`nexus_core_band_cover_${MEDICAL_MALPRACTICE_ID}`)).toBeNull();
    expect(await getCachedBandImage(MEDICAL_MALPRACTICE_ID, 'logo')).toBeNull();
    expect(await getCachedBandImage(MEDICAL_MALPRACTICE_ID, 'cover')).toBeNull();
  });

  it('scrubs legacy unscoped band image keys cleanly via clearLegacyUnscopedBandImageCaches', async () => {
    for (const key of LEGACY_UNSCOPED_BAND_IMAGE_LOCAL_KEYS) {
      localStorage.setItem(key, MEDICAL_LOGO);
    }
    localStorage.setItem('nexus_band_profile_v1_user123', JSON.stringify({ profileAvatarUrl: MEDICAL_LOGO }));
    localStorage.setItem(`nexus_core_band_logo_${VIRULENT_EXCISION_ID}`, VIRULENT_LOGO);

    const result = await clearLegacyUnscopedBandImageCaches();

    for (const key of LEGACY_UNSCOPED_BAND_IMAGE_LOCAL_KEYS) {
      expect(localStorage.getItem(key)).toBeNull();
      expect(result.removedLocalKeys).toContain(key);
    }
    expect(localStorage.getItem('nexus_band_profile_v1_user123')).toBeNull();
    // Preserves properly ID-scoped keys
    expect(localStorage.getItem(`nexus_core_band_logo_${VIRULENT_EXCISION_ID}`)).toBe(VIRULENT_LOGO);
  });

  it('never leaks Medical Malpractice artwork onto Virulent Excision (or vice versa) in resolveBandLogo/Cover', () => {
    const founderProfile = {
      id: '5403162d-1947-43aa-b5f6-38a1bd2a1b80',
      email: 'goregrindsickness@gmail.com',
      band_id: MEDICAL_MALPRACTICE_ID,
      band_name: 'Medical Malpractice',
      band_logo: MEDICAL_LOGO,
      band_cover: MEDICAL_COVER,
    };

    const virulentWithFreshUrls = {
      id: VIRULENT_EXCISION_ID,
      name: 'Virulent Excision',
      logo_url: VIRULENT_LOGO,
      cover_url: VIRULENT_COVER,
    };

    expect(doesActiveBandMatchUserPrimaryBand(virulentWithFreshUrls, founderProfile)).toBe(false);
    expect(resolveBandLogo(virulentWithFreshUrls, founderProfile, MEDICAL_LOGO)).toBe(VIRULENT_LOGO);
    expect(resolveBandCover(virulentWithFreshUrls, founderProfile, MEDICAL_COVER)).toBe(VIRULENT_COVER);

    // Switching to another band with empty remote URLs must NOT fall back to previous band artwork
    const brandNewEmptyBand = {
      id: '11111111-2222-3333-4444-555555555555',
      name: 'Apex Brutality',
      logo_url: '',
      cover_url: '',
    };
    expect(resolveBandLogo(brandNewEmptyBand, founderProfile, MEDICAL_LOGO)).toBe('');
    expect(resolveBandCover(brandNewEmptyBand, founderProfile, MEDICAL_COVER)).toBe('');
  });

  it('scopes feedCacheUtils band profile keys by concrete bandId', () => {
    const userId = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
    const veKey = getProfileCacheKey('band', userId, VIRULENT_EXCISION_ID);
    const mmKey = getProfileCacheKey('band', userId, MEDICAL_MALPRACTICE_ID);

    expect(veKey).not.toBe(mmKey);
    expect(veKey).toContain(VIRULENT_EXCISION_ID);
    expect(mmKey).toContain(MEDICAL_MALPRACTICE_ID);

    expect(getActiveProfileCacheKey('band', userId, VIRULENT_EXCISION_ID)).not.toBe(
      getActiveProfileCacheKey('band', userId, MEDICAL_MALPRACTICE_ID)
    );

    // Without a concrete bandId, band localStorage loader must never return unscoped shared data
    localStorage.setItem(`nexus_band_profile_v1_${userId}`, JSON.stringify({ profileAvatarUrl: MEDICAL_LOGO }));
    expect(loadProfileLocalStorageCache('band', userId, null)).toBeNull();

    localStorage.setItem(veKey, JSON.stringify({ profileAvatarUrl: VIRULENT_LOGO }));
    expect(loadProfileLocalStorageCache('band', userId, VIRULENT_EXCISION_ID)?.profileAvatarUrl).toBe(
      VIRULENT_LOGO
    );
    expect(loadProfileLocalStorageCache('band', userId, MEDICAL_MALPRACTICE_ID)).toBeNull();
  });

  it('renders header portal switcher pill with w-fit, compact horizontal padding, and balanced truncation', () => {
    const feedTopHeaderSrc = fs.readFileSync(
      path.resolve(__dirname, '../components/social/navigation/FeedTopHeader.tsx'),
      'utf8'
    );
    const pillBlockMatch = feedTopHeaderSrc.match(
      /data-testid="header-portal-switcher-pill"[\s\S]*?<\/button>/
    );
    expect(pillBlockMatch).not.toBeNull();
    const pillBlock = pillBlockMatch![0];

    expect(pillBlock).toContain('inline-flex flex-col items-center justify-center w-fit');
    expect(pillBlock).toContain('px-2.5 sm:px-3 py-1');
    expect(pillBlock).toContain('whitespace-nowrap');
    expect(pillBlock).toContain('truncate');
    expect(pillBlock).not.toContain('px-3.5 py-1.5');
    expect(pillBlock).not.toContain('justify-end gap-1.5');
  });
});
