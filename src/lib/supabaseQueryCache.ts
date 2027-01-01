/**
 * Shared Supabase PostgREST query deduplication, 60-second TTL caching,
 * schema-aligned column projections, and auth session guards.
 */
import { isEgressCircuitBreakerActive } from './egressCircuitBreaker';

export const DEFAULT_QUERY_TTL_MS = 60_000;
export const SESSION_DIRECTORY_TTL_MS = 5 * 60_000; // 5-minute sessionStorage TTL for directory caches
const SESSION_CACHE_PREFIX = 'nexus_pg_dir_cache_v2:';
const PERSISTED_DIRECTORY_PREFIXES = [
  'shows:',
  'bands:',
  'releases:',
  'profiles:',
  'communityBands:',
  'creatives:',
  'labels:',
  'promoters:',
  'venues:',
];

export const SHOW_LIST_COLUMNS =
  'id, creator_id, created_by, promoter_id, promoter_email, band_id, source_offer_id, show_name, festival_name, show_date, date, status, hold_tier, hold_agent_band, hold_expires_at, visibility, announce_at, announced_post_id, is_published, publication_status, show_type, event_scope, headliner, venue, venue_name, venue_address, city, state_province, country, promoter_contact, doors_time, set_time, price, ticket_price, presale_price, day_of_show_price, age_restriction, capacity, venue_capacity, expected_attendance, currency, flyer_url, ticket_url, external_ticket_url, lineup, support_lineup, ticket_tiers, notes, additional_notes, is_community_flyer, is_community_submitted, tour_id, tour_group_slug, venue_id, genre_bucket, ticketing_enabled, ticket_capacity, tickets_sold, created_at';

export const RELEASE_LIST_CORE_COLUMNS =
  'id, band_id, label_id, title, catalog_id, type, release_date, label, genre, cover_image, cover_url, cover_color, tracks, formats, digital, audio_vault_path, status, created_by, created_at, updated_at';

export const RELEASE_LIST_COLUMNS =
  `${RELEASE_LIST_CORE_COLUMNS}, band, price, variants, split_shares, collaborator_band_ids`;

export const BAND_CARD_COLUMNS =
  'id, creator_id, band_name, custom_slug, logo_url, cover_url, avatar_url, banner_url, bio, founded_year, micro_genres, city, state_province, country, verification_platform, is_verified, status, is_split_up, created_at';

export const BAND_DETAIL_COLUMNS =
  `${BAND_CARD_COLUMNS}, lineup, streaming_url, featured_youtube_url, metal_archives_url, instagram, spotify, bandcamp, website, record_label, live_update, featured_video_band_name, featured_video_track_name, booking_email, booking_phone, tour_vehicle, tech_rider_url, rider_specs`;

export const PROFILE_CARD_COLUMNS =
  'id, created_at, email, full_name, console_handle, account_type, sub_tier, active_workspace, allowed_workspaces, registered_workspaces, avatar_url, banner_url, city, state_province, country, zip_code, genre_tags, bio, band_id, band_name, creative_id, creative_name, promoter_id, label_id, creative_metadata, promoter_metadata, label_metadata, band_metadata, update_ticker, top_song_title, top_song_url, birthday_month, birthday_day, show_birthday_shoutout';

export function isMissingColumnQueryError(error: any): boolean {
  if (!error) return false;
  const msg = String(error.message || error.details || error.hint || '').toLowerCase();
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find') ||
    (msg.includes('column') && msg.includes('schema cache'))
  );
}

export async function selectProfilesSafe<T = any>(
  buildQuery: (columns: string) => PromiseLike<{ data: any; error: any }>
): Promise<{ data: T | null; error: any }> {
  let result = await buildQuery(PROFILE_CARD_COLUMNS);
  if (result?.error && isMissingColumnQueryError(result.error)) {
    result = await buildQuery('*');
  }
  return result as { data: T | null; error: any };
}

export const POST_AUTHOR_PROFILE_CORE_COLUMNS =
  'id, full_name, console_handle, email, avatar_url, account_type, band_id, band_name, creative_id, creative_name, promoter_id, label_id';

export const POST_AUTHOR_PROFILE_COLUMNS =
  `${POST_AUTHOR_PROFILE_CORE_COLUMNS}, label_metadata, band_metadata, creative_metadata, promoter_metadata`;

