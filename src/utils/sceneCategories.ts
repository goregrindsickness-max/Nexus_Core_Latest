export type SceneCategoryId =
  | 'extreme_metal'
  | 'metal'
  | 'punk_hardcore'
  | 'hip_hop'
  | 'electronic'
  | 'comedy'
  | 'streetwear'
  | 'all_other';

export type FeedScope = 'following' | 'my_scene' | 'all_nexus';

export interface SceneCategoryOption {
  id: SceneCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SCENE_CATEGORY_OPTIONS: readonly SceneCategoryOption[] = [
  {
    id: 'extreme_metal',
    label: 'Extreme Metal',
    shortLabel: 'Extreme Metal',
    description: 'Death, Black, Grindcore, Slam, Brutal & Underground Extreme',
  },
  {
    id: 'metal',
    label: 'Metal / Hard Rock',
    shortLabel: 'Metal / Rock',
    description: 'Thrash, Doom, Heavy, Stoner, Prog & Hard Rock',
  },
  {
    id: 'punk_hardcore',
    label: 'Punk / Hardcore',
    shortLabel: 'Punk / HC',
    description: 'Hardcore, Beatdown, Crust, D-Beat, Oi! & DIY Punk',
  },
  {
    id: 'hip_hop',
    label: 'Hip-Hop / Rap',
    shortLabel: 'Hip-Hop / Rap',
    description: 'Underground Rap, Boom Bap, Trap, Horrorcore & Beats',
  },
  {
    id: 'electronic',
    label: 'Electronic',
    shortLabel: 'Electronic',
    description: 'Industrial, Darkwave, Synthwave, Techno, Bass & Noise',
  },
  {
    id: 'comedy',
    label: 'Comedy / Spoken Word',
    shortLabel: 'Comedy / Talk',
    description: 'Stand-Up, Live Podcasts, Spoken Word & Storytelling',
  },
  {
    id: 'streetwear',
    label: 'Streetwear / Merch',
    shortLabel: 'Streetwear',
    description: 'Bootleg Apparel, Screenprint Drops, Brands & Merch Culture',
  },
  {
    id: 'all_other',
    label: 'Other / Multi-Scene',
    shortLabel: 'Multi-Scene',
    description: 'Cross-Genre, Experimental, Visual Arts & Multi-Scene',
  },
] as const;

const SCENE_OPTION_BY_ID = new Map<SceneCategoryId, SceneCategoryOption>(
  SCENE_CATEGORY_OPTIONS.map((opt) => [opt.id, opt])
);

const SCENE_ALIAS_TO_ID: Record<string, SceneCategoryId> = {
  extreme_metal: 'extreme_metal',
  'extreme metal': 'extreme_metal',
  extreme: 'extreme_metal',
  metal: 'metal',
  'metal / hard rock': 'metal',
  'metal/hard rock': 'metal',
  hard_rock: 'metal',
  'hard rock': 'metal',
  punk_hardcore: 'punk_hardcore',
  'punk / hardcore': 'punk_hardcore',
  'punk/hardcore': 'punk_hardcore',
  punk: 'punk_hardcore',
  hardcore: 'punk_hardcore',
  hip_hop: 'hip_hop',
  'hip-hop': 'hip_hop',
  'hip hop': 'hip_hop',
  'hip-hop / rap': 'hip_hop',
  rap: 'hip_hop',
  electronic: 'electronic',
  edm: 'electronic',
  industrial: 'electronic',
  synth: 'electronic',
  comedy: 'comedy',
  'comedy / spoken word': 'comedy',
  spoken_word: 'comedy',
  'spoken word': 'comedy',
  streetwear: 'streetwear',
  'streetwear / merch': 'streetwear',
  merch: 'streetwear',
  all_other: 'all_other',
  other: 'all_other',
  'other / multi-scene': 'all_other',
  multi_scene: 'all_other',
  'multi-scene': 'all_other',
};

export function normalizeSceneCategory(value: unknown): SceneCategoryId | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  return SCENE_ALIAS_TO_ID[trimmed] || null;
}

export function getSceneCategoryOption(value: unknown): SceneCategoryOption | null {
  const id = normalizeSceneCategory(value);
  if (!id) return null;
  return SCENE_OPTION_BY_ID.get(id) || null;
}

