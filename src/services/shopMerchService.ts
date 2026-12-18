import { getSupabase } from './clientService';
import { uploadBase64ToStorage } from './storageService';
import { deduplicateStorefrontItems, extractReleaseFormatMeta } from './shopCommerceService';
import { cachedSupabaseQuery, invalidateSupabaseQueryCache } from '../lib/supabaseQueryCache';
import { isBandCatalogComingSoon, isBandVerified } from '../utils/bandClaimUtils';
import { communityBandManager } from '../lib/communityBands';

export type ShopLane = 'official' | 'exchange';

export interface ShopMerchItem {
  id: string;
  name: string;
  price: number;
  currency?: string;
  category?: string;
  subcategory?: string;
  condition?: string;
  description?: string;
  sizes?: string[];
  size?: string;
  thumbnail: string;
  images?: string[];
  stock?: number;
  variants?: any[];
  variantStocks?: Record<string, number>;
  formats?: any;
  formatPrices?: Record<string, number>;
  shipping_class?: 'digital' | 'standard' | 'heavy';
  tracks?: any[];
  pressingInfo?: string;
  isPreOrder?: boolean;
  is_timed?: boolean;
  expires_at?: string;
  duration_hours?: number;
  seller_id?: string;
  seller_name?: string;
  seller_role?: string;
  band_id?: string;
  band_name?: string;
  inventory_id?: string;
  allow_negotiation?: boolean;
  allow_offers?: boolean;
  allow_local_pickup?: boolean;
  shipping_price?: number;
  shipping_scope?: string;
  city?: string;
  state_province?: string;
  status?: string;
  is_sold?: boolean;
  lane?: ShopLane;
  sourceTable?: 'shop_merch' | 'nexus_shop_items' | 'user_marketplace_items' | 'inventory' | 'releases';
  sourceBadge?: 'OFFICIAL' | 'CLOSET / P2P';
  comingSoon?: boolean;
  isUnclaimedSeeded?: boolean;
  created_at?: string;
}

const TABLE_NAME = 'shop_merch';
const BUCKET_NAME = 'shop-merch';

const SHOP_MERCH_COLUMNS =
  'id, name, price, currency, category, condition, description, sizes, thumbnail, images, stock, is_timed, expires_at, duration_hours, seller_id, seller_name, band_id, band_name, inventory_id, allow_negotiation, created_at';

const SHOP_MERCH_CORE_COLUMNS =
  'id, name, price, category, condition, description, sizes, thumbnail, images, stock, is_timed, expires_at, duration_hours, seller_id, seller_name, allow_negotiation, created_at';

const NEXUS_SHOP_COLUMNS =
  'id, name, price, currency, category, condition, description, seller, seller_id, brand_name, band_name, fallback_thumbnail, thumbnail, images, sizes, stock, is_user_listed, status, created_at';

const NEXUS_SHOP_CORE_COLUMNS =
  'id, name, price, category, condition, description, seller, brand_name, fallback_thumbnail, created_at';

export const CLOSET_ITEM_COLUMNS =
  'id, seller_id, seller_name, seller_role, title, description, price, currency, category, subcategory, condition, size, shipping_price, shipping_scope, city, state_province, allow_local_pickup, allow_offers, image_url, images, status, is_sold, created_at';

const CLOSET_ITEM_CORE_COLUMNS =
  'id, seller_id, title, description, price, category, condition, size, shipping_price, shipping_scope, image_url, is_sold, created_at';

const INVENTORY_SHOP_COLUMNS =
  'id, name, price, currency, table_stock, van_stock, status, item_type, image_url, is_exclusive, band_id, shipping_class, variants, owner_id, is_storefront_active, created_at';

const INVENTORY_SHOP_CORE_COLUMNS =
  'id, name, price, table_stock, van_stock, status, item_type, image_url, is_exclusive, band_id, variants, owner_id, created_at';

const RELEASES_SHOP_COLUMNS =
  'id, band_id, title, catalog_id, type, release_date, label, genre, cover_image, cover_url, tracks, formats, variants, price, digital, status, created_at';

const RELEASES_SHOP_CORE_COLUMNS =
  'id, band_id, title, catalog_id, type, release_date, label, genre, cover_image, cover_url, tracks, formats, digital, status, created_at';

const DEFAULT_MERCH_FALLBACK_IMG =
  'https://images.unsplash.com/photo-1572913017567-02f06497f1f9?w=500';

