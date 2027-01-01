import { create } from 'zustand';
import { getSupabase } from '../supabase';
import { handleMarkAllAsRead } from '../lib/chat';
import { pushManager } from '../lib/pushNotifications';
import { authFetch, getSupabaseAccessToken } from '../utils/apiConfig';
import { subscribeToUserNexusChats } from '../lib/nexusChatsRealtime';
import {
  InboxWorkspaceType,
  InboxThreadType,
  GROUP_PREFIX,
  RICH_PREFIX,
  encodeRichMessagePayload,
  resolveRowWorkspaceEndpoints,
  getDisplayPreviewForMessage,
  parseWorkspaceContactId,
  extractDirectUserId,
} from '../utils/groupMessagingUtils';
import { useSessionStore } from './useSessionStore';
import { useNotificationStore } from './useNotificationStore';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function doesChatHeadMatchActiveInboxThread(
  activeInboxThreadId: string | null | undefined,
  targetUser:
    | { id?: string | null; recipientUserId?: string | null; groupId?: string | null }
    | null
    | undefined
): boolean {
  const activeRaw = String(activeInboxThreadId || '').trim();
  const activeNorm = activeRaw.toLowerCase();
  if (!activeNorm || !targetUser) return false;

  const targetWs = targetUser.id ? parseWorkspaceContactId(targetUser.id) : null;
  const candidates = [
    targetUser.id,
    targetUser.recipientUserId,
    targetUser.groupId,
    targetUser.id ? extractDirectUserId(targetUser.id) : null,
    targetWs?.entityId,
    targetWs?.userId,
  ]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  if (candidates.includes(activeNorm)) return true;

  const activeDirect = extractDirectUserId(activeRaw).trim().toLowerCase();
  if (activeDirect && candidates.includes(activeDirect)) return true;

  const activeWs = parseWorkspaceContactId(activeRaw);
  const activeWsEntity = String(activeWs?.entityId || '').trim().toLowerCase();
  const activeWsUser = String(activeWs?.userId || '').trim().toLowerCase();
  if (activeWsEntity && candidates.includes(activeWsEntity)) return true;
  if (activeWsUser && candidates.includes(activeWsUser)) return true;

  return false;
}

export interface PendingFloatingThreadPayload {
  profile_id: string;
  name: string;
  username: string;
  avatar_url: string | null;
  [key: string]: any;
}

export interface PendingFloatingThreadRequest extends PendingFloatingThreadPayload {
  requestedAt: number;
}

export interface ChatReadSyncEvent {
  chatId: string;
  scopeKey?: string | null;
  at: number;
}

function isChatMessageUnreadForUser(msg: any, myIdLowerSet: Set<string>): boolean {
  if (!msg) return false;
  const rawBody = String(msg?.message || msg?.content || '');
  if (rawBody.includes('"reactionUpdate"')) return false;
  const unreadFlag = msg.is_read === false || msg.is_read === null || msg.is_read === undefined;
  if (!unreadFlag) return false;
  const senderLower = String(msg.sender_id || '').toLowerCase().trim();
  const isFromMe = myIdLowerSet.has(senderLower);
  if (!isFromMe) return true;
  const endpoints = resolveRowWorkspaceEndpoints(msg);
  return endpoints.isSameUserCrossWorkspace;
}

function doesChatRowMatchThread(msg: any, threadId: string, scopeKey?: string | null): boolean {
  if (!msg || !threadId) return false;
  if (threadId.startsWith('grp_')) {
    const display = getDisplayPreviewForMessage(msg);
    return display.group?.groupId === threadId;
  }
  const wsTarget = parseWorkspaceContactId(threadId);
  if (wsTarget) {
    const endpoints = resolveRowWorkspaceEndpoints(msg);
    if (!endpoints.hasDualEndpoints || !endpoints.sender || !endpoints.recipient) return false;
    const targetUserLower = wsTarget.userId.toLowerCase();
    const senderLower = String(msg.sender_id || '').toLowerCase();
    const recLower = String(msg.receiver_id || msg.recipient_id || '').toLowerCase();
    if (senderLower !== targetUserLower && recLower !== targetUserLower) return false;
    const wsKeyLower = wsTarget.scopeKey.toLowerCase();
    const activeScopeLower = scopeKey ? scopeKey.toLowerCase().trim() : '';
    if (activeScopeLower) {
      return (
        (endpoints.sender.scopeKey.toLowerCase() === wsKeyLower &&
          endpoints.recipient.scopeKey.toLowerCase() === activeScopeLower) ||
        (endpoints.recipient.scopeKey.toLowerCase() === wsKeyLower &&
          endpoints.sender.scopeKey.toLowerCase() === activeScopeLower)
      );
    }
    return (
      endpoints.sender.scopeKey.toLowerCase() === wsKeyLower ||
      endpoints.recipient.scopeKey.toLowerCase() === wsKeyLower
    );
  }
  const endpoints = resolveRowWorkspaceEndpoints(msg);
  if (endpoints.isSameUserCrossWorkspace) return false;
  return (
    msg.sender_id === threadId ||
    msg.receiver_id === threadId ||
    msg.recipient_id === threadId
  );
}

