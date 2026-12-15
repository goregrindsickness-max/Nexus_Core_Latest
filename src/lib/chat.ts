import { supabase } from './supabaseClient';
import { invalidateSupabaseQueryCache } from './supabaseQueryCache';

export const isUnread = (chatItem: any, currentUserId: string) => {
  if (!chatItem || !currentUserId) return false;

  // If user sent it, it's never unread for them
  if (String(chatItem.sender_id).toLowerCase() === String(currentUserId).toLowerCase()) return false;
  
  // Check if user is the intended target (receiver_id or recipient_id)
  const isRecipient = 
    (chatItem.receiver_id && String(chatItem.receiver_id).toLowerCase() === String(currentUserId).toLowerCase()) ||
    (chatItem.recipient_id && String(chatItem.recipient_id).toLowerCase() === String(currentUserId).toLowerCase());
  
  // Return unread status
  return isRecipient && (chatItem.is_read === false || chatItem.is_read === null);
};

export const markChatAsRead = async (
  chatId?: string,
  currentUserId?: string,
  options?: { scopeKey?: string; userEmail?: string | null }
) => {
  try {
    // 1. Resolve Active User ID safely from explicit arg or live Supabase auth session only
    const { data: { session } } = await supabase.auth.getSession();
    let resolvedUser = currentUserId || session?.user?.id || null;

    if (!resolvedUser && typeof localStorage !== 'undefined') {
      const savedProfile =
        localStorage.getItem('nexus_core_user_profile') ||
        localStorage.getItem('nexus_user_profile');
      if (savedProfile) {
        try {
          const parsed = JSON.parse(savedProfile);
          resolvedUser = parsed?.id || null;
        } catch (e) {}
      }
    }

    // Ensure resolvedUser is not a JWT token (JWT tokens start with 'ey')
    const targetUserId =
      resolvedUser && String(resolvedUser).startsWith('ey') ? null : resolvedUser;

    const userEmail =
      options?.userEmail ||
      session?.user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('nexus_user_email') : null);

    // 2. Call thread-scoped RPC when chatId is provided (NEVER fall back to mark-all!)
    let rpcSuccess = false;
    if (chatId) {
      try {
        const { data, error } = await supabase.rpc('mark_thread_as_read', {
          p_chat_id: chatId,
          p_profile_id: targetUserId || null,
        });
        if (!error && data !== false) {
          rpcSuccess = true;
        }
      } catch (e) {
        console.warn('[MARK READ RPC EXCEPTION]:', e);
      }
    }

    // Direct scoped fallback update on nexus_chats (ALWAYS requires targetUserId)
    if (chatId && targetUserId && !rpcSuccess) {
      const { error: updErr } = await supabase
        .from('nexus_chats')
        .update({ is_read: true })
        .eq('sender_id', chatId)
        .eq('is_read', false)
        .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);

      if (updErr) {
        console.warn('[MARK READ DIRECT FALLBACK ERROR]:', updErr.message);
      }
    }

    // Scope notification read update strictly to actor_id = chatId when marking a single thread
    if (targetUserId) {
      try {
        let notifQuery = supabase
          .from('nexus_notifications')
          .update({ is_read: true })
          .eq('user_id', targetUserId)
          .eq('is_read', false);

        if (chatId) {
          notifQuery = notifQuery.eq('actor_id', chatId);
        }

        await notifQuery;
      } catch (nErr) {
        console.warn('[MARK READ NOTIFICATIONS ERROR]:', nErr);
      }
    }

    // 3. Persist to active user's localStorage caches only
    if (typeof localStorage !== 'undefined') {
      const candidateKeys = new Set<string>();
      const identifiers = [userEmail, targetUserId].filter(Boolean) as string[];
      identifiers.forEach((idVal) => {
        const norm = idVal.toLowerCase().trim();
        candidateKeys.add(`nexus_chats_${norm}`);
        candidateKeys.add(`nexus_inbox_threads_${norm}`);
        if (options?.scopeKey) {
          candidateKeys.add(`nexus_inbox_threads_${options.scopeKey.toLowerCase()}_${norm}`);
        }
      });
      if (options?.scopeKey) {
        candidateKeys.add(`nexus_inbox_threads_${options.scopeKey.toLowerCase()}`);
      }

      candidateKeys.forEach((key) => {
        const saved = localStorage.getItem(key);
        if (!saved) return;
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const updated = parsed.map((c: any) => {
              if (
                !chatId ||
                c.id === chatId ||
                c.contactId === chatId ||
                c.groupId === chatId ||
                (c.email && c.email.toLowerCase() === chatId.toLowerCase())
              ) {
                const msgs = Array.isArray(c.messages)
                  ? c.messages.map((m: any) => ({ ...m, is_read: true, read: true }))
                  : c.messages;
                return {
                  ...c,
                  unread: 0,
                  unreadCount: 0,
                  isRead: true,
                  is_read: true,
                  messages: msgs,
                };
              }
              return c;
            });
            localStorage.setItem(key, JSON.stringify(updated));
          }
        } catch (e) {}
      });
    }

    // 4. Invalidate chat cache & notify listeners optimistically without triggering full GET storm
    invalidateSupabaseQueryCache('nexus_chats:user:');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_chat_read', { detail: { chatId, scopeKey: options?.scopeKey } }));
    }

    return true;
  } catch (err) {
    console.error('[MARK READ EXCEPTION]:', err);
    return false;
  }
};

