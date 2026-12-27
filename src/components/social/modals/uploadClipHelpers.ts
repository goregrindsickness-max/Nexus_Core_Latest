import { extractYouTubeId } from '../utils/postSyncUtils';

export const MAX_CLIP_GENRE_TAGS = 8;
export const MAX_CLIP_TAG_LENGTH = 24;

export const PRESET_CLIP_GENRE_TAGS = [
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
] as const;

export type ClipMediaSourceMode = 'file' | 'url';

export type ComposerModalWorkspaceKey =
  | 'band'
  | 'label'
  | 'promoter'
  | 'creative'
  | 'fan'
  | 'industry_pro';

export interface ComposerModalWorkspaceAccent {
  key: ComposerModalWorkspaceKey;
  dot: string;
  icon: string;
  activeTab: string;
  activeChip: string;
  switchTrackOn: string;
  ctaButton: string;
  focusBorder: string;
  progressBar: string;
  badgeText: string;
}

const COMPOSER_MODAL_ACCENTS: Record<ComposerModalWorkspaceKey, ComposerModalWorkspaceAccent> = {
  band: {
    key: 'band',
    dot: 'bg-[#39ff14]',
    icon: 'text-[#39ff14]',
    activeTab: 'bg-[#39ff14]/15 text-[#39ff14] border border-[#39ff14]/45',
    activeChip: 'bg-[#39ff14]/15 border-[#39ff14]/55 text-[#39ff14]',
    switchTrackOn: 'bg-[#39ff14]',
    ctaButton: 'bg-[#39ff14] hover:bg-[#32e010] text-black shadow-[0_6px_20px_rgba(57,255,20,0.22)]',
    focusBorder: 'focus:border-[#39ff14]/70',
    progressBar: 'bg-[#39ff14]',
    badgeText: 'text-[#39ff14]',
  },
  label: {
    key: 'label',
    dot: 'bg-orange-400',
    icon: 'text-orange-400',
    activeTab: 'bg-orange-500/18 text-orange-300 border border-orange-400/45',
    activeChip: 'bg-orange-500/18 border-orange-400/55 text-orange-200',
    switchTrackOn: 'bg-orange-500',
    ctaButton: 'bg-orange-500 hover:bg-orange-400 text-black shadow-[0_6px_20px_rgba(249,115,22,0.25)]',
    focusBorder: 'focus:border-orange-400/70',
    progressBar: 'bg-orange-400',
    badgeText: 'text-orange-300',
  },
  promoter: {
    key: 'promoter',
    dot: 'bg-amber-400',
    icon: 'text-amber-400',
    activeTab: 'bg-amber-500/18 text-amber-300 border border-amber-400/45',
    activeChip: 'bg-amber-500/18 border-amber-400/55 text-amber-200',
    switchTrackOn: 'bg-amber-500',
    ctaButton: 'bg-amber-500 hover:bg-amber-400 text-black shadow-[0_6px_20px_rgba(245,158,11,0.25)]',
    focusBorder: 'focus:border-amber-400/70',
    progressBar: 'bg-amber-400',
    badgeText: 'text-amber-300',
  },
  creative: {
    key: 'creative',
    dot: 'bg-pink-400',
    icon: 'text-pink-400',
    activeTab: 'bg-pink-500/18 text-pink-300 border border-pink-400/45',
    activeChip: 'bg-pink-500/18 border-pink-400/55 text-pink-200',
    switchTrackOn: 'bg-pink-500',
    ctaButton: 'bg-pink-600 hover:bg-pink-500 text-white shadow-[0_6px_20px_rgba(236,72,153,0.25)]',
    focusBorder: 'focus:border-pink-400/70',
    progressBar: 'bg-pink-400',
    badgeText: 'text-pink-300',
  },
  fan: {
    key: 'fan',
    dot: 'bg-cyan-400',
    icon: 'text-cyan-400',
    activeTab: 'bg-cyan-500/18 text-cyan-300 border border-cyan-400/45',
    activeChip: 'bg-cyan-500/18 border-cyan-400/55 text-cyan-200',
    switchTrackOn: 'bg-cyan-500',
    ctaButton: 'bg-cyan-500 hover:bg-cyan-400 text-black shadow-[0_6px_20px_rgba(6,182,212,0.24)]',
    focusBorder: 'focus:border-cyan-400/70',
    progressBar: 'bg-cyan-400',
    badgeText: 'text-cyan-300',
  },
  industry_pro: {
    key: 'industry_pro',
    dot: 'bg-purple-400',
    icon: 'text-purple-400',
    activeTab: 'bg-purple-600/25 text-purple-200 border border-purple-400/50',
    activeChip: 'bg-purple-600/25 border-purple-400/55 text-purple-200',
    switchTrackOn: 'bg-purple-600',
    ctaButton: 'bg-purple-700 hover:bg-purple-600 text-white shadow-[0_6px_20px_rgba(126,34,206,0.3)]',
    focusBorder: 'focus:border-purple-400/70',
    progressBar: 'bg-purple-500',
    badgeText: 'text-purple-300',
  },
};

