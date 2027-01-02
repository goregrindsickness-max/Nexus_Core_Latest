import { getSupabase, ensureValidSupabaseAuthSession } from './clientService';
import { ensureUUID, generateUUID, executeWithSchemaResilience, registerSchemaSanitizers } from './schemaResilienceService';
import { INITIAL_COMMUNITY_BANDS } from '../lib/communityBands';
import { useCommunityBandsStore } from '../store/useCommunityBandsStore';
import {
  BAND_DETAIL_COLUMNS,
  DEFAULT_QUERY_TTL_MS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';
import { isBandUnclaimedSeeded, isBandClaimPending } from '../utils/bandClaimUtils';
import { cacheBandImage, syncBandCachedMediaWithRemote } from './profileImageCacheService';

const isAllCapsGenre = (val: string): boolean => val === val.toUpperCase() && val !== val.toLowerCase();

function dedupeGenresCaseInsensitive(list: string[]): string[] {
  const indexByLower = new Map<string, number>();
  const out: string[] = [];
  for (const item of list || []) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const existingIdx = indexByLower.get(key);
    if (existingIdx !== undefined) {
      if (isAllCapsGenre(out[existingIdx]) && !isAllCapsGenre(trimmed)) {
        out[existingIdx] = trimmed;
      }
      continue;
    }
    indexByLower.set(key, out.length);
    out.push(trimmed);
  }
  return out;
}

export const PRIMARY_GENRE_KEYWORDS = new Set([
  'extreme metal',
  'rock / heavy metal',
  'rock',
  'heavy metal',
  'hardcore / punk',
  'hardcore',
  'punk',
  'electronic / industrial',
  'hip-hop / underground',
  'hip-hop',
  'electronic',
  'general',
  'other',
]);

export function sanitizeMicroGenres(genresInput: any): string[] {
  if (!genresInput) return [];
  let list: string[] = [];
  if (Array.isArray(genresInput)) {
    list = genresInput;
  } else if (typeof genresInput === 'string') {
    try {
      const parsed = JSON.parse(genresInput);
      if (Array.isArray(parsed)) list = parsed;
      else list = genresInput.split(',').map((s) => s.trim());
    } catch {
      list = genresInput.split(',').map((s) => s.trim());
    }
  }
  const filtered = list
    .filter(Boolean)
    .map((g) => (typeof g === 'object' && g ? ((g as any).name || (g as any).label || (g as any).tag || String(g)) : String(g || '')).trim())
    .filter((g) => g.length > 0);
  return Array.from(new Set(filtered));
}

export function parseLocationFields(locInput: any): { city: string; state_province: string; country: string } {
  if (!locInput) return { city: '', state_province: '', country: '' };

  if (typeof locInput === 'object') {
    return {
      city: locInput.city || locInput.homebase_city || '',
      state_province: locInput.state_province || locInput.state || '',
      country: locInput.country || '',
    };
  }

  if (typeof locInput === 'string') {
    const parts = locInput
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 1) {
      return { city: parts[0], state_province: '', country: '' };
    } else if (parts.length === 2) {
      return { city: parts[0], state_province: parts[1], country: '' };
    } else if (parts.length >= 3) {
      return { city: parts[0], state_province: parts[1], country: parts.slice(2).join(', ') };
    }
  }

  return { city: '', state_province: '', country: '' };
}

export function formatBandLocation(band: any): string {
  if (!band) return 'Global Scene';
  const city = band.city || '';
  const state_province = band.state_province || band.state || '';
  const country = band.country || '';
  const compiled = [city, state_province, country].filter(Boolean).join(', ');
  if (compiled) return compiled;
  if (band.homebase) return band.homebase;
  if (band.location) return band.location;
  return 'Global Scene';
}

export const VALID_BAND_COLUMNS = new Set([
  'id',
  'created_at',
  'updated_at',
  'creator_id',
  'band_name',
  'custom_slug',
  'logo_url',
  'cover_url',
  'bio',
  'founded_year',
  'micro_genres',
  'scene_category',
  'city',
  'state_province',
  'country',
  'booking_email',
  'booking_phone',
  'featured_youtube_url',
  'streaming_url',
  'metal_archives_url',
  'instagram',
  'spotify',
  'bandcamp',
  'website',
  'tour_vehicle',
  'apparel_sizes',
  'tech_rider_url',
  'tech_rider_json',
  'lineup',
  'headcount',
  'featured_video_band_name',
  'user_role_in_band',
  'record_label',
  'label_id',
  'tax_id',
  'legal_entity_type',
  'verification_platform',
  'legal_name',
  'payment_routing',
  'live_update',
  'featured_video_track_name',
  'verification_status',
  'is_verified',
  'is_managed_client',
  'management_role',
  'management_commission_pct',
  'management_day_rate',
  'executive_contact_name',
  'executive_contact_email',
  'executive_contact_phone',
  'client_roster_notes',
  'status',
  'is_split_up',
  'default_currency',
  'distance_unit',
  'time_format',
  'timezone',
]);