export const handleMarkAllAsRead = async (
  profileId?: string,
  setThreads?: React.Dispatch<React.SetStateAction<any[]>>,
  options?: { scopeKey?: string; userEmail?: string | null }
) => {
  // 1. Instantly update local React state for immediate visual responsiveness
  if (setThreads) {
    setThreads((prev) =>
      prev.map((thread) => ({
        ...thread,
        is_read: true,
        unread: 0,
        unreadCount: 0,
        unread_count: 0,
        isRead: true,
        read: true,
      }))
    );
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const targetUserId = profileId || session?.user?.id || null;
    const userEmail =
      options?.userEmail ||
      session?.user?.email ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('nexus_user_email') : null);

    if (!targetUserId) {
      return;
    }

    // 2. Persist to database via Security Definer RPC + scoped fallback
    const { error } = await supabase.rpc('mark_all_chats_and_notifications_read', {
      p_profile_id: targetUserId,
    });

    if (error) {
      console.warn('[MARK ALL READ RPC ERROR]:', error.message);
    }

    await supabase
      .from('nexus_chats')
      .update({ is_read: true })
      .eq('is_read', false)
      .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);

    await supabase
      .from('nexus_notifications')
      .update({ is_read: true })
      .eq('user_id', targetUserId)
      .eq('is_read', false);

    // 3. Update localStorage caches strictly for the active user / workspace scope
    if (typeof localStorage !== 'undefined') {
      const scopedChatKeys = new Set<string>();
      const scopedNotifKeys = new Set<string>();
      const identifiers = [targetUserId, userEmail].filter(Boolean) as string[];

      identifiers.forEach((idVal) => {
        const norm = idVal.toLowerCase().trim();
        scopedChatKeys.add(`nexus_chats_${norm}`);
        scopedChatKeys.add(`nexus_inbox_threads_${norm}`);
        scopedNotifKeys.add(`nexus_notifications_${norm}`);
        if (options?.scopeKey) {
          scopedChatKeys.add(`nexus_inbox_threads_${options.scopeKey.toLowerCase()}_${norm}`);
        }
      });
      if (options?.scopeKey) {
        scopedChatKeys.add(`nexus_inbox_threads_${options.scopeKey.toLowerCase()}`);
      }

      scopedChatKeys.forEach((key) => {
        try {
          const saved = localStorage.getItem(key);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              const updated = parsed.map((c: any) => ({
                ...c,
                unread: 0,
                unreadCount: 0,
                isRead: true,
                is_read: true,
              }));
              localStorage.setItem(key, JSON.stringify(updated));
            }
          }
        } catch (e) {}
      });

      scopedNotifKeys.forEach((key) => {
        try {
          const saved = localStorage.getItem(key);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) {
              const updated = parsed.map((n: any) => ({ ...n, read: true, is_read: true }));
              localStorage.setItem(key, JSON.stringify(updated));
            }
          }
        } catch (e) {}
      });
    }

    invalidateSupabaseQueryCache('nexus_chats:user:');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_all_read', { detail: { scopeKey: options?.scopeKey } }));
      window.dispatchEvent(
        new CustomEvent('nexus_chats_updated', {
          detail: { source: 'mark_all_read', scopeKey: options?.scopeKey },
        })
      );
    }
  } catch (err) {
    console.error('[MARK ALL READ EXCEPTION]:', err);
  }
};
