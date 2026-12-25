import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useSessionStore } from '../store/useSessionStore';
import { useModalStore } from '../store/useModalStore';
import { useChatStore } from '../store/useChatStore';
import { useCommunityBandsStore } from '../store/useCommunityBandsStore';
import { saveChecklistPersistedState } from '../components/OnboardingChecklist';
import { saveBirthdayPrefsToStorage } from '../utils/birthdayUtils';

const RETIRED_EVENTS = [
  'nexus_core_user_profile_updated',
  'openPublicProfile',
  'nexus_open_chat_thread',
  'nexus_chats_updated',
  'nexus_community_bands_updated',
  'nexus_onboarding_checklist_updated',
];

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      walkSourceFiles(fullPath, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

describe('Item #2: Legacy window.dispatchEvent Bridges Retired to Zustand Stores', () => {
  beforeEach(() => {
    useModalStore.getState().closeAllModals();
    useCommunityBandsStore.getState().reset();
    useChatStore.getState().resetForLogout();
  });

  it('1. routes profile updates through useSessionStore.applyProfileUpdate without firing legacy events', () => {
    const fired: string[] = [];
    const listener = () => fired.push('nexus_core_user_profile_updated');
    window.addEventListener('nexus_core_user_profile_updated', listener);

    try {
      useSessionStore.getState().applyProfileUpdate(
        {
          id: 'user-profile-1',
          full_name: 'James McRuff',
          account_type: 'industry_pro',
          active_workspace: 'promoter',
        } as any,
        { navigate: true }
      );

      const session = useSessionStore.getState();
      expect(session.userProfile?.full_name).toBe('James McRuff');
      expect(session.activeWorkspace).toBe('promoter');
      expect(session.activeTab).toBe('promoter');
      expect(fired).toEqual([]);
    } finally {
      window.removeEventListener('nexus_core_user_profile_updated', listener);
    }
  });

  it('2. routes public profile opens through useModalStore with monotonic seq and clean consume/closeAllModals', () => {
    const fired: string[] = [];
    const listener = () => fired.push('openPublicProfile');
    window.addEventListener('openPublicProfile', listener);

    try {
      useModalStore.getState().openPublicProfile({ id: 'u1', name: 'Miguel Goregrinder Medina' });
      const req1 = useModalStore.getState().publicProfileRequest;
      expect(req1?.payload).toEqual({ id: 'u1', name: 'Miguel Goregrinder Medina' });
      expect(req1?.seq).toBe(1);

      useModalStore.getState().openPublicProfile({ id: 'u2', name: 'Vortex Graphics' });
      const req2 = useModalStore.getState().publicProfileRequest;
      expect(req2?.seq).toBe(2);
      expect(req2?.payload).toEqual({ id: 'u2', name: 'Vortex Graphics' });

      useModalStore.getState().consumePublicProfileRequest();
      expect(useModalStore.getState().publicProfileRequest).toBeNull();

      useModalStore.getState().openPublicProfile({ id: 'u3', name: 'Virulent Excision' });
      useModalStore.getState().closeAllModals();
      expect(useModalStore.getState().publicProfileRequest).toBeNull();
      expect(fired).toEqual([]);
    } finally {
      window.removeEventListener('openPublicProfile', listener);
    }
  });

  it('3. routes chat thread opening through useChatStore pendingFloatingThread & pendingInboxThread and clears on logout', () => {
    const fired: string[] = [];
    const listener = () => fired.push('nexus_open_chat_thread');
    window.addEventListener('nexus_open_chat_thread', listener);

    try {
      const payload = {
        profile_id: 'peer-bdm-ceo',
        name: 'Miguel Goregrinder Medina',
        username: '@bdmCEO',
        avatar_url: null,
      };
      useChatStore.getState().openFloatingThread(payload);
      useChatStore.getState().openInboxThread(payload);

      expect(useChatStore.getState().pendingFloatingThread).toMatchObject(payload);
      expect(useChatStore.getState().pendingInboxThread).toMatchObject(payload);

      // Logout must wipe both pending thread requests to prevent stale cross-session navigation
      useSessionStore.getState().logout();
      expect(useChatStore.getState().pendingFloatingThread).toBeNull();
      expect(useChatStore.getState().pendingInboxThread).toBeNull();
      expect(fired).toEqual([]);
    } finally {
      window.removeEventListener('nexus_open_chat_thread', listener);
    }
  });

  it('4. broadcasts chat updates via useChatStore.notifyChatsUpdated with source metadata and resets on logout', () => {
    const fired: string[] = [];
    const listener = () => fired.push('nexus_chats_updated');
    window.addEventListener('nexus_chats_updated', listener);

    const seenSources: Array<string | null> = [];
    const unsub = useChatStore.subscribe((state, prev) => {
      if (state.lastChatsUpdatedAt > 0 && state.lastChatsUpdatedAt !== prev.lastChatsUpdatedAt) {
        seenSources.push(state.lastChatsUpdateSource);
      }
    });

    try {
      useChatStore.getState().notifyChatsUpdated('inbox_terminal');
      expect(useChatStore.getState().lastChatsUpdatedAt).toBeGreaterThan(0);
      expect(useChatStore.getState().lastChatsUpdateSource).toBe('inbox_terminal');
      expect(seenSources).toEqual(['inbox_terminal']);

      useSessionStore.getState().logout();
      expect(useChatStore.getState().lastChatsUpdatedAt).toBe(0);
      expect(useChatStore.getState().lastChatsUpdateSource).toBeNull();
      expect(fired).toEqual([]);
    } finally {
      unsub();
      window.removeEventListener('nexus_chats_updated', listener);
    }
  });

  it('5. broadcasts community band updates via useCommunityBandsStore without firing legacy window event', () => {
    const fired: string[] = [];
    const listener = () => fired.push('nexus_community_bands_updated');
    window.addEventListener('nexus_community_bands_updated', listener);

    const versions: number[] = [];
    const unsub = useCommunityBandsStore.subscribe((state, prev) => {
      if (state.version !== prev.version) versions.push(state.version);
    });

    try {
      useCommunityBandsStore.getState().notifyUpdated({ bandId: 'band-123' });
      const state = useCommunityBandsStore.getState();
      expect(state.version).toBe(1);
      expect(state.lastDetail).toEqual({ bandId: 'band-123' });
      expect(state.lastUpdatedAt).toBeGreaterThan(0);
      expect(versions).toEqual([1]);

      useCommunityBandsStore.getState().reset();
      expect(useCommunityBandsStore.getState().version).toBe(0);
      expect(fired).toEqual([]);
    } finally {
      unsub();
      window.removeEventListener('nexus_community_bands_updated', listener);
    }
  });

  it('6. broadcasts onboarding checklist updates via useSessionStore and resets on logout', () => {
    const fired: string[] = [];
    const listener = () => fired.push('nexus_onboarding_checklist_updated');
    window.addEventListener('nexus_onboarding_checklist_updated', listener);

    try {
      const startVersion = useSessionStore.getState().onboardingChecklistVersion;
      saveChecklistPersistedState('user-test-1', { dismissed: true });
      expect(useSessionStore.getState().onboardingChecklistVersion).toBe(startVersion + 1);
      expect(useSessionStore.getState().lastOnboardingChecklistDetail).toMatchObject({
        userKey: 'user-test-1',
      });

      saveBirthdayPrefsToStorage('user-test-1', { birthday_month: 10, birthday_day: 31 });
      expect(useSessionStore.getState().onboardingChecklistVersion).toBe(startVersion + 2);
      expect(useSessionStore.getState().lastOnboardingChecklistDetail).toMatchObject({
        userKey: 'user-test-1',
        source: 'birthday',
      });

      useSessionStore.getState().logout();
      expect(useSessionStore.getState().onboardingChecklistVersion).toBe(0);
      expect(useSessionStore.getState().lastOnboardingChecklistDetail).toBeNull();
      expect(fired).toEqual([]);
    } finally {
      window.removeEventListener('nexus_onboarding_checklist_updated', listener);
    }
  });

  it('7. leaves zero window addEventListener/removeEventListener/dispatchEvent bridges for the 6 retired events in src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = walkSourceFiles(srcRoot);
    const violations: string[] = [];

    const eventRegex = new RegExp(
      `(addEventListener|removeEventListener|dispatchEvent|dispatchWindowEvent)\\s*\\([^\\n;]*(?:${RETIRED_EVENTS.map((e) =>
        e === 'openPublicProfile' ? `['"]${e}['"]` : e
      ).join('|')})`
    );

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (eventRegex.test(lines[i])) {
          violations.push(`${path.relative(process.cwd(), file)}:${i + 1}: ${lines[i].trim()}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
