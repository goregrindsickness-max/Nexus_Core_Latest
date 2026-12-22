import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '../../lib/supabase';
import { markChatAsRead, handleMarkAllAsRead } from '../../lib/chat';
import { subscribeToUserNexusChats } from '../../lib/nexusChatsRealtime';
import {
  uploadChatAttachmentToStorage,
  uploadChatAudioToStorage,
  uploadChatDocumentToStorage,
} from '../../lib/storageManager';
import {
  fetchCachedUserNexusChats,
  fetchCachedProfilesDirectory,
  invalidateSupabaseQueryCache,
  selectProfilesSafe,
} from '../../lib/supabaseQueryCache';
import {
  Search,
  Settings,
  SlidersHorizontal,
  ArrowLeft,
  MessageSquare,
  RefreshCw,
  Send,
  Paperclip,
  Image as ImageIcon,
  X,
  Check,
  CheckCheck,
  ChevronLeft,
  Sparkles,
  Info,
  Pin,
  VolumeX,
  Plus,
  Music,
  SquarePen,
  Users,
  ExternalLink,
  UserPlus,
  Mic,
  Reply,
  ChevronUp,
  ChevronDown,
  Link2,
  Palette,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Download,
  Archive,
  FileText,
  AlertCircle,
  RotateCw,
  Trash2,
  Flag,
  Copy,
  SmilePlus,
  MoreHorizontal,
} from 'lucide-react';
import { InboxPreferences } from './InboxPreferences';
import { InboxComposerModal, ComposerContact } from './InboxComposerModal';
import { InboxThreadDetailsModal } from './InboxThreadDetailsModal';
import { InlineAudioWaveformCard } from './InlineAudioWaveformCard';
import { TourOfferCard } from './TourOfferCard';
import { RichSignalComposerSheet, SignalComposerMode } from './RichSignalComposerSheet';
import { registerBackHandler } from '../../utils/swipeBackRegistry';
import { triggerSafeRemoteFileDownload } from '../../utils/financeExport';
import { usePinchZoom } from '../../hooks/usePinchZoom';
import {
  THREAD_THEMES,
  ThreadTheme,
  getThreadTheme,
  readStoredThreadThemes,
  writeStoredThreadThemes,
} from './threadThemes';
import { useUserPresence } from '../../lib/presence';
import { useThreadPresence, computeThreadPresenceKey } from '../../hooks/useThreadPresence';
import { pushManager } from '../../lib/pushNotifications';
import { setActiveDmThreadId, consumePendingDmThread } from '../../lib/pushClient';
import { authFetch, getSupabaseAccessToken } from '../../utils/apiConfig';
import {
  InboxConversation,
  InboxWorkspaceScope,
  GroupMember,
  GroupSystemAction,
  HydratedThreadMessage,
  ReplyReference,
  AudioCardPayload,
  OfferCardPayload,
  FileAttachmentPayload,
  ReactionUpdatePayload,
  isValidUuid,
  createClientMsgId,
  createGroupId,
  buildInboxScopeKey,
  buildWorkspaceContactId,
  parseWorkspaceContactId,
  extractDirectUserId,
  getScopeEntityId,
  normalizeCanonicalWorkspaceType,
  formatWorkspaceRoleBadge,
  doesRowMatchInboxScope,
  isMessageOutboundForScope,
  encodeGroupMessagePayload,
  encodeMediaMessagePayload,
  encodeRichMessagePayload,
  parseChatMessagePayload,
  formatDefaultGroupName,
  buildThreadTimeline,
  extractPersistedReactions,
  aggregateInboxConversations,
  computeOfferStatuses,
  writePersistedOfferStatus,
  extractSharedLinks,
  prioritizeAndRandomizeSceneNotes,
  readCachedConversations,
  writeCachedConversations,
  deriveAudioPeaks,
  resolveInboxDisplayName,
  sanitizeSafeExternalUrl,
  InboxWorkspaceType,
} from '../../utils/groupMessagingUtils';
import { hasRegisteredWorkspace } from '../../types';

export type { InboxConversation };

function openExternalSafeUrl(rawUrl: string): boolean {
  const safe = sanitizeSafeExternalUrl(rawUrl);
  if (!safe || typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) {
    window.open(safe, '_system');
  } else {
    window.open(safe, '_blank', 'noopener,noreferrer');
  }
  return true;
}

interface ScopedInboxControls {
  threadNicknames: Record<string, string>;
  mutedThreads: Record<string, boolean>;
  pinnedThreads: Record<string, boolean>;
  archivedThreads: Record<string, boolean>;
  deletedThreads: Record<string, number>;
  blockedContacts: Record<string, boolean>;
  restrictedContacts: Record<string, boolean>;
  globalReadReceipts: boolean;
  globalActiveStatus: boolean;
  whoCanReachMe: 'everyone' | 'artists_bands' | 'mutuals';
}

const DEFAULT_SCOPED_CONTROLS: ScopedInboxControls = {
  threadNicknames: {},
  mutedThreads: {},
  pinnedThreads: {},
  archivedThreads: {},
  deletedThreads: {},
  blockedContacts: {},
  restrictedContacts: {},
  globalReadReceipts: true,
  globalActiveStatus: true,
  whoCanReachMe: 'everyone',
};

function readScopedInboxControls(scopeKey: string): ScopedInboxControls {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SCOPED_CONTROLS };
  try {
    const raw = localStorage.getItem(`nexus_inbox_controls_${scopeKey}`);
    if (!raw) return { ...DEFAULT_SCOPED_CONTROLS };
    const parsed = JSON.parse(raw);
    return {
      threadNicknames: parsed?.threadNicknames || {},
      mutedThreads: parsed?.mutedThreads || {},
      pinnedThreads: parsed?.pinnedThreads || {},
      archivedThreads: parsed?.archivedThreads || {},
      deletedThreads: parsed?.deletedThreads || {},
      blockedContacts: parsed?.blockedContacts || {},
      restrictedContacts: parsed?.restrictedContacts || {},
      globalReadReceipts:
        typeof parsed?.globalReadReceipts === 'boolean' ? parsed.globalReadReceipts : true,
      globalActiveStatus:
        typeof parsed?.globalActiveStatus === 'boolean' ? parsed.globalActiveStatus : true,
      whoCanReachMe:
        parsed?.whoCanReachMe === 'artists_bands' || parsed?.whoCanReachMe === 'mutuals'
          ? parsed.whoCanReachMe
          : 'everyone',
    };
  } catch {
    return { ...DEFAULT_SCOPED_CONTROLS };
  }
}

function writeScopedInboxControls(scopeKey: string, controls: ScopedInboxControls): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`nexus_inbox_controls_${scopeKey}`, JSON.stringify(controls));
  } catch {}
}

function formatAttachmentBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatConversationTimestamp(ts: string): string {
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    const diffDays = Math.floor((now.getTime() - d.getTime()) / (24 * 60 * 60 * 1000));
    if (diffDays < 7) {
      return d.toLocaleDateString([], { weekday: 'short' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

const GroupStackedAvatar: React.FC<{ members?: GroupMember[]; fallbackName: string }> = ({
  members = [],
  fallbackName,
}) => {
  const firstTwo = members.slice(0, 2);
  if (firstTwo.length < 2) {
    const single = firstTwo[0];
    return (
      <div className="w-12 h-12 rounded-full bg-zinc-800 border border-white/[0.1] flex items-center justify-center overflow-hidden shrink-0">
        {single?.avatarUrl ? (
          <img
            src={single.avatarUrl}
            alt={fallbackName}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <Users className="w-5 h-5 text-zinc-300" />
        )}
      </div>
    );
  }

  return (
    <div className="relative w-12 h-12 shrink-0">
      <div className="w-8 h-8 rounded-full bg-zinc-800 border-2 border-[#0c0e13] overflow-hidden flex items-center justify-center text-[10px] font-semibold text-zinc-200 absolute top-0 left-0 z-10 shadow">
        {firstTwo[0].avatarUrl ? (
          <img
            src={firstTwo[0].avatarUrl}
            alt={firstTwo[0].name}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          (firstTwo[0].name || 'A').slice(0, 2).toUpperCase()
        )}
      </div>
      <div className="w-8 h-8 rounded-full bg-zinc-700 border-2 border-[#0c0e13] overflow-hidden flex items-center justify-center text-[10px] font-semibold text-zinc-100 absolute bottom-0 right-0 shadow">
        {firstTwo[1].avatarUrl ? (
          <img
            src={firstTwo[1].avatarUrl}
            alt={firstTwo[1].name}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          (firstTwo[1].name || 'B').slice(0, 2).toUpperCase()
        )}
      </div>
    </div>
  );
};

const InboxConversationRow: React.FC<{
  chat: InboxConversation;
  displayName: string;
  theme?: ThreadTheme;
  isSelected?: boolean;
  isMuted?: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  isBlocked?: boolean;
  showPresence?: boolean;
  unreadCount: number;
  onSelect: () => void;
}> = ({
  chat,
  displayName,
  theme,
  isSelected,
  isMuted,
  isPinned,
  isArchived,
  isBlocked,
  showPresence = true,
  unreadCount,
  onSelect,
}) => {
  const { formatted, isOnline } = useUserPresence(
    chat.isGroup || !showPresence ? null : chat
  );
  const resolvedTheme = theme || getThreadTheme();
  const isUnread = unreadCount > 0 || !chat.isRead;
  const timeFormatted = formatConversationTimestamp(chat.timestamp);
  const initials = (displayName || 'NC')
    .split(' ')
    .map((n: string) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`relative overflow-hidden w-full text-left px-3 py-2.5 min-h-[68px] rounded-xl flex items-center gap-3 transition-all cursor-pointer group ${
        isSelected
          ? 'bg-white/[0.08] border border-white/[0.12]'
          : isUnread
          ? `bg-white/[0.025] hover:bg-white/[0.05] border ${resolvedTheme.unreadRowBorderClass}`
          : 'hover:bg-white/[0.04] border border-transparent'
      }`}
    >
      {/* Faint, clean left-edge splash of color by the profile avatar when unread */}
      {isUnread && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-28 pointer-events-none transition-opacity duration-300"
            style={resolvedTheme.unreadEdgeSplashStyle}
          />
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full pointer-events-none"
            style={resolvedTheme.unreadEdgeBarStyle}
          />
        </>
      )}

      {/* Avatar */}
      {chat.isGroup ? (
        <div
          className="relative z-10 rounded-full shrink-0"
          style={isUnread ? resolvedTheme.unreadAvatarGlowStyle : undefined}
        >
          <GroupStackedAvatar members={chat.members} fallbackName={displayName} />
        </div>
      ) : (
        <div className="relative z-10 shrink-0">
          <div
            className="w-12 h-12 rounded-full bg-zinc-800 border border-white/[0.08] flex items-center justify-center font-semibold text-xs text-zinc-200 overflow-hidden transition-shadow"
            style={isUnread ? resolvedTheme.unreadAvatarGlowStyle : undefined}
          >
            {chat.avatarUrl ? (
              <img
                src={chat.avatarUrl}
                alt={displayName}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.currentTarget as HTMLImageElement;
                  target.style.display = 'none';
                  const parent = target.parentElement;
                  if (parent && !parent.querySelector('.fallback-initials')) {
                    const span = document.createElement('span');
                    span.className = 'text-xs font-semibold text-zinc-300 fallback-initials';
                    span.textContent = initials;
                    parent.appendChild(span);
                  }
                }}
              />
            ) : (
              initials
            )}
          </div>
          {showPresence && !chat.isInternalWorkspace && (
            <span
              className={`w-3 h-3 rounded-full border-2 border-[#0c0e13] absolute bottom-0 right-0 transition-colors ${
                isBlocked ? 'bg-rose-500' : formatted.dotClass
              }`}
              title={formatted.text}
            />
          )}
        </div>
      )}

      {/* Middle Text Info */}
      <div className="relative z-10 min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[14px] truncate leading-tight ${
                isUnread ? 'font-bold text-white' : 'font-semibold text-zinc-200 group-hover:text-white'
              }`}
            >
              {displayName}
            </span>
            {chat.isInternalWorkspace && (
              <span
                className={`text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md border shrink-0 ${
                  resolvedTheme.id === 'amber'
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                    : 'bg-emerald-500/10 border-[#00ffcc]/30 text-[#00ffcc]'
                }`}
              >
                Internal
              </span>
            )}
            {isPinned && <Pin className={`w-3 h-3 shrink-0 ${resolvedTheme.accentIconClass}`} />}
            {isMuted && <VolumeX className="w-3 h-3 text-zinc-500 shrink-0" />}
            {isArchived && <Archive className="w-3 h-3 text-violet-400 shrink-0" />}
          </div>
          {timeFormatted && (
            <span
              className={`text-[11px] tabular-nums shrink-0 ${
                isUnread ? resolvedTheme.unreadTimeClass : 'text-zinc-500'
              }`}
            >
              {timeFormatted}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <p
            className={`text-[12px] truncate leading-snug flex-1 ${
              isUnread ? 'text-zinc-100 font-medium' : 'text-zinc-400'
            }`}
          >
            {isBlocked ? 'Blocked contact' : chat.lastMessage || 'No messages yet'}
          </p>

          <div className="flex items-center gap-1.5 shrink-0">
            {unreadCount > 0 ? (
              <span
                className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center ${resolvedTheme.unreadBadgeClass}`}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : !chat.isRead ? (
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${resolvedTheme.unreadDotClass}`} />
            ) : null}
          </div>
        </div>

        {/* Clean unboxed secondary metadata line */}
        {(chat.isGroup || chat.roleBadge || chat.handle || isOnline || chat.isInternalWorkspace) && (
          <p className="text-[10px] text-zinc-500 mt-0.5 truncate tracking-wider font-medium">
            {chat.isGroup
              ? `GROUP · ${Math.max(2, chat.members?.length || 2)} members`
              : chat.isInternalWorkspace
                ? `${(chat.roleBadge || 'WORKSPACE').toUpperCase()} · Your Workspace`
                : `${
                    chat.handle && chat.handle.toLowerCase() !== displayName.toLowerCase()
                      ? `${chat.handle} · `
                      : ''
                  }${(chat.roleBadge || 'Member').toUpperCase()}${isOnline ? ' · Active now' : ''}`}
          </p>
        )}
      </div>
    </button>
  );
};

interface InboxTerminalProps {
  onBack?: () => void;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  scope?: InboxWorkspaceType;
  promoterId?: string | null;
  allProfiles?: any[];
  discoverProfiles?: any[];
  onSelectProfile?: (profile: any) => void;
  handleReportSubmit?: (targetId: string, reason: string, type: string, details?: string) => void | Promise<void>;
  triggerNotification?: (msg: string) => void;
  onActiveThreadChange?: (threadId: string | null) => void;
  embedded?: boolean;
  accentVariant?: 'default' | 'promoter';
  onConversationsChange?: (summary: { total: number; unread: number }) => void;
}

export const InboxTerminal: React.FC<InboxTerminalProps> = ({
  onBack,
  userProfile: initialUserProfile,
  activeBand,
  portalRole,
  scope,
  promoterId,
  allProfiles = [],
  discoverProfiles = [],
  onSelectProfile,
  handleReportSubmit,
  triggerNotification,
  onActiveThreadChange,
  embedded = false,
  accentVariant = 'default',
  onConversationsChange,
}) => {
  const isPromoterScope = scope === 'promoter';
  const isPromoterAccent = accentVariant === 'promoter' || isPromoterScope;
  const [currentUserId, setCurrentUserId] = useState<string | null>(initialUserProfile?.id || null);
  const [myValidUuids, setMyValidUuids] = useState<string[]>(() =>
    initialUserProfile?.id && isValidUuid(initialUserProfile.id) ? [initialUserProfile.id] : []
  );
  const [userProfile, setUserProfile] = useState<any>(initialUserProfile || null);

  const resolvedPromoterId = useMemo(
    () =>
      isPromoterScope
        ? promoterId ||
          initialUserProfile?.promoter_id ||
          initialUserProfile?.registered_promoter_id ||
          initialUserProfile?.promoter_metadata?.id ||
          currentUserId ||
          initialUserProfile?.id ||
          null
        : null,
    [
      isPromoterScope,
      promoterId,
      initialUserProfile?.promoter_id,
      initialUserProfile?.registered_promoter_id,
      initialUserProfile?.promoter_metadata?.id,
      currentUserId,
      initialUserProfile?.id,
    ]
  );

  // Strict Band vs. Promoter Booking vs. Creative/Label/Venue vs. Personal / Industry Pro Workspace Scope
  const workspaceScope: InboxWorkspaceScope = useMemo(
    () =>
      buildInboxScopeKey(
        portalRole,
        activeBand?.id,
        currentUserId || initialUserProfile?.id,
        scope || null,
        resolvedPromoterId
      ),
    [portalRole, activeBand?.id, currentUserId, initialUserProfile?.id, scope, resolvedPromoterId]
  );
  const workspaceScopeRef = useRef<InboxWorkspaceScope>(workspaceScope);
  workspaceScopeRef.current = workspaceScope;
  const isBandWorkspace = workspaceScope.workspaceType === 'band' && Boolean(workspaceScope.bandId);

  const [myOwnedBands, setMyOwnedBands] = useState<any[]>(() => (activeBand?.id ? [activeBand] : []));
  const myOwnedBandsRef = useRef<any[]>(myOwnedBands);
  myOwnedBandsRef.current = myOwnedBands;

  useEffect(() => {
    const uid = currentUserId || initialUserProfile?.id;
    if (!uid || !isValidUuid(uid)) return;
    let cancelled = false;

    (async () => {
      try {
        const { data } = await supabase
          .from('bands')
          .select('id, band_name, logo_url, avatar_url, custom_slug, creator_id, owner_id')
          .or(`creator_id.eq.${uid},owner_id.eq.${uid}`)
          .limit(30);
        if (cancelled) return;
        const rows: any[] = Array.isArray(data) ? [...data] : [];
        if (
          activeBand?.id &&
          !rows.some((b) => String(b.id).toLowerCase() === String(activeBand.id).toLowerCase())
        ) {
          rows.unshift(activeBand);
        }
        setMyOwnedBands(rows);
      } catch {
        if (!cancelled && activeBand?.id) {
          setMyOwnedBands((prev) =>
            prev.some((b) => String(b.id).toLowerCase() === String(activeBand.id).toLowerCase())
              ? prev
              : [activeBand, ...prev]
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentUserId, initialUserProfile?.id, activeBand?.id]);

  const [conversations, setConversations] = useState<InboxConversation[]>(() => {
    const bootIds = [initialUserProfile?.id, initialUserProfile?.email].filter(Boolean) as string[];
    const bootScope = buildInboxScopeKey(
      portalRole,
      activeBand?.id,
      initialUserProfile?.id,
      scope || null,
      isPromoterScope
        ? promoterId ||
          initialUserProfile?.promoter_id ||
          initialUserProfile?.registered_promoter_id ||
          initialUserProfile?.promoter_metadata?.id ||
          initialUserProfile?.id ||
          null
        : null
    );
    return readCachedConversations(bootIds, bootScope.scopeKey);
  });
  const [loading, setLoading] = useState(() => conversations.length === 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [threadFilter, setThreadFilter] = useState<'all' | 'unread' | 'groups' | 'archived'>('all');
  const [refreshing, setRefreshing] = useState(false);

  // Active conversation & messages
  const [selectedContact, setSelectedContact] = useState<InboxConversation | null>(null);
  const [threadMessages, setThreadMessages] = useState<HydratedThreadMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadPageLimit, setThreadPageLimit] = useState(50);
  const [hasMoreThreadMessages, setHasMoreThreadMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Media, Audio & Document Attachments
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentDoc, setAttachmentDoc] = useState<FileAttachmentPayload | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [showImageInput, setShowImageInput] = useState(false);
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [activeLightboxImage, setActiveLightboxImage] = useState<{
    url: string;
    caption?: string;
    senderName?: string;
    timestamp?: string;
  } | null>(null);
  const dmLightboxZoom = usePinchZoom({ minScale: 1, maxScale: 5 });

  // Mobile Touch Message Action Sheet & Report Message Modal
  const [actionSheetMsg, setActionSheetMsg] = useState<HydratedThreadMessage | null>(null);
  const [reportingMsg, setReportingMsg] = useState<HydratedThreadMessage | null>(null);
  const [reportMsgReason, setReportMsgReason] = useState('Harassment or abusive language');
  const [keyboardOffsetPx, setKeyboardOffsetPx] = useState(0);

  useEffect(() => {
    dmLightboxZoom.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLightboxImage?.url]);

  useEffect(() => {
    if (!activeLightboxImage) return;
    const unregister = registerBackHandler('dm-image-lightbox', {
      priority: 200,
      canGoBack: () => true,
      goBack: () => setActiveLightboxImage(null),
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveLightboxImage(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeLightboxImage]);

  // Track mobile virtual keyboard height via visualViewport so composer stays visible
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

  // Modals & Persisted Per-Scope Preferences / Controls
  const [showSettings, setShowSettings] = useState(false);
  const [showThreadSettings, setShowThreadSettings] = useState(false);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [threadThemes, setThreadThemes] = useState<Record<string, string>>(() =>
    readStoredThreadThemes()
  );

  const initialControls = useMemo(
    () => readScopedInboxControls(workspaceScope.scopeKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [threadNicknames, setThreadNicknames] = useState<Record<string, string>>(
    initialControls.threadNicknames
  );
  const [mutedThreads, setMutedThreads] = useState<Record<string, boolean>>(
    initialControls.mutedThreads
  );
  const [pinnedThreads, setPinnedThreads] = useState<Record<string, boolean>>(
    initialControls.pinnedThreads
  );
  const [archivedThreads, setArchivedThreads] = useState<Record<string, boolean>>(
    initialControls.archivedThreads
  );
  const [deletedThreads, setDeletedThreads] = useState<Record<string, number>>(
    initialControls.deletedThreads
  );
  const [blockedContacts, setBlockedContacts] = useState<Record<string, boolean>>(
    initialControls.blockedContacts
  );
  const [restrictedContacts, setRestrictedContacts] = useState<Record<string, boolean>>(
    initialControls.restrictedContacts
  );
  const [globalReadReceipts, setGlobalReadReceipts] = useState<boolean>(
    initialControls.globalReadReceipts
  );
  const [globalActiveStatus, setGlobalActiveStatus] = useState<boolean>(
    initialControls.globalActiveStatus
  );
  const [whoCanReachMe, setWhoCanReachMe] = useState<'everyone' | 'artists_bands' | 'mutuals'>(
    initialControls.whoCanReachMe
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const globalReadReceiptsRef = useRef(globalReadReceipts);
  globalReadReceiptsRef.current = globalReadReceipts;
  const globalActiveStatusRef = useRef(globalActiveStatus);
  globalActiveStatusRef.current = globalActiveStatus;

  const selectedPresence = useUserPresence(
    selectedContact?.isGroup || !globalActiveStatus ? null : selectedContact
  );

  // Persist per-scope controls cleanly whenever updated
  const prevScopeKeyRef = useRef(workspaceScope.scopeKey);
  useEffect(() => {
    if (prevScopeKeyRef.current !== workspaceScope.scopeKey) {
      prevScopeKeyRef.current = workspaceScope.scopeKey;
      const loaded = readScopedInboxControls(workspaceScope.scopeKey);
      setThreadNicknames(loaded.threadNicknames);
      setMutedThreads(loaded.mutedThreads);
      setPinnedThreads(loaded.pinnedThreads);
      setArchivedThreads(loaded.archivedThreads);
      setDeletedThreads(loaded.deletedThreads);
      setBlockedContacts(loaded.blockedContacts);
      setRestrictedContacts(loaded.restrictedContacts);
      setGlobalReadReceipts(loaded.globalReadReceipts);
      setGlobalActiveStatus(loaded.globalActiveStatus);
      setWhoCanReachMe(loaded.whoCanReachMe);
      setSelectedContact(null);
      setThreadMessages([]);
      setThreadPageLimit(50);
      setHasMoreThreadMessages(false);
      const scopedCached = readCachedConversations(
        [currentUserIdRef.current || '', initialUserProfileRef.current?.id || ''].filter(Boolean),
        workspaceScope.scopeKey
      );
      setConversations(scopedCached);
      return;
    }

    writeScopedInboxControls(workspaceScope.scopeKey, {
      threadNicknames,
      mutedThreads,
      pinnedThreads,
      archivedThreads,
      deletedThreads,
      blockedContacts,
      restrictedContacts,
      globalReadReceipts,
      globalActiveStatus,
      whoCanReachMe,
    });
  }, [
    workspaceScope.scopeKey,
    threadNicknames,
    mutedThreads,
    pinnedThreads,
    archivedThreads,
    deletedThreads,
    blockedContacts,
    restrictedContacts,
    globalReadReceipts,
    globalActiveStatus,
    whoCanReachMe,
  ]);

  // Hydrate persisted moderation state (blocks, restricted_profiles, hidden_conversations) from Supabase
  useEffect(() => {
    if (!currentUserId || !isValidUuid(currentUserId)) return;
    let cancelled = false;

    const hydrateModerationState = async () => {
      try {
        const [blocksRes, restrictedRes, hiddenRes] = await Promise.all([
          supabase.from('blocks').select('blocked_id').eq('blocker_id', currentUserId),
          supabase.from('restricted_profiles').select('restricted_id').eq('restricting_id', currentUserId),
          supabase.from('hidden_conversations').select('conversation_id').eq('user_id', currentUserId),
        ]);

        if (cancelled) return;

        if (!blocksRes.error && Array.isArray(blocksRes.data)) {
          setBlockedContacts((prev) => {
            const next = { ...prev };
            blocksRes.data!.forEach((row: any) => {
              if (row?.blocked_id) next[String(row.blocked_id)] = true;
            });
            return next;
          });
        }

        if (!restrictedRes.error && Array.isArray(restrictedRes.data)) {
          setRestrictedContacts((prev) => {
            const next = { ...prev };
            restrictedRes.data!.forEach((row: any) => {
              if (row?.restricted_id) next[String(row.restricted_id)] = true;
            });
            return next;
          });
        }

        if (!hiddenRes.error && Array.isArray(hiddenRes.data)) {
          setArchivedThreads((prev) => {
            const next = { ...prev };
            hiddenRes.data!.forEach((row: any) => {
              if (row?.conversation_id) next[String(row.conversation_id)] = true;
            });
            return next;
          });
        }
      } catch (err) {
        console.warn('[InboxTerminal] Moderation state hydration fallback:', err);
      }
    };

    hydrateModerationState();
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  const defaultThemeId = isPromoterAccent ? 'venom' : undefined;
  const activeThreadTheme = useMemo(
    () => getThreadTheme((selectedContact ? threadThemes[selectedContact.contactId] : undefined) || defaultThemeId),
    [selectedContact, threadThemes, defaultThemeId]
  );

  const handleSetThreadTheme = useCallback((contactId: string, themeId: string) => {
    if (!contactId) return;
    const chosen = getThreadTheme(themeId);
    setThreadThemes((prev) => {
      const next = { ...prev, [contactId]: chosen.id };
      writeStoredThreadThemes(next);
      return next;
    });
    setToastMessage(`Thread theme set to ${chosen.name}`);
  }, []);

  // Message Reactions State (hydrated from persisted reactionUpdate rows + optimistic updates)
  const [messageReactions, setMessageReactions] = useState<Record<string, string[]>>({});

  const [myNote, setMyNote] = useState<string | null>(() => {
    if (initialUserProfile?.update_ticker) return initialUserProfile.update_ticker;
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('nexus_user_thought_note') || null;
    }
    return null;
  });
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');
  const [isMyNoteFresh, setIsMyNoteFresh] = useState(false);
  const [viewedStoryIds, setViewedStoryIds] = useState<Record<string, boolean>>({});
  const [sceneNoteShuffleSeed, setSceneNoteShuffleSeed] = useState<number>(() => Math.random());
  const [realStories, setRealStories] = useState<any[]>([]);
  const [isNewMessageModalOpen, setIsNewMessageModalOpen] = useState(false);
  const [expandedThought, setExpandedThought] = useState<{
    id?: string;
    name: string;
    handle?: string;
    avatar?: string;
    note: string;
    song?: string;
    roleBadge?: string;
    rawProfile?: any;
    isMine?: boolean;
  } | null>(null);

  // Rich Signals, Swipe-to-Reply & In-Thread Search
  const [signalComposerMode, setSignalComposerMode] = useState<SignalComposerMode | null>(null);
  const [replyingToMsg, setReplyingToMsg] = useState<ReplyReference | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [swipeState, setSwipeState] = useState<{ msgId: string; offsetX: number } | null>(null);
  const [showThreadSearch, setShowThreadSearch] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');
  const [threadSearchTab, setThreadSearchTab] = useState<'messages' | 'links'>('messages');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const selectedContactRef = useRef<InboxConversation | null>(selectedContact);
  selectedContactRef.current = selectedContact;
  const conversationsRef = useRef<InboxConversation[]>(conversations);
  conversationsRef.current = conversations;
  const myValidUuidsRef = useRef<string[]>(myValidUuids);
  myValidUuidsRef.current = myValidUuids;
  const currentUserIdRef = useRef<string | null>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const initialUserProfileRef = useRef<any>(initialUserProfile);
  initialUserProfileRef.current = initialUserProfile;
  const userProfileRef = useRef<any>(userProfile);
  userProfileRef.current = userProfile;
  const allProfilesRef = useRef<any[]>(allProfiles);
  allProfilesRef.current = allProfiles;
  const discoverProfilesRef = useRef<any[]>(discoverProfiles);
  discoverProfilesRef.current = discoverProfiles;
  const replyingToRef = useRef<ReplyReference | null>(replyingToMsg);
  replyingToRef.current = replyingToMsg;
  const composerInputRef = useRef<HTMLInputElement>(null);
  const msgRefsMap = useRef<Record<string, HTMLDivElement | null>>({});
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeStartRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    isHorizontal: boolean | null;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Active sender identity respects exact active workspace (Band, Promoter, Creative, Label, Venue, or Personal)
  // without leaking the user's personal photo onto a separate workspace entity.
  const myThreadDisplayName = (() => {
    if (isBandWorkspace) {
      return (
        activeBand?.band_name ||
        activeBand?.name ||
        'Band Workspace'
      );
    }
    if (workspaceScope.workspaceType === 'promoter') {
      return (
        userProfile?.promoter_metadata?.brand_name ||
        userProfile?.promoter_metadata?.agency_name ||
        userProfile?.promoter_metadata?.business_name ||
        userProfile?.promoter_agency ||
        userProfile?.display_name ||
        userProfile?.full_name ||
        userProfile?.name ||
        userProfile?.console_handle ||
        'Promoter'
      );
    }
    if (workspaceScope.workspaceType === 'creative') {
      return (
        userProfile?.creative_name ||
        userProfile?.creative_metadata?.brand_name ||
        userProfile?.creative_metadata?.studio_name ||
        userProfile?.display_name ||
        userProfile?.full_name ||
        'Creative Workspace'
      );
    }
    if (workspaceScope.workspaceType === 'label') {
      return (
        userProfile?.label_company_name ||
        userProfile?.label_name ||
        userProfile?.label_metadata?.label_company_name ||
        userProfile?.label_metadata?.label_name ||
        userProfile?.label_metadata?.brand_name ||
        'Record Label'
      );
    }
    if (workspaceScope.workspaceType === 'venue') {
      return (
        userProfile?.venue_name ||
        userProfile?.venue_metadata?.name ||
        userProfile?.venue_metadata?.brand_name ||
        'Venue Workspace'
      );
    }
    return (
      userProfile?.display_name ||
      userProfile?.full_name ||
      userProfile?.name ||
      userProfile?.console_handle ||
      'You'
    );
  })();

  const myThreadAvatar = (() => {
    if (isBandWorkspace) {
      return (
        activeBand?.logo_url ||
        activeBand?.avatar_url ||
        activeBand?.logo ||
        undefined
      );
    }
    if (workspaceScope.workspaceType === 'promoter') {
      return (
        userProfile?.promoter_metadata?.logo_url ||
        userProfile?.promoter_logo ||
        undefined
      );
    }
    if (workspaceScope.workspaceType === 'creative') {
      return (
        userProfile?.creative_metadata?.logo_url ||
        userProfile?.creative_logo ||
        undefined
      );
    }
    if (workspaceScope.workspaceType === 'label') {
      return (
        userProfile?.label_metadata?.logo_url ||
        userProfile?.label_logo ||
        undefined
      );
    }
    if (workspaceScope.workspaceType === 'venue') {
      return userProfile?.venue_metadata?.logo_url || undefined;
    }
    return (
      userProfile?.avatar_url ||
      userProfile?.avatar ||
      initialUserProfile?.avatar_url ||
      undefined
    );
  })();

  const threadPresenceKey = useMemo(
    () =>
      globalActiveStatus
        ? computeThreadPresenceKey(
            currentUserId,
            selectedContact?.contactId,
            selectedContact?.isGroup
          )
        : null,
    [globalActiveStatus, currentUserId, selectedContact?.contactId, selectedContact?.isGroup]
  );

  const { typingUsers, memberReadMap, notifyTyping, notifyReadMessage } = useThreadPresence({
    threadKey: threadPresenceKey,
    myUserId: globalActiveStatus ? currentUserId : null,
    myName: myThreadDisplayName,
    myAvatar: myThreadAvatar,
  });

  const notifyReadMessageRef = useRef(notifyReadMessage);
  notifyReadMessageRef.current = notifyReadMessage;

  const latestNonTempMsgId = useMemo(() => {
    for (let i = threadMessages.length - 1; i >= 0; i--) {
      const m = threadMessages[i];
      if (!m.isSystemEvent && m.id && !String(m.id).startsWith('temp_')) {
        return m.id;
      }
    }
    return undefined;
  }, [threadMessages]);

  useEffect(() => {
    if (globalReadReceipts && latestNonTempMsgId && selectedContact?.contactId) {
      notifyReadMessageRef.current(latestNonTempMsgId);
    }
  }, [globalReadReceipts, latestNonTempMsgId, selectedContact?.contactId]);

  const offerStatusMap = useMemo(
    () => computeOfferStatuses(threadMessages, workspaceScope.scopeKey),
    [threadMessages, workspaceScope.scopeKey]
  );

  const sharedThreadLinks = useMemo(
    () => extractSharedLinks(threadMessages),
    [threadMessages]
  );

  const matchedThreadMsgIds = useMemo(() => {
    const q = threadSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return threadMessages
      .filter((m) => {
        if (m.isSystemEvent) return false;
        const hay = [
          m.textContent,
          m.audioCard?.title,
          m.audioCard?.artist,
          m.offerCard?.title,
          m.offerCard?.venue,
          m.offerCard?.city,
          m.attachment?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .map((m) => m.id);
  }, [threadMessages, threadSearchQuery]);

  const scrollToMessage = useCallback((msgId: string) => {
    if (!msgId) return;
    const el = msgRefsMap.current[msgId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(msgId);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1800);
    }
  }, []);

  useEffect(() => {
    if (matchedThreadMsgIds.length === 0) {
      setActiveMatchIdx(0);
      return;
    }
    const clampedIdx = Math.min(activeMatchIdx, matchedThreadMsgIds.length - 1);
    if (clampedIdx !== activeMatchIdx) {
      setActiveMatchIdx(clampedIdx);
    }
  }, [matchedThreadMsgIds, activeMatchIdx]);

  const prevScrolledContactRef = useRef<string | null>(null);
  useEffect(() => {
    if (loadingOlderMessages || !selectedContact?.contactId) return;
    const isThreadSwitch = prevScrolledContactRef.current !== selectedContact.contactId;
    prevScrolledContactRef.current = selectedContact.contactId;
    const raf = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: isThreadSwitch ? 'auto' : 'smooth',
        block: 'end',
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [threadMessages.length, selectedContact?.contactId, threadLoading, loadingOlderMessages]);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 2800);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Filter out test probes, dummy placeholders, and disconnected phantom accounts
  const isLegitimateRecipientProfile = (profile: any): boolean => {
    if (!profile) return false;
    const raw = profile.raw || profile.rawProfile || profile;
    const name = String(profile.name || raw.full_name || raw.name || raw.profileName || '').trim();
    const handle = String(profile.handle || raw.console_handle || raw.handle || '').trim();
    const email = String(profile.email || raw.email || '').toLowerCase().trim();
    const avatar = String(profile.avatar || profile.avatarUrl || raw.avatar_url || raw.avatar || '').trim();
    const bio = String(profile.subtext || raw.bio || raw.description || raw.note || '').trim();
    const band = String(raw.band_name || raw.bandName || '').trim();
    const label = String(raw.label_company_name || raw.label_name || '').trim();
    const creative = String(raw.creative_name || raw.business_name || '').trim();
    const promoter = String(raw.promoter_name || raw.agency_name || raw.brand_name || '').trim();

    if (email.includes('test_probe') || email.includes('@example.com') || email.includes('probe_')) {
      return false;
    }

    const lowerName = name.toLowerCase();
    const isPlaceholderName =
      !name ||
      lowerName === 'new user' ||
      lowerName === 'user' ||
      lowerName === 'nexus user' ||
      lowerName === 'anonymous' ||
      lowerName === 'guest';

    if (isPlaceholderName) {
      const hasCustomHandle = Boolean(handle && !handle.toLowerCase().includes('user') && handle !== '@');
      const hasAffiliation = Boolean(band || label || creative || promoter);
      const hasCustomAvatar = Boolean(avatar && !avatar.includes('default') && !avatar.includes('placeholder'));
      const hasMeaningfulBio = Boolean(bio && bio !== 'Connecting on Nexus');
      if (!hasCustomHandle && !hasAffiliation && !hasCustomAvatar && !hasMeaningfulBio) {
        return false;
      }
    }

    return Boolean(profile.id || name);
  };

  // Suggested & searchable in-app contacts for compose & group member pickers
  const availableRecipientProfiles: ComposerContact[] = useMemo(() => {
    const recipientsList: ComposerContact[] = [];
    const seenIds = new Set<string>();
    const seenEmails = new Set<string>();
    const seenHandles = new Set<string>();
    const seenNames = new Set<string>();

    const activeUserIds = new Set(
      [
        currentUserId,
        ...myValidUuids,
        initialUserProfile?.id,
        userProfile?.id,
        userProfile?.email?.toLowerCase().trim(),
        userProfile?.console_handle?.toLowerCase().replace(/^@/, '').trim(),
        userProfile?.full_name?.toLowerCase().trim(),
      ]
        .filter(Boolean)
        .map((v) => String(v).toLowerCase())
    );

    const addOrMergeRecipient = (candidate: {
      id?: string;
      name?: string;
      handle?: string;
      email?: string;
      avatar?: string;
      role?: string;
      subtext?: string;
      raw?: any;
    }) => {
      if (!candidate || !isLegitimateRecipientProfile(candidate)) return;

      const rawObj = candidate.raw || candidate;
      const rawIdStr = String(candidate.id || rawObj.id || rawObj.user_id || '').trim();
      const normId = rawIdStr.replace(/^real-p-/, '').toLowerCase();
      const normEmail = String(candidate.email || rawObj.email || '').toLowerCase().trim();
      const rawHandle = String(candidate.handle || rawObj.console_handle || rawObj.handle || '').trim();
      const normHandle = rawHandle.replace(/^@/, '').toLowerCase().trim();
      const rawName = String(candidate.name || rawObj.full_name || rawObj.name || rawObj.profileName || '').trim();
      const normName = rawName.toLowerCase();

      if (
        (normId && activeUserIds.has(normId)) ||
        (rawIdStr && activeUserIds.has(rawIdStr.toLowerCase())) ||
        (normEmail && activeUserIds.has(normEmail)) ||
        (normHandle && activeUserIds.has(normHandle)) ||
        (normName && activeUserIds.has(normName))
      ) {
        return;
      }

      const isDuplicate =
        (normId && seenIds.has(normId)) ||
        (normEmail && seenEmails.has(normEmail)) ||
        (normHandle && seenHandles.has(normHandle)) ||
        (normName && normName !== 'user' && normName !== 'nexus user' && seenNames.has(normName));

      const cleanHandleDisplay = rawHandle
        ? rawHandle.startsWith('@')
          ? rawHandle
          : `@${rawHandle}`
        : '';
      const cleanAvatar = candidate.avatar || rawObj.avatar_url || rawObj.avatar || '';

      if (isDuplicate) {
        const existing = recipientsList.find((r) => {
          const rRaw = r.raw || r;
          const rNormId = String(r.id || rRaw.id || '').replace(/^real-p-/, '').toLowerCase().trim();
          const rNormEmail = String(r.email || rRaw.email || '').toLowerCase().trim();
          const rNormHandle = String(r.handle || rRaw.console_handle || '').replace(/^@/, '').toLowerCase().trim();
          const rNormName = String(r.name || rRaw.full_name || '').toLowerCase().trim();
          return (
            (normId && rNormId === normId) ||
            (normEmail && rNormEmail === normEmail) ||
            (normHandle && rNormHandle === normHandle) ||
            (normName && normName !== 'user' && rNormName === normName)
          );
        });
        if (existing) {
          if (normId && (!existing.id || existing.id.startsWith('real-p-') || existing.id.startsWith('user-'))) {
            existing.id = rawIdStr.replace(/^real-p-/, '');
          }
          if ((!existing.avatar || existing.avatar.includes('default')) && cleanAvatar && !cleanAvatar.includes('default')) {
            existing.avatar = cleanAvatar;
          }
          if (!existing.handle && cleanHandleDisplay) existing.handle = cleanHandleDisplay;
          if (!existing.email && normEmail) existing.email = normEmail;
        }
        return;
      }

      if (normId) seenIds.add(normId);
      if (normEmail) seenEmails.add(normEmail);
      if (normHandle) seenHandles.add(normHandle);
      if (normName && normName !== 'user' && normName !== 'nexus user') seenNames.add(normName);

      recipientsList.push({
        id: rawIdStr.replace(/^real-p-/, ''),
        name: rawName,
        handle: cleanHandleDisplay,
        email: normEmail,
        avatar: cleanAvatar,
        role: (candidate.role || rawObj.account_type || rawObj.role || 'USER').toUpperCase(),
        subtext:
          candidate.subtext ||
          (rawObj.bio ? (rawObj.bio.length > 70 ? rawObj.bio.substring(0, 67) + '…' : rawObj.bio) : '') ||
          '',
        raw: rawObj,
      });
    };

    realStories.forEach((s) =>
      addOrMergeRecipient({
        id: s.rawProfile?.id || s.id,
        name: s.profileName,
        handle: s.handle || '',
        email: s.rawProfile?.email,
        avatar: s.avatarUrl || '',
        role: s.accountType || 'USER',
        subtext: s.note || s.song || '',
        raw: s.rawProfile,
      })
    );

    (allProfiles || []).forEach((p) =>
      addOrMergeRecipient({
        id: p?.id,
        name: p?.full_name || p?.name || p?.console_handle,
        handle: p?.console_handle ? (p.console_handle.startsWith('@') ? p.console_handle : `@${p.console_handle}`) : '',
        email: p?.email,
        avatar: p?.avatar_url || p?.avatar || '',
        role: (p?.account_type || p?.role || 'USER').toUpperCase(),
        subtext: p?.bio || (p?.genre_tags?.length ? p.genre_tags.join(', ') : ''),
        raw: p,
      })
    );

    (discoverProfiles || []).forEach((p) =>
      addOrMergeRecipient({
        id: p?.id,
        name: p?.full_name || p?.name || p?.console_handle,
        handle: p?.console_handle ? (p.console_handle.startsWith('@') ? p.console_handle : `@${p.console_handle}`) : '',
        email: p?.email,
        avatar: p?.avatar_url || p?.avatar || '',
        role: (p?.account_type || p?.role || 'USER').toUpperCase(),
        subtext: p?.bio || '',
        raw: p,
      })
    );

    conversations.forEach((c) => {
      if (c.contactId && !c.isGroup && !c.isInternalWorkspace) {
        addOrMergeRecipient({
          id: c.contactId,
          name: c.profileName,
          email: c.email,
          avatar: c.avatarUrl || '',
          role: (c.roleBadge || 'USER').toUpperCase(),
          subtext: c.lastMessage || '',
          raw: { id: c.contactId, full_name: c.profileName, avatar_url: c.avatarUrl, email: c.email },
        });
      }
    });

    const sortedExternal = recipientsList.sort((a, b) => {
      const aHasAvatar = Boolean(a.avatar && a.avatar.trim() !== '');
      const bHasAvatar = Boolean(b.avatar && b.avatar.trim() !== '');
      if (aHasAvatar && !bHasAvatar) return -1;
      if (!aHasAvatar && bHasAvatar) return 1;
      const aHasHandle = Boolean(a.handle && a.handle.trim() !== '');
      const bHasHandle = Boolean(b.handle && b.handle.trim() !== '');
      if (aHasHandle && !bHasHandle) return -1;
      if (!aHasHandle && bHasHandle) return 1;
      return a.name.localeCompare(b.name);
    });

    // Build "Your Workspaces" picker entries excluding ONLY the exact active (workspaceType, entityId)
    const ownWorkspaces: ComposerContact[] = [];
    const effectiveUid =
      (currentUserId && isValidUuid(currentUserId) ? currentUserId : '') ||
      (initialUserProfile?.id && isValidUuid(initialUserProfile.id) ? initialUserProfile.id : '') ||
      (userProfile?.id && isValidUuid(userProfile.id) ? userProfile.id : '') ||
      myValidUuids.find((u) => isValidUuid(u)) ||
      '';

    if (effectiveUid) {
      const prof = userProfile || initialUserProfile || {};
      const activeCanonicalType = normalizeCanonicalWorkspaceType(workspaceScope.workspaceType);
      const activeEntityLower = String(getScopeEntityId(workspaceScope) || effectiveUid)
        .trim()
        .toLowerCase();
      const activeCanonicalKey = `${activeCanonicalType}:${activeEntityLower}`;
      const seenOwnKeys = new Set<string>();

      const pushOwnWorkspace = (entry: {
        workspaceType: InboxWorkspaceType;
        entityId?: string | null;
        name: string;
        avatar?: string;
        subtext?: string;
        bandId?: string | null;
        promoterId?: string | null;
      }) => {
        const normType = normalizeCanonicalWorkspaceType(entry.workspaceType);
        const resolvedEnt = String(entry.entityId || effectiveUid).trim();
        if (normType === 'band' && !entry.entityId) return;
        const candidateKey = `${normType}:${resolvedEnt.toLowerCase()}`;
        if (candidateKey === activeCanonicalKey || seenOwnKeys.has(candidateKey)) return;
        seenOwnKeys.add(candidateKey);

        ownWorkspaces.push({
          id: effectiveUid,
          selectionKey: buildWorkspaceContactId(normType, resolvedEnt, effectiveUid),
          name: entry.name.trim() || formatWorkspaceRoleBadge(normType),
          email: prof?.email,
          avatar: entry.avatar || undefined,
          role: formatWorkspaceRoleBadge(normType),
          subtext: entry.subtext,
          isOwnWorkspace: true,
          workspaceType: normType,
          entityId: resolvedEnt,
          bandId: normType === 'band' ? resolvedEnt : entry.bandId ?? null,
          promoterId: normType === 'promoter' ? resolvedEnt : entry.promoterId ?? null,
        });
      };

      // 1. Personal / Industry Pro workspace
      const personalName =
        prof?.display_name ||
        prof?.full_name ||
        prof?.name ||
        prof?.console_handle ||
        'Personal Inbox';
      const personalHandle = prof?.console_handle
        ? prof.console_handle.startsWith('@')
          ? prof.console_handle
          : `@${prof.console_handle}`
        : undefined;
      pushOwnWorkspace({
        workspaceType: 'personal',
        entityId: effectiveUid,
        name: personalName,
        avatar: prof?.avatar_url || prof?.avatar || undefined,
        subtext: personalHandle || 'Personal Inbox',
      });

      // 2. Promoter workspace
      const hasPromoter =
        hasRegisteredWorkspace(prof, 'promoter') ||
        Boolean(
          prof?.promoter_agency ||
            prof?.promoter_logo ||
            prof?.promoter_metadata?.brand_name ||
            prof?.promoter_metadata?.agency_name ||
            prof?.promoter_metadata?.business_name ||
            isPromoterScope
        );
      if (hasPromoter) {
        const promEntId =
          prof?.promoter_id ||
          prof?.registered_promoter_id ||
          prof?.promoter_metadata?.id ||
          effectiveUid;
        const promName =
          prof?.promoter_metadata?.brand_name ||
          prof?.promoter_metadata?.agency_name ||
          prof?.promoter_metadata?.business_name ||
          prof?.promoter_agency ||
          'Promoter Workspace';
        const promAvatar = prof?.promoter_metadata?.logo_url || prof?.promoter_logo || undefined;
        pushOwnWorkspace({
          workspaceType: 'promoter',
          entityId: promEntId,
          promoterId: promEntId,
          name: promName,
          avatar: promAvatar,
          subtext: 'Booking & Offers Inbox',
        });
      }

      // 3. Owned Band workspaces (all bands owned by user except currently active band)
      const bandCandidates: any[] = [...(myOwnedBands || [])];
      if (
        activeBand?.id &&
        !bandCandidates.some((b) => String(b.id).toLowerCase() === String(activeBand.id).toLowerCase())
      ) {
        bandCandidates.push(activeBand);
      }
      bandCandidates.forEach((b) => {
        if (!b?.id) return;
        pushOwnWorkspace({
          workspaceType: 'band',
          entityId: String(b.id),
          bandId: String(b.id),
          name: b.band_name || b.name || 'Band Workspace',
          avatar: b.logo_url || b.avatar_url || b.logo || undefined,
          subtext: 'Band Workspace',
        });
      });

      // 4. Creative workspace
      const hasCreative =
        hasRegisteredWorkspace(prof, 'creative') ||
        Boolean(
          prof?.creative_name ||
            prof?.creative_logo ||
            prof?.creative_metadata?.brand_name ||
            prof?.creative_metadata?.studio_name ||
            workspaceScope.workspaceType === 'creative'
        );
      if (hasCreative) {
        pushOwnWorkspace({
          workspaceType: 'creative',
          entityId: effectiveUid,
          name:
            prof?.creative_name ||
            prof?.creative_metadata?.brand_name ||
            prof?.creative_metadata?.studio_name ||
            'Creative Studio',
          avatar: prof?.creative_metadata?.logo_url || prof?.creative_logo || undefined,
          subtext: 'Creative Workspace',
        });
      }

      // 5. Record Label workspace
      const hasLabel =
        hasRegisteredWorkspace(prof, 'label') || workspaceScope.workspaceType === 'label';
      if (hasLabel) {
        pushOwnWorkspace({
          workspaceType: 'label',
          entityId: effectiveUid,
          name:
            prof?.label_company_name ||
            prof?.label_name ||
            prof?.label_metadata?.label_company_name ||
            prof?.label_metadata?.label_name ||
            prof?.label_metadata?.brand_name ||
            'Record Label',
          avatar: prof?.label_metadata?.logo_url || prof?.label_logo || undefined,
          subtext: 'Label Workspace',
        });
      }

      // 6. Venue workspace
      const hasVenue =
        hasRegisteredWorkspace(prof, 'venue') ||
        Boolean(
          prof?.venue_name ||
            prof?.venue_metadata?.name ||
            workspaceScope.workspaceType === 'venue'
        );
      if (hasVenue) {
        pushOwnWorkspace({
          workspaceType: 'venue',
          entityId: effectiveUid,
          name:
            prof?.venue_name ||
            prof?.venue_metadata?.name ||
            prof?.venue_metadata?.brand_name ||
            'Venue Workspace',
          avatar: prof?.venue_metadata?.logo_url || undefined,
          subtext: 'Venue Workspace',
        });
      }
    }

    return [...ownWorkspaces, ...sortedExternal];
  }, [
    realStories,
    allProfiles,
    discoverProfiles,
    conversations,
    currentUserId,
    myValidUuids,
    initialUserProfile,
    userProfile,
    workspaceScope,
    myOwnedBands,
    activeBand,
    isPromoterScope,
  ]);

  const orderedSceneNotes = useMemo(() => {
    const storyMap = new Map<string, any>();
    realStories.forEach((s) => {
      if (s.profileName || s.handle) {
        storyMap.set((s.profileName || s.handle).toLowerCase(), s);
      }
    });

    const mergedList: any[] = [...realStories];
    availableRecipientProfiles.forEach((p) => {
      if (p.isOwnWorkspace) return;
      const key = (p.name || p.handle || '').toLowerCase();
      if (key && !storyMap.has(key)) {
        mergedList.push({
          id: p.id,
          profileName: p.name,
          handle: p.handle,
          avatarUrl: p.avatar,
          note: p.subtext || null,
          song: null,
          accountType: p.role,
          rawProfile: p.raw,
        });
      }
    });

    return prioritizeAndRandomizeSceneNotes(mergedList, sceneNoteShuffleSeed).slice(0, 32);
  }, [realStories, availableRecipientProfiles, sceneNoteShuffleSeed]);

  /**
   * Resolves ALL valid identities for the signed-in user so Inbox never misses threads
   * due to startup session race or persona/profile ID discrepancies.
   */
  const resolveCurrentUser = useCallback(async () => {
    let primaryUid: string | undefined;
    let email: string | undefined;
    let profileData: any = initialUserProfileRef.current || null;
    const uuidSet = new Set<string>();
    const identifierSet = new Set<string>();

    const collectId = (val: any) => {
      if (!val || typeof val !== 'string') return;
      const trimmed = val.trim();
      if (!trimmed) return;
      identifierSet.add(trimmed);
      if (isValidUuid(trimmed)) uuidSet.add(trimmed);
    };

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user?.id) {
        primaryUid = session.user.id;
        collectId(session.user.id);
      }
      if (session?.user?.email) {
        email = session.user.email.toLowerCase().trim();
        identifierSet.add(email);
      }
      if (!primaryUid) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.id) {
          primaryUid = user.id;
          collectId(user.id);
        }
        if (!email && user?.email) {
          email = user.email.toLowerCase().trim();
          identifierSet.add(email);
        }
      }
    } catch (e) {
      console.warn('[InboxTerminal] Auth session resolution notice:', e);
    }

    const initProf = initialUserProfileRef.current;
    if (initProf?.id) {
      if (!primaryUid || String(initProf.id).toLowerCase() === String(primaryUid).toLowerCase()) {
        if (!primaryUid) primaryUid = initProf.id;
        collectId(initProf.id);
        if (portalRole === 'promoter' && initProf?.promoter_id && isValidUuid(initProf.promoter_id)) {
          collectId(initProf.promoter_id);
        }
      }
    }
    if (initProf?.email) {
      const initEmail = String(initProf.email).toLowerCase().trim();
      if (!email || email === initEmail) {
        if (!email) email = initEmail;
        identifierSet.add(initEmail);
      }
    }

    // Fallback to cached profile ONLY when no live auth session or prop profile was resolved
    if (!primaryUid && typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_core_user_profile');
        if (stored) {
          const parsedProfile = JSON.parse(stored);
          if (!profileData) profileData = parsedProfile;
          if (parsedProfile?.id && isValidUuid(parsedProfile.id)) {
            primaryUid = parsedProfile.id;
            collectId(parsedProfile.id);
          }
          if (!email && parsedProfile?.email) {
            email = String(parsedProfile.email).toLowerCase().trim();
            identifierSet.add(email);
          }
        }
      } catch {}
    }

    if (primaryUid && (!profileData || !profileData.full_name)) {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('id, email, full_name, console_handle, avatar_url, account_type, update_ticker')
          .eq('id', primaryUid)
          .maybeSingle();
        if (data) profileData = { ...(profileData || {}), ...data };
      } catch {}
    }

    if (!profileData) {
      profileData = { id: primaryUid || 'guest_user', name: 'You', email: email || '' };
    }

    const allUuids = Array.from(uuidSet);
    const resolvedPrimary = primaryUid || allUuids[0] || profileData?.id || null;
    if (resolvedPrimary) {
      setCurrentUserId((prev) => (prev === resolvedPrimary ? prev : resolvedPrimary));
    }
    if (allUuids.length > 0) {
      const nextKey = allUuids.join('|');
      setMyValidUuids((prev) => (prev.join('|') === nextKey ? prev : allUuids));
    }
    setUserProfile((prev: any) => {
      if (
        prev &&
        profileData &&
        prev.id === profileData.id &&
        prev.full_name === profileData.full_name &&
        prev.name === profileData.name &&
        prev.avatar_url === profileData.avatar_url &&
        prev.email === profileData.email
      ) {
        return prev;
      }
      return profileData;
    });

    return {
      uid: resolvedPrimary,
      email,
      profileData,
      allUuids,
      allIdentifiers: Array.from(identifierSet),
    };
  }, []);

  // Fetch conversations via cached Supabase reads scoped to active Band vs. Personal workspace
  const fetchInboxConversations = useCallback(
    async (opts?: { forceFresh?: boolean }) => {
      setRefreshing(true);
      const activeScope = workspaceScopeRef.current;
      const { uid, email, allUuids, allIdentifiers } = await resolveCurrentUser();

      if (allUuids.length === 0) {
        const cached = readCachedConversations(
          [uid || '', email || ''].filter(Boolean),
          activeScope.scopeKey
        );
        if (cached.length > 0) {
          setConversations((prev) => (prev.length > 0 ? prev : cached));
        }
        setLoading(false);
        setRefreshing(false);
        return;
      }

      // Hydrate scoped cache immediately if state is still empty
      const cached = readCachedConversations(
        [...allUuids, ...(email ? [email] : [])],
        activeScope.scopeKey
      );
      if (cached.length > 0) {
        setConversations((prev) => (prev.length === 0 ? cached : prev));
      }

      try {
        if (opts?.forceFresh) {
          invalidateSupabaseQueryCache('nexus_chats:user:');
        }
        const messages = await fetchCachedUserNexusChats(supabase, allUuids, { limit: 80 });

        if (!messages || messages.length === 0) {
          setConversations([]);
          writeCachedConversations(
            [...allUuids, ...(email ? [email] : [])],
            [],
            activeScope.scopeKey
          );
          setLoading(false);
          setRefreshing(false);
          return;
        }

        // Hydrate partner profiles from cached directory first, then targeted lookup only for missing UUIDs
        const profileMap = new Map<string, any>();
        const registerProfile = (p: any) => {
          if (!p) return;
          if (p.id) {
            profileMap.set(p.id, p);
            profileMap.set(String(p.id).toLowerCase(), p);
          }
          if (p.email) profileMap.set(String(p.email).toLowerCase().trim(), p);
          if (p.console_handle) profileMap.set(String(p.console_handle).toLowerCase().trim(), p);
        };

        const directoryProfiles = await fetchCachedProfilesDirectory(supabase, { limit: 150 });
        (directoryProfiles || []).forEach(registerProfile);
        (allProfilesRef.current || []).forEach(registerProfile);
        (discoverProfilesRef.current || []).forEach(registerProfile);

        // Register current user's own workspace metadata & owned bands so cross-workspace
        // conversations resolve exact brand names and logos without personal-avatar bleed.
        const selfProf = userProfileRef.current || initialUserProfileRef.current;
        if (selfProf) {
          registerProfile(selfProf);
          const selfUid = String(uid || selfProf.id || '').trim();
          if (selfUid) {
            const selfUidLower = selfUid.toLowerCase();
            profileMap.set(`personal:${selfUidLower}`, selfProf);
            const promEntId = String(
              selfProf?.promoter_id ||
                selfProf?.registered_promoter_id ||
                selfProf?.promoter_metadata?.id ||
                selfUid
            ).trim();
            const promMeta = {
              id: promEntId,
              display_name:
                selfProf?.promoter_metadata?.brand_name ||
                selfProf?.promoter_metadata?.agency_name ||
                selfProf?.promoter_metadata?.business_name ||
                selfProf?.promoter_agency ||
                'Promoter Workspace',
              logo_url: selfProf?.promoter_metadata?.logo_url || selfProf?.promoter_logo || undefined,
              promoter_metadata: selfProf?.promoter_metadata,
            };
            profileMap.set(`promoter:${selfUidLower}`, promMeta);
            profileMap.set(`promoter:${promEntId.toLowerCase()}`, promMeta);

            profileMap.set(`creative:${selfUidLower}`, {
              id: selfUid,
              display_name:
                selfProf?.creative_name ||
                selfProf?.creative_metadata?.brand_name ||
                selfProf?.creative_metadata?.studio_name ||
                'Creative Studio',
              logo_url: selfProf?.creative_metadata?.logo_url || selfProf?.creative_logo || undefined,
              creative_metadata: selfProf?.creative_metadata,
            });

            profileMap.set(`label:${selfUidLower}`, {
              id: selfUid,
              display_name:
                selfProf?.label_company_name ||
                selfProf?.label_name ||
                selfProf?.label_metadata?.label_company_name ||
                selfProf?.label_metadata?.label_name ||
                selfProf?.label_metadata?.brand_name ||
                'Record Label',
              logo_url: selfProf?.label_metadata?.logo_url || selfProf?.label_logo || undefined,
              label_metadata: selfProf?.label_metadata,
            });

            profileMap.set(`venue:${selfUidLower}`, {
              id: selfUid,
              display_name:
                selfProf?.venue_name ||
                selfProf?.venue_metadata?.name ||
                selfProf?.venue_metadata?.brand_name ||
                'Venue Workspace',
              logo_url: selfProf?.venue_metadata?.logo_url || undefined,
              venue_metadata: selfProf?.venue_metadata,
            });
          }
        }
        (myOwnedBandsRef.current || []).forEach((b: any) => {
          if (!b?.id) return;
          const bIdLower = String(b.id).toLowerCase();
          const bandMeta = {
            id: b.id,
            band_name: b.band_name || b.name,
            name: b.band_name || b.name,
            logo_url: b.logo_url || b.avatar_url || b.logo || undefined,
            avatar_url: b.logo_url || b.avatar_url || b.logo || undefined,
            account_type: 'BAND',
          };
          profileMap.set(`band:${bIdLower}`, bandMeta);
          if (!profileMap.has(bIdLower)) {
            profileMap.set(bIdLower, bandMeta);
          }
        });

        const missingIds = new Set<string>();
        const missingBandScopeIds = new Set<string>();
        const myLowerSet = new Set(allIdentifiers.map((id) => id.toLowerCase()));

        messages.forEach((msg: any) => {
          const parsed = parseChatMessagePayload(msg);
          [parsed.senderBandId, parsed.recipientBandId, parsed.bandId].forEach((bId) => {
            if (bId && isValidUuid(String(bId))) {
              const lower = String(bId).toLowerCase();
              if (!profileMap.has(`band:${lower}`)) {
                missingBandScopeIds.add(String(bId));
              }
            }
          });
          if (parsed.group) {
            (parsed.group.members || []).forEach((m) => {
              if (m?.id && !profileMap.has(String(m.id).toLowerCase())) {
                missingIds.add(String(m.id));
              }
            });
          } else {
            const isMe = myLowerSet.has(String(msg.sender_id || '').toLowerCase());
            const partner = isMe ? msg.receiver_id || msg.recipient_id : msg.sender_id;
            if (
              partner &&
              !myLowerSet.has(String(partner).toLowerCase()) &&
              !profileMap.has(String(partner).toLowerCase())
            ) {
              missingIds.add(String(partner));
            }
          }
        });

        const missingUuidArr = Array.from(missingIds).filter((id) => isValidUuid(id));
        if (missingUuidArr.length > 0) {
          const { data: extraProfiles } = await selectProfilesSafe((cols) =>
            supabase.from('profiles').select(cols).in('id', missingUuidArr.slice(0, 40))
          );
          (extraProfiles || []).forEach(registerProfile);

          // Fallback to bands table when a DM partner ID corresponds to a band record
          missingUuidArr.forEach((id) => {
            if (!profileMap.has(id) && !profileMap.has(id.toLowerCase())) {
              missingBandScopeIds.add(id);
            }
          });
        }

        const unresolvedBandIds = Array.from(missingBandScopeIds).slice(0, 40);
        if (unresolvedBandIds.length > 0) {
          try {
            const { data: bandRows } = await supabase
              .from('bands')
              .select('id, creator_id, band_name, logo_url, avatar_url, custom_slug')
              .in('id', unresolvedBandIds);
            (bandRows || []).forEach((b: any) => {
              if (!b?.id) return;
              const bMeta = {
                id: b.id,
                band_name: b.band_name,
                full_name: b.band_name,
                console_handle: b.custom_slug || undefined,
                logo_url: b.logo_url || b.avatar_url || undefined,
                avatar_url: b.logo_url || b.avatar_url || undefined,
                account_type: 'BAND',
              };
              profileMap.set(`band:${String(b.id).toLowerCase()}`, bMeta);
              registerProfile(bMeta);
            });
          } catch (_) {}
        }

        const aggregated = aggregateInboxConversations(
          messages,
          allIdentifiers,
          profileMap,
          activeScope
        ).map((conv) => {
          if (conv.isGroup && conv.members) {
            const enrichedMembers = conv.members.map((m) => {
              const p = profileMap.get(m.id) || profileMap.get(m.id.toLowerCase());
              if (!p) return m;
              return {
                ...m,
                name: resolveInboxDisplayName(p, m.name, m.id),
                avatarUrl: m.avatarUrl || p.avatar_url || p.logo_url || undefined,
                role: m.role || (p.account_type || 'USER').toUpperCase(),
                email: m.email || p.email,
              };
            });
            return {
              ...conv,
              members: enrichedMembers,
              profileName:
                conv.groupName || formatDefaultGroupName(enrichedMembers, allIdentifiers),
            };
          }
          return conv;
        });

        setConversations((prev) => {
          const activeDrafts = prev.filter(
            (p) =>
              !aggregated.some(
                (a) => String(a.contactId).toLowerCase() === String(p.contactId).toLowerCase()
              ) && selectedContactRef.current?.contactId === p.contactId
          );
          const merged = [...activeDrafts, ...aggregated];
          writeCachedConversations(
            [...allUuids, ...(email ? [email] : [])],
            merged,
            activeScope.scopeKey
          );
          return merged;
        });

        if (selectedContactRef.current?.contactId) {
          const activeCid = String(selectedContactRef.current.contactId).toLowerCase();
          const hydratedMatch = aggregated.find(
            (a) => String(a.contactId).toLowerCase() === activeCid
          );
          if (hydratedMatch) {
            setSelectedContact((prev) =>
              prev && String(prev.contactId).toLowerCase() === activeCid
                ? {
                    ...prev,
                    ...hydratedMatch,
                    isRead: true,
                    unreadCount: 0,
                  }
                : prev
            );
          }
        }
      } catch (err) {
        console.error('[InboxTerminal] Exception querying inbox conversations:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [resolveCurrentUser]
  );

  // Fetch thread messages for either a 1-on-1 DM or a Group Thread (with pagination & reaction hydration)
  const fetchThreadMessages = useCallback(
    async (target: InboxConversation | string, opts?: { limit?: number; isLoadOlder?: boolean }) => {
      const targetConv: InboxConversation | null =
        typeof target === 'string'
          ? conversationsRef.current.find((c) => c.contactId === target) || {
              contactId: target,
              profileName: target,
              lastMessage: '',
              timestamp: new Date().toISOString(),
              isRead: true,
              isGroup: target.startsWith('grp_'),
              groupId: target.startsWith('grp_') ? target : undefined,
            }
          : target;

      if (!targetConv?.contactId) return;
      const effectiveLimit = Math.min(250, Math.max(50, opts?.limit ?? 50));
      const activeScope = workspaceScopeRef.current;

      if (opts?.isLoadOlder) {
        setLoadingOlderMessages(true);
      } else {
        setThreadLoading(true);
      }

      const { uid, allUuids, allIdentifiers } = await resolveCurrentUser();
      if (allUuids.length === 0 && !uid) {
        setThreadLoading(false);
        setLoadingOlderMessages(false);
        return;
      }

      const activeUuids = allUuids.length > 0 ? allUuids : uid ? [uid] : [];

      try {
        let rawRows: any[] = [];

        if (targetConv.isGroup && targetConv.groupId) {
          const orConditions: string[] = [];
          activeUuids.forEach((myId) => {
            orConditions.push(`sender_id.eq.${myId}`);
            orConditions.push(`receiver_id.eq.${myId}`);
            orConditions.push(`recipient_id.eq.${myId}`);
          });
          const { data } = await supabase
            .from('nexus_chats')
            .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
            .or(orConditions.join(','))
            .order('created_at', { ascending: false })
            .limit(effectiveLimit);

          setHasMoreThreadMessages(Boolean(data && data.length >= effectiveLimit));
          rawRows = (data || []).slice().reverse();
          const timeline = buildThreadTimeline(rawRows, {
            groupId: targetConv.groupId,
            myIds: allIdentifiers,
            scope: activeScope,
          });
          setThreadMessages((prev) => {
            const failedLocal = prev.filter((m) => m.deliveryStatus === 'failed');
            return failedLocal.length > 0 ? [...timeline, ...failedLocal] : timeline;
          });

          const persistedReactions = extractPersistedReactions(rawRows, {
            groupId: targetConv.groupId,
            myIds: allIdentifiers,
            scope: activeScope,
          });
          if (Object.keys(persistedReactions).length > 0) {
            setMessageReactions((prev) => ({ ...prev, ...persistedReactions }));
          }

          // Mark unread incoming group rows as read ONLY when read receipts are enabled
          if (globalReadReceiptsRef.current) {
            const myLower = new Set(allIdentifiers.map((id) => id.toLowerCase()));
            const unreadRowIds = timeline
              .filter(
                (m) =>
                  !myLower.has(m.sender_id.toLowerCase()) &&
                  m.raw?.id &&
                  (m.raw.is_read === false || m.raw.is_read === null)
              )
              .map((m) => m.raw.id);

            rawRows.forEach((r: any) => {
              const parsed = parseChatMessagePayload(r);
              if (
                parsed.group?.groupId === targetConv.groupId &&
                !myLower.has(String(r.sender_id || '').toLowerCase()) &&
                (r.is_read === false || r.is_read === null) &&
                r.id &&
                !unreadRowIds.includes(r.id)
              ) {
                unreadRowIds.push(r.id);
              }
            });

            if (unreadRowIds.length > 0) {
              await supabase
                .from('nexus_chats')
                .update({ is_read: true })
                .in('id', unreadRowIds);
              invalidateSupabaseQueryCache('nexus_chats:user:');
            }
          }
        } else {
          const threadContactId = targetConv.contactId;
          const queryCid = extractDirectUserId(targetConv);
          const queryPairs: string[] = [];
          activeUuids.forEach((myId) => {
            if (isValidUuid(myId) && isValidUuid(queryCid)) {
              queryPairs.push(`and(sender_id.eq.${myId},receiver_id.eq.${queryCid})`);
              queryPairs.push(`and(sender_id.eq.${queryCid},receiver_id.eq.${myId})`);
              queryPairs.push(`and(sender_id.eq.${myId},recipient_id.eq.${queryCid})`);
              queryPairs.push(`and(sender_id.eq.${queryCid},recipient_id.eq.${myId})`);
            } else if (queryCid) {
              queryPairs.push(`and(sender_id.eq.${myId},receiver_id.eq.${queryCid})`);
              queryPairs.push(`and(sender_id.eq.${queryCid},receiver_id.eq.${myId})`);
            }
          });

          const { data, error } = await supabase
            .from('nexus_chats')
            .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
            .or(queryPairs.join(','))
            .order('created_at', { ascending: false })
            .limit(effectiveLimit);

          if (!error && data) {
            setHasMoreThreadMessages(data.length >= effectiveLimit);
            rawRows = data.slice().reverse();
          } else {
            const orFallback = activeUuids
              .flatMap((myId) => [
                `sender_id.eq.${myId}`,
                `receiver_id.eq.${myId}`,
                `recipient_id.eq.${myId}`,
              ])
              .concat(
                queryCid
                  ? [`sender_id.eq.${queryCid}`, `receiver_id.eq.${queryCid}`, `recipient_id.eq.${queryCid}`]
                  : []
              )
              .join(',');
            const { data: fallbackData } = await supabase
              .from('nexus_chats')
              .select('id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at')
              .or(orFallback)
              .order('created_at', { ascending: false })
              .limit(effectiveLimit);
            setHasMoreThreadMessages(Boolean(fallbackData && fallbackData.length >= effectiveLimit));
            rawRows = (fallbackData || []).slice().reverse();
          }

          const timeline = buildThreadTimeline(rawRows, {
            contactId: threadContactId,
            myIds: allIdentifiers,
            scope: activeScope,
          });
          setThreadMessages((prev) => {
            const failedLocal = prev.filter((m) => m.deliveryStatus === 'failed');
            return failedLocal.length > 0 ? [...timeline, ...failedLocal] : timeline;
          });

          const persistedReactions = extractPersistedReactions(rawRows, {
            contactId: threadContactId,
            myIds: allIdentifiers,
            scope: activeScope,
          });
          if (Object.keys(persistedReactions).length > 0) {
            setMessageReactions((prev) => ({ ...prev, ...persistedReactions }));
          }

          // Mark only inbound unread rows for this specific cross-workspace thread as read
          if (
            globalReadReceiptsRef.current &&
            (targetConv.isInternalWorkspace || threadContactId.startsWith('ws::'))
          ) {
            const myLower = new Set(allIdentifiers.map((id) => id.toLowerCase()));
            const unreadWsIds = timeline
              .filter(
                (m) =>
                  !isMessageOutboundForScope(m.raw || m, m, myLower, activeScope) &&
                  m.raw?.id &&
                  (m.raw.is_read === false || m.raw.is_read === null)
              )
              .map((m) => String(m.raw.id));
            if (unreadWsIds.length > 0) {
              await markChatAsRead(threadContactId, uid || currentUserId || undefined, {
                scopeKey: activeScope.scopeKey,
                userEmail: userProfileRef.current?.email,
                messageIds: unreadWsIds,
              });
              invalidateSupabaseQueryCache('nexus_chats:user:');
            }
          }
        }

        setConversations((prev) =>
          prev.map((c) =>
            c.contactId === targetConv.contactId
              ? { ...c, isRead: true, unread: 0, unreadCount: 0 }
              : c
          )
        );
      } catch (e) {
        console.error('[InboxTerminal] Exception querying thread messages:', e);
      } finally {
        setThreadLoading(false);
        setLoadingOlderMessages(false);
      }
    },
    [resolveCurrentUser]
  );

  // Fetch real profiles for top active strip via cached profiles directory
  const fetchRealProfilesForStories = useCallback(async () => {
    try {
      const dbProfiles = await fetchCachedProfilesDirectory(supabase, { limit: 100 });

      const combinedList: any[] = [];
      const seenIds = new Set<string>();
      const seenEmails = new Set<string>();
      const seenHandles = new Set<string>();
      const seenNames = new Set<string>();

      const addCombinedProfile = (p: any) => {
        if (!p || !isLegitimateRecipientProfile(p)) return;
        const rawIdStr = String(p.id || '').trim();
        const normId = rawIdStr.replace(/^real-p-/, '').toLowerCase();
        const normEmail = String(p.email || '').toLowerCase().trim();
        const rawHandle = String(p.console_handle || p.handle || '').trim();
        const normHandle = rawHandle.replace(/^@/, '').toLowerCase().trim();
        const rawName = String(p.full_name || p.name || p.profileName || '').trim();
        const normName = rawName.toLowerCase();

        const isDuplicate =
          (normId && seenIds.has(normId)) ||
          (normEmail && seenEmails.has(normEmail)) ||
          (normHandle && seenHandles.has(normHandle)) ||
          (normName && normName !== 'user' && normName !== 'nexus user' && seenNames.has(normName));

        if (isDuplicate) return;

        if (normId) seenIds.add(normId);
        if (normEmail) seenEmails.add(normEmail);
        if (normHandle) seenHandles.add(normHandle);
        if (normName && normName !== 'user' && normName !== 'nexus user') seenNames.add(normName);

        combinedList.push({ ...p, id: rawIdStr.replace(/^real-p-/, '') });
      };

      (dbProfiles || []).forEach((p) => addCombinedProfile(p));
      (allProfilesRef.current || []).forEach((p) =>
        addCombinedProfile({
          id: p.id,
          email: p.email,
          full_name: p.full_name || p.name,
          console_handle: p.console_handle || p.handle,
          avatar_url: p.avatar_url || p.avatar,
          bio: p.bio,
          top_song_title: p.top_song_title || p.favoriteSong,
          update_ticker: p.update_ticker || p.rosterTicker,
          account_type: p.account_type || p.role || 'User',
          genre_tags: p.genre_tags || p.genres,
        })
      );
      (discoverProfilesRef.current || []).forEach((p) =>
        addCombinedProfile({
          id: p.id,
          email: p.email,
          full_name: p.full_name || p.name,
          console_handle: p.console_handle || p.handle,
          avatar_url: p.avatar_url || p.avatar,
          bio: p.bio,
          top_song_title: p.top_song_title || p.favoriteSong,
          update_ticker: p.update_ticker || p.rosterTicker,
          account_type: p.account_type || p.role || 'User',
          genre_tags: p.genre_tags || p.genres,
        })
      );

      const uProf = userProfileRef.current;
      const initProf = initialUserProfileRef.current;
      const activeUserIds = new Set(
        [
          currentUserIdRef.current,
          ...myValidUuidsRef.current,
          initProf?.id,
          uProf?.id,
          uProf?.email?.toLowerCase(),
          uProf?.console_handle?.toLowerCase(),
        ]
          .filter(Boolean)
          .map((v) => String(v).toLowerCase())
      );

      const mappedStories = combinedList
        .filter((p) => {
          if (!p) return false;
          if (p.id && activeUserIds.has(String(p.id).toLowerCase())) return false;
          if (p.email && activeUserIds.has(String(p.email).toLowerCase())) return false;
          if (p.console_handle && activeUserIds.has(String(p.console_handle).toLowerCase())) return false;
          return isLegitimateRecipientProfile(p);
        })
        .map((p) => {
          const rawName = p.full_name || p.name || p.console_handle || 'Nexus User';
          const cleanHandle = p.console_handle
            ? p.console_handle.startsWith('@')
              ? p.console_handle
              : `@${p.console_handle}`
            : '';
          const hasRealUpdate = Boolean(p.update_ticker || p.rosterTicker || p.top_song_title);
          const rawNote =
            p.update_ticker ||
            p.rosterTicker ||
            (p.bio ? (p.bio.length > 70 ? p.bio.substring(0, 67) + '…' : p.bio) : null) ||
            (p.top_song_title
              ? `Listening to: ${p.top_song_title}`
              : p.genre_tags?.length
              ? `Into ${p.genre_tags[0]}`
              : null);

          return {
            id: p.id,
            profileName: rawName,
            handle: cleanHandle,
            avatarUrl: p.avatar_url || p.avatar || '',
            note: rawNote,
            song: p.top_song_title || p.favoriteSong || '',
            accountType: (p.account_type || p.role || 'User').toUpperCase(),
            hasRealUpdate,
            rawProfile: p,
          };
        });

      setRealStories(mappedStories);
    } catch (err) {
      console.error('[InboxTerminal] Error fetching real profiles:', err);
    }
  }, []);

  useEffect(() => {
    fetchRealProfilesForStories();
  }, [allProfiles?.length, discoverProfiles?.length, initialUserProfile?.id, fetchRealProfilesForStories]);

  // Primary Inbox Sync + Auth Subscription + Supabase Realtime Listener (INSERT + UPDATE)
  useEffect(() => {
    fetchInboxConversations();

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user?.id) {
        fetchInboxConversations({ forceFresh: true });
      }
    });

    let externalSyncTimer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      // Ignore self-dispatched events to avoid redundant round-trip fetches
      if (detail?.source === 'inbox_terminal') return;
      if (externalSyncTimer) clearTimeout(externalSyncTimer);
      externalSyncTimer = setTimeout(() => {
        fetchInboxConversations({ forceFresh: true });
      }, 600);
    };
    const handleReadSync = (e: any) => {
      const readChatId = e.detail?.chatId;
      if (readChatId) {
        setConversations((prev) =>
          prev.map((c) =>
            c.contactId === readChatId ? { ...c, isRead: true, unread: 0, unreadCount: 0 } : c
          )
        );
      }
    };
    const handleAllReadSync = () => {
      setConversations((prev) =>
        prev.map((c) => ({ ...c, isRead: true, unread: 0, unreadCount: 0 }))
      );
    };

    window.addEventListener('nexus_chats_updated', handleSync);
    window.addEventListener('nexus_chat_read', handleReadSync);
    window.addEventListener('nexus_all_read', handleAllReadSync);

    const realtimeUserId = currentUserId || initialUserProfile?.id || '';
    const unsubscribeChats = subscribeToUserNexusChats(
      realtimeUserId,
      (payload) => {
        const incomingMessage = payload.new as any;
        if (!incomingMessage) return;

        // Live read-receipt tick update on UPDATE without full reload
        if (payload.eventType === 'UPDATE') {
          if (incomingMessage.id && typeof incomingMessage.is_read === 'boolean') {
            setThreadMessages((prev) =>
              prev.map((m) =>
                m.id === incomingMessage.id || m.raw?.id === incomingMessage.id
                  ? { ...m, is_read: incomingMessage.is_read }
                  : m
              )
            );
          }
          return;
        }

        if (payload.eventType && payload.eventType !== 'INSERT') return;

        const activeUuidLower = new Set(
          [currentUserIdRef.current, ...myValidUuidsRef.current]
            .filter(Boolean)
            .map((id) => String(id).toLowerCase())
        );

        const senderLower = String(incomingMessage.sender_id || '').toLowerCase();
        const recLower = String(
          incomingMessage.receiver_id || incomingMessage.recipient_id || ''
        ).toLowerCase();

        if (
          activeUuidLower.size > 0 &&
          !activeUuidLower.has(senderLower) &&
          !activeUuidLower.has(recLower)
        ) {
          return;
        }

        invalidateSupabaseQueryCache('nexus_chats:user:');
        fetchInboxConversations({ forceFresh: true });

        const currentOpen = selectedContactRef.current;
        if (!currentOpen) return;

        const parsed = parseChatMessagePayload(incomingMessage);
        if (currentOpen.isGroup && currentOpen.groupId) {
          if (parsed.group?.groupId === currentOpen.groupId) {
            fetchThreadMessages(currentOpen);
          }
        } else if (!parsed.group) {
          if (!doesRowMatchInboxScope(incomingMessage, workspaceScopeRef.current)) return;
          const activePartnerUserId = extractDirectUserId(currentOpen);
          if (
            activePartnerUserId &&
            (incomingMessage.sender_id === activePartnerUserId ||
              incomingMessage.receiver_id === activePartnerUserId ||
              incomingMessage.recipient_id === activePartnerUserId)
          ) {
            if (
              !currentOpen.isInternalWorkspace &&
              incomingMessage.sender_id === activePartnerUserId &&
              globalReadReceiptsRef.current
            ) {
              markChatAsRead(incomingMessage.sender_id, currentUserIdRef.current || undefined, {
                scopeKey: workspaceScopeRef.current.scopeKey,
                userEmail: userProfileRef.current?.email,
              });
            }
            fetchThreadMessages(currentOpen);
          }
        }
      },
      '*'
    );

    return () => {
      if (externalSyncTimer) clearTimeout(externalSyncTimer);
      authSub?.subscription?.unsubscribe();
      window.removeEventListener('nexus_chats_updated', handleSync);
      window.removeEventListener('nexus_chat_read', handleReadSync);
      window.removeEventListener('nexus_all_read', handleAllReadSync);
      unsubscribeChats();
    };
  }, [
    currentUserId,
    initialUserProfile?.id,
    workspaceScope.scopeKey,
    fetchInboxConversations,
    fetchThreadMessages,
  ]);

  const handleSelectThread = useCallback(
    async (chat: InboxConversation) => {
      if (!chat?.contactId) return;

      setThreadMessages((prev) =>
        prev.map((m) =>
          chat.isGroup || m.sender_id === chat.contactId ? { ...m, is_read: true } : m
        )
      );
      setConversations((prev) =>
        prev.map((c) =>
          c.contactId === chat.contactId
            ? { ...c, isRead: true, unread: 0, unreadCount: 0 }
            : c
        )
      );

      window.dispatchEvent(
        new CustomEvent('nexus_chat_read', { detail: { chatId: chat.contactId } })
      );

      if (
        !chat.isGroup &&
        !chat.isInternalWorkspace &&
        !chat.contactId.startsWith('ws::') &&
        globalReadReceiptsRef.current
      ) {
        await markChatAsRead(chat.contactId, currentUserId || undefined, {
          scopeKey: workspaceScopeRef.current.scopeKey,
          userEmail: userProfileRef.current?.email,
        });
      }
    },
    [currentUserId]
  );

  const handleSelectContact = useCallback(
    (chat: InboxConversation) => {
      setSelectedContact(chat);
      setReplyingToMsg(null);
      setShowThreadSearch(false);
      setThreadSearchQuery('');
      setActiveMatchIdx(0);
      setThreadPageLimit(50);
      setHasMoreThreadMessages(false);
      handleSelectThread(chat);
      fetchThreadMessages(chat, { limit: 50 });
    },
    [handleSelectThread, fetchThreadMessages]
  );

  useEffect(() => {
    const activeId = selectedContact?.contactId || null;
    setActiveDmThreadId(activeId);
    onActiveThreadChange?.(activeId);
    window.dispatchEvent(
      new CustomEvent('nexus_social_subtab_changed', {
        detail: { tab: 'messages', activeThreadId: activeId },
      })
    );
    return () => {
      setActiveDmThreadId(null);
      onActiveThreadChange?.(null);
    };
  }, [selectedContact?.contactId, onActiveThreadChange]);

  const lastOpenThreadEventRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  const openThreadByDetail = useCallback(
    (detail: any) => {
      const rawContactId = detail?.groupId || detail?.profile_id || detail?.senderId || detail?.id;
      if (!rawContactId) return;
      const contactId = String(rawContactId).trim();
      const dedupeKey = `${contactId.toLowerCase()}::${String(detail?.recipientWorkspaceType || detail?.targetWorkspaceType || detail?.workspaceType || '').toLowerCase()}`;
      const now = Date.now();
      if (
        lastOpenThreadEventRef.current.key === dedupeKey &&
        now - lastOpenThreadEventRef.current.ts < 150
      ) {
        return;
      }
      lastOpenThreadEventRef.current = { key: dedupeKey, ts: now };

      const rawName = String(detail.name || detail.username || detail.senderName || 'Contact')
        .replace(/^💬\s*Direct Message from\s+/i, '')
        .replace(/^💬\s*New Direct Message/i, '')
        .replace(/^💬\s*/i, '')
        .trim();
      const profileName = rawName || 'Contact';
      const avatarUrl = detail.avatar_url || detail.avatar;
      const isGroupThread = Boolean(detail.isGroup || contactId.startsWith('grp_'));

      const matched = conversationsRef.current.find(
        (c) => String(c.contactId).toLowerCase() === contactId.toLowerCase()
      );
      if (matched) {
        handleSelectContact(matched);
      } else {
        const wsParsed = parseWorkspaceContactId(contactId);
        const targetWorkspaceType =
          detail.recipientWorkspaceType || detail.targetWorkspaceType || wsParsed?.workspaceType;
        const targetEntityId =
          detail.recipientEntityId ?? detail.targetEntityId ?? wsParsed?.entityId ?? null;
        const newContact: InboxConversation = {
          contactId,
          recipientUserId: detail.recipientUserId || wsParsed?.userId || (isGroupThread ? undefined : contactId),
          profileName,
          avatarUrl,
          lastMessage: '',
          timestamp: new Date().toISOString(),
          isRead: true,
          unreadCount: 0,
          isGroup: isGroupThread,
          groupId: isGroupThread ? contactId : undefined,
          groupName: isGroupThread ? profileName : undefined,
          members: Array.isArray(detail.members) ? detail.members : undefined,
          workspaceType: detail.workspaceType || detail.senderWorkspaceType || undefined,
          bandId: detail.bandId ?? detail.senderBandId ?? null,
          promoterId: detail.promoterId ?? detail.senderPromoterId ?? null,
          targetWorkspaceType,
          targetEntityId,
          targetBandId: detail.recipientBandId ?? detail.targetBandId ?? (targetWorkspaceType === 'band' ? targetEntityId : null),
          targetPromoterId: detail.recipientPromoterId ?? detail.targetPromoterId ?? (targetWorkspaceType === 'promoter' ? targetEntityId : null),
          isInternalWorkspace: Boolean(detail.isInternalWorkspace || wsParsed),
          roleBadge: (detail.role || detail.role_badge || (isGroupThread ? 'GROUP' : targetWorkspaceType || 'USER')).toUpperCase(),
        };
        setConversations((prev) => {
          if (
            prev.some(
              (c) => String(c.contactId).toLowerCase() === contactId.toLowerCase()
            )
          ) {
            return prev;
          }
          return [newContact, ...prev];
        });
        handleSelectContact(newContact);
      }
    },
    [handleSelectContact]
  );

  useEffect(() => {
    // Auto-minimize any open floating chat head when entering the full Inbox view
    window.dispatchEvent(new CustomEvent('nexus_inbox_mounted'));

    const handleOpenEvent = (e: any) => {
      openThreadByDetail(e?.detail);
    };

    const pending = consumePendingDmThread();
    if (pending?.profile_id) {
      openThreadByDetail(pending);
    }

    window.addEventListener('nexus_open_chat', handleOpenEvent);
    window.addEventListener('nexus_open_chat_thread', handleOpenEvent);
    window.addEventListener('nexus_open_inbox_thread', handleOpenEvent);
    return () => {
      window.removeEventListener('nexus_open_chat', handleOpenEvent);
      window.removeEventListener('nexus_open_chat_thread', handleOpenEvent);
      window.removeEventListener('nexus_open_inbox_thread', handleOpenEvent);
    };
  }, [openThreadByDetail]);

  /**
   * Dispatch a group message (text, attachment, rich cards, replies, reactions, or system action) across all recipients
   */
  const dispatchGroupEnvelope = useCallback(
    async (
      targetGroup: InboxConversation,
      opts: {
        text: string;
        mediaUrl?: string;
        attachment?: FileAttachmentPayload;
        systemAction?: GroupSystemAction;
        replyTo?: ReplyReference;
        audioCard?: AudioCardPayload;
        offerCard?: OfferCardPayload;
        reactionUpdate?: ReactionUpdatePayload;
        existingTempId?: string;
      }
    ) => {
      const { uid, profileData } = await resolveCurrentUser();
      const myUid = uid || currentUserId;
      if (!myUid || !targetGroup.groupId) return;

      const activeScope = workspaceScopeRef.current;
      const senderDisplayName =
        isBandWorkspace && (activeBand?.name || activeBand?.band_name)
          ? activeBand.name || activeBand.band_name
          : profileData?.full_name ||
            profileData?.name ||
            profileData?.console_handle ||
            userProfile?.full_name ||
            userProfile?.name ||
            'You';
      const senderAvatar =
        isBandWorkspace && (activeBand?.logo_url || activeBand?.avatar_url || activeBand?.logo)
          ? activeBand.logo_url || activeBand.avatar_url || activeBand.logo
          : profileData?.avatar_url ||
            profileData?.avatar ||
            userProfile?.avatar_url ||
            userProfile?.avatar;

      const membersMap = new Map<string, GroupMember>();
      membersMap.set(myUid.toLowerCase(), {
        id: myUid,
        name: senderDisplayName,
        avatarUrl: senderAvatar,
        role: isBandWorkspace ? 'BAND' : (profileData?.account_type || 'USER').toUpperCase(),
      });
      (targetGroup.members || []).forEach((m) => {
        if (m?.id) membersMap.set(m.id.toLowerCase(), m);
      });
      const fullMembers = Array.from(membersMap.values());

      let safeMediaUrl = opts.mediaUrl;
      if (safeMediaUrl && safeMediaUrl.trim().startsWith('data:')) {
        try {
          safeMediaUrl = await uploadChatAttachmentToStorage(safeMediaUrl, myUid);
        } catch (uploadErr: any) {
          setToastMessage(uploadErr?.message || 'Failed to upload attachment to storage.');
          return;
        }
      }

      const msgId = opts.existingTempId || createClientMsgId();
      const nowIso = new Date().toISOString();
      const groupTitle =
        targetGroup.groupName || formatDefaultGroupName(fullMembers, [myUid]);

      const encodedPayload = encodeGroupMessagePayload({
        v: 1,
        groupId: targetGroup.groupId,
        groupName: groupTitle,
        members: fullMembers,
        msgId,
        senderName: senderDisplayName,
        senderAvatar,
        bandId: activeScope.bandId,
        promoterId: activeScope.promoterId,
        threadType: activeScope.workspaceType === 'promoter' ? 'booking' : undefined,
        workspaceType: activeScope.workspaceType,
        text: opts.text,
        mediaUrl: safeMediaUrl,
        attachment: opts.attachment,
        systemAction: opts.systemAction,
        replyTo: opts.replyTo,
        audioCard: opts.audioCard,
        offerCard: opts.offerCard,
        reactionUpdate: opts.reactionUpdate,
      });

      const isSilentReaction = Boolean(opts.reactionUpdate);

      if (!isSilentReaction) {
        const optimisticEntry: HydratedThreadMessage = {
          id: msgId,
          sender_id: myUid,
          created_at: nowIso,
          is_read: true,
          textContent: opts.text,
          mediaUrl: safeMediaUrl,
          attachment: opts.attachment,
          replyTo: opts.replyTo,
          audioCard: opts.audioCard,
          offerCard: opts.offerCard,
          bandId: activeScope.bandId,
          workspaceType: activeScope.workspaceType,
          senderName: senderDisplayName,
          senderAvatar,
          deliveryStatus: 'sending',
          retryPayload: {
            text: opts.text,
            mediaUrl: safeMediaUrl,
            attachment: opts.attachment,
            replyTo: opts.replyTo,
            audioCard: opts.audioCard,
            offerCard: opts.offerCard,
          },
          isSystemEvent: Boolean(opts.systemAction),
          group: {
            v: 1,
            groupId: targetGroup.groupId,
            groupName: groupTitle,
            members: fullMembers,
            msgId,
            senderName: senderDisplayName,
            senderAvatar,
            bandId: activeScope.bandId,
            workspaceType: activeScope.workspaceType,
            text: opts.text,
            mediaUrl: safeMediaUrl,
            attachment: opts.attachment,
            systemAction: opts.systemAction,
            replyTo: opts.replyTo,
            audioCard: opts.audioCard,
            offerCard: opts.offerCard,
          },
          raw: { id: msgId, sender_id: myUid, created_at: nowIso, message: encodedPayload },
        };

        setThreadMessages((prev) => {
          if (selectedContactRef.current?.groupId !== targetGroup.groupId) return prev;
          if (opts.existingTempId) {
            return prev.map((m) => (m.id === opts.existingTempId ? optimisticEntry : m));
          }
          return [...prev, optimisticEntry];
        });

        const fallbackSummary = opts.audioCard
          ? opts.audioCard.kind === 'voice'
            ? '🎤 Voice note'
            : `🎵 Demo: ${opts.audioCard.title}`
          : opts.offerCard
          ? `📋 ${opts.offerCard.title}`
          : opts.attachment
          ? `📎 ${opts.attachment.name}`
          : safeMediaUrl
          ? 'Sent an attachment'
          : 'Message';
        const lastPreview = opts.systemAction
          ? opts.text
          : `You: ${opts.text || fallbackSummary}`;

        setConversations((prev) =>
          prev.map((c) =>
            c.contactId === targetGroup.contactId
              ? {
                  ...c,
                  groupName: groupTitle,
                  profileName: groupTitle,
                  members: fullMembers,
                  roleBadge: `GROUP · ${Math.max(2, fullMembers.length)}`,
                  lastMessage: lastPreview,
                  timestamp: nowIso,
                  isRead: true,
                  unread: 0,
                  unreadCount: 0,
                }
              : c
          )
        );
      }

      const recipientIds = fullMembers
        .map((m) => m.id)
        .filter((id) => id && id.toLowerCase() !== myUid.toLowerCase() && isValidUuid(id));

      if (recipientIds.length === 0) return;

      let serverDispatched = false;
      let dispatchErrorMsg = '';
      try {
        const accessToken = await getSupabaseAccessToken();
        if (accessToken) {
          const apiRes = await authFetch('/api/social/group-dm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              groupId: targetGroup.groupId,
              groupName: groupTitle,
              recipientIds,
              encodedPayload,
              previewText: opts.text || (opts.attachment ? `📎 ${opts.attachment.name}` : 'Sent an attachment'),
              senderId: myUid,
              senderName: senderDisplayName,
              senderAvatar,
              bandId: activeScope.bandId,
              promoterId: activeScope.promoterId,
              workspaceType: activeScope.workspaceType,
            }),
          });
          if (apiRes.ok) {
            serverDispatched = true;
          } else {
            const errJson = await apiRes.json().catch(() => null);
            dispatchErrorMsg = errJson?.error || `Server error (${apiRes.status})`;
          }
        }
      } catch (err: any) {
        dispatchErrorMsg = err?.message || 'Network error sending group message';
      }

      let delivered = serverDispatched;
      if (!serverDispatched) {
        const rows = recipientIds.map((rid) => ({
          sender_id: myUid,
          receiver_id: rid,
          recipient_id: rid,
          message: encodedPayload,
          content: encodedPayload,
          is_read: false,
          created_at: nowIso,
        }));
        const { error } = await supabase.from('nexus_chats').insert(rows);
        if (error) {
          console.error('[InboxTerminal] Group fan-out insert error:', error.message);
          dispatchErrorMsg = error.message || dispatchErrorMsg || 'Failed to deliver group message.';
        } else {
          delivered = true;
          if (!isSilentReaction) {
            recipientIds.forEach((rid) => {
              const memberObj = fullMembers.find((m) => m.id === rid);
              pushManager
                .sendPushToServer({
                  userId: rid,
                  userEmail: memberObj?.email,
                  excludeUserId: myUid,
                  excludeUserEmail: userProfile?.email,
                  title: `💬 ${groupTitle}`,
                  body: `${senderDisplayName}: ${(opts.text || 'Sent an attachment').slice(0, 110)}`,
                  category: 'direct_messages',
                  targetTab: 'messages',
                  priority: 'P1',
                  tag: `nexus-group-${targetGroup.groupId}`,
                  data: {
                    senderId: myUid,
                    senderName: senderDisplayName,
                    groupId: targetGroup.groupId,
                  },
                })
                .catch(() => {});
            });
          }
        }
      }

      if (!isSilentReaction) {
        if (!delivered) {
          setThreadMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? {
                    ...m,
                    deliveryStatus: 'failed',
                    deliveryError: dispatchErrorMsg || 'Failed to deliver message. Tap retry.',
                  }
                : m
            )
          );
          setToastMessage(dispatchErrorMsg || 'Message failed to send. Tap Retry on the message.');
          return;
        }
        setThreadMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: 'sent', deliveryError: undefined } : m))
        );
      }

      invalidateSupabaseQueryCache('nexus_chats:user:');
      window.dispatchEvent(
        new CustomEvent('nexus_chats_updated', { detail: { source: 'inbox_terminal' } })
      );
    },
    [currentUserId, resolveCurrentUser, userProfile, isBandWorkspace, activeBand]
  );

  // Composer Handlers (1-on-1, Cross-Workspace & Group)
  const handleStartNewMessageWithContact = (contact: ComposerContact) => {
    if (contact.isOwnWorkspace && contact.workspaceType) {
      const wsContactId = buildWorkspaceContactId(
        contact.workspaceType,
        contact.entityId,
        contact.id
      );
      const existingWs = conversations.find(
        (c) => !c.isGroup && c.contactId.toLowerCase() === wsContactId.toLowerCase()
      );
      if (existingWs) {
        handleSelectContact(existingWs);
      } else {
        const newWsConv: InboxConversation = {
          contactId: wsContactId,
          recipientUserId: contact.id,
          email: contact.email,
          profileName: contact.name,
          avatarUrl: contact.avatar,
          lastMessage: '',
          timestamp: new Date().toISOString(),
          isRead: true,
          unreadCount: 0,
          roleBadge: contact.role || formatWorkspaceRoleBadge(contact.workspaceType),
          isGroup: false,
          workspaceType: workspaceScope.workspaceType,
          bandId: workspaceScope.bandId ?? null,
          promoterId: workspaceScope.promoterId ?? null,
          targetWorkspaceType: contact.workspaceType,
          targetEntityId: contact.entityId ?? contact.id,
          targetBandId: contact.bandId ?? (contact.workspaceType === 'band' ? contact.entityId ?? null : null),
          targetPromoterId:
            contact.promoterId ?? (contact.workspaceType === 'promoter' ? contact.entityId ?? contact.id : null),
          isInternalWorkspace: true,
        };
        setConversations((prev) => [newWsConv, ...prev]);
        handleSelectContact(newWsConv);
      }
      setIsNewMessageModalOpen(false);
      return;
    }

    const contactNormId = String(contact.id || '').replace(/^real-p-/, '').toLowerCase().trim();
    const contactNormName = String(contact.name || '').toLowerCase().trim();

    const existing = conversations.find((c) => {
      if (c.isGroup || c.isInternalWorkspace) return false;
      const cNormId = String(c.contactId || '').replace(/^real-p-/, '').toLowerCase().trim();
      const cNormName = String(c.profileName || '').toLowerCase().trim();
      return (
        (contactNormId && cNormId === contactNormId) ||
        (contactNormName && cNormName === contactNormName)
      );
    });

    if (existing) {
      handleSelectContact(existing);
    } else {
      const newConv: InboxConversation = {
        contactId: contact.id,
        recipientUserId: contact.id,
        email: contact.email,
        profileName: contact.name,
        avatarUrl: contact.avatar,
        lastMessage: '',
        timestamp: new Date().toISOString(),
        isRead: true,
        unreadCount: 0,
        roleBadge: contact.role || 'USER',
        isGroup: false,
      };
      setConversations((prev) => [newConv, ...prev]);
      handleSelectContact(newConv);
    }
    setIsNewMessageModalOpen(false);
  };

  const handleCreateGroupChat = async (selectedMembers: GroupMember[], requestedGroupName: string) => {
    const { uid, profileData } = await resolveCurrentUser();
    const myUid = uid || currentUserId || 'me';
    const myName =
      profileData?.full_name ||
      profileData?.name ||
      profileData?.console_handle ||
      userProfile?.full_name ||
      userProfile?.name ||
      'You';
    const myAvatar =
      profileData?.avatar_url || profileData?.avatar || userProfile?.avatar_url || userProfile?.avatar;

    const allMembers: GroupMember[] = [
      {
        id: myUid,
        name: myName,
        avatarUrl: myAvatar,
        role: (profileData?.account_type || 'USER').toUpperCase(),
      },
      ...selectedMembers.filter((m) => m.id.toLowerCase() !== myUid.toLowerCase()),
    ];

    const finalGroupName =
      requestedGroupName.trim() || formatDefaultGroupName(allMembers, [myUid]);
    const groupId = createGroupId();
    const nowIso = new Date().toISOString();

    const newGroupConv: InboxConversation = {
      contactId: groupId,
      groupId,
      groupName: finalGroupName,
      profileName: finalGroupName,
      isGroup: true,
      members: allMembers,
      lastMessage: `${myName.split(' ')[0]} created the group`,
      timestamp: nowIso,
      isRead: true,
      unreadCount: 0,
      unread: 0,
      roleBadge: `GROUP · ${allMembers.length}`,
    };

    setConversations((prev) => [newGroupConv, ...prev]);
    setSelectedContact(newGroupConv);
    setThreadMessages([]);
    setIsNewMessageModalOpen(false);

    await dispatchGroupEnvelope(newGroupConv, {
      text: `${myName.split(' ')[0]} created "${finalGroupName}"`,
      systemAction: 'created',
    });
  };

  // Unified rich + standard message dispatcher (1-on-1 DM and Group Thread) with explicit retry state
  const dispatchThreadMessage = async (opts: {
    text: string;
    mediaUrl?: string | null;
    attachment?: FileAttachmentPayload | null;
    replyTo?: ReplyReference | null;
    audioCard?: AudioCardPayload;
    offerCard?: OfferCardPayload;
    reactionUpdate?: ReactionUpdatePayload;
    existingTempId?: string;
  }) => {
    const contact = selectedContactRef.current;
    const isSilentReaction = Boolean(opts.reactionUpdate);
    if (!contact || (!isSilentReaction && isSending)) return;

    if (!contact.isGroup && blockedContacts[contact.contactId]) {
      setToastMessage('Cannot send message: Contact is blocked.');
      return;
    }

    const trimmed = (opts.text || '').trim();
    let sentMediaUrl = opts.mediaUrl ? opts.mediaUrl.trim() : undefined;
    const sentAttachment = opts.attachment || undefined;
    const replyRef = opts.replyTo || undefined;

    if (trimmed.includes('data:image/') || trimmed.includes('data:audio/')) {
      setToastMessage('Inline base64 media is not allowed in message text. Use the attach button instead.');
      return;
    }

    if (!isSilentReaction) {
      notifyTyping(false);
      setReplyingToMsg(null);
      setIsSending(true);
    }

    const activeScope = workspaceScopeRef.current;
    const tempId = opts.existingTempId || `temp_${Date.now()}`;

    try {
      const myUid = currentUserId || (await resolveCurrentUser()).uid;
      if (!myUid) {
        setToastMessage('Sign in to send messages.');
        return;
      }

      if (sentMediaUrl && sentMediaUrl.startsWith('data:')) {
        try {
          sentMediaUrl = await uploadChatAttachmentToStorage(sentMediaUrl, myUid);
        } catch (uploadErr: any) {
          setToastMessage(uploadErr?.message || 'Image upload failed. Please try again.');
          return;
        }
      }

      if (contact.isGroup && contact.groupId) {
        await dispatchGroupEnvelope(contact, {
          text: trimmed,
          mediaUrl: sentMediaUrl,
          attachment: sentAttachment,
          replyTo: replyRef,
          audioCard: opts.audioCard,
          offerCard: opts.offerCard,
          reactionUpdate: opts.reactionUpdate,
          existingTempId: opts.existingTempId,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const senderDisplayName = myThreadDisplayName;
      const senderAvatar = myThreadAvatar;
      const actualRecipientId = extractDirectUserId(contact);
      const parsedWsContact = parseWorkspaceContactId(contact.contactId);
      const senderWorkspaceType = activeScope.workspaceType;
      const senderEntityId = getScopeEntityId(activeScope) || myUid;
      const targetWorkspaceType = contact.targetWorkspaceType || parsedWsContact?.workspaceType;
      const targetEntityId =
        contact.targetEntityId ??
        parsedWsContact?.entityId ??
        (targetWorkspaceType ? actualRecipientId : null);
      const targetBandId =
        contact.targetBandId ?? (targetWorkspaceType === 'band' ? targetEntityId : null);
      const targetPromoterId =
        contact.targetPromoterId ?? (targetWorkspaceType === 'promoter' ? targetEntityId : null);
      const isSameUserTarget =
        Boolean(actualRecipientId && myUid) &&
        actualRecipientId.toLowerCase() === myUid.toLowerCase();
      const hasDualScope = Boolean(
        contact.isInternalWorkspace ||
          parsedWsContact ||
          targetWorkspaceType ||
          targetEntityId ||
          targetBandId ||
          targetPromoterId
      );

      const isRichPayload = Boolean(
        replyRef ||
          opts.audioCard ||
          opts.offerCard ||
          sentAttachment ||
          opts.reactionUpdate ||
          hasDualScope ||
          activeScope.workspaceType !== 'personal'
      );

      const previewSummary =
        trimmed ||
        (opts.audioCard
          ? opts.audioCard.kind === 'voice'
            ? '🎤 Voice note'
            : `🎵 Demo: ${opts.audioCard.title}`
          : opts.offerCard
          ? `📋 ${opts.offerCard.title}`
          : sentAttachment
          ? `📎 ${sentAttachment.name}`
          : sentMediaUrl
          ? 'Sent an attachment'
          : 'Sent a message');

      if (!isSilentReaction) {
        const optimisticMsg: HydratedThreadMessage = {
          id: tempId,
          sender_id: myUid,
          receiver_id: actualRecipientId,
          recipient_id: actualRecipientId,
          created_at: nowIso,
          is_read: false,
          textContent: trimmed,
          mediaUrl: sentMediaUrl,
          attachment: sentAttachment,
          replyTo: replyRef,
          audioCard: opts.audioCard,
          offerCard: opts.offerCard,
          bandId: activeScope.bandId,
          workspaceType: activeScope.workspaceType,
          senderWorkspaceType,
          senderEntityId,
          senderBandId: activeScope.bandId ?? null,
          senderPromoterId: activeScope.promoterId ?? null,
          recipientWorkspaceType: targetWorkspaceType,
          recipientEntityId: targetEntityId,
          recipientBandId: targetBandId,
          recipientPromoterId: targetPromoterId,
          recipientName: contact.profileName,
          recipientAvatar: contact.avatarUrl,
          senderName: senderDisplayName,
          senderAvatar,
          deliveryStatus: 'sending',
          retryPayload: {
            text: trimmed,
            mediaUrl: sentMediaUrl,
            attachment: sentAttachment,
            replyTo: replyRef,
            audioCard: opts.audioCard,
            offerCard: opts.offerCard,
          },
          isSystemEvent: false,
          raw: {
            id: tempId,
            sender_id: myUid,
            receiver_id: actualRecipientId,
            recipient_id: actualRecipientId,
            created_at: nowIso,
          },
        };

        setThreadMessages((prev) =>
          opts.existingTempId
            ? prev.map((m) => (m.id === opts.existingTempId ? optimisticMsg : m))
            : [...prev, optimisticMsg]
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.contactId === contact.contactId
              ? {
                  ...c,
                  lastMessage: previewSummary,
                  timestamp: nowIso,
                  isRead: true,
                  unread: 0,
                  unreadCount: 0,
                }
              : c
          )
        );
      }

      const recipientEmail =
        contact.email || (actualRecipientId.includes('@') ? actualRecipientId : undefined);

      const encodedRich = isRichPayload
        ? encodeRichMessagePayload({
            v: 1,
            msgId: tempId,
            text: trimmed,
            mediaUrl: sentMediaUrl,
            attachment: sentAttachment,
            replyTo: replyRef,
            audioCard: opts.audioCard,
            offerCard: opts.offerCard,
            reactionUpdate: opts.reactionUpdate,
            bandId: activeScope.bandId,
            promoterId: activeScope.promoterId,
            threadType:
              activeScope.workspaceType === 'promoter' || targetWorkspaceType === 'promoter'
                ? opts.offerCard
                  ? 'offer'
                  : 'booking'
                : undefined,
            workspaceType: activeScope.workspaceType,
            senderName: senderDisplayName,
            senderAvatar,
            senderWorkspaceType,
            senderEntityId,
            senderBandId: activeScope.bandId ?? null,
            senderPromoterId: activeScope.promoterId ?? null,
            ...(hasDualScope
              ? {
                  recipientWorkspaceType: targetWorkspaceType,
                  recipientEntityId: targetEntityId,
                  recipientBandId: targetBandId,
                  recipientPromoterId: targetPromoterId,
                  recipientName: contact.profileName,
                  recipientAvatar: contact.avatarUrl,
                }
              : {}),
          })
        : null;

      let serverDispatched = false;
      let dispatchErrorMsg = '';
      if (actualRecipientId && (!isSameUserTarget || hasDualScope)) {
        try {
          const accessToken = await getSupabaseAccessToken();
          if (accessToken) {
            const apiRes = await authFetch('/api/social/dm', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                recipientId: actualRecipientId,
                recipientEmail,
                message: encodedRich || trimmed || 'Sent an attachment',
                mediaUrl: isRichPayload ? undefined : sentMediaUrl,
                previewText: previewSummary,
                senderId: myUid,
                senderName: senderDisplayName,
                senderAvatar,
                bandId: activeScope.bandId,
                promoterId: activeScope.promoterId,
                threadType:
                  activeScope.workspaceType === 'promoter' || targetWorkspaceType === 'promoter'
                    ? opts.offerCard
                      ? 'offer'
                      : 'booking'
                    : undefined,
                workspaceType: activeScope.workspaceType,
                senderWorkspaceType,
                senderEntityId,
                senderBandId: activeScope.bandId ?? null,
                senderPromoterId: activeScope.promoterId ?? null,
                ...(hasDualScope
                  ? {
                      recipientWorkspaceType: targetWorkspaceType,
                      recipientEntityId: targetEntityId,
                      recipientBandId: targetBandId,
                      recipientPromoterId: targetPromoterId,
                      recipientName: contact.profileName,
                      recipientAvatar: contact.avatarUrl,
                    }
                  : {}),
              }),
            });
            if (apiRes.ok) {
              const apiJson = await apiRes.json().catch(() => null);
              if (!isSilentReaction && apiJson?.message) {
                const hydrated = buildThreadTimeline([apiJson.message], {
                  contactId: contact.contactId,
                  myIds: [myUid, ...myValidUuids],
                  scope: activeScope,
                })[0];
                if (hydrated) {
                  setThreadMessages((prev) =>
                    prev.map((m) => (m.id === tempId ? { ...hydrated, deliveryStatus: 'sent' } : m))
                  );
                }
              }
              serverDispatched = true;
            } else {
              const errJson = await apiRes.json().catch(() => null);
              dispatchErrorMsg = errJson?.error || `Server error (${apiRes.status})`;
            }
          }
        } catch (err: any) {
          dispatchErrorMsg = err?.message || 'Network error delivering message';
        }
      }

      let delivered = serverDispatched;
      if (!serverDispatched) {
        const dbMessageBody =
          encodedRich ||
          (sentMediaUrl
            ? encodeMediaMessagePayload(trimmed, sentMediaUrl)
            : trimmed || 'Sent an attachment');

        const { data, error } = await supabase
          .from('nexus_chats')
          .insert([
            {
              sender_id: myUid,
              receiver_id: actualRecipientId,
              recipient_id: actualRecipientId,
              message: dbMessageBody,
              content: dbMessageBody,
              is_read: false,
            },
          ])
          .select()
          .single();

        if (error) {
          console.error('[InboxTerminal] Error writing DM to Supabase:', error.message);
          dispatchErrorMsg = error.message || dispatchErrorMsg || 'Message failed to deliver.';
        } else {
          delivered = true;
          if (!isSilentReaction && data) {
            const hydrated = buildThreadTimeline([data], {
              contactId: contact.contactId,
              myIds: [myUid, ...myValidUuids],
              scope: activeScope,
            })[0];
            if (hydrated) {
              setThreadMessages((prev) =>
                prev.map((m) => (m.id === tempId ? { ...hydrated, deliveryStatus: 'sent' } : m))
              );
            }
          }

          if (!isSilentReaction && actualRecipientId && !isSameUserTarget) {
            const previewBody = previewSummary.substring(0, 120);
            if (isValidUuid(actualRecipientId)) {
              try {
                const newNotifId =
                  typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `notif_${Date.now()}`;
                await supabase.from('nexus_notifications').insert([
                  {
                    id: newNotifId,
                    user_id: actualRecipientId,
                    actor_id: isValidUuid(myUid) ? myUid : null,
                    title: '💬 NEW MESSAGE',
                    message: `New message from ${senderDisplayName}: "${previewBody.substring(0, 60)}"`,
                    category: 'CHAT',
                    type: 'chat_message',
                    is_read: false,
                    created_at: new Date().toISOString(),
                  },
                ]);
              } catch {}
            }

            pushManager
              .sendPushToServer({
                userId: actualRecipientId,
                userEmail: recipientEmail,
                excludeUserId: myUid,
                excludeUserEmail: userProfile?.email,
                title: `💬 Direct Message from ${senderDisplayName}`,
                body: previewBody,
                category: 'direct_messages',
                targetTab: 'messages',
                priority: 'P1',
                tag: `nexus-dm-${myUid}`,
                data: {
                  senderId: myUid,
                  senderName: senderDisplayName,
                },
              })
              .catch(() => {});
          }
        }
      }

      if (!isSilentReaction) {
        if (!delivered) {
          setThreadMessages((prev) =>
            prev.map((m) =>
              m.id === tempId
                ? {
                    ...m,
                    deliveryStatus: 'failed',
                    deliveryError: dispatchErrorMsg || 'Could not deliver message. Tap retry.',
                  }
                : m
            )
          );
          setToastMessage(dispatchErrorMsg || 'Failed to send message. Tap Retry to try again.');
          return;
        }
        setThreadMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, deliveryStatus: 'sent', deliveryError: undefined } : m))
        );
      }

      invalidateSupabaseQueryCache('nexus_chats:user:');
      window.dispatchEvent(
        new CustomEvent('nexus_chats_updated', { detail: { source: 'inbox_terminal' } })
      );
    } catch (err: any) {
      console.error('[InboxTerminal] Exception sending message:', err);
      if (!isSilentReaction) {
        setThreadMessages((prev) =>
          prev.map((m) =>
            m.id === tempId
              ? {
                  ...m,
                  deliveryStatus: 'failed',
                  deliveryError: err?.message || 'Unexpected send error.',
                }
              : m
          )
        );
        setToastMessage('Failed to send message. Tap Retry to try again.');
      }
    } finally {
      if (!isSilentReaction) {
        setIsSending(false);
      }
    }
  };

  const handleRetryMessage = async (msg: HydratedThreadMessage) => {
    if (!msg?.retryPayload) return;
    await dispatchThreadMessage({
      text: msg.retryPayload.text,
      mediaUrl: msg.retryPayload.mediaUrl,
      attachment: msg.retryPayload.attachment,
      replyTo: msg.retryPayload.replyTo,
      audioCard: msg.retryPayload.audioCard,
      offerCard: msg.retryPayload.offerCard,
      existingTempId: msg.id,
    });
  };

  const handleRemoveFailedMessage = (msgId: string) => {
    setThreadMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  const handleToggleMessageReaction = (msgId: string, emoji: string) => {
    const existing = messageReactions[msgId] || [];
    const wasPresent = existing.includes(emoji);
    const updated = wasPresent ? existing.filter((e) => e !== emoji) : [...existing, emoji];
    setMessageReactions((prev) => ({ ...prev, [msgId]: updated }));

    // Persist reaction toggle as a silent reactionUpdate envelope so it survives reloads
    if (selectedContactRef.current && !String(msgId).startsWith('temp_')) {
      void dispatchThreadMessage({
        text: '',
        reactionUpdate: {
          targetMsgId: msgId,
          emoji,
          action: wasPresent ? 'remove' : 'add',
          userId: currentUserId || 'me',
        },
      });
    }
  };

  // Send message inside active 1-on-1 or Group thread
  const handleSendMessage = async () => {
    if (!selectedContact || (!messageText.trim() && !attachmentUrl && !attachmentDoc) || isSending) {
      return;
    }
    const textToSend = messageText.trim();
    const mediaToSend = attachmentUrl;
    const docToSend = attachmentDoc;
    const replyRef = replyingToRef.current;

    setMessageText('');
    setAttachmentUrl(null);
    setAttachmentDoc(null);
    setShowImageInput(false);

    await dispatchThreadMessage({
      text: textToSend,
      mediaUrl: mediaToSend,
      attachment: docToSend,
      replyTo: replyRef,
    });
  };

  const handleStartReply = (msg: HydratedThreadMessage) => {
    const isSent = myIdentitySet.has(String(msg.sender_id || '').toLowerCase());
    const senderName = isSent
      ? 'You'
      : selectedContact?.isGroup
      ? msg.group?.senderName ||
        selectedContact.members?.find(
          (m) => String(m.id).toLowerCase() === String(msg.sender_id).toLowerCase()
        )?.name ||
        'Member'
      : threadNicknames[selectedContact?.contactId || ''] ||
        selectedContact?.profileName ||
        'Member';

    const excerpt =
      msg.textContent?.trim() ||
      (msg.audioCard
        ? `${msg.audioCard.kind === 'voice' ? 'Voice note' : 'Demo'}: ${msg.audioCard.title}`
        : msg.offerCard
        ? msg.offerCard.title
        : msg.attachment
        ? msg.attachment.name
        : msg.mediaUrl
        ? 'Attachment'
        : 'Message');

    setReplyingToMsg({
      msgId: msg.id,
      senderName,
      excerpt: excerpt.slice(0, 90),
    });
    setTimeout(() => composerInputRef.current?.focus(), 40);
  };

  const handleAcceptOffer = async (card: OfferCardPayload) => {
    const myFirst = myThreadDisplayName.split(' ')[0] || 'Member';
    writePersistedOfferStatus(
      card.id,
      {
        status: 'accepted',
        guarantee: card.guarantee,
        respondedBy: myThreadDisplayName,
        updatedAt: new Date().toISOString(),
      },
      workspaceScopeRef.current.scopeKey
    );
    await dispatchThreadMessage({
      text: '',
      offerCard: {
        id: createClientMsgId(),
        type: 'offer_response',
        targetOfferId: card.id,
        title: card.title,
        guarantee: card.guarantee,
        terms: `Accepted by ${myFirst}`,
        status: 'accepted',
        respondedBy: myThreadDisplayName,
      },
    });
    setToastMessage(`Accepted offer: ${card.title}`);
  };

  const handleCounterOffer = async (
    card: OfferCardPayload,
    counterGuarantee: string,
    note: string
  ) => {
    const myFirst = myThreadDisplayName.split(' ')[0] || 'Member';
    writePersistedOfferStatus(
      card.id,
      {
        status: 'countered',
        guarantee: counterGuarantee,
        respondedBy: myThreadDisplayName,
        updatedAt: new Date().toISOString(),
      },
      workspaceScopeRef.current.scopeKey
    );
    await dispatchThreadMessage({
      text: '',
      offerCard: {
        id: createClientMsgId(),
        type: 'offer_response',
        targetOfferId: card.id,
        title: card.title,
        guarantee: counterGuarantee,
        terms: note || `Counter proposal sent by ${myFirst}`,
        status: 'countered',
        respondedBy: myThreadDisplayName,
      },
    });
    setToastMessage(`Counter offer sent for ${card.title}`);
  };

  const handleViewShowFromCard = (card: OfferCardPayload) => {
    window.dispatchEvent(
      new CustomEvent('nexus_open_show_details', {
        detail: {
          showId: card.showId,
          title: card.title,
          headliner: card.title,
          venue: card.venue,
          date: card.date,
        },
      })
    );
  };

  const persistBlockToggle = async (contactId: string, contactName: string, nextBlocked: boolean) => {
    setBlockedContacts((prev) => ({ ...prev, [contactId]: nextBlocked }));
    if (currentUserId && isValidUuid(currentUserId) && isValidUuid(contactId)) {
      try {
        if (nextBlocked) {
          const { error } = await supabase
            .from('blocks')
            .upsert({ blocker_id: currentUserId, blocked_id: contactId }, { onConflict: 'blocker_id,blocked_id' });
          if (error) {
            const { error: insertErr } = await supabase
              .from('blocks')
              .insert({ blocker_id: currentUserId, blocked_id: contactId });
            if (insertErr && !String(insertErr.message || '').toLowerCase().includes('duplicate')) {
              console.warn('[InboxTerminal] Block persist notice:', insertErr.message);
            }
          }
        } else {
          const { error } = await supabase
            .from('blocks')
            .delete()
            .eq('blocker_id', currentUserId)
            .eq('blocked_id', contactId);
          if (error) console.warn('[InboxTerminal] Unblock persist notice:', error.message);
        }
      } catch (err) {
        console.warn('[InboxTerminal] Block persistence fallback to scopedStorage:', err);
      }
    }
    setToastMessage(nextBlocked ? `Blocked ${contactName}` : `Unblocked ${contactName}`);
  };

  const persistRestrictToggle = async (contactId: string, contactName: string, nextRestricted: boolean) => {
    setRestrictedContacts((prev) => ({ ...prev, [contactId]: nextRestricted }));
    if (currentUserId && isValidUuid(currentUserId) && isValidUuid(contactId)) {
      try {
        if (nextRestricted) {
          const { error } = await supabase
            .from('restricted_profiles')
            .upsert({ restricting_id: currentUserId, restricted_id: contactId }, { onConflict: 'restricting_id,restricted_id' });
          if (error) {
            const { error: insertErr } = await supabase
              .from('restricted_profiles')
              .insert({ restricting_id: currentUserId, restricted_id: contactId });
            if (insertErr && !String(insertErr.message || '').toLowerCase().includes('duplicate')) {
              console.warn('[InboxTerminal] Restrict persist notice:', insertErr.message);
            }
          }
        } else {
          const { error } = await supabase
            .from('restricted_profiles')
            .delete()
            .eq('restricting_id', currentUserId)
            .eq('restricted_id', contactId);
          if (error) console.warn('[InboxTerminal] Unrestrict persist notice:', error.message);
        }
      } catch (err) {
        console.warn('[InboxTerminal] Restrict persistence fallback to scopedStorage:', err);
      }
    }
    setToastMessage(
      nextRestricted ? `Restricted ${contactName}` : `Removed restriction for ${contactName}`
    );
  };

  const persistArchiveToggle = async (contactId: string, contactName: string, nextArchived: boolean) => {
    setArchivedThreads((prev) => ({ ...prev, [contactId]: nextArchived }));
    if (currentUserId && isValidUuid(currentUserId) && contactId) {
      try {
        if (nextArchived) {
          const { error } = await supabase
            .from('hidden_conversations')
            .upsert(
              { user_id: currentUserId, conversation_id: contactId },
              { onConflict: 'user_id,conversation_id' }
            );
          if (error) {
            const { error: insertErr } = await supabase
              .from('hidden_conversations')
              .insert({ user_id: currentUserId, conversation_id: contactId });
            if (insertErr && !String(insertErr.message || '').toLowerCase().includes('duplicate')) {
              console.warn('[InboxTerminal] Archive persist notice:', insertErr.message);
            }
          }
        } else {
          const { error } = await supabase
            .from('hidden_conversations')
            .delete()
            .eq('user_id', currentUserId)
            .eq('conversation_id', contactId);
          if (error) console.warn('[InboxTerminal] Unarchive persist notice:', error.message);
        }
      } catch (err) {
        console.warn('[InboxTerminal] Archive persistence fallback to scopedStorage:', err);
      }
    }
    setToastMessage(
      nextArchived
        ? `Archived conversation with ${contactName}`
        : `Moved ${contactName} back to Inbox`
    );
    if (nextArchived) {
      setSelectedContact(null);
      setShowThreadSettings(false);
    }
  };

  const persistMuteToggle = async (contactId: string, contactName: string, nextMuted: boolean) => {
    setMutedThreads((prev) => ({ ...prev, [contactId]: nextMuted }));
    if (currentUserId && isValidUuid(currentUserId) && contactId) {
      try {
        await supabase
          .from('conversation_participants')
          .update({ is_muted: nextMuted })
          .eq('user_id', currentUserId)
          .eq('conversation_id', contactId);
      } catch (_) {
        // scopedStorage persistence already handles mute state fallback
      }
    }
    setToastMessage(nextMuted ? `Muted ${contactName}` : `Unmuted ${contactName}`);
  };

  const handleReportThread = async (reason: string, details: string) => {
    if (!selectedContact) return;
    try {
      if (handleReportSubmit) {
        await handleReportSubmit(
          selectedContact.contactId,
          reason,
          selectedContact.isGroup ? 'group_thread' : 'user',
          details
        );
      } else {
        if (!currentUserId || !isValidUuid(currentUserId)) {
          throw new Error('Sign in required to submit a report.');
        }
        const { error } = await supabase.from('message_reports').insert({
          reporter_id: currentUserId,
          reported_user_id: !selectedContact.isGroup && isValidUuid(selectedContact.contactId)
            ? selectedContact.contactId
            : null,
          conversation_id: selectedContact.contactId,
          reason,
          details: details || null,
          status: 'open',
        });
        if (error) {
          throw error;
        }
      }
      const msg = `Report submitted for ${selectedContact.profileName}. Our moderation team will review it.`;
      setToastMessage(msg);
      triggerNotification?.(msg);
    } catch (err: any) {
      console.error('[InboxTerminal] Failed to submit thread report:', err);
      const errMsg = 'Could not submit report right now. Please try again.';
      setToastMessage(errMsg);
      triggerNotification?.(errMsg);
    }
  };

  const handleReportMessage = async (msg: HydratedThreadMessage, reason: string) => {
    try {
      if (handleReportSubmit) {
        await handleReportSubmit(msg.id, reason, 'message', msg.textContent?.slice(0, 200));
      } else {
        if (!currentUserId || !isValidUuid(currentUserId)) {
          throw new Error('Sign in required to submit a report.');
        }
        const { error } = await supabase.from('message_reports').insert({
          reporter_id: currentUserId,
          reported_user_id: isValidUuid(msg.sender_id) ? msg.sender_id : null,
          conversation_id: selectedContact?.contactId || null,
          message_id: msg.id,
          reason,
          details: msg.textContent?.slice(0, 200) || null,
          status: 'open',
        });
        if (error) {
          throw error;
        }
      }
      const notice = 'Message reported to moderation.';
      setToastMessage(notice);
      triggerNotification?.(notice);
    } catch (err: any) {
      console.error('[InboxTerminal] Failed to submit message report:', err);
      const errMsg = 'Could not submit message report. Please try again.';
      setToastMessage(errMsg);
      triggerNotification?.(errMsg);
    } finally {
      setReportingMsg(null);
    }
  };

  // Group Management Handlers
  const handleRenameGroup = async (newName: string) => {
    if (!selectedContact?.isGroup) return;
    const updatedGroup: InboxConversation = {
      ...selectedContact,
      groupName: newName,
      profileName: newName,
    };
    setSelectedContact(updatedGroup);
    const actorName = myThreadDisplayName.split(' ')[0] || 'Someone';
    await dispatchGroupEnvelope(updatedGroup, {
      text: `${actorName} renamed the group to "${newName}"`,
      systemAction: 'renamed',
    });
    setToastMessage(`Group renamed to "${newName}"`);
  };

  const handleAddGroupMembers = async (addedMembers: GroupMember[]) => {
    if (!selectedContact?.isGroup || addedMembers.length === 0) return;
    const mergedMap = new Map<string, GroupMember>();
    (selectedContact.members || []).forEach((m) => mergedMap.set(m.id.toLowerCase(), m));
    addedMembers.forEach((m) => mergedMap.set(m.id.toLowerCase(), m));
    const mergedMembers = Array.from(mergedMap.values());

    const updatedGroup: InboxConversation = {
      ...selectedContact,
      members: mergedMembers,
      roleBadge: `GROUP · ${mergedMembers.length}`,
    };
    setSelectedContact(updatedGroup);
    const actorName = myThreadDisplayName.split(' ')[0] || 'Someone';
    const addedNames = addedMembers.map((m) => m.name.split(' ')[0]).join(', ');
    await dispatchGroupEnvelope(updatedGroup, {
      text: `${actorName} added ${addedNames} to the group`,
      systemAction: 'members_added',
    });
    setToastMessage(`Added ${addedMembers.length} member${addedMembers.length > 1 ? 's' : ''} to group`);
  };

  const handleLeaveGroup = async () => {
    if (!selectedContact?.isGroup || !currentUserId) return;
    const actorName = myThreadDisplayName.split(' ')[0] || 'A member';
    const remainingMembers = (selectedContact.members || []).filter(
      (m) => m.id.toLowerCase() !== currentUserId.toLowerCase()
    );
    const updatedGroup: InboxConversation = {
      ...selectedContact,
      members: remainingMembers,
    };
    await dispatchGroupEnvelope(updatedGroup, {
      text: `${actorName} left the group`,
      systemAction: 'member_left',
    });
    setConversations((prev) => prev.filter((c) => c.contactId !== selectedContact.contactId));
    setSelectedContact(null);
    setShowThreadSettings(false);
    setToastMessage('You left the group conversation.');
  };

  const latestInboxBackRef = useRef({
    selectedContact,
    setSelectedContact,
    showThreadSettings,
    setShowThreadSettings,
    actionSheetMsg,
    setActionSheetMsg,
  });
  latestInboxBackRef.current = {
    selectedContact,
    setSelectedContact,
    showThreadSettings,
    setShowThreadSettings,
    actionSheetMsg,
    setActionSheetMsg,
  };

  useEffect(() => {
    return registerBackHandler('inbox-terminal', {
      priority: 15,
      canGoBack: () => {
        const s = latestInboxBackRef.current;
        return Boolean(s.actionSheetMsg || s.showThreadSettings || s.selectedContact);
      },
      goBack: () => {
        const s = latestInboxBackRef.current;
        if (s.actionSheetMsg) {
          s.setActionSheetMsg(null);
          return;
        }
        if (s.showThreadSettings) {
          s.setShowThreadSettings(false);
          return;
        }
        if (s.selectedContact) {
          s.setSelectedContact(null);
        }
      },
    });
  }, []);

  // Multi-type attachment upload: images, audio demos, and PDF/contract/stage-plot documents
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingAttachment(true);
    try {
      const uid = currentUserId || 'chat';
      if (file.type.startsWith('image/')) {
        const publicUrl = await uploadChatAttachmentToStorage(file, uid);
        setAttachmentUrl(publicUrl);
        setAttachmentDoc(null);
      } else if (file.type.startsWith('audio/')) {
        const publicUrl = await uploadChatAudioToStorage(file, uid, file.name);
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '') || 'Audio Clip';
        await dispatchThreadMessage({
          text: '',
          audioCard: {
            id: createClientMsgId(),
            kind: 'demo',
            title: cleanTitle,
            artist: myThreadDisplayName,
            durationSec: 120,
            audioUrl: publicUrl,
            peaks: deriveAudioPeaks(cleanTitle + file.size, 32),
          },
          replyTo: replyingToRef.current,
        });
        setToastMessage(`Sent audio: ${cleanTitle}`);
      } else {
        const uploadedDoc = await uploadChatDocumentToStorage(file, uid);
        setAttachmentDoc(uploadedDoc);
        setAttachmentUrl(null);
        setToastMessage(`Attached ${uploadedDoc.name}`);
      }
    } catch (err: any) {
      setToastMessage(err?.message || 'Failed to upload attachment.');
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      setConversations((prev) =>
        prev.map((c) => ({ ...c, isRead: true, unread: 0, unreadCount: 0 }))
      );
      window.dispatchEvent(new CustomEvent('nexus_all_read'));
      window.dispatchEvent(
        new CustomEvent('nexus_chats_updated', { detail: { source: 'inbox_terminal' } })
      );
      await handleMarkAllAsRead(currentUserId || undefined, setConversations as any, {
        scopeKey: workspaceScopeRef.current.scopeKey,
        userEmail: userProfile?.email,
      });
      setToastMessage('All conversations marked as read.');
    } catch (err) {
      console.error('[InboxTerminal] Error marking all as read:', err);
    }
  };

  const handleLoadOlderMessages = async () => {
    if (!selectedContact || loadingOlderMessages) return;
    const nextLimit = threadPageLimit + 50;
    setThreadPageLimit(nextLimit);
    await fetchThreadMessages(selectedContact, { limit: nextLimit, isLoadOlder: true });
  };

  const archivedCount = useMemo(
    () => conversations.filter((c) => Boolean(archivedThreads[c.contactId])).length,
    [conversations, archivedThreads]
  );

  // Filter & sort conversations (respecting Archived, Soft-Deleted, Unread, Groups, and Pinned order)
  const filteredConversations = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return conversations
      .filter((chat) => {
        const deletedAt = deletedThreads[chat.contactId];
        if (deletedAt) {
          const lastTs = new Date(chat.timestamp || 0).getTime();
          if (!lastTs || lastTs <= deletedAt) return false;
        }

        const isArchived = Boolean(archivedThreads[chat.contactId]);
        if (threadFilter === 'archived') {
          if (!isArchived) return false;
        } else {
          if (isArchived) return false;
        }

        if (threadFilter === 'unread') {
          const unread =
            typeof chat.unreadCount === 'number'
              ? chat.unreadCount
              : typeof chat.unread === 'number'
              ? chat.unread
              : chat.isRead
              ? 0
              : 1;
          if (unread <= 0) return false;
        }

        if (threadFilter === 'groups') {
          if (isPromoterScope) {
            const isOfferOrGroup =
              Boolean(chat.isGroup) ||
              chat.threadType === 'offer' ||
              String(chat.lastMessage || '').startsWith('📋');
            if (!isOfferOrGroup) return false;
          } else if (!chat.isGroup) {
            return false;
          }
        }

        if (!q) return true;
        const nameMatch = (threadNicknames[chat.contactId] || chat.profileName)
          .toLowerCase()
          .includes(q);
        const handleMatch = (chat.handle || '').toLowerCase().includes(q);
        const msgMatch = (chat.lastMessage || '').toLowerCase().includes(q);
        const memberMatch = (chat.members || []).some((m) =>
          (m.name || '').toLowerCase().includes(q)
        );
        return nameMatch || handleMatch || msgMatch || memberMatch;
      })
      .sort((a, b) => {
        const aPinned = pinnedThreads[a.contactId] ? 1 : 0;
        const bPinned = pinnedThreads[b.contactId] ? 1 : 0;
        if (bPinned !== aPinned) return bPinned - aPinned;
        return new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime();
      });
  }, [
    conversations,
    searchQuery,
    threadFilter,
    threadNicknames,
    pinnedThreads,
    archivedThreads,
    deletedThreads,
    isPromoterScope,
  ]);

  useEffect(() => {
    if (!onConversationsChange) return;
    const scopedActiveThreads = conversations.filter((chat) => {
      const deletedAt = deletedThreads[chat.contactId];
      if (deletedAt) {
        const lastTs = new Date(chat.timestamp || 0).getTime();
        if (!lastTs || lastTs <= deletedAt) return false;
      }
      return !archivedThreads[chat.contactId];
    });
    const total = scopedActiveThreads.length;
    const unread = scopedActiveThreads.reduce((acc, chat) => {
      const count =
        typeof chat.unreadCount === 'number'
          ? chat.unreadCount
          : typeof chat.unread === 'number'
            ? chat.unread
            : chat.isRead
              ? 0
              : 1;
      return acc + count;
    }, 0);
    onConversationsChange({ total, unread });
  }, [conversations, deletedThreads, archivedThreads, onConversationsChange]);

  // Helper to resolve sender metadata inside group threads
  const getSenderMetaForMessage = useCallback(
    (msg: HydratedThreadMessage) => {
      const senderIdLower = String(msg.sender_id || '').toLowerCase();
      const memberMatch = selectedContact?.members?.find(
        (m) => String(m.id || '').toLowerCase() === senderIdLower
      );
      return {
        name: msg.group?.senderName || memberMatch?.name || 'Member',
        avatar: msg.group?.senderAvatar || memberMatch?.avatarUrl,
      };
    },
    [selectedContact?.members]
  );

  const myIdentitySet = useMemo(
    () =>
      new Set(
        [currentUserId, ...myValidUuids, userProfile?.id, userProfile?.email]
          .filter(Boolean)
          .map((id) => String(id).toLowerCase())
      ),
    [currentUserId, myValidUuids, userProfile?.id, userProfile?.email]
  );

  return (
    <div
      className={`w-full flex-1 min-h-0 bg-[#090a0f] text-white flex flex-col lg:flex-row overflow-hidden relative font-sans ${
        embedded
          ? 'rounded-none border-0 shadow-none'
          : 'rounded-none sm:rounded-xl border-x-0 sm:border border-white/[0.07] shadow-2xl'
      }`}
    >
      {/* Subtle Toast */}
      {toastMessage && (
        <div
          className={`fixed sm:absolute top-4 right-4 z-[10090] bg-[#141720] text-zinc-100 text-xs px-3.5 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-2 max-w-[90vw] sm:max-w-sm border ${
            isPromoterAccent ? 'border-amber-500/40' : 'border-[#00ffcc]/30'
          }`}
        >
          <Sparkles className={`w-3.5 h-3.5 shrink-0 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* PANE 1: CONVERSATIONS SIDEBAR (Full-screen on mobile when no selection, persistent sidebar on desktop) */}
      <div
        className={`w-full lg:w-[360px] xl:w-[390px] flex-1 lg:flex-none min-h-0 border-r border-white/[0.07] bg-[#0c0e13] flex-col shrink-0 ${
          selectedContact ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {/* Header */}
        <div
          className={`px-4 ${embedded ? 'pt-3 pb-2.5' : 'pt-4 pb-3'} border-b border-white/[0.07] bg-[#090a0f] flex flex-col gap-2.5 shrink-0 inbox-laser-scanline`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="w-11 h-11 -ml-2 flex items-center justify-center rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Back"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                {!embedded && (
                  <h2 className="text-xl font-bold tracking-tight text-white truncate">Messages</h2>
                )}
                <p
                  className={`${
                    embedded ? 'text-xs font-semibold text-zinc-200' : 'text-[11px] text-zinc-400 mt-0.5'
                  } truncate flex items-center gap-1.5`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isBandWorkspace
                        ? 'bg-violet-400'
                        : isPromoterAccent
                          ? 'bg-emerald-400'
                          : 'bg-[#00ffcc]'
                    }`}
                  />
                  <span>
                    {isBandWorkspace
                      ? `Band Inbox · ${activeBand?.name || activeBand?.band_name || 'Active Band'}`
                      : isPromoterAccent
                        ? 'Active Booking Threads'
                        : 'Personal & Industry Inbox'}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsNewMessageModalOpen(true)}
                className={`${
                  embedded ? 'min-h-[38px] px-2.5' : 'min-w-[44px] min-h-[44px] px-3'
                } rounded-xl text-[#090a0f] transition-opacity flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer shadow-sm hover:opacity-95 ${
                  isPromoterAccent
                    ? 'bg-gradient-to-r from-amber-400 to-emerald-400'
                    : 'bg-gradient-to-r from-[#00ffcc] to-violet-500'
                }`}
                title="New Message or Group"
              >
                <SquarePen className="w-4 h-4" />
                <span className="hidden sm:inline">Compose</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSceneNoteShuffleSeed(Math.random());
                  fetchInboxConversations({ forceFresh: true });
                  fetchRealProfilesForStories();
                }}
                disabled={refreshing}
                className={`${
                  embedded ? 'w-9 h-9' : 'w-11 h-11'
                } rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer`}
                title="Sync Conversations"
                aria-label="Sync conversations"
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    refreshing ? (isPromoterAccent ? 'animate-spin text-amber-400' : 'animate-spin text-[#00ffcc]') : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className={`${
                  embedded ? 'w-9 h-9' : 'w-11 h-11'
                } rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer`}
                title="Inbox Preferences"
                aria-label="Inbox preferences"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              placeholder="Search messages or group members..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={`w-full bg-[#141720] border border-white/[0.07] rounded-xl py-2 pl-10 pr-8 text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors ${
                isPromoterAccent ? 'focus:border-amber-500/50' : 'focus:border-[#00ffcc]/50'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 p-1 text-zinc-500 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Scoped Thread Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unread', label: 'Unread' },
                { id: 'groups', label: isPromoterScope ? 'Offers/Groups' : 'Groups' },
                {
                  id: 'archived',
                  label: archivedCount > 0 ? `Archived (${archivedCount})` : 'Archived',
                },
              ] as const
            ).map((tab) => {
              const active = threadFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setThreadFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer border ${
                    active
                      ? isPromoterAccent
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/35'
                      : 'bg-[#141720] text-zinc-400 hover:text-white border-white/[0.06]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Thoughts / Scene Notes Strip (Personal & Band Inboxes Only — hidden in Promoter Booking Mode) */}
        {!isPromoterScope && (
        <div className="w-full border-b border-white/[0.07] bg-[#0a0c10] shrink-0 pt-2.5 pb-2 px-3">
          <div className="flex items-center justify-between px-1 mb-1">
            <span className="text-[11px] font-medium text-zinc-400">Active scene notes</span>
            <span className="text-[11px] text-zinc-500 tabular-nums">
              {availableRecipientProfiles.length} active
            </span>
          </div>

          <div className="flex items-center gap-3.5 overflow-x-auto no-scrollbar pt-11 pb-1.5 px-1">
            {/* User's Own Note */}
            <div
              className="flex flex-col items-center gap-1 shrink-0 relative cursor-pointer group"
              onClick={() => {
                if (myNote) {
                  setExpandedThought({
                    id: currentUserId || undefined,
                    name:
                      userProfile?.name ||
                      userProfile?.full_name ||
                      userProfile?.console_handle ||
                      'You',
                    handle: userProfile?.console_handle ? `@${userProfile.console_handle}` : undefined,
                    avatar: userProfile?.avatar || userProfile?.avatar_url || '',
                    note: myNote,
                    roleBadge: userProfile?.account_type || userProfile?.role || 'USER',
                    isMine: true,
                  });
                } else {
                  setIsAddingNote(true);
                }
              }}
            >
              {myNote && (
                <div
                  className="absolute -top-[44px] left-1/2 -translate-x-1/2 w-[66px] h-[42px] bg-[#181c26] text-zinc-100 border border-white/[0.14] rounded-xl z-20 shadow-lg p-1.5 flex items-center justify-center text-center"
                  title={myNote}
                >
                  <span className="text-[9px] font-medium leading-tight line-clamp-2 break-words w-full">
                    {myNote}
                  </span>
                </div>
              )}
              <div className="relative">
                <div
                  className={`w-14 h-14 rounded-full bg-zinc-900 border-2 flex items-center justify-center overflow-hidden ${
                    myNote
                      ? isMyNoteFresh
                        ? 'border-[#00ffcc] scene-note-flash-ring'
                        : 'border-[#00ffcc]'
                      : 'border-white/[0.12] group-hover:border-zinc-500'
                  }`}
                >
                  {userProfile?.avatar || userProfile?.avatar_url ? (
                    <img
                      src={userProfile?.avatar || userProfile?.avatar_url}
                      alt="You"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="text-xs font-semibold text-zinc-300">
                      {userProfile?.name?.substring(0, 2).toUpperCase() || 'YOU'}
                    </span>
                  )}
                </div>
                {!myNote && (
                  <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 bg-[#00ffcc] border-2 border-[#0a0c10] rounded-full flex items-center justify-center text-[#090a0f]">
                    <Plus className="w-3 h-3" />
                  </div>
                )}
              </div>
              <span className="text-[11px] text-zinc-400 max-w-[64px] truncate">
                {myNote ? 'Your note' : 'Add note'}
              </span>
            </div>

            {orderedSceneNotes.map((story, sIdx) => {
                const storyKey = String(story.id || story.profileName || sIdx);
                const showFlashRing = Boolean(story.hasRealUpdate && !viewedStoryIds[storyKey]);
                return (
                <div
                  key={`signal-${sIdx}-${story.id || ''}-${story.profileName || ''}`}
                  onClick={() => {
                    if (story.hasRealUpdate) {
                      setViewedStoryIds((prev) =>
                        prev[storyKey] ? prev : { ...prev, [storyKey]: true }
                      );
                    }
                    if (story.note || story.song) {
                      setExpandedThought({
                        id: story.id,
                        name: story.profileName,
                        handle: story.handle,
                        avatar: story.avatarUrl,
                        note: story.note || 'Active on Nexus.',
                        song: story.song,
                        roleBadge: story.accountType,
                        rawProfile: story.rawProfile,
                        isMine: false,
                      });
                    } else {
                      const existing = conversations.find(
                        (c) => !c.isGroup && c.contactId === story.id
                      );
                      if (existing) {
                        handleSelectContact(existing);
                      } else {
                        const newConv: InboxConversation = {
                          contactId: story.id || `conv_${Date.now()}_${sIdx}`,
                          profileName: story.profileName,
                          avatarUrl: story.avatarUrl,
                          lastMessage: '',
                          timestamp: new Date().toISOString(),
                          isRead: true,
                          unreadCount: 0,
                          roleBadge: story.accountType,
                        };
                        setConversations((prev) => [newConv, ...prev]);
                        handleSelectContact(newConv);
                      }
                    }
                  }}
                  className="flex flex-col items-center gap-1 shrink-0 relative cursor-pointer group"
                >
                  {story.note && (
                    <div
                      className="absolute -top-[44px] left-1/2 -translate-x-1/2 w-[66px] h-[42px] bg-[#181c26] text-zinc-100 rounded-xl z-20 shadow-md p-1.5 flex items-center justify-center text-center border border-white/[0.12] group-hover:border-white/[0.25] transition-colors"
                      title={story.note}
                    >
                      <span className="text-[9px] font-medium leading-tight line-clamp-2 break-words w-full text-zinc-200">
                        {story.note}
                      </span>
                    </div>
                  )}

                  <div className="relative">
                    <div
                      className={`w-14 h-14 rounded-full bg-zinc-900 flex items-center justify-center overflow-hidden border-2 transition-colors ${
                        showFlashRing
                          ? 'border-[#00ffcc] scene-note-flash-ring'
                          : story.hasRealUpdate
                          ? 'border-violet-400/80'
                          : 'border-white/[0.1] group-hover:border-zinc-500'
                      }`}
                    >
                      {story.avatarUrl ? (
                        <img
                          src={story.avatarUrl}
                          alt={story.profileName}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="text-xs font-semibold text-zinc-300">
                          {(story.profileName || 'NC')
                            .split(' ')
                            .map((n: string) => n[0])
                            .join('')
                            .substring(0, 2)
                            .toUpperCase()}
                        </span>
                      )}
                    </div>

                    {story.song && (
                      <div
                        className="absolute -bottom-0.5 -right-0.5 bg-[#0c0e13] border border-white/[0.15] rounded-full p-1 shadow"
                        title={story.song}
                      >
                        <Music className="w-2.5 h-2.5 text-[#00ffcc]" />
                      </div>
                    )}
                  </div>

                  <span className="text-[11px] text-zinc-400 truncate max-w-[64px] group-hover:text-zinc-200 transition-colors">
                    {story.profileName?.split(' ')[0] || 'Member'}
                  </span>
                </div>
                );
              })}
          </div>
        </div>
        )}

        {/* Conversations Scroll List (pb-24 on full-page mobile to clear bottom nav & tucked radio player) */}
        <div
          className={`flex-1 overflow-y-auto min-h-0 p-2 ${
            embedded ? 'pb-4' : 'pb-24 lg:pb-3'
          } space-y-1 no-scrollbar`}
        >
          {loading && conversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-zinc-500 gap-2.5">
              <RefreshCw
                className={`w-5 h-5 animate-spin ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`}
              />
              <span className="text-xs font-medium text-zinc-400">
                {isPromoterScope ? 'Syncing booking threads…' : 'Syncing conversations…'}
              </span>
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center text-zinc-500 gap-3 px-6">
              <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-zinc-400">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-200">
                  {threadFilter === 'archived'
                    ? isPromoterScope
                      ? 'No archived booking threads'
                      : 'No archived threads'
                    : threadFilter === 'unread'
                    ? 'All caught up'
                    : threadFilter === 'groups'
                    ? isPromoterScope
                      ? 'No offers or booking groups yet'
                      : 'No group threads yet'
                    : isPromoterScope
                    ? 'No booking inquiries yet'
                    : 'No conversations yet'}
                </p>
                <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                  {threadFilter === 'archived'
                    ? 'Threads you archive will stay tucked here until you unarchive them.'
                    : isPromoterScope
                    ? 'Direct band inquiries, routing offers, and promoter booking threads will appear here.'
                    : 'Start a 1-on-1 message or pick multiple contacts to create a private group thread.'}
                </p>
              </div>
              {threadFilter !== 'archived' && (
                <button
                  type="button"
                  onClick={() => setIsNewMessageModalOpen(true)}
                  className={`px-4 min-h-[44px] rounded-xl text-[#090a0f] text-xs font-bold transition-opacity cursor-pointer flex items-center gap-2 hover:opacity-95 ${
                    isPromoterAccent
                      ? 'bg-gradient-to-r from-amber-400 to-emerald-400'
                      : 'bg-gradient-to-r from-[#00ffcc] to-violet-500'
                  }`}
                >
                  <SquarePen className="w-3.5 h-3.5" />
                  <span>{isPromoterScope ? 'New Booking Inquiry' : 'Start a Message or Group'}</span>
                </button>
              )}
            </div>
          ) : (
            filteredConversations.map((chat, cIdx) => {
              const displayName = threadNicknames[chat.contactId] || chat.profileName;
              const unreadCount =
                typeof chat.unreadCount === 'number'
                  ? chat.unreadCount
                  : typeof chat.unread === 'number'
                  ? chat.unread
                  : chat.isRead
                  ? 0
                  : 1;

              return (
                <InboxConversationRow
                  key={chat.contactId ? `chat-${chat.contactId}-${cIdx}` : `chat-${cIdx}`}
                  chat={chat}
                  displayName={displayName}
                  theme={getThreadTheme(threadThemes[chat.contactId] || defaultThemeId)}
                  isSelected={selectedContact?.contactId === chat.contactId}
                  isMuted={mutedThreads[chat.contactId]}
                  isPinned={pinnedThreads[chat.contactId]}
                  isArchived={archivedThreads[chat.contactId]}
                  isBlocked={blockedContacts[chat.contactId]}
                  showPresence={globalActiveStatus}
                  unreadCount={unreadCount}
                  onSelect={() => handleSelectContact(chat)}
                />
              );
            })
          )}
        </div>
      </div>

      {/* PANE 2: ACTIVE THREAD (Full-screen on mobile when selected, right pane on desktop) */}
      <div
        className={`w-full flex-1 min-h-0 bg-[#090a0f] flex-col ${
          selectedContact ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!selectedContact ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div
              className={`w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mb-4 ${
                isPromoterAccent ? 'text-emerald-400' : 'text-[#00ffcc]'
              }`}
            >
              {isPromoterScope ? <MessageSquare className="w-6 h-6" /> : <Users className="w-6 h-6" />}
            </div>
            <h3 className="text-base font-bold text-white tracking-tight">
              {isPromoterScope ? 'Booking Message Center' : 'Your Messages & Group Threads'}
            </h3>
            <p className="text-xs text-zinc-400 max-w-sm mt-1.5 leading-relaxed">
              {isPromoterScope
                ? 'Select a booking thread from the left, or start a new inquiry with bands, agents, or venue partners.'
                : 'Select a conversation from the left, or start a private group chat with any number of scene contacts.'}
            </p>
            <button
              type="button"
              onClick={() => setIsNewMessageModalOpen(true)}
              className={`mt-5 px-5 min-h-[44px] rounded-xl hover:opacity-95 text-[#090a0f] text-xs font-bold transition-opacity cursor-pointer flex items-center gap-2 shadow-lg ${
                isPromoterAccent
                  ? 'bg-gradient-to-r from-amber-400 to-emerald-400'
                  : 'bg-gradient-to-r from-[#00ffcc] to-violet-500'
              }`}
            >
              <SquarePen className="w-4 h-4" />
              <span>{isPromoterScope ? 'New Booking Inquiry' : 'New Message or Group'}</span>
            </button>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Pinned Conversation Header */}
            <div
              className="px-3 sm:px-4 py-2.5 border-b border-white/[0.07] bg-[#090b0f] flex items-center justify-between shrink-0 z-10 gap-2 inbox-laser-scanline"
              style={activeThreadTheme.headerAccentStyle}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSelectedContact(null)}
                  className={`lg:hidden min-h-[40px] rounded-xl hover:bg-white/[0.08] text-zinc-200 hover:text-white transition-colors flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                    embedded
                      ? 'px-2.5 bg-white/[0.05] border border-white/[0.08] text-xs font-semibold'
                      : 'min-w-[44px] min-h-[44px] -ml-1.5'
                  }`}
                  title="Back to Conversations"
                  aria-label="Back to conversations"
                >
                  {embedded ? (
                    <>
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>Back</span>
                    </>
                  ) : (
                    <ChevronLeft className="w-5 h-5" />
                  )}
                </button>

                {selectedContact.isGroup ? (
                  <GroupStackedAvatar
                    members={selectedContact.members}
                    fallbackName={selectedContact.profileName}
                  />
                ) : (
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-zinc-800 border border-white/[0.1] flex items-center justify-center font-semibold text-xs text-zinc-200 overflow-hidden">
                      {selectedContact.avatarUrl ? (
                        <img
                          src={selectedContact.avatarUrl}
                          alt={selectedContact.profileName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        selectedContact.profileName.substring(0, 2).toUpperCase()
                      )}
                    </div>
                    {globalActiveStatus && !selectedContact.isInternalWorkspace && (
                      <span
                        className={`w-2.5 h-2.5 rounded-full border-2 border-[#090b0f] absolute bottom-0 right-0 ${
                          blockedContacts[selectedContact.contactId]
                            ? 'bg-rose-500'
                            : selectedPresence.formatted.dotClass
                        }`}
                      />
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-sm font-bold text-white tracking-tight truncate">
                      {threadNicknames[selectedContact.contactId] || selectedContact.profileName}
                    </h3>
                    {selectedContact.isInternalWorkspace && (
                      <span
                        className={`text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-md border shrink-0 ${
                          isPromoterAccent
                            ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                            : 'bg-emerald-500/10 border-[#00ffcc]/30 text-[#00ffcc]'
                        }`}
                      >
                        Your Workspace
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {selectedContact.isGroup ? (
                      <span className="tabular-nums">
                        {Math.max(2, selectedContact.members?.length || 2)} members ·{' '}
                        {(selectedContact.members || [])
                          .slice(0, 4)
                          .map((m) => m.name.split(' ')[0])
                          .join(', ')}
                        {(selectedContact.members?.length || 0) > 4
                          ? ` +${(selectedContact.members?.length || 0) - 4}`
                          : ''}
                      </span>
                    ) : selectedContact.isInternalWorkspace ? (
                      <span>
                        {(selectedContact.roleBadge || 'WORKSPACE').toUpperCase()} · Internal workspace handoff
                      </span>
                    ) : (
                      <>
                        {selectedContact.handle &&
                        selectedContact.handle.toLowerCase() !==
                          (threadNicknames[selectedContact.contactId] || selectedContact.profileName).toLowerCase()
                          ? `${selectedContact.handle} · `
                          : ''}
                        {selectedContact.roleBadge ? `${selectedContact.roleBadge}` : 'Member'}
                        {globalActiveStatus && (
                          <>
                            {' · '}
                            <span
                              className={
                                selectedPresence.formatted.isOnline
                                  ? 'text-emerald-400 font-medium'
                                  : selectedPresence.formatted.isRecentlyActive
                                  ? 'text-amber-400'
                                  : 'text-zinc-400'
                              }
                            >
                              {selectedPresence.formatted.text}
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {selectedContact.isGroup && (
                  <button
                    type="button"
                    onClick={() => setShowThreadSettings(true)}
                    className="min-h-[44px] px-3 rounded-xl hover:bg-white/[0.06] text-zinc-300 hover:text-white transition-colors hidden sm:flex items-center gap-1.5 cursor-pointer text-xs font-medium"
                    title="Manage Members"
                  >
                    <UserPlus className={`w-4 h-4 ${activeThreadTheme.accentIconClass}`} />
                    <span>Members</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowThemePicker((v) => !v)}
                  className={`w-11 h-11 rounded-xl transition-colors flex items-center justify-center cursor-pointer relative ${
                    showThemePicker
                      ? 'bg-white/[0.1] text-white'
                      : 'hover:bg-white/[0.06] text-zinc-400 hover:text-white'
                  }`}
                  title={`Thread Theme: ${activeThreadTheme.name}`}
                  aria-label="Customize thread theme and color"
                >
                  <Palette className={`w-4 h-4 ${activeThreadTheme.accentIconClass}`} />
                  <span
                    className="w-2 h-2 rounded-full absolute bottom-2 right-2 border border-[#090b0f]"
                    style={{ background: activeThreadTheme.swatchGradient }}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setShowThreadSearch((v) => !v)}
                  className={`w-11 h-11 rounded-xl transition-colors flex items-center justify-center cursor-pointer ${
                    showThreadSearch
                      ? 'bg-white/[0.1] text-white'
                      : 'hover:bg-white/[0.06] text-zinc-400 hover:text-white'
                  }`}
                  title="Search Conversation & Links"
                  aria-label="Search conversation and links"
                >
                  <Search className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => fetchThreadMessages(selectedContact)}
                  disabled={threadLoading}
                  className="w-11 h-11 rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer"
                  title="Refresh Thread"
                  aria-label="Refresh thread"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${
                      threadLoading ? `animate-spin ${activeThreadTheme.accentIconClass}` : ''
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setShowThreadSettings(true)}
                  className="w-11 h-11 rounded-xl hover:bg-white/[0.06] text-zinc-300 hover:text-white transition-colors flex items-center justify-center cursor-pointer"
                  title="Thread Details"
                  aria-label="Thread details"
                >
                  <Info className={`w-4 h-4 ${activeThreadTheme.accentIconClass}`} />
                </button>
              </div>
            </div>

            {/* Collapsible Per-Thread Theme & Color Picker Drawer */}
            {showThemePicker && (
              <div className="px-3 sm:px-4 py-2.5 bg-[#0c0e13] border-b border-white/[0.07] shrink-0 z-10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Palette className={`w-3.5 h-3.5 shrink-0 ${activeThreadTheme.accentIconClass}`} />
                    <span className="text-xs font-semibold text-white">Thread Theme &amp; Color</span>
                    <span className="text-[11px] text-zinc-400 truncate hidden sm:inline">
                      — {activeThreadTheme.name} ({activeThreadTheme.vibe})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowThemePicker(false)}
                    className="w-7 h-7 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                    aria-label="Close theme picker"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {THREAD_THEMES.map((theme) => {
                    const isSelected = activeThreadTheme.id === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => handleSetThreadTheme(selectedContact.contactId, theme.id)}
                        className={`px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                          isSelected
                            ? 'bg-white/[0.1] border-white/30 text-white shadow-sm'
                            : 'bg-[#141720] hover:bg-white/[0.05] border-white/[0.07] text-zinc-300'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full flex items-center justify-center border border-white/25 shrink-0"
                          style={{ background: theme.swatchGradient }}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 text-white drop-shadow" />}
                        </span>
                        <div className="text-left">
                          <p className="text-[11px] font-semibold leading-tight text-white">
                            {theme.name}
                          </p>
                          <p className="text-[9px] text-zinc-400 leading-tight">{theme.vibe}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Collapsible In-Thread Search & Shared Links Drawer */}
            {showThreadSearch && (
              <div className="px-3 sm:px-4 py-2.5 bg-[#0c0e13] border-b border-white/[0.07] space-y-2 shrink-0 z-10">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 bg-[#141720] border border-white/[0.08] rounded-xl p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setThreadSearchTab('messages')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        threadSearchTab === 'messages'
                          ? 'bg-[#00ffcc] text-[#090a0f]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Messages
                    </button>
                    <button
                      type="button"
                      onClick={() => setThreadSearchTab('links')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                        threadSearchTab === 'links'
                          ? 'bg-[#00ffcc] text-[#090a0f]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Links ({sharedThreadLinks.length})</span>
                    </button>
                  </div>

                  {threadSearchTab === 'messages' && (
                    <div className="flex-1 flex items-center gap-1.5 min-w-0">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type="text"
                          value={threadSearchQuery}
                          onChange={(e) => {
                            setThreadSearchQuery(e.target.value);
                            setActiveMatchIdx(0);
                          }}
                          placeholder="Search inside thread..."
                          autoFocus
                          className={`w-full bg-[#141720] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${activeThreadTheme.composerFocusClass}`}
                        />
                      </div>

                      {threadSearchQuery.trim() && (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[11px] text-zinc-400 tabular-nums px-1">
                            {matchedThreadMsgIds.length > 0
                              ? `${activeMatchIdx + 1}/${matchedThreadMsgIds.length}`
                              : '0/0'}
                          </span>
                          <button
                            type="button"
                            disabled={matchedThreadMsgIds.length === 0}
                            onClick={() => {
                              if (matchedThreadMsgIds.length === 0) return;
                              const nextIdx =
                                (activeMatchIdx - 1 + matchedThreadMsgIds.length) %
                                matchedThreadMsgIds.length;
                              setActiveMatchIdx(nextIdx);
                              scrollToMessage(matchedThreadMsgIds[nextIdx]);
                            }}
                            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-zinc-200 flex items-center justify-center cursor-pointer"
                            aria-label="Previous match"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={matchedThreadMsgIds.length === 0}
                            onClick={() => {
                              if (matchedThreadMsgIds.length === 0) return;
                              const nextIdx = (activeMatchIdx + 1) % matchedThreadMsgIds.length;
                              setActiveMatchIdx(nextIdx);
                              scrollToMessage(matchedThreadMsgIds[nextIdx]);
                            }}
                            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-zinc-200 flex items-center justify-center cursor-pointer"
                            aria-label="Next match"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowThreadSearch(false);
                      setThreadSearchQuery('');
                    }}
                    className="w-9 h-9 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                    aria-label="Close thread search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {threadSearchTab === 'links' && (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1 no-scrollbar">
                    {sharedThreadLinks.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-2">No links shared in this thread yet.</p>
                    ) : (
                      sharedThreadLinks.map((lnk, lIdx) => {
                        const safeLinkUrl = sanitizeSafeExternalUrl(lnk.url);
                        if (!safeLinkUrl) return null;
                        return (
                          <div
                            key={`${lnk.msgId}-${lIdx}`}
                            className="flex items-center justify-between gap-2 bg-[#141720] border border-white/[0.07] rounded-xl px-3 py-2"
                          >
                            <a
                              href={safeLinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                e.preventDefault();
                                openExternalSafeUrl(safeLinkUrl);
                              }}
                              className={`text-xs hover:underline truncate flex-1 ${activeThreadTheme.accentIconClass}`}
                            >
                              {safeLinkUrl}
                            </a>
                            <button
                              type="button"
                              onClick={() => scrollToMessage(lnk.msgId)}
                              className="text-[11px] font-medium text-zinc-300 hover:text-white px-2 py-1 rounded-lg bg-white/[0.05] cursor-pointer shrink-0"
                            >
                              Jump
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Thread Messages Container */}
            <div
              className="flex-1 overflow-y-auto min-h-0 px-3 sm:px-5 pt-4 pb-6 space-y-1.5 no-scrollbar bg-[#090a0f] transition-colors duration-300"
              style={activeThreadTheme.canvasAtmosphereStyle}
            >
              {hasMoreThreadMessages && threadMessages.length > 0 && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={handleLoadOlderMessages}
                    className="px-3.5 py-1.5 rounded-full bg-[#141720] hover:bg-white/[0.08] border border-white/[0.1] text-[11px] font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {loadingOlderMessages ? (
                      <RefreshCw className="w-3 h-3 animate-spin text-[#00ffcc]" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5 text-[#00ffcc]" />
                    )}
                    <span>{loadingOlderMessages ? 'Loading older…' : 'Load older messages'}</span>
                  </button>
                </div>
              )}

              {threadLoading && threadMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-zinc-500 gap-2.5">
                  <RefreshCw className={`w-5 h-5 animate-spin ${activeThreadTheme.accentIconClass}`} />
                  <span className="text-xs font-medium text-zinc-400">Loading messages…</span>
                </div>
              ) : threadMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center text-zinc-500 gap-2 py-12">
                  <MessageSquare className="w-9 h-9 text-zinc-700" />
                  <span className="text-sm font-semibold text-zinc-300">
                    {selectedContact.isGroup ? 'Group thread ready' : 'Start the conversation'}
                  </span>
                  <p className="text-xs text-zinc-500 max-w-xs">
                    {selectedContact.isGroup
                      ? `Messages sent here go to all ${selectedContact.members?.length || 2} group members.`
                      : `Send a message below to connect with ${selectedContact.profileName}.`}
                  </p>
                </div>
              ) : (
                threadMessages.map((msg, idx) => {
                  if (msg.isSystemEvent) {
                    return (
                      <div
                        key={msg.id || `sys-${idx}`}
                        className="py-2 flex items-center justify-center"
                      >
                        <span className="text-[11px] text-zinc-500 bg-white/[0.04] border border-white/[0.06] px-3 py-1 rounded-full">
                          {msg.textContent}
                        </span>
                      </div>
                    );
                  }

                  const isSentByMe = isMessageOutboundForScope(
                    msg.raw || msg,
                    msg,
                    myIdentitySet,
                    workspaceScope
                  );
                  const prevMsg = idx > 0 ? threadMessages[idx - 1] : null;
                  const prevIsSentByMe = prevMsg
                    ? isMessageOutboundForScope(
                        prevMsg.raw || prevMsg,
                        prevMsg,
                        myIdentitySet,
                        workspaceScope
                      )
                    : null;
                  const sameSenderAsPrev =
                    prevMsg &&
                    !prevMsg.isSystemEvent &&
                    (selectedContact.isInternalWorkspace
                      ? prevIsSentByMe === isSentByMe
                      : String(prevMsg.sender_id).toLowerCase() === String(msg.sender_id).toLowerCase());

                  const timeStr = new Date(msg.created_at).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  });
                  const msgKey = msg.id || `msg-${idx}`;
                  const reactions = messageReactions[msgKey] || [];
                  const textContent = msg.textContent || '';
                  const isSetTime = textContent.includes('🎸 SET TIME CONFIRMATION');

                  const senderMeta =
                    selectedContact.isGroup && !isSentByMe
                      ? getSenderMetaForMessage(msg)
                      : null;

                  const swipeOffset = swipeState?.msgId === msgKey ? swipeState.offsetX : 0;
                  const isHighlighted = highlightedMsgId === msgKey;
                  const activeSearchMatch =
                    threadSearchQuery.trim() &&
                    matchedThreadMsgIds[activeMatchIdx] === msgKey;

                  // Resolve member avatars who have read up to this specific message (honoring globalReadReceipts)
                  const liveReaders = globalReadReceipts
                    ? Object.values(memberReadMap).filter((r) => r.lastReadMsgId === msgKey)
                    : [];
                  const showDmFallbackAvatar =
                    globalReadReceipts &&
                    !selectedContact.isGroup &&
                    isSentByMe &&
                    msg.is_read &&
                    msgKey === latestNonTempMsgId &&
                    liveReaders.length === 0;

                  return (
                    <div
                      key={msg.id ? `msg-${msg.id}-${idx}` : `msg-${idx}`}
                      ref={(el) => {
                        msgRefsMap.current[msgKey] = el;
                      }}
                      className={`flex flex-col group/msg relative rounded-xl transition-colors duration-300 ${
                        sameSenderAsPrev ? 'pt-0.5' : 'pt-3'
                      } ${isSentByMe ? 'items-end' : 'items-start'} ${
                        isHighlighted || activeSearchMatch
                          ? 'bg-white/[0.06] ring-1 ring-white/25 px-1.5 -mx-1.5'
                          : ''
                      }`}
                    >
                      {/* Sender Name Label in Group Chats */}
                      {selectedContact.isGroup && !isSentByMe && !sameSenderAsPrev && senderMeta && (
                        <span className="text-[11px] font-medium text-zinc-400 mb-1 ml-9">
                          {senderMeta.name}
                        </span>
                      )}

                      <div
                        data-no-swipe-back="true"
                        onTouchStart={(e) => {
                          const touch = e.touches[0];
                          if (!touch) return;
                          swipeStartRef.current = {
                            msgId: msgKey,
                            startX: touch.clientX,
                            startY: touch.clientY,
                            isHorizontal: null,
                          };
                          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = setTimeout(() => {
                            setActionSheetMsg(msg);
                          }, 450);
                        }}
                        onTouchMove={(e) => {
                          const st = swipeStartRef.current;
                          if (!st || st.msgId !== msgKey) return;
                          const touch = e.touches[0];
                          if (!touch) return;
                          const dx = touch.clientX - st.startX;
                          const dy = touch.clientY - st.startY;
                          if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          }
                          if (st.isHorizontal === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
                            st.isHorizontal = Math.abs(dx) > Math.abs(dy);
                          }
                          if (!st.isHorizontal) return;
                          const clamped = Math.max(-52, Math.min(52, dx));
                          setSwipeState({ msgId: msgKey, offsetX: clamped });
                        }}
                        onTouchEnd={() => {
                          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          if (swipeState?.msgId === msgKey && Math.abs(swipeState.offsetX) >= 36) {
                            handleStartReply(msg);
                          }
                          swipeStartRef.current = null;
                          setSwipeState(null);
                        }}
                        onTouchCancel={() => {
                          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                          swipeStartRef.current = null;
                          setSwipeState(null);
                        }}
                        style={
                          swipeOffset !== 0
                            ? { transform: `translateX(${swipeOffset}px)` }
                            : undefined
                        }
                        className={`flex items-end gap-2 max-w-[88%] sm:max-w-[74%] transition-transform duration-150 ${
                          isSentByMe ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        {/* Sender Avatar in Group Chats */}
                        {selectedContact.isGroup && !isSentByMe && (
                          <div className="w-7 h-7 rounded-full bg-zinc-800 border border-white/[0.08] overflow-hidden flex items-center justify-center text-[10px] font-semibold text-zinc-300 shrink-0">
                            {!sameSenderAsPrev ? (
                              senderMeta?.avatar ? (
                                <img
                                  src={senderMeta.avatar}
                                  alt={senderMeta.name}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                (senderMeta?.name || 'M').slice(0, 2).toUpperCase()
                              )
                            ) : (
                              <span className="sr-only" />
                            )}
                          </div>
                        )}

                        <div className="relative flex items-center gap-1.5">
                          {/* Desktop Hover Quick Reaction & Reply Picker */}
                          <div
                            className={`hidden sm:flex absolute -top-7 ${
                              isSentByMe ? 'right-0' : 'left-0'
                            } opacity-0 group-hover/msg:opacity-100 transition-opacity bg-[#141720] border border-white/[0.1] rounded-full px-2 py-0.5 items-center gap-1 shadow-xl z-20`}
                          >
                            {['🤘', '🔥', '💀', '⚡', '🖤'].map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleToggleMessageReaction(msgKey, emoji)}
                                className="text-xs hover:scale-125 transition-transform cursor-pointer p-0.5"
                                title={`React with ${emoji}`}
                              >
                                {emoji}
                              </button>
                            ))}
                            <span className="w-px h-3.5 bg-white/[0.1] mx-0.5" />
                            <button
                              type="button"
                              onClick={() => handleStartReply(msg)}
                              className="p-0.5 text-zinc-300 hover:text-white cursor-pointer"
                              title="Reply to message"
                              aria-label="Reply to message"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setActionSheetMsg(msg)}
                              className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                              title="More actions"
                              aria-label="More message actions"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div
                            className={`px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm ${
                              msg.deliveryStatus === 'failed'
                                ? 'bg-rose-950/50 border border-rose-500/40 text-zinc-100 rounded-2xl rounded-br-sm'
                                : isSentByMe
                                ? activeThreadTheme.sentBubbleClass
                                : 'bg-[#141720] border border-white/[0.07] text-zinc-100 rounded-2xl rounded-bl-sm'
                            }`}
                            style={
                              isSentByMe && msg.deliveryStatus !== 'failed'
                                ? activeThreadTheme.sentBubbleStyle
                                : undefined
                            }
                          >
                            {/* Quoted Reply Header */}
                            {msg.replyTo && (
                              <button
                                type="button"
                                onClick={() => scrollToMessage(msg.replyTo!.msgId)}
                                className={`w-full text-left mb-2 px-2.5 py-1.5 rounded-lg bg-black/35 border transition-colors cursor-pointer block ${activeThreadTheme.replyBorderClass}`}
                              >
                                <p className={`text-[10px] font-semibold truncate ${activeThreadTheme.replyLabelClass}`}>
                                  Replying to {msg.replyTo.senderName}
                                </p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {msg.replyTo.excerpt}
                                </p>
                              </button>
                            )}

                            {/* Inline Audio Waveform Card (Demo or Voice Note) */}
                            {msg.audioCard && (
                              <div className="mb-1.5">
                                <InlineAudioWaveformCard
                                  card={msg.audioCard}
                                  isSentByMe={isSentByMe}
                                />
                              </div>
                            )}

                            {/* Interactive Tour Booking Offer / Show Card */}
                            {msg.offerCard && (
                              <div className="mb-1.5">
                                <TourOfferCard
                                  card={msg.offerCard}
                                  resolvedStatus={offerStatusMap[msg.offerCard.id]}
                                  isSentByMe={isSentByMe}
                                  onAcceptOffer={handleAcceptOffer}
                                  onCounterOffer={handleCounterOffer}
                                  onViewShow={handleViewShowFromCard}
                                />
                              </div>
                            )}

                            {/* Document / Contract / Stage Plot Attachment Card */}
                            {msg.attachment && (() => {
                              const safeAttachmentUrl = sanitizeSafeExternalUrl(msg.attachment.url);
                              if (!safeAttachmentUrl) {
                                return (
                                  <div className="mb-1.5 flex items-center gap-2.5 p-2.5 rounded-xl bg-black/35 border border-rose-500/30 text-zinc-400">
                                    <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                                      <AlertCircle className="w-4 h-4 text-rose-400" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-semibold text-zinc-300 truncate">
                                        {msg.attachment.name}
                                      </p>
                                      <p className="text-[10px] text-rose-400/90 truncate">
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
                                  onClick={(e) => {
                                    e.preventDefault();
                                    openExternalSafeUrl(safeAttachmentUrl);
                                  }}
                                  className={`mb-1.5 flex items-center gap-2.5 p-2.5 rounded-xl bg-black/35 border border-white/[0.12] transition-colors ${
                                    isPromoterAccent ? 'hover:border-amber-400/50' : 'hover:border-[#00ffcc]/40'
                                  }`}
                                >
                                  <div
                                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                                      isPromoterAccent
                                        ? 'bg-amber-500/15 border-amber-500/35'
                                        : 'bg-[#00ffcc]/15 border-[#00ffcc]/30'
                                    }`}
                                  >
                                    <FileText
                                      className={`w-4 h-4 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {msg.attachment.name}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 truncate">
                                      {formatAttachmentBytes(msg.attachment.sizeBytes) || 'Document'} · Tap to open
                                    </p>
                                  </div>
                                  <Download className="w-4 h-4 text-zinc-400 shrink-0" />
                                </a>
                              );
                            })()}

                            {!msg.audioCard && !msg.offerCard && isSetTime ? (
                              <div
                                className={`mb-1.5 p-2.5 rounded-xl bg-black/40 border flex flex-col gap-1 ${activeThreadTheme.replyBorderClass}`}
                              >
                                <div
                                  className={`flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider ${activeThreadTheme.replyLabelClass}`}
                                >
                                  <Sparkles className="w-3 h-3" />
                                  <span>Confirmed Set Schedule</span>
                                </div>
                                <p className="whitespace-pre-wrap break-words font-medium text-zinc-100 mt-0.5">
                                  {textContent}
                                </p>
                              </div>
                            ) : textContent ? (
                              <p className="whitespace-pre-wrap break-words">
                                {(() => {
                                  const q = threadSearchQuery.trim();
                                  if (!q) return textContent;
                                  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                                  const parts = textContent.split(new RegExp(`(${escaped})`, 'gi'));
                                  return parts.map((part, pIdx) =>
                                    part.toLowerCase() === q.toLowerCase() ? (
                                      <mark
                                        key={pIdx}
                                        className="bg-white/25 text-white rounded px-0.5"
                                      >
                                        {part}
                                      </mark>
                                    ) : (
                                      <React.Fragment key={pIdx}>{part}</React.Fragment>
                                    )
                                  );
                                })()}
                              </p>
                            ) : null}

                            {msg.mediaUrl && (
                              <div
                                className={`${
                                  textContent || msg.replyTo || msg.audioCard || msg.offerCard || msg.attachment
                                    ? 'mt-2'
                                    : ''
                                } flex ${isSentByMe ? 'justify-end' : 'justify-start'}`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveLightboxImage({
                                      url: msg.mediaUrl!,
                                      caption: textContent || undefined,
                                      senderName: isSentByMe
                                        ? 'You'
                                        : msg.senderName || selectedContact?.profileName || 'Contact',
                                      timestamp: timeStr,
                                    });
                                  }}
                                  className="inline-block w-fit max-w-full rounded-xl overflow-hidden border border-white/[0.14] shadow-lg relative group/dmimg cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-emerald-400/60"
                                  title="Tap to view full size with pinch-to-zoom"
                                >
                                  <img
                                    src={msg.mediaUrl}
                                    alt="Message attachment"
                                    className="block max-h-80 sm:max-h-96 w-auto max-w-full h-auto object-contain rounded-xl select-none transition-transform duration-200 group-hover/dmimg:scale-[1.01]"
                                  />
                                  <span className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/70 backdrop-blur-md border border-white/15 text-[10px] font-medium text-white/90 flex items-center gap-1 opacity-85 group-hover/dmimg:opacity-100 transition-opacity pointer-events-none shadow-md">
                                    <Maximize2 className="w-3 h-3 text-emerald-400" />
                                    <span>Full Size</span>
                                  </span>
                                </button>
                              </div>
                            )}

                            {reactions.length > 0 && (
                              <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                                {reactions.map((emoji, eIdx) => (
                                  <button
                                    key={eIdx}
                                    type="button"
                                    onClick={() => handleToggleMessageReaction(msgKey, emoji)}
                                    className="text-[11px] bg-black/40 hover:bg-black/60 border border-white/[0.1] rounded-full px-2 py-0.5 text-zinc-200 cursor-pointer"
                                    title="Toggle reaction"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div
                              className={`flex items-center gap-1.5 mt-1 text-[10px] tabular-nums ${
                                isSentByMe
                                  ? `${activeThreadTheme.sentMetaTextClass} justify-end`
                                  : 'text-zinc-500 justify-start'
                              }`}
                            >
                              <span>{timeStr}</span>
                              {isSentByMe && msg.deliveryStatus === 'sending' && (
                                <span className="text-zinc-400">Sending…</span>
                              )}
                              {isSentByMe && msg.deliveryStatus === 'failed' && (
                                <span className="text-rose-400 font-semibold flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3" />
                                  Failed
                                </span>
                              )}
                              {isSentByMe &&
                                msg.deliveryStatus !== 'sending' &&
                                msg.deliveryStatus !== 'failed' &&
                                (globalReadReceipts && msg.is_read ? (
                                  <CheckCheck className={`w-3.5 h-3.5 ${activeThreadTheme.sentCheckClass}`} />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-zinc-400" />
                                ))}
                            </div>

                            {/* Explicit Failure Retry / Remove Controls */}
                            {isSentByMe && msg.deliveryStatus === 'failed' && (
                              <div className="mt-2 pt-2 border-t border-rose-500/30 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-rose-300 truncate">
                                  {msg.deliveryError || 'Delivery failed'}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleRetryMessage(msg)}
                                    className="px-2 py-1 rounded-lg bg-[#00ffcc] text-[#090a0f] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCw className="w-3 h-3" />
                                    Retry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFailedMessage(msg.id)}
                                    className="p-1 rounded-lg bg-white/[0.08] hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 cursor-pointer"
                                    title="Remove failed message"
                                    aria-label="Remove failed message"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Touch-friendly mobile action button (always accessible without hover) */}
                          <button
                            type="button"
                            onClick={() => setActionSheetMsg(msg)}
                            className="sm:hidden w-8 h-8 rounded-full bg-white/[0.04] active:bg-white/[0.12] text-zinc-400 flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label="Message actions"
                          >
                            <SmilePlus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Tiny Group / DM Read Avatars underneath message */}
                      {(liveReaders.length > 0 || showDmFallbackAvatar) && (
                        <div
                          className={`flex items-center -space-x-1 mt-1 ${
                            isSentByMe ? 'pr-1' : selectedContact.isGroup ? 'pl-9' : 'pl-1'
                          }`}
                          title={
                            liveReaders.length > 0
                              ? `Seen by ${liveReaders.map((r) => r.name).join(', ')}`
                              : `Seen by ${selectedContact.profileName}`
                          }
                        >
                          {liveReaders.slice(0, 5).map((reader) => (
                            <div
                              key={reader.userId}
                              className="w-4 h-4 rounded-full bg-zinc-800 border border-[#090a0f] overflow-hidden flex items-center justify-center text-[8px] font-bold text-zinc-200"
                            >
                              {reader.avatarUrl ? (
                                <img
                                  src={reader.avatarUrl}
                                  alt={reader.name}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                reader.name.slice(0, 1).toUpperCase()
                              )}
                            </div>
                          ))}
                          {showDmFallbackAvatar && (
                            <div className="w-4 h-4 rounded-full bg-zinc-800 border border-[#090a0f] overflow-hidden flex items-center justify-center text-[8px] font-bold text-zinc-200">
                              {selectedContact.avatarUrl ? (
                                <img
                                  src={selectedContact.avatarUrl}
                                  alt={selectedContact.profileName}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                selectedContact.profileName.slice(0, 1).toUpperCase()
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              <div ref={messagesEndRef} className="h-2 shrink-0" />
            </div>

            {/* Live Typing Indicator Strip */}
            {typingUsers.length > 0 && (
              <div className="px-4 py-1.5 bg-[#090b0f] border-t border-white/[0.05] flex items-center gap-2 shrink-0">
                <span className="flex items-center gap-0.5">
                  <span className={`w-1.5 h-1.5 rounded-full animate-bounce ${activeThreadTheme.typingDotClass}`} />
                  <span
                    className={`w-1.5 h-1.5 rounded-full animate-bounce ${activeThreadTheme.typingDotClass}`}
                    style={{ animationDelay: '120ms' }}
                  />
                  <span
                    className={`w-1.5 h-1.5 rounded-full animate-bounce ${activeThreadTheme.typingDotClass}`}
                    style={{ animationDelay: '240ms' }}
                  />
                </span>
                <span className="text-[11px] text-zinc-400">
                  {typingUsers.length === 1
                    ? `${typingUsers[0].name.split(' ')[0]} is typing...`
                    : typingUsers.length === 2
                    ? `${typingUsers[0].name.split(' ')[0]} and ${typingUsers[1].name.split(' ')[0]} are typing...`
                    : `${typingUsers[0].name.split(' ')[0]} and ${typingUsers.length - 1} others are typing...`}
                </span>
              </div>
            )}

            {/* Replying-To Quote Preview Banner */}
            {replyingToMsg && (
              <div className="px-4 py-2 bg-[#0c0e13] border-t border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Reply className={`w-3.5 h-3.5 shrink-0 ${activeThreadTheme.accentIconClass}`} />
                  <div className="min-w-0">
                    <p className={`text-[11px] font-semibold truncate ${activeThreadTheme.replyLabelClass}`}>
                      Replying to {replyingToMsg.senderName}
                    </p>
                    <p className="text-xs text-zinc-400 truncate">{replyingToMsg.excerpt}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingToMsg(null)}
                  className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Cancel reply"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Image Attachment Preview */}
            {attachmentUrl && (
              <div className="px-4 py-2 bg-[#0c0e13] border-t border-white/[0.07] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <ImageIcon className={`w-4 h-4 ${activeThreadTheme.accentIconClass}`} />
                  <span className="text-xs text-zinc-300">Image ready</span>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveLightboxImage({
                        url: attachmentUrl,
                        caption: 'Attachment preview',
                        senderName: 'You',
                      })
                    }
                    className="inline-block w-fit rounded-lg overflow-hidden border border-white/[0.14] cursor-zoom-in"
                    title="Tap to preview full size"
                  >
                    <img
                      src={attachmentUrl}
                      alt="Preview"
                      className="max-h-12 w-auto h-auto object-contain block"
                    />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachmentUrl(null)}
                  className="p-2 text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Remove attachment"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Document / PDF / Stage Plot Preview */}
            {attachmentDoc && (
              <div className="px-4 py-2 bg-[#0c0e13] border-t border-white/[0.07] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#00ffcc]/15 border border-[#00ffcc]/30 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-[#00ffcc]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{attachmentDoc.name}</p>
                    <p className="text-[10px] text-zinc-400">
                      {formatAttachmentBytes(attachmentDoc.sizeBytes) || 'Document ready'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachmentDoc(null)}
                  className="p-2 text-zinc-400 hover:text-white cursor-pointer shrink-0"
                  aria-label="Remove document attachment"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Image URL Drawer */}
            {showImageInput && (
              <div className="px-4 py-2 bg-[#0c0e13] border-t border-white/[0.07] flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  placeholder="Paste image URL..."
                  value={customImageUrl}
                  onChange={(e) => setCustomImageUrl(e.target.value)}
                  className={`flex-1 bg-[#141720] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none ${activeThreadTheme.composerFocusClass}`}
                />
                <button
                  type="button"
                  disabled={isUploadingAttachment}
                  onClick={async () => {
                    const candidate = customImageUrl.trim();
                    if (!candidate) return;
                    if (candidate.startsWith('data:')) {
                      setIsUploadingAttachment(true);
                      try {
                        const uploaded = await uploadChatAttachmentToStorage(candidate, currentUserId || 'chat');
                        setAttachmentUrl(uploaded);
                        setCustomImageUrl('');
                        setShowImageInput(false);
                      } catch (err: any) {
                        setToastMessage(err?.message || 'Inline data URIs must upload to storage first.');
                      } finally {
                        setIsUploadingAttachment(false);
                      }
                      return;
                    }
                    setAttachmentUrl(candidate);
                    setCustomImageUrl('');
                    setShowImageInput(false);
                  }}
                  className={`px-3.5 min-h-[36px] text-xs rounded-xl font-semibold cursor-pointer disabled:opacity-50 ${activeThreadTheme.sendButtonClass}`}
                >
                  {isUploadingAttachment ? 'Uploading…' : 'Attach'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowImageInput(false)}
                  className="p-2 text-zinc-400 hover:text-white cursor-pointer"
                  aria-label="Close image URL input"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Quick Scene Action Templates & Interactive Signal Triggers */}
            {!blockedContacts[selectedContact.contactId] && (
              <div className="px-3 pt-2 pb-1.5 bg-[#090a0f] border-t border-white/[0.07] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                <span className="text-[11px] font-medium text-zinc-500 shrink-0 mr-1">
                  Quick:
                </span>
                <button
                  type="button"
                  onClick={() => setSignalComposerMode('offer')}
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  📋 Tour Offer
                </button>
                <button
                  type="button"
                  onClick={() => setSignalComposerMode('demo')}
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  🎵 Song Demo
                </button>
                <button
                  type="button"
                  onClick={() => setSignalComposerMode('voice')}
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  🎤 Voice Note
                </button>
                <button
                  type="button"
                  onClick={() => setSignalComposerMode('show')}
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  🎟 Share Show
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMessageText(
                      '🎸 SET TIME CONFIRMATION: Confirming 8:30 PM load-in and 9:30 PM set time.'
                    )
                  }
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  🎸 Set Time
                </button>
                <button
                  type="button"
                  onClick={() => setMessageText('🤘 Heavy horns! Shredding set as always!')}
                  className="px-3 min-h-[34px] rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-[11px] font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  🤘 Heavy Horns
                </button>
              </div>
            )}

            {/* Composer Input Bar (supports visualViewport keyboard offset + mobile radio/nav clearance) */}
            <div
              className={`px-3 py-2.5 border-t border-white/[0.07] bg-[#090a0f] flex items-center gap-2 shrink-0 z-10 ${
                keyboardOffsetPx > 0
                  ? 'pb-2.5'
                  : embedded
                    ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'
                    : 'pb-[max(5.5rem,env(safe-area-inset-bottom))] lg:pb-3'
              }`}
              style={keyboardOffsetPx > 0 ? { marginBottom: `${keyboardOffsetPx}px` } : undefined}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept="image/*,.pdf,.doc,.docx,.txt,.csv,audio/*"
                className="sr-only"
              />

              <button
                type="button"
                disabled={isUploadingAttachment}
                onClick={() => fileInputRef.current?.click()}
                className="w-11 h-11 rounded-xl bg-[#141720] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                title={
                  isUploadingAttachment
                    ? 'Uploading attachment…'
                    : 'Attach Image, PDF, Stage Plot, or Audio'
                }
                aria-label="Attach image, document, or audio file"
              >
                {isUploadingAttachment ? (
                  <RefreshCw className={`w-4 h-4 animate-spin ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
                ) : (
                  <Paperclip className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowImageInput(!showImageInput)}
                className="w-11 h-11 rounded-xl bg-[#141720] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer shrink-0 hidden sm:flex"
                title="Attach Image URL"
                aria-label="Attach image URL"
              >
                <ImageIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSignalComposerMode('voice')}
                className="w-11 h-11 rounded-xl bg-[#141720] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer shrink-0"
                title="Record Voice Note"
                aria-label="Record voice note"
              >
                <Mic className="w-4 h-4" />
              </button>

              <input
                ref={composerInputRef}
                type="text"
                placeholder={
                  blockedContacts[selectedContact.contactId]
                    ? 'Contact blocked…'
                    : `Message ${
                        threadNicknames[selectedContact.contactId] || selectedContact.profileName
                      }…`
                }
                value={messageText}
                disabled={blockedContacts[selectedContact.contactId]}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setMessageText(nextVal);
                  if (globalActiveStatus) notifyTyping(Boolean(nextVal.trim()));
                }}
                onBlur={() => notifyTyping(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                className={`flex-1 min-h-[44px] bg-[#141720] border border-white/[0.08] rounded-xl px-4 text-xs sm:text-[13px] text-white placeholder:text-zinc-500 focus:outline-none ${activeThreadTheme.composerFocusClass} transition-colors disabled:opacity-50`}
              />

              <button
                type="button"
                onClick={handleSendMessage}
                disabled={
                  (!messageText.trim() && !attachmentUrl && !attachmentDoc) ||
                  isSending ||
                  blockedContacts[selectedContact.contactId]
                }
                className={`w-11 h-11 rounded-xl transition-all flex items-center justify-center cursor-pointer shrink-0 ${
                  (messageText.trim() || attachmentUrl || attachmentDoc) &&
                  !isSending &&
                  !blockedContacts[selectedContact.contactId]
                    ? activeThreadTheme.sendButtonClass
                    : 'bg-white/[0.06] text-zinc-600 cursor-not-allowed'
                }`}
                title="Send Message"
                aria-label="Send message"
              >
                {isSending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Per-Thread & Group Management Modal */}
      <InboxThreadDetailsModal
        isOpen={showThreadSettings}
        onClose={() => setShowThreadSettings(false)}
        conversation={selectedContact}
        currentUserId={currentUserId}
        presenceFormatted={selectedPresence.formatted}
        nickname={selectedContact ? threadNicknames[selectedContact.contactId] || '' : ''}
        onNicknameChange={(val) => {
          if (!selectedContact) return;
          setThreadNicknames((prev) => ({ ...prev, [selectedContact.contactId]: val }));
        }}
        themeId={selectedContact ? threadThemes[selectedContact.contactId] : undefined}
        onThemeChange={(tid) => {
          if (!selectedContact) return;
          handleSetThreadTheme(selectedContact.contactId, tid);
        }}
        isMuted={Boolean(selectedContact && mutedThreads[selectedContact.contactId])}
        isPinned={Boolean(selectedContact && pinnedThreads[selectedContact.contactId])}
        isArchived={Boolean(selectedContact && archivedThreads[selectedContact.contactId])}
        isBlocked={Boolean(selectedContact && blockedContacts[selectedContact.contactId])}
        isRestricted={Boolean(selectedContact && restrictedContacts[selectedContact.contactId])}
        onToggleMute={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          persistMuteToggle(cid, selectedContact.profileName, !mutedThreads[cid]);
        }}
        onTogglePin={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          const next = !pinnedThreads[cid];
          setPinnedThreads((prev) => ({ ...prev, [cid]: next }));
          setToastMessage(next ? `Pinned ${selectedContact.profileName}` : `Unpinned ${selectedContact.profileName}`);
        }}
        onToggleArchive={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          persistArchiveToggle(cid, selectedContact.profileName, !archivedThreads[cid]);
        }}
        onToggleRestrict={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          persistRestrictToggle(cid, selectedContact.profileName, !restrictedContacts[cid]);
        }}
        onToggleBlock={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          persistBlockToggle(cid, selectedContact.profileName, !blockedContacts[cid]);
        }}
        onDeleteThread={() => {
          if (!selectedContact) return;
          const cid = selectedContact.contactId;
          const name = selectedContact.profileName;
          setDeletedThreads((prev) => ({ ...prev, [cid]: Date.now() }));
          setArchivedThreads((prev) => {
            const copy = { ...prev };
            delete copy[cid];
            return copy;
          });
          setSelectedContact(null);
          setThreadMessages([]);
          setShowThreadSettings(false);
          setToastMessage(`Deleted thread with ${name}`);
        }}
        onReportThread={handleReportThread}
        onViewProfile={(pid) => {
          window.dispatchEvent(new CustomEvent('nexus_open_profile', { detail: { profile_id: pid } }));
          setShowThreadSettings(false);
        }}
        availableContacts={availableRecipientProfiles}
        onRenameGroup={handleRenameGroup}
        onAddGroupMembers={handleAddGroupMembers}
        onLeaveGroup={handleLeaveGroup}
        accentVariant={isPromoterAccent ? 'promoter' : 'default'}
      />

      {/* Global Inbox Settings Modal (z-[10060] above SceneRadioPlayer) */}
      {showSettings && (
        <div
          className="fixed inset-0 z-[10060] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[85dvh] bg-[#090a0f] border border-white/[0.1] rounded-2xl p-6 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.07] mb-4">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className={`w-5 h-5 ${isPromoterAccent ? 'text-amber-400' : 'text-[#00ffcc]'}`} />
                <div>
                  <h3 className="text-sm font-bold text-white">Inbox Preferences</h3>
                  <p className="text-xs text-zinc-400">
                    Manage active status, read receipts, and who can message you.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="px-3 min-h-[36px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  Mark all read
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="w-10 h-10 rounded-xl hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0 pr-1 no-scrollbar space-y-4">
              <InboxPreferences
                userProfile={userProfile}
                chats={conversations.map((c) => ({
                  id: c.contactId,
                  name: threadNicknames[c.contactId] || c.profileName,
                  avatar: c.avatarUrl || '',
                  role: c.roleBadge || 'USER',
                  roleBadge: c.roleBadge || 'USER',
                  roleColor: 'emerald',
                  online: globalActiveStatus,
                  unread: c.isRead ? 0 : 1,
                  messages: [],
                  settings: {
                    muted: Boolean(mutedThreads[c.contactId]),
                    blocked: Boolean(blockedContacts[c.contactId]),
                    restricted: Boolean(restrictedContacts[c.contactId]),
                    hidden: Boolean(archivedThreads[c.contactId]),
                  },
                }))}
                setChats={(updater) => {
                  const currentMapped = conversations.map((c) => ({
                    id: c.contactId,
                    name: threadNicknames[c.contactId] || c.profileName,
                    avatar: c.avatarUrl || '',
                    role: c.roleBadge || 'USER',
                    roleBadge: c.roleBadge || 'USER',
                    roleColor: 'emerald',
                    online: globalActiveStatus,
                    unread: c.isRead ? 0 : 1,
                    messages: [],
                    settings: {
                      muted: Boolean(mutedThreads[c.contactId]),
                      blocked: Boolean(blockedContacts[c.contactId]),
                      restricted: Boolean(restrictedContacts[c.contactId]),
                      hidden: Boolean(archivedThreads[c.contactId]),
                    },
                  }));
                  const nextList =
                    typeof updater === 'function' ? updater(currentMapped as any) : updater;
                  if (!Array.isArray(nextList)) return;
                  const nextMuted: Record<string, boolean> = { ...mutedThreads };
                  const nextBlocked: Record<string, boolean> = { ...blockedContacts };
                  const nextRestricted: Record<string, boolean> = { ...restrictedContacts };
                  const nextArchived: Record<string, boolean> = { ...archivedThreads };
                  nextList.forEach((item: any) => {
                    if (!item?.id || !item.settings) return;
                    if (typeof item.settings.muted === 'boolean') nextMuted[item.id] = item.settings.muted;
                    if (typeof item.settings.blocked === 'boolean') nextBlocked[item.id] = item.settings.blocked;
                    if (typeof item.settings.restricted === 'boolean') nextRestricted[item.id] = item.settings.restricted;
                    if (typeof item.settings.hidden === 'boolean') nextArchived[item.id] = item.settings.hidden;
                  });
                  setMutedThreads(nextMuted);
                  setBlockedContacts(nextBlocked);
                  setRestrictedContacts(nextRestricted);
                  setArchivedThreads(nextArchived);
                }}
                globalReadReceipts={globalReadReceipts}
                setGlobalReadReceipts={setGlobalReadReceipts}
                globalActiveStatus={globalActiveStatus}
                setGlobalActiveStatus={setGlobalActiveStatus}
                whoCanReachMe={whoCanReachMe}
                setWhoCanReachMe={setWhoCanReachMe}
                triggerNotification={(msg) => setToastMessage(msg)}
                accentVariant={isPromoterAccent ? 'promoter' : 'default'}
              />
            </div>
          </div>
        </div>
      )}

      {/* Scene Note Creation Modal */}
      {isAddingNote && (
        <div className="fixed inset-0 z-[10065] bg-black/90 flex flex-col items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setIsAddingNote(false)}
            className="absolute top-4 left-4 w-11 h-11 flex items-center justify-center text-white rounded-xl hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>

          <div className="flex flex-col items-center w-full max-w-sm gap-6">
            <h2 className="text-xl font-bold text-white">New note</h2>

            <div className="relative mt-12 w-full flex justify-center">
              <div className="absolute -top-12 left-1/2 -translate-x-1/2 w-56 text-center z-20">
                <input
                  type="text"
                  autoFocus
                  placeholder="Share a thought..."
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value.slice(0, 60))}
                  className="bg-[#141720] text-white text-sm px-4 py-3 rounded-2xl w-full text-center outline-none border border-white/[0.12] focus:border-[#00ffcc]/60 placeholder:text-zinc-500 shadow-xl"
                />
              </div>

              <div className="w-24 h-24 rounded-full bg-zinc-800 border-4 border-[#0c0e13] overflow-hidden shadow-2xl relative z-10 mx-auto mt-6">
                {userProfile?.avatar || userProfile?.avatar_url ? (
                  <img
                    src={userProfile.avatar || userProfile.avatar_url}
                    alt="You"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-2xl font-bold text-zinc-400">
                    {userProfile?.name?.substring(0, 2).toUpperCase() ||
                      userProfile?.full_name?.substring(0, 2).toUpperCase() ||
                      'YOU'}
                  </div>
                )}
              </div>
            </div>

            <p className="text-xs text-zinc-400 text-center mt-2">
              Visible to scene contacts in the active notes strip.
            </p>

            <button
              type="button"
              onClick={async () => {
                const trimmed = newNoteText.trim();
                if (trimmed) {
                  setMyNote(trimmed);
                  setIsMyNoteFresh(true);
                  if (typeof localStorage !== 'undefined') {
                    localStorage.setItem('nexus_user_thought_note', trimmed);
                  }
                  if (currentUserId && isValidUuid(currentUserId)) {
                    try {
                      await supabase
                        .from('profiles')
                        .update({ update_ticker: trimmed })
                        .eq('id', currentUserId);
                    } catch {}
                  }
                }
                setIsAddingNote(false);
                setNewNoteText('');
              }}
              disabled={!newNoteText.trim()}
              className="mt-4 px-8 min-h-[44px] bg-gradient-to-r from-[#00ffcc] to-violet-500 text-[#090a0f] font-bold rounded-full disabled:opacity-50 disabled:cursor-not-allowed w-full max-w-[200px] cursor-pointer hover:opacity-95 transition-opacity"
            >
              Share
            </button>
          </div>
        </div>
      )}

      {/* Expanded Thought Modal */}
      {expandedThought && (
        <div
          className="fixed inset-0 z-[10070] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setExpandedThought(null)}
        >
          <div
            className="bg-[#090a0f] border border-white/[0.1] rounded-2xl p-5 max-w-xs w-full shadow-2xl relative flex flex-col items-center text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setExpandedThought(null)}
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-16 h-16 rounded-full bg-zinc-800 border-2 border-[#00ffcc]/70 overflow-hidden mb-3">
              {expandedThought.avatar ? (
                <img
                  src={expandedThought.avatar}
                  alt={expandedThought.name}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-bold text-zinc-200 text-lg">
                  {expandedThought.name.substring(0, 2).toUpperCase()}
                </div>
              )}
            </div>

            <h3 className="text-sm font-bold text-white">{expandedThought.name}</h3>
            {expandedThought.handle && (
              <span className="text-xs text-zinc-400 mt-0.5">{expandedThought.handle}</span>
            )}
            <span className="text-[11px] text-[#00ffcc] font-medium mt-1 mb-3">
              {expandedThought.isMine ? 'Your Note' : `${expandedThought.roleBadge || 'Member'}`}
            </span>

            <div className="w-full bg-[#141720] border border-white/[0.07] rounded-xl p-3.5 text-xs text-zinc-100 leading-relaxed text-left">
              &ldquo;{expandedThought.note}&rdquo;
            </div>

            {expandedThought.song && (
              <div className="w-full flex items-center justify-center gap-2 bg-white/[0.04] border border-white/[0.07] p-2 rounded-xl text-xs text-zinc-300 mt-2.5">
                <Music className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                <span className="truncate">{expandedThought.song}</span>
              </div>
            )}

            <div className="w-full flex flex-col gap-2 mt-4">
              {expandedThought.isMine ? (
                <div className="w-full flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setMyNote(null);
                      setIsMyNoteFresh(false);
                      if (typeof localStorage !== 'undefined') {
                        localStorage.removeItem('nexus_user_thought_note');
                      }
                      if (currentUserId && isValidUuid(currentUserId)) {
                        try {
                          await supabase
                            .from('profiles')
                            .update({ update_ticker: null })
                            .eq('id', currentUserId);
                        } catch {}
                      }
                      setExpandedThought(null);
                    }}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Clear Note
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedThought(null);
                      setIsAddingNote(true);
                    }}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Update
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const matched = conversations.find(
                        (c) =>
                          !c.isGroup &&
                          (c.contactId === expandedThought.id ||
                            c.profileName.toLowerCase() === expandedThought.name.toLowerCase())
                      );
                      if (matched) {
                        handleSelectContact(matched);
                      } else if (expandedThought.id && isValidUuid(expandedThought.id)) {
                        const newC: InboxConversation = {
                          contactId: expandedThought.id,
                          profileName: expandedThought.name,
                          avatarUrl: expandedThought.avatar,
                          lastMessage: '',
                          timestamp: new Date().toISOString(),
                          isRead: true,
                          unreadCount: 0,
                          roleBadge: expandedThought.roleBadge || 'USER',
                        };
                        setConversations((prev) => [newC, ...prev]);
                        handleSelectContact(newC);
                      } else {
                        setToastMessage('Profile ID unavailable for direct messaging.');
                      }
                      setExpandedThought(null);
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#00ffcc] to-violet-500 hover:opacity-95 text-[#090a0f] font-bold text-xs transition-opacity flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Message {expandedThought.name.split(' ')[0]}</span>
                  </button>
                  {expandedThought.rawProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectProfile) {
                          onSelectProfile(expandedThought.rawProfile);
                        } else {
                          window.dispatchEvent(
                            new CustomEvent('nexus_open_profile', {
                              detail: {
                                profile_id: expandedThought.id,
                                profile: expandedThought.rawProfile,
                              },
                            })
                          );
                        }
                        setExpandedThought(null);
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>View Profile</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Touch Message Action Sheet (Reactions, Reply, Copy, Report) */}
      {actionSheetMsg && (
        <div
          className="fixed inset-0 z-[10075] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActionSheetMsg(null)}
        >
          <div
            className="w-full sm:max-w-sm bg-[#090a0f] border-t sm:border border-white/[0.12] rounded-t-2xl sm:rounded-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                Message Actions
              </span>
              <button
                type="button"
                onClick={() => setActionSheetMsg(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Close message actions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Emoji Reaction Bar */}
            <div className="flex items-center justify-around bg-[#141720] border border-white/[0.08] rounded-xl p-2">
              {['🤘', '🔥', '💀', '⚡', '🖤', '🙌'].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    handleToggleMessageReaction(actionSheetMsg.id, emoji);
                    setActionSheetMsg(null);
                  }}
                  className="w-10 h-10 rounded-xl hover:bg-white/[0.08] text-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  const target = actionSheetMsg;
                  setActionSheetMsg(null);
                  handleStartReply(target);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#141720] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-semibold text-white flex items-center gap-2.5 cursor-pointer"
              >
                <Reply className="w-4 h-4 text-[#00ffcc]" />
                <span>Reply to message</span>
              </button>

              {actionSheetMsg.textContent && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      navigator.clipboard?.writeText(actionSheetMsg.textContent);
                      setToastMessage('Copied message text.');
                    } catch {}
                    setActionSheetMsg(null);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#141720] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-semibold text-zinc-200 flex items-center gap-2.5 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-violet-400" />
                  <span>Copy text</span>
                </button>
              )}

              {!myIdentitySet.has(String(actionSheetMsg.sender_id || '').toLowerCase()) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = actionSheetMsg;
                    setActionSheetMsg(null);
                    setReportingMsg(target);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-xs font-semibold text-amber-300 flex items-center gap-2.5 cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  <span>Report message</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Report Single Message Modal */}
      {reportingMsg && (
        <div
          className="fixed inset-0 z-[10085] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setReportingMsg(null)}
        >
          <div
            className="w-full max-w-sm bg-[#090a0f] border border-amber-500/30 rounded-2xl p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-300">
                <Flag className="w-4 h-4" />
                <h3 className="text-sm font-bold">Report Message</h3>
              </div>
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="w-8 h-8 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400">
              Select why you are flagging this message for moderation review:
            </p>
            <div className="space-y-1.5">
              {[
                'Harassment or abusive language',
                'Spam or unsolicited promotion',
                'Scam or fraudulent booking offer',
                'Impersonation or safety concern',
              ].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setReportMsgReason(reason)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs border transition-colors cursor-pointer ${
                    reportMsgReason === reason
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 font-semibold'
                      : 'bg-[#141720] border-white/[0.07] text-zinc-300 hover:text-white'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                className="flex-1 min-h-[42px] rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleReportMessage(reportingMsg, reportMsgReason)}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#090a0f] text-xs font-bold cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Select New Message / Group Composer Modal */}
      <InboxComposerModal
        isOpen={isNewMessageModalOpen}
        onClose={() => setIsNewMessageModalOpen(false)}
        contacts={availableRecipientProfiles}
        onStartDirectMessage={handleStartNewMessageWithContact}
        onCreateGroupChat={handleCreateGroupChat}
        accentVariant={isPromoterAccent ? 'promoter' : 'default'}
      />

      {/* Rich Signal Composer Sheet (Demo Waveform, Voice Note, Tour Offer, Show Card) */}
      <RichSignalComposerSheet
        mode={signalComposerMode}
        onClose={() => setSignalComposerMode(null)}
        defaultArtistName={myThreadDisplayName}
        currentUserId={currentUserId}
        onSubmitAudioCard={(card, captionText) => {
          dispatchThreadMessage({
            text: captionText || '',
            audioCard: card,
            replyTo: replyingToRef.current,
          });
        }}
        onSubmitOfferCard={(card, captionText) => {
          dispatchThreadMessage({
            text: captionText || '',
            offerCard: card,
            replyTo: replyingToRef.current,
          });
        }}
      />

      {/* Full-Size DM Image Lightbox with Pinch-to-Zoom & Pan Controls */}
      {activeLightboxImage && (
        <div
          className="fixed inset-0 z-[10085] bg-black/95 backdrop-blur-2xl flex flex-col justify-between select-none animate-fade-in"
          onClick={() => setActiveLightboxImage(null)}
        >
          {/* Top Bar */}
          <div
            className="w-full px-4 sm:px-6 py-3.5 bg-gradient-to-b from-black/90 via-black/60 to-transparent flex items-center justify-between gap-3 z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white truncate">
                  {activeLightboxImage.senderName || 'Shared Media'}
                </span>
                {activeLightboxImage.timestamp && (
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    • {activeLightboxImage.timestamp}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-zinc-400">
                Pinch or double-tap to zoom • Drag to pan
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div className="flex items-center bg-zinc-900/90 border border-white/[0.12] rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => dmLightboxZoom.zoomOut()}
                  disabled={dmLightboxZoom.scale <= 1}
                  className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
                  title="Zoom out"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-mono font-semibold text-emerald-400 tabular-nums min-w-[48px] text-center">
                  {Math.round(dmLightboxZoom.scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => dmLightboxZoom.zoomIn()}
                  disabled={dmLightboxZoom.scale >= 5}
                  className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-40 transition-colors cursor-pointer"
                  title="Zoom in"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {dmLightboxZoom.scale > 1 && (
                  <button
                    type="button"
                    onClick={() => dmLightboxZoom.reset()}
                    className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer border-l border-white/[0.08] ml-0.5"
                    title="Reset zoom"
                    aria-label="Reset zoom"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void triggerSafeRemoteFileDownload({
                    url: activeLightboxImage.url,
                    filename: `nexus-media-${Date.now()}.jpg`,
                    mimeType: 'image/jpeg',
                    triggerNotification,
                  });
                }}
                className="p-2.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-white/[0.12] text-zinc-200 hover:text-white transition-colors cursor-pointer"
                title="Save full resolution"
                aria-label="Save full resolution"
              >
                <Download className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setActiveLightboxImage(null)}
                className="p-2.5 rounded-xl bg-zinc-900/90 hover:bg-rose-500/20 border border-white/[0.12] hover:border-rose-500/40 text-zinc-200 hover:text-rose-300 transition-colors cursor-pointer"
                title="Close lightbox"
                aria-label="Close lightbox"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Pinch-to-Zoom & Pan Stage */}
          <div
            className="flex-1 w-full h-full flex items-center justify-center overflow-hidden p-2 sm:p-6 relative"
            onClick={(e) => e.stopPropagation()}
            {...dmLightboxZoom.containerProps}
          >
            <img
              src={activeLightboxImage.url}
              alt={activeLightboxImage.caption || 'Full size media'}
              style={dmLightboxZoom.imageStyle}
              className="max-w-full max-h-[82vh] w-auto h-auto object-contain rounded-lg shadow-2xl select-none"
              draggable={false}
            />
          </div>

          {/* Optional Caption Footer */}
          {activeLightboxImage.caption ? (
            <div
              className="w-full px-6 py-4 bg-gradient-to-t from-black/90 via-black/70 to-transparent text-center z-20"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-sm text-zinc-100 max-w-2xl mx-auto leading-relaxed break-words">
                {activeLightboxImage.caption}
              </p>
            </div>
          ) : (
            <div className="h-4 shrink-0" />
          )}
        </div>
      )}
    </div>
  );
};

export default InboxTerminal;
