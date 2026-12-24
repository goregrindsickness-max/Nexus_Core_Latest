import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach } from 'vitest';
import { resolveSettingsAccent } from '../components/settings/SettingsShell';
import {
  useSessionStore,
  isPlaceholderIdentityValue,
  sanitizePlaceholderFields,
} from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';

describe('Phase 2B Unified Obsidian 2.0 Settings Shell & Shared Panels', () => {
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

  describe('Dynamic workspace accents in SettingsShell', () => {
    it('resolves exact canonical accent hex across all 6 workspaces without hardcoded pink fallbacks', () => {
      const expected: Record<string, string> = {
        band: '#39ff14',
        promoter: '#facc15',
        label: '#f97316',
        creative: '#ec4899',
        fan_only: '#22d3ee',
        industry_pro: '#a855f7',
      };

      for (const [workspace, hex] of Object.entries(expected)) {
        const resolved = resolveSettingsAccent(workspace);
        expect(resolved.hex).toBe(hex);
        expect(resolved.workspace).toBe(workspace);
      }

      // Unknown / empty workspace must default to neutral industry_pro (#a855f7), NEVER pink
      const fallback = resolveSettingsAccent(undefined, null);
      expect(fallback.hex).toBe('#a855f7');
      expect(fallback.hex).not.toBe('#ec4899');
    });

    it('follows activeWorkspace from userProfile fallback when explicit workspace is omitted', () => {
      const labelAccent = resolveSettingsAccent(undefined, { active_workspace: 'label' });
      expect(labelAccent.hex).toBe('#f97316');
      expect(labelAccent.stripeTheme).toBe('orange');

      const bandAccent = resolveSettingsAccent(undefined, { active_workspace: 'band' });
      expect(bandAccent.hex).toBe('#39ff14');
      expect(bandAccent.stripeTheme).toBe('green');
    });
  });

  describe('Label settings anti-placeholder guard & direct Zustand mutations', () => {
    it('flags generic label placeholders while preserving real label names during hydration', () => {
      expect(isPlaceholderIdentityValue('My Record Label')).toBe(true);
      expect(isPlaceholderIdentityValue('Pro Label')).toBe(true);
      expect(isPlaceholderIdentityValue('Nexus Core Records')).toBe(true);
      expect(isPlaceholderIdentityValue('Slam Corp Records')).toBe(false);

      const sanitized = sanitizePlaceholderFields(
        {
          label_company_name: 'My Record Label',
          label_metadata: { label_company_name: 'My Record Label' },
        },
        {
          label_company_name: 'Slam Corp Records',
          label_metadata: { label_company_name: 'Slam Corp Records' },
        }
      );

      expect(sanitized.label_company_name).toBe('Slam Corp Records');
      expect((sanitized.label_metadata as any).label_company_name).toBe('Slam Corp Records');
    });

    it('routes direct label edits and toast notifications through Zustand stores', () => {
      useSessionStore.getState().loginSession({
        id: 'label-owner-1',
        name: 'Label Owner',
        email: 'label@example.com',
        role: 'owner',
        active_workspace: 'label',
        label_company_name: 'Obsidian Records',
      } as any);

      useSessionStore.getState().patchUserProfile({
        label_company_name: 'Slam Corp Records',
        label_default_contract_split: 40,
      });

      const state = useSessionStore.getState();
      expect(state.userProfile?.label_company_name).toBe('Slam Corp Records');
      expect((state.userProfile as any)?.label_default_contract_split).toBe(40);

      useNotificationStore.getState().showToast('Label payout settings updated.', 'info');
      expect(useNotificationStore.getState().toast?.message).toBe(
        'Label payout settings updated.'
      );
    });
  });

  describe('Settings view unification & removal of redundant event-bus / localStorage writes', () => {
    const settingsFiles = [
      'src/components/SettingsView.tsx',
      'src/components/SettingsWorkspace.tsx',
      'src/components/portals/Promoter/PromoterSettingsTab.tsx',
      'src/components/portals/Creative/CreativeSettingsTab.tsx',
      'src/components/portals/Label/modals/LabelSettingsDrawer.tsx',
    ];

    it('backs all 5 Settings views with useSessionStore and useNotificationStore directly', () => {
      for (const relPath of settingsFiles) {
        const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
        expect(content).toContain('useSessionStore');
        expect(content).toContain('useNotificationStore');
      }
    });

    it('eliminates redundant profile localStorage.setItem and nexus_avatar_updated dispatches from SettingsView', () => {
      const content = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/SettingsView.tsx'),
        'utf8'
      );
      expect(content).not.toContain("safeSetLocalStorageItem('nexus_core_user_profile'");
      expect(content).not.toContain("localStorage.setItem('nexus_user_avatar'");
      expect(content).not.toContain("new CustomEvent('nexus_avatar_updated'");
      expect(content).toContain('SharedLocalePreferencesPanel');
      expect(content).toContain('SharedPayoutsBillingPanel');
    });

    it('mounts SettingsShell across Band, Promoter, Creative, and Label Settings views', () => {
      const shellConsumers = [
        'src/components/SettingsWorkspace.tsx',
        'src/components/portals/Promoter/PromoterSettingsTab.tsx',
        'src/components/portals/Creative/CreativeSettingsTab.tsx',
        'src/components/portals/Label/modals/LabelSettingsDrawer.tsx',
      ];
      for (const relPath of shellConsumers) {
        const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
        expect(content).toContain('<SettingsShell');
      }
    });
  });
});