export function sanitizeBandPayload(
  rawPayload: any,
  options?: { partial?: boolean }
): Record<string, any> {
  if (!rawPayload || typeof rawPayload !== 'object') return {};

  const isPartial = Boolean(options?.partial);
  const hasAny = (...keys: string[]) =>
    keys.some((k) => rawPayload[k] !== undefined);

  const clean: Record<string, any> = { ...rawPayload };

  // 0. Ensure id is a valid UUID
  if (clean.id) {
    clean.id = ensureUUID(clean.id);
  }

  // 1. Genres - Map strictly to micro_genres array
  const hasGenreInput = hasAny(
    'micro_genres',
    'sub_genres',
    'subgenres',
    'genre_tags',
    'genres',
    'genre'
  );
  if (!isPartial || hasGenreInput) {
    const rawArraySources = [
      clean.micro_genres,
      clean.sub_genres,
      clean.subgenres,
      clean.genre_tags,
      clean.genres,
    ];
    const rawCombinedGenres: string[] = [];
    for (const src of rawArraySources) {
      if (src) {
        rawCombinedGenres.push(...sanitizeMicroGenres(src));
      }
    }
    const cleanNonBullet = rawCombinedGenres.filter((g) => !g.includes('•'));
    if (cleanNonBullet.length > 0) {
      clean.micro_genres = dedupeGenresCaseInsensitive(cleanNonBullet);
    } else if (rawCombinedGenres.length > 0) {
      clean.micro_genres = dedupeGenresCaseInsensitive(rawCombinedGenres);
    } else if (clean.genre) {
      const genreStr = String(clean.genre);
      const splitGenre = genreStr.includes('•')
        ? genreStr.split('•').map((s) => s.trim()).filter(Boolean)
        : sanitizeMicroGenres(genreStr);
      clean.micro_genres = dedupeGenresCaseInsensitive(splitGenre);
    } else {
      clean.micro_genres = [];
    }
  }

  delete clean.genre;
  delete clean.sub_genres;
  delete clean.subgenres;
  delete clean.genre_tags;
  delete clean.genres;

  // 1b. Optional primary scene_category (keep untouched unless provided)
  if (hasAny('scene_category', 'sceneCategory')) {
    const rawScene = clean.scene_category ?? clean.sceneCategory;
    clean.scene_category =
      typeof rawScene === 'string' && rawScene.trim()
        ? rawScene.trim().toLowerCase()
        : null;
  }
  delete clean.sceneCategory;

  // 2. Location columns (city, state_province, country)
  const hasLocationInput = hasAny('city', 'state_province', 'state', 'country', 'homebase', 'location');
  if (!isPartial || hasLocationInput) {
    let city = clean.city || '';
    let state_province = clean.state_province || clean.state || '';
    let country = clean.country || '';

    if (!city && !state_province && !country && (clean.homebase || clean.location)) {
      const parsed = parseLocationFields(clean.homebase || clean.location);
      city = parsed.city;
      state_province = parsed.state_province;
      country = parsed.country;
    }

    if (!isPartial || hasAny('city', 'homebase', 'location')) {
      clean.city = city ? String(city).trim() : null;
    }
    if (!isPartial || hasAny('state_province', 'state', 'homebase', 'location')) {
      clean.state_province = state_province ? String(state_province).trim() : null;
    }
    if (!isPartial || hasAny('country', 'homebase', 'location')) {
      clean.country = country ? String(country).trim() : null;
    }
  }

  delete clean.state;
  delete clean.homebase;
  delete clean.location;

  // 3. YouTube and Streaming URLs (featured_youtube_url and streaming_url)
  if (!isPartial || hasAny('featured_youtube_url', 'youtube_url')) {
    const featYt = clean.featured_youtube_url || clean.youtube_url || '';
    clean.featured_youtube_url = featYt ? String(featYt).trim() : null;
  }
  delete clean.youtube_url;

  if (!isPartial || hasAny('streaming_url', 'music_link')) {
    const streamUrl = clean.streaming_url || clean.music_link || '';
    clean.streaming_url = streamUrl ? String(streamUrl).trim() : null;
  }
  delete clean.music_link;

  // 4. Metal Archives URL
  if (!isPartial || hasAny('metal_archives_url', 'metal_archives')) {
    const maUrl = clean.metal_archives_url || clean.metal_archives || '';
    clean.metal_archives_url = maUrl ? String(maUrl).trim() : null;
  }
  delete clean.metal_archives;

  // Social & Web URLs (instagram, spotify, bandcamp, website)
  if (!isPartial || hasAny('instagram')) {
    clean.instagram = clean.instagram ? String(clean.instagram).trim() : null;
  }

  if (!isPartial || hasAny('spotify', 'spotify_url')) {
    const spotUrl = clean.spotify || clean.spotify_url || '';
    clean.spotify = spotUrl ? String(spotUrl).trim() : null;
  }
  delete clean.spotify_url;

  if (!isPartial || hasAny('bandcamp', 'bandcamp_url')) {
    const bcUrl = clean.bandcamp || clean.bandcamp_url || '';
    clean.bandcamp = bcUrl ? String(bcUrl).trim() : null;
  }
  delete clean.bandcamp_url;

  if (!isPartial || hasAny('website', 'website_url')) {
    const webUrl = clean.website || clean.website_url || '';
    clean.website = webUrl ? String(webUrl).trim() : null;
  }
  delete clean.website_url;

  if (!isPartial || hasAny('is_verified', 'verification_status')) {
    const rawVerif = String(clean.verification_status || '').trim().toLowerCase();
    const isVerifiedVal =
      clean.is_verified !== undefined
        ? Boolean(clean.is_verified)
        : rawVerif === 'verified_official' || rawVerif === 'verified';
    clean.is_verified = isVerifiedVal;
  }
  delete clean.verification_status;
  delete clean.claimed_by_user_id;
  delete clean.claim_token;
  delete clean.claim_submitted_at;
  delete clean.claim_metadata;
  delete clean.is_seeded;
  delete clean.curated_by;
  delete clean.curator_name;
  delete clean.followers_count;
  delete clean.discography;

  // 5. Creator ID (strictly creator_id in database; never emit null in partial updates to avoid tripping RLS WITH CHECK)
  const rawCreatorId = clean.creator_id || clean.user_id || clean.owner_id || clean.profile_id || null;
  if (!isPartial) {
    clean.creator_id = rawCreatorId ? ensureUUID(rawCreatorId) : null;
  } else if (hasAny('creator_id', 'user_id', 'owner_id', 'profile_id') && rawCreatorId) {
    clean.creator_id = ensureUUID(rawCreatorId);
  } else {
    delete clean.creator_id;
  }
  delete clean.user_id;
  delete clean.owner_id;
  delete clean.profile_id;

  // 6. Band Name - guarantee non-empty band_name
  const KNOWN_SEEDED_NAMES: Record<string, string> = {
    'cordyceps': 'Cordyceps',
    'mortician': 'Mortician',
    'sanguisugabogg': 'Sanguisugabogg',
    'necrophagist': 'Necrophagist',
    'dying-fetus': 'Dying Fetus',
    'devourment': 'Devourment',
    'origin': 'Origin',
    'peelingflesh': 'PeelingFlesh',
    'putrid-pile': 'Putrid Pile',
    'lividity': 'Lividity',
    'cannibal-corpse': 'Cannibal Corpse',
    'cannibal corpse': 'Cannibal Corpse',
    'birdflesh': 'Birdflesh',
    'hate-eternal': 'Hate Eternal',
    'hate eternal': 'Hate Eternal',
    'scour': 'Scour',
    'squash-bowels': 'Squash Bowels',
    'squash bowels': 'Squash Bowels',
    'gorgasm': 'Gorgasm'
  };

  if (!isPartial || hasAny('band_name', 'name', 'custom_slug', 'slug')) {
    let bName = (clean.band_name || clean.name || '').trim();
    const rawSlugCandidate = (clean.custom_slug || clean.slug || '').trim().toLowerCase();

    // If bName is generic or missing, attempt resolution from slug without reading stale local caches
    if (!bName || bName.toLowerCase() === 'underground label' || bName.toLowerCase() === 'nexus artist') {
      if (rawSlugCandidate && KNOWN_SEEDED_NAMES[rawSlugCandidate]) {
        bName = KNOWN_SEEDED_NAMES[rawSlugCandidate];
      } else if (rawSlugCandidate) {
        bName = rawSlugCandidate
          .split('-')
          .filter(Boolean)
          .map(w => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ');
      }
    }

    if (!isPartial || hasAny('band_name', 'name')) {
      if (!bName || bName.toLowerCase() === 'underground label') {
        bName = 'Nexus Artist';
      }
      clean.band_name = bName;
    }
    delete clean.name;

    // Custom slug
    if (!isPartial || hasAny('custom_slug', 'slug')) {
      const rawSlug = clean.custom_slug || clean.slug || '';
      if (rawSlug) {
        clean.custom_slug = String(rawSlug).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      } else if (!isPartial && clean.band_name) {
        clean.custom_slug = clean.band_name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      }
    }
    delete clean.slug;
  } else {
    delete clean.name;
    delete clean.slug;
  }

  // Preserve and normalize band activity status ('active' | 'split-up' | 'on-hold' | 'unknown')
  if (!isPartial || hasAny('status', 'is_split_up')) {
    const rawStatus = String(clean.status || '').toLowerCase().trim();
    if (rawStatus === 'split-up' || rawStatus === 'split_up' || rawStatus === 'split up' || rawStatus === 'disbanded' || clean.is_split_up === true) {
      clean.status = 'split-up';
      clean.is_split_up = true;
    } else if (rawStatus === 'on-hold' || rawStatus === 'on_hold' || rawStatus === 'on hold' || rawStatus === 'hiatus') {
      clean.status = 'on-hold';
      clean.is_split_up = false;
    } else if (rawStatus === 'unknown') {
      clean.status = 'unknown';
      clean.is_split_up = false;
    } else {
      clean.status = 'active';
      clean.is_split_up = false;
    }
  }

  // 7. Sanitize logo_url and cover_url strictly from explicit payload (never overwrite with stale localStorage)
  if (!isPartial || hasAny('logo_url', 'avatar_url', 'logo', 'band_logo', 'image', 'avatar')) {
    const rawLogo =
      clean.logo_url ??
      clean.avatar_url ??
      clean.logo ??
      clean.band_logo ??
      clean.image ??
      clean.avatar ??
      null;

    if (
      typeof rawLogo === 'string' &&
      rawLogo.trim().length > 0 &&
      !rawLogo.trim().toLowerCase().startsWith('data:') &&
      !rawLogo.includes('Nexus%20Icon%20Circuits.png')
    ) {
      clean.logo_url = rawLogo.trim();
    } else {
      clean.logo_url = null;
    }
  }
  delete clean.avatar_url;
  delete clean.logo;
  delete clean.band_logo;
  delete clean.image;
  delete clean.avatar;

  if (!isPartial || hasAny('cover_url', 'banner_url', 'cover', 'band_cover', 'banner')) {
    const rawCover =
      clean.cover_url ??
      clean.banner_url ??
      clean.cover ??
      clean.band_cover ??
      clean.banner ??
      null;

    if (
      typeof rawCover === 'string' &&
      rawCover.trim().length > 0 &&
      !rawCover.trim().toLowerCase().startsWith('data:') &&
      !rawCover.includes('Nexus%20Icon%20Circuits.png')
    ) {
      clean.cover_url = rawCover.trim();
    } else {
      clean.cover_url = null;
    }
  }
  delete clean.banner_url;
  delete clean.cover;
  delete clean.band_cover;
  delete clean.banner;

  // 8. Bio mapping strictly to 'bio' (remove any 'description' column mapping)
  if (!isPartial || hasAny('bio', 'description', 'about')) {
    const rawBio = clean.bio ?? clean.description ?? clean.about ?? null;
    if (rawBio !== null && rawBio !== undefined) {
      const trimmedBio = typeof rawBio === 'string' ? rawBio.trim() : String(rawBio);
      clean.bio = trimmedBio.length > 0 ? trimmedBio : null;
    } else {
      clean.bio = null;
    }
  }
  delete clean.description;
  delete clean.about;

  // Record label mapping strictly to 'record_label'
  if (!isPartial || hasAny('record_label', 'label_name', 'label')) {
    const rawLabel = clean.record_label ?? clean.label_name ?? clean.label ?? null;
    if (typeof rawLabel === 'string' && rawLabel.trim().length > 0) {
      clean.record_label = rawLabel.trim();
    } else {
      clean.record_label = null;
    }
  }
  delete clean.label_name;
  delete clean.label;
  if (!isPartial || hasAny('label_id')) {
    clean.label_id = clean.label_id ? ensureUUID(String(clean.label_id).trim()) : null;
  }

  // 9. Numeric field sanitization (prevent 22P02 invalid integer syntax on empty string)
  if (!isPartial || hasAny('founded_year')) {
    if (clean.founded_year !== undefined && clean.founded_year !== null && String(clean.founded_year).trim() !== '') {
      const yr = parseInt(String(clean.founded_year), 10);
      clean.founded_year = !isNaN(yr) && yr > 0 ? yr : null;
    } else {
      clean.founded_year = null;
    }
  }

  if (!isPartial || hasAny('headcount')) {
    if (clean.headcount !== undefined && clean.headcount !== null && String(clean.headcount).trim() !== '') {
      const hc = parseInt(String(clean.headcount), 10);
      clean.headcount = !isNaN(hc) && hc > 0 ? hc : null;
    } else {
      clean.headcount = null;
    }
  }

  // 10. Booking and contact details
  if (!isPartial || hasAny('booking_email')) {
    clean.booking_email = clean.booking_email ? String(clean.booking_email).trim() : null;
  }
  if (!isPartial || hasAny('booking_phone')) {
    clean.booking_phone = clean.booking_phone ? String(clean.booking_phone).trim() : null;
  }

  // 11. Logistics & Technical specifications
  if (!isPartial || hasAny('tour_vehicle')) {
    clean.tour_vehicle = clean.tour_vehicle ? String(clean.tour_vehicle).trim() : null;
  }
  if (!isPartial || hasAny('tech_rider_url')) {
    clean.tech_rider_url = clean.tech_rider_url ? String(clean.tech_rider_url).trim() : null;
  }
  if (clean.tech_rider_json !== undefined && clean.tech_rider_json !== null) {
    if (typeof clean.tech_rider_json === 'string') {
      try {
        clean.tech_rider_json = JSON.parse(clean.tech_rider_json);
      } catch {
        clean.tech_rider_json = null;
      }
    } else if (typeof clean.tech_rider_json !== 'object' || Array.isArray(clean.tech_rider_json)) {
      clean.tech_rider_json = null;
    }
  }
  if (!isPartial || hasAny('apparel_sizes')) {
    clean.apparel_sizes = clean.apparel_sizes || null;
  }
  if (!isPartial || hasAny('user_role_in_band')) {
    clean.user_role_in_band = clean.user_role_in_band ? String(clean.user_role_in_band).trim() : null;
  }

  // 12. Lineup sanitization - preserve rich LineupMember array (including explicit empty arrays '[]' when cleared)
  if (clean.lineup !== undefined && clean.lineup !== null) {
    if (Array.isArray(clean.lineup)) {
      clean.lineup = JSON.stringify(clean.lineup);
    } else if (typeof clean.lineup === 'string') {
      const trimmed = clean.lineup.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            clean.lineup = JSON.stringify(parsed);
          } else {
            clean.lineup = trimmed;
          }
        } catch {
          clean.lineup = trimmed;
        }
      } else if (trimmed) {
        // Parse comma-delimited strings e.g. "John (Guitar, Vocals), Jane (Bass)" into LineupMember JSON without splitting inside parentheses
        const parts = trimmed.split(/,(?![^()]*\))/).map((s: string) => s.trim()).filter(Boolean);
        const parsedMembers = parts.map((part: string, idx: number) => {
          const match = part.match(/^(.*?)\s*\((.*)\)$/);
          if (match) {
            return {
              id: `mem-${idx}-${match[1].trim().toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
              name: match[1].trim(),
              role: match[2].trim() || 'Musician',
              status: 'active',
              years: 'Present'
            };
          }
          return {
            id: `mem-${idx}-${part.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
            name: part,
            role: 'Musician',
            status: 'active',
            years: 'Present'
          };
        });
        clean.lineup = JSON.stringify(parsedMembers);
      } else {
        // Explicit empty string means user cleared all lineup members
        clean.lineup = '[]';
      }
    } else {
      delete clean.lineup;
    }
  } else {
    delete clean.lineup;
  }

  // 13. Legal, Verification, & Routing
  if (!isPartial || hasAny('tax_id')) {
    clean.tax_id = clean.tax_id ? String(clean.tax_id).trim() : null;
  }
  if (!isPartial || hasAny('legal_entity_type')) {
    clean.legal_entity_type = clean.legal_entity_type ? String(clean.legal_entity_type).trim() : null;
  }
  if (!isPartial || hasAny('verification_platform')) {
    clean.verification_platform = clean.verification_platform ? String(clean.verification_platform).trim() : null;
  }
  if (!isPartial || hasAny('legal_name')) {
    clean.legal_name = clean.legal_name ? String(clean.legal_name).trim() : null;
  }
  if (!isPartial || hasAny('payment_routing')) {
    clean.payment_routing = clean.payment_routing ? String(clean.payment_routing).trim() : null;
  }
  if (!isPartial || hasAny('live_update')) {
    clean.live_update = clean.live_update ? String(clean.live_update).trim() : null;
  }
  if (!isPartial || hasAny('featured_video_band_name')) {
    clean.featured_video_band_name = clean.featured_video_band_name ? String(clean.featured_video_band_name).trim() : null;
  }
  if (!isPartial || hasAny('featured_video_track_name')) {
    clean.featured_video_track_name = clean.featured_video_track_name ? String(clean.featured_video_track_name).trim() : null;
  }

  // 14. Timestamps
  if (clean.created_at) {
    clean.created_at = new Date(clean.created_at).toISOString();
  }
  clean.updated_at = clean.updated_at ? new Date(clean.updated_at).toISOString() : new Date().toISOString();

  // 15. STRICT SEPARATION: Completely strip out user profile account properties to prevent schema pollution
  delete clean.avatarUrl;
  delete clean.avatar;
  delete clean.creative_avatar;
  delete clean.promoter_logo;
  delete clean.label_avatar;
  delete clean.profileAvatarUrl;
  delete clean.bannerUrl;
  delete clean.creative_banner;
  delete clean.promoter_cover_image;
  delete clean.label_banner;
  delete clean.coverImage;
  delete clean.profileCoverUrl;

  delete clean.email;
  delete clean.password;
  delete clean.pin;
  delete clean.role;
  delete clean.account_type;
  delete clean.full_name;
  delete clean.console_handle;
  delete clean.phone;
  delete clean.active_workspace;
  delete clean.allowed_workspaces;
  delete clean.registered_workspaces;
  delete clean.photo_folders;
  delete clean.update_ticker;
  delete clean.rosterTicker;
  delete clean.profileBlurb;
  delete clean.shipping_address;
  delete clean.shipping_city;
  delete clean.shipping_state;
  delete clean.shipping_postal_code;
  delete clean.shipping_country;
  delete clean.label_shipping_address;
  delete clean.label_shipping_city;
  delete clean.label_shipping_state;
  delete clean.label_shipping_postal_code;
  delete clean.label_shipping_country;
  delete clean.label_security_pin;
  delete clean.label_custom_domain;
  delete clean.label_payout_email;
  delete clean.promoter_metadata;
  delete clean.creative_metadata;
  delete clean.label_metadata;
  delete clean.band_metadata;
  delete clean.user_metadata;
  delete clean.subscription_tier;
  delete clean.subscription_status;
  delete clean.is_subscribed;
  delete clean.auth_id;
  delete clean.targetBandId;
  delete clean.target_band_id;

  // 16. Enforce strict whitelist of valid 'bands' table columns ONLY
  for (const key of Object.keys(clean)) {
    if (!VALID_BAND_COLUMNS.has(key)) {
      delete clean[key];
    }
  }

  return clean;
}

