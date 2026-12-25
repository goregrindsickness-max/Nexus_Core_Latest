import {
  resolveProfileEntityCategory,
  resolvePostCategoryFromFields,
} from '../../../utils/profileTimelineAndFollows';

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

export type TimelineEntityCategory = 'label' | 'band' | 'creative' | 'promoter' | 'personal';

export const getValidUrl = (url: any): string | null => {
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

export const isAudioUrl = (url?: string | null): boolean => {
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

export const isVideoUrl = (url?: string | null): boolean => {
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

export const isYoutubeUrl = (url?: string | null): boolean => {
  if (!url) return false;
  return url.includes('youtube.com') || url.includes('youtu.be');
};

export const extractYoutubeId = (url?: string | null): string | null => {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
};

// Canonical 6-workspace Obsidian 2.0 accent color resolution
export const resolvePostRoleTheme = (post: any, _selectedUserProfile?: any) => {
  const authorName = (post.author?.name || '').toLowerCase();
  const rawRole = (post.author?.role || post.role || post.authorRole || post.tag || '').toUpperCase();
  const workspace = (post.workspace_type || post.workspaceType || post.author?.workspace_type || '').toLowerCase();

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

  const isLabel = !isBand && (
    workspace === 'label' ||
    rawRole === 'LABEL' ||
    rawRole === 'RECORD LABEL' ||
    rawRole.includes('LABEL') ||
    rawRole.includes('RECORDS') ||
    authorName.includes('records') ||
    authorName.includes('label')
  );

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
      colorHex: '#f97316',
      badgeClass: 'text-[#f97316]',
      dotClass: 'bg-[#f97316] shadow-[0_0_8px_rgba(249,115,22,0.85)]',
      borderClass: 'border-[#f97316]'
    };
  }
  if (isCreative) {
    return {
      label: 'Creative Pro',
      colorHex: '#ec4899',
      badgeClass: 'text-[#ec4899]',
      dotClass: 'bg-[#ec4899] shadow-[0_0_8px_rgba(236,72,153,0.85)]',
      borderClass: 'border-[#ec4899]'
    };
  }
  if (isPromoter) {
    return {
      label: 'Promoter',
      colorHex: '#facc15',
      badgeClass: 'text-[#facc15]',
      dotClass: 'bg-[#facc15] shadow-[0_0_8px_rgba(250,204,21,0.85)]',
      borderClass: 'border-[#facc15]'
    };
  }
  if (isIndustry) {
    return {
      label: 'Industry Pro',
      colorHex: '#a855f7',
      badgeClass: 'text-[#a855f7]',
      dotClass: 'bg-[#a855f7] shadow-[0_0_8px_rgba(168,85,247,0.85)]',
      borderClass: 'border-[#a855f7]'
    };
  }
  return {
    label: 'Fan Supporter',
    colorHex: '#22d3ee',
    badgeClass: 'text-[#22d3ee]',
    dotClass: 'bg-[#22d3ee] shadow-[0_0_8px_rgba(34,211,238,0.85)]',
    borderClass: 'border-[#22d3ee]'
  };
};

export const resolveTargetEntityCategory = (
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

export const resolvePostWorkspaceCategory = (item: any, postObj: any): TimelineEntityCategory | '' => {
  return resolvePostCategoryFromFields(item, postObj);
};

export const safeParsePostData = (raw: any): Record<string, any> => {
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
