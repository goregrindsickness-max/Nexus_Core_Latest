import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useModalStore } from '../../store/useModalStore';
import { requestPauseSceneRadio } from './utils/mediaPlaybackCoordinator';
import { isProfileFollowedGlobally, saveFollowStateGlobally } from '../../utils/followSyncService';
import {
  ArrowLeft,
  ArrowRight,
  MoreHorizontal,
  PlayCircle,
  User,
  Music,
  Heart,
  MessageSquare,
  Repeat,
  Share2,
  Trash2,
  Disc,
  Plus,
  Activity,
  X,
  PlaySquare,
  Sparkles,
  Send,
  Eye,
  RefreshCw,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Loader2,
  AlertCircle,
  Bookmark,
  Clock,
  LayoutGrid,
  Film,
  Link2,
  Check,
  Flame,
  Gauge,
  Zap,
  Ticket,
  ShoppingBag,
  Users,
  Search,
} from 'lucide-react';
import { CLIPS_VIEW_VISIBILITY_EVENT } from './player/sceneRadioHelpers';
import { UploadClipModal, ClipPinnedAttachmentInput } from './modals/UploadClipModal';
import {
  resolveClipVideoPlaybackUrl,
  trackRealClipView,
  calculateClipsDashboardStats,
  SCENE_PERFORMANCE_VIDEOS,
  isGhostOrDeletedClip,
  markClipDeleted,
  resolveValidClipUserId,
  isClipOwnedByActiveIdentity,
  setClipLikedState,
  syncClipMetadataToBackend,
} from './utils/clipsPersistenceService';
import { extractYouTubeId } from './utils/postSyncUtils';
import { invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import { PHOTO_PIT_FALLBACK_SVG, SILHOUETTE_BAND_SVG } from '../../utils/imageFallbacks';
import {
  InboxConversation,
  createClientMsgId,
  encodeGroupMessagePayload,
  encodeRichMessagePayload,
  isValidUuid,
  readCachedConversations,
  writeCachedConversations,
} from '../../utils/groupMessagingUtils';

import {
  ClipItem,
  ClipCommentItem,
  CLIP_COMMENTS_STORAGE_KEY,
  BOOKMARKED_CLIPS_STORAGE_KEY,
  CLIP_RSVPS_STORAGE_KEY,
  formatSeconds,
  isBrokenOrDeadAvatarUrl,
  getCreatorInitials,
  DEFAULT_COMMENTS,
  buildDefaultClips,
} from './clips/clipsTypesAndData';
import { SingleClipPlayerCard } from './clips/SingleClipPlayerCard';
export type { ClipItem, ClipCommentItem };

const DEFAULT_CLIPS: ClipItem[] = buildDefaultClips(SILHOUETTE_BAND_SVG);

export type ClipsWorkspaceAccentKey =
  | 'band'
  | 'label'
  | 'promoter'
  | 'creative'
  | 'fan'
  | 'industry_pro';

export interface ClipsWorkspaceAccent {
  key: ClipsWorkspaceAccentKey;
  underline: string;
  icon: string;
}

const CLIPS_WORKSPACE_ACCENTS: Record<ClipsWorkspaceAccentKey, ClipsWorkspaceAccent> = {
  band: {
    key: 'band',
    underline: 'bg-[#39ff14] shadow-[0_0_10px_rgba(57,255,20,0.55)]',
    icon: 'text-[#39ff14]',
  },
  label: {
    key: 'label',
    underline: 'bg-orange-400 shadow-[0_0_10px_rgba(249,115,22,0.5)]',
    icon: 'text-orange-400',
  },
  promoter: {
    key: 'promoter',
    underline: 'bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.5)]',
    icon: 'text-amber-400',
  },
  creative: {
    key: 'creative',
    underline: 'bg-pink-400 shadow-[0_0_10px_rgba(236,72,153,0.5)]',
    icon: 'text-pink-400',
  },
  fan: {
    key: 'fan',
    underline: 'bg-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)]',
    icon: 'text-cyan-400',
  },
  industry_pro: {
    key: 'industry_pro',
    underline: 'bg-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.55)]',
    icon: 'text-purple-400',
  },
};

export function resolveClipsWorkspaceAccent(
  portalRole?: string,
  activeWorkspace?: string
): ClipsWorkspaceAccent {
  const roleLower = (portalRole || '').toLowerCase().trim();
  const effective =
    roleLower && roleLower !== 'industry_pro'
      ? roleLower
      : (activeWorkspace || roleLower || 'industry_pro').toLowerCase().trim();

  if (effective === 'band') return CLIPS_WORKSPACE_ACCENTS.band;
  if (effective === 'label') return CLIPS_WORKSPACE_ACCENTS.label;
  if (effective === 'promoter') return CLIPS_WORKSPACE_ACCENTS.promoter;
  if (effective === 'creative') return CLIPS_WORKSPACE_ACCENTS.creative;
  if (effective === 'fan' || effective === 'fan_only') return CLIPS_WORKSPACE_ACCENTS.fan;
  return CLIPS_WORKSPACE_ACCENTS.industry_pro;
}

interface ClipsViewProps {
  userProfile?: any;
  activeBand?: any;
  clips?: ClipItem[];
  setClips?: React.Dispatch<React.SetStateAction<ClipItem[]>>;
  triggerNotification?: (msg: string) => void;
  setActiveTab?: (tab: any) => void;
  portalRole?: string;
  deleteClip?: (id: any) => Promise<void>;
  getSupabase?: () => any;
  allProfiles?: any[];
  discoverProfiles?: any[];
  onSelectProfile?: (userPayload: any) => void;
  onOpenCheckout?: (type: 'ticket' | 'merch', itemData: any) => void;
}

export const ClipsView: React.FC<ClipsViewProps> = ({
  userProfile,
  activeBand,
  clips: propClips,
  setClips: propSetClips,
  triggerNotification,
  setActiveTab,
  portalRole,
  deleteClip,
  getSupabase,
  allProfiles = [],
  discoverProfiles = [],
  onSelectProfile,
  onOpenCheckout,
}) => {
  const [internalClips, setInternalClips] = useState<ClipItem[]>(() => {
    try {
      const saved = localStorage.getItem('nexus_saved_clips');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((c) => !isGhostOrDeletedClip(c));
        }
      }
    } catch (_) {}
    return DEFAULT_CLIPS.filter((c) => !isGhostOrDeletedClip(c));
  });
  const rawClips =
    propClips && propClips.length > 0
      ? propClips
      : internalClips && internalClips.length > 0
      ? internalClips
      : DEFAULT_CLIPS;
  const allClips = useMemo(
    () => rawClips.filter((c) => !isGhostOrDeletedClip(c)),
    [rawClips]
  );
  const setClips = propSetClips || setInternalClips;

  // Discovery Feed Filter & View Mode
  const [feedScope, setFeedScope] = useState<'all' | 'following' | 'saved'>('all');
  const [viewLayout, setViewLayout] = useState<'reel' | 'grid'>('reel');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [activeAudioFilter, setActiveAudioFilter] = useState<string | null>(null);
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);
  const overflowMenuRef = useRef<HTMLDivElement>(null);

  const workspaceAccent = useMemo(
    () => resolveClipsWorkspaceAccent(portalRole, userProfile?.active_workspace),
    [portalRole, userProfile?.active_workspace]
  );

  // Notify Scene Radio player when Clips view mounts/unmounts so floating pill auto-hides
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent(CLIPS_VIEW_VISIBILITY_EVENT, { detail: { active: true } })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent(CLIPS_VIEW_VISIBILITY_EVENT, { detail: { active: false } })
      );
    };
  }, []);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!showOverflowMenu || typeof document === 'undefined') return;
    const handlePointerDown = (e: MouseEvent) => {
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(e.target as Node)) {
        setShowOverflowMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowOverflowMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showOverflowMenu]);

  // Playback Controls — default muted for reliable mobile/Capacitor WebView autoplay
  const [activeClipIndex, setActiveClipIndex] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [activeClipPlaybackSec, setActiveClipPlaybackSec] = useState<number>(0);
  const [seekRequest, setSeekRequest] = useState<{
    clipId: any;
    seconds: number;
    nonce: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Saved / Bookmarked Clips
  const [bookmarkedClipIds, setBookmarkedClipIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(BOOKMARKED_CLIPS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // RSVP'd Shows on Clips
  const [rsvpedShowClipIds, setRsvpedShowClipIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(CLIP_RSVPS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const handleToggleBookmark = (clipId: any) => {
    const key = String(clipId);
    setBookmarkedClipIds((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(BOOKMARKED_CLIPS_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const handleToggleShowRsvp = (clipId: any) => {
    const key = String(clipId);
    setRsvpedShowClipIds((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(CLIP_RSVPS_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  // Dismissed Pinned Show/Merch Cards per Clip
  const [dismissedPinnedClipIds, setDismissedPinnedClipIds] = useState<Record<string, boolean>>({});
  const handleToggleDismissPinned = (clipId: any) => {
    const key = String(clipId);
    setDismissedPinnedClipIds((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const resolveClipAvatar = (clip: ClipItem): string => {
    const creatorLower = String(clip.creator || clip.bandName || clip.band_name || '')
      .trim()
      .toLowerCase();
    const creatorIdLower = String(
      (clip as any).creator_id || clip.user_id || clip.profile_id || ''
    )
      .trim()
      .toLowerCase();

    // 1. Check live profiles from allProfiles / discoverProfiles / userProfile
    const candidateProfiles = [...(allProfiles || []), ...(discoverProfiles || []), userProfile].filter(
      Boolean
    );
    for (const p of candidateProfiles) {
      const pId = String(p.id || p.user_id || '').trim().toLowerCase();
      const pName = String(p.full_name || p.name || p.band_name || '').trim().toLowerCase();
      if (
        (creatorIdLower && pId && pId === creatorIdLower) ||
        (creatorLower && pName && pName === creatorLower)
      ) {
        const pAvatar = p.avatar_url || p.avatar;
        if (!isBrokenOrDeadAvatarUrl(pAvatar)) {
          return pAvatar;
        }
      }
    }

    // 2. Check clip.avatar if it is not a broken/dead storage URL
    if (!isBrokenOrDeadAvatarUrl(clip.avatar)) {
      return clip.avatar;
    }

    // 3. Check DEFAULT_CLIPS for matching creator or id
    const defaultMatch = DEFAULT_CLIPS.find(
      (d) =>
        String(d.id) === String(clip.id) ||
        String(d.creator).toLowerCase() === creatorLower
    );
    if (defaultMatch && !isBrokenOrDeadAvatarUrl(defaultMatch.avatar)) {
      return defaultMatch.avatar;
    }

    // 4. Fall back to YouTube thumbnail if clip is a YouTube video
    const yt = extractYouTubeId(clip.videoUrl || (clip as any).video_url || '');
    if (yt) {
      return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
    }

    // 5. Fall back to clip thumbnail if valid
    const thumb = clip.thumbnailUrl || (clip as any).thumbnail_url;
    if (!isBrokenOrDeadAvatarUrl(thumb)) {
      return thumb!;
    }

    return '';
  };

  // Filtered Clips Stream
  const filteredClips = useMemo(() => {
    return allClips.filter((c) => {
      if (feedScope === 'following') {
        const target = {
          name: c.creator,
          id: (c as any).creator_id || c.user_id || c.profile_id,
          band_name: c.bandName || c.band_name,
        };
        if (!c.isFollowed && !isProfileFollowedGlobally(target)) return false;
      }
      if (feedScope === 'saved' && !bookmarkedClipIds[String(c.id)]) {
        return false;
      }
      if (activeTagFilter) {
        const tagsUpper = (c.tags || []).map((t) => t.replace(/^#/, '').trim().toUpperCase());
        const inCaption = (c.caption || '').toUpperCase().includes(activeTagFilter);
        if (!tagsUpper.includes(activeTagFilter) && !inCaption) return false;
      }
      if (activeAudioFilter) {
        const clipAudio = (c.audio || `${c.creator} - Original Audio`).toLowerCase();
        if (clipAudio !== activeAudioFilter.toLowerCase()) return false;
      }
      return true;
    });
  }, [allClips, feedScope, bookmarkedClipIds, activeTagFilter, activeAudioFilter]);

  // Modals & Drawers
  const [showUploadClipModal, setShowUploadClipModal] = useState(false);
  const [showClipsAnalyticsModal, setShowClipsAnalyticsModal] = useState(false);
  const [inspectedAudioName, setInspectedAudioName] = useState<string | null>(null);
  const [activeClipComments, setActiveClipComments] = useState<any | null>(null);
  const [activeClipShare, setActiveClipShare] = useState<any | null>(null);
  const [activeClipMetrics, setActiveClipMetrics] = useState<any | null>(null);
  const [copiedClipLink, setCopiedClipLink] = useState(false);

  // Pinned Show / Merch Quick-Action Drawer state
  const [activePinnedClip, setActivePinnedClip] = useState<ClipItem | null>(null);
  const [selectedMerchSize, setSelectedMerchSize] = useState<string>('L');
  const [pinnedActionConfirmed, setPinnedActionConfirmed] = useState<string | null>(null);

  // Share to DM / Group Thread state
  const [shareRecipientSearch, setShareRecipientSearch] = useState('');
  const [shareNoteText, setShareNoteText] = useState('');
  const [sentToThreadIds, setSentToThreadIds] = useState<Record<string, boolean>>({});
  const [isDispatchingDm, setIsDispatchingDm] = useState<string | null>(null);

  // Resolve available DM contacts & Group threads for the Share Picker
  const shareableThreads = useMemo(() => {
    const bootIds = [userProfile?.id, userProfile?.email].filter(Boolean) as string[];
    const cachedConvs = readCachedConversations(bootIds);
    const results: InboxConversation[] = [...cachedConvs];
    const seenIds = new Set(cachedConvs.map((c) => String(c.contactId).toLowerCase()));
    const myIdLower = String(userProfile?.id || '').toLowerCase();

    [...(allProfiles || []), ...(discoverProfiles || [])].forEach((p: any) => {
      if (!p) return;
      const pid = String(p.id || p.user_id || '').trim();
      const name = String(p.full_name || p.name || p.band_name || '').trim();
      if (!pid || !name || pid.toLowerCase() === myIdLower || seenIds.has(pid.toLowerCase())) {
        return;
      }
      if (name.toLowerCase() === 'user' || name.toLowerCase() === 'new user') return;
      seenIds.add(pid.toLowerCase());
      results.push({
        contactId: pid,
        profileName: name,
        avatarUrl: p.avatar_url || p.avatar || undefined,
        roleBadge: p.role_badge || p.account_type || 'Member',
        lastMessage: p.console_handle || 'Scene Contact',
        timestamp: new Date().toISOString(),
        isRead: true,
      });
    });

    const q = shareRecipientSearch.trim().toLowerCase();
    if (!q) return results.slice(0, 18);
    return results
      .filter(
        (r) =>
          r.profileName?.toLowerCase().includes(q) ||
          r.roleBadge?.toLowerCase().includes(q) ||
          r.lastMessage?.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [userProfile?.id, userProfile?.email, allProfiles, discoverProfiles, shareRecipientSearch]);

  const handleSendClipToThread = async (target: InboxConversation, clip: ClipItem) => {
    if (!target?.contactId || !clip) return;
    setIsDispatchingDm(target.contactId);

    const clipLink = `${window.location.origin}/?tab=clips&clip=${encodeURIComponent(
      String(clip.id)
    )}`;
    const dropLabel =
      typeof clip.breakdownDropSec === 'number'
        ? ` (⚡ Breakdown @ ${formatSeconds(clip.breakdownDropSec)})`
        : '';
    const customPrefix = shareNoteText.trim() ? `${shareNoteText.trim()}\n` : '';
    const messageBody = `${customPrefix}🎬 Shared Clip by ${clip.creator}${dropLabel}: "${
      clip.caption || clip.title || 'Live Clip'
    }" — ${clipLink}`;

    const supabaseClient = getSupabase ? getSupabase() : null;
    const senderUuid = await resolveValidClipUserId(supabaseClient, userProfile);
    const senderName =
      userProfile?.full_name || userProfile?.name || userProfile?.console_handle || 'You';
    const senderAvatar = userProfile?.avatar_url || userProfile?.avatar || undefined;
    const nowIso = new Date().toISOString();

    try {
      if (supabaseClient && isValidUuid(senderUuid)) {
        if (target.isGroup && target.groupId) {
          const msgId = createClientMsgId();
          const encoded = encodeGroupMessagePayload({
            v: 1,
            groupId: target.groupId,
            groupName: target.groupName || target.profileName,
            members: target.members || [],
            msgId,
            senderName,
            senderAvatar,
            text: messageBody,
          });
          const recipientIds = (target.members || [])
            .map((m) => m.id)
            .filter((id) => isValidUuid(id) && id.toLowerCase() !== senderUuid.toLowerCase());
          const rows = (recipientIds.length > 0 ? recipientIds : [senderUuid]).map((rid) => ({
            sender_id: senderUuid,
            receiver_id: rid,
            recipient_id: rid,
            message: encoded,
            content: encoded,
            is_read: false,
            created_at: nowIso,
          }));
          await supabaseClient.from('nexus_chats').insert(rows);
        } else if (isValidUuid(target.contactId)) {
          const encoded = encodeRichMessagePayload({
            v: 1,
            text: messageBody,
          });
          await supabaseClient.from('nexus_chats').insert([
            {
              sender_id: senderUuid,
              receiver_id: target.contactId,
              recipient_id: target.contactId,
              message: encoded,
              content: encoded,
              is_read: false,
              created_at: nowIso,
            },
          ]);
        }
      }
    } catch (e) {
      console.warn('[ClipsView] DM share dispatch notice:', e);
    }

    // Update cached conversations so Inbox immediately shows the shared clip thread at the top
    const bootIds = [userProfile?.id, userProfile?.email, senderUuid].filter(Boolean) as string[];
    const existingCached = readCachedConversations(bootIds);
    const updatedConv: InboxConversation = {
      ...target,
      lastMessage: messageBody,
      timestamp: nowIso,
      isRead: true,
    };
    const nextCached = [
      updatedConv,
      ...existingCached.filter(
        (c) => String(c.contactId).toLowerCase() !== String(target.contactId).toLowerCase()
      ),
    ];
    writeCachedConversations(bootIds, nextCached);

    handleIncrementShare(clip.id);
    setSentToThreadIds((prev) => ({ ...prev, [target.contactId]: true }));
    setIsDispatchingDm(null);
  };

  // Edit Clip Tags, Breakdown & Pinned Attachment modal state
  const [editingClipModal, setEditingClipModal] = useState<ClipItem | null>(null);
  const [editClipTagsInput, setEditClipTagsInput] = useState('');
  const [editClipCaptionInput, setEditClipCaptionInput] = useState('');
  const [editBreakdownSec, setEditBreakdownSec] = useState<string>('');
  const [editPinType, setEditPinType] = useState<'none' | 'show' | 'merch'>('none');
  const [editPinTitle, setEditPinTitle] = useState('');
  const [editPinSubtitle, setEditPinSubtitle] = useState('');
  const [editPinPrice, setEditPinPrice] = useState('');

  const handleOpenEditClip = (clip: ClipItem) => {
    setEditingClipModal(clip);
    setEditClipTagsInput(clip.tags ? clip.tags.join(', ') : 'SLAM, LIVE');
    setEditClipCaptionInput(clip.caption || clip.title || '');
    setEditBreakdownSec(
      typeof clip.breakdownDropSec === 'number' ? String(clip.breakdownDropSec) : ''
    );
    if (clip.pinnedAttachment) {
      setEditPinType(clip.pinnedAttachment.type);
      setEditPinTitle(clip.pinnedAttachment.title || '');
      setEditPinSubtitle(clip.pinnedAttachment.subtitle || '');
      setEditPinPrice(clip.pinnedAttachment.price || '');
    } else {
      setEditPinType('none');
      setEditPinTitle('');
      setEditPinSubtitle('');
      setEditPinPrice('');
    }
  };

  const handleSaveEditClip = async () => {
    if (!editingClipModal) return;
    const cleanTags = editClipTagsInput
      ? editClipTagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : ['SLAM', 'LIVE'];
    const updatedCaption = editClipCaptionInput.trim();
    const parsedDrop =
      editBreakdownSec.trim() !== '' && Number.isFinite(Number(editBreakdownSec))
        ? Math.max(0, Number(editBreakdownSec))
        : undefined;

    const updatedPin: ClipPinnedAttachmentInput | undefined =
      editPinType !== 'none' && editPinTitle.trim()
        ? {
            type: editPinType,
            id: editingClipModal.pinnedAttachment?.id || `pin_${Date.now()}`,
            title: editPinTitle.trim(),
            subtitle: editPinSubtitle.trim(),
            price: editPinPrice.trim() || (editPinType === 'show' ? '$25' : '$35'),
            ctaLabel: editPinType === 'show' ? 'RSVP / Tickets' : 'Grab Merch',
          }
        : undefined;

    let updatedClipSnapshot: any = {
      ...editingClipModal,
      tags: cleanTags,
      caption: updatedCaption,
      breakdownDropSec: parsedDrop,
      pinnedAttachment: updatedPin,
    };

    setClips((prev) =>
      prev.map((c) => {
        if (c.id === editingClipModal.id) {
          updatedClipSnapshot = {
            ...c,
            tags: cleanTags,
            caption: updatedCaption,
            breakdownDropSec: parsedDrop,
            pinnedAttachment: updatedPin,
          };
          return updatedClipSnapshot;
        }
        return c;
      })
    );

    try {
      const raw = localStorage.getItem('nexus_saved_clips');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          const updated = list.map((c: any) =>
            c.id === editingClipModal.id
              ? {
                  ...c,
                  tags: cleanTags,
                  caption: updatedCaption,
                  breakdownDropSec: parsedDrop,
                  pinnedAttachment: updatedPin,
                }
              : c
          );
          localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
        }
      }
    } catch (_) {}

    const client = getSupabase ? getSupabase() : null;
    if (client && editingClipModal.id) {
      try {
        await client
          .from('clips')
          .update({ tags: cleanTags, caption: updatedCaption, description: updatedCaption })
          .eq('id', editingClipModal.id);
      } catch (_) {}
    }

    invalidateSupabaseQueryCache('social_clips_');
    await syncClipMetadataToBackend(editingClipModal.id, updatedClipSnapshot, client);

    setEditingClipModal(null);
  };

  // New clip form states
  const [newClipVideoUrl, setNewClipVideoUrl] = useState('');
  const [selectedClipFile, setSelectedClipFile] = useState<File | null>(null);
  const [newClipCaption, setNewClipCaption] = useState('');
  const [newClipSong, setNewClipSong] = useState('Original Audio');
  const [newClipBandName, setNewClipBandName] = useState(
    (portalRole === 'band' && activeBand?.name) || userProfile?.band_name || userProfile?.name || ''
  );
  const [newClipTags, setNewClipTags] = useState('SLAM, LIVE, DEATHCORE');

  // Persisted Comments with Timestamp Tagging
  const [commentInput, setCommentInput] = useState('');
  const [attachTimestampToComment, setAttachTimestampToComment] = useState(false);
  const [clipCommentsList, setClipCommentsList] = useState<Record<string, ClipCommentItem[]>>(
    () => {
      try {
        const raw = localStorage.getItem(CLIP_COMMENTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return { ...DEFAULT_COMMENTS, ...parsed };
        }
      } catch (_) {}
      return DEFAULT_COMMENTS;
    }
  );

  // Merge hydrated clip.comments_list from backend into local comments state
  useEffect(() => {
    if (!Array.isArray(allClips) || allClips.length === 0) return;
    setClipCommentsList((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const c of allClips) {
        if (Array.isArray(c.comments_list) && c.comments_list.length > 0) {
          const key = String(c.id);
          const existing = next[key] || [];
          const existingIds = new Set(existing.map((item) => item.id));
          const merged = [...existing];
          for (const remoteComment of c.comments_list) {
            if (remoteComment && remoteComment.id && !existingIds.has(remoteComment.id)) {
              merged.push(remoteComment);
              changed = true;
            }
          }
          if (changed) next[key] = merged;
        }
      }
      return changed ? next : prev;
    });
  }, [allClips]);

  // Deep-link to ?clip=<id> when arriving from a shared clip URL
  const handledDeepLinkClipRef = useRef<string | null>(null);
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const targetClipId = sp.get('clip');
      if (!targetClipId || handledDeepLinkClipRef.current === targetClipId) return;
      const matchIdx = filteredClips.findIndex(
        (c) => String(c.id).toLowerCase() === String(targetClipId).trim().toLowerCase()
      );
      if (matchIdx >= 0) {
        handledDeepLinkClipRef.current = targetClipId;
        jumpToClipInReel(filteredClips[matchIdx].id);
      }
    } catch (_) {}
  }, [filteredClips]);

  // Track viewport intersection with IntersectionObserver to update active clip
  useEffect(() => {
    const container = containerRef.current;
    if (!container || viewLayout !== 'reel') return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const idxAttr = (entry.target as HTMLElement).getAttribute('data-clip-index');
            const parsedIdx = idxAttr !== null ? Number(idxAttr) : NaN;
            if (Number.isFinite(parsedIdx)) {
              setActiveClipIndex((prev) => (prev === parsedIdx ? prev : parsedIdx));
            }
          }
        }
      },
      { root: container, threshold: 0.65 }
    );

    const cards = Array.from(container.querySelectorAll('[data-clip-index]'));
    cards.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [viewLayout, filteredClips.length]);

  const handleLikeClip = (clipId: any, forceLike?: boolean) => {
    let targetUpdatedClip: any = null;
    let nextLikedResult: boolean | null = null;
    let nextLikesCountResult: number | null = null;
    const activeUid = userProfile?.id ? String(userProfile.id).toLowerCase() : '';

    setClips((prev) => {
      const updated = prev.map((c) => {
        if (String(c.id) === String(clipId)) {
          const nextHasLiked = forceLike !== undefined ? forceLike : !c.hasLiked;
          if (nextHasLiked === c.hasLiked) return c;
          const baseLikes = Number(c.likes ?? (c as any).likes_count ?? 0);
          const nextLikesCount = nextHasLiked ? baseLikes + 1 : Math.max(0, baseLikes - 1);
          const existingLikedBy = Array.isArray(c.liked_by) ? c.liked_by : [];
          const nextLikedBy = activeUid
            ? nextHasLiked
              ? Array.from(new Set([...existingLikedBy, activeUid]))
              : existingLikedBy.filter((uid) => String(uid).toLowerCase() !== activeUid)
            : existingLikedBy;

          nextLikedResult = nextHasLiked;
          nextLikesCountResult = nextLikesCount;
          targetUpdatedClip = {
            ...c,
            hasLiked: nextHasLiked,
            likes: nextLikesCount,
            likes_count: nextLikesCount,
            liked_by: nextLikedBy,
          };
          return targetUpdatedClip;
        }
        return c;
      });
      try {
        localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    if (nextLikedResult !== null) {
      setClipLikedState(userProfile?.id, clipId, nextLikedResult);
    }

    const client = getSupabase ? getSupabase() : null;
    if (client && typeof clipId === 'string' && nextLikesCountResult !== null) {
      try {
        client
          .from('clips')
          .update({ likes_count: nextLikesCountResult })
          .eq('id', clipId)
          .then(() => {}, () => {});
      } catch (_) {}
    }

    if (targetUpdatedClip) {
      syncClipMetadataToBackend(clipId, targetUpdatedClip, client);
    }
  };

  const handleAddComment = (clipId: any) => {
    if (!commentInput.trim()) return;
    const newComm: ClipCommentItem = {
      id: `cc_${Date.now()}`,
      author: userProfile?.full_name || userProfile?.name || 'Scene Member',
      avatar: userProfile?.avatar_url || userProfile?.avatar,
      text: commentInput.trim(),
      time: 'Just now',
      videoTimestampSec: attachTimestampToComment ? activeClipPlaybackSec : null,
    };

    let updatedClipCommentsArr: ClipCommentItem[] = [];
    setClipCommentsList((prev) => {
      updatedClipCommentsArr = [...(prev[clipId] || []), newComm];
      const next = {
        ...prev,
        [clipId]: updatedClipCommentsArr,
      };
      try {
        localStorage.setItem(CLIP_COMMENTS_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });

    let targetUpdatedClip: any = null;
    let nextCommentsCount = 1;
    setClips((prev) => {
      const updated = prev.map((c) => {
        if (String(c.id) === String(clipId)) {
          nextCommentsCount = Number(c.comments ?? (c as any).comments_count ?? 0) + 1;
          targetUpdatedClip = {
            ...c,
            comments: nextCommentsCount,
            comments_count: nextCommentsCount,
            comments_list: updatedClipCommentsArr.length > 0 ? updatedClipCommentsArr : [...(c.comments_list || []), newComm],
          };
          return targetUpdatedClip;
        }
        return c;
      });
      try {
        localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });

    const client = getSupabase ? getSupabase() : null;
    if (client && typeof clipId === 'string') {
      try {
        client
          .from('clips')
          .update({ comments_count: nextCommentsCount })
          .eq('id', clipId)
          .then(() => {}, () => {});
      } catch (_) {}
    }

    if (targetUpdatedClip) {
      syncClipMetadataToBackend(clipId, targetUpdatedClip, client);
    }

    setCommentInput('');
    setAttachTimestampToComment(false);
  };

  const handleIncrementShare = (clipId: any) => {
    let targetUpdatedClip: any = null;
    setClips((prev) => {
      const updated = prev.map((c) => {
        if (String(c.id) === String(clipId)) {
          const nextShares = Number(c.shares ?? (c as any).shares_count ?? 0) + 1;
          targetUpdatedClip = {
            ...c,
            shares: nextShares,
            shares_count: nextShares,
          };
          return targetUpdatedClip;
        }
        return c;
      });
      try {
        localStorage.setItem('nexus_saved_clips', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
    const client = getSupabase ? getSupabase() : null;
    if (targetUpdatedClip) {
      syncClipMetadataToBackend(clipId, targetUpdatedClip, client);
    }
  };

  const cyclePlaybackRate = () => {
    const rates = [1, 1.25, 1.5, 0.75];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    setPlaybackRate(rates[nextIdx]);
  };

  const jumpToClipInReel = (clipId: any) => {
    const idx = filteredClips.findIndex((c) => String(c.id) === String(clipId));
    setViewLayout('reel');
    if (idx >= 0) {
      setActiveClipIndex(idx);
      setTimeout(() => {
        const container = containerRef.current;
        const child = container?.children[idx] as HTMLElement | undefined;
        child?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const isReelStageActive = filteredClips.length > 0 && viewLayout === 'reel';

  return (
    <div className="w-full bg-[#090a0f] flex flex-col items-center animate-in fade-in duration-300 pb-20">
      <div className="w-full max-w-[480px] relative flex flex-col">
        {/* Floating Gradient Top Bar (no outer border box, fits 360px+ without wrapping or clipping) */}
        <header
          data-testid="clips-top-bar"
          className={`${
            isReelStageActive ? 'absolute top-0 left-0 right-0 z-30' : 'relative w-full z-30 mb-2'
          } flex flex-col gap-2 px-2.5 pt-2.5 pb-4 bg-gradient-to-b from-black/80 via-black/45 to-transparent pointer-events-none`}
        >
          <div className="flex items-center justify-between gap-1.5 min-w-0 pointer-events-auto">
            {/* Left: Compact Back icon button */}
            <button
              type="button"
              onClick={() => {
                if (setActiveTab) setActiveTab('feed');
              }}
              className="w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md text-zinc-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Back to Feed"
              aria-label="Back to Feed"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            {/* Center: Single-line text tabs with thin workspace-accent underline */}
            <nav
              role="tablist"
              aria-label="Clips feed scope"
              className="flex items-center justify-center gap-1.5 sm:gap-3 min-w-0"
            >
              {(
                [
                  { id: 'all', label: 'For You' },
                  { id: 'following', label: 'Following' },
                  { id: 'saved', label: 'Saved' },
                ] as const
              ).map((tab) => {
                const isActive = feedScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-active={isActive ? 'true' : 'false'}
                    onClick={() => {
                      setFeedScope(tab.id);
                      setActiveClipIndex(0);
                    }}
                    className={`relative px-2 py-1.5 text-[13px] font-semibold tracking-tight whitespace-nowrap shrink-0 transition-colors cursor-pointer drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${
                      isActive ? 'text-white' : 'text-zinc-300/80 hover:text-white'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {isActive && (
                      <span
                        data-testid="clips-active-tab-underline"
                        data-workspace={workspaceAccent.key}
                        aria-hidden="true"
                        className={`absolute left-2 right-2 bottom-0 h-[2px] rounded-full ${workspaceAccent.underline}`}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Right: Upload (+) icon, Grid/Reel toggle icon, and Overflow (⋯) menu */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowUploadClipModal(true)}
                className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md text-zinc-100 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Upload New Clip"
                aria-label="Upload New Clip"
              >
                <Plus className={`w-4 h-4 ${workspaceAccent.icon}`} />
              </button>

              <button
                type="button"
                onClick={() => setViewLayout((v) => (v === 'reel' ? 'grid' : 'reel'))}
                className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md text-zinc-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title={viewLayout === 'reel' ? 'Switch to Grid Browser' : 'Switch to Vertical Reels'}
                aria-label={
                  viewLayout === 'reel' ? 'Switch to Grid Browser' : 'Switch to Vertical Reels'
                }
              >
                {viewLayout === 'reel' ? (
                  <LayoutGrid className="w-4 h-4" />
                ) : (
                  <Film className={`w-4 h-4 ${workspaceAccent.icon}`} />
                )}
              </button>

              <div className="relative" ref={overflowMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowOverflowMenu((prev) => !prev)}
                  className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-md text-zinc-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title="More Clips Options"
                  aria-label="More Clips Options"
                  aria-haspopup="menu"
                  aria-expanded={showOverflowMenu}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {showOverflowMenu && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-48 rounded-xl bg-[#12141a]/95 backdrop-blur-md border border-white/10 shadow-2xl p-1 z-50"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowOverflowMenu(false);
                        setShowClipsAnalyticsModal(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                    >
                      <Activity className={`w-3.5 h-3.5 shrink-0 ${workspaceAccent.icon}`} />
                      <span className="whitespace-nowrap">Creator Dashboard</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowOverflowMenu(false);
                        setIsMuted((prev) => !prev);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer text-left"
                    >
                      {isMuted ? (
                        <Volume2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                      )}
                      <span className="whitespace-nowrap">
                        {isMuted ? 'Unmute Clips' : 'Mute Clips'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Active Tag or Audio Filter Banner */}
          {(activeTagFilter || activeAudioFilter) && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#12141a]/85 backdrop-blur-md border border-white/10 text-xs pointer-events-auto">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="text-zinc-200 truncate">
                  Filtering by{' '}
                  <strong className="text-rose-300 font-mono">
                    {activeTagFilter ? `#${activeTagFilter}` : activeAudioFilter}
                  </strong>{' '}
                  ({filteredClips.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTagFilter(null);
                  setActiveAudioFilter(null);
                }}
                className="text-[11px] font-bold text-rose-300 hover:text-white flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>Clear</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </header>

        {/* Main Reels or Grid Container */}
        {filteredClips.length === 0 ? (
          <div className="w-full h-[460px] bg-zinc-950 border border-zinc-900 rounded-2xl flex flex-col items-center justify-center p-8 text-center gap-3 mb-8">
            <PlaySquare className="w-10 h-10 text-zinc-600" />
            <h4 className="text-sm font-bold text-white">No matching clips in this view</h4>
            <p className="text-xs text-zinc-500 max-w-xs">
              {feedScope === 'saved'
                ? 'Tap the Save icon on any clip to bookmark breakdowns and live cuts for quick replay.'
                : 'Try clearing your active filter or switch back to For You.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setFeedScope('all');
                setActiveTagFilter(null);
                setActiveAudioFilter(null);
              }}
              className="mt-1 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
            >
              Show All Clips
            </button>
          </div>
        ) : viewLayout === 'grid' ? (
          <div className="w-full px-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-8">
            {filteredClips.map((clip, gIdx) => (
              <button
                key={clip.id ? `grid-${clip.id}-${gIdx}` : `grid-${gIdx}`}
                type="button"
                onClick={() => jumpToClipInReel(clip.id)}
                className="relative aspect-[9/16] rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-rose-500/60 group text-left cursor-pointer transition-all"
              >
                {(() => {
                  const gridThumb =
                    clip.thumbnailUrl || (clip as any).thumbnail_url || resolveClipAvatar(clip);
                  return gridThumb ? (
                    <img
                      src={gridThumb}
                      alt={clip.creator}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-black flex items-center justify-center">
                      <PlayCircle className="w-10 h-10 text-rose-500/70 group-hover:scale-110 transition-transform" />
                    </div>
                  );
                })()}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold text-white bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-md truncate">
                    {clip.creator}
                  </span>
                  {typeof clip.breakdownDropSec === 'number' && (
                    <span className="text-[9px] font-mono font-bold text-amber-300 bg-black/70 border border-amber-400/40 px-1.5 py-0.5 rounded shrink-0">
                      ⚡ {formatSeconds(clip.breakdownDropSec)}
                    </span>
                  )}
                </div>
                <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                  <p className="text-[11px] font-medium text-zinc-200 line-clamp-2 leading-tight">
                    {clip.caption || clip.title}
                  </p>
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-300 pt-0.5">
                    <span className="flex items-center gap-1">
                      <Eye className="w-3 h-3 text-cyan-400" />
                      {(clip.views || 0).toLocaleString()}
                    </span>
                    <span className="flex items-center gap-1">
                      <Heart className="w-3 h-3 text-rose-400" />
                      {(clip.likes || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div
            ref={containerRef}
            data-testid="clips-reel-stage"
            className="w-full h-[calc(100dvh-160px)] min-h-[460px] max-h-[820px] relative bg-[#090a0f] overflow-hidden flex flex-col snap-y snap-mandatory overflow-y-scroll no-scrollbar"
          >
            {filteredClips.map((clip, cIdx) => (
              <SingleClipPlayerCard
                key={clip.id ? `clip-${clip.id}-${cIdx}` : `clip-${cIdx}`}
                clip={clip}
                index={cIdx}
                isActive={cIdx === activeClipIndex}
                isAdjacent={Math.abs(cIdx - activeClipIndex) === 1}
                isMuted={isMuted}
                playbackRate={playbackRate}
                isBookmarked={Boolean(bookmarkedClipIds[String(clip.id)])}
                isRsvped={Boolean(rsvpedShowClipIds[String(clip.id)])}
                isPinnedDismissed={Boolean(dismissedPinnedClipIds[String(clip.id)])}
                onToggleDismissPinned={handleToggleDismissPinned}
                resolvedAvatarUrl={resolveClipAvatar(clip)}
                defaultClips={DEFAULT_CLIPS}
                onToggleMute={() => setIsMuted((prev) => !prev)}
                onForceMute={() => setIsMuted(true)}
                onCyclePlaybackRate={cyclePlaybackRate}
                onToggleBookmark={handleToggleBookmark}
                onOpenPinnedAttachment={(c) => {
                  setPinnedActionConfirmed(null);
                  setActivePinnedClip(c);
                }}
                onSelectTagFilter={(tag) => {
                  setActiveTagFilter((prev) => (prev === tag ? null : tag));
                  setActiveClipIndex(0);
                }}
                onSelectAudioFilter={(audioName) => setInspectedAudioName(audioName)}
                onTimeUpdateSec={cIdx === activeClipIndex ? setActiveClipPlaybackSec : undefined}
                seekRequest={seekRequest}
                userProfile={userProfile}
                activeBand={activeBand}
                portalRole={portalRole}
                onSelectProfile={onSelectProfile}
                handleLikeClip={handleLikeClip}
                setActiveClipComments={setActiveClipComments}
                setActiveClipShare={(cid) => {
                  setSentToThreadIds({});
                  setShareNoteText('');
                  setShareRecipientSearch('');
                  setActiveClipShare(cid);
                }}
                setActiveClipMetrics={setActiveClipMetrics}
                deleteClip={deleteClip}
                setClips={setClips}
                onEditClipTags={handleOpenEditClip}
              />
            ))}
          </div>
        )}
      </div>

      {/* UPLOAD CLIP MODAL */}
      <UploadClipModal
        showUploadClipModal={showUploadClipModal}
        setShowUploadClipModal={setShowUploadClipModal}
        newClipVideoUrl={newClipVideoUrl}
        setNewClipVideoUrl={setNewClipVideoUrl}
        selectedClipFile={selectedClipFile}
        setSelectedClipFile={setSelectedClipFile}
        newClipCaption={newClipCaption}
        setNewClipCaption={setNewClipCaption}
        newClipSongTitle={newClipSong}
        setNewClipSongTitle={setNewClipSong}
        newClipBandName={newClipBandName}
        setNewClipBandName={setNewClipBandName}
        newClipTags={newClipTags}
        setNewClipTags={setNewClipTags}
        setClips={setClips}
        userProfile={userProfile}
        activeBand={activeBand}
        portalRole={portalRole}
        triggerNotification={triggerNotification}
        getSupabase={getSupabase}
      />

      {/* PINNED SHOW RSVP / MERCH QUICK-CHECKOUT DRAWER */}
      <AnimatePresence>
        {activePinnedClip && activePinnedClip.pinnedAttachment && (
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setActivePinnedClip(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#111318] border border-zinc-800 rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2">
                  {activePinnedClip.pinnedAttachment.type === 'show' ? (
                    <Ticket className="w-4 h-4 text-rose-400" />
                  ) : (
                    <ShoppingBag className="w-4 h-4 text-cyan-400" />
                  )}
                  <span className="text-xs font-black uppercase tracking-wider text-white">
                    {activePinnedClip.pinnedAttachment.type === 'show'
                      ? 'Pinned Show & Tickets'
                      : 'Pinned Band Merch Drop'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePinnedClip(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-900 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] font-mono uppercase text-rose-400 font-bold">
                    {activePinnedClip.creator}
                  </span>
                  <h4 className="text-sm font-bold text-white mt-0.5">
                    {activePinnedClip.pinnedAttachment.title}
                  </h4>
                  {activePinnedClip.pinnedAttachment.subtitle && (
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {activePinnedClip.pinnedAttachment.subtitle}
                    </p>
                  )}
                </div>
                {activePinnedClip.pinnedAttachment.price && (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-sm font-black shrink-0">
                    {activePinnedClip.pinnedAttachment.price}
                  </span>
                )}
              </div>

              {activePinnedClip.pinnedAttachment.type === 'merch' && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-zinc-400 font-bold">
                    Select Size
                  </span>
                  <div className="flex items-center gap-2">
                    {['S', 'M', 'L', 'XL', '2XL'].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setSelectedMerchSize(sz)}
                        className={`flex-1 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          selectedMerchSize === sz
                            ? 'bg-rose-600 border-rose-500 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {pinnedActionConfirmed && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{pinnedActionConfirmed}</span>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                {activePinnedClip.pinnedAttachment.type === 'show' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        handleToggleShowRsvp(activePinnedClip.id);
                        const nextGoing = !rsvpedShowClipIds[String(activePinnedClip.id)];
                        setPinnedActionConfirmed(
                          nextGoing
                            ? `You're marked as Going to ${activePinnedClip.pinnedAttachment?.title}!`
                            : 'Removed RSVP.'
                        );
                      }}
                      className={`flex-1 py-3 rounded-xl border text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        rsvpedShowClipIds[String(activePinnedClip.id)]
                          ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300'
                          : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-white'
                      }`}
                    >
                      {rsvpedShowClipIds[String(activePinnedClip.id)] ? '✓ RSVP Going' : 'RSVP Going'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const pin = activePinnedClip.pinnedAttachment!;
                        const numPrice =
                          Number(String(pin.price || '25').replace(/[^0-9.]/g, '')) || 25;
                        if (onOpenCheckout) {
                          setActivePinnedClip(null);
                          onOpenCheckout('ticket', {
                            id: pin.id || `tkt_${activePinnedClip.id}`,
                            title: pin.title,
                            headliner: activePinnedClip.creator,
                            venue: pin.subtitle || 'Scene Venue',
                            price: numPrice,
                            ticketPrice: numPrice,
                            thumbnail: activePinnedClip.avatar,
                          });
                        } else {
                          handleToggleShowRsvp(activePinnedClip.id);
                          setPinnedActionConfirmed(
                            `Ticket reserved for ${pin.title} (${pin.price || '$25'})!`
                          );
                        }
                      }}
                      className="flex-1 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shadow-lg"
                    >
                      Grab Tickets ({activePinnedClip.pinnedAttachment.price || '$25'})
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const pin = activePinnedClip.pinnedAttachment!;
                      const numPrice =
                        Number(String(pin.price || '35').replace(/[^0-9.]/g, '')) || 35;
                      if (onOpenCheckout) {
                        setActivePinnedClip(null);
                        onOpenCheckout('merch', {
                          id: pin.id || `merch_${activePinnedClip.id}`,
                          name: pin.title,
                          bandName: activePinnedClip.creator,
                          size: selectedMerchSize,
                          price: numPrice,
                          thumbnail: activePinnedClip.avatar,
                        });
                      } else {
                        setPinnedActionConfirmed(
                          `Added ${pin.title} (Size ${selectedMerchSize}) to your order!`
                        );
                      }
                    }}
                    className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shadow-lg"
                  >
                    Buy Merch • Size {selectedMerchSize} (
                    {activePinnedClip.pinnedAttachment.price || '$35'})
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* TIMESTAMPED CLIPS COMMENTS DRAWER */}
      <AnimatePresence>
        {activeClipComments && (
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex justify-center items-end md:items-center p-4"
            onClick={() => setActiveClipComments(null)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-md max-h-[75vh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between p-4 border-b border-zinc-900">
                <span className="text-xs font-black uppercase text-white tracking-wider flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-cyan-400" /> Pit Comments (
                  {(clipCommentsList[activeClipComments] || []).length})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveClipComments(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 flex-1 overflow-y-auto space-y-2.5 no-scrollbar">
                {(clipCommentsList[activeClipComments] || []).map((comm, commIdx) => (
                  <div
                    key={comm.id ? `comm-${comm.id}-${commIdx}` : `comm-${commIdx}`}
                    className="bg-zinc-950/70 p-3 rounded-xl border border-zinc-900 space-y-1.5"
                  >
                    <div className="flex justify-between items-center text-[10px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-rose-400">{comm.author}</span>
                        {typeof comm.videoTimestampSec === 'number' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSeekRequest({
                                clipId: activeClipComments,
                                seconds: comm.videoTimestampSec!,
                                nonce: Date.now(),
                              });
                              setActiveClipComments(null);
                            }}
                            className="px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/30 text-cyan-300 font-mono text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                            title="Jump to this moment in the clip"
                          >
                            <Clock className="w-2.5 h-2.5" />
                            <span>{formatSeconds(comm.videoTimestampSec)}</span>
                          </button>
                        )}
                      </div>
                      <span className="text-zinc-500 font-mono">{comm.time}</span>
                    </div>
                    <p className="text-xs text-zinc-200 leading-relaxed">{comm.text}</p>
                  </div>
                ))}
                {(!clipCommentsList[activeClipComments] ||
                  clipCommentsList[activeClipComments].length === 0) && (
                  <p className="text-center text-xs text-zinc-500 py-8">
                    No comments yet. Drop a timestamped breakdown note!
                  </p>
                )}
              </div>

              <div className="p-3 border-t border-zinc-900 bg-zinc-950/80 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <button
                    type="button"
                    onClick={() => setAttachTimestampToComment((v) => !v)}
                    className={`text-[11px] font-mono flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                      attachTimestampToComment
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>
                      Tag current moment ({formatSeconds(activeClipPlaybackSec)})
                    </span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Drop a comment or breakdown callout..."
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddComment(activeClipComments);
                    }}
                    className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddComment(activeClipComments)}
                    className="bg-rose-600 hover:bg-rose-500 text-white px-4 rounded-xl text-xs font-bold uppercase transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SHARE CLIP + SEND TO DM / GROUP THREAD PICKER MODAL */}
      <AnimatePresence>
        {activeClipShare !== null &&
          (() => {
            const sharedClip = allClips.find((c) => String(c.id) === String(activeClipShare));
            const shareUrl = `${window.location.origin}/?tab=clips&clip=${encodeURIComponent(
              String(activeClipShare)
            )}`;
            return (
              <div
                className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setActiveClipShare(null)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-t-2xl sm:rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
                >
                  <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-900 bg-zinc-950 shrink-0">
                    <span className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5 text-white">
                      <Share2 className="w-4 h-4 text-cyan-400" /> Share Clip &amp; Send to DM
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveClipShare(null)}
                      className="text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-4 space-y-4 overflow-y-auto no-scrollbar flex-1">
                    {sharedClip && (
                      <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-900 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center">
                          {sharedClip.avatar ? (
                            <img
                              src={sharedClip.avatar}
                              alt={sharedClip.creator}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <PlayCircle className="w-5 h-5 text-rose-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">
                            {sharedClip.creator}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {sharedClip.caption || sharedClip.title}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Send Directly to DM or Group Thread */}
                    {sharedClip && (
                      <div className="bg-zinc-950/90 border border-zinc-900 rounded-xl p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-white flex items-center gap-1.5">
                            <Send className="w-3.5 h-3.5 text-rose-400" />
                            <span>Send to DM or Group Thread</span>
                          </span>
                          {Object.keys(sentToThreadIds).length > 0 && setActiveTab && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveClipShare(null);
                                setActiveTab('inbox');
                              }}
                              className="text-[10px] font-bold text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              Open Inbox →
                            </button>
                          )}
                        </div>

                        <input
                          type="text"
                          placeholder="Add an optional note (e.g. Peep this breakdown at 0:08)..."
                          value={shareNoteText}
                          onChange={(e) => setShareNoteText(e.target.value)}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500/60"
                        />

                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            placeholder="Search contacts or group threads..."
                            value={shareRecipientSearch}
                            onChange={(e) => setShareRecipientSearch(e.target.value)}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-rose-500/60"
                          />
                        </div>

                        <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5 no-scrollbar">
                          {shareableThreads.length === 0 ? (
                            <p className="text-[11px] text-zinc-500 text-center py-4">
                              No matching contacts or group threads found.
                            </p>
                          ) : (
                            shareableThreads.map((thread) => {
                              const alreadySent = Boolean(sentToThreadIds[thread.contactId]);
                              const isSendingNow = isDispatchingDm === thread.contactId;
                              return (
                                <div
                                  key={thread.contactId}
                                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-zinc-900/60 hover:bg-zinc-900 border border-zinc-800/70"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-full bg-zinc-800 overflow-hidden flex items-center justify-center text-[10px] font-bold text-zinc-200 shrink-0">
                                      {thread.avatarUrl ? (
                                        <img
                                          src={thread.avatarUrl}
                                          alt={thread.profileName}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : thread.isGroup ? (
                                        <Users className="w-4 h-4 text-rose-400" />
                                      ) : (
                                        (thread.profileName || 'SC').slice(0, 2).toUpperCase()
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-white truncate">
                                        {thread.profileName}
                                      </p>
                                      <p className="text-[10px] text-zinc-400 truncate">
                                        {thread.isGroup
                                          ? `Group · ${thread.members?.length || 2} members`
                                          : thread.roleBadge || 'Scene Contact'}
                                      </p>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={alreadySent || isSendingNow}
                                    onClick={() => handleSendClipToThread(thread, sharedClip)}
                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${
                                      alreadySent
                                        ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                                    }`}
                                  >
                                    {alreadySent ? 'Sent ✓' : isSendingNow ? 'Sending…' : 'Send'}
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {/* Quick Share Actions */}
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(shareUrl);
                            setCopiedClipLink(true);
                            handleIncrementShare(activeClipShare);
                            setTimeout(() => setCopiedClipLink(false), 1800);
                          } catch (_) {}
                        }}
                        className="p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {copiedClipLink ? (
                          <Check className="w-5 h-5 text-emerald-400" />
                        ) : (
                          <Link2 className="w-5 h-5 text-cyan-400" />
                        )}
                        <span className="text-[11px] font-semibold text-zinc-200">
                          {copiedClipLink ? 'Copied!' : 'Copy Link'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleIncrementShare(activeClipShare);
                          setClips((prev) =>
                            prev.map((c) =>
                              String(c.id) === String(activeClipShare)
                                ? { ...c, reposts: (c.reposts || 0) + 1 }
                                : c
                            )
                          );
                          setActiveClipShare(null);
                        }}
                        className="p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Repeat className="w-5 h-5 text-emerald-400" />
                        <span className="text-[11px] font-semibold text-zinc-200">Repost</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          handleIncrementShare(activeClipShare);
                          if (navigator.share) {
                            try {
                              await navigator.share({
                                title: sharedClip?.creator || 'Scene Clip',
                                text: sharedClip?.caption || 'Check out this clip on Nexus',
                                url: shareUrl,
                              });
                            } catch (_) {}
                          } else {
                            try {
                              await navigator.clipboard.writeText(shareUrl);
                            } catch (_) {}
                          }
                          setActiveClipShare(null);
                        }}
                        className="p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 flex flex-col items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Share2 className="w-5 h-5 text-rose-400" />
                        <span className="text-[11px] font-semibold text-zinc-200">External</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })()}
      </AnimatePresence>

      {/* SINGLE CLIP TELEMETRY / INSIGHTS MODAL */}
      <AnimatePresence>
        {activeClipMetrics !== null &&
          (() => {
            const targetClip = allClips.find((c) => String(c.id) === String(activeClipMetrics));
            if (!targetClip) return null;
            const views = Math.max(1, targetClip.views || 1);
            const interactions =
              (targetClip.likes || 0) + (targetClip.comments || 0) + (targetClip.shares || 0);
            const engRate = ((interactions / views) * 100).toFixed(1);

            return (
              <div
                className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-center justify-center p-4"
                onClick={() => setActiveClipMetrics(null)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                    <span className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400" /> Clip Insights
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveClipMetrics(null)}
                      className="text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <p className="text-xs font-bold text-white truncate">{targetClip.creator}</p>
                    <p className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">
                      {targetClip.caption || targetClip.title}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase">Views</span>
                      <p className="text-lg font-black text-white mt-0.5 tabular-nums">
                        {(targetClip.views || 0).toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase">
                        Engagement
                      </span>
                      <p className="text-lg font-black text-emerald-400 mt-0.5 tabular-nums">
                        {engRate}%
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase">Likes</span>
                      <p className="text-lg font-black text-rose-400 mt-0.5 tabular-nums">
                        {(targetClip.likes || 0).toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase">
                        Shares &amp; Reposts
                      </span>
                      <p className="text-lg font-black text-cyan-400 mt-0.5 tabular-nums">
                        {((targetClip.shares || 0) + (targetClip.reposts || 0)).toLocaleString()}
                      </p>
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })()}
      </AnimatePresence>

      {/* CLIPS ANALYTICS DASHBOARD MODAL */}
      <AnimatePresence>
        {showClipsAnalyticsModal &&
          (() => {
            const stats = calculateClipsDashboardStats(
              allClips as any,
              userProfile?.id,
              userProfile,
              activeBand,
              portalRole
            );
            return (
              <div
                className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex justify-center items-center p-4"
                onClick={() => setShowClipsAnalyticsModal(false)}
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-[0_0_40px_rgba(0,255,204,0.12)]"
                >
                  <div className="flex justify-between items-center border-b border-zinc-900 pb-3">
                    <span className="text-xs font-black uppercase text-emerald-400 tracking-wider flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400" /> Clips Performance &amp;
                      Engagement
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowClipsAnalyticsModal(false)}
                      className="text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase">
                        Total Reel Views
                      </span>
                      <p className="text-xl font-black text-white mt-1">
                        {stats.totalViews.toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase">
                        Avg Engagement Rate
                      </span>
                      <p className="text-xl font-black text-emerald-400 mt-1">
                        {stats.avgEngagementRate}
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase">
                        Total Likes
                      </span>
                      <p className="text-xl font-black text-rose-400 mt-1">
                        {stats.totalLikes.toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-zinc-950 border border-zinc-900 p-3 rounded-xl">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase">
                        Shares &amp; Reposts
                      </span>
                      <p className="text-xl font-black text-cyan-400 mt-1">
                        {stats.totalShares.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowClipsAnalyticsModal(false)}
                      className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl text-xs font-bold uppercase transition-colors cursor-pointer"
                    >
                      Close Dashboard
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}
      </AnimatePresence>

      {/* INTERACTIVE AUDIO STEM DRAWER */}
      <AnimatePresence>
        {inspectedAudioName && (
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-center justify-center p-4"
            onClick={() => setInspectedAudioName(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <span className="text-xs font-black uppercase text-rose-400 tracking-wider flex items-center gap-2">
                  <Disc className="w-4 h-4 text-rose-400 animate-spin" /> Scene Audio Stem
                </span>
                <button
                  type="button"
                  onClick={() => setInspectedAudioName(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-900 flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <Music className="w-5 h-5 text-rose-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white truncate">{inspectedAudioName}</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {
                      allClips.filter(
                        (c) =>
                          (c.audio || `${c.creator} - Original Audio`).toLowerCase() ===
                          inspectedAudioName.toLowerCase()
                      ).length
                    }{' '}
                    clip(s) using this audio
                  </p>
                </div>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveAudioFilter(inspectedAudioName);
                    setActiveClipIndex(0);
                    setInspectedAudioName(null);
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-white cursor-pointer transition-colors"
                >
                  Filter Clips by Audio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const parts = inspectedAudioName.split(' - ');
                    if (parts.length >= 2) {
                      setNewClipBandName(parts[0].trim());
                      setNewClipSong(parts.slice(1).join(' - ').trim());
                    } else {
                      setNewClipSong(inspectedAudioName);
                    }
                    setInspectedAudioName(null);
                    setShowUploadClipModal(true);
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Use This Audio</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* EDIT CLIP TAGS, BREAKDOWN MARKER & PINNED SHOW/MERCH MODAL */}
      <AnimatePresence>
        {editingClipModal && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex justify-center items-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-[#090a0f] border border-[#00ffcc]/30 rounded-2xl w-full max-w-md max-h-[88vh] overflow-y-auto shadow-[0_0_40px_rgba(0,255,204,0.14)] flex flex-col no-scrollbar"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800/80 bg-[#0d0f17] shrink-0">
                <span className="text-xs font-black uppercase text-[#00ffcc] tracking-wider flex items-center gap-1.5 font-display">
                  <Sparkles className="w-4 h-4 text-[#00ffcc]" /> Edit Clip Studio Details
                </span>
                <button
                  type="button"
                  onClick={() => setEditingClipModal(null)}
                  className="text-zinc-500 hover:text-white p-1 rounded-lg hover:bg-zinc-900/50 cursor-pointer transition-all"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase block mb-1">
                    CAPTION &amp; PIT NOTES
                  </label>
                  <textarea
                    value={editClipCaptionInput}
                    onChange={(e) => setEditClipCaptionInput(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-rose-500 h-16 resize-none"
                    placeholder="Clip caption..."
                  />
                </div>

                {/* Breakdown Drop Timestamp (Seconds) */}
                <div>
                  <label className="text-[10px] font-mono font-bold text-amber-400 uppercase flex items-center gap-1.5 mb-1">
                    <Zap className="w-3.5 h-3.5" />
                    <span>BREAKDOWN DROP MARKER (SECONDS INTO CLIP)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    placeholder="e.g. 8 (for 0:08)"
                    value={editBreakdownSec}
                    onChange={(e) => setEditBreakdownSec(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Pin Show or Merch Drop */}
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold text-zinc-300 uppercase">
                      PIN SHOW OR MERCH
                    </span>
                    <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                      {(
                        [
                          { id: 'none', label: 'None' },
                          { id: 'show', label: '🎟️ Show' },
                          { id: 'merch', label: '👕 Merch' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setEditPinType(opt.id)}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                            editPinType === opt.id
                              ? 'bg-rose-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {editPinType !== 'none' && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        placeholder={
                          editPinType === 'show'
                            ? 'Show Title (e.g. Age of Terror Live)'
                            : 'Merch Name (e.g. Heavyweight Tour Tee)'
                        }
                        value={editPinTitle}
                        onChange={(e) => setEditPinTitle(e.target.value)}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          placeholder={
                            editPinType === 'show'
                              ? 'Venue & Date'
                              : 'Merch Subtitle / Sizes'
                          }
                          value={editPinSubtitle}
                          onChange={(e) => setEditPinSubtitle(e.target.value)}
                          className="col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
                        />
                        <input
                          type="text"
                          placeholder="$25"
                          value={editPinPrice}
                          onChange={(e) => setEditPinPrice(e.target.value)}
                          className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-mono font-bold text-zinc-400 uppercase">
                      GENRE TAGS (COMMA SEPARATED)
                    </label>
                    <span className="text-[10px] text-zinc-500 font-mono">Tap pills to toggle</span>
                  </div>
                  <input
                    type="text"
                    value={editClipTagsInput}
                    onChange={(e) => setEditClipTagsInput(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                    placeholder="SLAM, LIVE, DEATHCORE"
                  />

                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {[
                      'SLAM',
                      'GOREGRIND',
                      'DEATHCORE',
                      'BRUTAL DEATH',
                      'HARDCORE',
                      'BEATDOWN',
                      'TECH DEATH',
                      'BLACK METAL',
                      'BREAKDOWN',
                      'LIVE',
                    ].map((tag) => {
                      const activeTags = editClipTagsInput
                        .split(',')
                        .map((t) => t.trim().toUpperCase());
                      const isSelected = activeTags.includes(tag);
                      return (
                        <button
                          key={`edit-tag-${tag}`}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              const filtered = activeTags.filter((t) => t !== tag && t.length > 0);
                              setEditClipTagsInput(filtered.join(', '));
                            } else {
                              const existing = activeTags.filter((t) => t.length > 0);
                              setEditClipTagsInput([...existing, tag].join(', '));
                            }
                          }}
                          className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg transition-all cursor-pointer border ${
                            isSelected
                              ? 'bg-rose-600 border-rose-500 text-white shadow-[0_0_8px_rgba(244,63,94,0.4)]'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingClipModal(null)}
                    className="flex-1 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-bold text-xs rounded-xl transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEditClip}
                    className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl shadow-[0_0_15px_rgba(244,63,94,0.4)] transition-all cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ClipsView;