registerSchemaSanitizers({
  sanitizeBandPayload: (payload: any) => sanitizeBandPayload(payload, { partial: true }),
});

/**
 * Safely updates ONLY the explicitly provided fields on an existing public.bands row
 * without ever coercing omitted columns (cover_url, logo_url, micro_genres, is_verified,
 * creator_id, featured_youtube_url, etc.) to null, [], or false.
 */
const INVALID_BAND_PATCH_IDS = new Set([
  '',
  'undefined',
  'null',
  'band',
  'artist',
  'default',
  'band:active',
  'my_band_id',
  'band-1',
  '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda',
]);
const BAND_ID_PREFIX_RE = /^(?:real-b-|db-band-|real-p-band-|db-p-band-|p-band-|band-|band:)/i;
const BAND_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function patchBandFields(
  bandId: string,
  partial: Record<string, any>,
  options?: { triggerNotification?: (msg: string) => void; customSlug?: string | null }
): Promise<{ success: boolean; data?: any; error?: any; code?: 'INVALID_ID' | 'NOT_FOUND' | 'RLS_DENIED' }> {
  const rawCleanId = String(bandId || '').trim();
  if (!rawCleanId || !partial || typeof partial !== 'object') {
    return { success: false, error: new Error('Invalid band patch arguments'), code: 'INVALID_ID' };
  }
  if (INVALID_BAND_PATCH_IDS.has(rawCleanId.toLowerCase())) {
    return { success: false, error: 'Invalid band ID for patch', code: 'INVALID_ID' };
  }

  const strippedId = rawCleanId.replace(BAND_ID_PREFIX_RE, '').trim();
  const normalizedInputId = BAND_UUID_RE.test(strippedId) ? strippedId : rawCleanId;
  const targetBandId = ensureUUID(normalizedInputId);
  const patchPayload = sanitizeBandPayload(partial, { partial: true });
  delete patchPayload.id;
  if (Object.keys(patchPayload).length === 0) {
    return { success: true, data: { id: targetBandId } };
  }

  const mergedLocalPatch = { ...patchPayload, id: targetBandId };

  // Merge strictly the patched fields into local caches (never wipe omitted fields)
  try {
    const regRaw = localStorage.getItem('nexus_registered_bands');
    if (regRaw) {
      const reg = JSON.parse(regRaw);
      if (Array.isArray(reg)) {
        const idx = reg.findIndex((b: any) => b?.id === targetBandId || (b?.id && ensureUUID(b.id) === targetBandId));
        if (idx >= 0) {
          reg[idx] = { ...reg[idx], ...mergedLocalPatch };
          localStorage.setItem('nexus_registered_bands', JSON.stringify(reg));
        }
      }
    }
    const activeRaw = localStorage.getItem('nexus_active_band');
    if (activeRaw) {
      const activeParsed = JSON.parse(activeRaw);
      if (activeParsed?.id === targetBandId || (activeParsed?.id && ensureUUID(activeParsed.id) === targetBandId)) {
        localStorage.setItem('nexus_active_band', JSON.stringify({ ...activeParsed, ...mergedLocalPatch }));
      }
    }
    const commRaw = localStorage.getItem('nexus_community_bands_v2');
    if (commRaw) {
      const commList = JSON.parse(commRaw);
      if (Array.isArray(commList)) {
        const cIdx = commList.findIndex((b: any) => b?.id === targetBandId || (b?.id && ensureUUID(b.id) === targetBandId));
        if (cIdx >= 0) {
          commList[cIdx] = { ...commList[cIdx], ...mergedLocalPatch };
          localStorage.setItem('nexus_community_bands_v2', JSON.stringify(commList));
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patchPayload, 'bio')) {
      const nextBio = typeof patchPayload.bio === 'string' ? patchPayload.bio.trim() : '';
      if (nextBio) {
        localStorage.setItem(`nexus_band_bio_${targetBandId}`, nextBio);
      } else {
        localStorage.removeItem(`nexus_band_bio_${targetBandId}`);
      }
    }
    invalidateSupabaseQueryCache('bands:');
    invalidateSupabaseQueryCache('band:detail:');
    invalidateSupabaseQueryCache('communityBands:');
    invalidateSupabaseQueryCache('user_bands:');
  } catch (storageErr) {
    console.warn('[bandService] patchBandFields local cache notice:', storageErr);
  }

  if (typeof window !== 'undefined') {
    useCommunityBandsStore.getState().notifyUpdated(mergedLocalPatch);
  }

  const supabase = getSupabase();
  if (!supabase) {
    return { success: true, data: mergedLocalPatch };
  }

  const runBandUpdate = async (rowId: string) => {
    const primaryRes = await executeWithSchemaResilience(
      async (payload) =>
        await supabase
          .from('bands')
          .update(payload)
          .eq('id', rowId)
          .select('id, band_name, bio, updated_at'),
      patchPayload
    );
    const primaryErrText = String(primaryRes?.error?.message || '').toLowerCase();
    const isUpdatedAtMissing =
      Boolean(primaryRes?.error) &&
      primaryErrText.includes('updated_at') &&
      (primaryRes.error.code === '42703' ||
        primaryRes.error.code === 'PGRST204' ||
        primaryErrText.includes('does not exist') ||
        primaryErrText.includes('not found'));
    if (isUpdatedAtMissing) {
      return await executeWithSchemaResilience(
        async (payload) =>
          await supabase
            .from('bands')
            .update(payload)
            .eq('id', rowId)
            .select('id, band_name, bio'),
        patchPayload
      );
    }
    return primaryRes;
  };

  const toRows = (res: any): any[] =>
    Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];

  try {
    await ensureValidSupabaseAuthSession(supabase).catch(() => null);

    let updateRes = await runBandUpdate(targetBandId);
    let updatedRows = toRows(updateRes);
    if (!updateRes?.error && updatedRows.length > 0) {
      return { success: true, data: { ...mergedLocalPatch, ...updatedRows[0] } };
    }

    if (updateRes?.error) {
      const errMsg = updateRes.error.message || 'Band update failed';
      options?.triggerNotification?.(`❌ Band update failed: ${errMsg}`);
      return { success: false, data: mergedLocalPatch, error: errMsg };
    }

    // 0 rows affected without an error: distinguish stale session / RLS denial vs missing row / slug mismatch
    let resolvedRowId: string | null = null;
    try {
      const { data: byId } = await supabase
        .from('bands')
        .select('id')
        .eq('id', targetBandId)
        .maybeSingle();
      if (byId?.id) {
        resolvedRowId = String(byId.id);
      }
    } catch (_) {}

    if (!resolvedRowId) {
      const candidateSlug = String(
        options?.customSlug ||
          partial.custom_slug ||
          (!BAND_UUID_RE.test(normalizedInputId) ? strippedId : '')
      )
        .trim()
        .toLowerCase();
      if (candidateSlug && !INVALID_BAND_PATCH_IDS.has(candidateSlug)) {
        try {
          const { data: bySlug } = await supabase
            .from('bands')
            .select('id')
            .eq('custom_slug', candidateSlug)
            .maybeSingle();
          if (bySlug?.id) {
            resolvedRowId = String(bySlug.id);
          }
        } catch (_) {}
      }
    }

    if (resolvedRowId) {
      if (resolvedRowId !== targetBandId) {
        updateRes = await runBandUpdate(resolvedRowId);
        updatedRows = toRows(updateRes);
        if (!updateRes?.error && updatedRows.length > 0) {
          return { success: true, data: { ...mergedLocalPatch, ...updatedRows[0] } };
        }
      }

      if (!updateRes?.error && typeof supabase.auth?.refreshSession === 'function') {
        await supabase.auth.refreshSession().catch(() => null);
        updateRes = await runBandUpdate(resolvedRowId);
        updatedRows = toRows(updateRes);
        if (!updateRes?.error && updatedRows.length > 0) {
          return { success: true, data: { ...mergedLocalPatch, ...updatedRows[0] } };
        }
      }

      const errMsg =
        updateRes?.error?.message ||
        'Band update denied by permissions (row exists, 0 rows updated)';
      options?.triggerNotification?.(`❌ Band update failed: ${errMsg}`);
      return { success: false, data: mergedLocalPatch, error: errMsg, code: 'RLS_DENIED' };
    }

    const notFoundMsg = 'Band record not found in database';
    options?.triggerNotification?.(`❌ Band update failed: ${notFoundMsg}`);
    return { success: false, data: mergedLocalPatch, error: notFoundMsg, code: 'NOT_FOUND' };
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    options?.triggerNotification?.(`❌ Band update error: ${errMsg}`);
    return { success: false, data: mergedLocalPatch, error: errMsg };
  }
}

