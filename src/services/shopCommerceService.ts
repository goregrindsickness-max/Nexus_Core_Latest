import { getSupabase } from './clientService';
import { inventoryStore } from '../utils/indexedDB';
import { formatCurrency } from '../utils/localePreferences';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
  normalizeScopeId,
} from '../utils/scopedStorage';
import { doesShowFeatureBandEnhanced } from '../utils/bandShowMatching';
import { RETIRED_CLEANUP_SHOW_ID_SET } from './communityShowSyncService';

export const FREE_SHIPPING_THRESHOLD_PER_BAND = 75;
export const FLAT_SHIPPING_PER_BAND = 5;

export function getCurrencyShippingDefaults(currency?: string | null): {
  freeThreshold: number;
  flatRate: number;
} {
  const code = String(currency || 'USD').trim().toUpperCase();
  if (code === 'JPY') return { freeThreshold: 10000, flatRate: 700 };
  if (code === 'KRW') return { freeThreshold: 95000, flatRate: 6000 };
  if (code === 'CLP') return { freeThreshold: 65000, flatRate: 4500 };
  if (code === 'VND') return { freeThreshold: 1800000, flatRate: 120000 };
  if (code === 'ISK') return { freeThreshold: 10000, flatRate: 700 };
  if (code === 'MXN') return { freeThreshold: 1300, flatRate: 95 };
  if (code === 'SEK' || code === 'NOK' || code === 'DKK') {
    return { freeThreshold: 750, flatRate: 50 };
  }
  return {
    freeThreshold: FREE_SHIPPING_THRESHOLD_PER_BAND,
    flatRate: FLAT_SHIPPING_PER_BAND,
  };
}

const STOCK_OVERRIDES_KEY = 'nexus_shop_stock_overrides_v1';
const WISHLIST_KEY = 'nexus_shop_wishlist_v1';
const LISTING_STATUS_KEY = 'nexus_listing_status_v1';
const LISTING_OFFERS_KEY = 'nexus_listing_offers_v1';
const COLLECTIONS_KEY = 'nexus_my_collections_v1';
const CART_STORAGE_KEY = 'nexus_shop_cart_v1';
const SAVED_FOR_LATER_SCOPE_BASE = 'nexus_shop_saved_for_later_v1';
const SAVED_FOR_LATER_GUEST_KEY = 'nexus_shop_saved_for_later_guest_v1';

export type FulfillmentMode = 'ship' | 'booth_pickup';

export interface FulfillmentChoice {
  mode: FulfillmentMode;
  showId?: string;
  showTitle?: string;
  venue?: string;
  date?: string;
}

export type CartFulfillmentMap = Record<string, FulfillmentChoice>;

export interface StockOverrideEntry {
  totalStock?: number;
  variantStocks?: Record<string, number>;
  updatedAt: string;
}

export interface ListingOfferRecord {
  id: string;
  itemId: string;
  itemName: string;
  sellerName: string;
  buyerName: string;
  amount: number;
  tradeNote?: string;
  fulfillmentPreference?: 'local_meetup' | 'protected_shipping';
  status: 'submitted' | 'counter' | 'accepted' | 'declined';
  counterAmount?: number;
  createdAt: string;
}

export function normalizeBandKey(name?: string): string {
  return String(name || 'Nexus Merchant').trim().toLowerCase() || 'nexus merchant';
}

function normalizeStoreToken(val?: any): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function resolveCategoryGroup(item: any): string {
  const cat = normalizeStoreToken(item?.category);
  const sub = normalizeStoreToken(item?.subcategory || item?.rawCategory || item?.item_type);
  if (cat === 'gear' || sub === 'gear') return 'gear';
  if (cat === 'classifieds' || sub === 'classifieds') return 'classifieds';
  if (
    cat === 'media' ||
    cat === 'vinyl' ||
    sub.includes('vinyl') ||
    sub.includes('cd') ||
    sub.includes('cassette') ||
    sub.includes('tape')
  ) {
    return 'media';
  }
  if (cat === 'label') return 'label';
  return 'apparel';
}

function isPlaceholderImage(url?: string): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  return trimmed.length === 0;
}

function stripReleaseTitleSuffixes(rawTitle: string, artistCandidates: string[] = []): {
  baseTitle: string;
  titleWithoutArtist: string;
} {
  let clean = normalizeStoreToken(rawTitle);
  if (!clean) return { baseTitle: '', titleWithoutArtist: '' };

  for (let pass = 0; pass < 3; pass++) {
    const prev = clean;
    clean = clean
      .replace(
        /\s*\((?:ep|lp|single|split|demo|vinyl(?:\s+lp)?(?:\s*\/\s*cd)?|cd(?:\s+digipak)?|cassette(?:\s+tape)?|digital(?:\s+master)?|deluxe|reissue|remaster(?:ed)?)\)\s*$/i,
        ''
      )
      .replace(/(?:\s*[-–—:]\s*|\s+)(?:ep|lp|single|split|demo)\s*$/i, '')
      .trim();
    if (clean === prev) break;
  }

  let titleWithoutArtist = clean;
  for (const artistRaw of artistCandidates) {
    const artist = normalizeStoreToken(artistRaw);
    if (!artist) continue;
    for (const sep of [' - ', ' – ', ' — ', ': ']) {
      if (titleWithoutArtist.startsWith(artist + sep)) {
        const stripped = titleWithoutArtist.slice(artist.length + sep.length).trim();
        if (stripped) {
          titleWithoutArtist = stripped;
        }
        break;
      }
    }
  }

  return { baseTitle: clean, titleWithoutArtist };
}

export type ShippingClass = 'digital' | 'standard' | 'heavy';

export interface ReleaseVariant {
  id: string;
  format: 'Digital' | 'CD' | 'Cassette' | 'Vinyl' | string;
  label?: string;
  price: number;
  stock: number | null;
  shipping_class: ShippingClass;
  enabled: boolean;
}

export function normalizeShippingClass(
  val?: unknown,
  formatOrCategoryHint?: string | null
): ShippingClass {
  const raw = String(val || '').trim().toLowerCase();
  if (raw === 'digital') return 'digital';
  if (raw === 'heavy') return 'heavy';
  if (raw === 'standard') return 'standard';

  const hint = String(formatOrCategoryHint || '').trim().toLowerCase();
  if (hint) {
    if (
      hint.includes('digital') ||
      hint.includes('mp3') ||
      hint.includes('wav') ||
      hint.includes('flac') ||
      hint.includes('download')
    ) {
      return 'digital';
    }
    if (
      hint.includes('vinyl') ||
      hint.includes('12"') ||
      hint.includes('7"') ||
      /\blp\b/.test(hint) ||
      hint.includes('hoodie') ||
      hint.includes('pullover') ||
      hint.includes('jacket') ||
      hint.includes('heavy')
    ) {
      return 'heavy';
    }
  }
  return 'standard';
}

export function resolvePhysicalFormatKey(formatLabel?: string | null): 'vinyl' | 'cd' | 'cassette' | 'digital' | null {
  const lower = String(formatLabel || '').trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('vinyl') || lower.includes('12"') || lower.includes('7"') || /\blp\b/.test(lower)) {
    return 'vinyl';
  }
  if (lower.includes('cd') || lower.includes('digipak') || lower.includes('compact disc')) {
    return 'cd';
  }
  if (lower.includes('cassette') || lower.includes('tape')) {
    return 'cassette';
  }
  if (lower.includes('digital') || lower.includes('mp3') || lower.includes('wav') || lower.includes('flac')) {
    return 'digital';
  }
  return null;
}

export function getCanonicalFormatPillLabel(formatOrSize?: string | null): string {
  const fmt = resolvePhysicalFormatKey(formatOrSize);
  if (fmt === 'digital') return 'Digital';
  if (fmt === 'cd') return 'CD';
  if (fmt === 'cassette') return 'Cassette';
  if (fmt === 'vinyl') return 'Vinyl';
  return String(formatOrSize || 'Standard').trim() || 'Standard';
}

export function getVariantSelectionKey(variant: {
  format?: string;
  label?: string;
  size?: string;
}): string {
  const fmt = String(variant?.format || variant?.size || 'Standard').trim();
  const lbl = String(variant?.label || '').trim();
  if (lbl && lbl.toLowerCase() !== fmt.toLowerCase()) {
    return `${fmt} · ${lbl}`;
  }
  return fmt;
}

