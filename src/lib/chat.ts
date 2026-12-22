import { supabase } from './supabaseClient';
import { invalidateSupabaseQueryCache } from './supabaseQueryCache';
import {
  InboxWorkspaceScope,
  isMessageOutboundForScope,
  parseWorkspaceContactId,
  resolveRowWorkspaceEndpoints,
} from '../utils/groupMessagingUtils';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUnread = (
  chatItem: any,
  currentUserId: string,
  scope?: InboxWorkspaceScope | null
) => {
  if (!chatItem || !currentUserId) return false;

  const rawBody = String(chatItem.message || chatItem.content || '');
  if (rawBody.includes('"reactionUpdate"')) return false;

  const meLower = String(currentUserId).toLowerCase().trim();
  const senderLower = String(chatItem.sender_id || '').toLowerCase().trim();
  const isRecipient =
    (chatItem.receiver_id && String(chatItem.receiver_id).toLowerCase().trim() === meLower) ||
    (chatItem.recipient_id && String(chatItem.recipient_id).toLowerCase().trim() === meLower);

  const isUnreadFlag =
    chatItem.is_read === false || chatItem.is_read === null || chatItem.is_read === undefined;
  if (!isRecipient || !isUnreadFlag) return false;

  if (senderLower === meLower) {
    const endpoints = resolveRowWorkspaceEndpoints(chatItem);
    if (!endpoints.isSameUserCrossWorkspace) return false;
    if (scope) {
      return !isMessageOutboundForScope(chatItem, null, new Set([meLower]), scope);
    }
    return true;
  }

  return true;
};

export const markChatAsRead = async (
  chatId?: string,
  currentUserId?: string,
  options?: { scopeKey?: string; userEmail?: string | null; messageIds?: string[] }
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

    const isGroupThread = Boolean(chatId && String(chatId).startsWith('grp_'));
    const isWorkspaceThread = Boolean(chatId && String(chatId).startsWith('ws::'));

    // 2. Call thread-scoped RPC when chatId is a standard DM (NEVER fall back to mark-all!)
    let rpcSuccess = false;
    if (chatId && !isGroupThread && !isWorkspaceThread) {
      try {
        const { data, error } = await supabase.rpc('mark_thread_as_read', {
          p_chat_id: chatId,
          p_profile_id: targetUserId || null,
        });
        if (!error && data !== false) {
          rpcSuccess = true;
        } else if (error) {
          console.warn('[MARK READ RPC ERROR]:', error.message);
        }
      } catch (e) {
        console.warn('[MARK READ RPC EXCEPTION]:', e);
      }
    }

    // Direct scoped fallback update on nexus_chats (ALWAYS requires targetUserId)
    // Also handles grp_* threads and ws::* cross-workspace threads without touching sibling workspaces
    if (chatId && targetUserId && (!rpcSuccess || isGroupThread || isWorkspaceThread)) {
      if (isWorkspaceThread) {
        let cleanIds = (options?.messageIds || []).filter((id) =>
          UUID_PATTERN.test(String(id || ''))
        );

        // If caller did not pass explicit messageIds, resolve matching unread rows for this ws::* thread
        if (cleanIds.length === 0) {
          const wsTarget = parseWorkspaceContactId(chatId);
          if (wsTarget && UUID_PATTERN.test(wsTarget.userId)) {
            const { data: candidateRows } = await supabase
              .from('nexus_chats')
              .select('id, sender_id, receiver_id, recipient_id, message, content, is_read')
              .eq('sender_id', wsTarget.userId)
              .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`)
              .or('is_read.eq.false,is_read.is.null')
              .order('created_at', { ascending: false })
              .limit(100);

            if (Array.isArray(candidateRows)) {
              const targetScopeKeyLower = wsTarget.scopeKey.toLowerCase();
              const activeScopeKeyLower = options?.scopeKey?.toLowerCase().trim() || '';
              cleanIds = candidateRows
                .filter((row: any) => {
                  const endpoints = resolveRowWorkspaceEndpoints(row);
                  if (!endpoints.hasDualEndpoints || !endpoints.sender || !endpoints.recipient) {
                    return false;
                  }
                  const senderMatchesTarget =
                    endpoints.sender.scopeKey.toLowerCase() === targetScopeKeyLower;
                  if (!senderMatchesTarget) return false;
                  if (activeScopeKeyLower) {
                    return endpoints.recipient.scopeKey.toLowerCase() === activeScopeKeyLower;
                  }
                  return true;
                })
                .map((row: any) => String(row.id))
                .filter((id: string) => UUID_PATTERN.test(id));
            }
          }
        }

        if (cleanIds.length > 0) {
          const { error: wsUpdErr } = await supabase
            .from('nexus_chats')
            .update({ is_read: true })
            .in('id', cleanIds)
            .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);
          if (wsUpdErr) {
            console.warn('[MARK READ WORKSPACE THREAD ERROR]:', wsUpdErr.message);
          }
        }
      } else if (isGroupThread) {
        const safeGroupId = String(chatId).replace(/[%_\\"']/g, '');
        if (safeGroupId) {
          const { error: grpUpdErr } = await supabase
            .from('nexus_chats')
            .update({ is_read: true })
            .ilike('message', `%"groupId":"${safeGroupId}"%`)
            .or('is_read.eq.false,is_read.is.null')
            .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);

          if (grpUpdErr) {
            console.warn('[MARK READ GROUP FALLBACK ERROR]:', grpUpdErr.message);
          }
        }
      } else {
        const { error: updErr } = await supabase
          .from('nexus_chats')
          .update({ is_read: true })
          .eq('sender_id', chatId)
          .or('is_read.eq.false,is_read.is.null')
          .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);

        if (updErr) {
          console.warn('[MARK READ DIRECT FALLBACK ERROR]:', updErr.message);
        }
      }
    }

    // Scope notification read update strictly to actor_id = chatId when marking a single 1-on-1 UUID thread
    if (targetUserId && (!chatId || UUID_PATTERN.test(chatId))) {
      try {
        let notifQuery = supabase
          .from('nexus_notifications')
          .update({ is_read: true })
          .eq('user_id', targetUserId)
          .or('is_read.eq.false,is_read.is.null');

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

      const needleLower = chatId ? chatId.toLowerCase() : '';
      candidateKeys.forEach((key) => {
        const saved = localStorage.getItem(key);
        if (!saved) return;
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const updated = parsed.map((c: any) => {
              if (
                !chatId ||
                String(c.id || '').toLowerCase() === needleLower ||
                String(c.contactId || '').toLowerCase() === needleLower ||
                String(c.groupId || '').toLowerCase() === needleLower ||
                (c.email && c.email.toLowerCase() === needleLower)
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

    // 2. Persist to database via Security Definer RPC + scoped fallback (matching false OR null)
    const { error } = await supabase.rpc('mark_all_chats_and_notifications_read', {
      p_profile_id: targetUserId,
    });

    if (error) {
      console.warn('[MARK ALL READ RPC ERROR]:', error.message);
    }

    await supabase
      .from('nexus_chats')
      .update({ is_read: true })
      .or('is_read.eq.false,is_read.is.null')
      .or(`receiver_id.eq.${targetUserId},recipient_id.eq.${targetUserId}`);

    await supabase
      .from('nexus_notifications')
      .update({ is_read: true })
      .eq('user_id', targetUserId)
      .or('is_read.eq.false,is_read.is.null');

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