/**
 * Resolves the active authenticated user ID from explicit expectedUserId, the live Supabase session,
 * or `useSessionStore` (never reading `nexus_core_user_profile` from localStorage directly).
 */
export const getAllValidUserIds = async (
  client?: any,
  expectedUserId?: string | null
): Promise<string[]> => {
  const ids = new Set<string>();
  const sessionState = useSessionStore.getState();

  // If the user explicitly logged out and no explicit expectedUserId was passed, return empty
  if (sessionState.isLoggedOut && !expectedUserId) {
    return [];
  }

  // Always prioritize the live Supabase Auth JWT user ID (auth.uid()) so sender_id matches RLS
  const supabase = client || getSupabase();
  if (supabase && !sessionState.isLoggedOut) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user?.id) {
        ids.add(session.user.id);
      } else {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.id) ids.add(user.id);
      }
    } catch (err) {
      console.warn('Messaging Warning: Exception resolving Supabase user session ID:', err);
    }
  }

  if (expectedUserId && !String(expectedUserId).startsWith('ey')) {
    ids.add(String(expectedUserId).trim());
  }

  // Fallback to live Zustand session profile (never raw localStorage)
  if (ids.size === 0) {
    const latestSession = useSessionStore.getState();
    const storeProfileId = !latestSession.isLoggedOut ? latestSession.userProfile?.id : null;
    if (storeProfileId && !String(storeProfileId).startsWith('ey')) {
      ids.add(String(storeProfileId).trim());
    }
  }

  return Array.from(ids).filter(Boolean);
};

/**
 * Resolves active authenticated user ID from Supabase session or `useSessionStore`,
 * falling back to an ephemeral in-memory guest ID stored on `useChatStore` (reset on logout).
 */
export const getValidUserId = async (client?: any): Promise<string> => {
  const allIds = await getAllValidUserIds(client);
  if (allIds.length > 0) {
    return allIds[0];
  }

  const existingGuest = useChatStore.getState().guestSessionId;
  if (existingGuest) {
    return existingGuest;
  }

  const nextGuest = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  useChatStore.setState({ guestSessionId: nextGuest });
  return nextGuest;
};

/**
 * Direct Raw Database Message Dispatcher
 */
