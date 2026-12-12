import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingBag,
  X,
  Search,
  Plus,
  Minus,
  ShoppingCart,
  Heart,
  ShieldCheck,
  Truck,
  MessageSquare,
  Zap,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Play,
  Pause,
  Music,
  Clock,
  MapPin,
  ArrowUpDown,
  Repeat,
  Tag,
  Package,
  Handshake,
  Loader2,
  ClipboardCheck,
} from 'lucide-react';
import {
  fetchOfficialShopItems,
  fetchSceneExchangeClosetItems,
} from '../../services/shopMerchService';
import {
  getItemAvailableStock,
  findUpcomingShowsForBand,
  getWishlistIds,
  toggleWishlistItem,
  getListingStatus,
  setListingStatus,
  getListingOffersMap,
  submitListingOffer,
  isPhysicalMediaItem,
  resolveItemTracks,
  deduplicateStorefrontItems,
  FREE_SHIPPING_THRESHOLD_PER_BAND,
  type ListingOfferRecord,
} from '../../services/shopCommerceService';
import { AddMarketplaceItemModal, SCENE_EXCHANGE_SUBCATEGORIES } from '../profile/AddMarketplaceItemModal';
import { ShopOrdersConfirmationPanel } from './ShopOrdersConfirmationPanel';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode, getCurrencySymbol } from '../../utils/localePreferences';

type ChatType = any;
type ActiveShopLane = 'official' | 'exchange' | 'everything';
type FulfillmentPill = 'near_me' | 'ships_to_me' | 'free_shipping' | 'local_pickup';

interface StorefrontViewProps {
  activeTab: string;
  shopBrandFilter: string | null;
  setShopBrandFilter: (val: string | null) => void;
  portalRole?: string;
  shopSearchQuery?: string;
  setShopSearchQuery?: (val: string) => void;
  shopCategory?: string;
  setShopCategory?: (val: string) => void;
  shopItems?: any[];
  setShopItems?: React.Dispatch<React.SetStateAction<any[]>>;
  selectedMerch?: any;
  setSelectedMerch?: (item: any) => void;
  selectedMerchSize?: string;
  setSelectedMerchSize?: (val: string) => void;
  selectedMerchQty?: number;
  setSelectedMerchQty?: (val: number) => void;
  isCheckoutModalOpen?: boolean;
  setIsCheckoutModalOpen?: (val: boolean) => void;
  checkoutSuccess?: boolean;
  setCheckoutSuccess?: (val: boolean) => void;
  userProfile?: any;
  triggerNotification?: (msg: string) => void;
  getSupabase?: () => any;
  liveEvents?: any[];
  inAppSongsList?: any[];
  bands?: any[];
  feed?: any[];
  [key: string]: any;
}

export const getShopCategoryFallback = (item: any): string => {
  if (item?.fallbackThumbnail && !item.fallbackThumbnail.includes('cyjnpuneruonskfzpmqo')) {
    return item.fallbackThumbnail;
  }
  const cat = (item?.category || item?.subcategory || '').toLowerCase();
  const name = (item?.name || '').toLowerCase();

  if (
    cat.includes('gear') ||
    cat.includes('instrument') ||
    cat.includes('audio') ||
    cat.includes('backline') ||
    name.includes('amp') ||
    name.includes('guitar') ||
    name.includes('pedal') ||
    name.includes('head')
  ) {
    return 'https://images.unsplash.com/photo-1598514982205-f36b96d1e8d4?auto=format&fit=crop&q=80&w=600';
  }
  if (
    cat.includes('vinyl') ||
    cat.includes('media') ||
    cat.includes('cd') ||
    name.includes('lp') ||
    name.includes('album') ||
    name.includes('split')
  ) {
    return 'https://images.unsplash.com/photo-1539185441755-769473a23570?auto=format&fit=crop&q=80&w=600';
  }
  if (cat.includes('hoodie') || name.includes('hoodie') || name.includes('sweatshirt')) {
    return 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&q=80&w=600';
  }
  if (cat.includes('apparel') || cat.includes('merch') || name.includes('tee') || name.includes('shirt')) {
    return 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&q=80&w=600';
  }
  return 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&q=80&w=600';
};

