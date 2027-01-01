import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { getSupabase } from '../../supabase';
import { useChatStore, openFloatingChat, doesChatHeadMatchActiveInboxThread } from '../../store/useChatStore';
export { doesChatHeadMatchActiveInboxThread };
import { useSessionStore } from '../../store/useSessionStore';
import { useNotificationStore } from '../../store/useNotificationStore';
import { markChatAsRead } from '../../lib/chat';
import { extractUUID } from '../../utils/socialFeedUtils';
import { useUserPresence } from '../../lib/presence';
import { pushManager } from '../../lib/pushNotifications';
import { setActiveDmThreadId, setFloatingChatHeadOpen } from '../../lib/pushClient';
import {
  clearNativeThreadBubble,
  expandBubbleWindowToMainApp,
  isRunningInAndroidBubbleWindow,
} from '../../lib/nativeChatBubbles';
import { authFetch, getSupabaseAccessToken } from '../../utils/apiConfig';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
  removeScopedStorageItem,
  resolveActiveAuthScopeId,
} from '../../utils/scopedStorage';
import {
  aggregateInboxConversations,
  buildInboxScopeKey,
  buildThreadTimeline,
  buildWorkspaceContactId,
  computeOfferStatuses,
  createClientMsgId,
  doesEndpointMatchScope,
  doesRowMatchInboxScope,
  encodeGroupMessagePayload,
  encodeRichMessagePayload,
  extractDirectUserId,
  extractPersistedReactions,
  ThreadReactionsMap,
  formatWorkspaceRoleBadge,
  getDisplayPreviewForMessage,
  getScopeEntityId,
  GROUP_PREFIX,
  GroupMember,
  HydratedThreadMessage,
  InboxConversation,
  InboxWorkspaceScope,
  InboxWorkspaceType,
  isMessageOutboundForScope,
  isValidUuid,
  normalizeCanonicalWorkspaceType,
  OfferCardPayload,
  parseChatMessagePayload,
  parseWorkspaceContactId,
  readCachedConversations,
  resolveInboxDisplayName,
  resolveRowWorkspaceEndpoints,
  RICH_PREFIX,
  sanitizeSafeExternalUrl,
  writeCachedConversations,
  writePersistedOfferStatus,
} from '../../utils/groupMessagingUtils';
import { subscribeToUserNexusChats } from '../../lib/nexusChatsRealtime';
import {
  fetchCachedUserNexusChats,
  getCachedSupabaseValue,
  invalidateSupabaseQueryCache,
  NEXUS_CHAT_LIST_COLUMNS,
} from '../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../lib/egressCircuitBreaker';
import { InlineAudioWaveformCard } from './InlineAudioWaveformCard';
import { TourOfferCard } from './TourOfferCard';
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
  User,
  Users,
  CheckCheck,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  FileText,
  Download,
  AlertCircle,
} from 'lucide-react';
import { usePinchZoom } from '../../hooks/usePinchZoom';

interface FloatingTargetThread {
  id: string;
  recipientUserId?: string;
  name: string;
  avatar_url?: string | null;
  roleBadge?: string;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  members?: GroupMember[];
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  senderWorkspaceType?: InboxWorkspaceType;
  senderEntityId?: string | null;
  senderBandId?: string | null;
  senderPromoterId?: string | null;
  recipientWorkspaceType?: InboxWorkspaceType;
  recipientEntityId?: string | null;
  recipientBandId?: string | null;
  recipientPromoterId?: string | null;
  isInternalWorkspace?: boolean;
}

const DISMISSED_STORAGE_BASE = 'nexus_chat_head_dismissed';
const POSITION_STORAGE_BASE = 'nexus_chat_head_position';

function formatAttachmentBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readStoredUserProfile(): any {
  const session = useSessionStore.getState();
  return session.isLoggedOut ? null : session.userProfile;
}

function resolveActiveWorkspaceScopeFromProfile(
  profile: any,
  userId?: string | null
): InboxWorkspaceScope {
  const rawRole = String(
    profile?.active_portal_role ||
      profile?.active_workspace ||
      profile?.account_type ||
      ''
  )
    .toLowerCase()
    .trim();

  const bandId =
    profile?.active_band_id ||
    profile?.band_id ||
    (rawRole === 'band' ? profile?.entity_id : null) ||
    null;
  const promoterId =
    profile?.promoter_id ||
    profile?.registered_promoter_id ||
    profile?.promoter_metadata?.id ||
    (rawRole === 'promoter' ? userId || profile?.id || null : null);

  let scopeOverride: InboxWorkspaceType | null = null;
  if (rawRole === 'promoter') scopeOverride = 'promoter';
  else if (rawRole === 'band' && bandId) scopeOverride = 'band';
  else if (rawRole === 'creative') scopeOverride = 'creative';
  else if (rawRole === 'label') scopeOverride = 'label';
  else if (rawRole === 'venue') scopeOverride = 'venue';
  else if (rawRole === 'fan' || rawRole === 'fan_only' || rawRole === 'personal') {
    scopeOverride = 'personal';
  }

  return buildInboxScopeKey(
    rawRole || null,
    bandId,
    userId || profile?.id || null,
    scopeOverride,
    promoterId
  );
}

function buildDirectoryProfileLookup(extraProfiles?: Map<string, any>): Map<string, any> {
  const map = new Map<string, any>();

  const registerRecord = (rec: any, prefix?: string) => {
    if (!rec || typeof rec !== 'object') return;
    const id = rec.id ? String(rec.id).trim() : '';
    const userId = rec.user_id ? String(rec.user_id).trim() : '';
    if (id) {
      map.set(id, rec);
      map.set(id.toLowerCase(), rec);
      if (prefix) {
        map.set(`${prefix}:${id.toLowerCase()}`, rec);
      }
    }
    if (userId && prefix) {
      map.set(`${prefix}:${userId.toLowerCase()}`, rec);
    }
    if (rec.email) {
      map.set(String(rec.email).toLowerCase().trim(), rec);
    }
  };

  const cachedProfiles = getCachedSupabaseValue<any[]>('profiles:dir:') || [];
  cachedProfiles.forEach((p) => registerRecord(p));

  const cachedBands = getCachedSupabaseValue<any[]>('bands:dir:') || [];
  cachedBands.forEach((b) => registerRecord(b, 'band'));

  const cachedPromoters = getCachedSupabaseValue<any[]>('promoters:dir:') || [];
  cachedPromoters.forEach((p) => registerRecord(p, 'promoter'));

  const cachedCreatives = getCachedSupabaseValue<any[]>('creatives:dir:') || [];
  cachedCreatives.forEach((c) => registerRecord(c, 'creative'));

  const cachedLabels = getCachedSupabaseValue<any[]>('labels:dir:') || [];
  cachedLabels.forEach((l) => registerRecord(l, 'label'));

  if (extraProfiles) {
    extraProfiles.forEach((val, key) => {
      map.set(key, val);
      map.set(key.toLowerCase(), val);
    });
  }

  return map;
}

function mapWorkspaceToPortalTab(workspaceType?: InboxWorkspaceType | string | null): string {
  const norm = normalizeCanonicalWorkspaceType(workspaceType);
  if (norm === 'promoter') return 'promoter';
  if (norm === 'band') return 'band';
  if (norm === 'creative') return 'creative';
  if (norm === 'label') return 'label';
  if (norm === 'venue') return 'venue';
  return 'social';
}

function clampBubblePosition(pos: { x: number; y: number }): { x: number; y: number } {
  if (typeof window === 'undefined') return pos;
  return {
    x: Math.max(12, Math.min(window.innerWidth - 74, pos.x)),
    y: Math.max(72, Math.min(window.innerHeight - 165, pos.y)),
  };
}

function readInitialBubblePosition(scopeUserId?: string | null): { x: number; y: number } {
  if (typeof window !== 'undefined') {
    const uid = scopeUserId || resolveActiveAuthScopeId();
    const savedPos = readScopedStorageItem(POSITION_STORAGE_BASE, uid);
    if (savedPos) {
      try {
        const parsed = JSON.parse(savedPos);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampBubblePosition(parsed);
        }
      } catch {
        // fallback to default
      }
    }
    return {
      x: Math.max(16, window.innerWidth - 76),
      y: Math.max(84, window.innerHeight - 210),
    };
  }
  return { x: 20, y: 120 };
}

function readInitialDismissed(scopeUserId?: string | null): boolean {
  const uid = scopeUserId || resolveActiveAuthScopeId();
  const saved = readScopedStorageItem(DISMISSED_STORAGE_BASE, uid);
  if (saved === 'true') return true;
  if (saved === 'false') return false;
  return true;
}

function formatConvTime(ts?: string): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

