import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  useChatStore,
  getAllValidUserIds,
  getValidUserId,
  openFloatingChat,
} from '../store/useChatStore';
import { useSessionStore } from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Priority #3 Slice 3B — Zustand useChatStore Migration & Logout Safety', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.getState().logout();
    useChatStore.getState().resetForLogout();
    useNotificationStore.setState({
      toast: null,
      items: [],
      activeUserStorageKey: null,
      lastAllReadAt: 0,
      lastAllReadScopeKey: null,
    });
  });

  describe('True Zustand store contract & zero direct localStorage reads', () => {
    it('exposes Zustand store API (.getState, .setState, .subscribe) and preserves legacy hook fields', () => {
      expect(typeof useChatStore.getState).toBe('function');
      expect(typeof useChatStore.setState).toBe('function');
      expect(typeof useChatStore.subscribe).toBe('function');

      const state = useChatStore.getState();
      expect(typeof state.setActiveRecipientId).toBe('function');
      expect(typeof state.fetchMessagesForRecipient).toBe('function');
      expect(typeof state.sendMessage).toBe('function');
      expect(typeof state.sendDirectMessage).toBe('function');
      expect(typeof state.openFloatingChat).toBe('function');
      expect(typeof state.getValidUserId).toBe('function');
      expect(typeof state.handleSendMessage).toBe('function');
    });

    it('eliminates all direct localStorage reads from useChatStore.ts and redundant nexus_all_read listeners across callers', () => {
      const chatStoreSrc = readSource('src/store/useChatStore.ts');
      expect(chatStoreSrc).toContain("from 'zustand'");
      expect(chatStoreSrc).toContain('useSessionStore');
      expect(chatStoreSrc).toContain('useNotificationStore');
      expect(chatStoreSrc).not.toContain('localStorage.getItem');
      expect(chatStoreSrc).not.toContain('localStorage.setItem');
      expect(chatStoreSrc).not.toContain("addEventListener('nexus_all_read'");
      expect(chatStoreSrc).not.toContain("CustomEvent('nexus_all_read'");

      const useChatsSrc = readSource('src/hooks/useChats.ts');
      expect(useChatsSrc).toContain('useChatStore');
      expect(useChatsSrc).toContain('useSessionStore');
      expect(useChatsSrc).toContain('useNotificationStore');
      expect(useChatsSrc).not.toContain("addEventListener('nexus_all_read'");

      const floatingHeadSrc = readSource('src/components/messaging/FloatingChatHead.tsx');
      expect(floatingHeadSrc).toContain('useSessionStore');
      expect(floatingHeadSrc).toContain('useNotificationStore');
      expect(floatingHeadSrc).not.toContain("localStorage.getItem('nexus_core_user_profile'");
      expect(floatingHeadSrc).not.toContain("addEventListener('nexus_all_read'");
      expect(floatingHeadSrc).not.toContain("addEventListener('nexus_core_user_profile_updated'");

      const inboxSrc = readSource('src/components/messaging/InboxTerminal.tsx');
      expect(inboxSrc).toContain('useChatStore');
      expect(inboxSrc).not.toContain("addEventListener('nexus_all_read'");

      const chatLibSrc = readSource('src/lib/chat.ts');
      expect(chatLibSrc).toContain('useSessionStore');
      expect(chatLibSrc).toContain('useNotificationStore');
      expect(chatLibSrc).not.toContain("localStorage.getItem('nexus_core_user_profile'");
      expect(chatLibSrc).not.toContain("CustomEvent('nexus_all_read'");
    });

    it('resolves user IDs from useSessionStore and never falls back to stale localStorage profile when logged out', async () => {
      // Seed stale localStorage profile while logged out
      localStorage.setItem(
        'nexus_core_user_profile',
        JSON.stringify({ id: 'stale-local-user-999', name: 'Ghost' })
      );

      const loggedOutIds = await getAllValidUserIds({
        auth: {
          getSession: async () => ({ data: { session: null } }),
          getUser: async () => ({ data: { user: null } }),
        },
      });
      expect(loggedOutIds).toEqual([]);

      // Log in via useSessionStore
      useSessionStore.getState().loginSession({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Raven Voss',
        email: 'raven@nexus.test',
        role: 'owner',
        active_workspace: 'band',
      } as any);

      const activeIds = await getAllValidUserIds({
        auth: {
          getSession: async () => ({ data: { session: null } }),
          getUser: async () => ({ data: { user: null } }),
        },
      });
      expect(activeIds).toEqual(['11111111-1111-4111-8111-111111111111']);

      const validId = await getValidUserId({
        auth: {
          getSession: async () => ({ data: { session: null } }),
          getUser: async () => ({ data: { user: null } }),
        },
      });
      expect(validId).toBe('11111111-1111-4111-8111-111111111111');
    });
  });

  describe('Unread sync, floating chat orchestration & notification store integration', () => {
    it('syncs unread counts, clears single threads, and reacts to useNotificationStore.markAllRead', () => {
      const myId = '11111111-1111-4111-8111-111111111111';
      const senderA = '22222222-2222-4222-8222-222222222222';
      const senderB = '33333333-3333-4333-8333-333333333333';

      useSessionStore.getState().loginSession({
        id: myId,
        name: 'Raven Voss',
        email: 'raven@nexus.test',
        role: 'owner',
        active_workspace: 'band',
      } as any);

      const epoch = useSessionStore.getState().sessionEpoch;
      useChatStore.getState().syncAllMessages(
        [
          { id: 'm1', sender_id: senderA, receiver_id: myId, message: 'Set times?', is_read: false },
          { id: 'm2', sender_id: senderB, receiver_id: myId, message: 'Load in 6pm', is_read: false },
          {
            id: 'm3',
            sender_id: senderB,
            receiver_id: myId,
            message: '__NEXUS_RICH_V1__{"reactionUpdate":true}',
            is_read: false,
          },
          { id: 'm4', sender_id: myId, receiver_id: senderA, message: 'On my way', is_read: false },
        ],
        [myId],
        epoch
      );

      // Reaction envelope and own standard outbound DM are excluded from unread count
      expect(useChatStore.getState().totalUnreadCount).toBe(2);
      expect(useChatStore.getState().unreadMessageIds).toEqual(['m1', 'm2']);

      // Mark thread A read locally
      useChatStore.getState().markThreadReadLocal(senderA);
      expect(useChatStore.getState().totalUnreadCount).toBe(1);
      expect(useChatStore.getState().unreadMessageIds).toEqual(['m2']);
      expect(useChatStore.getState().lastReadEvent?.chatId).toBe(senderA);

      // Trigger read-all through useNotificationStore -> automatically clears useChatStore unread state
      useNotificationStore.getState().markAllRead('band:123');
      expect(useChatStore.getState().totalUnreadCount).toBe(0);
      expect(useChatStore.getState().unreadMessageIds).toEqual([]);
      expect(useChatStore.getState().allMessages.every((m) => m.is_read === true)).toBe(true);
    });

    it('routes openFloatingChat through Zustand pendingFloatingThread and routes logged-out send errors to useNotificationStore toast', async () => {
      await openFloatingChat('22222222-2222-4222-8222-222222222222', {
        name: 'Vortex Venue',
        avatar_url: 'https://cdn.example.com/vortex.png',
      });

      const pending = useChatStore.getState().pendingFloatingThread;
      expect(pending?.profile_id).toBe('22222222-2222-4222-8222-222222222222');
      expect(pending?.name).toBe('Vortex Venue');

      useChatStore.getState().consumePendingFloatingThread();
      expect(useChatStore.getState().pendingFloatingThread).toBeNull();

      // Attempt send while logged out -> error routed to useNotificationStore toast
      const res = await useChatStore
        .getState()
        .sendMessage('22222222-2222-4222-8222-222222222222', 'Hello');
      expect(res.success).toBe(false);
      expect(useNotificationStore.getState().toast?.type).toBe('error');
      expect(useNotificationStore.getState().toast?.message).toContain('Sign in');
    });
  });

  describe('Logout safety & sessionEpoch stale-fetch guard', () => {
    it('immediately resets chat state on useSessionStore.logout() and rejects stale pre-logout writes', () => {
      const userA = '11111111-1111-4111-8111-111111111111';
      const userB = '44444444-4444-4444-8444-444444444444';
      const sender = '22222222-2222-4222-8222-222222222222';

      useSessionStore.getState().loginSession({
        id: userA,
        name: 'User A',
        email: 'a@nexus.test',
        role: 'owner',
        active_workspace: 'band',
      } as any);

      const epochA = useSessionStore.getState().sessionEpoch;
      useChatStore.setState({
        activeRecipientId: sender,
        messages: [{ id: 'msg-a', sender_id: sender, receiver_id: userA, message: 'Private A' }],
      });
      useChatStore.getState().syncAllMessages(
        [{ id: 'msg-a', sender_id: sender, receiver_id: userA, message: 'Private A', is_read: false }],
        [userA],
        epochA
      );
      expect(useChatStore.getState().totalUnreadCount).toBe(1);

      // Logout must synchronously clear all chat state
      useSessionStore.getState().logout();
      expect(useChatStore.getState().activeRecipientId).toBeNull();
      expect(useChatStore.getState().messages).toEqual([]);
      expect(useChatStore.getState().allMessages).toEqual([]);
      expect(useChatStore.getState().totalUnreadCount).toBe(0);

      // Stale in-flight fetch completing after logout must be rejected
      useChatStore.getState().syncAllMessages(
        [{ id: 'msg-stale', sender_id: sender, receiver_id: userA, message: 'Stale', is_read: false }],
        [userA],
        epochA
      );
      expect(useChatStore.getState().allMessages).toEqual([]);
      expect(useChatStore.getState().totalUnreadCount).toBe(0);

      // Even after User B logs in, stale epochA fetch from User A must STILL be rejected
      useSessionStore.getState().loginSession({
        id: userB,
        name: 'User B',
        email: 'b@nexus.test',
        role: 'owner',
        active_workspace: 'promoter',
      } as any);
      expect(useSessionStore.getState().sessionEpoch).toBeGreaterThan(epochA);

      useChatStore.getState().syncAllMessages(
        [{ id: 'msg-stale-2', sender_id: sender, receiver_id: userA, message: 'Leak', is_read: false }],
        [userA],
        epochA
      );
      expect(useChatStore.getState().allMessages).toEqual([]);
      expect(useChatStore.getState().totalUnreadCount).toBe(0);
    });
  });
});