export const NEXUS_POST_LIST_COLUMNS =
  'id, profile_id, content, media_url, reactions, data, created_at';

export const NEXUS_POST_INTERACTION_COLUMNS =
  'id, reactions, created_at';

export const NEXUS_CHAT_BOOT_COLUMNS =
  'id, sender_id, receiver_id, recipient_id, is_read, created_at';

export const NEXUS_CHAT_LIST_COLUMNS =
  'id, sender_id, receiver_id, recipient_id, message, content, is_read, created_at';

export const CLIP_LIST_COLUMNS =
  'id, user_id, video_url, caption, song_title, band_name, created_at';

export const MARKETPLACE_ITEM_LIST_COLUMNS =
  'id, seller_id, title, description, price, category, condition, shipping_price, shipping_scope, image_url, is_sold, created_at';

export const CREATIVE_CARD_COLUMNS =
  'id, creator_id, user_id, business_name, creative_handle, primary_category, primary_skill, secondary_category, secondary_skill, gear, genres, bio, day_rate, pricing_notes, city, state_province, country, portfolio_link, avatar_url, banner_url, created_at';

export const CREATIVE_DETAIL_COLUMNS =
  `${CREATIVE_CARD_COLUMNS}, top_song_title, top_song_artist, top_song_url, live_update_ticker, broadcast_bulletin, availability_status, instagram, artstation`;

export const LABEL_CARD_COLUMNS = 'id, name, contact_email, created_at';

export const LABEL_DETAIL_COLUMNS =
  'id, owner_id, name, company_name, label_name, slug, custom_slug, handle, logo_url, avatar_url, cover_url, banner_url, bio, founded_year, location, headquarters, city, state_province, country, contact_email, website, bandcamp, instagram, spotify, genres, verification_status, is_verified, metadata, created_at, updated_at';

export const PROMOTER_CARD_COLUMNS =
  'id, user_id, name, entity_name, email, location, active_venues, bio, genres, promoter_logo, promoter_cover_image, top_song_url, featured_youtube_url, top_song_artist, top_song_title, created_at';

export const PROMOTER_DETAIL_COLUMNS =
  'id, user_id, name, entity_name, brand_name, agency_name, promoter_name, email, location, city, state, state_province, country, home_venue, active_venues, bio, genres, promoter_logo, logo_url, promoter_cover_image, banner_url, cover_url, top_song_url, featured_youtube_url, top_song_artist, top_song_title, update_ticker, is_verified, created_at';

export async function selectPromotersSafe<T = any>(
  buildQuery: (columns: string) => PromiseLike<{ data: any; error: any }>
): Promise<{ data: T | null; error: any }> {
  let result = await buildQuery(PROMOTER_DETAIL_COLUMNS);
  if (result?.error && isMissingColumnQueryError(result.error)) {
    result = await buildQuery(PROMOTER_CARD_COLUMNS);
    if (result?.error && isMissingColumnQueryError(result.error)) {
      result = await buildQuery('*');
    }
  }
  return result as { data: T | null; error: any };
}

export const VENUE_BASE_COLUMNS =
  'id, name, city, state_province, country, capacity, payout_rating, load_in_rating, genre_fit, email, buyers, promoter_id';

export const VENUE_CARD_COLUMNS =
  'id, name, city, state_province, country, address, full_address, capacity, payout_rating, load_in_rating, genre_fit, email, buyers, website, phone, booking_email, talent_buyer, sound_specs, load_in_notes, place_type, source, lat, lng, is_standby_open, standby_notes, is_blacklisted, blacklist_reason, promoter_id, intel_entries, created_by, updated_by, updated_at, deleted_at';

export const FORUM_THREAD_COLUMNS =
  'id, title, content, category, genre, primary_genre, author, author_name, user_id, author_avatar, image_url, youtube_id, votes, band_id, workspace_type, created_at';

export const FORUM_COMMENT_COLUMNS =
  'id, thread_id, parent_comment_id, author_name, user_id, author_avatar, text, likes, band_id, workspace_type, created_at';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const queryCache = new Map<string, CacheEntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();