// Conversation row with dynamic, live presence indicator
const FloatingConversationRow: React.FC<{
  conv: InboxConversation;
  onSelect: () => void;
}> = ({ conv, onSelect }) => {
  const presenceTarget = useMemo(
    () =>
      conv.isGroup
        ? null
        : {
            id: conv.recipientUserId || extractDirectUserId(conv.contactId),
            name: conv.profileName,
          },
    [conv.isGroup, conv.recipientUserId, conv.contactId, conv.profileName]
  );
  const { formatted } = useUserPresence(presenceTarget);
  const safeAvatar = sanitizeSafeExternalUrl(conv.avatarUrl);
  const unreadCount = conv.unreadCount ?? conv.unread ?? 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full p-3 flex items-center gap-3 hover:bg-zinc-900/80 transition-colors text-left cursor-pointer group"
    >
      <div className="relative w-10 h-10 rounded-full overflow-hidden border border-zinc-800 bg-zinc-900 shrink-0">
        {conv.isGroup ? (
          <div className="w-full h-full flex items-center justify-center bg-orange-500/15 text-orange-400">
            <Users size={16} />
          </div>
        ) : safeAvatar ? (
          <img
            src={safeAvatar}
            alt={conv.profileName}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-orange-400 font-mono font-bold text-xs">
            {(conv.profileName || 'NX').substring(0, 2).toUpperCase()}
          </div>
        )}
        {!conv.isGroup && (
          <span
            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-1 ring-black transition-colors ${formatted.dotClass}`}
            title={formatted.text}
          />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5 mb-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono font-bold text-xs text-white truncate group-hover:text-orange-400 transition-colors">
              {conv.profileName}
            </span>
            {(conv.isInternalWorkspace || conv.isGroup || (conv.roleBadge && conv.roleBadge !== 'USER')) && (
              <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700/80 text-[8px] font-mono font-bold uppercase tracking-wider text-amber-400 shrink-0">
                {conv.isInternalWorkspace ? 'YOUR WS' : conv.roleBadge}
              </span>
            )}
          </div>
          <span className="text-[9px] font-mono text-zinc-500 shrink-0">
            {!conv.isGroup && formatted.isOnline ? (
              <span className="text-emerald-400 font-bold">NOW</span>
            ) : (
              formatConvTime(conv.timestamp) || (!conv.isGroup ? formatted.shortText : '')
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-mono text-zinc-400 truncate flex-1">
            {conv.lastMessage || 'No messages yet'}
          </p>
          {!conv.isGroup && (
            <span className="text-[9px] font-mono text-zinc-600 shrink-0">
              {formatted.shortText}
            </span>
          )}
        </div>
      </div>

      {unreadCount > 0 ? (
        <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white font-mono text-[10px] font-extrabold shrink-0 shadow-sm">
          {unreadCount}
        </span>
      ) : null}
    </button>
  );
};

export const FloatingChatHead: React.FC = () => {
  const sessionUserProfile = useSessionStore((s) => s.userProfile);
  const sessionActiveWorkspace = useSessionStore((s) => s.activeWorkspace);
  const sessionActiveInboxThreadId = useSessionStore((s) => s.activeInboxThreadId);
  const isLoggedOut = useSessionStore((s) => s.isLoggedOut);
  const sessionEpoch = useSessionStore((s) => s.sessionEpoch);
  const lastAllReadAt = useNotificationStore((s) => s.lastAllReadAt);
  const chatActiveInboxThreadId = useChatStore((s) => s.activeInboxThreadId);
  const pendingFloatingThread = useChatStore((s) => s.pendingFloatingThread);
  const consumePendingFloatingThread = useChatStore((s) => s.consumePendingFloatingThread);
  const storeLastReadEvent = useChatStore((s) => s.lastReadEvent);
  const activeInboxThreadId = chatActiveInboxThreadId || sessionActiveInboxThreadId || null;

  const [isBubbleWindowMode, setIsBubbleWindowMode] = useState<boolean>(() =>
    isRunningInAndroidBubbleWindow()
  );
  const [isOpen, setIsOpen] = useState<boolean>(() => isRunningInAndroidBubbleWindow());
  const [currentUserId, setCurrentUserId] = useState<string | null>(() =>
    !useSessionStore.getState().isLoggedOut
      ? useSessionStore.getState().userProfile?.id || resolveActiveAuthScopeId()
      : null
  );
  const [activeScope, setActiveScope] = useState<InboxWorkspaceScope>(() =>
    resolveActiveWorkspaceScopeFromProfile(readStoredUserProfile(), resolveActiveAuthScopeId())
  );
  const [isDismissed, setIsDismissed] = useState(() =>
    isRunningInAndroidBubbleWindow() ? false : readInitialDismissed(resolveActiveAuthScopeId())
  );
  const [targetUser, setTargetUser] = useState<FloatingTargetThread | null>(null);
  const [messages, setMessages] = useState<HydratedThreadMessage[]>([]);
  const [reactionsMap, setReactionsMap] = useState<ThreadReactionsMap>({});
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'chat' | 'list'>('chat');
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);
  const fchZoom = usePinchZoom({ minScale: 1, maxScale: 5 });

  // Cached raw rows & profile lookup to avoid redundant PostgREST queries
  const rawRowsRef = useRef<any[]>([]);
  const threadRawRowsRef = useRef<any[]>([]);
  const profileCacheRef = useRef<Map<string, any>>(new Map());
  const lastTriggerRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  useEffect(() => {
    fchZoom.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightboxImageUrl]);

  // Derived unread count from conversations (pure — no impure state updaters or stale closures)
  const totalUnreadCount = useMemo(
    () =>
      conversations.reduce(
        (acc, c) => acc + Math.max(0, Number(c.unreadCount ?? c.unread ?? 0)),
        0
      ),
    [conversations]
  );

  // Derived offer status map for interactive TourOfferCard rendering
  const offerStatusMap = useMemo(
    () => computeOfferStatuses(messages, activeScope.scopeKey),
    [messages, activeScope.scopeKey]
  );

  const myIdSet = useMemo(() => {
    const s = new Set<string>();
    if (currentUserId) s.add(currentUserId.toLowerCase());
    const stored = readStoredUserProfile();
    if (stored?.id) s.add(String(stored.id).toLowerCase());
    return s;
  }, [currentUserId]);

  const effectiveThreadScope = useMemo<InboxWorkspaceScope>(() => {
    const wsType = targetUser?.senderWorkspaceType || targetUser?.workspaceType;
    if (wsType) {
      const entityBandId =
        wsType === 'band'
          ? targetUser?.senderBandId ?? targetUser?.bandId ?? activeScope.bandId ?? null
          : null;
      const entityPromoterId =
        wsType === 'promoter'
          ? targetUser?.senderPromoterId ?? targetUser?.promoterId ?? activeScope.promoterId ?? currentUserId
          : null;
      return buildInboxScopeKey(
        wsType,
        entityBandId,
        currentUserId,
        wsType,
        entityPromoterId
      );
    }
    return activeScope;
  }, [
    targetUser?.senderWorkspaceType,
    targetUser?.workspaceType,
    targetUser?.senderBandId,
    targetUser?.bandId,
    targetUser?.senderPromoterId,
    targetUser?.promoterId,
    activeScope,
    currentUserId,
  ]);

  // Explicitly dismiss chat head and persist preference in scopedStorage
  const handleDismissChatHead = useCallback(() => {
    setIsDismissed(true);
    setIsOpen(false);
    const scopeUid = currentUserId || resolveActiveAuthScopeId();
    writeScopedStorageItem(DISMISSED_STORAGE_BASE, scopeUid, 'true');
  }, [currentUserId]);

  // Live real-time presence for the currently targeted user (skipped for groups)
  const presenceSubject = useMemo(
    () =>
      targetUser && !targetUser.isGroup
        ? {
            id: targetUser.recipientUserId || extractDirectUserId(targetUser.id),
            name: targetUser.name,
          }
        : null,
    [targetUser]
  );
  const { formatted: targetFormatted } = useUserPresence(presenceSubject);

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState(0);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [targetUser?.avatar_url, targetUser?.id]);

  // Track mobile virtual keyboard height so the expanded floating chat stays visible above the keyboard
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateOffset = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffsetPx(diff > 80 ? Math.round(diff) : 0);
    };
    vv.addEventListener('resize', updateOffset);
    vv.addEventListener('scroll', updateOffset);
    return () => {
      vv.removeEventListener('resize', updateOffset);
      vv.removeEventListener('scroll', updateOffset);
    };
  }, []);

  // Position state (clamped away from Scene Radio & floating cart bubble, persisted in scopedStorage)
  const [position, setPosition] = useState(() =>
    readInitialBubblePosition(resolveActiveAuthScopeId())
  );

  // Re-hydrate scoped dismissed + position preferences whenever active user changes
  useEffect(() => {
    if (!currentUserId || isLoggedOut) return;
    setIsDismissed(readInitialDismissed(currentUserId));
    setPosition(readInitialBubblePosition(currentUserId));
    setActiveScope(resolveActiveWorkspaceScopeFromProfile(sessionUserProfile, currentUserId));
  }, [currentUserId, isLoggedOut, sessionUserProfile]);

  // Keep activeScope synced directly from useSessionStore (no legacy nexus_core_user_profile_updated listener)
  useEffect(() => {
    const prof = isLoggedOut ? null : sessionUserProfile;
    setActiveScope((prev) => {
      const next = resolveActiveWorkspaceScopeFromProfile(prof, currentUserId);
      return prev.scopeKey === next.scopeKey ? prev : next;
    });
  }, [sessionUserProfile, sessionActiveWorkspace, currentUserId, isLoggedOut]);

  // Logout & sessionEpoch guard: immediately wipe floating chat state when session ends or switches accounts
  const prevChatSessionEpochRef = useRef(sessionEpoch);
  useEffect(() => {
    if (!isLoggedOut && prevChatSessionEpochRef.current === sessionEpoch) return;
    prevChatSessionEpochRef.current = sessionEpoch;
    rawRowsRef.current = [];
    threadRawRowsRef.current = [];
    setConversations([]);
    setMessages([]);
    setReactionsMap({});
    setTargetUser(null);
    setCurrentUserId(null);
    setIsOpen(false);
    setSendError(null);
  }, [isLoggedOut, sessionEpoch]);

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
  const activeScopeRef = useRef(activeScope);
  activeScopeRef.current = activeScope;
  const effectiveThreadScopeRef = useRef(effectiveThreadScope);
  effectiveThreadScopeRef.current = effectiveThreadScope;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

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
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user?.id) return session.user.id;
      } catch {
        // fallback below
      }
    }

    const fromScoped = resolveActiveAuthScopeId();
    if (fromScoped) return fromScoped;

    let guestId =
      typeof localStorage !== 'undefined' ? localStorage.getItem('nexus_guest_user_id') : null;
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

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id) {
        setCurrentUserId(session.user.id);
      }
    });

    return () => subscription.unsubscribe();
  }, [getEffectiveSenderId]);

  // Helper: convert an InboxConversation to FloatingTargetThread preserving all workspace & group fields
  const conversationToTarget = useCallback(
    (conv: InboxConversation, scopeOverride?: InboxWorkspaceScope): FloatingTargetThread => {
      const scope = scopeOverride || activeScopeRef.current;
      const wsParsed = parseWorkspaceContactId(conv.contactId);
      const senderWs = scope.workspaceType;
      const senderEntity = getScopeEntityId(scope) || currentUserId || null;
      const targetWs = conv.targetWorkspaceType || wsParsed?.workspaceType;
      const targetEntity = conv.targetEntityId ?? wsParsed?.entityId ?? null;
      const isGrp = Boolean(conv.isGroup || conv.contactId.startsWith('grp_'));

      return {
        id: conv.contactId,
        recipientUserId: conv.recipientUserId || wsParsed?.userId || (isGrp ? undefined : conv.contactId),
        name: conv.profileName || conv.groupName || 'Direct Signal',
        avatar_url: conv.avatarUrl || null,
        roleBadge: conv.roleBadge,
        isGroup: isGrp,
        groupId: isGrp ? conv.groupId || conv.contactId : undefined,
        groupName: isGrp ? conv.groupName || conv.profileName : undefined,
        members: conv.members,
        workspaceType: senderWs,
        bandId: scope.bandId ?? conv.bandId ?? null,
        promoterId: scope.promoterId ?? conv.promoterId ?? null,
        senderWorkspaceType: senderWs,
        senderEntityId: senderEntity,
        senderBandId: senderWs === 'band' ? scope.bandId ?? null : null,
        senderPromoterId: senderWs === 'promoter' ? scope.promoterId ?? currentUserId ?? null : null,
        recipientWorkspaceType: targetWs,
        recipientEntityId: targetEntity,
        recipientBandId: conv.targetBandId ?? (targetWs === 'band' ? targetEntity : null),
        recipientPromoterId: conv.targetPromoterId ?? (targetWs === 'promoter' ? targetEntity : null),
        isInternalWorkspace: Boolean(conv.isInternalWorkspace || wsParsed),
      };
    },
    [currentUserId]
  );

  // Re-aggregate conversations from rawRowsRef using the shared InboxTerminal pipeline
  const rebuildConversationsFromRows = useCallback(
    (rows: any[], scope: InboxWorkspaceScope, uid: string) => {
      const profileLookup = buildDirectoryProfileLookup(profileCacheRef.current);
      const storedProfile = readStoredUserProfile();
      const myIds = Array.from(
        new Set(
          [uid, storedProfile?.id, storedProfile?.email]
            .filter(Boolean)
            .map((v) => String(v))
        )
      );

      const aggregated = aggregateInboxConversations(rows, myIds, profileLookup, scope);
      setConversations(aggregated);
      if (myIds.length > 0 && aggregated.length > 0) {
        writeCachedConversations(myIds, aggregated, scope.scopeKey);
      }

      const nextUnreadTotal = aggregated.reduce(
        (acc, c) => acc + Math.max(0, Number(c.unreadCount ?? c.unread ?? 0)),
        0
      );
      if (nextUnreadTotal > 0) {
        const explicitlyDismissed =
          readScopedStorageItem(DISMISSED_STORAGE_BASE, uid) === 'true';
        if (!explicitlyDismissed) {
          setIsDismissed(false);
        }
      }

      setTargetUser((prev) => {
        if (prev) return prev;
        if (aggregated.length > 0) {
          return conversationToTarget(aggregated[0], scope);
        }
        return null;
      });

      return aggregated;
    },
    [conversationToTarget]
  );

  // Load conversations and unread counts using shared Supabase cache + InboxTerminal conversation cache
  const loadConversations = useCallback(async () => {
    const initialSession = useSessionStore.getState();
    if (initialSession.isLoggedOut) return;
    const capturedEpoch = initialSession.sessionEpoch;

    const uid = currentUserId;
    const scope = activeScopeRef.current;
    const storedProfile = readStoredUserProfile();
    const myIds = Array.from(
      new Set([uid, storedProfile?.id, storedProfile?.email].filter(Boolean).map(String))
    );

    // Seed immediately from the shared scoped InboxTerminal thread cache while Supabase refreshes
    if (myIds.length > 0 && conversationsRef.current.length === 0) {
      const cachedConvs = readCachedConversations(myIds, scope.scopeKey);
      if (cachedConvs.length > 0) {
        setConversations(cachedConvs);
      }
    }

    const supabase = getSupabase();
    if (!supabase || !uid || !isValidUuid(uid)) return;

    try {
      const cacheKey = `nexus_chats:user:${uid.toLowerCase()}:50`;
      const cachedMsgs = getCachedSupabaseValue<any[]>(cacheKey);
      const recentMsgs =
        cachedMsgs ??
        (isEgressCircuitBreakerActive()
          ? []
          : await fetchCachedUserNexusChats(supabase, [uid], { limit: 50 }));

      const postFetchSession = useSessionStore.getState();
      if (postFetchSession.isLoggedOut || postFetchSession.sessionEpoch !== capturedEpoch) return;
      if (!Array.isArray(recentMsgs)) return;
      rawRowsRef.current = recentMsgs;

      // Resolve any missing partner profiles once via cached directory before hitting Supabase
      const lookup = buildDirectoryProfileLookup(profileCacheRef.current);
      const missingPartnerIds: string[] = [];
      const seenPartners = new Set<string>();

      for (const row of recentMsgs) {
        if (!doesRowMatchInboxScope(row, scope)) continue;
        const parsed = parseChatMessagePayload(row);
        if (parsed.reactionUpdate) continue;
        if (parsed.group) continue;
        const candidates = [row.sender_id, row.receiver_id, row.recipient_id];
        for (const cand of candidates) {
          const cid = cand ? String(cand).trim() : '';
          if (!cid || !isValidUuid(cid) || seenPartners.has(cid.toLowerCase())) continue;
          seenPartners.add(cid.toLowerCase());
          if (!lookup.has(cid) && !lookup.has(cid.toLowerCase())) {
            missingPartnerIds.push(cid);
          }
        }
      }

      if (missingPartnerIds.length > 0 && !isEgressCircuitBreakerActive()) {
        const { data: partnerProfiles } = await supabase
          .from('profiles')
          .select('id, full_name, console_handle, email, avatar_url, account_type, promoter_metadata, creative_metadata, label_metadata')
          .in('id', missingPartnerIds.slice(0, 40));

        const afterProfilesSession = useSessionStore.getState();
        if (afterProfilesSession.isLoggedOut || afterProfilesSession.sessionEpoch !== capturedEpoch) {
          return;
        }
        if (Array.isArray(partnerProfiles)) {
          partnerProfiles.forEach((p: any) => {
            if (p?.id) {
              profileCacheRef.current.set(String(p.id), p);
              profileCacheRef.current.set(String(p.id).toLowerCase(), p);
            }
          });
        }
      }

      rebuildConversationsFromRows(recentMsgs, scope, uid);
    } catch (err) {
      console.warn('[FloatingChatHead] Error hydrating conversations:', err);
    }
  }, [currentUserId, rebuildConversationsFromRows]);

  // React to read-all sync directly via useNotificationStore (no nexus_all_read window listener)
  useEffect(() => {
    if (!lastAllReadAt) return;
    setConversations((prev) =>
      prev.map((c) => ({ ...c, unread: 0, unreadCount: 0, isRead: true }))
    );
  }, [lastAllReadAt]);

  // React to single-thread read sync published via useChatStore
  useEffect(() => {
    if (!storeLastReadEvent?.chatId) return;
    const needle = String(storeLastReadEvent.chatId).toLowerCase();
    setConversations((prev) =>
      prev.map((c) => {
        const matches =
          c.contactId.toLowerCase() === needle ||
          (c.groupId && c.groupId.toLowerCase() === needle) ||
          c.profileName.toLowerCase() === needle;
        return matches ? { ...c, unread: 0, unreadCount: 0, isRead: true } : c;
      })
    );
  }, [storeLastReadEvent]);

  // Listen to shared cross-component Inbox events
  useEffect(() => {
    if (isLoggedOut) return;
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

    const handleChatRead = (chatId?: string | null) => {
      if (!chatId) return;
      const needle = String(chatId).toLowerCase();

      setConversations((prev) =>
        prev.map((c) => {
          const matches =
            c.contactId.toLowerCase() === needle ||
            (c.groupId && c.groupId.toLowerCase() === needle) ||
            c.profileName.toLowerCase() === needle;
          return matches ? { ...c, unread: 0, unreadCount: 0, isRead: true } : c;
        })
      );
    };

    const unsubChatsStore = useChatStore.subscribe((state, prev) => {
      if (state.lastChatsUpdatedAt > 0 && state.lastChatsUpdatedAt !== prev.lastChatsUpdatedAt) {
        handleSync();
      }
      if (state.lastReadEvent && state.lastReadEvent !== prev.lastReadEvent) {
        handleChatRead(state.lastReadEvent.chatId);
      }
    });
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      unsubChatsStore();
    };
  }, [loadConversations, activeScope.scopeKey, isLoggedOut]);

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

      const clampedX = Math.max(10, Math.min(window.innerWidth - 74, rawX));
      const clampedY = Math.max(60, Math.min(window.innerHeight - 74, rawY));

      setPosition({ x: clampedX, y: clampedY });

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

      setPosition((prev) => {
        const midpoint = window.innerWidth / 2;
        const snappedX = prev.x + 28 < midpoint ? 16 : Math.max(16, window.innerWidth - 72);
        const nextPos = { x: snappedX, y: prev.y };
        const scopeUid = currentUserId || resolveActiveAuthScopeId();
        writeScopedStorageItem(POSITION_STORAGE_BASE, scopeUid, JSON.stringify(nextPos));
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
  }, [isDragging, isOverDismiss, handleDismissChatHead, currentUserId]);

  // Mark all chats & notifications as read via Zustand stores
  const handleMarkAllRead = useCallback(async () => {
    setConversations((prev) =>
      prev.map((c) => ({ ...c, unread: 0, unreadCount: 0, isRead: true }))
    );
    setMessages((prev) => prev.map((m) => ({ ...m, is_read: true })));
    rawRowsRef.current = rawRowsRef.current.map((r) => ({ ...r, is_read: true }));

    await useChatStore.getState().markAllChatsRead(activeScopeRef.current.scopeKey);
  }, []);

  // Mark a single thread (1:1 UUID, grp_*, or ws::*) as read cleanly
  const handleMarkThreadRead = useCallback(
    async (threadId: string, explicitMessageIds?: string[]) => {
      if (!threadId) return;
      const needle = String(threadId).toLowerCase();
      const scope = effectiveThreadScopeRef.current || activeScopeRef.current;

      setConversations((prev) =>
        prev.map((c) => {
          const matches =
            c.contactId.toLowerCase() === needle ||
            (c.groupId && c.groupId.toLowerCase() === needle) ||
            c.profileName.toLowerCase() === needle;
          return matches ? { ...c, unread: 0, unreadCount: 0, isRead: true } : c;
        })
      );

      setMessages((prev) => prev.map((m) => ({ ...m, is_read: true })));

      const wsMessageIds =
        explicitMessageIds && explicitMessageIds.length > 0
          ? explicitMessageIds
          : threadId.startsWith('ws::')
            ? threadRawRowsRef.current
                .filter((r) => !r.is_read && isValidUuid(String(r.id || '')))
                .map((r) => String(r.id))
            : undefined;

      const stored = readStoredUserProfile();
      await markChatAsRead(threadId, currentUserId || undefined, {
        scopeKey: scope.scopeKey,
        userEmail: stored?.email || null,
        messageIds: wsMessageIds,
      });
      if (!isRunningInAndroidBubbleWindow()) {
        clearNativeThreadBubble(threadId);
      }
    },
    [currentUserId]
  );

  // Open Chat Handler
  const handleOpenChat = useCallback(
    (threadId?: string) => {
      const tid = threadId || targetUser?.id;
      const scopeUid = currentUserId || resolveActiveAuthScopeId();
      removeScopedStorageItem(DISMISSED_STORAGE_BASE, scopeUid);
      setIsOpen(true);
      setIsDismissed(false);
      setViewMode(tid ? 'chat' : 'list');
      if (tid) {
        handleMarkThreadRead(tid);
      }
    },
    [targetUser?.id, currentUserId, handleMarkThreadRead]
  );

  // Expand current thread into the matching portal's InboxTerminal view and minimize the floating head
  const handleExpandToFullInbox = useCallback(() => {
    const activeTarget = targetUserRef.current;
    const scope = effectiveThreadScopeRef.current || activeScopeRef.current;
    const targetWorkspace =
      activeTarget?.senderWorkspaceType ||
      activeTarget?.workspaceType ||
      scope.workspaceType;
    const portalTab = mapWorkspaceToPortalTab(targetWorkspace);

    const openPayload = activeTarget?.id
      ? {
          profile_id: activeTarget.id,
          recipientUserId: activeTarget.recipientUserId,
          name: activeTarget.name,
          username: activeTarget.name,
          avatar_url: activeTarget.avatar_url,
          isGroup: Boolean(activeTarget.isGroup || activeTarget.id.startsWith('grp_')),
          groupId:
            activeTarget.groupId ||
            (activeTarget.id.startsWith('grp_') ? activeTarget.id : undefined),
          members: activeTarget.members,
          workspaceType: targetWorkspace,
          bandId: activeTarget.senderBandId ?? activeTarget.bandId ?? scope.bandId ?? null,
          promoterId:
            activeTarget.senderPromoterId ?? activeTarget.promoterId ?? scope.promoterId ?? null,
          senderWorkspaceType: activeTarget.senderWorkspaceType || targetWorkspace,
          senderEntityId: activeTarget.senderEntityId ?? getScopeEntityId(scope),
          recipientWorkspaceType: activeTarget.recipientWorkspaceType,
          recipientEntityId: activeTarget.recipientEntityId ?? null,
          recipientBandId: activeTarget.recipientBandId ?? null,
          recipientPromoterId: activeTarget.recipientPromoterId ?? null,
          isInternalWorkspace: activeTarget.isInternalWorkspace,
          role: activeTarget.roleBadge,
          feedTab: 'messages',
        }
      : {
          workspaceType: targetWorkspace,
          bandId: scope.bandId ?? null,
          promoterId: scope.promoterId ?? null,
          feedTab: 'messages',
        };

    // If running inside Android BubbleChatActivity, hand off directly to MainActivity
    if (isBubbleWindowMode && expandBubbleWindowToMainApp(openPayload)) {
      return;
    }

    // Immediately close and hide this floating chat head so it does not linger over the expanded inbox
    setIsOpen(false);
    setIsDismissed(true);
    const scopeUid = currentUserId || resolveActiveAuthScopeId();
    writeScopedStorageItem(DISMISSED_STORAGE_BASE, scopeUid, 'true');
    useChatStore.getState().markThreadExpanded(activeTarget?.id || null);

    useSessionStore.getState().setActiveTab(portalTab);
    if (activeTarget?.id) {
      if (portalTab === 'social') {
        useSessionStore.getState().setSocialSubTab('messages', activeTarget.id);
      }
      window.dispatchEvent(
        new CustomEvent('nexus_open_inbox_thread', { detail: openPayload })
      );
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('nexus_open_inbox_thread', { detail: openPayload })
        );
      }, 180);
    } else if (portalTab === 'social') {
      useSessionStore.getState().setSocialSubTab('messages', null);
    }
  }, [isBubbleWindowMode, currentUserId]);

  // Consume useChatStore.pendingFloatingThread, listen for legacy nexus_open_chat & auto-minimize when full Inbox opens
  useEffect(() => {
    const handleTrigger = (e: any) => {
      const detail = e.detail || {};
      const targetId =
        detail.groupId ||
        detail.profile_id ||
        detail.id ||
        detail.targetId ||
        detail.partner_id ||
        detail.user_id;

      // Deduplicate burst dual-dispatches (e.g. callers firing both legacy nexus_open_chat and useChatStore.openFloatingThread)
      const dedupeKey = `${String(targetId || 'list').toLowerCase()}::${String(
        detail.recipientWorkspaceType || detail.targetWorkspaceType || detail.workspaceType || ''
      ).toLowerCase()}`;
      const now = Date.now();
      if (
        lastTriggerRef.current.key === dedupeKey &&
        now - lastTriggerRef.current.ts < 150
      ) {
        return;
      }
      lastTriggerRef.current = { key: dedupeKey, ts: now };

      const rawName = String(
        detail.groupName ||
          detail.name ||
          detail.full_name ||
          detail.username ||
          detail.display_name ||
          'Direct Signal'
      )
        .replace(/^💬\s*Direct Message from\s+/i, '')
        .replace(/^💬\s*New Direct Message/i, '')
        .replace(/^💬\s*/i, '')
        .trim();
      const targetName = rawName || 'Direct Signal';
      const targetAvatar =
        detail.avatar_url || detail.avatar || detail.image || detail.thumbnail || null;
      const initialText = detail.message || detail.initialMessage || detail.text || '';

      const scopeUid = currentUserId || resolveActiveAuthScopeId();
      removeScopedStorageItem(DISMISSED_STORAGE_BASE, scopeUid);

      if (targetId) {
        const cleanId = String(targetId).trim();
        const isGroup = Boolean(detail.isGroup || cleanId.startsWith('grp_'));
        const wsParsed = parseWorkspaceContactId(cleanId);
        const existingConv = conversationsRef.current.find(
          (c) => c.contactId.toLowerCase() === cleanId.toLowerCase()
        );
        const scope = activeScopeRef.current;

        const senderWs: InboxWorkspaceType | undefined =
          detail.senderWorkspaceType ||
          detail.workspaceType ||
          existingConv?.workspaceType ||
          scope.workspaceType;
        const senderBandId =
          detail.senderBandId ?? detail.bandId ?? existingConv?.bandId ?? (senderWs === 'band' ? scope.bandId ?? null : null);
        const senderPromoterId =
          detail.senderPromoterId ??
          detail.promoterId ??
          existingConv?.promoterId ??
          (senderWs === 'promoter' ? scope.promoterId ?? currentUserId ?? null : null);
        const senderEntityId =
          detail.senderEntityId ??
          (senderWs === 'band'
            ? senderBandId
            : senderWs === 'promoter'
              ? senderPromoterId
              : getScopeEntityId(scope) || currentUserId || null);

        const recipientWs: InboxWorkspaceType | undefined =
          detail.recipientWorkspaceType ||
          detail.targetWorkspaceType ||
          wsParsed?.workspaceType ||
          existingConv?.targetWorkspaceType;
        const recipientEntityId =
          detail.recipientEntityId ??
          detail.targetEntityId ??
          wsParsed?.entityId ??
          existingConv?.targetEntityId ??
          null;
        const recipientBandId =
          detail.recipientBandId ??
          detail.targetBandId ??
          existingConv?.targetBandId ??
          (recipientWs === 'band' ? recipientEntityId : null);
        const recipientPromoterId =
          detail.recipientPromoterId ??
          detail.targetPromoterId ??
          existingConv?.targetPromoterId ??
          (recipientWs === 'promoter' ? recipientEntityId : null);

        setTargetUser({
          id: cleanId,
          recipientUserId:
            detail.recipientUserId ||
            wsParsed?.userId ||
            existingConv?.recipientUserId ||
            (isGroup ? undefined : cleanId),
          name: targetName,
          avatar_url: targetAvatar || existingConv?.avatarUrl || null,
          roleBadge: detail.roleBadge || detail.role || existingConv?.roleBadge,
          isGroup,
          groupId: isGroup ? detail.groupId || cleanId : undefined,
          groupName: isGroup ? detail.groupName || targetName : undefined,
          members: Array.isArray(detail.members) ? detail.members : existingConv?.members,
          workspaceType: senderWs,
          bandId: senderBandId,
          promoterId: senderPromoterId,
          senderWorkspaceType: senderWs,
          senderEntityId,
          senderBandId,
          senderPromoterId,
          recipientWorkspaceType: recipientWs,
          recipientEntityId,
          recipientBandId,
          recipientPromoterId,
          isInternalWorkspace: Boolean(
            detail.isInternalWorkspace || wsParsed || existingConv?.isInternalWorkspace
          ),
        });
        if (detail.bubbleMode === true || String(detail.bubbleMode || '') === '1') {
          setIsBubbleWindowMode(true);
        }
        setSendError(null);
        if (initialText) {
          setInputText(initialText);
        }
        setIsDismissed(false);
        setIsOpen(true);
        setViewMode('chat');
        handleMarkThreadRead(cleanId);
      } else {
        setIsDismissed(false);
        setIsOpen(true);
        setViewMode('list');
      }
    };

    const handleMinimizeOnInbox = () => {
      setIsOpen(false);
    };

    if (pendingFloatingThread) {
      handleTrigger({ detail: pendingFloatingThread });
      consumePendingFloatingThread();
    }

    window.addEventListener('nexus_open_chat' as any, handleTrigger as EventListener);
    window.addEventListener('nexus_toggle_floating_chat' as any, handleTrigger as EventListener);
    window.addEventListener('nexus_open_inbox_thread' as any, handleMinimizeOnInbox as EventListener);
    window.addEventListener('nexus_inbox_mounted' as any, handleMinimizeOnInbox as EventListener);

    return () => {
      window.removeEventListener('nexus_open_chat' as any, handleTrigger as EventListener);
      window.removeEventListener('nexus_toggle_floating_chat' as any, handleTrigger as EventListener);
      window.removeEventListener('nexus_open_inbox_thread' as any, handleMinimizeOnInbox as EventListener);
      window.removeEventListener('nexus_inbox_mounted' as any, handleMinimizeOnInbox as EventListener);
    };
  }, [currentUserId, handleMarkThreadRead, pendingFloatingThread, consumePendingFloatingThread]);

  // Helper to rebuild the active thread timeline & reactions map from raw rows
  const applyActiveThreadRows = useCallback(
    (rows: any[], target: FloatingTargetThread, scope: InboxWorkspaceScope, uid: string) => {
      const myIds = [uid];
      const stored = readStoredUserProfile();
      if (stored?.id && stored.id !== uid) myIds.push(String(stored.id));

      const isGrp = Boolean(target.isGroup || target.id.startsWith('grp_'));
      const timelineOpts = isGrp
        ? { groupId: target.groupId || target.id, myIds, scope }
        : { contactId: target.id, myIds, scope };

      const hydrated = buildThreadTimeline(rows, timelineOpts);
      const persistedReactions = extractPersistedReactions(rows, timelineOpts);

      setMessages(hydrated);
      setReactionsMap(persistedReactions);

      // Hydrate group members if discovered from history envelopes
      if (isGrp && (!target.members || target.members.length === 0)) {
        const latestWithMembers = [...hydrated].reverse().find((m) => m.group?.members?.length);
        if (latestWithMembers?.group?.members) {
          setTargetUser((prev) =>
            prev && prev.id === target.id
              ? {
                  ...prev,
                  members: latestWithMembers.group!.members,
                  groupName: latestWithMembers.group!.groupName || prev.groupName,
                  name: latestWithMembers.group!.groupName || prev.name,
                }
              : prev
          );
        }
      }
    },
    []
  );

  // Global Realtime listener for INSERT, UPDATE, and DELETE on shared channel
  useEffect(() => {
    const supabase = getSupabase();
    if (!currentUserId || !supabase) return;

    const unsubscribe = subscribeToUserNexusChats(
      currentUserId,
      async (payload) => {
        const eventType = payload?.eventType;
        const scope = activeScopeRef.current;

        // 1. Handle DELETE live
        if (eventType === 'DELETE') {
          const deletedId = payload?.old?.id;
          if (!deletedId) return;
          rawRowsRef.current = rawRowsRef.current.filter((r) => String(r.id) !== String(deletedId));
          threadRawRowsRef.current = threadRawRowsRef.current.filter(
            (r) => String(r.id) !== String(deletedId)
          );
          rebuildConversationsFromRows(rawRowsRef.current, scope, currentUserId);
          if (targetUserRef.current) {
            applyActiveThreadRows(
              threadRawRowsRef.current,
              targetUserRef.current,
              effectiveThreadScopeRef.current || scope,
              currentUserId
            );
          }
          return;
        }

        const row = payload?.new as any;
        if (!row) return;

        // 2. Handle UPDATE live (e.g., remote read receipt synced from InboxTerminal or another device)
        if (eventType === 'UPDATE') {
          const idx = rawRowsRef.current.findIndex((r) => String(r.id) === String(row.id));
          if (idx >= 0) {
            rawRowsRef.current = rawRowsRef.current.map((r) =>
              String(r.id) === String(row.id) ? { ...r, ...row } : r
            );
            rebuildConversationsFromRows(rawRowsRef.current, scope, currentUserId);
          }
          if (threadRawRowsRef.current.some((r) => String(r.id) === String(row.id))) {
            threadRawRowsRef.current = threadRawRowsRef.current.map((r) =>
              String(r.id) === String(row.id) ? { ...r, ...row } : r
            );
            if (targetUserRef.current) {
              applyActiveThreadRows(
                threadRawRowsRef.current,
                targetUserRef.current,
                effectiveThreadScopeRef.current || scope,
                currentUserId
              );
            }
          }
          return;
        }

        // 3. Handle INSERT live
        if (eventType && eventType !== 'INSERT') return;

        const senderLower = String(row.sender_id || '').toLowerCase();
        const receiverLower = String(row.receiver_id || row.recipient_id || '').toLowerCase();
        const myLower = currentUserId.toLowerCase();
        const involvesMe = senderLower === myLower || receiverLower === myLower;
        if (!involvesMe) return;

        const parsed = parseChatMessagePayload(row);
        const endpoints = resolveRowWorkspaceEndpoints(row, parsed);
        const isSelfCrossWs = endpoints.isSameUserCrossWorkspace;
        const matchesCurrentScope = doesRowMatchInboxScope(row, scope);

        // Merge into shared raw rows cache
        if (!rawRowsRef.current.some((r) => String(r.id) === String(row.id))) {
          rawRowsRef.current = [row, ...rawRowsRef.current].slice(0, 120);
        }

        const isOutboundForScope = isMessageOutboundForScope(
          row,
          parsed,
          new Set([myLower]),
          scope
        );

        // Resolve sender profile from cache first (only fall back to DB if completely unknown)
        const lookup = buildDirectoryProfileLookup(profileCacheRef.current);
        let senderProfile =
          lookup.get(String(row.sender_id || '')) || lookup.get(senderLower) || null;
        if (!senderProfile && isValidUuid(row.sender_id) && !isEgressCircuitBreakerActive()) {
          try {
            const { data: sp } = await supabase
              .from('profiles')
              .select('id, full_name, console_handle, avatar_url, account_type')
              .eq('id', row.sender_id)
              .maybeSingle();
            if (sp?.id) {
              senderProfile = sp;
              profileCacheRef.current.set(String(sp.id), sp);
              profileCacheRef.current.set(String(sp.id).toLowerCase(), sp);
            }
          } catch {
            // ignore profile lookup error
          }
        }

        // Check if this INSERT belongs to the currently open chat thread
        const activeTarget = targetUserRef.current;
        const activeThreadScope = effectiveThreadScopeRef.current || scope;
        const belongsToOpenThread = (() => {
          if (!activeTarget) return false;
          if (!doesRowMatchInboxScope(row, activeThreadScope)) return false;
          if (activeTarget.isGroup || activeTarget.id.startsWith('grp_')) {
            return Boolean(parsed.group && parsed.group.groupId === (activeTarget.groupId || activeTarget.id));
          }
          if (parsed.group) return false;
          const wsTarget = parseWorkspaceContactId(activeTarget.id);
          if (wsTarget) {
            if (!endpoints.hasDualEndpoints || !endpoints.sender || !endpoints.recipient) return false;
            const sentToTarget =
              doesEndpointMatchScope(endpoints.sender, activeThreadScope) &&
              endpoints.recipient.scopeKey.toLowerCase() === wsTarget.scopeKey.toLowerCase();
            const receivedFromTarget =
              doesEndpointMatchScope(endpoints.recipient, activeThreadScope) &&
              endpoints.sender.scopeKey.toLowerCase() === wsTarget.scopeKey.toLowerCase();
            return sentToTarget || receivedFromTarget;
          }
          if (isSelfCrossWs) return false;
          const partnerLower = activeTarget.id.toLowerCase();
          return senderLower === partnerLower || receiverLower === partnerLower;
        })();

        if (belongsToOpenThread && activeTarget) {
          const isActivelyViewing = isOpenRef.current && viewModeRef.current === 'chat';
          const rowForThread =
            isActivelyViewing && !isOutboundForScope && !parsed.reactionUpdate
              ? { ...row, is_read: true }
              : row;

          if (!threadRawRowsRef.current.some((r) => String(r.id) === String(row.id))) {
            threadRawRowsRef.current = [...threadRawRowsRef.current, rowForThread];
          }
          applyActiveThreadRows(
            threadRawRowsRef.current,
            activeTarget,
            activeThreadScope,
            currentUserId
          );

          if (isActivelyViewing && !isOutboundForScope && !parsed.reactionUpdate) {
            rawRowsRef.current = rawRowsRef.current.map((r) =>
              String(r.id) === String(row.id) ? { ...r, is_read: true } : r
            );
            handleMarkThreadRead(
              activeTarget.id,
              row.id ? [String(row.id)] : undefined
            );
          }
        }

        // Reaction envelopes never bump unread badges or auto-pop the bubble
        if (parsed.reactionUpdate) {
          return;
        }

        // Re-aggregate conversations purely from rawRowsRef so unread counts stay exact
        if (matchesCurrentScope) {
          const updatedConvs = rebuildConversationsFromRows(
            rawRowsRef.current,
            scope,
            currentUserId
          );

          const isIncomingForThisScope = !isOutboundForScope;
          if (isIncomingForThisScope) {
            const explicitlyDismissed =
              readScopedStorageItem(DISMISSED_STORAGE_BASE, currentUserId) === 'true';
            if (!explicitlyDismissed) {
              setIsDismissed(false);
            }

            if (!isOpenRef.current || !targetUserRef.current) {
              // Preserve full workspace & group metadata when auto-targeting incoming thread
              const incomingContactId = parsed.group
                ? parsed.group.groupId
                : isSelfCrossWs && endpoints.sender
                  ? buildWorkspaceContactId(
                      endpoints.sender.workspaceType,
                      endpoints.sender.entityId,
                      String(row.sender_id)
                    )
                  : String(row.sender_id);

              const matchedConv = updatedConvs.find(
                (c) => c.contactId.toLowerCase() === incomingContactId.toLowerCase()
              );
              if (matchedConv) {
                setTargetUser(conversationToTarget(matchedConv, scope));
              } else {
                const displayName = parsed.group
                  ? parsed.group.groupName || 'Group Chat'
                  : resolveInboxDisplayName(senderProfile, parsed.senderName, row.sender_id);
                setTargetUser({
                  id: incomingContactId,
                  recipientUserId: parsed.group ? undefined : String(row.sender_id),
                  name: displayName,
                  avatar_url: parsed.senderAvatar || senderProfile?.avatar_url || null,
                  isGroup: Boolean(parsed.group),
                  groupId: parsed.group?.groupId,
                  groupName: parsed.group?.groupName,
                  members: parsed.group?.members,
                  workspaceType: scope.workspaceType,
                  bandId: scope.bandId ?? null,
                  promoterId: scope.promoterId ?? null,
                  senderWorkspaceType: scope.workspaceType,
                  senderEntityId: getScopeEntityId(scope) || currentUserId,
                  senderBandId: scope.workspaceType === 'band' ? scope.bandId ?? null : null,
                  senderPromoterId: scope.workspaceType === 'promoter' ? scope.promoterId ?? currentUserId : null,
                  recipientWorkspaceType: endpoints.sender?.workspaceType,
                  recipientEntityId: endpoints.sender?.entityId ?? null,
                  recipientBandId:
                    endpoints.sender?.workspaceType === 'band' ? endpoints.sender.entityId : null,
                  recipientPromoterId:
                    endpoints.sender?.workspaceType === 'promoter' ? endpoints.sender.entityId : null,
                  isInternalWorkspace: isSelfCrossWs,
                });
              }
            }
          }
        }
      },
      '*'
    );

    return () => {
      unsubscribe();
    };
  }, [
    currentUserId,
    handleMarkThreadRead,
    rebuildConversationsFromRows,
    applyActiveThreadRows,
    conversationToTarget,
  ]);

  // Fetch conversation history when targetUser changes (supports 1:1 UUID, grp_*, and ws::* cross-workspace threads)
  useEffect(() => {
    if (!targetUser?.id || !currentUserId) return;
    let cancelled = false;

    const target = targetUser;
    const scope = effectiveThreadScope;
    const isGrp = Boolean(target.isGroup || target.id.startsWith('grp_'));

    // Immediately show any matching rows already in memory so switching threads feels instant
    if (rawRowsRef.current.length > 0) {
      threadRawRowsRef.current = rawRowsRef.current;
      applyActiveThreadRows(rawRowsRef.current, target, scope, currentUserId);
    }

    const fetchSupabaseHistory = async () => {
      const supabase = getSupabase();
      if (!supabase || !isValidUuid(currentUserId)) return;

      let remoteRows: any[] = [];
      try {
        if (isGrp) {
          const safeGroupId = String(target.groupId || target.id).replace(/[%_\\"']/g, '');
          if (safeGroupId) {
            const { data, error } = await supabase
              .from('nexus_chats')
              .select(NEXUS_CHAT_LIST_COLUMNS)
              .ilike('message', `%"groupId":"${safeGroupId}"%`)
              .or(
                `sender_id.eq.${currentUserId},receiver_id.eq.${currentUserId},recipient_id.eq.${currentUserId}`
              )
              .order('created_at', { ascending: false })
              .limit(80);
            if (!error && Array.isArray(data)) {
              remoteRows = data;
            }
          }
        } else {
          const directPartnerUid =
            target.recipientUserId || extractDirectUserId(target.id);
          if (isValidUuid(directPartnerUid)) {
            const { data, error } = await supabase
              .from('nexus_chats')
              .select(NEXUS_CHAT_LIST_COLUMNS)
              .or(
                `and(sender_id.eq.${currentUserId},receiver_id.eq.${directPartnerUid}),and(sender_id.eq.${directPartnerUid},receiver_id.eq.${currentUserId}),and(sender_id.eq.${currentUserId},recipient_id.eq.${directPartnerUid}),and(sender_id.eq.${directPartnerUid},recipient_id.eq.${currentUserId})`
              )
              .order('created_at', { ascending: false })
              .limit(80);
            if (!error && Array.isArray(data)) {
              remoteRows = data;
            }
          }
        }
      } catch (err) {
        console.warn('[FloatingChatHead] History fetch warning:', err);
      }

      if (cancelled) return;

      // Merge fetched rows with any in-memory rows (deduped by id)
      const mergedMap = new Map<string, any>();
      [...rawRowsRef.current, ...remoteRows].forEach((r) => {
        if (r?.id) mergedMap.set(String(r.id), r);
      });
      const mergedRows = Array.from(mergedMap.values());
      threadRawRowsRef.current = mergedRows;
      applyActiveThreadRows(mergedRows, target, scope, currentUserId);
    };

    fetchSupabaseHistory();

    return () => {
      cancelled = true;
    };
  }, [targetUser, currentUserId, effectiveThreadScope, applyActiveThreadRows]);

  // Core send dispatcher (shared by quick text input and interactive TourOfferCard accept/counter)
  const dispatchMessage = useCallback(
    async (opts: { text: string; offerCard?: OfferCardPayload }) => {
      const target = targetUserRef.current;
      if (sendingRef.current || !target?.id) return false;
      const text = String(opts.text || '').trim();
      if (!text && !opts.offerCard) return false;

      if (text.includes('data:image/') || text.includes('data:audio/')) {
        setSendError('Inline media payloads are not supported here.');
        return false;
      }

      sendingRef.current = true;
      setIsSending(true);
      setSendError(null);

      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const scope = effectiveThreadScopeRef.current || activeScopeRef.current;
      const storedProfile = readStoredUserProfile();
      const senderId = currentUserId || (await getEffectiveSenderId());
      const currentUserEmail = String(storedProfile?.email || '').toLowerCase().trim();
      const senderDisplayName = resolveInboxDisplayName(storedProfile, null, senderId);
      const senderAvatar = storedProfile?.avatar_url || storedProfile?.avatar || undefined;

      const isGrp = Boolean(target.isGroup || target.id.startsWith('grp_'));

      // Optimistic bubble append
      const optimisticMsg: HydratedThreadMessage = {
        id: tempId,
        sender_id: senderId,
        receiver_id: target.recipientUserId || extractDirectUserId(target.id),
        created_at: nowIso,
        is_read: true,
        textContent: text,
        offerCard: opts.offerCard,
        senderName: senderDisplayName,
        senderAvatar,
        workspaceType: scope.workspaceType,
        bandId: scope.bandId ?? null,
        senderWorkspaceType: scope.workspaceType,
        senderEntityId: getScopeEntityId(scope) || senderId,
        senderBandId: scope.workspaceType === 'band' ? scope.bandId ?? null : null,
        senderPromoterId:
          scope.workspaceType === 'promoter' ? scope.promoterId ?? senderId : null,
        recipientWorkspaceType: target.recipientWorkspaceType,
        recipientEntityId: target.recipientEntityId ?? null,
        recipientBandId: target.recipientBandId ?? null,
        recipientPromoterId: target.recipientPromoterId ?? null,
        deliveryStatus: 'sending',
        isSystemEvent: false,
        raw: {
          id: tempId,
          sender_id: senderId,
          receiver_id: target.recipientUserId || extractDirectUserId(target.id),
          created_at: nowIso,
          is_read: true,
        },
      };
      setMessages((prev) => [...prev, optimisticMsg]);

      try {
        const supabase = getSupabase();

        // GROUP THREAD SEND PATH ([[NX_GROUP_V1]] -> /api/social/group-dm with Supabase fallback)
        if (isGrp) {
          const groupId = target.groupId || target.id;
          const groupName = target.groupName || target.name || 'Group Thread';
          const members: GroupMember[] =
            target.members && target.members.length > 0
              ? target.members
              : conversationsRef.current.find((c) => c.contactId === groupId)?.members || [];

          const recipientIds = Array.from(
            new Set(
              members
                .map((m) => String(m.id || '').trim())
                .filter((id) => Boolean(id) && id.toLowerCase() !== senderId.toLowerCase())
            )
          );

          if (recipientIds.length === 0) {
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
            setSendError('No group recipients found for this thread.');
            return false;
          }

          const clientMsgId = createClientMsgId();
          const encodedGroupPayload = encodeGroupMessagePayload({
            v: 1,
            groupId,
            groupName,
            members,
            msgId: clientMsgId,
            senderName: senderDisplayName,
            senderAvatar,
            text,
            offerCard: opts.offerCard,
            workspaceType: scope.workspaceType,
            bandId: scope.bandId ?? null,
            promoterId: scope.promoterId ?? null,
          });

          let delivered = false;
          let persistedId: string | null = null;
          let deliveryError = '';

          try {
            const accessToken = await getSupabaseAccessToken();
            if (accessToken) {
              const apiRes = await authFetch('/api/social/group-dm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  groupId,
                  groupName,
                  recipientIds,
                  encodedPayload: encodedGroupPayload,
                  previewText: text || (opts.offerCard ? `📋 ${opts.offerCard.title}` : 'New group message'),
                  senderId,
                  senderName: senderDisplayName,
                  workspaceType: scope.workspaceType,
                  bandId: scope.bandId ?? null,
                  promoterId: scope.promoterId ?? null,
                }),
              });
              if (apiRes.ok) {
                const json = await apiRes.json().catch(() => null);
                persistedId = json?.messages?.[0]?.id ? String(json.messages[0].id) : null;
                delivered = true;
              } else {
                const errJson = await apiRes.json().catch(() => null);
                deliveryError = errJson?.error || `Server error (${apiRes.status})`;
              }
            }
          } catch (err: any) {
            deliveryError = err?.message || 'Network error';
          }

          if (!delivered && supabase) {
            try {
              const {
                data: { session: liveGrpSession },
              } = await supabase.auth.getSession();
              const liveGrpUid = liveGrpSession?.user?.id || null;
              if (!liveGrpUid) {
                deliveryError =
                  'Active Supabase auth session required to send messages. Please sign out and sign back in.';
              } else {
                const fanoutRows = recipientIds.map((rid) => ({
                  sender_id: liveGrpUid,
                  receiver_id: rid,
                  recipient_id: rid,
                  message: encodedGroupPayload,
                  content: encodedGroupPayload,
                  is_read: false,
                  created_at: nowIso,
                }));
                const { data: insertedRows, error: fanErr } = await supabase
                  .from('nexus_chats')
                  .insert(fanoutRows)
                  .select('id');
                if (fanErr) {
                  deliveryError = fanErr.message || deliveryError;
                } else {
                  delivered = true;
                  persistedId = insertedRows?.[0]?.id ? String(insertedRows[0].id) : null;
                }
              }
            } catch (err: any) {
              deliveryError = err?.message || deliveryError;
            }
          }

          if (!delivered) {
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
            setSendError(deliveryError || 'Group message failed to send.');
            return false;
          }

          if (persistedId) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempId ? { ...m, id: persistedId!, deliveryStatus: 'sent' } : m
              )
            );
          } else {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: 'sent' } : m))
            );
          }

          invalidateSupabaseQueryCache('nexus_chats:user:');
          useChatStore.getState().notifyChatsUpdated('floating_chat_send');
          return true;
        }

        // 1:1 & CROSS-WORKSPACE DM SEND PATH
        const wsParsed = parseWorkspaceContactId(target.id);
        let resolvedRecipientId =
          target.recipientUserId || wsParsed?.userId || extractDirectUserId(target.id);
        let recipientEmail = resolvedRecipientId.includes('@')
          ? resolvedRecipientId.toLowerCase().trim()
          : '';

        if (supabase && resolvedRecipientId && !isValidUuid(resolvedRecipientId)) {
          try {
            let recipientProfile: { id?: string; email?: string } | null = null;
            if (resolvedRecipientId.includes('@')) {
              const { data } = await supabase
                .from('profiles')
                .select('id, email')
                .eq('email', resolvedRecipientId.toLowerCase())
                .maybeSingle();
              recipientProfile = data;
            } else {
              const safeHandle = resolvedRecipientId.replace(/[,().%_*\\'"`]/g, '').trim();
              if (safeHandle) {
                const { data } = await supabase
                  .from('profiles')
                  .select('id, email')
                  .eq('console_handle', safeHandle)
                  .maybeSingle();
                recipientProfile = data;
              }
            }
            if (recipientProfile?.id) resolvedRecipientId = recipientProfile.id;
            if (recipientProfile?.email) {
              recipientEmail = recipientProfile.email.toLowerCase().trim();
            }
          } catch {
            // keep existing resolvedRecipientId
          }
        }

        const resolvedWorkspaceType: InboxWorkspaceType =
          target.senderWorkspaceType || target.workspaceType || scope.workspaceType;
        const resolvedBandId =
          resolvedWorkspaceType === 'band'
            ? target.senderBandId ?? target.bandId ?? scope.bandId ?? null
            : null;
        const resolvedPromoterId =
          resolvedWorkspaceType === 'promoter'
            ? target.senderPromoterId ?? target.promoterId ?? scope.promoterId ?? senderId
            : null;
        const resolvedSenderEntityId =
          target.senderEntityId ??
          (resolvedWorkspaceType === 'band'
            ? resolvedBandId
            : resolvedWorkspaceType === 'promoter'
              ? resolvedPromoterId || senderId
              : senderId);

        const resolvedRecipientWorkspaceType: InboxWorkspaceType | undefined =
          target.recipientWorkspaceType || wsParsed?.workspaceType;
        const resolvedRecipientEntityId =
          target.recipientEntityId ??
          wsParsed?.entityId ??
          (resolvedRecipientWorkspaceType === 'band'
            ? target.recipientBandId ?? null
            : resolvedRecipientWorkspaceType === 'promoter'
              ? target.recipientPromoterId ?? resolvedRecipientId
              : resolvedRecipientWorkspaceType
                ? resolvedRecipientId
                : null);
        const resolvedRecipientBandId =
          target.recipientBandId ??
          (resolvedRecipientWorkspaceType === 'band' ? resolvedRecipientEntityId : null);
        const resolvedRecipientPromoterId =
          target.recipientPromoterId ??
          (resolvedRecipientWorkspaceType === 'promoter' ? resolvedRecipientEntityId : null);
        const hasRecipientScope = Boolean(
          resolvedRecipientWorkspaceType ||
            resolvedRecipientEntityId ||
            resolvedRecipientBandId ||
            resolvedRecipientPromoterId
        );

        const isSameUser =
          Boolean(resolvedRecipientId && senderId) &&
          resolvedRecipientId.toLowerCase() === senderId.toLowerCase();
        const validPushEmail =
          recipientEmail && !recipientEmail.endsWith('@nexus.network')
            ? recipientEmail
            : undefined;

        // If carrying an interactive offerCard response, encode as [[NX_RICH_V1]] so server enriches & preserves it
        const outboundMessageStr = opts.offerCard
          ? encodeRichMessagePayload({
              v: 1,
              text,
              offerCard: opts.offerCard,
              workspaceType: resolvedWorkspaceType,
              bandId: resolvedBandId,
              promoterId: resolvedPromoterId,
              senderName: senderDisplayName,
              senderAvatar,
              senderWorkspaceType: resolvedWorkspaceType,
              senderEntityId: resolvedSenderEntityId,
              senderBandId: resolvedBandId,
              senderPromoterId: resolvedPromoterId,
              recipientWorkspaceType: resolvedRecipientWorkspaceType,
              recipientEntityId: resolvedRecipientEntityId,
              recipientBandId: resolvedRecipientBandId,
              recipientPromoterId: resolvedRecipientPromoterId,
              recipientName: target.name || undefined,
              recipientAvatar: target.avatar_url || undefined,
            })
          : text;

        let serverDispatched = false;
        let persistedMsgId: string | null = null;
        let deliveryError = '';

        if (resolvedRecipientId && (!isSameUser || hasRecipientScope)) {
          try {
            const accessToken = await getSupabaseAccessToken();
            if (accessToken) {
              const apiRes = await authFetch('/api/social/dm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  recipientId: resolvedRecipientId,
                  recipientEmail: validPushEmail,
                  message: outboundMessageStr,
                  senderId,
                  senderName: senderDisplayName,
                  senderAvatar,
                  workspaceType: resolvedWorkspaceType,
                  bandId: resolvedBandId,
                  promoterId: resolvedPromoterId,
                  senderWorkspaceType: resolvedWorkspaceType,
                  senderEntityId: resolvedSenderEntityId,
                  senderBandId: resolvedBandId,
                  senderPromoterId: resolvedPromoterId,
                  recipientWorkspaceType: resolvedRecipientWorkspaceType,
                  recipientEntityId: resolvedRecipientEntityId,
                  recipientBandId: resolvedRecipientBandId,
                  recipientPromoterId: resolvedRecipientPromoterId,
                  recipientName: target.name || undefined,
                  recipientAvatar: target.avatar_url || undefined,
                }),
              });
              if (apiRes.ok) {
                const apiJson = await apiRes.json().catch(() => null);
                persistedMsgId = apiJson?.message?.id ? String(apiJson.message.id) : null;
                serverDispatched = true;
              } else {
                const errJson = await apiRes.json().catch(() => null);
                deliveryError = errJson?.error || `Server error (${apiRes.status})`;
              }
            }
          } catch (apiErr: any) {
            deliveryError = apiErr?.message || 'Network error';
          }
        }

        let delivered = serverDispatched;
        if (!serverDispatched && supabase) {
          try {
            const shouldEncodeScope =
              !outboundMessageStr.startsWith(RICH_PREFIX) &&
              !outboundMessageStr.startsWith(GROUP_PREFIX) &&
              Boolean(
                resolvedBandId ||
                  resolvedPromoterId ||
                  hasRecipientScope ||
                  resolvedWorkspaceType !== 'personal'
              );
            const dbMessagePayload = shouldEncodeScope
              ? encodeRichMessagePayload({
                  v: 1,
                  text: outboundMessageStr,
                  workspaceType: resolvedWorkspaceType,
                  bandId: resolvedBandId,
                  promoterId: resolvedPromoterId,
                  senderName: senderDisplayName,
                  senderAvatar,
                  senderWorkspaceType: resolvedWorkspaceType,
                  senderEntityId: resolvedSenderEntityId,
                  senderBandId: resolvedBandId,
                  senderPromoterId: resolvedPromoterId,
                  recipientWorkspaceType: resolvedRecipientWorkspaceType,
                  recipientEntityId: resolvedRecipientEntityId,
                  recipientBandId: resolvedRecipientBandId,
                  recipientPromoterId: resolvedRecipientPromoterId,
                  recipientName: target.name || undefined,
                  recipientAvatar: target.avatar_url || undefined,
                })
              : outboundMessageStr;

            const {
              data: { session: liveDmSession },
            } = await supabase.auth.getSession();
            const liveDmUid = liveDmSession?.user?.id || null;

            if (!liveDmUid) {
              deliveryError =
                'Active Supabase auth session required to send messages. Please sign out and sign back in.';
            } else {
              const { data: insertedRow, error: insertErr } = await supabase
                .from('nexus_chats')
                .insert([
                  {
                    sender_id: liveDmUid,
                    receiver_id: resolvedRecipientId,
                    recipient_id: resolvedRecipientId,
                    message: dbMessagePayload,
                    content: dbMessagePayload,
                    is_read: false,
                  },
                ])
                .select('id')
                .single();

              if (insertErr) {
                deliveryError = insertErr.message || deliveryError || 'Failed to save message.';
              } else {
                delivered = true;
                persistedMsgId = insertedRow?.id ? String(insertedRow.id) : null;

              const receiverUUID = resolvedRecipientId && extractUUID(resolvedRecipientId);
              if (receiverUUID && !isSameUser) {
                const newNotifId =
                  typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : '00000000-0000-0000-0000-000000000000';
                await supabase.from('nexus_notifications').insert([
                  {
                    id: newNotifId,
                    user_id: receiverUUID,
                    actor_id: extractUUID(liveDmUid) || null,
                    title: '💬 NEW MESSAGE',
                    message: `New message from ${senderDisplayName}: "${text.substring(0, 60)}"`,
                    category: 'CHAT',
                    type: 'chat_message',
                    is_read: false,
                    created_at: new Date().toISOString(),
                  },
                ]);
              }
              }
            }
          } catch (err: any) {
            deliveryError = err?.message || deliveryError || 'Failed to send message.';
          }
        }

        if (!delivered) {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          setSendError(deliveryError || 'Message failed to send. Please try again.');
          return false;
        }

        if (persistedMsgId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId ? { ...m, id: persistedMsgId!, deliveryStatus: 'sent' } : m
            )
          );
        } else {
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: 'sent' } : m))
          );
        }

        if (!serverDispatched && resolvedRecipientId && !isSameUser) {
          pushManager
            .sendPushToServer({
              userId: resolvedRecipientId,
              userEmail: validPushEmail,
              excludeUserId: senderId,
              excludeUserEmail: currentUserEmail || undefined,
              title: `💬 Direct Message from ${senderDisplayName}`,
              body: text.substring(0, 120),
              category: 'direct_messages',
              targetTab: 'messages',
              priority: 'P1',
              tag: `nexus-dm-${senderId}`,
              data: {
                type: 'dm',
                messageId: persistedMsgId || '',
                senderId,
                senderName: senderDisplayName,
                workspaceType: resolvedWorkspaceType,
                bandId: resolvedBandId || '',
                promoterId: resolvedPromoterId || '',
              },
            })
            .catch((pErr) => console.warn('[FloatingChatHead] Push send notice:', pErr));
        }

        invalidateSupabaseQueryCache('nexus_chats:user:');
        useChatStore.getState().notifyChatsUpdated('floating_chat_send');
        return true;
      } finally {
        sendingRef.current = false;
        setIsSending(false);
      }
    },
    [currentUserId, getEffectiveSenderId]
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSending) return;
    const textToSend = inputText.trim();
    setInputText('');
    const ok = await dispatchMessage({ text: textToSend });
    if (!ok) {
      setInputText((curr) => (curr ? curr : textToSend));
    }
  };

  // Interactive TourOfferCard handlers matching InboxTerminal
  const handleAcceptOffer = useCallback(
    async (card: OfferCardPayload) => {
      const storedProfile = readStoredUserProfile();
      const responder = resolveInboxDisplayName(storedProfile, null, currentUserId);
      const scope = effectiveThreadScopeRef.current || activeScopeRef.current;
      writePersistedOfferStatus(
        card.id,
        { status: 'accepted', guarantee: card.guarantee, respondedBy: responder },
        scope.scopeKey
      );
      await dispatchMessage({
        text: `Accepted tour offer: ${card.title}${card.guarantee ? ` (${card.guarantee})` : ''}`,
        offerCard: {
          id: createClientMsgId(),
          type: 'offer_response',
          targetOfferId: card.id,
          title: card.title,
          venue: card.venue,
          city: card.city,
          date: card.date,
          guarantee: card.guarantee,
          status: 'accepted',
          respondedBy: responder,
        },
      });
    },
    [currentUserId, dispatchMessage]
  );

  const handleCounterOffer = useCallback(
    async (card: OfferCardPayload, counterGuarantee: string, note: string) => {
      const storedProfile = readStoredUserProfile();
      const responder = resolveInboxDisplayName(storedProfile, null, currentUserId);
      const scope = effectiveThreadScopeRef.current || activeScopeRef.current;
      writePersistedOfferStatus(
        card.id,
        {
          status: 'countered',
          guarantee: counterGuarantee || card.guarantee,
          respondedBy: responder,
        },
        scope.scopeKey
      );
      await dispatchMessage({
        text: `Counter offer on ${card.title}: ${counterGuarantee || card.guarantee || 'Revised terms'}${note ? ` — ${note}` : ''}`,
        offerCard: {
          id: createClientMsgId(),
          type: 'offer_response',
          targetOfferId: card.id,
          title: card.title,
          venue: card.venue,
          city: card.city,
          date: card.date,
          guarantee: counterGuarantee || card.guarantee,
          terms: note || card.terms,
          status: 'countered',
          respondedBy: responder,
        },
      });
    },
    [currentUserId, dispatchMessage]
  );

  const handleViewShowFromCard = useCallback((card: OfferCardPayload) => {
    setIsOpen(false);
    window.dispatchEvent(new CustomEvent('nexus_navigate_tab', { detail: 'social' }));
    if (card.showId) {
      window.dispatchEvent(
        new CustomEvent('nexus_open_show_details', {
          detail: { showId: card.showId, title: card.title },
        })
      );
    }
  }, []);

  // Filter conversations for the thread picker
  const filteredConversations = useMemo(
    () =>
      conversations.filter(
        (c) =>
          c.profileName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (c.lastMessage && c.lastMessage.toLowerCase().includes(searchQuery.toLowerCase()))
      ),
    [conversations, searchQuery]
  );

  const safeTargetAvatar = sanitizeSafeExternalUrl(targetUser?.avatar_url);

  if (isDismissed) {
    return null;
  }

  // Hide any minimized chat head whose threadId matches the active full-inbox thread
  if (!isOpen && doesChatHeadMatchActiveInboxThread(activeInboxThreadId, targetUser)) {
    return null;
  }

  // COLLAPSED / MOVEABLE CHAT HEAD BUBBLE (below modal overlays z-[10040+])
  if (!isOpen) {
    return (
      <>
        <div
          className="fixed z-[9980] flex items-center select-none"
          style={{
            left: `${position.x}px`,
            top: `${position.y}px`,
            touchAction: 'none',
          }}
        >
          <div className="relative group">
            {/* Tap-accessible dismiss control */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDismissChatHead();
              }}
              className="absolute -top-2 -left-2 z-30 w-6 h-6 rounded-full bg-zinc-950 border border-zinc-600 text-zinc-200 hover:text-white hover:bg-red-600 hover:border-red-500 flex items-center justify-center transition-all shadow-lg cursor-pointer opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
              title="Dismiss Chat Head"
              aria-label="Dismiss chat bubble"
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
              title={targetUser ? `Open Chat with ${targetUser.name}` : 'Open Direct Messages'}
            >
              {targetUser?.isGroup ? (
                <div className="w-full h-full rounded-full bg-orange-500/20 flex items-center justify-center text-orange-400 pointer-events-none">
                  <Users className="w-6 h-6" />
                </div>
              ) : safeTargetAvatar && !avatarLoadError ? (
                <img
                  src={safeTargetAvatar}
                  alt={targetUser?.name || 'Chat'}
                  className="w-full h-full rounded-full object-cover pointer-events-none"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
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
                  targetUser && !targetUser.isGroup
                    ? targetFormatted.dotClass
                    : totalUnreadCount > 0
                      ? 'bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)] animate-pulse'
                      : 'bg-emerald-500/80 ring-1 ring-emerald-950'
                }`}
                title={targetUser && !targetUser.isGroup ? targetFormatted.text : 'Direct Messages'}
              />
            </div>
          </div>
        </div>

        {/* Drag-to-Dismiss Drop Target at bottom center */}
        {isDragging && (
          <div className="fixed inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-[9975] pointer-events-none flex flex-col justify-end items-center">
            <div
              className={`w-16 h-16 rounded-full flex flex-col items-center justify-center transition-all duration-200 border ${
                isOverDismiss
                  ? 'bg-red-600 border-red-400 scale-125 text-white shadow-[0_0_35px_rgba(239,68,68,0.9)]'
                  : 'bg-zinc-900/90 border-zinc-700 text-zinc-400 scale-100 backdrop-blur-md shadow-2xl'
              }`}
            >
              <X size={24} className="stroke-[3]" />
              <span className="text-[8px] font-mono font-bold uppercase tracking-wider mt-0.5">
                Dismiss
              </span>
            </div>
          </div>
        )}
      </>
    );
  }

  // EXPANDED FLOATING CHAT PANE (full-bleed inside Android BubbleChatActivity)
  return (
    <div
      className={
        isBubbleWindowMode
          ? 'fixed inset-0 z-[10090] w-full h-full bg-[#090a0f] flex flex-col overflow-hidden text-white'
          : 'fixed z-[9980] bottom-[max(5.5rem,env(safe-area-inset-bottom))] right-4 sm:bottom-6 sm:right-6 w-[calc(100vw-32px)] sm:w-[380px] h-[500px] max-h-[82dvh] bg-[#0c0a0e] border border-orange-500/40 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden text-white animate-in fade-in zoom-in-95 duration-200'
      }
      style={
        !isBubbleWindowMode && keyboardOffsetPx > 0
          ? {
              bottom: `${keyboardOffsetPx + 8}px`,
              maxHeight: `calc(100dvh - ${keyboardOffsetPx + 24}px)`,
            }
          : undefined
      }
    >
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-3.5 py-3 bg-zinc-950/90 border-b border-orange-500/30 backdrop-blur-md">
        <div className="flex items-center gap-2.5 min-w-0">
          {viewMode === 'chat' && (
            <button
              type="button"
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
                {targetUser.isGroup ? (
                  <div className="w-full h-full flex items-center justify-center text-orange-400">
                    <Users size={15} />
                  </div>
                ) : safeTargetAvatar ? (
                  <img
                    src={safeTargetAvatar}
                    alt={targetUser.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-orange-400 font-mono text-xs font-bold">
                    {targetUser.name.substring(0, 2).toUpperCase()}
                  </div>
                )}
                {!targetUser.isGroup && (
                  <span
                    className={`absolute bottom-0 right-0 w-2 h-2 rounded-full ring-1 ring-black ${targetFormatted.dotClass}`}
                  />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h4 className="font-mono font-bold text-xs sm:text-sm text-white truncate">
                    {targetUser.name}
                  </h4>
                  {(targetUser.isInternalWorkspace || targetUser.recipientWorkspaceType) && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[8px] font-mono font-bold uppercase text-amber-400 shrink-0">
                      {formatWorkspaceRoleBadge(targetUser.recipientWorkspaceType)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {targetUser.isGroup ? (
                    <span className="text-[10px] font-mono font-bold tracking-wider uppercase text-zinc-400">
                      GROUP • {Math.max(2, targetUser.members?.length || 2)} MEMBERS
                    </span>
                  ) : (
                    <>
                      <span className={`w-1.5 h-1.5 rounded-full ${targetFormatted.dotClass}`} />
                      <span
                        className={`text-[10px] font-mono font-bold tracking-wider uppercase ${
                          targetFormatted.isOnline
                            ? 'text-emerald-400'
                            : targetFormatted.isRecentlyActive
                              ? 'text-amber-400'
                              : 'text-zinc-500'
                        }`}
                      >
                        {targetFormatted.text}
                      </span>
                    </>
                  )}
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
                <span className="text-[10px] font-mono text-zinc-400">
                  {formatWorkspaceRoleBadge(activeScope.workspaceType)} INBOX
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Window Controls */}
        <div className="flex items-center gap-1">
          {totalUnreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-medium text-zinc-400 hover:text-emerald-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer mr-0.5"
              title="Mark All Conversations As Read"
            >
              <CheckCheck size={14} />
              <span className="hidden sm:inline">Mark Read</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExpandToFullInbox}
            className="p-1.5 text-zinc-400 hover:text-cyan-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
            title="Open in Full Inbox"
          >
            <Maximize2 size={15} />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="p-1.5 text-zinc-400 hover:text-orange-400 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer"
            title="Minimize to Floating Bubble"
          >
            <Minimize2 size={16} />
          </button>
          <button
            type="button"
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
                  Encrypted frequency established with{' '}
                  <span className="text-orange-400 font-bold">{targetUser.name}</span>.
                </p>
                <p className="text-[11px] text-zinc-600 font-mono">
                  Type below to send an instant message.
                </p>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isMe = isMessageOutboundForScope(
                  msg.raw || msg,
                  msg,
                  myIdSet,
                  effectiveThreadScope
                );
                const safeMediaUrl = sanitizeSafeExternalUrl(msg.mediaUrl);
                const msgReactionsMap =
                  reactionsMap[msg.id] ||
                  (msg.group?.msgId ? reactionsMap[msg.group.msgId] : undefined) ||
                  {};
                const msgReactionEntries = Object.entries(msgReactionsMap);

                if (msg.isSystemEvent && msg.group?.systemAction) {
                  return (
                    <div
                      key={msg.id ? `sys-${msg.id}-${idx}` : `sys-${idx}`}
                      className="flex justify-center my-1"
                    >
                      <span className="px-2.5 py-1 rounded-full bg-zinc-900/80 border border-zinc-800 text-[10px] font-mono text-zinc-400">
                        {msg.textContent}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id ? `msg-${msg.id}-${idx}` : `msg-${idx}`}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    {targetUser.isGroup && !isMe && msg.senderName && (
                      <span className="text-[9px] font-mono text-zinc-500 px-1 mb-0.5">
                        {msg.senderName}
                      </span>
                    )}
                    <div
                      className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-xs font-mono break-words shadow-md ${
                        isMe
                          ? 'bg-gradient-to-r from-orange-600 to-amber-600 text-black font-bold rounded-br-xs'
                          : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-bl-xs'
                      }`}
                    >
                      {msg.replyTo && (
                        <div
                          className={`mb-1.5 px-2 py-1 rounded border-l-2 text-[10px] truncate ${
                            isMe
                              ? 'bg-black/20 border-black/60 text-black/80'
                              : 'bg-zinc-950/80 border-orange-500/70 text-zinc-400'
                          }`}
                        >
                          <span className="font-extrabold">{msg.replyTo.senderName}: </span>
                          <span>{msg.replyTo.excerpt}</span>
                        </div>
                      )}

                      {msg.audioCard && (
                        <div className="mb-1.5 text-white font-normal">
                          <InlineAudioWaveformCard card={msg.audioCard} isSentByMe={isMe} />
                        </div>
                      )}

                      {msg.offerCard && (
                        <div className="mb-1.5 text-white font-normal">
                          <TourOfferCard
                            card={msg.offerCard}
                            resolvedStatus={offerStatusMap[msg.offerCard.id]}
                            isSentByMe={isMe}
                            onAcceptOffer={handleAcceptOffer}
                            onCounterOffer={handleCounterOffer}
                            onViewShow={handleViewShowFromCard}
                          />
                        </div>
                      )}

                      {msg.attachment &&
                        (() => {
                          const safeAttachmentUrl = sanitizeSafeExternalUrl(msg.attachment.url);
                          if (!safeAttachmentUrl) {
                            return (
                              <div className="mb-1.5 flex items-center gap-2 p-2 rounded-xl bg-black/40 border border-rose-500/40 text-zinc-300 font-normal">
                                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] font-semibold truncate">
                                    {msg.attachment.name}
                                  </p>
                                  <p className="text-[9px] text-rose-400 truncate">
                                    Blocked unsafe attachment URL
                                  </p>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <a
                              href={safeAttachmentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mb-1.5 flex items-center gap-2 p-2 rounded-xl bg-black/40 border border-white/15 hover:border-amber-400/50 text-white font-normal transition-colors"
                            >
                              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4 text-amber-400" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-semibold text-white truncate">
                                  {msg.attachment.name}
                                </p>
                                <p className="text-[9px] text-zinc-400 truncate">
                                  {formatAttachmentBytes(msg.attachment.sizeBytes) || 'Attachment'} ·
                                  Open
                                </p>
                              </div>
                              <Download className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            </a>
                          );
                        })()}

                      {msg.textContent ? (
                        <div className="whitespace-pre-wrap break-words">{msg.textContent}</div>
                      ) : null}

                      {safeMediaUrl && (
                        <div
                          className={`${msg.textContent ? 'mt-2' : ''} flex ${
                            isMe ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxImageUrl(safeMediaUrl)}
                            className="inline-block w-fit max-w-full rounded-xl overflow-hidden border border-white/15 shadow-md relative group/fchimg cursor-zoom-in"
                            title="Tap to view full size with pinch-to-zoom"
                          >
                            <img
                              src={safeMediaUrl}
                              alt="Attachment"
                              className="block max-h-64 w-auto max-w-full h-auto object-contain rounded-xl select-none"
                              referrerPolicy="no-referrer"
                            />
                          </button>
                        </div>
                      )}
                    </div>

                    {msgReactionEntries.length > 0 && (
                      <div className="flex items-center gap-1 px-1 mt-0.5 flex-wrap">
                        {msgReactionEntries.map(([emoji, info]) => (
                          <span
                            key={emoji}
                            className="px-1.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-700/80 text-[10px] leading-none shadow-sm inline-flex items-center gap-1"
                          >
                            <span>{emoji}</span>
                            {info.count > 1 && (
                              <span className="text-[9px] font-mono font-bold text-zinc-300 tabular-nums">
                                {info.count}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {msg.created_at && (
                      <span className="text-[9px] font-mono text-zinc-600 px-1 mt-0.5">
                        {new Date(msg.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Input Bar */}
          {sendError && (
            <div className="px-3 py-1.5 bg-red-950/70 border-t border-red-800/60 text-[11px] font-mono text-red-300 flex items-center justify-between gap-2">
              <span className="truncate">{sendError}</span>
              <button
                type="button"
                onClick={() => setSendError(null)}
                className="text-red-400 hover:text-white shrink-0 cursor-pointer"
                aria-label="Dismiss send error"
              >
                <X size={12} />
              </button>
            </div>
          )}
          <form
            onSubmit={handleSend}
            className="p-2.5 bg-zinc-950 border-t border-zinc-800/80 flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                if (sendError) setSendError(null);
              }}
              placeholder={
                targetUser.isGroup
                  ? `Message ${targetUser.name}...`
                  : `Message @${targetUser.name}...`
              }
              disabled={isSending}
              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-orange-500 transition-colors disabled:opacity-60"
              autoFocus
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isSending}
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
                type="button"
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
                <p className="text-[10px] text-zinc-600">
                  Click &ldquo;Message&rdquo; on any user or band profile to start a thread.
                </p>
              </div>
            ) : (
              filteredConversations.map((conv, idx) => (
                <FloatingConversationRow
                  key={`${conv.contactId}-${idx}`}
                  conv={conv}
                  onSelect={() => {
                    setTargetUser(conversationToTarget(conv));
                    setViewMode('chat');
                    handleMarkThreadRead(conv.contactId);
                  }}
                />
              ))
            )}
          </div>
        </div>
      )}

      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-[10080] bg-black/95 backdrop-blur-2xl flex flex-col justify-between select-none"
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
              referrerPolicy="no-referrer"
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
