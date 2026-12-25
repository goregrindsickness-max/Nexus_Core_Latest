import { ClipPinnedAttachmentInput } from '../modals/UploadClipModal';

export interface ClipItem {
  id: any;
  creator: string;
  role: string;
  avatar: string;
  caption: string;
  title?: string;
  videoUrl: string;
  video_url?: string;
  likes: number;
  likes_count?: number;
  comments: number;
  comments_count?: number;
  shares: number;
  shares_count?: number;
  reposts: number;
  views: number;
  views_count?: number;
  audio: string;
  hasLiked: boolean;
  isBookmarked?: boolean;
  thumbnailUrl?: string;
  thumbnail_url?: string;
  created_at?: string;
  user_id?: string;
  profile_id?: string;
  band_id?: string | null;
  workspace_type?: string | null;
  isFollowed?: boolean;
  bandName?: string;
  band_name?: string;
  songTitle?: string;
  song_title?: string;
  tags?: string[];
  trimStartSec?: number;
  trimEndSec?: number;
  breakdownDropSec?: number;
  pinnedAttachment?: ClipPinnedAttachmentInput;
  comments_list?: ClipCommentItem[];
  liked_by?: string[];
}

export interface ClipCommentItem {
  id: string;
  author: string;
  avatar?: string;
  text: string;
  time: string;
  videoTimestampSec?: number | null;
  likes?: number;
}

export const CLIP_COMMENTS_STORAGE_KEY = 'nexus_clip_comments_v1';
export const BOOKMARKED_CLIPS_STORAGE_KEY = 'nexus_bookmarked_clips_v1';
export const CLIP_RSVPS_STORAGE_KEY = 'nexus_clip_rsvps_v1';

export function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function isBrokenOrDeadAvatarUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.includes('5403162d-1947-43aa-b5f6-38a1bd2a1b80')) return true;
  return false;
}

export function getCreatorInitials(name?: string): string {
  const clean = String(name || 'Band').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || 'NX';
}

export const DEFAULT_COMMENTS: Record<string, ClipCommentItem[]> = {
  c1: [
    {
      id: 'cc1',
      author: 'DeathMetalFan99',
      text: 'That blast beat transition is unreal!',
      time: '10m ago',
      videoTimestampSec: 6,
    },
    {
      id: 'cc2',
      author: 'SlamLord',
      text: 'Heavy as hell! Breakdown hits like a freight train 🔥',
      time: '5m ago',
      videoTimestampSec: 8,
    },
  ],
};

export function buildDefaultClips(bandPlaceholderSvg: string): ClipItem[] {
  return [
    {
      id: 'c1',
      creator: 'Cranial Impalement',
      role: '💀 Band',
      avatar: 'https://i.ytimg.com/vi/Vrrr4B029Q8/hqdefault.jpg',
      caption:
        'Cranial Impalement ASOC / Age of Terror live execution in full force! 🥁 #CranialImpalement #DeathMetal',
      videoUrl: 'https://www.youtube.com/watch?v=Vrrr4B029Q8',
      likes: 1420,
      comments: 89,
      shares: 210,
      reposts: 45,
      views: 8900,
      audio: 'Cranial Impalement - Age of Terror (Live)',
      bandName: 'Cranial Impalement',
      songTitle: 'Age of Terror (Live)',
      tags: ['DEATH METAL', 'LIVE', 'SLAM'],
      breakdownDropSec: 8,
      pinnedAttachment: {
        type: 'show',
        id: 'show_cranial_1',
        title: 'Age of Terror Live Assault',
        subtitle: 'The Regent, Los Angeles • Doors 7:30 PM',
        price: '$25',
        ctaLabel: 'RSVP / Tickets',
      },
      hasLiked: false,
      isFollowed: false,
    },
    {
      id: 'c2',
      creator: 'Devourment',
      role: '💀 Band',
      avatar: bandPlaceholderSvg,
      caption: 'Official performance cut! Slamming technical death metal execution. 🔥 #Devourment #Slam',
      videoUrl: 'https://www.youtube.com/watch?v=jQ26iMGJbW4',
      likes: 1850,
      comments: 94,
      shares: 280,
      reposts: 64,
      views: 12400,
      audio: 'Devourment - Pious Impiety',
      bandName: 'Devourment',
      songTitle: 'Pious Impiety',
      tags: ['SLAM', 'BRUTAL DEATH', 'LIVE'],
      breakdownDropSec: 12,
      pinnedAttachment: {
        type: 'merch',
        id: 'merch_devourment_1',
        title: 'Devourment "Slamming Execution" Heavyweight Tee',
        subtitle: 'Limited Tour Press • Sizes S–2XL',
        price: '$35',
        ctaLabel: 'Grab Merch',
      },
      hasLiked: true,
      isFollowed: true,
    },
    {
      id: 'c3',
      creator: 'Pathology',
      role: '💀 Band',
      avatar: bandPlaceholderSvg,
      caption: 'Tyrannical Decay live! Brutal blasting surgical precision. 💀 #Pathology #DeathMetal',
      videoUrl: 'https://www.youtube.com/watch?v=sUNAHriFXj0',
      likes: 980,
      comments: 42,
      shares: 112,
      reposts: 28,
      views: 4500,
      audio: 'Pathology - Tyrannical Decay (Live)',
      bandName: 'Pathology',
      songTitle: 'Tyrannical Decay (Live)',
      tags: ['DEATH METAL', 'SLAM', 'BREAKDOWN'],
      breakdownDropSec: 10,
      pinnedAttachment: {
        type: 'show',
        id: 'show_pathology_1',
        title: 'West Coast Brutality Fest',
        subtitle: 'Brick by Brick, San Diego • 8:00 PM',
        price: '$28',
        ctaLabel: 'RSVP / Tickets',
      },
      hasLiked: false,
      isFollowed: false,
    },
  ];
}