export function getSceneCategoryLabel(value: unknown): string | null {
  return getSceneCategoryOption(value)?.label || null;
}

export function getSceneCategoryShortLabel(value: unknown): string | null {
  return getSceneCategoryOption(value)?.shortLabel || null;
}

const EXTREME_METAL_PATTERNS = [
  /brutal\s*death/i,
  /death\s*metal/i,
  /black\s*metal/i,
  /grindcore/i,
  /goregrind/i,
  /pornogrind/i,
  /mincecore/i,
  /cybergrind/i,
  /noisecore/i,
  /\bslam\b/i,
  /deathcore/i,
  /war\s*metal/i,
  /funeral\s*doom/i,
  /blackened/i,
  /\bosdm\b/i,
  /old\s*school\s*death/i,
  /technical\s*death/i,
  /melodic\s*death/i,
  /death-?doom/i,
  /death\/?thrash/i,
  /death\s*n\s*roll/i,
  /powerviolence/i,
  /\bsludge\b/i,
];

const PUNK_HARDCORE_PATTERNS = [
  /\bhardcore\b/i,
  /\bpunk\b/i,
  /beatdown/i,
  /\bcrust\b/i,
  /d-?beat/i,
  /crossover/i,
  /metallic\s*hardcore/i,
  /post-?hardcore/i,
  /\bska\b/i,
  /oi!/i,
  /\bemo\b/i,
];

const METAL_PATTERNS = [
  /\bmetal\b/i,
  /\bthrash\b/i,
  /\bdoom\b/i,
  /stoner/i,
  /nwobhm/i,
  /speed\s*metal/i,
  /heavy\s*metal/i,
  /prog(ressive)?\s*metal/i,
  /groove\s*metal/i,
  /metalcore/i,
  /\bdjent\b/i,
  /hard\s*rock/i,
  /\brock\b/i,
];

const HIP_HOP_PATTERNS = [
  /hip[\s-]?hop/i,
  /\brap\b/i,
  /boom\s*bap/i,
  /\btrap\b/i,
  /horrorcore/i,
  /phonk/i,
  /drill/i,
  /\bmc\b/i,
];

const ELECTRONIC_PATTERNS = [
  /electronic/i,
  /industrial/i,
  /synthwave/i,
  /darkwave/i,
  /techno/i,
  /\bhouse\b/i,
  /drum\s*(&|and|n)\s*bass/i,
  /dubstep/i,
  /\bebm\b/i,
  /harsh\s*noise/i,
  /ambient/i,
  /witch\s*house/i,
];

const COMEDY_PATTERNS = [
  /comedy/i,
  /stand[\s-]?up/i,
  /spoken\s*word/i,
  /podcast/i,
  /improv/i,
];

const STREETWEAR_PATTERNS = [
  /streetwear/i,
  /bootleg\s*(apparel|tee|shirt|merch)/i,
  /screenprint/i,
  /fashion/i,
  /apparel\s*brand/i,
];

function flattenGenreInput(input: unknown): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.flatMap((item) => flattenGenreInput(item));
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return flattenGenreInput(parsed);
      } catch {
        // fall through to comma/slash split
      }
    }
    return trimmed
      .split(/[,;|•]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Safely infers a canonical scene_category from existing genre_tags / micro_genres /
 * genre strings ONLY as a fallback when an entity has no explicit scene_category set.
 */
export function inferSceneCategoryFromGenres(...sources: unknown[]): SceneCategoryId | null {
  const tokens = sources.flatMap((src) => flattenGenreInput(src));
  if (tokens.length === 0) return null;

  const combined = tokens.join(' | ');

  if (EXTREME_METAL_PATTERNS.some((rx) => rx.test(combined))) return 'extreme_metal';
  if (HIP_HOP_PATTERNS.some((rx) => rx.test(combined))) return 'hip_hop';
  if (COMEDY_PATTERNS.some((rx) => rx.test(combined))) return 'comedy';
  if (STREETWEAR_PATTERNS.some((rx) => rx.test(combined))) return 'streetwear';
  if (ELECTRONIC_PATTERNS.some((rx) => rx.test(combined))) return 'electronic';
  if (PUNK_HARDCORE_PATTERNS.some((rx) => rx.test(combined))) return 'punk_hardcore';
  if (METAL_PATTERNS.some((rx) => rx.test(combined))) return 'metal';

  return null;
}

/**
 * Resolves the effective scene_category for a profile, band, or label.
 * Always honors an explicit `scene_category` value first and never overwrites it;
 * only falls back to genre inference when `scene_category` is NULL/unset.
 */
export function resolveEntitySceneCategory(entity: any): SceneCategoryId | null {
  if (!entity || typeof entity !== 'object') return null;
  const explicit =
    normalizeSceneCategory(entity.scene_category) ||
    normalizeSceneCategory(entity.sceneCategory);
  if (explicit) return explicit;

  return inferSceneCategoryFromGenres(
    entity.micro_genres,
    entity.genre_tags,
    entity.favorite_genres,
    entity.genres,
    entity.genre
  );
}

// --- Offline-safe local storage helpers (zero extra egress) ---
const SCENE_OFFLINE_STORAGE_PREFIX = 'nexus_scene_category_v1:';
const FEED_SCOPE_STORAGE_PREFIX = 'nexus_feed_scope_v1:';

export function loadSceneCategoryOffline(entityKey?: string | null): SceneCategoryId | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const key = String(entityKey || '').trim();
  if (!key) return null;
  try {
    return normalizeSceneCategory(
      window.localStorage.getItem(`${SCENE_OFFLINE_STORAGE_PREFIX}${key}`)
    );
  } catch {
    return null;
  }
}