export const sendDirectMessage = async (
  senderId: string,
  recipientId: string,
  text: string,
  options?: {
    skipPush?: boolean;
    senderName?: string;
    senderAvatar?: string;
    recipientEmail?: string;
    bandId?: string | null;
    promoterId?: string | null;
    threadType?: InboxThreadType;
    workspaceType?: InboxWorkspaceType;
    senderWorkspaceType?: InboxWorkspaceType;
    senderEntityId?: string | null;
    senderBandId?: string | null;
    senderPromoterId?: string | null;
    recipientWorkspaceType?: InboxWorkspaceType;
    recipientEntityId?: string | null;
    recipientBandId?: string | null;
    recipientPromoterId?: string | null;
    recipientName?: string;
    recipientAvatar?: string;
  }
) => {
  const supabase = getSupabase();

  if (!senderId || !recipientId || !text || !text.trim()) {
    console.error('[Direct Chat] Send aborted: Missing senderId, recipientId, or empty message text.');
    return { success: false, error: 'Missing senderId, recipientId, or empty message text' };
  }

  if (!supabase) {
    console.error('[Direct Chat] Supabase client unavailable.');
    return { success: false, error: 'Supabase client unavailable' };
  }

  const trimmed = text.trim();
  if (trimmed.includes('data:image/') || trimmed.includes('data:audio/')) {
    console.error(
      '[Direct Chat] Send aborted: Inline base64 data:image/ or data:audio/ payloads are not allowed in nexus_chats.'
    );
    useNotificationStore
      .getState()
      .showToast('Inline base64 media cannot be sent directly; upload to storage first.', 'error');
    return {
      success: false,
      error: 'Inline base64 images are not allowed in messages; upload to Storage first.',
    };
  }

  const sessionState = useSessionStore.getState();
  const activeProfile = !sessionState.isLoggedOut ? sessionState.userProfile : null;
  let senderName =
    options?.senderName ||
    activeProfile?.full_name ||
    activeProfile?.name ||
    activeProfile?.console_handle ||
    '';

  const recipientEmail = options?.recipientEmail || (recipientId.includes('@') ? recipientId : undefined);
  const workspaceType = options?.senderWorkspaceType || options?.workspaceType;
  const bandId = options?.senderBandId ?? options?.bandId ?? null;
  const promoterId = options?.senderPromoterId ?? options?.promoterId ?? null;
  const threadType = options?.threadType;
  const senderEntityId =
    options?.senderEntityId ??
    (workspaceType === 'band' ? bandId : workspaceType === 'promoter' ? promoterId || senderId : senderId);
  const recipientWorkspaceType = options?.recipientWorkspaceType;
  const recipientEntityId =
    options?.recipientEntityId ??
    (recipientWorkspaceType === 'band'
      ? options?.recipientBandId ?? null
      : recipientWorkspaceType === 'promoter'
        ? options?.recipientPromoterId ?? recipientId
        : null);
  const hasRecipientScope = Boolean(
    recipientWorkspaceType ||
      recipientEntityId ||
      options?.recipientBandId ||
      options?.recipientPromoterId
  );
  const isSameUser = senderId.toLowerCase() === recipientId.toLowerCase();

  // Prefer server-side DM endpoint when authenticated so FCM + Web Push fires reliably
  // and cross-workspace envelopes are validated & stored consistently.
  try {
    const accessToken = await getSupabaseAccessToken();
    if (accessToken && (!isSameUser || hasRecipientScope)) {
      const apiRes = await authFetch('/api/social/dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientId,
          recipientEmail,
          message: trimmed,
          senderId,
          senderName: senderName || undefined,
          senderAvatar: options?.senderAvatar || undefined,
          workspaceType: workspaceType || undefined,
          bandId,
          promoterId,
          threadType: threadType || undefined,
          senderWorkspaceType: workspaceType || undefined,
          senderEntityId,
          senderBandId: bandId,
          senderPromoterId: promoterId,
          recipientWorkspaceType: recipientWorkspaceType || undefined,
          recipientEntityId,
          recipientBandId: options?.recipientBandId ?? null,
          recipientPromoterId: options?.recipientPromoterId ?? null,
          recipientName: options?.recipientName || undefined,
          recipientAvatar: options?.recipientAvatar || undefined,
        }),
      });
      if (apiRes.ok) {
        const apiJson = await apiRes.json().catch(() => null);
        useChatStore.getState().notifyChatsUpdated('send_dm');
        return {
          success: true,
          data: apiJson?.message || null,
          error: null,
          serverDispatched: true,
        };
      }
      const errJson = await apiRes.json().catch(() => null);
      const serverErr = errJson?.error || `Message rejected by server (${apiRes.status})`;
      if (apiRes.status >= 400 && apiRes.status < 500) {
        return {
          success: false,
          data: null,
          error: serverErr,
          status: apiRes.status,
          serverDispatched: false,
        };
      }
      console.warn('[Direct Chat] Server DM route 5xx fallback to direct Supabase:', apiRes.status, serverErr);
    }
  } catch (apiErr) {
    console.warn('[Direct Chat] Server DM route network fallback to direct Supabase:', apiErr);
  }

  // Raw, direct insert to Supabase fallback (offline/guest mode)
  const shouldEncodeScope =
    !trimmed.startsWith(RICH_PREFIX) &&
    !trimmed.startsWith(GROUP_PREFIX) &&
    Boolean(
      bandId ||
        promoterId ||
        threadType ||
        hasRecipientScope ||
        (workspaceType && workspaceType !== 'personal')
    );

  const dbPayload = shouldEncodeScope
    ? encodeRichMessagePayload({
        v: 1,
        text: trimmed,
        workspaceType: workspaceType || undefined,
        bandId,
        promoterId,
        threadType,
        senderName: senderName || undefined,
        senderAvatar: options?.senderAvatar || undefined,
        senderWorkspaceType: workspaceType || undefined,
        senderEntityId,
        senderBandId: bandId,
        senderPromoterId: promoterId,
        recipientWorkspaceType: recipientWorkspaceType || undefined,
        recipientEntityId,
        recipientBandId: options?.recipientBandId ?? null,
        recipientPromoterId: options?.recipientPromoterId ?? null,
        recipientName: options?.recipientName || undefined,
        recipientAvatar: options?.recipientAvatar || undefined,
      })
    : trimmed;

  // Direct Supabase insert requires a live auth.uid() matching sender_id under nexus_chats RLS
  let liveAuthUid: string | null = null;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    liveAuthUid = session?.user?.id || null;
    if (!liveAuthUid && typeof supabase.auth.refreshSession === 'function') {
      const { data: refreshed } = await supabase.auth.refreshSession();
      liveAuthUid = refreshed?.session?.user?.id || null;
    }
  } catch {
    liveAuthUid = null;
  }

  if (!liveAuthUid) {
    const authErr =
      'Active Supabase auth session required to send messages. Please sign out and sign back in.';
    console.error('[Direct Chat] Aborted direct nexus_chats insert: auth.uid() is null.');
    return { success: false, data: null, error: authErr };
  }

  const { data: chatData, error: chatError } = await supabase
    .from('nexus_chats')
    .insert([
      {
        sender_id: liveAuthUid,
        receiver_id: recipientId,
        recipient_id: recipientId,
        message: dbPayload,
        content: dbPayload,
        is_read: false,
      },
    ])
    .select()
    .single();

  if (chatError) {
    console.error('[Direct Chat] Supabase DB Insert Failed:', chatError.message, chatError);
  } else {
    console.log('[Direct Chat] Message written to DB successfully:', chatData);
  }

  // Direct insert to notifications (skip when DB insert failed or for same-user cross-workspace handoffs)
  if (!chatError && !isSameUser) {
    try {
      const { error: notifError } = await supabase.from('nexus_notifications').insert([
        {
          user_id: recipientId,
          actor_id: liveAuthUid,
          type: 'direct_message',
          title: 'New Direct Signal',
          content: trimmed,
          is_read: false,
        },
      ]);

      if (notifError) {
        console.warn('[Direct Chat] Notification write warning:', notifError.message);
      }
    } catch (notifErr: any) {
      console.warn('[Direct Chat] Notification write exception:', notifErr?.message || notifErr);
    }
  }

  if (!chatError && !options?.skipPush && !isSameUser) {
    const senderEmail = activeProfile?.email || '';
    const displaySender = senderName || 'Nexus Contact';
    pushManager
      .sendPushToServer({
        userId: recipientId,
        userEmail: recipientEmail,
        excludeUserId: senderId,
        excludeUserEmail: senderEmail || undefined,
        title: `💬 Direct Message from ${displaySender}`,
        body: trimmed.substring(0, 120),
        category: 'direct_messages',
        targetTab: 'messages',
        priority: 'P1',
        tag: `nexus-dm-${senderId}`,
        data: {
          senderId,
          senderName: displaySender,
        },
      })
      .catch(() => {});
  }

  useChatStore.getState().notifyChatsUpdated('send_dm');

  return { success: !chatError, data: chatData, error: chatError, serverDispatched: false };
};

