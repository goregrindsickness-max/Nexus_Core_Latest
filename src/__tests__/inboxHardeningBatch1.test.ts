import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

const {
  mockAuthFetch,
  mockGetSupabaseAccessToken,
  mockRpc,
  mockGetSession,
  mockRefreshSession,
  mockFrom,
  mockInsert,
  mockUpdate,
  mockSupabaseClient,
} = vi.hoisted(() => {
  const authFetch = vi.fn();
  const getSupabaseAccessToken = vi.fn();
  const rpc = vi.fn();
  const getSession = vi.fn();
  const refreshSession = vi.fn();
  const from = vi.fn();
  const insert = vi.fn();
  const update = vi.fn();

  const client = {
    auth: {
      getSession: () => getSession(),
      refreshSession: () => refreshSession(),
      getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
    },
    rpc: (...args: any[]) => rpc(...args),
    from: (table: string) => from(table),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  };

  return {
    mockAuthFetch: authFetch,
    mockGetSupabaseAccessToken: getSupabaseAccessToken,
    mockRpc: rpc,
    mockGetSession: getSession,
    mockRefreshSession: refreshSession,
    mockFrom: from,
    mockInsert: insert,
    mockUpdate: update,
    mockSupabaseClient: client,
  };
});

const buildChain = (resolveValue: any = { data: null, error: null }) => {
  const chain: any = {
    select: vi.fn(() => chain),
    insert: vi.fn((...args: any[]) => {
      mockInsert(...args);
      return chain;
    }),
    update: vi.fn((...args: any[]) => {
      mockUpdate(...args);
      return chain;
    }),
    upsert: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(resolveValue)),
    maybeSingle: vi.fn(() => Promise.resolve(resolveValue)),
    then: (resolve: any, reject?: any) => Promise.resolve(resolveValue).then(resolve, reject),
  };
  return chain;
};

vi.mock('../supabase', () => ({
  getSupabase: () => mockSupabaseClient,
  supabase: mockSupabaseClient,
  setQueryBuilderWrapper: vi.fn(),
}));

vi.mock('../lib/supabaseClient', () => ({
  getSupabase: () => mockSupabaseClient,
  supabase: mockSupabaseClient,
  setQueryBuilderWrapper: vi.fn(),
}));

vi.mock('../utils/apiConfig', () => ({
  authFetch: (...args: any[]) => mockAuthFetch(...args),
  getSupabaseAccessToken: () => mockGetSupabaseAccessToken(),
}));

