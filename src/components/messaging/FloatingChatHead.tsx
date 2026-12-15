import React, { useEffect, useState, useRef, useCallback } from 'react';
import { getSupabase } from '../../supabase';
import { openFloatingChat } from '../../store/useChatStore';
import { markChatAsRead, handleMarkAllAsRead } from '../../lib/chat';
import { extractUUID } from '../../utils/socialFeedUtils';
import { useUserPresence, presenceManager, formatPresenceStatus } from '../../lib/presence';
import { pushManager } from '../../lib/pushNotifications';
import { setActiveDmThreadId, setFloatingChatHeadOpen } from '../../lib/pushClient';
import { authFetch, getSupabaseAccessToken } from '../../utils/apiConfig';
import { getDisplayPreviewForMessage, parseChatMessagePayload } from '../../utils/groupMessagingUtils';
import { subscribeToUserNexusChats } from '../../lib/nexusChatsRealtime';
import {
  fetchCachedUserNexusChats,
  getCachedSupabaseValue,
  invalidateSupabaseQueryCache,
} from '../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../lib/egressCircuitBreaker';
import { 
  X, 
  Send, 
  Minimize2, 
  Maximize2,
  MessageSquare, 
  ChevronLeft, 
  Search, 
  Radio, 
  Sparkles, 
  Flame,
  ShieldCheck,
  User,
  CheckCheck,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { usePinchZoom } from '../../hooks/usePinchZoom';

interface ChatMessage {
  id?: string | number;
  sender_id: string;
  receiver_id: string;
  message: string;
  created_at?: string;
  is_read?: boolean;
}

interface ConversationItem {
  id: string;
  name: string;
  avatar?: string | null;
  role?: string;
  lastMessage?: string;
  time?: string;
  unread?: number;
  last_seen_at?: any;
  updated_at?: any;
}

// Conversation row with dynamic, live presence indicator
const FloatingConversationRow: React.FC<{
  conv: ConversationItem;
  onSelect: () => void;
}> = ({ conv, onSelect }) => {
  const { formatted, isOnline } = useUserPresence(conv);

  return (
    <button
      onClick={onSelect}
      className="w-full p-3 flex items-center gap-3 hover:bg-zinc-900/80 transition-colors text-left cursor-pointer group"
    >
      <div className="relative w-10 h-10 rounded-full overflow-hidden border border-zinc-800 bg-zinc-900 shrink-0">
        {conv.avatar ? (
          <img src={conv.avatar} alt={conv.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-orange-400 font-mono font-bold text-xs">
            {conv.name.substring(0, 2).toUpperCase()}
          </div>
        )}
        <span
          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-1 ring-black transition-colors ${formatted.dotClass}`}
          title={formatted.text}
        />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-0.5">
          <span className="font-mono font-bold text-xs text-white truncate group-hover:text-orange-400 transition-colors">
            {conv.name}
          </span>
          <span className="text-[9px] font-mono text-zinc-500 shrink-0">
            {formatted.isOnline ? (
              <span className="text-emerald-400 font-bold">NOW</span>
            ) : (
              conv.time || formatted.shortText
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-mono text-zinc-400 truncate flex-1">
            {conv.lastMessage}
          </p>
          <span className="text-[9px] font-mono text-zinc-600 shrink-0">
            {formatted.shortText}
          </span>
        </div>
      </div>

      {conv.unread && conv.unread > 0 ? (
        <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white font-mono text-[10px] font-extrabold shrink-0 shadow-sm">
          {conv.unread}
        </span>
      ) : null}
    </button>
  );
};

const isValidUUID = (str: string | undefined | null): boolean => {
  if (!str || typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());
};

export const FloatingChatHead: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDismissed, setIsDismissed] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('nexus_chat_head_dismissed');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    }
    return true;
  });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [targetUser, setTargetUser] = useState<{ id: string; name: string; avatar_url?: string | null } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'chat' | 'list'>('chat');
  const [totalUnreadCount, setTotalUnreadCount] = useState(0);
  const [inputText, setInputText] = useState('');
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const fchZoom = usePinchZoom({ minScale: 1, maxScale: 5 });

  useEffect(() => {
    fchZoom.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxImageUrl]);

  // Explicitly dismiss chat head and persist preference across reloads
  const handleDismissChatHead = useCallback(() => {
    setIsDismissed(true);
    setIsOpen(false);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('nexus_chat_head_dismissed', 'true');
    }
  }, []);

  // Live real-time presence for the currently targeted user
  const { presence: targetPresence, formatted: targetFormatted, isOnline: isTargetOnline } = useUserPresence(targetUser);

  // Position state (clamped to screen & persisted in localStorage)
  const [position, setPosition] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedPos = localStorage.getItem('nexus_chat_head_position');
        if (savedPos) {
          const parsed = JSON.parse(savedPos);
          if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
            return {
              x: Math.max(12, Math.min(window.innerWidth - 74, parsed.x)),
              y: Math.max(68, Math.min(window.innerHeight - 90, parsed.y)),
            };
          }
        }
      } catch (_) {}
      const x = Math.max(16, window.innerWidth - 76);
      const y = Math.max(80, window.innerHeight - 140);
      return { x, y };
    }
    return { x: 20, y: 100 };
  });

  const [isDragging, setIsDragging] = useState(false);
  const [isOverDismiss, setIsOverDismiss] = useState(false);
  const dragStartPos = useRef({ x: 0, y: 0, startLeft: 0, startTop: 0 });
  const hasMovedRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const targetUserRef = useRef(targetUser);
  targetUserRef.current = targetUser;

  // Keep pushClient aware of whether FloatingChatHead is open and which thread is actively viewed
  useEffect(() => {
    const activelyOpen = isOpen && !isDismissed;
    setFloatingChatHeadOpen(activelyOpen);
    if (activelyOpen && viewMode === 'chat' && targetUser?.id) {
      setActiveDmThreadId(targetUser.id);
    } else if (!activelyOpen) {
      setActiveDmThreadId(null);
    }
    return () => {
      setFloatingChatHeadOpen(false);
    };
  }, [isOpen, isDismissed, viewMode, targetUser?.id]);

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen && viewMode === 'chat') {
      scrollToBottom();
    }
  }, [messages, isOpen, viewMode]);

  // Helper to resolve effective sender ID
  const getEffectiveSenderId = useCallback(async (): Promise<string> => {
    const supabase = getSupabase();
    if (supabase) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user?.id) return session.user.id;
      } catch (e) {}
    }

    if (typeof localStorage !== 'undefined') {
      try {
        const sbKey =
          localStorage.getItem('nexus_core_auth_token')
            ? 'nexus_core_auth_token'
            : Object.keys(localStorage).find(k => k.includes('sb-') && k.includes('-auth-token'));
        if (sbKey) {
          const parsed = JSON.parse(localStorage.getItem(sbKey) || '{}');
          if (parsed?.user?.id) return parsed.user.id;
        }
      } catch (e) {}
      try {
        const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed?.id) return parsed.id;
        }
      } catch (e) {}
    }

    let guestId = typeof localStorage !== 'undefined' ? localStorage.getItem('nexus_guest_user_id') : null;
    if (!guestId && typeof localStorage !== 'undefined') {
      guestId = `usr_${Date.now()}`;
      localStorage.setItem('nexus_guest_user_id', guestId);
    }
    return guestId || `usr_${Date.now()}`;
  }, []);

  // Sync user session
  useEffect(() => {
    const syncUserId = async () => {
      const uid = await getEffectiveSenderId();
      setCurrentUserId(uid);
    };

    syncUserId();

    const supabase = getSupabase();
    if (!supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id) {
        setCurrentUserId(session.user.id);
      }
    });

    return () => subscription.unsubscribe();
  }, [getEffectiveSenderId]);

  // Load conversations and unread stats from local storage & Supabase
  const loadConversations = useCallback(async () => {
    let currentUserEmail = '';
    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (stored) {
          const p = JSON.parse(stored);
          if (p?.email) currentUserEmail = p.email.toLowerCase().trim();
        }
      } catch (e) {}
    }

    let loadedList: ConversationItem[] = [];
    let unreadCount = 0;

    if (currentUserEmail && typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem(`nexus_chats_${currentUserEmail}`);
        if (saved) {
          const raw = JSON.parse(saved);
          if (Array.isArray(raw)) {
            loadedList = raw.map((c: any) => {
              const unread = c.unread || 0;
              unreadCount += unread;
              const rawLast = c.messages && c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
              const lastMsg = rawLast
                ? getDisplayPreviewForMessage({ message: rawLast.text || rawLast.message || '' }).preview
                : 'No messages yet';
              const lastTime = rawLast?.time || '';
              return {
                id: c.id,
                name: c.name || 'Anonymous User',
                avatar: c.avatar || null,
                role: c.role || 'User',
                lastMessage: lastMsg,
                time: lastTime,
                unread,
              };
            });
          }
        }
      } catch (e) {}
    }

    // Also check Supabase unread counts via shared nexus_chats cache (no duplicate HEAD query)
    const supabase = getSupabase();
    if (supabase && currentUserId && isValidUUID(currentUserId)) {
      try {
        const cacheKey = `nexus_chats:user:${currentUserId.toLowerCase()}:50`;
        const cachedMsgs = getCachedSupabaseValue<any[]>(cacheKey);
        const recentMsgs =
          cachedMsgs ??
          (isEgressCircuitBreakerActive()
            ? []
            : await fetchCachedUserNexusChats(supabase, [currentUserId], { limit: 50 }));

        if (Array.isArray(recentMsgs) && recentMsgs.length > 0) {
          const remoteUnread = recentMsgs.filter(
            (m: any) =>
              m.sender_id !== currentUserId &&
              (m.receiver_id === currentUserId || m.recipient_id === currentUserId) &&
              (m.is_read === false || m.is_read === null)
          ).length;
          unreadCount = Math.max(unreadCount, remoteUnread);

          // If loadedList is empty and chat head is actively opened, hydrate conversations from recentMsgs
          if (isOpen && loadedList.length === 0) {
            const partnerIds = new Set<string>();
            recentMsgs.forEach((m: any) => {
              const partner = m.sender_id === currentUserId ? (m.receiver_id || m.recipient_id) : m.sender_id;
              if (partner && partner !== currentUserId) partnerIds.add(partner);
            });

            if (partnerIds.size > 0) {
              const cachedDir = getCachedSupabaseValue<any[]>('profiles:dir:');
              const profileMap = new Map<string, any>();
              const missingPartnerIds: string[] = [];

              partnerIds.forEach((pid) => {
                const found = cachedDir?.find((p: any) => p.id === pid);
                if (found) {
                  profileMap.set(pid, found);
                } else {
                  missingPartnerIds.push(pid);
                }
              });

              if (missingPartnerIds.length > 0 && !isEgressCircuitBreakerActive()) {
                const { data: partnerProfiles } = await supabase
                  .from('profiles')
                  .select('id, full_name, console_handle, email, avatar_url, account_type')
                  .in('id', missingPartnerIds);
                partnerProfiles?.forEach((p: any) => profileMap.set(p.id, p));
              }

              const newItems: ConversationItem[] = [];
              partnerIds.forEach((pid) => {
                const prof = profileMap.get(pid);
                const msgsWithPartner = recentMsgs.filter(
                  (m: any) =>
                    (m.sender_id === pid && (m.receiver_id === currentUserId || m.recipient_id === currentUserId)) ||
                    (m.sender_id === currentUserId && (m.receiver_id === pid || m.recipient_id === pid))
                );
                const lastM = msgsWithPartner[0];
                const unreadInThread = msgsWithPartner.filter(
                  (m: any) => m.sender_id === pid && (m.is_read === false || m.is_read === null)
                ).length;

                const displayMeta = lastM ? getDisplayPreviewForMessage(lastM) : null;
                newItems.push({
                  id: pid,
                  name: prof?.full_name || prof?.console_handle || 'Direct Signal',
                  avatar: prof?.avatar_url || null,
                  role: prof?.account_type || 'User',
                  lastMessage: displayMeta ? displayMeta.preview : '',
                  time: lastM ? new Date(lastM.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
                  unread: unreadInThread,
                });
              });

              if (newItems.length > 0) {
                loadedList = newItems;
              }
            }
          }
        }
      } catch (err) {
        console.warn('Error hydrating conversations in FloatingChatHead:', err);
      }
    }

    setConversations(loadedList);
    setTotalUnreadCount(unreadCount);

    if (unreadCount > 0) {
      // Respect user dismissal: only auto-show if user has NOT explicitly dismissed the chat head
      const isExplicitlyDismissed = typeof localStorage !== 'undefined' && localStorage.getItem('nexus_chat_head_dismissed') === 'true';
      if (!isExplicitlyDismissed) {
        setIsDismissed(false);
      }
    }

    // If no targetUser is selected yet, default targetUser to the most recent conversation if present
    setTargetUser((prev) => {
      if (prev) return prev;
      if (loadedList.length > 0) {
        return {
          id: loadedList[0].id,
          name: loadedList[0].name,
          avatar_url: loadedList[0].avatar,
        };
      }
      return null;
    });
  }, [currentUserId, isOpen]);

  useEffect(() => {
    loadConversations();
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = () => {
      invalidateSupabaseQueryCache('nexus_chats:user:');
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        loadConversations();
      }, 300);
    };
    const handleChatRead = (e: Event) => {
      const chatId = (e as CustomEvent)?.detail?.chatId;
      if (!chatId) return;
      const needle = String(chatId).toLowerCase();
      setConversations((prev) => {
        let nextTotal = 0;
        const next = prev.map((c) => {
          const matches = c.id.toLowerCase() === needle || c.name.toLowerCase() === needle;
          const nextUnread = matches ? 0 : (c.unread || 0);
          nextTotal += nextUnread;
          return matches ? { ...c, unread: 0 } : c;
        });
        setTotalUnreadCount(nextTotal);
        return next;
      });
    };
    const handleAllRead = () => {
      setConversations((prev) => prev.map((c) => ({ ...c, unread: 0 })));
      setTotalUnreadCount(0);
    };
    window.addEventListener('nexus_chats_updated', handleSync);
    window.addEventListener('nexus_chat_read', handleChatRead);
    window.addEventListener('nexus_all_read', handleAllRead);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('nexus_chats_updated', handleSync);
      window.removeEventListener('nexus_chat_read', handleChatRead);
      window.removeEventListener('nexus_all_read', handleAllRead);
    };
  }, [loadConversations]);

  // Keep position clamped on window resize
  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => ({
        x: Math.max(16, Math.min(window.innerWidth - 76, prev.x)),
        y: Math.max(80, Math.min(window.innerHeight - 80, prev.y)),
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Dragging event listeners on window
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const deltaX = e.clientX - dragStartPos.current.x;
      const deltaY = e.clientY - dragStartPos.current.y;

      if (Math.hypot(deltaX, deltaY) > 5) {
        hasMovedRef.current = true;
      }

      const rawX = dragStartPos.current.startLeft + deltaX;
      const rawY = dragStartPos.current.startTop + deltaY;

      // Clamp to screen bounds
      const clampedX = Math.max(10, Math.min(window.innerWidth - 74, rawX));
      const clampedY = Math.max(60, Math.min(window.innerHeight - 74, rawY));

      setPosition({ x: clampedX, y: clampedY });

      // Check distance to dismiss area at bottom center
      const dismissX = window.innerWidth / 2;
      const dismissY = window.innerHeight - 70;
      const distToDismiss = Math.hypot(clampedX + 28 - dismissX, clampedY + 28 - dismissY);
      setIsOverDismiss(distToDismiss < 90);
    };

    const handlePointerUp = () => {
      if (!isDragging) return;
      setIsDragging(false);

      if (isOverDismiss) {
        handleDismissChatHead();
        setIsOverDismiss(false);
        return;
      }

      // Snap horizontally to the nearest screen edge so the bubble stays docked cleanly
      setPosition((prev) => {
        const midpoint = window.innerWidth / 2;
        const snappedX = prev.x + 28 < midpoint ? 16 : Math.max(16, window.innerWidth - 72);
        const nextPos = { x: snappedX, y: prev.y };
        try {
          localStorage.setItem('nexus_chat_head_position', JSON.stringify(nextPos));
        } catch (_) {}
        return nextPos;
      });
    };

    if (isDragging) {
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDragging, isOverDismiss, handleDismissChatHead]);

  // Mark all chats & notifications as read
  const handleMarkAllRead = useCallback(async () => {
    setTotalUnreadCount(0);
    setConversations((prev) => prev.map((c) => ({ ...c, unread: 0 })));
    setMessages((prev) => prev.map((m) => ({ ...m, is_read: true })));

    if (typeof localStorage !== 'undefined') {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('nexus_chats_')) {
            const val = localStorage.getItem(key);
            if (val) {
              const list = JSON.parse(val);
              if (Array.isArray(list)) {
                const updated = list.map((item: any) => ({
                  ...item,
                  unread: 0,
                  isRead: true,
                  is_read: true,
                  messages: Array.isArray(item.messages)
                    ? item.messages.map((m: any) => ({ ...m, is_read: true, read: true }))
                    : item.messages,
                }));
                localStorage.setItem(key, JSON.stringify(updated));
              }
            }
          }
        }
      } catch (e) {}
    }

    const supabase = getSupabase();
    if (supabase && currentUserId) {
      try {
        await supabase.rpc('mark_all_chats_and_notifications_read', {
          p_profile_id: currentUserId,
        });
      } catch (e) {}
    }

    await handleMarkAllAsRead(currentUserId || undefined);

    window.dispatchEvent(new CustomEvent('nexus_all_read'));
    window.dispatchEvent(new CustomEvent('nexus_chats_updated'));
  }, [currentUserId]);

  // Mark chat as read
  const handleMarkThreadRead = useCallback(async (partnerId: string) => {
    if (!partnerId) return;

    setMessages((prev) =>
      prev.map((msg) =>
        msg.sender_id === partnerId || msg.receiver_id === partnerId
          ? { ...msg, is_read: true }
          : msg
      )
    );

    setConversations((prev) =>
      prev.map((c) =>
        c.id === partnerId || c.name?.toLowerCase() === partnerId.toLowerCase()
          ? { ...c, unread: 0 }
          : c
      )
    );

    setTotalUnreadCount((prev) => {
      const remaining = conversations.reduce((acc, c) => {
        if (c.id === partnerId || c.name?.toLowerCase() === partnerId.toLowerCase()) return acc;
        return acc + (c.unread || 0);
      }, 0);
      return Math.max(0, remaining);
    });

    // Resolve partner details (UUID and Email) for resilient matching
    let partnerEmail = partnerId.includes('@') ? partnerId.toLowerCase().trim() : '';
    let partnerUuid = isValidUUID(partnerId) ? partnerId : '';

    const supabase = getSupabase();
    if (supabase && (!partnerEmail || !partnerUuid)) {
      try {
        const queryCol = partnerEmail ? 'email' : (isValidUUID(partnerId) ? 'id' : 'console_handle');
        const queryVal = partnerEmail || partnerId;
        const { data: pData } = await supabase
          .from('profiles')
          .select('id, email')
          .eq(queryCol, queryVal)
          .maybeSingle();

        if (pData) {
          if (pData.id) partnerUuid = pData.id;
          if (pData.email) partnerEmail = pData.email.toLowerCase().trim();
        }
      } catch (e) {}
    }

    // Update local storage unread count across all caches
    if (typeof localStorage !== 'undefined') {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('nexus_chats_')) {
            const saved = localStorage.getItem(key);
            if (saved) {
              const list = JSON.parse(saved);
              if (Array.isArray(list)) {
                const updated = list.map((item: any) => {
                  const isMatch =
                    item.id === partnerId ||
                    (partnerUuid && item.id === partnerUuid) ||
                    (partnerEmail && item.id?.toLowerCase() === partnerEmail) ||
                    (partnerUuid && item.contactId === partnerUuid) ||
                    (partnerEmail && item.email?.toLowerCase() === partnerEmail) ||
                    (item.name && item.name.toLowerCase() === partnerId.toLowerCase());

                  if (isMatch) {
                    return {
                      ...item,
                      unread: 0,
                      isRead: true,
                      is_read: true,
                      messages: Array.isArray(item.messages)
                        ? item.messages.map((m: any) => ({ ...m, is_read: true, read: true }))
                        : item.messages,
                    };
                  }
                  return item;
                });
                localStorage.setItem(key, JSON.stringify(updated));
              }
            }
          }
        }
      } catch (e) {}
    }

    // markChatAsRead handles RPC + cache invalidation + nexus_chat_read dispatch
    await markChatAsRead(partnerUuid || partnerId, currentUserId || undefined);
  }, [currentUserId, conversations]);

  // Open Chat Handler
  const handleOpenChat = useCallback((threadId?: string) => {
    const tid = threadId || targetUser?.id;
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('nexus_chat_head_dismissed');
    }
    setIsOpen(true);
    setIsDismissed(false);
    setViewMode(tid ? 'chat' : 'list');
    if (tid) {
      handleMarkThreadRead(tid);
    }
  }, [targetUser, handleMarkThreadRead]);

  // Expand current thread into the full-page InboxTerminal view and minimize the floating head
  const handleExpandToFullInbox = useCallback(() => {
    setIsOpen(false);
    window.dispatchEvent(new CustomEvent('nexus_navigate_tab', { detail: 'social' }));
    if (targetUser?.id) {
      window.dispatchEvent(
        new CustomEvent('nexus_open_inbox_thread', {
          detail: {
            profile_id: targetUser.id,
            name: targetUser.name,
            username: targetUser.name,
            avatar_url: targetUser.avatar_url,
            feedTab: 'messages',
          },
        })
      );
    } else {
      window.dispatchEvent(new CustomEvent('nexus_navigate_feed_tab', { detail: 'messages' }));
    }
  }, [targetUser]);

  // Global listeners for nexus_open_chat & nexus_open_chat_thread & auto-minimize when full Inbox opens
  useEffect(() => {
    const handleTrigger = (e: any) => {
      const detail = e.detail || {};
      const targetId = detail.profile_id || detail.id || detail.targetId || detail.partner_id || detail.user_id;
      const rawName = String(detail.name || detail.full_name || detail.username || detail.display_name || 'Direct Signal')
        .replace(/^💬\s*Direct Message from\s+/i, '')
        .replace(/^💬\s*New Direct Message/i, '')
        .replace(/^💬\s*/i, '')
        .trim();
      const targetName = rawName || 'Direct Signal';
      const targetAvatar = detail.avatar_url || detail.avatar || detail.image || detail.thumbnail || null;
      const initialText = detail.message || detail.initialMessage || detail.text || '';

      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('nexus_chat_head_dismissed');
      }

      if (targetId) {
        setTargetUser({
          id: targetId,
          name: targetName,
          avatar_url: targetAvatar,
        });
        if (initialText) {
          setInputText(initialText);
        }
        setIsDismissed(false);
        setIsOpen(true);
        setViewMode('chat');
        handleMarkThreadRead(targetId);
      } else {
        setIsDismissed(false);
        setIsOpen(true);
      }
    };

    const handleMinimizeOnInbox = () => {
      setIsOpen(false);
    };

    window.addEventListener('nexus_open_chat' as any, handleTrigger as EventListener);
    window.addEventListener('nexus_open_chat_thread' as any, handleTrigger as EventListener);
    window.addEventListener('nexus_toggle_floating_chat' as any, handleTrigger as EventListener);
    window.addEventListener('nexus_open_inbox_thread' as any, handleMinimizeOnInbox as EventListener);
    window.addEventListener('nexus_inbox_mounted' as any, handleMinimizeOnInbox as EventListener);

    return () => {
      window.removeEventListener('nexus_open_chat' as any, handleTrigger as EventListener);
      window.removeEventListener('nexus_open_chat_thread' as any, handleTrigger as EventListener);
      window.removeEventListener('nexus_toggle_floating_chat' as any, handleTrigger as EventListener);
      window.removeEventListener('nexus_open_inbox_thread' as any, handleMinimizeOnInbox as EventListener);
      window.removeEventListener('nexus_inbox_mounted' as any, handleMinimizeOnInbox as EventListener);
    };
  }, [handleMarkThreadRead]);

  // Global Realtime listener for incoming messages (shared, server-filtered channel)
  useEffect(() => {
    const supabase = getSupabase();
    if (!currentUserId || !supabase) return;

    const unsubscribe = subscribeToUserNexusChats(
      currentUserId,
      async (payload) => {
        if (payload.eventType && payload.eventType !== 'INSERT') return;
        const newMsg = payload.new as any;
        if (!newMsg) return;
        if (
          (newMsg.receiver_id === currentUserId || newMsg.recipient_id === currentUserId) &&
          newMsg.sender_id !== currentUserId
        ) {
          let senderName = 'New Message';
          let avatarUrl: string | null = null;

          try {
            const { data: senderProfile } = await supabase
              .from('profiles')
              .select('id, full_name, console_handle, avatar_url')
              .eq('id', newMsg.sender_id)
              .maybeSingle();

            if (senderProfile) {
              const sp = senderProfile as any;
              senderName = sp.full_name || sp.name || sp.console_handle || 'Direct Signal';
              avatarUrl = sp.avatar_url || sp.avatar || null;
            }
          } catch (err) {}

          // Only auto-show bubble if the user hasn't explicitly dismissed it
          const isExplicitlyDismissed =
            typeof localStorage !== 'undefined' &&
            localStorage.getItem('nexus_chat_head_dismissed') === 'true';
          if (!isExplicitlyDismissed) {
            setIsDismissed(false);
          }

          const activelyViewingThisSender =
            isOpenRef.current &&
            viewModeRef.current === 'chat' &&
            targetUserRef.current?.id === newMsg.sender_id;

          if (activelyViewingThisSender) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === newMsg.id)) return prev;
              return [
                ...prev,
                {
                  id: newMsg.id,
                  sender_id: newMsg.sender_id,
                  receiver_id: newMsg.receiver_id || newMsg.recipient_id,
                  message: newMsg.message || newMsg.content || '',
                  created_at: newMsg.created_at || new Date().toISOString(),
                  is_read: true,
                },
              ];
            });
            handleMarkThreadRead(newMsg.sender_id);
          } else {
            if (!isOpenRef.current || !targetUserRef.current) {
              setTargetUser({
                id: newMsg.sender_id,
                name: senderName,
                avatar_url: avatarUrl,
              });
            }
            setTotalUnreadCount((c) => c + 1);
            loadConversations();
          }
        }
      },
      'INSERT'
    );

    return () => {
      unsubscribe();
    };
  }, [currentUserId, handleMarkThreadRead, loadConversations]);

  // Fetch conversation history when targetUser changes
  useEffect(() => {
    if (!targetUser?.id) return;

    let localMsgs: ChatMessage[] = [];
    let currentUserEmail = '';

    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (stored) {
          const p = JSON.parse(stored);
          if (p?.email) currentUserEmail = p.email.toLowerCase().trim();
        }
        if (currentUserEmail) {
          const saved = localStorage.getItem(`nexus_chats_${currentUserEmail}`);
          if (saved) {
            const chatList = JSON.parse(saved);
            const thread = chatList.find((c: any) =>
              c.id === targetUser.id ||
              c.id?.toLowerCase() === targetUser.id?.toLowerCase() ||
              c.name?.toLowerCase() === targetUser.name?.toLowerCase()
            );
            if (thread?.messages) {
              localMsgs = thread.messages.map((m: any) => ({
                id: m.id,
                sender_id: m.sender === 'user' ? (currentUserId || 'me') : targetUser.id,
                receiver_id: m.sender === 'user' ? targetUser.id : (currentUserId || 'me'),
                message: m.text || m.message,
                created_at: m.rawTime ? new Date(m.rawTime).toISOString() : new Date().toISOString(),
                is_read: true,
              }));
            }
          }
        }
      } catch (e) {}
    }

    const fetchSupabaseHistory = async () => {
      const supabase = getSupabase();
      let remoteMsgs: ChatMessage[] = [];

      if (supabase && currentUserId && targetUser.id && isValidUUID(currentUserId) && isValidUUID(targetUser.id)) {
        try {
          const { data, error } = await supabase
            .from('nexus_chats')
            .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
            .or(`and(sender_id.eq.${currentUserId},receiver_id.eq.${targetUser.id}),and(sender_id.eq.${targetUser.id},receiver_id.eq.${currentUserId}),and(sender_id.eq.${currentUserId},recipient_id.eq.${targetUser.id}),and(sender_id.eq.${targetUser.id},recipient_id.eq.${currentUserId})`)
            .order('created_at', { ascending: false })
            .limit(50);

          if (!error && data) {
            remoteMsgs = data.slice().reverse().map((d: any) => ({
              id: d.id,
              sender_id: d.sender_id,
              receiver_id: d.receiver_id || d.recipient_id,
              message: d.message || d.content,
              created_at: d.created_at,
              is_read: d.is_read
            }));
          }
        } catch (e) {}
      }

      const combined = [...localMsgs];
      remoteMsgs.forEach((rm) => {
        if (!combined.some((lm) => lm.id === rm.id || lm.message === rm.message)) {
          combined.push(rm);
        }
      });

      setMessages(combined);
    };

    fetchSupabaseHistory();
  }, [targetUser, currentUserId]);

  // Send Message Handler
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !targetUser?.id) return;

    const text = inputText.trim();
    if (text.includes('data:image/')) {
      return;
    }
    setInputText('');

    const supabase = getSupabase();
    const senderId = currentUserId || (await getEffectiveSenderId());

    let currentUserEmail = '';
    let currentUserProfileId = senderId;
    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (stored) {
          const p = JSON.parse(stored);
          if (p?.email) currentUserEmail = p.email.toLowerCase().trim();
          if (p?.id) currentUserProfileId = p.id;
        }
      } catch (e) {}
    }

    let resolvedRecipientId = targetUser.id;
    let recipientEmail = targetUser.id.includes('@') ? targetUser.id.toLowerCase().trim() : '';

    if (supabase && targetUser.id) {
      try {
        const filterParts: string[] = [];
        if (isValidUUID(targetUser.id)) filterParts.push(`id.eq.${targetUser.id}`);
        if (targetUser.id.includes('@')) filterParts.push(`email.eq.${targetUser.id.toLowerCase().trim()}`);
        else if (!isValidUUID(targetUser.id)) filterParts.push(`console_handle.eq.${targetUser.id}`);

        if (filterParts.length > 0) {
          const { data: recipientProfile } = await supabase
            .from('profiles')
            .select('id, email')
            .or(filterParts.join(','))
            .maybeSingle();

          if (recipientProfile) {
            if (recipientProfile.id) resolvedRecipientId = recipientProfile.id;
            if (recipientProfile.email) recipientEmail = recipientProfile.email.toLowerCase().trim();
          }
        }
      } catch (e) {}
    }

    if (!recipientEmail) {
      recipientEmail = targetUser.id.includes('@') ? targetUser.id.toLowerCase().trim() : `${targetUser.name.toLowerCase().replace(/[^a-z0-9]/g, '')}@nexus.network`;
    }

    // Optimistic UI Append
    const tempMsg: ChatMessage = {
      id: `temp_${Date.now()}`,
      sender_id: currentUserProfileId || senderId,
      receiver_id: resolvedRecipientId,
      message: text,
      created_at: new Date().toISOString(),
      is_read: true,
    };
    setMessages((prev) => [...prev, tempMsg]);

    // 1. Write to localStorage
    if (currentUserEmail) {
      try {
        const storageKey = `nexus_chats_${currentUserEmail}`;
        const existingStr = localStorage.getItem(storageKey);
        let chatList: any[] = existingStr ? JSON.parse(existingStr) : [];

        let thread = chatList.find((c: any) =>
          c.id === recipientEmail ||
          c.id === resolvedRecipientId ||
          c.name?.toLowerCase() === targetUser.name.toLowerCase()
        );

        if (!thread) {
          thread = {
            id: recipientEmail,
            name: targetUser.name,
            avatar: targetUser.avatar_url || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150',
            role: 'User',
            roleBadge: 'USER',
            roleColor: 'text-purple-400 bg-purple-955/10 border-purple-900/30',
            online: true,
            unread: 0,
            messages: []
          };
          chatList.push(thread);
        }

        const formattedMsg = {
          id: `sent-${Date.now()}`,
          sender: 'user',
          text,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          rawTime: Date.now()
        };

        if (!thread.messages) thread.messages = [];
        thread.messages.push(formattedMsg);

        localStorage.setItem(storageKey, JSON.stringify(chatList));
      } catch (e) {}
    }

    // 2. Supabase DB Insert & Background Web Push Dispatch
    let senderDisplayName = 'Nexus Contact';
    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
        if (stored) {
          const p = JSON.parse(stored);
          senderDisplayName = p?.full_name || p?.name || p?.console_handle || senderDisplayName;
        }
      } catch (_) {}
    }

    const insertSender = currentUserProfileId || senderId;
    const insertReceiver = resolvedRecipientId;
    const validPushEmail = recipientEmail && !recipientEmail.endsWith('@nexus.network') ? recipientEmail : undefined;

    let serverDispatched = false;
    if (insertReceiver && insertReceiver !== insertSender) {
      try {
        const accessToken = await getSupabaseAccessToken();
        if (accessToken) {
          const apiRes = await authFetch('/api/social/dm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipientId: insertReceiver,
              recipientEmail: validPushEmail,
              message: text,
              senderId: insertSender,
              senderName: senderDisplayName,
            }),
          });
          if (apiRes.ok) {
            serverDispatched = true;
          }
        }
      } catch (_) {}
    }

    if (!serverDispatched && supabase) {
      try {
        await supabase.from('nexus_chats').insert([{
          sender_id: insertSender,
          receiver_id: insertReceiver,
          recipient_id: insertReceiver,
          message: text,
          content: text,
          is_read: false
        }]);

        const receiverUUID = insertReceiver && extractUUID(insertReceiver);
        if (receiverUUID) {
          const newNotifId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-0000-0000-000000000000';
          await supabase
            .from('nexus_notifications')
            .insert([{
              id: newNotifId,
              user_id: receiverUUID,
              actor_id: extractUUID(insertSender) || null,
              title: '💬 NEW MESSAGE',
              message: `New message from ${senderDisplayName}: "${text.substring(0, 60)}"`,
              category: 'CHAT',
              type: 'chat_message',
              is_read: false,
              created_at: new Date().toISOString()
            }]);
        }
      } catch (err) {}
    }

    if (!serverDispatched && insertReceiver && insertReceiver !== insertSender) {
      pushManager.sendPushToServer({
        userId: insertReceiver,
        userEmail: validPushEmail,
        excludeUserId: insertSender,
        excludeUserEmail: currentUserEmail || undefined,
        title: `💬 Direct Message from ${senderDisplayName}`,
        body: text.substring(0, 120),
        category: 'direct_messages',
        targetTab: 'messages',
        priority: 'P1',
        tag: `nexus-dm-${insertSender}`,
        data: {
          senderId: insertSender,
          senderName: senderDisplayName,
        }
      }).catch(pErr => console.warn('[FloatingChatHead] Push send notice:', pErr));
    }

    window.dispatchEvent(new CustomEvent('nexus_chats_updated'));
  };

  // Filter conversations for the thread picker
  const filteredConversations = conversations.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.lastMessage && c.lastMessage.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  // If dismissed, render a small, subtle reopen trigger in bottom corner if needed or stay dismissed
  if (isDismissed) {
    return null;
  }

  // COLLAPSED / MOVEABLE CHAT HEAD BUBBLE
  if (!isOpen) {
    return (
      <>
        <div 
          className="fixed z-[10000000] flex items-center select-none"
          style={{ 
            left: `${position.x}px`, 
            top: `${position.y}px`, 
            touchAction: 'none' 
          }}
        >
          <div className="relative group">
            {/* Dismiss button on hover */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDismissChatHead();
              }}
              className="absolute -top-1.5 -left-1.5 z-30 w-5 h-5 rounded-full bg-zinc-950 border border-zinc-700 text-zinc-400 hover:text-white hover:bg-red-600 hover:border-red-500 flex items-center justify-center transition-all shadow-lg cursor-pointer opacity-0 group-hover:opacity-100"
              title="Dismiss Chat Head"
            >
              <X size={12} />
            </button>

            {/* Draggable & Clickable Chat Head Avatar */}
            <div
              onPointerDown={(e) => {
                hasMovedRef.current = false;
                dragStartPos.current = {
                  x: e.clientX,
                  y: e.clientY,
                  startLeft: position.x,
                  startTop: position.y,
                };
                setIsDragging(true);
              }}
              onClick={() => {
                if (!hasMovedRef.current) {
                  handleOpenChat();
                }
              }}
              className={`relative w-14 h-14 rounded-full bg-zinc-950 border-2 ${
                totalUnreadCount > 0
                  ? 'border-orange-500 shadow-[0_0_25px_rgba(249,115,22,0.6)] animate-pulse'
                  : 'border-orange-500/60 shadow-[0_4px_20px_rgba(0,0,0,0.8)]'
              } flex items-center justify-center transition-transform ${
                isDragging ? 'scale-110 cursor-grabbing' : 'hover:scale-105 cursor-grab active:scale-95'
              }`}
              title={targetUser ? `Open Chat with ${targetUser.name}` : 'Open Encrypted Messages'}
            >
              {targetUser?.avatar_url ? (
                <img
                  src={targetUser.avatar_url}
                  alt={targetUser.name}
                  className="w-full h-full rounded-full object-cover pointer-events-none"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150';
                  }}
                />
              ) : targetUser?.name ? (
                <span className="font-mono font-black text-orange-400 text-sm pointer-events-none">
                  {targetUser.name.substring(0, 2).toUpperCase()}
                </span>
              ) : (
                <div className="w-full h-full rounded-full bg-gradient-to-br from-orange-600 via-red-600 to-zinc-950 flex items-center justify-center">
                  <MessageSquare className="w-6 h-6 text-white pointer-events-none" />
                </div>
              )}

              {/* Glowing Unread Badge Counter */}
              {totalUnreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5.5 min-w-5.5 px-1 items-center justify-center rounded-full bg-red-600 text-[10px] font-mono font-extrabold text-white shadow-lg ring-2 ring-black">
                  {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                </span>
              )}

              {/* Live Signal Status Dot */}
              <span
                className={`absolute bottom-0 right-0 w-3.5 h-3.5 border-2 border-zinc-950 rounded-full pointer-events-none transition-colors ${
                  targetUser
                    ? targetFormatted.dotClass
                    : totalUnreadCount > 0
                    ? 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)] animate-pulse'
                    : 'bg-emerald-500/80 ring-1 ring-emerald-950'
                }`}
                title={targetUser ? targetFormatted.text : 'Direct Comms'}
              />
            </div>
          </div>
        </div>

        {/* Drag-to-Dismiss Drop Target at bottom center */}
        {isDragging && (
          <div className="fixed inset-x-0 bottom-6 z-[9999999] pointer-events-none flex flex-col justify-end items-center">
            <div className={`w-16 h-16 rounded-full flex flex-col items-center justify-center transition-all duration-200 border ${
              isOverDismiss 
                ? 'bg-red-600 border-red-400 scale-125 text-white shadow-[0_0_35px_rgba(239,68,68,0.9)]' 
                : 'bg-zinc-900/90 border-zinc-700 text-zinc-400 scale-100 backdrop-blur-md shadow-2xl'
            }`}>
              <X size={24} className="stroke-[3]" />
              <span className="text-[8px] font-mono font-bold uppercase tracking-wider mt-0.5">Dismiss</span>
            </div>
          </div>
        )}
      </>
    );
  }

  // EXPANDED FLOATING CHAT PANE
  return (
    <div 
      className="fixed z-[10000000] bottom-4 right-4 sm:bottom-6 sm:right-6 w-[calc(100vw-32px)] sm:w-[380px] h-[520px] max-h-[85vh] bg-[#0c0a0e] border border-orange-500/40 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden text-white animate-in fade-in zoom-in-95 duration-200"
    >
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-3.5 py-3 bg-zinc-950/90 border-b border-orange-500/30 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          {viewMode === 'chat' && (
            <button
              onClick={() => setViewMode('list')}
              className="p-1 text-zinc-400 hover:text-orange-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
              title="All Conversations"
            >
              <ChevronLeft size={18} />
            </button>
          )}

          {viewMode === 'chat' && targetUser ? (
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative w-8 h-8 rounded-full overflow-hidden border border-orange-500/50 shrink-0 bg-zinc-900">
                {targetUser.avatar_url ? (
                  <img src={targetUser.avatar_url} alt={targetUser.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-orange-400 font-mono text-xs font-bold">
                    {targetUser.name.substring(0, 2).toUpperCase()}
                  </div>
                )}
                <span className={`absolute bottom-0 right-0 w-2 h-2 rounded-full ring-1 ring-black ${targetFormatted.dotClass}`} />
              </div>
              <div className="min-w-0">
                <h4 className="font-mono font-bold text-xs sm:text-sm text-white truncate">
                  {targetUser.name}
                </h4>
                <div className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${targetFormatted.dotClass}`} />
                  <span className={`text-[10px] font-mono font-bold tracking-wider uppercase ${
                    targetFormatted.isOnline
                      ? 'text-emerald-400'
                      : targetFormatted.isRecentlyActive
                      ? 'text-amber-400'
                      : 'text-zinc-500'
                  }`}>
                    {targetFormatted.text}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-orange-500/20 border border-orange-500/40 flex items-center justify-center text-orange-400">
                <Radio size={16} />
              </div>
              <div>
                <h4 className="font-mono font-bold text-xs text-white uppercase tracking-wider">
                  NEXUS DIRECT COMM
                </h4>
                <span className="text-[10px] font-mono text-zinc-400">Direct Transmissions</span>
              </div>
            </div>
          )}
        </div>

        {/* Window Controls */}
        <div className="flex items-center gap-1">
          {totalUnreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-medium text-zinc-400 hover:text-emerald-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer mr-0.5"
              title="Mark All Conversations As Read"
            >
              <CheckCheck size={14} />
              <span className="hidden sm:inline">Mark Read</span>
            </button>
          )}
          <button
            onClick={handleExpandToFullInbox}
            className="p-1.5 text-zinc-400 hover:text-cyan-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
            title="Open in Full Inbox"
          >
            <Maximize2 size={15} />
          </button>
          <button
            onClick={() => setIsOpen(false)}
            className="p-1.5 text-zinc-400 hover:text-orange-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
            title="Minimize to Floating Bubble"
          >
            <Minimize2 size={16} />
          </button>
          <button
            onClick={handleDismissChatHead}
            className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
            title="Close & Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Content: Chat Stream or Thread List */}
      {viewMode === 'chat' && targetUser ? (
        <>
          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-zinc-950/40 scrollbar-thin scrollbar-thumb-zinc-800">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2">
                <Sparkles className="w-8 h-8 text-orange-400/60 animate-pulse" />
                <p className="font-mono text-xs text-zinc-400">
                  Encrypted frequency established with <span className="text-orange-400 font-bold">{targetUser.name}</span>.
                </p>
                <p className="text-[11px] text-zinc-600 font-mono">
                  Type below to send an instant direct message.
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isMe = msg.sender_id === currentUserId || msg.sender_id === 'me' || (msg as any).sender === 'user';
                const parsed = parseChatMessagePayload(msg);
                const displayPreview = getDisplayPreviewForMessage(msg);
                const mediaUrl = parsed.mediaUrl || (msg as any).mediaUrl || (msg as any).media_url;
                const cleanText = parsed.text || (!mediaUrl ? displayPreview.preview || msg.message : '');
                return (
                  <div key={msg.id ? `msg-${msg.id}-${idx}` : `msg-${idx}`} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] px-3.5 py-2 rounded-2xl text-xs font-mono break-words shadow-md ${
                        isMe
                          ? 'bg-gradient-to-r from-orange-600 to-amber-600 text-black font-bold rounded-br-xs'
                          : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-bl-xs'
                      }`}
                    >
                      {parsed.replyTo && (
                        <div
                          className={`mb-1.5 px-2 py-1 rounded border-l-2 text-[10px] truncate ${
                            isMe
                              ? 'bg-black/20 border-black/60 text-black/80'
                              : 'bg-zinc-950/80 border-orange-500/70 text-zinc-400'
                          }`}
                        >
                          <span className="font-extrabold">{parsed.replyTo.senderName}: </span>
                          <span>{parsed.replyTo.excerpt}</span>
                        </div>
                      )}
                      {parsed.audioCard && (
                        <div className={`mb-1 text-[10px] font-extrabold uppercase tracking-wider ${isMe ? 'text-black/80' : 'text-cyan-400'}`}>
                          🎵 {parsed.audioCard.kind === 'voice' ? 'Voice Note' : 'Audio Demo'}: {parsed.audioCard.title}
                        </div>
                      )}
                      {parsed.offerCard && (
                        <div className={`mb-1 text-[10px] font-extrabold uppercase tracking-wider ${isMe ? 'text-black/80' : 'text-amber-400'}`}>
                          ⚡ {parsed.offerCard.title || 'Tour Offer'}{parsed.offerCard.venue ? ` • ${parsed.offerCard.venue}` : ''}{parsed.offerCard.guarantee ? ` (${parsed.offerCard.guarantee})` : ''}
                        </div>
                      )}
                      {cleanText ? <div>{cleanText}</div> : null}
                      {mediaUrl && (
                        <div className={`${cleanText ? 'mt-2' : ''} flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                          <button
                            type="button"
                            onClick={() => setLightboxImageUrl(mediaUrl)}
                            className="inline-block w-fit max-w-full rounded-xl overflow-hidden border border-white/15 shadow-md relative group/fchimg cursor-zoom-in"
                            title="Tap to view full size with pinch-to-zoom"
                          >
                            <img
                              src={mediaUrl}
                              alt="Attachment"
                              className="block max-h-64 w-auto max-w-full h-auto object-contain rounded-xl select-none"
                            />
                          </button>
                        </div>
                      )}
                    </div>
                    {msg.created_at && (
                      <span className="text-[9px] font-mono text-zinc-600 px-1 mt-0.5">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Input Bar */}
          <form onSubmit={handleSend} className="p-2.5 bg-zinc-950 border-t border-zinc-800/80 flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Message @${targetUser.name}...`}
              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-orange-500 transition-colors"
              autoFocus
            />
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="p-2.5 bg-orange-500 hover:bg-orange-400 disabled:opacity-40 disabled:hover:bg-orange-500 text-black font-bold rounded-xl transition-all cursor-pointer shadow-md"
            >
              <Send size={15} />
            </button>
          </form>
        </>
      ) : (
        /* Conversation Threads List */
        <div className="flex-1 flex flex-col overflow-hidden bg-zinc-950/40">
          <div className="p-3 border-b border-zinc-800/80 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
              />
            </div>
            {totalUnreadCount > 0 && (
              <button
                onClick={handleMarkAllRead}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 bg-zinc-900 hover:bg-emerald-950/50 border border-zinc-800 hover:border-emerald-500/50 text-zinc-300 hover:text-emerald-400 rounded-xl text-[11px] font-mono transition-colors cursor-pointer"
                title="Mark all as read"
              >
                <CheckCheck size={13} />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-900 scrollbar-thin scrollbar-thumb-zinc-800">
            {filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-zinc-500 font-mono text-xs space-y-2">
                <User className="w-8 h-8 mx-auto text-zinc-600" />
                <p>No active conversations found.</p>
                <p className="text-[10px] text-zinc-600">Click "Message" on any user or band profile to start a thread.</p>
              </div>
            ) : (
              filteredConversations.map((conv, idx) => (
                <FloatingConversationRow
                  key={`${conv.id}-${idx}`}
                  conv={conv}
                  onSelect={() => {
                    setTargetUser({
                      id: conv.id,
                      name: conv.name,
                      avatar_url: conv.avatar,
                    });
                    setViewMode('chat');
                    handleMarkThreadRead(conv.id);
                  }}
                />
              ))
            )}
          </div>
        </div>
      )}

      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-[999999] bg-black/95 backdrop-blur-2xl flex flex-col justify-between select-none"
          onClick={() => setLightboxImageUrl(null)}
        >
          <div
            className="w-full px-4 py-3 bg-gradient-to-b from-black/90 to-transparent flex items-center justify-between gap-2 z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-xs font-mono text-zinc-300">
              Pinch or double-tap to zoom • Drag to pan
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => fchZoom.zoomOut()}
                  className="p-1.5 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-mono text-orange-400 tabular-nums">
                  {Math.round(fchZoom.scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => fchZoom.zoomIn()}
                  className="p-1.5 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {fchZoom.scale > 1 && (
                  <button
                    type="button"
                    onClick={() => fchZoom.reset()}
                    className="p-1.5 text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxImageUrl(null)}
                className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 w-full h-full flex items-center justify-center overflow-hidden p-4"
            onClick={(e) => e.stopPropagation()}
            {...fchZoom.containerProps}
          >
            <img
              src={lightboxImageUrl}
              alt="Full size media"
              style={fchZoom.imageStyle}
              className="max-w-full max-h-[82vh] w-auto h-auto object-contain rounded-lg shadow-2xl select-none"
              draggable={false}
            />
          </div>
          <div className="h-4 shrink-0" />
        </div>
      )}
    </div>
  );
};

export { openFloatingChat };
export default FloatingChatHead;
