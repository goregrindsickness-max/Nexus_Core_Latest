import { describe, it, expect, beforeEach } from 'vitest';
import { resolveSettingsAccent } from '../components/settings/SettingsShell';
import { getComposerRoleTheme } from '../components/social/composer/composerThemes';
import { WORKSPACE_ACCENT_HEX } from '../components/social/feed/universalFeedConstants';
import { resolvePostRoleTheme } from '../components/profile/timeline/timelineHelpers';
import { useSessionStore } from '../store/useSessionStore';
import { useChatStore } from '../store/useChatStore';
import type { PersistedWorkspaceKey } from '../utils/workspacePreference';

const CANONICAL_ACCENTS: Record<PersistedWorkspaceKey, string> = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
};

const ALL_WORKSPACES = Object.keys(CANONICAL_ACCENTS) as PersistedWorkspaceKey[];

describe('Item #4 — Portal Switching & Canonical 6-Workspace Accents', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.getState().logout();
    useChatStore.getState().resetForLogout();
  });

  describe('1. Canonical 6-Workspace Accent Consistency', () => {
    it('matches exact hex accents across Settings, Composer, Feed constants, and Timeline themes', () => {
      for (const ws of ALL_WORKSPACES) {
        const expectedHex = CANONICAL_ACCENTS[ws];

        expect(WORKSPACE_ACCENT_HEX[ws]).toBe(expectedHex);
        expect(resolveSettingsAccent(ws).hex).toBe(expectedHex);
        expect(getComposerRoleTheme(ws).glowHex).toBe(expectedHex);

        const postTheme = resolvePostRoleTheme({
          workspace_type: ws,
          author: { name: `Test ${ws}` },
        });
        expect(postTheme.colorHex).toBe(expectedHex);
      }
    });

    it('falls back neutrally to industry_pro (#a855f7) when workspace is unknown or missing', () => {
      expect(resolveSettingsAccent(undefined, null).workspace).toBe('industry_pro');
      expect(resolveSettingsAccent(undefined, null).hex).toBe('#a855f7');
      expect(resolveSettingsAccent('nonexistent_role', null).hex).toBe('#a855f7');
      expect(getComposerRoleTheme(undefined).key).toBe('industry_pro');
      expect(getComposerRoleTheme(undefined).glowHex).toBe('#a855f7');
    });

    it('derives Settings accent from fallbackProfile when explicit workspace is omitted', () => {
      expect(resolveSettingsAccent(null, { active_workspace: 'band' }).hex).toBe('#39ff14');
      expect(resolveSettingsAccent(null, { account_type: 'fan' }).hex).toBe('#22d3ee');
      expect(resolveSettingsAccent(null, { active_workspace: 'creative' }).hex).toBe('#ec4899');
    });
  });

  describe('2. Clean State Transitions Across All 6 Workspaces', () => {
    it('switches cleanly across every workspace, sets correct account_type, and resets band sub-nav to EVENTS', () => {
      useSessionStore.getState().loginSession({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Miguel Medina',
        email: 'miguel@nexus.test',
        active_workspace: 'industry_pro',
        account_type: 'industry_pro',
      } as any);

      // Move off EVENTS first so switching to band must reset it back to EVENTS
      useSessionStore.getState().setDashboardV2ActiveNav('MERCH' as any);
      expect(useSessionStore.getState().dashboardV2ActiveNav).toBe('MERCH');

      for (const ws of ALL_WORKSPACES) {
        useSessionStore.getState().switchWorkspace(ws, ws === 'band' ? { bandId: 'band-xyz' } : undefined);

        const state = useSessionStore.getState();
        expect(state.activeWorkspace).toBe(ws);
        expect(state.userProfile?.active_workspace).toBe(ws);
        expect(state.userProfile?.account_type).toBe(
          ws === 'fan_only' ? 'fan' : 'industry_pro'
        );

        if (ws === 'band') {
          expect(state.dashboardV2ActiveNav).toBe('EVENTS');
          expect(state.activeBandId).toBe('band-xyz');
          expect(state.userProfile?.band_id).toBe('band-xyz');
          expect(localStorage.getItem('nexus_active_band_id')).toBe('band-xyz');
        }
      }
    });

    it('preserves explicit subNav and tab overrides when switching workspace', () => {
      useSessionStore.getState().loginSession({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Raven Voss',
        email: 'raven@nexus.test',
        active_workspace: 'industry_pro',
      } as any);

      useSessionStore.getState().switchWorkspace('band', {
        tab: 'home-v2',
        subNav: 'TOURS' as any,
        bandId: 'band-999',
      });

      const state = useSessionStore.getState();
      expect(state.activeWorkspace).toBe('band');
      expect(state.activeTab).toBe('home-v2');
      expect(state.dashboardV2ActiveNav).toBe('TOURS');
      expect(state.activeBandId).toBe('band-999');
    });

    it('clears activeInboxThreadId when leaving messages sub-tab and preserves it while inside messages', () => {
      useSessionStore.getState().setSocialSubTab('messages', 'thread-42');
      expect(useSessionStore.getState().socialSubTab).toBe('messages');
      expect(useSessionStore.getState().activeInboxThreadId).toBe('thread-42');

      // Re-selecting messages without explicit threadId keeps active thread
      useSessionStore.getState().setSocialSubTab('messages');
      expect(useSessionStore.getState().activeInboxThreadId).toBe('thread-42');

      // Switching away to feed clears activeInboxThreadId
      useSessionStore.getState().setSocialSubTab('feed');
      expect(useSessionStore.getState().socialSubTab).toBe('feed');
      expect(useSessionStore.getState().activeInboxThreadId).toBeNull();
    });

    it('respects navigate: false on applyProfileUpdate and resets cleanly on logout', () => {
      useSessionStore.getState().loginSession({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);
      useSessionStore.getState().setActiveTab('social');

      useSessionStore.getState().applyProfileUpdate(
        { id: '11111111-1111-4111-8111-111111111111', active_workspace: 'promoter' } as any,
        { navigate: false }
      );

      expect(useSessionStore.getState().activeWorkspace).toBe('promoter');
      expect(useSessionStore.getState().activeTab).toBe('social');

      useSessionStore.getState().logout();
      expect(useSessionStore.getState().isLoggedOut).toBe(true);
      expect(useSessionStore.getState().activeWorkspace).toBe('industry_pro');
      expect(useSessionStore.getState().activeTab).toBe('social');
      expect(useSessionStore.getState().activeBandId).toBe('');
      expect(useSessionStore.getState().activeInboxThreadId).toBeNull();
    });
  });
});