function parsePositivePrice(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseNonNegativePrice(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function getNormalizedReleaseVariants(
  item: any,
  options?: { includeDisabled?: boolean }
): ReleaseVariant[] {
  if (!item || typeof item !== 'object') return [];
  const includeDisabled = Boolean(options?.includeDisabled);
  const rawList: any[] | null = Array.isArray(item.variants)
    ? item.variants
    : Array.isArray(item.formats?.meta?.variants)
      ? item.formats.meta.variants
      : null;

  if (rawList && rawList.length > 0) {
    const normalized = rawList
      .map((v: any, idx: number): ReleaseVariant | null => {
        if (!v || typeof v !== 'object') return null;
        const format = String(v.format || v.size || v.label || 'Standard').trim();
        if (!format) return null;
        const label =
          v.label && String(v.label).trim().toLowerCase() !== format.toLowerCase()
            ? String(v.label).trim()
            : '';
        const shippingClass = normalizeShippingClass(v.shipping_class || v.shippingClass, format);
        const isUnlimitedFlag =
          Boolean(v.is_unlimited) ||
          v.stock === null ||
          (shippingClass === 'digital' && (v.stock === undefined || v.stock === '' || v.stock === null));
        const rawStockNum = Number(v.stock ?? v.qty);
        const stock = isUnlimitedFlag
          ? null
          : Number.isFinite(rawStockNum)
            ? Math.max(0, rawStockNum)
            : typeof item.stock === 'number'
              ? Math.max(0, item.stock)
              : 25;
        const explicitPrice =
          parseNonNegativePrice(v.price) ??
          (item.formatPrices && parseNonNegativePrice(item.formatPrices[getVariantSelectionKey({ format, label })])) ??
          (item.formatPrices && parseNonNegativePrice(item.formatPrices[format]));
        const fallbackPrice = parseNonNegativePrice(item.price) ?? 0;

        return {
          id: String(v.id || `var_${idx}_${format.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`),
          format,
          ...(label ? { label } : {}),
          price: explicitPrice !== null ? explicitPrice : fallbackPrice,
          stock,
          shipping_class: shippingClass,
          enabled: v.enabled !== false,
        };
      })
      .filter((v): v is ReleaseVariant => Boolean(v && (includeDisabled || v.enabled)));

    if (normalized.length > 0) return normalized;
  }

  // Fallback: synthesize ReleaseVariant[] from legacy release `formats` or `formatPrices` + `sizes`
  const formats = item.formats && typeof item.formats === 'object' ? item.formats : null;
  if (formats || (Array.isArray(item.sizes) && item.sizes.some((s: string) => resolvePhysicalFormatKey(s) !== null))) {
    const meta = extractReleaseFormatMeta(item);
    const derived: ReleaseVariant[] = [];
    const sizesSource: string[] = Array.isArray(item.sizes) && item.sizes.length > 0
      ? item.sizes
      : Object.keys(meta.variantStocks || {}).length > 0
        ? Object.keys(meta.variantStocks || {})
        : ['Vinyl LP', 'CD Digipak', 'Cassette Tape'];

    sizesSource.forEach((sz, idx) => {
      const fmtKey = resolvePhysicalFormatKey(sz);
      const shippingClass = normalizeShippingClass(item.shipping_class, sz);
      const isDigital = fmtKey === 'digital' || shippingClass === 'digital';
      const stock = isDigital
        ? null
        : meta.variantStocks && meta.variantStocks[sz] !== undefined
          ? meta.variantStocks[sz]
          : item.variantStocks && item.variantStocks[sz] !== undefined
            ? Math.max(0, Number(item.variantStocks[sz]) || 0)
            : typeof item.stock === 'number'
              ? Math.max(0, item.stock)
              : 25;
      const price =
        item.formatPrices?.[sz] ??
        meta.formatPrices[sz] ??
        (fmtKey ? parseNonNegativePrice(formats?.[fmtKey]?.price) : null) ??
        meta.basePrice;
      derived.push({
        id: `legacy_${idx}_${sz.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        format: sz,
        price: Number.isFinite(Number(price)) ? Math.max(0, Number(price)) : 0,
        stock,
        shipping_class: shippingClass,
        enabled: true,
      });
    });
    return derived;
  }

  return [];
}

export function findMatchingVariant(
  item: any,
  selectedKeyOrId?: string | null
): ReleaseVariant | null {
  if (!item || !selectedKeyOrId) return null;
  const variants = getNormalizedReleaseVariants(item);
  if (variants.length === 0) return null;
  const target = String(selectedKeyOrId).trim().toLowerCase();
  if (!target) return null;

  return (
    variants.find((v) => v.id.toLowerCase() === target) ||
    variants.find((v) => getVariantSelectionKey(v).toLowerCase() === target) ||
    variants.find((v) => String(v.format).toLowerCase() === target) ||
    variants.find((v) => getCanonicalFormatPillLabel(v.format).toLowerCase() === target) ||
    null
  );
}

export function getItemPriceRange(item: any): {
  minPrice: number;
  maxPrice: number;
  hasRange: boolean;
  enabledVariants: ReleaseVariant[];
} {
  const enabledVariants = getNormalizedReleaseVariants(item);
  if (enabledVariants.length > 0) {
    const prices = enabledVariants
      .map((v) => Number(v.price))
      .filter((p) => Number.isFinite(p) && p >= 0);
    if (prices.length > 0) {
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      return {
        minPrice,
        maxPrice,
        hasRange: maxPrice > minPrice,
        enabledVariants,
      };
    }
  }

  const base = Number.isFinite(Number(item?.price)) ? Math.max(0, Number(item.price)) : 0;
  return {
    minPrice: base,
    maxPrice: base,
    hasRange: false,
    enabledVariants: [],
  };
}

export function getItemFormatPriceRange(item: any, currency?: string | null): string {
  const { minPrice, maxPrice, hasRange } = getItemPriceRange(item);
  const resolvedCurrency = currency || item?.currency || 'USD';
  if (hasRange) {
    return `${formatCurrency(minPrice, resolvedCurrency)} – ${formatCurrency(maxPrice, resolvedCurrency)}`;
  }
  return formatCurrency(minPrice, resolvedCurrency);
}

export function resolveItemShippingClass(
  item: any,
  selectedSizeOrVariant?: string | null
): ShippingClass {
  if (!item) return 'standard';
  if (selectedSizeOrVariant) {
    const matched = findMatchingVariant(item, selectedSizeOrVariant);
    if (matched) return matched.shipping_class;
    const rawMatched = Array.isArray(item.variants)
      ? item.variants.find(
          (v: any) =>
            String(v?.id || '').toLowerCase() === String(selectedSizeOrVariant).trim().toLowerCase() ||
            String(v?.size || v?.label || v?.format || '').trim().toLowerCase() ===
              String(selectedSizeOrVariant).trim().toLowerCase()
        )
      : null;
    if (rawMatched?.shipping_class) {
      return normalizeShippingClass(rawMatched.shipping_class, selectedSizeOrVariant);
    }
    const hintKey = resolvePhysicalFormatKey(selectedSizeOrVariant);
    if (hintKey === 'digital') return 'digital';
    if (hintKey === 'vinyl') return 'heavy';
    if (hintKey === 'cd' || hintKey === 'cassette') return 'standard';
  }

  if (item.shipping_class || item.shippingClass) {
    return normalizeShippingClass(
      item.shipping_class || item.shippingClass,
      `${item.subcategory || ''} ${item.category || ''} ${item.item_type || ''} ${item.name || ''}`
    );
  }

  return normalizeShippingClass(
    undefined,
    `${item.subcategory || ''} ${item.category || ''} ${item.item_type || ''} ${item.size || ''} ${item.selectedSize || ''}`
  );
}

export function extractReleaseFormatMeta(release: any): {
  variantStocks?: Record<string, number>;
  formatPrices: Record<string, number>;
  totalPhysicalStock?: number;
  basePrice: number;
  variants?: ReleaseVariant[];
} {
  const formats = release?.formats && typeof release.formats === 'object' ? release.formats : {};
  const vinylMeta = formats.vinyl || {};
  const cdMeta = formats.cd || {};
  const cassetteMeta = formats.cassette || {};
  const digitalMeta = formats.digital || {};
  const relMeta = formats.meta || {};

  const explicitVariantsRaw = Array.isArray(release?.variants)
    ? release.variants
    : Array.isArray(relMeta?.variants)
      ? relMeta.variants
      : null;

  if (explicitVariantsRaw && explicitVariantsRaw.length > 0) {
    const normalized: ReleaseVariant[] = explicitVariantsRaw
      .map((v: any, idx: number): ReleaseVariant | null => {
        if (!v || typeof v !== 'object') return null;
        const format = String(v.format || v.size || v.label || 'Standard').trim();
        const label =
          v.label && String(v.label).trim().toLowerCase() !== format.toLowerCase()
            ? String(v.label).trim()
            : '';
        const shippingClass = normalizeShippingClass(v.shipping_class || v.shippingClass, format);
        const isUnlimited =
          shippingClass === 'digital' ||
          v.stock === null ||
          v.is_unlimited === true;
        const numericStock = isUnlimited ? null : Math.max(0, Number(v.stock ?? v.qty ?? 0) || 0);
        const priceVal = parseNonNegativePrice(v.price) ?? parsePositivePrice(release?.price) ?? 0;
        return {
          id: String(v.id || `var_${idx}`),
          format,
          ...(label ? { label } : {}),
          price: priceVal,
          stock: numericStock,
          shipping_class: shippingClass,
          enabled: v.enabled !== false,
        };
      })
      .filter((v): v is ReleaseVariant => Boolean(v && v.enabled));

    if (normalized.length > 0) {
      const formatPrices: Record<string, number> = {};
      const variantStocks: Record<string, number> = {};
      let totalPhysicalStock = 0;
      let hasPhysicalStock = false;

      normalized.forEach((v) => {
        const key = getVariantSelectionKey(v);
        formatPrices[key] = v.price;
        if (formatPrices[v.format] === undefined) {
          formatPrices[v.format] = v.price;
        }
        if (v.stock !== null) {
          hasPhysicalStock = true;
          variantStocks[key] = v.stock;
          totalPhysicalStock += v.stock;
        }
      });

      const validPrices = normalized.map((v) => v.price).filter((p) => Number.isFinite(p) && p >= 0);
      const basePrice =
        parsePositivePrice(release?.price) ??
        parsePositivePrice(relMeta?.retailPrice) ??
        (validPrices.length > 0 ? Math.min(...validPrices) : 25);

      return {
        ...(hasPhysicalStock ? { variantStocks, totalPhysicalStock } : {}),
        formatPrices,
        basePrice,
        variants: normalized,
      };
    }
  }

  const releaseLevelPrice =
    parsePositivePrice(relMeta.retailPrice) ??
    parsePositivePrice(release?.retailPrice) ??
    parsePositivePrice(release?.price);

  const vinylPrice = parsePositivePrice(vinylMeta.price) ?? releaseLevelPrice ?? 25;
  const cdPrice =
    parsePositivePrice(cdMeta.price) ??
    (releaseLevelPrice !== null && releaseLevelPrice < 20
      ? Math.max(10, Number((releaseLevelPrice * 0.6).toFixed(2)))
      : 15);
  const cassettePrice =
    parsePositivePrice(cassetteMeta.price) ??
    (releaseLevelPrice !== null && releaseLevelPrice < 20
      ? Math.max(8, Number((releaseLevelPrice * 0.48).toFixed(2)))
      : 12);
  const digitalPrice = parsePositivePrice(digitalMeta.price) ?? 10;

  const formatPrices: Record<string, number> = {
    'Vinyl LP': vinylPrice,
    'Vinyl LP (180g)': vinylPrice,
    'CD Digipak': cdPrice,
    'Cassette Tape': cassettePrice,
    'Digital Master': digitalPrice,
  };

  let vinylStock: number | undefined;
  if (Array.isArray(vinylMeta.variants) && vinylMeta.variants.length > 0) {
    vinylStock = vinylMeta.variants.reduce((sum: number, v: any) => sum + Math.max(0, Number(v?.qty ?? v?.stock ?? 0)), 0);
  } else if (vinylMeta.warehouse_qty !== undefined || vinylMeta.stock !== undefined) {
    vinylStock = Math.max(0, Number(vinylMeta.warehouse_qty ?? vinylMeta.stock) || 0);
  }

  const cdStock =
    cdMeta.warehouse_qty !== undefined || cdMeta.stock !== undefined
      ? Math.max(0, Number(cdMeta.warehouse_qty ?? cdMeta.stock) || 0)
      : undefined;
  const cassetteStock =
    cassetteMeta.warehouse_qty !== undefined || cassetteMeta.stock !== undefined
      ? Math.max(0, Number(cassetteMeta.warehouse_qty ?? cassetteMeta.stock) || 0)
      : undefined;

  const hasAnyExplicitStock =
    vinylStock !== undefined || cdStock !== undefined || cassetteStock !== undefined;

  if (hasAnyExplicitStock) {
    const v = vinylStock ?? 0;
    const c = cdStock ?? 0;
    const k = cassetteStock ?? 0;
    const totalPhysicalStock = v + c + k;
    return {
      variantStocks: {
        'Vinyl LP': v,
        'CD Digipak': c,
        'Cassette Tape': k,
      },
      formatPrices,
      totalPhysicalStock,
      basePrice: vinylPrice,
    };
  }

  return {
    formatPrices,
    basePrice: vinylPrice,
  };
}

export function getItemFormatPrice(item: any, selectedSize?: string | null): number {
  const basePrice =
    item?.price !== undefined && item?.price !== null && Number.isFinite(Number(item.price))
      ? Math.max(0, Number(item.price))
      : 25;

  if (!selectedSize || !item) return basePrice;

  const matchedVariant = findMatchingVariant(item, selectedSize);
  if (matchedVariant && Number.isFinite(Number(matchedVariant.price))) {
    return Math.max(0, Number(matchedVariant.price));
  }

  if (item.formatPrices && typeof item.formatPrices === 'object') {
    const exact = item.formatPrices[selectedSize];
    if (exact !== undefined && exact !== null && Number.isFinite(Number(exact))) {
      return Math.max(0, Number(exact));
    }
  }

  const fmtKey = resolvePhysicalFormatKey(selectedSize);
  if (!fmtKey) return basePrice;

  const explicitFmtPrice = parsePositivePrice(item?.formats?.[fmtKey]?.price);
  if (explicitFmtPrice !== null) return explicitFmtPrice;

  if (item.formatPrices && typeof item.formatPrices === 'object') {
    const fallbackKey =
      fmtKey === 'vinyl'
        ? 'Vinyl LP'
        : fmtKey === 'cd'
        ? 'CD Digipak'
        : fmtKey === 'cassette'
        ? 'Cassette Tape'
        : 'Digital Master';
    const matched = item.formatPrices[fallbackKey];
    if (matched !== undefined && matched !== null && Number.isFinite(Number(matched))) {
      return Math.max(0, Number(matched));
    }
  }

  if (isPhysicalMediaItem(item)) {
    if (fmtKey === 'vinyl') return basePrice > 0 ? basePrice : 25;
    if (fmtKey === 'cd') return basePrice >= 20 ? 15 : Math.max(10, Math.round(basePrice * 0.6));
    if (fmtKey === 'cassette') return basePrice >= 20 ? 12 : Math.max(8, Math.round(basePrice * 0.48));
    if (fmtKey === 'digital') return Math.min(basePrice || 10, 10);
  }

  return basePrice;
}

/**
 * Deduplicates storefront items across Supabase `shop_merch`, `nexus_shop_items`,
 * Band Inventory (`nexus_master_inventory`), Band Discography, Master Releases,
 * feed `merch_drop` posts, and props/mock items.
 * Collapses duplicate entries sharing an ID, linked `dropId`/`inventoryId`, identical
 * `(name, seller/artist, price, categoryGroup)` signature, or matching normalized
 * physical/release title (ignoring trailing `- EP`, `- LP`, `- Single`, `- Split`, etc.).
 */
export function deduplicateStorefrontItems<T extends Record<string, any>>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const result: T[] = [];
  const seenKeys = new Map<string, number>();

  const registerKey = (key: string, idx: number) => {
    if (key) seenKeys.set(key, idx);
  };

  const getCandidateKeys = (item: any): string[] => {
    const keys: string[] = [];
    const id = String(item?.id || '').trim();
    const dropId = String(item?.dropId || item?.merchData?.dropId || '').trim();
    const invId = String(item?.inventoryId || item?.inventory_id || '').trim();
    const listingId = String(item?.listingId || '').trim();

    if (id) keys.push(`id:${id}`);
    if (dropId) keys.push(`id:${dropId}`);
    if (invId) {
      keys.push(`id:${invId}`);
      keys.push(`inv:${invId}`);
    }
    if (listingId) keys.push(`id:${listingId}`);

    const rawTitle = String(item?.name || item?.title || '');
    const normName = normalizeStoreToken(rawTitle);
    const normSeller = normalizeStoreToken(
      item?.seller || item?.artist || item?.bandName || item?.band || item?.brand || item?.poster
    );
    const normBand = normalizeStoreToken(item?.bandName || item?.band_name || item?.band);
    const priceNum = Number(item?.price);
    const priceKey = Number.isFinite(priceNum) ? priceNum.toFixed(2) : '0.00';
    const catGroup = resolveCategoryGroup(item);

    const { baseTitle, titleWithoutArtist } = stripReleaseTitleSuffixes(rawTitle, [
      normSeller,
      normBand,
      String(item?.artist || ''),
      String(item?.band || ''),
      String(item?.brand || ''),
    ]);

    if (normName && normSeller) {
      keys.push(`sig:${normName}::${normSeller}::${priceKey}::${catGroup}`);
    } else if (normName) {
      keys.push(`sig:${normName}::::${priceKey}::${catGroup}`);
    }

    // If item carries an explicit band attribution in addition to seller (e.g. posted by pro for a band),
    // also match against band-owned catalog rows of the same name + price + category.
    if (normName && normBand && normBand !== normSeller) {
      keys.push(`sig:${normName}::${normBand}::${priceKey}::${catGroup}`);
    }

    // Collapse suffixed release titles (- EP, - LP, - Single, - Split, - Demo, etc.)
    // across Band Discography, Band Inventory, and Master Releases for media items
    if (catGroup === 'media' && baseTitle) {
      const titleVariants = Array.from(new Set([baseTitle, titleWithoutArtist].filter(Boolean)));
      const ownerVariants = Array.from(new Set([normSeller, normBand].filter(Boolean)));
      if (ownerVariants.length > 0) {
        for (const tv of titleVariants) {
          for (const ov of ownerVariants) {
            keys.push(`media:${tv}::${ov}`);
          }
        }
      } else {
        for (const tv of titleVariants) {
          keys.push(`media:${tv}::`);
        }
      }
    }

    return keys;
  };

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const keys = getCandidateKeys(rawItem);
    let existingIdx: number | undefined;
    for (const k of keys) {
      if (seenKeys.has(k)) {
        existingIdx = seenKeys.get(k);
        break;
      }
    }

    if (existingIdx !== undefined) {
      const target: any = result[existingIdx];
      // Merge richer fields into the first-seen primary record without creating a duplicate card
      if (isPlaceholderImage(target.thumbnail) && !isPlaceholderImage(rawItem.thumbnail)) {
        target.thumbnail = rawItem.thumbnail;
      }
      if ((!Array.isArray(target.images) || target.images.length === 0) && Array.isArray(rawItem.images) && rawItem.images.length > 0) {
        target.images = rawItem.images;
      }
      if ((!Array.isArray(target.sizes) || target.sizes.length === 0) && Array.isArray(rawItem.sizes) && rawItem.sizes.length > 0) {
        target.sizes = rawItem.sizes;
      }
      if (!target.variantStocks && rawItem.variantStocks) {
        target.variantStocks = rawItem.variantStocks;
      } else if (target.variantStocks && rawItem.variantStocks) {
        target.variantStocks = { ...rawItem.variantStocks, ...target.variantStocks };
      }
      if (!target.formats && rawItem.formats) {
        target.formats = rawItem.formats;
      } else if (target.formats && rawItem.formats) {
        target.formats = { ...rawItem.formats, ...target.formats };
      }
      if (!target.formatPrices && rawItem.formatPrices) {
        target.formatPrices = rawItem.formatPrices;
      } else if (target.formatPrices && rawItem.formatPrices) {
        target.formatPrices = { ...rawItem.formatPrices, ...target.formatPrices };
      }
      if ((!Array.isArray(target.variants) || target.variants.length === 0) && Array.isArray(rawItem.variants) && rawItem.variants.length > 0) {
        target.variants = rawItem.variants;
      }
      if ((target.stock === undefined || target.stock === null) && rawItem.stock !== undefined && rawItem.stock !== null) {
        target.stock = rawItem.stock;
      }
      if (!target.description && rawItem.description) {
        target.description = rawItem.description;
      }
      if (!target.band_id && (rawItem.band_id || rawItem.bandId)) {
        target.band_id = rawItem.band_id || rawItem.bandId;
      }
      if (!target.bandName && (rawItem.bandName || rawItem.band_name)) {
        target.bandName = rawItem.bandName || rawItem.band_name;
      }
      if (!target.inventory_id && (rawItem.inventory_id || rawItem.inventoryId)) {
        target.inventory_id = rawItem.inventory_id || rawItem.inventoryId;
      }
      if (!target.dropId && rawItem.dropId) {
        target.dropId = rawItem.dropId;
      }
      if (!target.seller_id && rawItem.seller_id) {
        target.seller_id = rawItem.seller_id;
      }
      if (!target.is_timed && rawItem.is_timed) {
        target.is_timed = rawItem.is_timed;
        target.expires_at = target.expires_at || rawItem.expires_at;
        target.duration_hours = target.duration_hours || rawItem.duration_hours;
      }
      if (Array.isArray(rawItem.tracks) && rawItem.tracks.length > (Array.isArray(target.tracks) ? target.tracks.length : 0)) {
        target.tracks = rawItem.tracks;
      }
      if (!target.is_real_account && rawItem.is_real_account) {
        target.is_real_account = true;
      }
      if (!target.currency && rawItem.currency) {
        target.currency = rawItem.currency;
      }
      if (!target.comingSoon && rawItem.comingSoon) {
        target.comingSoon = true;
      }
      if (!target.isUnclaimedSeeded && rawItem.isUnclaimedSeeded) {
        target.isUnclaimedSeeded = true;
      }
      keys.forEach((k) => registerKey(k, existingIdx!));
      continue;
    }

    const cloned = { ...rawItem };
    const newIdx = result.length;
    result.push(cloned);
    keys.forEach((k) => registerKey(k, newIdx));
  }

  return result;
}

export function readStoredCart(): any[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeStoredCart(items: any[]): void {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items || []));
  } catch {
    // ignore storage quota errors
  }
}

export function getStockOverridesMap(): Record<string, StockOverrideEntry> {
  try {
    const raw = localStorage.getItem(STOCK_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStockOverridesMap(map: Record<string, StockOverrideEntry>): void {
  try {
    localStorage.setItem(STOCK_OVERRIDES_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('nexus_shop_stock_updated', { detail: map }));
  } catch {
    // ignore
  }
}

export function getVariantStockMap(item: any): Record<string, number> {
  const overrides = getStockOverridesMap();
  const itemKey = String(item?.id || item?.productId || '');
  const overrideEntry = itemKey ? overrides[itemKey] : undefined;

  const map: Record<string, number> = {};

  if (Array.isArray(item?.variants) && item.variants.length > 0) {
    item.variants.forEach((v: any) => {
      if (v?.enabled === false) return;
      const sz = getVariantSelectionKey({
        format: v?.format || v?.size || v?.label || '',
        label: v?.format ? v?.label : undefined,
        size: v?.size,
      }).trim();
      const rawKey = String(v?.size || v?.label || v?.format || '').trim();
      const isDigitalOrUnlimited =
        Boolean(v?.is_unlimited) ||
        v?.stock === null ||
        normalizeShippingClass(v?.shipping_class || v?.shippingClass, sz || rawKey) === 'digital';
      if (isDigitalOrUnlimited) return;
      const numericStock = Math.max(0, Number(v?.stock ?? v?.qty ?? item?.stock ?? 10) || 0);
      if (sz) map[sz] = numericStock;
      if (rawKey && !map[rawKey]) map[rawKey] = numericStock;
    });
  } else if (item?.variantStocks && typeof item.variantStocks === 'object') {
    Object.entries(item.variantStocks).forEach(([k, v]) => {
      map[k] = Math.max(0, Number(v) || 0);
    });
  } else if (Array.isArray(item?.sizes) && item.sizes.length > 0 && typeof item?.stock === 'number' && item.stock >= 0) {
    // Allocate a sensible deterministic distribution across sizes when only aggregate stock exists
    const perSizeBase = Math.floor(item.stock / item.sizes.length);
    let remainder = item.stock % item.sizes.length;
    item.sizes.forEach((sz: string) => {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      map[sz] = Math.max(0, perSizeBase + extra);
    });
  }

  if (overrideEntry?.variantStocks) {
    Object.entries(overrideEntry.variantStocks).forEach(([k, v]) => {
      map[k] = Math.max(0, Number(v) || 0);
    });
  }

  return map;
}

export function getItemAvailableStock(item: any, size?: string): {
  isUnlimited: boolean;
  totalStock: number | null;
  variantStock: number | null;
  isSoldOut: boolean;
  isVariantSoldOut: boolean;
} {
  if (!item) {
    return {
      isUnlimited: false,
      totalStock: 0,
      variantStock: 0,
      isSoldOut: true,
      isVariantSoldOut: true,
    };
  }

  const listingStatus = getListingStatus(item.id);
  if (listingStatus === 'sold') {
    return {
      isUnlimited: false,
      totalStock: 0,
      variantStock: 0,
      isSoldOut: true,
      isVariantSoldOut: true,
    };
  }

  const normalizedVariants = getNormalizedReleaseVariants(item);
  const allIncludedVariants = getNormalizedReleaseVariants(item, { includeDisabled: true });
  const matchedEnabledVariant = size ? findMatchingVariant(item, size) : null;
  const matchedDisabledVariant =
    size && !matchedEnabledVariant
      ? allIncludedVariants.find(
          (v) =>
            !v.enabled &&
            (v.id.toLowerCase() === size.toLowerCase() ||
              getVariantSelectionKey(v).toLowerCase() === size.toLowerCase() ||
              String(v.format).toLowerCase() === size.toLowerCase())
        )
      : null;

  if (matchedDisabledVariant) {
    return {
      isUnlimited: false,
      totalStock: 0,
      variantStock: 0,
      isSoldOut: normalizedVariants.length === 0,
      isVariantSoldOut: true,
    };
  }

  const hasAnyUnlimitedVariant = normalizedVariants.some(
    (v) => v.stock === null || v.shipping_class === 'digital'
  );
  const hasOnlyUnlimitedVariants =
    normalizedVariants.length > 0 &&
    normalizedVariants.every((v) => v.stock === null || v.shipping_class === 'digital');

  const overrides = getStockOverridesMap();
  const itemKey = String(item.id || item.productId || '');
  const override = itemKey ? overrides[itemKey] : undefined;

  const isExplicitUnlimited =
    Boolean(item.isUnlimited || item.is_unlimited) ||
    hasOnlyUnlimitedVariants ||
    resolveItemShippingClass(item, size) === 'digital';

  if (
    size &&
    ((matchedEnabledVariant && (matchedEnabledVariant.stock === null || matchedEnabledVariant.shipping_class === 'digital')) ||
      resolvePhysicalFormatKey(size) === 'digital')
  ) {
    return {
      isUnlimited: true,
      totalStock: hasOnlyUnlimitedVariants ? null : typeof item.stock === 'number' ? item.stock : null,
      variantStock: null,
      isSoldOut: false,
      isVariantSoldOut: false,
    };
  }

  const rawBaseStock =
    override?.totalStock !== undefined
      ? override.totalStock
      : item.stock !== undefined && item.stock !== null
      ? Number(item.stock)
      : item.table_stock !== undefined || item.van_stock !== undefined
      ? Number(item.table_stock || 0) + Number(item.van_stock || 0)
      : null;

  const totalStock =
    isExplicitUnlimited && override?.totalStock === undefined
      ? null
      : rawBaseStock !== null && Number.isFinite(rawBaseStock)
      ? Math.max(0, rawBaseStock)
      : null;

  const variantMap = getVariantStockMap(item);
  const hasVariantMap = Object.keys(variantMap).length > 0;
  const variantStock =
    size && hasVariantMap && variantMap[size] !== undefined
      ? Math.max(0, variantMap[size])
      : matchedEnabledVariant && matchedEnabledVariant.stock !== null
        ? Math.max(0, matchedEnabledVariant.stock)
        : totalStock;

  const isUnlimited = (isExplicitUnlimited && totalStock === null) || hasOnlyUnlimitedVariants;
  const isSoldOut =
    !isUnlimited &&
    !hasAnyUnlimitedVariant &&
    ((totalStock !== null && totalStock <= 0) ||
      (hasVariantMap && Object.values(variantMap).every((n) => n <= 0)));

  const isVariantSoldOut =
    isSoldOut ||
    (!isUnlimited &&
      size !== undefined &&
      variantStock !== null &&
      variantStock <= 0);

  return {
    isUnlimited,
    totalStock,
    variantStock,
    isSoldOut,
    isVariantSoldOut,
  };
}

export async function decrementPurchasedInventory(
  purchasedItems: Array<{
    productId?: string;
    id?: string;
    inventoryId?: string;
    inventory_id?: string;
    bandId?: string;
    band_id?: string;
    name?: string;
    size?: string;
    quantity?: number;
    stock?: number;
  }>
): Promise<void> {
  if (!Array.isArray(purchasedItems) || purchasedItems.length === 0) return;

  const overrides = getStockOverridesMap();

  // 1. Update nexus_master_inventory in localStorage & IndexedDB if matching item exists
  let masterInventory: any[] = [];
  let masterChanged = false;
  const supabaseInvUpdates: any[] = [];
  try {
    const rawLocal = localStorage.getItem('nexus_master_inventory');
    if (rawLocal) {
      masterInventory = JSON.parse(rawLocal);
    } else {
      const idbRaw = await inventoryStore.getItem('nexus_master_inventory');
      if (typeof idbRaw === 'string') masterInventory = JSON.parse(idbRaw);
    }
  } catch {
    masterInventory = [];
  }

  for (const purchased of purchasedItems) {
    const targetId = String(purchased.productId || purchased.id || '').trim();
    const linkedInvId = String(purchased.inventoryId || purchased.inventory_id || '').trim();
    const linkedBandId = String(purchased.bandId || purchased.band_id || '').trim();
    const qty = Math.max(1, Number(purchased.quantity) || 1);
    const chosenSize = purchased.size;
    if (!targetId && !linkedInvId) continue;

    // Locate in master inventory (prioritize explicit inventoryId link, then productId, then name+band)
    const invIndex = Array.isArray(masterInventory)
      ? masterInventory.findIndex((inv: any) => {
          const invRowId = String(inv?.id || '');
          if (linkedInvId && invRowId === linkedInvId) return true;
          if (targetId && invRowId === targetId) return true;
          if (purchased.name && String(inv?.name || inv?.title || '').toLowerCase() === purchased.name.toLowerCase()) {
            if (!linkedBandId || !inv?.band_id) return true;
            return String(inv.band_id) === linkedBandId;
          }
          return false;
        })
      : -1;

    let currentTotal: number | undefined;
    let currentVariantMap: Record<string, number> = {};

    if (invIndex >= 0) {
      const inv = masterInventory[invIndex];
      const existingTotal =
        inv.stock !== undefined
          ? Number(inv.stock)
          : Number(inv.table_stock || 0) + Number(inv.van_stock || 0);
      currentTotal = Math.max(0, existingTotal - qty);

      if (Number(inv.table_stock || 0) >= qty) {
        inv.table_stock = Math.max(0, Number(inv.table_stock || 0) - qty);
      } else {
        const remainingToTake = qty - Number(inv.table_stock || 0);
        inv.table_stock = 0;
        inv.van_stock = Math.max(0, Number(inv.van_stock || 0) - remainingToTake);
      }
      inv.stock = currentTotal;

      if (Array.isArray(inv.variants) && chosenSize) {
        inv.variants = inv.variants.map((v: any) => {
          const vSize = String(v?.size || v?.label || '');
          const vStock = Math.max(0, Number(v?.stock || 0));
          currentVariantMap[vSize] = vSize === chosenSize ? Math.max(0, vStock - qty) : vStock;
          return vSize === chosenSize ? { ...v, stock: String(currentVariantMap[vSize]) } : v;
        });
      }

      inv.status = currentTotal <= 0 ? 'Sold Out' : currentTotal <= (inv.low_threshold || 5) ? 'Low Stock' : 'Healthy';
      masterInventory[invIndex] = inv;
      masterChanged = true;
      supabaseInvUpdates.push({
        id: inv.id,
        table_stock: inv.table_stock,
        van_stock: inv.van_stock,
        variants: inv.variants,
        status: inv.status,
      });
    }

    // Update stock override entry for non-master items (shop_merch, mock items, feed drops)
    const overrideKey = targetId || linkedInvId;
    const existingOverride = overrides[overrideKey] || { updatedAt: new Date().toISOString() };
    const knownStock =
      existingOverride.totalStock ??
      currentTotal ??
      (purchased.stock !== undefined ? Math.max(0, Number(purchased.stock) - qty) : undefined);

    if (chosenSize) {
      const nextChosenStock =
        currentVariantMap[chosenSize] !== undefined
          ? currentVariantMap[chosenSize]
          : Math.max(
              0,
              (existingOverride.variantStocks?.[chosenSize] ??
                (knownStock !== undefined ? Math.max(0, knownStock) : 5)) - qty
            );
      existingOverride.variantStocks = {
        ...(existingOverride.variantStocks || {}),
        ...currentVariantMap,
        [chosenSize]: nextChosenStock,
      };
    }

    if (knownStock !== undefined) {
      existingOverride.totalStock = currentTotal !== undefined ? currentTotal : Math.max(0, knownStock);
    }
    existingOverride.updatedAt = new Date().toISOString();
    overrides[overrideKey] = existingOverride;
    if (linkedInvId && linkedInvId !== overrideKey) {
      overrides[linkedInvId] = existingOverride;
    }

    // Best-effort Supabase decrement on shop_merch
    try {
      const sb = getSupabase();
      if (sb && targetId && !targetId.startsWith('mock_') && !targetId.startsWith('m_')) {
        const { data: row } = await sb.from('shop_merch').select('id, stock').eq('id', targetId).maybeSingle();
        if (row && typeof row.stock === 'number') {
          await sb
            .from('shop_merch')
            .update({ stock: Math.max(0, row.stock - qty) })
            .eq('id', targetId);
        }
      }
    } catch {
      // ignore if Supabase row doesn't exist
    }
  }

  // Persist linked Band Inventory updates to Supabase `inventory` table (best-effort)
  if (supabaseInvUpdates.length > 0) {
    try {
      const sb = getSupabase();
      if (sb) {
        for (const upd of supabaseInvUpdates) {
          if (!upd.id || String(upd.id).startsWith('inv_')) continue;
          await sb
            .from('inventory')
            .update({
              table_stock: upd.table_stock,
              van_stock: upd.van_stock,
              variants: upd.variants,
              status: upd.status,
            })
            .eq('id', upd.id);
        }
      }
    } catch {
      // ignore Supabase inventory sync failure for buyers without write access
    }
  }

  if (masterChanged) {
    try {
      localStorage.setItem('nexus_master_inventory', JSON.stringify(masterInventory));
      await inventoryStore.setItem('nexus_master_inventory', JSON.stringify(masterInventory));
      window.dispatchEvent(new CustomEvent('nexus_inventory_updated', { detail: masterInventory }));
    } catch {
      // ignore
    }
  }

  saveStockOverridesMap(overrides);
}

export interface BandShippingSettings {
  base_flat_rate: number;
  free_shipping_threshold: number;
  free_shipping_enabled: boolean;
  digital_only_free: boolean;
  standard_cd_tape_surcharge: number;
  heavy_vinyl_hoodie_surcharge: number;
  heavy_surcharge?: number;
  international_flat: number;
  carrier_provider?: 'flat_rules' | 'shippo' | 'easypost' | string;
  tax_rate?: number;
}

export interface ShippingRateQuote {
  provider: string;
  serviceLabel: string;
  amount: number;
  estimatedDays?: string;
}

export interface ShippingCarrierQuoteContext {
  bandId?: string;
  bandName: string;
  currency: string;
  subtotal: number;
  items: any[];
  bandSettings: BandShippingSettings;
  isInternational?: boolean;
  shippingAddress?: Record<string, any>;
}

export interface ShippingCarrierProvider {
  id: string;
  label: string;
  calculateRates: (ctx: ShippingCarrierQuoteContext) => Promise<ShippingRateQuote[]>;
}

const carrierProviderRegistry = new Map<string, ShippingCarrierProvider>();

export function registerShippingCarrierProvider(provider: ShippingCarrierProvider): void {
  if (provider?.id) {
    carrierProviderRegistry.set(provider.id, provider);
  }
}

export function getRegisteredShippingCarrierProviders(): ShippingCarrierProvider[] {
  return Array.from(carrierProviderRegistry.values());
}

export interface BandCartGroupSummary {
  bandName: string;
  bandKey: string;
  bandId?: string;
  currency: string;
  freeThreshold: number;
  freeShippingEnabled: boolean;
  digitalOnlyFree: boolean;
  isDigitalOnly: boolean;
  isInternational: boolean;
  appliedSurcharge: number;
  bandSettings: BandShippingSettings;
  items: any[];
  subtotal: number;
  fulfillment: FulfillmentChoice;
  shippingFee: number;
  amountToFreeShipping: number;
  freeShippingProgress: number;
  shippingReason:
    | 'booth_pickup'
    | 'digital_only_free'
    | 'free_threshold_unlocked'
    | 'promo_free_shipping'
    | 'closet_p2p'
    | 'international_flat'
    | 'band_rules_flat'
    | 'empty';
}

export interface CalculateCartShippingOptions {
  fulfillmentMap?: CartFulfillmentMap;
  currency?: string | null;
  bands?: any[];
  bandSettingsByBand?: Record<string, Partial<BandShippingSettings> | BandStorefrontSettings>;
  isInternational?: boolean;
  promoFreeShipping?: boolean;
}

function findBandForCartGroup(
  items: any[],
  bandName: string,
  bands: any[] = []
): any | undefined {
  const firstBandId = items.find((i) => i?.bandId || i?.band_id)?.bandId || items.find((i) => i?.band_id)?.band_id;
  if (firstBandId) {
    const byId = (bands || []).find((b) => String(b?.id || '').trim() === String(firstBandId).trim());
    if (byId) return byId;
  }
  const cleanName = normalizeBandKey(bandName);
  return (bands || []).find((b) => {
    const n = normalizeBandKey(b?.band_name || b?.name || '');
    return n && n === cleanName;
  });
}

export function calculateBandGroupShipping(params: {
  items: any[];
  subtotal: number;
  currency: string;
  fulfillment: FulfillmentChoice;
  bandSettings: BandShippingSettings;
  isInternational?: boolean;
  promoFreeShipping?: boolean;
}): {
  shippingFee: number;
  appliedSurcharge: number;
  isDigitalOnly: boolean;
  amountToFreeShipping: number;
  freeShippingProgress: number;
  shippingReason: BandCartGroupSummary['shippingReason'];
} {
  const {
    items,
    subtotal,
    fulfillment,
    bandSettings,
    isInternational = false,
    promoFreeShipping = false,
  } = params;

  if (fulfillment.mode === 'booth_pickup') {
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly: false,
      amountToFreeShipping: 0,
      freeShippingProgress: 100,
      shippingReason: 'booth_pickup',
    };
  }

  const isAllClosetP2P =
    items.length > 0 && items.every((item) => item?.sourceTable === 'user_marketplace_items');
  if (isAllClosetP2P) {
    const closetShippingTotal = items.reduce((acc, item) => {
      if (String(item?.shippingScope || item?.shipping_scope || '') === 'Local Pick-up Only') {
        return acc;
      }
      const explicitShip = Number(item?.shippingPrice ?? item?.shipping_price ?? 0);
      return acc + (Number.isFinite(explicitShip) && explicitShip > 0 ? explicitShip : 0);
    }, 0);
    return {
      shippingFee: closetShippingTotal,
      appliedSurcharge: 0,
      isDigitalOnly: false,
      amountToFreeShipping: 0,
      freeShippingProgress: 100,
      shippingReason: 'closet_p2p',
    };
  }

  if (items.length === 0) {
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly: false,
      amountToFreeShipping: 0,
      freeShippingProgress: 0,
      shippingReason: 'empty',
    };
  }

  const itemClasses = items.map((item) =>
    resolveItemShippingClass(item, item?.selectedSize || item?.size || item?.variantId)
  );
  const isDigitalOnly = itemClasses.length > 0 && itemClasses.every((c) => c === 'digital');

  if (isDigitalOnly && bandSettings.digital_only_free !== false) {
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly: true,
      amountToFreeShipping: 0,
      freeShippingProgress: 100,
      shippingReason: 'digital_only_free',
    };
  }

  if (promoFreeShipping) {
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly,
      amountToFreeShipping: 0,
      freeShippingProgress: 100,
      shippingReason: 'promo_free_shipping',
    };
  }

  const hasHeavy = itemClasses.includes('heavy');
  const hasStandard = itemClasses.includes('standard');
  const heavySurcharge = hasHeavy ? Math.max(0, Number(bandSettings.heavy_vinyl_hoodie_surcharge) || 0) : 0;
  const standardSurcharge = hasStandard ? Math.max(0, Number(bandSettings.standard_cd_tape_surcharge) || 0) : 0;
  const appliedSurcharge = heavySurcharge + standardSurcharge;

  const freeEnabled = bandSettings.free_shipping_enabled !== false;
  const threshold = Math.max(0, Number(bandSettings.free_shipping_threshold) || 0);
  const qualifiesDomesticFree = !isInternational && freeEnabled && threshold > 0 && subtotal >= threshold;

  if (qualifiesDomesticFree) {
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly,
      amountToFreeShipping: 0,
      freeShippingProgress: 100,
      shippingReason: 'free_threshold_unlocked',
    };
  }

  if (subtotal <= 0 && !isDigitalOnly) {
    // Allow zero-subtotal shipping only when digital_only_free is explicitly disabled
    return {
      shippingFee: 0,
      appliedSurcharge: 0,
      isDigitalOnly,
      amountToFreeShipping: freeEnabled ? threshold : 0,
      freeShippingProgress: 0,
      shippingReason: 'empty',
    };
  }

  const baseRate = isInternational
    ? Math.max(0, Number(bandSettings.international_flat) || 0)
    : Math.max(0, Number(bandSettings.base_flat_rate) || 0);

  const amountToFreeShipping =
    !isInternational && freeEnabled && threshold > 0 ? Math.max(0, threshold - subtotal) : 0;
  const freeShippingProgress =
    !isInternational && freeEnabled && threshold > 0
      ? Math.min(100, Math.round((subtotal / Math.max(1, threshold)) * 100))
      : 0;

  return {
    shippingFee: Number((baseRate + appliedSurcharge).toFixed(2)),
    appliedSurcharge,
    isDigitalOnly,
    amountToFreeShipping,
    freeShippingProgress,
    shippingReason: isInternational ? 'international_flat' : 'band_rules_flat',
  };
}

export function calculateCartShipping(
  cartItems: any[],
  options: CalculateCartShippingOptions = {}
) {
  return calculateCartShippingBreakdown(
    cartItems,
    options.fulfillmentMap || {},
    options.currency,
    options
  );
}

export async function calculateCartShippingWithCarrier(
  cartItems: any[],
  options: CalculateCartShippingOptions & { shippingAddress?: Record<string, any> } = {}
): Promise<
  ReturnType<typeof calculateCartShippingBreakdown> & {
    carrierQuotesByBand: Record<string, ShippingRateQuote[]>;
  }
> {
  const breakdown = calculateCartShipping(cartItems, options);
  const carrierQuotesByBand: Record<string, ShippingRateQuote[]> = {};

  for (const group of breakdown.groups) {
    const providerId = String(group.bandSettings.carrier_provider || 'flat_rules');
    const customProvider = carrierProviderRegistry.get(providerId);
    if (customProvider && !group.isDigitalOnly && group.fulfillment.mode !== 'booth_pickup') {
      try {
        const quotes = await customProvider.calculateRates({
          bandId: group.bandId,
          bandName: group.bandName,
          currency: group.currency,
          subtotal: group.subtotal,
          items: group.items,
          bandSettings: group.bandSettings,
          isInternational: group.isInternational,
          shippingAddress: options.shippingAddress,
        });
        if (Array.isArray(quotes) && quotes.length > 0) {
          carrierQuotesByBand[group.bandKey] = quotes;
          continue;
        }
      } catch {
        // fallback cleanly to deterministic rules engine
      }
    }

    carrierQuotesByBand[group.bandKey] = [
      {
        provider: providerId,
        serviceLabel:
          group.shippingReason === 'digital_only_free'
            ? 'Instant Digital Delivery'
            : group.fulfillment.mode === 'booth_pickup'
              ? 'Merch Booth Pickup'
              : group.isInternational
                ? 'International Flat Rate'
                : 'Band Standard Flat Rate',
        amount: group.shippingFee,
      },
    ];
  }

  return {
    ...breakdown,
    carrierQuotesByBand,
  };
}

export function calculateCartShippingBreakdown(
  cartItems: any[],
  fulfillmentMap: CartFulfillmentMap = {},
  currency?: string | null,
  options?: CalculateCartShippingOptions
): {
  groups: BandCartGroupSummary[];
  subtotal: number;
  shippingTotal: number;
  grandTotal: number;
  currencies: string[];
  hasMixedCurrencies: boolean;
  primaryCurrency: string;
} {
  const fallbackCurrency = String(currency || 'USD').trim().toUpperCase() || 'USD';
  const currencySet = new Set<string>();
  const map = new Map<string, { displayName: string; bandId?: string; items: any[]; currency?: string }>();
  (cartItems || []).forEach((item) => {
    const itemCur = item?.currency ? String(item.currency).trim().toUpperCase() : '';
    if (itemCur) currencySet.add(itemCur);
    const displayName = String(item?.bandName || item?.seller || item?.brand || 'Nexus Merchant').trim();
    const key = normalizeBandKey(displayName);
    const itemBandId = item?.bandId || item?.band_id ? String(item.bandId || item.band_id) : undefined;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(item);
      if (!existing.currency && itemCur) existing.currency = itemCur;
      if (!existing.bandId && itemBandId) existing.bandId = itemBandId;
    } else {
      map.set(key, { displayName, bandId: itemBandId, items: [item], currency: itemCur || undefined });
    }
  });

  const currencies = currencySet.size > 0 ? Array.from(currencySet) : [fallbackCurrency];
  const primaryCurrency = currencies[0] || fallbackCurrency;
  const hasMixedCurrencies = currencySet.size > 1;

  const groups: BandCartGroupSummary[] = [];
  let subtotal = 0;
  let shippingTotal = 0;

  map.forEach((group, bandKey) => {
    const groupCurrency = group.currency || primaryCurrency;
    const matchedBand = findBandForCartGroup(group.items, group.displayName, options?.bands);
    const resolvedBandId = group.bandId || (matchedBand?.id ? String(matchedBand.id) : undefined);

    const overrideSettings =
      (resolvedBandId && options?.bandSettingsByBand?.[resolvedBandId]) ||
      options?.bandSettingsByBand?.[bandKey] ||
      options?.bandSettingsByBand?.[group.displayName] ||
      undefined;

    const bandSettings = resolveBandShippingSettings(
      resolvedBandId,
      overrideSettings
        ? { ...(matchedBand || {}), shipping_settings: { ...(matchedBand?.shipping_settings || {}), ...overrideSettings } }
        : matchedBand,
      groupCurrency
    );

    const bandSubtotal = group.items.reduce(
      (acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 1),
      0
    );
    const choice: FulfillmentChoice = fulfillmentMap[bandKey] || { mode: 'ship' };
    const isInternational = Boolean(options?.isInternational);

    const calc = calculateBandGroupShipping({
      items: group.items,
      subtotal: bandSubtotal,
      currency: groupCurrency,
      fulfillment: choice,
      bandSettings,
      isInternational,
      promoFreeShipping: options?.promoFreeShipping,
    });

    subtotal += bandSubtotal;
    shippingTotal += calc.shippingFee;

    groups.push({
      bandName: group.displayName,
      bandKey,
      bandId: resolvedBandId,
      currency: groupCurrency,
      freeThreshold: bandSettings.free_shipping_threshold,
      freeShippingEnabled: bandSettings.free_shipping_enabled,
      digitalOnlyFree: bandSettings.digital_only_free,
      isDigitalOnly: calc.isDigitalOnly,
      isInternational,
      appliedSurcharge: calc.appliedSurcharge,
      bandSettings,
      items: group.items,
      subtotal: bandSubtotal,
      fulfillment: choice,
      shippingFee: calc.shippingFee,
      amountToFreeShipping: calc.amountToFreeShipping,
      freeShippingProgress: calc.freeShippingProgress,
      shippingReason: calc.shippingReason,
    });
  });

  return {
    groups,
    subtotal,
    shippingTotal,
    grandTotal: subtotal + shippingTotal,
    currencies,
    hasMixedCurrencies,
    primaryCurrency,
  };
}

export function findUpcomingShowsForBand(
  bandName?: string,
  liveEvents: any[] = [],
  _sellerId?: string
): Array<{ id: string; title: string; venue: string; date: string; city?: string }> {
  const results: Array<{ id: string; title: string; venue: string; date: string; city?: string }> = [];
  const seen = new Set<string>();
  const target = (bandName || '').toLowerCase().trim();

  let communityShows: any[] = [];
  try {
    const raw = localStorage.getItem('nexus_community_shows_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) communityShows = parsed;
    }
  } catch {
    communityShows = [];
  }

  const combined = [...(Array.isArray(liveEvents) ? liveEvents : []), ...communityShows];
  combined.forEach((ev: any, idx: number) => {
    if (!ev) return;
    const id = String(ev.id || ev.show_id || `show_${idx}`);
    if (RETIRED_CLEANUP_SHOW_ID_SET.has(id.toLowerCase().trim())) return;
    const title = String(ev.headliner || ev.title || ev.name || 'Live Show').trim();
    const venue = String(ev.venue || ev.venue_name || ev.location || 'Venue').trim();
    const date = String(ev.date || ev.show_date || 'Upcoming Date').trim();

    const matchesBand =
      !target ||
      doesShowFeatureBandEnhanced(ev, {
        name: bandName,
        band_name: bandName,
        band_id: _sellerId,
      });

    if (matchesBand) {
      const dedupeKey = `${title.toLowerCase()}_${venue.toLowerCase()}_${date.toLowerCase()}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        results.push({ id, title, venue, date, city: ev.city || ev.state_province || ev.state });
      }
    }
  });

  return results;
}

export function getWishlistStorageKey(userId?: string | null): string {
  const cleanId = String(userId || '').trim();
  return cleanId ? `nexus_shop_wishlist_${cleanId}` : WISHLIST_KEY;
}

export function getWishlistIds(userId?: string | null): string[] {
  try {
    const scopedKey = getWishlistStorageKey(userId);
    const raw = localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    }
    if (userId) {
      const legacyRaw = localStorage.getItem(WISHLIST_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      }
    }
    return [];
  } catch {
    return [];
  }
}

async function persistWishlistIdsToSupabase(userId: string, ids: string[]): Promise<void> {
  const cleanUid = String(userId || '').trim();
  if (!cleanUid) return;
  try {
    const sb = getSupabase();
    if (!sb) return;
    const { data: prof } = await sb
      .from('profiles')
      .select('label_metadata')
      .eq('id', cleanUid)
      .maybeSingle();
    const prevMeta =
      prof?.label_metadata && typeof prof.label_metadata === 'object' && !Array.isArray(prof.label_metadata)
        ? prof.label_metadata
        : {};
    await sb
      .from('profiles')
      .update({
        label_metadata: {
          ...prevMeta,
          shop_wishlist_ids: ids,
        },
      })
      .eq('id', cleanUid);
  } catch {
    // non-blocking persistence fallback
  }
}

export async function syncWishlistFromSupabase(userId?: string | null): Promise<string[]> {
  const cleanUid = String(userId || '').trim();
  const localIds = getWishlistIds(cleanUid);
  if (!cleanUid) return localIds;
  try {
    const sb = getSupabase();
    if (!sb) return localIds;
    const { data: prof } = await sb
      .from('profiles')
      .select('label_metadata')
      .eq('id', cleanUid)
      .maybeSingle();
    const remoteIds = Array.isArray(prof?.label_metadata?.shop_wishlist_ids)
      ? prof.label_metadata.shop_wishlist_ids.map(String)
      : [];
    const merged = Array.from(new Set([...remoteIds, ...localIds]));
    localStorage.setItem(getWishlistStorageKey(cleanUid), JSON.stringify(merged));
    if (merged.length > remoteIds.length) {
      persistWishlistIdsToSupabase(cleanUid, merged).catch(() => {});
    }
    return merged;
  } catch {
    return localIds;
  }
}

export function toggleWishlistItem(
  itemId: string,
  userId?: string | null
): { ids: string[]; added: boolean } {
  const idStr = String(itemId || '').trim();
  const current = getWishlistIds(userId);
  if (!idStr) return { ids: current, added: false };
  const exists = current.includes(idStr);
  const next = exists ? current.filter((x) => x !== idStr) : [idStr, ...current];
  try {
    localStorage.setItem(getWishlistStorageKey(userId), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('nexus_wishlist_updated', { detail: { ids: next, userId: userId || null } }));
  } catch {
    // ignore
  }
  if (userId) {
    persistWishlistIdsToSupabase(userId, next).catch(() => {});
  }
  return { ids: next, added: !exists };
}

export interface SavedCartItem {
  id: string;
  productId: string;
  name: string;
  price: number;
  savedPrice?: number;
  currency?: string;
  image: string;
  bandName: string;
  quantity: number;
  size?: string;
  color?: string;
  variant?: string;
  category?: string;
  subcategory?: string;
  stock?: number;
  maxStock?: number | null;
  tracks?: any[];
  formatPrices?: Record<string, number>;
  formats?: any;
  inventoryId?: string;
  inventory_id?: string;
  bandId?: string;
  band_id?: string;
  dropId?: string;
  sellerId?: string;
  sellerName?: string;
  sourceTable?: string;
  marketplaceItemId?: string;
  shippingPrice?: number;
  shippingScope?: string;
  allowLocalPickup?: boolean;
  savedAt?: string;
}

export interface SavedItemChangeStatus {
  isOutOfStock: boolean;
  availableStock: number | null;
  currentPrice: number;
  savedPrice: number;
  priceChanged: boolean;
  priceDirection: 'up' | 'down' | null;
  priceDelta: number;
}

export function isSameCartVariantLine(a: any, b: any): boolean {
  if (!a || !b) return false;
  const aKey = String(a.productId || a.id || '').trim();
  const bKey = String(b.productId || b.id || '').trim();
  if (!aKey || aKey !== bKey) return false;
  const aSize = String(a.size || a.variant || '').trim().toLowerCase();
  const bSize = String(b.size || b.variant || '').trim().toLowerCase();
  const aColor = String(a.color || '').trim().toLowerCase();
  const bColor = String(b.color || '').trim().toLowerCase();
  return aSize === bSize && aColor === bColor;
}

function normalizeSavedCartItems(raw: unknown): SavedCartItem[] {
  if (!Array.isArray(raw)) return [];
  const deduped: SavedCartItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as any;
    const productId = String(obj.productId || obj.id || '').trim();
    if (!productId) continue;
    const unitPrice = Number(obj.price);
    const safePrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
    const savedPriceNum = Number(obj.savedPrice);
    const safeSavedPrice =
      Number.isFinite(savedPriceNum) && savedPriceNum >= 0 ? savedPriceNum : safePrice;
    const normalized: SavedCartItem = {
      ...obj,
      id: String(obj.id || `saved_${productId}_${Date.now()}`),
      productId,
      name: String(obj.name || 'Item').trim() || 'Item',
      price: safePrice,
      savedPrice: safeSavedPrice,
      image: String(obj.image || ''),
      bandName: String(obj.bandName || obj.sellerName || 'Nexus Merchant'),
      quantity: Math.max(1, Number(obj.quantity) || 1),
      savedAt: obj.savedAt || new Date().toISOString(),
    };
    if (!deduped.some((existing) => isSameCartVariantLine(existing, normalized))) {
      deduped.push(normalized);
    }
  }
  return deduped;
}

export function readSavedForLaterItems(userId?: string | null): SavedCartItem[] {
  try {
    const cleanUid = normalizeScopeId(userId);
    const scopedRaw = cleanUid
      ? readScopedStorageItem(SAVED_FOR_LATER_SCOPE_BASE, cleanUid)
      : null;
    if (scopedRaw) {
      return normalizeSavedCartItems(JSON.parse(scopedRaw));
    }
    const guestRaw =
      typeof window !== 'undefined'
        ? localStorage.getItem(SAVED_FOR_LATER_GUEST_KEY)
        : null;
    if (guestRaw) {
      return normalizeSavedCartItems(JSON.parse(guestRaw));
    }
    return [];
  } catch {
    return [];
  }
}

async function persistSavedForLaterToSupabase(
  userId: string,
  items: SavedCartItem[]
): Promise<void> {
  const cleanUid = normalizeScopeId(userId);
  if (!cleanUid) return;
  try {
    const sb = getSupabase();
    if (!sb) return;
    const { data: prof } = await sb
      .from('profiles')
      .select('label_metadata')
      .eq('id', cleanUid)
      .maybeSingle();
    const prevMeta =
      prof?.label_metadata &&
      typeof prof.label_metadata === 'object' &&
      !Array.isArray(prof.label_metadata)
        ? prof.label_metadata
        : {};
    // Keep stored payload compact (exclude heavy track arrays if present)
    const compactItems = items.slice(0, 60).map((it) => {
      const { tracks: _tracks, formats: _formats, ...rest } = it;
      return rest;
    });
    await sb
      .from('profiles')
      .update({
        label_metadata: {
          ...prevMeta,
          saved_cart_items: compactItems,
        },
      })
      .eq('id', cleanUid);
  } catch {
    // non-blocking persistence fallback
  }
}

export function writeSavedForLaterItems(
  items: SavedCartItem[],
  userId?: string | null
): void {
  const cleanList = normalizeSavedCartItems(items);
  const serialized = JSON.stringify(cleanList);
  const cleanUid = normalizeScopeId(userId);
  try {
    if (cleanUid) {
      writeScopedStorageItem(SAVED_FOR_LATER_SCOPE_BASE, cleanUid, serialized);
    } else if (typeof window !== 'undefined') {
      localStorage.setItem(SAVED_FOR_LATER_GUEST_KEY, serialized);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nexus_saved_for_later_updated', {
          detail: { items: cleanList, userId: cleanUid },
        })
      );
    }
  } catch {
    // ignore quota errors
  }
  if (cleanUid) {
    persistSavedForLaterToSupabase(cleanUid, cleanList).catch(() => {});
  }
}

