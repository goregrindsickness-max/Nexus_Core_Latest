import { describe, it, expect, beforeEach } from 'vitest';
import {
  markReleaseDeletedInStorage,
  isDeletedRelease,
  getDeletedReleaseKeys,
  deduplicateDiscography,
} from '../lib/communityBands';

describe('Kill Everything discography isolation (Acts of Sadistic Cruelty)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('scopes markReleaseDeletedInStorage by band so VE deletion never hides Kill Everything', () => {
    markReleaseDeletedInStorage(
      'rel-ve-split-2022',
      'Acts of Sadistic Cruelty: 4 Way Split',
      'virulent excision'
    );
    markReleaseDeletedInStorage(
      'rel-ve-split-exact',
      'Acts of Sadistic Cruelty',
      'virulent excision'
    );

    const keys = getDeletedReleaseKeys();
    expect(keys.has('acts of sadistic cruelty')).toBe(false);
    expect(keys.has('acts of sadistic cruelty: 4 way split')).toBe(false);
    expect(keys.has('virulent excision:::acts of sadistic cruelty')).toBe(true);
    expect(keys.has('rel-ve-split-2022')).toBe(true);

    expect(
      isDeletedRelease('rel-ve-split-2022', 'Acts of Sadistic Cruelty', 'virulent excision')
    ).toBe(true);
    expect(
      isDeletedRelease(
        'a44f57e0-1a10-4039-b440-d727b47d9522',
        'Acts of Sadistic Cruelty',
        'Kill Everything'
      )
    ).toBe(false);
  });

  it('ignores legacy unscoped bare title keys when checking a specific band in deduplicateDiscography', () => {
    localStorage.setItem(
      'nexus_deleted_releases',
      JSON.stringify(['acts of sadistic cruelty', 'acts of sadistic cruelty: 4 way split'])
    );

    const releases = [
      {
        id: 'a44f57e0-1a10-4039-b440-d727b47d9522',
        title: 'Acts of Sadistic Cruelty',
        year: '2022',
        type: 'album' as const,
        tracks: [{ number: 1, title: 'Kill Everything - No Lives Matter', duration: '3:37' }],
      },
      {
        id: 'a32f90f0-cc16-4e5c-84ed-9a7858c760a0',
        title: 'Scorched Earth',
        year: '2018',
        type: 'album' as const,
        tracks: [{ number: 1, title: 'Kill Everything', duration: '4:35' }],
      },
    ];

    const result = deduplicateDiscography(releases, 'Kill Everything');
    expect(result.map((r) => r.title)).toEqual(
      expect.arrayContaining(['Acts of Sadistic Cruelty', 'Scorched Earth'])
    );
    expect(result).toHaveLength(2);
  });
});