/**
 * Standardized Direct Message Handler
 */
export const handleSendMessage = async (
  arg1: string,
  arg2: string,
  arg3?: string,
  client?: any
) => {
  let senderId: string = '';
  let recipientId: string = '';
  let text: string = '';

  if (arg3 && typeof arg3 === 'string' && arg3.trim().length > 0) {
    senderId = arg1;
    recipientId = arg2;
    text = arg3;
  } else {
    recipientId = arg1;
    text = arg2;
  }

  const supabase = client || getSupabase();
  if (!senderId && supabase) {
    senderId = (await getValidUserId(supabase)) || '';
  }

  return await sendDirectMessage(senderId, recipientId, text);
};

export const openFloatingChat = async (targetProfileId: string, profileData?: any) => {
  const sessionState = useSessionStore.getState();
  const activeProfile = !sessionState.isLoggedOut ? sessionState.userProfile : null;

  const hasCrossWorkspaceTarget = Boolean(
    profileData?.recipientWorkspaceType ||
      profileData?.targetWorkspaceType ||
      profileData?.isInternalWorkspace ||
      String(targetProfileId || '').startsWith('ws::')
  );

  if (activeProfile?.id && activeProfile.id === targetProfileId && !hasCrossWorkspaceTarget) {
    console.warn('[useChatStore] Target matches current user ID without cross-workspace envelope.');
  }

  const resolvedName =
    profileData?.name ||
    profileData?.username ||
    profileData?.full_name ||
    profileData?.display_name ||
    'User';

  const detailPayload = {
    profile_id: targetProfileId,
    name: resolvedName,
    username: resolvedName,
    avatar_url: profileData?.avatar || profileData?.avatar_url || null,
    ...profileData,
  };

  // Update Zustand store directly for reactive FloatingChatHead consumers
  useChatStore.getState().openFloatingThread(detailPayload);
};