/**
 * Robustly saves a band row to Supabase 'bands' table with multi-tier schema resilience,
 * automatic storage synchronization for base64 images, and local cache updates.
 */
export async function upsertBandToDatabase(
  bandInput: any,
  options?: { isNew?: boolean; allowEmptyLineup?: boolean; triggerNotification?: (msg: string) => void }
): Promise<{ success: boolean; data?: any; error?: any }> {
  if (!bandInput || typeof bandInput !== 'object') {
    return { success: false, error: new Error('Invalid band input') };
  }

  const supabase = getSupabase();
  const cleanBand = sanitizeBandPayload(bandInput);

  // Guarantee standards-compliant RFC4122 v4 UUID for database primary key
  if (!cleanBand.id && !bandInput.id) {
    cleanBand.id = generateUUID();
  } else {
    cleanBand.id = ensureUUID(cleanBand.id || bandInput.id);
  }

  const normBandName = String(cleanBand.band_name || '').toLowerCase().trim();
  if (
    !normBandName ||
    normBandName === 'artist' ||
    normBandName === 'nexus artist' ||
    normBandName === 'unnamed band' ||
    normBandName === 'underground label' ||
    cleanBand.id === '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda'
  ) {
    return {
      success: false,
      error: 'Refusing to save blank placeholder Artist band record to database.',
    };
  }

  // Decode lineup for local objects and events to preserve array representation in memory
  let parsedLineupArray: any[] = [];
  if (typeof cleanBand.lineup === 'string') {
    try {
      const parsed = JSON.parse(cleanBand.lineup);
      if (Array.isArray(parsed)) parsedLineupArray = parsed;
    } catch {}
  } else if (Array.isArray(cleanBand.lineup)) {
    parsedLineupArray = cleanBand.lineup;
  }

  const isExplicitlyClearedLineup =
    Boolean(options?.allowEmptyLineup) &&
    bandInput.lineup !== undefined &&
    bandInput.lineup !== null &&
    parsedLineupArray.length === 0;

  if (parsedLineupArray.length === 0 && !isExplicitlyClearedLineup) {
    delete cleanBand.lineup;
  }

  const hasExplicitLineupField = parsedLineupArray.length > 0 || isExplicitlyClearedLineup;

  // Sync to local storage immediately for zero-latency UI consistency
  try {
    const bandId = cleanBand.id;
    if (bandId) {
      if (parsedLineupArray.length > 0) {
        const serialized = JSON.stringify(parsedLineupArray);
        localStorage.setItem(`nexus_core_band_lineup_${bandId}`, serialized);
        localStorage.setItem(`nexus_core_band_lineup_${ensureUUID(bandId)}`, serialized);
        localStorage.removeItem(`nexus_core_band_lineup_cleared_${bandId}`);
        localStorage.removeItem(`nexus_core_band_lineup_cleared_${ensureUUID(bandId)}`);
        if (cleanBand.band_name) {
          const normName = String(cleanBand.band_name).toLowerCase().trim();
          localStorage.setItem(`nexus_core_band_lineup_${normName}`, serialized);
          localStorage.removeItem(`nexus_core_band_lineup_cleared_${normName}`);
        }
      } else if (isExplicitlyClearedLineup) {
        localStorage.setItem(`nexus_core_band_lineup_${bandId}`, '[]');
        localStorage.setItem(`nexus_core_band_lineup_${ensureUUID(bandId)}`, '[]');
        localStorage.setItem(`nexus_core_band_lineup_cleared_${bandId}`, 'true');
        localStorage.setItem(`nexus_core_band_lineup_cleared_${ensureUUID(bandId)}`, 'true');
        if (cleanBand.band_name) {
          const normName = String(cleanBand.band_name).toLowerCase().trim();
          localStorage.setItem(`nexus_core_band_lineup_${normName}`, '[]');
          localStorage.setItem(`nexus_core_band_lineup_cleared_${normName}`, 'true');
        }
      }

      const memoryBand: any = {
        ...sanitizeBandPayload(bandInput, { partial: true }),
        id: bandId,
      };
      if (hasExplicitLineupField) {
        memoryBand.lineup = parsedLineupArray;
      } else {
        delete memoryBand.lineup;
      }

      // 1. Registered bands (only add new entries if this is an owned/managed band, not an unclaimed seeded archive)
      const isSeededArchiveBand = isBandUnclaimedSeeded(cleanBand) || isBandClaimPending(cleanBand);
      const regRaw = localStorage.getItem('nexus_registered_bands');
      const registered: any[] = regRaw ? JSON.parse(regRaw) : [];
      const regIdx = registered.findIndex((b: any) => b.id === bandId || ensureUUID(b.id) === bandId);
      if (regIdx >= 0) {
        registered[regIdx] = { ...registered[regIdx], ...memoryBand };
        localStorage.setItem('nexus_registered_bands', JSON.stringify(registered));
      } else if (!isSeededArchiveBand) {
        registered.push({ ...memoryBand, lineup: parsedLineupArray });
        localStorage.setItem('nexus_registered_bands', JSON.stringify(registered));
      }

      // 2. Active band
      let updatedActiveBand = false;
      const activeRaw = localStorage.getItem('nexus_active_band');
      const activeBandIdStored = localStorage.getItem('nexus_active_band_id');
      if (activeBandIdStored && (activeBandIdStored === bandId || ensureUUID(activeBandIdStored) === bandId)) {
        updatedActiveBand = true;
      }
      if (activeRaw) {
        try {
          const activeParsed = JSON.parse(activeRaw);
          if (activeParsed.id === bandId || ensureUUID(activeParsed.id) === bandId) {
            localStorage.setItem('nexus_active_band', JSON.stringify({ ...activeParsed, ...memoryBand }));
            updatedActiveBand = true;
          }
        } catch (_) {}
      }

      // 3. Community bands v2
      const commRaw = localStorage.getItem('nexus_community_bands_v2');
      if (commRaw) {
        try {
          const commList = JSON.parse(commRaw);
          if (Array.isArray(commList)) {
            const cIdx = commList.findIndex((b: any) => b.id === bandId || ensureUUID(b.id) === bandId);
            if (cIdx >= 0) {
              commList[cIdx] = { ...commList[cIdx], ...memoryBand };
              localStorage.setItem('nexus_community_bands_v2', JSON.stringify(commList));
            }
          }
        } catch (_) {}
      }
      (cleanBand as any).__matchedActiveBand = updatedActiveBand;
      if (Object.prototype.hasOwnProperty.call(cleanBand, 'bio')) {
        const nextBio = typeof cleanBand.bio === 'string' ? cleanBand.bio.trim() : '';
        if (nextBio) {
          localStorage.setItem(`nexus_band_bio_${bandId}`, nextBio);
        } else {
          localStorage.removeItem(`nexus_band_bio_${bandId}`);
        }
      }
    }
    invalidateSupabaseQueryCache('bands:');
    invalidateSupabaseQueryCache('band:detail:');
    invalidateSupabaseQueryCache('communityBands:');
    invalidateSupabaseQueryCache('user_bands:');
  } catch (storageErr) {
    console.warn('[bandService] Local cache sync notice:', storageErr);
  }

  const matchedActiveBand = Boolean((cleanBand as any).__matchedActiveBand);
  delete (cleanBand as any).__matchedActiveBand;

  if (cleanBand.id) {
    syncBandCachedMediaWithRemote({
      id: cleanBand.id,
      logo_url: cleanBand.logo_url,
      cover_url: cleanBand.cover_url,
    });
  }

  // Broadcast window events to all UI listeners (always pass parsed array lineup, never raw JSON string)
  const eventDetail = {
    ...cleanBand,
    ...(hasExplicitLineupField || parsedLineupArray.length > 0 ? { lineup: parsedLineupArray } : {})
  };
  if (typeof window !== 'undefined') {
    if (matchedActiveBand) {
      window.dispatchEvent(new CustomEvent('nexus_active_band_updated', { detail: eventDetail }));
    }
    useCommunityBandsStore.getState().notifyUpdated(eventDetail);
    if (cleanBand.logo_url) {
      verifyAndResyncBandLogo(cleanBand.logo_url, cleanBand.id);
      window.dispatchEvent(new CustomEvent('nexus_band_logo_updated', {
        detail: { logo_url: cleanBand.logo_url, id: cleanBand.id }
      }));
    }
  }

  if (!supabase) {
    return { success: true, data: eventDetail };
  }

  try {
    const isRlsPolicyError = (err: any): boolean => {
      if (!err) return false;
      const code = String(err.code || '');
      const msg = String(err.message || err).toLowerCase();
      return code === '42501' || msg.includes('row-level security');
    };

    // Check active auth session before issuing remote writes (prevents doomed anon RLS spam)
    let authUserId: string | null = null;
    if (typeof supabase.auth?.getSession === 'function') {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        authUserId = sessionData?.session?.user?.id || null;
        if (!authUserId) {
          const authErr = 'Sign in required to save band changes to Supabase.';
          console.warn(`[bandService] Skipping remote band write for ${cleanBand.id}: ${authErr}`);
          options?.triggerNotification?.(`⚠️ ${authErr}`);
          return { success: false, data: eventDetail, error: authErr };
        }
      } catch (_) {
        // Proceed if mock/runtime session inspection throws
      }
    }

    let existingRowId: string | null = null;
    let existingRowCreatorId: string | null = null;

    // 1. Check by ID
    if (cleanBand.id) {
      const { data: byId } = await supabase.from('bands').select('id, creator_id').eq('id', cleanBand.id).maybeSingle();
      if (byId?.id) {
        existingRowId = byId.id;
        existingRowCreatorId = byId.creator_id || null;
      }
    }

    // 2. Check by custom_slug if not found by ID (even if caller passed isNew: true)
    if (!existingRowId && cleanBand.custom_slug) {
      const { data: bySlug } = await supabase.from('bands').select('id, creator_id').eq('custom_slug', cleanBand.custom_slug).maybeSingle();
      if (bySlug?.id) {
        existingRowId = bySlug.id;
        existingRowCreatorId = bySlug.creator_id || null;
        cleanBand.id = bySlug.id;
      }
    }

    if (existingRowId) {
      console.log(`[bandService] Record exists (${existingRowId}). Performing targeted partial UPDATE...`);
      const partialUpdatePayload = sanitizeBandPayload(bandInput, { partial: true });
      partialUpdatePayload.id = existingRowId;
      if (parsedLineupArray.length === 0 && !isExplicitlyClearedLineup) {
        delete partialUpdatePayload.lineup;
      }
      // Never overwrite an existing non-null creator_id (avoids violating RLS WITH CHECK on updates)
      if (existingRowCreatorId) {
        delete partialUpdatePayload.creator_id;
      } else if (!partialUpdatePayload.creator_id && authUserId) {
        partialUpdatePayload.creator_id = ensureUUID(authUserId);
      } else if (!partialUpdatePayload.creator_id) {
        delete partialUpdatePayload.creator_id;
      }
      const updatePayload = partialUpdatePayload;
      const updateRes = await executeWithSchemaResilience(
        async (payload) => await supabase.from('bands').update(payload).eq('id', existingRowId).select('id, band_name, lineup, updated_at'),
        updatePayload
      );

      const updatedRows = Array.isArray(updateRes?.data) ? updateRes.data : (updateRes?.data ? [updateRes.data] : []);
      if (!updateRes?.error && updatedRows.length > 0) {
        console.log(`[bandService] Successfully updated band record: ${existingRowId}`);
        return { success: true, data: { ...cleanBand, ...updatedRows[0], lineup: parsedLineupArray } };
      }

      if (updateRes?.error && isRlsPolicyError(updateRes.error)) {
        const errMsg = updateRes.error.message || 'new row violates row-level security policy for table "bands"';
        console.warn(`[bandService] RLS rejected UPDATE for band ${existingRowId}:`, errMsg);
        options?.triggerNotification?.(`❌ Permission denied updating band: ${errMsg}`);
        return { success: false, data: eventDetail, error: errMsg };
      }

      if (!updateRes?.error && updatedRows.length === 0) {
        console.warn(`[bandService] Verified UPDATE affected 0 rows for ${existingRowId}, retrying direct upsert...`);
      } else {
        console.warn('[bandService] Resilient update returned error, attempting direct update:', updateRes?.error);
      }

      const directUpdate: any = await supabase.from('bands').update(updatePayload).eq('id', existingRowId).select('id, band_name, lineup, updated_at');
      const directRows = Array.isArray(directUpdate?.data) ? directUpdate.data : (directUpdate?.data ? [directUpdate.data] : []);
      if (!directUpdate?.error && directRows.length > 0) {
        return { success: true, data: { ...cleanBand, ...directRows[0], lineup: parsedLineupArray } };
      }

      if (directUpdate?.error && isRlsPolicyError(directUpdate.error)) {
        const errMsg = directUpdate.error.message || 'new row violates row-level security policy for table "bands"';
        console.warn(`[bandService] RLS rejected direct UPDATE for band ${existingRowId}:`, errMsg);
        options?.triggerNotification?.(`❌ Permission denied updating band: ${errMsg}`);
        return { success: false, data: eventDetail, error: errMsg };
      }

      const fallbackUpsert = await supabase.from('bands').upsert([updatePayload], { onConflict: 'id' }).select('id, band_name, lineup, updated_at');
      if (!fallbackUpsert.error) {
        return { success: true, data: { ...cleanBand, lineup: parsedLineupArray } };
      }

      const errMsg = directUpdate.error?.message || fallbackUpsert.error?.message || JSON.stringify(directUpdate.error || fallbackUpsert.error);
      console.error(`[bandService] Database UPDATE failed for band ${existingRowId}:`, errMsg);
      options?.triggerNotification?.(`❌ Database band update failed: ${errMsg}`);
      return { success: false, data: eventDetail, error: errMsg };
    } else {
      if (!cleanBand.creator_id && authUserId) {
        cleanBand.creator_id = ensureUUID(authUserId);
      }
      console.log(`[bandService] Performing INSERT / UPSERT for band ${cleanBand.id} (Name: "${cleanBand.band_name}")...`);

      const insertRes = await executeWithSchemaResilience(
        async (payload) => await supabase.from('bands').insert([payload]).select('id, band_name, lineup, updated_at'),
        cleanBand
      );

      if (!insertRes?.error) {
        console.log(`[bandService] Successfully inserted band record: ${cleanBand.id}`);
        return { success: true, data: { ...cleanBand, lineup: parsedLineupArray } };
      }

      if (isRlsPolicyError(insertRes.error)) {
        const errMsg = insertRes.error.message || 'new row violates row-level security policy for table "bands"';
        console.warn(`[bandService] RLS rejected INSERT for band ${cleanBand.id}:`, errMsg);
        options?.triggerNotification?.(`❌ Permission denied saving band: ${errMsg}`);
        return { success: false, data: eventDetail, error: errMsg };
      }

      const directUpsert = await supabase.from('bands').upsert([cleanBand], { onConflict: 'custom_slug' }).select('id, band_name, lineup, updated_at');
      if (!directUpsert.error) {
        console.log(`[bandService] Direct upsert succeeded for ${cleanBand.id}`);
        return { success: true, data: { ...cleanBand, lineup: parsedLineupArray } };
      }

      if (isRlsPolicyError(directUpsert.error)) {
        const errMsg = directUpsert.error.message || 'new row violates row-level security policy for table "bands"';
        console.warn(`[bandService] RLS rejected UPSERT for band ${cleanBand.id}:`, errMsg);
        options?.triggerNotification?.(`❌ Permission denied saving band: ${errMsg}`);
        return { success: false, data: eventDetail, error: errMsg };
      }

      const fallbackUpsert = await supabase.from('bands').upsert([cleanBand], { onConflict: 'id' }).select('id, band_name, lineup, updated_at');
      if (!fallbackUpsert.error) {
        return { success: true, data: { ...cleanBand, lineup: parsedLineupArray } };
      }

      const errMsg = directUpsert.error.message || insertRes.error?.message || JSON.stringify(insertRes.error);
      console.error(`[bandService] Database band save failed for ${cleanBand.id}:`, errMsg);
      options?.triggerNotification?.(`❌ Database band save failed: ${errMsg}`);
      return { success: false, data: eventDetail, error: errMsg };
    }
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    console.error('[bandService] Band database sync exception:', errMsg);
    options?.triggerNotification?.(`❌ Database sync exception: ${errMsg}`);
    return { success: false, data: eventDetail, error: errMsg };
  }
}

