import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Flame,
  Zap,
  Search,
  Youtube,
  ArrowRight,
  PlayCircle,
  Plus,
  Edit2,
  Trash2,
  Bell,
  BellPlus,
  Check,
  X,
  Sparkles,
  Share2,
  Upload,
  Music,
  FileAudio,
  Film,
  Volume2,
  ChevronDown,
  Skull,
  Flag,
  Trophy,
  HelpCircle,
} from 'lucide-react';
import { MASTER_GENRES } from '../../constants/genres';
import { getSupabase } from '../../supabase';
import { uploadBase64ToStorage } from '../../services/storageService';
import { guardAndPrepareUpload, isUploadSizeLimitError, UploadSizeLimitError } from '../../lib/uploadGuard';
import {
  BRUTAL_DEATH_METAL_HIGHLIGHTS,
  LEGACY_MOCK_THREAD_IDS,
  LEGACY_MOCK_TITLES,
  fetchForumThreadsAndComments,
  getForumCommentVotesMap,
  getForumUserVotesMap,
  isForumSchemaMissingColumnError,
  isRetiredNonExtremeMock,
  isUserForumThread,
  reconcileSeededMockThread,
  resolveForumIdentityScope,
  saveForumThreadsToCache,
  setForumCommentVote,
  setForumUserVote,
} from '../../services/forumHighlightService';
import { initialForumThreads } from '../../data/forumMockData';
import { invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import { requestPauseSceneRadio } from './utils/mediaPlaybackCoordinator';
import { FirstTimeTooltip } from '../common/FirstTimeTooltip';
import { BirthdayShoutoutBadge } from './BirthdayShoutoutBadge';
import { buildBirthdayHornsMessage, isMutualConnection } from '../../utils/birthdayUtils';
import { isProfileFollowedGlobally } from '../../utils/followSyncService';
import { sendDirectMessage } from '../../store/useChatStore';

export function isAudioUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('data:audio/')) return true;
  return /\.(mp3|wav|ogg|flac|m4a|aac|wma)(\?.*)?$/i.test(lower);
}

export function isVideoUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('data:video/')) return true;
  return /\.(mp4|webm|mov|mkv)(\?.*)?$/i.test(lower);
}

export function extractYouTubeVideoId(input?: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})(?:[?&#/]|$)/i
  );
  return match && match[1] ? match[1] : null;
}

export async function uploadForumMediaToStorage(file: File): Promise<string> {
  const guard = await guardAndPrepareUpload(file, {
    bucketName: 'forum-media',
    pathOrToken: file.name,
  });
  if (!guard.ok) {
    throw new UploadSizeLimitError(
      guard.errorMessage || 'File exceeds 5 MB upload limit.',
      guard.byteSize
    );
  }
  const uploadPayload: File | Blob = guard.payload instanceof Blob ? guard.payload : file;

  const supabase = getSupabase();
  if (!supabase) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const base64 = (e.target?.result as string) || '';
        if (base64) {
          try {
            const storageUrl = await uploadBase64ToStorage(base64, 'forum-media', 'forum', 'forum-upload');
            resolve(storageUrl && !storageUrl.startsWith('data:') ? storageUrl : '');
          } catch {
            resolve('');
          }
        } else {
          resolve('');
        }
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(uploadPayload);
    });
  }

  try {
    const payloadType = guard.contentType || uploadPayload.type || '';
    const fileExt =
      payloadType === 'image/webp'
        ? 'webp'
        : payloadType === 'image/jpeg'
          ? 'jpg'
          : file.name.split('.').pop() || 'bin';
    const sanitizedName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9]/g, '_');
    const filePath = `forum_uploads/forum_${Date.now()}_${sanitizedName}.${fileExt}`;

    const { data, error } = await supabase.storage.from('forum-media').upload(filePath, uploadPayload, {
      cacheControl: '31536000',
      upsert: true,
      ...(payloadType ? { contentType: payloadType } : {}),
    });

    if (isUploadSizeLimitError(error)) {
      throw error;
    }

    if (!error && data) {
      const { data: publicData } = supabase.storage.from('forum-media').getPublicUrl(filePath);
      if (publicData?.publicUrl) {
        return publicData.publicUrl;
      }
    }

    const res2 = await supabase.storage.from('media').upload(filePath, uploadPayload, {
      cacheControl: '31536000',
      upsert: true,
      ...(payloadType ? { contentType: payloadType } : {}),
    });

    if (isUploadSizeLimitError(res2.error)) {
      throw res2.error;
    }

    if (!res2.error && res2.data) {
      const { data: publicData2 } = supabase.storage.from('media').getPublicUrl(filePath);
      if (publicData2?.publicUrl) {
        return publicData2.publicUrl;
      }
    }
  } catch (err) {
    if (isUploadSizeLimitError(err)) throw err;
    console.warn('[Forum Storage] Bucket upload failed, using storage service fallback:', err);
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = (e.target?.result as string) || '';
      if (base64) {
        try {
          const storageUrl = await uploadBase64ToStorage(base64, 'forum-media', 'forum', 'forum-upload');
          resolve(storageUrl && !storageUrl.startsWith('data:') ? storageUrl : '');
        } catch {
          resolve('');
        }
      } else {
        resolve('');
      }
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(uploadPayload);
  });
}

interface NativeMediaUploaderProps {
  value: string;
  onChange: (val: string) => void;
  label?: string;
  onNotify?: (msg: string) => void;
}

