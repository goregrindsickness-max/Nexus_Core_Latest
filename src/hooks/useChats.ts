import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSupabase } from '../supabase';
import {
  fetchCachedUserNexusChats,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';
import { getValidUserId, getAllValidUserIds, handleSendMessage } from '../store/useChatStore';
import { subscribeToUserNexusChats } from '../lib/nexusChatsRealtime';
import { markChatAsRead, handleMarkAllAsRead } from '../lib/chat';
import { pushManager } from '../lib/pushNotifications';
import { isViewingDmThread } from '../lib/pushClient';
import { getDisplayPreviewForMessage, isValidUuid } from '../utils/groupMessagingUtils';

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

export const useChats = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadMessageIds, setUnreadMessageIds] = useState<Set<string>>(new Set());
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [myUserIds, setMyUserIds] = useState<string[]>([]);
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

  // Resolve active user IDs and subscribe to auth transitions
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;

    const refreshIds = async () => {
      const allIds = await getAllValidUserIds(supabase);
      if (allIds.length > 0) {
        setCurrentUserId((prev) => (prev === allIds[0] ? prev : allIds[0]));
        const nextKey = allIds.join('|');
        setMyUserIds((prev) => (prev.join('|') === nextKey ? prev : allIds));
      }
    };

    refreshIds();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id) {
        setCurrentUserId((prev) => (prev === session.user.id ? prev : session.user.id));
      }
      refreshIds();
    });

    return () => {
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const inFlightMessagesFetchRef = useRef<Promise<void> | null>(null);
  const syncDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch all messages for current user to compute totalUnreadCount via shared 15s cached loader
  const fetchAllMessages = useCallback(async (forceInvalidate = false) => {
    if (isEgressCircuitBreakerActive() && !forceInvalidate) return;
    if (inFlightMessagesFetchRef.current) {
      return inFlightMessagesFetchRef.current;
    }
    const supabase = getSupabase();
    if (!supabase) return;

    const promise = (async () => {
      try {
        const allIds = await getAllValidUserIds(supabase);
        const validUuids = Array.from(
          new Set([currentUserIdRef.current, ...allIds].filter((id): id is string => Boolean(id) && isValidUuid(id)))
        );
        if (validUuids.length === 0) return;

        if (forceInvalidate) {
          invalidateSupabaseQueryCache('nexus_chats:user:');
        }

        const data = await fetchCachedUserNexusChats(supabase, validUuids, { limit: 50 });
        if (Array.isArray(data)) {
          const ordered = data.slice().reverse();
          setMessages(ordered);
          const myIdLowerSet = new Set(validUuids.map((id) => id.toLowerCase()));
          const unreadSet = new Set<string>();
          ordered.forEach((msg: ChatMessage) => {
            const rawMsg = String((msg as any).message || (msg as any).content || '');
            if (rawMsg.includes('"reactionUpdate"')) return;
            if (
              !myIdLowerSet.has(String(msg.sender_id || '').toLowerCase()) &&
              (msg.is_read === false || msg.is_read === null)
            ) {
              unreadSet.add(msg.id);
            }
          });
          setUnreadMessageIds(unreadSet);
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

  useEffect(() => {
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
      if (readChatId) {
        setMessages((prev) =>
          prev.map((msg) => {
            const isMatch =
              msg.sender_id === readChatId ||
              msg.receiver_id === readChatId ||
              msg.recipient_id === readChatId;
            return isMatch ? { ...msg, is_read: true } : msg;
          })
        );
        setUnreadMessageIds((prev) => {
          const next = new Set(prev);
          messagesRef.current
            .filter((m) => m.sender_id === readChatId)
            .forEach((m) => next.delete(m.id));
          return next;
        });
      }
    };
    const handleAllRead = () => {
      setMessages((prev) => prev.map((msg) => ({ ...msg, is_read: true })));
      setUnreadMessageIds(new Set());
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('nexus_chats_updated', handleSync);
      window.addEventListener('nexus_chat_read', handleRead);
      window.addEventListener('nexus_all_read', handleAllRead);
    }

    const unsubChats = subscribeToUserNexusChats(currentUserId, (payload: any) => {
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

      if (activePartnerId && activePartnerId === incomingMessage.sender_id) {
        incomingMessage.is_read = true;
        markChatAsRead(incomingMessage.sender_id, activeUid || undefined);
      } else if (!incomingMessage.is_read && !isFromMe) {
        setUnreadMessageIds((prev) => new Set(prev).add(incomingMessage.id));
      }

      setMessages((prev) => {
        if (prev.some((m) => m.id === incomingMessage.id)) return prev;
        return [...prev, incomingMessage];
      });

      const display = getDisplayPreviewForMessage(incomingMessage);
      const isActivelyViewingSender = Boolean(
        (activePartnerId && activePartnerId === incomingMessage.sender_id) ||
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
            messageId: incomingMessage.id,
            senderId: incomingMessage.sender_id,
            groupId: display.group?.groupId,
            groupName: display.group?.groupName,
          }
        });
      }
    });

    return () => {
      if (syncDebounceTimerRef.current) {
        clearTimeout(syncDebounceTimerRef.current);
        syncDebounceTimerRef.current = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('nexus_chats_updated', handleSync);
        window.removeEventListener('nexus_chat_read', handleRead);
        window.removeEventListener('nexus_all_read', handleAllRead);
      }
      unsubChats();
    };
  }, [fetchAllMessages, currentUserId]);

 // Sum ALL individual unread incoming messages dynamically
  const totalUnreadCount = useMemo(() => {
    if (!currentUserId) return 0;

    // Filter directly from messages array (single source of truth)
    const unreadFromMessages = messages.filter(
      (msg) =>
        msg.sender_id !== currentUserId &&
        (msg.is_read === false || msg.is_read === null)
    ).length;

    // Use unreadMessageIds as a fallback ONLY if messages array hasn't loaded yet
    return Math.max(unreadFromMessages, unreadMessageIds.size);
  }, [messages, currentUserId, unreadMessageIds]);

  const handleSelectThread = useCallback(
    async (thread: any) => {
      const partnerId =
        typeof thread === 'string'
          ? thread
          : thread?.partner_id || thread?.sender_id || thread?.id;

      if (!partnerId) return;

      // 1. Instantly update local React state array for all messages in this thread
      setMessages((prev) =>
        prev.map((msg) =>
          msg.sender_id === partnerId || msg.receiver_id === partnerId
            ? { ...msg, is_read: true }
            : msg
        )
      );

      // 2. Clear ONLY unread IDs belonging to this sender thread (never wipe other senders' unread badges)
      setUnreadMessageIds((prev) => {
        const next = new Set(prev);
        messagesRef.current
          .filter((m) => m.sender_id === partnerId)
          .forEach((m) => next.delete(m.id));
        return next;
      });

      // 3. Persist Read Status scoped strictly to this partner's thread and notifications
      const supabase = getSupabase();
      if (partnerId && currentUserId && supabase) {
        try {
          await supabase.rpc('mark_thread_as_read', {
            p_chat_id: partnerId,
            p_profile_id: currentUserId,
          });

          await supabase
            .from('nexus_notifications')
            .update({ is_read: true })
            .eq('user_id', currentUserId)
            .eq('actor_id', partnerId)
            .eq('is_read', false);
        } catch (e) {
          console.warn('Error marking thread/notifications as read:', e);
          await markChatAsRead(partnerId, currentUserId || undefined);
        }
      } else {
        await markChatAsRead(partnerId, currentUserId || undefined);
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
    await handleMarkAllAsRead(currentUserId || undefined);
  }, [currentUserId]);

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