export const mapBandData = (rows: any[] | null) => {
  if (!rows) return [];
  return rows
    .filter((b) => {
      if (!b) return false;
      const bId = String(b.id || '').toLowerCase().trim();
      const bName = String(b.band_name || b.name || '').toLowerCase().trim();
      if (bId === '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda' || bId === 'band-1') return false;
      if (bName === 'artist' || bName === 'nexus artist' || bName === 'unnamed band' || bName === 'underground label') return false;
      return true;
    })
    .map((b) => {
    const city = b.city || '';
    const state_province = b.state_province || b.state || '';
    const country = b.country || '';
    const compiledLocation =
      [city, state_province, country].filter(Boolean).join(', ') || b.homebase || b.location || 'Global Scene';

    const cleanMicroGenres = sanitizeMicroGenres(
      b.micro_genres || b.sub_genres || b.genre_tags || b.genres || b.genre
    );
    const validBandName = b.band_name || b.name || 'Unnamed Band';
    const validCreatorId = b.creator_id || b.user_id || b.owner_id || null;
    const validFeaturedYoutube = b.featured_youtube_url || b.youtube_url || '';
    const validMetalArchives = b.metal_archives_url || b.metal_archives || '';
    const rawStreamUrl = typeof b.streaming_url === 'string' ? b.streaming_url.trim() : '';
    const validSpotify =
      b.spotify ||
      b.spotify_url ||
      (rawStreamUrl.toLowerCase().includes('spotify.com') ? rawStreamUrl : '') ||
      '';
    const validBandcamp =
      b.bandcamp ||
      b.bandcamp_url ||
      (rawStreamUrl.toLowerCase().includes('bandcamp.com') ? rawStreamUrl : '') ||
      '';
    const rawLogoCandidates = [
      b.avatar_url,
      b.logo_url,
      b.image_url,
      b.logo,
      b.profile?.avatar_url,
      b.avatar,
      b.image,
    ];
    const resolvedLogo =
      rawLogoCandidates.find((u) => {
        if (typeof u !== 'string') return false;
        const clean = u.trim().toLowerCase();
        return Boolean(clean) && clean !== 'null' && clean !== 'undefined' && !clean.includes('unsplash') && !clean.includes('placeholder');
      })?.trim() || '';

    return {
      ...b,
      // Canonical name field and legacy in-memory alias
      band_name: validBandName,
      name: validBandName,
      // Canonical owner ID and legacy in-memory aliases
      creator_id: validCreatorId,
      user_id: validCreatorId,
      owner_id: validCreatorId,
      // Unified logo / avatar URL
      avatar_url: resolvedLogo,
      logo_url: resolvedLogo,
      // Bio & Description
      bio: b.bio || b.description || '',
      description: b.description || b.bio || '',
      // Canonical media URLs and legacy aliases
      featured_youtube_url: validFeaturedYoutube,
      youtube_url: validFeaturedYoutube,
      metal_archives_url: validMetalArchives,
      metal_archives: validMetalArchives,
      spotify: validSpotify,
      spotify_url: validSpotify,
      bandcamp: validBandcamp,
      bandcamp_url: validBandcamp,
      // Location
      city,
      state_province,
      country,
      homebase: compiledLocation,
      location: compiledLocation,
      // Genres
      micro_genres: cleanMicroGenres,
      genre: cleanMicroGenres.length > 0 ? cleanMicroGenres.join(' • ') : 'Metal / Hardcore',
      genres: cleanMicroGenres,
      genre_tags: cleanMicroGenres,
    };
  });
};