vi.mock('../lib/pushNotifications', () => ({
  pushManager: {
    sendPushToServer: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock('../lib/nexusChatsRealtime', () => ({
  subscribeToUserNexusChats: vi.fn(() => () => {}),
}));

import { sendDirectMessage } from '../store/useChatStore';
import { useSessionStore } from '../store/useSessionStore';
import { markChatAsRead, handleMarkAllAsRead, isReadReceiptsEnabled } from '../lib/chat';
import {
  INBOX_PROFILE_SELECT_COLUMNS,
  deriveProfileRoleLabel,
  isMuteEntryActive,
  fetchMutedConversations,
  setConversationMuteState,
  fetchHiddenConversationIds,
  unhideConversationRecord,
} from '../utils/inboxModerationHelpers';

const SENDER_UUID = '11111111-1111-4111-8111-111111111111';
const RECIPIENT_UUID = '22222222-2222-4222-8222-222222222222';

describe('Inbox Hardening Batch 1', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSupabaseAccessToken.mockResolvedValue('valid-jwt-token');
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: SENDER_UUID, email: 'sender@example.com' } } },
    });
    mockRefreshSession.mockResolvedValue({ data: { session: null } });
    mockRpc.mockResolvedValue({ data: true, error: null });
    mockFrom.mockImplementation(() => buildChain({ data: { id: 'row-1' }, error: null }));

    useSessionStore.setState({
      isLoggedOut: false,
      userProfile: {
        id: SENDER_UUID,
        name: 'Sender User',
        email: 'sender@example.com',
        role: 'industry_pro',
        read_receipts_enabled: true,
        show_active_status: true,
      },
    });
  });

  describe('1. 4xx non-fallback in useChatStore.sendDirectMessage', () => {
    it('does NOT fall back to direct nexus_chats insert on 403 blocked response', async () => {
      mockAuthFetch.mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'Message blocked: you cannot message this user.' }),
      });

      const res = await sendDirectMessage(SENDER_UUID, RECIPIENT_UUID, 'Hello blocked user');

      expect(res.success).toBe(false);
      expect(res.error).toContain('Message blocked');
      expect((res as any).status).toBe(403);
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('does NOT fall back to direct nexus_chats insert on 400 or 429 responses', async () => {
      for (const status of [400, 404, 429]) {
        vi.clearAllMocks();
        mockGetSupabaseAccessToken.mockResolvedValue('valid-jwt-token');
        mockAuthFetch.mockResolvedValue({
          ok: false,
          status,
          json: async () => ({ error: `Rejected with ${status}` }),
        });

        const res = await sendDirectMessage(SENDER_UUID, RECIPIENT_UUID, 'Test message');
        expect(res.success).toBe(false);
        expect(res.error).toBe(`Rejected with ${status}`);
        expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
        expect(mockInsert).not.toHaveBeenCalled();
      }
    });

    it('falls back to direct Supabase insert on 503 server error or network failure', async () => {
      mockAuthFetch.mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: 'Upstream unavailable' }),
      });

      const res = await sendDirectMessage(SENDER_UUID, RECIPIENT_UUID, 'Retry via fallback');

      expect(res.success).toBe(true);
      expect(mockFrom).toHaveBeenCalledWith('nexus_chats');
      expect(mockInsert).toHaveBeenCalled();
    });
  });

  describe('2. Read-receipt gating & elimination of double writes', () => {
    it('does NOT call mark_thread_as_read RPC or nexus_chats.update when read receipts are disabled', async () => {
      useSessionStore.setState({
        isLoggedOut: false,
        userProfile: {
          id: SENDER_UUID,
          name: 'Private User',
          email: 'sender@example.com',
          role: 'industry_pro',
          read_receipts_enabled: false,
        },
      });

      expect(isReadReceiptsEnabled()).toBe(false);

      const ok = await markChatAsRead(RECIPIENT_UUID, SENDER_UUID);
      expect(ok).toBe(true);
      expect(mockRpc).not.toHaveBeenCalledWith('mark_thread_as_read', expect.anything());
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
      // Private notifications are still cleared for the local user
      expect(mockFrom).toHaveBeenCalledWith('nexus_notifications');
    });

    it('routes grp_* threads through mark_thread_as_read RPC without redundant direct nexus_chats UPDATE when RPC succeeds', async () => {
      const ok = await markChatAsRead('grp_tour_crew_123', SENDER_UUID, {
        readReceiptsEnabled: true,
      });

      expect(ok).toBe(true);
      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('mark_thread_as_read', {
        p_chat_id: 'grp_tour_crew_123',
        p_profile_id: SENDER_UUID,
      });
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
    });

    it('skips redundant direct nexus_chats and nexus_notifications UPDATEs in handleMarkAllAsRead when RPC succeeds', async () => {
      await handleMarkAllAsRead(SENDER_UUID, undefined, { readReceiptsEnabled: true });

      expect(mockRpc).toHaveBeenCalledTimes(1);
      expect(mockRpc).toHaveBeenCalledWith('mark_all_chats_and_notifications_read', {
        p_profile_id: SENDER_UUID,
      });
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_notifications');
    });

    it('skips nexus_chats read writes in handleMarkAllAsRead when readReceiptsEnabled is false', async () => {
      await handleMarkAllAsRead(SENDER_UUID, undefined, { readReceiptsEnabled: false });

      expect(mockRpc).not.toHaveBeenCalled();
      expect(mockFrom).not.toHaveBeenCalledWith('nexus_chats');
      expect(mockFrom).toHaveBeenCalledWith('nexus_notifications');
    });
  });

  describe('3. InboxPreferences verified selects & removal of role_badge / conversation_participants', () => {
    it('defines INBOX_PROFILE_SELECT_COLUMNS without role_badge and derives role labels safely', () => {
      expect(INBOX_PROFILE_SELECT_COLUMNS).not.toContain('role_badge');
      expect(INBOX_PROFILE_SELECT_COLUMNS).toContain('full_name');
      expect(INBOX_PROFILE_SELECT_COLUMNS).toContain('console_handle');
      expect(deriveProfileRoleLabel({ active_workspace: 'band' })).toBe('Band');
      expect(deriveProfileRoleLabel({ active_workspace: 'promoter' })).toBe('Promoter');
      expect(deriveProfileRoleLabel({ account_type: 'industry pro' })).toBe('Industry Pro');
      expect(deriveProfileRoleLabel({ account_type: 'fan' })).toBe('Fan');
    });

    it('contains zero role_badge selects or conversation_participants queries in InboxPreferences.tsx and InboxTerminal.tsx', () => {
      const prefsSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/messaging/InboxPreferences.tsx'),
        'utf-8'
      );
      const terminalSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/messaging/InboxTerminal.tsx'),
        'utf-8'
      );

      expect(prefsSrc).not.toMatch(/\.select\([^)]*role_badge/);
      expect(prefsSrc).not.toContain("from('conversation_participants')");
      expect(terminalSrc).not.toContain("from('conversation_participants')");
    });
  });

  describe('4. muted_conversations & hidden_conversations helpers + migration/server contracts', () => {
    it('hydrates active mutes and ignores expired muted_until entries', async () => {
      const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

      expect(isMuteEntryActive({ muted_until: null })).toBe(true);
      expect(isMuteEntryActive({ muted_until: futureIso })).toBe(true);
      expect(isMuteEntryActive({ muted_until: pastIso })).toBe(false);

      const mockSb = {
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() =>
              Promise.resolve({
                data: [
                  { thread_key: RECIPIENT_UUID, muted_until: null },
                  { thread_key: 'grp_active', muted_until: futureIso },
                  { thread_key: 'grp_expired', muted_until: pastIso },
                ],
                error: null,
              })
            ),
          })),
        })),
      };

      const mutedMap = await fetchMutedConversations(mockSb, SENDER_UUID);
      expect(mutedMap).toEqual({
        [RECIPIENT_UUID]: true,
        grp_active: true,
      });
      expect(mockSb.from).toHaveBeenCalledWith('muted_conversations');
    });

    it('upserts on mute and deletes on unmute via muted_conversations', async () => {
      const upsertSpy = vi.fn(() => Promise.resolve({ error: null }));
      const eqThreadSpy = vi.fn(() => Promise.resolve({ error: null }));
      const eqUserSpy = vi.fn(() => ({ eq: eqThreadSpy }));
      const deleteSpy = vi.fn(() => ({ eq: eqUserSpy }));

      const mockSb = {
        from: vi.fn(() => ({
          upsert: upsertSpy,
          delete: deleteSpy,
        })),
      };

      await setConversationMuteState(mockSb, SENDER_UUID, RECIPIENT_UUID, true);
      expect(mockSb.from).toHaveBeenCalledWith('muted_conversations');
      expect(upsertSpy).toHaveBeenCalledWith(
        { user_id: SENDER_UUID, thread_key: RECIPIENT_UUID, muted_until: null },
        { onConflict: 'user_id,thread_key' }
      );

      await setConversationMuteState(mockSb, SENDER_UUID, RECIPIENT_UUID, false);
      expect(deleteSpy).toHaveBeenCalled();
      expect(eqUserSpy).toHaveBeenCalledWith('user_id', SENDER_UUID);
      expect(eqThreadSpy).toHaveBeenCalledWith('thread_key', RECIPIENT_UUID);
    });

    it('reads and unhides conversations via public.hidden_conversations', async () => {
      const eqConvSpy = vi.fn(() => Promise.resolve({ error: null }));
      const eqUserDelSpy = vi.fn(() => ({ eq: eqConvSpy }));
      const mockSb = {
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() =>
              Promise.resolve({
                data: [{ conversation_id: RECIPIENT_UUID }, { conversation_id: 'grp_tour_1' }],
                error: null,
              })
            ),
          })),
          delete: vi.fn(() => ({ eq: eqUserDelSpy })),
        })),
      };

      const hidden = await fetchHiddenConversationIds(mockSb, SENDER_UUID);
      expect(hidden.ids).toEqual([RECIPIENT_UUID, 'grp_tour_1']);
      expect(mockSb.from).toHaveBeenCalledWith('hidden_conversations');

      await unhideConversationRecord(mockSb, SENDER_UUID, RECIPIENT_UUID);
      expect(eqUserDelSpy).toHaveBeenCalledWith('user_id', SENDER_UUID);
      expect(eqConvSpy).toHaveBeenCalledWith('conversation_id', RECIPIENT_UUID);
    });

    it('verifies Batch 1 SQL migration & server DM routes enforce blocks, mutes, and update immutability', () => {
      const sql = fs.readFileSync(
        path.resolve(process.cwd(), 'supabase/migrations/20261231_inbox_hardening_batch1.sql'),
        'utf-8'
      );
      const serverSocial = fs.readFileSync(
        path.resolve(process.cwd(), 'server/routes/social.ts'),
        'utf-8'
      );

      expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.muted_conversations');
      expect(sql).toContain('auth.uid()::text = user_id::text');
      expect(sql).toContain('is_chat_pair_blocked');
      expect(sql).toContain('nexus_chats_sender_insert');
      expect(sql).toContain('enforce_nexus_chats_update_guard');
      expect(sql).toContain('nexus_chats_participant_update');

      expect(serverSocial).toContain('getBlockedUserIdsForSender');
      expect(serverSocial).toContain('getMutedRecipientIdsForThread');
      expect(serverSocial).toContain("from('blocks')");
      expect(serverSocial).toContain("from('muted_conversations')");
    });
  });
});
