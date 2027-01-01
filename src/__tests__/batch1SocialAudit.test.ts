import { describe, it, expect, vi, beforeEach } from 'vitest';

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
  isVerifiedOwnerAccount,
  resolveWorkspaceBioPreview,
  persistLabelImageToSupabase,
} from '../components/social/drawers/LeftProfileDrawer';
import {
  resolveMatchedProfileWorkspaceAvatar,
  resolveWorkspaceFeedActor,
  resolveWorkspaceSceneContext,
  persistWorkspaceSceneCategory,
} from '../components/social/FeedViewRouter';
import {
  getFeedFilterSelectedChipClass,
  getEmptyStateLabel,
} from '../components/social/feed/FeedFilterBar';
import { resolvePublicProfileCardKind } from '../components/social/modals/PublicProfileModal';
import { fetchCreativeRecordWithMissCache } from '../components/portals/Creative/ProfileCard';
import { resolvePromoterCustomEventsScopeId } from '../components/portals/Promoter/ProfileCard';
import { loadSceneCategoryOffline } from '../utils/sceneCategories';

function createMockSupabase() {
  const updates: Array<{ table: string; payload: any; filters: Array<[string, any]> }> = [];
  const upserts: Array<{ table: string; payload: any }> = [];

  const client = {
    from: (table: string) => ({
      update: (payload: any) => {
        const filters: Array<[string, any]> = [];
        const record = { table, payload, filters };
        updates.push(record);
        const chain: any = {
          eq: (col: string, val: any) => {
            filters.push([col, val]);
            const result = Promise.resolve({ data: [payload], error: null });
            (result as any).select = () => Promise.resolve({ data: [payload], error: null });
            return result;
          },
        };
        return chain;
      },
      upsert: (payload: any) => {
        upserts.push({ table, payload });
        return Promise.resolve({ data: payload, error: null });
      },
    }),
  };

  return { client, updates, upserts };
}