export function resolveUploadClipWorkspaceAccent(
  portalRole?: string,
  activeWorkspace?: string
): ComposerModalWorkspaceAccent {
  const roleLower = (portalRole || '').toLowerCase().trim();
  const effective =
    roleLower && roleLower !== 'industry_pro'
      ? roleLower
      : (activeWorkspace || roleLower || 'industry_pro').toLowerCase().trim();

  if (effective === 'band') return COMPOSER_MODAL_ACCENTS.band;
  if (effective === 'label') return COMPOSER_MODAL_ACCENTS.label;
  if (effective === 'promoter') return COMPOSER_MODAL_ACCENTS.promoter;
  if (effective === 'creative') return COMPOSER_MODAL_ACCENTS.creative;
  if (effective === 'fan' || effective === 'fan_only') return COMPOSER_MODAL_ACCENTS.fan;
  return COMPOSER_MODAL_ACCENTS.industry_pro;
}

/**
 * Normalizes a single custom or preset genre tag:
 * - Strips leading '#' characters
 * - Trims and collapses whitespace
 * - Auto-uppercases
 * - Caps length at 24 characters
 */
export function normalizeClipGenreTag(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  if (!cleaned) return '';
  return cleaned.slice(0, MAX_CLIP_TAG_LENGTH).trim();
}

/**
 * Parses a comma-separated tag string or array into normalized,
 * case-insensitively deduplicated tags capped at MAX_CLIP_GENRE_TAGS (8).
 */
export function parseClipGenreTags(raw: string | readonly string[] | null | undefined): string[] {
  const parts = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(',')
    : [];

  const result: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    const normalized = normalizeClipGenreTag(part);
    if (!normalized) continue;
    const key = normalized.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
    if (result.length >= MAX_CLIP_GENRE_TAGS) break;
  }

  return result;
}

export function serializeClipGenreTags(tags: readonly string[]): string {
  return parseClipGenreTags(tags).join(', ');
}

export function addClipGenreTag(
  currentTags: readonly string[],
  rawInput: string
): { tags: string[]; added: string[]; limitReached: boolean } {
  const base = parseClipGenreTags(currentTags);
  const incoming = String(rawInput || '')
    .split(',')
    .map(normalizeClipGenreTag)
    .filter(Boolean);

  if (incoming.length === 0) {
    return { tags: base, added: [], limitReached: base.length >= MAX_CLIP_GENRE_TAGS };
  }

  const next = [...base];
  const seen = new Set(base.map((t) => t.toUpperCase()));
  const added: string[] = [];
  let limitReached = false;

  for (const tag of incoming) {
    const key = tag.toUpperCase();
    if (seen.has(key)) continue;
    if (next.length >= MAX_CLIP_GENRE_TAGS) {
      limitReached = true;
      break;
    }
    seen.add(key);
    next.push(tag);
    added.push(tag);
  }

  return { tags: next, added, limitReached };
}

export function removeClipGenreTag(currentTags: readonly string[], targetTag: string): string[] {
  const targetNorm = normalizeClipGenreTag(targetTag);
  if (!targetNorm) return parseClipGenreTags(currentTags);
  return parseClipGenreTags(currentTags).filter((t) => t.toUpperCase() !== targetNorm);
}

export function togglePresetClipGenreTag(
  currentTags: readonly string[],
  presetTag: string
): { tags: string[]; active: boolean; limitReached: boolean } {
  const normalized = normalizeClipGenreTag(presetTag);
  const base = parseClipGenreTags(currentTags);
  if (!normalized) {
    return { tags: base, active: false, limitReached: false };
  }

  const exists = base.some((t) => t.toUpperCase() === normalized);
  if (exists) {
    return {
      tags: base.filter((t) => t.toUpperCase() !== normalized),
      active: false,
      limitReached: false,
    };
  }

  if (base.length >= MAX_CLIP_GENRE_TAGS) {
    return { tags: base, active: false, limitReached: true };
  }

  return {
    tags: [...base, normalized],
    active: true,
    limitReached: false,
  };
}

export interface UrlMediaPreviewInfo {
  isValid: boolean;
  kind: 'youtube' | 'video' | 'none';
  youtubeId?: string;
  thumbnailUrl?: string;
  normalizedUrl: string;
}

export function resolveUrlMediaPreview(rawUrl?: string | null): UrlMediaPreviewInfo {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return { isValid: false, kind: 'none', normalizedUrl: '' };
  }

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      isValid: true,
      kind: 'youtube',
      youtubeId: ytId,
      thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      normalizedUrl: trimmed,
    };
  }

  if (/^https?:\/\/\S+\.\S+/i.test(trimmed) || trimmed.startsWith('/uploads/')) {
    return {
      isValid: true,
      kind: 'video',
      normalizedUrl: trimmed,
    };
  }

  return { isValid: false, kind: 'none', normalizedUrl: trimmed };
}

export function resolveCompactAuthorLabel(
  userProfile: any,
  identityScope: { isBandWorkspace: boolean; bandName: string; creatorName: string }
): string {
  const rawHandle =
    userProfile?.console_handle || userProfile?.handle || userProfile?.username || '';
  const cleanHandle = String(rawHandle).trim().replace(/^@+/, '');

  if (identityScope.isBandWorkspace && identityScope.bandName) {
    return identityScope.bandName;
  }
  if (cleanHandle) {
    return `@${cleanHandle}`;
  }
  return identityScope.creatorName || 'Member';
}
