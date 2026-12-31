import { useEffect, useRef, useCallback } from 'react';
import { subscribeToTable } from '../../../supabase';
import { subscribeToUserNexusChats } from '../../../lib/nexusChatsRealtime';
import { useChatStore } from '../../../store/useChatStore';
import { syncPostToSupabase } from '../utils/postSyncUtils';
import {
  loadFeedCache,
  saveFeedCache,
  loadProfileIndexedDBCache,
  loadProfileLocalStorageCache
} from '../utils/feedCacheUtils';
import {
  filterAndDeduplicateNotifications,
  isNotificationForCurrentUser,
  normalizeNotificationItem,
} from '../utils/notificationUtils';
import { profileStore, socialFeedStore } from '../../../utils/indexedDB';
import { cachedSupabaseQuery, hasAuthenticatedSupabaseSession } from '../../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';
import { extractUUID } from '../../../utils/socialFeedUtils';

const NOTIFICATION_COLUMNS =
  'id, user_id, actor_id, actor_email, type, category, title, message, content, body, is_read, created_at, data';

export interface UseSocialFeedSyncParams {
  userProfile?: any;
  portalRole?: string;
  setChats?: React.Dispatch<React.SetStateAction<any[]>>;
  setNotifications?: React.Dispatch<React.SetStateAction<any[]>>;
  loadChatsFromSupabase?: () => void;
  refetchChats?: () => void;
  triggerNotification?: (msg: string) => void;
  feed?: any[];
}

