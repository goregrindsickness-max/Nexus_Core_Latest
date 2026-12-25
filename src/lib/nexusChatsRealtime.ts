import { Capacitor } from '@capacitor/core';
import { getSupabase } from '../supabase';
import { useChatStore } from '../store/useChatStore';

export type NexusChatRealtimeCallback = (payload: any) => void;

interface SharedChatChannelEntry {
  userId: string;
  channel: any;
  listeners: Set<NexusChatRealtimeCallback>;
  status: string;
  retryCount: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  generation: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RECONNECT_ATTEMPTS = 6;

let activeEntry: SharedChatChannelEntry | null = null;
const recentEvents = new Map<string, number>();

let lifecycleBound = false;
let cleanupLifecycleFn: (() => void) | null = null;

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

function clearReconnectTimer(entry: SharedChatChannelEntry | null) {
  if (entry?.reconnectTimer) {
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = null;
  }
}

function scheduleReconnect(entry: SharedChatChannelEntry, immediate = false) {
  if (!activeEntry || activeEntry !== entry) return;
  if (entry.listeners.size === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (entry.reconnectTimer) return;

  if (!immediate && entry.retryCount >= MAX_RECONNECT_ATTEMPTS) {
    return;
  }

  const delayMs = immediate
    ? 250
    : Math.min(30000, 1000 * Math.pow(2, entry.retryCount));

  entry.reconnectTimer = setTimeout(() => {
    entry.reconnectTimer = null;
    if (!activeEntry || activeEntry !== entry || entry.listeners.size === 0) return;
    if (!immediate) {
      entry.retryCount += 1;
    } else {
      entry.retryCount = 0;
    }
    rebuildChannel(entry);
  }, delayMs);
}

function createChannelForEntry(entry: SharedChatChannelEntry) {
  const supabase = getSupabase();
  if (!supabase) return null;

  const cleanId = entry.userId;
  const gen = ++entry.generation;
  const channel = supabase
    .channel(`nexus_chats_shared_${cleanId}_${gen}`)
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
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'nexus_chats',
        filter: `receiver_id=eq.${cleanId}`,
      },
      (payload: any) => dispatchToListeners(payload)
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'nexus_chats',
        filter: `recipient_id=eq.${cleanId}`,
      },
      (payload: any) => dispatchToListeners(payload)
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'nexus_chats',
        filter: `sender_id=eq.${cleanId}`,
      },
      (payload: any) => dispatchToListeners(payload)
    )
    .subscribe((status: string) => {
      // Ignore callbacks from superseded channels
      if (!activeEntry || activeEntry !== entry || entry.generation !== gen) return;
      entry.status = status;

      if (status === 'SUBSCRIBED') {
        entry.retryCount = 0;
        clearReconnectTimer(entry);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        scheduleReconnect(entry, false);
      }
    });

  return channel;
}

function rebuildChannel(entry: SharedChatChannelEntry) {
  const supabase = getSupabase();
  if (!supabase || !activeEntry || activeEntry !== entry) return;

  const prevChannel = entry.channel;
  entry.channel = null;
  if (prevChannel) {
    try {
      supabase.removeChannel(prevChannel);
    } catch (_) {}
  }

  entry.status = 'JOINING';
  entry.channel = createChannelForEntry(entry);
}

function ensureLifecycleListeners() {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;

  const handleResume = () => {
    const entry = activeEntry;
    if (!entry || entry.listeners.size === 0) return;

    if (entry.status !== 'SUBSCRIBED') {
      clearReconnectTimer(entry);
      scheduleReconnect(entry, true);
    }
    useChatStore.getState().notifyChatsUpdated('reconnect');
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      handleResume();
    }
  };

  const handleOnline = () => {
    handleResume();
  };

  window.addEventListener('online', handleOnline);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  let capListenerHandle: { remove: () => Promise<void> } | null = null;
  let disposed = false;

  if (Capacitor.isNativePlatform()) {
    import('@capacitor/app')
      .then(({ App }) => {
        if (disposed) return;
        return App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            handleResume();
          }
        });
      })
      .then((handle) => {
        if (disposed && handle) {
          handle.remove().catch(() => {});
        } else if (handle) {
          capListenerHandle = handle;
        }
      })
      .catch(() => {});
  }

  cleanupLifecycleFn = () => {
    disposed = true;
    lifecycleBound = false;
    window.removeEventListener('online', handleOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (capListenerHandle) {
      capListenerHandle.remove().catch(() => {});
      capListenerHandle = null;
    }
  };
}

function teardownLifecycleListeners() {
  if (cleanupLifecycleFn) {
    cleanupLifecycleFn();
    cleanupLifecycleFn = null;
  }
}

/**
 * Single shared Supabase Realtime subscription for `public.nexus_chats`
 * filtered server-side by `receiver_id`, `recipient_id`, and `sender_id` for INSERT, UPDATE, and DELETE.
 * Includes bounded exponential backoff reconnect and foreground/network recovery (web + Capacitor Android/iOS).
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
    clearReconnectTimer(activeEntry);
    if (activeEntry.channel) {
      try {
        supabase.removeChannel(activeEntry.channel);
      } catch (_) {}
    }
    activeEntry = null;
  }

  if (!activeEntry) {
    const newEntry: SharedChatChannelEntry = {
      userId: cleanId,
      channel: null,
      listeners: new Set(),
      status: 'JOINING',
      retryCount: 0,
      reconnectTimer: null,
      generation: 0,
    };
    activeEntry = newEntry;
    newEntry.channel = createChannelForEntry(newEntry);
    ensureLifecycleListeners();
  }

  const entryRef = activeEntry;
  entryRef.listeners.add(wrappedCallback);

  return () => {
    entryRef.listeners.delete(wrappedCallback);
    if (entryRef.listeners.size === 0 && activeEntry === entryRef) {
      clearReconnectTimer(entryRef);
      entryRef.generation += 1;
      if (entryRef.channel) {
        try {
          supabase.removeChannel(entryRef.channel);
        } catch (_) {}
      }
      activeEntry = null;
      teardownLifecycleListeners();
    }
  };
}
