import { getSupabase } from '../supabase';

export type NexusChatRealtimeCallback = (payload: any) => void;

interface SharedChatChannelEntry {
  userId: string;
  channel: any;
  listeners: Set<NexusChatRealtimeCallback>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let activeEntry: SharedChatChannelEntry | null = null;

function dispatchToListeners(payload: any) {
  if (!activeEntry) return;
  for (const listener of Array.from(activeEntry.listeners)) {
    try {
      listener(payload);
    } catch (err) {
      console.warn('[nexusChatsRealtime] Listener error:', err);
    }
  }
}

/**
 * Single shared Supabase Realtime subscription for `public.nexus_chats`
 * filtered server-side by `receiver_id=eq.${userId}` and `sender_id=eq.${userId}`.
 * Consolidates duplicate channels across useSocialFeedSync, useChats, FloatingChatHead,
 * InboxTerminal, and useChatStore into one channel per active user session.
 */
export function subscribeToUserNexusChats(
  userId: string | null | undefined,
  callback: NexusChatRealtimeCallback,
  eventFilter?: 'INSERT' | 'UPDATE' | 'DELETE' | '*'
): () => void {
  const cleanId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanId || !UUID_REGEX.test(cleanId)) {
    return () => {};
  }

  const supabase = getSupabase();
  if (!supabase) {
    return () => {};
  }

  const wrappedCallback: NexusChatRealtimeCallback =
    eventFilter && eventFilter !== '*'
      ? (payload: any) => {
          if (payload?.eventType && payload.eventType !== eventFilter) return;
          callback(payload);
        }
      : callback;

  if (activeEntry && activeEntry.userId !== cleanId) {
    try {
      supabase.removeChannel(activeEntry.channel);
    } catch (_) {}
    activeEntry = null;
  }

  if (!activeEntry) {
    const channel = supabase
      .channel(`nexus_chats_shared_${cleanId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'nexus_chats',
          filter: `receiver_id=eq.${cleanId}`,
        },
        (payload: any) => dispatchToListeners(payload)
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'nexus_chats',
          filter: `sender_id=eq.${cleanId}`,
        },
        (payload: any) => dispatchToListeners(payload)
      )
      .subscribe();

    activeEntry = {
      userId: cleanId,
      channel,
      listeners: new Set(),
    };
  }

  const entryRef = activeEntry;
  entryRef.listeners.add(wrappedCallback);

  return () => {
    entryRef.listeners.delete(wrappedCallback);
    if (entryRef.listeners.size === 0 && activeEntry === entryRef) {
      try {
        supabase.removeChannel(entryRef.channel);
      } catch (_) {}
      activeEntry = null;
    }
  };
}
