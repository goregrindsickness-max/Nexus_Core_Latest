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

import { getDrawerVisibleSections } from '../components/social/drawers/LeftProfileDrawer';
import {
  classifyBandIdentityChanges,
  findConflictingPendingFields,
  submitPendingBandIdentityChange,
  type PendingBandIdentityChange,
} from '../services/bandIdentityApprovalService';
import { getPendingBannerSummary } from '../components/SettingsWorkspace';
import { getFeedFilterSelectedChipClass } from '../components/social/feed/FeedFilterBar';
import { applyAllowedBandIdentityPatch } from '../../server/routes/admin';

function makePendingRow(
  overrides: Partial<PendingBandIdentityChange> = {}
): PendingBandIdentityChange {
  return {
    id: 'chg-1',
    band_id: 'band-1',
    submitted_by: 'user-1',
    proposed_changes: { name: 'New Band Name' },
    reason: null,
    status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    created_at: '2026-12-31T00:00:00.000Z',
    ...overrides,
  };
}

describe('Batch 2 Drawer Role Gating & Band Identity Approval', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('getDrawerVisibleSections', () => {
    const ownerProfile = { id: 'owner-1', email: 'goregrindsickness@gmail.com', is_admin: true };
    const regularProfile = { id: 'user-1', email: 'user@example.com', is_admin: false };

    it('shows Bug Diagnostics and Ban Control strictly for industry_pro verified owner/admin', () => {
      const proOwner = getDrawerVisibleSections('industry_pro', ownerProfile, true);
      expect(proOwner).toEqual({
        showBugDiagnostics: true,
        showBanControl: true,
        showBandArchivist: true,
        showSavedPayments: true,
      });

      const proOwnerNoHandler = getDrawerVisibleSections('industry_pro', ownerProfile, false);
      expect(proOwnerNoHandler.showBugDiagnostics).toBe(true);
      expect(proOwnerNoHandler.showBanControl).toBe(false);

      const proRegular = getDrawerVisibleSections('industry_pro', regularProfile, true);
      expect(proRegular).toEqual({
        showBugDiagnostics: false,
        showBanControl: false,
        showBandArchivist: true,
        showSavedPayments: true,
      });
    });

    it('hides Bug Diagnostics and Ban Control in fan_only while keeping Archivist and Payments', () => {
      expect(getDrawerVisibleSections('fan_only', ownerProfile, true)).toEqual({
        showBugDiagnostics: false,
        showBanControl: false,
        showBandArchivist: true,
        showSavedPayments: true,
      });
      expect(getDrawerVisibleSections('fan_only', regularProfile, true)).toEqual({
        showBugDiagnostics: false,
        showBanControl: false,
        showBandArchivist: true,
        showSavedPayments: true,
      });
    });

    it('hides all four restricted sections in band, promoter, creative, and label drawers even for owner/admin', () => {
      for (const role of ['band', 'promoter', 'creative', 'label']) {
        expect(getDrawerVisibleSections(role, ownerProfile, true)).toEqual({
          showBugDiagnostics: false,
          showBanControl: false,
          showBandArchivist: false,
          showSavedPayments: false,
        });
        expect(getDrawerVisibleSections(role, regularProfile, true)).toEqual({
          showBugDiagnostics: false,
          showBanControl: false,
          showBandArchivist: false,
          showSavedPayments: false,
        });
      }
    });
  });

  describe('classifyBandIdentityChanges', () => {
    it('separates instant-live fields from approval-gated identity fields', () => {
      const currentBand = {
        id: 'band-1',
        name: 'Cryptic Rot',
        band_name: 'Cryptic Rot',
        custom_slug: 'cryptic-rot',
        owner_id: 'owner-1',
        creator_id: 'owner-1',
        bio: 'Old bio',
        scene_category: 'metal',
      };

      const result = classifyBandIdentityChanges(currentBand, {
        name: 'Cryptic Rot II',
        band_name: 'Cryptic Rot II',
        custom_slug: '@Cryptic-Rot-II',
        handle: 'cryptic-rot-ii',
        slug: 'cryptic-rot-ii',
        owner_id: 'owner-2',
        creator_id: 'owner-2',
        bio: 'Updated bio',
        city: 'Chicago',
        scene_category: 'extreme_metal',
      });

      expect(result.hasInstantLiveChanges).toBe(true);
      expect(result.instantLivePatch).toEqual({
        bio: 'Updated bio',
        city: 'Chicago',
        scene_category: 'extreme_metal',
      });
      expect(result.hasGatedChanges).toBe(true);
      expect(result.gatedPatch).toEqual({
        name: 'Cryptic Rot II',
        band_name: 'Cryptic Rot II',
        custom_slug: 'cryptic-rot-ii',
        handle: 'cryptic-rot-ii',
        slug: 'cryptic-rot-ii',
        owner_id: 'owner-2',
        creator_id: 'owner-2',
      });
      expect(result.gatedFieldKeys).toHaveLength(7);
    });

    it('treats unchanged gated values (including @ prefix and casing differences) as not changed', () => {
      const result = classifyBandIdentityChanges(
        { name: 'Cryptic Rot', custom_slug: 'cryptic-rot' },
        { name: '  Cryptic Rot  ', custom_slug: '@CRYPTIC-ROT', bio: 'Fresh bio' }
      );
      expect(result.hasGatedChanges).toBe(false);
      expect(result.gatedPatch).toEqual({});
      expect(result.instantLivePatch).toEqual({ bio: 'Fresh bio' });
    });
  });

  describe('findConflictingPendingFields & submitPendingBandIdentityChange', () => {
    it('detects canonical field conflicts and ignores resolved requests', () => {
      const existing = [
        makePendingRow({ status: 'pending', proposed_changes: { name: 'Pending Name' } }),
        makePendingRow({
          id: 'chg-2',
          status: 'approved',
          proposed_changes: { custom_slug: 'old-approved-slug' },
        }),
      ];

      expect(findConflictingPendingFields(existing, { band_name: 'Another Name' })).toEqual([
        'band_name',
      ]);
      expect(findConflictingPendingFields(existing, { handle: 'new-slug' })).toEqual([]);
    });

    it('blocks duplicate conflicting pending submissions without inserting to Supabase', async () => {
      const insertSpy = vi.fn();
      const mockSupabase = { from: () => ({ insert: insertSpy }) };

      const res = await submitPendingBandIdentityChange(mockSupabase, {
        bandId: 'band-1',
        submittedBy: 'user-1',
        proposedChanges: { name: 'Duplicate Attempt' },
        existingPending: [makePendingRow({ proposed_changes: { band_name: 'First Request' } })],
      });

      expect(res.ok).toBe(false);
      expect(res.conflictingFields).toEqual(['band_name']);
      expect(res.error).toContain('Band Name');
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it('strips non-gated fields and inserts sanitized pending request when no conflict exists', async () => {
      let capturedPayload: any = null;
      const mockSupabase = {
        from: (table: string) => {
          expect(table).toBe('pending_band_identity_changes');
          return {
            insert: (payload: any) => {
              capturedPayload = payload;
              return {
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: {
                        id: 'chg-new',
                        ...payload,
                        reviewed_by: null,
                        reviewed_at: null,
                        created_at: '2026-12-31T01:00:00.000Z',
                      },
                      error: null,
                    }),
                }),
              };
            },
          };
        },
      };

      const res = await submitPendingBandIdentityChange(mockSupabase, {
        bandId: 'band-1',
        submittedBy: 'user-1',
        proposedChanges: {
          name: '  New Era  ',
          bio: 'should not be queued',
          is_verified: true,
        },
        reason: 'Official rebrand',
        existingPending: [],
      });

      expect(res.ok).toBe(true);
      expect(capturedPayload.proposed_changes).toEqual({ name: 'New Era' });
      expect(capturedPayload.status).toBe('pending');
      expect(capturedPayload.reason).toBe('Official rebrand');
      expect(res.record?.id).toBe('chg-new');
    });
  });

  describe('applyAllowedBandIdentityPatch (server allowlist)', () => {
    it('keeps only allowlisted identity fields and normalizes slugs', () => {
      const safe = applyAllowedBandIdentityPatch({
        name: '  Grave Choir  ',
        band_name: 'Grave Choir',
        custom_slug: '@Grave-Choir',
        handle: ' @grave_choir ',
        slug: 'Grave-Choir',
        owner_id: 'owner-2',
        creator_id: 'creator-2',
        is_verified: true,
        bio: 'Sneaky overwrite',
        balance: 999999,
        role: 'admin',
      });

      expect(safe).toEqual({
        name: 'Grave Choir',
        band_name: 'Grave Choir',
        custom_slug: 'grave-choir',
        handle: 'grave_choir',
        slug: 'grave-choir',
        owner_id: 'owner-2',
        creator_id: 'creator-2',
      });
    });

    it('returns an empty object for null/invalid input or only disallowed keys', () => {
      expect(applyAllowedBandIdentityPatch(null)).toEqual({});
      expect(applyAllowedBandIdentityPatch({ is_verified: true, bio: 'nope' })).toEqual({});
    });
  });

  describe('getPendingBannerSummary', () => {
    it('stays hidden when empty or only resolved rows exist', () => {
      expect(getPendingBannerSummary([])).toEqual({
        visible: false,
        count: 0,
        fieldsText: '',
        headline: '',
      });
      expect(
        getPendingBannerSummary([
          makePendingRow({ status: 'approved' }),
          makePendingRow({ id: 'chg-2', status: 'rejected' }),
        ])
      ).toEqual({
        visible: false,
        count: 0,
        fieldsText: '',
        headline: '',
      });
    });

    it('formats singular and plural pending headlines with human-readable labels', () => {
      const single = getPendingBannerSummary([
        makePendingRow({ proposed_changes: { name: 'A' } }),
      ]);
      expect(single.visible).toBe(true);
      expect(single.count).toBe(1);
      expect(single.headline).toBe('Pending Approval: Band Name');

      const plural = getPendingBannerSummary([
        makePendingRow({ id: 'chg-1', proposed_changes: { name: 'A' } }),
        makePendingRow({ id: 'chg-2', proposed_changes: { custom_slug: 'a-slug' } }),
      ]);
      expect(plural.visible).toBe(true);
      expect(plural.count).toBe(2);
      expect(plural.headline).toBe('Pending Approval (2): Band Name, Handle / URL Slug');
    });
  });

  describe('getFeedFilterSelectedChipClass Obsidian 2.0 normalization', () => {
    it('uses matte canonical accents with zero neon glow shadows', () => {
      const expectedByWorkspace: Array<[string, string]> = [
        ['band', '#39ff14'],
        ['promoter', 'amber-'],
        ['label', 'orange-'],
        ['creative', 'pink-'],
        ['fan_only', 'cyan-'],
      ];

      for (const [workspace, token] of expectedByWorkspace) {
        const cls = getFeedFilterSelectedChipClass(undefined, workspace);
        expect(cls).toContain(token);
        expect(cls).not.toContain('shadow-[0_0_');
        expect(cls).not.toContain('yellow-');
      }
    });
  });
});