const MIGUEL_USER_ID = '5403162d-1947-43aa-b5f6-38a1bd2a1b80';
const MIGUEL_BAND_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';

const PLACEHOLDER_BAND_IDS = new Set([
  '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda',
  'band-1',
]);

const PLACEHOLDER_BAND_NAMES = new Set([
  'artist',
  'nexus artist',
  'unnamed band',
  'underground label',
  'band / artist',
]);

let cachedSeededBandIndex: { ids: Set<string>; slugs: Set<string>; names: Set<string> } | null = null;

function getSeededCommunityBandIndex(): { ids: Set<string>; slugs: Set<string>; names: Set<string> } {
  if (cachedSeededBandIndex) return cachedSeededBandIndex;
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const names = new Set<string>();
  try {
    if (Array.isArray(INITIAL_COMMUNITY_BANDS)) {
      for (const b of INITIAL_COMMUNITY_BANDS as any[]) {
        if (!b) continue;
        const id = String(b.id || '').trim().toLowerCase();
        const name = String(b.band_name || b.name || '').trim().toLowerCase();
        const slug = String(b.custom_slug || b.slug || '').trim().toLowerCase();
        if (id && id !== MIGUEL_BAND_ID) ids.add(id);
        if (name && name !== 'virulent excision') names.add(name);
        if (slug && slug !== 'virulent-excision') slugs.add(slug);
      }
    }
  } catch {
    // Ignore lazy initialization errors during early module bootstrap
  }
  cachedSeededBandIndex = { ids, slugs, names };
  return cachedSeededBandIndex;
}

