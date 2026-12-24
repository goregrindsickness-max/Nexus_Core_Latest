import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach } from 'vitest';
import { resolveSettingsAccent } from '../components/settings/SettingsShell';
import { useSessionStore } from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Priority #3 Slice 3A — Obsidian 2.0 Core Views Upgrade', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.getState().logout();
    useNotificationStore.setState({
      toast: null,
      items: [],
      activeUserStorageKey: null,
      lastAllReadAt: 0,
      lastAllReadScopeKey: null,
    });
  });

  describe('Dynamic 6-workspace accent contract (zero pink fallback)', () => {
    it('resolves exact canonical hex for all 6 workspaces and defaults unknown to industry_pro purple', () => {
      const canonical: Record<string, string> = {
        band: '#39ff14',
        promoter: '#facc15',
        label: '#f97316',
        creative: '#ec4899',
        fan_only: '#22d3ee',
        industry_pro: '#a855f7',
      };

      for (const [workspace, hex] of Object.entries(canonical)) {
        expect(resolveSettingsAccent(workspace).hex).toBe(hex);
      }

      const fallback = resolveSettingsAccent(undefined, null);
      expect(fallback.hex).toBe('#a855f7');
      expect(fallback.hex).not.toBe('#ec4899');
    });
  });

  describe('NotificationCenterView Obsidian 2.0 & Zustand wiring', () => {
    const src = readSource('src/components/NotificationCenterView.tsx');

    it('wires directly to useSessionStore, useNotificationStore, and useSettingsAccent', () => {
      expect(src).toContain('useSessionStore');
      expect(src).toContain('useNotificationStore');
      expect(src).toContain('useSettingsAccent');
    });

    it('removes redundant localStorage notification writes and avoids native confirm dialogs', () => {
      expect(src).not.toContain("localStorage.setItem('nexus_core_notifications'");
      expect(src).not.toContain('window.confirm(');
      expect(src).toContain('ConfirmDialog');
    });

    it('removes legacy hardcoded neon/fuchsia fallbacks', () => {
      expect(src).not.toContain('#00ffcc');
      expect(src).not.toContain('text-pink-');
      expect(src).not.toContain('bg-pink-');
    });
  });

  describe('LoginView & VisualIdentityStep Obsidian 2.0 & Zustand wiring', () => {
    const loginSrc = readSource('src/components/LoginView.tsx');
    const visualStepSrc = readSource('src/components/auth/VisualIdentityStep.tsx');

    it('extracts Page 2 Visual Identity into VisualIdentityStep and uses canonical workspace accents', () => {
      expect(loginSrc).toContain('VisualIdentityStep');
      expect(loginSrc).toContain('resolveSettingsAccent');
      expect(visualStepSrc).toContain('resolveSettingsAccent');
      expect(visualStepSrc).toContain('SingleCropAdjuster');
    });

    it('wires LoginView to useSessionStore & useNotificationStore without redundant localStorage writes', () => {
      expect(loginSrc).toContain('useSessionStore');
      expect(loginSrc).toContain('useNotificationStore');
      expect(loginSrc).not.toContain("localStorage.setItem('nexus_promoter_view_mode'");
      expect(loginSrc).not.toContain('window.confirm(');
    });
  });

  describe('InboxTerminal modularization & Zustand store integration', () => {
    const inboxSrc = readSource('src/components/messaging/InboxTerminal.tsx');
    const subcomponents = [
      'src/components/messaging/InboxThreadDrawers.tsx',
      'src/components/messaging/InboxGlobalSettingsModal.tsx',
      'src/components/messaging/InboxSceneNoteModals.tsx',
      'src/components/messaging/InboxMessageOverlays.tsx',
    ];

    it('creates and mounts all 4 modular Obsidian 2.0 messaging subcomponents', () => {
      for (const file of subcomponents) {
        expect(fs.existsSync(path.resolve(process.cwd(), file))).toBe(true);
      }

      expect(inboxSrc).toContain('<InboxThemePickerDrawer');
      expect(inboxSrc).toContain('<InboxThreadSearchDrawer');
      expect(inboxSrc).toContain('<InboxGlobalSettingsModal');
      expect(inboxSrc).toContain('<InboxNoteCreationModal');
      expect(inboxSrc).toContain('<InboxExpandedThoughtModal');
      expect(inboxSrc).toContain('<InboxMessageActionSheet');
      expect(inboxSrc).toContain('<InboxReportMessageModal');
      expect(inboxSrc).toContain('<InboxMediaLightboxModal');
    });

    it('wires InboxTerminal directly to useSessionStore, useNotificationStore, useShowsStore, and resolveSettingsAccent', () => {
      expect(inboxSrc).toContain('useSessionStore');
      expect(inboxSrc).toContain('useNotificationStore');
      expect(inboxSrc).toContain('useShowsStore');
      expect(inboxSrc).toContain('resolveSettingsAccent');
    });

    it('replaces nexus_all_read event dispatch and thought-note localStorage writes with Zustand mutations', () => {
      expect(inboxSrc).not.toContain("new CustomEvent('nexus_all_read'");
      expect(inboxSrc).not.toContain("localStorage.setItem('nexus_user_thought_note'");
      expect(inboxSrc).not.toContain("localStorage.removeItem('nexus_user_thought_note'");
      expect(inboxSrc).not.toContain('window.confirm(');
      expect(inboxSrc).toContain('storeMarkAllRead(');
      expect(inboxSrc).toContain('storePatchUserProfile({ update_ticker:');
    });
  });

  describe('Runtime Zustand behaviors used by Slice 3A views', () => {
    it('tracks scoped markAllRead in useNotificationStore and update_ticker edits in useSessionStore', () => {
      useSessionStore.getState().loginSession({
        id: 'user-3a-1',
        name: 'Raven Voss',
        email: 'raven@nexus.test',
        role: 'owner',
        active_workspace: 'band',
      } as any);

      useSessionStore.getState().patchUserProfile({
        update_ticker: 'Tracking guitars at Studio B',
      });
      expect(useSessionStore.getState().userProfile?.update_ticker).toBe(
        'Tracking guitars at Studio B'
      );

      useSessionStore.getState().patchUserProfile({
        update_ticker: null,
      });
      expect(useSessionStore.getState().userProfile?.update_ticker).toBeNull();

      useNotificationStore.getState().markAllRead('band:user-3a-1');
      expect(useNotificationStore.getState().lastAllReadScopeKey).toBe('band:user-3a-1');
      expect(useNotificationStore.getState().lastAllReadAt).toBeGreaterThan(0);
    });
  });
});
