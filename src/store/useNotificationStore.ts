import { create } from 'zustand';
import { DbNotification } from '../types';

export interface ToastPayload {
  id: number;
  message: string;
  type: 'info' | 'error';
}

function deduplicateNotifications(list: DbNotification[]): DbNotification[] {
  const seenIds = new Set<string>();
  const seenMessages = new Map<string, number>();

  return list.filter((notif) => {
    if (!notif || !notif.id) return false;
    if (seenIds.has(notif.id)) return false;
    seenIds.add(notif.id);

    const msgKey = `${notif.category || ''}:${notif.message || (notif as any).text || ''}`;
    const notifTime = new Date(notif.created_at || (notif as any).timestamp || 0).getTime();
    if (seenMessages.has(msgKey)) {
      const prevTime = seenMessages.get(msgKey)!;
      if (Math.abs(notifTime - prevTime) < 5000) {
        return false;
      }
    }
    seenMessages.set(msgKey, notifTime);
    return true;
  });
}

function loadInitialNotifications(userKey?: string | null): DbNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    const keysToTry = [
      userKey ? `nexus_notifications_${userKey}` : null,
      'nexus_core_notifications',
    ].filter(Boolean) as string[];

    const combined: DbNotification[] = [];
    for (const key of keysToTry) {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          combined.push(...parsed);
        }
      }
    }
    return deduplicateNotifications(combined);
  } catch {
    return [];
  }
}

function persistNotifications(items: DbNotification[], userKey?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('nexus_core_notifications', JSON.stringify(items));
    if (userKey) {
      localStorage.setItem(`nexus_notifications_${userKey}`, JSON.stringify(items));
    }
  } catch {
    // ignore quota errors
  }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let lastToastMeta = { message: '', time: 0 };
let toastSeq = 0;

export interface NotificationStoreState {
  toast: ToastPayload | null;
  items: DbNotification[];
  activeUserStorageKey: string | null;
  lastAllReadAt: number;
  lastAllReadScopeKey: string | null;

  showToast: (message: string, type?: 'info' | 'error') => void;
  dismissToast: () => void;
  hydrateForUser: (emailOrId: string | null | undefined) => void;
  setNotifications: (
    updater: DbNotification[] | ((prev: DbNotification[]) => DbNotification[])
  ) => void;
  pushNotification: (payload: Partial<DbNotification> & Record<string, any>) => void;
  markAsRead: (id: string) => void;
  markAllRead: (scopeKey?: string | null) => void;
  clearAll: () => void;
}

export const useNotificationStore = create<NotificationStoreState>((set, get) => ({
  toast: null,
  items: loadInitialNotifications(),
  activeUserStorageKey: null,
  lastAllReadAt: 0,
  lastAllReadScopeKey: null,

  showToast: (message, type = 'info') => {
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) return;
    const now = Date.now();
    // Suppress duplicate identical toasts within a 4-second window
    if (lastToastMeta.message === cleanMsg && now - lastToastMeta.time < 4000) {
      return;
    }
    lastToastMeta = { message: cleanMsg, time: now };

    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }

    const id = ++toastSeq;
    set({ toast: { id, message: cleanMsg, type } });

    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
      toastTimer = null;
    }, type === 'error' ? 4200 : 2200);
  },

  dismissToast: () => {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    set({ toast: null });
  },

  hydrateForUser: (emailOrId) => {
    const cleanKey = emailOrId ? String(emailOrId).trim() : null;
    const loaded = loadInitialNotifications(cleanKey);
    set({
      activeUserStorageKey: cleanKey,
      items: loaded,
    });
  },

  setNotifications: (updater) => {
    set((state) => {
      const rawNext = typeof updater === 'function' ? updater(state.items) : updater;
      const next = Array.isArray(rawNext) ? deduplicateNotifications(rawNext) : [];
      persistNotifications(next, state.activeUserStorageKey);
      return { items: next };
    });
  },

  pushNotification: (payload) => {
    if (!payload) return;
    const nowIso = new Date().toISOString();
    const nextItem: DbNotification & Record<string, any> = {
      id: payload.id || `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      user_id: payload.user_id || '',
      title: payload.title || 'New Alert',
      message: payload.message || payload.text || '',
      text: payload.message || payload.text || '',
      type: payload.type || 'info',
      category: payload.category || 'system',
      requires_push: Boolean(payload.requires_push),
      is_read: false,
      read: false,
      created_at: payload.created_at || nowIso,
      timestamp: payload.timestamp || Date.now(),
      timeAgo: payload.timeAgo || 'Just now',
      time: payload.time || 'Just now',
      targetTab: payload.targetTab || 'forum',
      author: payload.author || 'Member',
      avatar: payload.avatar || payload.authorAvatar,
      ...payload,
    };

    set((state) => {
      const next = deduplicateNotifications([nextItem, ...state.items]);
      persistNotifications(next, state.activeUserStorageKey);
      return { items: next };
    });
  },

  markAsRead: (id) => {
    set((state) => {
      const next = state.items.map((item) =>
        item.id === id ? { ...item, is_read: true, read: true } : item
      );
      persistNotifications(next, state.activeUserStorageKey);
      return { items: next };
    });
  },

  markAllRead: (scopeKey = null) => {
    set((state) => {
      const next = state.items.map((item) => ({
        ...item,
        is_read: true,
        read: true,
      }));
      persistNotifications(next, state.activeUserStorageKey);
      return {
        items: next,
        lastAllReadAt: Date.now(),
        lastAllReadScopeKey: scopeKey ?? null,
      };
    });
  },

  clearAll: () => {
    const key = get().activeUserStorageKey;
    persistNotifications([], key);
    set({ items: [] });
  },
}));

/**
 * Temporary Wave 3 bidirectional bridges for legacy toast & notification CustomEvents.
 */
export function attachLegacyNotificationBridges(target: Pick<EventTarget, 'addEventListener'>): void {
  target.addEventListener('nexus_core_toast', ((e: CustomEvent) => {
    const detail = e?.detail;
    if (detail?.message) {
      useNotificationStore
        .getState()
        .showToast(String(detail.message), detail.type === 'error' ? 'error' : 'info');
    }
  }) as EventListener);

  target.addEventListener('nexus_add_notification', ((e: CustomEvent) => {
    if (e?.detail) {
      useNotificationStore.getState().pushNotification(e.detail);
    }
  }) as EventListener);

  target.addEventListener('nexus_all_read', ((e: CustomEvent) => {
    useNotificationStore.getState().markAllRead(e?.detail?.scopeKey ?? null);
  }) as EventListener);
}

if (typeof window !== 'undefined') {
  attachLegacyNotificationBridges(window);
}
