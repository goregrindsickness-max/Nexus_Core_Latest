import { getSupabase } from '../supabase';

export type NexusChatRealtimeCallback = (payload: any) => void;

interface SharedChatChannelEntry {
  userId: string;
  channel: any;
  listeners: Set<NexusChatRealtimeCallback>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let activeEntry: SharedChatChannelEntry | null = null;
const recentEvents = new Map<string, number>();

function dispatchToListeners(payload: any) {
  if (!activeEntry) return;
  const row = payload?.new || payload?.old || {};
  const eventKey = `${payload?.eventType || 'EV'}:${row?.id || ''}:${String(row?.is_read ?? '')}:${String(row?.updated_at || row?.created_at || '')}`;
  const now = Date.now();
  const lastSeen = recentEvents.get(eventKey);
  if (lastSeen && now - lastSeen < 300) {
    return;
  }
  recentEvents.set(eventKey, now);
  if (recentEvents.size > 120) {
    for (const [k, ts] of recentEvents.entries()) {
      if (now - ts > 5000) recentEvents.delete(k);
    }
  }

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
 * filtered server-side by `receiver_id`, `recipient_id`, and `sender_id` for both INSERT and UPDATE.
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
          filter: `recipient_id=eq.${cleanId}`,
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
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'nexus_chats',
          filter: `receiver_id=eq.${cleanId}`,
        },
        (payload: any) => dispatchToListeners(payload)
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'nexus_chats',
          filter: `recipient_id=eq.${cleanId}`,
        },
        (payload: any) => dispatchToListeners(payload)
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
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
