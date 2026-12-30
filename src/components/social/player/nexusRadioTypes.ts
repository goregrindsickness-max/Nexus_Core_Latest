import {
  normalizeScopeId,
  readScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

export type RadioPlayerMode = 'video_vault' | 'nexus_radio';

export const RADIO_MODE_STORAGE_KEY = 'nexus_scene_radio_mode_v1';

/**
 * 10-Band Launch Gate for Nexus Radio.
 *
 * IMPORTANT BEFORE GOING LIVE:
 * Flip NEXUS_RADIO_DEV_PREVIEW to `false` before production launch so that
 * only users on a network with `verifiedBandCount >= NEXUS_RADIO_MIN_VERIFIED_BANDS`
 * (or platform admin `@bdmCEO`) see the Nexus Radio tab.
 */
export const NEXUS_RADIO_MIN_VERIFIED_BANDS = 10;
export const NEXUS_RADIO_DEV_PREVIEW = true;

export const NEXUS_RADIO_ADMIN_HANDLES = ['bdmceo', '@bdmceo'] as const;

export interface NexusRadioPurchasableFormat {
  id?: string;
  format: string;
  label?: string;
  price: number;
  stock?: number | null;
  shipping_class?: string;
  enabled?: boolean;
}

export interface NexusRadioTrack {
  id: string;
  title: string;
  bandId: string;
  bandName: string;
  releaseTitle: string;
  releaseId: string;
  genreKey: string;
  artworkUrl: string;
  audioUrl: string;
  durationSec: number;
  verified: boolean;
  releaseYear?: string;
  labelName?: string;
  isDevPreview?: boolean;
  /** End-to-end Listen -> Purchase commerce metadata */
  price?: number;
  isForSale?: boolean;
  purchasableFormats?: NexusRadioPurchasableFormat[];
  bandcampUrl?: string;
  stripeEnabled?: boolean;
  storefrontItemId?: string;
}

export interface NexusRadioGateOptions {
  verifiedBandCount: number;
  userHandle?: string | null;
  isAdmin?: boolean;
  devPreview?: boolean;
}

export function isNexusRadioAdminHandle(handle?: string | null): boolean {
  const normalized = String(handle || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  if (!normalized) return false;
  return normalized === 'bdmceo';
}

export function shouldShowNexusRadioTab({
  verifiedBandCount,
  userHandle,
  isAdmin = false,
  devPreview = NEXUS_RADIO_DEV_PREVIEW,
}: NexusRadioGateOptions): boolean {
  if (devPreview) return true;
  if (isAdmin || isNexusRadioAdminHandle(userHandle)) return true;
  return Number.isFinite(verifiedBandCount) && verifiedBandCount >= NEXUS_RADIO_MIN_VERIFIED_BANDS;
}

function resolveModeStorageScope(userId?: string | null): string | null {
  return userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId();
}

export function readSavedRadioMode(userId?: string | null): RadioPlayerMode {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return 'video_vault';
  }
  try {
    const scopeId = resolveModeStorageScope(userId);
    const raw = scopeId
      ? readScopedStorageItem(RADIO_MODE_STORAGE_KEY, scopeId)
      : localStorage.getItem(RADIO_MODE_STORAGE_KEY);
    if (raw === 'nexus_radio' || raw === 'video_vault') {
      return raw;
    }
  } catch {
    // Ignore malformed or blocked storage reads
  }
  return 'video_vault';
}

export function writeSavedRadioMode(mode: RadioPlayerMode, userId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  if (mode !== 'video_vault' && mode !== 'nexus_radio') return;
  try {
    const scopeId = resolveModeStorageScope(userId);
    if (scopeId) {
      writeScopedStorageItem(RADIO_MODE_STORAGE_KEY, scopeId, mode);
    } else {
      localStorage.setItem(RADIO_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore quota or blocked storage writes
  }
}

/**
 * Namespaced metric/like key so Nexus Radio stats share the existing storage maps
 * without ever colliding with YouTube Video Vault videoIds.
 */
export function getNexusRadioMetricKey(trackId: string): string {
  return `nexus_radio:${String(trackId || '').trim()}`;
}

function normalizeForArtistPrefixMatch(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/&amp;/gi, '&')
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Strips any redundant leading "Artist - " / "Artist – " / "Artist — " / "Artist: "
 * prefix from a track title when the leading segment matches the artist name
 * displayed underneath (e.g. "DUST BOLT - Soul Erazor" with artist "DUST BOLT" -> "Soul Erazor").
 */
export function stripLeadingArtistPrefix(
  rawTitle?: string | null,
  artistName?: string | null
): string {
  const title = String(rawTitle || '').trim();
  if (!title) return '';
  const artist = String(artistName || '').trim();
  if (!artist) return title;

  const normArtist = normalizeForArtistPrefixMatch(artist);
  if (normArtist.length < 2) return title;

  // Match spaced or tight hyphen/en-dash/em-dash/colon/pipe delimiters
  const match = title.match(/^(.+?)\s*(?:[-–—:|])\s+(.+)$/) || title.match(/^([^-–—]+?)\s*[-–—]\s*(.+)$/);
  if (!match) return title;

  const leadingSegment = match[1].replace(/^\d{1,2}\.\s*/, '').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  const remainder = match[2].trim();
  if (!remainder) return title;

  const normLeading = normalizeForArtistPrefixMatch(leadingSegment);
  if (normLeading && normLeading === normArtist) {
    return remainder;
  }

  return title;
}

export type NexusPurchaseAction =
  | {
      kind: 'in_app_buy';
      label: string;
      price: number;
      formatLabel: string;
    }
  | {
      kind: 'bandcamp';
      label: string;
      url: string;
    }
  | {
      kind: 'none';
    };

/**
 * Resolves the immediate Listen -> Purchase CTA for a Nexus Radio track:
 * 1. In-app checkout ("Buy $X" / "Add to Cart") when pricing/formats or Stripe is enabled.
 * 2. External "Buy on Bandcamp" fallback when a valid Bandcamp URL exists and Stripe is not active.
 * 3. Otherwise none (caller falls back to "Go to Release").
 */
export function resolveNexusPurchaseAction(
  track?: NexusRadioTrack | null
): NexusPurchaseAction {
  if (!track) return { kind: 'none' };

  const enabledFormats = (track.purchasableFormats || []).filter(
    (f) => f && f.enabled !== false && Number.isFinite(Number(f.price)) && Number(f.price) > 0
  );
  const lowestFormat = enabledFormats.length > 0
    ? [...enabledFormats].sort((a, b) => Number(a.price) - Number(b.price))[0]
    : null;

  const resolvedPrice =
    lowestFormat && Number(lowestFormat.price) > 0
      ? Number(lowestFormat.price)
      : Number.isFinite(Number(track.price)) && Number(track.price) > 0
        ? Number(track.price)
        : 0;

  const hasInAppCheckout = Boolean(
    resolvedPrice > 0 &&
      (track.isForSale || track.stripeEnabled || enabledFormats.length > 0 || track.storefrontItemId)
  );

  // If Stripe is enabled OR release explicitly exposes priced formats / storefront listing, offer direct in-app buy
  if (hasInAppCheckout && (track.stripeEnabled || enabledFormats.length > 0 || track.storefrontItemId || !track.bandcampUrl)) {
    const formattedPrice = Number.isInteger(resolvedPrice)
      ? `$${resolvedPrice}`
      : `$${resolvedPrice.toFixed(2)}`;
    return {
      kind: 'in_app_buy',
      label: `Buy ${formattedPrice}`,
      price: resolvedPrice,
      formatLabel: lowestFormat?.format || 'Digital',
    };
  }

  const cleanBandcamp = String(track.bandcampUrl || '').trim();
  if (/^https?:\/\//i.test(cleanBandcamp)) {
    return {
      kind: 'bandcamp',
      label: 'Buy on Bandcamp',
      url: cleanBandcamp,
    };
  }

  if (hasInAppCheckout) {
    const formattedPrice = Number.isInteger(resolvedPrice)
      ? `$${resolvedPrice}`
      : `$${resolvedPrice.toFixed(2)}`;
    return {
      kind: 'in_app_buy',
      label: `Buy ${formattedPrice}`,
      price: resolvedPrice,
      formatLabel: lowestFormat?.format || 'Digital',
    };
  }

  return { kind: 'none' };
}