let cachedAuthSessionState: { hasSession: boolean; expiresAt: number } | null = null;
let inFlightSessionCheck: Promise<boolean> | null = null;
let attachedAuthClients = new WeakSet<object>();

function shouldPersistInSessionStorage(key: string): boolean {
  return PERSISTED_DIRECTORY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function readSessionStorageCache<T>(key: string, now: number): CacheEntry<T> | null {
  if (typeof window === 'undefined' || !shouldPersistInSessionStorage(key)) {
    return null;
  }
  try {
    const raw = window.sessionStorage?.getItem(`${SESSION_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > now && parsed.value !== undefined) {
      return parsed;
    }
    window.sessionStorage?.removeItem(`${SESSION_CACHE_PREFIX}${key}`);
  } catch {
    // Ignore storage read errors
  }
  return null;
}

const MAX_SESSION_DATA_URI_CHARS = 16_384;

function stripOversizedDataUrisForSession<T>(value: T): T {
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > MAX_SESSION_DATA_URI_CHARS) {
      return '' as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripOversizedDataUrisForSession(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      out[k] = stripOversizedDataUrisForSession(v);
    }
    return out as T;
  }
  return value;
}

function writeSessionStorageCache<T>(key: string, value: T, ttlMs: number): void {
  if (typeof window === 'undefined' || !shouldPersistInSessionStorage(key)) {
    return;
  }
  const storage = window.sessionStorage;
  if (!storage) return;

  const effectiveTtl = Math.max(ttlMs, SESSION_DIRECTORY_TTL_MS);
  const fullKey = `${SESSION_CACHE_PREFIX}${key}`;
  const expiresAt = Date.now() + effectiveTtl;

  const tryWrite = (val: T): boolean => {
    try {
      const payload: CacheEntry<T> = { value: val, expiresAt };
      storage.setItem(fullKey, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  };

  if (tryWrite(value)) return;

  // Retry after stripping oversized inline base64 data URIs and clearing older directory cache entries
  try {
    const compactValue = stripOversizedDataUrisForSession(value);
    if (tryWrite(compactValue)) return;

    const existingKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(SESSION_CACHE_PREFIX) && k !== fullKey) {
        existingKeys.push(k);
      }
    }
    for (const k of existingKeys) {
      storage.removeItem(k);
      if (tryWrite(compactValue)) return;
    }
  } catch {
    // Ignore sessionStorage quota or private browsing restrictions
  }
}

export function cachedSupabaseQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number = DEFAULT_QUERY_TTL_MS,
  shouldCache?: (value: T) => boolean
): Promise<T> {
  const now = Date.now();
  const cached = queryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.value as T);
  }

  const sessionCached = readSessionStorageCache<T>(key, now);
  if (sessionCached) {
    queryCache.set(key, sessionCached);
    return Promise.resolve(sessionCached.value);
  }

  // During an active egress circuit-breaker cooldown, serve stale cached data if present
  // instead of firing a background PostgREST refetch.
  if (isEgressCircuitBreakerActive()) {
    if (cached && cached.value !== undefined) {
      return Promise.resolve(cached.value as T);
    }
    if (typeof window !== 'undefined' && shouldPersistInSessionStorage(key)) {
      try {
        const raw = window.sessionStorage?.getItem(`${SESSION_CACHE_PREFIX}${key}`);
        if (raw) {
          const parsed = JSON.parse(raw) as CacheEntry<T>;
          if (parsed && parsed.value !== undefined) {
            return Promise.resolve(parsed.value);
          }
        }
      } catch {}
    }
  }

  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return existingInFlight as Promise<T>;
  }

  const promise = (async () => {
    try {
      const result = await fetcher();
      const cacheAllowed = shouldCache ? shouldCache(result) : result !== null && result !== undefined;
      if (cacheAllowed) {
        const isPersistedDir = shouldPersistInSessionStorage(key);
        const effectiveMemoryTtl = isPersistedDir ? Math.max(ttlMs, SESSION_DIRECTORY_TTL_MS) : Math.max(0, ttlMs);
        queryCache.set(key, {
          value: result,
          expiresAt: Date.now() + effectiveMemoryTtl,
        });
        if (isPersistedDir) {
          writeSessionStorageCache(key, result, effectiveMemoryTtl);
        }
      }
      return result;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}

export function getCachedSupabaseValue<T>(keyPrefix: string): T | null {
  const now = Date.now();
  for (const [k, entry] of queryCache.entries()) {
    if ((k === keyPrefix || k.startsWith(keyPrefix)) && entry.expiresAt > now) {
      return entry.value as T;
    }
  }
  if (typeof window !== 'undefined' && shouldPersistInSessionStorage(keyPrefix)) {
    try {
      const storage = window.sessionStorage;
      if (storage) {
        const fullPrefix = `${SESSION_CACHE_PREFIX}${keyPrefix}`;
        for (let i = 0; i < storage.length; i++) {
          const storageKey = storage.key(i);
          if (storageKey && (storageKey === fullPrefix || storageKey.startsWith(fullPrefix))) {
            const logicalKey = storageKey.slice(SESSION_CACHE_PREFIX.length);
            const entry = readSessionStorageCache<T>(logicalKey, now);
            if (entry) {
              queryCache.set(logicalKey, entry);
              return entry.value;
            }
          }
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return null;
}

export function invalidateSupabaseQueryCache(prefixOrKey?: string): void {
  if (!prefixOrKey) {
    queryCache.clear();
    if (typeof window !== 'undefined') {
      try {
        const storage = window.sessionStorage;
        if (storage) {
          const keysToRemove: string[] = [];
          for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (k && k.startsWith(SESSION_CACHE_PREFIX)) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => storage.removeItem(k));
        }
      } catch {}
    }
    return;
  }
  for (const key of Array.from(queryCache.keys())) {
    if (key === prefixOrKey || key.startsWith(prefixOrKey)) {
      queryCache.delete(key);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const storage = window.sessionStorage;
      if (storage) {
        const fullPrefix = `${SESSION_CACHE_PREFIX}${prefixOrKey}`;
        const keysToRemove: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && (k === fullPrefix || k.startsWith(fullPrefix))) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => storage.removeItem(k));
      }
    } catch {}
  }
}

export function resetAuthSessionCache(): void {
  cachedAuthSessionState = null;
  inFlightSessionCheck = null;
}

export async function hasAuthenticatedSupabaseSession(client: any): Promise<boolean> {
  if (!client || typeof client.auth?.getSession !== 'function') {
    return false;
  }

  if (typeof client === 'object' && client !== null && !attachedAuthClients.has(client)) {
    attachedAuthClients.add(client);
    try {
      client.auth.onAuthStateChange?.((_event: string, session: any) => {
        const hasSession = Boolean(session?.user?.id && session?.access_token);
        cachedAuthSessionState = {
          hasSession,
          expiresAt: Date.now() + 10_000,
        };
      });
    } catch {
      // Ignore listener attachment failures in test/SSR environments
    }
  }

  const now = Date.now();
  if (cachedAuthSessionState && cachedAuthSessionState.expiresAt > now) {
    return cachedAuthSessionState.hasSession;
  }

  if (inFlightSessionCheck) {
    return inFlightSessionCheck;
  }

  inFlightSessionCheck = (async () => {
    try {
      const { data } = await client.auth.getSession();
      const session = data?.session;
      const hasSession = Boolean(session?.user?.id && session?.access_token);
      cachedAuthSessionState = {
        hasSession,
        expiresAt: Date.now() + 10_000,
      };
      return hasSession;
    } catch {
      cachedAuthSessionState = {
        hasSession: false,
        expiresAt: Date.now() + 3_000,
      };
      return false;
    } finally {
      inFlightSessionCheck = null;
    }
  })();

  return inFlightSessionCheck;
}

let lastShowsLoadError: string | null = null;

export function getLastShowsLoadError(): string | null {
  return lastShowsLoadError;
}

export async function fetchCachedShowsList(
  client: any,
  options: { limit?: number; ascending?: boolean } = {}
): Promise<any[]> {
  if (!client) {
    lastShowsLoadError = 'Supabase client unavailable.';
    console.warn('[fetchCachedShowsList] Supabase client unavailable; returning empty shows list.');
    return [];
  }
  const limit = Math.min(500, Math.max(1, options.limit ?? 500));
  const ascending = options.ascending ?? true;
  const cacheKey = `shows:list:${ascending ? 'asc' : 'desc'}:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      let { data, error } = await client
        .from('shows')
        .select(SHOW_LIST_COLUMNS)
        .order('date', { ascending })
        .limit(limit);

      if (error && isMissingColumnQueryError(error)) {
        console.warn('[fetchCachedShowsList] Column projection mismatch on shows, retrying with select(*):', error.message || error.code);
        const fallback = await client
          .from('shows')
          .select('*')
          .order('date', { ascending })
          .limit(limit);
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.warn('[fetchCachedShowsList] Primary shows query failed, retrying fallback order by created_at:', error.message || error.code, error);
        const orderFallback = await client
          .from('shows')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (!orderFallback.error && Array.isArray(orderFallback.data)) {
          data = orderFallback.data;
          error = null;
        } else {
          const bareFallback = await client
            .from('shows')
            .select('*')
            .limit(limit);
          if (!bareFallback.error && Array.isArray(bareFallback.data)) {
            data = bareFallback.data;
            error = null;
          } else {
            error = bareFallback.error || orderFallback.error || error;
          }
        }
      }

      if (error || !Array.isArray(data)) {
        const msg =
          error?.message ||
          error?.hint ||
          error?.code ||
          'Failed to load shows from Supabase.';
        lastShowsLoadError = String(msg);
        console.error('[fetchCachedShowsList] Failed to load shows from Supabase:', error);
        querySucceeded = false;
        return [];
      }
      lastShowsLoadError = null;
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows) && rows.length > 0
  );
}

export async function fetchCachedBandsDirectory(
  client: any,
  options: { limit?: number; orderBy?: 'created_at' | 'band_name'; ascending?: boolean } = {}
): Promise<any[]> {
  if (!client) return [];
  const limit = Math.min(200, Math.max(1, options.limit ?? 50));
  const orderBy = options.orderBy ?? 'created_at';
  const ascending = options.ascending ?? false;
  const cacheKey = `bands:dir:${orderBy}:${ascending ? 'asc' : 'desc'}:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const { data, error } = await client
        .from('bands')
        .select(BAND_CARD_COLUMNS)
        .order(orderBy, { ascending })
        .limit(limit);
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data.filter((row: any) => {
        if (!row) return false;
        const rId = String(row.id || '').toLowerCase().trim();
        const rName = String(row.band_name || row.name || '').toLowerCase().trim();
        if (rId === '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda' || rId === 'band-1') return false;
        if (!rName || rName === 'artist' || rName === 'nexus artist' || rName === 'unnamed band' || rName === 'underground label') return false;
        return true;
      });
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

export async function fetchCachedProfilesDirectory(
  client: any,
  options: { limit?: number; ascending?: boolean } = {}
): Promise<any[]> {
  if (!client) return [];
  const limit = Math.min(200, Math.max(1, options.limit ?? 50));
  const ascending = options.ascending ?? false;
  const cacheKey = `profiles:dir:${ascending ? 'asc' : 'desc'}:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const { data, error } = await selectProfilesSafe((cols) =>
        client
          .from('profiles')
          .select(cols)
          .order('created_at', { ascending })
          .limit(limit)
      );
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

export async function fetchCachedCreativesDirectory(
  client: any,
  options: { limit?: number } = {}
): Promise<any[]> {
  if (!client) return [];
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const cacheKey = `creatives:dir:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const { data, error } = await client
        .from('creatives')
        .select(CREATIVE_CARD_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

const LABEL_CARD_MEDIA_COLUMNS =
  'id, name, logo_url, avatar_url, cover_url, banner_url, contact_email, created_at';

export async function fetchCachedLabelsDirectory(
  client: any,
  options: { limit?: number } = {}
): Promise<any[]> {
  if (!client) return [];
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const cacheKey = `labels:dir:v2:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      let { data, error } = await client
        .from('labels')
        .select(LABEL_CARD_MEDIA_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error && isMissingColumnQueryError(error)) {
        const fallback = await client
          .from('labels')
          .select(LABEL_CARD_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(limit);
        data = fallback.data;
        error = fallback.error;
      }
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

export async function fetchCachedPromotersDirectory(
  client: any,
  options: { limit?: number } = {}
): Promise<any[]> {
  if (!client) return [];
  const hasSession = await hasAuthenticatedSupabaseSession(client);
  if (!hasSession) {
    return [];
  }

  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const cacheKey = `promoters:dir:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const { data, error } = await client
        .from('promoters')
        .select(PROMOTER_CARD_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

export async function batchResolveBandsAndProfilesByName(
  client: any,
  rawNames: string[]
): Promise<{
  bandsByName: Map<string, any>;
  profilesByName: Map<string, any>;
}> {
  const bandsByName = new Map<string, any>();
  const profilesByName = new Map<string, any>();
  if (!client || !Array.isArray(rawNames) || rawNames.length === 0) {
    return { bandsByName, profilesByName };
  }

  const normalizedWanted = Array.from(
    new Set(
      rawNames
        .map((n) => String(n || '').trim())
        .filter((n) => n.length >= 2)
    )
  );
  if (normalizedWanted.length === 0) {
    return { bandsByName, profilesByName };
  }

  // First check already-cached directories in memory
  const cachedBands = getCachedSupabaseValue<any[]>('bands:dir:') || [];
  const cachedProfiles = getCachedSupabaseValue<any[]>('profiles:dir:') || [];

  const remainingForBands: string[] = [];
  for (const name of normalizedWanted) {
    const lower = name.toLowerCase();
    const matchedBand = cachedBands.find(
      (b) => String(b?.band_name || '').trim().toLowerCase() === lower
    );
    if (matchedBand) {
      bandsByName.set(lower, matchedBand);
    } else {
      remainingForBands.push(name);
    }
  }

  const remainingForProfiles: string[] = [];
  for (const name of normalizedWanted) {
    const lower = name.toLowerCase();
    if (bandsByName.has(lower)) continue;
    const matchedProfile = cachedProfiles.find((p) => {
      const pFull = String(p?.full_name || '').trim().toLowerCase();
      const pBand = String(p?.band_name || '').trim().toLowerCase();
      return pFull === lower || pBand === lower;
    });
    if (matchedProfile) {
      profilesByName.set(lower, matchedProfile);
    } else {
      remainingForProfiles.push(name);
    }
  }

  const expandNameVariants = (names: string[]): string[] => {
    const variants = new Set<string>();
    names.forEach((n) => {
      const trimmed = n.trim();
      if (!trimmed) return;
      variants.add(trimmed);
      variants.add(trimmed.toLowerCase());
      variants.add(
        trimmed.replace(/\b\w/g, (ch) => ch.toUpperCase())
      );
      variants.add(trimmed.toUpperCase());
    });
    return Array.from(variants);
  };

  if (remainingForBands.length > 0) {
    const bandVariants = expandNameVariants(remainingForBands);
    const cacheKey = `bands:batch:${remainingForBands.map((n) => n.toLowerCase()).sort().join('|')}`;
    const fetchedBands = await cachedSupabaseQuery(
      cacheKey,
      async () => {
        const { data, error } = await client
          .from('bands')
          .select(BAND_CARD_COLUMNS)
          .in('band_name', bandVariants)
          .limit(Math.max(20, remainingForBands.length * 2));
        if (error || !Array.isArray(data)) return [];
        return data;
      },
      DEFAULT_QUERY_TTL_MS
    );

    fetchedBands.forEach((b: any) => {
      const key = String(b?.band_name || '').trim().toLowerCase();
      if (key && !bandsByName.has(key)) {
        bandsByName.set(key, b);
      }
    });
  }

  const stillUnresolvedForProfiles = remainingForProfiles;

  if (stillUnresolvedForProfiles.length > 0) {
    const profileVariants = expandNameVariants(stillUnresolvedForProfiles);
    const handleVariants = Array.from(
      new Set(
        stillUnresolvedForProfiles.flatMap((raw) => {
          const clean = raw.trim().replace(/^@+/, '');
          if (!clean) return [];
          return [clean, `@${clean}`, clean.toLowerCase(), `@${clean.toLowerCase()}`];
        })
      )
    );
    const cacheKey = `profiles:batch:v2:${stillUnresolvedForProfiles.map((n) => n.toLowerCase()).sort().join('|')}`;
    const fetchedProfiles = await cachedSupabaseQuery(
      cacheKey,
      async () => {
        const limitCount = Math.max(20, stillUnresolvedForProfiles.length * 2);
        const [byFullNameRes, byBandNameRes, byHandleRes] = await Promise.all([
          selectProfilesSafe((cols) =>
            client
              .from('profiles')
              .select(cols)
              .in('full_name', profileVariants)
              .limit(limitCount)
          ),
          selectProfilesSafe((cols) =>
            client
              .from('profiles')
              .select(cols)
              .in('band_name', profileVariants)
              .limit(limitCount)
          ),
          handleVariants.length > 0
            ? selectProfilesSafe((cols) =>
                client
                  .from('profiles')
                  .select(cols)
                  .in('console_handle', handleVariants)
                  .limit(limitCount)
              )
            : Promise.resolve({ data: [], error: null }),
        ]);

        const merged = new Map<string, any>();
        [
          ...(Array.isArray(byFullNameRes?.data) ? byFullNameRes.data : []),
          ...(Array.isArray(byBandNameRes?.data) ? byBandNameRes.data : []),
          ...(Array.isArray(byHandleRes?.data) ? byHandleRes.data : []),
        ].forEach((row: any) => {
          if (row?.id && !merged.has(String(row.id))) {
            merged.set(String(row.id), row);
          }
        });
        return Array.from(merged.values());
      },
      DEFAULT_QUERY_TTL_MS
    );

    fetchedProfiles.forEach((p: any) => {
      const bandKey = String(p?.band_name || '').trim().toLowerCase();
      const nameKey = String(p?.full_name || '').trim().toLowerCase();
      const handleKey = String(p?.console_handle || '').replace(/^@+/, '').trim().toLowerCase();
      if (nameKey && !profilesByName.has(nameKey)) profilesByName.set(nameKey, p);
      if (handleKey && !profilesByName.has(handleKey)) profilesByName.set(handleKey, p);
      if (bandKey && !profilesByName.has(bandKey)) profilesByName.set(bandKey, p);
    });
  }

  return { bandsByName, profilesByName };
}

export async function fetchCachedUserFollows(
  client: any,
  followerIds: string[]
): Promise<Array<{ follower_id: string; followed_id: string }>> {
  if (!client || !Array.isArray(followerIds) || followerIds.length === 0) return [];
  const cleanIds = Array.from(
    new Set(followerIds.map((id) => String(id || '').trim()).filter(Boolean))
  ).sort();
  if (cleanIds.length === 0) return [];

  const cacheKey = `follows:out:${cleanIds.join('|')}`;
  let querySucceeded = false;
  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const { data, error } = await client
        .from('follows')
        .select('follower_id, followed_id')
        .in('follower_id', cleanIds)
        .limit(500);
      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}

export async function fetchCachedFollowCounts(
  client: any,
  targetUuid: string
): Promise<{ followers: number; following: number }> {
  if (!client || !targetUuid) return { followers: 0, following: 0 };
  const cleanId = String(targetUuid).trim().toLowerCase();
  const cacheKey = `follows:counts:${cleanId}`;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const [{ count: folCount, error: folErr }, { count: followingCnt, error: ingErr }] =
        await Promise.all([
          client
            .from('follows')
            .select('id', { count: 'exact', head: true })
            .eq('followed_id', targetUuid),
          client
            .from('follows')
            .select('id', { count: 'exact', head: true })
            .eq('follower_id', targetUuid),
        ]);
      if (folErr && ingErr) {
        return { followers: 0, following: 0 };
      }
      return {
        followers: folCount || 0,
        following: followingCnt || 0,
      };
    },
    DEFAULT_QUERY_TTL_MS
  );
}

export interface TargetFollowersSummary {
  count: number;
  followerIds: string[];
}

export async function fetchCachedFollowersForTargets(
  client: any,
  targetUuids: string[]
): Promise<Record<string, TargetFollowersSummary>> {
  const emptyResult: Record<string, TargetFollowersSummary> = {};
  if (!client || !Array.isArray(targetUuids) || targetUuids.length === 0) {
    return emptyResult;
  }

  const cleanIds = Array.from(
    new Set(
      targetUuids
        .map((id) => String(id || '').trim().toLowerCase())
        .filter((id) => UUID_PATTERN.test(id))
    )
  ).sort();

  if (cleanIds.length === 0) {
    return emptyResult;
  }

  const cacheKey = `follows:targets:${cleanIds.join('|')}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const summaryMap: Record<string, TargetFollowersSummary> = {};
      const seenPairsByTarget = new Map<string, Set<string>>();

      cleanIds.forEach((id) => {
        summaryMap[id] = { count: 0, followerIds: [] };
        seenPairsByTarget.set(id, new Set<string>());
      });

      const CHUNK_SIZE = 100;
      let anyError = false;

      for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
        const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
        const { data, error } = await client
          .from('follows')
          .select('followed_id, follower_id')
          .in('followed_id', chunk)
          .limit(2000);

        if (error) {
          anyError = true;
          continue;
        }

        if (Array.isArray(data)) {
          data.forEach((row: any) => {
            const targetKey = String(row?.followed_id || '').trim().toLowerCase();
            const followerKey = String(row?.follower_id || '').trim().toLowerCase();
            if (!targetKey || !followerKey || !summaryMap[targetKey]) return;
            const seen = seenPairsByTarget.get(targetKey)!;
            if (seen.has(followerKey)) return;
            seen.add(followerKey);
            summaryMap[targetKey].followerIds.push(followerKey);
            summaryMap[targetKey].count = summaryMap[targetKey].followerIds.length;
          });
        }
      }

      querySucceeded = !anyError;
      return summaryMap;
    },
    DEFAULT_QUERY_TTL_MS,
    () => querySucceeded
  );
}

export async function fetchCachedNexusEvents(
  client: any,
  limit: number = 60
): Promise<any[]> {
  if (!client) return [];
  const hasAuth = await hasAuthenticatedSupabaseSession(client);
  if (!hasAuth) return [];

  const safeLimit = Math.min(100, Math.max(1, limit));
  return cachedSupabaseQuery(
    `events:nexus:${safeLimit}`,
    async () => {
      const { data, error } = await client
        .from('nexus_events')
        .select(
          'id, name, show_name, headliner, band_name, band_id, date, city, state_province, venue, venue_name, venue_address, price, ticket_price, flyer_url, image_url, genre, status, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (error || !Array.isArray(data)) return [];
      return data;
    },
    DEFAULT_QUERY_TTL_MS
  );
}

export async function fetchCachedNexusSetlists(
  client: any,
  limit: number = 100
): Promise<any[]> {
  if (!client) return [];
  const hasAuth = await hasAuthenticatedSupabaseSession(client);
  if (!hasAuth) return [];

  const safeLimit = Math.min(100, Math.max(1, limit));
  return cachedSupabaseQuery(
    `setlists:all:${safeLimit}`,
    async () => {
      const { data, error } = await client
        .from('nexus_setlists')
        .select('id, band_name, tracks')
        .limit(safeLimit);
      if (error || !Array.isArray(data)) return [];
      return data;
    },
    SESSION_DIRECTORY_TTL_MS
  );
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchCachedUserNexusChats(
  client: any,
  userIds: string[],
  options: { limit?: number } = {}
): Promise<any[]> {
  if (!client || !Array.isArray(userIds) || userIds.length === 0) return [];
  const cleanUuids = Array.from(
    new Set(
      userIds
        .map((id) => String(id || '').trim().toLowerCase())
        .filter((id) => UUID_PATTERN.test(id))
    )
  ).sort();
  if (cleanUuids.length === 0) return [];

  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const cacheKey = `nexus_chats:user:${cleanUuids.join('|')}:${limit}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const orConditions: string[] = [];
      cleanUuids.forEach((uid) => {
        orConditions.push(`sender_id.eq.${uid}`);
        orConditions.push(`receiver_id.eq.${uid}`);
        orConditions.push(`recipient_id.eq.${uid}`);
      });

      const { data, error } = await client
        .from('nexus_chats')
        .select(NEXUS_CHAT_LIST_COLUMNS)
        .or(orConditions.join(','))
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !Array.isArray(data)) {
        querySucceeded = false;
        return [];
      }
      querySucceeded = true;
      return data;
    },
    15_000,
    (rows) => querySucceeded && Array.isArray(rows)
  );
}
