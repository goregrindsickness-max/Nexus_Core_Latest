import React from 'react';

export interface FeedComment {
  id: string;
  post_id?: string;
  user_id?: string;
  parent_comment_id?: string | null;
  username: string;
  text: string;
  time: string;
  created_at?: string;
  mediaUrl?: string | null;
  media_url?: string | null;
  mediaType?: string;
  avatar?: string;
  userAvatar?: string;
  band_id?: string | null;
  workspace_type?: string | null;
}

export interface SongEmbedData {
  band: string;
  title: string;
  album: string;
  duration?: string;
  coverArt?: string;
  audioUrl?: string;
  previewUrl?: string;
  streamUrl?: string;
  audioSourceType?: 'vault' | 'itunes_preview' | 'external' | string;
  isPreview?: boolean;
  releaseYear?: string;
  tracks?: AlbumEmbedTrack[];
}

export interface AlbumEmbedTrack {
  title: string;
  duration: string;
}

export interface AlbumEmbedData {
  band: string;
  albumName: string;
  releaseYear?: string;
  coverUrl?: string;
  tracks?: AlbumEmbedTrack[];
  purchaseLinks?: { format: string; price: string }[];
}

export interface PollOption {
  id: string;
  text: string;
  votes: number;
}

export interface PollEmbedData {
  pollId?: string;
  question: string;
  variant?: string;
  options: PollOption[];
  totalVotes?: number;
  isTimed?: boolean;
  expiresAt?: string;
  userVotedOptionIndex?: number;
  userVotedOptionId?: string;
}

export interface TapeEmbedData {
  title: string;
  band: string;
  duration: string;
  date?: string;
  audioUrl?: string;
  audio_url?: string;
  audio?: string;
  coverUrl?: string;
}

export interface TourEmbedData {
  tourName: string;
  dates: {
    date: string;
    city: string;
    venue: string;
    ticketStatus: 'available' | 'soon' | 'sold_out';
    priceRange?: string;
    doorTime?: string;
    showId?: string;
  }[];
}

export interface ClassifiedPostData {
  listingId?: string;
  listingType?: 'gear' | 'classifieds' | string;
  title?: string;
  price?: number;
  condition?: string;
  brand?: string;
  year?: string;
  location?: string;
  description?: string;
  image?: string;
  seller?: string;
  contactHint?: string;
}

export interface FeedPost {
  id: string;
  type?: string;
  timestamp: string;
  created_at?: string;
  timeAgo?: string;
  authorId: string;
  authorName: string;
  authorHandle?: string;
  username?: string;
  handle?: string;
  custom_slug?: string;
  legalName?: string;
  realName?: string;
  authorAvatar?: string;
  authorRole?: string;
  location?: string;
  venue?: string;
  isVerified?: boolean;
  message: string;
  image_url?: string;
  image?: string;
  mediaUrl?: string;
  media_url?: string;
  images?: string[];
  youtubeId?: string;
  youtube_id?: string;
  bandcampUrl?: string;
  bandcamp_url?: string;
  bandcampData?: any;
  bandcamp_data?: any;
  tagged_item?: string;
  tag?: string;
  category?: string;
  is_pinned?: boolean;
  isBoosted?: boolean;
  boostGlowColor?: 'blue' | 'purple' | string;
  boostType?: string;
  band_id?: string | null;
  workspace_type?: string | null;
  songData?: SongEmbedData;
  song_data?: SongEmbedData;
  attached_song?: SongEmbedData;
  albumData?: AlbumEmbedData;
  album_data?: AlbumEmbedData;
  pollData?: PollEmbedData;
  tapeData?: TapeEmbedData;
  tape_data?: TapeEmbedData;
  tourData?: TourEmbedData;
  ticketData?: {
    headliner?: string;
    venue: string;
    date: string;
    doorTime: string;
    priceRange: string;
    ticketUrl?: string;
    external_ticket_url?: string;
  };
  merchData?: {
    name: string;
    price: number;
    thumbnail: string;
    images?: string[];
    sizes: string[];
    isTimed?: boolean;
    durationHours?: number;
    discount?: number;
    expiresAt?: string;
    stock?: number;
    totalStock?: number;
    isUnlimited?: boolean;
    description?: string;
    allowNegotiation?: boolean;
    condition?: string;
    category?: string;
  };
  classifiedData?: ClassifiedPostData;
  classified_data?: ClassifiedPostData;
  eventData?: any;
  isVipExclusive?: boolean;
  requiredTier?: string;
  vipDiscountPct?: number;
  likes_count: number;
  user_liked?: boolean;
  reactions?: { 
    heart?: number; 
    flame?: number; 
    rocket?: number; 
    thumbs?: number; 
    heavy?: number; 
    hype?: number;
    skull?: number;
    horns?: number;
    respect?: number;
    crushed?: number;
    brutal?: number;
    like?: number;
    [key: string]: number | undefined;
  };
  user_reactions?: Record<string, boolean>;
  comments?: FeedComment[];
  birthday_month?: number | null;
  birthday_day?: number | null;
  show_birthday_shoutout?: boolean;
  author?: any;
}