export function useSocialFeedSync({
  userProfile,
  portalRole,
  setChats,
  setNotifications,
  loadChatsFromSupabase,
  refetchChats,
  triggerNotification,
  feed
}: UseSocialFeedSyncParams = {}) {
  const isIncomingNotifSync = useRef(false);

  // Load initial notifications from Supabase & localStorage on mount / profile change
  useEffect(() => {
    if (!setNotifications) return;
    let active = true;

    async function loadNotifications() {
      let localNotifs: any[] = [];
      try {
        const rawLocal = localStorage.getItem('nexus_local_notifications_v1');
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (Array.isArray(parsed)) {
            localNotifs = filterAndDeduplicateNotifications(parsed, userProfile, feed);
            localStorage.setItem('nexus_local_notifications_v1', JSON.stringify(localNotifs));
          }
        }
      } catch (_) {}

      let remoteNotifs: any[] = [];
      const supabase = (await import('../../../supabase')).getSupabase();
      const currentUserId = extractUUID(userProfile?.id) || null;
      if (
        supabase &&
        currentUserId &&
        !isEgressCircuitBreakerActive() &&
        (await hasAuthenticatedSupabaseSession(supabase))
      ) {
        try {
          const { data, error } = await cachedSupabaseQuery(
            `social_user_notifs_${currentUserId}`,
            async () =>
              await supabase
                .from('nexus_notifications')
                .select(NOTIFICATION_COLUMNS)
                .eq('user_id', currentUserId)
                .order('created_at', { ascending: false })
                .limit(40),
            30_000
          );

          if (!error && data && Array.isArray(data)) {
            remoteNotifs = filterAndDeduplicateNotifications(data, userProfile, feed);
          }
        } catch (e) {
          console.warn('[useSocialFeedSync] Error fetching Supabase notifications:', e);
        }
      }

      if (!active) return;

      const finalNotifs = filterAndDeduplicateNotifications(
        [...remoteNotifs, ...localNotifs],
        userProfile,
        feed
      ).sort((a, b) => {
        const timeA = new Date(a.created_at || a.timestamp || 0).getTime();
        const timeB = new Date(b.created_at || b.timestamp || 0).getTime();
        return timeB - timeA;
      });

      setNotifications((prev) => {
        const combined = filterAndDeduplicateNotifications(
          [...finalNotifs, ...(prev || [])],
          userProfile,
          feed
        );
        return combined.sort((a, b) => {
          const timeA = new Date(a.created_at || a.timestamp || 0).getTime();
          const timeB = new Date(b.created_at || b.timestamp || 0).getTime();
          return timeB - timeA;
        });
      });
    }

    loadNotifications();

    return () => {
      active = false;
    };
  }, [userProfile?.id, userProfile?.email, setNotifications]);

  // Real-time Supabase subscriptions for chats and notifications
  useEffect(() => {
    if (!userProfile?.email && !setChats && !setNotifications) return;
    let active = true;

    let chatReloadTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleChatsLoad = () => {
      if (chatReloadTimer) clearTimeout(chatReloadTimer);
      chatReloadTimer = setTimeout(() => {
        chatReloadTimer = null;
        if (active) loadChatsFromSupabase?.();
      }, 250);
    };

    const currentUserId = extractUUID(userProfile?.id) || null;
    const unsubChats = subscribeToUserNexusChats(currentUserId, () => {
      if (!active) return;
      scheduleChatsLoad();
    });

    const handleCustomSync = () => {
      if (!active) return;
      scheduleChatsLoad();
    };

    const handleChatReadSync = (readChatId?: string | null) => {
      if (!active) return;
      if (readChatId && setChats) {
        const lower = String(readChatId).toLowerCase().trim();
        setChats(prev => prev.map(c => {
          const isMatch = c.id === readChatId ||
            String(c.id).toLowerCase().trim() === lower ||
            ((c as any).contactId && String((c as any).contactId).toLowerCase().trim() === lower) ||
            ((c as any).email && String((c as any).email).toLowerCase().trim() === lower);
          return isMatch ? { ...c, unread: 0 } : c;
        }));
      }
    };

    const handleAllReadSync = () => {
      if (!active) return;
      if (setChats) setChats(prev => prev.map(c => ({ ...c, unread: 0 })));
      if (setNotifications) setNotifications(prev => prev.map(n => ({ ...n, read: true, is_read: true })));
    };

    const unsubChatsStore = useChatStore.subscribe((state, prev) => {
      if (state.lastChatsUpdatedAt > 0 && state.lastChatsUpdatedAt !== prev.lastChatsUpdatedAt) {
        handleCustomSync();
      }
      if (state.lastReadEvent && state.lastReadEvent !== prev.lastReadEvent) {
        handleChatReadSync(state.lastReadEvent.chatId);
      }
    });
    window.addEventListener('nexus_all_read', handleAllReadSync);

    const unsubNotifs = currentUserId
      ? subscribeToTable(
          'nexus_notifications',
          (payload) => {
            if (!active) return;
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const raw = payload.new as any;
              if (!raw) return;
              if (!isNotificationForCurrentUser(raw, userProfile, feed)) return;

              try {
                isIncomingNotifSync.current = true;
                const notifRow = normalizeNotificationItem(raw);
                if (!notifRow) return;
                if (setNotifications) {
                  setNotifications((prev) => {
                    const existingIdx = (prev || []).findIndex((n) => n.id === notifRow.id);
                    if (existingIdx !== -1) {
                      const updated = [...prev];
                      updated[existingIdx] = { ...updated[existingIdx], ...notifRow };
                      return updated;
                    }
                    if (!notifRow.is_read) {
                      queueMicrotask(() => {
                        triggerNotification?.(`🔔 ${notifRow.title || 'Notification'}: ${notifRow.message}`);
                      });
                    }
                    return [notifRow, ...(prev || [])];
                  });
                }
              } catch (e) {}
            }
          },
          { filter: `user_id=eq.${currentUserId}`, events: ['INSERT', 'UPDATE'] }
        )
      : null;

    return () => {
      active = false;
      if (chatReloadTimer) clearTimeout(chatReloadTimer);
      if (unsubChats) unsubChats();
      if (unsubNotifs) unsubNotifs();
      unsubChatsStore();
      window.removeEventListener('nexus_all_read', handleAllReadSync);
    };
  }, [userProfile?.id, userProfile?.email, setChats, setNotifications, loadChatsFromSupabase, refetchChats, triggerNotification]);

  // Feed IndexedDB cache sync (debounced auto-save is owned by useFeedLocalCache.ts)
  const syncFeedToCache = useCallback(async (currentFeed: any[], role?: string, userId?: string) => {
    if (!currentFeed || currentFeed.length === 0) return;
    await saveFeedCache(role || portalRole || 'fan_only', currentFeed, userId || userProfile?.id);
  }, [portalRole, userProfile?.id]);

  // IndexedDB Hydration helpers
  const hydrateFeedFromIndexedDB = useCallback(async (role?: string, userId?: string) => {
    return await loadFeedCache(role || portalRole || 'fan_only', userId || userProfile?.id);
  }, [portalRole, userProfile?.id]);

  const hydrateProfileFromIndexedDB = useCallback(async (role?: string, userId?: string, bandId?: string | null) => {
    return await loadProfileIndexedDBCache(role || portalRole || 'fan_only', userId || userProfile?.id, bandId);
  }, [portalRole, userProfile?.id]);

  const hydrateProfileFromLocalStorage = useCallback((role?: string, userId?: string, bandId?: string | null) => {
    return loadProfileLocalStorageCache(role || portalRole || 'fan_only', userId || userProfile?.id, bandId);
  }, [portalRole, userProfile?.id]);

  // Background post publisher wrapper
  const handleSyncPost = useCallback(async (post: any, directUserId?: string) => {
    await syncPostToSupabase(post, directUserId || userProfile?.id);
  }, [userProfile?.id]);

  return {
    syncPostToSupabase: handleSyncPost,
    hydrateFeedFromIndexedDB,
    hydrateProfileFromIndexedDB,
    hydrateProfileFromLocalStorage,
    syncFeedToCache,
    profileStore,
    socialFeedStore
  };
}