export interface ChatStoreState {
  activeRecipientId: string | null;
  activeInboxThreadId: string | null;
  expandedThreadId: string | null;
  messages: any[];
  allMessages: any[];
  unreadMessageIds: string[];
  totalUnreadCount: number;
  loading: boolean;
  isSending: boolean;
  error: string | null;
  guestSessionId: string | null;
  activeSessionEpoch: number;
  lastChatsUpdatedAt: number;
  lastChatsUpdateSource: string | null;
  lastReadEvent: ChatReadSyncEvent | null;
  pendingFloatingThread: PendingFloatingThreadRequest | null;
  pendingInboxThread: PendingFloatingThreadRequest | null;

  // Backwards-compatible hook actions & standalone helper references
  setActiveRecipientId: (recipientId: string | null) => void;
  setMessages: (updater: any[] | ((prev: any[]) => any[])) => void;
  fetchMessagesForRecipient: (recipientId: string, expectedEpoch?: number) => Promise<void>;
  sendMessage: (recipientId: string, content: string) => Promise<any>;
  sendDirectMessage: typeof sendDirectMessage;
  handleSendMessage: typeof handleSendMessage;
  openFloatingChat: typeof openFloatingChat;
  getValidUserId: typeof getValidUserId;
  getAllValidUserIds: typeof getAllValidUserIds;

  // Zustand-native chat sync & lifecycle actions
  syncAllMessages: (msgs: any[], myUserIds: string[], expectedEpoch?: number) => void;
  setTotalUnreadCount: (count: number) => void;
  markThreadReadLocal: (threadId: string, scopeKey?: string | null) => void;
  markAllChatsRead: (scopeKey?: string | null, opts?: { skipDb?: boolean }) => Promise<void>;
  notifyChatsUpdated: (source?: string | null) => void;
  setActiveInboxThreadId: (threadId: string | null) => void;
  markThreadExpanded: (threadId: string | null) => void;
  openFloatingThread: (payload: PendingFloatingThreadPayload) => void;
  consumePendingFloatingThread: () => void;
  openInboxThread: (payload: PendingFloatingThreadPayload) => void;
  consumePendingInboxThread: () => void;
  ensureRealtimeSubscription: (userId?: string | null) => Promise<void>;
  teardownRealtimeSubscription: () => void;
  resetForLogout: (nextEpoch?: number) => void;
}

// Module-level realtime subscription & request sequence tracking (strictly invalidated on logout/epoch bump)
let activeRealtimeUnsub: (() => void) | null = null;
let activeRealtimeUserId: string | null = null;
let activeRealtimeEpoch: number | null = null;
let recipientFetchSeq = 0;

function isSessionStale(capturedEpoch: number): boolean {
  const session = useSessionStore.getState();
  return session.isLoggedOut || session.sessionEpoch !== capturedEpoch;
}

/**
 * True Zustand store for direct messaging state, realtime thread sync, unread tracking,
 * and floating chat orchestration. Backed by `useSessionStore` and `useNotificationStore`.
 *
 * Calling `useChatStore()` with no selector remains 100% compatible with the legacy hook API.
 */
