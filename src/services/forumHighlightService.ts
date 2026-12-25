import { initialForumThreads } from '../data/forumMockData';
import { getSupabase } from './clientService';
import {
  FORUM_COMMENT_COLUMNS,
  FORUM_THREAD_COLUMNS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../lib/egressCircuitBreaker';

export interface ForumComment {
  id: string;
  author: string;
  authorAvatar?: string;
  userId?: string;
  user_id?: string;
  band_id?: string | null;
  workspace_type?: string | null;
  text: string;
  timeAgo: string;
  likes?: number;
  myVote?: 'up' | 'down' | null;
  parentCommentId?: string | null;
  replies?: any[];
}

export interface ForumHighlightThread {
  id: string;
  title: string;
  content: string;
  category: string;
  genre: string;
  primaryGenre?: string;
  author: string;
  authorAvatar?: string;
  userId?: string;
  user_id?: string;
  band_id?: string | null;
  workspace_type?: string | null;
  isUserCreated?: boolean;
  image?: string;
  images?: string[];
  imageCaptions?: string[];
  youtubeId?: string;
  timeAgo: string;
  created_at?: string;
  createdAt?: string;
  votes: number;
  userVote?: 'up' | 'down' | null;
  comments: ForumComment[];
}

export interface ForumSyncPayload {
  threadsData: any[];
  commentsData: any[];
  hadError?: boolean;
}

export interface ForumIdentityScope {
  isBandWorkspace: boolean;
  bandId: string | null;
  workspaceType: string;
  authorHandle: string;
  authorDisplay: string;
  avatarUrl: string;
}

export const FORUM_CACHE_KEY = 'nexus_forum_threads_cache';
export const FORUM_SYNC_CACHE_KEY = 'forum:sync:default';

const CORE_FORUM_THREAD_COLUMNS =
  'id, title, content, category, genre, author, user_id, image_url, youtube_id, votes, created_at';
const CORE_FORUM_COMMENT_COLUMNS =
  'id, thread_id, parent_comment_id, author_name, user_id, text, likes, created_at';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isForumUUID(val: unknown): boolean {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function isForumSchemaMissingColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').trim();
  if (code === '42703' || code === 'PGRST204') return true;
  const msg = String(err.message || err.details || '');
  return /column .* does not exist|could not find the .* column|42703/i.test(msg);
}

// Pre-seeded mock templates (retired non-extreme posts are purged; active extreme metal seeds stay in ForumsView until 10 real posts exist, never in Timeline Highlight Section)
export const LEGACY_MOCK_THREAD_IDS = new Set([
  't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8',
  't9', 't10', 't11', 't12', 't13', 't14',
]);

export const RETIRED_NON_EXTREME_TITLES = new Set([
  'bell witch live is a colossal, crushing, slow-motion experience',
  'knocked loose & gel tour is absolutely unhinged live',
  'd-beat drum patterns: favorite crust punk bands keeping it raw?',
  'the ultimate shoegaze guitar: jazzmaster vs. jaguar for tremolo arm glide',
  'this will destroy you - self titled: 15 year anniversary appreciation',
  'mortiis dungeon synth - classic medieval ambient masterpieces',
  'dark ambient starter pack: where to begin after lustmord?',
]);

export const LEGACY_MOCK_TITLES = new Set([
  "close to a world below's album art is a masterpiece. who is the artist?",
  'immolation - close to a world below: decades later',
  'maryland deathfest 2026 predictions and wishlist',
  'maryland deathfest 2027 confirmed lineup — which sets are mandatory?',
  'what gear did cryptopsy use on none so vile for that extreme speed?',
  "cosmic black metal: paysage d'hiver vs. alcest vs. darkspace",
  'the vintage 4-track raw tape sound of early norwegian black metal',
  'is electric wizard\'s "dopethrone" the heaviest record ever recorded?',
  'suffocation tearing through effigy of the forgotten live — unmatched tight picking',
  'last night in the basement pit — zero barricade grindcore & death metal chaos',
  "napalm death's scum vs. terrorizer's world downfall: purest grindcore blast blueprint",
  'basement rig check: peavey 5150 into a beat-up 4x12 + boss hm-2 chainsaw grind',
  'first-press black metal vinyl & xeroxed cassette demos on the table tonight',
  "carcass 'symphonies of sickness' vs. repulsion 'horrified': filthiest goregrind essential?",
  'raw 2nd-wave black metal tremolos: darkthrone, gorgoroth & bathory essentials',
  ...RETIRED_NON_EXTREME_TITLES,
]);

// Known IDs for all hardcoded pre-seeded templates & fallback BDM highlights
export const MOCK_THREAD_IDS = new Set([
  ...LEGACY_MOCK_THREAD_IDS,
  'bdm-h1',
  'bdm-h2',
]);

export const MAX_CURATED_HIGHLIGHTS = 3;
export const MAX_OTHER_HIGHLIGHTS = 2;

export const BRUTAL_DEATH_METAL_HIGHLIGHTS: ForumHighlightThread[] = [
  {
    id: 'bdm-h1',
    title: "Suffocation — Pierced From Within snare ping vs. Effigy's raw cavern mix",
    content:
      "Nothing touches that mid-90s Long Island / Morrisound brutality. Between Doug Cerrito's surgical dissonant sweeps and Mike Smith's blistering blasts, which mix crushes heavier in a live basement pit?",
    category: 'Gear & Rig',
    genre: 'Brutal Death Metal',
    primaryGenre: 'Extreme Metal',
    author: '@SlamVault',
    timeAgo: '3h ago',
    votes: 134,
    userVote: null,
    comments: [
      {
        id: 'bdm-c1',
        author: '@GraveRiff',
        text: 'That brass snare crack on Pierced cuts straight through drop-G mud every single time.',
        timeAgo: '1h ago',
        replies: [],
      },
    ],
  },
  {
    id: 'bdm-h2',
    title: 'Defeated Sanity & Devourment: guttural slam riff architecture breakdown',
    content:
      "From Molesting the Decapitated's sub-bass slam drops to Lille Gruber's unhinged time signatures—drop your heaviest brutal death metal pressings, snare-ping tones, or underground pit clips.",
    category: 'Album Reviews',
    genre: 'Brutal Death Metal',
    primaryGenre: 'Extreme Metal',
    author: '@GutturalPit',
    timeAgo: '5h ago',
    votes: 118,
    userVote: null,
    comments: [
      {
        id: 'bdm-c2',
        author: '@SubterraneanBlast',
        text: 'The tempo drop on Babykiller still caves in concrete. Pure primal slam weight.',
        timeAgo: '2h ago',
        replies: [],
      },
    ],
  },
];

export function resolveForumIdentityScope(
  userProfile?: any,
  activeBand?: any,
  portalRole?: string,
  profileHandle?: string,
  profileAvatarUrl?: string
): ForumIdentityScope {
  const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
  if (isBandWorkspace && activeBand) {
    const bandName = String(activeBand.name || userProfile?.band_name || 'Scene Band').trim();
    const rawHandle = String(activeBand.custom_slug || activeBand.handle || bandName).trim();
    const normalizedHandle = rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle.replace(/\s+/g, '_').toLowerCase()}`;
    const avatarCandidate =
      activeBand.avatar_url ||
      activeBand.logo_url ||
      activeBand.avatar ||
      '';
    return {
      isBandWorkspace: true,
      bandId: String(activeBand.id),
      workspaceType: 'band',
      authorHandle: bandName,
      authorDisplay: bandName || normalizedHandle,
      avatarUrl: typeof avatarCandidate === 'string' ? avatarCandidate : '',
    };
  }

  const rawHandle = String(
    userProfile?.console_handle ||
      profileHandle ||
      userProfile?.handle ||
      (userProfile?.name ? userProfile.name.replace(/\s+/g, '_').toLowerCase() : 'scene_member')
  ).trim();
  const authorHandle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const avatarCandidate =
    profileAvatarUrl ||
    userProfile?.avatar_url ||
    userProfile?.avatar ||
    userProfile?.profile_avatar ||
    '';

  return {
    isBandWorkspace: false,
    bandId: null,
    workspaceType: String(portalRole || userProfile?.account_type || 'personal'),
    authorHandle,
    authorDisplay: String(userProfile?.full_name || userProfile?.name || authorHandle).trim(),
    avatarUrl: typeof avatarCandidate === 'string' ? avatarCandidate : '',
  };
}

function getVotesStorageKey(prefix: string, userId?: string): string {
  const cleanUid = String(userId || 'anon').trim().toLowerCase() || 'anon';
  return `${prefix}_${cleanUid}`;
}

export function getForumUserVotesMap(userId?: string): Record<string, 'up' | 'down'> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = localStorage.getItem(getVotesStorageKey('nexus_forum_votes', userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setForumUserVote(
  userId: string | undefined,
  threadId: string | number,
  vote: 'up' | 'down' | null
): void {
  if (typeof window === 'undefined' || !window.localStorage || !threadId) return;
  try {
    const key = getVotesStorageKey('nexus_forum_votes', userId);
    const current = getForumUserVotesMap(userId);
    const idStr = String(threadId);
    if (vote === 'up' || vote === 'down') {
      current[idStr] = vote;
    } else {
      delete current[idStr];
    }
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function getForumCommentVotesMap(userId?: string): Record<string, 'up' | 'down'> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = localStorage.getItem(getVotesStorageKey('nexus_forum_comment_votes', userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function setForumCommentVote(
  userId: string | undefined,
  commentId: string | number,
  vote: 'up' | 'down' | null
): void {
  if (typeof window === 'undefined' || !window.localStorage || !commentId) return;
  try {
    const key = getVotesStorageKey('nexus_forum_comment_votes', userId);
    const current = getForumCommentVotesMap(userId);
    const idStr = String(commentId);
    if (vote === 'up' || vote === 'down') {
      current[idStr] = vote;
    } else {
      delete current[idStr];
    }
    localStorage.setItem(key, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function isRetiredNonExtremeMock(thread: any): boolean {
  if (!thread || thread.isUserCreated === true) return false;
  const title = String(thread.title || '').trim().toLowerCase();
  if (RETIRED_NON_EXTREME_TITLES.has(title)) return true;
  // Also catch stale cached copies of old t8-t14 IDs when their title isn't one of the new extreme metal titles
  const id = String(thread.id || '');
  if (['t8', 't9', 't10', 't11', 't12', 't13', 't14'].includes(id)) {
    const newSeed = initialForumThreads.find((s) => String(s.id) === id);
    if (newSeed && String(newSeed.title || '').trim().toLowerCase() !== title) {
      return true;
    }
  }
  return false;
}

export function isLegacyNonBdmMock(thread: any): boolean {
  if (!thread) return false;
  if (thread.isUserCreated === true) return false;
  const id = String(thread.id || '');
  if (LEGACY_MOCK_THREAD_IDS.has(id)) return true;
  const title = String(thread.title || '').trim().toLowerCase();
  if (LEGACY_MOCK_TITLES.has(title)) return true;
  return false;
}

/**
 * Checks if a forum thread/comment was created by the active identity (strictly scoped, no hardcoded owner bypasses).
 */
export function isUserForumThread(
  thread: ForumHighlightThread | any,
  userProfile?: any,
  currentUserName?: string,
  currentUserId?: string,
  activeBand?: any,
  portalRole?: string
): boolean {
  if (!thread) return false;

  const isBandWorkspace = portalRole === 'band' && Boolean(activeBand?.id);
  const activeBandId = activeBand?.id ? String(activeBand.id).trim().toLowerCase() : '';
  const itemBandId = thread.band_id ? String(thread.band_id).trim().toLowerCase() : '';

  if (isBandWorkspace && activeBandId && itemBandId) {
    return itemBandId === activeBandId;
  }

  // Direct user ID match
  const activeUid = String(currentUserId || userProfile?.id || '').trim().toLowerCase();
  const itemUid = String(thread.userId || thread.user_id || '').trim().toLowerCase();
  if (activeUid && itemUid) {
    return itemUid === activeUid;
  }

  // Explicit user-created flag (when item has no conflicting owner ID)
  if (thread.isUserCreated === true) return true;

  // Explicit handle/name match against active identity (ignoring generic fallback tokens)
  const rawAuthor = String(thread.author || '').toLowerCase().replace(/^@+/, '').trim();
  const genericTokens = new Set(['fan', 'scene member', 'scene_member', 'user', 'anonymous', 'you', 'anon']);
  if (rawAuthor && !genericTokens.has(rawAuthor)) {
    const candidates: (string | undefined)[] = [
      currentUserName,
      userProfile?.name,
      userProfile?.full_name,
      userProfile?.handle,
      userProfile?.console_handle,
      isBandWorkspace ? activeBand?.name : undefined,
      isBandWorkspace ? activeBand?.custom_slug : undefined,
      userProfile?.email ? userProfile.email.split('@')[0] : undefined,
    ];

    for (const c of candidates) {
      if (!c) continue;
      const cleanCandidate = String(c).toLowerCase().replace(/^@+/, '').trim();
      if (!cleanCandidate || genericTokens.has(cleanCandidate)) continue;
      if (rawAuthor === cleanCandidate) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks if a thread is a genuine forum post (never true for t1-t14 or bdm-h1/h2 mock templates)
 */
export function isRealForumThread(thread: ForumHighlightThread | any): boolean {
  if (!thread || !thread.id) return false;
  if (isLegacyNonBdmMock(thread)) return false;
  return !MOCK_THREAD_IDS.has(String(thread.id));
}

export function reconcileSeededMockThread<T extends Record<string, any>>(thread: T): T {
  if (!thread || thread.isUserCreated === true) return thread;
  const id = String(thread.id || '');
  if (!LEGACY_MOCK_THREAD_IDS.has(id)) return thread;
  const seed = initialForumThreads.find((s) => String(s.id) === id) as any;
  if (!seed) return thread;
  return {
    ...thread,
    title: seed.title,
    content: seed.content,
    image: seed.image,
    images: seed.images,
    imageCaptions: seed.imageCaptions,
    youtubeId: seed.youtubeId,
    comments:
      Array.isArray(thread.comments) && thread.comments.length > 0
        ? thread.comments
        : seed.comments || [],
  };
}

// Load forum threads from localStorage or fallback to initial extreme metal mock data
export function loadCachedForumThreads(): ForumHighlightThread[] {
  if (typeof window === 'undefined') return initialForumThreads as ForumHighlightThread[];
  try {
    const saved = localStorage.getItem(FORUM_CACHE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .filter((t) => t && !isRetiredNonExtremeMock(t))
          .map((t) => reconcileSeededMockThread(t));
        if (cleaned.length > 0) return cleaned;
      }
    }
  } catch (err) {
    console.warn('[forumHighlightService] Failed to parse cached threads:', err);
  }
  return initialForumThreads as ForumHighlightThread[];
}

// Save threads to localStorage and dispatch update event with optional source identifier
export function saveForumThreadsToCache(threads: ForumHighlightThread[], source: string = 'external') {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(FORUM_CACHE_KEY, JSON.stringify(threads));
    window.dispatchEvent(
      new CustomEvent('nexus_forum_cache_updated', {
        detail: { count: threads.length, source },
      })
    );
  } catch (err) {
    console.warn('[forumHighlightService] Failed to save threads to cache:', err);
  }
}

/**
 * Shared cached Supabase loader for forum_threads and forum_comments with 42703 column fallback.
 * Both ForumView and forumHighlightService consume this identical payload shape under 'forum:sync:default'.
 */
export async function fetchForumThreadsAndComments(
  supabaseClient?: any,
  options?: { threadsLimit?: number; commentsLimit?: number }
): Promise<ForumSyncPayload> {
  const supabase = supabaseClient || getSupabase();
  if (!supabase) {
    return { threadsData: [], commentsData: [], hadError: false };
  }

  const threadsLimit = options?.threadsLimit ?? 50;
  const commentsLimit = options?.commentsLimit ?? 150;

  return cachedSupabaseQuery<ForumSyncPayload>(
    FORUM_SYNC_CACHE_KEY,
    async () => {
      const fetchThreads = async () => {
        let res = await supabase
          .from('forum_threads')
          .select(FORUM_THREAD_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(threadsLimit);
        if (res.error && isForumSchemaMissingColumnError(res.error)) {
          res = await supabase
            .from('forum_threads')
            .select(CORE_FORUM_THREAD_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(threadsLimit);
        }
        if (res.error && isForumSchemaMissingColumnError(res.error)) {
          res = await supabase
            .from('forum_threads')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(threadsLimit);
        }
        return res;
      };

      const fetchComments = async () => {
        let res = await supabase
          .from('forum_comments')
          .select(FORUM_COMMENT_COLUMNS)
          .order('created_at', { ascending: true })
          .limit(commentsLimit);
        if (res.error && isForumSchemaMissingColumnError(res.error)) {
          res = await supabase
            .from('forum_comments')
            .select(CORE_FORUM_COMMENT_COLUMNS)
            .order('created_at', { ascending: true })
            .limit(commentsLimit);
        }
        if (res.error && isForumSchemaMissingColumnError(res.error)) {
          res = await supabase
            .from('forum_comments')
            .select('*')
            .order('created_at', { ascending: true })
            .limit(commentsLimit);
        }
        return res;
      };

      const [threadsRes, commentsRes] = await Promise.all([fetchThreads(), fetchComments()]);
      return {
        threadsData: Array.isArray(threadsRes?.data) ? threadsRes.data : [],
        commentsData: Array.isArray(commentsRes?.data) ? commentsRes.data : [],
        hadError: Boolean(threadsRes?.error),
      };
    },
    60_000,
    (res) => !res?.hadError
  );
}

/**
 * Asynchronously syncs forum threads from Supabase into local cache if connected
 */
export async function syncForumHighlightsFromSupabase(userId?: string): Promise<ForumHighlightThread[]> {
  try {
    if (isEgressCircuitBreakerActive()) return loadCachedForumThreads();
    const supabase = getSupabase();
    if (!supabase) return loadCachedForumThreads();

    const { threadsData, commentsData } = await fetchForumThreadsAndComments(supabase);

    if (threadsData && threadsData.length > 0) {
      const userVotesMap = getForumUserVotesMap(userId);
      const commentVotesMap = getForumCommentVotesMap(userId);
      const commentsByThread: Record<string, ForumComment[]> = {};

      if (commentsData && commentsData.length > 0) {
        const rawByThread: Record<string, any[]> = {};
        commentsData.forEach((c: any) => {
          const tid = c.thread_id;
          if (!tid) return;
          if (!rawByThread[tid]) rawByThread[tid] = [];
          rawByThread[tid].push(c);
        });

        Object.keys(rawByThread).forEach((tid) => {
          const topLevel: ForumComment[] = [];
          const repliesMap: Record<string, ForumComment[]> = {};
          rawByThread[tid].forEach((c: any) => {
            const mapped: ForumComment = {
              id: String(c.id),
              author: c.author_name || c.author || 'Scene Member',
              authorAvatar: c.author_avatar,
              userId: c.user_id,
              user_id: c.user_id,
              band_id: c.band_id || null,
              workspace_type: c.workspace_type || null,
              text: c.text || c.comment || c.content || '',
              timeAgo: c.created_at ? new Date(c.created_at).toLocaleDateString() : 'Recently',
              likes: c.likes ?? 0,
              myVote: commentVotesMap[String(c.id)] || null,
              parentCommentId: c.parent_comment_id || null,
              replies: [],
            };
            if (c.parent_comment_id) {
              if (!repliesMap[c.parent_comment_id]) repliesMap[c.parent_comment_id] = [];
              repliesMap[c.parent_comment_id].push(mapped);
            } else {
              topLevel.push(mapped);
            }
          });
          topLevel.forEach((top) => {
            top.replies = repliesMap[top.id] || [];
          });
          commentsByThread[tid] = topLevel;
        });
      }

      const cached = loadCachedForumThreads();
      const cachedMap = new Map<string, ForumHighlightThread>();
      cached.forEach((t) => cachedMap.set(String(t.id), t));

      threadsData.forEach((t: any) => {
        const idStr = String(t.id);
        const existing = cachedMap.get(idStr);
        const threadComments = commentsByThread[t.id] || (Array.isArray(t.comments) ? t.comments : []) || [];

        cachedMap.set(idStr, {
          id: idStr,
          title: t.title,
          content: t.content,
          category: t.category || 'General',
          genre: t.genre || 'Metal',
          primaryGenre: t.primary_genre,
          author: t.author_name || t.author || 'Scene Member',
          authorAvatar: t.author_avatar || t.author_avatar_url,
          userId: t.user_id,
          user_id: t.user_id,
          band_id: t.band_id || existing?.band_id || null,
          workspace_type: t.workspace_type || existing?.workspace_type || null,
          image: t.image_url || t.image || t.media_url,
          youtubeId: t.youtube_id,
          votes: t.votes ?? 1,
          timeAgo: t.created_at ? new Date(t.created_at).toLocaleDateString() : 'Recently',
          created_at: t.created_at,
          createdAt: t.created_at,
          comments: threadComments.length > 0 ? threadComments : (existing?.comments || []),
          userVote: userVotesMap[idStr] || existing?.userVote || null,
          isUserCreated: existing?.isUserCreated || (!MOCK_THREAD_IDS.has(idStr)),
        });
      });

      const updatedList = Array.from(cachedMap.values());
      saveForumThreadsToCache(updatedList, 'highlight_sync');
      return updatedList;
    }
  } catch (err) {
    console.warn('[forumHighlightService] Supabase sync error:', err);
  }
  return loadCachedForumThreads();
}

/**
 * Get curated highlights strictly capped to the user's post(s) + max 2 Brutal Death Metal others (<= 3 total):
 * Tier 1: Real posts made by the active user (ALWAYS #1 Spotlight!)
 * Tier 2: Up to 2 other real community threads (prioritizing Death/Brutal Death Metal)
 * Tier 3: Up to 2 Brutal Death Metal highlights when total real threads < 10
 */
export function getCuratedForumHighlights(
  limit = MAX_CURATED_HIGHLIGHTS,
  userProfile?: any,
  currentUserName?: string,
  currentUserId?: string,
  activeBand?: any,
  portalRole?: string
): ForumHighlightThread[] {
  const effectiveLimit = Math.max(1, Math.min(limit, MAX_CURATED_HIGHLIGHTS));
  const threads = loadCachedForumThreads();
  if (!threads || threads.length === 0) {
    return BRUTAL_DEATH_METAL_HIGHLIGHTS.slice(0, Math.min(MAX_OTHER_HIGHLIGHTS, effectiveLimit));
  }

  // Filter out any invalid items
  const validThreads = threads.filter((t) => t && t.id && t.title);

  const userRealThreads: ForumHighlightThread[] = [];
  const otherRealThreads: ForumHighlightThread[] = [];

  validThreads.forEach((t) => {
    const isReal = isRealForumThread(t);
    if (!isReal) return;
    if (isUserForumThread(t, userProfile, currentUserName, currentUserId, activeBand, portalRole)) {
      userRealThreads.push(t);
    } else {
      otherRealThreads.push(t);
    }
  });

  // Sort user's real posts (newest first, then most votes)
  userRealThreads.sort((a, b) => {
    const timeA = (a as any).created_at ? new Date((a as any).created_at).getTime() : 0;
    const timeB = (b as any).created_at ? new Date((b as any).created_at).getTime() : 0;
    if (timeA && timeB) return timeB - timeA;
    return (b.votes || 0) - (a.votes || 0);
  });

  // Sort other real posts (prioritizing Death/Brutal Death Metal, then engagement)
  const isBdmOrDeath = (t: ForumHighlightThread) => {
    const g = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
    return g.includes('brutal death') || g.includes('death metal') || g.includes('slam');
  };
  otherRealThreads.sort((a, b) => {
    const aBdm = isBdmOrDeath(a) ? 1 : 0;
    const bBdm = isBdmOrDeath(b) ? 1 : 0;
    if (bBdm !== aBdm) return bBdm - aBdm;
    const scoreA = (a.votes || 0) * 1.5 + (a.comments?.length || 0) * 4;
    const scoreB = (b.votes || 0) * 1.5 + (b.comments?.length || 0) * 4;
    return scoreB - scoreA;
  });

  const totalRealCount = userRealThreads.length + otherRealThreads.length;
  const userSlots = userRealThreads.slice(0, effectiveLimit);
  const maxOtherSlots = Math.min(MAX_OTHER_HIGHLIGHTS, Math.max(0, effectiveLimit - userSlots.length));

  const otherSlots: ForumHighlightThread[] = otherRealThreads.slice(0, maxOtherSlots);

  // Only pad with Brutal Death Metal highlights while total real posts < 10
  if (totalRealCount < 10 && otherSlots.length < maxOtherSlots) {
    const usedIds = new Set([...userSlots, ...otherSlots].map((t) => String(t.id)));
    for (const bdmThread of BRUTAL_DEATH_METAL_HIGHLIGHTS) {
      if (otherSlots.length >= maxOtherSlots) break;
      if (!usedIds.has(String(bdmThread.id))) {
        otherSlots.push(bdmThread);
        usedIds.add(String(bdmThread.id));
      }
    }
  }

  return [...userSlots, ...otherSlots].slice(0, effectiveLimit);
}

// Cast upvote/downvote directly from feed card & persist both locally and to Supabase
export function voteForumHighlight(
  threadId: string,
  targetVote: 'up' | 'down',
  userId?: string
): { updatedVotes: number; newUserVote: 'up' | 'down' | null } | null {
  const threads = loadCachedForumThreads();
  const votesMap = getForumUserVotesMap(userId);
  let index = threads.findIndex((t) => String(t.id) === String(threadId));
  if (index === -1) {
    const fallbackBdm = BRUTAL_DEATH_METAL_HIGHLIGHTS.find((b) => String(b.id) === String(threadId));
    if (!fallbackBdm) return null;
    threads.push({ ...fallbackBdm });
    index = threads.length - 1;
  }

  const currentThread = threads[index];
  const currentVote = votesMap[String(threadId)] ?? currentThread.userVote ?? null;
  let newVote: 'up' | 'down' | null = targetVote;
  let voteDelta = 0;

  if (currentVote === targetVote) {
    newVote = null;
    voteDelta = targetVote === 'up' ? -1 : 1;
  } else if (currentVote === 'up' && targetVote === 'down') {
    newVote = 'down';
    voteDelta = -2;
  } else if (currentVote === 'down' && targetVote === 'up') {
    newVote = 'up';
    voteDelta = 2;
  } else {
    newVote = targetVote;
    voteDelta = targetVote === 'up' ? 1 : -1;
  }

  const updatedVotes = Math.max(0, (currentThread.votes || 0) + voteDelta);
  threads[index] = {
    ...currentThread,
    votes: updatedVotes,
    userVote: newVote,
  };

  setForumUserVote(userId, threadId, newVote);
  saveForumThreadsToCache(threads, 'highlight_vote');

  const supabase = getSupabase();
  if (supabase && isForumUUID(threadId)) {
    Promise.resolve(supabase.from('forum_threads').update({ votes: updatedVotes }).eq('id', threadId))
      .then(() => invalidateSupabaseQueryCache('forum:'))
      .catch(() => {});
  }

  return { updatedVotes, newUserVote: newVote };
}

// Post a quick reply directly from the feed card & persist to cache + Supabase
export function addQuickCommentToThread(
  threadId: string,
  commentText: string,
  authorName = 'Scene Member',
  authorAvatar = '',
  userId?: string,
  bandId?: string | null,
  workspaceType?: string | null
): ForumComment | null {
  if (!commentText || !commentText.trim()) return null;

  const threads = loadCachedForumThreads();
  let index = threads.findIndex((t) => String(t.id) === String(threadId));
  if (index === -1) {
    const fallbackBdm = BRUTAL_DEATH_METAL_HIGHLIGHTS.find((b) => String(b.id) === String(threadId));
    if (!fallbackBdm) return null;
    threads.push({ ...fallbackBdm });
    index = threads.length - 1;
  }

  const formattedAuthor =
    workspaceType === 'band' && bandId
      ? authorName.trim()
      : authorName.startsWith('@')
        ? authorName
        : `@${authorName.replace(/\s+/g, '_')}`;

  const commentId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `fc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const newComment: ForumComment = {
    id: commentId,
    author: formattedAuthor,
    authorAvatar: authorAvatar || undefined,
    userId: userId || undefined,
    user_id: userId || undefined,
    band_id: bandId || null,
    workspace_type: workspaceType || null,
    text: commentText.trim(),
    timeAgo: 'Just now',
    likes: 0,
    replies: [],
  };

  const currentComments = Array.isArray(threads[index].comments) ? threads[index].comments : [];
  threads[index] = {
    ...threads[index],
    comments: [newComment, ...currentComments],
  };

  saveForumThreadsToCache(threads, 'highlight_comment');

  const supabase = getSupabase();
  if (supabase && isForumUUID(threadId) && isForumUUID(commentId)) {
    const payload: Record<string, any> = {
      id: commentId,
      thread_id: threadId,
      parent_comment_id: null,
      author_name: formattedAuthor,
      user_id: userId || null,
      author_avatar: authorAvatar || null,
      text: commentText.trim(),
      likes: 0,
      ...(bandId ? { band_id: bandId } : {}),
      ...(workspaceType ? { workspace_type: workspaceType } : {}),
    };
    Promise.resolve(supabase.from('forum_comments').insert([payload]))
      .then((res: any) => {
        if (res?.error && isForumSchemaMissingColumnError(res.error)) {
          const corePayload = {
            id: commentId,
            thread_id: threadId,
            parent_comment_id: null,
            author_name: formattedAuthor,
            user_id: userId || null,
            text: commentText.trim(),
            likes: 0,
          };
          return supabase.from('forum_comments').insert([corePayload]);
        }
      })
      .then(() => invalidateSupabaseQueryCache('forum:'))
      .catch(() => {});
  }

  return newComment;
}