export function saveSceneCategoryOffline(
  entityKey?: string | null,
  sceneCategory?: SceneCategoryId | string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = String(entityKey || '').trim();
  if (!key) return;
  const normalized = normalizeSceneCategory(sceneCategory);
  try {
    if (normalized) {
      window.localStorage.setItem(`${SCENE_OFFLINE_STORAGE_PREFIX}${key}`, normalized);
    } else {
      window.localStorage.removeItem(`${SCENE_OFFLINE_STORAGE_PREFIX}${key}`);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeFeedScope(value: unknown): FeedScope {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'following' || raw === 'followed') return 'following';
  if (raw === 'my_scene' || raw === 'scene') return 'my_scene';
  return 'all_nexus';
}

export function loadFeedScopeOffline(userId?: string | null): FeedScope {
  if (typeof window === 'undefined' || !window.localStorage) return 'all_nexus';
  const key = String(userId || 'anon').trim();
  try {
    return normalizeFeedScope(window.localStorage.getItem(`${FEED_SCOPE_STORAGE_PREFIX}${key}`));
  } catch {
    return 'all_nexus';
  }
}

export function saveFeedScopeOffline(userId?: string | null, scope?: FeedScope): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = String(userId || 'anon').trim();
  try {
    window.localStorage.setItem(`${FEED_SCOPE_STORAGE_PREFIX}${key}`, normalizeFeedScope(scope));
  } catch {
    // Ignore storage quota errors
  }
}

export interface PostSceneLookup {
  bands?: any[];
  allProfiles?: any[];
  discoverProfiles?: any[];
  userProfile?: any;
  activeBand?: any;
}

export function resolvePostSceneCategory(
  post: any,
  lookup?: PostSceneLookup
): SceneCategoryId | null {
  if (!post || typeof post !== 'object') return null;

  const rawData =
    typeof post.data === 'string'
      ? (() => {
          try {
            return JSON.parse(post.data);
          } catch {
            return {};
          }
        })()
      : post.data || {};

  // 1. Explicit scene_category stamped directly on post or nested author payload
  const directExplicit =
    normalizeSceneCategory(post.scene_category) ||
    normalizeSceneCategory(post.sceneCategory) ||
    normalizeSceneCategory(rawData.scene_category) ||
    normalizeSceneCategory(rawData.sceneCategory) ||
    normalizeSceneCategory(post.author?.scene_category) ||
    normalizeSceneCategory(post.author?.sceneCategory);
  if (directExplicit) return directExplicit;

  // 2. Match against already-loaded band / profile directory caches (zero extra egress)
  const postBandId = String(
    post.band_id || post.bandId || rawData.band_id || rawData.bandId || post.author?.band_id || ''
  ).trim();
  const postAuthorId = String(
    post.author?.id || post.author_id || post.authorId || post.profile_id || post.user_id || rawData.author?.id || ''
  ).trim();
  const postAuthorNameLower = String(
    post.author?.name || post.authorName || rawData.author?.name || ''
  )
    .trim()
    .toLowerCase();

  if (lookup) {
    if (postBandId) {
      if (lookup.activeBand && String(lookup.activeBand.id || '') === postBandId) {
        const s = resolveEntitySceneCategory(lookup.activeBand);
        if (s) return s;
      }
      const matchedBand = (lookup.bands || []).find(
        (b: any) => String(b?.id || '') === postBandId
      );
      if (matchedBand) {
        const s = resolveEntitySceneCategory(matchedBand);
        if (s) return s;
      }
    }

    if (postAuthorId) {
      if (lookup.userProfile && String(lookup.userProfile.id || '') === postAuthorId) {
        const s = resolveEntitySceneCategory(lookup.userProfile);
        if (s) return s;
      }
      const matchedProfile =
        (lookup.allProfiles || []).find((p: any) => String(p?.id || '') === postAuthorId) ||
        (lookup.discoverProfiles || []).find((p: any) => String(p?.id || '') === postAuthorId);
      if (matchedProfile) {
        const s = resolveEntitySceneCategory(matchedProfile);
        if (s) return s;
      }
    }

    if (postAuthorNameLower) {
      const matchedBandByName = (lookup.bands || []).find(
        (b: any) =>
          String(b?.band_name || b?.name || '')
            .trim()
            .toLowerCase() === postAuthorNameLower
      );
      if (matchedBandByName) {
        const s = resolveEntitySceneCategory(matchedBandByName);
        if (s) return s;
      }
      const matchedDiscover = (lookup.discoverProfiles || []).find(
        (p: any) =>
          String(p?.name || p?.display_name || p?.band_name || '')
            .trim()
            .toLowerCase() === postAuthorNameLower
      );
      if (matchedDiscover) {
        const s = resolveEntitySceneCategory(matchedDiscover);
        if (s) return s;
      }
    }
  }

  // 3. Safe genre-tag fallback from post payload itself
  return inferSceneCategoryFromGenres(
    post.micro_genres,
    post.genre_tags,
    post.genre,
    post.author?.micro_genres,
    post.author?.genre_tags,
    post.author?.genre,
    rawData.micro_genres,
    rawData.genre_tags,
    rawData.genre,
    post.songData?.genre,
    rawData.songData?.genre,
    post.albumData?.genre,
    rawData.albumData?.genre
  );
}

export interface FilterPostsByFeedScopeParams<T = any> {
  posts: T[];
  feedScope: FeedScope;
  userSceneCategory?: string | null;
  isFollowedOrSelf: (post: T) => boolean;
  lookup?: PostSceneLookup;
}

export interface FilterPostsByFeedScopeResult<T = any> {
  posts: T[];
  effectiveScope: FeedScope;
  usedUnsetSceneFallback: boolean;
}

/**
 * Pure, offline-safe feed scope filter implementing:
 * - 'following': followed accounts & self only
 * - 'my_scene': posts matching active user's scene_category (falls back to 'all_nexus' if user scene is unset)
 * - 'all_nexus': unfiltered across scenes
 */
export function filterPostsByFeedScope<T = any>({
  posts,
  feedScope,
  userSceneCategory,
  isFollowedOrSelf,
  lookup,
}: FilterPostsByFeedScopeParams<T>): FilterPostsByFeedScopeResult<T> {
  const safePosts = Array.isArray(posts) ? posts : [];
  const normalizedScope = normalizeFeedScope(feedScope);

  if (normalizedScope === 'following') {
    return {
      posts: safePosts.filter((post) => isFollowedOrSelf(post)),
      effectiveScope: 'following',
      usedUnsetSceneFallback: false,
    };
  }

  if (normalizedScope === 'my_scene') {
    const normalizedUserScene = normalizeSceneCategory(userSceneCategory);
    if (!normalizedUserScene) {
      return {
        posts: safePosts,
        effectiveScope: 'all_nexus',
        usedUnsetSceneFallback: true,
      };
    }

    return {
      posts: safePosts.filter((post) => {
        const postScene = resolvePostSceneCategory(post, lookup);
        return postScene === normalizedUserScene;
      }),
      effectiveScope: 'my_scene',
      usedUnsetSceneFallback: false,
    };
  }

  return {
    posts: safePosts,
    effectiveScope: 'all_nexus',
    usedUnsetSceneFallback: false,
  };
}

// --- Nexus Radio client-side Scene / Genre filtering (zero extra egress) ---
export const NEXUS_RADIO_SCENE_GENRE_ALL = 'all';

export interface NexusRadioFilterableTrack {
  sceneCategory?: string | null;
  scene_category?: string | null;
  genreKey?: string | null;
  genreTags?: string[] | null;
}

export function resolveRadioTrackSceneCategory(
  track: NexusRadioFilterableTrack
): SceneCategoryId | null {
  const explicit =
    normalizeSceneCategory(track.sceneCategory) ||
    normalizeSceneCategory(track.scene_category);
  if (explicit) return explicit;
  return inferSceneCategoryFromGenres(track.genreTags, track.genreKey);
}

export function collectRadioTrackGenreLabels(track: NexusRadioFilterableTrack): string[] {
  const raw: string[] = [];
  if (Array.isArray(track.genreTags)) {
    for (const tag of track.genreTags) {
      const cleaned = String(tag || '').trim();
      if (cleaned) raw.push(cleaned);
    }
  }
  if (track.genreKey && String(track.genreKey).trim()) {
    const key = String(track.genreKey).trim();
    if (!raw.some((item) => item.toLowerCase() === key.toLowerCase())) {
      raw.push(key);
    }
  }
  return raw;
}

export interface NexusRadioSceneGenreOption {
  value: string;
  label: string;
  count: number;
}

export function buildNexusRadioSceneGenreOptions(
  tracks: NexusRadioFilterableTrack[]
): {
  scenes: NexusRadioSceneGenreOption[];
  genres: NexusRadioSceneGenreOption[];
} {
  const sceneCounts = new Map<SceneCategoryId, number>();
  const genreCounts = new Map<string, { label: string; count: number }>();

  for (const track of tracks || []) {
    const sceneId = resolveRadioTrackSceneCategory(track);
    if (sceneId) {
      sceneCounts.set(sceneId, (sceneCounts.get(sceneId) || 0) + 1);
    }

    const seenForTrack = new Set<string>();
    for (const tag of collectRadioTrackGenreLabels(track)) {
      const key = tag.toLowerCase();
      if (seenForTrack.has(key)) continue;
      seenForTrack.add(key);
      const existing = genreCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        genreCounts.set(key, { label: tag, count: 1 });
      }
    }
  }

  const scenes: NexusRadioSceneGenreOption[] = SCENE_CATEGORY_OPTIONS.filter((opt) =>
    sceneCounts.has(opt.id)
  ).map((opt) => ({
    value: `scene:${opt.id}`,
    label: opt.label,
    count: sceneCounts.get(opt.id) || 0,
  }));

  const genres: NexusRadioSceneGenreOption[] = Array.from(genreCounts.entries())
    .sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label))
    .map(([key, info]) => ({
      value: `genre:${key}`,
      label: info.label,
      count: info.count,
    }));

  return { scenes, genres };
}