export const useChatStore = create<ChatStoreState>((set, get) => ({
  activeRecipientId: null,
  activeInboxThreadId: useSessionStore.getState().activeInboxThreadId || null,
  expandedThreadId: null,
  messages: [],
  allMessages: [],
  unreadMessageIds: [],
  totalUnreadCount: 0,
  loading: false,
  isSending: false,
  error: null,
  guestSessionId: null,
  activeSessionEpoch: useSessionStore.getState().sessionEpoch,
  lastChatsUpdatedAt: 0,
  lastChatsUpdateSource: null,
  lastReadEvent: null,
  pendingFloatingThread: null,
  pendingInboxThread: null,

  sendDirectMessage,
  handleSendMessage,
  openFloatingChat,
  getValidUserId,
  getAllValidUserIds,

  setActiveRecipientId: (recipientId) => {
    const cleanId = recipientId ? String(recipientId).trim() : null;
    const prevId = get().activeRecipientId;
    if (prevId === cleanId) return;

    set({ activeRecipientId: cleanId, error: null });

    if (cleanId && !useSessionStore.getState().isLoggedOut) {
      void get().fetchMessagesForRecipient(cleanId);
      void get().ensureRealtimeSubscription();
    } else if (!cleanId) {
      set({ messages: [] });
    }
  },

  setMessages: (updater) => {
    set((state) => ({
      messages: typeof updater === 'function' ? updater(state.messages) : updater,
    }));
  },

  fetchMessagesForRecipient: async (recipientId, expectedEpoch) => {
    const supabase = getSupabase();
    if (!supabase || !recipientId) return;

    const session = useSessionStore.getState();
    const capturedEpoch = expectedEpoch ?? session.sessionEpoch;
    if (session.isLoggedOut || session.sessionEpoch !== capturedEpoch) {
      return;
    }

    const requestSeq = ++recipientFetchSeq;
    set({ loading: true, error: null });

    try {
      const currentUserId = await getValidUserId(supabase);
      if (isSessionStale(capturedEpoch) || requestSeq !== recipientFetchSeq) return;
      if (!currentUserId || !recipientId) return;

      if (!UUID_REGEX.test(currentUserId) || !UUID_REGEX.test(recipientId)) {
        return;
      }

      const { data, error } = await supabase
        .from('nexus_chats')
        .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
        .or(
          `and(sender_id.eq.${currentUserId},receiver_id.eq.${recipientId}),and(sender_id.eq.${recipientId},receiver_id.eq.${currentUserId}),and(sender_id.eq.${currentUserId},recipient_id.eq.${recipientId}),and(sender_id.eq.${recipientId},recipient_id.eq.${currentUserId})`
        )
        .order('created_at', { ascending: false })
        .limit(50);

      // Guard against stale in-flight fetches completing after logout or session switch
      if (isSessionStale(capturedEpoch) || requestSeq !== recipientFetchSeq) {
        return;
      }

      if (error) {
        console.error('[useChatStore] Error fetching chat messages:', error);
        set({ error: error.message || 'Failed to load messages.' });
      } else if (data) {
        set({ messages: data.slice().reverse(), error: null });
      }
    } catch (err: any) {
      if (isSessionStale(capturedEpoch) || requestSeq !== recipientFetchSeq) return;
      console.error('[useChatStore] Exception fetching chat messages:', err);
      set({ error: err?.message || 'Failed to load messages.' });
    } finally {
      if (!isSessionStale(capturedEpoch) && requestSeq === recipientFetchSeq) {
        set({ loading: false });
      }
    }
  },

  sendMessage: async (recipientId, content) => {
    const capturedEpoch = useSessionStore.getState().sessionEpoch;
    if (useSessionStore.getState().isLoggedOut) {
      const msg = 'Sign in to send messages.';
      useNotificationStore.getState().showToast(msg, 'error');
      return { success: false, error: msg };
    }

    set({ isSending: true, error: null });
    try {
      const result = await handleSendMessage(recipientId, content);
      if (!isSessionStale(capturedEpoch) && !result?.success) {
        const errMsg =
          typeof result?.error === 'string'
            ? result.error
            : result?.error?.message || 'Failed to send message.';
        set({ error: errMsg });
        useNotificationStore.getState().showToast(errMsg, 'error');
      }
      return result;
    } finally {
      if (!isSessionStale(capturedEpoch)) {
        set({ isSending: false });
      }
    }
  },

  syncAllMessages: (msgs, myUserIds, expectedEpoch) => {
    const session = useSessionStore.getState();
    if (session.isLoggedOut) return;
    if (expectedEpoch !== undefined && expectedEpoch !== session.sessionEpoch) return;

    const safeMsgs = Array.isArray(msgs) ? msgs : [];
    const myIdLowerSet = new Set(
      (myUserIds || []).filter(Boolean).map((id) => String(id).toLowerCase().trim())
    );
    const unreadIds: string[] = [];
    for (const msg of safeMsgs) {
      if (msg?.id && isChatMessageUnreadForUser(msg, myIdLowerSet)) {
        unreadIds.push(String(msg.id));
      }
    }

    set({
      allMessages: safeMsgs,
      unreadMessageIds: unreadIds,
      totalUnreadCount: unreadIds.length,
    });
  },

  setTotalUnreadCount: (count) => {
    if (useSessionStore.getState().isLoggedOut) return;
    set({ totalUnreadCount: Math.max(0, Number(count) || 0) });
  },

  markThreadReadLocal: (threadId, scopeKey = null) => {
    if (!threadId) return;
    set((state) => {
      const nextMessages = state.messages.map((msg) =>
        doesChatRowMatchThread(msg, threadId, scopeKey) ? { ...msg, is_read: true } : msg
      );
      const nextAll = state.allMessages.map((msg) =>
        doesChatRowMatchThread(msg, threadId, scopeKey) ? { ...msg, is_read: true } : msg
      );
      const matchedIds = new Set(
        state.allMessages
          .filter((msg) => doesChatRowMatchThread(msg, threadId, scopeKey))
          .map((msg) => String(msg.id))
      );
      const nextUnread = state.unreadMessageIds.filter((id) => !matchedIds.has(id));

      return {
        messages: nextMessages,
        allMessages: nextAll,
        unreadMessageIds: nextUnread,
        totalUnreadCount: nextAll.length > 0 ? nextUnread.length : state.totalUnreadCount,
        lastReadEvent: { chatId: threadId, scopeKey: scopeKey ?? null, at: Date.now() },
      };
    });
  },

  markAllChatsRead: async (scopeKey = null, opts) => {
    set((state) => ({
      messages: state.messages.map((msg) => ({ ...msg, is_read: true })),
      allMessages: state.allMessages.map((msg) => ({ ...msg, is_read: true })),
      unreadMessageIds: [],
      totalUnreadCount: 0,
      lastChatsUpdatedAt: Date.now(),
      lastChatsUpdateSource: 'mark_all_read',
    }));

    // Route read-all synchronization directly through useNotificationStore
    useNotificationStore.getState().markAllRead(scopeKey ?? null);

    if (!opts?.skipDb) {
      const session = useSessionStore.getState();
      const profile = !session.isLoggedOut ? session.userProfile : null;
      await handleMarkAllAsRead(profile?.id || undefined, undefined, {
        scopeKey: scopeKey || undefined,
        userEmail: profile?.email || null,
      });
    }
  },

  notifyChatsUpdated: (source = null) => {
    const now = Date.now();
    set({
      lastChatsUpdatedAt: now,
      lastChatsUpdateSource: source ?? null,
    });
  },

  setActiveInboxThreadId: (threadId) => {
    const clean = threadId ? String(threadId).trim() : null;
    set({ activeInboxThreadId: clean });
  },

  markThreadExpanded: (threadId) => {
    const clean = threadId ? String(threadId).trim() : null;
    set({
      expandedThreadId: clean,
      activeInboxThreadId: clean,
      pendingFloatingThread: null,
    });
  },

  openFloatingThread: (payload) => {
    set({
      pendingFloatingThread: {
        ...payload,
        requestedAt: Date.now(),
      },
    });
  },

  consumePendingFloatingThread: () => {
    set({ pendingFloatingThread: null });
  },

  openInboxThread: (payload) => {
    set({
      pendingInboxThread: {
        ...payload,
        requestedAt: Date.now(),
      },
    });
  },

  consumePendingInboxThread: () => {
    set({ pendingInboxThread: null });
  },

  ensureRealtimeSubscription: async (explicitUserId) => {
    const supabase = getSupabase();
    if (!supabase) return;

    const session = useSessionStore.getState();
    const capturedEpoch = session.sessionEpoch;
    if (session.isLoggedOut) return;

    const resolvedUserId = explicitUserId || (await getValidUserId(supabase));
    if (!resolvedUserId || isSessionStale(capturedEpoch)) return;

    if (
      activeRealtimeUnsub &&
      activeRealtimeUserId === resolvedUserId &&
      activeRealtimeEpoch === capturedEpoch
    ) {
      return;
    }

    // Tear down any previous subscription before attaching for the new user/epoch
    get().teardownRealtimeSubscription();

    activeRealtimeUserId = resolvedUserId;
    activeRealtimeEpoch = capturedEpoch;

    activeRealtimeUnsub = subscribeToUserNexusChats(
      resolvedUserId,
      async (payload: any) => {
        if (isSessionStale(capturedEpoch)) {
          get().teardownRealtimeSubscription();
          return;
        }
        if (payload?.eventType && payload.eventType !== 'INSERT') return;
        const newMsg = payload?.new;
        if (!newMsg) return;

        const senderIdStr = String(newMsg.sender_id || '').trim();
        const receiverIdStr = String(newMsg.receiver_id || newMsg.recipient_id || '').trim();
        const isForCurrentUser =
          receiverIdStr === resolvedUserId || senderIdStr === resolvedUserId;
        if (!isForCurrentUser) return;

        get().notifyChatsUpdated('realtime_insert');

        // Strictly guard open thread state against cross-thread / group / reaction-envelope contamination
        const activeRecipientId = get().activeRecipientId;
        if (!activeRecipientId) return;

        const rawBody = String(newMsg.message || newMsg.content || '');
        if (
          rawBody.startsWith(GROUP_PREFIX) ||
          (rawBody.startsWith(RICH_PREFIX) && rawBody.includes('"reactionUpdate"'))
        ) {
          return;
        }

        const belongsToActiveThread =
          (senderIdStr === activeRecipientId && receiverIdStr === resolvedUserId) ||
          (senderIdStr === resolvedUserId && receiverIdStr === activeRecipientId);

        if (!belongsToActiveThread) return;

        const { data: senderProfile } = await supabase
          .from('profiles')
          .select('id, full_name, console_handle, avatar_url')
          .eq('id', newMsg.sender_id)
          .maybeSingle();

        if (isSessionStale(capturedEpoch)) return;

        const hydratedMessage = {
          ...newMsg,
          sender: senderProfile || { full_name: 'Unknown User' },
        };

        set((state) => {
          if (state.activeRecipientId !== activeRecipientId) return state;
          if ((state.messages || []).some((m) => m.id === newMsg.id)) return state;
          return { messages: [...state.messages, hydratedMessage] };
        });
      },
      'INSERT'
    );
  },

  teardownRealtimeSubscription: () => {
    if (activeRealtimeUnsub) {
      try {
        activeRealtimeUnsub();
      } catch {
        // ignore unsubscribe errors
      }
      activeRealtimeUnsub = null;
    }
    activeRealtimeUserId = null;
    activeRealtimeEpoch = null;
  },

  resetForLogout: (nextEpoch) => {
    recipientFetchSeq += 1;
    get().teardownRealtimeSubscription();
    set({
      activeRecipientId: null,
      activeInboxThreadId: null,
      expandedThreadId: null,
      messages: [],
      allMessages: [],
      unreadMessageIds: [],
      totalUnreadCount: 0,
      loading: false,
      isSending: false,
      error: null,
      guestSessionId: null,
      activeSessionEpoch: nextEpoch ?? useSessionStore.getState().sessionEpoch,
      lastChatsUpdatedAt: 0,
      lastChatsUpdateSource: null,
      lastReadEvent: null,
      pendingFloatingThread: null,
      pendingInboxThread: null,
    });
  },
}));

