import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  VIRULENT_EXCISION_BAND_ID,
  MEDICAL_MALPRACTICE_BAND_ID,
  VIRULENT_EXCISION_CANONICAL_LOGO,
  VIRULENT_EXCISION_CANONICAL_COVER,
  VIRULENT_EXCISION_CANONICAL_BIO,
  isMedicalMalpracticeContaminatedMediaUrl,
  reconcileVirulentExcisionRecord,
  verifyAndResyncBandLogo,
} from '../services/bandService';
import { useUserProfileState } from '../hooks/useUserProfileState';
import { seedSupabaseTable, getSupabaseTableRows } from './mocks';

const MIGUEL_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
const MM_LOGO =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1797460204899.webp';
const MM_COVER =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_1797464515926.webp';

describe('Virulent Excision self-heal & cross-band save isolation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('detects real Medical Malpractice storage URLs on cyjnpuneruonskfzpmqo while ignoring mock URLs', () => {
    expect(isMedicalMalpracticeContaminatedMediaUrl(MM_LOGO)).toBe(true);
    expect(isMedicalMalpracticeContaminatedMediaUrl(MM_COVER)).toBe(true);
    expect(
      isMedicalMalpracticeContaminatedMediaUrl(
        'https://mock.supabase.co/storage/v1/object/public/avatars/band-logo_1797460204899.webp'
      )
    ).toBe(false);
    expect(isMedicalMalpracticeContaminatedMediaUrl(VIRULENT_EXCISION_CANONICAL_LOGO)).toBe(false);
  });

  it('heals corrupted Virulent Excision DB record while preserving non-contaminated fields and leaving other bands untouched', () => {
    const miguelProfile = {
      id: MIGUEL_ID,
      email: 'goregrindsickness@gmail.com',
      full_name: 'Miguel Goregrinder Medina',
    };

    const corruptedVe = {
      id: VIRULENT_EXCISION_BAND_ID,
      creator_id: MIGUEL_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      logo_url: MM_LOGO,
      cover_url: MM_COVER,
      bio: 'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam.',
      city: 'USA',
      state_province: null,
      country: null,
      micro_genres: ['Groovy Goregrind', 'Cybergrind'],
      is_verified: false,
      metal_archives_url: null,
      record_label: null,
      booking_email: 'booking@virulent.example',
    };

    const healed = reconcileVirulentExcisionRecord(corruptedVe, miguelProfile);
    expect(healed.needsHeal).toBe(true);
    expect(healed.patch.logo_url).toBe(VIRULENT_EXCISION_CANONICAL_LOGO);
    expect(healed.patch.cover_url).toBe(VIRULENT_EXCISION_CANONICAL_COVER);
    expect(healed.patch.bio).toBe(VIRULENT_EXCISION_CANONICAL_BIO);
    expect(healed.patch.city).toBe('Denison');
    expect(healed.patch.state_province).toBe('TX');
    expect(healed.patch.country).toBe('USA');
    expect(healed.patch.micro_genres).toEqual(['Brutal Death Metal', 'Death Metal', 'Slamming BDM']);
    expect(healed.patch.is_verified).toBe(true);
    expect(healed.patch.metal_archives_url).toBe(
      'https://www.metal-archives.com/bands/Virulent_Excision/3540459437'
    );
    expect(healed.patch.record_label).toBe('Comatose Music');
    // Preserves non-corrupt custom fields
    expect(healed.band.booking_email).toBe('booking@virulent.example');
    expect(healed.band.homebase).toBe('Denison, TX, USA');

    // Legitimate custom VE edits must NOT be overwritten
    const customVe = {
      id: VIRULENT_EXCISION_BAND_ID,
      creator_id: MIGUEL_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      logo_url: 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/custom_ve_new.webp',
      cover_url: 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/custom_ve_new.webp',
      bio: 'Custom updated tour bio for 2027.',
      city: 'Dallas',
      state_province: 'TX',
      country: 'USA',
      micro_genres: ['Brutal Death Metal', 'Technical BDM'],
      is_verified: true,
      metal_archives_url: 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437',
      record_label: 'Comatose Music',
    };
    const untouched = reconcileVirulentExcisionRecord(customVe, miguelProfile);
    expect(untouched.needsHeal).toBe(false);
    expect(untouched.patch).toEqual({});

    // Unrelated band (Medical Malpractice) must never be modified
    const medicalBand = {
      id: MEDICAL_MALPRACTICE_BAND_ID,
      creator_id: MIGUEL_ID,
      band_name: 'Medical Malpractice',
      logo_url: MM_LOGO,
      cover_url: MM_COVER,
      micro_genres: ['Groovy Goregrind'],
    };
    const mmRes = reconcileVirulentExcisionRecord(medicalBand, miguelProfile);
    expect(mmRes.needsHeal).toBe(false);
    expect(mmRes.band.logo_url).toBe(MM_LOGO);
  });

  it('verifyAndResyncBandLogo refuses empty or unscoped bandId and never mutates other bands in localStorage', () => {
    const existingActiveBand = {
      id: VIRULENT_EXCISION_BAND_ID,
      band_name: 'Virulent Excision',
      logo_url: VIRULENT_EXCISION_CANONICAL_LOGO,
    };
    const existingRegistered = [
      existingActiveBand,
      {
        id: MEDICAL_MALPRACTICE_BAND_ID,
        band_name: 'Medical Malpractice',
        logo_url: MM_LOGO,
      },
    ];
    localStorage.setItem('nexus_active_band', JSON.stringify(existingActiveBand));
    localStorage.setItem('nexus_registered_bands', JSON.stringify(existingRegistered));

    verifyAndResyncBandLogo(MM_LOGO, undefined);
    verifyAndResyncBandLogo(MM_LOGO, '');
    verifyAndResyncBandLogo(MM_LOGO, 'band:active');

    const activeAfter = JSON.parse(localStorage.getItem('nexus_active_band') || '{}');
    expect(activeAfter.logo_url).toBe(VIRULENT_EXCISION_CANONICAL_LOGO);
    const regAfter = JSON.parse(localStorage.getItem('nexus_registered_bands') || '[]');
    expect(regAfter[0].logo_url).toBe(VIRULENT_EXCISION_CANONICAL_LOGO);
    expect(regAfter[1].logo_url).toBe(MM_LOGO);
  });

  it('useUserProfileState.saveProfileData in band mode patches only explicitly changed fields without leaking personal genres, location, or unverified status', async () => {
    const veRow = {
      id: VIRULENT_EXCISION_BAND_ID,
      creator_id: MIGUEL_ID,
      user_id: MIGUEL_ID,
      owner_id: MIGUEL_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      logo_url: VIRULENT_EXCISION_CANONICAL_LOGO,
      cover_url: VIRULENT_EXCISION_CANONICAL_COVER,
      city: 'Denison',
      state_province: 'TX',
      country: 'USA',
      micro_genres: ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'],
      is_verified: true,
      bio: VIRULENT_EXCISION_CANONICAL_BIO,
    };
    seedSupabaseTable('bands', [veRow]);

    const userProfile = {
      id: MIGUEL_ID,
      email: 'goregrindsickness@gmail.com',
      full_name: 'Miguel Goregrinder Medina',
      city: 'USA',
      genres: ['Groovy Goregrind', 'Cybergrind'],
      top_song_url: 'https://youtu.be/testAnthemVe',
      band_id: MEDICAL_MALPRACTICE_BAND_ID,
      band_logo: MM_LOGO,
      band_cover: MM_COVER,
    };

    let hookState: ReturnType<typeof useUserProfileState> | null = null;
    function Harness() {
      hookState = useUserProfileState({
        userProfile,
        portalRole: 'band',
        activeBand: veRow,
      });
      return null;
    }

    renderToStaticMarkup(React.createElement(Harness));
    expect(hookState).not.toBeNull();
    expect(hookState!.profileAvatarUrl).toBe(VIRULENT_EXCISION_CANONICAL_LOGO);
    expect(hookState!.profileCoverUrl).toBe(VIRULENT_EXCISION_CANONICAL_COVER);
    expect(hookState!.profileGenres).toEqual(['Brutal Death Metal', 'Death Metal', 'Slamming BDM']);
    expect(hookState!.profileLocation).toBe('Denison, TX, USA');

    hookState!.saveProfileData();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 25));

    const updatedDbRow = getSupabaseTableRows('bands').find((r) => r.id === VIRULENT_EXCISION_BAND_ID);
    expect(updatedDbRow?.featured_youtube_url).toBe('https://youtu.be/testAnthemVe');
    expect(updatedDbRow?.bio).toBe(VIRULENT_EXCISION_CANONICAL_BIO);
    expect(updatedDbRow?.logo_url).toBe(VIRULENT_EXCISION_CANONICAL_LOGO);
    expect(updatedDbRow?.cover_url).toBe(VIRULENT_EXCISION_CANONICAL_COVER);
    expect(updatedDbRow?.city).toBe('Denison');
    expect(updatedDbRow?.state_province).toBe('TX');
    expect(updatedDbRow?.is_verified).toBe(true);
    expect(updatedDbRow?.micro_genres).toEqual(['Brutal Death Metal', 'Death Metal', 'Slamming BDM']);
  });
});