export interface TimelineFeedProps {
  posts: FeedPost[];
  currentUserId?: string;
  currentUserName?: string;
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  onToggleLike: (postId: string) => void;
  onEmojiReact: (postId: string, reactionType: string) => void;
  onAddComment: (postId: string, commentText: string, parentCommentId?: string | null, mediaUrl?: string | null) => void;
  onTogglePin?: (postId: string) => void;
  onEditPost?: (postId: string, newText: string, newImages?: string[]) => void;
  onDeletePost?: (postId: string) => void;
  onOpenProfile?: (authorId: string, authorName: string) => void;
  onPlaySong?: (song: SongEmbedData) => void;
  onAddToCart?: (item: { title: string; bandName: string; price: number; format: string }) => void;
  onShareToTimeline?: (post: FeedPost) => void;
  onVotePoll?: (postId: string, optionId: string) => void;
  onOpenTicketModal?: (ticketData: any) => void;
  onOpenMerchModal?: (merchData: any) => void;
  onTriggerNotification?: (msg: string) => void;
  discoverProfiles?: any[];
  allProfiles?: any[];
  bands?: any[];
  onFollowProfile?: (profile: any, action?: 'follow' | 'unfollow') => void;
  onNavigateToForum?: (threadId?: string) => void;
  onReportThread?: (thread: any, reason: string) => void;
  onReportPost?: (post: FeedPost, reason: string) => void;
  onHidePost?: (postId: string) => void;
  onMuteAuthor?: (authorId: string, authorName: string) => void;
  bookmarkedPostIds?: string[];
  onToggleBookmark?: (postId: string) => void;
  loadMoreFeedPosts?: () => Promise<void> | void;
  hasMoreFeed?: boolean;
  isLoadingMoreFeed?: boolean;
  highlightedPostId?: string | null;
}

export const REACTION_PALETTE = [
  { id: 'likes', emoji: '👍', label: 'Like', color: 'text-sky-400' },
  { id: 'horns', emoji: '🤘', label: 'Horns', color: 'text-rose-400' },
  { id: 'hype', emoji: '🔥', label: 'Hype', color: 'text-amber-500' },
  { id: 'brutal', emoji: '🔨', label: 'Brutal', color: 'text-red-500' },
  { id: 'respect', emoji: '👊', label: 'Respect', color: 'text-emerald-400' },
  { id: 'crushed', emoji: '⚓', label: 'Crushed', color: 'text-zinc-400' },
];

export const ANALEPSY_QUIESCENCE_TRACKS = [
  { title: 'Locus of Dawning', duration: '3:45' },
  { title: 'Impending Subversion', duration: '4:12' },
  { title: 'Elapsing Permanence (feat. Wilson Ng)', duration: '3:58' },
  { title: 'Accretion Collision', duration: '3:34' },
  { title: 'Stretched and Devoured (feat. Angel Ochoa)', duration: '4:21' },
  { title: 'Converse Condition', duration: '3:15' },
  { title: 'Fractured Continuum', duration: '3:48' },
  { title: 'Spasmodic Dissonance (feat. Ricky Myers)', duration: '4:05' },
  { title: 'Edge of Chaos', duration: '3:52' },
  { title: 'Quiescence', duration: '4:40' }
];