/**
 * Automatic logout & session-switch guard:
 * Whenever `useSessionStore` logs out, increments `sessionEpoch`, or changes the active user ID,
 * immediately reset `useChatStore` and invalidate all in-flight fetches/subscriptions.
 */
useSessionStore.subscribe((state, prev) => {
  const epochChanged = state.sessionEpoch !== prev.sessionEpoch;
  const userSwitched =
    Boolean(prev.userProfile?.id) && state.userProfile?.id !== prev.userProfile?.id;
  const justLoggedOut = state.isLoggedOut && !prev.isLoggedOut;

  if (justLoggedOut || epochChanged || userSwitched) {
    useChatStore.getState().resetForLogout(state.sessionEpoch);
  }
});

/**
 * Reactive read-all sync from `useNotificationStore`:
 * Replaces legacy window read-all listeners with direct store subscription.
 */
useNotificationStore.subscribe((state, prev) => {
  if (state.lastAllReadAt > 0 && state.lastAllReadAt !== prev.lastAllReadAt) {
    useChatStore.setState((chatState) => ({
      messages: chatState.messages.map((msg) => ({ ...msg, is_read: true })),
      allMessages: chatState.allMessages.map((msg) => ({ ...msg, is_read: true })),
      unreadMessageIds: [],
      totalUnreadCount: 0,
      lastChatsUpdatedAt: Date.now(),
      lastChatsUpdateSource: 'mark_all_read',
    }));
  }
});

export default useChatStore;
