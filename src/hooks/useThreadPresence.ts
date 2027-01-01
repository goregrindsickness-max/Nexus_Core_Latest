import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabase';

export interface ThreadMemberPresence {
  userId: string;
  name: string;
  avatarUrl?: string;
  isTyping: boolean;
  lastReadMsgId?: string;
  updatedAt?: number;
}

interface UseThreadPresenceOptions {
  threadKey: string | null;
  myUserId: string | null;
  myName: string;
  myAvatar?: string;
  emitReadReceipts?: boolean;
  emitTyping?: boolean;
}

const MAX_PRESENCE_RETRIES = 5;

export function computeThreadPresenceKey(
  myUserId: string | null,
  contactId?: string | null,
  isGroup?: boolean
): string | null {
  if (!contactId) return null;
  if (isGroup) return `grp:${contactId.toLowerCase()}`;
  if (!myUserId) return null;
  const pair = [myUserId.toLowerCase(), contactId.toLowerCase()].sort();
  return `dm:${pair[0]}_${pair[1]}`;
}

export function useThreadPresence({
  threadKey,
  myUserId,
  myName,
  myAvatar,
  emitReadReceipts = true,
  emitTyping = true,
}: UseThreadPresenceOptions) {
  const [typingUsers, setTypingUsers] = useState<ThreadMemberPresence[]>([]);
  const [memberReadMap, setMemberReadMap] = useState<Record<string, ThreadMemberPresence>>({});

  const channelRef = useRef<any>(null);
  const statusRef = useRef<string>('CLOSED');
  const myStateRef = useRef<{ isTyping: boolean; lastReadMsgId?: string }>({
    isTyping: false,
    lastReadMsgId: undefined,
  });
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myUserIdRef = useRef(myUserId);
  myUserIdRef.current = myUserId;
  const myNameRef = useRef(myName);
  myNameRef.current = myName;
  const myAvatarRef = useRef(myAvatar);
  myAvatarRef.current = myAvatar;
  const emitReadReceiptsRef = useRef(emitReadReceipts);
  emitReadReceiptsRef.current = emitReadReceipts;
  const emitTypingRef = useRef(emitTyping);
  emitTypingRef.current = emitTyping;

  const trackCurrentState = useCallback(async () => {
    const ch = channelRef.current;
    const uid = myUserIdRef.current;
    if (!ch || !uid) return;
    try {
      await ch.track({
        userId: uid,
        name: myNameRef.current || 'Member',
        avatarUrl: myAvatarRef.current || undefined,
        isTyping: emitTypingRef.current ? myStateRef.current.isTyping : false,
        lastReadMsgId: emitReadReceiptsRef.current ? myStateRef.current.lastReadMsgId : undefined,
        updatedAt: Date.now(),
      });
    } catch {
      // non-fatal presence failure
    }
  }, []);

  useEffect(() => {
    if (!emitReadReceipts) {
      myStateRef.current.lastReadMsgId = undefined;
    }
    if (statusRef.current === 'SUBSCRIBED') {
      void trackCurrentState();
    }
  }, [emitReadReceipts, trackCurrentState]);

  useEffect(() => {
    if (!threadKey || !myUserId) {
      setTypingUsers([]);
      setMemberReadMap({});
      return;
    }

    let disposed = false;
    let retryCount = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: any = null;
    let generation = 0;

    const sanitizedKey = threadKey.replace(/[^a-z0-9_:-]/gi, '_');

    const syncFromPresence = (ch: any) => {
      if (disposed || ch !== currentChannel) return;
      const state = ch.presenceState() as Record<string, any[]>;
      const now = Date.now();
      const myLower = myUserId.toLowerCase();
      const nextTyping: ThreadMemberPresence[] = [];
      const nextReadMap: Record<string, ThreadMemberPresence> = {};

      Object.entries(state).forEach(([key, entries]) => {
        if (!Array.isArray(entries) || entries.length === 0) return;
        const latest = entries[entries.length - 1];
        if (!latest) return;
        const uid = String(latest.userId || key || '').trim();
        if (!uid || uid.toLowerCase() === myLower) return;

        const isFreshTyping =
          Boolean(latest.isTyping) && (!latest.updatedAt || now - latest.updatedAt < 6500);

        const memberPresence: ThreadMemberPresence = {
          userId: uid,
          name: latest.name || 'Member',
          avatarUrl: latest.avatarUrl || undefined,
          isTyping: isFreshTyping,
          lastReadMsgId: latest.lastReadMsgId || undefined,
          updatedAt: latest.updatedAt,
        };

        if (isFreshTyping) {
          nextTyping.push(memberPresence);
        }
        if (memberPresence.lastReadMsgId) {
          nextReadMap[uid.toLowerCase()] = memberPresence;
        }
      });

      setTypingUsers((prev) => {
        const prevSig = prev.map((u) => `${u.userId}:${u.isTyping}`).join('|');
        const nextSig = nextTyping.map((u) => `${u.userId}:${u.isTyping}`).join('|');
        return prevSig === nextSig ? prev : nextTyping;
      });

      setMemberReadMap((prev) => {
        const prevSig = Object.entries(prev)
          .map(([k, v]) => `${k}:${v.lastReadMsgId}`)
          .sort()
          .join('|');
        const nextSig = Object.entries(nextReadMap)
          .map(([k, v]) => `${k}:${v.lastReadMsgId}`)
          .sort()
          .join('|');
        return prevSig === nextSig ? prev : nextReadMap;
      });
    };

    const scheduleReconnect = (immediate = false) => {
      if (disposed || reconnectTimer) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!immediate && retryCount >= MAX_PRESENCE_RETRIES) return;

      const delayMs = immediate ? 300 : Math.min(20000, 1200 * Math.pow(2, retryCount));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (disposed) return;
        if (!immediate) {
          retryCount += 1;
        } else {
          retryCount = 0;
        }
        connectChannel();
      }, delayMs);
    };

    const connectChannel = () => {
      if (disposed) return;
      if (currentChannel) {
        try {
          supabase.removeChannel(currentChannel);
        } catch (_) {}
        currentChannel = null;
      }

      const gen = ++generation;
      statusRef.current = 'JOINING';
      const channel = supabase.channel(`nexus_thread_presence_${sanitizedKey}`, {
        config: {
          presence: {
            key: myUserId.toLowerCase(),
          },
        },
      });

      currentChannel = channel;
      channelRef.current = channel;

      channel
        .on('presence', { event: 'sync' }, () => syncFromPresence(channel))
        .on('presence', { event: 'join' }, () => syncFromPresence(channel))
        .on('presence', { event: 'leave' }, () => syncFromPresence(channel))
        .subscribe(async (status: string) => {
          if (disposed || gen !== generation) return;
          statusRef.current = status;

          if (status === 'SUBSCRIBED') {
            retryCount = 0;
            if (reconnectTimer) {
              clearTimeout(reconnectTimer);
              reconnectTimer = null;
            }
            channelRef.current = channel;
            await trackCurrentState();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            scheduleReconnect(false);
          }
        });
    };

    connectChannel();

    const handleResume = () => {
      if (disposed) return;
      if (statusRef.current === 'SUBSCRIBED') {
        trackCurrentState();
      } else {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        scheduleReconnect(true);
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleResume();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleResume);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let capListenerHandle: { remove: () => Promise<void> } | null = null;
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

    return () => {
      disposed = true;
      generation += 1;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleResume);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (capListenerHandle) {
        capListenerHandle.remove().catch(() => {});
        capListenerHandle = null;
      }
      myStateRef.current.isTyping = false;
      channelRef.current = null;
      if (currentChannel) {
        try {
          supabase.removeChannel(currentChannel);
        } catch (_) {}
        currentChannel = null;
      }
    };
  }, [threadKey, myUserId, trackCurrentState]);

  const notifyTyping = useCallback(
    (active: boolean) => {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (!emitTypingRef.current) {
        if (myStateRef.current.isTyping) {
          myStateRef.current.isTyping = false;
          void trackCurrentState();
        }
        return;
      }
      if (myStateRef.current.isTyping !== active) {
        myStateRef.current.isTyping = active;
        trackCurrentState();
      }
      if (active) {
        typingTimerRef.current = setTimeout(() => {
          myStateRef.current.isTyping = false;
          trackCurrentState();
        }, 2800);
      }
    },
    [trackCurrentState]
  );

  const notifyReadMessage = useCallback(
    (msgId: string | undefined) => {
      if (!emitReadReceiptsRef.current) return;
      if (!msgId || myStateRef.current.lastReadMsgId === msgId) return;
      myStateRef.current.lastReadMsgId = msgId;
      trackCurrentState();
    },
    [trackCurrentState]
  );

  return {
    typingUsers,
    memberReadMap,
    notifyTyping,
    notifyReadMessage,
  };
}

export default useThreadPresence;