function formatCountdownRemaining(expiresAt?: string, createdAt?: string, durationHours?: number): string | null {
  let targetMs: number | null = null;
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed)) targetMs = parsed;
  } else if (createdAt && durationHours) {
    const start = Date.parse(createdAt);
    if (Number.isFinite(start)) targetMs = start + durationHours * 3600 * 1000;
  }
  if (!targetMs) return null;
  const diff = targetMs - Date.now();
  if (diff <= 0) return 'Drop Ended';
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h left`;
  }
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function resolveCanonicalSubcategory(item: any): string {
  const explicit = String(item?.subcategory || '').trim();
  const known = SCENE_EXCHANGE_SUBCATEGORIES.find(
    (s) => s.toLowerCase() === explicit.toLowerCase()
  );
  if (known) return known;

  const hay = `${item?.subcategory || ''} ${item?.category || ''} ${item?.rawCategory || ''} ${item?.name || ''}`.toLowerCase();
  if (hay.includes('vinyl') || hay.includes('cd') || hay.includes('cassette') || hay.includes('media') || hay.includes(' lp') || hay.includes('digipak')) {
    return 'Vinyl & CDs';
  }
  if (hay.includes('guitar') || hay.includes('bass') || hay.includes('drum') || hay.includes('synth') || hay.includes('instrument')) {
    return 'Instruments';
  }
  if (hay.includes('mic') || hay.includes('mixer') || hay.includes('interface') || hay.includes('preamp') || hay.includes('audio') || hay.includes('monitor')) {
    return 'Pro Audio';
  }
  if (hay.includes('amp') || hay.includes('cab') || hay.includes('backline') || hay.includes('head') || hay.includes('stack') || hay.includes('pedal')) {
    return 'Backline';
  }
  if (hay.includes('light') || hay.includes('dmx') || hay.includes('stage') || hay.includes('strobe') || hay.includes('fog')) {
    return 'Lighting & Stage';
  }
  if (hay.includes('case') || hay.includes('rack') || hay.includes('cable') || hay.includes('xlr') || hay.includes('roadcase')) {
    return 'Cases & Cabling';
  }
  if (hay.includes('collectible') || hay.includes('poster') || hay.includes('patch') || hay.includes('pin') || hay.includes('zine') || hay.includes('signed')) {
    return 'Collectibles';
  }
  return 'Merch';
}

export const StorefrontView: React.FC<StorefrontViewProps> = (props) => {
  const {
    activeTab,
    shopBrandFilter,
    setShopBrandFilter,
    portalRole,
    shopSearchQuery = '',
    setShopSearchQuery = () => {},
    shopItems = [],
    userProfile,
    triggerNotification,
    addToCart = () => {},
    openCheckout = () => {},
    chats = [],
    setChats = () => {},
    allProfiles = [],
    liveEvents = [],
    inAppSongsList = [],
    bands = [],
    feed = [],
  } = props;

  const localePrefs = useLocalePreferences({ userProfile });

  // One Roof, Two Lanes switcher (Default: Official Drops)
  const [activeLane, setActiveLane] = useState<ActiveShopLane>('official');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [activeFulfillmentPills, setActiveFulfillmentPills] = useState<FulfillmentPill[]>([]);
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'price_asc' | 'price_desc' | 'urgency'>('featured');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [showWishlistOnly, setShowWishlistOnly] = useState<boolean>(false);
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => getWishlistIds());
  const [showOrdersPanel, setShowOrdersPanel] = useState<boolean>(false);
  const [isClosetModalOpen, setIsClosetModalOpen] = useState<boolean>(false);

  // Lazy-loaded paginated Supabase catalogs
  const [officialItems, setOfficialItems] = useState<any[]>([]);
  const [officialPage, setOfficialPage] = useState<number>(0);
  const [officialHasMore, setOfficialHasMore] = useState<boolean>(false);
  const [officialLoading, setOfficialLoading] = useState<boolean>(false);

  const [exchangeItems, setExchangeItems] = useState<any[]>([]);
  const [exchangePage, setExchangePage] = useState<number>(0);
  const [exchangeHasMore, setExchangeHasMore] = useState<boolean>(false);
  const [exchangeLoading, setExchangeLoading] = useState<boolean>(false);

  const [inventoryCatalogItems, setInventoryCatalogItems] = useState<any[]>([]);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const [storeVersion, setStoreVersion] = useState<number>(0);
  const [, setNowTick] = useState<number>(() => Date.now());
  const hasLoadedOnOpenRef = useRef<boolean>(false);

  // PDP Modal state
  const [selectedShopItem, setSelectedShopItem] = useState<any>(null);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [pdpQty, setPdpQty] = useState<number>(1);
  const [pdpImageIdx, setPdpImageIdx] = useState<number>(0);
  const [isImageZoomed, setIsImageZoomed] = useState<boolean>(false);
  const [showMakeOfferPanel, setShowMakeOfferPanel] = useState<boolean>(false);
  const [offerAmountInput, setOfferAmountInput] = useState<string>('');
  const [offerTradeInput, setOfferTradeInput] = useState<string>('');
  const [offerFulfillmentPref, setOfferFulfillmentPref] = useState<'protected_shipping' | 'local_meetup'>('protected_shipping');
  const [listingOffersMap, setListingOffersMap] = useState<Record<string, ListingOfferRecord[]>>(() => getListingOffersMap());

  // Audio preview state for physical media
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const [previewSecondsLeft, setPreviewSecondsLeft] = useState<number>(30);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthCtxRef = useRef<AudioContext | null>(null);
  const synthTimerRef = useRef<number | null>(null);

  const mapServiceOfficialItem = useCallback((m: any) => {
    const rawCat = String(m.category || '').toLowerCase();
    const nameLower = String(m.name || '').toLowerCase();
    const isPhysical =
      rawCat.includes('vinyl') ||
      rawCat.includes('cd') ||
      rawCat.includes('cassette') ||
      rawCat.includes('media') ||
      nameLower.includes('vinyl') ||
      nameLower.includes(' lp') ||
      nameLower.includes('cassette');
    return {
      ...m,
      id: String(m.id),
      name: m.name,
      price: Number(m.price) || 0,
      category: isPhysical ? 'media' : 'apparel',
      subcategory: resolveCanonicalSubcategory(m),
      rawCategory: m.category,
      condition: m.condition || 'New',
      description: m.description || '',
      sizes: Array.isArray(m.sizes) && m.sizes.length > 0 ? m.sizes : ['S', 'M', 'L', 'XL', '2XL'],
      thumbnail: m.thumbnail,
      images: Array.isArray(m.images) && m.images.length > 0 ? m.images : m.thumbnail ? [m.thumbnail] : [],
      stock: m.stock !== undefined ? Number(m.stock) : 25,
      isLimited: Boolean(m.is_timed || (m.stock !== undefined && Number(m.stock) <= 25)),
      seller: m.seller_name || m.band_name || 'Nexus Merchant',
      seller_name: m.seller_name || m.band_name || 'Nexus Merchant',
      brand: m.band_name || m.seller_name || 'Nexus Merchant',
      artist: m.band_name || m.seller_name || 'Nexus Merchant',
      bandName: m.band_name || m.seller_name || undefined,
      lane: 'official' as const,
      sourceBadge: 'OFFICIAL' as const,
      sourceTable: m.sourceTable || 'shop_merch',
      is_real_account: true,
    };
  }, []);

  const mapServiceClosetItem = useCallback((c: any) => {
    const locationLabel = [c.city, c.state_province].filter(Boolean).join(', ');
    return {
      ...c,
      id: String(c.id),
      marketplaceItemId: String(c.id),
      name: c.name || c.title || 'Closet Listing',
      price: Number(c.price) || 0,
      category: 'exchange',
      subcategory: resolveCanonicalSubcategory(c),
      condition: c.condition || 'Used (Good)',
      description: c.description || '',
      size: c.size || undefined,
      sizes: c.size ? [String(c.size)] : [],
      thumbnail: c.thumbnail || c.image_url,
      images: Array.isArray(c.images) && c.images.length > 0 ? c.images : c.thumbnail ? [c.thumbnail] : [],
      stock: c.is_sold || c.status === 'sold' ? 0 : 1,
      seller: c.seller_name || 'Scene Member',
      seller_name: c.seller_name || 'Scene Member',
      seller_id: c.seller_id || '',
      seller_role: c.seller_role || 'Fan',
      artist: c.seller_name || 'Scene Member',
      brand: c.seller_name || 'Scene Member',
      bandName: c.seller_name || 'Scene Member',
      location: locationLabel || 'Local',
      shipping_price: Number(c.shipping_price || 0),
      shipping_scope: c.shipping_scope || 'Ships Worldwide',
      allow_local_pickup: Boolean(c.allow_local_pickup || c.shipping_scope === 'Local Pick-up Only'),
      allow_offers: c.allow_offers !== false,
      allow_negotiation: c.allow_offers !== false,
      deliveryOption:
        c.shipping_scope === 'Local Pick-up Only'
          ? 'local_meetup'
          : c.allow_local_pickup
            ? 'both'
            : 'protected_shipping',
      lane: 'exchange' as const,
      sourceBadge: 'CLOSET / P2P' as const,
      sourceTable: 'user_marketplace_items' as const,
      is_real_account: true,
    };
  }, []);

  const loadLocalRealCatalog = useCallback(() => {
    const loaded: any[] = [];
    const seenIds = new Set<string>();

    try {
      const invStr = localStorage.getItem('nexus_master_inventory');
      if (invStr) {
        const inv = JSON.parse(invStr);
        if (Array.isArray(inv)) {
          inv.forEach((item: any) => {
            if (!(item.name || item.title)) return;
            const itemTypeStr = String(item.item_type || item.subcategory || item.type || item.category || '').toLowerCase();
            const isPhysical =
              itemTypeStr.includes('vinyl') ||
              itemTypeStr.includes('cd') ||
              itemTypeStr.includes('cassette') ||
              itemTypeStr.includes('media') ||
              itemTypeStr.includes('lp');
            const totalStock =
              item.stock !== undefined
                ? Number(item.stock)
                : item.table_stock !== undefined || item.van_stock !== undefined
                  ? Number(item.table_stock || 0) + Number(item.van_stock || 0)
                  : 25;
            const variantsList = Array.isArray(item.variants) ? item.variants : [];
            const sizes =
              variantsList.length > 0
                ? variantsList.map((v: any) => String(v.size || v.label || '').trim()).filter(Boolean)
                : isPhysical
                  ? ['Vinyl LP', 'CD', 'Cassette']
                  : ['S', 'M', 'L', 'XL', '2XL'];
            const variantStocks: Record<string, number> = {};
            variantsList.forEach((v: any) => {
              const k = String(v.size || v.label || '').trim();
              if (k) variantStocks[k] = Math.max(0, Number(v.stock) || 0);
            });

            const id = String(item.id || `inv_${(item.name || item.title).replace(/\s+/g, '_')}`);
            if (seenIds.has(id)) return;
            seenIds.add(id);

            loaded.push({
              id,
              name: item.name || item.title,
              price: Number(item.price) || 25,
              category: isPhysical ? 'media' : 'apparel',
              subcategory: isPhysical ? 'Vinyl & CDs' : 'Merch',
              description:
                item.description ||
                `Official ${item.format || item.item_type || 'merchandise'} direct from ${item.artist || item.band || 'Band'}.`,
              thumbnail: item.image || item.coverUrl || item.artwork_url || item.thumbnail || '',
              images: Array.isArray(item.images) && item.images.length > 0 ? item.images : item.image ? [item.image] : [],
              sizes,
              variants: variantsList,
              variantStocks: Object.keys(variantStocks).length > 0 ? variantStocks : undefined,
              stock: totalStock,
              isPreOrder: Boolean(item.isPreOrder || item.is_preorder),
              pressingInfo: item.pressingInfo || item.pressing_info || (isPhysical ? 'First Pressing · Includes Digital Download' : undefined),
              brand: item.artist || item.band || item.brand || 'Official Artist',
              artist: item.artist || item.band || '',
              seller: item.artist || item.band || 'Official Artist',
              bandName: item.artist || item.band || 'Official Artist',
              band_id: item.band_id || item.bandId || '',
              lane: 'official',
              sourceBadge: 'OFFICIAL',
              sourceTable: 'shop_merch',
              is_real_account: true,
              created_at: item.created_at || item.updated_at || new Date().toISOString(),
            });
          });
        }
      }
    } catch {
      // ignore
    }

    try {
      const relStr = localStorage.getItem('label_catalog_releases');
      if (relStr) {
        const relMap = JSON.parse(relStr);
        const allRel = Object.values(relMap || {}).flat() as any[];
        allRel.forEach((rel, idx) => {
          const id = String(rel.id || `rel_cat_${idx}_${(rel.title || '').replace(/\s+/g, '_')}`);
          if (seenIds.has(id) || !(rel.title || rel.name)) return;
          seenIds.add(id);
          loaded.push({
            id,
            name: rel.title || rel.name,
            price: Number(rel.price) || 24,
            category: 'media',
            subcategory: 'Vinyl & CDs',
            description: rel.description || `Official physical release by ${rel.artist || rel.band || 'Artist'}.`,
            thumbnail: rel.cover_url || rel.artwork_url || rel.coverUrl || rel.image || '',
            images: rel.cover_url ? [rel.cover_url] : [],
            sizes: [rel.format || 'Vinyl LP', 'CD Digipak'],
            stock: rel.stock !== undefined ? Number(rel.stock) : 30,
            tracks: Array.isArray(rel.tracks) ? rel.tracks : undefined,
            isPreOrder: Boolean(rel.isPreOrder),
            pressingInfo: rel.pressing || 'Official Catalog Pressing · Digital Download Included',
            brand: rel.artist || rel.band || 'Official Label',
            artist: rel.artist || rel.band || '',
            seller: rel.artist || rel.band || 'Official Label',
            bandName: rel.artist || rel.band || 'Official Label',
            band_id: rel.band_id || '',
            lane: 'official',
            sourceBadge: 'OFFICIAL',
            sourceTable: 'shop_merch',
            is_real_account: true,
            created_at: rel.release_date || new Date().toISOString(),
          });
        });
      }
    } catch {
      // ignore
    }

    (bands || []).forEach((b: any) => {
      if (!Array.isArray(b?.discography)) return;
      b.discography.forEach((rel: any, idx: number) => {
        const id = String(rel.id || `band_rel_${b.id || b.band_name}_${idx}`);
        if (seenIds.has(id) || !rel.title) return;
        const cover = rel.cover_url || rel.image_url || rel.coverUrl || '';
        if (!cover) return;
        seenIds.add(id);
        const bandTitle = b.band_name || b.name || 'Artist';
        loaded.push({
          id,
          name: `${bandTitle} — ${rel.title}`,
          price: Number(rel.price) || 22,
          category: 'media',
          subcategory: 'Vinyl & CDs',
          description: rel.description || `${rel.type || 'Release'} (${rel.year || 'Catalog'}) by ${bandTitle}. Includes instant digital unlock.`,
          thumbnail: cover,
          images: [cover],
          sizes: ['Vinyl LP', 'CD Digipak', 'Cassette'],
          stock: 25,
          tracks: Array.isArray(rel.tracks) ? rel.tracks : undefined,
          pressingInfo: `${rel.year || 'Official'} Catalog Edition · Includes Digital Copy`,
          brand: bandTitle,
          artist: bandTitle,
          seller: bandTitle,
          bandName: bandTitle,
          band_id: b.id || '',
          lane: 'official',
          sourceBadge: 'OFFICIAL',
          sourceTable: 'shop_merch',
          is_real_account: true,
        });
      });
    });

    setInventoryCatalogItems(loaded);
  }, [bands]);

  const loadOfficialPage = useCallback(
    async (pageNum: number, append: boolean) => {
      setOfficialLoading(true);
      try {
        const res = await fetchOfficialShopItems({ page: pageNum, pageSize: 24 });
        const mapped = res.items.map(mapServiceOfficialItem);
        setOfficialItems((prev) => (append ? deduplicateStorefrontItems([...prev, ...mapped]) : mapped));
        setOfficialHasMore(res.hasMore);
        setOfficialPage(pageNum);
      } catch {
        // non-blocking
      } finally {
        setOfficialLoading(false);
      }
    },
    [mapServiceOfficialItem]
  );

  const loadExchangePage = useCallback(
    async (pageNum: number, append: boolean) => {
      setExchangeLoading(true);
      try {
        const res = await fetchSceneExchangeClosetItems({ page: pageNum, pageSize: 24 });
        const mapped = res.items.map(mapServiceClosetItem);
        setExchangeItems((prev) => (append ? deduplicateStorefrontItems([...prev, ...mapped]) : mapped));
        setExchangeHasMore(res.hasMore);
        setExchangePage(pageNum);
      } catch {
        // non-blocking
      } finally {
        setExchangeLoading(false);
      }
    },
    [mapServiceClosetItem]
  );

  // Lazy load ONLY when Shop tab is opened
  useEffect(() => {
    if (activeTab !== 'shop') return;
    loadLocalRealCatalog();
    if (!hasLoadedOnOpenRef.current) {
      hasLoadedOnOpenRef.current = true;
      loadOfficialPage(0, false);
      loadExchangePage(0, false);
    }
  }, [activeTab, loadLocalRealCatalog, loadOfficialPage, loadExchangePage]);

  // Event listeners for live updates
  useEffect(() => {
    const onInvUpdate = () => {
      loadLocalRealCatalog();
      setStoreVersion((v) => v + 1);
    };
    const onMerchDropCreated = () => {
      loadLocalRealCatalog();
      if (activeTab === 'shop' || hasLoadedOnOpenRef.current) {
        loadOfficialPage(0, false);
      }
      setStoreVersion((v) => v + 1);
    };
    const onClosetUpdated = () => {
      if (activeTab === 'shop' || hasLoadedOnOpenRef.current) {
        loadExchangePage(0, false);
      }
      setStoreVersion((v) => v + 1);
    };
    const onWishlistUpdate = (e: any) => {
      setWishlistIds(Array.isArray(e?.detail) ? e.detail : getWishlistIds());
    };
    const onListingStatusUpdate = () => setStoreVersion((v) => v + 1);
    const onOffersUpdate = (e: any) => {
      setListingOffersMap(e?.detail || getListingOffersMap());
    };

    window.addEventListener('nexus_inventory_updated', onInvUpdate);
    window.addEventListener('nexus_shop_stock_updated', onInvUpdate);
    window.addEventListener('nexus_merch_drop_created', onMerchDropCreated);
    window.addEventListener('nexus_closet_updated', onClosetUpdated);
    window.addEventListener('nexus_wishlist_updated', onWishlistUpdate);
    window.addEventListener('nexus_listing_status_updated', onListingStatusUpdate);
    window.addEventListener('nexus_listing_offers_updated', onOffersUpdate);
    return () => {
      window.removeEventListener('nexus_inventory_updated', onInvUpdate);
      window.removeEventListener('nexus_shop_stock_updated', onInvUpdate);
      window.removeEventListener('nexus_merch_drop_created', onMerchDropCreated);
      window.removeEventListener('nexus_closet_updated', onClosetUpdated);
      window.removeEventListener('nexus_wishlist_updated', onWishlistUpdate);
      window.removeEventListener('nexus_listing_status_updated', onListingStatusUpdate);
      window.removeEventListener('nexus_listing_offers_updated', onOffersUpdate);
    };
  }, [activeTab, loadLocalRealCatalog, loadOfficialPage, loadExchangePage]);

  // 1-second tick for live drop countdowns when viewing shop
  useEffect(() => {
    if (activeTab !== 'shop') return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  // Extract feed-based merch_drop / gear / classifieds items
  const feedShopItems = useMemo(() => {
    const items: any[] = [];
    (feed || []).forEach((post: any) => {
      if (!post) return;
      if (post.type === 'merch_drop' && post.merchData) {
        const isPhysical = isPhysicalMediaItem(post.merchData);
        const creditedBand = post.merchData.bandName || post.merchData.band_name || '';
        items.push({
          id: post.merchData.dropId || `drop_${post.id}`,
          dropId: post.merchData.dropId || undefined,
          inventory_id: post.merchData.inventoryId || post.merchData.inventory_id || undefined,
          band_id: post.merchData.bandId || post.merchData.band_id || undefined,
          bandName: creditedBand || post.authorName || undefined,
          name: post.merchData.name || post.title || 'Merch Drop',
          price: Number(post.merchData.price) || 25,
          category: isPhysical ? 'media' : 'apparel',
          subcategory: isPhysical ? 'Vinyl & CDs' : 'Merch',
          description: post.merchData.description || post.content || post.message || 'Official merch drop.',
          thumbnail: post.merchData.thumbnail || post.image || '',
          images: post.merchData.images || (post.merchData.thumbnail ? [post.merchData.thumbnail] : []),
          sizes: post.merchData.sizes || ['S', 'M', 'L', 'XL'],
          stock: post.merchData.stock,
          is_timed: Boolean(post.merchData.isTimed || post.merchData.expiresAt),
          expires_at: post.merchData.expiresAt,
          brand: creditedBand || post.authorName || 'Artist Drop',
          artist: creditedBand || post.authorName || 'Artist Drop',
          seller: post.authorName || creditedBand || 'Artist Drop',
          seller_id: post.authorId,
          allow_negotiation: post.merchData.allowNegotiation !== false,
          lane: 'official',
          sourceBadge: 'OFFICIAL',
          sourceTable: 'shop_merch',
          is_real_account: true,
          created_at: post.timestamp || post.created_at,
        });
      } else if ((post.type === 'gear' || post.type === 'classifieds') && post.classifiedData) {
        items.push({
          id: post.classifiedData.listingId || `cf_${post.id}`,
          name: post.classifiedData.title || 'Scene Exchange Listing',
          price: Number(post.classifiedData.price) || 0,
          category: post.type,
          subcategory: resolveCanonicalSubcategory({
            name: post.classifiedData.title,
            category: post.type,
          }),
          condition: post.classifiedData.condition || 'Good',
          brand: post.classifiedData.brand || '',
          location: post.classifiedData.location || post.location || 'Local',
          description: post.classifiedData.description || post.content || post.message || '',
          thumbnail: post.classifiedData.image || post.image || '',
          images: post.images || (post.classifiedData.image ? [post.classifiedData.image] : []),
          seller: post.classifiedData.seller || post.authorName || 'Scene Member',
          seller_name: post.classifiedData.seller || post.authorName || 'Scene Member',
          seller_id: post.authorId,
          tradesWelcome: Boolean(post.classifiedData.tradesWelcome),
          allow_local_pickup:
            post.classifiedData.deliveryOption === 'local_meetup' ||
            post.classifiedData.deliveryOption === 'both',
          shipping_scope:
            post.classifiedData.deliveryOption === 'local_meetup'
              ? 'Local Pick-up Only'
              : 'Domestic Only',
          deliveryOption:
            post.classifiedData.deliveryOption === 'escrow_shipping'
              ? 'protected_shipping'
              : post.classifiedData.deliveryOption || 'both',
          lane: 'exchange',
          sourceBadge: 'CLOSET / P2P',
          sourceTable: 'nexus_shop_items',
          is_real_account: true,
          created_at: post.timestamp || post.created_at,
        });
      }
    });
    return items;
  }, [feed]);

  const officialLaneCatalog = useMemo(() => {
    const feedOfficial = feedShopItems.filter((i) => i.lane === 'official');
    const propOfficial = (shopItems || [])
      .filter((i) => i && i.is_real_account !== false && i.lane !== 'exchange' && i.sourceTable !== 'user_marketplace_items')
      .map((i) => ({
        ...i,
        lane: 'official',
        sourceBadge: 'OFFICIAL',
        subcategory: resolveCanonicalSubcategory(i),
      }));
    return deduplicateStorefrontItems([
      ...officialItems,
      ...inventoryCatalogItems,
      ...feedOfficial,
      ...propOfficial,
    ]);
  }, [officialItems, inventoryCatalogItems, feedShopItems, shopItems]);

  const exchangeLaneCatalog = useMemo(() => {
    const feedExchange = feedShopItems.filter((i) => i.lane === 'exchange');
    return deduplicateStorefrontItems([...exchangeItems, ...feedExchange]);
  }, [exchangeItems, feedShopItems]);

  const combinedCatalog = useMemo(() => {
    if (activeLane === 'official') return officialLaneCatalog;
    if (activeLane === 'exchange') return exchangeLaneCatalog;
    return deduplicateStorefrontItems([...officialLaneCatalog, ...exchangeLaneCatalog]);
  }, [activeLane, officialLaneCatalog, exchangeLaneCatalog]);

  // Derive user city + upcoming tour stop cities for "Near Me / Tour Stop" pill
  const nearMeCityTokens = useMemo(() => {
    const tokens = new Set<string>();
    const addToken = (val?: string) => {
      if (!val) return;
      String(val)
        .split(/[,/|]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 2)
        .forEach((t) => tokens.add(t));
    };
    addToken(userProfile?.city);
    addToken(userProfile?.state_province || userProfile?.state);
    addToken(userProfile?.location);
    (liveEvents || []).forEach((ev: any) => {
      addToken(ev?.city);
      addToken(ev?.state || ev?.state_province);
      addToken(ev?.location);
    });
    return Array.from(tokens);
  }, [userProfile, liveEvents]);

  const toggleFulfillmentPill = (pill: FulfillmentPill) => {
    setActiveFulfillmentPills((prev) =>
      prev.includes(pill) ? prev.filter((p) => p !== pill) : [...prev, pill]
    );
  };

  // Filtered & sorted unified items
  const filteredItems = useMemo(() => {
    const q = (shopSearchQuery || '').trim().toLowerCase();
    const list = combinedCatalog.filter((item) => {
      if (item.hidden) return false;
      if (showWishlistOnly && !wishlistIds.includes(String(item.id))) return false;

      if (selectedSubcategory !== 'All') {
        const sub = resolveCanonicalSubcategory(item);
        if (sub !== selectedSubcategory) return false;
      }

      if (sizeFilter !== 'all') {
        const sizesArr: string[] = Array.isArray(item.sizes)
          ? item.sizes.map((s: any) => String(s).toLowerCase())
          : item.size
            ? [String(item.size).toLowerCase()]
            : [];
        const haySize = `${sizesArr.join(' ')} ${item.subcategory || ''}`.toLowerCase();
        if (!haySize.includes(sizeFilter.toLowerCase())) return false;
      }

      if (shopBrandFilter) {
        const bf = shopBrandFilter.toLowerCase().trim();
        const hayBrand = `${item.artist || ''} ${item.bandName || ''} ${item.brand || ''} ${item.seller || ''} ${item.name || ''}`.toLowerCase();
        if (!hayBrand.includes(bf)) return false;
      }

      if (q) {
        const hay = `${item.name || ''} ${item.description || ''} ${item.brand || ''} ${item.artist || ''} ${item.seller || ''} ${item.subcategory || ''} ${item.city || ''} ${item.state_province || ''} ${item.location || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      // Fulfillment pills
      if (activeFulfillmentPills.includes('near_me')) {
        const itemLoc = `${item.city || ''} ${item.state_province || ''} ${item.location || ''}`.toLowerCase();
        const hasTourBooth =
          item.lane === 'official' &&
          findUpcomingShowsForBand(item.artist || item.bandName || item.seller, liveEvents).length > 0;
        const matchesCity =
          nearMeCityTokens.length > 0 &&
          nearMeCityTokens.some((tok) => itemLoc.includes(tok));
        if (!matchesCity && !hasTourBooth) return false;
      }

      if (activeFulfillmentPills.includes('ships_to_me')) {
        if (item.shipping_scope === 'Local Pick-up Only' || item.deliveryOption === 'local_meetup') {
          return false;
        }
      }

      if (activeFulfillmentPills.includes('free_shipping')) {
        const isLocalOnly =
          item.shipping_scope === 'Local Pick-up Only' || item.deliveryOption === 'local_meetup';
        if (isLocalOnly) return false;
        if (item.sourceTable === 'user_marketplace_items') {
          if (Number(item.shipping_price || 0) > 0) return false;
        } else if (Number(item.price || 0) < FREE_SHIPPING_THRESHOLD_PER_BAND) {
          return false;
        }
      }

      if (activeFulfillmentPills.includes('local_pickup')) {
        const supportsPickup =
          Boolean(item.allow_local_pickup) ||
          item.shipping_scope === 'Local Pick-up Only' ||
          item.deliveryOption === 'local_meetup' ||
          item.deliveryOption === 'both' ||
          (item.lane === 'official' &&
            findUpcomingShowsForBand(item.artist || item.bandName || item.seller, liveEvents).length > 0);
        if (!supportsPickup) return false;
      }

      return true;
    });

    const sorted = [...list];
    if (sortBy === 'price_asc') {
      sorted.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    } else if (sortBy === 'newest') {
      sorted.sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''));
    } else if (sortBy === 'urgency') {
      sorted.sort((a, b) => {
        const sa = getItemAvailableStock(a).totalStock ?? 999;
        const sb = getItemAvailableStock(b).totalStock ?? 999;
        return sa - sb;
      });
    }
    return sorted;
  }, [
    combinedCatalog,
    showWishlistOnly,
    wishlistIds,
    selectedSubcategory,
    sizeFilter,
    shopBrandFilter,
    shopSearchQuery,
    activeFulfillmentPills,
    nearMeCityTokens,
    liveEvents,
    sortBy,
    storeVersion,
  ]);

  const stopAudioPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (synthCtxRef.current) {
      synthCtxRef.current.close().catch(() => {});
      synthCtxRef.current = null;
    }
    if (synthTimerRef.current) {
      window.clearInterval(synthTimerRef.current);
      synthTimerRef.current = null;
    }
    setPreviewTrackId(null);
    setPreviewSecondsLeft(30);
  }, []);

  useEffect(() => {
    if (!selectedShopItem) {
      stopAudioPreview();
      setIsImageZoomed(false);
      setShowMakeOfferPanel(false);
      setPdpImageIdx(0);
      setPdpQty(1);
    }
  }, [selectedShopItem, stopAudioPreview]);

  const handleToggleTrackPreview = (track: { id: string; title: string; audioUrl?: string }) => {
    if (previewTrackId === track.id) {
      stopAudioPreview();
      return;
    }
    stopAudioPreview();
    setPreviewTrackId(track.id);
    setPreviewSecondsLeft(30);

    if (track.audioUrl) {
      const audio = new Audio(track.audioUrl);
      audioRef.current = audio;
      audio.volume = 0.7;
      audio.play().catch(() => {});
    }

    synthTimerRef.current = window.setInterval(() => {
      setPreviewSecondsLeft((prev) => {
        if (prev <= 1) {
          stopAudioPreview();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const openProductModal = (item: any) => {
    setSelectedShopItem(item);
    setPdpImageIdx(0);
    setIsImageZoomed(false);
    setShowMakeOfferPanel(false);
    setOfferAmountInput(item.price ? String(Math.max(1, Math.round(Number(item.price) * 0.85))) : '');
    setOfferTradeInput('');
    setPdpQty(1);
    if (Array.isArray(item.sizes) && item.sizes.length > 0) {
      const firstAvailable = item.sizes.find((sz: string) => !getItemAvailableStock(item, sz).isVariantSoldOut);
      setSelectedSize(firstAvailable || item.sizes[0]);
    } else if (item.size) {
      setSelectedSize(String(item.size));
    } else {
      setSelectedSize('');
    }
  };

  const isSellerVerified = (sellerName?: string, sellerId?: string): boolean => {
    const cleanName = String(sellerName || '').toLowerCase().trim();
    if (!cleanName && !sellerId) return false;
    const inProfiles = (allProfiles || []).some(
      (p: any) =>
        (sellerId && p.id === sellerId) ||
        (cleanName &&
          (String(p.full_name || '').toLowerCase() === cleanName ||
            String(p.console_handle || '').toLowerCase() === cleanName ||
            String(p.username || '').toLowerCase() === cleanName))
    );
    const inBands = (bands || []).some(
      (b: any) =>
        (sellerId && b.id === sellerId) ||
        (cleanName && String(b.band_name || b.name || '').toLowerCase() === cleanName)
    );
    return inProfiles || inBands;
  };

  const openChatWithUser = (recipientName: string, roleLabel: string, initialMsg: string) => {
    const matchedProf = (allProfiles || []).find(
      (p: any) =>
        (p.full_name && p.full_name.toLowerCase() === recipientName.toLowerCase()) ||
        (p.console_handle && p.console_handle.toLowerCase() === recipientName.toLowerCase()) ||
        (p.email && p.email.toLowerCase().includes(recipientName.toLowerCase()))
    );
    const recipientId = matchedProf?.email
      ? matchedProf.email.toLowerCase().trim()
      : recipientName.toLowerCase().replace(/\s+/g, '_');

    const existingChat = (chats || []).find((c: any) => c.id === recipientId);
    if (!existingChat) {
      const newChat: ChatType = {
        id: recipientId,
        name: recipientName,
        avatar: matchedProf?.avatar_url || '',
        role: roleLabel,
        roleBadge: roleLabel.toUpperCase(),
        roleColor: 'text-purple-400 bg-purple-950/20 border-purple-900/40',
        online: true,
        unread: 0,
        messages: [
          {
            id: `msg_${Date.now()}_init`,
            sender: 'them',
            text: initialMsg,
            time: 'Just now',
          },
        ],
      };
      setChats((prev: any[]) => [newChat, ...prev]);
    }
    window.dispatchEvent(
      new CustomEvent('nexus_open_chat', {
        detail: {
          profile_id: recipientId,
          name: recipientName,
          username: recipientName,
          avatar_url: matchedProf?.avatar_url,
        },
      })
    );
    window.dispatchEvent(
      new CustomEvent('nexus_open_chat_thread', {
        detail: {
          profile_id: recipientId,
          name: recipientName,
          username: recipientName,
          avatar_url: matchedProf?.avatar_url,
        },
      })
    );
  };

  const buildCheckoutPayload = (item: any, chosenSize?: string, qty: number = 1) => {
    const isCloset = item?.sourceTable === 'user_marketplace_items';
    return {
      ...item,
      id: item.id,
      marketplaceItemId: isCloset ? item.marketplaceItemId || item.id : undefined,
      sourceTable: item.sourceTable,
      size: chosenSize || item.size || undefined,
      quantity: isCloset ? 1 : qty,
      sizes: Array.isArray(item.sizes) && item.sizes.length > 0 ? item.sizes : chosenSize ? [chosenSize] : [],
      sellerId: item.seller_id || item.sellerId || item.band_id || item.bandId || '',
      sellerName: item.seller_name || item.seller || item.bandName || item.artist || item.brand || 'Merchant',
      bandName: item.bandName || item.artist || item.seller_name || item.seller || item.brand || 'Merchant',
      shippingPrice: isCloset ? Number(item.shipping_price || 0) : undefined,
      shippingScope: isCloset ? item.shipping_scope : undefined,
      allowLocalPickup: Boolean(item.allow_local_pickup),
      inventory_id: item.inventory_id || item.inventoryId,
      band_id: item.band_id || item.bandId,
    };
  };

  if (activeTab !== 'shop') return null;

  const isLoadingActiveLane =
    (activeLane === 'official' && officialLoading && officialLaneCatalog.length === 0) ||
    (activeLane === 'exchange' && exchangeLoading && exchangeLaneCatalog.length === 0) ||
    (activeLane === 'everything' && officialLoading && exchangeLoading && combinedCatalog.length === 0);

  const canLoadMore =
    (activeLane === 'official' && officialHasMore) ||
    (activeLane === 'exchange' && exchangeHasMore) ||
    (activeLane === 'everything' && (officialHasMore || exchangeHasMore));

  // Modal derived fields
  const modalGalleryImages = selectedShopItem
    ? Array.from(
        new Set(
          [
            selectedShopItem.thumbnail,
            selectedShopItem.image,
            ...(Array.isArray(selectedShopItem.images) ? selectedShopItem.images : []),
          ].filter((u) => typeof u === 'string' && u.trim().length > 0)
        )
      )
    : [];
  const activeModalImage =
    modalGalleryImages[pdpImageIdx] ||
    (selectedShopItem ? getShopCategoryFallback(selectedShopItem) : '');
  const modalStockInfo = selectedShopItem
    ? getItemAvailableStock(selectedShopItem, selectedSize || undefined)
    : { isUnlimited: true, totalStock: null, variantStock: null, isSoldOut: false, isVariantSoldOut: false };
  const modalIsCloset = selectedShopItem?.sourceTable === 'user_marketplace_items';
  const modalIsExchange = selectedShopItem?.lane === 'exchange' || modalIsCloset;
  const modalUpcomingShows =
    selectedShopItem && !modalIsExchange
      ? findUpcomingShowsForBand(
          selectedShopItem.artist || selectedShopItem.bandName || selectedShopItem.brand || selectedShopItem.seller,
          liveEvents
        )
      : [];
  const modalIsMedia = selectedShopItem ? isPhysicalMediaItem(selectedShopItem) : false;
  const modalTracks =
    selectedShopItem && modalIsMedia ? resolveItemTracks(selectedShopItem, inAppSongsList, bands) : [];
  const modalListingStatus = selectedShopItem
    ? selectedShopItem.is_sold || selectedShopItem.status === 'sold'
      ? 'sold'
      : getListingStatus(selectedShopItem.id)
    : 'available';
  const currentUserHandle = String(
    userProfile?.full_name || userProfile?.console_handle || userProfile?.name || userProfile?.username || ''
  )
    .toLowerCase()
    .trim();
  const isModalOwner = Boolean(
    selectedShopItem &&
      ((userProfile?.id && selectedShopItem.seller_id === userProfile.id) ||
        (currentUserHandle &&
          String(selectedShopItem.seller || selectedShopItem.seller_name || '')
            .toLowerCase()
            .trim() === currentUserHandle))
  );

  return (
    <>
      <div className="max-w-6xl mx-auto px-4 py-6 pb-24">
        {/* Brutalist Industrial Storefront Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 mb-5 border-b border-zinc-800/80">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#00ffcc]">
              One Roof, Two Lanes · Protected Payout (92.23% Net)
            </p>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 flex items-center gap-2.5">
              <ShoppingBag className="w-6 h-6 text-[#A855F7]" />
              <span>NEXUS SHOP &amp; SCENE EXCHANGE</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              Verified Band/Label Drops alongside peer-to-peer Fan &amp; Crew Closet listings.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsClosetModalOpen(true)}
              className="px-3.5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border border-purple-400/30 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#00ffcc]" />
              <span>+ List in Closet</span>
            </button>

            <button
              type="button"
              onClick={() => setShowOrdersPanel((prev) => !prev)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer font-mono ${
                showOrdersPanel
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc]'
                  : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>My Orders</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWishlistOnly((prev) => !prev)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer font-mono tabular-nums ${
                showWishlistOnly
                  ? 'bg-[#E11D48]/20 border-[#E11D48]/60 text-rose-300'
                  : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${showWishlistOnly ? 'fill-[#E11D48] text-[#E11D48]' : ''}`} />
              <span>Saved ({wishlistIds.length})</span>
            </button>
          </div>
        </div>

        {/* Two-Sided Buyer & Seller Delivery Confirmation Panel */}
        <ShopOrdersConfirmationPanel
          isOpen={showOrdersPanel}
          onClose={() => setShowOrdersPanel(false)}
          triggerNotification={triggerNotification}
        />

        {/* Top Lane Switcher: Official Drops | Scene Exchange (Closet & Gear) | Everything */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 bg-[#09090b] border border-zinc-800 rounded-2xl mb-5">
          <button
            type="button"
            onClick={() => setActiveLane('official')}
            className={`px-4 py-3 rounded-xl text-left transition-all cursor-pointer border ${
              activeLane === 'official'
                ? 'bg-[#18181b] border-[#00ffcc]/60 text-white shadow-lg'
                : 'bg-transparent border-transparent text-zinc-400 hover:text-white hover:bg-[#121216]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider">Official Drops</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/30">
                {officialLaneCatalog.length}
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">
              Verified Band, Label &amp; Promoter Releases
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveLane('exchange')}
            className={`px-4 py-3 rounded-xl text-left transition-all cursor-pointer border ${
              activeLane === 'exchange'
                ? 'bg-[#18181b] border-[#A855F7]/70 text-white shadow-lg'
                : 'bg-transparent border-transparent text-zinc-400 hover:text-white hover:bg-[#121216]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider">
                Scene Exchange (Closet &amp; Gear)
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-[#A855F7] border border-[#A855F7]/40">
                {exchangeLaneCatalog.length}
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">
              Peer-to-Peer Fan &amp; Crew Closet Listings
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveLane('everything')}
            className={`px-4 py-3 rounded-xl text-left transition-all cursor-pointer border ${
              activeLane === 'everything'
                ? 'bg-[#18181b] border-[#E11D48]/60 text-white shadow-lg'
                : 'bg-transparent border-transparent text-zinc-400 hover:text-white hover:bg-[#121216]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider">Everything</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#E11D48]/15 text-rose-300 border border-[#E11D48]/40">
                {officialLaneCatalog.length + exchangeLaneCatalog.length}
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">
              Unified Global Shop &amp; Exchange Catalog
            </p>
          </button>
        </div>

        {/* Dedicated Artist / Brand Filter Banner */}
        {shopBrandFilter && (
          <div className="w-full bg-[#121216] border border-zinc-800 rounded-2xl p-4 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[#A855F7]">
                Active Storefront Filter
              </div>
              <h2 className="text-lg font-black uppercase tracking-tight text-white mt-0.5">
                {shopBrandFilter}
              </h2>
            </div>
            {portalRole !== 'label' && (
              <button
                type="button"
                onClick={() => setShopBrandFilter(null)}
                className="self-start sm:self-auto px-3.5 py-2 bg-[#18181b] hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Show All Sellers
              </button>
            )}
          </div>
        )}

        {/* Unified Search, Sort & Size Toolbar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 mb-3.5">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={shopSearchQuery}
              onChange={(e) => setShopSearchQuery(e.target.value)}
              placeholder="Search drops, vinyl, amps, pedals, city, or seller..."
              className="w-full bg-[#121216] border border-zinc-800 focus:border-[#A855F7] rounded-xl pl-10 pr-9 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none transition-colors"
            />
            {shopSearchQuery && (
              <button
                type="button"
                onClick={() => setShopSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="md:col-span-3 flex items-center gap-2 bg-[#121216] border border-zinc-800 rounded-xl px-3">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full bg-transparent py-2.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
              aria-label="Sort products"
            >
              <option value="featured" className="bg-[#09090b]">Sort: Featured</option>
              <option value="newest" className="bg-[#09090b]">Sort: Newest</option>
              <option value="price_asc" className="bg-[#09090b]">Price: Low to High</option>
              <option value="price_desc" className="bg-[#09090b]">Price: High to Low</option>
              <option value="urgency" className="bg-[#09090b]">Low Stock First</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sizeFilter}
              onChange={(e) => setSizeFilter(e.target.value)}
              className="w-full bg-[#121216] border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
              aria-label="Filter by size or format"
            >
              <option value="all" className="bg-[#09090b]">All Sizes / Formats</option>
              <option value="S" className="bg-[#09090b]">Size S</option>
              <option value="M" className="bg-[#09090b]">Size M</option>
              <option value="L" className="bg-[#09090b]">Size L</option>
              <option value="XL" className="bg-[#09090b]">Size XL</option>
              <option value="2XL" className="bg-[#09090b]">Size 2XL</option>
              <option value="Vinyl" className="bg-[#09090b]">Vinyl LP</option>
              <option value="CD" className="bg-[#09090b]">CD Digipak</option>
              <option value="Cassette" className="bg-[#09090b]">Cassette</option>
            </select>
          </div>
        </div>

        {/* Sub-Category Filter Strip */}
        <div className="flex gap-1.5 mb-2.5 overflow-x-auto pb-1 no-scrollbar">
          {(['All', ...SCENE_EXCHANGE_SUBCATEGORIES] as const).map((sub) => (
            <button
              type="button"
              key={`subcat-${sub}`}
              onClick={() => setSelectedSubcategory(sub)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wide border transition-colors shrink-0 cursor-pointer ${
                selectedSubcategory === sub
                  ? 'bg-purple-600 text-white border-[#A855F7]'
                  : 'bg-[#121216] text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>

        {/* Fulfillment Filter Strip */}
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
            Fulfillment:
          </span>
          {(
            [
              { id: 'near_me', label: 'Near Me / Tour Stop', icon: MapPin },
              { id: 'ships_to_me', label: 'Ships to Me', icon: Truck },
              { id: 'free_shipping', label: 'Free Shipping', icon: ShieldCheck },
              { id: 'local_pickup', label: 'Local Pickup', icon: Handshake },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeFulfillmentPills.includes(id);
            return (
              <button
                key={`fulfill-${id}`}
                type="button"
                onClick={() => toggleFulfillmentPill(id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/60'
                    : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
              </button>
            );
          })}

          {(selectedSubcategory !== 'All' ||
            activeFulfillmentPills.length > 0 ||
            sizeFilter !== 'all' ||
            shopSearchQuery ||
            showWishlistOnly ||
            shopBrandFilter) && (
            <button
              type="button"
              onClick={() => {
                setSelectedSubcategory('All');
                setActiveFulfillmentPills([]);
                setSizeFilter('all');
                setShopSearchQuery('');
                setShowWishlistOnly(false);
                setShopBrandFilter(null);
              }}
              className="ml-auto text-xs font-mono text-[#E11D48] hover:text-rose-300 font-bold cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>

        {/* Listing Grid */}
        {isLoadingActiveLane ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 bg-[#121216] border border-zinc-800 rounded-2xl">
            <Loader2 className="w-6 h-6 text-[#A855F7] animate-spin" />
            <span className="text-xs font-mono uppercase tracking-widest text-zinc-400">
              Loading Live Catalog...
            </span>
          </div>
        ) : filteredItems.length > 0 ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 mb-6 items-stretch">
              {filteredItems.map((item, itmIdx) => {
                const idStr = String(item.id || itmIdx);
                const isCloset = item.sourceTable === 'user_marketplace_items' || item.lane === 'exchange';
                const stockInfo = getItemAvailableStock(item);
                const isSoldOut = stockInfo.isSoldOut || Boolean(item.is_sold) || item.status === 'sold';
                const isSaved = wishlistIds.includes(idStr);
                const countdown = item.is_timed
                  ? formatCountdownRemaining(item.expires_at, item.created_at, item.duration_hours)
                  : null;
                const sellerLabel =
                  item.seller_name || item.artist || item.bandName || item.brand || item.seller || 'Nexus';
                const subLabel = resolveCanonicalSubcategory(item);
                const hasFailed = Boolean(brokenImageIds[idStr]);
                const imgSrc = item.thumbnail || item.image || getShopCategoryFallback(item);
                const locationText =
                  [item.city, item.state_province].filter(Boolean).join(', ') ||
                  (item.location && item.location !== 'Local' ? item.location : '');
                const shippingNum = Number(item.shipping_price || 0);
                const isLocalOnly = item.shipping_scope === 'Local Pick-up Only';

                return (
                  <div
                    key={`shop-card-${idStr}-${itmIdx}`}
                    onClick={() => openProductModal(item)}
                    className="bg-[#18181b] border border-zinc-800 hover:border-[#A855F7]/60 rounded-xl overflow-hidden transition-colors flex flex-col h-full cursor-pointer group"
                  >
                    {/* Image Frame */}
                    <div className="relative aspect-square bg-[#09090b] overflow-hidden flex items-center justify-center">
                      {!hasFailed && imgSrc ? (
                        <img
                          src={imgSrc}
                          onError={() => setBrokenImageIds((prev) => ({ ...prev, [idStr]: true }))}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-contain p-3 transition-transform duration-300 group-hover:scale-105 ${
                            isSoldOut ? 'opacity-40 grayscale' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-[#09090b] text-zinc-600">
                          <Package className="w-8 h-8 mb-1.5" />
                          <span className="text-[10px] font-mono uppercase">{subLabel}</span>
                        </div>
                      )}

                      {/* Lane Badge: OFFICIAL vs CLOSET / P2P */}
                      <span
                        className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[9px] font-mono font-black uppercase tracking-wider border ${
                          isCloset
                            ? 'bg-purple-950/90 text-purple-200 border-[#A855F7]/60'
                            : 'bg-[#09090b]/90 text-[#00ffcc] border-[#00ffcc]/50'
                        }`}
                      >
                        {isCloset ? 'CLOSET / P2P' : 'OFFICIAL'}
                      </span>

                      {/* Wishlist Button */}
                      <button
                        type="button"
                        aria-label={isSaved ? 'Remove from saved' : 'Save item'}
                        onClick={(e) => {
                          e.stopPropagation();
                          const res = toggleWishlistItem(idStr);
                          setWishlistIds(res.ids);
                          triggerNotification?.(res.added ? `Saved "${item.name}"` : 'Removed from Saved');
                        }}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/80 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-[#E11D48] transition-colors cursor-pointer z-10"
                      >
                        <Heart className={`w-4 h-4 ${isSaved ? 'fill-[#E11D48] text-[#E11D48]' : ''}`} />
                      </button>

                      {isSoldOut && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55 pointer-events-none">
                          <span className="px-3 py-1 bg-[#09090b] border border-[#E11D48]/60 text-xs font-mono font-black uppercase tracking-wider text-[#E11D48] rounded">
                            Sold Out
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Card Details */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 border-t border-zinc-800/80">
                      <div>
                        <div className="text-[10px] font-mono text-zinc-400 truncate">
                          <span>{subLabel}</span>
                          <span className="mx-1.5 text-zinc-600">·</span>
                          <span>{sellerLabel}</span>
                        </div>
                        <h3 className="text-sm font-bold text-white mt-1 leading-snug line-clamp-2 group-hover:text-[#00ffcc] transition-colors">
                          {item.name}
                        </h3>

                        {isCloset && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-zinc-400">
                            {item.condition && <span className="text-zinc-300">{item.condition}</span>}
                            {locationText && (
                              <span className="inline-flex items-center gap-0.5 text-zinc-400">
                                <MapPin className="w-2.5 h-2.5 text-[#A855F7]" />
                                {locationText}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1 pt-1 border-t border-zinc-800/60 font-mono tabular-nums">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-black text-[#00ffcc]">
                            {formatCurrency(Number(item.price || 0), normalizeCurrencyCode(item.currency || localePrefs.currency))}
                          </span>
                          <span className="text-[10px] truncate text-zinc-400">
                            {isCloset ? (
                              isLocalOnly ? (
                                <span className="text-purple-300">Local Pickup</span>
                              ) : shippingNum > 0 ? (
                                `+${formatCurrency(shippingNum, normalizeCurrencyCode(item.currency || localePrefs.currency))} ship`
                              ) : (
                                <span className="text-emerald-400">Free Ship</span>
                              )
                            ) : countdown ? (
                              <span className="text-amber-400">{countdown}</span>
                            ) : item.isPreOrder ? (
                              <span className="text-sky-400">Pre-Order</span>
                            ) : isPhysicalMediaItem(item) ? (
                              <span className="text-zinc-400">+ Digital</span>
                            ) : null}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Paginated Server Load More */}
            {canLoadMore && (
              <div className="flex justify-center mb-8">
                <button
                  type="button"
                  disabled={officialLoading || exchangeLoading}
                  onClick={() => {
                    if ((activeLane === 'official' || activeLane === 'everything') && officialHasMore) {
                      loadOfficialPage(officialPage + 1, true);
                    }
                    if ((activeLane === 'exchange' || activeLane === 'everything') && exchangeHasMore) {
                      loadExchangePage(exchangePage + 1, true);
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-xs font-mono font-bold uppercase tracking-wider text-white flex items-center gap-2 cursor-pointer"
                >
                  {(officialLoading || exchangeLoading) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Load More Listings
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-14 px-6 bg-[#121216] border border-zinc-800 rounded-2xl my-6 max-w-xl mx-auto space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#18181b] border border-zinc-800 flex items-center justify-center mx-auto text-[#A855F7]">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <h3 className="text-base font-black text-white uppercase tracking-wide">
              {activeLane === 'exchange'
                ? 'No Scene Exchange Listings Match'
                : 'No Live Listings Match Your Filters'}
            </h3>
            <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
              {activeLane === 'exchange'
                ? 'List vintage shirts, vinyl, pedals, or pro audio directly from your Closet to populate the Scene Exchange.'
                : 'Publish official drops from Band Distro / Inventory, switch to Scene Exchange, or list an item from your Closet.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsClosetModalOpen(true)}
                className="px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#00ffcc]" /> + List in Closet
              </button>
              {activeLane !== 'everything' && (
                <button
                  type="button"
                  onClick={() => setActiveLane('everything')}
                  className="px-4 py-2.5 bg-[#18181b] hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  View Everything
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PRODUCT DETAIL MODAL */}
      <AnimatePresence>
        {selectedShopItem && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-[#121216] border border-zinc-800 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[92vh]"
            >
              <button
                type="button"
                onClick={() => setSelectedShopItem(null)}
                className="absolute top-4 right-4 z-20 w-9 h-9 bg-[#09090b]/90 hover:bg-zinc-900 text-zinc-300 hover:text-white rounded-full border border-zinc-800 flex items-center justify-center cursor-pointer"
                aria-label="Close product modal"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2">
                {/* Gallery */}
                <div className="bg-[#09090b] p-5 flex flex-col justify-between border-b md:border-b-0 md:border-r border-zinc-800">
                  <div className="relative aspect-square rounded-xl bg-black/60 border border-zinc-800 overflow-hidden flex items-center justify-center">
                    <img
                      src={activeModalImage}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = getShopCategoryFallback(selectedShopItem);
                      }}
                      alt={selectedShopItem.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-contain transition-transform duration-300 p-3 ${
                        isImageZoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'
                      }`}
                      onClick={() => setIsImageZoomed((prev) => !prev)}
                    />
                    <span
                      className={`absolute top-3 left-3 px-2 py-0.5 rounded text-[9px] font-mono font-black uppercase tracking-wider border ${
                        modalIsExchange
                          ? 'bg-purple-950/90 text-purple-200 border-[#A855F7]/60'
                          : 'bg-[#09090b]/90 text-[#00ffcc] border-[#00ffcc]/50'
                      }`}
                    >
                      {modalIsExchange ? 'CLOSET / P2P' : 'OFFICIAL'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsImageZoomed((prev) => !prev)}
                      className="absolute bottom-3 right-3 px-2.5 py-1.5 rounded-lg bg-black/80 border border-zinc-800 text-zinc-300 hover:text-white text-[11px] font-mono flex items-center gap-1 cursor-pointer"
                    >
                      {isImageZoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                      <span>{isImageZoomed ? 'Reset' : 'Zoom'}</span>
                    </button>

                    {modalGalleryImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPdpImageIdx((prev) => (prev - 1 + modalGalleryImages.length) % modalGalleryImages.length)
                          }
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 border border-zinc-800 text-white flex items-center justify-center cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPdpImageIdx((prev) => (prev + 1) % modalGalleryImages.length)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 border border-zinc-800 text-white flex items-center justify-center cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>

                  {modalGalleryImages.length > 1 && (
                    <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
                      {modalGalleryImages.map((imgUrl, idx) => (
                        <button
                          key={`thumb-${idx}`}
                          type="button"
                          onClick={() => setPdpImageIdx(idx)}
                          className={`w-14 h-14 rounded-lg overflow-hidden border shrink-0 bg-black cursor-pointer ${
                            pdpImageIdx === idx ? 'border-[#A855F7]' : 'border-zinc-800 opacity-65 hover:opacity-100'
                          }`}
                        >
                          <img src={imgUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Details & Checkout Actions */}
                <div className="p-5 sm:p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                        <span className="font-mono">
                          {resolveCanonicalSubcategory(selectedShopItem)} ·{' '}
                          {selectedShopItem.seller_name || selectedShopItem.artist || selectedShopItem.brand || selectedShopItem.seller || 'Merchant'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const res = toggleWishlistItem(String(selectedShopItem.id));
                            setWishlistIds(res.ids);
                          }}
                          className="text-xs text-zinc-400 hover:text-[#E11D48] flex items-center gap-1 cursor-pointer"
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              wishlistIds.includes(String(selectedShopItem.id)) ? 'fill-[#E11D48] text-[#E11D48]' : ''
                            }`}
                          />
                          <span>{wishlistIds.includes(String(selectedShopItem.id)) ? 'Saved' : 'Save'}</span>
                        </button>
                      </div>

                      <h3 className="text-xl font-black text-white mt-1.5 leading-snug">{selectedShopItem.name}</h3>

                      <div className="flex items-center gap-3 mt-2 font-mono tabular-nums">
                        <span className="text-2xl font-black text-[#00ffcc]">
                          {formatCurrency(Number(selectedShopItem.price || 0), normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency))}
                        </span>
                        {modalIsCloset && (
                          <span className="text-xs text-zinc-400">
                            {selectedShopItem.shipping_scope === 'Local Pick-up Only'
                              ? 'Local Pickup Only'
                              : Number(selectedShopItem.shipping_price || 0) > 0
                                ? `+${formatCurrency(Number(selectedShopItem.shipping_price), normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency))} shipping`
                                : 'Free Shipping'}
                          </span>
                        )}
                      </div>

                      {modalUpcomingShows.length > 0 && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-[#00ffcc]/10 border border-[#00ffcc]/30 text-xs text-[#00ffcc] flex items-start gap-2">
                          <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            {formatCurrency(0, normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency))} Merch Booth Pickup available at {modalUpcomingShows[0].venue} ({modalUpcomingShows[0].date})
                          </span>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-zinc-300 leading-relaxed">{selectedShopItem.description}</p>

                    {/* Audio Preview for Physical Media */}
                    {modalIsMedia && modalTracks.length > 0 && (
                      <div className="bg-[#09090b] border border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white flex items-center gap-1.5">
                            <Music className="w-3.5 h-3.5 text-[#A855F7]" /> Track Previews (30s)
                          </span>
                          <span className="text-[10px] font-mono text-[#00ffcc]">+ Digital Master</span>
                        </div>
                        <div className="space-y-1.5 max-h-32 overflow-y-auto">
                          {modalTracks.slice(0, 5).map((trk) => {
                            const isPlaying = previewTrackId === trk.id;
                            return (
                              <button
                                type="button"
                                key={trk.id}
                                onClick={() => handleToggleTrackPreview(trk)}
                                className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                                  isPlaying
                                    ? 'bg-purple-950/40 border-[#A855F7] text-white'
                                    : 'bg-[#18181b] border-zinc-800 text-zinc-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  {isPlaying ? <Pause className="w-3 h-3 text-[#00ffcc]" /> : <Play className="w-3 h-3 text-zinc-400" />}
                                  <span className="truncate">{trk.num}. {trk.title}</span>
                                </span>
                                <span className="font-mono text-[10px] text-zinc-400">
                                  {isPlaying ? `${previewSecondsLeft}s` : trk.duration}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Size / Format selector */}
                    {Array.isArray(selectedShopItem.sizes) && selectedShopItem.sizes.length > 0 && (
                      <div>
                        <span className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-2">
                          Size / Variant
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedShopItem.sizes.map((size: string) => {
                            const vStock = getItemAvailableStock(selectedShopItem, size);
                            return (
                              <button
                                type="button"
                                key={`pdp-size-${size}`}
                                disabled={vStock.isVariantSoldOut}
                                onClick={() => setSelectedSize(size)}
                                className={`px-3 py-1.5 text-xs font-mono font-bold rounded-lg border transition-colors cursor-pointer disabled:opacity-35 disabled:line-through ${
                                  selectedSize === size
                                    ? 'bg-purple-600 border-[#A855F7] text-white'
                                    : 'bg-[#18181b] border-zinc-800 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {size}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quantity Stepper for Official Merch */}
                    {!modalIsExchange && (
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono uppercase text-zinc-400">Quantity</span>
                        <div className="flex items-center bg-[#18181b] border border-zinc-800 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                            className="w-8 h-8 rounded-lg hover:bg-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-9 text-center text-xs font-mono font-bold text-white tabular-nums">
                            {pdpQty}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const cap = modalStockInfo.isUnlimited
                                ? 8
                                : Math.max(1, modalStockInfo.variantStock ?? modalStockInfo.totalStock ?? 8);
                              setPdpQty((q) => Math.min(cap, q + 1));
                            }}
                            className="w-8 h-8 rounded-lg hover:bg-zinc-800 text-zinc-300 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Exchange Metadata */}
                    {modalIsExchange && (
                      <div className="bg-[#09090b] border border-zinc-800 p-3.5 rounded-xl space-y-2.5 text-xs">
                        <div className="grid grid-cols-2 gap-2">
                          {selectedShopItem.condition && (
                            <div>
                              <span className="text-[10px] font-mono uppercase text-zinc-500 block">Condition</span>
                              <span className="text-zinc-200 font-medium">{selectedShopItem.condition}</span>
                            </div>
                          )}
                          {(selectedShopItem.city || selectedShopItem.location) && (
                            <div>
                              <span className="text-[10px] font-mono uppercase text-zinc-500 block">Location</span>
                              <span className="text-zinc-200 font-medium">
                                {[selectedShopItem.city, selectedShopItem.state_province].filter(Boolean).join(', ') ||
                                  selectedShopItem.location}
                              </span>
                            </div>
                          )}
                          <div>
                            <span className="text-[10px] font-mono uppercase text-zinc-500 block">Seller</span>
                            <span className="text-zinc-200 font-medium inline-flex items-center gap-1">
                              {selectedShopItem.seller_name || selectedShopItem.seller || 'Scene Member'}
                              {isSellerVerified(selectedShopItem.seller_name || selectedShopItem.seller, selectedShopItem.seller_id) && (
                                <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-mono uppercase text-zinc-500 block">Fulfillment</span>
                            <span className="text-zinc-200 font-medium">
                              {selectedShopItem.deliveryOption === 'local_meetup'
                                ? 'Local Pickup Only'
                                : selectedShopItem.deliveryOption === 'protected_shipping'
                                  ? 'Protected Shipping'
                                  : 'Pickup or Protected Ship'}
                            </span>
                          </div>
                        </div>

                        {isModalOwner && (
                          <div className="pt-2.5 border-t border-zinc-800 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono text-zinc-400">Listing Status:</span>
                            <div className="flex gap-1">
                              {(['available', 'pending', 'sold'] as const).map((st) => (
                                <button
                                  type="button"
                                  key={st}
                                  onClick={async () => {
                                    await setListingStatus(String(selectedShopItem.id), st);
                                    setStoreVersion((v) => v + 1);
                                    triggerNotification?.(`Listing marked as ${st.toUpperCase()}`);
                                  }}
                                  className={`px-2.5 py-1 rounded text-[10px] font-mono uppercase font-bold cursor-pointer border ${
                                    modalListingStatus === st
                                      ? 'bg-purple-600 border-[#A855F7] text-white'
                                      : 'bg-[#18181b] border-zinc-800 text-zinc-400 hover:text-white'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Inline Offer Panel */}
                    {showMakeOfferPanel && (
                      <div className="p-3.5 rounded-xl bg-[#09090b] border border-[#A855F7]/50 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">Submit Offer Proposal</span>
                          <button
                            type="button"
                            onClick={() => setShowMakeOfferPanel(false)}
                            className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-mono uppercase text-zinc-500 block mb-1">
                              Offer ({getCurrencySymbol(normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency))})
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={offerAmountInput}
                              onChange={(e) => setOfferAmountInput(e.target.value)}
                              className="w-full bg-[#18181b] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-mono uppercase text-zinc-500 block mb-1">Fulfillment</label>
                            <select
                              value={offerFulfillmentPref}
                              onChange={(e) => setOfferFulfillmentPref(e.target.value as any)}
                              className="w-full bg-[#18181b] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                            >
                              <option value="protected_shipping">Protected Shipping</option>
                              <option value="local_meetup">Local Pickup</option>
                            </select>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={offerTradeInput}
                          onChange={(e) => setOfferTradeInput(e.target.value)}
                          placeholder="Optional meetup or bundle note..."
                          className="w-full bg-[#18181b] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const amt = Math.max(1, Number(offerAmountInput) || Number(selectedShopItem.price) || 1);
                            const offerCurrency = normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency);
                            const formattedOffer = formatCurrency(amt, offerCurrency);
                            const buyer =
                              userProfile?.full_name || userProfile?.console_handle || userProfile?.name || 'Member';
                            const seller = selectedShopItem.seller_name || selectedShopItem.seller || 'Seller';
                            submitListingOffer({
                              itemId: String(selectedShopItem.id),
                              itemName: selectedShopItem.name,
                              sellerName: seller,
                              buyerName: buyer,
                              amount: amt,
                              tradeNote: offerTradeInput,
                              fulfillmentPreference: offerFulfillmentPref,
                            });
                            setListingOffersMap(getListingOffersMap());
                            triggerNotification?.(`Submitted ${formattedOffer} offer to ${seller}.`);
                            openChatWithUser(
                              seller,
                              'Seller',
                              `Offer: ${formattedOffer} for "${selectedShopItem.name}" (${
                                offerFulfillmentPref === 'local_meetup' ? 'Local Pickup' : 'Protected Shipping'
                              })${offerTradeInput ? ` — Note: ${offerTradeInput}` : ''}`
                            );
                            setSelectedShopItem(null);
                          }}
                          className="w-full py-2 bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold rounded-lg cursor-pointer"
                        >
                          Send Offer &amp; Open Seller DM
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Primary Action Footer */}
                  <div className="pt-4 border-t border-zinc-800 space-y-2">
                    <button
                      type="button"
                      disabled={modalStockInfo.isVariantSoldOut || modalListingStatus === 'sold' || isModalOwner}
                      onClick={() => {
                        const payload = buildCheckoutPayload(selectedShopItem, selectedSize || selectedShopItem.size, pdpQty);
                        setSelectedShopItem(null);
                        openCheckout('merch', payload);
                      }}
                      className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-black uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 border border-purple-400/30 cursor-pointer"
                    >
                      <Zap className="w-4 h-4 text-[#00ffcc]" />
                      {modalListingStatus === 'sold' || modalStockInfo.isVariantSoldOut
                        ? 'Sold Out'
                        : isModalOwner
                          ? 'Your Active Listing'
                          : 'Buy with Protected Payout'}
                    </button>

                    <div className="flex gap-2">
                      {!isModalOwner && (
                        <button
                          type="button"
                          disabled={modalStockInfo.isVariantSoldOut || modalListingStatus === 'sold'}
                          onClick={() => {
                            const payload = buildCheckoutPayload(selectedShopItem, selectedSize || selectedShopItem.size, pdpQty);
                            setSelectedShopItem(null);
                            addToCart(payload, selectedSize || selectedShopItem.size || undefined, modalIsCloset ? 1 : pdpQty);
                            setSelectedSize('');
                          }}
                          className="flex-1 py-2.5 bg-[#18181b] hover:bg-zinc-800 disabled:opacity-40 text-zinc-200 border border-zinc-700 text-xs font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ShoppingCart className="w-4 h-4" /> Add to Cart
                        </button>
                      )}
                      {selectedShopItem.allow_negotiation !== false && !isModalOwner && (
                        <button
                          type="button"
                          onClick={() => setShowMakeOfferPanel((prev) => !prev)}
                          className="px-4 py-2.5 bg-[#18181b] hover:bg-zinc-800 text-zinc-300 border border-zinc-700 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                        >
                          <Repeat className="w-3.5 h-3.5" /> Offer
                        </button>
                      )}
                      {!isModalOwner && (
                        <button
                          type="button"
                          onClick={() => {
                            const sellerName =
                              selectedShopItem.seller_name || selectedShopItem.seller || selectedShopItem.artist || 'Seller';
                            openChatWithUser(
                              sellerName,
                              'Seller',
                              `Hi! Reaching out about "${selectedShopItem.name}".`
                            );
                            setSelectedShopItem(null);
                          }}
                          className="px-3.5 py-2.5 bg-[#18181b] hover:bg-zinc-800 text-zinc-300 border border-zinc-700 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" /> DM
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Unified Closet Listing Modal */}
      <AddMarketplaceItemModal
        isOpen={isClosetModalOpen}
        onClose={() => setIsClosetModalOpen(false)}
        onListingSuccess={() => {
          triggerNotification?.('Listed in your Closet & live in Scene Exchange.');
          loadExchangePage(0, false);
          setActiveLane('exchange');
        }}
        sellerName={userProfile?.console_handle || userProfile?.full_name || userProfile?.name}
        sellerRole={portalRole || userProfile?.role}
        defaultCity={userProfile?.city}
        defaultStateProvince={userProfile?.state_province || userProfile?.state}
      />
    </>
  );
};
