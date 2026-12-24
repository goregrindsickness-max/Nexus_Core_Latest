import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { hasAuthenticatedSupabaseSession } from '../../lib/supabaseQueryCache';
import { 
  Activity, 
  MessageSquare, 
  Flame, 
  Image as ImageIcon, 
  Sparkles, 
  Share2, 
  Volume2, 
  Video, 
  Calendar, 
  MapPin, 
  Users, 
  Lock, 
  Check, 
  Send, 
  X, 
  CornerDownRight,
  Pencil,
  Trash2,
  MessageSquarePlus,
  Upload,
  Link,
  ChevronDown,
  Globe,
  Tag
} from 'lucide-react';
import { uploadFeedMedia } from '../../lib/storage';
import { YouTubeEmbedCard } from '../social/embeds/YouTubeEmbedCard';
import { PollWidget } from '../social/embeds/PollWidget';
import { TapeEmbedCard } from '../social/embeds/TapeEmbedCard';
import { SongEmbedCard } from '../social/embeds/SongEmbedCard';
import { AlbumEmbedCard } from '../social/embeds/AlbumEmbedCard';
import { FullAlbumModal } from '../social/timeline/modals/FullAlbumModal';
import { BandcampEmbedCard } from '../social/embeds/BandcampEmbedCard';
import { TourEmbedCard } from '../social/embeds/TourEmbedCard';
import { GigProximityPill } from '../social/timeline/GigProximityPill';
import { resolveConnectedTourForPost } from '../../utils/showDisplayUtils';
import {
  PollEmbedData,
  SongEmbedData,
  AlbumEmbedData,
  ANALEPSY_QUIESCENCE_TRACKS,
  REACTION_PALETTE,
} from '../social/timeline/types';
import { tapeAudioEngine } from '../social/utils/tapeAudioEngine';
import { requestPauseSceneRadio } from '../social/utils/mediaPlaybackCoordinator';
import { awardSonicPoints } from '../../services/sonicFootprintService';
import { formatPostTimestamp } from '../../utils/socialFeedUtils';
import { savePostReaction, mergePostWithReactions, normalizeReactionCounts } from '../social/utils/reactionStore';
import { isValidStorageOrImageUrl } from '../../services/storageService';
import { communityBandManager } from '../../lib/communityBands';
import { DEFAULT_PERSONAL_AVATAR, MIGUEL_DEFAULT_AVATAR, resolveCommentAvatar, resolveCommentAuthorName } from '../../utils/bandProfileUtils';
import {
  fetchGlobalInteractions,
  submitGlobalComment,
  submitGlobalReaction,
  generateValidUUID,
  updateGlobalComment,
  deleteGlobalComment
} from '../../services/postInteractionsService';
import { InlineReactionsModal } from '../social/modals/InlineReactionsModal';
import { resolveReactionActor } from '../social/utils/personaResolution';
import { CommentMediaPicker } from '../social/timeline/CommentMediaPicker';
import { pushManager } from '../../lib/pushNotifications';
import {
  resolveProfileEntityCategory,
  resolvePostCategoryFromFields,
  mergePostDataSafely,
  normalizeAuthorField,
  normalizeUuid,
  doesPostBelongOnProfileTimeline,
  sortPostsNewestFirst,
} from '../../utils/profileTimelineAndFollows';

export interface TimelinePost {
  id: string;
  profile_id?: string;
  author_id?: string;
  user_id?: string;
  content: string;
  media_url?: string | null;
  images?: string[];
  created_at: string;
  author?: {
    name: string;
    avatar?: string;
    role?: string;
    full_name?: string;
    workspace_type?: string;
    [key: string]: any;
  };
  recipient?: {
    id?: string;
    name?: string;
    handle?: string;
    role?: string;
    [key: string]: any;
  } | null;
  target_profile_id?: string;
  target_profile_name?: string;
  is_timeline_post?: boolean;
  type?: string;
  tag?: string;
  reactions_count?: number;
  reactions?: any;
  user_reactions?: Record<string, boolean>;
  user_liked?: boolean;
  likes_count?: number;
  comments?: any[];
  eventData?: any;
  merchData?: any;
  songData?: any;
  song_data?: any;
  attached_song?: any;
  albumData?: any;
  album_data?: any;
  tapeData?: any;
  tape_data?: any;
  pollData?: any;
  workspace_type?: string;
  [key: string]: any;
}

interface TimelineTabProps {
  profileId?: string;
  userId?: string;
  profileName?: string;
  isYou?: boolean;
  selectedUserProfile?: any;
  targetProfile?: any;
  workspaceType?: string;
  currentActiveWorkspace?: string;
  portalRole?: string;
  triggerPictureViewer?: (data: any) => void;
  triggerNotification?: (msg: string) => void;
  feed?: any[];
}

const getValidUrl = (url: any): string | null => {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed === '' ||
    trimmed === 'null' ||
    trimmed === 'undefined' ||
    trimmed === '[object Object]' ||
    trimmed === 'null/null'
  ) {
    return null;
  }
  return trimmed;
};

const isAudioUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const clean = url.toLowerCase().split('?')[0];
  return (
    clean.endsWith('.mp3') ||
    clean.endsWith('.wav') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.flac') ||
    clean.endsWith('.m4a') ||
    clean.includes('/audio/') ||
    clean.startsWith('data:audio/')
  );
};

const isVideoUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const clean = url.toLowerCase().split('?')[0];
  return (
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.m4v') ||
    clean.startsWith('data:video/')
  );
};

const isYoutubeUrl = (url?: string | null): boolean => {
  if (!url) return false;
  return url.includes('youtube.com') || url.includes('youtu.be');
};

const extractYoutubeId = (url?: string | null): string | null => {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
};

// Role-themed color resolution matching canonical social feed rules
const resolvePostRoleTheme = (post: any, selectedUserProfile: any) => {
  const authorName = (post.author?.name || '').toLowerCase();
  const rawRole = (post.author?.role || post.role || post.authorRole || post.tag || '').toUpperCase();
  const workspace = (post.workspace_type || post.workspaceType || post.author?.workspace_type || '').toLowerCase();
  
  // 1. Band / Artist = Neon Green (#39ff14)
  const isBand = workspace === 'band' ||
    rawRole === 'BAND' ||
    rawRole === 'ARTIST' ||
    rawRole === 'BAND / ARTIST' ||
    rawRole.includes('BAND') ||
    rawRole.includes('BRUTAL DEATH') ||
    rawRole.includes('SLAM') ||
    rawRole.includes('DEATHCORE') ||
    rawRole.includes('METAL') ||
    rawRole.includes('GRIND') ||
    Boolean(post.isBandProfile) ||
    Boolean(post.author?.isBand) ||
    authorName.includes('virulent excision');

  // 2. Record Label = Neon Orange (#ff6b00)
  const isLabel = !isBand && (
    workspace === 'label' ||
    rawRole === 'LABEL' ||
    rawRole === 'RECORD LABEL' ||
    rawRole.includes('LABEL') ||
    rawRole.includes('RECORDS') ||
    authorName.includes('records') ||
    authorName.includes('label')
  );

  // 3. Creative Pro = Magenta (#ff00aa)
  const isCreative = !isBand && !isLabel && (
    workspace === 'creative' ||
    rawRole.includes('CREATIVE') ||
    rawRole.includes('GRAPHIC') ||
    rawRole.includes('DESIGN') ||
    rawRole.includes('ARTIST') ||
    rawRole === 'PHOTOGRAPHER' ||
    rawRole.includes('MEDIA') ||
    rawRole.includes('VIDEOGRAPHER') ||
    rawRole.includes('ILLUSTRAT') ||
    authorName.includes('vortex graphics') ||
    authorName.includes('graphics') ||
    authorName.includes('design') ||
    authorName.includes('photo')
  );

  // 4. Venue Promoter = Neon Yellow (#ffff00)
  const isPromoter = !isBand && !isLabel && !isCreative && (
    workspace === 'promoter' ||
    rawRole === 'PROMOTER' ||
    rawRole === 'VENUE' ||
    rawRole === 'PROMOTER / VENUE' ||
    rawRole === 'VENUE PROMOTER' ||
    rawRole.includes('PROMOTER') ||
    rawRole.includes('VENUE') ||
    rawRole.includes('BOOKING') ||
    authorName.includes('booking') ||
    authorName.includes('promotions')
  );

  // 5. Industry Pro = Deep Purple (#8b5cf6)
  const isIndustry = !isBand && !isLabel && !isCreative && !isPromoter && (
    workspace === 'industry_pro' ||
    workspace === 'pro' ||
    rawRole.includes('INDUSTRY') ||
    rawRole === 'PRO' ||
    rawRole === 'MANAGER' ||
    rawRole === 'EXECUTIVE' ||
    rawRole === 'PRODUCER' ||
    rawRole === 'ENGINEER' ||
    rawRole === 'AGENT' ||
    authorName.includes('industry') ||
    authorName === 'bdmceo'
  );

  if (isBand) {
    return {
      label: rawRole === 'BAND' || rawRole === 'BAND / ARTIST' || !post.author?.role ? 'Band / Artist' : post.author.role,
      colorHex: '#39ff14',
      badgeClass: 'text-[#39ff14]',
      dotClass: 'bg-[#39ff14] shadow-[0_0_8px_rgba(57,255,20,0.85)]',
      borderClass: 'border-[#39ff14]'
    };
  }
  if (isLabel) {
    return {
      label: 'Record Label',
      colorHex: '#ff6b00',
      badgeClass: 'text-[#ff6b00]',
      dotClass: 'bg-[#ff6b00] shadow-[0_0_8px_rgba(255,107,0,0.85)]',
      borderClass: 'border-[#ff6b00]'
    };
  }
  if (isCreative) {
    return {
      label: 'Creative Pro',
      colorHex: '#ff00aa',
      badgeClass: 'text-[#ff00aa]',
      dotClass: 'bg-[#ff00aa] shadow-[0_0_8px_rgba(255,0,170,0.85)]',
      borderClass: 'border-[#ff00aa]'
    };
  }
  if (isPromoter) {
    return {
      label: 'Promoter',
      colorHex: '#eab308',
      badgeClass: 'text-amber-400',
      dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.85)]',
      borderClass: 'border-amber-400'
    };
  }
  if (isIndustry) {
    return {
      label: 'Industry Pro',
      colorHex: '#8b5cf6',
      badgeClass: 'text-[#a78bfa]',
      dotClass: 'bg-[#8b5cf6] shadow-[0_0_8px_rgba(139,92,246,0.85)]',
      borderClass: 'border-[#8b5cf6]'
    };
  }
  return {
    label: 'Fan Supporter',
    colorHex: '#00f0ff',
    badgeClass: 'text-[#00f0ff]',
    dotClass: 'bg-[#00f0ff] shadow-[0_0_8px_rgba(0,240,255,0.85)]',
    borderClass: 'border-[#00f0ff]'
  };
};

type TimelineEntityCategory = 'label' | 'band' | 'creative' | 'promoter' | 'personal';

const resolveTargetEntityCategory = (
  workspaceType?: string,
  portalRole?: string,
  selectedUserProfile?: any,
  targetProfile?: any
): TimelineEntityCategory => {
  const mergedProfile = {
    ...(targetProfile || {}),
    ...(selectedUserProfile || {}),
  };
  return resolveProfileEntityCategory(mergedProfile, workspaceType, portalRole);
};

const resolvePostWorkspaceCategory = (item: any, postObj: any): TimelineEntityCategory | '' => {
  return resolvePostCategoryFromFields(item, postObj);
};

const safeParsePostData = (raw: any): Record<string, any> => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
};