function isMiguelOwnerProfile(userProfile?: any, userId?: string): boolean {
  const id = String(userProfile?.id || userId || '').trim().toLowerCase();
  if (id === MIGUEL_USER_ID) return true;
  if (!userProfile || typeof userProfile !== 'object') return false;
  const email = String(userProfile.email || '').trim().toLowerCase();
  if (email === 'goregrindsickness@gmail.com') return true;
  const handle = String(userProfile.console_handle || userProfile.handle || '')
    .replace(/^@+/, '')
    .trim()
    .toLowerCase();
  if (handle === 'bdmceo') return true;
  const name = String(userProfile.full_name || userProfile.name || '').trim().toLowerCase();
  return name.includes('miguel') && (name.includes('goregrinder') || name.includes('medina'));
}

function getRegisteredBandRefs(userProfile?: any): { ids: Set<string>; names: Set<string> } {
  const ids = new Set<string>();
  const names = new Set<string>();
  if (!userProfile || typeof userProfile !== 'object') return { ids, names };

  const profileBandId = String(userProfile.band_id || '').trim().toLowerCase();
  if (profileBandId && !PLACEHOLDER_BAND_IDS.has(profileBandId)) {
    ids.add(profileBandId);
  }
  const profileBandName = String(userProfile.band_name || userProfile.bandName || '').trim().toLowerCase();
  if (profileBandName && !PLACEHOLDER_BAND_NAMES.has(profileBandName)) {
    names.add(profileBandName);
  }

  const regs = userProfile.registered_workspaces;
  if (Array.isArray(regs)) {
    for (const entry of regs) {
      if (entry && typeof entry === 'object' && String(entry.type || '').trim().toLowerCase() === 'band') {
        const refId = String(entry.id || '').trim().toLowerCase();
        const refName = String(entry.name || '').trim().toLowerCase();
        if (refId && !PLACEHOLDER_BAND_IDS.has(refId)) ids.add(refId);
        if (refName && !PLACEHOLDER_BAND_NAMES.has(refName)) names.add(refName);
      }
    }
  }
  return { ids, names };
}

/**
 * Determines whether a band record represents a workspace the user genuinely owns,
 * runs, claimed, or manages — excluding seeded or curated community archive bands
 * that happen to share the curator's `creator_id`.
 */
export function isOwnedManagedBand(band: any, userProfile?: any, userId?: string): boolean {
  if (!band || typeof band !== 'object') return false;

  const bId = String(band.id || '').trim().toLowerCase();
  const bName = String(band.band_name || band.name || '').trim().toLowerCase();
  const bSlug = String(band.custom_slug || band.slug || '').trim().toLowerCase();

  if (!bId && !bName) return false;
  if (bId && PLACEHOLDER_BAND_IDS.has(bId)) return false;
  if (bName && PLACEHOLDER_BAND_NAMES.has(bName)) return false;

  const isVirulent = bId === MIGUEL_BAND_ID || bName === 'virulent excision';
  if (isVirulent) {
    if (userProfile || userId) {
      return isMiguelOwnerProfile(userProfile, userId);
    }
    const creatorId = String(band.creator_id || band.owner_id || band.user_id || '').trim().toLowerCase();
    return !creatorId || creatorId === MIGUEL_USER_ID;
  }

  const verificationStatus = String(band.verification_status || '').trim().toLowerCase();
  const isVerifiedOfficial =
    band.is_verified === true ||
    verificationStatus === 'verified_official' ||
    verificationStatus === 'verified';
  const isManagedClient = band.is_managed_client === true;
  const hasVerificationPlatform =
    typeof band.verification_platform === 'string' && band.verification_platform.trim().length > 0;

  const isExplicitCommunityArchive =
    band.is_community_archive === true ||
    band.is_community === true ||
    band.is_seeded === true ||
    verificationStatus === 'community_archive' ||
    verificationStatus === 'unclaimed' ||
    verificationStatus === 'claim_pending' ||
    verificationStatus === 'pending_verification' ||
    verificationStatus === 'rejected' ||
    String(band.source || '').trim().toLowerCase() === 'community' ||
    String(band.source || '').trim().toLowerCase() === 'seed';

  if (isExplicitCommunityArchive && !isVerifiedOfficial && !isManagedClient) {
    return false;
  }

  const seededIndex = getSeededCommunityBandIndex();
  const matchesSeededCatalog = Boolean(
    (bId && seededIndex.ids.has(bId)) ||
      (bSlug && seededIndex.slugs.has(bSlug)) ||
      (bName && seededIndex.names.has(bName))
  );

  // Seeded community archive bands are never user-run workspaces unless explicitly claimed/verified or added as a managed TM client
  if (matchesSeededCatalog) {
    return isVerifiedOfficial || isManagedClient;
  }

  // Positive ownership / management signals
  if (isVerifiedOfficial || isManagedClient || hasVerificationPlatform) {
    return true;
  }

  // Matches an explicitly registered band workspace on the user's profile (and not a community archive)
  const registeredRefs = getRegisteredBandRefs(userProfile);
  const matchesRegisteredProfileBand = Boolean(
    (bId && registeredRefs.ids.has(bId)) ||
      (bName && registeredRefs.names.has(bName))
  );
  if (matchesRegisteredProfileBand && !band.curated_by) {
    return true;
  }

  // Curated community archive records or unverified DB rows (is_verified === false / null) are excluded
  if (band.curated_by) {
    return false;
  }
  if (band.is_verified === false || band.is_verified === null) {
    return false;
  }

  return true;
}

export function filterOwnedManagedBands<T = any>(bands: T[], userProfile?: any, userId?: string): T[] {
  if (!Array.isArray(bands)) return [];
  const seenIds = new Set<string>();
  const out: T[] = [];
  for (const b of bands) {
    if (!isOwnedManagedBand(b, userProfile, userId)) continue;
    const rawId = String((b as any)?.id || '').trim().toLowerCase();
    if (rawId) {
      if (seenIds.has(rawId)) continue;
      seenIds.add(rawId);
    }
    out.push(b);
  }
  return out;
}

export const fetchUserBands = async (userId: string, userProfile?: any) => {
  if (!userId) return [];
  const supabase = getSupabase();
  if (!supabase) return [];

  let querySucceeded = false;
  return cachedSupabaseQuery(
    `user_bands:${userId}`,
    async () => {
      try {
        const { data, error } = await supabase
          .from('bands')
          .select(BAND_DETAIL_COLUMNS)
          .eq('creator_id', userId)
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) {
          console.warn('Notice fetching bands:', error.message);
          return [];
        }

        querySucceeded = true;
        return filterOwnedManagedBands(mapBandData(data || []), userProfile, userId);
      } catch (err: any) {
        console.warn('Notice fetching bands exception:', err?.message || err);
        return [];
      }
    },
    DEFAULT_QUERY_TTL_MS,
    (rows) => querySucceeded && Array.isArray(rows)
  );
};

export const VIRULENT_EXCISION_BAND_ID = 'cbddb810-259b-4230-9968-3d402dfdb872';
export const MEDICAL_MALPRACTICE_BAND_ID = 'ca689dd7-25a9-4aa0-9d27-31af1ab47634';
export const VIRULENT_EXCISION_CANONICAL_LOGO =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/avatars/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-logo_1786739491396.jpg?t=1786739491396';
export const VIRULENT_EXCISION_CANONICAL_COVER =
  'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/bannersv2/5403162d-1947-43aa-b5f6-38a1bd2a1b80/band-cover_1787467851123.jpg?t=1787467851123';
export const VIRULENT_EXCISION_CANONICAL_BIO =
  'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam. Driven by themes of biological reconfiguration and systemic depopulation, the project stands as an uncompromising, heavy-hitting soundtrack to humanity’s extinction..';
const VIRULENT_EXCISION_TRUNCATED_BIO =
  'V.E. is brutal death metal, fusing old-school NYDM weight with modern technical slam.';

export function isMedicalMalpracticeContaminatedMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  // Scope strictly to the real Supabase storage URLs belonging to Medical Malpractice
  if (!lower.includes('cyjnpuneruonskfzpmqo.supabase.co')) return false;
  return (
    lower.includes('band-logo_1797460204899') ||
    lower.includes('band-cover_1797464515926')
  );
}

/**
 * Safely heals Miguel's Virulent Excision band record when contaminated by Medical Malpractice
 * artwork or stripped by a legacy non-partial profile upsert. Never overwrites legitimate user edits
 * or unrelated bands.
 */
