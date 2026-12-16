import { describe, it, expect } from 'vitest';
import {
  resolveProfileEntityCategory,
  isPersonalProfileTarget,
  resolveFollowTargetUuid,
  mergePostDataSafely,
  doesPostBelongOnProfileTimeline,
  sortPostsNewestFirst,
  type TimelineTargetDescriptor,
} from '@/src/utils/profileTimelineAndFollows';
import {
  isEntityTargetObject,
  getTargetFollowKeys,
  isProfileFollowedGlobally,
  saveFollowStateGlobally,
} from '@/src/utils/followSyncService';

describe('Profile Card Timeline & Followers Invariants', () => {
  const ROBERT_UUID = '11111111-2222-4333-8444-555555555555';
  const AFFILIATED_BAND_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const MIGUEL_UUID = '99999999-8888-4777-8666-555555555555';
  const VIRULENT_UUID = 'cbddb810-259b-4230-9968-3d402dfdb872';

  const robertProfile = {
    id: `real-p-${ROBERT_UUID}`,
    raw_id: ROBERT_UUID,
    name: 'Robert Torres',
    full_name: 'Robert Torres',
    console_handle: '@roberttorres',
    email: 'robert@example.com',
    account_type: 'industry_pro',
    role: 'Industry Pro',
    isPersonal: true,
    type: 'user',
    // Affiliated band metadata on the user's profiles row must NEVER turn their personal card into a Band card
    band_id: AFFILIATED_BAND_UUID,
    band_name: 'Some Affiliated Band',
  };

  const virulentBandProfile = {
    id: VIRULENT_UUID,
    raw_id: VIRULENT_UUID,
    band_id: VIRULENT_UUID,
    name: 'Virulent Excision',
    band_name: 'Virulent Excision',
    role: 'Band',
    type: 'band',
    isBandProfile: true,
    isPersonal: false,
  };

  it('classifies personal profiles (including ones with affiliated band_id) as personal even under Band/ProfileCard fallback', () => {
    expect(resolveProfileEntityCategory(robertProfile, 'band', 'band')).toBe('personal');
    expect(isPersonalProfileTarget(robertProfile, 'band', 'band')).toBe(true);

    const fanProfile = {
      id: ROBERT_UUID,
      name: 'Robert Torres',
      account_type: 'fan',
      band_id: AFFILIATED_BAND_UUID,
    };
    expect(resolveProfileEntityCategory(fanProfile, 'band', 'band')).toBe('personal');

    expect(resolveProfileEntityCategory(virulentBandProfile, 'personal', 'industry_pro')).toBe('band');
    expect(isPersonalProfileTarget(virulentBandProfile)).toBe(false);
  });

  it('resolves follow target UUID to personal id (stripping real-p- prefix) instead of affiliated band_id', () => {
    expect(resolveFollowTargetUuid(robertProfile)).toBe(ROBERT_UUID);
    expect(resolveFollowTargetUuid(virulentBandProfile)).toBe(VIRULENT_UUID);
  });

  it('isolates personal profile follow keys from affiliated band_id / band_name in followSyncService', () => {
    expect(isEntityTargetObject(robertProfile)).toBe(false);
    expect(isEntityTargetObject(virulentBandProfile)).toBe(true);

    const robertKeys = getTargetFollowKeys(robertProfile);
    expect(robertKeys).toContain(ROBERT_UUID);
    expect(robertKeys).toContain('robert torres');
    expect(robertKeys).not.toContain(AFFILIATED_BAND_UUID);
    expect(robertKeys).not.toContain('some affiliated band');

    // Following the affiliated band must NOT mark Robert Torres as followed
    const affiliatedBand = {
      id: AFFILIATED_BAND_UUID,
      band_id: AFFILIATED_BAND_UUID,
      band_name: 'Some Affiliated Band',
      name: 'Some Affiliated Band',
      isBandProfile: true,
      type: 'band',
    };
    saveFollowStateGlobally(affiliatedBand, true, MIGUEL_UUID);
    expect(isProfileFollowedGlobally(affiliatedBand, undefined, MIGUEL_UUID)).toBe(true);
    expect(isProfileFollowedGlobally(robertProfile, undefined, MIGUEL_UUID)).toBe(false);
  });

  it('safely merges string author fields without spreading characters into numeric keys', () => {
    const merged = mergePostDataSafely(
      { author: 'Robert Torres', content: 'New riffs tonight' },
      { author: { id: ROBERT_UUID, handle: '@roberttorres' } }
    );

    expect(merged.author).toEqual({
      id: ROBERT_UUID,
      handle: '@roberttorres',
      name: 'Robert Torres',
    });
    expect((merged.author as any)['0']).toBeUndefined();
  });

  it('includes all of Robert Torres personal posts on his profile timeline (UUID, prefixed UUID, string author, handle, musician badge, and directed wall posts) while excluding separate entity workspace posts', () => {
    const robertDescriptor: TimelineTargetDescriptor = {
      viewedCategory: 'personal',
      isEffYou: false,
      targetIds: [ROBERT_UUID, `real-p-${ROBERT_UUID}`],
      ownerIds: [ROBERT_UUID],
      strictEntityOnlyIds: [],
      targetNames: ['Robert Torres'],
      targetHandles: ['@roberttorres'],
      targetEmail: 'robert@example.com',
      loggedInIds: [MIGUEL_UUID],
      loggedInNames: ['Miguel Goregrinder'],
      loggedInHandles: ['@miguel'],
    };

    // 1. Standard personal post matched by UUID
    const postByUuid = {
      id: 'p1',
      profile_id: ROBERT_UUID,
      content: 'Checking out the show tonight!',
      data: {
        author: { id: ROBERT_UUID, name: 'Robert Torres', role: 'Industry Pro' },
        workspace_type: 'social',
      },
    };
    expect(doesPostBelongOnProfileTimeline(postByUuid, postByUuid.data, robertDescriptor)).toBe(true);

    // 2. Post with string author & prefixed profile_id
    const postWithStringAuthor = {
      id: 'p2',
      profile_id: `real-p-${ROBERT_UUID}`,
      content: 'Spinning old school death metal',
      data: { author: 'Robert Torres' },
    };
    expect(doesPostBelongOnProfileTimeline(postWithStringAuthor, postWithStringAuthor.data, robertDescriptor)).toBe(true);

    // 3. Post authored by Robert with an Artist role badge under his personal name (not an explicit entity workspace)
    const postWithArtistRoleBadge = {
      id: 'p3',
      profile_id: ROBERT_UUID,
      content: 'Tracking guitars at home',
      data: {
        author: { id: ROBERT_UUID, name: 'Robert Torres', handle: '@roberttorres', role: 'Artist' },
      },
    };
    expect(doesPostBelongOnProfileTimeline(postWithArtistRoleBadge, postWithArtistRoleBadge.data, robertDescriptor)).toBe(true);

    // 4. Directed wall post written by Miguel onto Robert's wall
    const wallPostToRobert = {
      id: 'p4',
      profile_id: ROBERT_UUID,
      content: 'Great set last night Robert!',
      data: {
        is_timeline_post: true,
        target_profile_id: ROBERT_UUID,
        target_profile_name: 'Robert Torres',
        author: { id: MIGUEL_UUID, name: 'Miguel Goregrinder' },
      },
    };
    expect(doesPostBelongOnProfileTimeline(wallPostToRobert, wallPostToRobert.data, robertDescriptor)).toBe(true);

    // 5. Explicit band workspace post published under a separate band entity must stay off personal timeline
    const bandWorkspacePost = {
      id: 'p5',
      profile_id: ROBERT_UUID,
      content: 'New album out Friday!',
      data: {
        workspace_type: 'band',
        band_id: AFFILIATED_BAND_UUID,
        author: { name: 'Some Affiliated Band', isBand: true, workspace_type: 'band' },
      },
    };
    expect(doesPostBelongOnProfileTimeline(bandWorkspacePost, bandWorkspacePost.data, robertDescriptor)).toBe(false);

    // 6. Unrelated post by Miguel must NOT leak onto Robert's timeline
    const miguelPost = {
      id: 'p6',
      profile_id: MIGUEL_UUID,
      content: 'Miguel solo update',
      data: {
        author: { id: MIGUEL_UUID, name: 'Miguel Goregrinder', handle: '@miguel' },
      },
    };
    expect(doesPostBelongOnProfileTimeline(miguelPost, miguelPost.data, robertDescriptor)).toBe(false);
  });

  it('sorts timeline posts newest-first reliably', () => {
    const sorted = sortPostsNewestFirst([
      { id: 'old', created_at: '2026-01-01T10:00:00Z' },
      { id: 'newest', created_at: '2026-03-15T12:00:00Z' },
      { id: 'mid', created_at: '2026-02-10T08:00:00Z' },
    ]);
    expect(sorted.map((p) => p.id)).toEqual(['newest', 'mid', 'old']);
  });
});
