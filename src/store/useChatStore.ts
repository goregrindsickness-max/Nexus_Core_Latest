import { useState, useEffect, useCallback, useMemo } from 'react';
import { getSupabase } from '../supabase';
import { markChatAsRead, handleMarkAllAsRead } from '../lib/chat';
import { pushManager } from '../lib/pushNotifications';
import { authFetch, getSupabaseAccessToken } from '../utils/apiConfig';
import { subscribeToUserNexusChats } from '../lib/nexusChatsRealtime';
import {
  InboxWorkspaceType,
  InboxThreadType,
  GROUP_PREFIX,
  RICH_PREFIX,
  encodeRichMessagePayload,
} from '../utils/groupMessagingUtils';


/**
 * Resolves the active authenticated user ID from the live Supabase session (or explicit expectedUserId),
 * avoiding cross-account leaks from unrelated legacy localStorage keys on shared devices.
 */
export const getAllValidUserIds = async (
  client?: any,
  expectedUserId?: string | null
): Promise<string[]> => {
  const ids = new Set<string>();
  const supabase = client || getSupabase();

  if (expectedUserId && !String(expectedUserId).startsWith('ey')) {
    ids.add(String(expectedUserId).trim());
  }

  if (supabase) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        ids.add(session.user.id);
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id) ids.add(user.id);
      }
    } catch (err) {
      console.warn('Messaging Warning: Exception resolving Supabase user session ID:', err);
    }
  }

  // Only consult cached profile if no live auth session or explicit user ID was resolved
  if (ids.size === 0 && typeof localStorage !== 'undefined') {
    try {
      const savedProfile = localStorage.getItem('nexus_core_user_profile');
      if (savedProfile) {
        const parsed = JSON.parse(savedProfile);
        if (parsed?.id && !String(parsed.id).startsWith('ey')) {
          ids.add(String(parsed.id).trim());
        }
      }
    } catch (e) {
      console.warn('Messaging Warning: Failed to parse local storage profile for user ID:', e);
    }
  }

  return Array.from(ids).filter(Boolean);
};

/**
 * Resolves active authenticated user ID from Supabase session first, falling back to local profile or guest ID.
 */
export const getValidUserId = async (client?: any): Promise<string> => {
  const allIds = await getAllValidUserIds(client);
  if (allIds.length > 0) {
    return allIds[0];
  }

  if (typeof localStorage !== 'undefined') {
    try {
      let guestId = localStorage.getItem('nexus_guest_user_id');
      if (!guestId) {
        guestId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        localStorage.setItem('nexus_guest_user_id', guestId);
      }
      return guestId;
    } catch (e) {
      console.warn('Messaging Warning: Failed to parse local storage guest ID:', e);
    }
  }

  return `usr_${Date.now()}`;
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
    console.error('[Direct Chat] Send aborted: Inline base64 data:image/ or data:audio/ payloads are not allowed in nexus_chats.');
    return { success: false, error: 'Inline base64 images are not allowed in messages; upload to Storage first.' };
  }

  let senderName = options?.senderName || '';
  if (!senderName && typeof localStorage !== 'undefined') {
    try {
      const savedProf = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
      if (savedProf) {
        const parsed = JSON.parse(savedProf);
        senderName = parsed?.full_name || parsed?.name || parsed?.console_handle || '';
      }
    } catch (_) {}
  }

  const recipientEmail = options?.recipientEmail || (recipientId.includes('@') ? recipientId : undefined);
  const workspaceType = options?.senderWorkspaceType || options?.workspaceType;
  const bandId = options?.senderBandId ?? options?.bandId ?? null;
  const promoterId = options?.senderPromoterId ?? options?.promoterId ?? null;
  const threadType = options?.threadType;
  const senderEntityId =
    options?.senderEntityId ?? (workspaceType === 'band' ? bandId : workspaceType === 'promoter' ? promoterId || senderId : senderId);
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
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('nexus_chats_updated'));
        }
        return {
          success: true,
          data: apiJson?.message || null,
          error: null,
          serverDispatched: true,
        };
      }
    }
  } catch (apiErr) {
    console.warn('[Direct Chat] Server DM route fallback to direct Supabase:', apiErr);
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

  const { data: chatData, error: chatError } = await supabase
    .from('nexus_chats')
    .insert([{
      sender_id: senderId,
      receiver_id: recipientId,
      recipient_id: recipientId,
      message: dbPayload,
      content: dbPayload,
      is_read: false
    }])
    .select()
    .single();

  if (chatError) {
    console.error('[Direct Chat] Supabase DB Insert Failed:', chatError.message, chatError);
  } else {
    console.log('[Direct Chat] Message written to DB successfully:', chatData);
  }

  // Direct insert to notifications (skip for same-user cross-workspace handoffs to prevent self-echo notifications)
  if (!isSameUser) {
    try {
      const { error: notifError } = await supabase
        .from('nexus_notifications')
        .insert([{
          user_id: recipientId,
          actor_id: senderId,
          type: 'direct_message',
          title: 'New Direct Signal',
          content: trimmed,
          is_read: false
        }]);

      if (notifError) {
        console.warn('[Direct Chat] Notification write warning:', notifError.message);
      }
    } catch (notifErr: any) {
      console.warn('[Direct Chat] Notification write exception:', notifErr?.message || notifErr);
    }
  }

  if (!options?.skipPush && !isSameUser) {
    let senderEmail = '';
    if (typeof localStorage !== 'undefined') {
      try {
        const savedProf = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (savedProf) {
          const parsed = JSON.parse(savedProf);
          if (!senderName) senderName = parsed?.full_name || parsed?.name || parsed?.console_handle || '';
          if (parsed?.email) senderEmail = parsed.email;
        }
      } catch (_) {}
    }
    const displaySender = senderName || 'Nexus Contact';
    pushManager.sendPushToServer({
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
    }).catch(() => {});
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus_chats_updated'));
  }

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
  console.warn('=== [OPEN FLOATING CHAT DIAGNOSTIC] ===');
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      console.warn('1. Supabase Auth UID:', session?.user?.id || 'NO_AUTH_SESSION');
    } catch (e) {}
  }

  let activeProfile: any = null;
  if (typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
      if (stored) activeProfile = JSON.parse(stored);
    } catch (e) {}
  }

  console.warn('2. App Store Profile ID:', activeProfile?.id || 'NO_STORE_PROFILE');
  console.warn('3. Target Profile ID:', targetProfileId);

  const hasCrossWorkspaceTarget = Boolean(
    profileData?.recipientWorkspaceType ||
      profileData?.targetWorkspaceType ||
      profileData?.isInternalWorkspace ||
      String(targetProfileId || '').startsWith('ws::')
  );

  if (activeProfile?.id === targetProfileId && !hasCrossWorkspaceTarget) {
    console.warn('❌ BLOCKED: App thinks current user ID matches target ID (messaging self)');
  }

  console.log('[useChatStore] Forcing chat window open for target:', targetProfileId);
  if (typeof window !== 'undefined') {
    const detailPayload = {
      profile_id: targetProfileId,
      name: profileData?.name || profileData?.username || profileData?.full_name || profileData?.display_name || 'User',
      username: profileData?.name || profileData?.username || profileData?.full_name || profileData?.display_name || 'User',
      avatar_url: profileData?.avatar || profileData?.avatar_url || null,
      ...profileData,
    };
    window.dispatchEvent(
      new CustomEvent('nexus_open_chat_thread', { detail: detailPayload })
    );
  }
};

