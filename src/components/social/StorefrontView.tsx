import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
  SlidersHorizontal,
} from 'lucide-react';
import {
  fetchOfficialShopItems,
  fetchSceneExchangeClosetItems,
} from '../../services/shopMerchService';
import {
  getItemAvailableStock,
  getItemFormatPrice,
  getCurrencyShippingDefaults,
  findUpcomingShowsForBand,
  getWishlistIds,
  toggleWishlistItem,
  syncWishlistFromSupabase,
  getListingStatus,
  setListingStatus,
  getListingOffersMap,
  submitListingOffer,
  isPhysicalMediaItem,
  resolveItemTracks,
  deduplicateStorefrontItems,
  extractReleaseFormatMeta,
  getNormalizedReleaseVariants,
  getVariantSelectionKey,
  getItemFormatPriceRange,
  resolveItemShippingClass,
  resolveBandShippingSettings,
  getCanonicalFormatPillLabel,
  type ListingOfferRecord,
} from '../../services/shopCommerceService';
import { AddMarketplaceItemModal, SCENE_EXCHANGE_SUBCATEGORIES } from '../profile/AddMarketplaceItemModal';
import { ShopOrdersConfirmationPanel } from './ShopOrdersConfirmationPanel';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode, getCurrencySymbol } from '../../utils/localePreferences';
import { invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import { isBandCatalogComingSoon, isBandVerified } from '../../utils/bandClaimUtils';
import { communityBandManager } from '../../lib/communityBands';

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
    cartItems = [],
    setIsCartOpen = () => {},
    chats = [],
    setChats = () => {},
    allProfiles = [],
    liveEvents = [],
    inAppSongsList = [],
    bands = [],
    feed = [],
  } = props;

  const { preferences: localePrefs } = useLocalePreferences({ userProfile });
  const currentUserId = userProfile?.id ? String(userProfile.id) : null;

  // One Roof, Two Lanes switcher (Default: Official Drops)
  const [activeLane, setActiveLane] = useState<ActiveShopLane>('official');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [activeFulfillmentPills, setActiveFulfillmentPills] = useState<FulfillmentPill[]>([]);
  const [sortBy, setSortBy] = useState<'featured' | 'newest' | 'price_asc' | 'price_desc' | 'urgency'>('featured');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [isFiltersOpen, setIsFiltersOpen] = useState<boolean>(false);
  const [heroSlideIdx, setHeroSlideIdx] = useState<number>(0);
  const [showWishlistOnly, setShowWishlistOnly] = useState<boolean>(false);
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => getWishlistIds(userProfile?.id));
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

  // PDP Modal & card variant selection state
  const [selectedShopItem, setSelectedShopItem] = useState<any>(null);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedCardVariantById, setSelectedCardVariantById] = useState<Record<string, string>>({});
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
      nameLower.includes('cassette') ||
      Boolean(m.formats) ||
      (Array.isArray(m.tracks) && m.tracks.length > 0);
    const enabledVariants = Array.isArray(m.variants)
      ? m.variants.filter((v: any) => v && v.enabled !== false)
      : [];
    const derivedSizes =
      enabledVariants.length > 0
        ? enabledVariants.map((v: any) => getVariantSelectionKey(v))
        : Array.isArray(m.sizes) && m.sizes.length > 0
          ? m.sizes
          : isPhysical
            ? ['Vinyl LP', 'CD Digipak', 'Cassette Tape']
            : ['S', 'M', 'L', 'XL', '2XL'];
    return {
      ...m,
      id: String(m.id),
      name: m.name,
      price: Number(m.price) || 0,
      currency: m.currency ? String(m.currency).toUpperCase() : undefined,
      shipping_class: m.shipping_class || resolveItemShippingClass(m),
      category: isPhysical ? 'media' : 'apparel',
      subcategory: resolveCanonicalSubcategory(m),
      rawCategory: m.category,
      condition: m.condition || 'New',
      description: m.description || '',
      sizes: derivedSizes,
      thumbnail: m.thumbnail,
      images: Array.isArray(m.images) && m.images.length > 0 ? m.images : m.thumbnail ? [m.thumbnail] : [],
      stock: m.stock !== undefined ? m.stock : 25,
      variants: m.variants,
      variantStocks: m.variantStocks,
      formats: m.formats,
      formatPrices: m.formatPrices,
      tracks: m.tracks,
      pressingInfo: m.pressingInfo,
      isPreOrder: Boolean(m.isPreOrder),
      isLimited: Boolean(m.is_timed || (m.stock !== undefined && m.stock !== null && Number(m.stock) <= 25)),
      seller: m.seller_name || m.band_name || 'Nexus Merchant',
      seller_name: m.seller_name || m.band_name || 'Nexus Merchant',
      brand: m.band_name || m.seller_name || 'Nexus Merchant',
      artist: m.band_name || m.seller_name || 'Nexus Merchant',
      bandName: m.band_name || m.seller_name || undefined,
      lane: 'official' as const,
      sourceBadge: 'OFFICIAL' as const,
      sourceTable: m.sourceTable || 'shop_merch',
      ...(m.comingSoon || m.isUnclaimedSeeded ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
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

  const findMatchingBandForItem = useCallback(
    (bandId?: string, bandName?: string) => {
      const cleanId = String(bandId || '').trim().toLowerCase();
      const cleanName = String(bandName || '').trim().toLowerCase();
      const fromProp = (bands || []).find((b: any) => {
        if (!b) return false;
        const bId = String(b.id || '').trim().toLowerCase();
        const bName = String(b.band_name || b.name || '').trim().toLowerCase();
        return (cleanId && bId === cleanId) || (cleanName && bName === cleanName);
      });
      if (fromProp) return fromProp;
      try {
        if (bandId) {
          const byId = communityBandManager.getById(bandId);
          if (byId) return byId;
        }
        if (bandName) {
          return communityBandManager.findByName(bandName) || communityBandManager.findMatch(bandName);
        }
      } catch {
        // non-blocking
      }
      return null;
    },
    [bands]
  );

  const isItemComingSoon = useCallback(
    (item: any): boolean => {
      if (!item) return false;
      if (item.lane === 'exchange' || item.sourceTable === 'user_marketplace_items') return false;
      if (item.comingSoon || item.isUnclaimedSeeded) return true;
      const bandId = item.band_id || item.bandId;
      const bandName = item.bandName || item.band_name || item.artist || item.brand;
      const matchedBand = findMatchingBandForItem(bandId, bandName);
      if (!matchedBand) return false;
      if (isBandVerified(matchedBand)) return false;
      return isBandCatalogComingSoon(matchedBand);
    },
    [findMatchingBandForItem]
  );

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
              itemTypeStr.includes('digital') ||
              itemTypeStr.includes('media') ||
              itemTypeStr.includes('lp');
            const totalStock =
              item.stock !== undefined
                ? (item.stock === null ? null : Number(item.stock))
                : item.table_stock !== undefined || item.van_stock !== undefined
                  ? Number(item.table_stock || 0) + Number(item.van_stock || 0)
                  : 25;
            const variantsList = Array.isArray(item.variants) ? item.variants : [];
            const enabledVariantsList = variantsList.filter((v: any) => v && v.enabled !== false);
            const sizes =
              enabledVariantsList.length > 0
                ? enabledVariantsList.map((v: any) => getVariantSelectionKey(v)).filter(Boolean)
                : isPhysical
                  ? ['Vinyl LP', 'CD', 'Cassette']
                  : ['S', 'M', 'L', 'XL', '2XL'];
            const variantStocks: Record<string, number | null> = {};
            enabledVariantsList.forEach((v: any) => {
              const k = getVariantSelectionKey(v);
              if (k) {
                const isDigitalVariant =
                  String(v.shipping_class || '').toLowerCase() === 'digital' ||
                  String(v.format || '').toLowerCase().includes('digital') ||
                  v.stock === null;
                variantStocks[k] = isDigitalVariant ? null : Math.max(0, Number(v.stock) || 0);
              }
            });

            const id = String(item.id || `inv_${(item.name || item.title).replace(/\s+/g, '_')}`);
            if (seenIds.has(id)) return;
            seenIds.add(id);

            const matchedBand = findMatchingBandForItem(
              item.band_id || item.bandId,
              item.artist || item.band || item.brand
            );
            const invComingSoon = Boolean(matchedBand && isBandCatalogComingSoon(matchedBand));

            loaded.push({
              id,
              name: item.name || item.title,
              price: Number(item.price) > 0 ? Number(item.price) : 25,
              shipping_class: item.shipping_class || resolveItemShippingClass(item),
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
              ...(invComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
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
          const matchedBand = findMatchingBandForItem(rel.band_id, rel.artist || rel.band);
          const relComingSoon = Boolean(matchedBand && isBandCatalogComingSoon(matchedBand));
          const fmtMeta = extractReleaseFormatMeta(rel);
          const normalizedVariants = getNormalizedReleaseVariants({
            ...rel,
            formatPrices: fmtMeta.formatPrices,
            variantStocks: fmtMeta.variantStocks,
          });
          const enabledVariants = normalizedVariants.filter((v) => v.enabled !== false);
          loaded.push({
            id,
            name: rel.title || rel.name,
            price: Number(rel.price) > 0 ? Number(rel.price) : fmtMeta.basePrice,
            variants: normalizedVariants.length > 0 ? normalizedVariants : rel.variants,
            formatPrices: fmtMeta.formatPrices,
            ...(fmtMeta.variantStocks ? { variantStocks: fmtMeta.variantStocks } : {}),
            shipping_class: rel.shipping_class || resolveItemShippingClass({ ...rel, variants: normalizedVariants }),
            category: 'media',
            subcategory: 'Vinyl & CDs',
            description: rel.description || `Official physical release by ${rel.artist || rel.band || 'Artist'}.`,
            thumbnail: rel.cover_url || rel.artwork_url || rel.coverUrl || rel.image || '',
            images: rel.cover_url ? [rel.cover_url] : [],
            sizes: enabledVariants.length > 0
              ? enabledVariants.map((v) => getVariantSelectionKey(v))
              : [rel.format || 'Vinyl LP', 'CD Digipak'],
            stock: fmtMeta.totalPhysicalStock ?? (rel.stock !== undefined ? Number(rel.stock) : 30),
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
            ...(relComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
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
      const bandComingSoon = isBandCatalogComingSoon(b);
      b.discography.forEach((rel: any, idx: number) => {
        const id = String(rel.id || `band_rel_${b.id || b.band_name}_${idx}`);
        if (seenIds.has(id) || !rel.title) return;
        const cover = rel.cover_url || rel.image_url || rel.coverUrl || '';
        if (!cover) return;
        seenIds.add(id);
        const bandTitle = b.band_name || b.name || 'Artist';
        const fmtMeta = extractReleaseFormatMeta(rel);
        const normalizedVariants = getNormalizedReleaseVariants({
          ...rel,
          formatPrices: fmtMeta.formatPrices,
          variantStocks: fmtMeta.variantStocks,
        });
        const enabledVariants = normalizedVariants.filter((v) => v.enabled !== false);
        loaded.push({
          id,
          name: `${bandTitle} — ${rel.title}`,
          price: Number(rel.price) > 0 ? Number(rel.price) : fmtMeta.basePrice,
          variants: normalizedVariants.length > 0 ? normalizedVariants : rel.variants,
          formatPrices: fmtMeta.formatPrices,
          ...(fmtMeta.variantStocks ? { variantStocks: fmtMeta.variantStocks } : {}),
          shipping_class: rel.shipping_class || resolveItemShippingClass({ ...rel, variants: normalizedVariants }),
          category: 'media',
          subcategory: 'Vinyl & CDs',
          description: rel.description || `${rel.type || 'Release'} (${rel.year || 'Catalog'}) by ${bandTitle}. Includes instant digital unlock.`,
          thumbnail: cover,
          images: [cover],
          sizes: enabledVariants.length > 0
            ? enabledVariants.map((v) => getVariantSelectionKey(v))
            : ['Vinyl LP', 'CD Digipak', 'Cassette'],
          stock: fmtMeta.totalPhysicalStock ?? 25,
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
          ...(bandComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
          is_real_account: true,
        });
      });
    });

    setInventoryCatalogItems(loaded);
  }, [bands, findMatchingBandForItem]);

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
        const res = await fetchSceneExchangeClosetItems({
          page: pageNum,
          pageSize: 48,
        });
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

  // Sync user-scoped wishlist from localStorage & Supabase
  useEffect(() => {
    setWishlistIds(getWishlistIds(currentUserId));
    if (currentUserId) {
      let active = true;
      syncWishlistFromSupabase(currentUserId).then((synced) => {
        if (active && Array.isArray(synced)) {
          setWishlistIds(synced);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [currentUserId]);

  // Lazy load ONLY when Shop tab is opened; subcategory & fulfillment pills filter client-side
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
      invalidateSupabaseQueryCache('shop:official:');
      loadLocalRealCatalog();
      if (activeTab === 'shop' || hasLoadedOnOpenRef.current) {
        loadOfficialPage(0, false);
      }
      setStoreVersion((v) => v + 1);
    };
    const onClosetUpdated = () => {
      invalidateSupabaseQueryCache('shop:closet:');
      if (activeTab === 'shop' || hasLoadedOnOpenRef.current) {
        loadExchangePage(0, false);
      }
      setStoreVersion((v) => v + 1);
    };
    const onWishlistUpdate = (e: any) => {
      const detailIds = Array.isArray(e?.detail?.ids)
        ? e.detail.ids
        : Array.isArray(e?.detail)
          ? e.detail
          : null;
      setWishlistIds(detailIds || getWishlistIds(currentUserId));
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
  }, [activeTab, currentUserId, loadLocalRealCatalog, loadOfficialPage, loadExchangePage]);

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

  // Derive user home city tokens (strictly from user's location profile) for "Near Me / Tour Stop"
  const userCityTokens = useMemo(() => {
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
    return Array.from(tokens);
  }, [userProfile]);

  const toggleFulfillmentPill = (pill: FulfillmentPill) => {
    setActiveFulfillmentPills((prev) =>
      prev.includes(pill) ? prev.filter((p) => p !== pill) : [...prev, pill]
    );
  };

  // Curated Featured Drops for Hero Spotlight Carousel (prioritize purchasable items over unclaimed archives)
  const featuredDrops = useMemo(() => {
    const candidates = officialLaneCatalog.filter((item) => {
      if (!item || item.hidden) return false;
      const stockInfo = getItemAvailableStock(item);
      if (stockInfo.isSoldOut || item.is_sold || item.status === 'sold') return false;
      if (shopBrandFilter) {
        const bf = shopBrandFilter.toLowerCase().trim();
        const hayBrand = `${item.artist || ''} ${item.bandName || ''} ${item.brand || ''} ${item.seller || ''} ${item.name || ''}`.toLowerCase();
        if (!hayBrand.includes(bf)) return false;
      }
      return true;
    });
    const purchasable = candidates.filter((item) => !isItemComingSoon(item));
    const pool = purchasable.length > 0 ? purchasable : candidates;
    return [...pool]
      .sort((a, b) => {
        const score = (x: any) =>
          (isItemComingSoon(x) ? -10 : 0) +
          (x.is_timed ? 4 : 0) +
          (x.isPreOrder ? 3 : 0) +
          (x.isLimited ? 2 : 0) +
          (x.thumbnail && !String(x.thumbnail).includes('unsplash') ? 1 : 0);
        return score(b) - score(a);
      })
      .slice(0, 4);
  }, [officialLaneCatalog, shopBrandFilter, storeVersion, isItemComingSoon]);

  useEffect(() => {
    if (heroSlideIdx >= featuredDrops.length && featuredDrops.length > 0) {
      setHeroSlideIdx(0);
    }
  }, [heroSlideIdx, featuredDrops.length]);

  const cartItemCount = useMemo(
    () => (cartItems || []).reduce((sum: number, ci: any) => sum + Math.max(1, Number(ci?.quantity || 1)), 0),
    [cartItems]
  );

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
        const bandShows =
          item.lane === 'official'
            ? findUpcomingShowsForBand(item.artist || item.bandName || item.seller, liveEvents)
            : [];
        if (userCityTokens.length > 0) {
          const matchesCity = userCityTokens.some((tok) => itemLoc.includes(tok));
          const hasLocalTourStop = bandShows.some((ev) => {
            const showLoc = `${ev.city || ''} ${ev.venue || ''}`.toLowerCase();
            return userCityTokens.some((tok) => showLoc.includes(tok));
          });
          if (!matchesCity && !hasLocalTourStop) return false;
        } else {
          // When user profile has no city set yet, surface active tour stops and city-tagged listings
          const hasAnyTourStop = bandShows.length > 0;
          const hasSpecificCity = Boolean(item.city || item.state_province);
          if (!hasAnyTourStop && !hasSpecificCity) return false;
        }
      }

      if (activeFulfillmentPills.includes('ships_to_me')) {
        if (item.shipping_scope === 'Local Pick-up Only' || item.deliveryOption === 'local_meetup') {
          return false;
        }
      }

      if (activeFulfillmentPills.includes('free_shipping')) {
        if (isItemComingSoon(item)) return false;
        const isLocalOnly =
          item.shipping_scope === 'Local Pick-up Only' || item.deliveryOption === 'local_meetup';
        if (isLocalOnly) return false;
        const itemCur = normalizeCurrencyCode(item.currency || localePrefs.currency);
        if (item.sourceTable === 'user_marketplace_items') {
          if (Number(item.shipping_price || 0) > 0) return false;
        } else {
          const matchedBand = findMatchingBandForItem(
            item.band_id || item.bandId,
            item.bandName || item.band_name || item.artist || item.brand
          );
          const bandSettings = resolveBandShippingSettings(
            item.band_id || item.bandId || matchedBand?.id,
            matchedBand,
            itemCur
          );
          const itemShipClass = resolveItemShippingClass(item);
          const qualifiesDigitalFree = bandSettings.digital_only_free && itemShipClass === 'digital';
          const qualifiesThreshold =
            bandSettings.free_shipping_enabled !== false &&
            Number(item.price || 0) >= bandSettings.free_shipping_threshold;
          if (!qualifiesDigitalFree && !qualifiesThreshold) return false;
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
      sorted.sort((a, b) => {
        const aSoon = isItemComingSoon(a) ? 1 : 0;
        const bSoon = isItemComingSoon(b) ? 1 : 0;
        if (aSoon !== bSoon) return aSoon - bSoon;
        return (Number(a.price) || 0) - (Number(b.price) || 0);
      });
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => {
        const aSoon = isItemComingSoon(a) ? 1 : 0;
        const bSoon = isItemComingSoon(b) ? 1 : 0;
        if (aSoon !== bSoon) return aSoon - bSoon;
        return (Number(b.price) || 0) - (Number(a.price) || 0);
      });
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
    userCityTokens,
    liveEvents,
    localePrefs.currency,
    sortBy,
    storeVersion,
    isItemComingSoon,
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

  const getDefaultVariantForItem = useCallback((item: any): string | undefined => {
    if (Array.isArray(item?.sizes) && item.sizes.length > 0) {
      const firstAvail = item.sizes.find((sz: string) => !getItemAvailableStock(item, sz).isVariantSoldOut);
      return firstAvail || item.sizes[0];
    }
    return item?.size ? String(item.size) : undefined;
  }, []);

  const buildCheckoutPayload = (item: any, chosenSize?: string, qty: number = 1) => {
    const isCloset = item?.sourceTable === 'user_marketplace_items';
    const effectiveSize = chosenSize || item.size || undefined;
    const resolvedPrice = getItemFormatPrice(item, effectiveSize);
    const resolvedCurrency = normalizeCurrencyCode(item.currency || localePrefs.currency);
    const stockCheck = getItemAvailableStock(item, effectiveSize);
    const maxStock = !stockCheck.isUnlimited ? stockCheck.variantStock ?? stockCheck.totalStock : null;
    return {
      ...item,
      id: item.id,
      price: resolvedPrice,
      currency: resolvedCurrency,
      marketplaceItemId: isCloset ? item.marketplaceItemId || item.id : undefined,
      sourceTable: item.sourceTable,
      size: effectiveSize,
      shipping_class: resolveItemShippingClass(item, effectiveSize),
      maxStock,
      quantity: isCloset ? 1 : qty,
      sizes: Array.isArray(item.sizes) && item.sizes.length > 0 ? item.sizes : effectiveSize ? [effectiveSize] : [],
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

  const modalCurrency = selectedShopItem
    ? normalizeCurrencyCode(selectedShopItem.currency || localePrefs.currency)
    : localePrefs.currency;
  const modalResolvedPrice = selectedShopItem
    ? getItemFormatPrice(selectedShopItem, selectedSize || selectedShopItem.size)
    : 0;
  const modalIsComingSoon = selectedShopItem ? isItemComingSoon(selectedShopItem) : false;
  const activeHeroItem = featuredDrops[heroSlideIdx] || featuredDrops[0] || null;
  const advancedFilterCount = activeFulfillmentPills.length + (sizeFilter !== 'all' ? 1 : 0);
  const hasAnyFilterActive =
    selectedSubcategory !== 'All' ||
    advancedFilterCount > 0 ||
    Boolean(shopSearchQuery) ||
    showWishlistOnly ||
    Boolean(shopBrandFilter);

  return (
    <>
      <div className="max-w-6xl mx-auto px-4 py-6 pb-[calc(8rem+env(safe-area-inset-bottom))]">
        {/* Centered Cyberpunk Obsidian Storefront Header */}
        <div className="relative overflow-hidden rounded-2xl bg-[#09090b] border border-zinc-800/90 px-4 py-6 sm:px-8 sm:py-7 mb-5 text-center shadow-[0_0_32px_rgba(168,85,247,0.12)]">
          {/* Cyberpunk Grid & Dual-Neon Aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.16),transparent_62%),radial-gradient(ellipse_at_bottom,rgba(0,255,204,0.09),transparent_65%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(0,255,204,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(168,85,247,0.035)_1px,transparent_1px)] bg-[size:24px_24px]"
          />

          {/* HUD Corner Reticle Brackets */}
          <span aria-hidden="true" className="pointer-events-none absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 border-[#00ffcc]/75" />
          <span aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 border-[#A855F7]/75" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 border-[#A855F7]/75" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 border-[#00ffcc]/75" />

          <div className="relative z-10 flex flex-col items-center">
            <div className="h-px w-24 mb-3 bg-gradient-to-r from-transparent via-[#00ffcc]/80 to-transparent" />

            <h1 className="text-2xl sm:text-3xl font-black uppercase tracking-[0.06em] text-white inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 drop-shadow-[0_0_14px_rgba(168,85,247,0.35)]">
              <ShoppingBag className="w-6 h-6 text-[#00ffcc] shrink-0 drop-shadow-[0_0_8px_rgba(0,255,204,0.55)]" />
              <span>NEXUS SHOP</span>
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#00ffcc] via-purple-400 to-[#A855F7]">
                &amp; SCENE EXCHANGE
              </span>
            </h1>

            <p className="text-xs text-zinc-400 mt-2 max-w-lg mx-auto leading-relaxed">
              Official physical media, merch drops, and peer-to-peer touring gear under one roof.
            </p>

            <div className="h-px w-48 sm:w-64 my-4 bg-gradient-to-r from-transparent via-zinc-700/80 to-transparent" />

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer font-mono tabular-nums whitespace-nowrap shrink-0 ${
                  cartItemCount > 0
                    ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.18)]'
                    : 'bg-[#121216]/90 border-zinc-800 text-zinc-300 hover:border-[#00ffcc]/50 hover:text-white'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5 text-[#00ffcc]" />
                <span>Bag ({cartItemCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowOrdersPanel((prev) => !prev)}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer font-mono whitespace-nowrap shrink-0 ${
                  showOrdersPanel
                    ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc] shadow-[0_0_14px_rgba(0,255,204,0.18)]'
                    : 'bg-[#121216]/90 border-zinc-800 text-zinc-300 hover:border-[#00ffcc]/50 hover:text-white'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
                <span>My Orders</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWishlistOnly((prev) => !prev)}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer font-mono tabular-nums whitespace-nowrap shrink-0 ${
                  showWishlistOnly
                    ? 'bg-[#E11D48]/20 border-[#E11D48]/60 text-rose-300 shadow-[0_0_14px_rgba(225,29,72,0.2)]'
                    : 'bg-[#121216]/90 border-zinc-800 text-zinc-300 hover:border-[#A855F7]/50 hover:text-white'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${showWishlistOnly ? 'fill-[#E11D48] text-[#E11D48]' : 'text-[#A855F7]'}`} />
                <span>Saved ({wishlistIds.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setIsClosetModalOpen(true)}
                className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border border-[#00ffcc]/40 shadow-[0_0_18px_rgba(168,85,247,0.35)] transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-[#00ffcc]" />
                <span>List in Closet</span>
              </button>
            </div>
          </div>
        </div>

        {/* Two-Sided Buyer & Seller Delivery Confirmation Panel */}
        <ShopOrdersConfirmationPanel
          isOpen={showOrdersPanel}
          onClose={() => setShowOrdersPanel(false)}
          triggerNotification={triggerNotification}
        />

        {/* Featured Drop Hero Spotlight Carousel */}
        {activeHeroItem && !shopSearchQuery && !showWishlistOnly && activeLane !== 'exchange' && (
          (() => {
            const heroDefaultVariant = getDefaultVariantForItem(activeHeroItem);
            const heroPrice = getItemFormatPrice(activeHeroItem, heroDefaultVariant);
            const heroCurrency = normalizeCurrencyCode(activeHeroItem.currency || localePrefs.currency);
            const heroImg = activeHeroItem.thumbnail || activeHeroItem.image || getShopCategoryFallback(activeHeroItem);
            const heroSeller =
              activeHeroItem.bandName ||
              activeHeroItem.artist ||
              activeHeroItem.brand ||
              activeHeroItem.seller_name ||
              activeHeroItem.seller ||
              'Official Artist';
            const heroCountdown = activeHeroItem.is_timed
              ? formatCountdownRemaining(
                  activeHeroItem.expires_at,
                  activeHeroItem.created_at,
                  activeHeroItem.duration_hours
                )
              : null;
            const heroVerified = isSellerVerified(heroSeller, activeHeroItem.seller_id || activeHeroItem.band_id);
            const isHeroOwner = Boolean(currentUserId && activeHeroItem.seller_id === currentUserId);
            const heroIsComingSoon = isItemComingSoon(activeHeroItem);

            return (
              <div className="bg-[#121216] border border-zinc-800 rounded-2xl overflow-hidden mb-5">
                <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                  <div
                    onClick={() => openProductModal(activeHeroItem)}
                    className="md:col-span-5 bg-[#09090b] relative aspect-[4/3] md:aspect-auto md:min-h-[240px] flex items-center justify-center p-4 border-b md:border-b-0 md:border-r border-zinc-800 cursor-pointer group"
                  >
                    <img
                      src={heroImg}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = getShopCategoryFallback(activeHeroItem);
                      }}
                      alt={activeHeroItem.name}
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-full object-contain transition-transform duration-300 group-hover:scale-105"
                    />
                    <span
                      className={`absolute top-3 left-3 px-2 py-0.5 rounded text-[9px] font-mono font-black uppercase tracking-wider border ${
                        heroIsComingSoon
                          ? 'bg-amber-950/90 border-amber-500/50 text-amber-300'
                          : 'bg-[#09090b]/90 border-[#00ffcc]/50 text-[#00ffcc]'
                      }`}
                    >
                      {heroIsComingSoon ? 'Coming Soon' : 'Featured Drop'}
                    </span>
                    {featuredDrops.length > 1 && (
                      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHeroSlideIdx((prev) => (prev - 1 + featuredDrops.length) % featuredDrops.length);
                          }}
                          aria-label="Previous featured drop"
                          className="w-7 h-7 rounded-lg bg-[#09090b]/90 border border-zinc-700 text-zinc-200 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setHeroSlideIdx((prev) => (prev + 1) % featuredDrops.length);
                          }}
                          aria-label="Next featured drop"
                          className="w-7 h-7 rounded-lg bg-[#09090b]/90 border border-zinc-700 text-zinc-200 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                        <span className="inline-flex items-center gap-1.5 text-zinc-300">
                          <span className="text-[#A855F7] font-bold">{heroSeller}</span>
                          {heroVerified && !heroIsComingSoon && <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />}
                          <span className="text-zinc-600">·</span>
                          <span className="text-zinc-400">{resolveCanonicalSubcategory(activeHeroItem)}</span>
                        </span>
                        {heroIsComingSoon ? (
                          <span className="inline-flex items-center gap-1 text-amber-300 text-[11px] font-mono">
                            <Clock className="w-3 h-3" />
                            Unclaimed Archive
                          </span>
                        ) : heroCountdown ? (
                          <span className="inline-flex items-center gap-1 text-amber-400 text-[11px] font-mono tabular-nums">
                            <Clock className="w-3 h-3" />
                            {heroCountdown}
                          </span>
                        ) : activeHeroItem.isPreOrder ? (
                          <span className="text-[11px] font-mono text-sky-400">Pre-Order Edition</span>
                        ) : activeHeroItem.isLimited ? (
                          <span className="text-[11px] font-mono text-amber-400">Limited Pressing</span>
                        ) : null}
                      </div>

                      <h2
                        onClick={() => openProductModal(activeHeroItem)}
                        className="text-xl sm:text-2xl font-black text-white leading-tight cursor-pointer hover:text-[#00ffcc] transition-colors"
                      >
                        {activeHeroItem.name}
                      </h2>

                      {activeHeroItem.description && (
                        <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                          {activeHeroItem.description}
                        </p>
                      )}

                      {Array.isArray(activeHeroItem.sizes) && activeHeroItem.sizes.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {activeHeroItem.sizes.slice(0, 4).map((sz: string) => (
                            <span
                              key={`hero-sz-${sz}`}
                              className="px-2 py-0.5 rounded bg-[#09090b] border border-zinc-800 text-[10px] font-mono text-zinc-300"
                            >
                              {sz}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-800/80">
                      {heroIsComingSoon ? (
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-sm font-black uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
                            <Clock className="w-4 h-4" />
                            Coming Soon
                          </span>
                          <span className="text-[11px] text-zinc-400">Pricing set once band claims</span>
                        </div>
                      ) : (
                        <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                          <span className="text-2xl font-black text-[#00ffcc]">
                            {formatCurrency(heroPrice, heroCurrency)}
                          </span>
                          {isPhysicalMediaItem(activeHeroItem) && (
                            <span className="text-[11px] text-zinc-400">+ Digital Master</span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        {heroIsComingSoon ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openProductModal(activeHeroItem)}
                              className="px-4 py-2 rounded-xl bg-[#18181b] hover:bg-zinc-800 text-zinc-200 text-xs font-bold uppercase tracking-wider border border-zinc-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Preview Release
                            </button>
                            <button
                              type="button"
                              disabled
                              className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-300 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-not-allowed whitespace-nowrap shrink-0"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>Coming Soon</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openProductModal(activeHeroItem)}
                              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider border border-purple-400/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Shop Drop
                            </button>
                            {!isHeroOwner && (
                              <button
                                type="button"
                                onClick={() => {
                                  const payload = buildCheckoutPayload(activeHeroItem, heroDefaultVariant, 1);
                                  addToCart(payload, heroDefaultVariant, 1);
                                }}
                                className="px-3.5 py-2 rounded-xl bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <ShoppingCart className="w-3.5 h-3.5 text-[#00ffcc]" />
                                <span>Quick Add</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {featuredDrops.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        {featuredDrops.map((d, idx) => (
                          <button
                            key={`hero-dot-${d.id || idx}`}
                            type="button"
                            onClick={() => setHeroSlideIdx(idx)}
                            aria-label={`View featured drop ${idx + 1}`}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              idx === heroSlideIdx ? 'w-6 bg-[#00ffcc]' : 'w-2 bg-zinc-700 hover:bg-zinc-500'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()
        )}

        {/* Dedicated Artist / Brand Filter Banner */}
        {shopBrandFilter && (
          <div className="w-full bg-[#121216] border border-zinc-800 rounded-2xl p-4 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

        {/* Compact Segmented Lane Switcher + Single-Row Search, Sort & Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
          <div className="inline-flex items-center p-1 bg-[#09090b] border border-zinc-800 rounded-xl overflow-x-auto no-scrollbar shrink-0">
            {(
              [
                {
                  id: 'official' as const,
                  label: 'Official Drops',
                  count: officialLaneCatalog.length,
                  activeClass: 'bg-[#18181b] text-white border-[#00ffcc]/50',
                  badgeClass: 'bg-[#00ffcc]/15 text-[#00ffcc]',
                },
                {
                  id: 'exchange' as const,
                  label: 'Scene Exchange',
                  count: exchangeLaneCatalog.length,
                  activeClass: 'bg-[#18181b] text-white border-[#A855F7]/60',
                  badgeClass: 'bg-purple-500/15 text-[#A855F7]',
                },
                {
                  id: 'everything' as const,
                  label: 'All',
                  count: officialLaneCatalog.length + exchangeLaneCatalog.length,
                  activeClass: 'bg-[#18181b] text-white border-zinc-600',
                  badgeClass: 'bg-zinc-800 text-zinc-200',
                },
              ] as const
            ).map((laneTab) => {
              const isActive = activeLane === laneTab.id;
              return (
                <button
                  key={laneTab.id}
                  type="button"
                  onClick={() => setActiveLane(laneTab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? laneTab.activeClass
                      : 'border-transparent text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{laneTab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                      isActive ? laneTab.badgeClass : 'bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {laneTab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-1 items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={shopSearchQuery}
                onChange={(e) => setShopSearchQuery(e.target.value)}
                placeholder="Search drops, vinyl, amps, city, or seller..."
                className="w-full bg-[#121216] border border-zinc-800 focus:border-[#A855F7] rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none transition-colors"
              />
              {shopSearchQuery && (
                <button
                  type="button"
                  onClick={() => setShopSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 bg-[#121216] border border-zinc-800 rounded-xl px-2.5 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent py-2 text-xs text-zinc-200 focus:outline-none cursor-pointer"
                aria-label="Sort products"
              >
                <option value="featured" className="bg-[#09090b]">Featured</option>
                <option value="newest" className="bg-[#09090b]">Newest</option>
                <option value="price_asc" className="bg-[#09090b]">Price: Low–High</option>
                <option value="price_desc" className="bg-[#09090b]">Price: High–Low</option>
                <option value="urgency" className="bg-[#09090b]">Low Stock</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsFiltersOpen((prev) => !prev)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                isFiltersOpen || advancedFilterCount > 0
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc]'
                  : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Filters Popover Panel */}
        {isFiltersOpen && (
          <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 mb-3 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 whitespace-nowrap">
                  Size / Format:
                </span>
                <select
                  value={sizeFilter}
                  onChange={(e) => setSizeFilter(e.target.value)}
                  className="bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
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
                  <option value="Cassette" className="bg-[#09090b]">Cassette Tape</option>
                </select>
              </div>

              {hasAnyFilterActive && (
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
                  className="self-start sm:self-auto text-xs font-mono text-[#E11D48] hover:text-rose-300 font-bold cursor-pointer"
                >
                  Reset All Filters
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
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
            </div>
          </div>
        )}

        {/* Single Horizontal Category Strip */}
        <div className="flex items-center gap-1.5 mb-5 overflow-x-auto pb-1 no-scrollbar">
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
          {!isFiltersOpen && hasAnyFilterActive && (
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
              className="ml-auto px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-[#E11D48] hover:text-rose-300 font-bold shrink-0 cursor-pointer"
            >
              Clear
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
                const sellerVerified = isSellerVerified(
                  sellerLabel,
                  item.seller_id || item.band_id || item.bandId
                );
                const subLabel = resolveCanonicalSubcategory(item);
                const hasFailed = Boolean(brokenImageIds[idStr]);
                const imgSrc = item.thumbnail || item.image || getShopCategoryFallback(item);
                const locationText =
                  [item.city, item.state_province].filter(Boolean).join(', ') ||
                  (item.location && item.location !== 'Local' ? item.location : '');
                const shippingNum = Number(item.shipping_price || 0);
                const isLocalOnly = item.shipping_scope === 'Local Pick-up Only';
                const defaultVariant = getDefaultVariantForItem(item);
                const enabledVariants = Array.isArray(item.variants)
                  ? item.variants.filter((v: any) => v && v.enabled !== false && (v.format || v.size))
                  : [];
                const isMusicRelease = !isCloset && (isPhysicalMediaItem(item) || enabledVariants.some((v: any) => Boolean(v.format)));
                const formatPillKeys: string[] = isMusicRelease
                  ? enabledVariants.length > 0
                    ? enabledVariants.map((v: any) => getVariantSelectionKey(v))
                    : Array.isArray(item.sizes)
                      ? item.sizes
                      : []
                  : [];
                const explicitSelection = selectedCardVariantById[idStr];
                const activeCardVariant =
                  explicitSelection && formatPillKeys.includes(explicitSelection)
                    ? explicitSelection
                    : formatPillKeys[0] || defaultVariant;
                const activeVariantStock = activeCardVariant
                  ? getItemAvailableStock(item, activeCardVariant)
                  : stockInfo;
                const resolvedCardPrice = getItemFormatPrice(item, activeCardVariant);
                const cardCurrency = normalizeCurrencyCode(item.currency || localePrefs.currency);
                const cardPriceDisplay = explicitSelection
                  ? formatCurrency(resolvedCardPrice, cardCurrency)
                  : getItemFormatPriceRange(item, cardCurrency);
                const isCardOwner = Boolean(currentUserId && item.seller_id === currentUserId);
                const isComingSoon = isItemComingSoon(item);

                const formatSummary = (() => {
                  const sizesArr: string[] = Array.isArray(item.sizes) ? item.sizes : [];
                  if (isPhysicalMediaItem(item)) {
                    const tags: string[] = [];
                    if (sizesArr.some((s) => /digital/i.test(s))) tags.push('DIGI');
                    if (sizesArr.some((s) => /vinyl|lp/i.test(s))) tags.push('LP');
                    if (sizesArr.some((s) => /cd|digipak/i.test(s))) tags.push('CD');
                    if (sizesArr.some((s) => /cassette|tape/i.test(s))) tags.push('CS');
                    return tags.length > 0 ? tags.join(' · ') : 'Physical';
                  }
                  if (sizesArr.length > 1) {
                    return `${sizesArr[0]}–${sizesArr[sizesArr.length - 1]}`;
                  }
                  if (sizesArr.length === 1) return sizesArr[0];
                  return null;
                })();

                return (
                  <div
                    key={`shop-card-${idStr}-${itmIdx}`}
                    onClick={() => {
                      openProductModal(item);
                      if (explicitSelection) {
                        setSelectedSize(explicitSelection);
                      }
                    }}
                    className="bg-[#18181b] border border-zinc-800 hover:border-[#A855F7]/60 rounded-xl overflow-hidden transition-colors flex flex-col h-full cursor-pointer group"
                  >
                    {/* Image Frame */}
                    <div className="relative aspect-square bg-[#09090b] overflow-hidden flex items-center justify-center">
                      {!hasFailed && imgSrc ? (
                        <img
                          src={imgSrc}
                          loading="lazy"
                          decoding="async"
                          onError={() => setBrokenImageIds((prev) => ({ ...prev, [idStr]: true }))}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-contain p-3 transition-transform duration-300 group-hover:scale-105 ${
                            isSoldOut && !isComingSoon ? 'opacity-40 grayscale' : ''
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-[#09090b] text-zinc-600">
                          <Package className="w-8 h-8 mb-1.5" />
                          <span className="text-[10px] font-mono uppercase">{subLabel}</span>
                        </div>
                      )}

                      {/* Lane Badge: COMING SOON vs OFFICIAL vs CLOSET / P2P */}
                      <span
                        className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[9px] font-mono font-black uppercase tracking-wider border ${
                          isComingSoon
                            ? 'bg-amber-950/90 text-amber-300 border-amber-500/50'
                            : isCloset
                              ? 'bg-purple-950/90 text-purple-200 border-[#A855F7]/60'
                              : 'bg-[#09090b]/90 text-[#00ffcc] border-[#00ffcc]/50'
                        }`}
                      >
                        {isComingSoon ? 'COMING SOON' : isCloset ? 'CLOSET / P2P' : 'OFFICIAL'}
                      </span>

                      {/* Wishlist Button */}
                      <button
                        type="button"
                        aria-label={isSaved ? 'Remove from saved' : 'Save item'}
                        onClick={(e) => {
                          e.stopPropagation();
                          const res = toggleWishlistItem(idStr, currentUserId);
                          setWishlistIds(res.ids);
                          triggerNotification?.(res.added ? `Saved "${item.name}"` : 'Removed from Saved');
                        }}
                        className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-black/80 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-[#E11D48] transition-colors cursor-pointer z-10"
                      >
                        <Heart className={`w-4 h-4 ${isSaved ? 'fill-[#E11D48] text-[#E11D48]' : ''}`} />
                      </button>

                      {isSoldOut && !isComingSoon && (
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
                        <div className="flex items-center gap-1 text-[10px] font-mono text-zinc-400 truncate">
                          <span className="truncate">{subLabel}</span>
                          <span className="text-zinc-600 shrink-0">·</span>
                          <span className="truncate inline-flex items-center gap-1">
                            {sellerLabel}
                            {sellerVerified && !isComingSoon && (
                              <ShieldCheck className="w-3 h-3 text-[#00ffcc] shrink-0" />
                            )}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-white mt-1 leading-snug line-clamp-2 group-hover:text-[#00ffcc] transition-colors">
                          {item.name}
                        </h3>

                        {isMusicRelease && formatPillKeys.length > 0 && !isComingSoon ? (
                          <div className="flex flex-wrap gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
                            {formatPillKeys.map((pillKey) => {
                              const vStock = getItemAvailableStock(item, pillKey);
                              const isSelectedPill =
                                explicitSelection === pillKey || (!explicitSelection && pillKey === formatPillKeys[0]);
                              const hasCustomEdition = pillKey.includes('·');
                              const pillText = hasCustomEdition ? pillKey : getCanonicalFormatPillLabel(pillKey);
                              return (
                                <button
                                  type="button"
                                  key={`${idStr}-pill-${pillKey}`}
                                  disabled={vStock.isVariantSoldOut}
                                  title={pillKey}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedCardVariantById((prev) => ({ ...prev, [idStr]: pillKey }));
                                  }}
                                  className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase transition-colors cursor-pointer disabled:opacity-35 disabled:line-through ${
                                    isSelectedPill
                                      ? 'bg-[#00ffcc]/15 border-[#00ffcc] text-[#00ffcc]'
                                      : 'bg-[#09090b] border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                                  }`}
                                >
                                  {pillText}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          (formatSummary || (isCloset && (item.condition || locationText))) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-mono text-zinc-400">
                              {formatSummary && <span className="text-zinc-300">{formatSummary}</span>}
                              {isCloset && item.condition && (
                                <span className="text-zinc-300">{item.condition}</span>
                              )}
                              {isCloset && locationText && (
                                <span className="inline-flex items-center gap-0.5 text-zinc-400">
                                  <MapPin className="w-2.5 h-2.5 text-[#A855F7]" />
                                  {locationText}
                                </span>
                              )}
                            </div>
                          )
                        )}
                      </div>

                      <div className="pt-2 border-t border-zinc-800/60 flex items-center justify-between gap-2 font-mono tabular-nums">
                        {isComingSoon ? (
                          <button
                            type="button"
                            disabled
                            onClick={(e) => e.stopPropagation()}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#09090b] border border-amber-500/35 text-amber-300 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-not-allowed"
                          >
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>Coming Soon</span>
                          </button>
                        ) : (
                          <>
                            <div className="min-w-0">
                              <div className="text-sm font-black text-[#00ffcc]">
                                {cardPriceDisplay}
                              </div>
                              <div className="text-[10px] truncate text-zinc-400">
                                {isCloset ? (
                                  isLocalOnly ? (
                                    <span className="text-purple-300">Local Pickup</span>
                                  ) : shippingNum > 0 ? (
                                    `+${formatCurrency(shippingNum, cardCurrency)} ship`
                                  ) : (
                                    <span className="text-emerald-400">Free Ship</span>
                                  )
                                ) : countdown ? (
                                  <span className="text-amber-400">{countdown}</span>
                                ) : item.isPreOrder ? (
                                  <span className="text-sky-400">Pre-Order</span>
                                ) : activeVariantStock.isUnlimited ? (
                                  <span className="text-emerald-400">Unlimited Digital</span>
                                ) : activeVariantStock.variantStock !== null && activeVariantStock.variantStock <= 5 ? (
                                  <span className="text-rose-400">Only {activeVariantStock.variantStock} left</span>
                                ) : isPhysicalMediaItem(item) ? (
                                  <span className="text-zinc-400">+ Digital</span>
                                ) : null}
                              </div>
                            </div>

                            {!activeVariantStock.isVariantSoldOut && !isCardOwner && (
                              <button
                                type="button"
                                aria-label={`Quick add ${item.name} to bag`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const chosen = activeCardVariant || defaultVariant;
                                  const payload = buildCheckoutPayload(item, chosen, 1);
                                  addToCart(payload, chosen, 1);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#09090b] hover:bg-purple-600 border border-zinc-700 hover:border-[#A855F7] text-zinc-200 hover:text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <ShoppingCart className="w-3 h-3 text-[#00ffcc]" />
                                <span>Add</span>
                              </button>
                            )}
                          </>
                        )}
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
                <Plus className="w-4 h-4 text-[#00ffcc]" /> List in Closet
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
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {selectedShopItem && (
              <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[10050] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <motion.div
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.96, opacity: 0 }}
                  className="bg-[#121216] border border-zinc-800 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl relative flex flex-col max-h-[90dvh]"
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
                      loading="lazy"
                      decoding="async"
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
                        modalIsComingSoon
                          ? 'bg-amber-950/90 text-amber-300 border-amber-500/50'
                          : modalIsExchange
                            ? 'bg-purple-950/90 text-purple-200 border-[#A855F7]/60'
                            : 'bg-[#09090b]/90 text-[#00ffcc] border-[#00ffcc]/50'
                      }`}
                    >
                      {modalIsComingSoon ? 'COMING SOON' : modalIsExchange ? 'CLOSET / P2P' : 'OFFICIAL'}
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
                          <img src={imgUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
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
                            const res = toggleWishlistItem(String(selectedShopItem.id), currentUserId);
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

                      {modalIsComingSoon ? (
                        <div className="mt-2.5 space-y-2">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-300 text-xs font-mono font-black uppercase tracking-wider">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Coming Soon · Pricing Pending</span>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            This release is part of an unclaimed band archive. Pricing and ordering will open once the band claims its profile.
                          </p>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 mt-2 font-mono tabular-nums">
                          <span className="text-2xl font-black text-[#00ffcc]">
                            {formatCurrency(modalResolvedPrice, modalCurrency)}
                          </span>
                          {modalIsCloset && (
                            <span className="text-xs text-zinc-400">
                              {selectedShopItem.shipping_scope === 'Local Pick-up Only'
                                ? 'Local Pickup Only'
                                : Number(selectedShopItem.shipping_price || 0) > 0
                                  ? `+${formatCurrency(Number(selectedShopItem.shipping_price), modalCurrency)} shipping`
                                  : 'Free Shipping'}
                            </span>
                          )}
                        </div>
                      )}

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
                        <div className="flex items-center justify-between mb-2">
                          <span className="block text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                            Size / Variant
                          </span>
                          {modalStockInfo.isUnlimited ? (
                            <span className="text-[11px] font-mono text-[#00ffcc]">Unlimited Digital</span>
                          ) : modalStockInfo.variantStock !== null ? (
                            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                              {modalStockInfo.variantStock} left
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedShopItem.sizes.map((size: string) => {
                            const vStock = getItemAvailableStock(selectedShopItem, size);
                            const vPrice = getItemFormatPrice(selectedShopItem, size);
                            const showVariantPrice = modalIsMedia || Array.isArray(selectedShopItem.variants);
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
                                <span>{size}</span>
                                {showVariantPrice && !modalIsComingSoon && (
                                  <span className="ml-1.5 opacity-80">
                                    {formatCurrency(vPrice, modalCurrency)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quantity Stepper for Official Merch */}
                    {!modalIsExchange && !modalIsComingSoon && (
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
                                    await setListingStatus(
                                      String(selectedShopItem.id),
                                      st,
                                      selectedShopItem.sourceTable
                                    );
                                    setSelectedShopItem((prev: any) =>
                                      prev ? { ...prev, status: st, is_sold: st === 'sold' } : prev
                                    );
                                    setExchangeItems((prev) =>
                                      prev.map((ex) =>
                                        String(ex.id) === String(selectedShopItem.id)
                                          ? { ...ex, status: st, is_sold: st === 'sold' }
                                          : ex
                                      )
                                    );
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
                    {modalIsComingSoon ? (
                      <button
                        type="button"
                        disabled
                        className="w-full py-3 bg-[#18181b] border border-amber-500/40 text-amber-300 text-xs font-mono font-black uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-not-allowed"
                      >
                        <Clock className="w-4 h-4" />
                        Coming Soon — Ordering Opens When Band Claims
                      </button>
                    ) : (
                      <>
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
                      </>
                    )}
                  </div>
                </div>
              </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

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
        userProfile={userProfile}
      />
    </>
  );
};