/**
 * Uploads a merch item image (base64 or data URI) directly to the Supabase storage bucket `shop-merch`.
 */
export async function uploadMerchImageToBucket(
  imageDataUri: string,
  userId: string = 'global_seller'
): Promise<string> {
  if (!imageDataUri || !imageDataUri.startsWith('data:')) {
    return imageDataUri; // Return existing URL
  }
  try {
    const token = `merch_${Date.now()}`;
    const uploadedUrl = await uploadBase64ToStorage(
      imageDataUri,
      BUCKET_NAME,
      userId,
      token
    );
    return uploadedUrl || imageDataUri;
  } catch (err) {
    console.warn('Failed to upload image to shop-merch bucket:', err);
    return imageDataUri;
  }
}

function mapOfficialMerchRow(item: any, sourceTable: 'shop_merch' | 'nexus_shop_items'): ShopMerchItem {
  const sizes = Array.isArray(item.sizes)
    ? item.sizes
    : typeof item.sizes === 'string' && item.sizes.trim().length > 0
      ? item.sizes.split(',').map((s: string) => s.trim())
      : ['S', 'M', 'L', 'XL', '2XL'];

  const images = Array.isArray(item.images) ? item.images.filter(Boolean) : [];
  const thumbnail =
    item.thumbnail ||
    item.fallback_thumbnail ||
    item.image_url ||
    images[0] ||
    DEFAULT_MERCH_FALLBACK_IMG;

  return {
    id: String(item.id),
    name: item.name || item.title || 'Untitled Merch',
    price: Number(item.price) || 0,
    currency: item.currency ? String(item.currency).toUpperCase() : undefined,
    category: item.category || 'OFFICIAL MERCH DROP',
    subcategory: item.subcategory || undefined,
    condition: item.condition || 'New',
    description: item.description || '',
    sizes,
    thumbnail,
    images: images.length > 0 ? images : [thumbnail],
    stock: item.stock !== undefined && item.stock !== null ? Number(item.stock) : 25,
    is_timed: !!item.is_timed,
    expires_at: item.expires_at || undefined,
    duration_hours: item.duration_hours ? Number(item.duration_hours) : undefined,
    seller_id: item.seller_id || item.user_id || '',
    seller_name: item.seller_name || item.seller || item.band_name || item.brand_name || 'Nexus Merchant',
    band_id: item.band_id || undefined,
    band_name: item.band_name || item.brand_name || undefined,
    inventory_id: item.inventory_id || undefined,
    allow_negotiation: item.allow_negotiation !== false,
    status: item.status || 'active',
    is_sold: item.status === 'sold',
    lane: 'official',
    sourceTable,
    sourceBadge: 'OFFICIAL',
    created_at: item.created_at || new Date().toISOString(),
  };
}

interface ShopBandLookupMeta {
  name: string;
  currency?: string;
  isComingSoon?: boolean;
}

function resolveBandComingSoon(
  bandId?: string,
  bandName?: string,
  dbBand?: any
): boolean {
  if (dbBand && isBandVerified(dbBand)) return false;
  if (dbBand && isBandCatalogComingSoon(dbBand)) return true;
  try {
    const commMatch =
      (bandId ? communityBandManager.getById(bandId) : null) ||
      (bandName ? communityBandManager.findByName(bandName) || communityBandManager.findMatch(bandName) : null);
    if (commMatch && isBandCatalogComingSoon(commMatch)) {
      return true;
    }
  } catch {
    // non-blocking community cache lookup
  }
  return false;
}

