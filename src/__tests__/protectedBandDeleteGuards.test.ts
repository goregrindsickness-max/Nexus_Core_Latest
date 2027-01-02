import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  communityBandManager,
  isProtectedCommunityBand,
  purgeDeletedAndZombieBands,
} from '../lib/communityBands';
import {
  getSupabaseTableRows,
  resetSupabaseMockStore,
  seedSupabaseTable,
} from './mocks/supabaseMock';

describe('protected band delete guards & removal of silent auto-deletes', () => {
  beforeEach(() => {
    resetSupabaseMockStore();
    localStorage.clear();
  });

  it('recognizes protected bands by id, name, and slug', () => {
    expect(isProtectedCommunityBand('cbddb810-259b-4230-9968-3d402dfdb872')).toBe(true);
    expect(isProtectedCommunityBand('Virulent Excision')).toBe(true);
    expect(isProtectedCommunityBand('Jungle Rot')).toBe(true);
    expect(isProtectedCommunityBand('exhumed')).toBe(true);
    expect(isProtectedCommunityBand('abominable-putridity')).toBe(true);
    expect(isProtectedCommunityBand('Testament')).toBe(true);
    expect(isProtectedCommunityBand('Disgorge')).toBe(true);
    expect(isProtectedCommunityBand('Morbid Angel')).toBe(true);
    expect(isProtectedCommunityBand('random-unprotected-band-xyz')).toBe(false);
  });

  it('blocks deleteCommunityBand from deleting protected bands in Supabase or local cache', async () => {
    const veId = 'cbddb810-259b-4230-9968-3d402dfdb872';
    const jrId = '3a49d4fd-deab-4f39-b7fd-75875ab50687';

    seedSupabaseTable('bands', [
      { id: veId, band_name: 'Virulent Excision', custom_slug: 'virulent-excision' },
      { id: jrId, band_name: 'Jungle Rot', custom_slug: 'jungle-rot' },
    ]);
    communityBandManager.upsertBand(
      { id: jrId, name: 'Jungle Rot', custom_slug: 'jungle-rot' } as any,
      { isNew: true, skipRemoteSync: true }
    );

    const veRes = await communityBandManager.deleteCommunityBand(veId, true);
    expect(veRes.success).toBe(false);
    expect(veRes.error).toContain('Protected community band');

    const jrRes = await communityBandManager.deleteCommunityBand(jrId, true);
    expect(jrRes.success).toBe(false);
    expect(jrRes.error).toContain('Protected community band');

    const rows = getSupabaseTableRows('bands');
    expect(rows.map((r: any) => r.id).sort()).toEqual([jrId, veId].sort());
  });

  it('keeps purgeDeletedAndZombieBands strictly client-side with zero Supabase deletes', () => {
    seedSupabaseTable('bands', [
      { id: '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda', band_name: 'Artist', custom_slug: 'artist' },
    ]);
    purgeDeletedAndZombieBands();
    expect(getSupabaseTableRows('bands')).toHaveLength(1);
  });

  it('removes silent auto-deletes from communityBands.ts and guards SettingsView.tsx', () => {
    const cbSource = readFileSync(resolve(process.cwd(), 'src/lib/communityBands.ts'), 'utf8');
    const settingsSource = readFileSync(
      resolve(process.cwd(), 'src/components/SettingsView.tsx'),
      'utf8'
    );

    // Only deleteCommunityBand may still call .from('bands').delete()
    const bandDeleteMatches = cbSource.match(/\.from\('bands'\)\s*\.delete\(\)/g) || [];
    // Lines 2301-2303 (3) + 2374 (1) + 2378 (1) = 5 inside deleteCommunityBand only (down from 7)
    expect(bandDeleteMatches).toHaveLength(5);
    expect(cbSource).not.toContain("client.from('bands').delete().eq('id', b.id).then");
    expect(cbSource).not.toContain('9a9ffdd0-ac8c-4003-8735-7b7d5c354dda,custom_slug.eq.artist');

    expect(settingsSource).toContain('isProtectedCommunityBand(');
  });
});