export function filterNexusRadioTracksBySceneOrGenre<T extends NexusRadioFilterableTrack>(
  tracks: T[],
  filterValue?: string | null
): T[] {
  const safeTracks = Array.isArray(tracks) ? tracks : [];
  const raw = String(filterValue || '').trim();
  if (!raw || raw === NEXUS_RADIO_SCENE_GENRE_ALL) return safeTracks;

  if (raw.startsWith('scene:')) {
    const targetScene = normalizeSceneCategory(raw.slice('scene:'.length));
    if (!targetScene) return safeTracks;
    return safeTracks.filter((track) => resolveRadioTrackSceneCategory(track) === targetScene);
  }

  if (raw.startsWith('genre:')) {
    const targetGenre = raw.slice('genre:'.length).trim().toLowerCase();
    if (!targetGenre) return safeTracks;
    return safeTracks.filter((track) =>
      collectRadioTrackGenreLabels(track).some((tag) => tag.toLowerCase() === targetGenre)
    );
  }

  // Fallback if caller passes a bare SceneCategoryId or genre label
  const asScene = normalizeSceneCategory(raw);
  if (asScene) {
    return safeTracks.filter((track) => resolveRadioTrackSceneCategory(track) === asScene);
  }
  const lower = raw.toLowerCase();
  return safeTracks.filter((track) =>
    collectRadioTrackGenreLabels(track).some((tag) => tag.toLowerCase() === lower)
  );
}