function mapInventoryRowToShopItem(
  row: any,
  bandLookup: Map<string, ShopBandLookupMeta>
): ShopMerchItem {
  const bandMeta = row.band_id ? bandLookup.get(String(row.band_id)) : undefined;
  const bandName = bandMeta?.name || row.band_name || 'Official Band';
  const itemComingSoon = Boolean(bandMeta?.isComingSoon);
  const itemTypeStr = String(row.item_type || '').toLowerCase();
  const isPhysical =
    itemTypeStr.includes('vinyl') ||
    itemTypeStr.includes('cd') ||
    itemTypeStr.includes('cassette') ||
    itemTypeStr.includes('tape') ||
    itemTypeStr.includes('lp') ||
    itemTypeStr.includes('ep') ||
    itemTypeStr.includes('split') ||
    itemTypeStr.includes('single') ||
    itemTypeStr.includes('media');

  const variantsList = Array.isArray(row.variants) ? row.variants : [];
  const enabledVariants = variantsList.filter((v: any) => v?.enabled !== false);
  const variantStocks: Record<string, number> = {};
  const variantPrices: Record<string, number> = {};
  let hasUnlimitedVariant = false;
  enabledVariants.forEach((v: any) => {
    const baseLabel = String(v?.format || v?.size || v?.label || '').trim();
    const k =
      v?.format && v?.label && String(v.label).trim().toLowerCase() !== baseLabel.toLowerCase()
        ? `${baseLabel} · ${String(v.label).trim()}`
        : baseLabel;
    if (!k) return;
    if (v?.is_unlimited || v?.stock === null || String(v?.shipping_class || '').toLowerCase() === 'digital') {
      hasUnlimitedVariant = true;
    } else {
      variantStocks[k] = Math.max(0, Number(v?.stock ?? v?.qty ?? 0) || 0);
    }
    if (v?.price !== undefined && Number.isFinite(Number(v.price)) && Number(v.price) >= 0) {
      variantPrices[k] = Number(v.price);
    }
  });

  const variantTotal = Object.values(variantStocks).reduce((acc, n) => acc + n, 0);
  const rawStock = Number(row.table_stock || 0) + Number(row.van_stock || 0);
  const totalStock = enabledVariants.length > 0 && variantTotal > 0 ? variantTotal : rawStock;
  const sizes =
    enabledVariants.length > 0
      ? enabledVariants
          .map((v: any) => {
            const baseLabel = String(v?.format || v?.size || v?.label || '').trim();
            return v?.format && v?.label && String(v.label).trim().toLowerCase() !== baseLabel.toLowerCase()
              ? `${baseLabel} · ${String(v.label).trim()}`
              : baseLabel;
          })
          .filter(Boolean)
      : isPhysical
        ? ['Vinyl LP', 'CD Digipak', 'Cassette Tape']
        : ['S', 'M', 'L', 'XL', '2XL'];

  const isDigitalOnly =
    row.shipping_class === 'digital' ||
    (enabledVariants.length > 0 &&
      enabledVariants.every((v: any) => v?.shipping_class === 'digital' || v?.format === 'Digital'));
  const isSoldOut = !hasUnlimitedVariant && !isDigitalOnly && (row.status === 'Sold Out' || totalStock <= 0);

  const thumbnail = row.image_url || DEFAULT_MERCH_FALLBACK_IMG;
  return {
    id: String(row.id),
    inventory_id: String(row.id),
    name: row.name || 'Official Merch',
    price: Number(row.price) || 25,
    currency: row.currency
      ? String(row.currency).toUpperCase()
      : bandMeta?.currency,
    category: isPhysical ? 'media' : 'apparel',
    subcategory: isPhysical ? 'Vinyl & CDs' : 'Merch',
    condition: 'New',
    description: `Official ${row.item_type || 'merchandise'} direct from ${bandName}.`,
    sizes,
    variants: variantsList,
    variantStocks: Object.keys(variantStocks).length > 0 ? variantStocks : undefined,
    formatPrices: Object.keys(variantPrices).length > 0 ? variantPrices : undefined,
    shipping_class:
      row.shipping_class ||
      (isDigitalOnly ? 'digital' : isPhysical && itemTypeStr.includes('vinyl') ? 'heavy' : undefined),
    thumbnail,
    images: [thumbnail],
    stock: totalStock,
    isPreOrder: false,
    pressingInfo: isPhysical ? 'First Pressing · Includes Digital Download' : undefined,
    seller_id: row.owner_id || row.band_id || '',
    seller_name: bandName,
    band_id: row.band_id || undefined,
    band_name: bandName,
    allow_negotiation: false,
    status: isSoldOut ? 'sold' : 'active',
    is_sold: isSoldOut,
    lane: 'official',
    sourceTable: 'inventory',
    sourceBadge: 'OFFICIAL',
    ...(itemComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
    created_at: row.created_at || new Date().toISOString(),
  };
}

function mapReleaseRowToShopItem(
  rel: any,
  bandLookup: Map<string, ShopBandLookupMeta>
): ShopMerchItem {
  const bandMeta = rel.band_id ? bandLookup.get(String(rel.band_id)) : undefined;
  const bandName = bandMeta?.name || rel.label || 'Official Band';
  const itemComingSoon =
    bandMeta?.isComingSoon !== undefined
      ? bandMeta.isComingSoon
      : resolveBandComingSoon(rel.band_id ? String(rel.band_id) : undefined, bandName);
  const parsedFormats =
    typeof rel.formats === 'string'
      ? (() => {
          try {
            return JSON.parse(rel.formats);
          } catch {
            return {};
          }
        })()
      : rel.formats || {};
  const parsedTracks = Array.isArray(rel.tracks)
    ? rel.tracks
    : typeof rel.tracks === 'string'
      ? (() => {
          try {
            return JSON.parse(rel.tracks);
          } catch {
            return [];
          }
        })()
      : [];

  const parsedVariants = Array.isArray(rel.variants)
    ? rel.variants
    : typeof rel.variants === 'string'
      ? (() => {
          try {
            return JSON.parse(rel.variants);
          } catch {
            return undefined;
          }
        })()
      : Array.isArray(parsedFormats?.meta?.variants)
        ? parsedFormats.meta.variants
        : undefined;

  const meta = extractReleaseFormatMeta({ ...rel, formats: parsedFormats, variants: parsedVariants });
  const explicitNormalized = Array.isArray(meta.variants) && meta.variants.length > 0 ? meta.variants : null;

  const availableFormats: string[] = explicitNormalized
    ? explicitNormalized.map((v) =>
        v.label && v.label.toLowerCase() !== String(v.format).toLowerCase()
          ? `${v.format} · ${v.label}`
          : String(v.format)
      )
    : (() => {
        const list: string[] = [];
        if (parsedFormats?.vinyl || meta.variantStocks?.['Vinyl LP'] !== undefined) {
          list.push('Vinyl LP');
        }
        if (parsedFormats?.cd || meta.variantStocks?.['CD Digipak'] !== undefined) {
          list.push('CD Digipak');
        }
        if (parsedFormats?.cassette || meta.variantStocks?.['Cassette Tape'] !== undefined) {
          list.push('Cassette Tape');
        }
        if (parsedFormats?.digital || (Array.isArray(rel.digital) && rel.digital.length > 0)) {
          list.push('Digital Master');
        }
        return list;
      })();

  const sizes = availableFormats.length > 0 ? availableFormats : ['Vinyl LP', 'CD Digipak', 'Cassette Tape'];
  const thumbnail = rel.cover_url || rel.cover_image || DEFAULT_MERCH_FALLBACK_IMG;
  const relType = rel.type || 'Release';

  return {
    id: String(rel.id),
    name: rel.title || 'Untitled Release',
    price: meta.basePrice || 22,
    currency: bandMeta?.currency,
    category: 'media',
    subcategory: 'Vinyl & CDs',
    condition: 'New',
    description: `${relType}${rel.genre ? ` · ${rel.genre}` : ''} by ${bandName}. Includes instant Digital Master unlock.`,
    sizes,
    variants:
      explicitNormalized ||
      sizes.map((sz) => ({
        size: sz,
        price: meta.formatPrices[sz] ?? meta.basePrice,
        stock: sz.toLowerCase().includes('digital') ? null : meta.variantStocks?.[sz] ?? 25,
        shipping_class: sz.toLowerCase().includes('digital')
          ? 'digital'
          : sz.toLowerCase().includes('vinyl')
            ? 'heavy'
            : 'standard',
        enabled: true,
      })),
    variantStocks: meta.variantStocks,
    formats: parsedFormats,
    formatPrices: meta.formatPrices,
    tracks: parsedTracks,
    stock: meta.totalPhysicalStock !== undefined ? meta.totalPhysicalStock : 25,
    pressingInfo: `${rel.catalog_id ? `${rel.catalog_id} · ` : ''}Official Pressing · Includes Digital Copy`,
    thumbnail,
    images: [thumbnail],
    seller_id: rel.band_id || '',
    seller_name: bandName,
    band_id: rel.band_id || undefined,
    band_name: bandName,
    allow_negotiation: false,
    status: rel.status || 'active',
    is_sold: false,
    lane: 'official',
    sourceTable: 'releases',
    sourceBadge: 'OFFICIAL',
    ...(itemComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
    created_at: rel.created_at || new Date().toISOString(),
  };
}

function mapClosetRow(item: any): ShopMerchItem {
  const images = Array.isArray(item.images)
    ? item.images.filter(Boolean)
    : item.image_url
      ? [item.image_url]
      : [];
  const thumbnail = item.image_url || images[0] || DEFAULT_MERCH_FALLBACK_IMG;
  const shippingPrice = Number(item.shipping_price || 0);
  const shippingScope = item.shipping_scope || 'Ships Worldwide';
  const allowLocalPickup =
    typeof item.allow_local_pickup === 'boolean'
      ? item.allow_local_pickup
      : shippingScope === 'Local Pick-up Only';

  return {
    id: String(item.id),
    name: item.title || item.name || 'Closet Listing',
    price: Number(item.price) || 0,
    currency: item.currency ? String(item.currency).toUpperCase() : undefined,
    category: item.category || 'Apparel',
    subcategory: item.subcategory || item.category || 'Merch',
    condition: item.condition || 'Used (Good)',
    description: item.description || '',
    size: item.size || undefined,
    sizes: item.size ? [String(item.size)] : [],
    thumbnail,
    images: images.length > 0 ? images : [thumbnail],
    stock: item.is_sold || item.status === 'sold' ? 0 : 1,
    seller_id: item.seller_id || '',
    seller_name: item.seller_name || 'Scene Member',
    seller_role: item.seller_role || 'Fan',
    allow_negotiation: item.allow_offers !== false,
    allow_offers: item.allow_offers !== false,
    allow_local_pickup: allowLocalPickup,
    shipping_price: Number.isFinite(shippingPrice) ? shippingPrice : 0,
    shipping_scope: shippingScope,
    city: item.city || undefined,
    state_province: item.state_province || undefined,
    status: item.status || (item.is_sold ? 'sold' : 'active'),
    is_sold: Boolean(item.is_sold) || item.status === 'sold',
    lane: 'exchange',
    sourceTable: 'user_marketplace_items',
    sourceBadge: 'CLOSET / P2P',
    created_at: item.created_at || new Date().toISOString(),
  };
}

export interface PaginatedOfficialShopOptions {
  page?: number;
  pageSize?: number;
}

export interface PaginatedClosetOptions {
  page?: number;
  pageSize?: number;
  subcategory?: string;
  city?: string;
  localPickupOnly?: boolean;
  freeShippingOnly?: boolean;
  shipsOnly?: boolean;
}

/**
 * Fetches verified Official Drops from `shop_merch`, `nexus_shop_items`, `inventory`,
 * and `releases` using explicit column projections, band currency resolution, and deduplication.
 * Works for both authenticated and read-only guest browsing where RLS permits.
 */
export async function fetchOfficialShopItems(
  options: PaginatedOfficialShopOptions = {}
): Promise<{ items: ShopMerchItem[]; hasMore: boolean }> {
  const supabase = getSupabase();
  if (!supabase) return { items: [], hasMore: false };

  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.min(60, Math.max(1, options.pageSize ?? 24));
  const cacheKey = `shop:official:${page}:${pageSize}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const from = page * pageSize;
      const to = from + pageSize; // fetch +1 to detect hasMore

      const combined: ShopMerchItem[] = [];
      let hasMore = false;

  const [merchRes, nexusRes, invRes, relRes] = await Promise.all([
    (async () => {
      try {
        let res: { data: any[] | null; error: any } = await supabase
          .from(TABLE_NAME)
          .select(SHOP_MERCH_COLUMNS)
          .order('created_at', { ascending: false })
          .range(from, to);
        if (res.error) {
          res = await supabase
            .from(TABLE_NAME)
            .select(SHOP_MERCH_CORE_COLUMNS)
            .order('created_at', { ascending: false })
            .range(from, to);
        }
        return res;
      } catch {
        return { data: null, error: null };
      }
    })(),
    (async () => {
      try {
        let res: { data: any[] | null; error: any } = await supabase
          .from('nexus_shop_items')
          .select(NEXUS_SHOP_COLUMNS)
          .or('is_user_listed.is.null,is_user_listed.eq.false')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (res.error) {
          res = await supabase
            .from('nexus_shop_items')
            .select(NEXUS_SHOP_CORE_COLUMNS)
            .order('created_at', { ascending: false })
            .range(from, to);
        }
        return res;
      } catch {
        return { data: null, error: null };
      }
    })(),
    (async () => {
      try {
        let res: { data: any[] | null; error: any } = await supabase
          .from('inventory')
          .select(INVENTORY_SHOP_COLUMNS)
          .or('is_storefront_active.is.null,is_storefront_active.eq.true')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (res.error) {
          res = await supabase
            .from('inventory')
            .select(INVENTORY_SHOP_CORE_COLUMNS)
            .order('created_at', { ascending: false })
            .range(from, to);
        }
        return res;
      } catch {
        return { data: null, error: null };
      }
    })(),
    (async () => {
      try {
        let res: { data: any[] | null; error: any } = await supabase
          .from('releases')
          .select(RELEASES_SHOP_COLUMNS)
          .neq('status', 'draft')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (res.error) {
          res = await supabase
            .from('releases')
            .select(RELEASES_SHOP_CORE_COLUMNS)
            .neq('status', 'draft')
            .order('created_at', { ascending: false })
            .range(from, to);
        }
        return res;
      } catch {
        return { data: null, error: null };
      }
    })(),
  ]);

  // Batch resolve band names & default currencies for inventory, releases, and merch rows
  const bandIds = Array.from(
    new Set(
      [
        ...(Array.isArray(merchRes.data) ? merchRes.data : []),
        ...(Array.isArray(nexusRes.data) ? nexusRes.data : []),
        ...(Array.isArray(invRes.data) ? invRes.data : []),
        ...(Array.isArray(relRes.data) ? relRes.data : []),
      ]
        .map((r: any) => r?.band_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );

  const bandLookup = new Map<string, ShopBandLookupMeta>();
  if (bandIds.length > 0) {
    try {
      let bRes: { data: any[] | null; error: any } = await supabase
        .from('bands')
        .select('id, name, band_name, default_currency, verification_status, is_verified, is_seeded, owner_id, creator_id, curated_by')
        .in('id', bandIds);
      if (bRes.error) {
        bRes = await supabase
          .from('bands')
          .select('id, name, band_name, default_currency, verification_status, is_verified, owner_id, creator_id')
          .in('id', bandIds);
      }
      if (bRes.error) {
        bRes = await supabase
          .from('bands')
          .select('id, name, band_name, default_currency')
          .in('id', bandIds);
      }
      if (bRes.error) {
        bRes = await supabase.from('bands').select('id, name').in('id', bandIds);
      }
      if (!bRes.error && Array.isArray(bRes.data)) {
        bRes.data.forEach((b: any) => {
          const resolvedName = b.band_name || b.name || 'Official Band';
          bandLookup.set(String(b.id), {
            name: resolvedName,
            currency: b.default_currency ? String(b.default_currency).toUpperCase() : undefined,
            isComingSoon: resolveBandComingSoon(String(b.id), resolvedName, b),
          });
        });
      }
    } catch {
      // non-blocking band metadata fallback
    }
    // Ensure any bandId missing from Supabase bands result still checks local community archive status
    bandIds.forEach((bid) => {
      if (!bandLookup.has(bid)) {
        const comm = communityBandManager.getById(bid);
        if (comm) {
          bandLookup.set(bid, {
            name: comm.name || 'Official Band',
            isComingSoon: resolveBandComingSoon(bid, comm.name, comm),
          });
        }
      }
    });
  }

  if (!merchRes.error && Array.isArray(merchRes.data)) {
    if (merchRes.data.length > pageSize) hasMore = true;
    merchRes.data.slice(0, pageSize).forEach((row: any) => {
      const mapped = mapOfficialMerchRow(row, 'shop_merch');
      const bandMeta = mapped.band_id ? bandLookup.get(mapped.band_id) : undefined;
      if (bandMeta) {
        if (!mapped.band_name) mapped.band_name = bandMeta.name;
        if (!mapped.currency && bandMeta.currency) mapped.currency = bandMeta.currency;
      }
      combined.push(mapped);
    });
  }

  if (!nexusRes.error && Array.isArray(nexusRes.data)) {
    if (nexusRes.data.length > pageSize) hasMore = true;
    nexusRes.data.slice(0, pageSize).forEach((row: any) => {
      if (row.is_user_listed === true) return;
      const mapped = mapOfficialMerchRow(row, 'nexus_shop_items');
      const bandMeta = mapped.band_id ? bandLookup.get(mapped.band_id) : undefined;
      if (bandMeta) {
        if (!mapped.band_name) mapped.band_name = bandMeta.name;
        if (!mapped.currency && bandMeta.currency) mapped.currency = bandMeta.currency;
      }
      combined.push(mapped);
    });
  }

  if (!invRes.error && Array.isArray(invRes.data)) {
    if (invRes.data.length > pageSize) hasMore = true;
    invRes.data.slice(0, pageSize).forEach((row: any) => {
      if (row.is_storefront_active === false || String(row.status || '').toLowerCase() === 'hidden') {
        return;
      }
      combined.push(mapInventoryRowToShopItem(row, bandLookup));
    });
  }

  if (!relRes.error && Array.isArray(relRes.data)) {
    if (relRes.data.length > pageSize) hasMore = true;
    relRes.data.slice(0, pageSize).forEach((row: any) => {
      combined.push(mapReleaseRowToShopItem(row, bandLookup));
    });
  }

      querySucceeded = !merchRes.error || !nexusRes.error || !invRes.error || !relRes.error;
      return { items: deduplicateStorefrontItems(combined), hasMore };
    },
    45_000,
    () => querySucceeded
  );
}

/**
 * Fetches active peer-to-peer Scene Exchange listings from `public.user_marketplace_items`
 * using explicit column projections, server-side filters, and pagination.
 * Supports read-only browsing when unauthenticated.
 */
export async function fetchSceneExchangeClosetItems(
  options: PaginatedClosetOptions = {}
): Promise<{ items: ShopMerchItem[]; hasMore: boolean }> {
  const supabase = getSupabase();
  if (!supabase) return { items: [], hasMore: false };

  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.min(60, Math.max(1, options.pageSize ?? 24));
  const cacheKey = `shop:closet:${page}:${pageSize}:${options.subcategory || 'All'}:${options.city || ''}:${Boolean(options.localPickupOnly)}:${Boolean(options.freeShippingOnly)}:${Boolean(options.shipsOnly)}`;
  let querySucceeded = false;

  return cachedSupabaseQuery(
    cacheKey,
    async () => {
      const from = page * pageSize;
      const to = from + pageSize;

      try {
        let query = supabase
          .from('user_marketplace_items')
          .select(CLOSET_ITEM_COLUMNS)
          .eq('is_sold', false)
          .or('status.is.null,status.eq.active,status.eq.available,status.eq.pending')
          .order('created_at', { ascending: false })
          .range(from, to);

        if (options.subcategory && options.subcategory !== 'All') {
          query = query.eq('subcategory', options.subcategory);
        }
        if (options.localPickupOnly) {
          query = query.or('allow_local_pickup.eq.true,shipping_scope.eq.Local Pick-up Only');
        }
        if (options.freeShippingOnly) {
          query = query.eq('shipping_price', 0).neq('shipping_scope', 'Local Pick-up Only');
        }
        if (options.shipsOnly) {
          query = query.neq('shipping_scope', 'Local Pick-up Only');
        }
        if (options.city && options.city.trim()) {
          const sanitizedCity = options.city.trim().replace(/[%_,()]/g, '');
          if (sanitizedCity) {
            query = query.ilike('city', `%${sanitizedCity}%`);
          }
        }

        let { data, error } = await query;

        if (error) {
          // Fallback for older schemas missing newly added columns before migration runs
          let fallbackQuery = supabase
            .from('user_marketplace_items')
            .select(CLOSET_ITEM_CORE_COLUMNS)
            .eq('is_sold', false)
            .order('created_at', { ascending: false })
            .range(from, to);

          if (options.freeShippingOnly) {
            fallbackQuery = fallbackQuery.eq('shipping_price', 0).neq('shipping_scope', 'Local Pick-up Only');
          }
          if (options.shipsOnly) {
            fallbackQuery = fallbackQuery.neq('shipping_scope', 'Local Pick-up Only');
          }

          const fallbackRes = await fallbackQuery;
          data = fallbackRes.data as any;
          error = fallbackRes.error;
        }

        if (error || !Array.isArray(data)) {
          return { items: [], hasMore: false };
        }

        querySucceeded = true;
        const hasMore = data.length > pageSize;
        const mapped = data.slice(0, pageSize).map(mapClosetRow);
        return { items: mapped, hasMore };
      } catch (err) {
        console.error('Error fetching Scene Exchange closet items:', err);
        return { items: [], hasMore: false };
      }
    },
    45_000,
    () => querySucceeded
  );
}

/**
 * Compatibility wrapper for callers expecting an array of official shop merch items.
 * Uses explicit column projection and bounded page size (never select('*')).
 */
export async function fetchShopMerchItems(): Promise<ShopMerchItem[]> {
  const { items } = await fetchOfficialShopItems({ page: 0, pageSize: 30 });
  return items;
}

/**
 * Inserts a new merchandise item into Supabase `shop_merch` table and uploads its image to `shop-merch` bucket.
 */
export async function createShopMerchItem(
  item: Omit<ShopMerchItem, 'id' | 'created_at'> & { id?: string },
  userId: string = 'global_seller'
): Promise<ShopMerchItem> {
  const supabase = getSupabase();

  // Upload images to shop-merch bucket first
  const rawImages = (item.images && item.images.length > 0 ? item.images : [item.thumbnail])
    .filter(Boolean)
    .slice(0, 3);
  const uploadedImages: string[] = [];
  for (const img of rawImages) {
    if (img && img.startsWith('data:')) {
      const uploaded = await uploadMerchImageToBucket(img, userId);
      uploadedImages.push(uploaded);
    } else {
      uploadedImages.push(img);
    }
  }

  let thumbnailUrl = uploadedImages[0] || item.thumbnail;
  if (thumbnailUrl && thumbnailUrl.startsWith('data:')) {
    thumbnailUrl = await uploadMerchImageToBucket(thumbnailUrl, userId);
  }

  const newRecord: ShopMerchItem = {
    id: item.id || `merch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: item.name,
    price: item.price,
    category: item.category || 'OFFICIAL MERCH DROP',
    condition: item.condition || 'New',
    description: item.description || '',
    sizes: item.sizes || ['S', 'M', 'L', 'XL', '2XL'],
    thumbnail: thumbnailUrl,
    images: uploadedImages.length > 0 ? uploadedImages : [thumbnailUrl],
    stock: item.stock ?? 30,
    is_timed: !!item.is_timed,
    expires_at: item.expires_at,
    duration_hours: item.duration_hours,
    seller_id: userId,
    seller_name: item.seller_name || 'Nexus Merchant',
    band_id: item.band_id || undefined,
    band_name: item.band_name || undefined,
    inventory_id: item.inventory_id || undefined,
    allow_negotiation: item.allow_negotiation !== false,
    lane: 'official',
    sourceTable: 'shop_merch',
    sourceBadge: 'OFFICIAL',
    created_at: new Date().toISOString(),
  };

  if (!supabase) {
    console.warn('Supabase client unavailable, returning local record:', newRecord);
    return newRecord;
  }

  const basePayload: Record<string, any> = {
    id: newRecord.id,
    name: newRecord.name,
    price: newRecord.price,
    category: newRecord.category,
    condition: newRecord.condition,
    description: newRecord.description,
    sizes: newRecord.sizes,
    thumbnail: newRecord.thumbnail,
    images: newRecord.images,
    stock: newRecord.stock,
    is_timed: newRecord.is_timed,
    expires_at: newRecord.expires_at,
    duration_hours: newRecord.duration_hours,
    seller_id: newRecord.seller_id,
    seller_name: newRecord.seller_name,
    allow_negotiation: newRecord.allow_negotiation,
    created_at: newRecord.created_at,
  };

  const extendedPayload: Record<string, any> = {
    ...basePayload,
    ...(newRecord.band_id ? { band_id: newRecord.band_id } : {}),
    ...(newRecord.band_name ? { band_name: newRecord.band_name } : {}),
    ...(newRecord.inventory_id ? { inventory_id: newRecord.inventory_id } : {}),
  };

  try {
    let { data, error } = await supabase
      .from(TABLE_NAME)
      .insert([extendedPayload])
      .select('id')
      .single();

    // Retry with core columns if shop_merch schema lacks optional band_id/band_name/inventory_id columns
    if (error && (newRecord.band_id || newRecord.band_name || newRecord.inventory_id)) {
      const retryRes = await supabase
        .from(TABLE_NAME)
        .insert([basePayload])
        .select('id')
        .single();
      data = retryRes.data;
      error = retryRes.error;
    }

    if (error) {
      console.warn(`Insert into ${TABLE_NAME} failed (${error.message}). Attempting fallback table...`);
      await supabase.from('nexus_shop_items').insert([
        {
          id: newRecord.id,
          name: newRecord.name,
          price: newRecord.price,
          category: newRecord.category,
          condition: newRecord.condition,
          description: newRecord.description,
          seller: newRecord.seller_name,
          brand_name: newRecord.band_name || undefined,
          fallback_thumbnail: newRecord.thumbnail,
          created_at: newRecord.created_at,
        },
      ]);
    }

    if (data) {
      invalidateSupabaseQueryCache('shop:');
      return {
        ...newRecord,
        id: String(data.id || newRecord.id),
      };
    }
    invalidateSupabaseQueryCache('shop:');
  } catch (err) {
    console.error('Exception creating shop merch item in Supabase:', err);
  }

  return newRecord;
}