describe('Batch 1 Social Audit Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('LeftProfileDrawer owner gate & workspace scoping', () => {
    it('strictly gates isVerifiedOwnerAccount and ignores localStorage spoofing', () => {
      localStorage.setItem('nexus_is_admin', 'true');
      localStorage.setItem('nexus_is_owner', 'true');
      localStorage.setItem('nexus_dev_mode', 'true');

      expect(isVerifiedOwnerAccount(null)).toBe(false);
      expect(isVerifiedOwnerAccount({ id: 'u1', email: 'fan@example.com', role: 'fan' })).toBe(false);
      expect(
        isVerifiedOwnerAccount(
          { id: 'u1', email: 'fan@example.com', role: 'band' },
          () => false
        )
      ).toBe(false);

      expect(isVerifiedOwnerAccount({ id: 'u2', email: 'goregrindsickness@gmail.com' })).toBe(true);
      expect(isVerifiedOwnerAccount({ id: 'u3', is_admin: true })).toBe(true);
      expect(
        isVerifiedOwnerAccount({ id: 'u4', email: 'alt@example.com' }, () => true)
      ).toBe(true);
    });

    it('scopes workspace bio previews without leaking personal profileBlurb', () => {
      const personalBlurb = 'Personal fan bio';
      const userProfile = {
        bio: 'Profile bio fallback',
        promoter_bio: 'Underground venue promoter',
        creative_metadata: { bio: 'Extreme metal logo artist' },
        label_metadata: { description: 'Independent brutal death label' },
      };
      const activeBand = { id: 'b1', bio: 'Touring death metal trio' };

      expect(resolveWorkspaceBioPreview('band', activeBand, userProfile, personalBlurb)).toBe(
        'Touring death metal trio'
      );
      expect(resolveWorkspaceBioPreview('promoter', activeBand, userProfile, personalBlurb)).toBe(
        'Underground venue promoter'
      );
      expect(resolveWorkspaceBioPreview('creative', activeBand, userProfile, personalBlurb)).toBe(
        'Extreme metal logo artist'
      );
      expect(resolveWorkspaceBioPreview('label', activeBand, userProfile, personalBlurb)).toBe(
        'Independent brutal death label'
      );
      expect(resolveWorkspaceBioPreview('promoter', activeBand, {}, personalBlurb)).toBe('');
      expect(resolveWorkspaceBioPreview('creative', activeBand, {}, personalBlurb)).toBe('');
      expect(resolveWorkspaceBioPreview('label', activeBand, {}, personalBlurb)).toBe('');
      expect(resolveWorkspaceBioPreview('fan_only', activeBand, userProfile, personalBlurb)).toBe(
        personalBlurb
      );
    });

    it('persists label avatar and banner crops to both profiles and labels tables', async () => {
      const { client, updates } = createMockSupabase();
      const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
      const userId1 = '11111111-1111-4111-8111-111111111111';
      const userId2 = '22222222-2222-4222-8222-222222222222';

      await persistLabelImageToSupabase(
        client,
        { id: userId1, label_id: 'lbl-99', label_metadata: { existing: true } },
        'avatar',
        'https://cdn.example.com/label-logo.png'
      );

      expect(updates).toHaveLength(2);
      expect(updates[0].table).toBe('profiles');
      expect(updates[0].filters).toEqual([['id', userId1]]);
      expect(updates[0].payload.label_metadata.label_avatar).toBe('https://cdn.example.com/label-logo.png');
      expect(updates[0].payload.label_metadata.existing).toBe(true);
      expect(updates[0].payload.label_metadata.logo_url).toBe('https://cdn.example.com/label-logo.png');
      expect(updates[0].payload.label_metadata.avatar_url).toBe('https://cdn.example.com/label-logo.png');

      expect(updates[1].table).toBe('labels');
      expect(updates[1].filters).toEqual([['id', 'lbl-99']]);
      expect(updates[1].payload.logo_url).toBe('https://cdn.example.com/label-logo.png');
      expect(dispatchSpy).toHaveBeenCalled();

      // Fallback to owner_id when label_id is absent or equals user.id
      const fallbackMock = createMockSupabase();
      await persistLabelImageToSupabase(
        fallbackMock.client,
        { id: userId2 },
        'cover',
        'https://cdn.example.com/label-banner.png'
      );
      expect(fallbackMock.updates[0].payload.label_metadata.label_banner).toBe(
        'https://cdn.example.com/label-banner.png'
      );
      expect(fallbackMock.updates[1].table).toBe('labels');
      expect(fallbackMock.updates[1].filters).toEqual([['owner_id', userId2]]);
      expect(
        fallbackMock.updates[1].payload.banner_url || fallbackMock.updates[1].payload.cover_url
      ).toBe('https://cdn.example.com/label-banner.png');

      // Safe no-op on missing inputs
      const noopMock = createMockSupabase();
      await persistLabelImageToSupabase(noopMock.client, null, 'avatar', 'https://cdn.example.com/a.png');
      expect(noopMock.upserts).toHaveLength(0);
      expect(noopMock.updates).toHaveLength(0);
    });
  });

  describe('FeedViewRouter actor identity, avatars & workspace scene persistence', () => {
    it('reads real stored workspace avatar columns/metadata for non-self profiles', () => {
      expect(
        resolveMatchedProfileWorkspaceAvatar('creative', {
          creative_avatar: 'https://cdn.example.com/creative.png',
        })
      ).toBe('https://cdn.example.com/creative.png');

      expect(
        resolveMatchedProfileWorkspaceAvatar('promoter', {
          promoter_metadata: { logo_url: 'https://cdn.example.com/promoter.png' },
        })
      ).toBe('https://cdn.example.com/promoter.png');

      expect(
        resolveMatchedProfileWorkspaceAvatar('label', {
          label_metadata: { avatar_url: 'https://cdn.example.com/label.png' },
        })
      ).toBe('https://cdn.example.com/label.png');

      expect(resolveMatchedProfileWorkspaceAvatar('label', null)).toBeUndefined();
    });

    it('stamps active workspace persona instead of personal identity on feed actors', () => {
      const userProfile = {
        id: 'u1',
        full_name: 'Personal Name',
        avatar_url: 'https://cdn.example.com/personal.png',
        promoter_brand: 'Pit Booking Co',
        promoter_logo: 'https://cdn.example.com/pit.png',
        creative_business_name: 'Rotten Ink Studio',
        creative_avatar: 'https://cdn.example.com/ink.png',
        label_company_name: 'Blastbeat Records',
        label_avatar: 'https://cdn.example.com/blast.png',
      };
      const activeBand = {
        id: 'band-42',
        name: 'Grim Relic',
        logo_url: 'https://cdn.example.com/grim.png',
      };

      const bandActor = resolveWorkspaceFeedActor('band', activeBand, userProfile, 'https://cdn.example.com/personal.png');
      expect(bandActor.workspaceType).toBe('band');
      expect(bandActor.isBand).toBe(true);
      expect(bandActor.bandId).toBe('band-42');
      expect(bandActor.actorName).toBe('Grim Relic');
      expect(bandActor.actorAvatar).toBe('https://cdn.example.com/grim.png');

      const promoterActor = resolveWorkspaceFeedActor('promoter', activeBand, userProfile, 'https://cdn.example.com/personal.png');
      expect(promoterActor.workspaceType).toBe('promoter');
      expect(promoterActor.actorName).toBe('Pit Booking Co');
      expect(promoterActor.actorAvatar).not.toBe('https://cdn.example.com/personal.png');

      const creativeActor = resolveWorkspaceFeedActor('creative', activeBand, userProfile, 'https://cdn.example.com/personal.png');
      expect(creativeActor.workspaceType).toBe('creative');
      expect(creativeActor.actorName).toBe('Rotten Ink Studio');
      expect(creativeActor.actorAvatar).not.toBe('https://cdn.example.com/personal.png');

      const labelActor = resolveWorkspaceFeedActor('label', activeBand, userProfile, 'https://cdn.example.com/personal.png');
      expect(labelActor.workspaceType).toBe('label');
      expect(labelActor.actorName).toBe('Blastbeat Records');
      expect(labelActor.actorAvatar).not.toBe('https://cdn.example.com/personal.png');
    });

    it('routes scene_category reads and writes to bands, labels, or profiles cleanly', async () => {
      const bandCtx = resolveWorkspaceSceneContext(
        'band',
        { id: 'b-77', scene_category: 'extreme_metal' },
        { id: 'u-1', scene_category: 'hip_hop' }
      );
      expect(bandCtx.scopeKind).toBe('band');
      expect(bandCtx.offlineKey).toBe('band:b-77');
      expect(bandCtx.currentScene).toBe('extreme_metal');

      const labelCtx = resolveWorkspaceSceneContext('label', null, {
        id: 'u-1',
        label_id: 'lbl-55',
        label_metadata: { scene_category: 'punk_hardcore' },
        scene_category: 'electronic',
      });
      expect(labelCtx.scopeKind).toBe('label');
      expect(labelCtx.offlineKey).toBe('label:lbl-55');
      expect(labelCtx.currentScene).toBe('punk_hardcore');

      const bandDb = createMockSupabase();
      await persistWorkspaceSceneCategory({
        portalRole: 'band',
        activeBand: { id: 'b-77' },
        userProfile: { id: 'u-1' },
        nextScene: 'metal',
        supabase: bandDb.client,
      });
      expect(bandDb.updates).toHaveLength(1);
      expect(bandDb.updates[0].table).toBe('bands');
      expect(bandDb.updates[0].filters).toEqual([['id', 'b-77']]);
      expect(bandDb.updates[0].payload).toEqual({ scene_category: 'metal' });
      expect(loadSceneCategoryOffline('band:b-77')).toBe('metal');

      const labelDb = createMockSupabase();
      await persistWorkspaceSceneCategory({
        portalRole: 'label',
        activeBand: null,
        userProfile: { id: 'u-1', label_id: 'lbl-55', label_metadata: { name: 'Test Label' } },
        nextScene: 'punk_hardcore',
        supabase: labelDb.client,
      });
      expect(labelDb.updates).toHaveLength(2);
      expect(labelDb.updates[0].table).toBe('labels');
      expect(labelDb.updates[0].filters).toEqual([['id', 'lbl-55']]);
      expect(labelDb.updates[0].payload).toEqual({ scene_category: 'punk_hardcore' });
      expect(labelDb.updates[1].table).toBe('profiles');
      expect(labelDb.updates[1].filters).toEqual([['id', 'u-1']]);
      expect(labelDb.updates[1].payload.label_metadata.scene_category).toBe('punk_hardcore');
      expect(loadSceneCategoryOffline('label:lbl-55')).toBe('punk_hardcore');

      const profileDb = createMockSupabase();
      await persistWorkspaceSceneCategory({
        portalRole: 'fan_only',
        activeBand: null,
        userProfile: { id: 'u-9' },
        nextScene: 'hip_hop',
        supabase: profileDb.client,
      });
      expect(profileDb.updates).toHaveLength(1);
      expect(profileDb.updates[0].table).toBe('profiles');
      expect(profileDb.updates[0].filters).toEqual([['id', 'u-9']]);
      expect(profileDb.updates[0].payload).toEqual({ scene_category: 'hip_hop' });
      expect(loadSceneCategoryOffline('profile:u-9')).toBe('hip_hop');
    });
  });

  describe('FeedFilterBar empty state & chip accent normalization', () => {
    it('returns Matching Posts for default/all fallback and Photo Pit Snaps only for photos', () => {
      expect(getEmptyStateLabel('all', 'all_nexus')).toBe('Matching Posts');
      expect(getEmptyStateLabel(undefined, 'all_nexus')).toBe('Matching Posts');
      expect(getEmptyStateLabel('photos', 'all_nexus')).toBe('Photo Pit Snaps');
    });

    it('prioritizes activeWorkspace over portalRole for selected filter chips', () => {
      expect(getFeedFilterSelectedChipClass('band', 'promoter')).toContain('amber');
      expect(getFeedFilterSelectedChipClass('fan_only', 'creative')).toContain('pink');
      expect(getFeedFilterSelectedChipClass('industry_pro', 'label')).toContain('orange');
      expect(getFeedFilterSelectedChipClass('promoter', 'band')).toContain('#39ff14');
    });
  });

  describe('PublicProfileModal card routing', () => {
    it('does not route by hardcoded brand substrings and prevents multi-role hijacking', () => {
      expect(resolvePublicProfileCardKind({ name: 'Nexus Live Fan Club', type: 'band' })).toBe('band');
      expect(resolvePublicProfileCardKind({ name: 'Pure Domination Merch', type: 'band' })).toBe('band');
      expect(resolvePublicProfileCardKind({ name: 'Vortex Sessions', type: 'band' })).toBe('band');

      expect(
        resolvePublicProfileCardKind({
          full_name: 'Multi Role Member',
          account_type: 'industry_pro',
          creative_metadata: { bio: 'Also draws logos' },
        })
      ).toBe('band');

      expect(
        resolvePublicProfileCardKind({
          type: 'band',
          name: 'Corpseforge',
          creative_metadata: { bio: 'Side design work' },
        })
      ).toBe('band');

      expect(
        resolvePublicProfileCardKind({
          type: 'promoter',
          creative_metadata: { bio: 'Secondary' },
        })
      ).toBe('promoter');

      expect(
        resolvePublicProfileCardKind({
          type: 'label',
          creative_metadata: { bio: 'Secondary' },
        })
      ).toBe('label');

      expect(
        resolvePublicProfileCardKind({
          type: 'creative',
        })
      ).toBe('creative');
    });
  });

  describe('Promoter & Creative ProfileCard isolation and miss-caching', () => {
    it('never leaks viewer userProfile.id when viewing another promoter without IDs', () => {
      expect(
        resolvePromoterCustomEventsScopeId(
          { name: 'External Promoter' },
          { id: 'viewer-123' },
          false
        )
      ).toBeNull();

      expect(
        resolvePromoterCustomEventsScopeId(
          { id: 'promoter-456', name: 'External Promoter' },
          { id: 'viewer-123' },
          false
        )
      ).toBe('promoter-456');

      expect(
        resolvePromoterCustomEventsScopeId(
          { name: 'My Promoter' },
          { id: 'viewer-123' },
          true
        )
      ).toBe('viewer-123');
    });

    it('caches null creative record misses within TTL so the fetcher runs only once', async () => {
      const missFetcher = vi.fn().mockResolvedValue(null);
      const first = await fetchCreativeRecordWithMissCache('miss-test-key-1', missFetcher, 30_000);
      const second = await fetchCreativeRecordWithMissCache('miss-test-key-1', missFetcher, 30_000);

      expect(first).toBeNull();
      expect(second).toBeNull();
      expect(missFetcher).toHaveBeenCalledTimes(1);

      const hitFetcher = vi.fn().mockResolvedValue({ id: 'cr-1', name: 'Ink Artist' });
      const hit1 = await fetchCreativeRecordWithMissCache('hit-test-key-1', hitFetcher, 30_000);
      const hit2 = await fetchCreativeRecordWithMissCache('hit-test-key-1', hitFetcher, 30_000);
      expect(hit1).toEqual({ id: 'cr-1', name: 'Ink Artist' });
      expect(hit2).toEqual({ id: 'cr-1', name: 'Ink Artist' });
      expect(hitFetcher).toHaveBeenCalledTimes(1);
    });
  });
});