export function reconcileVirulentExcisionRecord(
  band: any,
  userProfile?: any
): { band: any; patch: Record<string, any>; needsHeal: boolean } {
  if (!band || typeof band !== 'object') {
    return { band, patch: {}, needsHeal: false };
  }

  const bandId = String(band.id || '').trim().toLowerCase();
  const bandName = String(band.band_name || band.name || '').trim().toLowerCase();
  const bandSlug = String(band.custom_slug || band.slug || '').trim().toLowerCase();
  const isVirulent =
    bandId === VIRULENT_EXCISION_BAND_ID ||
    bandName === 'virulent excision' ||
    bandSlug === 'virulent-excision';

  const isMiguelRecordOrUser =
    isMiguelOwnerProfile(userProfile) ||
    String(band.creator_id || band.owner_id || '').trim().toLowerCase() === MIGUEL_USER_ID;

  if (!isVirulent || !isMiguelRecordOrUser) {
    return { band, patch: {}, needsHeal: false };
  }

  const patch: Record<string, any> = {};

  const currentLogo = String(band.logo_url || band.avatar_url || '').trim();
  if (!currentLogo || isMedicalMalpracticeContaminatedMediaUrl(currentLogo)) {
    patch.logo_url = VIRULENT_EXCISION_CANONICAL_LOGO;
  }

  const currentCover = String(band.cover_url || band.banner_url || '').trim();
  if (!currentCover || isMedicalMalpracticeContaminatedMediaUrl(currentCover)) {
    patch.cover_url = VIRULENT_EXCISION_CANONICAL_COVER;
  }

  const hasExplicitBio = Object.prototype.hasOwnProperty.call(band, 'bio') && band.bio !== undefined && band.bio !== null;
  const currentBio = String(band.bio ?? band.description ?? '').trim();
  if ((!hasExplicitBio && !currentBio) || currentBio === VIRULENT_EXCISION_TRUNCATED_BIO) {
    patch.bio = VIRULENT_EXCISION_CANONICAL_BIO;
  }

  const rawCity = String(band.city || '').trim();
  const rawState = String(band.state_province || band.state || '').trim();
  const rawCountry = String(band.country || '').trim();
  const looksCorruptLocation =
    (!rawCity && !rawState && !rawCountry) ||
    (!rawState && !rawCountry && (rawCity.toUpperCase() === 'USA' || rawCity.toLowerCase() === 'denison'));
  if (looksCorruptLocation) {
    patch.city = 'Denison';
    patch.state_province = 'TX';
    patch.country = 'USA';
  }

  const currentGenres = sanitizeMicroGenres(band.micro_genres);
  const hasLeakedPersonalDefaults = currentGenres.some(
    (g) => g.toLowerCase() === 'groovy goregrind' || g.toLowerCase() === 'cybergrind'
  );
  if (currentGenres.length === 0 || hasLeakedPersonalDefaults) {
    patch.micro_genres = ['Brutal Death Metal', 'Death Metal', 'Slamming BDM'];
  }

  if (band.is_verified !== true) {
    patch.is_verified = true;
  }
  if (!band.custom_slug) {
    patch.custom_slug = 'virulent-excision';
  }
  if (!band.metal_archives_url) {
    patch.metal_archives_url = 'https://www.metal-archives.com/bands/Virulent_Excision/3540459437';
  }
  if (!band.record_label && !band.label) {
    patch.record_label = 'Comatose Music';
  }

  const needsHeal = Object.keys(patch).length > 0;
  if (!needsHeal) {
    return { band, patch: {}, needsHeal: false };
  }

  const resolvedCity = patch.city ?? band.city ?? 'Denison';
  const resolvedState = patch.state_province ?? band.state_province ?? 'TX';
  const resolvedCountry = patch.country ?? band.country ?? 'USA';
  const resolvedHomebase =
    [resolvedCity, resolvedState, resolvedCountry].filter(Boolean).join(', ') || 'Denison, TX, USA';
  const resolvedGenres = patch.micro_genres ?? currentGenres;
  const resolvedLogo = patch.logo_url ?? currentLogo;
  const resolvedCover = patch.cover_url ?? currentCover;

  const healedBand = {
    ...band,
    ...patch,
    band_name: band.band_name || band.name || 'Virulent Excision',
    name: band.name || band.band_name || 'Virulent Excision',
    avatar_url: resolvedLogo,
    logo_url: resolvedLogo,
    cover_url: resolvedCover,
    banner_url: resolvedCover,
    homebase: resolvedHomebase,
    location: resolvedHomebase,
    genre: resolvedGenres.length > 0 ? resolvedGenres.join(' • ') : 'Brutal Death Metal',
    genres: resolvedGenres,
    genre_tags: resolvedGenres,
    record_label: patch.record_label ?? band.record_label ?? band.label ?? 'Comatose Music',
    label: patch.record_label ?? band.label ?? band.record_label ?? 'Comatose Music',
  };

  return { band: healedBand, patch, needsHeal: true };
}

/**
 * Verification step after setBandLogoUrl that cross-references the Supabase storage URL
 * with the local cache and forces a re-sync if they mismatch.
 * Strictly requires an explicit concrete `bandId` so one band can never overwrite another.
 */
export function verifyAndResyncBandLogo(url: string, bandId?: string) {
  if (!url || typeof window === 'undefined') return;
  try {
    const isStorageUrl = url.includes('supabase.co/storage') || url.startsWith('http') || url.startsWith('data:');
    if (!isStorageUrl) return;

    const normalizedBandId = bandId ? String(bandId).trim() : '';
    const invalidScopeIds = new Set(['', 'undefined', 'null', 'band', 'artist', 'default', 'band:active', 'my_band_id']);
    if (invalidScopeIds.has(normalizedBandId.toLowerCase())) {
      return;
    }

    const normalizedBandUUID = ensureUUID(normalizedBandId);

    try {
      localStorage.setItem(`nexus_core_band_logo_${normalizedBandId}`, url);
    } catch (_) {}
    cacheBandImage(normalizedBandId, 'logo', url);

    const matchesTargetBand = (b: any): boolean => {
      if (!b) return false;
      return Boolean(
        b.id === normalizedBandId ||
        (b.id && ensureUUID(b.id) === normalizedBandUUID) ||
        (b.custom_slug && b.custom_slug === normalizedBandId)
      );
    };

    // 1. Check nexus_active_band (ONLY when its id/slug explicitly matches bandId)
    const activeRaw = localStorage.getItem('nexus_active_band');
    if (activeRaw) {
      try {
        const activeBandObj = JSON.parse(activeRaw);
        if (matchesTargetBand(activeBandObj) && activeBandObj.logo_url !== url) {
          console.log('[verifyAndResyncBandLogo] Mismatch detected in nexus_active_band. Forcing re-sync...', { cached: activeBandObj.logo_url, newUrl: url });
          activeBandObj.logo_url = url;
          activeBandObj.avatar_url = url;
          activeBandObj.avatar = url;
          localStorage.setItem('nexus_active_band', JSON.stringify(activeBandObj));
          window.dispatchEvent(new CustomEvent('nexus_active_band_updated', { detail: activeBandObj }));
        }
      } catch (_) {}
    }

    // 2. Check nexus_registered_bands
    const regRaw = localStorage.getItem('nexus_registered_bands');
    if (regRaw) {
      let registered = JSON.parse(regRaw);
      if (Array.isArray(registered)) {
        let changed = false;
        registered = registered.map((b: any) => {
          if (matchesTargetBand(b) && b.logo_url !== url) {
            changed = true;
            return { ...b, logo_url: url, avatar_url: url, avatar: url };
          }
          return b;
        });
        if (changed) {
          localStorage.setItem('nexus_registered_bands', JSON.stringify(registered));
        }
      }
    }

    // 3. Check nexus_community_bands_v2
    const commRaw = localStorage.getItem('nexus_community_bands_v2');
    if (commRaw) {
      let commList = JSON.parse(commRaw);
      if (Array.isArray(commList)) {
        let changed = false;
        commList = commList.map((b: any) => {
          if (matchesTargetBand(b) && b.logo_url !== url) {
            changed = true;
            return { ...b, logo_url: url, avatar_url: url, avatar: url };
          }
          return b;
        });
        if (changed) {
          localStorage.setItem('nexus_community_bands_v2', JSON.stringify(commList));
          useCommunityBandsStore.getState().notifyUpdated(commList);
        }
      }
    }

    // 4. Check nexus_bands_list
    const listRaw = localStorage.getItem('nexus_bands_list');
    if (listRaw) {
      let list = JSON.parse(listRaw);
      if (Array.isArray(list)) {
        let changed = false;
        list = list.map((b: any) => {
          if (matchesTargetBand(b) && b.logo_url !== url) {
            changed = true;
            return { ...b, logo_url: url, avatar_url: url, avatar: url };
          }
          return b;
        });
        if (changed) {
          localStorage.setItem('nexus_bands_list', JSON.stringify(list));
        }
      }
    }
  } catch (err) {
    console.warn('[verifyAndResyncBandLogo] Error during verification & re-sync:', err);
  }
}
