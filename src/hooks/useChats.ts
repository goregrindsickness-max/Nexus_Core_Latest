import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSupabase } from '../supabase';
import {
  fetchCachedUserNexusChats,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import {
  useChatStore,
  getValidUserId,
  getAllValidUserIds,
  handleSendMessage,
} from '../store/useChatStore';
import { useSessionStore } from '../store/useSessionStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { subscribeToUserNexusChats } from '../lib/nexusChatsRealtime';
import { markChatAsRead } from '../lib/chat';
import { pushManager } from '../lib/pushNotifications';
import { isViewingDmThread } from '../lib/pushClient';
import {
  getDisplayPreviewForMessage,
  isValidUuid,
  parseWorkspaceContactId,
  resolveRowWorkspaceEndpoints,
} from '../utils/groupMessagingUtils';

export interface ChatMessage {
  id: string;
  sender_id: string;
  receiver_id?: string;
  recipient_id?: string;
  message?: string;
  content?: string;
  is_read?: boolean | null;
  created_at?: string;
  [key: string]: any;
}

function isMessageUnreadForUser(msg: ChatMessage, myIdLowerSet: Set<string>): boolean {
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

function doesMessageMatchThreadId(msg: ChatMessage, threadId: string, scopeKey?: string): boolean {
  if (!threadId) return false;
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

export const useChats = () => {
  const isLoggedOut = useSessionStore((s) => s.isLoggedOut);
  const sessionEpoch = useSessionStore((s) => s.sessionEpoch);
  const sessionUserId = useSessionStore((s) => s.userProfile?.id || null);
  const lastAllReadAt = useNotificationStore((s) => s.lastAllReadAt);
  const lastReadEvent = useChatStore((s) => s.lastReadEvent);
  const lastChatsUpdatedAt = useChatStore((s) => s.lastChatsUpdatedAt);
  const lastChatsUpdateSource = useChatStore((s) => s.lastChatsUpdateSource);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadMessageIds, setUnreadMessageIds] = useState<Set<string>>(new Set());
  const [currentUserId, setCurrentUserId] = useState<string | null>(sessionUserId);
  const [myUserIds, setMyUserIds] = useState<string[]>(sessionUserId ? [sessionUserId] : []);
  const [activeRecipientId, setActiveRecipientId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);

  const activeRecipientIdRef = useRef<string | null>(activeRecipientId);
  activeRecipientIdRef.current = activeRecipientId;
  const currentUserIdRef = useRef<string | null>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const myUserIdsRef = useRef<string[]>(myUserIds);
  myUserIdsRef.current = myUserIds;
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;

  const inFlightMessagesFetchRef = useRef<Promise<void> | null>(null);
  const syncDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Immediately wipe local chat state on logout or session epoch transition
  useEffect(() => {
    if (isLoggedOut) {
      if (syncDebounceTimerRef.current) {
        clearTimeout(syncDebounceTimerRef.current);
        syncDebounceTimerRef.current = null;
      }
      inFlightMessagesFetchRef.current = null;
      setMessages([]);
      setUnreadMessageIds(new Set());
      setCurrentUserId(null);
      setMyUserIds([]);
      setActiveRecipientId(null);
    }
  }, [isLoggedOut, sessionEpoch]);

  // Resolve active user IDs and subscribe to auth transitions
  useEffect(() => {
    if (isLoggedOut) return;
    const supabase = getSupabase();
    if (!supabase) return;

    const capturedEpoch = useSessionStore.getState().sessionEpoch;
    let active = true;

    const refreshIds = async () => {
      const allIds = await getAllValidUserIds(supabase, sessionUserId);
      const latest = useSessionStore.getState();
      if (!active || latest.isLoggedOut || latest.sessionEpoch !== capturedEpoch) return;
      if (allIds.length > 0) {
        setCurrentUserId((prev) => (prev === allIds[0] ? prev : allIds[0]));
        const nextKey = allIds.join('|');
        setMyUserIds((prev) => (prev.join('|') === nextKey ? prev : allIds));
      }
    };

    refreshIds();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      const latest = useSessionStore.getState();
      if (!active || latest.isLoggedOut || latest.sessionEpoch !== capturedEpoch) return;
      if (session?.user?.id) {
        setCurrentUserId((prev) => (prev === session.user.id ? prev : session.user.id));
      }
      refreshIds();
    });

    return () => {
      active = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [isLoggedOut, sessionEpoch, sessionUserId]);

  // Fetch all messages for current user to compute totalUnreadCount via shared 15s cached loader
  const fetchAllMessages = useCallback(async (forceInvalidate = false) => {
    const initialSession = useSessionStore.getState();
    if (initialSession.isLoggedOut) return;
    if (isEgressCircuitBreakerActive() && !forceInvalidate) return;
    if (inFlightMessagesFetchRef.current) {
      return inFlightMessagesFetchRef.current;
    }
    const supabase = getSupabase();
    if (!supabase) return;

    const capturedEpoch = initialSession.sessionEpoch;

    const promise = (async () => {
      try {
        const allIds = await getAllValidUserIds(supabase, initialSession.userProfile?.id || null);
        const midSession = useSessionStore.getState();
        if (midSession.isLoggedOut || midSession.sessionEpoch !== capturedEpoch) return;

        const validUuids = Array.from(
          new Set([currentUserIdRef.current, ...allIds].filter((id): id is string => Boolean(id) && isValidUuid(id)))
        );
        if (validUuids.length === 0) return;

        if (forceInvalidate) {
          invalidateSupabaseQueryCache('nexus_chats:user:');
        }

        const data = await fetchCachedUserNexusChats(supabase, validUuids, { limit: 50 });
        const postSession = useSessionStore.getState();
        if (postSession.isLoggedOut || postSession.sessionEpoch !== capturedEpoch) return;

        if (Array.isArray(data)) {
          const ordered = data.slice().reverse();
          setMessages(ordered);
          const myIdLowerSet = new Set(validUuids.map((id) => id.toLowerCase()));
          const unreadSet = new Set<string>();
          ordered.forEach((msg: ChatMessage) => {
            if (isMessageUnreadForUser(msg, myIdLowerSet)) {
              unreadSet.add(msg.id);
            }
          });
          setUnreadMessageIds(unreadSet);
          useChatStore.getState().syncAllMessages(ordered, validUuids, capturedEpoch);
        }
      } catch (e) {
        console.warn('[useChats] Exception fetching messages:', e);
      } finally {
        inFlightMessagesFetchRef.current = null;
      }
    })();

    inFlightMessagesFetchRef.current = promise;
    return promise;
  }, []);

  // React to read-all actions directly via useNotificationStore (no nexus_all_read window listener)
  useEffect(() => {
    if (!lastAllReadAt) return;
    setMessages((prev) => prev.map((msg) => ({ ...msg, is_read: true })));
    setUnreadMessageIds(new Set());
  }, [lastAllReadAt]);

  // React to single-thread reads published through useChatStore
  useEffect(() => {
    if (!lastReadEvent?.chatId) return;
    const { chatId: readChatId, scopeKey: readScopeKey } = lastReadEvent;
    setMessages((prev) =>
      prev.map((msg) =>
        doesMessageMatchThreadId(msg, readChatId, readScopeKey || undefined)
          ? { ...msg, is_read: true }
          : msg
      )
    );
    setUnreadMessageIds((prev) => {
      const next = new Set(prev);
      messagesRef.current
        .filter((m) => doesMessageMatchThreadId(m, readChatId, readScopeKey || undefined))
        .forEach((m) => next.delete(m.id));
      return next;
    });
  }, [lastReadEvent]);

  // React to chat updates published through useChatStore
  useEffect(() => {
    if (!lastChatsUpdatedAt || isLoggedOut) return;
    if (lastChatsUpdateSource === 'mark_all_read') {
      setUnreadMessageIds(new Set());
      return;
    }
    if (syncDebounceTimerRef.current) clearTimeout(syncDebounceTimerRef.current);
    syncDebounceTimerRef.current = setTimeout(() => {
      syncDebounceTimerRef.current = null;
      fetchAllMessages(true);
    }, 600);
  }, [lastChatsUpdatedAt, lastChatsUpdateSource, isLoggedOut, fetchAllMessages]);

  useEffect(() => {
    if (isLoggedOut) return;
    fetchAllMessages();

    const scheduleSyncFetch = () => {
      if (syncDebounceTimerRef.current) clearTimeout(syncDebounceTimerRef.current);
      syncDebounceTimerRef.current = setTimeout(() => {
        syncDebounceTimerRef.current = null;
        fetchAllMessages(true);
      }, 600);
    };

    const handleSync = (e?: any) => {
      if (e?.detail?.source === 'mark_all_read') {
        setUnreadMessageIds(new Set());
        return;
      }
      scheduleSyncFetch();
    };
    const handleRead = (e: any) => {
      const readChatId = e.detail?.chatId;
      const readScopeKey = e.detail?.scopeKey;
      if (readChatId) {
        setMessages((prev) =>
          prev.map((msg) =>
            doesMessageMatchThreadId(msg, readChatId, readScopeKey)
              ? { ...msg, is_read: true }
              : msg
          )
        );
        setUnreadMessageIds((prev) => {
          const next = new Set(prev);
          messagesRef.current
            .filter((m) => doesMessageMatchThreadId(m, readChatId, readScopeKey))
            .forEach((m) => next.delete(m.id));
          return next;
        });
      }
    };

    const unsubChatsStore = useChatStore.subscribe((state, prev) => {
      if (state.lastChatsUpdatedAt > 0 && state.lastChatsUpdatedAt !== prev.lastChatsUpdatedAt) {
        handleSync({ detail: { source: state.lastChatsUpdateSource } });
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('nexus_chat_read', handleRead);
    }

    const unsubChats = subscribeToUserNexusChats(currentUserId, (payload: any) => {
      if (useSessionStore.getState().isLoggedOut) return;
      const eventType = payload?.eventType;

      if (eventType === 'DELETE') {
        const deletedId = payload?.old?.id;
        if (!deletedId) return;
        setMessages((prev) => prev.filter((m) => m.id !== deletedId));
        setUnreadMessageIds((prev) => {
          if (!prev.has(deletedId)) return prev;
          const next = new Set(prev);
          next.delete(deletedId);
          return next;
        });
        return;
      }

      const incomingMessage = payload?.new;
      if (!incomingMessage) return;

      const activePartnerId = activeRecipientIdRef.current;
      const activeUid = currentUserIdRef.current;
      const allMyLower = new Set(
        [activeUid, ...myUserIdsRef.current].filter(Boolean).map((id) => String(id).toLowerCase())
      );
      const isFromMe = allMyLower.has(String(incomingMessage.sender_id || '').toLowerCase());
      const isForMe =
        allMyLower.has(String(incomingMessage.receiver_id || '').toLowerCase()) ||
        allMyLower.has(String(incomingMessage.recipient_id || '').toLowerCase());

      if (!isFromMe && !isForMe) return;

      const rawBody = String(incomingMessage.message || incomingMessage.content || '');
      const isReactionOnly = rawBody.includes('"reactionUpdate"');

      if (eventType === 'UPDATE') {
        setMessages((prev) => {
          const exists = prev.some((m) => m.id === incomingMessage.id);
          if (!exists) return prev;
          return prev.map((m) => (m.id === incomingMessage.id ? { ...m, ...incomingMessage } : m));
        });
        if (incomingMessage.is_read === true || isReactionOnly) {
          setUnreadMessageIds((prev) => {
            if (!prev.has(incomingMessage.id)) return prev;
            const next = new Set(prev);
            next.delete(incomingMessage.id);
            return next;
          });
        }
        return;
      }

      const display = getDisplayPreviewForMessage(incomingMessage);
      const endpoints = resolveRowWorkspaceEndpoints(incomingMessage);
      const isSelfCrossWorkspace = endpoints.isSameUserCrossWorkspace;
      const effectiveThreadId = display.group?.groupId || incomingMessage.sender_id;
      const isViewingActive = Boolean(
        activePartnerId &&
          (doesMessageMatchThreadId(incomingMessage, activePartnerId) ||
            (display.group?.groupId && activePartnerId === display.group.groupId))
      );

      if (!isReactionOnly) {
        if (isViewingActive && (!isFromMe || isSelfCrossWorkspace)) {
          incomingMessage.is_read = true;
          markChatAsRead(
            activePartnerId || effectiveThreadId,
            activeUid || undefined,
            isSelfCrossWorkspace && incomingMessage.id ? { messageIds: [String(incomingMessage.id)] } : undefined
          );
        } else if (!incomingMessage.is_read && (!isFromMe || isSelfCrossWorkspace)) {
          setUnreadMessageIds((prev) => new Set(prev).add(incomingMessage.id));
        }
      }

      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === incomingMessage.id);
        if (idx >= 0) {
          const updated = prev.slice();
          updated[idx] = { ...updated[idx], ...incomingMessage };
          return updated;
        }
        return [...prev, incomingMessage];
      });

      if (isReactionOnly) return;

      const isActivelyViewingSender = Boolean(
        isViewingActive ||
        isViewingDmThread(incomingMessage.sender_id) ||
        (display.group?.groupId && isViewingDmThread(display.group.groupId))
      );

      if (!isFromMe && isForMe && !isActivelyViewingSender) {
        const pushTitle = display.group
          ? `💬 ${display.group.groupName || 'Group Chat'}`
          : '💬 New Direct Message';
        const pushBody = display.group
          ? `${display.group.senderName}: ${display.preview}`
          : display.preview;
        pushManager.sendPushNotification({
          title: pushTitle,
          body: pushBody.length > 80 ? `${pushBody.substring(0, 77)}...` : pushBody,
          category: 'direct_messages',
          priority: 'P1',
          targetTab: 'messages',
          data: {
            type: 'dm',
            messageId: String(incomingMessage.id || ''),
            senderId: incomingMessage.sender_id,
            groupId: display.group?.groupId,
            groupName: display.group?.groupName,
            canonicalBody: display.preview,
          }
        });
      }
    });

    return () => {
      if (syncDebounceTimerRef.current) {
        clearTimeout(syncDebounceTimerRef.current);
        syncDebounceTimerRef.current = null;
      }
      unsubChatsStore();
      if (typeof window !== 'undefined') {
        window.removeEventListener('nexus_chat_read', handleRead);
      }
      unsubChats();
    };
  }, [fetchAllMessages, currentUserId, isLoggedOut]);

  // Sum ALL individual unread incoming messages dynamically (ignoring reactionUpdate entries)
  const totalUnreadCount = useMemo(() => {
    if (!currentUserId) return 0;

    const myIdLowerSet = new Set(
      [currentUserId, ...myUserIds].filter(Boolean).map((id) => String(id).toLowerCase())
    );

    const unreadFromMessages = messages.filter((msg) =>
      isMessageUnreadForUser(msg, myIdLowerSet)
    ).length;

    // Use unreadMessageIds as a fallback ONLY if messages array hasn't loaded yet
    return Math.max(unreadFromMessages, unreadMessageIds.size);
  }, [messages, currentUserId, myUserIds, unreadMessageIds]);

  const handleSelectThread = useCallback(
    async (thread: any) => {
      const partnerId =
        typeof thread === 'string'
          ? thread
          : thread?.partner_id || thread?.contactId || thread?.groupId || thread?.sender_id || thread?.id;

      if (!partnerId) return;

      const isGroupThread = String(partnerId).startsWith('grp_');
      const isWorkspaceThread = String(partnerId).startsWith('ws::');

      // 1. Instantly update local React state array for all messages in this thread
      setMessages((prev) =>
        prev.map((msg) => (doesMessageMatchThreadId(msg, partnerId) ? { ...msg, is_read: true } : msg))
      );

      // 2. Clear ONLY unread IDs belonging to this thread (never wipe other threads' unread badges)
      const matchingIds: string[] = [];
      setUnreadMessageIds((prev) => {
        const next = new Set(prev);
        messagesRef.current
          .filter((m) => doesMessageMatchThreadId(m, partnerId))
          .forEach((m) => {
            matchingIds.push(String(m.id));
            next.delete(m.id);
          });
        return next;
      });

      // 3. Persist Read Status scoped strictly to this thread and notifications
      const supabase = getSupabase();
      if (partnerId && currentUserId && supabase && !isGroupThread && !isWorkspaceThread) {
        try {
          const { data: rpcData, error: rpcError } = await supabase.rpc('mark_thread_as_read', {
            p_chat_id: partnerId,
            p_profile_id: currentUserId,
          });

          if (rpcError || rpcData === false) {
            if (rpcError) {
              console.warn('[useChats] mark_thread_as_read RPC error:', rpcError.message);
            }
            await markChatAsRead(partnerId, currentUserId || undefined);
          } else {
            if (isValidUuid(partnerId)) {
              await supabase
                .from('nexus_notifications')
                .update({ is_read: true })
                .eq('user_id', currentUserId)
                .eq('actor_id', partnerId)
                .or('is_read.eq.false,is_read.is.null');
            }
            invalidateSupabaseQueryCache('nexus_chats:user:');
            useChatStore.getState().markThreadReadLocal(partnerId);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('nexus_chat_read', { detail: { chatId: partnerId } }));
            }
          }
        } catch (e) {
          console.warn('Error marking thread/notifications as read:', e);
          await markChatAsRead(partnerId, currentUserId || undefined);
        }
      } else {
        useChatStore.getState().markThreadReadLocal(partnerId);
        await markChatAsRead(
          partnerId,
          currentUserId || undefined,
          isWorkspaceThread ? { messageIds: matchingIds } : undefined
        );
      }
    },
    [currentUserId]
  );
  const markThreadRead = useCallback(
    async (threadId: string) => {
      await handleSelectThread(threadId);
    },
    [handleSelectThread]
  );

  const markAllRead = useCallback(async () => {
    setMessages((prev) => prev.map((msg) => ({ ...msg, is_read: true })));
    setUnreadMessageIds(new Set());
    await useChatStore.getState().markAllChatsRead();
  }, []);

  const sendMessage = useCallback(
    async (recipientId: string, content: string) => {
      setIsSending(true);
      try {
        const result = await handleSendMessage(recipientId, content);
        await fetchAllMessages(true);
        return result;
      } finally {
        setIsSending(false);
      }
    },
    [fetchAllMessages]
  );

  return {
    messages,
    unreadMessageIds,
    totalUnreadCount,
    currentUserId,
    activeRecipientId,
    setActiveRecipientId,
    loading,
    isSending,
    sendMessage,
    markThreadRead,
    handleSelectThread,
    markAllRead,
    refetch: fetchAllMessages,
  };
};

export default useChats;
