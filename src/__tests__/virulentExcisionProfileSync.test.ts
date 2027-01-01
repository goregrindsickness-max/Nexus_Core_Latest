import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof (globalThis as any).Audio === 'undefined') {
    (globalThis as any).Audio = class MockAudio {
      preload = 'auto';
      src = '';
      volume = 1;
      currentTime = 0;
      duration = 0;
      paused = true;
      muted = false;
      addEventListener() {}
      removeEventListener() {}
      load() {}
      play() { return Promise.resolve(); }
      pause() {}
    };
  }
});

import {
  VIRULENT_EXCISION_BAND_ID,
  VIRULENT_EXCISION_CANONICAL_LOGO,
  VIRULENT_EXCISION_CANONICAL_COVER,
  VIRULENT_EXCISION_CANONICAL_BIO,
  sanitizeBandPayload,
  reconcileVirulentExcisionRecord,
  patchBandFields,
  upsertBandToDatabase,
} from '../services/bandService';
import { dedupeGenresCaseInsensitive, resolveBandBio } from '../utils/bandProfileUtils';
import { getEmbedUrl } from '../utils/socialFeedUtils';
import { cachedSupabaseQuery } from '../lib/supabaseQueryCache';
import { seedSupabaseTable } from './mocks';

const MIGUEL_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';

