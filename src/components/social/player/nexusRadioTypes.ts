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
  scope?: 'track' | 'release';
}

export interface NexusRadioTrack {
  id: string;
  title: string;
  bandId: string;
  bandName: string;
  releaseTitle: string;
  releaseId: string;
  genreKey: string;
  sceneCategory?: string | null;
  genreTags?: string[];
  artworkUrl: string;
  audioUrl: string;
  durationSec: number;
  verified: boolean;
  releaseYear?: string;
  labelName?: string;
  isDevPreview?: boolean;
  /** End-to-end Listen -> Purchase commerce metadata */
  /** Minimum available price (trackPrice if set, otherwise releasePrice) */
  price?: number;
  /** Explicit individual track price (only set when track itself is sold individually) */
  trackPrice?: number;
  /** Release-level minimum price across configured formats */
  releasePrice?: number;
  isForSale?: boolean;
  purchasableFormats?: NexusRadioPurchasableFormat[];
  bandcampUrl?: string;
  stripeEnabled?: boolean;
  storefrontItemId?: string;
  /** First-class Split release & proportional payout metadata */
  releaseType?: string;
  splitShares?: Array<{
    band_id: string | null;
    band_name: string;
    share_percent: number;
    is_primary?: boolean;
    is_external?: boolean;
  }>;
  collaboratorBandIds?: string[];
  displayArtist?: string;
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

export function formatCurrencyPrice(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0';
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

export function isFormatInStock(fmt?: NexusRadioPurchasableFormat | null): boolean {
  if (!fmt || fmt.enabled === false) return false;
  if (fmt.stock === null || fmt.stock === undefined) return true;
  if (String(fmt.format || '').toLowerCase().includes('digital')) return true;
  return Number(fmt.stock) > 0;
}

/**
 * Returns the complete list of format options for a track's Format Selector:
 * optional individual Digital Track price first (when explicitly set),
 * followed by all configured release formats (Digital, CD, Vinyl, Cassette, etc.).
 */
export function getTrackFormatOptions(
  track?: NexusRadioTrack | null
): NexusRadioPurchasableFormat[] {
  if (!track) return [];
  const options: NexusRadioPurchasableFormat[] = [];

  if (Number.isFinite(Number(track.trackPrice)) && Number(track.trackPrice) > 0) {
    options.push({
      id: `track_${track.id}`,
      format: 'Digital Track',
      label: track.title,
      price: Number(track.trackPrice),
      stock: null,
      shipping_class: 'digital',
      enabled: true,
      scope: 'track',
    });
  }

  const releaseFormats = Array.isArray(track.purchasableFormats) ? track.purchasableFormats : [];
  for (const fmt of releaseFormats) {
    if (!fmt || fmt.enabled === false) continue;
    const price = Number(fmt.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    // Avoid duplicating an identical Digital Track option
    if (
      fmt.scope === 'track' &&
      options.some((o) => o.scope === 'track' && o.format === fmt.format)
    ) {
      continue;
    }
    options.push({
      ...fmt,
      price,
      scope: fmt.scope || 'release',
    });
  }

  return options;
}

export type NexusPurchaseAction =
  | {
      kind: 'in_app_buy';
      scope: 'track' | 'release';
      label: string;
      price: number;
      formatLabel: string;
      hasMultipleFormats: boolean;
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
 * - "Buy Track $X" when the track carries an explicit individual trackPrice.
 * - "Buy Release · From $X" when only release-level pricing/formats exist.
 * - "Buy on Bandcamp" fallback when a valid Bandcamp URL exists and no in-app checkout is active.
 */
export function resolveNexusPurchaseAction(
  track?: NexusRadioTrack | null
): NexusPurchaseAction {
  if (!track) return { kind: 'none' };

  const formatOptions = getTrackFormatOptions(track);
  const inStockFormats = formatOptions.filter(isFormatInStock);
  const pricingPool = inStockFormats.length > 0 ? inStockFormats : formatOptions;

  const hasExplicitTrackPrice =
    Number.isFinite(Number(track.trackPrice)) && Number(track.trackPrice) > 0;
  const releaseFormats = formatOptions.filter((f) => f.scope !== 'track');
  const lowestReleasePool = releaseFormats.filter(isFormatInStock);
  const releasePool = lowestReleasePool.length > 0 ? lowestReleasePool : releaseFormats;

  const minReleasePrice =
    releasePool.length > 0
      ? Math.min(...releasePool.map((f) => f.price))
      : Number.isFinite(Number(track.releasePrice)) && Number(track.releasePrice) > 0
        ? Number(track.releasePrice)
        : 0;

  const fallbackLegacyPrice =
    Number.isFinite(Number(track.price)) && Number(track.price) > 0
      ? Number(track.price)
      : 0;

  const hasInAppCheckout = Boolean(
    track.isForSale ||
      track.stripeEnabled ||
      formatOptions.length > 0 ||
      track.storefrontItemId ||
      hasExplicitTrackPrice ||
      minReleasePrice > 0
  );

  if (
    hasInAppCheckout &&
    (hasExplicitTrackPrice || minReleasePrice > 0 || fallbackLegacyPrice > 0) &&
    (track.stripeEnabled || formatOptions.length > 0 || track.storefrontItemId || !track.bandcampUrl)
  ) {
    if (hasExplicitTrackPrice) {
      const p = Number(track.trackPrice);
      return {
        kind: 'in_app_buy',
        scope: 'track',
        label: `Buy Track ${formatCurrencyPrice(p)}`,
        price: p,
        formatLabel: 'Digital Track',
        hasMultipleFormats: formatOptions.length > 1,
      };
    }
    const resolvedReleasePrice = minReleasePrice > 0 ? minReleasePrice : fallbackLegacyPrice;
    const lowestFmt = pricingPool
      .filter((f) => f.scope !== 'track')
      .sort((a, b) => a.price - b.price)[0];
    return {
      kind: 'in_app_buy',
      scope: 'release',
      label: `Buy Release · From ${formatCurrencyPrice(resolvedReleasePrice)}`,
      price: resolvedReleasePrice,
      formatLabel: lowestFmt?.format || 'Digital',
      hasMultipleFormats: formatOptions.length > 1 || releaseFormats.length > 0,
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

  return { kind: 'none' };
}