/**
 * Custom React Hook for Direct Messaging State Management
 */
export const useChatStore = () => {
  const [activeRecipientId, setActiveRecipientId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [loading, setLoading] = useState(false);

  const sendMessage = useCallback(async (recipientId: string, content: string) => {
    setIsSending(true);
    try {
      const result = await handleSendMessage(recipientId, content);
      return result;
    } finally {
      setIsSending(false);
    }
  }, []);

  const fetchMessagesForRecipient = useCallback(async (recipientId: string) => {
    const supabase = getSupabase();
    if (!supabase) return;

    setLoading(true);
    try {
      const currentUserId = await getValidUserId(supabase);
      if (!currentUserId || !recipientId) return;

      const isValidUUID = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
      if (!isValidUUID(currentUserId) || !isValidUUID(recipientId)) {
        return;
      }

      const { data, error } = await supabase
        .from('nexus_chats')
        .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
        .or(`and(sender_id.eq.${currentUserId},receiver_id.eq.${recipientId}),and(sender_id.eq.${recipientId},receiver_id.eq.${currentUserId}),and(sender_id.eq.${currentUserId},recipient_id.eq.${recipientId}),and(sender_id.eq.${recipientId},recipient_id.eq.${currentUserId})`)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        setMessages(data.slice().reverse());
      }
    } catch (err) {
      console.error('Error fetching chat messages:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeRecipientId) {
      fetchMessagesForRecipient(activeRecipientId);
    }

    const supabase = getSupabase();
    if (!supabase) return;

    let unsubChats: (() => void) | null = null;
    let isCancelled = false;

    getValidUserId(supabase).then((currentUserId) => {
      if (!currentUserId || isCancelled) return;

      unsubChats = subscribeToUserNexusChats(
        currentUserId,
        async (payload: any) => {
          if (payload?.eventType && payload.eventType !== 'INSERT') return;
          const newMsg = payload?.new;
          if (!newMsg) return;

          const senderIdStr = String(newMsg.sender_id || '').trim();
          const receiverIdStr = String(newMsg.receiver_id || newMsg.recipient_id || '').trim();
          const isForCurrentUser =
            receiverIdStr === currentUserId || senderIdStr === currentUserId;

          if (!isForCurrentUser) return;

          if (typeof window !== 'undefined') {
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent('nexus_chats_updated'));
            }, 0);
          }

          // Strictly guard open thread state against cross-thread / group / reaction-envelope contamination
          if (!activeRecipientId) return;
          const rawBody = String(newMsg.message || newMsg.content || '');
          if (
            rawBody.startsWith(GROUP_PREFIX) ||
            (rawBody.startsWith(RICH_PREFIX) && rawBody.includes('"reactionUpdate"'))
          ) {
            return;
          }

          const belongsToActiveThread =
            (senderIdStr === activeRecipientId && receiverIdStr === currentUserId) ||
            (senderIdStr === currentUserId && receiverIdStr === activeRecipientId);

          if (!belongsToActiveThread) return;

          const { data: senderProfile } = await supabase
            .from('profiles')
            .select('id, full_name, console_handle, avatar_url')
            .eq('id', newMsg.sender_id)
            .maybeSingle();

          const hydratedMessage = {
            ...newMsg,
            sender: senderProfile || { full_name: 'Unknown User' }
          };

          setMessages((prev) => {
            if ((prev || []).some((m) => m.id === newMsg.id)) return prev;
            return [...prev, hydratedMessage];
          });
        },
        'INSERT'
      );
    });

    return () => {
      isCancelled = true;
      if (unsubChats) {
        unsubChats();
      }
    };
  }, [activeRecipientId, fetchMessagesForRecipient]);

  return {
    activeRecipientId,
    setActiveRecipientId,
    messages,
    loading,
    isSending,
    sendMessage,
    sendDirectMessage,
    openFloatingChat,
    fetchMessagesForRecipient,
    getValidUserId,
    handleSendMessage
  };
};

export default useChatStore;