export async function syncSavedForLaterFromSupabase(
  userId?: string | null
): Promise<SavedCartItem[]> {
  const cleanUid = normalizeScopeId(userId);
  const localItems = readSavedForLaterItems(cleanUid);
  if (!cleanUid) return localItems;
  try {
    const sb = getSupabase();
    if (!sb) return localItems;
    const { data: prof } = await sb
      .from('profiles')
      .select('label_metadata')
      .eq('id', cleanUid)
      .maybeSingle();
    const remoteItems = normalizeSavedCartItems(prof?.label_metadata?.saved_cart_items);
    const merged: SavedCartItem[] = [...remoteItems];
    for (const loc of localItems) {
      if (!merged.some((r) => isSameCartVariantLine(r, loc))) {
        merged.push(loc);
      }
    }
    writeScopedStorageItem(SAVED_FOR_LATER_SCOPE_BASE, cleanUid, JSON.stringify(merged));
    if (merged.length > remoteItems.length) {
      persistSavedForLaterToSupabase(cleanUid, merged).catch(() => {});
    }
    return merged;
  } catch {
    return localItems;
  }
}

export function evaluateSavedItemChanges(
  savedItem: SavedCartItem,
  liveShopItems: any[] = []
): SavedItemChangeStatus {
  const savedPrice = Number.isFinite(Number(savedItem.savedPrice))
    ? Number(savedItem.savedPrice)
    : Number(savedItem.price) || 0;
  const variantKey = savedItem.size || savedItem.variant || undefined;

  const liveMatch = Array.isArray(liveShopItems)
    ? liveShopItems.find(
        (p) =>
          p &&
          (String(p.id || '') === String(savedItem.productId || '') ||
            (savedItem.inventoryId &&
              String(p.inventory_id || p.inventoryId || '') === String(savedItem.inventoryId)) ||
            (savedItem.marketplaceItemId &&
              String(p.marketplaceItemId || p.id || '') === String(savedItem.marketplaceItemId)))
      )
    : null;

  const listingStatus = getListingStatus(savedItem.marketplaceItemId || savedItem.productId);
  let isOutOfStock = listingStatus === 'sold';
  let availableStock: number | null =
    typeof savedItem.maxStock === 'number' ? savedItem.maxStock : null;
  let currentPrice = Number(savedItem.price) || savedPrice;

  if (liveMatch) {
    const stockCheck = getItemAvailableStock(liveMatch, variantKey);
    if (
      stockCheck.isSoldOut ||
      stockCheck.isVariantSoldOut ||
      liveMatch.is_sold ||
      liveMatch.status === 'sold'
    ) {
      isOutOfStock = true;
      availableStock = 0;
    } else if (!stockCheck.isUnlimited) {
      const resolvedStock = stockCheck.variantStock ?? stockCheck.totalStock;
      availableStock = typeof resolvedStock === 'number' ? resolvedStock : null;
      if (availableStock !== null && availableStock <= 0) {
        isOutOfStock = true;
      }
    } else {
      availableStock = null;
    }

    const livePrice = getItemFormatPrice(liveMatch, variantKey);
    if (Number.isFinite(livePrice) && livePrice > 0) {
      currentPrice = livePrice;
    }
  } else {
    // Even without liveShopItems loaded, check stock overrides for this item
    const stockCheck = getItemAvailableStock(
      { ...savedItem, id: savedItem.productId },
      variantKey
    );
    if (stockCheck.isSoldOut || stockCheck.isVariantSoldOut) {
      isOutOfStock = true;
      availableStock = 0;
    }
  }

  const priceDelta = Number((currentPrice - savedPrice).toFixed(2));
  const priceChanged = Math.abs(priceDelta) >= 0.01;
  const priceDirection: 'up' | 'down' | null = priceChanged
    ? priceDelta > 0
      ? 'up'
      : 'down'
    : null;

  return {
    isOutOfStock,
    availableStock,
    currentPrice,
    savedPrice,
    priceChanged,
    priceDirection,
    priceDelta,
  };
}

