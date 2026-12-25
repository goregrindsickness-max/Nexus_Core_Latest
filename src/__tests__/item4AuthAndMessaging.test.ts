import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  setMockAuthSession,
  getMockAuthSession,
  seedSupabaseTable,
  getSupabaseTableRows,
} from '@/src/__tests__/mocks';
import { getSupabase } from '../lib/supabaseClient';
import * as apiConfig from '../utils/apiConfig';
import {
  useSessionStore,
  sanitizePlaceholderFields,
  isPlaceholderIdentityValue,
} from '../store/useSessionStore';
import {
  useChatStore,
  getAllValidUserIds,
  sendDirectMessage,
} from '../store/useChatStore';
import { useNotificationStore } from '../store/useNotificationStore';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const AUTH_UID_A = '11111111-1111-4111-8111-111111111111';
const AUTH_UID_B = '22222222-2222-4222-8222-222222222222';
const RECIPIENT_ID = '33333333-3333-4333-8333-333333333333';
const STALE_ID = '99999999-9999-4999-8999-999999999999';

describe('Item #4 — Auth, SessionEpoch & Messaging Offline Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    useSessionStore.getState().logout();
    useChatStore.getState().resetForLogout();
    setMockAuthSession({
      access_token: 'mock-access-token',
      refresh_token: 'mock-refresh-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: AUTH_UID_A, email: 'james@nexus.test', role: 'authenticated' },
    });
    useNotificationStore.setState({
      toast: null,
      items: [],
      activeUserStorageKey: null,
      lastAllReadAt: 0,
      lastAllReadScopeKey: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. useSessionStore Auth, Logout & sessionEpoch Guards', () => {
    it('calls supabase.auth.signOut(), clears session/profile state, bumps sessionEpoch, and auto-resets useChatStore on logout', () => {
      const sb = getSupabase()!;
      const signOutSpy = vi.spyOn(sb.auth, 'signOut');
      signOutSpy.mockClear();

      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        email: 'james@nexus.test',
        role: 'user',
        active_workspace: 'fan_only',
        account_type: 'fan',
        band_id: 'band-123',
      } as any);

      const epochAfterLogin = useSessionStore.getState().sessionEpoch;
      expect(useSessionStore.getState().isLoggedOut).toBe(false);
      expect(useSessionStore.getState().hydrationStatus).toBe('local');
      expect(useSessionStore.getState().activeWorkspace).toBe('fan_only');

      useChatStore.setState({
        activeRecipientId: RECIPIENT_ID,
        activeInboxThreadId: RECIPIENT_ID,
        messages: [{ id: 'm1', sender_id: RECIPIENT_ID, receiver_id: AUTH_UID_A, message: 'Hey' }],
        allMessages: [{ id: 'm1', sender_id: RECIPIENT_ID, receiver_id: AUTH_UID_A, message: 'Hey', is_read: false }],
        unreadMessageIds: ['m1'],
        totalUnreadCount: 1,
        guestSessionId: 'usr_temp_123',
      });

      useSessionStore.getState().logout();

      expect(signOutSpy).toHaveBeenCalledTimes(1);
      const sess = useSessionStore.getState();
      expect(sess.isLoggedOut).toBe(true);
      expect(sess.userProfile).toBeNull();
      expect(sess.hydrationStatus).toBe('cold');
      expect(sess.sessionEpoch).toBe(epochAfterLogin + 1);
      expect(sess.activeWorkspace).toBe('industry_pro');
      expect(sess.activeTab).toBe('social');
      expect(sess.dashboardV2ActiveNav).toBe('EVENTS');
      expect(sess.socialSubTab).toBe('feed');
      expect(sess.activeInboxThreadId).toBeNull();
      expect(sess.activeBandId).toBe('');

      const chat = useChatStore.getState();
      expect(chat.activeRecipientId).toBeNull();
      expect(chat.activeInboxThreadId).toBeNull();
      expect(chat.messages).toEqual([]);
      expect(chat.allMessages).toEqual([]);
      expect(chat.unreadMessageIds).toEqual([]);
      expect(chat.totalUnreadCount).toBe(0);
      expect(chat.guestSessionId).toBeNull();
    });

    it('blocks mergeIdbSnapshot when logged out, epoch is stale, ID mismatches, or remote hydration already succeeded', () => {
      // Logged out
      expect(
        useSessionStore.getState().mergeIdbSnapshot({ id: AUTH_UID_A, name: 'James' } as any)
      ).toBe(false);

      // Login as User A
      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);
      const epochA = useSessionStore.getState().sessionEpoch;

      // Stale epoch rejected
      expect(
        useSessionStore.getState().mergeIdbSnapshot(
          { id: AUTH_UID_A, name: 'Stale James' } as any,
          epochA - 1
        )
      ).toBe(false);

      // Mismatched profile ID rejected
      expect(
        useSessionStore.getState().mergeIdbSnapshot(
          { id: AUTH_UID_B, name: 'Wrong User' } as any,
          epochA
        )
      ).toBe(false);

      // Valid IDB snapshot merges when status is 'local'
      expect(
        useSessionStore.getState().mergeIdbSnapshot(
          { id: AUTH_UID_A, bio: 'Cached bio from IDB' } as any,
          epochA
        )
      ).toBe(true);
      expect(useSessionStore.getState().hydrationStatus).toBe('idb');
      expect(useSessionStore.getState().userProfile?.bio).toBe('Cached bio from IDB');

      // Once remote profile merges, slower IDB snapshot must NOT clobber it
      expect(
        useSessionStore.getState().mergeRemoteProfile(
          { id: AUTH_UID_A, bio: 'Fresh remote bio' } as any,
          'supabase_profile',
          epochA
        )
      ).toBe(true);
      expect(useSessionStore.getState().hydrationStatus).toBe('remote');
      expect(useSessionStore.getState().userProfile?.bio).toBe('Fresh remote bio');

      expect(
        useSessionStore.getState().mergeIdbSnapshot(
          { id: AUTH_UID_A, bio: 'Stale IDB overwrite' } as any,
          epochA
        )
      ).toBe(false);
      expect(useSessionStore.getState().userProfile?.bio).toBe('Fresh remote bio');
    });

    it('blocks mergeRemoteProfile across account switches and strips placeholder identity fields on hydration', () => {
      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        full_name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'band',
        label_company_name: 'Brutal Records',
      } as any);
      const epochA = useSessionStore.getState().sessionEpoch;

      // Placeholder hydration values must be stripped so real profile values remain intact
      expect(isPlaceholderIdentityValue('my record label')).toBe(true);
      expect(isPlaceholderIdentityValue('new user')).toBe(true);
      expect(isPlaceholderIdentityValue('Brutal Records')).toBe(false);

      const sanitized = sanitizePlaceholderFields<Record<string, any>>(
        { label_company_name: 'My Record Label', full_name: 'New User', city: 'Austin' },
        { label_company_name: 'Brutal Records', full_name: 'James McRuff' }
      );
      expect(sanitized.label_company_name).toBe('Brutal Records');
      expect(sanitized.full_name).toBe('James McRuff');
      expect(sanitized.city).toBe('Austin');

      // Account switch bumps epoch and invalidates previous user's remote merge
      useSessionStore.getState().loginSession({
        id: AUTH_UID_B,
        name: 'Miguel Medina',
        email: 'miguel@nexus.test',
        active_workspace: 'label',
      } as any);
      expect(useSessionStore.getState().sessionEpoch).toBeGreaterThan(epochA);

      expect(
        useSessionStore.getState().mergeRemoteProfile(
          { id: AUTH_UID_A, name: 'Leaked James' } as any,
          'supabase_profile',
          epochA
        )
      ).toBe(false);
      expect(
        useSessionStore.getState().mergeRemoteProfile(
          { id: AUTH_UID_A, name: 'Wrong ID even current epoch' } as any,
          'supabase_profile',
          useSessionStore.getState().sessionEpoch
        )
      ).toBe(false);
      expect(useSessionStore.getState().userProfile?.id).toBe(AUTH_UID_B);
    });
  });

  describe('2. LoginView Supabase-First Auth vs. PIN Unlock Invariants', () => {
    it('attempts supabase.auth.signInWithPassword before PIN fallback, clears mismatched prior sessions, and warns when PIN unlocks without JWT', () => {
      const loginSrc = readSource('src/components/LoginView.tsx');

      // Must clear any prior account's Supabase Auth JWT before establishing the new session
      expect(loginSrc).toContain('existingAuthUser.id !== data.id');
      expect(loginSrc).toContain('await supabase.auth.signOut().catch(() => {})');

      // Must attempt Supabase password auth prior to checking isPinMatch
      const signInIdx = loginSrc.indexOf('supabase.auth.signInWithPassword({');
      const pinMatchIdx = loginSrc.indexOf('const isPinMatch =');
      expect(signInIdx).toBeGreaterThan(-1);
      expect(pinMatchIdx).toBeGreaterThan(signInIdx);

      // Must warn when PIN unlock succeeds without an active auth.uid() JWT session
      expect(loginSrc).toContain(
        'Profile PIN unlocked without an active Supabase Auth JWT session'
      );

      // Must use explicit PROFILE_UNLOCK_COLUMNS projection via runProjectedQuery (no select('*'))
      expect(loginSrc).toContain('PROFILE_UNLOCK_COLUMNS');
      expect(loginSrc).toContain('runProjectedQuery(');
    });
  });

  describe('3. useChatStore & sendDirectMessage RLS Payload Construction', () => {
    it('prioritizes live Supabase auth.uid() over stale profile IDs and returns [] when logged out', async () => {
      // Logged out -> empty even if mock session exists
      const loggedOutIds = await getAllValidUserIds(getSupabase());
      expect(loggedOutIds).toEqual([]);

      // Logged in with profile ID different from live auth.uid() -> live auth.uid() MUST come first
      useSessionStore.getState().loginSession({
        id: STALE_ID,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);
      setMockAuthSession({
        access_token: 'tok',
        user: { id: AUTH_UID_A, email: 'james@nexus.test' },
      });

      const ids = await getAllValidUserIds(getSupabase());
      expect(ids[0]).toBe(AUTH_UID_A);
    });

    it('rejects missing inputs and inline base64 data:image/ or data:audio/ payloads with an error toast', async () => {
      const missingRes = await sendDirectMessage('', RECIPIENT_ID, 'Hello');
      expect(missingRes.success).toBe(false);

      const emptyRes = await sendDirectMessage(AUTH_UID_A, RECIPIENT_ID, '   ');
      expect(emptyRes.success).toBe(false);

      const base64ImgRes = await sendDirectMessage(
        AUTH_UID_A,
        RECIPIENT_ID,
        'data:image/png;base64,iVBORw0KGgo='
      );
      expect(base64ImgRes.success).toBe(false);
      expect(base64ImgRes.error).toMatch(/base64/i);
      expect(useNotificationStore.getState().toast?.type).toBe('error');

      const base64AudioRes = await sendDirectMessage(
        AUTH_UID_A,
        RECIPIENT_ID,
        'data:audio/webm;base64,GkXfo='
      );
      expect(base64AudioRes.success).toBe(false);
    });

    it('prefers POST /api/social/dm when an access token is available', async () => {
      vi.spyOn(apiConfig, 'getSupabaseAccessToken').mockResolvedValue('live-jwt-token');
      const authFetchSpy = vi.spyOn(apiConfig, 'authFetch').mockResolvedValue(
        new Response(JSON.stringify({ message: { id: 'dm-server-1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);

      const res = await sendDirectMessage(AUTH_UID_A, RECIPIENT_ID, 'Yo @bdmCEO', {
        recipientEmail: 'miguel@nexus.test',
        workspaceType: 'label',
      });

      expect(res.success).toBe(true);
      expect(res.serverDispatched).toBe(true);
      expect(res.data).toEqual({ id: 'dm-server-1' });
      expect(authFetchSpy).toHaveBeenCalledTimes(1);

      const [url, init] = authFetchSpy.mock.calls[0];
      expect(url).toBe('/api/social/dm');
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body));
      expect(body.senderId).toBe(AUTH_UID_A);
      expect(body.recipientId).toBe(RECIPIENT_ID);
      expect(body.recipientEmail).toBe('miguel@nexus.test');
      expect(body.message).toBe('Yo @bdmCEO');
    });

    it('aborts direct nexus_chats fallback insert when live auth.uid() is null (never emits guest or stale IDs)', async () => {
      vi.spyOn(apiConfig, 'getSupabaseAccessToken').mockResolvedValue(null);
      setMockAuthSession(null);

      useSessionStore.getState().loginSession({
        id: STALE_ID,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);

      const res = await sendDirectMessage('usr_guest_123', RECIPIENT_ID, 'Should abort');

      expect(res.success).toBe(false);
      expect(res.data).toBeNull();
      expect(res.error).toMatch(/Active Supabase auth session required/i);
      expect(getSupabaseTableRows('nexus_chats')).toHaveLength(0);
      expect(getSupabaseTableRows('nexus_notifications')).toHaveLength(0);
    });

    it('emits live auth.uid() as sender_id and non-null receiver_id/recipient_id on direct fallback insert', async () => {
      vi.spyOn(apiConfig, 'getSupabaseAccessToken').mockResolvedValue(null);
      setMockAuthSession({
        access_token: null,
        user: { id: AUTH_UID_A, email: 'james@nexus.test' },
      });

      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);

      // Even if caller passes a stale/mismatched senderId, insert MUST use live auth.uid()
      const res = await sendDirectMessage(STALE_ID, RECIPIENT_ID, 'Test DM payload', {
        skipPush: true,
        workspaceType: 'band',
        bandId: 'band-42',
      });

      expect(res.success).toBe(true);
      expect(res.serverDispatched).toBe(false);

      const chats = getSupabaseTableRows('nexus_chats');
      expect(chats).toHaveLength(1);
      expect(chats[0].sender_id).toBe(AUTH_UID_A);
      expect(chats[0].sender_id).not.toBe(STALE_ID);
      expect(chats[0].receiver_id).toBe(RECIPIENT_ID);
      expect(chats[0].recipient_id).toBe(RECIPIENT_ID);
      expect(chats[0].is_read).toBe(false);
      // Cross-workspace payload should be rich-encoded with RICH_PREFIX
      expect(String(chats[0].message)).toContain('[[NX_RICH_V1]]');

      // Notification created for recipient with actor_id = live auth.uid()
      const notifs = getSupabaseTableRows('nexus_notifications');
      expect(notifs).toHaveLength(1);
      expect(notifs[0].user_id).toBe(RECIPIENT_ID);
      expect(notifs[0].actor_id).toBe(AUTH_UID_A);
    });

    it('skips nexus_notifications insert for same-user cross-workspace handoffs', async () => {
      vi.spyOn(apiConfig, 'getSupabaseAccessToken').mockResolvedValue(null);
      expect(getMockAuthSession()?.user?.id).toBe(AUTH_UID_A);

      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'Miguel Medina',
        email: 'miguel@nexus.test',
        active_workspace: 'band',
      } as any);

      const res = await sendDirectMessage(AUTH_UID_A, AUTH_UID_A, 'Band note to Label', {
        skipPush: true,
        senderWorkspaceType: 'band',
        senderBandId: 'band-1',
        recipientWorkspaceType: 'label',
        recipientEntityId: 'label-1',
      });

      expect(res.success).toBe(true);
      expect(getSupabaseTableRows('nexus_chats')).toHaveLength(1);
      expect(getSupabaseTableRows('nexus_notifications')).toHaveLength(0);
    });

    it('guards fetchMessagesForRecipient against stale sessionEpoch completions', async () => {
      seedSupabaseTable('nexus_chats', [
        {
          id: 'chat-a',
          sender_id: RECIPIENT_ID,
          receiver_id: AUTH_UID_A,
          recipient_id: AUTH_UID_A,
          message: 'Private thread A',
          content: 'Private thread A',
          is_read: false,
          created_at: '2026-12-01T10:00:00.000Z',
        },
      ]);

      useSessionStore.getState().loginSession({
        id: AUTH_UID_A,
        name: 'James McRuff',
        email: 'james@nexus.test',
        active_workspace: 'fan_only',
      } as any);
      const staleEpoch = useSessionStore.getState().sessionEpoch;

      // Switch accounts before fetch runs with staleEpoch
      useSessionStore.getState().loginSession({
        id: AUTH_UID_B,
        name: 'Miguel Medina',
        email: 'miguel@nexus.test',
        active_workspace: 'label',
      } as any);

      await useChatStore.getState().fetchMessagesForRecipient(RECIPIENT_ID, staleEpoch);
      expect(useChatStore.getState().messages).toEqual([]);
    });

    it('verifies useNexusMessaging prioritizes live auth.uid() and routes sends through sendDirectMessage', () => {
      const src = readSource('src/components/messaging/useNexusMessaging.ts');
      expect(src).toContain('liveAuthUid || userProfile?.id');
      expect(src).toContain('await sendDirectMessage(senderId, receiverId, msgContent');
      expect(src).not.toContain(".from('nexus_chats').insert(");
      expect(src).not.toContain(".from('nexus_chats').upsert(");
    });
  });
});