export const TimelineTab: React.FC<TimelineTabProps> = ({
  profileId,
  userId,
  profileName = '',
  isYou = false,
  selectedUserProfile,
  targetProfile,
  workspaceType,
  currentActiveWorkspace,
  portalRole,
  triggerPictureViewer,
  triggerNotification,
  feed
}) => {
  const [posts, setPosts] = useState<TimelinePost[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [rsvpedEvents, setRsvpedEvents] = useState<Record<string, boolean>>({});
  const [pollVotes, setPollVotes] = useState<Record<string, { optionId: string; totalVotes: number; options: any[] }>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('nexus_poll_votes_map');
        if (stored) return JSON.parse(stored);
      } catch (e) {
        // ignore
      }
    }
    return {};
  });

  // Tape & Song playback state powered by unified tapeAudioEngine
  const [playingTapeId, setPlayingTapeId] = useState<string | null>(() => {
    const st = tapeAudioEngine.getState();
    return st.isPlaying && st.playingTapeId && !st.playingTapeId.startsWith('song:') ? st.playingTapeId : null;
  });
  const [tapeProgress, setTapeProgress] = useState<Record<string, number>>({});
  const [playingSongId, setPlayingSongId] = useState<string | null>(() => {
    const st = tapeAudioEngine.getState();
    return st.isPlaying && st.playingTapeId?.startsWith('song:') ? st.playingTapeId.slice(5) : null;
  });
  const [songProgress, setSongProgress] = useState<Record<string, number>>({});
  const [songVolumeMuted, setSongVolumeMuted] = useState<Record<string, boolean>>({});
  const [activeAlbumModal, setActiveAlbumModal] = useState<AlbumEmbedData | null>(null);

  useEffect(() => {
    const unsubscribe = tapeAudioEngine.subscribe((state) => {
      const rawId = state.playingTapeId;
      if (rawId && rawId.startsWith('song:')) {
        const songPostId = rawId.slice(5);
        setPlayingTapeId(null);
        setPlayingSongId(state.isPlaying ? songPostId : null);
        setSongProgress((prev) => ({
          ...prev,
          [songPostId]: state.progress,
        }));
      } else {
        setPlayingSongId(null);
        setPlayingTapeId(state.isPlaying ? rawId : null);
        if (rawId) {
          setTapeProgress((prev) => ({
            ...prev,
            [rawId]: state.progress,
          }));
        }
      }
    });
    return unsubscribe;
  }, []);

  const openAlbumModalForSong = (song: SongEmbedData) => {
    const isAnalepsyQuiescence =
      (song.band && song.band.toLowerCase().includes('analepsy')) ||
      (song.album && song.album.toLowerCase().includes('quiescence'));

    const resolvedTracks =
      Array.isArray(song.tracks) && song.tracks.length > 0
        ? song.tracks.map((tr) => ({
            title: tr.title,
            duration: tr.duration || '3:30',
          }))
        : isAnalepsyQuiescence
          ? ANALEPSY_QUIESCENCE_TRACKS
          : [{ title: song.title, duration: song.duration || '3:45' }];

    setActiveAlbumModal({
      band: song.band || 'Independent Artist',
      albumName: song.album || 'Release',
      releaseYear: song.releaseYear || '2026',
      coverUrl:
        song.coverArt ||
        (song as any).coverUrl ||
        'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/public-assets/Analepsy%20-%20Quinscence.jpg',
      tracks: resolvedTracks,
      purchaseLinks: [
        { format: 'Digital', price: '$9.99' },
        { format: 'CD', price: '$14.99' },
        { format: 'Vinyl', price: '$24.99' },
      ],
    });
  };

  const openAlbumModalForAlbum = (album: AlbumEmbedData) => {
    const isAnalepsyQuiescence =
      (album.band && album.band.toLowerCase().includes('analepsy')) ||
      (album.albumName && album.albumName.toLowerCase().includes('quiescence'));

    setActiveAlbumModal({
      ...album,
      tracks:
        album.tracks && album.tracks.length > 0
          ? album.tracks
          : isAnalepsyQuiescence
            ? ANALEPSY_QUIESCENCE_TRACKS
            : [
                { title: 'Locus of Dawning', duration: '3:45' },
                { title: 'Impending Subversion', duration: '4:12' },
                { title: 'Elapsing Permanence (feat. Wilson Ng)', duration: '3:58' },
                { title: 'Quiescence', duration: '4:40' },
              ],
      purchaseLinks: [
        { format: 'Digital', price: '$9.99' },
        { format: 'CD', price: '$14.99' },
        { format: 'Vinyl', price: '$24.99' },
      ],
    });
  };

  const handleBuyAlbumFormat = (format: string, _priceStr: string, bandName: string, albumName: string) => {
    triggerNotification?.(`Added ${bandName} - ${albumName} [${format}] to cart!`);
  };

  const feedRef = useRef(feed);
  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);

  const [reactionMenuOpenFor, setReactionMenuOpenFor] = useState<string | null>(null);
  const [hypeAnimations, setHypeAnimations] = useState<Record<string, boolean>>({});
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [attachedCommentMedia, setAttachedCommentMedia] = useState<Record<string, { url: string; type: 'image' | 'gif' } | null>>({});
  const [replyingTo, setReplyingTo] = useState<Record<string, { commentId: string; username: string } | null>>({});
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);

  // Comment edit, delete confirm & Reaction popover states
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState<string>('');
  const [viewingReactionsPost, setViewingReactionsPost] = useState<any | null>(null);
  const [pendingDeletePostId, setPendingDeletePostId] = useState<string | null>(null);

  const [commentReactionsState, setCommentReactionsState] = useState<Record<string, { counts: { flame: number; horns: number; like: number }; user: { flame: boolean; horns: boolean; like: boolean } }>>(() => {
    try {
      const saved = localStorage.getItem('nexus_comment_reactions_v2');
      return saved ? JSON.parse(saved) : {};
    } catch (_) {
      return {};
    }
  });

  const handleToggleCommentReaction = (commentId: string, rxType: 'flame' | 'horns' | 'like') => {
    setCommentReactionsState(prev => {
      const curr = prev[commentId] || { counts: { flame: 0, horns: 0, like: 0 }, user: { flame: false, horns: false, like: false } };
      const wasActive = curr.user[rxType];
      const newCounts = { ...curr.counts, [rxType]: wasActive ? Math.max(0, curr.counts[rxType] - 1) : curr.counts[rxType] + 1 };
      const newUser = { ...curr.user, [rxType]: !wasActive };
      const updated = { ...prev, [commentId]: { counts: newCounts, user: newUser } };
      try {
        localStorage.setItem('nexus_comment_reactions_v2', JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
  };

  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressRef = useRef(false);

  const loggedInUserInfo = typeof window !== 'undefined'
    ? (() => {
        try {
          const raw = localStorage.getItem('nexus_core_user_profile') || localStorage.getItem('nexus_user');
          if (raw) {
            const p = JSON.parse(raw);
            return {
              id: p.id || p.userId || p.profile_id || '',
              name: p.name || p.full_name || '',
              fullName: p.full_name || p.legal_name || p.name || '',
              handle: (p.console_handle || p.handle || p.username || '').replace(/^@/, ''),
              avatar: p.avatar_url || p.avatar || null,
              role: p.role || p.portalRole || 'Member',
              workspace_type: p.workspace_type || p.active_workspace || ''
            };
          }
        } catch (_) {}
        const rawId = localStorage.getItem('nexus_active_profile_id') || localStorage.getItem('nexus_user_profile_id') || localStorage.getItem('nexus_active_user_uuid') || '';
        return { id: rawId, name: '', fullName: '', handle: '', avatar: null, role: 'Member', workspace_type: '' };
      })()
    : { id: '', name: '', fullName: '', handle: '', avatar: null, role: 'Member', workspace_type: '' };

  const activeUserId = loggedInUserInfo.id || 'current';

  // Timeline Direct Composer state
  const [newPostText, setNewPostText] = useState('');
  const [newPostImageUrl, setNewPostImageUrl] = useState('');
  const [selectedPostCategory, setSelectedPostCategory] = useState('');
  const [broadcastToFeed, setBroadcastToFeed] = useState(true);
  const [isSubmittingPost, setIsSubmittingPost] = useState(false);
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [showImageUrlInput, setShowImageUrlInput] = useState(false);
  const [customImageUrlDraft, setCustomImageUrlDraft] = useState('');
  const [posterPersonaId, setPosterPersonaId] = useState<string>('default');
  const timelineFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeUserProfile = selectedUserProfile || targetProfile;
  const viewedCategory = resolveTargetEntityCategory(workspaceType, portalRole, selectedUserProfile, targetProfile);
  const isEntityProfile = viewedCategory !== 'personal';
  const isPromoterTimeline = viewedCategory === 'promoter';
  const isCreativeTimeline = viewedCategory === 'creative';
  const formatPossessive = (name: string) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return 'this';
    return trimmed.toLowerCase().endsWith('s') ? `${trimmed}'` : `${trimmed}'s`;
  };
  const viewedEntityPersonaId = React.useMemo(() => {
    if (!isEntityProfile || !activeUserProfile?.name) return '';
    return String(
      activeUserProfile.label_id ||
      activeUserProfile.band_id ||
      activeUserProfile.creative_id ||
      activeUserProfile.promoter_id ||
      activeUserProfile.id ||
      `${viewedCategory}_${activeUserProfile.name}`
    );
  }, [isEntityProfile, viewedCategory, activeUserProfile]);

  // Available identities to post as (personal vs active band / creative / label / promoter)
  const availableIdentities = React.useMemo(() => {
    const list: Array<{ optionKey: string; id: string; name: string; avatar: string | null; role: string; handle: string; type: string }> = [];
    const seenOptionKeys = new Set<string>();
    const pushIdentity = (item: { id: string; name: string; avatar: string | null; role: string; handle: string; type: string }) => {
      const normalizedId = String(item.id || `${item.type}_${item.name}`).trim();
      const optionKey = `${item.type}:${normalizedId}`;
      if (seenOptionKeys.has(optionKey)) return;
      seenOptionKeys.add(optionKey);
      list.push({ ...item, id: normalizedId, optionKey });
    };
    const roleByCategory: Record<string, string> = {
      label: 'Record Label',
      band: 'Band / Artist',
      creative: 'Creative Pro',
      promoter: 'Promoter',
    };

    // 0. If viewing own entity profile (e.g., Label, Promoter, Band, Creative), prioritize it first
    if (Boolean(isYou || activeUserProfile?.isYou) && isEntityProfile && activeUserProfile?.name) {
      const eName = activeUserProfile.name;
      const eHandle = (activeUserProfile.slug || activeUserProfile.label_url_slug || activeUserProfile.handle || activeUserProfile.console_handle || eName)
        .replace(/^@/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '');
      pushIdentity({
        id: viewedEntityPersonaId || `${viewedCategory}_${eName}`,
        name: eName,
        avatar: activeUserProfile.logo_url || activeUserProfile.avatar_url || activeUserProfile.avatar || null,
        role: activeUserProfile.role || roleByCategory[viewedCategory] || 'Member',
        handle: eHandle,
        type: viewedCategory
      });
    }

    // 1. Current logged-in user profile
    const pId = loggedInUserInfo.id || 'personal';
    const pName = loggedInUserInfo.name || 'You';
    const pAvatar = loggedInUserInfo.avatar || (typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null);
    const pRole = loggedInUserInfo.role || 'Member';
    const pHandle = loggedInUserInfo.handle || '';

    pushIdentity({
      id: pId,
      name: pName,
      avatar: pAvatar,
      role: pRole,
      handle: pHandle,
      type: 'personal'
    });

    // 2. Active Band Override from localStorage
    if (typeof window !== 'undefined') {
      try {
        const bandRaw = localStorage.getItem('band_profile_override') || localStorage.getItem('nexus_active_band');
        if (bandRaw) {
          const b = JSON.parse(bandRaw);
          const bName = b.name || b.band_name;
          if (bName && !list.some(item => item.name.toLowerCase() === bName.toLowerCase())) {
            pushIdentity({
              id: b.id || b.band_id || `band_${bName}`,
              name: bName,
              avatar: b.avatar_url || b.logo_url || b.avatar || null,
              role: 'Band / Artist',
              handle: (b.handle || b.username || bName).toLowerCase().replace(/[^a-z0-9_]/g, ''),
              type: 'band'
            });
          }
        }
      } catch (_) {}

      // 3. Creative / Promoter active workspace
      try {
        const creativeRaw = localStorage.getItem('nexus_creative_profile');
        if (creativeRaw) {
          const c = JSON.parse(creativeRaw);
          if (c?.name && !list.some(item => item.name.toLowerCase() === c.name.toLowerCase())) {
            pushIdentity({
              id: c.id || `creative_${c.name}`,
              name: c.name,
              avatar: c.avatar_url || c.avatar || null,
              role: 'Creative Pro',
              handle: (c.handle || c.name).toLowerCase().replace(/[^a-z0-9_]/g, ''),
              type: 'creative'
            });
          }
        }
      } catch (_) {}
    }

    return list;
  }, [loggedInUserInfo, isYou, activeUserProfile, isEntityProfile, viewedCategory, viewedEntityPersonaId]);

  const personaSyncKey = `${viewedCategory}:${viewedEntityPersonaId || activeUserProfile?.id || ''}:${Boolean(isYou || activeUserProfile?.isYou)}`;
  const lastPersonaSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (lastPersonaSyncKeyRef.current !== personaSyncKey) {
      lastPersonaSyncKeyRef.current = personaSyncKey;
      if (Boolean(isYou || activeUserProfile?.isYou) && isEntityProfile && viewedEntityPersonaId) {
        setPosterPersonaId(`${viewedCategory}:${viewedEntityPersonaId}`);
      } else {
        setPosterPersonaId(`personal:${loggedInUserInfo.id || 'personal'}`);
      }
    }
  }, [personaSyncKey, isYou, activeUserProfile?.isYou, isEntityProfile, viewedCategory, viewedEntityPersonaId, loggedInUserInfo.id]);

  const activePersona = availableIdentities.find(i => i.optionKey === posterPersonaId || i.id === posterPersonaId) || availableIdentities[0] || {
    optionKey: `personal:${loggedInUserInfo.id || 'personal'}`,
    id: loggedInUserInfo.id || 'personal',
    name: loggedInUserInfo.name || 'You',
    avatar: loggedInUserInfo.avatar || null,
    role: loggedInUserInfo.role || 'Member',
    handle: loggedInUserInfo.handle || '',
    type: 'personal'
  };

  const profileAvatarUrl = activeUserProfile?.avatar_url || activeUserProfile?.avatar || activeUserProfile?.profile_avatar || null;

  const currentUserName = loggedInUserInfo.name || loggedInUserInfo.handle || 'You';

  // Live synchronizer for reactions and comments between the profile card and global feed
  useEffect(() => {
    const handleReactionSync = (e: any) => {
      const detail = e.detail;
      if (!detail?.postId) return;
      setPosts(prev => prev.map(p => {
        if (p.id === detail.postId) {
          return {
            ...p,
            reactions: detail.reactions || p.reactions,
            likes_count: detail.likes_count ?? p.likes_count,
            user_reactions: detail.user_reactions || p.user_reactions,
            user_liked: detail.user_liked ?? p.user_liked
          };
        }
        return p;
      }));
    };

    const handleCommentSync = (e: any) => {
      const detail = e.detail;
      if (!detail?.postId || !detail?.comment) return;
      setPosts(prev => prev.map(p => {
        if (p.id === detail.postId) {
          const existing = Array.isArray(p.comments) ? p.comments : [];
          if (existing.some(c => c.id === detail.comment.id)) return p;
          return {
            ...p,
            comments: [...existing, detail.comment]
          };
        }
        return p;
      }));
    };

    const handleAvatarSync = (e: any) => {
      const detail = e.detail;
      const newUrl = detail?.avatarUrl || detail?.avatar_url || detail?.logo_url || detail?.avatar;
      if (!newUrl) return;
      const rawEventRole = String(detail?.authorRole || detail?.workspace_type || detail?.portalRole || '').toLowerCase().trim();
      const eventCategory: TimelineEntityCategory | '' =
        rawEventRole === 'label' ? 'label'
        : rawEventRole === 'band' ? 'band'
        : rawEventRole === 'creative' ? 'creative'
        : rawEventRole === 'promoter' ? 'promoter'
        : (rawEventRole === 'industry_pro' || rawEventRole === 'fan_only' || rawEventRole === 'fan' || rawEventRole === 'personal') ? 'personal'
        : '';

      setFailedAvatars({});
      setPosts(prev => prev.map(p => {
        const raw = p as any;
        const postCategory = resolvePostWorkspaceCategory(raw, raw);
        if (eventCategory && postCategory && postCategory !== eventCategory) {
          return p;
        }
        const postAuthorId = raw.author_id || raw.profile_id || raw.user_id || raw.authorId || p.author?.id;
        const postEntityId = p.author?.entityId || raw.entityId;
        const isSelf = Boolean(
          (detail.entityId && (postEntityId === detail.entityId || p.author?.id === detail.entityId)) ||
          (!detail.entityId && detail.id && postAuthorId === detail.id && (!eventCategory || postCategory === eventCategory || eventCategory === 'personal')) ||
          (!detail.entityId && !eventCategory && selectedUserProfile?.id && postAuthorId === selectedUserProfile.id)
        );
        if (isSelf) {
          return {
            ...p,
            author: {
              ...(p.author || {}),
              name: p.author?.name || 'User',
              avatar: newUrl
            }
          };
        }
        return p;
      }));
    };

    const handleCommentUpdateSync = (e: any) => {
      const detail = e.detail;
      if (!detail?.postId || !detail?.commentId) return;
      setPosts(prev => prev.map(p => {
        if (p.id === detail.postId && Array.isArray(p.comments)) {
          return {
            ...p,
            comments: p.comments.map(c => c.id === detail.commentId ? { ...c, text: detail.text, content: detail.text, edited: true } : c)
          };
        }
        return p;
      }));
    };

    const handleCommentDeleteSync = (e: any) => {
      const detail = e.detail;
      if (!detail?.postId || !detail?.commentId) return;
      setPosts(prev => prev.map(p => {
        if (p.id === detail.postId && Array.isArray(p.comments)) {
          return {
            ...p,
            comments: p.comments.filter(c => c.id !== detail.commentId && c.parent_comment_id !== detail.commentId)
          };
        }
        return p;
      }));
    };

    window.addEventListener('nexus_reaction_updated', handleReactionSync as EventListener);
    window.addEventListener('nexus_comment_added', handleCommentSync as EventListener);
    window.addEventListener('nexus_comment_updated', handleCommentUpdateSync as EventListener);
    window.addEventListener('nexus_comment_deleted', handleCommentDeleteSync as EventListener);
    window.addEventListener('nexus_avatar_updated', handleAvatarSync as EventListener);

    return () => {
      window.removeEventListener('nexus_reaction_updated', handleReactionSync as EventListener);
      window.removeEventListener('nexus_comment_added', handleCommentSync as EventListener);
      window.removeEventListener('nexus_comment_updated', handleCommentUpdateSync as EventListener);
      window.removeEventListener('nexus_comment_deleted', handleCommentDeleteSync as EventListener);
      window.removeEventListener('nexus_avatar_updated', handleAvatarSync as EventListener);
    };
  }, []);

  const handleCommentEditStart = (commentId: string, currentText: string) => {
    setEditingCommentId(commentId);
    setEditingCommentText(currentText);
  };

  const handleCommentEditCancel = () => {
    setEditingCommentId(null);
    setEditingCommentText('');
  };

  const handleCommentEditSave = async (postId: string, commentId: string) => {
    const clean = editingCommentText.trim();
    if (!clean) return;

    // Optimistically update
    setPosts(prev => prev.map(p => {
      if (p.id === postId && Array.isArray(p.comments)) {
        return {
          ...p,
          comments: p.comments.map(c => c.id === commentId ? { ...c, text: clean, content: clean, edited: true } : c)
        };
      }
      return p;
    }));

    setEditingCommentId(null);
    setEditingCommentText('');

    try {
      await updateGlobalComment(postId, commentId, clean);
      triggerNotification?.("✏️ Comment updated successfully.");
    } catch (err) {
      console.warn('Failed to update comment:', err);
    }
  };

  const handleCommentDelete = async (postId: string, commentId: string) => {
    // Optimistically remove comment and replies
    setPosts(prev => prev.map(p => {
      if (p.id === postId && Array.isArray(p.comments)) {
        return {
          ...p,
          comments: p.comments.filter(c => c.id !== commentId && c.parent_comment_id !== commentId)
        };
      }
      return p;
    }));

    try {
      await deleteGlobalComment(postId, commentId);
      triggerNotification?.("🗑️ Comment deleted.");
    } catch (err) {
      console.warn('Failed to delete comment:', err);
    }
  };

  const handleReaction = async (postId: string, reactionType: string) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);

    const keyMap: Record<string, string> = {
      like: 'likes',
      likes: 'likes',
      thumbs: 'likes',
      heart: 'likes',
      flame: 'hype',
      hype: 'hype',
      heavy: 'brutal',
      brutal: 'brutal',
      horns: 'horns',
      respect: 'respect',
      crushed: 'crushed',
      skull: 'brutal',
      grim: 'brutal',
      rocket: 'hype',
    };

    const reactionKey = keyMap[reactionType] || (['likes', 'horns', 'hype', 'brutal', 'respect', 'crushed'].includes(reactionType) ? reactionType : 'hype');

    if (reactionKey === 'hype') {
      setHypeAnimations(prev => ({ ...prev, [postId]: true }));
      setTimeout(() => setHypeAnimations(prev => ({ ...prev, [postId]: false })), 650);
    }
    setReactionMenuOpenFor(null);

    const targetPost = posts.find(p => p.id === postId);
    if (!targetPost) return;

    // Resolve current active actor/persona (personal profile, band, promoter, creative, label)
    const actor = resolveReactionActor({
      portalRole,
      userProfile: selectedUserProfile,
      fallbackUserId: userId || activeUserId
    });

    const userReacts = targetPost.user_reactions || {};
    const wasActive = Boolean(userReacts[reactionKey] || (reactionKey === 'likes' && targetPost.user_liked));

    const rx = targetPost.reactions || {};
    const fullCurr = {
      likes: Number(rx.likes || rx.thumbs || rx.heart || 0),
      horns: Number(rx.horns || 0),
      hype: Number(rx.hype || rx.flame || 0),
      brutal: Number(rx.brutal || rx.heavy || 0),
      respect: Number(rx.respect || 0),
      crushed: Number(rx.crushed || 0),
    };

    const nextUserReacts = { ...userReacts };

    if (!wasActive) {
      Object.keys(nextUserReacts).forEach((k) => {
        if (k !== reactionKey && nextUserReacts[k]) {
          nextUserReacts[k] = false;
          const prevTargetKey = k as keyof typeof fullCurr;
          if (fullCurr[prevTargetKey] > 0) {
            fullCurr[prevTargetKey] -= 1;
          }
        }
      });
      nextUserReacts[reactionKey] = true;
      fullCurr[reactionKey as keyof typeof fullCurr] += 1;

      // Award Sonic Footprint XP for signal reaction (silently, without toast interruption)
      awardSonicPoints('signal_contributor', 1, `Reacted to scene transmission with ${reactionKey === 'hype' ? 'Flame 🔥' : reactionKey}`, false);
    } else {
      nextUserReacts[reactionKey] = false;
      if (fullCurr[reactionKey as keyof typeof fullCurr] > 0) {
        fullCurr[reactionKey as keyof typeof fullCurr] -= 1;
      }
    }

    // Optimistically update posts in UI
    setPosts(prev => prev.map(p => {
      if (p.id === postId) {
        return {
          ...p,
          reactions: fullCurr,
          likes_count: fullCurr.likes,
          user_liked: Boolean(nextUserReacts.likes),
          user_reactions: nextUserReacts,
        };
      }
      return p;
    }));

    // Persist locally in reactionStore with actor.id & dispatch global sync
    savePostReaction(postId, fullCurr, nextUserReacts, actor.id);

    // Persist globally across all devices via backend interaction service with distinct persona identity
    try {
      submitGlobalReaction(postId, actor.id, reactionKey, {
        userName: actor.name,
        userAvatar: actor.avatar,
        userRole: actor.role
      });
    } catch (_) {}

    // Best-effort Supabase direct attempt
    try {
      const cleanPostId = postId.replace(/^nexus_post_/, '');
      const uuidMatch = cleanPostId.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      const targetUUID = uuidMatch ? uuidMatch[0] : (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanPostId) ? cleanPostId : null);

      let existingRows: any[] | null = null;
      if (targetUUID) {
        const { data } = await supabase
          .from('nexus_posts')
          .select('id, data')
          .eq('id', targetUUID)
          .limit(1);
        existingRows = data;
      }

      if (existingRows && existingRows.length > 0) {
        const row = existingRows[0];
        const postObj = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
        await supabase.from('nexus_posts').update({
          reactions: fullCurr,
          data: {
            ...postObj,
            reactions: fullCurr,
          },
        }).eq('id', row.id);
      }
    } catch (_) {}
  };

  const startLongPress = (postId: string) => {
    isLongPressRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      setReactionMenuOpenFor(postId);
    }, 380);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const toggleComments = (postId: string) => {
    setExpandedComments(prev => ({ ...prev, [postId]: !prev[postId] }));
  };

  const handleCommentSubmit = async (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const draft = (commentDrafts[postId] || '').trim();
    const mediaObj = attachedCommentMedia[postId];
    if (!draft && !mediaObj?.url) return;

    const parentInfo = replyingTo[postId];
    const commentId = generateValidUUID();
    const authorName = currentUserName || 'Fan';
    const activeAvatarUrl = profileAvatarUrl || activeUserProfile?.avatar_url || activeUserProfile?.avatar || activeUserProfile?.profile_avatar || (typeof window !== 'undefined' ? (localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar')) : null) || DEFAULT_PERSONAL_AVATAR;

    const newCommentObj = {
      id: commentId,
      post_id: postId,
      user_id: activeUserId,
      parent_comment_id: parentInfo?.commentId || null,
      username: authorName,
      author: authorName,
      avatar: activeAvatarUrl,
      userAvatar: activeAvatarUrl,
      text: draft,
      content: draft,
      mediaUrl: mediaObj?.url || null,
      media_url: mediaObj?.url || null,
      time: 'Just now',
      timeAgo: 'Just now',
      timestamp: new Date().toISOString(),
      created_at: new Date().toISOString()
    };

    // 1. Optimistically update local posts state
    setPosts(prev => prev.map(p => {
      if (p.id === postId) {
        const existingComments = Array.isArray(p.comments) ? p.comments : [];
        return {
          ...p,
          comments: [...existingComments, newCommentObj]
        };
      }
      return p;
    }));

    // Reset input draft
    setCommentDrafts(prev => ({ ...prev, [postId]: '' }));
    setAttachedCommentMedia(prev => ({ ...prev, [postId]: null }));
    setReplyingTo(prev => ({ ...prev, [postId]: null }));

    // 2. Persist in localStorage
    try {
      const cachedKey = `nexus_post_comments_${postId}`;
      const rawPrev = localStorage.getItem(cachedKey);
      const parsedPrev = rawPrev ? JSON.parse(rawPrev) : [];
      localStorage.setItem(cachedKey, JSON.stringify([...parsedPrev, newCommentObj]));
    } catch (_) {}

    // 3. Persist globally across all sessions and devices
    try {
      await submitGlobalComment(postId, {
        id: commentId,
        userId: activeUserId,
        username: authorName,
        avatar: activeAvatarUrl,
        text: draft,
        mediaUrl: mediaObj?.url || null,
        parentCommentId: parentInfo?.commentId || null,
      });
    } catch (gErr) {
      console.warn('Failed to submit global comment:', gErr);
    }

    // 4. Best-effort Supabase insert
    try {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const cleanPostId = postId.replace(/^nexus_post_/, '');
      if (uuidRegex.test(cleanPostId)) {
        const safeCommentId = uuidRegex.test(commentId) ? commentId : generateValidUUID();
        const safeUserId = uuidRegex.test(activeUserId) ? activeUserId : '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
        const safeParentId = (parentInfo?.commentId && uuidRegex.test(parentInfo.commentId)) ? parentInfo.commentId : null;
        await supabase.from('nexus_post_comments').insert([{
          id: safeCommentId,
          post_id: cleanPostId,
          user_id: safeUserId,
          parent_comment_id: safeParentId,
          content: draft,
          created_at: new Date().toISOString()
        }]);
      }
    } catch (_) {}

    // 4. Dispatch sync event for other views
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_comment_added', {
        detail: { postId, comment: newCommentObj }
      }));
    }

    // 5. Award Sonic Footprint points!
    awardSonicPoints('signal_contributor', 2, `Commented on timeline post: "${draft.substring(0, 30)}${draft.length > 30 ? '...' : ''}"`);

    // 6. Push notification to the author of the post (if someone else comments on their post)
    try {
      const targetPost = posts.find(p => p.id === postId);
      const postAuthorId = targetPost?.user_id || targetPost?.author_id || targetPost?.profile_id || (targetPost?.author as any)?.id;
      const isSelfPost = Boolean(postAuthorId && activeUserId && postAuthorId === activeUserId);
      if (!isSelfPost && postAuthorId) {
        pushManager.sendPushToServer({
          userId: postAuthorId,
          title: `💬 ${authorName} commented on your post`,
          body: `"${draft.slice(0, 100)}${draft.length > 100 ? '...' : ''}"`,
          category: 'artist_interactions',
          targetTab: 'social',
          priority: 'P1',
          data: { postId, commentId, commenterId: activeUserId, type: 'comment' }
        });
      }
    } catch (_) {}

    triggerNotification?.("💬 Comment published to post thread.");
  };

  const handleShare = async (post: TimelinePost) => {
    const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/?post=${post.id}` : '';
    const shareTitle = `Timeline Post by ${post.author?.name || 'Nexus Artist'}`;
    const shareText = post.content ? post.content.substring(0, 120) : 'Check out this post on the Nexus Network.';

    let sharedNatively = false;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl || window.location.href,
        });
        sharedNatively = true;
      } catch (_) {
        // Fall through to clipboard
      }
    }

    if (!sharedNatively) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(shareUrl || `${shareTitle}: ${post.content || ''}`);
        }
      } catch (_) {}
    }

    setCopiedPostId(post.id);
    setTimeout(() => setCopiedPostId(null), 2500);

    // Award Sonic Footprint points!
    awardSonicPoints('signal_contributor', 1, `Shared timeline post by ${post.author?.name || 'artist'}`);

    triggerNotification?.("🔗 Post link copied to clipboard!");

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_post_shared', {
        detail: { postId: post.id }
      }));
    }
  };

  const selectedProfileId = selectedUserProfile?.id;
  const selectedProfileName = selectedUserProfile?.name;
  const isEffYou = Boolean(isYou || selectedUserProfile?.isYou);
  const targetId = profileId || userId || selectedProfileId || selectedUserProfile?.id || (isEffYou ? activeUserId : undefined);
  const targetDisplayName = profileName || selectedProfileName || selectedUserProfile?.name || 'User';
  const targetName = targetDisplayName.toLowerCase().trim();
  const targetHandle = (selectedUserProfile?.console_handle || selectedUserProfile?.handle || selectedUserProfile?.username || '').replace(/^@/, '').toLowerCase().trim();
  const targetFullName = (selectedUserProfile?.full_name || selectedUserProfile?.legal_name || '').toLowerCase().trim();
  const targetBandName = (selectedUserProfile?.band_name || (selectedUserProfile?.role === 'Band' ? selectedUserProfile?.name : '') || '').toLowerCase().trim();

  const getSuggestedCategories = useCallback(() => {
    if (isPromoterTimeline) {
      if (isEffYou) {
        return ['ANNOUNCEMENT', 'SHOW ALERT', 'TOUR UPDATE', 'BOOKING CALL', 'GENERAL'];
      }
      return ['ANNOUNCEMENT', 'BOOKING INQUIRY', 'SHOW SHOUTOUT', 'VENUE FEEDBACK', 'GENERAL'];
    }
    if (isCreativeTimeline) {
      if (isEffYou) {
        return ['WIP', 'FINISHED PIECE', 'BOOKING UPDATE', 'DROP / PRINT', 'GENERAL'];
      }
      return ['WALL POST', 'COMMISSION INQUIRY', 'PORTFOLIO REVIEW', 'COMMENDATION', 'COLLABORATION'];
    }
    if (isEffYou) {
      return ['UPDATE', 'STUDIO UPDATE', 'TOUR / GIG ALERT', 'RELEASE NEWS', 'GENERAL'];
    }
    const r = (selectedUserProfile?.role || portalRole || '').toLowerCase();
    if (r.includes('creative') || r.includes('design') || r.includes('photo')) {
      return ['WALL POST', 'COMMISSION INQUIRY', 'PORTFOLIO REVIEW', 'COMMENDATION', 'COLLABORATION'];
    }
    if (r.includes('promoter') || r.includes('venue') || r.includes('booking')) {
      return ['ANNOUNCEMENT', 'BOOKING INQUIRY', 'SHOW SHOUTOUT', 'VENUE FEEDBACK', 'GENERAL'];
    }
    if (r.includes('label')) {
      return ['WALL POST', 'DEMO SUBMISSION', 'ROSTER SHOUT', 'COLLABORATION', 'COMMENDATION'];
    }
    if (r.includes('band') || r.includes('artist')) {
      return ['WALL POST', 'COMMENDATION / REVIEW', 'SHOW / TOUR SHOUT', 'COLLABORATION', 'TRACK REACTION'];
    }
    return ['WALL POST', 'COMMENDATION', 'SHOW SHOUTOUT', 'COLLAB INQUIRY', 'GREETING'];
  }, [isEffYou, isPromoterTimeline, isCreativeTimeline, selectedUserProfile?.id, selectedUserProfile?.role, selectedUserProfile?.portalRole, selectedUserProfile?.workspace_type, portalRole]);

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingMedia(true);
    try {
      const publicUrl = await uploadFeedMedia(file);
      if (publicUrl) {
        setNewPostImageUrl(publicUrl);
        triggerNotification?.("📷 Image attached successfully!");
      } else {
        const reader = new FileReader();
        reader.onload = (uploadEvt) => {
          const res = uploadEvt.target?.result as string;
          if (res) {
            setNewPostImageUrl(res);
            triggerNotification?.("📷 Image attached!");
          }
        };
        reader.readAsDataURL(file);
      }
    } catch (err: any) {
      console.warn('Image upload notice:', err);
      if (err?.code === 'UPLOAD_SIZE_LIMIT_EXCEEDED' || err?.name === 'UploadSizeLimitError') {
        triggerNotification?.(err.message || 'File exceeds the 5 MB upload limit.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (uploadEvt) => {
        const res = uploadEvt.target?.result as string;
        if (res) setNewPostImageUrl(res);
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingMedia(false);
      if (timelineFileInputRef.current) {
        timelineFileInputRef.current.value = '';
      }
    }
  };

  const handleTimelinePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPostText.trim() && !newPostImageUrl.trim()) return;

    setIsSubmittingPost(true);
    try {
      const isDirectedPost = !isEffYou;
      const resolvedTargetId = targetId || profileId || userId || selectedProfileId || selectedUserProfile?.id || (isEffYou ? activeUserId : 'unknown_target');
      const resolvedTargetName = targetDisplayName;
      const resolvedTargetHandle = targetHandle;

      const isUUIDVal = (val?: any) => Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val).trim()));
      const authorId = activePersona.id || activeUserId;
      const authorName = activePersona.name || currentUserName;
      const authorAvatar = activePersona.avatar || null;
      const authorRole = activePersona.role || 'Member';
      const authorHandle = activePersona.handle || '';
      const resolvedPostWorkspace =
        activePersona.type === 'personal'
          ? (loggedInUserInfo.workspace_type || 'industry_pro')
          : activePersona.type;
      const dbProfileId = isEffYou && isUUIDVal(loggedInUserInfo.id)
        ? loggedInUserInfo.id
        : isUUIDVal(selectedUserProfile?.owner_user_id)
          ? selectedUserProfile.owner_user_id
          : isUUIDVal(resolvedTargetId)
            ? resolvedTargetId
            : (isUUIDVal(loggedInUserInfo.id) ? loggedInUserInfo.id : resolvedTargetId);

      const newPostId = generateValidUUID();
      const nowIso = new Date().toISOString();

      const defaultCategory = isPromoterTimeline
        ? 'ANNOUNCEMENT'
        : (isDirectedPost ? 'WALL POST' : 'UPDATE');
      const tagToUse = selectedPostCategory || defaultCategory;

      const postDataPayload: any = {
        id: newPostId,
        content: newPostText.trim(),
        media_url: newPostImageUrl.trim() || null,
        images: newPostImageUrl.trim() ? [newPostImageUrl.trim()] : [],
        created_at: nowIso,
        timestamp: nowIso,
        tag: tagToUse,
        type: 'post',
        author_id: authorId,
        profile_id: dbProfileId,
        user_id: loggedInUserInfo.id || authorId,
        workspace_type: resolvedPostWorkspace,
        workspaceType: resolvedPostWorkspace,
        authorRole: authorRole,
        authorName: authorName,
        authorAvatar: authorAvatar,
        author: {
          id: authorId,
          entityId: activePersona.type !== 'personal' ? authorId : undefined,
          name: authorName,
          avatar: authorAvatar,
          role: authorRole,
          console_handle: authorHandle ? `@${authorHandle}` : '',
          handle: authorHandle,
          full_name: authorName,
          workspace_type: resolvedPostWorkspace,
          workspaceType: resolvedPostWorkspace
        },
        recipient: isDirectedPost ? {
          id: resolvedTargetId,
          name: resolvedTargetName,
          handle: resolvedTargetHandle,
          role: selectedUserProfile?.role || 'Member',
          workspace_type: viewedCategory
        } : null,
        is_timeline_post: isDirectedPost,
        target_profile_id: resolvedTargetId,
        target_profile_name: resolvedTargetName,
        target_workspace_type: viewedCategory,
        post_to_feed: broadcastToFeed,
        reactions: { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 },
        user_reactions: {},
        comments: []
      };

      // 1. Optimistically prepend to posts in timeline state
      const optimisticPost: TimelinePost = {
        id: newPostId,
        profile_id: dbProfileId,
        author_id: authorId,
        user_id: loggedInUserInfo.id || authorId,
        content: newPostText.trim(),
        media_url: newPostImageUrl.trim() || null,
        images: newPostImageUrl.trim() ? [newPostImageUrl.trim()] : [],
        created_at: nowIso,
        author: postDataPayload.author,
        recipient: postDataPayload.recipient,
        workspace_type: resolvedPostWorkspace,
        is_timeline_post: isDirectedPost,
        target_profile_id: resolvedTargetId,
        target_profile_name: resolvedTargetName,
        tag: tagToUse,
        type: 'post',
        reactions_count: 0,
        reactions: { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 },
        user_reactions: {},
        user_liked: false,
        likes_count: 0,
        comments: []
      };

      setPosts(prev => [optimisticPost, ...prev]);

      // 2. Persist to Supabase nexus_posts
      const { error: insertErr } = await supabase.from('nexus_posts').insert({
        id: newPostId,
        profile_id: dbProfileId,
        content: newPostText.trim(),
        media_url: newPostImageUrl.trim() || null,
        data: postDataPayload,
        created_at: nowIso
      });

      if (insertErr) {
        console.warn('Supabase post insert notice:', insertErr.message);
      }

      // 3. If broadcastToFeed is true, save in local feed cache for instant reflection
      if (broadcastToFeed && typeof window !== 'undefined') {
        try {
          const cachedRaw = localStorage.getItem('nexus_feed_posts');
          const feedList = cachedRaw ? JSON.parse(cachedRaw) : [];
          if (Array.isArray(feedList)) {
            feedList.unshift(postDataPayload);
            localStorage.setItem('nexus_feed_posts', JSON.stringify(feedList.slice(0, 100)));
          }
        } catch (_) {}
      }

      // 4. Dispatch event so other components / feed / notifications sync up
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_post_created', {
          detail: { post: postDataPayload, targetId: resolvedTargetId }
        }));
      }

      triggerNotification?.(
        isDirectedPost
          ? `⚡ Post published to ${formatPossessive(resolvedTargetName)} timeline!`
          : (isPromoterTimeline
              ? `⚡ Announcement published to your timeline!`
              : `⚡ Post published to your timeline!`)
      );

      // Reset fields
      setNewPostText('');
      setNewPostImageUrl('');
      setSelectedPostCategory('');
      setIsComposerOpen(false);
      setShowImageUrlInput(false);
    } catch (err: any) {
      console.error('Failed to publish timeline post:', err);
      triggerNotification?.(`❌ Failed to publish: ${err.message || 'Error'}`);
    } finally {
      setIsSubmittingPost(false);
    }
  };

  const handleDeleteTimelinePost = async (postId: string) => {
    setPendingDeletePostId(null);
    setPosts(prev => prev.filter(p => p.id !== postId && p.id !== `nexus_post_${postId}`));

    try {
      await supabase.from('nexus_posts').delete().eq('id', postId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_post_deleted', { detail: { id: postId } }));
      }
      triggerNotification?.("🗑️ Post removed from timeline.");
    } catch (err) {
      console.warn('Failed to delete post:', err);
    }
  };

  const handleVotePoll = useCallback(async (postId: string, optionId: string, currentPoll: any) => {
    const updatedOptions = currentPoll.options.map((opt: any) =>
      opt.id === optionId ? { ...opt, votes: (opt.votes || 0) + 1 } : opt
    );
    const updatedTotal = (currentPoll.totalVotes || currentPoll.options.reduce((a: any, b: any) => a + (b.votes || 0), 0)) + 1;

    setPollVotes(prev => {
      const next = {
        ...prev,
        [postId]: {
          optionId,
          totalVotes: updatedTotal,
          options: updatedOptions
        }
      };
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('nexus_poll_votes_map', JSON.stringify(next));
          localStorage.setItem(`nexus_poll_vote_${postId}`, JSON.stringify({
            optionId,
            totalVotes: updatedTotal,
            options: updatedOptions
          }));
        } catch (e) {}
      }
      return next;
    });

    try {
      if (await hasAuthenticatedSupabaseSession(supabase)) {
        const activeUserId = localStorage.getItem('nexus_active_profile_id') || localStorage.getItem('nexus_user_profile_id') || userId || 'anonymous';
        const pollId = currentPoll.pollId || postId;
        const optionIndex = currentPoll.options.findIndex((opt: any) => opt.id === optionId);
        await supabase.from('nexus_poll_votes').insert({
          poll_id: pollId,
          user_id: activeUserId,
          selected_option_index: optionIndex >= 0 ? optionIndex : 0
        });
      }
    } catch (err) {
      console.warn('Notice: Poll vote logging note:', err);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_poll_voted', {
        detail: { postId, optionId, currentPoll }
      }));
    }

    triggerNotification?.("🗳️ Vote cast in underground poll!");
  }, [userId, triggerNotification]);

  const fetchTimelinePosts = useCallback(async () => {
    if (posts.length === 0) {
      setLoading(true);
    }
    setError(null);
    try {
      let globalInteractions: any = null;
      try {
        globalInteractions = await fetchGlobalInteractions();
      } catch (_) {}

      const mergedViewedProfile = {
        ...(targetProfile || {}),
        ...(selectedUserProfile || {}),
      };
      const isEffYou = Boolean(isYou || selectedUserProfile?.isYou || targetProfile?.isYou);
      const currentViewedCategory = resolveTargetEntityCategory(workspaceType, portalRole, selectedUserProfile, targetProfile);
      const currentIsEntityProfile = currentViewedCategory !== 'personal';
      const targetId = profileId || userId || selectedProfileId || mergedViewedProfile?.id || (isEffYou ? activeUserId : undefined);
      const ownerUserId = mergedViewedProfile?.owner_user_id || (isEffYou ? activeUserId : undefined);
      const targetName = (profileName || selectedProfileName || mergedViewedProfile?.name || mergedViewedProfile?.full_name || '').toLowerCase().trim();
      const targetHandle = (mergedViewedProfile?.console_handle || mergedViewedProfile?.handle || mergedViewedProfile?.username || '').replace(/^@/, '').toLowerCase().trim();
      const targetFullName = (mergedViewedProfile?.full_name || mergedViewedProfile?.legal_name || mergedViewedProfile?.legalName || '').toLowerCase().trim();
      const targetBandName = (mergedViewedProfile?.band_name || mergedViewedProfile?.bandName || (mergedViewedProfile?.role === 'Band' ? mergedViewedProfile?.name : '') || '').toLowerCase().trim();
      const targetEmail = (mergedViewedProfile?.email || '').toLowerCase().trim();

      // Extract bare UUID even from prefixed IDs like `real-p-<uuid>` / `db-p-<uuid>`
      let resolvedTargetUUID =
        normalizeUuid(targetId) ||
        normalizeUuid(mergedViewedProfile?.raw_id) ||
        normalizeUuid(mergedViewedProfile?.id) ||
        (!currentIsEntityProfile ? normalizeUuid(mergedViewedProfile?.user_id || mergedViewedProfile?.userId) : null);

      // Only look up personal profiles.id when viewing a personal user timeline (never conflate an entity with its owner's personal profile)
      if (!currentIsEntityProfile && !resolvedTargetUUID && (targetFullName || targetName || targetHandle || targetEmail)) {
        try {
          let pQuery = supabase.from('profiles').select('id, full_name, console_handle, email');
          if (targetEmail) {
            pQuery = pQuery.ilike('email', targetEmail);
          } else if (targetHandle && (targetFullName || targetName)) {
            pQuery = pQuery.or(`console_handle.ilike.%${targetHandle}%,full_name.ilike.%${targetFullName || targetName}%`);
          } else if (targetHandle) {
            pQuery = pQuery.ilike('console_handle', `%${targetHandle}%`);
          } else {
            pQuery = pQuery.ilike('full_name', `%${targetFullName || targetName}%`);
          }
          const { data: matchedProfs } = await pQuery.limit(5);
          if (matchedProfs && matchedProfs.length > 0) {
            const exact = matchedProfs.find((p: any) => {
              const pName = String(p?.full_name || '').toLowerCase().trim();
              const pHandle = String(p?.console_handle || '').replace(/^@/, '').toLowerCase().trim();
              return (
                (targetFullName && pName === targetFullName) ||
                (targetName && pName === targetName) ||
                (targetHandle && pHandle === targetHandle)
              );
            });
            resolvedTargetUUID = normalizeUuid((exact || matchedProfs[0])?.id);
          }
        } catch (_) {}
      }

      const activeTargetId = resolvedTargetUUID || targetId;
      const dbCandidateIds = Array.from(
        new Set(
          [
            resolvedTargetUUID,
            normalizeUuid(activeTargetId),
            normalizeUuid(profileId),
            normalizeUuid(userId),
            normalizeUuid(selectedUserProfile?.id),
            normalizeUuid(selectedUserProfile?.raw_id),
            normalizeUuid(targetProfile?.id),
            normalizeUuid(ownerUserId),
          ].filter((val): val is string => Boolean(val && val !== 'current'))
        )
      );

      // Query posts for this profile from Supabase INCLUDING JSONB data so workspace/entity attribution is preserved
      const postColumnsWithData = 'id, profile_id, content, media_url, reactions, created_at, data';
      const postColumnsFallback = 'id, profile_id, content, media_url, reactions, created_at';

      let query = supabase
        .from('nexus_posts')
        .select(postColumnsWithData);

      if (dbCandidateIds.length === 1) {
        query = query.eq('profile_id', dbCandidateIds[0]);
      } else if (dbCandidateIds.length > 1) {
        query = query.in('profile_id', dbCandidateIds);
      }

      const primaryQueryRes = await query
        .order('created_at', { ascending: false })
        .limit(100);

      let data: any[] | null = primaryQueryRes.data as any[] | null;
      let selectErr = primaryQueryRes.error;

      // If 'data' column selection failed, retry cleanly without 'data'
      if (selectErr) {
        let fallbackQuery = supabase
          .from('nexus_posts')
          .select(postColumnsFallback);
        if (dbCandidateIds.length === 1) {
          fallbackQuery = fallbackQuery.eq('profile_id', dbCandidateIds[0]);
        } else if (dbCandidateIds.length > 1) {
          fallbackQuery = fallbackQuery.in('profile_id', dbCandidateIds);
        }
        const retryQuery = await fallbackQuery
          .order('created_at', { ascending: false })
          .limit(100);

        if (!retryQuery.error && retryQuery.data) {
          data = retryQuery.data as any[];
          selectErr = null;
        }
      }

      // Also inspect recent network posts so directed wall posts and any posts stored under a legacy/alternate profile_id still appear
      if (!selectErr && (activeTargetId || targetName || targetHandle || targetFullName)) {
        try {
          const recentQuery = await supabase
            .from('nexus_posts')
            .select(postColumnsWithData)
            .order('created_at', { ascending: false })
            .limit(80);

          if (!recentQuery.error && Array.isArray(recentQuery.data)) {
            const baseList = Array.isArray(data) ? [...data] : [];
            const existingIds = new Set(baseList.map((row) => String(row?.id || '')));
            recentQuery.data.forEach((row: any) => {
              if (row && !existingIds.has(String(row.id || ''))) {
                baseList.push(row);
                existingIds.add(String(row.id || ''));
              }
            });
            data = baseList;
          }
        } catch (_) {}
      }

      // Collect local feed posts from localStorage and feed prop BEFORE filtering so DB rows recover any missing data
      let localFeedItems: any[] = [];
      try {
        if (Array.isArray(feedRef.current)) {
          localFeedItems = [...localFeedItems, ...feedRef.current];
        }
        ['nexus_feed_posts_cache', 'nexus_feed_posts', 'nexus_posts_local', 'nexus_user_feed_posts'].forEach((key) => {
          const raw = localStorage.getItem(key);
          if (raw) {
            try {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) localFeedItems = [...localFeedItems, ...parsed];
            } catch (_) {}
          }
        });
      } catch (_) {}

      const cachedPostById = new Map<string, any>();
      localFeedItems.forEach((fp) => {
        if (fp?.id) {
          cachedPostById.set(String(fp.id), fp);
        }
      });

      const resolveMergedPostObj = (item: any): Record<string, any> => {
        const parsedData = safeParsePostData(item?.data);
        const cachedFp = item?.id ? cachedPostById.get(String(item.id)) : undefined;
        return mergePostDataSafely(parsedData, cachedFp);
      };

      // Combine database data and local feed items with de-duplication
      const combinedRaw: any[] = [...(data || [])];
      const combinedIdSet = new Set(combinedRaw.map((item) => String(item?.id || '')));
      localFeedItems.forEach((localItem) => {
        if (!localItem) return;
        const localId = String(localItem.id || '');
        if (!localId || !combinedIdSet.has(localId)) {
          combinedRaw.push(localItem);
          if (localId) combinedIdSet.add(localId);
        }
      });
      data = combinedRaw;

      if (selectErr) {
        console.warn('Post query notice:', selectErr.message);
        setError(selectErr.message);
      }

      const ownerIdSet = new Set(
        [ownerUserId, selectedUserProfile?.owner_user_id, targetProfile?.owner_user_id, isEffYou ? loggedInUserInfo.id : null]
          .filter(Boolean)
          .map((v) => String(v).toLowerCase().trim())
      );
      const explicitEntityIdSet = new Set(
        [
          mergedViewedProfile?.label_id,
          mergedViewedProfile?.band_id,
          mergedViewedProfile?.creative_id,
          mergedViewedProfile?.promoter_id,
          mergedViewedProfile?.slug,
          mergedViewedProfile?.label_url_slug,
          profileId,
          userId,
          selectedProfileId,
          mergedViewedProfile?.id,
          activeTargetId,
          targetId,
        ]
          .filter(Boolean)
          .map((v) => String(v).toLowerCase().trim())
      );
      const strictEntityOnlyIds = new Set(
        Array.from(explicitEntityIdSet).filter(
          (id) =>
            !ownerIdSet.has(id) ||
            id === String(mergedViewedProfile?.label_id || '').toLowerCase().trim() ||
            id === String(mergedViewedProfile?.band_id || '').toLowerCase().trim() ||
            id === String(mergedViewedProfile?.creative_id || '').toLowerCase().trim() ||
            id === String(mergedViewedProfile?.promoter_id || '').toLowerCase().trim()
        )
      );

      const timelineTargetDescriptor = {
        viewedCategory: currentViewedCategory,
        isEffYou,
        targetIds: [
          resolvedTargetUUID,
          activeTargetId,
          targetId,
          profileId,
          userId,
          selectedProfileId,
          mergedViewedProfile?.id,
          mergedViewedProfile?.raw_id,
          !currentIsEntityProfile ? mergedViewedProfile?.user_id : null,
          !currentIsEntityProfile ? mergedViewedProfile?.userId : null,
          isEffYou ? loggedInUserInfo.id : null,
        ].filter(Boolean) as string[],
        ownerIds: Array.from(ownerIdSet),
        strictEntityOnlyIds: Array.from(strictEntityOnlyIds),
        targetNames: [
          targetName,
          targetFullName,
          currentIsEntityProfile ? targetBandName : '',
          mergedViewedProfile?.display_name || '',
          mergedViewedProfile?.business_name || '',
          mergedViewedProfile?.creative_name || '',
          mergedViewedProfile?.label_company_name || '',
          mergedViewedProfile?.label_name || '',
          mergedViewedProfile?.agency_name || '',
          mergedViewedProfile?.promoter_name || '',
        ].filter(Boolean) as string[],
        targetHandles: [targetHandle].filter(Boolean) as string[],
        targetEmail,
        loggedInIds: [loggedInUserInfo.id].filter(Boolean) as string[],
        loggedInNames: [loggedInUserInfo.name, loggedInUserInfo.fullName].filter(Boolean) as string[],
        loggedInHandles: [loggedInUserInfo.handle].filter(Boolean) as string[],
      };

      const isMatchingProfilePost = (item: any, postObj: any) => {
        return doesPostBelongOnProfileTimeline(item, postObj, timelineTargetDescriptor);
      };

      const formattedPosts: TimelinePost[] = (data || []).filter((item: any) => {
        const postObj = resolveMergedPostObj(item);
        // Exclude quiet vault posts and archived asset posts from timeline view
        if (
          postObj.is_gallery_only === true ||
          postObj.post_to_feed === false ||
          postObj.hidden_from_feed === true ||
          postObj.gallery_only === true ||
          postObj.is_archived_asset === true ||
          item.content === 'Archived Profile Photo' ||
          item.content === 'Archived Cover Photo' ||
          postObj.content === 'Archived Profile Photo' ||
          postObj.content === 'Archived Cover Photo' ||
          String(item.content || '').startsWith('Archived ') ||
          String(postObj.content || '').startsWith('Archived ')
        ) {
          return false;
        }
        return isMatchingProfilePost(item, postObj);
      }).map((item: any) => {
        const postObj = resolveMergedPostObj(item);

        const resolvedSongData =
          postObj.songData || postObj.song_data || postObj.attached_song || item.songData || item.song_data || item.attached_song;
        const resolvedAlbumData =
          postObj.albumData || postObj.album_data || item.albumData || item.album_data;
        const resolvedTapeData =
          postObj.tapeData || postObj.tape_data || item.tapeData || item.tape_data;

        const rawMediaUrl =
          getValidUrl(item.media_url) ||
          getValidUrl(postObj.media_url) ||
          getValidUrl(postObj.mediaUrl) ||
          getValidUrl(postObj.image) ||
          getValidUrl(postObj.image_url) ||
          getValidUrl(postObj.imageUrl) ||
          (Array.isArray(postObj.images) && postObj.images.length > 0 ? getValidUrl(postObj.images[0]) : null) ||
          getValidUrl(postObj.eventData?.flyerUrl) ||
          getValidUrl(postObj.merchData?.imageUrl) ||
          getValidUrl(resolvedSongData?.coverArt) ||
          getValidUrl(resolvedSongData?.coverUrl) ||
          getValidUrl(resolvedTapeData?.audioUrl) ||
          getValidUrl(postObj.youtubeUrl) ||
          getValidUrl(postObj.youtube_url) ||
          null;

        const imagesArray: string[] = Array.isArray(postObj.images) && postObj.images.length > 0
          ? postObj.images.map((img: any) => getValidUrl(img)).filter(Boolean) as string[]
          : (rawMediaUrl ? [rawMediaUrl] : []);

        // Role-scoped local fallback avatar (never pull label logo into personal posts or vice versa)
        let savedLocalAvatar: string | null = null;
        if (typeof window !== 'undefined') {
          if (currentViewedCategory === 'label') {
            savedLocalAvatar = localStorage.getItem('nexus_label_avatar') || null;
          } else if (currentViewedCategory === 'personal') {
            savedLocalAvatar = localStorage.getItem('nexus_user_avatar') || localStorage.getItem('nexus_avatar') || null;
          } else if (currentViewedCategory === 'band') {
            try {
              const bOverride = localStorage.getItem('band_profile_override');
              if (bOverride) {
                const parsed = JSON.parse(bOverride);
                savedLocalAvatar = parsed.avatar_url || parsed.logo_url || parsed.avatar || null;
              }
            } catch (_) {}
          }
        }

        const isDirectedPost = Boolean(
          postObj.is_timeline_post ||
          postObj.target_profile_id ||
          postObj.recipient ||
          item.is_timeline_post
        );
        const resolvedRecipient = postObj.recipient || (isDirectedPost && targetName ? {
          id: targetId,
          name: selectedProfileName || targetDisplayName || targetName,
          handle: targetHandle,
          role: selectedUserProfile?.role
        } : null);

        const postCategory = resolvePostWorkspaceCategory(item, postObj);
        const postAuthorFullName = String(
          postObj.author?.full_name ||
          postObj.author?.legal_name ||
          postObj.author?.realName ||
          postObj.authorFullName ||
          ''
        ).toLowerCase().trim();

        const isTargetProfilePost = Boolean(
          !isDirectedPost &&
          (!postCategory || postCategory === currentViewedCategory) &&
          (
            (currentIsEntityProfile && (
              (postObj.author?.entityId && strictEntityOnlyIds.has(String(postObj.author.entityId).toLowerCase())) ||
              (targetName && targetName.length > 1 && ((postObj.author?.name && postObj.author.name.toLowerCase() === targetName) || (postObj.authorName && postObj.authorName.toLowerCase() === targetName))) ||
              (postCategory === currentViewedCategory)
            )) ||
            (!currentIsEntityProfile && (
              (activeTargetId && (item.profile_id === activeTargetId || item.author_id === activeTargetId || item.user_id === activeTargetId || postObj.profile_id === activeTargetId || postObj.author_id === activeTargetId || postObj.user_id === activeTargetId || postObj.author?.id === activeTargetId || postObj.authorId === activeTargetId)) ||
              (targetId && (item.profile_id === targetId || item.author_id === targetId || item.user_id === targetId || postObj.profile_id === targetId || postObj.author_id === targetId || postObj.user_id === targetId || postObj.author?.id === targetId || postObj.authorId === targetId)) ||
              (targetHandle && targetHandle.length > 0 && ((postObj.author?.handle && postObj.author.handle.toLowerCase() === targetHandle) || (postObj.author?.console_handle && postObj.author.console_handle.toLowerCase() === targetHandle) || (postObj.author?.username && postObj.author.username.toLowerCase() === targetHandle) || (postObj.authorName && postObj.authorName.toLowerCase() === targetHandle))) ||
              (targetName && targetName.length > 1 && ((postObj.author?.name && postObj.author.name.toLowerCase() === targetName) || (postObj.authorName && postObj.authorName.toLowerCase() === targetName))) ||
              (targetFullName && targetFullName.length > 1 && ((postAuthorFullName && postAuthorFullName === targetFullName) || (postObj.author?.realName && String(postObj.author.realName).toLowerCase().trim() === targetFullName) || (postObj.author?.name && postObj.author.name.toLowerCase() === targetFullName)))
            ))
          )
        );

        const canFallbackToTargetIdentity = Boolean(isTargetProfilePost && !isDirectedPost);
        const isSelfPost = Boolean((isEffYou && canFallbackToTargetIdentity) || isTargetProfilePost);

        const postAuthorName = (postObj.author?.name || postObj.authorName || item.author_name || item.author_handle || '').trim();
        const matchedAuthorBand = postAuthorName ? communityBandManager.findMatch(postAuthorName) : null;
        const matchedAuthorAvatar = matchedAuthorBand?.logo_url || matchedAuthorBand?.avatar_url || null;

        const activeSelfAvatar = selectedUserProfile?.avatar_url || selectedUserProfile?.avatar || selectedUserProfile?.logo_url || savedLocalAvatar;

        const resolvedRawAvatar = (() => {
          const explicitAuthorAvatar =
            ((postObj.author?.avatar && isValidStorageOrImageUrl(postObj.author.avatar)) ? postObj.author.avatar : null) ||
            ((postObj.authorAvatar && isValidStorageOrImageUrl(postObj.authorAvatar)) ? postObj.authorAvatar : null) ||
            ((postObj.author?.avatar_url && isValidStorageOrImageUrl(postObj.author.avatar_url)) ? postObj.author.avatar_url : null) ||
            ((postObj.author?.logo_url && isValidStorageOrImageUrl(postObj.author.logo_url)) ? postObj.author.logo_url : null) ||
            ((postObj.avatar && isValidStorageOrImageUrl(postObj.avatar)) ? postObj.avatar : null) ||
            ((postObj.avatar_url && isValidStorageOrImageUrl(postObj.avatar_url)) ? postObj.avatar_url : null) ||
            ((item.avatar && isValidStorageOrImageUrl(item.avatar)) ? item.avatar : null) ||
            ((item.avatar_url && isValidStorageOrImageUrl(item.avatar_url)) ? item.avatar_url : null);

          if (explicitAuthorAvatar) return explicitAuthorAvatar;
          if (matchedAuthorAvatar) return matchedAuthorAvatar;
          if (isSelfPost && !isDirectedPost && activeSelfAvatar && isValidStorageOrImageUrl(activeSelfAvatar)) {
            return activeSelfAvatar;
          }
          if (isSelfPost && !isDirectedPost) {
            return (selectedUserProfile?.avatar_url && isValidStorageOrImageUrl(selectedUserProfile.avatar_url)) ? selectedUserProfile.avatar_url : savedLocalAvatar;
          }
          return DEFAULT_PERSONAL_AVATAR;
        })();

        const resolvedPollData = postObj.pollData || item.poll_data || postObj.poll_data || item.pollData || null;

        const postId = item.id || postObj.id || `post_${Date.now()}_${Math.random()}`;
        const localCommentsRaw = typeof window !== 'undefined' ? localStorage.getItem(`nexus_post_comments_${postId}`) : null;
        let localComments: any[] = [];
        if (localCommentsRaw) {
          try { localComments = JSON.parse(localCommentsRaw); } catch (_) {}
        }
        const serverComments = globalInteractions?.comments?.[postId] || [];
        const postComments = Array.isArray(postObj.comments)
          ? postObj.comments
          : Array.isArray(item.comments)
          ? item.comments
          : [];
        const commentMap = new Map();
        const mergeCommentIntoMap = (incoming: any) => {
          if (!incoming || !incoming.id) return;
          const prev = commentMap.get(incoming.id);
          if (!prev) {
            commentMap.set(incoming.id, incoming);
          } else {
            const timePrev = new Date(prev.updated_at || prev.timestamp || prev.created_at || 0).getTime();
            const timeInc = new Date(incoming.updated_at || incoming.timestamp || incoming.created_at || 0).getTime();
            if (timeInc >= timePrev) {
              commentMap.set(incoming.id, { ...prev, ...incoming });
            } else {
              commentMap.set(incoming.id, { ...incoming, ...prev });
            }
          }
        };
        postComments.forEach(mergeCommentIntoMap);
        serverComments.forEach(mergeCommentIntoMap);
        localComments.forEach(mergeCommentIntoMap);
        const finalComments = Array.from(commentMap.values());

        const serverRx = globalInteractions?.reactions?.[postId];
        const serverRxCounts = serverRx?.reactions;
        const serverUserReacts = serverRx?.user_reactions?.[activeUserId] || {};

        const baseReactions = serverRxCounts || postObj.reactions || item.reactions || { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 };
        const baseUserReactions = { ...(postObj.user_reactions || item.user_reactions || {}), ...serverUserReacts };

        const resolvedWorkspaceType =
          postObj.workspace_type ||
          postObj.workspaceType ||
          postObj.author?.workspace_type ||
          item.workspace_type ||
          (canFallbackToTargetIdentity
            ? (currentIsEntityProfile ? currentViewedCategory : selectedUserProfile?.active_workspace || '')
            : '') ||
          '';

        const basePost = {
          id: postId,
          profile_id: item.profile_id || item.author_id || item.user_id || postObj.profile_id || postObj.author_id || postObj.user_id,
          author_id: item.author_id || item.profile_id || item.user_id || postObj.author_id || postObj.profile_id || postObj.author_id,
          user_id: item.user_id || item.profile_id || item.author_id || postObj.user_id || postObj.profile_id || postObj.author_id,
          content: item.content || postObj.content || postObj.message || '',
          media_url: rawMediaUrl,
          images: imagesArray,
          created_at: item.created_at || postObj.timestamp || new Date().toISOString(),
          recipient: resolvedRecipient,
          target_profile_id: postObj.target_profile_id || (isDirectedPost ? targetId : undefined),
          target_profile_name: postObj.target_profile_name || resolvedRecipient?.name,
          is_timeline_post: isDirectedPost,
          author: {
            id: postObj.author?.id || postObj.author_id || undefined,
            entityId: postObj.author?.entityId || postObj.entityId || undefined,
            name: postObj.author?.name || postObj.authorName || item.author_name || (canFallbackToTargetIdentity ? (selectedProfileName || targetDisplayName) : 'Nexus User'),
            avatar: resolvedRawAvatar,
            role: postObj.author?.role || postObj.authorRole || item.role || item.author_role || (canFallbackToTargetIdentity ? selectedUserProfile?.role : 'Member'),
            full_name: postObj.author?.full_name || postObj.authorFullName || (canFallbackToTargetIdentity && !currentIsEntityProfile ? selectedUserProfile?.full_name : undefined),
            workspace_type: resolvedWorkspaceType
          },
          workspace_type: resolvedWorkspaceType,
          type: postObj.type || (resolvedPollData ? 'poll' : postObj.eventData ? 'event' : postObj.merchData ? 'merch' : resolvedSongData ? 'song' : resolvedAlbumData ? 'album' : 'post'),
          tag: postObj.tag || (resolvedPollData ? 'SLAM DISCUSSION' : postObj.eventData ? 'DIY EVENT' : postObj.merchData ? 'MERCH DROP' : resolvedSongData ? 'SONG SHARE' : resolvedAlbumData ? 'ALBUM RELEASE' : (currentViewedCategory === 'promoter' ? 'ANNOUNCEMENT' : 'UPDATE')),
          reactions_count: postObj.reactions?.length || 0,
          reactions: baseReactions,
          user_reactions: baseUserReactions,
          user_liked: Boolean(baseUserReactions.likes),
          likes_count: Number(serverRx?.likes_count || postObj.likes_count || item.likes_count || baseReactions.likes || 0),
          comments: finalComments,
          eventData: postObj.eventData || item.event_data,
          merchData: postObj.merchData,
          songData: resolvedSongData,
          albumData: resolvedAlbumData,
          tapeData: resolvedTapeData,
          pollData: resolvedPollData,
          bandcampUrl: postObj.bandcampUrl || postObj.bandcamp_url || item.bandcamp_url || item.bandcampUrl || (rawMediaUrl && typeof rawMediaUrl === 'string' && rawMediaUrl.includes('bandcamp.com') ? rawMediaUrl : null),
          bandcampData: postObj.bandcampData || postObj.bandcamp_data || item.bandcamp_data || item.bandcampData
        };

        return mergePostWithReactions(basePost, activeUserId);
      });

      // Also merge any posts from feed props or local cache for this profile
      const feedSources = localFeedItems;

      if (feedSources.length > 0) {
        feedSources.forEach((fp: any) => {
          if (!fp) return;
          // Exclude quiet vault posts and archived assets
          if (
            fp.is_gallery_only === true ||
            fp.post_to_feed === false ||
            fp.hidden_from_feed === true ||
            fp.gallery_only === true ||
            fp.is_archived_asset === true ||
            fp.content === 'Archived Profile Photo' ||
            fp.content === 'Archived Cover Photo' ||
            String(fp.content || '').startsWith('Archived ')
          ) {
            return;
          }

          const matches = isMatchingProfilePost(fp, fp);

          if (matches) {
            const existing = formattedPosts.find(p => p.id === fp.id);
            if (!existing) {
              const localCommentsRaw = typeof window !== 'undefined' ? localStorage.getItem(`nexus_post_comments_${fp.id}`) : null;
              let localComments: any[] = [];
              if (localCommentsRaw) {
                try { localComments = JSON.parse(localCommentsRaw); } catch (_) {}
              }
              const serverComments = globalInteractions?.comments?.[fp.id] || [];
              const commentMap = new Map();
              const mergeCommentIntoMap = (incoming: any) => {
                if (!incoming || !incoming.id) return;
                const prev = commentMap.get(incoming.id);
                if (!prev) {
                  commentMap.set(incoming.id, incoming);
                } else {
                  const timePrev = new Date(prev.updated_at || prev.timestamp || prev.created_at || 0).getTime();
                  const timeInc = new Date(incoming.updated_at || incoming.timestamp || incoming.created_at || 0).getTime();
                  if (timeInc >= timePrev) {
                    commentMap.set(incoming.id, { ...prev, ...incoming });
                  } else {
                    commentMap.set(incoming.id, { ...incoming, ...prev });
                  }
                }
              };
              (Array.isArray(fp.comments) ? fp.comments : []).forEach(mergeCommentIntoMap);
              serverComments.forEach(mergeCommentIntoMap);
              localComments.forEach(mergeCommentIntoMap);
              const finalComments = Array.from(commentMap.values());

              const fpDirected = Boolean(fp.is_timeline_post || fp.target_profile_id || fp.recipient);
              const fpCategory = resolvePostWorkspaceCategory(fp, fp);
              const isFeedTargetPost = Boolean(
                !fpDirected &&
                (!fpCategory || fpCategory === currentViewedCategory) &&
                (
                  (targetId && (fp.authorId === targetId || fp.author_id === targetId || fp.userId === targetId || fp.profile_id === targetId || fp.author?.entityId === targetId)) ||
                  (targetHandle && targetHandle.length > 0 && fp.authorName && fp.authorName.toLowerCase() === targetHandle) ||
                  (targetName && targetName.length > 1 && fp.authorName && fp.authorName.toLowerCase() === targetName)
                )
              );

              const serverRx = globalInteractions?.reactions?.[fp.id];
              const serverRxCounts = serverRx?.reactions;
              const serverUserReacts = serverRx?.user_reactions?.[activeUserId] || {};
              const feedReactions = serverRxCounts || fp.reactions || { likes: 0, horns: 0, hype: 0, brutal: 0, respect: 0, crushed: 0 };
              const feedUserReactions = { ...(fp.user_reactions || {}), ...serverUserReacts };
              const fpWorkspace = fp.workspace_type || fp.workspaceType || fp.author?.workspace_type || (isFeedTargetPost ? (currentIsEntityProfile ? currentViewedCategory : selectedUserProfile?.active_workspace || '') : '') || '';

              const fpSongData = fp.songData || fp.song_data || fp.attached_song;
              const fpAlbumData = fp.albumData || fp.album_data;
              const fpTapeData = fp.tapeData || fp.tape_data;
              const fpAuthorObj = normalizeAuthorField(fp.author);
              const formatted = mergePostWithReactions({
                id: fp.id,
                profile_id: fp.profile_id || (isEffYou ? targetId : fp.authorId || fp.author_id || fp.userId),
                author_id: fp.authorId || fp.author_id || (isEffYou ? targetId : fp.userId),
                user_id: fp.userId || (isEffYou ? targetId : fp.authorId),
                content: fp.content || fp.message || '',
                media_url: fp.media_url || fp.imageUrl || fp.image_url || null,
                images: Array.isArray(fp.images) && fp.images.length > 0 ? fp.images : (fp.imageUrl || fp.media_url ? [fp.imageUrl || fp.media_url] : []),
                created_at: fp.created_at || fp.timestamp || new Date().toISOString(),
                recipient: fp.recipient || null,
                target_profile_id: fp.target_profile_id,
                target_profile_name: fp.target_profile_name,
                is_timeline_post: fpDirected,
                author: {
                  id: fpAuthorObj.id || fp.authorId || undefined,
                  entityId: fpAuthorObj.entityId || fp.entityId || undefined,
                  name: fpAuthorObj.name || fp.authorName || (isFeedTargetPost ? (selectedProfileName || targetDisplayName) : 'User'),
                  avatar: fpAuthorObj.avatar || fp.authorAvatar || (isFeedTargetPost ? (selectedUserProfile?.avatar_url || selectedUserProfile?.avatar) : null) || null,
                  role: fpAuthorObj.role || fp.authorRole || (isFeedTargetPost ? selectedUserProfile?.role : 'Member'),
                  full_name: fpAuthorObj.full_name || fp.authorFullName || (isFeedTargetPost && !currentIsEntityProfile ? selectedUserProfile?.full_name : undefined),
                  workspace_type: fpWorkspace
                },
                workspace_type: fpWorkspace,
                type: fp.type || (fp.pollData ? 'poll' : fpSongData ? 'song' : fpAlbumData ? 'album' : 'post'),
                tag: fp.tag || (fp.pollData ? 'SLAM DISCUSSION' : fpSongData ? 'SONG SHARE' : fpAlbumData ? 'ALBUM RELEASE' : (currentViewedCategory === 'promoter' ? 'ANNOUNCEMENT' : 'UPDATE')),
                reactions_count: fp.reactions?.length || 0,
                reactions: feedReactions,
                user_reactions: feedUserReactions,
                user_liked: Boolean(feedUserReactions.likes),
                likes_count: Number(serverRx?.likes_count || fp.likes_count || feedReactions.likes || 0),
                comments: finalComments,
                eventData: fp.eventData,
                merchData: fp.merchData,
                songData: fpSongData,
                albumData: fpAlbumData,
                tapeData: fpTapeData,
                pollData: fp.pollData,
                bandcampUrl: fp.bandcampUrl || fp.bandcamp_url || (fp.media_url && typeof fp.media_url === 'string' && fp.media_url.includes('bandcamp.com') ? fp.media_url : null) || (fp.imageUrl && typeof fp.imageUrl === 'string' && fp.imageUrl.includes('bandcamp.com') ? fp.imageUrl : null),
                bandcampData: fp.bandcampData || fp.bandcamp_data
              }, activeUserId);

              formattedPosts.push(formatted);
            } else {
              const fpSongData = fp.songData || fp.song_data || fp.attached_song;
              const fpAlbumData = fp.albumData || fp.album_data;
              const fpTapeData = fp.tapeData || fp.tape_data;
              if (fp.pollData && !existing.pollData) {
                existing.pollData = fp.pollData;
              }
              if (fpSongData && !existing.songData) {
                existing.songData = fpSongData;
              }
              if (fpAlbumData && !existing.albumData) {
                existing.albumData = fpAlbumData;
              }
              if (fpTapeData && !existing.tapeData) {
                existing.tapeData = fpTapeData;
              }
              const fpAuthorObj = normalizeAuthorField(fp.author);
              if ((!existing.author?.name || existing.author.name === 'Nexus User') && (fpAuthorObj.name || fp.authorName)) {
                existing.author = {
                  ...(existing.author || {}),
                  name: fpAuthorObj.name || fp.authorName,
                  avatar: fpAuthorObj.avatar || fp.authorAvatar || existing.author?.avatar,
                  role: fpAuthorObj.role || fp.authorRole || existing.author?.role,
                  workspace_type: fp.workspace_type || fpAuthorObj.workspace_type || existing.author?.workspace_type
                };
              }
            }
          }
        });
      }

      // Deduplicate posts on the timeline: keep only unique posts (by id or content + media),
      // and for profile picture update announcements, retain only the single newest one
      const seenPostKeys = new Set<string>();
      const deduplicatedPosts = formattedPosts.filter(p => {
        const primaryImage = (p.images && p.images[0]) || p.media_url || '';
        const contentKey = (p.content || '').trim().toLowerCase();

        // If it's an automated profile update signal with the exact same image URL, keep only the newest one
        if (contentKey.includes('updated profile picture') && primaryImage) {
          const authorKey = (p.author?.name || p.user_id || '').toLowerCase();
          const signalKey = `profile_update_signal_${authorKey}_${primaryImage}`;
          if (seenPostKeys.has(signalKey)) {
            return false;
          }
          seenPostKeys.add(signalKey);
        }

        const dedupKey = p.id ? String(p.id) : `${contentKey}_${primaryImage}`;
        if (seenPostKeys.has(dedupKey)) {
          return false;
        }
        seenPostKeys.add(dedupKey);
        return true;
      });

      setPosts(sortPostsNewestFirst(deduplicatedPosts));
    } catch (err: any) {
      console.error('Error loading timeline posts:', err);
      setError(err.message || 'Failed to fetch posts');
    } finally {
      setLoading(false);
    }
  }, [
    profileId,
    userId,
    profileName,
    selectedProfileId,
    selectedProfileName,
    isYou,
    workspaceType,
    portalRole,
    selectedUserProfile?.id,
    selectedUserProfile?.name,
    selectedUserProfile?.full_name,
    selectedUserProfile?.email,
    selectedUserProfile?.console_handle,
    selectedUserProfile?.avatar_url,
    selectedUserProfile?.avatar,
    selectedUserProfile?.role,
    selectedUserProfile?.active_workspace,
    selectedUserProfile?.workspace_type,
    selectedUserProfile?.account_type,
    selectedUserProfile?.owner_user_id,
    selectedUserProfile?.label_id,
    selectedUserProfile?.creative_id,
    selectedUserProfile?.promoter_id,
    selectedUserProfile?.isPersonal,
    targetProfile?.id,
    targetProfile?.full_name,
    targetProfile?.console_handle,
    targetProfile?.account_type,
    feed?.length,
  ]);

  const timelineProfileKey = [
    profileId,
    userId,
    selectedProfileId,
    selectedUserProfile?.id,
    selectedUserProfile?.uuid,
    selectedUserProfile?.band_id,
    selectedUserProfile?.label_id,
    selectedUserProfile?.creative_id,
    selectedUserProfile?.promoter_id,
    selectedUserProfile?.owner_user_id,
    viewedCategory,
    isYou ? 'you' : 'other'
  ].filter(Boolean).join('_');

  useEffect(() => {
    fetchTimelinePosts();

    // Sync via event listener for 'nexus_post_created'
    const handlePostCreated = () => {
      console.log('Detected nexus_post_created event. Refreshing timeline...');
      fetchTimelinePosts();
    };

    const handlePostDeleted = (e: any) => {
      const deletedId = e.detail?.id || e.detail;
      if (deletedId) {
        setPosts(prev => prev.filter(p => p.id !== deletedId && p.id !== `nexus_post_${deletedId}`));
      }
    };

    const handlePollVotedGlobal = (e: any) => {
      const detail = e.detail;
      if (detail?.postId && detail?.optionId) {
        setPollVotes(prev => ({
          ...prev,
          [detail.postId]: {
            optionId: detail.optionId,
            totalVotes: detail.currentPoll?.totalVotes || 1,
            options: detail.currentPoll?.options || []
          }
        }));
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('nexus_post_created', handlePostCreated);
      window.addEventListener('nexus_post_deleted', handlePostDeleted as EventListener);
      window.addEventListener('nexus_poll_voted', handlePollVotedGlobal as EventListener);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('nexus_post_created', handlePostCreated);
        window.removeEventListener('nexus_post_deleted', handlePostDeleted as EventListener);
        window.removeEventListener('nexus_poll_voted', handlePollVotedGlobal as EventListener);
      }
    };
  }, [timelineProfileKey]);

  const handleImageError = (postId: string) => {
    setFailedImages((prev) => ({ ...prev, [postId]: true }));
  };

  return (
    <div className="space-y-4 w-full text-left font-sans">
      {/* TIMELINE DIRECT COMPOSER CARD */}
      <div className={`rounded-2xl p-3.5 sm:p-4 shadow-xl transition-all relative overflow-hidden text-left w-full backdrop-blur-sm ${
        isPromoterTimeline
          ? 'bg-[#090a0f] border border-amber-500/25 hover:border-amber-500/40'
          : isCreativeTimeline
            ? 'bg-[#090a0f] border border-pink-500/25 hover:border-pink-500/40'
            : 'bg-[#0b0c10] border border-zinc-800/80 hover:border-zinc-700/80'
      }`}>
        {/* Subtle accent border line on top */}
        <div 
          className={`absolute top-0 left-0 right-0 ${isCreativeTimeline ? 'h-[1.5px]' : 'h-[2px]'}`} 
          style={{ 
            background: isPromoterTimeline
              ? 'linear-gradient(90deg, #f59e0b 0%, #eab308 100%)'
              : isCreativeTimeline
                ? 'linear-gradient(90deg, rgba(236, 72, 153, 0.72) 0%, rgba(217, 70, 239, 0.62) 55%, rgba(9, 10, 15, 0.15) 100%)'
                : isEffYou 
                  ? 'linear-gradient(90deg, #00f0ff 0%, #a855f7 100%)' 
                  : 'linear-gradient(90deg, #f43f5e 0%, #fb923c 100%)' 
          }} 
        />

        <div className="flex flex-col items-center text-center gap-2 mb-3">
          <div className="text-xs font-mono font-bold text-zinc-100 tracking-wide flex items-center justify-center gap-1.5 flex-wrap">
            {isEffYou ? (
              <>
                <Sparkles className={`w-3.5 h-3.5 shrink-0 ${isPromoterTimeline ? 'text-amber-400' : isCreativeTimeline ? 'text-pink-400' : 'text-cyan-400'}`} />
                <span>POST TO YOUR TIMELINE</span>
              </>
            ) : isPromoterTimeline ? (
              <>
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  POST TO <span className="text-amber-400">{formatPossessive(targetDisplayName).toUpperCase()}</span> TIMELINE
                </span>
              </>
            ) : isCreativeTimeline ? (
              <>
                <MessageSquarePlus className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                <span>
                  POST TO <span className="text-pink-400">{formatPossessive(targetDisplayName).toUpperCase()}</span> TIMELINE
                </span>
              </>
            ) : (
              <>
                <MessageSquarePlus className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>
                  TRANSMIT TO <span className="text-rose-400">{formatPossessive(`@${targetHandle || targetDisplayName}`).toUpperCase()}</span> TIMELINE
                </span>
              </>
            )}
          </div>

          <p className="text-[11px] font-mono text-zinc-400 leading-snug max-w-md px-1">
            {isEffYou
              ? (isCreativeTimeline
                  ? `Share studio progress, finished pieces, or open booking slots on ${formatPossessive(targetDisplayName)} timeline`
                  : isEntityProfile
                    ? `Share an update or announcement directly to ${formatPossessive(targetDisplayName)} timeline`
                    : 'Share an update or announcement directly to your personal timeline')
              : (isPromoterTimeline
                  ? `Leave a booking inquiry, show shoutout, or note for ${targetDisplayName}`
                  : isCreativeTimeline
                    ? `Leave a commission inquiry, shoutout, or collab note for ${targetDisplayName}`
                    : `Leave a message, post, or review for ${targetDisplayName}`)}
          </p>

          {/* Active persona avatar + selector centered cleanly */}
          <div className="flex items-center justify-center gap-2 w-full pt-0.5">
            <div className={`w-7 h-7 rounded-full bg-zinc-900 border overflow-hidden flex items-center justify-center shrink-0 ${
              isPromoterTimeline ? 'border-amber-500/40' : isCreativeTimeline ? 'border-pink-500/40' : 'border-zinc-700'
            }`}>
              {activePersona.avatar && isValidStorageOrImageUrl(activePersona.avatar) ? (
                <img src={activePersona.avatar} alt="" className="w-full h-full object-cover" />
              ) : (
                <span className="text-[10px] font-mono font-bold text-zinc-400">
                  {activePersona.name ? activePersona.name.substring(0, 2).toUpperCase() : 'ME'}
                </span>
              )}
            </div>

            {availableIdentities.length > 1 ? (
              <div className="relative max-w-[calc(100%-2.5rem)]">
                <select
                  value={activePersona.optionKey}
                  onChange={(e) => setPosterPersonaId(e.target.value)}
                  className={`w-full max-w-[320px] sm:max-w-[360px] truncate bg-zinc-900/90 border border-zinc-700/80 text-zinc-200 text-[10px] font-mono font-bold rounded-lg pl-2.5 pr-6 py-1.5 focus:outline-none cursor-pointer appearance-none ${
                    isPromoterTimeline
                      ? 'focus:border-amber-500/70'
                      : isCreativeTimeline
                        ? 'focus:border-pink-500/70'
                        : 'focus:border-cyan-500/70'
                  }`}
                >
                  {availableIdentities.map(persona => (
                    <option key={persona.optionKey} value={persona.optionKey}>
                      As: {persona.name} ({persona.role})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3 h-3 text-zinc-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            ) : (
              <span className="text-[10px] font-mono font-semibold text-zinc-400 truncate max-w-[240px]">
                Posting as <span className="text-zinc-200">{activePersona.name}</span>
              </span>
            )}
          </div>
        </div>

        {/* Composer Form */}
        <form onSubmit={handleTimelinePostSubmit} className="space-y-2.5">
          <div className="relative">
            <textarea
              rows={isComposerOpen || newPostText.length > 0 || newPostImageUrl ? 3 : 2}
              value={newPostText}
              onFocus={() => setIsComposerOpen(true)}
              onChange={(e) => setNewPostText(e.target.value)}
              placeholder={
                isPromoterTimeline
                  ? (isEffYou
                      ? "Share a show announcement, tour update, or booking call..."
                      : `Write on ${formatPossessive(targetDisplayName)} timeline... (booking inquiry, show shoutout, or question)`)
                  : isCreativeTimeline
                    ? (isEffYou
                        ? "Share a WIP, finished piece, or booking update..."
                        : `Write on ${formatPossessive(targetDisplayName)} timeline... (commission inquiry, shoutout, or collab)`)
                    : (isEffYou 
                        ? "Share a band update, studio news, or show announcement..." 
                        : `Write a post on ${formatPossessive(targetDisplayName)} timeline... (shoutout, review, or collab request)`)
              }
              className={`w-full border border-zinc-800/90 rounded-xl p-3 text-xs text-zinc-100 placeholder:text-zinc-600 font-sans focus:outline-none transition-all resize-none shadow-inner ${
                isPromoterTimeline
                  ? 'bg-[#0e1017] focus:border-amber-500/70'
                  : isCreativeTimeline
                    ? 'bg-[#0e1017] focus:border-pink-500/70'
                    : 'bg-[#13141a] focus:border-rose-500/70'
              }`}
            />
          </div>

          {/* Attached image preview */}
          {newPostImageUrl && (
            <div className="relative inline-block p-1 bg-zinc-900/90 border border-zinc-800 rounded-xl group/preview">
              <img src={newPostImageUrl} alt="Attachment Preview" className="h-20 max-w-xs object-cover rounded-lg" />
              <button
                type="button"
                onClick={() => setNewPostImageUrl('')}
                className="absolute -top-2 -right-2 bg-rose-600 hover:bg-rose-500 text-white p-1 rounded-full shadow-lg transition-transform hover:scale-110 cursor-pointer"
                title="Remove photo"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Direct Image URL input dropdown */}
          {showImageUrlInput && (
            <div className="flex items-center gap-2 bg-[#13141a] border border-zinc-800 rounded-xl p-1.5">
              <Globe className="w-3.5 h-3.5 text-zinc-500 ml-1.5 shrink-0" />
              <input
                type="url"
                value={customImageUrlDraft}
                onChange={(e) => setCustomImageUrlDraft(e.target.value)}
                placeholder="Paste direct image or gif URL..."
                className="flex-1 bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  if (customImageUrlDraft.trim()) {
                    setNewPostImageUrl(customImageUrlDraft.trim());
                    setCustomImageUrlDraft('');
                    setShowImageUrlInput(false);
                  }
                }}
                disabled={!customImageUrlDraft.trim()}
                className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white text-[10px] font-mono font-bold rounded-lg transition-colors cursor-pointer"
              >
                Attach
              </button>
              <button
                type="button"
                onClick={() => setShowImageUrlInput(false)}
                className="p-1 text-zinc-500 hover:text-zinc-300 rounded cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Expanded controls: Category pills & Media buttons */}
          {(isComposerOpen || newPostText.length > 0 || newPostImageUrl) && (
            <div className="space-y-2 pt-1 border-t border-zinc-900">
              {/* Category selector pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-mono text-zinc-500 mr-1 flex items-center gap-1">
                  <Tag className="w-2.5 h-2.5" /> Tag:
                </span>
                {getSuggestedCategories().map(cat => {
                  const defaultCat = isPromoterTimeline
                    ? 'ANNOUNCEMENT'
                    : isCreativeTimeline
                      ? (isEffYou ? 'WIP' : 'WALL POST')
                      : (isEffYou ? 'UPDATE' : 'WALL POST');
                  const isSelected = (selectedPostCategory || defaultCat) === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedPostCategory(cat)}
                      className={`text-[9px] font-mono px-2 py-0.5 rounded-full border transition-all cursor-pointer ${
                        isSelected
                          ? (isPromoterTimeline
                              ? 'bg-amber-500/15 border-amber-400/70 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.25)]'
                              : isCreativeTimeline
                                ? 'bg-pink-500/15 border-pink-400/70 text-pink-200 shadow-[0_0_8px_rgba(236,72,153,0.25)]'
                                : 'bg-rose-500/20 border-rose-500 text-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.3)]')
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {/* Bottom toolbar */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  {/* File upload button */}
                  <input
                    type="file"
                    ref={timelineFileInputRef}
                    onChange={handleImageFileSelect}
                    accept="image/*"
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => timelineFileInputRef.current?.click()}
                    disabled={isUploadingMedia}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingMedia ? (
                      <span className="animate-spin w-3 h-3 border border-white border-t-transparent rounded-full" />
                    ) : (
                      <Upload className={`w-3 h-3 ${isPromoterTimeline ? 'text-amber-400' : isCreativeTimeline ? 'text-pink-400' : 'text-rose-400'}`} />
                    )}
                    <span>{isUploadingMedia ? 'Uploading...' : 'Photo'}</span>
                  </button>

                  {/* Web Image URL toggle */}
                  <button
                    type="button"
                    onClick={() => setShowImageUrlInput(prev => !prev)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 text-[11px] font-mono transition-colors cursor-pointer"
                    title="Attach image from link"
                  >
                    <Link className="w-3 h-3" />
                    <span>Link</span>
                  </button>

                  {/* Broadcast to feed checkbox */}
                  <label className="hidden sm:inline-flex items-center gap-1.5 ml-2 cursor-pointer text-[10px] font-mono text-zinc-400 hover:text-zinc-200 select-none">
                    <input
                      type="checkbox"
                      checked={broadcastToFeed}
                      onChange={(e) => setBroadcastToFeed(e.target.checked)}
                      className={`rounded border-zinc-700 bg-zinc-900 focus:ring-0 w-3 h-3 cursor-pointer ${isPromoterTimeline ? 'text-amber-500' : isCreativeTimeline ? 'text-pink-500' : 'text-rose-600'}`}
                    />
                    <span>Broadcast to Global Feed</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewPostText('');
                      setNewPostImageUrl('');
                      setShowImageUrlInput(false);
                      setIsComposerOpen(false);
                    }}
                    className="px-2.5 py-1.5 text-zinc-500 hover:text-zinc-300 text-xs font-mono transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmittingPost || (!newPostText.trim() && !newPostImageUrl.trim())}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl disabled:opacity-40 disabled:cursor-not-allowed text-xs font-mono font-bold uppercase tracking-wider transition-all cursor-pointer ${
                      isPromoterTimeline
                        ? 'bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-zinc-950 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                        : isCreativeTimeline
                          ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 hover:from-pink-400 hover:to-fuchsia-400 text-white shadow-[0_0_12px_rgba(236,72,153,0.35)]'
                          : 'bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white shadow-[0_0_12px_rgba(244,63,94,0.35)]'
                    }`}
                  >
                    {isSubmittingPost ? (
                      <>
                        <span className={`animate-spin w-3 h-3 border-2 border-t-transparent rounded-full ${isPromoterTimeline ? 'border-zinc-950' : 'border-white'}`} />
                        <span>Posting...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3 h-3" />
                        <span>{isEffYou ? 'Post Update' : 'Post to Timeline'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>

      {loading ? (
        <div className="py-12 text-center bg-zinc-950/40 border border-zinc-900 rounded-xl">
          <div className={`inline-block animate-spin w-5 h-5 border-2 border-t-transparent rounded-full mb-2 ${isPromoterTimeline ? 'border-amber-400' : isCreativeTimeline ? 'border-pink-400' : 'border-rose-500'}`} />
          <p className="text-xs text-zinc-500 font-mono uppercase tracking-wider">
            {isPromoterTimeline ? 'LOADING TIMELINE ANNOUNCEMENTS...' : 'LOADING TIMELINE POSTS...'}
          </p>
        </div>
      ) : posts.length > 0 ? (
        <div className="space-y-3">
          {posts.map((post, idx) => {
            const resolvedSongData = post.songData || (post as any).song_data || (post as any).attached_song;
            const resolvedAlbumData = post.albumData || (post as any).album_data;
            const resolvedTapeData = post.tapeData || (post as any).tape_data;
            const ytId = extractYoutubeId(post.media_url);
            const isAudio = isAudioUrl(post.media_url);
            const isVideo = isVideoUrl(post.media_url);
            const isYt = isYoutubeUrl(post.media_url) || !!ytId;
            const isBandcamp = Boolean(
              post.bandcampUrl || 
              post.bandcamp_url || 
              post.bandcampData || 
              post.bandcamp_data || 
              (post.media_url && typeof post.media_url === 'string' && post.media_url.includes('bandcamp.com')) ||
              (post.mediaUrl && typeof post.mediaUrl === 'string' && post.mediaUrl.includes('bandcamp.com')) ||
              (post.imageUrl && typeof post.imageUrl === 'string' && post.imageUrl.includes('bandcamp.com')) ||
              (post.image && typeof post.image === 'string' && post.image.includes('bandcamp.com')) ||
              (post.content && typeof post.content === 'string' && post.content.includes('bandcamp.com'))
            );
            const hasImage = post.media_url && !isAudio && !isVideo && !isYt && !isBandcamp && !resolvedSongData && !resolvedAlbumData && !resolvedTapeData && !failedImages[post.id];
            const postTheme = resolvePostRoleTheme(post, selectedUserProfile);

            const rx = post.reactions || {};
            const totalReactions = 
              (rx.likes || 0) + 
              (rx.horns || 0) + 
              (rx.hype || 0) + 
              (rx.brutal || 0) + 
              (rx.respect || 0) + 
              (rx.crushed || 0) +
              (rx.thumbs || 0) +
              (rx.heavy || 0) +
              (rx.flame || 0) +
              (rx.heart || 0) || 
              post.likes_count || 0;

            const activeReactionIcons: string[] = [];
            if ((rx.likes || 0) > 0 || (rx.thumbs || 0) > 0 || (rx.heart || 0) > 0 || post.user_reactions?.likes || post.user_reactions?.like || post.user_liked) activeReactionIcons.push('👍');
            if ((rx.horns || 0) > 0 || post.user_reactions?.horns) activeReactionIcons.push('🤘');
            if ((rx.hype || 0) > 0 || (rx.flame || 0) > 0 || post.user_reactions?.hype || post.user_reactions?.flame) activeReactionIcons.push('🔥');
            if ((rx.brutal || 0) > 0 || (rx.heavy || 0) > 0 || post.user_reactions?.brutal || post.user_reactions?.heavy) activeReactionIcons.push('🔨');
            if ((rx.respect || 0) > 0 || post.user_reactions?.respect) activeReactionIcons.push('👊');
            if ((rx.crushed || 0) > 0 || post.user_reactions?.crushed) activeReactionIcons.push('⚓');

            const hasUserReacted = Boolean(post.user_liked || Object.values(post.user_reactions || {}).some(Boolean));
            const userActiveReactionKey = Object.keys(post.user_reactions || {}).find(k => post.user_reactions?.[k]);
            const activePaletteItem = REACTION_PALETTE.find(r => r.id === userActiveReactionKey) || 
              (post.user_liked ? { id: 'likes', emoji: '👍', label: 'Like', color: 'text-sky-400' } : null);

            const defaultReactionId = post.tag === 'SONG SHARE' ? 'brutal' : post.tag === 'ALBUM RELEASE' ? 'hype' : 'hype';
            const postCommentsList = Array.isArray(post.comments) ? post.comments : [];

            const canDeleteThisPost = Boolean(
              isEffYou || 
              (activeUserId && activeUserId !== 'current' && (post.author_id === activeUserId || post.user_id === activeUserId || post.author?.id === activeUserId)) ||
              (loggedInUserInfo.name && post.author?.name && post.author.name.toLowerCase() === loggedInUserInfo.name.toLowerCase())
            );

            return (
              <div
                key={post.id ? `tl_post_${post.id}_${idx}` : `tl_idx_${idx}`}
                className="bg-zinc-950/80 border border-zinc-900 hover:border-zinc-800 transition-all rounded-xl p-4 shadow-lg text-left w-full"
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Micro glow avatar container - static stroke + glow */}
                    <div className="relative group/avatar shrink-0">
                      <div 
                        className="relative p-[2px] rounded-full transition-transform duration-200 group-hover/avatar:scale-105"
                        style={{
                          backgroundColor: postTheme.colorHex,
                          boxShadow: `0 0 10px ${postTheme.colorHex}66, 0 0 20px ${postTheme.colorHex}26`
                        }}
                      >
                        <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-zinc-950 flex items-center justify-center text-xs font-black uppercase overflow-hidden border border-zinc-950">
                          {isValidStorageOrImageUrl(post.author?.avatar) && !failedAvatars[post.id] ? (
                            <img 
                              src={post.author?.avatar} 
                              alt="" 
                              referrerPolicy="no-referrer"
                              onError={() => {
                                setFailedAvatars((prev) => ({ ...prev, [post.id]: true }));
                              }}
                              className="w-full h-full object-cover" 
                            />
                          ) : (
                            <span className="font-mono font-bold" style={{ color: postTheme.colorHex }}>
                              {(post.author?.name ? post.author.name.replace(/^@/, '').substring(0, 2) : 'NX').toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-mono font-bold text-zinc-200 leading-tight">
                          {post.author?.name || profileName || 'User'}
                        </span>

                        {/* Directed timeline indicator (e.g., User A ➔ User B's Timeline) */}
                        {post.recipient?.name || (post.is_timeline_post && post.target_profile_name && post.target_profile_name.toLowerCase() !== (post.author?.name || '').toLowerCase()) ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-zinc-400 bg-zinc-900/90 px-1.5 py-0.5 rounded border border-zinc-800">
                            <span className="text-rose-400 font-bold">➔</span>
                            <span className="text-zinc-200 font-bold">
                              @{String(post.recipient?.handle || post.recipient?.name || post.target_profile_name).replace(/^@/, '')}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      {/* Full Name in FULL CAPS */}
                      {(() => {
                        const authorPrimary = (post.author?.name || profileName || '').trim().toLowerCase();
                        const authorFullName = String(
                          (post.author as any)?.full_name ||
                          (post.author as any)?.legal_name ||
                          (post as any).legal_name ||
                          (!post.is_timeline_post && !isEntityProfile && selectedUserProfile?.isYou ? selectedUserProfile?.full_name : '') ||
                          ''
                        ).trim();
                        if (!authorFullName || authorFullName.toLowerCase() === authorPrimary) {
                          return null;
                        }
                        return (
                          <p 
                            className="text-[10px] font-mono font-bold tracking-wider mt-0.5 truncate uppercase"
                            style={{ color: postTheme.colorHex }}
                          >
                            {authorFullName.toUpperCase()}
                          </p>
                        );
                      })()}

                      <p className="text-[9px] font-mono text-zinc-500 mt-0.5">
                        {new Date(post.created_at).toLocaleDateString()} • {new Date(post.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>

                      <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span 
                          className="text-[9px] font-mono font-bold tracking-wider uppercase inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          style={{ color: postTheme.colorHex }}
                        >
                          <span 
                            className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                            style={{ 
                              backgroundColor: postTheme.colorHex,
                              boxShadow: `0 0 8px ${postTheme.colorHex}` 
                            }} 
                          />
                          {postTheme.label}
                        </span>

                        {post.is_timeline_post && (
                          <span className={`text-[8px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded whitespace-nowrap ${
                            isPromoterTimeline || postTheme.label === 'Promoter'
                              ? 'text-amber-300/90 bg-amber-950/40 border border-amber-500/35'
                              : 'text-emerald-400/90 bg-emerald-950/40 border border-emerald-900/50'
                          }`}>
                            TIMELINE POST
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(() => {
                      const isPromoterCard = isPromoterTimeline || postTheme.label === 'Promoter';
                      const rawTag = String(post.tag || post.type || '').trim();
                      const upperTag = rawTag.toUpperCase();
                      const resolvedTag = isPromoterCard && (!upperTag || upperTag === 'TRANSMISSION' || upperTag === 'WALL TRANSMISSION' || upperTag === 'POST' || upperTag === 'UPDATE')
                        ? 'ANNOUNCEMENT'
                        : upperTag === 'TRANSMISSION'
                          ? 'UPDATE'
                          : upperTag === 'WALL TRANSMISSION'
                            ? 'WALL POST'
                            : rawTag || 'POST';
                      return (
                        <span className={`text-[9px] px-2 py-0.5 rounded font-mono font-bold uppercase tracking-wider whitespace-nowrap ${
                          isPromoterCard
                            ? 'bg-amber-500/10 border border-amber-500/35 text-amber-300'
                            : 'bg-zinc-900 border border-zinc-800 text-rose-400'
                        }`}>
                          {resolvedTag}
                        </span>
                      );
                    })()}

                    {canDeleteThisPost && (
                      pendingDeletePostId === post.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteTimelinePost(post.id)}
                            className="px-2 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white text-[9px] font-mono font-bold uppercase cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeletePostId(null)}
                            className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[9px] font-mono uppercase cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeletePostId(post.id)}
                          className="p-1 text-zinc-600 hover:text-rose-400 hover:bg-zinc-900/80 rounded transition-colors cursor-pointer"
                          title="Delete post"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>

                {post.content && (
                  <p className="text-xs text-zinc-300 leading-relaxed my-2 whitespace-pre-wrap">
                    {post.content}
                  </p>
                )}

                {/* Event Embed Card */}
                {post.eventData && (
                  <div className="bg-[#0e0c07] rounded-xl border border-amber-500/60 overflow-hidden my-3 shadow-[0_0_20px_rgba(245,158,11,0.15)] font-mono">
                    <div className="p-3 bg-gradient-to-r from-amber-950/80 via-zinc-950 to-amber-950/40 border-b border-amber-900/40 flex items-center justify-between">
                      <span className="text-[10px] font-black text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-amber-400" /> {post.eventData.date} {post.eventData.time ? `• ${post.eventData.time}` : ''}
                      </span>
                      <span className="bg-amber-950 text-amber-300 border border-amber-500/40 text-[9px] font-bold px-2 py-0.5 rounded uppercase">
                        {post.eventData.cost || 'FREE'}
                      </span>
                    </div>

                    <div className="p-3.5 space-y-2">
                      <h4 className="text-sm font-extrabold text-white uppercase font-display">{post.eventData.title}</h4>
                      
                      <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs">
                        <div className="flex items-center gap-1.5 font-bold text-amber-300">
                          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>{post.eventData.locationName}</span>
                        </div>
                        {post.eventData.isSecretLocation ? (
                          <p className="text-[10px] text-red-400 mt-0.5 font-bold flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Secret Location — DM Host for details
                          </p>
                        ) : post.eventData.address ? (
                          <p className="text-[10px] text-zinc-400 mt-0.5">{post.eventData.address}</p>
                        ) : null}
                      </div>

                      {post.eventData.lineup && post.eventData.lineup.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {post.eventData.lineup.map((band: string, i: number) => (
                            <span key={`lineup-${post.id || 'p'}-${band}-${i}`} className="px-2 py-0.5 bg-zinc-900 border border-zinc-800 text-amber-200 text-[9px] rounded font-bold uppercase">
                              {band}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 flex items-center justify-between">
                        <span className="text-[10px] text-zinc-400 flex items-center gap-1">
                          <Users className="w-3 h-3 text-amber-400" /> {post.eventData.rsvpsCount || 1} Attending
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = !rsvpedEvents[post.id];
                            setRsvpedEvents(prev => ({ ...prev, [post.id]: nextVal }));
                            triggerNotification?.("🔥 RSVP Confirmed! You're on the list for this show.");
                            if (nextVal) {
                              try {
                                window.dispatchEvent(new CustomEvent('nexus_show_rsvped', {
                                  detail: { title: post.eventData?.title }
                                }));
                              } catch (_) {}
                            }
                          }}
                          className={`px-3 py-1 rounded-lg text-[9px] font-extrabold uppercase transition-all ${
                            rsvpedEvents[post.id]
                              ? 'bg-emerald-950 border border-emerald-500 text-emerald-300'
                              : 'bg-amber-500 hover:bg-amber-400 text-black'
                          }`}
                        >
                          {rsvpedEvents[post.id] ? "RSVP'D (GOING)" : "RSVP / I'M GOING"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Poll Embed Widget */}
                {post.pollData && (
                  <div className="my-2">
                    <PollWidget
                      post={post}
                      pollVote={pollVotes[post.id]}
                      onVote={(optId, poll) => {
                        handleVotePoll(post.id, optId, poll);
                        try {
                          window.dispatchEvent(new CustomEvent('nexus_poll_voted', { detail: { postId: post.id, optId } }));
                        } catch (_) {}
                      }}
                    />
                  </div>
                )}

                {/* Rich Song Embed Card */}
                {resolvedSongData && (
                  <SongEmbedCard
                    post={{ ...(post as any), authorName: (post as any).authorName || post.author?.name || profileName, songData: resolvedSongData }}
                    isPlaying={playingSongId === post.id}
                    progress={songProgress[post.id] || 0}
                    isMuted={Boolean(songVolumeMuted[post.id])}
                    onTogglePlay={(song) => {
                      const trackKey = `song:${post.id}`;
                      const streamUrl =
                        song?.audioUrl ||
                        song?.previewUrl ||
                        song?.streamUrl ||
                        (post as any)?.audioUrl ||
                        (post as any)?.audio_url ||
                        (post.media_url && isAudioUrl(post.media_url) ? post.media_url : undefined) ||
                        (post.mediaUrl && isAudioUrl(post.mediaUrl) ? post.mediaUrl : undefined);
                      const isCurrentlyPlaying = playingSongId === post.id;
                      if (!isCurrentlyPlaying) {
                        requestPauseSceneRadio('song_embed_play');
                        tapeAudioEngine.setMuted(Boolean(songVolumeMuted[post.id]));
                      }
                      tapeAudioEngine.togglePlay(trackKey, streamUrl);
                    }}
                    onSeek={(pct) => {
                      const trackKey = `song:${post.id}`;
                      const streamUrl =
                        resolvedSongData?.audioUrl ||
                        resolvedSongData?.previewUrl ||
                        resolvedSongData?.streamUrl ||
                        (post as any)?.audioUrl ||
                        (post as any)?.audio_url ||
                        (post.media_url && isAudioUrl(post.media_url) ? post.media_url : undefined);
                      requestPauseSceneRadio('song_embed_seek');
                      if (tapeAudioEngine.getState().playingTapeId !== trackKey) {
                        tapeAudioEngine.setMuted(Boolean(songVolumeMuted[post.id]));
                        tapeAudioEngine.play(trackKey, streamUrl);
                      }
                      tapeAudioEngine.seek(pct);
                      setSongProgress((prev) => ({ ...prev, [post.id]: pct }));
                    }}
                    onToggleMute={() => {
                      const nextMuted = !songVolumeMuted[post.id];
                      setSongVolumeMuted((prev) => ({ ...prev, [post.id]: nextMuted }));
                      if (tapeAudioEngine.getState().playingTapeId === `song:${post.id}`) {
                        tapeAudioEngine.setMuted(nextMuted);
                      }
                    }}
                    onOpenAlbumModal={(song) => openAlbumModalForSong(song)}
                  />
                )}

                {/* Rich Album Release Card */}
                {resolvedAlbumData && (
                  <AlbumEmbedCard
                    post={{ ...(post as any), albumData: resolvedAlbumData }}
                    onOpenAlbumModal={(album) => openAlbumModalForAlbum(album)}
                    onBuyFormat={handleBuyAlbumFormat}
                  />
                )}

                {/* Tape / Bootleg Embed Card */}
                {resolvedTapeData && (
                  <TapeEmbedCard
                    variant="profile"
                    post={{ ...(post as any), tapeData: resolvedTapeData }}
                    isPlaying={playingTapeId === post.id}
                    progress={tapeProgress[post.id] || 0}
                    onTogglePlay={() => {
                      const audioUrl = resolvedTapeData?.audioUrl || 
                        resolvedTapeData?.audio_url || 
                        resolvedTapeData?.audio ||
                        ((post as any)?.media_url && isAudioUrl((post as any).media_url) ? (post as any).media_url : undefined) ||
                        (post.mediaUrl && isAudioUrl(post.mediaUrl) ? post.mediaUrl : undefined);
                      tapeAudioEngine.togglePlay(post.id, audioUrl);
                      try {
                        window.dispatchEvent(new CustomEvent('nexus_tape_played', { detail: { title: resolvedTapeData?.title || 'Bootleg Tape' } }));
                      } catch (_) {}
                    }}
                    onSeek={(progress) => {
                      setTapeProgress((prev) => ({ ...prev, [post.id]: progress }));
                      if (playingTapeId === post.id) {
                        tapeAudioEngine.seek(progress);
                      }
                    }}
                    onStop={() => {
                      tapeAudioEngine.stop(post.id);
                      setTapeProgress((prev) => ({ ...prev, [post.id]: 0 }));
                    }}
                  />
                )}

                {/* Audio File Player */}
                {isAudio && post.media_url && !resolvedTapeData && !resolvedSongData && !resolvedAlbumData && (
                  <div className="my-3 p-3 bg-zinc-900/90 rounded-xl border border-zinc-800/80 flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-rose-400 text-[10px] font-mono font-bold tracking-wider uppercase">
                      <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                      <span>Audio Track</span>
                    </div>
                    <audio controls preload="none" src={post.media_url} className="w-full h-9 rounded-lg accent-rose-500" />
                  </div>
                )}

                {/* Video File Player */}
                {isVideo && post.media_url && (
                  <div className="my-3 rounded-xl overflow-hidden border border-zinc-800 bg-black">
                    <video controls preload="none" src={post.media_url} className="w-full max-h-80 object-contain" />
                  </div>
                )}

                {/* YouTube Video Player */}
                {isYt && ytId && (
                  <YouTubeEmbedCard youtubeId={ytId} />
                )}

                {/* Bandcamp Embed Player - compact version to fit within public profile card margins */}
                {isBandcamp && (
                  <div className="my-2.5 w-full max-w-full overflow-hidden">
                    <BandcampEmbedCard 
                      post={post}
                      compact={true}
                      variant="timeline"
                    />
                  </div>
                )}

                {/* Image Display with Error Handling & Click to Enlarge */}
                {hasImage && post.media_url && (
                  <div
                    className="mt-3 max-h-80 min-h-[140px] bg-zinc-900/80 rounded-xl overflow-hidden border border-zinc-800/90 cursor-pointer relative group/postImg flex items-center justify-center"
                    onClick={() => {
                      if (triggerPictureViewer) {
                        triggerPictureViewer({
                          photoId: post.id,
                          username: post.author?.name,
                          imageUrl: post.media_url,
                          title: 'Timeline Photo',
                          caption: post.content
                        });
                      }
                    }}
                  >
                    <img
                      src={post.media_url}
                      onError={() => handleImageError(post.id)}
                      className="w-full h-full object-cover max-h-80 opacity-90 group-hover/postImg:opacity-100 group-hover/postImg:scale-105 transition-all duration-300"
                      alt="Post Media"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover/postImg:opacity-100 transition-opacity flex items-end p-2.5">
                      <span className="text-[10px] font-mono text-white flex items-center gap-1.5 font-bold">
                        <ImageIcon className="w-3.5 h-3.5 text-rose-400" /> Click to enlarge
                      </span>
                    </div>
                  </div>
                )}

                {/* Connected Tour / Show Experience for Fan or Band Tour Posts */}
                {(() => {
                  const enrichedTourPost = resolveConnectedTourForPost(
                    {
                      ...post,
                      image_url: post.media_url || (post as any).image_url,
                      author: {
                        ...(post.author || {}),
                        name: post.author?.name || profileName,
                        handle:
                          post.author?.handle ||
                          selectedUserProfile?.handle ||
                          selectedUserProfile?.console_handle,
                      },
                    },
                    undefined,
                    selectedUserProfile
                  );
                  if (!enrichedTourPost?.tourData && !enrichedTourPost?.ticketData) {
                    return null;
                  }
                  const handleOpenConnectedEventPage = (eventData: any) => {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(
                        new CustomEvent('nexus_open_show_details', {
                          detail: {
                            ...eventData,
                            showId: eventData?.id,
                            title: eventData?.headliner,
                          },
                        })
                      );
                    }
                  };
                  return (
                    <div className="mt-3 space-y-2.5">
                      <GigProximityPill
                        post={enrichedTourPost}
                        userProfile={selectedUserProfile}
                        onOpenTicketModal={handleOpenConnectedEventPage}
                        onSelectTicketShow={handleOpenConnectedEventPage}
                      />
                      <TourEmbedCard
                        post={enrichedTourPost}
                        onOpenTicketModal={handleOpenConnectedEventPage}
                        onSelectTicketShow={handleOpenConnectedEventPage}
                      />
                    </div>
                  );
                })()}

                {/* Divider Line Under Media / Content */}
                <div className="border-t border-zinc-900/80 my-2.5" />

                {/* Reactions Summary Counter Row */}
                <div className="flex items-center justify-between text-xs font-mono text-zinc-400 mb-2">
                  <button
                    type="button"
                    onClick={() => setViewingReactionsPost(post)}
                    className="bg-zinc-950/90 border border-zinc-900 hover:border-zinc-700 hover:bg-zinc-900/90 px-3 py-1 rounded-full flex items-center gap-1.5 text-[11px] font-bold text-zinc-300 shadow-sm cursor-pointer transition-all active:scale-95 group"
                    title="Click to view all reactors"
                  >
                    <span className="flex items-center gap-1">
                      <span className="text-sm group-hover:scale-110 transition-transform">{activeReactionIcons.length > 0 ? activeReactionIcons.join('') : '🔥'}</span>
                      <span className="group-hover:text-white transition-colors">{totalReactions} reaction{totalReactions === 1 ? '' : 's'}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleComments(post.id)}
                    className="text-[11px] font-mono font-bold text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  >
                    {postCommentsList.length} Comment{postCommentsList.length === 1 ? '' : 's'}
                  </button>
                </div>

                {/* Action Ribbon: 3 Buttons (Reaction, Reply, Share) */}
                <div className="grid grid-cols-3 gap-2 relative">
                  {/* Hype Flame Floating Animation Effect */}
                  {hypeAnimations[post.id] && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-50 overflow-visible">
                      <div className="animate-ping absolute -top-8 text-5xl text-orange-500 drop-shadow-[0_0_15px_rgba(249,115,22,1)]">🔥</div>
                      <div className="animate-bounce absolute -top-12 text-6xl text-rose-500 drop-shadow-[0_0_20px_rgba(244,63,94,1)]" style={{ animationDuration: '0.4s' }}>🔥</div>
                    </div>
                  )}

                  {/* Reaction Options Popover */}
                  {reactionMenuOpenFor === post.id && (
                    <div className="absolute -top-14 left-0 z-50 bg-zinc-950/95 border border-zinc-700/90 rounded-2xl p-1.5 shadow-2xl flex items-center gap-1 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-md">
                      {REACTION_PALETTE.map((r, rIdx) => (
                        <button
                          key={`react-pal-${r.id}-${rIdx}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReaction(post.id, r.id);
                          }}
                          className="flex flex-col items-center justify-center p-1.5 px-2 rounded-xl hover:bg-zinc-800 transition-all hover:scale-110 cursor-pointer group/btn"
                          title={r.label}
                        >
                          <span className="text-base leading-none">{r.emoji}</span>
                          <span className="text-[9px] font-mono font-extrabold text-zinc-400 group-hover/btn:text-white mt-0.5 uppercase tracking-wider">{r.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Button 1: Reaction Button matching Feed Palette & Logic */}
                  <button
                    type="button"
                    onMouseDown={() => startLongPress(post.id)}
                    onMouseUp={cancelLongPress}
                    onMouseLeave={cancelLongPress}
                    onTouchStart={() => startLongPress(post.id)}
                    onTouchEnd={cancelLongPress}
                    onClick={() => {
                      if (isLongPressRef.current) {
                        isLongPressRef.current = false;
                        return;
                      }
                      if (reactionMenuOpenFor === post.id) {
                        setReactionMenuOpenFor(null);
                        return;
                      }
                      handleReaction(post.id, activePaletteItem?.id || defaultReactionId);
                    }}
                    className={`w-full py-2 px-3 rounded-xl border text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer group select-none ${
                      hasUserReacted
                        ? 'bg-rose-950/60 border-rose-600 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.2)]'
                        : 'bg-zinc-900/90 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                    }`}
                    title="Tap to react • Hold for all reactions"
                  >
                    {activePaletteItem ? (
                      <>
                        <span className="text-sm leading-none">{activePaletteItem.emoji}</span>
                        <span>{activePaletteItem.label}</span>
                      </>
                    ) : post.tag === 'SONG SHARE' ? (
                      <>
                        <span className="text-sm leading-none">🔨</span>
                        <span>Brutal</span>
                      </>
                    ) : post.tag === 'ALBUM RELEASE' ? (
                      <>
                        <span className="text-sm leading-none">🔥</span>
                        <span>Hype</span>
                      </>
                    ) : (
                      <>
                        <span className="text-sm leading-none">🔥</span>
                        <span>Flame</span>
                      </>
                    )}
                  </button>

                  {/* Button 2: Comment / Reply Button */}
                  <button
                    type="button"
                    onClick={() => toggleComments(post.id)}
                    className={`py-2 px-3 rounded-xl border text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      expandedComments[post.id]
                        ? 'bg-cyan-950/60 border-cyan-600 text-cyan-300 shadow-[0_0_10px_rgba(6,182,212,0.2)]'
                        : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </button>

                  {/* Button 3: Share Button */}
                  <button
                    type="button"
                    onClick={() => handleShare(post)}
                    className={`py-2 px-3 rounded-xl border text-xs font-mono font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer relative ${
                      copiedPostId === post.id
                        ? 'bg-purple-950/60 border-purple-500 text-purple-300 shadow-[0_0_10px_rgba(168,85,247,0.3)]'
                        : 'bg-zinc-900/90 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {copiedPostId === post.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Collapsed Comment Display (Image 2 Style): Renders top comment directly with simple text link to open all comments */}
                {!expandedComments[post.id] && postCommentsList.length > 0 && (() => {
                  const firstComment = postCommentsList.filter(c => !c.parent_comment_id)[0] || postCommentsList[0];
                  const firstCommentAvatar = resolveCommentAvatar(firstComment, activeUserProfile, activeUserId, currentUserName);
                  const firstCommentAuthor = resolveCommentAuthorName(firstComment, activeUserProfile, activeUserId, currentUserName);

                  return (
                    <div className="mt-2.5 space-y-1.5">
                      {/* Top Comment Bubble Card */}
                      <div className="bg-[#1c1e24] border border-zinc-800/80 rounded-2xl p-3 px-3.5 shadow-sm flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-xs text-white overflow-hidden shrink-0 border border-zinc-700/80 mt-0.5 shadow-sm">
                          <img
                            src={firstCommentAvatar}
                            className="w-full h-full object-cover"
                            alt={firstCommentAuthor}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.target as HTMLElement).setAttribute('src', firstCommentAuthor.toLowerCase().includes('miguel') ? MIGUEL_DEFAULT_AVATAR : DEFAULT_PERSONAL_AVATAR);
                            }}
                          />
                        </div>
                        <div className="flex-1 min-w-0 text-xs font-sans">
                          <span className="font-bold text-rose-400 mr-2">{firstCommentAuthor}:</span>
                          <span className="text-zinc-200 leading-relaxed break-words">{firstComment.text || firstComment.content}</span>
                        </div>
                      </div>

                      {/* Simple Text Link to Open All Comments */}
                      <div 
                        onClick={() => toggleComments(post.id)}
                        className="flex items-center justify-between pt-1 text-[11px] font-mono cursor-pointer group/link px-1"
                      >
                        <span className="text-zinc-500 group-hover/link:text-rose-400 transition-colors uppercase font-bold tracking-wider">
                          CLICK TO VIEW ALL ({postCommentsList.length} COMMENT{postCommentsList.length > 1 ? 's' : ''})
                        </span>
                        <span className="text-zinc-600 text-[10px]">
                          {formatPostTimestamp(firstComment.created_at || firstComment.time, firstComment.time)}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Expanded Comments Thread & Input Drawer */}
                {expandedComments[post.id] && (
                  <div className="mt-3 space-y-3 bg-zinc-950/70 p-3 rounded-2xl border border-zinc-800/80 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {postCommentsList.length === 0 ? (
                        <p className="text-[11px] font-mono text-zinc-500 italic py-2">No comments yet. Be the first to reply.</p>
                      ) : (
                        postCommentsList
                          .filter(c => !c.parent_comment_id)
                          .map((comment, cIdx) => {
                            const replies = postCommentsList.filter(r => r.parent_comment_id === comment.id);
                            const commentText = String(comment.text || comment.content || '').toLowerCase();
                            const isGlenBentonComment = commentText.includes('glen benton') || commentText.includes("that's life, but now you get be");
                            const isCommentAuthor = Boolean(
                              isGlenBentonComment ||
                              (activeUserId && (comment.user_id === activeUserId || comment.userId === activeUserId)) ||
                              (comment.username && currentUserName && comment.username.toLowerCase() === currentUserName.toLowerCase()) ||
                              (comment.author && currentUserName && comment.author.toLowerCase() === currentUserName.toLowerCase())
                            );
                            const topCommentAvatar = resolveCommentAvatar(comment, activeUserProfile, activeUserId, currentUserName);
                            const topCommentAuthor = resolveCommentAuthorName(comment, activeUserProfile, activeUserId, currentUserName);
                            const commentRx = commentReactionsState[comment.id] || { counts: { flame: 0, horns: 0, like: 0 }, user: { flame: false, horns: false, like: false } };

                            return (
                              <div key={comment.id ? `comm-${comment.id}-${cIdx}` : `comm-${cIdx}`} className="space-y-1.5 group/comm">
                                {/* Top-Level Comment Row */}
                                <div className="flex items-start gap-2.5">
                                  {/* Avatar */}
                                  <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-xs text-white overflow-hidden shrink-0 border border-zinc-700/80 mt-0.5 shadow-sm">
                                    <img
                                      src={topCommentAvatar}
                                      className="w-full h-full object-cover"
                                      alt={topCommentAuthor}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        (e.target as HTMLElement).setAttribute('src', isCommentAuthor || topCommentAuthor.toLowerCase().includes('miguel') ? MIGUEL_DEFAULT_AVATAR : DEFAULT_PERSONAL_AVATAR);
                                      }}
                                    />
                                  </div>

                                  {/* Right Column: Facebook Bubble + Action Bar */}
                                  <div className="flex-1 min-w-0">
                                    {/* Facebook Comment Bubble */}
                                    <div className="bg-[#1c1e24] border border-zinc-800/80 rounded-2xl px-3.5 py-2 shadow-sm inline-block max-w-full">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-xs text-white hover:underline cursor-pointer">
                                          {topCommentAuthor}
                                        </span>
                                        {comment.edited && <span className="text-[9px] text-zinc-500 italic font-mono">(edited)</span>}
                                      </div>

                                      {/* Inline Edit or Comment Text */}
                                      {editingCommentId === comment.id ? (
                                        <div className="space-y-2 pt-1">
                                          <input
                                            type="text"
                                            value={editingCommentText}
                                            onChange={(e) => setEditingCommentText(e.target.value)}
                                            className="w-full bg-zinc-950 border border-rose-500/80 rounded-xl px-2.5 py-1 text-xs text-white focus:outline-none font-sans"
                                            autoFocus
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') handleCommentEditSave(post.id, comment.id);
                                              if (e.key === 'Escape') handleCommentEditCancel();
                                            }}
                                          />
                                          <div className="flex items-center justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={handleCommentEditCancel}
                                              className="px-2 py-0.5 text-[10px] font-mono rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors cursor-pointer"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleCommentEditSave(post.id, comment.id)}
                                              disabled={!editingCommentText.trim()}
                                              className="px-2.5 py-0.5 text-[10px] font-mono font-bold rounded bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1"
                                            >
                                              <Check className="w-2.5 h-2.5" />
                                              Save
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                      <>
                                        {Boolean(comment.text || comment.content) && (
                                          <p className="text-xs text-zinc-200 font-sans leading-relaxed mt-0.5 break-words whitespace-pre-wrap">
                                            {comment.text || comment.content}
                                          </p>
                                        )}
                                        {Boolean(comment.mediaUrl || comment.media_url || comment.image || comment.gif) && (
                                          <div className="mt-2 rounded-xl overflow-hidden border border-zinc-700/60 max-h-56 bg-black/40">
                                            <img
                                              src={comment.mediaUrl || comment.media_url || comment.image || comment.gif}
                                              alt="Comment attachment"
                                              className="w-full max-h-56 object-cover cursor-pointer hover:opacity-95 transition-opacity"
                                            />
                                          </div>
                                        )}
                                      </>
                                      )}
                                    </div>

                                    {/* Action Bar Underneath Bubble */}
                                    <div className="flex items-center gap-3 text-[11px] font-mono font-bold text-zinc-400 pl-2.5 mt-1 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() => setReplyingTo(prev => ({
                                          ...prev,
                                          [post.id]: { commentId: comment.id, username: topCommentAuthor }
                                        }))}
                                        className="hover:text-white hover:underline cursor-pointer flex items-center gap-1"
                                      >
                                        <span>Reply</span>
                                      </button>

                                      {/* Basic Reactions */}
                                      <div className="flex items-center gap-1 border-l border-zinc-800 pl-2 my-0.5">
                                        <button
                                          type="button"
                                          onClick={() => handleToggleCommentReaction(comment.id, 'flame')}
                                          className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                            commentRx.user.flame ? 'bg-amber-950/80 border border-amber-500/80 text-amber-300 font-bold' : 'text-zinc-500 hover:text-amber-400'
                                          }`}
                                          title="Flame reaction"
                                        >
                                          <span className="text-[10px]">🔥</span>
                                          {commentRx.counts.flame > 0 && <span className="text-[9px] font-mono">{commentRx.counts.flame}</span>}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleCommentReaction(comment.id, 'horns')}
                                          className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                            commentRx.user.horns ? 'bg-rose-950/80 border border-rose-500/80 text-rose-300 font-bold' : 'text-zinc-500 hover:text-rose-400'
                                          }`}
                                          title="Horns reaction"
                                        >
                                          <span className="text-[10px]">🤘</span>
                                          {commentRx.counts.horns > 0 && <span className="text-[9px] font-mono">{commentRx.counts.horns}</span>}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleCommentReaction(comment.id, 'like')}
                                          className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                            commentRx.user.like ? 'bg-blue-950/80 border border-blue-500/80 text-blue-300 font-bold' : 'text-zinc-500 hover:text-blue-400'
                                          }`}
                                          title="Like reaction"
                                        >
                                          <span className="text-[10px]">👍</span>
                                          {commentRx.counts.like > 0 && <span className="text-[9px] font-mono">{commentRx.counts.like}</span>}
                                        </button>
                                      </div>

                                      {isCommentAuthor && (
                                        <button
                                          type="button"
                                          onClick={() => handleCommentEditStart(comment.id, comment.text || comment.content || '')}
                                          className="text-zinc-500 hover:text-amber-400 transition-colors cursor-pointer flex items-center gap-0.5"
                                          title="Edit comment"
                                        >
                                          <Pencil className="w-3 h-3" />
                                          <span className="text-[10px]">Edit</span>
                                        </button>
                                      )}

                                      {isCommentAuthor && (
                                        <button
                                          type="button"
                                          onClick={() => handleCommentDelete(post.id, comment.id)}
                                          className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer flex items-center gap-0.5"
                                          title="Delete comment"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                          <span className="text-[10px]">Delete</span>
                                        </button>
                                      )}

                                      <span className="text-[10px] text-zinc-500 font-normal">
                                        {formatPostTimestamp(comment.created_at || comment.time, comment.time)}
                                      </span>
                                    </div>

                                    {/* Threaded Replies */}
                                    {replies.length > 0 && (
                                      <div className="ml-3 sm:ml-5 pl-3 border-l-2 border-zinc-800/80 space-y-2.5 mt-2.5 relative">
                                        {replies.map((reply, rIdx) => {
                                          const isReplyAuthor = Boolean(
                                            (activeUserId && (reply.user_id === activeUserId || reply.userId === activeUserId)) ||
                                            (reply.username && currentUserName && reply.username.toLowerCase() === currentUserName.toLowerCase()) ||
                                            (reply.author && currentUserName && reply.author.toLowerCase() === currentUserName.toLowerCase())
                                          );
                                          const replyAvatarUrl = resolveCommentAvatar(reply, activeUserProfile, activeUserId, currentUserName);
                                          const replyAuthorName = resolveCommentAuthorName(reply, activeUserProfile, activeUserId, currentUserName);
                                          const replyRx = commentReactionsState[reply.id] || { counts: { flame: 0, horns: 0, like: 0 }, user: { flame: false, horns: false, like: false } };

                                          return (
                                            <div key={reply.id ? `reply-${reply.id}-${rIdx}` : `reply-${cIdx}-${rIdx}`} className="flex items-start gap-2 group/rep">
                                              {/* Reply Avatar */}
                                              <div className="w-7 h-7 rounded-full bg-zinc-800 flex items-center justify-center font-bold text-[10px] text-white overflow-hidden shrink-0 border border-zinc-700/80 mt-0.5 shadow-sm">
                                                <img
                                                  src={replyAvatarUrl}
                                                  className="w-full h-full object-cover"
                                                  alt={replyAuthorName}
                                                  onError={(e) => {
                                                    (e.target as HTMLElement).setAttribute('src', DEFAULT_PERSONAL_AVATAR);
                                                  }}
                                                />
                                              </div>

                                              {/* Reply Bubble & Action Bar */}
                                              <div className="flex-1 min-w-0">
                                                <div className="bg-[#181a20] border border-zinc-800/70 rounded-2xl px-3 py-1.5 shadow-sm inline-block max-w-full">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-bold text-xs text-rose-300 hover:underline cursor-pointer">
                                                      {replyAuthorName}
                                                    </span>
                                                    {reply.edited && <span className="text-[9px] text-zinc-500 italic font-mono">(edited)</span>}
                                                  </div>

                                                  {/* Inline Edit or Reply Content */}
                                                  {editingCommentId === reply.id ? (
                                                    <div className="space-y-1.5 pt-1">
                                                      <input
                                                        type="text"
                                                        value={editingCommentText}
                                                        onChange={(e) => setEditingCommentText(e.target.value)}
                                                        className="w-full bg-zinc-950 border border-rose-500/80 rounded-xl px-2.5 py-1 text-xs text-white focus:outline-none font-sans"
                                                        autoFocus
                                                        onKeyDown={(e) => {
                                                          if (e.key === 'Enter') handleCommentEditSave(post.id, reply.id);
                                                          if (e.key === 'Escape') handleCommentEditCancel();
                                                        }}
                                                      />
                                                      <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                          type="button"
                                                          onClick={handleCommentEditCancel}
                                                          className="px-2 py-0.5 text-[10px] font-mono rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors cursor-pointer"
                                                        >
                                                          Cancel
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => handleCommentEditSave(post.id, reply.id)}
                                                          disabled={!editingCommentText.trim()}
                                                          className="px-2.5 py-0.5 text-[10px] font-mono font-bold rounded bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1"
                                                        >
                                                          <Check className="w-2.5 h-2.5" />
                                                          Save
                                                        </button>
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <>
                                                      {Boolean(reply.text || reply.content) && (
                                                        <p className="text-xs text-zinc-200 font-sans leading-relaxed mt-0.5 break-words whitespace-pre-wrap">
                                                          {reply.text || reply.content}
                                                        </p>
                                                      )}
                                                      {Boolean(reply.mediaUrl || reply.media_url || reply.image || reply.gif) && (
                                                        <div className="mt-2 rounded-xl overflow-hidden border border-zinc-700/60 max-h-52 bg-black/40">
                                                          <img
                                                            src={reply.mediaUrl || reply.media_url || reply.image || reply.gif}
                                                            alt="Reply attachment"
                                                            className="w-full max-h-52 object-cover cursor-pointer hover:opacity-95 transition-opacity"
                                                          />
                                                        </div>
                                                      )}
                                                    </>
                                                  )}
                                                </div>

                                                {/* Reply Action Bar */}
                                                <div className="flex items-center gap-2.5 text-[10px] font-mono font-bold text-zinc-400 pl-2 mt-1 flex-wrap">
                                                  {/* Basic Reactions */}
                                                  <div className="flex items-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={() => handleToggleCommentReaction(reply.id, 'flame')}
                                                      className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                                        replyRx.user.flame ? 'bg-amber-950/80 border border-amber-500/80 text-amber-300 font-bold' : 'text-zinc-500 hover:text-amber-400'
                                                      }`}
                                                      title="Flame reaction"
                                                    >
                                                      <span className="text-[10px]">🔥</span>
                                                      {replyRx.counts.flame > 0 && <span className="text-[9px] font-mono">{replyRx.counts.flame}</span>}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleToggleCommentReaction(reply.id, 'horns')}
                                                      className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                                        replyRx.user.horns ? 'bg-rose-950/80 border border-rose-500/80 text-rose-300 font-bold' : 'text-zinc-500 hover:text-rose-400'
                                                      }`}
                                                      title="Horns reaction"
                                                    >
                                                      <span className="text-[10px]">🤘</span>
                                                      {replyRx.counts.horns > 0 && <span className="text-[9px] font-mono">{replyRx.counts.horns}</span>}
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleToggleCommentReaction(reply.id, 'like')}
                                                      className={`px-1 py-0.5 rounded flex items-center gap-0.5 transition-all cursor-pointer ${
                                                        replyRx.user.like ? 'bg-blue-950/80 border border-blue-500/80 text-blue-300 font-bold' : 'text-zinc-500 hover:text-blue-400'
                                                      }`}
                                                      title="Like reaction"
                                                    >
                                                      <span className="text-[10px]">👍</span>
                                                      {replyRx.counts.like > 0 && <span className="text-[9px] font-mono">{replyRx.counts.like}</span>}
                                                    </button>
                                                  </div>
                                                  {isReplyAuthor && (
                                                    <button
                                                      type="button"
                                                      onClick={() => handleCommentEditStart(reply.id, reply.text || reply.content || '')}
                                                      className="text-zinc-500 hover:text-amber-400 transition-colors cursor-pointer flex items-center gap-0.5"
                                                      title="Edit reply"
                                                    >
                                                      <Pencil className="w-2.5 h-2.5" />
                                                      <span>Edit</span>
                                                    </button>
                                                  )}

                                                  {isReplyAuthor && (
                                                    <button
                                                      type="button"
                                                      onClick={() => handleCommentDelete(post.id, reply.id)}
                                                      className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer flex items-center gap-0.5"
                                                      title="Delete reply"
                                                    >
                                                      <Trash2 className="w-2.5 h-2.5" />
                                                      <span>Delete</span>
                                                    </button>
                                                  )}

                                                  <span className="text-[10px] text-zinc-500 font-normal">
                                                    {formatPostTimestamp(reply.created_at || reply.time, reply.time)}
                                                  </span>
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                      )}
                    </div>

                    {/* Active Reply Banner */}
                    {replyingTo[post.id] && (
                      <div className="flex items-center justify-between bg-rose-950/40 border border-rose-800/40 rounded-lg px-2.5 py-1 text-[11px] font-mono text-rose-300">
                        <span>Replying to <strong>@{replyingTo[post.id]?.username}</strong></span>
                        <button
                          type="button"
                          onClick={() => setReplyingTo(prev => ({ ...prev, [post.id]: null }))}
                          className="hover:text-white cursor-pointer ml-2 text-zinc-400 hover:text-zinc-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Attached Media Preview */}
                    {attachedCommentMedia[post.id] && (
                      <div className="relative inline-block my-1.5 p-1 bg-[#1c1e24] border border-zinc-700/80 rounded-xl">
                        <img
                          src={attachedCommentMedia[post.id]!.url}
                          alt="Attachment Preview"
                          className="h-20 max-w-xs object-cover rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => setAttachedCommentMedia(prev => ({ ...prev, [post.id]: null }))}
                          className="absolute -top-2 -right-2 bg-rose-600 hover:bg-rose-500 text-white p-1 rounded-full shadow-md cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {/* Add Comment Input Form */}
                    <form onSubmit={(e) => handleCommentSubmit(post.id, e)} className="flex items-center gap-2 pt-1">
                      <div className="flex-1 flex items-center bg-zinc-900 border border-zinc-800 rounded-xl px-2 py-1 focus-within:border-rose-500/60 transition-colors">
                        <input
                          type="text"
                          placeholder={replyingTo[post.id] ? `Reply to @${replyingTo[post.id]?.username}...` : "Write a comment..."}
                          value={commentDrafts[post.id] || ''}
                          onChange={(e) => setCommentDrafts(prev => ({ ...prev, [post.id]: e.target.value }))}
                          className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-600 focus:outline-none font-sans px-1"
                        />

                        {/* Media Picker: Image, Emoji, GIF */}
                        <CommentMediaPicker
                          attachedMedia={attachedCommentMedia[post.id] || null}
                          onSelectMedia={(url, type) => setAttachedCommentMedia(prev => ({ ...prev, [post.id]: { url, type } }))}
                          onClearMedia={() => setAttachedCommentMedia(prev => ({ ...prev, [post.id]: null }))}
                          onInsertEmoji={(emoji) => setCommentDrafts(prev => ({ ...prev, [post.id]: (prev[post.id] || '') + emoji }))}
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={!(commentDrafts[post.id] || '').trim() && !attachedCommentMedia[post.id]?.url}
                        className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center justify-center shrink-0"
                        title="Send comment"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-12 px-4 bg-zinc-950/40 border border-zinc-900/60 rounded-xl w-full font-mono">
          <Sparkles className="w-6 h-6 text-zinc-700 mx-auto mb-2" />
          <p className="text-xs text-zinc-400 font-bold uppercase tracking-wider mb-1">
            NO TIMELINE POSTS FOUND
          </p>
          <p className="text-[10px] text-zinc-600">
            {isYou || selectedUserProfile?.isYou
              ? "Use the composer above to publish your first update."
              : "No timeline posts or updates have been published yet."}
          </p>
        </div>
      )}

      {/* Global Reaction Details Popover Modal */}
      {viewingReactionsPost && (
        <InlineReactionsModal
          viewingReactionsPost={viewingReactionsPost}
          setViewingReactionsPost={setViewingReactionsPost}
          userProfile={selectedUserProfile}
        />
      )}

      {/* Full Album Tracklist & Formats Modal */}
      {activeAlbumModal && (
        <FullAlbumModal
          album={activeAlbumModal}
          onClose={() => setActiveAlbumModal(null)}
          onBuyFormat={handleBuyAlbumFormat}
        />
      )}
    </div>
  );
};

export default TimelineTab;