export function getListingStatusMap(): Record<string, 'available' | 'pending' | 'sold'> {
  try {
    const raw = localStorage.getItem(LISTING_STATUS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getListingStatus(itemId?: string): 'available' | 'pending' | 'sold' {
  if (!itemId) return 'available';
  const map = getListingStatusMap();
  return map[String(itemId)] || 'available';
}

export async function setListingStatus(
  itemId: string,
  status: 'available' | 'pending' | 'sold',
  sourceTable?: string
): Promise<Record<string, 'available' | 'pending' | 'sold'>> {
  const map = getListingStatusMap();
  map[String(itemId)] = status;
  try {
    localStorage.setItem(LISTING_STATUS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('nexus_listing_status_updated', { detail: map }));
  } catch {
    // ignore
  }

  try {
    const sb = getSupabase();
    const cleanId = String(itemId || '').trim();
    if (sb && cleanId && !cleanId.startsWith('gear') && !cleanId.startsWith('class') && !cleanId.startsWith('cf_')) {
      const isSold = status === 'sold';
      const { error: umiErr } = await sb
        .from('user_marketplace_items')
        .update({
          status,
          is_sold: isSold,
          updated_at: new Date().toISOString(),
        })
        .eq('id', cleanId);

      if (umiErr && /column .*status.* does not exist/i.test(umiErr.message || '')) {
        await sb
          .from('user_marketplace_items')
          .update({
            is_sold: isSold,
            updated_at: new Date().toISOString(),
          })
          .eq('id', cleanId);
      }

      if (sourceTable === 'nexus_shop_items' || umiErr) {
        await sb.from('nexus_shop_items').update({ status }).eq('id', cleanId);
      }
    }
  } catch {
    // column may not exist in older schemas
  }

  return map;
}

export function getListingOffersMap(): Record<string, ListingOfferRecord[]> {
  try {
    const raw = localStorage.getItem(LISTING_OFFERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function submitListingOffer(params: {
  itemId: string;
  itemName: string;
  sellerName: string;
  buyerName: string;
  amount: number;
  tradeNote?: string;
  fulfillmentPreference?: 'local_meetup' | 'protected_shipping';
}): ListingOfferRecord {
  const record: ListingOfferRecord = {
    id: `offer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    itemId: String(params.itemId),
    itemName: params.itemName,
    sellerName: params.sellerName,
    buyerName: params.buyerName,
    amount: Number(params.amount) || 0,
    tradeNote: params.tradeNote?.trim() || undefined,
    fulfillmentPreference: params.fulfillmentPreference || 'protected_shipping',
    status: 'submitted',
    createdAt: new Date().toISOString(),
  };

  const map = getListingOffersMap();
  const list = Array.isArray(map[record.itemId]) ? map[record.itemId] : [];
  map[record.itemId] = [record, ...list];
  try {
    localStorage.setItem(LISTING_OFFERS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('nexus_listing_offers_updated', { detail: map }));
  } catch {
    // ignore
  }
  return record;
}

export function isPhysicalMediaItem(item: any): boolean {
  const cat = String(item?.category || '').toLowerCase();
  const sub = String(item?.subcategory || item?.format || item?.item_type || '').toLowerCase();
  const name = String(item?.name || item?.title || '').toLowerCase();
  return (
    cat === 'media' ||
    cat === 'vinyl' ||
    cat === 'physical media' ||
    sub.includes('vinyl') ||
    sub.includes('cd') ||
    sub.includes('cassette') ||
    sub.includes('tape') ||
    sub.includes('lp') ||
    sub.includes('ep') ||
    name.includes(' lp') ||
    name.includes('vinyl') ||
    name.includes('cassette') ||
    name.includes('digipak') ||
    Array.isArray(item?.tracks) && item.tracks.length > 0
  );
}

export function resolveItemTracks(
  item: any,
  inAppSongsList: any[] = [],
  bands: any[] = []
): Array<{ id: string; num: string; title: string; duration: string; audioUrl?: string; band?: string }> {
  if (Array.isArray(item?.tracks) && item.tracks.length > 0) {
    return item.tracks.map((t: any, i: number) => ({
      id: String(t.id || `trk_${i}`),
      num: String(t.num || i + 1),
      title: String(t.title || t.name || `Track ${i + 1}`),
      duration: String(t.duration || '3:15'),
      audioUrl: t.audioUrl || t.url || undefined,
      band: item.artist || item.band || item.brand,
    }));
  }

  const itemNameLower = String(item?.name || item?.title || '').toLowerCase();
  const artistLower = String(item?.artist || item?.band || item?.brand || item?.seller || '').toLowerCase();

  // Check bands discography in memory or local catalog
  for (const band of bands || []) {
    const bName = String(band?.band_name || band?.name || '').toLowerCase();
    if (!bName) continue;
    const matchesBand = artistLower ? bName.includes(artistLower) || artistLower.includes(bName) : itemNameLower.includes(bName);
    if (matchesBand && Array.isArray(band.discography)) {
      for (const rel of band.discography) {
        const rTitle = String(rel?.title || '').toLowerCase();
        if (rTitle && itemNameLower.includes(rTitle) && Array.isArray(rel.tracks) && rel.tracks.length > 0) {
          return rel.tracks.map((t: any, i: number) => ({
            id: String(t.id || `dtrk_${i}`),
            num: String(t.num || i + 1),
            title: String(t.title || `Track ${i + 1}`),
            duration: String(t.duration || '3:20'),
            audioUrl: t.audioUrl || t.url || undefined,
            band: band.band_name || band.name,
          }));
        }
      }
    }
  }

  // Fallback check against inAppSongsList
  const matchedSongs = (inAppSongsList || []).filter((s: any) => {
    const sBand = String(s?.band || s?.artist || '').toLowerCase();
    const sAlbum = String(s?.album || '').toLowerCase();
    return (
      (sAlbum && itemNameLower.includes(sAlbum)) ||
      (sBand && artistLower && (sBand.includes(artistLower) || artistLower.includes(sBand))) ||
      (sBand && itemNameLower.includes(sBand))
    );
  });

  if (matchedSongs.length > 0) {
    return matchedSongs.slice(0, 6).map((s: any, i: number) => ({
      id: String(s.id || `song_${i}`),
      num: String(i + 1),
      title: String(s.title || `Track ${i + 1}`),
      duration: String(s.duration || '3:30'),
      audioUrl: s.audioUrl || undefined,
      band: s.band || s.artist,
    }));
  }

  // Also check localStorage label_catalog_releases
  try {
    const rawRel = localStorage.getItem('label_catalog_releases');
    if (rawRel) {
      const parsed = JSON.parse(rawRel);
      const allRel = Object.values(parsed || {}).flat() as any[];
      const matchRel = allRel.find((r) => {
        const rt = String(r?.title || '').toLowerCase();
        return rt && itemNameLower.includes(rt) && Array.isArray(r.tracks) && r.tracks.length > 0;
      });
      if (matchRel) {
        return matchRel.tracks.map((t: any, i: number) => ({
          id: String(t.id || `lrel_${i}`),
          num: String(t.num || i + 1),
          title: String(t.title || `Track ${i + 1}`),
          duration: String(t.duration || '3:30'),
          audioUrl: t.audioUrl || t.url || undefined,
          band: matchRel.artist || matchRel.band,
        }));
      }
    }
  } catch {
    // ignore
  }

  return [];
}

export function commitShopPurchaseToCollections(params: {
  items: any[];
  orderId: string;
  transactionId?: string;
  paymentMethod?: string;
  fulfillmentMap?: CartFulfillmentMap;
  shippingAddress?: any;
  shippingCost?: number;
  inAppSongsList?: any[];
  bands?: any[];
}): any[] {
  const newRecords: any[] = [];
  const { items, orderId, transactionId, paymentMethod, fulfillmentMap, shippingAddress, shippingCost, inAppSongsList, bands } = params;

  (items || []).forEach((item, idx) => {
    const bandName = item.bandName || item.band || item.seller || item.brand || 'Official Artist';
    const fulfillment = fulfillmentMap?.[normalizeBandKey(bandName)] || item.fulfillment || { mode: 'ship' };
    const isBoothPickup = fulfillment.mode === 'booth_pickup';
    const pickupCode = isBoothPickup
      ? `BOOTH-${String(orderId || Date.now()).slice(-6).toUpperCase()}-${idx + 1}`
      : undefined;

    const merchRecord = {
      id: `col_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      orderId,
      transactionId,
      type: 'merch' as const,
      data: {
        id: item.productId || item.id,
        name: item.name,
        thumbnail: item.image || item.thumbnail,
        price: Number(item.price) || 0,
        band: bandName,
        sizes: item.size ? [item.size] : item.sizes || [],
        fulfillmentType: isBoothPickup ? 'booth_pickup' : 'ship',
        pickupCode,
        pickupShow: isBoothPickup
          ? {
              showId: fulfillment.showId,
              title: fulfillment.showTitle,
              venue: fulfillment.venue,
              date: fulfillment.date,
            }
          : undefined,
        shippingCost: idx === 0 ? shippingCost : 0,
        shippingAddress: isBoothPickup ? undefined : shippingAddress,
        digitalUnlocked: isPhysicalMediaItem(item),
      },
      quantity: item.quantity || 1,
      paymentMethod,
      date: new Date(),
    };

    newRecords.push(merchRecord);

    // Unlock Digital Music copy in My Collections when buying Vinyl/CD/Cassette
    if (isPhysicalMediaItem(item)) {
      const tracks = resolveItemTracks(item, inAppSongsList, bands);
      const digitalRecord = {
        id: `col_dig_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        orderId,
        type: 'music' as const,
        data: {
          id: `dig_${item.productId || item.id}`,
          title: item.name,
          name: item.name,
          band: bandName,
          artist: bandName,
          coverArt: item.image || item.thumbnail,
          thumbnail: item.image || item.thumbnail,
          format: 'Digital Master (Unlocked via Physical Purchase)',
          tracks:
            tracks.length > 0
              ? tracks
              : [
                  {
                    id: `dig_trk_${idx}_1`,
                    num: '1',
                    title: `${item.name} (Digital Download)`,
                    duration: '04:12',
                  },
                ],
        },
        quantity: 1,
        paymentMethod,
        date: new Date(),
      };
      newRecords.push(digitalRecord);
    }
  });

  try {
    const existing = JSON.parse(localStorage.getItem(COLLECTIONS_KEY) || '[]');
    const updated = [...newRecords, ...(Array.isArray(existing) ? existing : [])];
    localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('nexus-collections-updated'));
    return updated;
  } catch {
    return newRecords;
  }
}

export interface BandStorefrontSettings extends Partial<BandShippingSettings> {
  freeShippingThreshold?: number;
  flatShippingRate?: number;
  taxRate?: number;
}

export function getBandStorefrontConfigKey(bandId?: string | null): string {
  const cleanId = String(bandId || '').trim();
  return cleanId ? `nexus_core_${cleanId}_storefront_config` : 'nexus_core_storefront_config';
}

function readRawStoredBandConfig(bandId?: string | null): Record<string, any> {
  if (typeof window === 'undefined' || !bandId) return {};
  try {
    const raw = localStorage.getItem(getBandStorefrontConfigKey(bandId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function pickFiniteNonNegativeNumber(...candidates: unknown[]): number | undefined {
  for (const val of candidates) {
    if (val === undefined || val === null || val === '') continue;
    const num = Number(val);
    if (Number.isFinite(num) && num >= 0) return num;
  }
  return undefined;
}

function pickBooleanValue(...candidates: unknown[]): boolean | undefined {
  for (const val of candidates) {
    if (typeof val === 'boolean') return val;
  }
  return undefined;
}

export function readBandStorefrontConfig(
  bandId?: string | null,
  fallbackBand?: any
): BandStorefrontSettings {
  const bandMeta =
    fallbackBand?.shipping_settings ||
    fallbackBand?.storefront_config ||
    fallbackBand?.metadata?.storefront ||
    {};
  const stored = readRawStoredBandConfig(bandId);

  return {
    freeShippingThreshold: pickFiniteNonNegativeNumber(
      stored.freeShippingThreshold,
      stored.free_shipping_threshold,
      bandMeta.freeShippingThreshold,
      bandMeta.free_shipping_threshold
    ),
    flatShippingRate: pickFiniteNonNegativeNumber(
      stored.flatShippingRate,
      stored.base_flat_rate,
      bandMeta.flatShippingRate,
      bandMeta.base_flat_rate
    ),
    taxRate: pickFiniteNonNegativeNumber(
      stored.taxRate,
      stored.tax_rate,
      bandMeta.taxRate,
      bandMeta.tax_rate
    ),
  };
}

export function resolveBandShippingSettings(
  bandId?: string | null,
  fallbackBand?: any,
  currency?: string | null
): BandShippingSettings {
  const defaults = getCurrencyShippingDefaults(currency || fallbackBand?.default_currency);
  const stored = readRawStoredBandConfig(bandId);
  const bandShipping = fallbackBand?.shipping_settings || {};
  const bandStorefront = fallbackBand?.storefront_config || fallbackBand?.metadata?.storefront || {};

  const baseFlatRate =
    pickFiniteNonNegativeNumber(
      stored.base_flat_rate,
      stored.flatShippingRate,
      bandShipping.base_flat_rate,
      bandShipping.flatShippingRate,
      bandStorefront.base_flat_rate,
      bandStorefront.flatShippingRate
    ) ?? defaults.flatRate;

  const freeThreshold =
    pickFiniteNonNegativeNumber(
      stored.free_shipping_threshold,
      stored.freeShippingThreshold,
      bandShipping.free_shipping_threshold,
      bandShipping.freeShippingThreshold,
      bandStorefront.free_shipping_threshold,
      bandStorefront.freeShippingThreshold
    ) ?? defaults.freeThreshold;

  const freeShippingEnabled =
    pickBooleanValue(
      stored.free_shipping_enabled,
      bandShipping.free_shipping_enabled,
      bandStorefront.free_shipping_enabled
    ) ?? true;

  const digitalOnlyFree =
    pickBooleanValue(
      stored.digital_only_free,
      bandShipping.digital_only_free,
      bandStorefront.digital_only_free
    ) ?? true;

  const standardSurcharge =
    pickFiniteNonNegativeNumber(
      stored.standard_cd_tape_surcharge,
      bandShipping.standard_cd_tape_surcharge,
      bandStorefront.standard_cd_tape_surcharge
    ) ?? 0;

  const heavySurcharge =
    pickFiniteNonNegativeNumber(
      stored.heavy_vinyl_hoodie_surcharge,
      stored.heavy_surcharge,
      bandShipping.heavy_vinyl_hoodie_surcharge,
      bandShipping.heavy_surcharge,
      bandStorefront.heavy_vinyl_hoodie_surcharge,
      bandStorefront.heavy_surcharge
    ) ?? 0;

  const internationalFlat =
    pickFiniteNonNegativeNumber(
      stored.international_flat,
      bandShipping.international_flat,
      bandStorefront.international_flat
    ) ?? Math.round(defaults.flatRate * 3 * 100) / 100;

  const carrierProvider = String(
    stored.carrier_provider ||
      bandShipping.carrier_provider ||
      bandStorefront.carrier_provider ||
      'flat_rules'
  );

  const taxRate =
    pickFiniteNonNegativeNumber(
      stored.tax_rate,
      stored.taxRate,
      bandShipping.tax_rate,
      bandShipping.taxRate,
      bandStorefront.tax_rate,
      bandStorefront.taxRate
    ) ?? 0;

  return {
    base_flat_rate: baseFlatRate,
    free_shipping_threshold: freeThreshold,
    free_shipping_enabled: freeShippingEnabled,
    digital_only_free: digitalOnlyFree,
    standard_cd_tape_surcharge: standardSurcharge,
    heavy_vinyl_hoodie_surcharge: heavySurcharge,
    international_flat: internationalFlat,
    carrier_provider: carrierProvider,
    tax_rate: taxRate,
  };
}

export function writeBandStorefrontConfig(
  bandId: string,
  config: BandStorefrontSettings
): BandStorefrontSettings {
  const existing = readRawStoredBandConfig(bandId);
  const sanitized: BandStorefrontSettings = {};
  const mergedForStorage: Record<string, any> = { ...existing };

  const threshold = pickFiniteNonNegativeNumber(config.freeShippingThreshold, config.free_shipping_threshold);
  if (threshold !== undefined) {
    sanitized.freeShippingThreshold = threshold;
    mergedForStorage.freeShippingThreshold = threshold;
    mergedForStorage.free_shipping_threshold = threshold;
  }

  const flat = pickFiniteNonNegativeNumber(config.flatShippingRate, config.base_flat_rate);
  if (flat !== undefined) {
    sanitized.flatShippingRate = flat;
    mergedForStorage.flatShippingRate = flat;
    mergedForStorage.base_flat_rate = flat;
  }

  const tax = pickFiniteNonNegativeNumber(config.taxRate, config.tax_rate);
  if (tax !== undefined) {
    sanitized.taxRate = tax;
    mergedForStorage.taxRate = tax;
    mergedForStorage.tax_rate = tax;
  }

  if (typeof config.free_shipping_enabled === 'boolean') {
    sanitized.free_shipping_enabled = config.free_shipping_enabled;
    mergedForStorage.free_shipping_enabled = config.free_shipping_enabled;
  }
  if (typeof config.digital_only_free === 'boolean') {
    sanitized.digital_only_free = config.digital_only_free;
    mergedForStorage.digital_only_free = config.digital_only_free;
  }
  const stdSurcharge = pickFiniteNonNegativeNumber(config.standard_cd_tape_surcharge);
  if (stdSurcharge !== undefined) {
    sanitized.standard_cd_tape_surcharge = stdSurcharge;
    mergedForStorage.standard_cd_tape_surcharge = stdSurcharge;
  }
  const hvySurcharge = pickFiniteNonNegativeNumber(
    config.heavy_vinyl_hoodie_surcharge,
    config.heavy_surcharge
  );
  if (hvySurcharge !== undefined) {
    sanitized.heavy_vinyl_hoodie_surcharge = hvySurcharge;
    mergedForStorage.heavy_vinyl_hoodie_surcharge = hvySurcharge;
    mergedForStorage.heavy_surcharge = hvySurcharge;
  }
  const intlFlat = pickFiniteNonNegativeNumber(config.international_flat);
  if (intlFlat !== undefined) {
    sanitized.international_flat = intlFlat;
    mergedForStorage.international_flat = intlFlat;
  }
  if (config.carrier_provider) {
    sanitized.carrier_provider = String(config.carrier_provider);
    mergedForStorage.carrier_provider = String(config.carrier_provider);
  }

  if (typeof window !== 'undefined' && bandId) {
    try {
      localStorage.setItem(getBandStorefrontConfigKey(bandId), JSON.stringify(mergedForStorage));
    } catch {
      // ignore quota errors
    }
  }
  return sanitized;
}

export async function saveBandShippingSettingsToSupabase(
  bandId: string,
  config: Partial<BandShippingSettings> & BandStorefrontSettings,
  currency?: string | null
): Promise<{
  savedLocally: boolean;
  syncedRemote: boolean;
  settings: BandShippingSettings;
}> {
  const cleanBandId = String(bandId || '').trim();
  const normalizedSettings: BandShippingSettings = {
    base_flat_rate:
      pickFiniteNonNegativeNumber(config.base_flat_rate, config.flatShippingRate) ??
      getCurrencyShippingDefaults(currency).flatRate,
    free_shipping_threshold:
      pickFiniteNonNegativeNumber(config.free_shipping_threshold, config.freeShippingThreshold) ??
      getCurrencyShippingDefaults(currency).freeThreshold,
    free_shipping_enabled: config.free_shipping_enabled !== false,
    digital_only_free: config.digital_only_free !== false,
    standard_cd_tape_surcharge:
      pickFiniteNonNegativeNumber(config.standard_cd_tape_surcharge) ?? 0,
    heavy_vinyl_hoodie_surcharge:
      pickFiniteNonNegativeNumber(config.heavy_vinyl_hoodie_surcharge) ?? 0,
    international_flat:
      pickFiniteNonNegativeNumber(config.international_flat) ??
      Math.round(getCurrencyShippingDefaults(currency).flatRate * 3 * 100) / 100,
    carrier_provider: String(config.carrier_provider || 'flat_rules'),
    tax_rate: pickFiniteNonNegativeNumber(config.tax_rate, config.taxRate) ?? 0,
  };

  if (cleanBandId) {
    writeBandStorefrontConfig(cleanBandId, {
      ...normalizedSettings,
      flatShippingRate: normalizedSettings.base_flat_rate,
      freeShippingThreshold: normalizedSettings.free_shipping_threshold,
      taxRate: normalizedSettings.tax_rate,
    });
  }

  // Patch only shipping/storefront JSON fields in cached local band objects — never overwrite other columns
  if (typeof window !== 'undefined' && cleanBandId) {
    try {
      const patchBandObj = (b: any) =>
        b && String(b.id || '') === cleanBandId
          ? {
              ...b,
              shipping_settings: normalizedSettings,
              storefront_config: {
                ...(b.storefront_config || {}),
                ...normalizedSettings,
                flatShippingRate: normalizedSettings.base_flat_rate,
                freeShippingThreshold: normalizedSettings.free_shipping_threshold,
                taxRate: normalizedSettings.tax_rate,
              },
            }
          : b;

      const activeRaw = localStorage.getItem('nexus_active_band');
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw);
        if (parsed && String(parsed.id || '') === cleanBandId) {
          localStorage.setItem('nexus_active_band', JSON.stringify(patchBandObj(parsed)));
        }
      }

      ['nexus_registered_bands', 'nexus_community_bands_v2'].forEach((k) => {
        const listRaw = localStorage.getItem(k);
        if (!listRaw) return;
        const parsedList = JSON.parse(listRaw);
        if (Array.isArray(parsedList)) {
          localStorage.setItem(k, JSON.stringify(parsedList.map(patchBandObj)));
        }
      });
    } catch {
      // non-blocking cache patch
    }

    try {
      window.dispatchEvent(
        new CustomEvent('nexus_band_shipping_updated', {
          detail: { bandId: cleanBandId, settings: normalizedSettings },
        })
      );
    } catch {
      // ignore event error
    }
  }

  let syncedRemote = false;
  if (cleanBandId) {
    try {
      const sb = getSupabase('band');
      if (sb) {
        const storefrontMirror = {
          ...normalizedSettings,
          flatShippingRate: normalizedSettings.base_flat_rate,
          freeShippingThreshold: normalizedSettings.free_shipping_threshold,
          taxRate: normalizedSettings.tax_rate,
        };
        const { error: dualErr } = await sb
          .from('bands')
          .update({
            shipping_settings: normalizedSettings,
            storefront_config: storefrontMirror,
          })
          .eq('id', cleanBandId);

        if (!dualErr) {
          syncedRemote = true;
        } else {
          // Partial resilience: if one JSON column is missing in Postgres schema, try each individually
          const { error: shipErr } = await sb
            .from('bands')
            .update({ shipping_settings: normalizedSettings })
            .eq('id', cleanBandId);
          if (!shipErr) {
            syncedRemote = true;
          } else {
            const { error: storeErr } = await sb
              .from('bands')
              .update({ storefront_config: storefrontMirror })
              .eq('id', cleanBandId);
            if (!storeErr) syncedRemote = true;
          }
        }
      }
    } catch {
      syncedRemote = false;
    }
  }

  return {
    savedLocally: Boolean(cleanBandId),
    syncedRemote,
    settings: normalizedSettings,
  };
}

export function buildBandPublicStorefrontUrl(
  origin: string,
  band?: any,
  bandId?: string | null
): string {
  const cleanOrigin = String(origin || '').replace(/\/+$/, '');
  const resolvedId = String(bandId || band?.id || '').trim();
  const slug = String(band?.custom_slug || band?.handle || '').trim();
  const params = new URLSearchParams();
  params.set('store', '1');
  if (slug) {
    params.set('band', slug);
  }
  if (resolvedId) {
    params.set('band_id', resolvedId);
  }
  return `${cleanOrigin}/?${params.toString()}`;
}

export function matchesStorefrontCategory(item: any, shopCategory: string): boolean {
  const key = String(shopCategory || 'all').trim().toLowerCase();
  if (!key || key === 'all') return true;

  const sub = String(item?.subcategory || item?.item_type || '').toLowerCase();
  const cat = String(item?.category || '').toLowerCase();
  const name = String(item?.name || item?.title || '').toLowerCase();
  const isMedia =
    cat === 'media' ||
    cat === 'vinyl' ||
    sub.includes('vinyl') ||
    sub.includes('cd') ||
    sub.includes('cassette') ||
    sub.includes('tape') ||
    sub === 'ep' ||
    sub === 'lp' ||
    sub === 'album' ||
    sub === 'single';

  if (key === 'drops' || key === 'limited') {
    const numericStock = Number(item?.stock);
    const isLowFiniteStock = Number.isFinite(numericStock) && numericStock > 0 && numericStock <= 15;
    return Boolean(
      item?.isLimited ||
        item?.is_exclusive ||
        isLowFiniteStock ||
        cat === 'vinyl' ||
        sub.includes('vinyl') ||
        sub.includes('drop')
    );
  }

  if (key === 'apparel') {
    return (
      !isMedia ||
      cat === 'apparel' ||
      cat === 'label' ||
      sub.includes('shirt') ||
      sub.includes('tee') ||
      sub.includes('hoodie') ||
      sub.includes('longsleeve') ||
      sub.includes('short') ||
      sub.includes('apparel') ||
      sub.includes('hat') ||
      sub.includes('patch')
    );
  }

  if (key === 'media') {
    return isMedia;
  }

  if (key === 'label') {
    return cat === 'label' || sub === 'label' || sub.includes('access') || sub.includes('patch');
  }
  if (key === 't-shirts') {
    return sub.includes('t-shirt') || sub.includes('tee') || name.includes('tee') || name.includes('shirt');
  }
  if (key === 'longsleeve') {
    return sub.includes('longsleeve') || name.includes('longsleeve');
  }
  if (key === 'hoodies') {
    return sub.includes('hoodie') || name.includes('hoodie') || name.includes('pullover');
  }
  if (key === 'shorts') {
    return sub.includes('short') || name.includes('short');
  }
  if (key === 'vinyl') {
    return sub.includes('vinyl') || name.includes('lp') || name.includes('vinyl') || cat === 'media';
  }
  if (key === 'cds') {
    return sub.includes('cd') || name.includes('cd') || name.includes('digipak');
  }
  if (key === 'cassettes') {
    return sub.includes('cassette') || sub.includes('tape') || name.includes('tape');
  }

  return true;
}

