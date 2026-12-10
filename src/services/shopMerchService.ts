import { getSupabase } from './clientService';
import { uploadBase64ToStorage } from './storageService';
import { hasAuthenticatedSupabaseSession } from '../lib/supabaseQueryCache';

export type ShopLane = 'official' | 'exchange';

export interface ShopMerchItem {
  id: string;
  name: string;
  price: number;
  category?: string;
  subcategory?: string;
  condition?: string;
  description?: string;
  sizes?: string[];
  size?: string;
  thumbnail: string;
  images?: string[];
  stock?: number;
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
  sourceTable?: 'shop_merch' | 'nexus_shop_items' | 'user_marketplace_items';
  sourceBadge?: 'OFFICIAL' | 'CLOSET / P2P';
  created_at?: string;
}

const TABLE_NAME = 'shop_merch';
const BUCKET_NAME = 'shop-merch';

const SHOP_MERCH_COLUMNS =
  'id, name, price, category, condition, description, sizes, thumbnail, images, stock, is_timed, expires_at, duration_hours, seller_id, seller_name, band_id, band_name, inventory_id, allow_negotiation, created_at';

const SHOP_MERCH_CORE_COLUMNS =
  'id, name, price, category, condition, description, sizes, thumbnail, images, stock, is_timed, expires_at, duration_hours, seller_id, seller_name, allow_negotiation, created_at';

const NEXUS_SHOP_COLUMNS =
  'id, name, price, category, condition, description, seller, seller_id, brand_name, band_name, fallback_thumbnail, thumbnail, images, sizes, stock, is_user_listed, status, created_at';

const NEXUS_SHOP_CORE_COLUMNS =
  'id, name, price, category, condition, description, seller, brand_name, fallback_thumbnail, created_at';

export const CLOSET_ITEM_COLUMNS =
  'id, seller_id, seller_name, seller_role, title, description, price, category, subcategory, condition, size, shipping_price, shipping_scope, city, state_province, allow_local_pickup, allow_offers, image_url, images, status, is_sold, created_at';

const CLOSET_ITEM_CORE_COLUMNS =
  'id, seller_id, title, description, price, category, condition, shipping_price, shipping_scope, image_url, is_sold, created_at';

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
 * Fetches verified Official Drops from `shop_merch` and `nexus_shop_items` (where is_user_listed !== true)
 * using explicit column projections and pagination.
 */
export async function fetchOfficialShopItems(
  options: PaginatedOfficialShopOptions = {}
): Promise<{ items: ShopMerchItem[]; hasMore: boolean }> {
  const supabase = getSupabase();
  if (!supabase) return { items: [], hasMore: false };

  const isAuthenticated = await hasAuthenticatedSupabaseSession(supabase);
  if (!isAuthenticated) {
    return { items: [], hasMore: false };
  }

  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.min(60, Math.max(1, options.pageSize ?? 24));
  const from = page * pageSize;
  const to = from + pageSize; // fetch +1 to detect hasMore

  const combined: ShopMerchItem[] = [];
  let hasMore = false;

  try {
    let merchRes: { data: any[] | null; error: any } = await supabase
      .from(TABLE_NAME)
      .select(SHOP_MERCH_COLUMNS)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (merchRes.error) {
      merchRes = await supabase
        .from(TABLE_NAME)
        .select(SHOP_MERCH_CORE_COLUMNS)
        .order('created_at', { ascending: false })
        .range(from, to);
    }

    if (!merchRes.error && Array.isArray(merchRes.data)) {
      if (merchRes.data.length > pageSize) hasMore = true;
      merchRes.data.slice(0, pageSize).forEach((row: any) => {
        combined.push(mapOfficialMerchRow(row, 'shop_merch'));
      });
    }
  } catch (err) {
    console.warn('Error fetching shop_merch items:', err);
  }

  try {
    let nexusRes: { data: any[] | null; error: any } = await supabase
      .from('nexus_shop_items')
      .select(NEXUS_SHOP_COLUMNS)
      .or('is_user_listed.is.null,is_user_listed.eq.false')
      .order('created_at', { ascending: false })
      .range(from, to);

    if (nexusRes.error) {
      nexusRes = await supabase
        .from('nexus_shop_items')
        .select(NEXUS_SHOP_CORE_COLUMNS)
        .order('created_at', { ascending: false })
        .range(from, to);
    }

    if (!nexusRes.error && Array.isArray(nexusRes.data)) {
      if (nexusRes.data.length > pageSize) hasMore = true;
      nexusRes.data.slice(0, pageSize).forEach((row: any) => {
        if (row.is_user_listed === true) return;
        combined.push(mapOfficialMerchRow(row, 'nexus_shop_items'));
      });
    }
  } catch (err) {
    console.warn('Error fetching nexus_shop_items:', err);
  }

  return { items: combined, hasMore };
}

/**
 * Fetches active peer-to-peer Scene Exchange listings from `public.user_marketplace_items`
 * using explicit column projections and pagination.
 */
export async function fetchSceneExchangeClosetItems(
  options: PaginatedClosetOptions = {}
): Promise<{ items: ShopMerchItem[]; hasMore: boolean }> {
  const supabase = getSupabase();
  if (!supabase) return { items: [], hasMore: false };

  const isAuthenticated = await hasAuthenticatedSupabaseSession(supabase);
  if (!isAuthenticated) {
    return { items: [], hasMore: false };
  }

  const page = Math.max(0, options.page ?? 0);
  const pageSize = Math.min(60, Math.max(1, options.pageSize ?? 24));
  const from = page * pageSize;
  const to = from + pageSize;

  try {
    let query = supabase
      .from('user_marketplace_items')
      .select(CLOSET_ITEM_COLUMNS)
      .eq('is_sold', false)
      .or('status.is.null,status.eq.active')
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
      const fallbackRes = await supabase
        .from('user_marketplace_items')
        .select(CLOSET_ITEM_CORE_COLUMNS)
        .eq('is_sold', false)
        .order('created_at', { ascending: false })
        .range(from, to);
      data = fallbackRes.data as any;
      error = fallbackRes.error;
    }

    if (error || !Array.isArray(data)) {
      return { items: [], hasMore: false };
    }

    const hasMore = data.length > pageSize;
    const mapped = data.slice(0, pageSize).map(mapClosetRow);
    return { items: mapped, hasMore };
  } catch (err) {
    console.error('Error fetching Scene Exchange closet items:', err);
    return { items: [], hasMore: false };
  }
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
      return {
        ...newRecord,
        id: String(data.id || newRecord.id),
      };
    }
  } catch (err) {
    console.error('Exception creating shop merch item in Supabase:', err);
  }

  return newRecord;
}