const NativeMediaUploader: React.FC<NativeMediaUploaderProps> = ({ value, onChange, label, onNotify }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showUrlOption, setShowUrlOption] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reportError = (msg: string) => {
    setUploadError(msg);
    onNotify?.(msg);
  };

  const processFile = async (file: File) => {
    setUploadError(null);
    const isImage = file.type.startsWith('image/');
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(file.name);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name);

    if (!isImage && !isAudio && !isVideo) {
      reportError('Please select an image (PNG, JPG, WEBP), audio track (MP3, WAV, FLAC, M4A), or video (MP4, WEBM, MOV).');
      return;
    }

    setIsUploading(true);
    try {
      const publicUrl = await uploadForumMediaToStorage(file);
      if (publicUrl && !publicUrl.startsWith('data:')) {
        onChange(publicUrl);
        onNotify?.('Media uploaded to forum storage.');
      } else {
        reportError('Media upload failed. Please check your connection and try again.');
      }
    } catch (e: any) {
      console.error('File upload failed:', e);
      reportError(e?.message || 'Media upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const isAudio = isAudioUrl(value);
  const isVideo = isVideoUrl(value);

  return (
    <div className="space-y-1.5">
      {label && <label className="block text-[10px] font-bold uppercase text-zinc-400">{label}</label>}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*,audio/*,video/*,.mp3,.wav,.ogg,.flac,.m4a"
        className="sr-only"
      />

      {isUploading ? (
        <div className="rounded-xl border border-[#00ffcc]/40 bg-[#090a0f] p-4 flex items-center justify-center gap-3">
          <div className="w-5 h-5 border-2 border-[#00ffcc] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold text-[#00ffcc]">Uploading media to forum storage...</span>
        </div>
      ) : value ? (
        <div className="relative group rounded-xl overflow-hidden border border-[#00ffcc]/35 bg-[#090a0f] p-2.5 flex items-center gap-3 shadow-inner">
          {isAudio ? (
            <div className="w-14 h-14 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 flex flex-col items-center justify-center text-purple-300 shrink-0">
              <FileAudio className="w-6 h-6" />
              <span className="text-[8px] font-bold uppercase mt-1">Audio</span>
            </div>
          ) : isVideo ? (
            <div className="w-14 h-14 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 flex flex-col items-center justify-center text-purple-300 shrink-0">
              <Film className="w-6 h-6" />
              <span className="text-[8px] font-bold uppercase mt-1">Video</span>
            </div>
          ) : (
            <img
              referrerPolicy="no-referrer"
              src={value}
              alt="Uploaded Preview"
              className="w-14 h-14 object-cover rounded-lg border border-zinc-800 shrink-0"
            />
          )}

          <div className="flex-1 min-w-0">
            <span className="text-xs font-black text-[#00ffcc] block truncate">
              {isAudio ? 'Music / Audio Track Attached' : isVideo ? 'Video Attached' : 'Image Attached'}
            </span>
            {isAudio ? (
              <audio
                controls
                src={value}
                onPlay={() => requestPauseSceneRadio('forum_media_play')}
                className="w-full max-w-xs mt-1.5 h-8 rounded bg-zinc-900"
              />
            ) : (
              <span className="text-[10px] text-zinc-400 block font-mono truncate">Uploaded to forum storage</span>
            )}
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[10px] font-bold uppercase px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 rounded-lg cursor-pointer transition-colors"
              >
                Change File
              </button>
              <button
                type="button"
                onClick={() => onChange('')}
                className="text-[10px] font-bold uppercase px-2.5 py-1 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-900/50 rounded-lg cursor-pointer transition-colors"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
            isDragging
              ? 'border-[#00ffcc] bg-[#00ffcc]/10 scale-[1.01]'
              : 'border-zinc-800 hover:border-[#00ffcc]/50 bg-[#090a0f] hover:bg-zinc-900/40'
          }`}
        >
          <div className="flex flex-col items-center justify-center gap-1.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[#00ffcc] shadow-sm">
                <Upload className="w-4 h-4" />
              </div>
              <div className="w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[#A855F7] shadow-sm">
                <Music className="w-4 h-4" />
              </div>
            </div>
            <div>
              <p className="text-xs font-bold text-zinc-200">
                Click to select media <span className="text-zinc-500 font-normal">or drag & drop</span>
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Images (PNG, JPG, WEBP), Audio (MP3, WAV, FLAC), or Video up to 5 MB
              </p>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowUrlOption(!showUrlOption);
              }}
              className="text-[10px] font-semibold text-zinc-400 hover:text-[#00ffcc] underline mt-1 cursor-pointer transition-colors"
            >
              {showUrlOption ? 'Hide Web URL Option' : 'Or paste a web media URL instead'}
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <p className="text-[11px] font-semibold text-rose-400 bg-rose-950/40 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
          {uploadError}
        </p>
      )}

      {!value && showUrlOption && (
        <div className="mt-2 flex gap-2 items-center bg-[#090a0f] border border-zinc-800 rounded-xl p-2 animate-in fade-in duration-150">
          <input
            type="text"
            value={value}
            onChange={(e) => {
              setUploadError(null);
              onChange(e.target.value);
            }}
            placeholder="Paste media URL (e.g. https://...)"
            className="flex-1 bg-transparent text-xs text-white focus:outline-none px-2"
          />
        </div>
      )}
    </div>
  );
};

export function getCategoryAccentClasses(category?: string): {
  text: string;
  dot: string;
  tint: string;
} {
  switch ((category || '').toLowerCase()) {
    case 'album art':
      return { text: 'text-fuchsia-400', dot: 'bg-fuchsia-400', tint: 'border-fuchsia-500/30 bg-fuchsia-950/30' };
    case 'album reviews':
      return { text: 'text-teal-300', dot: 'bg-teal-400', tint: 'border-teal-500/30 bg-teal-950/30' };
    case 'show & fest':
      return { text: 'text-amber-300', dot: 'bg-amber-400', tint: 'border-amber-500/30 bg-amber-950/30' };
    case 'gear & rig':
      return { text: 'text-sky-300', dot: 'bg-sky-400', tint: 'border-sky-500/30 bg-sky-950/30' };
    case 'recommendations':
      return { text: 'text-emerald-300', dot: 'bg-emerald-400', tint: 'border-emerald-500/30 bg-emerald-950/30' };
    default:
      return { text: 'text-purple-300', dot: 'bg-purple-400', tint: 'border-purple-500/30 bg-purple-950/30' };
  }
}

export function getThreadActivityBadge(thread: any): 'trending' | 'new_replies' | null {
  const votes = Number(thread?.votes) || 0;
  const commentsCount = Array.isArray(thread?.comments) ? thread.comments.length : 0;
  if (votes >= 95 || commentsCount >= 3) return 'trending';
  if (commentsCount > 0) {
    const latestReplyTime = String(thread.comments[commentsCount - 1]?.timeAgo || '').toLowerCase();
    if (
      latestReplyTime.includes('just now') ||
      latestReplyTime.includes('m ago') ||
      latestReplyTime === '1h ago' ||
      latestReplyTime === '2h ago'
    ) {
      return 'new_replies';
    }
  }
  return null;
}

export function getThreadRecencyScore(thread: any, fallbackIndex: number): number {
  if (thread?.createdAt) {
    const ms = Date.parse(thread.createdAt);
    if (Number.isFinite(ms)) return ms;
  }
  if (thread?.created_at) {
    const ms = Date.parse(thread.created_at);
    if (Number.isFinite(ms)) return ms;
  }
  const t = String(thread?.timeAgo || '').toLowerCase().trim();
  const now = Date.now();
  if (t === 'just now') return now;
  const minMatch = t.match(/^(\d+)\s*m/);
  if (minMatch) return now - Number(minMatch[1]) * 60_000;
  const hrMatch = t.match(/^(\d+)\s*h/);
  if (hrMatch) return now - Number(hrMatch[1]) * 3_600_000;
  const dayMatch = t.match(/^(\d+)\s*d/);
  if (dayMatch) return now - Number(dayMatch[1]) * 86_400_000;
  return now - (fallbackIndex + 100) * 86_400_000;
}

export const SEEDED_FORUM_THRESHOLD = 10;

const SEEDED_FORUM_IDS = new Set([...LEGACY_MOCK_THREAD_IDS, 'bdm-h1', 'bdm-h2']);

const SEEDED_FORUM_TITLES = new Set([
  ...LEGACY_MOCK_TITLES,
  "suffocation — pierced from within snare ping vs. effigy's raw cavern mix",
  'defeated sanity & devourment: guttural slam riff architecture breakdown',
]);

export function isSeededForumThread(thread: any): boolean {
  if (!thread) return false;
  if (thread.isSeeded === true) return true;
  if (thread.isUserCreated === true) return false;
  const id = String(thread.id || '');
  if (SEEDED_FORUM_IDS.has(id)) return true;
  const title = String(thread.title || '').trim().toLowerCase();
  if (SEEDED_FORUM_TITLES.has(title)) {
    return true;
  }
  return false;
}

export function isThreadHighlighted(thread: any, allThreads: any[]): boolean {
  if (!thread || isSeededForumThread(thread)) return false;
  const realThreads = (allThreads || []).filter((t) => !isSeededForumThread(t));
  if (realThreads.length === 0 || realThreads.length >= SEEDED_FORUM_THRESHOLD) return false;
  const highlightedIds = new Set(realThreads.slice(0, 3).map((t) => String(t.id)));
  return highlightedIds.has(String(thread.id));
}

export interface ForumFilterOptions {
  category: string;
  sort: 'hot' | 'new' | 'top' | 'unanswered';
  primaryGenre: string;
  microGenre: string;
  subscribedSpaces: string[];
  searchQuery: string;
}

export function filterAndSortForumThreads(threads: any[], opts: ForumFilterOptions): any[] {
  const q = (opts.searchQuery || '').trim().toLowerCase();
  const sourceThreads = (threads || []).filter((t) => t && !isRetiredNonExtremeMock(t));
  const realCount = sourceThreads.filter((t) => !isSeededForumThread(t)).length;
  const hideSeeded = realCount >= SEEDED_FORUM_THRESHOLD;
  const prioritizeRealOverSeeded = realCount > 0 && !hideSeeded;

  const filtered = sourceThreads
    .filter((t) => (hideSeeded ? !isSeededForumThread(t) : true))
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => {
      if (opts.sort === 'unanswered') {
        const hasReplies = Array.isArray(t.comments) && t.comments.length > 0;
        if (hasReplies) return false;
      }
      if (opts.category === 'All') return true;
      if (opts.category === 'My Subscriptions') {
        return (
          opts.subscribedSpaces.includes(t.genre) ||
          opts.subscribedSpaces.includes(t.category) ||
          opts.subscribedSpaces.includes(t.primaryGenre)
        );
      }
      return t.category === opts.category;
    })
    .filter(({ t }) => {
      if (opts.primaryGenre === 'All') return true;
      const cluster = MASTER_GENRES.find((c) => c.name === opts.primaryGenre);
      if (!cluster) return false;
      const validTags = cluster.tags.map((tag) => tag.label);
      if (opts.microGenre === 'All') {
        return validTags.includes(t.genre);
      }
      return t.genre === opts.microGenre;
    })
    .filter(({ t }) => {
      if (!q) return true;
      const commentMatches = Array.isArray(t.comments)
        ? t.comments.some((c: any) => {
            if (String(c?.text || '').toLowerCase().includes(q)) return true;
            if (Array.isArray(c?.replies)) {
              return c.replies.some((r: any) => String(r?.text || '').toLowerCase().includes(q));
            }
            return false;
          })
        : false;
      return (
        String(t.title || '').toLowerCase().includes(q) ||
        String(t.content || '').toLowerCase().includes(q) ||
        String(t.author || '').toLowerCase().includes(q) ||
        String(t.genre || '').toLowerCase().includes(q) ||
        String(t.category || '').toLowerCase().includes(q) ||
        String(t.primaryGenre || '').toLowerCase().includes(q) ||
        commentMatches
      );
    });

  filtered.sort((a, b) => {
    if (prioritizeRealOverSeeded) {
      const aSeeded = isSeededForumThread(a.t);
      const bSeeded = isSeededForumThread(b.t);
      if (aSeeded !== bSeeded) {
        return aSeeded ? 1 : -1;
      }
    }
    if (opts.sort === 'new' || opts.sort === 'unanswered') {
      return getThreadRecencyScore(b.t, b.idx) - getThreadRecencyScore(a.t, a.idx);
    }
    if (opts.sort === 'top') {
      const votesDiff = (Number(b.t.votes) || 0) - (Number(a.t.votes) || 0);
      if (votesDiff !== 0) return votesDiff;
      return getThreadRecencyScore(b.t, b.idx) - getThreadRecencyScore(a.t, a.idx);
    }
    const scoreA = (Number(a.t.votes) || 0) + (Array.isArray(a.t.comments) ? a.t.comments.length * 4 : 0);
    const scoreB = (Number(b.t.votes) || 0) + (Array.isArray(b.t.comments) ? b.t.comments.length * 4 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return getThreadRecencyScore(b.t, b.idx) - getThreadRecencyScore(a.t, a.idx);
  });

  return filtered.map(({ t }) => t);
}

interface ForumViewProps {
  userProfile?: any;
  activeBand?: any;
  portalRole?: string;
  profileHandle?: string;
  triggerNotification?: (msg: string) => void;
  handleReportSubmit?: (reportData: any) => void;
  profileAvatarUrl?: string;
  discoverProfiles?: any[];
  allProfiles?: any[];
  initialThreadId?: string | null;
  onClearInitialThread?: () => void;
}

const DEFAULT_FORUM_THREADS = initialForumThreads;

const isValidForumAvatarUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length <= 5) return false;
  if (trimmed.includes('undefined') || trimmed.includes('null') || trimmed.includes('ui-avatars.com')) {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  );
};

interface ForumAuthorAvatarProps {
  name: string;
  candidates: string[];
}

const ForumAuthorAvatar: React.FC<ForumAuthorAvatarProps> = ({ name, candidates }) => {
  const [failedIdx, setFailedIdx] = useState(0);
  const candidateKey = candidates.join('|');

  useEffect(() => {
    setFailedIdx(0);
  }, [candidateKey]);

  const initials =
    (name || 'SM')
      .replace(/@/g, '')
      .split(/[\s_]+/)
      .filter(Boolean)
      .map((n: string) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'SM';

  const activeSrc = candidates[failedIdx];

  if (activeSrc) {
    return (
      <div className="w-5 h-5 rounded-full overflow-hidden shrink-0 border border-[#00ffcc]/40 bg-zinc-900 flex items-center justify-center">
        <img
          src={activeSrc}
          alt={name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
          onError={() => setFailedIdx((idx) => idx + 1)}
        />
      </div>
    );
  }

  return (
    <div className="w-5 h-5 rounded-full bg-[#A855F7]/20 border border-[#A855F7]/50 text-[9px] font-black text-purple-200 flex items-center justify-center shrink-0">
      {initials}
    </div>
  );
};

function isUUID(str: any): boolean {
  return (
    typeof str === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim())
  );
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch (_) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function loadForumCache(): any[] | null {
  try {
    const saved = localStorage.getItem('nexus_forum_threads_cache');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .filter((t) => t && !isRetiredNonExtremeMock(t))
          .map((t) => reconcileSeededMockThread(t));
        const serialized = JSON.stringify(cleaned);
        if (serialized !== saved) {
          localStorage.setItem('nexus_forum_threads_cache', serialized);
        }
        return cleaned.length > 0 ? cleaned : null;
      }
    }
  } catch (_) {}
  return null;
}

export const ForumView: React.FC<ForumViewProps> = ({
  userProfile,
  activeBand,
  portalRole,
  profileHandle,
  triggerNotification,
  handleReportSubmit,
  profileAvatarUrl,
  discoverProfiles = [],
  allProfiles = [],
  initialThreadId,
  onClearInitialThread,
}) => {
  const identityScope = resolveForumIdentityScope(
    userProfile,
    activeBand,
    portalRole,
    profileHandle,
    profileAvatarUrl
  );

  const [forumThreads, setForumThreads] = useState<any[]>(() => {
    const cached = loadForumCache() || [];
    const userVotesMap = getForumUserVotesMap(userProfile?.id);
    const commentVotesMap = getForumCommentVotesMap(userProfile?.id);
    const hydratedCached = cached.map((t) => ({
      ...t,
      userVote: userVotesMap[String(t.id)] ?? t.userVote ?? null,
      comments: Array.isArray(t.comments)
        ? t.comments.map((c: any) => ({
            ...c,
            myVote: commentVotesMap[String(c.id)] ?? c.myVote ?? null,
            replies: Array.isArray(c.replies)
              ? c.replies.map((r: any) => ({
                  ...r,
                  myVote: commentVotesMap[String(r.id)] ?? r.myVote ?? null,
                }))
              : [],
          }))
        : [],
    }));
    const realCount = hydratedCached.filter((t) => !isSeededForumThread(t)).length;
    if (realCount >= SEEDED_FORUM_THRESHOLD) {
      return hydratedCached.filter((t) => !isSeededForumThread(t));
    }
    const existingIds = new Set(hydratedCached.map((t) => String(t.id)));
    const existingTitles = new Set(hydratedCached.map((t) => String(t.title || '').trim().toLowerCase()));
    const missingSeeds = DEFAULT_FORUM_THREADS.filter(
      (s) => !existingIds.has(String(s.id)) && !existingTitles.has(String(s.title || '').trim().toLowerCase())
    ).map((s) => ({
      ...s,
      userVote: userVotesMap[String(s.id)] ?? null,
    }));
    return [...hydratedCached, ...missingSeeds];
  });

  const [forumSearch, setForumSearch] = useState('');
  const [forumCategory, setForumCategory] = useState('All');
  const [forumSort, setForumSort] = useState<'hot' | 'new' | 'top' | 'unanswered'>('hot');
  const [forumPrimaryGenre, setForumPrimaryGenre] = useState('All');
  const [forumMicroGenre, setForumMicroGenre] = useState('All');
  const [showCircleSheet, setShowCircleSheet] = useState(false);
  const [showInlineSearch, setShowInlineSearch] = useState(false);
  const [expandedThreadId, setExpandedThreadId] = useState<string | null>(() => {
    if (initialThreadId) return initialThreadId;
    if (typeof window !== 'undefined') {
      try {
        const sp = new URLSearchParams(window.location.search);
        const tId = String(sp.get('thread') || sp.get('forumThread') || '').trim();
        if (tId) return tId;
      } catch (_) {}
    }
    return null;
  });
  const [activeInlineYoutubeIds, setActiveInlineYoutubeIds] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'thread' | 'comment' | 'reply';
    threadId: string;
    commentId?: string;
    replyId?: string;
  } | null>(null);
  const [reportingTarget, setReportingTarget] = useState<{
    id: string;
    type: 'forum_thread' | 'forum_comment';
    label: string;
  } | null>(null);

  const isSelfCacheWriteRef = useRef(false);

  const persistForumCache = (threads: any[]) => {
    isSelfCacheWriteRef.current = true;
    saveForumThreadsToCache(threads, 'forum_view');
    setTimeout(() => {
      isSelfCacheWriteRef.current = false;
    }, 0);
  };

  useEffect(() => {
    if (initialThreadId) {
      setExpandedThreadId(initialThreadId);
    }
  }, [initialThreadId]);

  const handleCloseExpandedThread = () => {
    setExpandedThreadId(null);
    setThreadCommentInput('');
    setConfirmDelete(null);
    setReportingTarget(null);
    onClearInitialThread?.();
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('thread') || url.searchParams.has('forumThread')) {
          url.searchParams.delete('thread');
          url.searchParams.delete('forumThread');
          window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        }
      } catch (_) {}
    }
  };

  useEffect(() => {
    const handleOpenThread = (e: any) => {
      if (e?.detail?.threadId) {
        setExpandedThreadId(String(e.detail.threadId));
      }
    };
    const handleCacheUpdated = (e: any) => {
      if (e?.detail?.source === 'forum_view' || isSelfCacheWriteRef.current) {
        return;
      }
      const cached = loadForumCache();
      if (cached && cached.length > 0) {
        setForumThreads(cached);
      }
    };
    const handleOpenCircleSelector = () => {
      setShowCircleSheet(true);
    };
    window.addEventListener('nexus_open_forum_thread' as any, handleOpenThread);
    window.addEventListener('nexus_forum_cache_updated' as any, handleCacheUpdated);
    window.addEventListener('nexus:open-circle-selector' as any, handleOpenCircleSelector);
    return () => {
      window.removeEventListener('nexus_open_forum_thread' as any, handleOpenThread);
      window.removeEventListener('nexus_forum_cache_updated' as any, handleCacheUpdated);
      window.removeEventListener('nexus:open-circle-selector' as any, handleOpenCircleSelector);
    };
  }, []);

  // Space Subscriptions state
  const [subscribedSpaces, setSubscribedSpaces] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('nexus_forum_subscriptions');
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return ['Death Metal', 'Album Art', 'Gear & Rig'];
  });

  const toggleSubscribeSpace = (spaceName: string) => {
    if (!spaceName || spaceName === 'All') return;
    setSubscribedSpaces((prev) => {
      const exists = prev.includes(spaceName);
      const updated = exists ? prev.filter((s) => s !== spaceName) : [...prev, spaceName];
      try {
        localStorage.setItem('nexus_forum_subscriptions', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('nexus_onboarding_checklist_updated'));
      } catch (_) {}

      const msg = exists ? `Unsubscribed from ${spaceName}` : `Subscribed to ${spaceName} space!`;
      triggerNotification?.(msg);

      window.dispatchEvent(
        new CustomEvent('nexus_add_notification', {
          detail: {
            title: exists ? 'Space Unsubscribed' : 'Space Subscribed',
            message: exists
              ? `You unsubscribed from the ${spaceName} space.`
              : `You are now subscribed to updates from the ${spaceName} space!`,
            type: 'system',
            targetTab: 'forum',
          },
        })
      );

      return updated;
    });
  };

  const getEffectiveUserHandle = () => identityScope.authorHandle;

  // Strict identity ownership check (always uses itemObj userId/band_id when present)
  const isUserOwner = (authorName?: string, itemObj?: any) => {
    if (itemObj) {
      return isUserForumThread(
        itemObj,
        userProfile,
        profileHandle || userProfile?.name,
        userProfile?.id,
        activeBand,
        portalRole
      );
    }
    if (!authorName) return false;
    return isUserForumThread(
      { author: authorName },
      userProfile,
      profileHandle || userProfile?.name,
      userProfile?.id,
      activeBand,
      portalRole
    );
  };

  const resolveForumAuthorBirthdayProfile = (authorName?: string, itemObj?: any) => {
    const isOwner = isUserOwner(authorName, itemObj);
    if (isOwner && userProfile) {
      return {
        ...(itemObj || {}),
        ...userProfile,
      };
    }
    const clean = (authorName || '').replace(/^@/, '').trim().toLowerCase();
    const pool = [...(allProfiles || []), ...(discoverProfiles || [])];
    const match = pool.find((p: any) => {
      if (!p) return false;
      if (itemObj?.userId && p.id && String(p.id) === String(itemObj.userId)) return true;
      if (itemObj?.user_id && p.id && String(p.id) === String(itemObj.user_id)) return true;
      const pName = String(p.name || p.username || '').replace(/^@/, '').trim().toLowerCase();
      const pHandle = String(p.console_handle || p.handle || '').replace(/^@/, '').trim().toLowerCase();
      return clean && (pName === clean || pHandle === clean);
    });
    return {
      name: authorName,
      ...(itemObj || {}),
      ...(match || {}),
    };
  };

  const renderForumAuthorBirthdayBadge = (authorName?: string, itemObj?: any, threadIdForQuickComment?: string) => {
    const isOwner = isUserOwner(authorName, itemObj);
    const authorProfile = resolveForumAuthorBirthdayProfile(authorName, itemObj);
    const isMutual =
      !isOwner &&
      Boolean(isMutualConnection(authorProfile, userProfile) || isProfileFollowedGlobally(authorProfile));
    return (
      <BirthdayShoutoutBadge
        profile={authorProfile}
        isOwnProfile={isOwner}
        isMutual={isMutual}
        compact
        onSendBirthdayHorns={() => {
          const recipientName = authorProfile?.name || authorName || 'Friend';
          const message = buildBirthdayHornsMessage(recipientName);
          const senderId = String(userProfile?.id || 'guest');
          const targetId = String(authorProfile?.id || itemObj?.userId || itemObj?.user_id || recipientName);
          sendDirectMessage(senderId, targetId, message, {
            senderName: userProfile?.name || getEffectiveUserHandle(),
          });
          if (threadIdForQuickComment) {
            const newComment = {
              id: generateUUID(),
              author: getEffectiveUserHandle(),
              authorAvatar: identityScope.avatarUrl || undefined,
              userId: userProfile?.id,
              user_id: userProfile?.id,
              band_id: identityScope.bandId,
              workspace_type: identityScope.workspaceType,
              text: message,
              timeAgo: 'Just now',
              likes: 0,
              isUserCreated: true,
              replies: [],
            };
            setForumThreads((prev: any[]) => {
              const updated = prev.map((t: any) =>
                t.id === threadIdForQuickComment
                  ? { ...t, comments: [...(t.comments || []), newComment] }
                  : t
              );
              persistForumCache(updated);
              return updated;
            });
          }
          triggerNotification?.(`🤘 Sent Birthday Horns to ${recipientName}!`);
        }}
      />
    );
  };

  const formatForumAuthor = (authorName?: string, itemObj?: any) => {
    if (!authorName) return '@scene_member';
    if (itemObj?.workspace_type === 'band' && itemObj?.band_id) {
      return authorName;
    }
    if (isUserOwner(authorName, itemObj)) {
      return getEffectiveUserHandle();
    }
    if (authorName.startsWith('@')) return authorName;
    const match = [...(allProfiles || []), ...(discoverProfiles || [])].find(
      (p) =>
        (p?.name && p.name.toLowerCase() === authorName.toLowerCase()) ||
        (p?.handle && p.handle.toLowerCase() === authorName.toLowerCase()) ||
        (p?.console_handle && p.console_handle.toLowerCase() === authorName.toLowerCase())
    );
    if (match?.console_handle || match?.handle) {
      const h = match.console_handle || match.handle;
      return h.startsWith('@') ? h : `@${h}`;
    }
    return authorName.includes(' ')
      ? `@${authorName.replace(/\s+/g, '_').toLowerCase()}`
      : `@${authorName}`;
  };

  // Load threads and comments via unified cached loader
  useEffect(() => {
    const supabase = getSupabase();

    async function loadThreadsAndComments() {
      const cachedThreads = loadForumCache() || [];
      const userVotesMap = getForumUserVotesMap(userProfile?.id);
      const commentVotesMap = getForumCommentVotesMap(userProfile?.id);

      const ensureSeedsMerged = (list: any[]) => {
        const activeList = (list || [])
          .filter((t) => t && !isRetiredNonExtremeMock(t))
          .map((t) => {
            const reconciled = reconcileSeededMockThread(t);
            return {
              ...reconciled,
              userVote: userVotesMap[String(reconciled.id)] ?? reconciled.userVote ?? null,
            };
          });
        const realCount = activeList.filter((t) => !isSeededForumThread(t)).length;
        if (realCount >= SEEDED_FORUM_THRESHOLD) {
          return activeList.filter((t) => !isSeededForumThread(t));
        }
        const existingIds = new Set(activeList.map((t) => String(t.id)));
        const existingTitles = new Set(activeList.map((t) => String(t.title || '').trim().toLowerCase()));
        const missingSeeds = DEFAULT_FORUM_THREADS.filter(
          (s) => !existingIds.has(String(s.id)) && !existingTitles.has(String(s.title || '').trim().toLowerCase())
        ).map((s) => ({
          ...s,
          userVote: userVotesMap[String(s.id)] ?? null,
        }));
        return [...activeList, ...missingSeeds];
      };

      if (!supabase) {
        const merged = ensureSeedsMerged(cachedThreads);
        if (merged.length > 0) setForumThreads(merged);
        return;
      }

      try {
        const { threadsData, commentsData } = await fetchForumThreadsAndComments(supabase);

        if (threadsData && threadsData.length > 0) {
          const commentsByThread: Record<string, any[]> = {};

          if (commentsData && commentsData.length > 0) {
            const rawByThread: Record<string, any[]> = {};
            commentsData.forEach((c: any) => {
              const tid = c.thread_id;
              if (!tid) return;
              if (!rawByThread[tid]) rawByThread[tid] = [];
              rawByThread[tid].push(c);
            });

            Object.keys(rawByThread).forEach((tid) => {
              const rawList = rawByThread[tid];
              const topLevel: any[] = [];
              const repliesMap: Record<string, any[]> = {};

              rawList.forEach((item) => {
                const mappedItem = {
                  id: item.id,
                  author: item.author_name || item.author || 'Scene Member',
                  authorAvatar: item.author_avatar,
                  userId: item.user_id,
                  user_id: item.user_id,
                  band_id: item.band_id || null,
                  workspace_type: item.workspace_type || null,
                  text: item.text || item.comment || item.content || '',
                  timeAgo: item.created_at ? new Date(item.created_at).toLocaleDateString() : 'Recently',
                  likes: item.likes ?? 0,
                  myVote: commentVotesMap[String(item.id)] ?? null,
                  parentCommentId: item.parent_comment_id || null,
                  replies: [],
                };

                if (item.parent_comment_id) {
                  if (!repliesMap[item.parent_comment_id]) {
                    repliesMap[item.parent_comment_id] = [];
                  }
                  repliesMap[item.parent_comment_id].push(mappedItem);
                } else {
                  topLevel.push(mappedItem);
                }
              });

              topLevel.forEach((top) => {
                top.replies = repliesMap[top.id] || [];
              });

              commentsByThread[tid] = topLevel;
            });
          }

          const cachedMap = new Map(cachedThreads.map((ct) => [String(ct.id), ct]));

          const mappedSupabase = threadsData.map((t: any) => {
            const cachedEntry = cachedMap.get(String(t.id));
            let threadComments = commentsByThread[t.id];
            if (!threadComments && Array.isArray(t.comments) && t.comments.length > 0) {
              threadComments = t.comments;
            } else if (!threadComments && Array.isArray(cachedEntry?.comments)) {
              threadComments = cachedEntry.comments;
            }

            return {
              id: t.id,
              title: t.title,
              content: t.content,
              category: t.category || 'General',
              genre: t.genre || 'Death Metal',
              primaryGenre: t.primary_genre || cachedEntry?.primaryGenre || 'Extreme Metal',
              author: t.author || t.author_name || 'Scene Member',
              authorAvatar: t.author_avatar || t.author_avatar_url || cachedEntry?.authorAvatar,
              userId: t.user_id,
              user_id: t.user_id,
              band_id: t.band_id || cachedEntry?.band_id || null,
              workspace_type: t.workspace_type || cachedEntry?.workspace_type || null,
              image: t.image_url || t.image || t.media_url,
              youtubeId: t.youtube_id,
              votes: t.votes ?? 1,
              createdAt: t.created_at || undefined,
              timeAgo: t.created_at ? new Date(t.created_at).toLocaleDateString() : 'Recently',
              comments: threadComments || [],
              userVote: userVotesMap[String(t.id)] ?? cachedEntry?.userVote ?? null,
            };
          });

          const supabaseIds = new Set(mappedSupabase.map((t) => String(t.id)));
          const localOnly = cachedThreads.filter((ct) => !supabaseIds.has(String(ct.id)));

          const combined = ensureSeedsMerged([...localOnly, ...mappedSupabase]);

          setForumThreads(combined);
          persistForumCache(combined);
        } else {
          const merged = ensureSeedsMerged(cachedThreads);
          if (merged.length > 0) {
            setForumThreads(merged);
            persistForumCache(merged);
          }
        }
      } catch (err) {
        console.warn('Supabase forum load error, fallback to local cache:', err);
        const merged = ensureSeedsMerged(cachedThreads);
        if (merged.length > 0) {
          setForumThreads(merged);
        }
      }
    }

    loadThreadsAndComments();
  }, [userProfile?.id]);

  // New Thread Form state
  const [showCreateThread, setShowCreateThread] = useState(false);
  const [newThreadTitle, setNewThreadTitle] = useState('');
  const [newThreadCategory, setNewThreadCategory] = useState('Album Art');
  const [newThreadPrimaryGenre, setNewThreadPrimaryGenre] = useState('Extreme Metal');
  const [newThreadMicroGenre, setNewThreadMicroGenre] = useState('Death Metal');
  const [newThreadContent, setNewThreadContent] = useState('');
  const [showThreadMediaInput, setShowThreadMediaInput] = useState(false);
  const [showThreadYoutubeInput, setShowThreadYoutubeInput] = useState(false);
  const [newThreadMediaUrl, setNewThreadMediaUrl] = useState('');
  const [newThreadYoutubeUrl, setNewThreadYoutubeUrl] = useState('');

  // Editing Thread State
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editThreadTitle, setEditThreadTitle] = useState('');
  const [editThreadContent, setEditThreadContent] = useState('');
  const [editThreadCategory, setEditThreadCategory] = useState('');
  const [editThreadPrimaryGenre, setEditThreadPrimaryGenre] = useState('Extreme Metal');
  const [editThreadGenre, setEditThreadGenre] = useState('');
  const [editThreadMediaUrl, setEditThreadMediaUrl] = useState('');
  const [editThreadYoutubeUrl, setEditThreadYoutubeUrl] = useState('');

  const handleStartEditThread = (thread: any) => {
    const matchedCluster = MASTER_GENRES.find((c) =>
      c.tags.some((tg) => tg.label.toLowerCase() === String(thread.genre || '').toLowerCase())
    );
    setEditingThreadId(thread.id);
    setEditThreadTitle(thread.title);
    setEditThreadContent(thread.content);
    setEditThreadCategory(thread.category || 'Album Art');
    setEditThreadPrimaryGenre(thread.primaryGenre || matchedCluster?.name || 'Extreme Metal');
    setEditThreadGenre(thread.genre || 'Death Metal');
    setEditThreadMediaUrl(thread.image || '');
    setEditThreadYoutubeUrl(thread.youtubeId || '');
  };

  const handleSaveThreadEdit = async (threadId: string) => {
    if (!editThreadTitle.trim() || !editThreadContent.trim()) {
      triggerNotification?.('Title and discussion content are required.');
      return;
    }

    let parsedYoutubeId: string | null = null;
    if (editThreadYoutubeUrl.trim()) {
      parsedYoutubeId = extractYouTubeVideoId(editThreadYoutubeUrl);
      if (!parsedYoutubeId) {
        triggerNotification?.('Please enter a valid YouTube link or 11-character video ID.');
        return;
      }
    }

    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            title: editThreadTitle.trim(),
            content: editThreadContent.trim(),
            category: editThreadCategory,
            primaryGenre: editThreadPrimaryGenre,
            genre: editThreadGenre,
            image: editThreadMediaUrl || undefined,
            youtubeId: parsedYoutubeId || undefined,
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    const supabase = getSupabase();
    if (supabase && isUUID(threadId)) {
      try {
        const updatePayload: Record<string, any> = {
          title: editThreadTitle.trim(),
          content: editThreadContent.trim(),
          category: editThreadCategory,
          primary_genre: editThreadPrimaryGenre,
          genre: editThreadGenre,
          image_url: editThreadMediaUrl || null,
          youtube_id: parsedYoutubeId,
        };
        let query = supabase.from('forum_threads').update(updatePayload).eq('id', threadId);
        if (userProfile?.id) {
          query = query.eq('user_id', userProfile.id);
        }
        let { error } = await query;
        if (error && isForumSchemaMissingColumnError(error)) {
          const coreUpdate = {
            title: editThreadTitle.trim(),
            content: editThreadContent.trim(),
            category: editThreadCategory,
            genre: editThreadGenre,
            image_url: editThreadMediaUrl || null,
            youtube_id: parsedYoutubeId,
          };
          let fallbackQuery = supabase.from('forum_threads').update(coreUpdate).eq('id', threadId);
          if (userProfile?.id) {
            fallbackQuery = fallbackQuery.eq('user_id', userProfile.id);
          }
          error = (await fallbackQuery).error;
        }
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
      } catch (e: any) {
        console.warn('Error updating thread in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Could not save thread edits to the server. Changes were reverted.');
        return;
      }
    }

    setEditingThreadId(null);
    triggerNotification?.('Discussion thread updated.');
  };

  const executeDeleteThread = async (threadId: string) => {
    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.filter((t) => t.id !== threadId);
      persistForumCache(updated);
      return updated;
    });
    if (expandedThreadId === threadId) {
      handleCloseExpandedThread();
    }
    setConfirmDelete(null);

    const supabase = getSupabase();
    if (supabase && isUUID(threadId)) {
      try {
        await supabase.from('forum_comments').delete().eq('thread_id', threadId);
        let delQuery = supabase.from('forum_threads').delete().eq('id', threadId);
        if (userProfile?.id) {
          delQuery = delQuery.eq('user_id', userProfile.id);
        }
        const { error } = await delQuery;
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
        triggerNotification?.('Discussion thread deleted.');
      } catch (e) {
        console.warn('Error deleting thread in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Failed to delete thread on server. Restored thread.');
      }
    }
  };

  // Editing Comments State
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');

  const handleStartEditComment = (comment: any) => {
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.text);
  };

  const handleSaveCommentEdit = async (threadId: string, commentId: string) => {
    if (!editingCommentText.trim()) return;
    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) =>
              c.id === commentId ? { ...c, text: editingCommentText.trim() } : c
            ),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });
    setEditingCommentId(null);

    const supabase = getSupabase();
    if (supabase && isUUID(commentId)) {
      try {
        let query = supabase
          .from('forum_comments')
          .update({ text: editingCommentText.trim() })
          .eq('id', commentId);
        if (userProfile?.id) {
          query = query.eq('user_id', userProfile.id);
        }
        const { error } = await query;
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error updating comment in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Failed to save comment edit. Reverted.');
      }
    }
  };

  const executeDeleteComment = async (threadId: string, commentId: string) => {
    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).filter((c: any) => c.id !== commentId),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });
    setConfirmDelete(null);

    const supabase = getSupabase();
    if (supabase && isUUID(commentId)) {
      try {
        await supabase.from('forum_comments').delete().eq('parent_comment_id', commentId);
        let delQuery = supabase.from('forum_comments').delete().eq('id', commentId);
        if (userProfile?.id) {
          delQuery = delQuery.eq('user_id', userProfile.id);
        }
        const { error } = await delQuery;
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error deleting comment in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Failed to delete comment. Restored.');
      }
    }
  };

  // Editing Replies State
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editingReplyText, setEditingReplyText] = useState('');

  const handleStartEditReply = (reply: any) => {
    setEditingReplyId(reply.id);
    setEditingReplyText(reply.text);
  };

  const handleSaveReplyEdit = async (threadId: string, commentId: string, replyId: string) => {
    if (!editingReplyText.trim()) return;
    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) => {
              if (c.id === commentId && c.replies) {
                return {
                  ...c,
                  replies: c.replies.map((r: any) =>
                    r.id === replyId ? { ...r, text: editingReplyText.trim() } : r
                  ),
                };
              }
              return c;
            }),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });
    setEditingReplyId(null);

    const supabase = getSupabase();
    if (supabase && isUUID(replyId)) {
      try {
        let query = supabase
          .from('forum_comments')
          .update({ text: editingReplyText.trim() })
          .eq('id', replyId);
        if (userProfile?.id) {
          query = query.eq('user_id', userProfile.id);
        }
        const { error } = await query;
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error updating reply in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Failed to save reply edit. Reverted.');
      }
    }
  };

  const executeDeleteReply = async (threadId: string, commentId: string, replyId: string) => {
    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) => {
              if (c.id === commentId && c.replies) {
                return {
                  ...c,
                  replies: c.replies.filter((r: any) => r.id !== replyId),
                };
              }
              return c;
            }),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });
    setConfirmDelete(null);

    const supabase = getSupabase();
    if (supabase && isUUID(replyId)) {
      try {
        let delQuery = supabase.from('forum_comments').delete().eq('id', replyId);
        if (userProfile?.id) {
          delQuery = delQuery.eq('user_id', userProfile.id);
        }
        const { error } = await delQuery;
        if (error) throw error;
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error deleting reply in Supabase:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Failed to delete reply. Restored.');
      }
    }
  };

  // Comment & Reply inputs
  const [threadCommentInput, setThreadCommentInput] = useState('');
  const [activeThreadReplyCommentId, setActiveThreadReplyCommentId] = useState<string | null>(null);
  const [threadReplyInputs, setThreadReplyInputs] = useState<Record<string, string>>({});

  const getAvatarCandidates = (name: string, threadObj?: any): string[] => {
    const cleanName = (name || '').replace(/^@+/, '').toLowerCase().trim();
    const myAvatar = identityScope.avatarUrl;

    const allKnownProfiles = [...(discoverProfiles || []), ...(allProfiles || [])];
    const matchedProfile = allKnownProfiles.find((p) => {
      if (!p) return false;
      if (threadObj?.userId && p.id && String(p.id) === String(threadObj.userId)) return true;
      if (threadObj?.user_id && p.id && String(p.id) === String(threadObj.user_id)) return true;
      const pName = (p?.name || '').toLowerCase().trim();
      const pHandle = (p?.handle || p?.console_handle || '').replace(/^@+/, '').toLowerCase().trim();
      return Boolean(cleanName && (pName === cleanName || pHandle === cleanName));
    });

    const matchedAvatar =
      matchedProfile?.avatar || matchedProfile?.avatar_url || matchedProfile?.profile_avatar;

    const ownerMatch = isUserOwner(name, threadObj);

    const rawList = ownerMatch
      ? [myAvatar, threadObj?.authorAvatar, matchedAvatar]
      : [threadObj?.authorAvatar, matchedAvatar];

    const seen = new Set<string>();
    const valid: string[] = [];
    for (const url of rawList) {
      if (isValidForumAvatarUrl(url) && !seen.has(url)) {
        seen.add(url);
        valid.push(url);
      }
    }
    return valid;
  };

  const renderAvatarForName = (name: string, threadObj?: any) => {
    if (!name) return null;
    const candidates = getAvatarCandidates(name, threadObj);
    return <ForumAuthorAvatar name={formatForumAuthor(name, threadObj)} candidates={candidates} />;
  };

  const handleShareThread = (thread: any, e?: React.MouseEvent) => {
    e?.stopPropagation();
    try {
      const shareUrl = `${window.location.origin}${window.location.pathname}?tab=forum&thread=${encodeURIComponent(
        String(thread.id)
      )}`;
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(shareUrl).catch(() => {});
      }
      triggerNotification?.('Forum thread link copied to clipboard.');
    } catch (_) {
      triggerNotification?.('Unable to copy share link.');
    }
  };

  const handleSubmitReport = (reason: string) => {
    if (!reportingTarget) return;
    if (handleReportSubmit) {
      handleReportSubmit({
        targetType: reportingTarget.type,
        targetId: reportingTarget.id,
        reason,
        label: reportingTarget.label,
      });
    } else {
      triggerNotification?.(`Violation report submitted (${reason}). Our moderators will review it.`);
    }
    setReportingTarget(null);
  };

  const handleCreateThread = async () => {
    if (!newThreadTitle.trim() || !newThreadContent.trim()) {
      triggerNotification?.('Please enter both a thread title and discussion content.');
      return;
    }

    let yId: string | undefined = undefined;
    if (newThreadYoutubeUrl.trim()) {
      const extracted = extractYouTubeVideoId(newThreadYoutubeUrl);
      if (!extracted) {
        triggerNotification?.('Please enter a valid YouTube link or 11-character video ID.');
        return;
      }
      yId = extracted;
    }

    const authorName = getEffectiveUserHandle();
    const rawAvatar = identityScope.avatarUrl;
    const avatarUrl = isValidForumAvatarUrl(rawAvatar) ? rawAvatar : '';
    const threadUUID = generateUUID();

    const newThread = {
      id: threadUUID,
      title: newThreadTitle.trim(),
      content: newThreadContent.trim(),
      category: newThreadCategory,
      genre: newThreadMicroGenre,
      primaryGenre: newThreadPrimaryGenre,
      author: authorName,
      authorAvatar: avatarUrl,
      userId: userProfile?.id,
      user_id: userProfile?.id,
      band_id: identityScope.bandId,
      workspace_type: identityScope.workspaceType,
      isUserCreated: true,
      image: newThreadMediaUrl || undefined,
      youtubeId: yId,
      createdAt: new Date().toISOString(),
      timeAgo: 'Just now',
      votes: 1,
      userVote: 'up' as const,
      comments: [],
    };

    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const next = [newThread, ...prev];
      const realCount = next.filter((t) => !isSeededForumThread(t)).length;
      const updated = realCount >= SEEDED_FORUM_THRESHOLD ? next.filter((t) => !isSeededForumThread(t)) : next;
      persistForumCache(updated);
      return updated;
    });
    setForumUserVote(userProfile?.id, threadUUID, 'up');

    const supabase = getSupabase();
    if (supabase) {
      try {
        const primaryPayload: any = {
          id: threadUUID,
          title: newThreadTitle.trim(),
          content: newThreadContent.trim(),
          category: newThreadCategory,
          genre: newThreadMicroGenre,
          primary_genre: newThreadPrimaryGenre,
          author: authorName,
          author_name: authorName,
          user_id: userProfile?.id || null,
          band_id: identityScope.bandId,
          workspace_type: identityScope.workspaceType,
          author_avatar: avatarUrl || null,
          image_url: newThreadMediaUrl || null,
          youtube_id: yId || null,
          votes: 1,
        };

        const { error } = await supabase.from('forum_threads').insert([primaryPayload]).select('*');

        if (error) {
          console.warn('Supabase primary forum_threads insert error:', error.message || error);
          // Schema fallback keeps user_id intact so ownership is never orphaned
          const fallbackPayload: any = {
            id: threadUUID,
            title: newThreadTitle.trim(),
            content: newThreadContent.trim(),
            category: newThreadCategory,
            genre: newThreadMicroGenre,
            author: authorName,
            user_id: userProfile?.id || null,
            author_avatar: avatarUrl || null,
            image_url: newThreadMediaUrl || null,
            youtube_id: yId || null,
            votes: 1,
          };
          const fallbackRes = await supabase.from('forum_threads').insert([fallbackPayload]).select('*');
          if (fallbackRes.error) {
            throw fallbackRes.error;
          }
        }
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Failed to insert into Supabase forum_threads:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        setForumUserVote(userProfile?.id, threadUUID, null);
        triggerNotification?.('Could not publish thread to server. Please try again.');
        return;
      }
    }

    window.dispatchEvent(new CustomEvent('nexus_onboarding_checklist_updated'));
    window.dispatchEvent(
      new CustomEvent('nexus_add_notification', {
        detail: {
          title: `Discussion Published: ${newThreadCategory}`,
          message: `Your thread "${newThreadTitle}" is live on the ${newThreadMicroGenre} board!`,
          type: 'mention',
          targetTab: 'forum',
          author: authorName,
          avatar: avatarUrl,
        },
      })
    );

    setNewThreadTitle('');
    setNewThreadContent('');
    setNewThreadMediaUrl('');
    setNewThreadYoutubeUrl('');
    setNewThreadPrimaryGenre('Extreme Metal');
    setNewThreadMicroGenre('Death Metal');
    setShowCreateThread(false);
    setExpandedThreadId(null);
    triggerNotification?.('Discussion thread published.');
  };

  const handleVote = async (threadId: string, type: 'up' | 'down') => {
    const curThread = forumThreads.find((t) => t.id === threadId);
    let updatedVotes = curThread?.votes ?? 0;
    let resolvedNewVote: 'up' | 'down' | null = null;

    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          let diff = 0;
          let newVote: 'up' | 'down' | null = type;
          if (t.userVote === type) {
            diff = type === 'up' ? -1 : 1;
            newVote = null;
          } else if (!t.userVote) {
            diff = type === 'up' ? 1 : -1;
          } else {
            diff = type === 'up' ? 2 : -2;
          }
          updatedVotes = Math.max(0, (Number(t.votes) || 0) + diff);
          resolvedNewVote = newVote;
          return {
            ...t,
            votes: updatedVotes,
            userVote: newVote,
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    setForumUserVote(userProfile?.id, threadId, resolvedNewVote);

    const supabase = getSupabase();
    if (supabase && isUUID(threadId)) {
      try {
        await supabase.from('forum_threads').update({ votes: updatedVotes }).eq('id', threadId);
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error updating votes in Supabase:', e);
      }
    }

    if (curThread && type === 'up' && resolvedNewVote === 'up') {
      window.dispatchEvent(
        new CustomEvent('nexus_add_notification', {
          detail: {
            title: 'Forum Thread Flame Reaction',
            message: `${identityScope.authorDisplay || 'A scene member'} gave a Flame reaction to "${curThread.title.slice(0, 40)}..."`,
            type: 'like',
            targetTab: 'forum',
            author: identityScope.authorDisplay || 'Scene Member',
            avatar: identityScope.avatarUrl,
          },
        })
      );
    }
  };

  const handleAddThreadComment = async (threadId: string) => {
    if (!threadCommentInput.trim()) return;
    const curThread = forumThreads.find((t) => t.id === threadId);
    const authorName = getEffectiveUserHandle();
    const commentText = threadCommentInput.trim();
    const commentUUID = generateUUID();

    const newComment = {
      id: commentUUID,
      author: authorName,
      authorAvatar: identityScope.avatarUrl || undefined,
      userId: userProfile?.id,
      user_id: userProfile?.id,
      band_id: identityScope.bandId,
      workspace_type: identityScope.workspaceType,
      isUserCreated: true,
      text: commentText,
      timeAgo: 'Just now',
      likes: 0,
      myVote: null,
      replies: [],
    };

    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: [...(t.comments || []), newComment],
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    const supabase = getSupabase();
    if (supabase && isUUID(threadId)) {
      try {
        const commentPayload: any = {
          id: commentUUID,
          thread_id: threadId,
          parent_comment_id: null,
          author_name: authorName,
          user_id: userProfile?.id || null,
          band_id: identityScope.bandId,
          workspace_type: identityScope.workspaceType,
          author_avatar: identityScope.avatarUrl || null,
          text: commentText,
          likes: 0,
        };
        const { error } = await supabase.from('forum_comments').insert([commentPayload]);
        if (error) {
          if (isForumSchemaMissingColumnError(error)) {
            const coreCommentPayload: any = {
              id: commentUUID,
              thread_id: threadId,
              parent_comment_id: null,
              author_name: authorName,
              user_id: userProfile?.id || null,
              text: commentText,
              likes: 0,
            };
            const retryRes = await supabase.from('forum_comments').insert([coreCommentPayload]);
            if (retryRes.error) throw retryRes.error;
          } else {
            throw error;
          }
        }
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error inserting comment to Supabase forum_comments:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Could not post comment to server. Please try again.');
        return;
      }
    }

    window.dispatchEvent(new CustomEvent('nexus_onboarding_checklist_updated'));
    window.dispatchEvent(
      new CustomEvent('nexus_add_notification', {
        detail: {
          title: 'New Comment on Forum Post',
          message: `${authorName} commented on "${curThread?.title.slice(0, 40) || 'Discussion'}": "${commentText.slice(0, 50)}..."`,
          type: 'comment',
          targetTab: 'forum',
          author: authorName,
          avatar: identityScope.avatarUrl,
        },
      })
    );

    setThreadCommentInput('');
  };

  const handleAddThreadReply = async (threadId: string, commentId: string) => {
    const rawText = threadReplyInputs[commentId];
    if (!rawText || !rawText.trim()) return;
    const text = rawText.trim();
    const curThread = forumThreads.find((t) => t.id === threadId);
    const authorName = getEffectiveUserHandle();
    const replyUUID = generateUUID();

    const newReply = {
      id: replyUUID,
      author: authorName,
      authorAvatar: identityScope.avatarUrl || undefined,
      userId: userProfile?.id,
      user_id: userProfile?.id,
      band_id: identityScope.bandId,
      workspace_type: identityScope.workspaceType,
      isUserCreated: true,
      text,
      timeAgo: 'Just now',
      likes: 0,
      myVote: null,
    };

    const previousThreads = forumThreads;
    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) => {
              if (c.id === commentId) {
                return {
                  ...c,
                  replies: c.replies ? [...c.replies, newReply] : [newReply],
                };
              }
              return c;
            }),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    const supabase = getSupabase();
    if (supabase && isUUID(threadId) && isUUID(commentId)) {
      try {
        const replyPayload: any = {
          id: replyUUID,
          thread_id: threadId,
          parent_comment_id: commentId,
          author_name: authorName,
          user_id: userProfile?.id || null,
          band_id: identityScope.bandId,
          workspace_type: identityScope.workspaceType,
          author_avatar: identityScope.avatarUrl || null,
          text,
          likes: 0,
        };
        const { error } = await supabase.from('forum_comments').insert([replyPayload]);
        if (error) {
          if (isForumSchemaMissingColumnError(error)) {
            const coreReplyPayload: any = {
              id: replyUUID,
              thread_id: threadId,
              parent_comment_id: commentId,
              author_name: authorName,
              user_id: userProfile?.id || null,
              text,
              likes: 0,
            };
            const retryRes = await supabase.from('forum_comments').insert([coreReplyPayload]);
            if (retryRes.error) throw retryRes.error;
          } else {
            throw error;
          }
        }
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error inserting reply to Supabase forum_comments:', e);
        setForumThreads(previousThreads);
        persistForumCache(previousThreads);
        triggerNotification?.('Could not post reply to server. Please try again.');
        return;
      }
    }

    window.dispatchEvent(new CustomEvent('nexus_onboarding_checklist_updated'));
    window.dispatchEvent(
      new CustomEvent('nexus_add_notification', {
        detail: {
          title: 'New Reply on Forum Comment',
          message: `${authorName} replied on thread "${curThread?.title.slice(0, 35) || 'Discussion'}": "${text.slice(0, 45)}..."`,
          type: 'comment',
          targetTab: 'forum',
          author: authorName,
          avatar: identityScope.avatarUrl,
        },
      })
    );

    setThreadReplyInputs((prev) => ({ ...prev, [commentId]: '' }));
    setActiveThreadReplyCommentId(null);
  };

  const handleVoteThreadComment = async (threadId: string, commentId: string, type: 'up' | 'down') => {
    let nextLikes = 0;
    let resolvedVote: 'up' | 'down' | null = null;

    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) => {
              if (c.id === commentId) {
                const currentVote = c.myVote;
                const newVote: 'up' | 'down' | null = currentVote === type ? null : type;
                let scoreChange = 0;
                if (currentVote === 'up') scoreChange -= 1;
                if (currentVote === 'down') scoreChange += 1;
                if (newVote === 'up') scoreChange += 1;
                if (newVote === 'down') scoreChange -= 1;
                nextLikes = Math.max(0, (c.likes || 0) + scoreChange);
                resolvedVote = newVote;
                return { ...c, myVote: newVote, likes: nextLikes };
              }
              return c;
            }),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    setForumCommentVote(userProfile?.id, commentId, resolvedVote);

    const supabase = getSupabase();
    if (supabase && isUUID(commentId)) {
      try {
        await supabase.from('forum_comments').update({ likes: nextLikes }).eq('id', commentId);
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error updating comment likes in Supabase:', e);
      }
    }
  };

  const handleVoteThreadReply = async (
    threadId: string,
    commentId: string,
    replyId: string,
    type: 'up' | 'down'
  ) => {
    let nextLikes = 0;
    let resolvedVote: 'up' | 'down' | null = null;

    setForumThreads((prev) => {
      const updated = prev.map((t) => {
        if (t.id === threadId) {
          return {
            ...t,
            comments: (t.comments || []).map((c: any) => {
              if (c.id === commentId && c.replies) {
                return {
                  ...c,
                  replies: c.replies.map((r: any) => {
                    if (r.id === replyId) {
                      const currentVote = r.myVote;
                      const newVote: 'up' | 'down' | null = currentVote === type ? null : type;
                      let scoreChange = 0;
                      if (currentVote === 'up') scoreChange -= 1;
                      if (currentVote === 'down') scoreChange += 1;
                      if (newVote === 'up') scoreChange += 1;
                      if (newVote === 'down') scoreChange -= 1;
                      nextLikes = Math.max(0, (r.likes || 0) + scoreChange);
                      resolvedVote = newVote;
                      return { ...r, myVote: newVote, likes: nextLikes };
                    }
                    return r;
                  }),
                };
              }
              return c;
            }),
          };
        }
        return t;
      });
      persistForumCache(updated);
      return updated;
    });

    setForumCommentVote(userProfile?.id, replyId, resolvedVote);

    const supabase = getSupabase();
    if (supabase && isUUID(replyId)) {
      try {
        await supabase.from('forum_comments').update({ likes: nextLikes }).eq('id', replyId);
        invalidateSupabaseQueryCache('forum:');
      } catch (e) {
        console.warn('Error updating reply likes in Supabase:', e);
      }
    }
  };

  const activeCircleLabel =
    forumPrimaryGenre === 'All'
      ? 'All Genres Collective'
      : forumMicroGenre === 'All'
        ? `All ${forumPrimaryGenre}`
        : forumMicroGenre;

  const isCircleSubscribed = forumMicroGenre !== 'All' && subscribedSpaces.includes(forumMicroGenre);

  const handleSelectTopicTab = (tabId: string) => {
    setExpandedThreadId(null);
    if (tabId === 'Hot') {
      setForumSort('hot');
      setForumCategory('All');
    } else if (tabId === 'New') {
      setForumSort('new');
      setForumCategory('All');
    } else if (tabId === 'Top') {
      setForumSort('top');
      setForumCategory('All');
    } else if (tabId === 'Unanswered') {
      setForumSort('unanswered');
      setForumCategory('All');
    } else {
      if (forumSort === 'unanswered') setForumSort('hot');
      setForumCategory(tabId);
    }
  };

  const isTopicTabActive = (tabId: string) => {
    if (tabId === 'Hot') return forumCategory === 'All' && forumSort === 'hot';
    if (tabId === 'New') return forumCategory === 'All' && forumSort === 'new';
    if (tabId === 'Top') return forumCategory === 'All' && forumSort === 'top';
    if (tabId === 'Unanswered') return forumCategory === 'All' && forumSort === 'unanswered';
    return forumCategory === tabId;
  };

  return (
    <div className="max-w-3xl mx-auto pb-28 sm:pb-24 animate-in fade-in duration-300">
      {/* Compact Sticky Header */}
      <div className="sticky top-0 z-20 bg-[#090a0f]/95 backdrop-blur-xl border-b border-zinc-800/80 px-4 sm:px-6 pt-2.5 pb-2">
        <div className="flex items-center justify-between gap-2 min-h-[42px]">
          <button
            type="button"
            onClick={() => setShowCircleSheet(true)}
            className="min-w-0 max-w-[66%] inline-flex items-center gap-1.5 bg-zinc-900/90 hover:bg-zinc-800/90 border border-zinc-800 hover:border-[#00ffcc]/50 rounded-xl px-3 py-1.5 text-xs font-bold text-white transition-all cursor-pointer"
            title="Switch Circle or Manage Subscriptions"
          >
            <span className="w-2 h-2 rounded-full bg-[#00ffcc] shrink-0" />
            <span className="truncate">{activeCircleLabel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowInlineSearch((prev) => !prev)}
              aria-label="Search forum discussions"
              className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                showInlineSearch || forumSearch.trim()
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/50 text-[#00ffcc]'
                  : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
              }`}
              title="Search discussions"
            >
              <Search className="w-4 h-4" />
            </button>

            <FirstTimeTooltip
              id="forum_new_discussion"
              title="Start a Discussion"
              tip="Post recommendations, gig reviews, album debates, or gear questions on forum boards."
              position="bottom"
              accentColor="emerald"
              triggerOn="hover"
            >
              <button
                type="button"
                onClick={() => {
                  setExpandedThreadId(null);
                  setShowCreateThread((prev) => !prev);
                }}
                className="min-h-[36px] px-3.5 py-1.5 bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] text-xs font-black uppercase tracking-wider rounded-xl transition-all duration-150 shadow-md shadow-[#00ffcc]/15 cursor-pointer inline-flex items-center gap-1 active:scale-95 whitespace-nowrap"
              >
                {showCreateThread ? (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>Close</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Post</span>
                  </>
                )}
              </button>
            </FirstTimeTooltip>
          </div>
        </div>

        {(showInlineSearch || forumSearch.trim().length > 0) && !showCreateThread && !expandedThreadId && (
          <div className="mt-2 relative animate-in fade-in duration-150">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              placeholder={`Search in ${activeCircleLabel} (titles, categories, genres, replies)...`}
              value={forumSearch}
              onChange={(e) => setForumSearch(e.target.value)}
              className="w-full bg-zinc-900/90 border border-zinc-800 focus:border-[#00ffcc]/50 rounded-xl py-2 pl-9 pr-8 text-xs text-white placeholder:text-zinc-500 focus:outline-none transition-colors"
            />
            {forumSearch && (
              <button
                type="button"
                onClick={() => setForumSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {!showCreateThread && !expandedThreadId && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {[
              { id: 'Hot', label: 'Hot', icon: Flame },
              { id: 'New', label: 'New', icon: Sparkles },
              { id: 'Top', label: 'Top', icon: Trophy },
              { id: 'Unanswered', label: 'Unanswered', icon: HelpCircle },
              { id: 'My Subscriptions', label: `Subscriptions (${subscribedSpaces.length})`, icon: Bell },
              { id: 'Album Art', label: 'Album Art', icon: null },
              { id: 'Album Reviews', label: 'Album Reviews', icon: null },
              { id: 'Show & Fest', label: 'Show & Fest', icon: null },
              { id: 'Gear & Rig', label: 'Gear & Rig', icon: null },
              { id: 'Recommendations', label: 'Recommendations', icon: null },
            ].map((tab) => {
              const active = isTopicTabActive(tab.id);
              const Icon = tab.icon;
              return (
                <button
                  key={`forum-tab-${tab.id}`}
                  type="button"
                  onClick={() => handleSelectTopicTab(tab.id)}
                  className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-bold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/50'
                      : 'bg-zinc-900/70 text-zinc-400 border border-zinc-800/80 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  {Icon && <Icon className={`w-3 h-3 ${active ? 'text-[#00ffcc]' : 'text-zinc-500'}`} />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline Report Picker Banner */}
      {reportingTarget && (
        <div className="mx-4 sm:mx-6 mt-3 px-4 py-3 rounded-xl bg-[#090a0f] border border-rose-500/45 flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-150">
          <div className="min-w-0">
            <span className="text-[10px] font-mono font-bold uppercase text-rose-400 block">
              Report {reportingTarget.type === 'forum_thread' ? 'Thread' : 'Comment'}
            </span>
            <span className="text-xs text-zinc-200 truncate block max-w-md">{reportingTarget.label}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {['Spam / Bot', 'Harassment', 'Off-Topic'].map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => handleSubmitReport(reason)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-[11px] font-bold text-rose-200 cursor-pointer transition-colors"
              >
                {reason}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setReportingTarget(null)}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 text-[11px] font-bold text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Circle Selector & Subscriptions Bottom Sheet / Modal */}
      {showCircleSheet && (
        <div className="fixed inset-0 z-[10010] flex items-end sm:items-center justify-center">
          <div onClick={() => setShowCircleSheet(false)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
          <div className="relative w-full sm:max-w-lg bg-[#090a0f] border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-2xl px-5 pt-3 pb-10 sm:pb-6 max-h-[85vh] overflow-y-auto shadow-2xl animate-in slide-in-from-bottom-4 duration-200">
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-3 sm:hidden" />

            <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-[#00ffcc]">
                  Circles & Subscriptions
                </h3>
                <p className="text-[11px] text-zinc-400">Switch music circles or manage followed boards</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCircleSheet(false)}
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
                aria-label="Close circles drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 pt-4">
              {forumMicroGenre !== 'All' && (
                <div className="flex items-center justify-between gap-3 bg-zinc-900/70 border border-zinc-800 rounded-xl px-3.5 py-2.5">
                  <div className="min-w-0">
                    <span className="text-[10px] font-mono uppercase text-zinc-500 block">Active Circle</span>
                    <span className="text-xs font-bold text-white truncate block">{forumMicroGenre}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleSubscribeSpace(forumMicroGenre)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-wide border transition-colors cursor-pointer ${
                      isCircleSubscribed
                        ? 'bg-[#00ffcc]/15 border-[#00ffcc]/50 text-[#00ffcc]'
                        : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                    }`}
                  >
                    {isCircleSubscribed ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#00ffcc]" />
                        <span>Subscribed</span>
                      </>
                    ) : (
                      <>
                        <BellPlus className="w-3.5 h-3.5 text-[#A855F7]" />
                        <span>Subscribe</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="space-y-2.5">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 block">
                  Select Circle
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setForumPrimaryGenre('All');
                      setForumMicroGenre('All');
                      setShowCircleSheet(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      forumPrimaryGenre === 'All'
                        ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc]'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    All Genres Collective
                  </button>
                  {MASTER_GENRES.map((cluster, idx) => (
                    <button
                      key={`sheet-cluster-${cluster.name}-${idx}`}
                      type="button"
                      onClick={() => {
                        setForumPrimaryGenre(cluster.name);
                        setForumMicroGenre('All');
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        forumPrimaryGenre === cluster.name
                          ? 'bg-[#A855F7]/20 border-[#A855F7]/60 text-purple-200'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {cluster.name}
                    </button>
                  ))}
                </div>

                {forumPrimaryGenre !== 'All' && (
                  <div className="pt-2 border-t border-zinc-800/70 space-y-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-500 block">
                      Sub-Circles in {forumPrimaryGenre}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setForumMicroGenre('All');
                          setShowCircleSheet(false);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                          forumMicroGenre === 'All'
                            ? 'bg-[#00ffcc] text-[#090a0f] border-[#00ffcc]'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        All {forumPrimaryGenre}
                      </button>
                      {MASTER_GENRES.find((c) => c.name === forumPrimaryGenre)?.tags.map((tag, tagIdx) => (
                        <button
                          key={`sheet-tag-${tag.id}-${tagIdx}`}
                          type="button"
                          onClick={() => {
                            setForumMicroGenre(tag.label);
                            setShowCircleSheet(false);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            forumMicroGenre === tag.label
                              ? 'bg-[#00ffcc] text-[#090a0f] border-[#00ffcc]'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                          }`}
                        >
                          {tag.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-zinc-800/80 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Bell className="w-3 h-3 text-[#00ffcc]" />
                    Subscribed Spaces ({subscribedSpaces.length})
                  </span>
                  {subscribedSpaces.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setForumCategory('My Subscriptions');
                        setShowCircleSheet(false);
                      }}
                      className="text-[11px] font-bold text-[#00ffcc] hover:underline cursor-pointer"
                    >
                      View Feed →
                    </button>
                  )}
                </div>

                {subscribedSpaces.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    No subscriptions yet. Pick any circle above to subscribe.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {subscribedSpaces.map((space, sIdx) => (
                      <div
                        key={`sheet-sub-${space}-${sIdx}`}
                        className="inline-flex items-center gap-1 bg-[#A855F7]/15 border border-[#A855F7]/40 text-purple-200 px-2.5 py-1 rounded-lg text-xs font-bold"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const parentCluster = MASTER_GENRES.find((c) =>
                              c.tags.some((tg) => tg.label === space)
                            );
                            if (parentCluster) {
                              setForumPrimaryGenre(parentCluster.name);
                              setForumMicroGenre(space);
                            } else {
                              setForumPrimaryGenre('All');
                              setForumMicroGenre('All');
                              setForumCategory(space);
                            }
                            setShowCircleSheet(false);
                          }}
                          className="hover:text-white cursor-pointer"
                        >
                          {space}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSubscribeSpace(space)}
                          className="text-purple-300 hover:text-white cursor-pointer ml-0.5 p-0.5"
                          title={`Unsubscribe from ${space}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Thread Modal Overlay */}
      {editingThreadId && (
        <div className="fixed inset-0 z-[10010] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#090a0f] border border-[#00ffcc]/40 rounded-2xl p-5 sm:p-6 w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-[#00ffcc] flex items-center gap-2">
                <Edit2 className="w-4 h-4" /> Edit Discussion Thread
              </h3>
              <button
                type="button"
                onClick={() => setEditingThreadId(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">Thread Title</label>
              <input
                type="text"
                value={editThreadTitle}
                onChange={(e) => setEditThreadTitle(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">Category Topic</label>
                <select
                  value={editThreadCategory}
                  onChange={(e) => setEditThreadCategory(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
                >
                  <option value="Album Art">Album Art</option>
                  <option value="Album Reviews">Album Reviews</option>
                  <option value="Show & Fest">Show & Fest</option>
                  <option value="Gear & Rig">Gear & Rig</option>
                  <option value="Recommendations">Recommendations</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">Music Genre Circle</label>
                <div className="flex gap-2">
                  <select
                    value={editThreadPrimaryGenre}
                    onChange={(e) => {
                      const nextPrimary = e.target.value;
                      setEditThreadPrimaryGenre(nextPrimary);
                      const firstTag =
                        MASTER_GENRES.find((c) => c.name === nextPrimary)?.tags[0]?.label || 'General';
                      setEditThreadGenre(firstTag);
                    }}
                    className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
                  >
                    {MASTER_GENRES.map((cluster, idx) => (
                      <option key={`edit-cluster-${cluster.name}-${idx}`} value={cluster.name}>
                        {cluster.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editThreadGenre}
                    onChange={(e) => setEditThreadGenre(e.target.value)}
                    className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
                  >
                    {(MASTER_GENRES.find((c) => c.name === editThreadPrimaryGenre)?.tags || []).map(
                      (tag, tagIdx) => (
                        <option key={`edit-tag-${tag.id}-${tagIdx}`} value={tag.label}>
                          {tag.label}
                        </option>
                      )
                    )}
                    {editThreadGenre &&
                      !(MASTER_GENRES.find((c) => c.name === editThreadPrimaryGenre)?.tags || []).some(
                        (tg) => tg.label === editThreadGenre
                      ) && <option value={editThreadGenre}>{editThreadGenre}</option>}
                  </select>
                </div>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">Thread Content</label>
              <textarea
                value={editThreadContent}
                onChange={(e) => setEditThreadContent(e.target.value)}
                rows={5}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60 resize-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                YouTube URL or Video ID (optional)
              </label>
              <input
                type="text"
                value={editThreadYoutubeUrl}
                onChange={(e) => setEditThreadYoutubeUrl(e.target.value)}
                placeholder="Paste YouTube URL or 11-character ID"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#A855F7]/60"
              />
            </div>
            <div>
              <NativeMediaUploader
                value={editThreadMediaUrl}
                onChange={setEditThreadMediaUrl}
                onNotify={triggerNotification}
                label="Attached Media (Image, Audio, or Video)"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setEditingThreadId(null)}
                className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-xs font-bold uppercase rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSaveThreadEdit(editingThreadId)}
                className="px-5 py-2 bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] text-xs font-black uppercase rounded-xl transition-colors cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Thread Form Box */}
      {showCreateThread ? (
        <div className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-5 mx-4 sm:mx-6 mt-4 mb-6 space-y-4 animate-in slide-in-from-top-4 duration-200">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black uppercase tracking-wider text-[#00ffcc]">
              Start a New Discussion Thread
            </h3>
            {identityScope.isBandWorkspace && (
              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-[#A855F7]/15 border border-[#A855F7]/40 text-purple-200">
                Posting as {identityScope.authorDisplay}
              </span>
            )}
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1.5">Thread Title</label>
            <input
              type="text"
              placeholder="e.g., Cryptopsy's new mix sounds incredibly punchy..."
              value={newThreadTitle}
              onChange={(e) => setNewThreadTitle(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1.5">Category Topic</label>
              <select
                value={newThreadCategory}
                onChange={(e) => setNewThreadCategory(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60 font-bold cursor-pointer"
              >
                <option value="Album Art">Album Art</option>
                <option value="Album Reviews">Album Reviews</option>
                <option value="Show & Fest">Show & Fest Discussion</option>
                <option value="Gear & Rig">Gear & Rig Talk</option>
                <option value="Recommendations">Recommendations / Recs</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1.5">Music Genre Circle</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={newThreadPrimaryGenre}
                  onChange={(e) => {
                    setNewThreadPrimaryGenre(e.target.value);
                    const firstTag =
                      MASTER_GENRES.find((c) => c.name === e.target.value)?.tags[0]?.label || 'General';
                    setNewThreadMicroGenre(firstTag);
                  }}
                  className="w-full sm:flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60 font-bold cursor-pointer"
                >
                  {MASTER_GENRES.map((cluster, idx) => (
                    <option key={`cluster-${cluster.name}-${idx}`} value={cluster.name}>
                      {cluster.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newThreadMicroGenre}
                  onChange={(e) => setNewThreadMicroGenre(e.target.value)}
                  className="w-full sm:flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60 font-bold cursor-pointer"
                >
                  {MASTER_GENRES.find((c) => c.name === newThreadPrimaryGenre)?.tags.map((tag, tagIdx) => (
                    <option key={`tag-${tag.id}-${tagIdx}`} value={tag.label}>
                      {tag.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1.5">Thread Content</label>
            <textarea
              placeholder="Type your discussion point in detail. Mention bands, venues, labels or dates..."
              value={newThreadContent}
              onChange={(e) => setNewThreadContent(e.target.value)}
              rows={5}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60 resize-none"
            />
          </div>

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setShowThreadMediaInput(!showThreadMediaInput);
                setShowThreadYoutubeInput(false);
              }}
              className={`flex items-center gap-1 text-[10px] uppercase font-bold px-3 py-1.5 rounded-lg transition-colors border cursor-pointer ${
                showThreadMediaInput || newThreadMediaUrl
                  ? 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/50'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
              }`}
            >
              <Upload className="w-3 h-3" /> + Upload Media / Track
            </button>
            <button
              type="button"
              onClick={() => {
                setShowThreadYoutubeInput(!showThreadYoutubeInput);
                setShowThreadMediaInput(false);
              }}
              className={`flex items-center gap-1 text-[10px] uppercase font-bold px-3 py-1.5 rounded-lg transition-colors border cursor-pointer ${
                showThreadYoutubeInput || newThreadYoutubeUrl
                  ? 'bg-[#A855F7]/20 text-purple-200 border-[#A855F7]/50'
                  : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
              }`}
            >
              <Youtube className="w-3 h-3 text-rose-500" /> + YouTube
            </button>
          </div>

          {(showThreadMediaInput || newThreadMediaUrl) && (
            <div className="mt-2 animate-in fade-in duration-200">
              <NativeMediaUploader
                value={newThreadMediaUrl}
                onChange={setNewThreadMediaUrl}
                onNotify={triggerNotification}
                label="Attach Image, Audio, or Video from Device"
              />
            </div>
          )}

          {showThreadYoutubeInput && (
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-2.5 flex gap-2 items-center animate-in fade-in duration-200 mt-2">
              <input
                type="text"
                value={newThreadYoutubeUrl}
                onChange={(e) => setNewThreadYoutubeUrl(e.target.value)}
                placeholder="Paste YouTube Video URL or 11-character ID"
                className="flex-1 bg-transparent text-xs text-zinc-200 placeholder-zinc-600 focus:outline-none"
              />
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateThread(false)}
              className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-bold uppercase rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreateThread}
              className="px-5 py-2 bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
            >
              Post Thread
            </button>
          </div>
        </div>
      ) : (
        <>
          {expandedThreadId ? (
            (() => {
              const thread =
                forumThreads.find((t) => String(t.id) === String(expandedThreadId)) ||
                BRUTAL_DEATH_METAL_HIGHLIGHTS.find((t) => String(t.id) === String(expandedThreadId));
              if (!thread) {
                return (
                  <div className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-6 mx-4 sm:mx-6 mt-4 text-center space-y-3">
                    <p className="text-xs font-mono text-zinc-400">Thread not found or has been removed.</p>
                    <button
                      type="button"
                      onClick={handleCloseExpandedThread}
                      className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold uppercase rounded-xl cursor-pointer"
                    >
                      Back to Forums
                    </button>
                  </div>
                );
              }
              const validYtId = extractYouTubeVideoId(thread.youtubeId);
              const isThreadConfirmingDelete =
                confirmDelete?.type === 'thread' && String(confirmDelete.threadId) === String(thread.id);

              return (
                <div className="bg-[#090a0f] border border-zinc-800 rounded-2xl p-4 sm:p-5 mx-4 sm:mx-6 mt-4 space-y-5 animate-in fade-in duration-200">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCloseExpandedThread}
                      className="flex items-center gap-1.5 text-xs font-bold uppercase text-zinc-400 hover:text-[#00ffcc] transition-colors cursor-pointer py-1"
                    >
                      <ArrowRight className="w-4 h-4 rotate-180" /> Back to Forums
                    </button>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => handleShareThread(thread, e)}
                        className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-[#00ffcc] rounded-lg text-[10px] font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3 h-3" /> Share
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReportingTarget({
                            id: String(thread.id),
                            type: 'forum_thread',
                            label: thread.title,
                          })
                        }
                        className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-rose-400 rounded-lg text-[10px] font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Flag className="w-3 h-3" /> Report
                      </button>

                      {isUserOwner(thread.author, thread) && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStartEditThread(thread)}
                            className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[#00ffcc] rounded-lg text-[10px] font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" /> Edit
                          </button>
                          {isThreadConfirmingDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => executeDeleteThread(thread.id)}
                                className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="px-2 py-1.5 bg-zinc-900 text-zinc-400 rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete({ type: 'thread', threadId: String(thread.id) })}
                              className="px-2.5 py-1.5 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-900/50 text-rose-400 rounded-lg text-[10px] font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#00ffcc] bg-[#00ffcc]/10 border border-[#00ffcc]/35 px-2.5 py-0.5 rounded-md">
                          {thread.category}
                        </span>
                        {thread.genre && (
                          <span className="text-[10px] font-black uppercase tracking-widest text-purple-300 bg-[#A855F7]/15 border border-[#A855F7]/40 px-2.5 py-0.5 rounded-md font-mono">
                            {thread.genre}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-zinc-500 font-mono">{thread.timeAgo}</span>
                    </div>
                    <h3 className="text-lg font-black text-white leading-snug">{thread.title}</h3>
                    <div className="flex items-center gap-2 flex-wrap">
                      {renderAvatarForName(thread.author, thread)}
                      <span className="text-xs text-zinc-300 font-bold">
                        posted by {formatForumAuthor(thread.author, thread)}
                      </span>
                      {renderForumAuthorBirthdayBadge(thread.author, thread, thread.id)}
                    </div>
                  </div>

                  <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap bg-zinc-950/70 p-4 rounded-xl border border-zinc-800/80 font-medium">
                    {thread.content}
                  </p>

                  {validYtId && (
                    <div className="w-full aspect-video rounded-xl overflow-hidden border border-zinc-800">
                      <iframe
                        width="100%"
                        height="100%"
                        src={`https://www.youtube.com/embed/${validYtId}?playsinline=1&enablejsapi=1`}
                        title="YouTube video player"
                        frameBorder="0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        onLoad={() => requestPauseSceneRadio('forum_media_play')}
                      ></iframe>
                    </div>
                  )}

                  {Array.isArray(thread.images) && thread.images.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mt-2">
                      {thread.images.map((imgUrl: string, idx: number) => (
                        <div key={`${thread.id}-img-${idx}`} className="space-y-1.5">
                          <div className="aspect-square w-full rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950">
                            <img
                              referrerPolicy="no-referrer"
                              src={imgUrl}
                              alt={thread.imageCaptions?.[idx] || `${thread.title || 'Thread'} cover ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          {thread.imageCaptions?.[idx] && (
                            <p className="text-[11px] font-semibold text-zinc-400 text-center">
                              {thread.imageCaptions[idx]}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {thread.image &&
                    (isAudioUrl(thread.image) ? (
                      <div className="w-full mt-2 p-3 bg-zinc-950/90 border border-[#00ffcc]/35 rounded-xl space-y-2 shadow-sm">
                        <div className="flex items-center gap-2 text-[#00ffcc] text-xs font-bold uppercase tracking-wider">
                          <Volume2 className="w-4 h-4 text-[#00ffcc]" /> Attached Music / Audio Track
                        </div>
                        <audio
                          controls
                          preload="none"
                          src={thread.image}
                          onPlay={() => requestPauseSceneRadio('forum_media_play')}
                          className="w-full h-9 rounded bg-zinc-900"
                        />
                      </div>
                    ) : isVideoUrl(thread.image) ? (
                      <div className="w-full mt-2 rounded-xl overflow-hidden border border-zinc-800 bg-black">
                        <video
                          controls
                          playsInline
                          preload="none"
                          src={thread.image}
                          onPlay={() => requestPauseSceneRadio('forum_media_play')}
                          className="w-full max-h-[500px]"
                        />
                      </div>
                    ) : (
                      <div className="w-full rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950 mt-2">
                        <img
                          referrerPolicy="no-referrer"
                          src={thread.image}
                          alt={thread.title || 'Thread attachment'}
                          className="w-full max-h-[680px] object-contain mx-auto"
                        />
                      </div>
                    ))}

                  <div className="flex items-center gap-3 py-2.5 border-y border-zinc-800/80 flex-wrap">
                    <div className="inline-flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-1 shadow-sm">
                      <button
                        type="button"
                        onClick={() => handleVote(thread.id, 'up')}
                        className={`p-1 hover:text-[#00ffcc] transition-colors cursor-pointer ${
                          thread.userVote === 'up' ? 'text-[#00ffcc] scale-110' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                        title="Upvote / Flame"
                      >
                        <Flame className="w-4 h-4 fill-current" />
                      </button>
                      <span className="text-xs font-mono font-black text-white px-1">{thread.votes}</span>
                      <button
                        type="button"
                        onClick={() => handleVote(thread.id, 'down')}
                        className={`p-1 hover:text-purple-400 transition-colors cursor-pointer ${
                          thread.userVote === 'down' ? 'text-[#A855F7] scale-110' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                        title="Downvote"
                      >
                        <Zap className="w-4 h-4 rotate-180 fill-current" />
                      </button>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs font-mono">
                      <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
                      <span>
                        {(thread.comments || []).length}{' '}
                        {(thread.comments || []).length === 1 ? 'Comment' : 'Comments'}
                      </span>
                    </span>
                  </div>

                  {/* Comments Section */}
                  <div className="space-y-4">
                    <h4 className="text-xs font-black uppercase text-zinc-400 tracking-wider">Comments</h4>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Add your voice to this thread..."
                        value={threadCommentInput}
                        onChange={(e) => setThreadCommentInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddThreadComment(thread.id);
                        }}
                        className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/60"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddThreadComment(thread.id)}
                        className="px-4 bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                      >
                        Comment
                      </button>
                    </div>

                    <div className="space-y-3.5 pt-2">
                      {(thread.comments || [])
                        .slice()
                        .reverse()
                        .map((comment: any, cIdx: number) => {
                          const isConfirmingComment =
                            confirmDelete?.type === 'comment' &&
                            String(confirmDelete.commentId) === String(comment.id);
                          return (
                            <div
                              key={comment.id ? `fcomm-${comment.id}-${cIdx}` : `fcomm-${cIdx}`}
                              className="bg-zinc-950/60 border border-[#00ffcc]/25 rounded-xl p-3.5 space-y-2 hover:border-[#00ffcc]/45 transition-all"
                            >
                              <div className="flex justify-between items-center gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  {renderAvatarForName(comment.author, comment)}
                                  <span className="text-xs font-black text-zinc-200 truncate">
                                    {formatForumAuthor(comment.author, comment)}
                                  </span>
                                  {renderForumAuthorBirthdayBadge(comment.author, comment, thread.id)}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="text-[9px] text-zinc-500 font-mono mr-1">
                                    {comment.timeAgo}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReportingTarget({
                                        id: String(comment.id),
                                        type: 'forum_comment',
                                        label: String(comment.text || '').slice(0, 60),
                                      })
                                    }
                                    className="min-h-[32px] min-w-[32px] p-1.5 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 transition-colors cursor-pointer"
                                    title="Report Comment"
                                  >
                                    <Flag className="w-3 h-3" />
                                  </button>
                                  {isUserOwner(comment.author, comment) && (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditComment(comment)}
                                        className="min-h-[32px] min-w-[32px] p-1.5 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-[#00ffcc] hover:bg-zinc-900 transition-colors cursor-pointer"
                                        title="Edit Comment"
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                      {isConfirmingComment ? (
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => executeDeleteComment(thread.id, comment.id)}
                                            className="px-2 py-1 bg-rose-600 text-white text-[10px] font-bold rounded-md cursor-pointer"
                                          >
                                            Confirm
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDelete(null)}
                                            className="px-2 py-1 bg-zinc-800 text-zinc-300 text-[10px] font-bold rounded-md cursor-pointer"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setConfirmDelete({
                                              type: 'comment',
                                              threadId: String(thread.id),
                                              commentId: String(comment.id),
                                            })
                                          }
                                          className="min-h-[32px] min-w-[32px] p-1.5 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-900 transition-colors cursor-pointer"
                                          title="Delete Comment"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {editingCommentId === comment.id ? (
                                <div className="flex gap-2 my-2 min-w-0">
                                  <input
                                    type="text"
                                    value={editingCommentText}
                                    onChange={(e) => setEditingCommentText(e.target.value)}
                                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveCommentEdit(thread.id, comment.id)}
                                    className="px-3 py-1 bg-[#00ffcc] text-[#090a0f] text-[10px] font-black rounded-lg cursor-pointer shrink-0"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingCommentId(null)}
                                    className="px-2.5 py-1 bg-zinc-800 text-zinc-300 text-[10px] font-bold rounded-lg cursor-pointer shrink-0"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <p className="text-xs text-zinc-300 ml-4 sm:ml-6 break-words">{comment.text}</p>
                              )}

                              {comment.replies && comment.replies.length > 0 && (
                                <div className="border-l border-[#A855F7]/40 pl-3 ml-4 sm:ml-6 mt-2 space-y-2 bg-black/25 p-2.5 rounded-lg">
                                  {comment.replies.map((rep: any, rIdx: number) => {
                                    const isConfirmingReply =
                                      confirmDelete?.type === 'reply' &&
                                      String(confirmDelete.replyId) === String(rep.id);
                                    return (
                                      <div
                                        key={rep.id ? `frep-${rep.id}-${rIdx}` : `frep-${rIdx}`}
                                        className="text-[11px] space-y-1 min-w-0"
                                      >
                                        <div className="flex justify-between items-center gap-2">
                                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                            {renderAvatarForName(rep.author, rep)}
                                            <span className="font-bold text-zinc-300 truncate">
                                              {formatForumAuthor(rep.author, rep)}
                                            </span>
                                            {renderForumAuthorBirthdayBadge(rep.author, rep, thread.id)}
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0">
                                            <span className="text-[8px] text-zinc-500 font-mono mr-1">
                                              {rep.timeAgo}
                                            </span>
                                            {isUserOwner(rep.author, rep) && (
                                              <div className="flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() => handleStartEditReply(rep)}
                                                  className="min-h-[32px] min-w-[32px] p-1.5 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-[#00ffcc] hover:bg-zinc-900 transition-colors cursor-pointer"
                                                  title="Edit Reply"
                                                >
                                                  <Edit2 className="w-3 h-3" />
                                                </button>
                                                {isConfirmingReply ? (
                                                  <div className="inline-flex items-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        executeDeleteReply(thread.id, comment.id, rep.id)
                                                      }
                                                      className="px-2 py-0.5 bg-rose-600 text-white text-[9px] font-bold rounded cursor-pointer"
                                                    >
                                                      Confirm
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => setConfirmDelete(null)}
                                                      className="px-2 py-0.5 bg-zinc-800 text-zinc-300 text-[9px] font-bold rounded cursor-pointer"
                                                    >
                                                      Cancel
                                                    </button>
                                                  </div>
                                                ) : (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setConfirmDelete({
                                                        type: 'reply',
                                                        threadId: String(thread.id),
                                                        commentId: String(comment.id),
                                                        replyId: String(rep.id),
                                                      })
                                                    }
                                                    className="min-h-[32px] min-w-[32px] p-1.5 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-900 transition-colors cursor-pointer"
                                                    title="Delete Reply"
                                                  >
                                                    <Trash2 className="w-3 h-3" />
                                                  </button>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {editingReplyId === rep.id ? (
                                          <div className="flex gap-2 my-1 min-w-0">
                                            <input
                                              type="text"
                                              value={editingReplyText}
                                              onChange={(e) => setEditingReplyText(e.target.value)}
                                              className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-[11px] text-white"
                                            />
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleSaveReplyEdit(thread.id, comment.id, rep.id)
                                              }
                                              className="px-2.5 py-1 bg-[#00ffcc] text-[#090a0f] text-[10px] font-black rounded cursor-pointer shrink-0"
                                            >
                                              Save
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingReplyId(null)}
                                              className="px-2 py-1 bg-zinc-800 text-zinc-300 text-[10px] font-bold rounded cursor-pointer shrink-0"
                                            >
                                              Cancel
                                            </button>
                                          </div>
                                        ) : (
                                          <p className="text-zinc-300 ml-4 sm:ml-6 break-words">{rep.text}</p>
                                        )}

                                        <div className="mt-1 flex items-center gap-2 ml-4 sm:ml-6">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleVoteThreadReply(thread.id, comment.id, rep.id, 'up')
                                            }
                                            className={`flex items-center gap-1.5 px-2 py-1 rounded transition-colors text-[10px] font-bold uppercase cursor-pointer ${
                                              rep.myVote === 'up'
                                                ? 'text-[#00ffcc] bg-[#00ffcc]/10 border border-[#00ffcc]/35'
                                                : 'text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800'
                                            }`}
                                          >
                                            <Flame
                                              className={`w-3 h-3 ${rep.myVote === 'up' ? 'fill-current' : ''}`}
                                            />{' '}
                                            {rep.likes || 0}
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="mt-2 ml-4 sm:ml-6 flex justify-between items-center">
                                <button
                                  type="button"
                                  onClick={() => handleVoteThreadComment(thread.id, comment.id, 'up')}
                                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-colors text-[10px] font-bold uppercase cursor-pointer ${
                                    comment.myVote === 'up'
                                      ? 'text-[#00ffcc] bg-[#00ffcc]/10 border border-[#00ffcc]/35'
                                      : 'text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800'
                                  }`}
                                >
                                  <Flame
                                    className={`w-3 h-3 ${comment.myVote === 'up' ? 'fill-current' : ''}`}
                                  />{' '}
                                  {comment.likes || 0}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveThreadReplyCommentId(
                                      activeThreadReplyCommentId === comment.id ? null : comment.id
                                    )
                                  }
                                  className="px-2 py-1 text-[10px] font-black uppercase text-[#A855F7] hover:text-purple-300 tracking-wider transition-colors cursor-pointer"
                                >
                                  {activeThreadReplyCommentId === comment.id ? 'Cancel' : 'Reply'}
                                </button>
                              </div>

                              {activeThreadReplyCommentId === comment.id && (
                                <div className="flex gap-2 mt-2 pt-2 border-t border-zinc-900 min-w-0">
                                  <input
                                    type="text"
                                    placeholder={`Reply to ${formatForumAuthor(comment.author, comment)}...`}
                                    value={threadReplyInputs[comment.id] || ''}
                                    onChange={(e) =>
                                      setThreadReplyInputs((prev) => ({
                                        ...prev,
                                        [comment.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleAddThreadReply(thread.id, comment.id);
                                    }}
                                    className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#00ffcc]/50"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAddThreadReply(thread.id, comment.id)}
                                    className="bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] px-3 rounded-lg text-[10px] font-black uppercase transition-colors cursor-pointer shrink-0"
                                  >
                                    Send
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="divide-y divide-zinc-800/80 border-b border-zinc-800/80">
              {(() => {
                const filteredList = filterAndSortForumThreads(forumThreads, {
                  category: forumCategory,
                  sort: forumSort,
                  primaryGenre: forumPrimaryGenre,
                  microGenre: forumMicroGenre,
                  subscribedSpaces,
                  searchQuery: forumSearch,
                });

                if (filteredList.length === 0) {
                  return (
                    <div className="text-center py-14 px-6 sm:px-8 space-y-3">
                      <MessageSquare className="w-8 h-8 text-zinc-600 mx-auto" />
                      <h4 className="text-sm font-bold uppercase text-white font-mono">No Discussions Found</h4>
                      <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                        No threads match your current filter or search criteria. Be the first to start a discussion!
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowCreateThread(true)}
                        className="px-4 py-2 bg-[#00ffcc] hover:bg-[#00ffcc]/90 text-[#090a0f] text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer"
                      >
                        + Start New Discussion
                      </button>
                    </div>
                  );
                }

                return filteredList.map((thread, tIdx) => {
                  const hasMultiImages = Array.isArray(thread.images) && thread.images.length > 0;
                  const hasImage = thread.image && !isAudioUrl(thread.image) && !isVideoUrl(thread.image);
                  const hasVideo = thread.image && isVideoUrl(thread.image);
                  const hasAudio = thread.image && isAudioUrl(thread.image);
                  const validYtId = extractYouTubeVideoId(thread.youtubeId);
                  const catAccent = getCategoryAccentClasses(thread.category);
                  const activity = getThreadActivityBadge(thread);
                  const highlighted = isThreadHighlighted(thread, forumThreads);
                  const commentsCount = Array.isArray(thread.comments) ? thread.comments.length : 0;

                  return (
                    <article
                      key={thread.id ? `thread-${thread.id}-${tIdx}` : `thread-${tIdx}`}
                      onClick={() => setExpandedThreadId(String(thread.id))}
                      className={`px-5 sm:px-7 py-4 hover:bg-zinc-950/70 active:bg-zinc-900/40 cursor-pointer transition-colors duration-150 flex flex-col gap-2.5 group ${
                        highlighted
                          ? 'bg-gradient-to-r from-[#00ffcc]/[0.07] via-[#090a0f] to-transparent border-l-2 border-l-[#00ffcc]'
                          : ''
                      }`}
                    >
                      {/* Tight Single-Row Metadata Header */}
                      <div className="flex items-center justify-between gap-2 min-w-0 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                          {renderAvatarForName(thread.author, thread)}

                          <span className="font-semibold text-zinc-200 truncate max-w-[115px] sm:max-w-[160px]">
                            {formatForumAuthor(thread.author, thread)}
                          </span>

                          {renderForumAuthorBirthdayBadge(thread.author, thread, thread.id)}

                          <span className="text-zinc-600 shrink-0" aria-hidden="true">
                            ·
                          </span>

                          <span className={`font-bold truncate shrink-0 ${catAccent.text}`}>
                            {thread.category}
                          </span>

                          {thread.genre && (
                            <>
                              <span className="text-zinc-600 shrink-0 hidden sm:inline" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-zinc-400 truncate max-w-[110px] hidden sm:inline">
                                {thread.genre}
                              </span>
                            </>
                          )}

                          <span className="text-zinc-600 shrink-0" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-zinc-500 font-mono text-[10px] shrink-0">
                            {thread.timeAgo}
                          </span>
                        </div>

                        {highlighted ? (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wide text-[#00ffcc] bg-[#00ffcc]/10 border border-[#00ffcc]/40 px-2 py-0.5 rounded-md whitespace-nowrap">
                            <Skull className="w-2.5 h-2.5 text-[#00ffcc]" />
                            <span>Highlighted</span>
                          </span>
                        ) : activity === 'trending' ? (
                          <span className="shrink-0 text-[10px] font-bold text-amber-300 whitespace-nowrap">
                            🔥 Trending
                          </span>
                        ) : activity === 'new_replies' ? (
                          <span className="shrink-0 text-[10px] font-bold text-[#00ffcc] whitespace-nowrap">
                            New Replies
                          </span>
                        ) : null}
                      </div>

                      <h3 className="text-[15px] sm:text-base font-bold text-white group-hover:text-[#00ffcc] transition-colors leading-snug">
                        {thread.title}
                      </h3>

                      {hasMultiImages ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                            {thread.images.map((imgUrl: string, idx: number) => (
                              <div key={`${thread.id}-card-img-${idx}`} className="space-y-1.5 min-w-0">
                                <div className="aspect-square w-full rounded-2xl overflow-hidden border border-zinc-800/80 bg-zinc-950">
                                  <img
                                    referrerPolicy="no-referrer"
                                    src={imgUrl}
                                    alt={thread.imageCaptions?.[idx] || `${thread.title || 'Album cover'} ${idx + 1}`}
                                    loading="lazy"
                                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                                  />
                                </div>
                                {thread.imageCaptions?.[idx] && (
                                  <p className="text-[11px] font-semibold text-zinc-300 truncate">
                                    {thread.imageCaptions[idx]}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                          {thread.content && (
                            <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{thread.content}</p>
                          )}
                        </div>
                      ) : hasImage ? (
                        <div className="space-y-2">
                          <div className="w-full rounded-2xl overflow-hidden border border-zinc-800/80 bg-zinc-950">
                            <img
                              referrerPolicy="no-referrer"
                              src={thread.image}
                              alt={thread.title || 'Forum attachment'}
                              loading="lazy"
                              className="w-full max-h-80 object-contain bg-zinc-950 mx-auto group-hover:scale-[1.01] transition-transform duration-300"
                            />
                          </div>
                          {thread.content && (
                            <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{thread.content}</p>
                          )}
                        </div>
                      ) : validYtId ? (
                        <div className="space-y-2">
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              requestPauseSceneRadio('forum_media_play');
                              setActiveInlineYoutubeIds((prev) => ({ ...prev, [String(thread.id)]: true }));
                            }}
                            className="relative w-full aspect-video max-h-72 rounded-2xl overflow-hidden border border-zinc-800/80 bg-black cursor-pointer"
                          >
                            {activeInlineYoutubeIds[String(thread.id)] ? (
                              <iframe
                                src={`https://www.youtube.com/embed/${validYtId}?autoplay=1&playsinline=1&enablejsapi=1`}
                                title={thread.title || 'YouTube Video'}
                                className="w-full h-full border-0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                              />
                            ) : (
                              <>
                                <img
                                  referrerPolicy="no-referrer"
                                  src={`https://img.youtube.com/vi/${validYtId}/hqdefault.jpg`}
                                  alt={thread.title || 'YouTube preview'}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-center justify-center">
                                  <div className="w-12 h-12 rounded-full bg-red-600/90 hover:bg-red-500 border border-white/30 backdrop-blur-sm flex items-center justify-center shadow-lg transition-colors">
                                    <PlayCircle className="w-6 h-6 text-white" />
                                  </div>
                                </div>
                                <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/80 border border-zinc-700/80 text-[10px] font-mono font-bold text-red-300">
                                  <Youtube className="w-3 h-3 text-red-500" />
                                  <span>Watch on YouTube</span>
                                </span>
                              </>
                            )}
                          </div>
                          {thread.content && (
                            <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{thread.content}</p>
                          )}
                        </div>
                      ) : hasVideo ? (
                        <div className="space-y-2">
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="relative w-full max-h-72 rounded-2xl overflow-hidden border border-zinc-800/80 bg-black flex items-center justify-center"
                          >
                            <video
                              controls
                              playsInline
                              preload="none"
                              src={thread.image}
                              onPlay={() => requestPauseSceneRadio('forum_media_play')}
                              className="w-full max-h-72 object-contain"
                            />
                          </div>
                          {thread.content && (
                            <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{thread.content}</p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {thread.content && (
                            <p className="text-xs sm:text-[13px] text-zinc-400 line-clamp-3 font-normal leading-relaxed">
                              {thread.content}
                            </p>
                          )}
                          {hasAudio && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="px-3 py-2 rounded-xl bg-zinc-900/90 border border-[#00ffcc]/30 space-y-1.5"
                            >
                              <div className="flex items-center gap-2 text-xs text-[#00ffcc]">
                                <Volume2 className="w-4 h-4 shrink-0" />
                                <span className="font-bold truncate">Attached Audio Track</span>
                              </div>
                              <audio
                                controls
                                preload="none"
                                src={thread.image}
                                onPlay={() => requestPauseSceneRadio('forum_media_play')}
                                className="w-full h-8 rounded bg-zinc-950"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Bottom Action Bar */}
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-zinc-400 w-full">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 bg-zinc-900/90 border border-zinc-800 hover:border-zinc-700 rounded-xl px-2 py-1 shadow-sm transition-colors shrink-0"
                          >
                            <button
                              type="button"
                              onClick={() => handleVote(thread.id, 'up')}
                              className={`p-0.5 transition-colors cursor-pointer ${
                                thread.userVote === 'up'
                                  ? 'text-[#00ffcc] scale-110'
                                  : 'text-zinc-400 hover:text-[#00ffcc]'
                              }`}
                              title="Upvote / Flame"
                            >
                              <Flame className="w-3.5 h-3.5 fill-current" />
                            </button>
                            <span className="font-mono tabular-nums font-black text-white text-[11px] px-1.5 min-w-[20px] text-center">
                              {thread.votes}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleVote(thread.id, 'down')}
                              className={`p-0.5 transition-colors cursor-pointer ${
                                thread.userVote === 'down'
                                  ? 'text-[#A855F7] scale-110'
                                  : 'text-zinc-400 hover:text-purple-400'
                              }`}
                              title="Downvote"
                            >
                              <Zap className="w-3.5 h-3.5 rotate-180 fill-current" />
                            </button>
                          </div>

                          <span className="inline-flex items-center gap-1.5 text-zinc-300 bg-zinc-900/90 border border-zinc-800 rounded-xl px-2.5 py-1 text-[11px] font-mono tabular-nums group-hover:text-white transition-colors whitespace-nowrap shrink-0">
                            <MessageSquare className="w-3.5 h-3.5 text-zinc-400" />
                            <span>{commentsCount}</span>
                          </span>

                          <button
                            type="button"
                            onClick={(e) => handleShareThread(thread, e)}
                            className="p-1.5 rounded-lg bg-zinc-900/90 border border-zinc-800 text-zinc-400 hover:text-[#00ffcc] transition-colors cursor-pointer shrink-0"
                            title="Copy thread link"
                            aria-label="Share thread"
                          >
                            <Share2 className="w-3 h-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReportingTarget({
                                id: String(thread.id),
                                type: 'forum_thread',
                                label: thread.title,
                              });
                            }}
                            className="p-1.5 rounded-lg bg-zinc-900/90 border border-zinc-800 text-zinc-400 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                            title="Report thread"
                            aria-label="Report thread"
                          >
                            <Flag className="w-3 h-3" />
                          </button>

                          {thread.genre && (
                            <span className="sm:hidden text-[10px] text-zinc-500 truncate max-w-[96px]">
                              {thread.genre}
                            </span>
                          )}
                        </div>

                        <span className="text-[11px] font-semibold text-zinc-500 group-hover:text-[#00ffcc] inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap">
                          <span>Open</span>
                          <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </div>
                    </article>
                  );
                });
              })()}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ForumView;
