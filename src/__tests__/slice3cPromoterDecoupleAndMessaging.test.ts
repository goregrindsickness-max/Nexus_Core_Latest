import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveInboxDisplayName,
  aggregateInboxConversations,
  buildWorkspaceContactId,
} from '../utils/groupMessagingUtils';
import {
  useChatStore,
  doesChatHeadMatchActiveInboxThread,
} from '../store/useChatStore';
import { resolveSettingsAccent } from '../components/settings';

describe('Slice 3C — Messaging fixes & Promoter decoupling', () => {
  beforeEach(() => {
    useChatStore.getState().resetForLogout();
  });

  describe('1. Inbox display name resolution for personal / industry_pro DMs', () => {
    it('resolves @bdmCEO (industry_pro) to full_name Miguel Goregrinder Medina instead of linked band_name Virulent Excision', () => {
      const bdmCeoProfile = {
        id: '11111111-1111-4111-8111-111111111111',
        handle: 'bdmCEO',
        account_type: 'industry_pro',
        role: 'Industry Pro',
        full_name: 'Miguel Goregrinder Medina',
        display_name: 'Miguel Goregrinder Medina',
        band_name: 'Virulent Excision',
        artist_name: 'Virulent Excision',
      };

      expect(
        resolveInboxDisplayName(bdmCeoProfile, 'Virulent Excision', '11111111-1111-4111-8111-111111111111')
      ).toBe('Miguel Goregrinder Medina');

      expect(
        resolveInboxDisplayName(bdmCeoProfile, 'Virulent Excision', '11111111-1111-4111-8111-111111111111', {
          workspaceType: 'personal',
        })
      ).toBe('Miguel Goregrinder Medina');

      expect(
        resolveInboxDisplayName(bdmCeoProfile, 'Virulent Excision', '11111111-1111-4111-8111-111111111111', {
          workspaceType: 'industry_pro',
        })
      ).toBe('Miguel Goregrinder Medina');
    });

    it('still resolves explicit band workspace threads to band_name', () => {
      const bdmCeoProfile = {
        id: '11111111-1111-4111-8111-111111111111',
        handle: 'bdmCEO',
        account_type: 'band',
        full_name: 'Miguel Goregrinder Medina',
        band_name: 'Virulent Excision',
      };

      expect(
        resolveInboxDisplayName(bdmCeoProfile, 'Virulent Excision', '11111111-1111-4111-8111-111111111111', {
          workspaceType: 'band',
        })
      ).toBe('Virulent Excision');
    });

    it('aggregates personal DM rows using full_name even when message sender_name was stamped with band_name', () => {
      const myId = '22222222-2222-4222-8222-222222222222';
      const ceoId = '11111111-1111-4111-8111-111111111111';
      const profileMap = new Map<string, any>([
        [
          ceoId,
          {
            id: ceoId,
            handle: 'bdmCEO',
            account_type: 'industry_pro',
            full_name: 'Miguel Goregrinder Medina',
            band_name: 'Virulent Excision',
          },
        ],
      ]);

      const rows = aggregateInboxConversations(
        [
          {
            id: 'msg-1',
            sender_id: ceoId,
            recipient_id: myId,
            sender_name: 'Virulent Excision',
            content: 'Checking in on the booking',
            created_at: '2026-12-20T12:00:00Z',
          },
        ],
        [myId],
        profileMap
      );

      expect(rows.length).toBe(1);
      expect(rows[0].profileName).toBe('Miguel Goregrinder Medina');
    });
  });

  describe('2. FloatingChatHead Expand & activeInboxThreadId synchronization', () => {
    it('tracks activeInboxThreadId and markThreadExpanded in useChatStore and clears them on logout', () => {
      useChatStore.getState().setActiveInboxThreadId('thread-abc');
      expect(useChatStore.getState().activeInboxThreadId).toBe('thread-abc');

      useChatStore.getState().markThreadExpanded('thread-xyz');
      expect(useChatStore.getState().expandedThreadId).toBe('thread-xyz');
      expect(useChatStore.getState().activeInboxThreadId).toBe('thread-xyz');

      useChatStore.getState().resetForLogout();
      expect(useChatStore.getState().activeInboxThreadId).toBeNull();
      expect(useChatStore.getState().expandedThreadId).toBeNull();
    });

    it('matches minimized chat head against activeInboxThreadId across direct/scoped/group ids', () => {
      expect(
        doesChatHeadMatchActiveInboxThread('11111111-1111-4111-8111-111111111111', {
          id: '11111111-1111-4111-8111-111111111111',
        })
      ).toBe(true);

      expect(
        doesChatHeadMatchActiveInboxThread(
          buildWorkspaceContactId('personal', '11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111'),
          {
            id: '11111111-1111-4111-8111-111111111111',
            recipientUserId: '11111111-1111-4111-8111-111111111111',
          }
        )
      ).toBe(true);

      expect(
        doesChatHeadMatchActiveInboxThread('grp_42', {
          id: 'grp_42',
          groupId: 'grp_42',
        })
      ).toBe(true);

      expect(
        doesChatHeadMatchActiveInboxThread('99999999-9999-4999-8999-999999999999', {
          id: '11111111-1111-4111-8111-111111111111',
        })
      ).toBe(false);

      expect(doesChatHeadMatchActiveInboxThread(null, { id: 'any' })).toBe(false);
    });

    it('FloatingChatHead dismisses immediately on Expand and hides minimized bubble when matching activeInboxThreadId', () => {
      const floatingSrc = fs.readFileSync(
        path.resolve('src/components/messaging/FloatingChatHead.tsx'),
        'utf8'
      );
      expect(floatingSrc).toContain('markThreadExpanded(');
      expect(floatingSrc).toContain('setIsDismissed(true)');
      expect(floatingSrc).toContain('doesChatHeadMatchActiveInboxThread(activeInboxThreadId, targetUser)');
    });
  });

  describe('3. Promoter decoupling, dead-file retirement, and dynamic workspace accents', () => {
    it('retires PromoterPortalView.tsx and PromoterSettings.tsx while retaining actively imported PromoterFinancials.tsx', () => {
      expect(fs.existsSync(path.resolve('src/components/portals/Promoter/PromoterPortalView.tsx'))).toBe(false);
      expect(fs.existsSync(path.resolve('src/components/portals/Promoter/PromoterSettings.tsx'))).toBe(false);
      expect(fs.existsSync(path.resolve('src/components/portals/Promoter/PromoterOperationsEngine.tsx'))).toBe(true);
      expect(fs.existsSync(path.resolve('src/components/portals/Promoter/promoterTypes.ts'))).toBe(true);
      // PromoterFinancials is actively rendered inside EventWorkspaceView.tsx Settlement Checklist
      expect(fs.existsSync(path.resolve('src/components/portals/Promoter/PromoterFinancials.tsx'))).toBe(true);
    });

    it('PromoterDashboardViewV2 mounts PromoterOperationsEngine and wires directly to Zustand stores', () => {
      const dashSrc = fs.readFileSync(
        path.resolve('src/components/portals/Promoter/PromoterDashboardViewV2.tsx'),
        'utf8'
      );
      expect(dashSrc).not.toContain('PromoterPortalView');
      expect(dashSrc).toContain("import PromoterOperationsEngine from './PromoterOperationsEngine'");
      expect(dashSrc).toContain('useSessionStore');
      expect(dashSrc).toContain('useShowsStore');
      expect(dashSrc).toContain('useNotificationStore');
      expect(dashSrc).not.toContain("localStorage.setItem('nexus_core_user_profile'");
      expect(dashSrc).not.toContain("new CustomEvent('nexus_promoter_shows_changed')");
      expect(dashSrc).not.toContain("new CustomEvent('nexus_navigate_tab'");
    });

    it('PromoterOperationsEngine has no legacy standalone portal chrome or raw nexus_core_user_profile writes', () => {
      const engineSrc = fs.readFileSync(
        path.resolve('src/components/portals/Promoter/PromoterOperationsEngine.tsx'),
        'utf8'
      );
      expect(engineSrc).not.toContain('const portalHeader =');
      expect(engineSrc).not.toContain("localStorage.setItem('nexus_core_user_profile'");
      expect(engineSrc).not.toContain("new CustomEvent('nexus_promoter_shows_changed')");
      expect(engineSrc).toContain("useShowsStore.getState().invalidateShows('promoter')");
      expect(engineSrc).toContain('useSessionStore.getState().patchUserProfile');
    });

    it('preserves canonical 6-workspace dynamic accents', () => {
      expect(resolveSettingsAccent('band').hex).toBe('#39ff14');
      expect(resolveSettingsAccent('promoter').hex).toBe('#facc15');
      expect(resolveSettingsAccent('label').hex).toBe('#f97316');
      expect(resolveSettingsAccent('creative').hex).toBe('#ec4899');
      expect(resolveSettingsAccent('fan_only').hex).toBe('#22d3ee');
      expect(resolveSettingsAccent('industry_pro').hex).toBe('#a855f7');
    });
  });
});