describe('Virulent Excision profile card & form sync fixes', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('deduplicates genres case-insensitively while preferring mixed/Title Case over ALL-CAPS duplicates', () => {
    expect(
      dedupeGenresCaseInsensitive([
        'BRUTAL DEATH METAL',
        'SLAMMING BDM',
        'Brutal Death Metal',
        'slamming bdm',
        'Death Metal',
        '  death metal  ',
        'NYDM',
        '',
      ])
    ).toEqual(['Brutal Death Metal', 'slamming bdm', 'Death Metal', 'NYDM']);

    expect(
      dedupeGenresCaseInsensitive([
        'BRUTAL DEATH METAL',
        'Brutal Death Metal',
        'SLAMMING BDM',
        'Slamming BDM',
        'Death Metal',
      ])
    ).toEqual(['Brutal Death Metal', 'Slamming BDM', 'Death Metal']);
  });

  it('sanitizeBandPayload deduplicates micro_genres and genre_tags case-insensitively preferring Title Case', () => {
    const clean = sanitizeBandPayload({
      id: VIRULENT_EXCISION_BAND_ID,
      band_name: 'Virulent Excision',
      micro_genres: ['BRUTAL DEATH METAL', 'SLAMMING BDM'],
      genre_tags: ['Brutal Death Metal', 'Slamming BDM', 'Technical BDM'],
      featured_youtube_url: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    });

    expect(clean.micro_genres).toEqual([
      'Brutal Death Metal',
      'Slamming BDM',
      'Technical BDM',
    ]);
    expect(clean.featured_youtube_url).toBe('https://music.youtube.com/watch?v=dQw4w9WgXcQ');
  });

  it('resolveBandBio respects explicitly cleared empty bio instead of falling back to cache or hardcoded VE text', () => {
    localStorage.setItem(`nexus_band_bio_${VIRULENT_EXCISION_BAND_ID}`, 'Stale cached bio');
    expect(
      resolveBandBio(
        {
          id: VIRULENT_EXCISION_BAND_ID,
          band_name: 'Virulent Excision',
          bio: '',
        },
        { id: MIGUEL_ID, email: 'goregrindsickness@gmail.com' }
      )
    ).toBe('');

    expect(
      resolveBandBio(
        {
          id: VIRULENT_EXCISION_BAND_ID,
          band_name: 'Virulent Excision',
          bio: 'Fresh saved bio',
        },
        { id: MIGUEL_ID, email: 'goregrindsickness@gmail.com' }
      )
    ).toBe('Fresh saved bio');
  });

  it('reconcileVirulentExcisionRecord preserves intentionally cleared bio while healing missing or truncated bio', () => {
    const miguelProfile = {
      id: MIGUEL_ID,
      email: 'goregrindsickness@gmail.com',
      full_name: 'Miguel Goregrinder Medina',
    };
    const baseValidVe = {
      id: VIRULENT_EXCISION_BAND_ID,
      creator_id: MIGUEL_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      logo_url: VIRULENT_EXCISION_CANONICAL_LOGO,
      cover_url: VIRULENT_EXCISION_CANONICAL_COVER,
      city: 'Denison',
      state_province: 'TX',
      country: 'USA',
      micro_genres: ['BRUTAL DEATH METAL', 'SLAMMING BDM'],
      is_verified: true,
      metal_archives_url: 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437',
      record_label: 'Comatose Music',
    };

    const cleared = reconcileVirulentExcisionRecord({ ...baseValidVe, bio: '' }, miguelProfile);
    expect(cleared.needsHeal).toBe(false);
    expect(cleared.patch.bio).toBeUndefined();

    const missing = reconcileVirulentExcisionRecord(baseValidVe, miguelProfile);
    expect(missing.needsHeal).toBe(true);
    expect(missing.patch.bio).toBe(VIRULENT_EXCISION_CANONICAL_BIO);
  });

  it('getEmbedUrl supports music.youtube.com, youtube.com, shorts, live, and youtu.be', () => {
    expect(getEmbedUrl('https://music.youtube.com/watch?v=abcDEF12345&si=xyz')).toBe(
      'https://www.youtube.com/embed/abcDEF12345'
    );
    expect(getEmbedUrl('https://www.youtube.com/watch?v=abcDEF12345')).toBe(
      'https://www.youtube.com/embed/abcDEF12345'
    );
    expect(getEmbedUrl('https://youtu.be/abcDEF12345?si=xyz')).toBe(
      'https://www.youtube.com/embed/abcDEF12345'
    );
    expect(getEmbedUrl('https://www.youtube.com/shorts/abcDEF12345')).toBe(
      'https://www.youtube.com/embed/abcDEF12345'
    );
    expect(getEmbedUrl('https://www.youtube.com/live/abcDEF12345')).toBe(
      'https://www.youtube.com/embed/abcDEF12345'
    );
  });

  it('patchBandFields and upsertBandToDatabase invalidate band:detail cache and sync/clear nexus_band_bio_', async () => {
    const veRow = {
      id: VIRULENT_EXCISION_BAND_ID,
      creator_id: MIGUEL_ID,
      band_name: 'Virulent Excision',
      custom_slug: 'virulent-excision',
      bio: 'Old bio',
      featured_youtube_url: 'https://youtu.be/oldVideo000',
    };
    seedSupabaseTable('bands', [veRow]);

    let calls = 0;
    const cacheKey = `band:detail:${VIRULENT_EXCISION_BAND_ID}`;
    await cachedSupabaseQuery(cacheKey, async () => {
      calls += 1;
      return { ...veRow };
    });
    expect(calls).toBe(1);

    await patchBandFields(VIRULENT_EXCISION_BAND_ID, { bio: 'Updated bio' });
    expect(localStorage.getItem(`nexus_band_bio_${VIRULENT_EXCISION_BAND_ID}`)).toBe('Updated bio');

    await cachedSupabaseQuery(cacheKey, async () => {
      calls += 1;
      return { ...veRow, bio: 'Updated bio' };
    });
    expect(calls).toBe(2);

    await upsertBandToDatabase({
      ...veRow,
      bio: '',
      featured_youtube_url: 'https://music.youtube.com/watch?v=newVideo111',
    });
    expect(localStorage.getItem(`nexus_band_bio_${VIRULENT_EXCISION_BAND_ID}`)).toBeNull();

    await cachedSupabaseQuery(cacheKey, async () => {
      calls += 1;
      return { ...veRow, bio: '', featured_youtube_url: 'https://music.youtube.com/watch?v=newVideo111' };
    });
    expect(calls).toBe(3);
  });
});
