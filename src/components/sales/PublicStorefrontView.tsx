import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingBag,
  X,
  Search,
  Plus,
  Minus,
  ShoppingCart,
  ShieldCheck,
  Truck,
  CreditCard,
  Zap,
  Trash2,
  Lock,
  CheckCircle2,
  Play,
  Pause,
  Music,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Maximize2,
  SlidersHorizontal,
  Clock,
} from 'lucide-react';
import { getShopCategoryFallback } from '../social/StorefrontView';
import { authFetch } from '../../utils/apiConfig';
import { isItemBelongingToBandOrSplit } from '../../services/discographySyncService';
import { communityBandManager } from '../../lib/communityBands';
import { isBandCatalogComingSoon } from '../../utils/bandClaimUtils';
import {
  getItemAvailableStock,
  isPhysicalMediaItem,
  resolveItemTracks,
  findUpcomingShowsForBand,
  deduplicateStorefrontItems,
  extractReleaseFormatMeta,
  getItemFormatPrice,
  readStoredCart,
  writeStoredCart,
  getCurrencyShippingDefaults,
  matchesStorefrontCategory,
  buildBandPublicStorefrontUrl,
  readBandStorefrontConfig,
  writeBandStorefrontConfig,
  resolveBandShippingSettings,
  saveBandShippingSettingsToSupabase,
  calculateBandGroupShipping,
  getNormalizedReleaseVariants,
  getVariantSelectionKey,
  getItemFormatPriceRange,
  resolveItemShippingClass,
  getCanonicalFormatPillLabel,
  type BandStorefrontSettings,
  type BandShippingSettings,
  type FulfillmentMode,
  type ShippingClass,
} from '../../services/shopCommerceService';
import {
  resolvePersonalBuyerName,
  resolvePersonalBuyerEmail,
  getInitialPersonalShipping,
  fetchPersonalShippingFromProfile,
  savePersonalShippingToProfile,
  formatPersonalShippingOneLine,
} from '../../utils/buyerPersonalIdentity';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode } from '../../utils/localePreferences';

export interface PublicStorefrontViewProps {
  catalogReleases?: any;
  catalogApparel?: any;
  filteredInventory?: any[];
  storefrontSyncRecord?: Record<string, boolean>;
  setStorefrontSyncRecord?: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCatalogReleases?: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
  setCatalogApparel?: React.Dispatch<React.SetStateAction<Record<string, any[]>>>;
  labelName: string;
  activeBandId?: string;
  activeBand?: any;
  userProfile?: any;
  onClose?: () => void;
  triggerNotification?: (msg: string) => void;
  isInline?: boolean;
  liveEvents?: any[];
  storefrontMarquee?: string;
  storefrontHeroBanner?: string | null;
  promoCodes?: Array<{ code: string; discountType: string; value: number; active: boolean }>;
  taxRate?: number;
  isTaxInclusive?: boolean;
  flatShippingRate?: number;
  freeShippingThreshold?: number;
  storefrontThemeColor?: string;
  storefrontBannerUrl?: string | null;
  storefrontAccentColor?: string;
  storefrontFontPreset?: string;
  storefrontThemePreset?: string;
  storefrontConfig?: {
    artistDiscSubpages?: boolean;
    requireZipcode?: boolean;
    autoSyncInventory?: boolean;
  };
  onOpenFullscreen?: () => void;
  onSaveStorefrontConfig?: (config: BandStorefrontSettings) => void | Promise<void>;
}

interface CartItem {
  id: string;
  productId?: string;
  bandId?: string;
  name: string;
  bandName?: string;
  size?: string;
  quantity: number;
  maxStock?: number | null;
  price: number;
  thumbnail?: string;
  image?: string;
  fallbackThumbnail?: string;
  category?: string;
  subcategory?: string;
  shipping_class?: ShippingClass;
}

export const PublicStorefrontView: React.FC<PublicStorefrontViewProps> = ({
  catalogReleases = {},
  catalogApparel = {},
  filteredInventory,
  storefrontSyncRecord = {},
  labelName = 'Band Store',
  activeBandId,
  activeBand,
  userProfile,
  onClose,
  triggerNotification,
  isInline = false,
  liveEvents = [],
  storefrontMarquee,
  storefrontHeroBanner,
  promoCodes = [],
  taxRate = 0,
  isTaxInclusive = false,
  flatShippingRate,
  freeShippingThreshold,
  storefrontAccentColor,
  storefrontThemeColor,
  storefrontBannerUrl,
  storefrontFontPreset,
  storefrontThemePreset,
  onOpenFullscreen,
  onSaveStorefrontConfig,
}) => {
  const effectiveAccentColor = storefrontAccentColor || storefrontThemeColor;
  const effectiveHeroBanner = storefrontHeroBanner ?? storefrontBannerUrl ?? null;
  const localePrefs = useLocalePreferences({ activeBand, userProfile });
  const activeCurrency = normalizeCurrencyCode(activeBand?.default_currency || activeBand?.currency || localePrefs.currency);
  const stripeCurrency = activeCurrency.toLowerCase();
  const resolvedBandName = labelName || activeBand?.band_name || activeBand?.name || 'Official Store';
  const resolvedBandId = activeBandId || activeBand?.id || '';
  const currencyShippingDefaults = getCurrencyShippingDefaults(activeCurrency);
  const resolvedCommunityBand = useMemo(
    () =>
      (resolvedBandId ? communityBandManager.getById(resolvedBandId) : null) ||
      (resolvedBandName
        ? communityBandManager.findByName(resolvedBandName) || communityBandManager.findMatch(resolvedBandName)
        : null),
    [resolvedBandId, resolvedBandName]
  );
  const isStorefrontComingSoon = useMemo(() => {
    const candidate = activeBand || resolvedCommunityBand;
    return Boolean(candidate && isBandCatalogComingSoon(candidate));
  }, [activeBand, resolvedCommunityBand]);

  const [shippingConfigVersion, setShippingConfigVersion] = useState<number>(0);
  const effectiveBandForShipping = useMemo(() => ({
    ...(activeBand || {}),
    ...(typeof flatShippingRate === 'number' && activeBand?.base_flat_rate == null && activeBand?.flat_shipping_rate == null
      ? { base_flat_rate: flatShippingRate }
      : {}),
    ...(typeof freeShippingThreshold === 'number' && activeBand?.free_shipping_threshold == null
      ? { free_shipping_threshold: freeShippingThreshold }
      : {}),
    ...(typeof taxRate === 'number' && activeBand?.tax_rate == null ? { tax_rate: taxRate } : {}),
  }), [activeBand, flatShippingRate, freeShippingThreshold, taxRate]);

  const [savedBandConfig, setSavedBandConfig] = useState<BandStorefrontSettings>(() =>
    readBandStorefrontConfig(resolvedBandId, effectiveBandForShipping)
  );
  const [bandShippingSettings, setBandShippingSettings] = useState<BandShippingSettings>(() =>
    resolveBandShippingSettings(resolvedBandId, effectiveBandForShipping, activeCurrency)
  );
  const [copiedStoreLink, setCopiedStoreLink] = useState<boolean>(false);
  const [isShippingConfigOpen, setIsShippingConfigOpen] = useState<boolean>(false);
  const [draftFreeThreshold, setDraftFreeThreshold] = useState<string>('');
  const [draftFreeShippingEnabled, setDraftFreeShippingEnabled] = useState<boolean>(true);
  const [draftDigitalOnlyFree, setDraftDigitalOnlyFree] = useState<boolean>(true);
  const [draftFlatShipping, setDraftFlatShipping] = useState<string>('');
  const [draftStandardSurcharge, setDraftStandardSurcharge] = useState<string>('0');
  const [draftHeavySurcharge, setDraftHeavySurcharge] = useState<string>('0');
  const [draftInternationalFlat, setDraftInternationalFlat] = useState<string>('0');
  const [draftTaxRate, setDraftTaxRate] = useState<string>('');
  const [selectedCardVariantById, setSelectedCardVariantById] = useState<Record<string, string>>({});
  const [isInternationalShipping, setIsInternationalShipping] = useState<boolean>(false);

  useEffect(() => {
    setSavedBandConfig(readBandStorefrontConfig(resolvedBandId, effectiveBandForShipping));
    setBandShippingSettings(resolveBandShippingSettings(resolvedBandId, effectiveBandForShipping, activeCurrency));
  }, [resolvedBandId, effectiveBandForShipping, activeCurrency, shippingConfigVersion]);

  useEffect(() => {
    const onShippingUpdated = () => setShippingConfigVersion((v) => v + 1);
    window.addEventListener('nexus_band_shipping_updated', onShippingUpdated);
    return () => window.removeEventListener('nexus_band_shipping_updated', onShippingUpdated);
  }, []);

  const [promoInput, setPromoInput] = useState<string>('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discountType: string; value: number } | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<string>('');
  const [shopCategory, setShopCategory] = useState<string>('all');
  const [shopSearchQuery, setShopSearchQuery] = useState<string>('');
  const [selectedShopItem, setSelectedShopItem] = useState<any>(null);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedQty, setSelectedQty] = useState<number>(1);
  const [pdpImageIdx, setPdpImageIdx] = useState<number>(0);

  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    const stored = readStoredCart();
    if (!resolvedBandId) return [];
    return stored.filter((item: any) => !item?.bandId || item.bandId === resolvedBandId);
  });
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [checkoutStep, setCheckoutStep] = useState<'review' | 'payment' | 'success'>('review');
  const initialPersonalShipping = getInitialPersonalShipping(userProfile);
  const [buyerEmail, setBuyerEmail] = useState<string>(() => resolvePersonalBuyerEmail(userProfile));
  const [buyerAddress, setBuyerAddress] = useState<string>(() =>
    formatPersonalShippingOneLine(initialPersonalShipping)
  );
  const [savePersonalShipping, setSavePersonalShipping] = useState<boolean>(true);
  const [isProcessingPayment, setIsProcessingPayment] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string>('');
  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>('ship');
  const [pickupShowId, setPickupShowId] = useState<string>('');
  const [stockVersion, setStockVersion] = useState<number>(0);
  const [brokenImgMap, setBrokenImgMap] = useState<Record<string, boolean>>({});

  // Hydrate personal email and personal shipping address from authenticated user's profile
  useEffect(() => {
    const emailFromProfile = resolvePersonalBuyerEmail(userProfile);
    if (emailFromProfile) {
      setBuyerEmail((prev) => prev || emailFromProfile);
    }
    let active = true;
    fetchPersonalShippingFromProfile(userProfile).then((hydrated) => {
      if (!active) return;
      const formatted = formatPersonalShippingOneLine(hydrated);
      if (formatted) {
        setBuyerAddress((prev) => prev || formatted);
      }
    });
    return () => {
      active = false;
    };
  }, [userProfile?.id, userProfile?.email]);

  // Audio preview state
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const [previewSecondsLeft, setPreviewSecondsLeft] = useState<number>(30);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthCtxRef = useRef<AudioContext | null>(null);
  const synthTimerRef = useRef<number | null>(null);

  // Hydrate cart for active band when band changes & persist cartItems to nexus_shop_cart_v1
  useEffect(() => {
    if (!resolvedBandId) {
      setCartItems([]);
      return;
    }
    const stored = readStoredCart();
    setCartItems(stored.filter((item: any) => !item?.bandId || item.bandId === resolvedBandId));
  }, [resolvedBandId]);

  useEffect(() => {
    if (!resolvedBandId) return;
    const stored = readStoredCart();
    const otherBandItems = stored.filter((item: any) => item?.bandId && item.bandId !== resolvedBandId);
    const scopedCurrent = cartItems.map((c) => ({ ...c, bandId: c.bandId || resolvedBandId }));
    writeStoredCart([...otherBandItems, ...scopedCurrent]);
  }, [cartItems, resolvedBandId]);

  const upcomingShows = useMemo(
    () => findUpcomingShowsForBand(resolvedBandName, liveEvents),
    [resolvedBandName, liveEvents]
  );

  useEffect(() => {
    if (upcomingShows.length > 0 && !pickupShowId) {
      setPickupShowId(upcomingShows[0].id);
    }
  }, [upcomingShows, pickupShowId]);

  useEffect(() => {
    const onStockUpdate = () => setStockVersion((v) => v + 1);
    window.addEventListener('nexus_shop_stock_updated', onStockUpdate);
    window.addEventListener('nexus_inventory_updated', onStockUpdate);
    return () => {
      window.removeEventListener('nexus_shop_stock_updated', onStockUpdate);
      window.removeEventListener('nexus_inventory_updated', onStockUpdate);
    };
  }, []);

  const stopPreview = () => {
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
  };

  useEffect(() => {
    if (!selectedShopItem) {
      stopPreview();
      setPdpImageIdx(0);
      setSelectedQty(1);
    }
  }, [selectedShopItem]);

  const handleTogglePreview = (trk: { id: string; title: string; audioUrl?: string }) => {
    if (previewTrackId === trk.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setPreviewTrackId(trk.id);
    setPreviewSecondsLeft(30);

    if (trk.audioUrl) {
      const audio = new Audio(trk.audioUrl);
      audioRef.current = audio;
      audio.volume = 0.7;
      audio.play().catch(() => {});
    } else if (typeof window !== 'undefined' && (window.AudioContext || (window as any).webkitAudioContext)) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        synthCtxRef.current = ctx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(110, ctx.currentTime);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
      } catch {
        // ignore audio context restrictions
      }
    }

    synthTimerRef.current = window.setInterval(() => {
      setPreviewSecondsLeft((prev) => {
        if (prev <= 1) {
          stopPreview();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // Compile all available shop items strictly scoped to active band
  const allShopItems = useMemo(() => {
    if (!resolvedBandId) return [];

    const parseNumericPrice = (val: any, fallback: number) => {
      if (val === undefined || val === null || val === '') return fallback;
      const num = Number(val);
      return Number.isFinite(num) && num >= 0 ? num : fallback;
    };

    const releasesList = (Object.values(catalogReleases || {}).flat() as any[]).map((r) => {
      const fmtMeta = extractReleaseFormatMeta(r);
      const releaseTracks =
        Array.isArray(r.tracks) && r.tracks.length > 0
          ? r.tracks
          : Array.isArray(r.digital) && r.digital.length > 0
          ? r.digital
          : undefined;
      const normalizedVariants = getNormalizedReleaseVariants({
        ...r,
        formatPrices: fmtMeta.formatPrices,
        variantStocks: fmtMeta.variantStocks,
      });
      const enabledVariants = normalizedVariants.filter((v) => v.enabled !== false);
      const variantSizes =
        enabledVariants.length > 0
          ? enabledVariants.map((v) => getVariantSelectionKey(v))
          : ['Vinyl LP', 'CD Digipak', 'Cassette Tape'];

      return {
        ...r,
        id: r.id || `rel_${r.title}`,
        name: r.title || r.name,
        price: parseNumericPrice(r.price, fmtMeta.basePrice),
        formatPrices: fmtMeta.formatPrices,
        variants: normalizedVariants.length > 0 ? normalizedVariants : r.variants,
        shipping_class: r.shipping_class || resolveItemShippingClass({ ...r, variants: normalizedVariants }),
        ...(fmtMeta.variantStocks ? { variantStocks: fmtMeta.variantStocks } : {}),
        category: 'media',
        subcategory: r.format ? String(r.format).toLowerCase() : 'vinyl',
        description:
          r.description ||
          `Official physical release on ${r.format || 'Heavyweight Vinyl / CD'}. Includes digital download unlock.`,
        thumbnail: r.cover_url || r.cover_image || r.coverUrl || r.coverImage || r.artwork_url || r.image || r.thumbnail,
        images: r.cover_url || r.cover_image || r.coverUrl ? [r.cover_url || r.cover_image || r.coverUrl] : [],
        fallbackThumbnail: getShopCategoryFallback({ category: 'media' }),
        sizes: variantSizes,
        isLimited: true,
        stock:
          fmtMeta.totalPhysicalStock !== undefined
            ? fmtMeta.totalPhysicalStock
            : r.stock !== undefined
            ? Number(r.stock)
            : 35,
        tracks: releaseTracks,
        brand: r.artist || r.band || resolvedBandName,
        artist: r.artist || r.band || resolvedBandName,
        band_id: r.band_id || resolvedBandId,
      };
    });

    const apparelList = (Object.values(catalogApparel || {}).flat() as any[]).map((a) => {
      const enabledVariants = Array.isArray(a.variants)
        ? a.variants.filter((v: any) => v && v.enabled !== false)
        : [];
      const mappedSizes =
        enabledVariants.length > 0
          ? enabledVariants.map((v: any) => getVariantSelectionKey(v))
          : ['S', 'M', 'L', 'XL', '2XL', '3XL'];
      return {
        ...a,
        id: a.id || `app_${a.name}`,
        name: a.name || a.title,
        price: parseNumericPrice(a.price, 30),
        shipping_class: a.shipping_class || resolveItemShippingClass(a),
        category: 'apparel',
        subcategory: (a.subcategory || a.item_type || 't-shirt').toLowerCase(),
        description: a.description || 'Heavyweight ringspun cotton official artist merchandise.',
        thumbnail: a.image_url || a.image || a.thumbnail,
        images: Array.isArray(a.images) ? a.images : (a.image_url || a.image) ? [a.image_url || a.image] : [],
        fallbackThumbnail: getShopCategoryFallback({ category: 'apparel' }),
        sizes: mappedSizes,
        isLimited: Boolean(a.isLimited || a.is_exclusive),
        stock: a.stock !== undefined ? Number(a.stock) : Number(a.van_stock || 0) + Number(a.table_stock || 0) || 25,
        brand: a.brand || resolvedBandName,
        artist: a.artist || resolvedBandName,
        band_id: a.band_id || resolvedBandId,
      };
    });

    let inventorySource: any[] = Array.isArray(filteredInventory) ? filteredInventory : [];
    if (inventorySource.length === 0 && filteredInventory === undefined) {
      try {
        const scopedRaw = localStorage.getItem(`nexus_core_${resolvedBandId}_inventory_offline`);
        const fallbackRaw = scopedRaw || localStorage.getItem('nexus_master_inventory');
        if (fallbackRaw) {
          const parsed = JSON.parse(fallbackRaw);
          if (Array.isArray(parsed)) inventorySource = parsed;
        }
      } catch {
        // ignore
      }
    }

    const localInventoryList = inventorySource
      .filter((inv: any) => {
        if (!inv) return false;
        if (inv.isStorefrontActive === false || inv.is_storefront_active === false) return false;
        return !inv.band_id || inv.band_id === resolvedBandId;
      })
      .map((inv: any) => {
        const imgUrl = inv.image_url || inv.image || inv.coverUrl || inv.artwork_url || inv.thumbnail;
        const enabledVariants = Array.isArray(inv.variants)
          ? inv.variants.filter((v: any) => v && v.enabled !== false)
          : [];
        const mappedSizes =
          enabledVariants.length > 0
            ? enabledVariants.map((v: any) => getVariantSelectionKey(v))
            : ['S', 'M', 'L', 'XL', '2XL'];
        return {
          ...inv,
          id: inv.id || `inv_${inv.name}`,
          inventoryId: inv.id,
          name: inv.name || inv.title,
          price: parseNumericPrice(inv.price, 25),
          shipping_class: inv.shipping_class || resolveItemShippingClass(inv),
          category:
            (inv.item_type || '').toLowerCase().includes('cd') ||
            (inv.item_type || '').toLowerCase().includes('vinyl') ||
            (inv.item_type || '').toLowerCase().includes('cassette') ||
            (inv.item_type || '').toLowerCase().includes('digital') ||
            (inv.item_type || '').toLowerCase().includes('music')
              ? 'media'
              : 'apparel',
          subcategory: (inv.item_type || 't-shirt').toLowerCase(),
          description:
            inv.description || `Official ${inv.name} direct from ${resolvedBandName}. Tracked delivery included.`,
          thumbnail: imgUrl,
          images: imgUrl ? [imgUrl] : [],
          fallbackThumbnail: getShopCategoryFallback({ category: 'apparel' }),
          sizes: mappedSizes,
          stock:
            inv.stock !== undefined
              ? Number(inv.stock)
              : Number(inv.van_stock || 0) + Number(inv.table_stock || 0),
          brand: inv.artist || inv.band || resolvedBandName,
          artist: inv.artist || inv.band || resolvedBandName,
          band_id: inv.band_id || resolvedBandId,
        };
      });

    const combined = [...localInventoryList, ...releasesList, ...apparelList];
    const matching = combined.filter((item) => isItemBelongingToBandOrSplit(item, resolvedBandId, resolvedBandName));
    if (matching.length > 0) {
      const deduped = deduplicateStorefrontItems(matching);
      return isStorefrontComingSoon
        ? deduped.map((it) => ({ ...it, comingSoon: true, isUnclaimedSeeded: true }))
        : deduped;
    }

    const commBand = resolvedCommunityBand;

    if (commBand && Array.isArray(commBand.discography) && commBand.discography.length > 0) {
      const commComingSoon = isStorefrontComingSoon || isBandCatalogComingSoon(commBand);
      const authenticMediaItems = commBand.discography
        .map((rel: any, idx: number) => {
          const cover = rel.image_url || rel.cover_url || rel.cover_image || rel.coverUrl || rel.coverImage || '';
          const formatName =
            (rel.type || 'album').toLowerCase() === 'ep'
              ? 'EP'
              : (rel.type || 'album').toLowerCase() === 'single'
              ? 'Single'
              : 'Vinyl LP / CD';
          const fmtMeta = extractReleaseFormatMeta({
            ...rel,
            price: (rel.type || '').toLowerCase() === 'single' ? 10 : 25,
          });
          const normalizedVariants = getNormalizedReleaseVariants({
            ...rel,
            price: rel.price ?? ((rel.type || '').toLowerCase() === 'single' ? 10 : 25),
            formatPrices: fmtMeta.formatPrices,
            variantStocks: fmtMeta.variantStocks,
          });
          const enabledVariants = normalizedVariants.filter((v) => v.enabled !== false);
          return {
            id: rel.id || `comm_rel_${idx}`,
            name: `${resolvedBandName} - ${rel.title} (${formatName})`,
            price: fmtMeta.basePrice,
            formatPrices: fmtMeta.formatPrices,
            variants: normalizedVariants.length > 0 ? normalizedVariants : rel.variants,
            shipping_class: rel.shipping_class || resolveItemShippingClass({ ...rel, variants: normalizedVariants }),
            ...(fmtMeta.variantStocks ? { variantStocks: fmtMeta.variantStocks } : {}),
            category: 'media',
            subcategory: (rel.type || '').toLowerCase().includes('vinyl') ? 'vinyl' : 'cds',
            description: `Authentic catalog release by ${resolvedBandName}. Released ${rel.year || ''} via ${rel.label || 'Direct'}.`,
            thumbnail: cover,
            images: cover ? [cover] : [],
            fallbackThumbnail: cover,
            sizes: enabledVariants.length > 0
              ? enabledVariants.map((v) => getVariantSelectionKey(v))
              : ['Vinyl LP', 'CD Digipak', 'Cassette Tape'],
            isLimited: true,
            stock: fmtMeta.totalPhysicalStock ?? 25,
            tracks: Array.isArray(rel.tracks) ? rel.tracks : undefined,
            brand: resolvedBandName,
            artist: resolvedBandName,
            band_id: commBand.id || resolvedBandId,
            ...(commComingSoon ? { comingSoon: true, isUnclaimedSeeded: true } : {}),
          };
        })
        .filter((item) => Boolean(item.thumbnail));

      if (authenticMediaItems.length > 0) return deduplicateStorefrontItems(authenticMediaItems);
    }

    return [];
  }, [catalogReleases, catalogApparel, filteredInventory, resolvedBandId, resolvedBandName, stockVersion, isStorefrontComingSoon, resolvedCommunityBand]);

  const filteredMerchItems = useMemo(() => {
    return allShopItems.filter((item) => {
      if ((item as any).hidden) return false;
      if (storefrontSyncRecord[item.id] === false) return false;

      const searchTarget = `${item.name || ''} ${item.description || ''} ${item.subcategory || ''} ${item.category || ''}`.toLowerCase();
      if (shopSearchQuery && !searchTarget.includes(shopSearchQuery.toLowerCase())) {
        return false;
      }

      return matchesStorefrontCategory(item, shopCategory);
    });
  }, [allShopItems, storefrontSyncRecord, shopSearchQuery, shopCategory]);

  const cartTotalCount = useMemo(() => cartItems.reduce((acc, curr) => acc + curr.quantity, 0), [cartItems]);
  const cartTotalPrice = useMemo(
    () => cartItems.reduce((acc, curr) => acc + curr.price * curr.quantity, 0),
    [cartItems]
  );

  const effectiveFreeThreshold = bandShippingSettings.free_shipping_threshold;
  const effectiveFlatShipping = bandShippingSettings.base_flat_rate;
  const effectiveTaxRate = Number.isFinite(Number(bandShippingSettings.tax_rate)) && Number(bandShippingSettings.tax_rate) >= 0
    ? Number(bandShippingSettings.tax_rate)
    : 0;

  useEffect(() => {
    if (isShippingConfigOpen) {
      setDraftFreeThreshold(String(bandShippingSettings.free_shipping_threshold));
      setDraftFreeShippingEnabled(bandShippingSettings.free_shipping_enabled !== false);
      setDraftDigitalOnlyFree(bandShippingSettings.digital_only_free !== false);
      setDraftFlatShipping(String(bandShippingSettings.base_flat_rate));
      setDraftStandardSurcharge(String(bandShippingSettings.standard_cd_tape_surcharge || 0));
      setDraftHeavySurcharge(String(bandShippingSettings.heavy_vinyl_hoodie_surcharge || 0));
      setDraftInternationalFlat(String(bandShippingSettings.international_flat || 0));
      setDraftTaxRate(String(effectiveTaxRate));
    }
  }, [isShippingConfigOpen, bandShippingSettings, effectiveTaxRate]);

  const handleCopyStoreLink = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const storeUrl = buildBandPublicStorefrontUrl(origin, activeBand, resolvedBandId);
    let copied = false;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(storeUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = storeUrl;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedStoreLink(true);
      window.setTimeout(() => setCopiedStoreLink(false), 2000);
      triggerNotification?.(`Copied storefront link for ${resolvedBandName}`);
    } else {
      triggerNotification?.(`Storefront URL: ${storeUrl}`);
    }
  };

  const handleSaveShippingTaxConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFree = Math.max(0, Number(draftFreeThreshold) || 0);
    const parsedFlat = Math.max(0, Number(draftFlatShipping) || 0);
    const parsedStandardSurcharge = Math.max(0, Number(draftStandardSurcharge) || 0);
    const parsedHeavySurcharge = Math.max(0, Number(draftHeavySurcharge) || 0);
    const parsedInternationalFlat = Math.max(0, Number(draftInternationalFlat) || 0);
    const parsedTax = Math.min(40, Math.max(0, Number(draftTaxRate) || 0));

    const nextSettings: BandShippingSettings = {
      ...bandShippingSettings,
      base_flat_rate: parsedFlat,
      free_shipping_threshold: parsedFree > 0 ? parsedFree : currencyShippingDefaults.freeThreshold,
      free_shipping_enabled: draftFreeShippingEnabled,
      digital_only_free: draftDigitalOnlyFree,
      standard_cd_tape_surcharge: parsedStandardSurcharge,
      heavy_vinyl_hoodie_surcharge: parsedHeavySurcharge,
      international_flat: parsedInternationalFlat,
      tax_rate: parsedTax,
    };

    const nextLegacyConfig: BandStorefrontSettings = {
      freeShippingThreshold: nextSettings.free_shipping_threshold,
      flatShippingRate: nextSettings.base_flat_rate,
      taxRate: nextSettings.tax_rate,
    };

    const persistedRes = resolvedBandId
      ? await saveBandShippingSettingsToSupabase(resolvedBandId, nextSettings, activeCurrency)
      : null;
    const persisted = persistedRes?.settings ?? nextSettings;
    setBandShippingSettings(persisted);
    setSavedBandConfig(nextLegacyConfig);
    if (onSaveStorefrontConfig) {
      await onSaveStorefrontConfig(nextLegacyConfig);
    }
    setIsShippingConfigOpen(false);
    triggerNotification?.(
      `Saved ${resolvedBandName} shipping (${formatCurrency(persisted.base_flat_rate, activeCurrency)}${
        persisted.free_shipping_enabled ? `, free at ${formatCurrency(persisted.free_shipping_threshold, activeCurrency)}+` : ', free shipping off'
      }) & ${persisted.tax_rate ?? 0}% tax.`
    );
  };

  const handleResetShippingTaxDefaults = async () => {
    const defaultSettings: BandShippingSettings = {
      base_flat_rate: currencyShippingDefaults.flatRate,
      free_shipping_threshold: currencyShippingDefaults.freeThreshold,
      free_shipping_enabled: true,
      digital_only_free: true,
      standard_cd_tape_surcharge: 0,
      heavy_vinyl_hoodie_surcharge: 0,
      international_flat: 0,
      carrier_provider: 'flat_rules',
      tax_rate: 0,
    };
    const defaults: BandStorefrontSettings = {
      freeShippingThreshold: currencyShippingDefaults.freeThreshold,
      flatShippingRate: currencyShippingDefaults.flatRate,
      taxRate: 0,
    };
    const persistedRes = resolvedBandId
      ? await saveBandShippingSettingsToSupabase(resolvedBandId, defaultSettings, activeCurrency)
      : null;
    const persisted = persistedRes?.settings ?? defaultSettings;
    setBandShippingSettings(persisted);
    setSavedBandConfig(defaults);
    setDraftFreeThreshold(String(currencyShippingDefaults.freeThreshold));
    setDraftFreeShippingEnabled(true);
    setDraftDigitalOnlyFree(true);
    setDraftFlatShipping(String(currencyShippingDefaults.flatRate));
    setDraftStandardSurcharge('0');
    setDraftHeavySurcharge('0');
    setDraftInternationalFlat('0');
    setDraftTaxRate('0');
    if (onSaveStorefrontConfig) {
      await onSaveStorefrontConfig(defaults);
    }
    triggerNotification?.(`Reset ${resolvedBandName} shipping & tax to currency defaults.`);
  };

  const discountAmount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.discountType === 'percentage') {
      return Math.min(cartTotalPrice, (cartTotalPrice * appliedPromo.value) / 100);
    }
    if (appliedPromo.discountType === 'fixed') {
      return Math.min(cartTotalPrice, appliedPromo.value);
    }
    return 0;
  }, [appliedPromo, cartTotalPrice]);

  const discountedSubtotal = Math.max(0, cartTotalPrice - discountAmount);
  const shippingSummary = useMemo(() => {
    if (cartItems.length === 0) {
      return {
        shippingCost: 0,
        shippingReason: 'empty' as const,
        isDigitalOnly: false,
        appliedSurcharge: 0,
        amountToFreeShipping: bandShippingSettings.free_shipping_enabled ? bandShippingSettings.free_shipping_threshold : 0,
        freeShippingProgress: 0,
      };
    }
    const res = calculateBandGroupShipping({
      items: cartItems,
      subtotal: discountedSubtotal,
      currency: activeCurrency,
      fulfillment: { mode: fulfillmentMode },
      bandSettings: bandShippingSettings,
      isInternational: isInternationalShipping,
      promoFreeShipping: appliedPromo?.discountType === 'free_shipping',
    });
    return {
      shippingCost: res.shippingFee,
      shippingReason: res.shippingReason,
      isDigitalOnly: res.isDigitalOnly,
      appliedSurcharge: res.appliedSurcharge,
      amountToFreeShipping: res.amountToFreeShipping,
      freeShippingProgress: res.freeShippingProgress,
    };
  }, [cartItems, appliedPromo, fulfillmentMode, bandShippingSettings, discountedSubtotal, activeCurrency, isInternationalShipping]);

  const shippingFee = shippingSummary.shippingCost;
  const estimatedTax =
    !isTaxInclusive && effectiveTaxRate > 0 ? (discountedSubtotal * effectiveTaxRate) / 100 : 0;
  const cartGrandTotal = discountedSubtotal + shippingFee + estimatedTax;
  const amountToFreeShipping = shippingSummary.amountToFreeShipping;
  const freeShippingProgress = shippingSummary.freeShippingProgress;

  const handleApplyPromoCode = () => {
    const cleaned = promoInput.trim().toUpperCase();
    if (!cleaned) {
      setAppliedPromo(null);
      setPromoFeedback('');
      return;
    }
    const found = promoCodes.find(
      (p) => p.active && p.code.trim().toUpperCase() === cleaned
    );
    if (!found) {
      setAppliedPromo(null);
      setPromoFeedback('Invalid or inactive promo code.');
      return;
    }
    setAppliedPromo({ code: found.code, discountType: found.discountType, value: found.value });
    setPromoFeedback(`Applied ${found.code}!`);
  };

  const handleAddToCart = (item: any, size?: string) => {
    if (item?.comingSoon || item?.isUnclaimedSeeded || isStorefrontComingSoon) {
      triggerNotification?.('This release is Coming Soon and not yet open for ordering.');
      return;
    }
    const chosenSize = size || (item.sizes && item.sizes.length > 0 ? item.sizes[0] : 'Standard');
    const stockCheck = getItemAvailableStock(item, chosenSize);

    if (stockCheck.isVariantSoldOut) {
      triggerNotification?.(`"${item.name}" (${chosenSize}) is sold out.`);
      return;
    }

    const maxAllowed = !stockCheck.isUnlimited ? stockCheck.variantStock ?? stockCheck.totalStock : null;

    setCartItems((prev) => {
      const existing = prev.find((i) => i.id === item.id && i.size === chosenSize);
      if (existing) {
        const nextQty = maxAllowed !== null ? Math.min(maxAllowed, existing.quantity + selectedQty) : existing.quantity + selectedQty;
        return prev.map((i) =>
          i.id === item.id && i.size === chosenSize ? { ...i, quantity: nextQty, maxStock: maxAllowed } : i
        );
      }
      const clampedQty = maxAllowed !== null ? Math.min(maxAllowed, selectedQty) : selectedQty;
      const numericPrice = getItemFormatPrice(item, chosenSize);
      return [
        ...prev,
        {
          id: item.id,
          productId: item.id,
          bandId: item.band_id || resolvedBandId || undefined,
          name: item.name,
          bandName: resolvedBandName,
          size: chosenSize,
          quantity: clampedQty,
          maxStock: maxAllowed,
          price: numericPrice,
          thumbnail: item.thumbnail || item.fallbackThumbnail,
          image: item.thumbnail || item.fallbackThumbnail,
          fallbackThumbnail: item.fallbackThumbnail,
          category: item.category,
          subcategory: item.subcategory,
          shipping_class: resolveItemShippingClass(item, chosenSize),
        },
      ];
    });
    triggerNotification?.(`Added "${item.name}" (${chosenSize}) to cart`);
    setSelectedQty(1);
  };

  const handleInstantCheckout = (item: any, size?: string) => {
    if (item?.comingSoon || item?.isUnclaimedSeeded || isStorefrontComingSoon) {
      triggerNotification?.('This release is Coming Soon and not yet open for ordering.');
      return;
    }
    const chosenSize = size || (item.sizes && item.sizes.length > 0 ? item.sizes[0] : 'Standard');
    if (getItemAvailableStock(item, chosenSize).isVariantSoldOut) {
      triggerNotification?.(`"${item.name}" (${chosenSize}) is sold out.`);
      return;
    }
    handleAddToCart(item, chosenSize);
    setSelectedShopItem(null);
    setIsCartOpen(true);
    setIsCheckingOut(true);
    setCheckoutStep('review');
  };

  const handleProcessOrder = async () => {
    setCheckoutError('');
    if (!buyerEmail.trim()) {
      setCheckoutError('Please enter a valid contact email address.');
      return;
    }
    if (fulfillmentMode === 'ship' && !buyerAddress.trim()) {
      setCheckoutError('Please enter a shipping address or choose Merch Booth Pickup.');
      return;
    }

    setIsProcessingPayment(true);
    try {
      const matchedShow = upcomingShows.find((s) => s.id === pickupShowId) || upcomingShows[0];
      const sellerUserId = activeBand?.owner_id || activeBand?.user_id || resolvedBandId || undefined;
      const enrichedItems = cartItems.map((c) => ({
        id: c.productId || c.id,
        productId: c.productId || c.id,
        name: c.name,
        price: Number(c.price) || 0,
        quantity: Number(c.quantity) || 1,
        size: c.size,
        bandName: resolvedBandName,
        bandId: resolvedBandId || undefined,
        sellerId: sellerUserId,
        sellerName: resolvedBandName,
        image: c.image || c.thumbnail,
      }));

      const personalName = resolvePersonalBuyerName(userProfile) || 'Customer';
      const shippingPayload =
        fulfillmentMode === 'ship'
          ? {
              name: personalName,
              street: buyerAddress.trim(),
              email: buyerEmail.trim(),
            }
          : {
              name: personalName,
              pickupMode: 'booth_pickup',
              showTitle: matchedShow?.title,
              venue: matchedShow?.venue,
            };

      if (fulfillmentMode === 'ship' && savePersonalShipping && userProfile?.id && buyerAddress.trim()) {
        const parts = buyerAddress.split(',').map((p) => p.trim()).filter(Boolean);
        const streetPart = parts[0] || buyerAddress.trim();
        const cityPart = parts[1] || '';
        const stateZipParts = (parts[2] || '').split(/\s+/).filter(Boolean);
        const statePart = stateZipParts[0] || '';
        const zipPart = stateZipParts.slice(1).join(' ') || parts[3] || '';
        savePersonalShippingToProfile(userProfile, {
          name: personalName,
          street: streetPart,
          city: cityPart,
          state: statePart,
          zip: zipPart,
          phone: String(userProfile?.phone || ''),
        }).catch(() => {});
      }

      const res = await authFetch('/api/payments/create-cart-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cartItems: enrichedItems,
          bandId: resolvedBandId || undefined,
          bandName: resolvedBandName,
          shippingCost: shippingFee,
          taxAmount: estimatedTax,
          discountAmount,
          promoCode: appliedPromo?.code || undefined,
          currency: stripeCurrency,
          customerEmail: buyerEmail.trim(),
          orderType: 'merch',
          shippingAddress: shippingPayload,
          successUrl: `${window.location.origin}/?payment_success=true`,
          cancelUrl: `${window.location.origin}/?payment_canceled=true`,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.freeOrder) {
        setCheckoutStep('success');
        setCartItems([]);
        setIsProcessingPayment(false);
        return;
      }
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'Unable to start Stripe Checkout. Please try again.');
      }

      window.location.assign(data.url);
    } catch (err: any) {
      const msg = err?.message || 'Unable to initialize Stripe Checkout.';
      setCheckoutError(msg);
      triggerNotification?.(msg);
      setIsProcessingPayment(false);
    }
  };

  const pdpImages = selectedShopItem
    ? Array.from(
        new Set(
          [selectedShopItem.thumbnail, ...(Array.isArray(selectedShopItem.images) ? selectedShopItem.images : [])].filter(
            (u) => typeof u === 'string' && u.trim().length > 0
          )
        )
      )
    : [];
  const pdpActiveImg =
    pdpImages[pdpImageIdx] || (selectedShopItem ? getShopCategoryFallback(selectedShopItem) : '');
  const pdpStock = selectedShopItem
    ? getItemAvailableStock(selectedShopItem, selectedSize || undefined)
    : { isUnlimited: true, totalStock: null, variantStock: null, isSoldOut: false, isVariantSoldOut: false };
  const pdpActivePrice = selectedShopItem
    ? getItemFormatPrice(selectedShopItem, selectedSize || undefined)
    : 0;
  const pdpTracks =
    selectedShopItem && isPhysicalMediaItem(selectedShopItem)
      ? resolveItemTracks(selectedShopItem, [], activeBand ? [activeBand] : [])
      : [];

  const fontClass =
    storefrontFontPreset === 'mono'
      ? 'font-mono'
      : storefrontFontPreset === 'serif'
      ? 'font-serif'
      : 'font-sans';
  const themeBgClass =
    storefrontThemePreset === 'light'
      ? 'bg-zinc-100 text-zinc-900'
      : storefrontThemePreset === 'zinc'
      ? 'bg-zinc-950 text-zinc-200'
      : 'bg-[#07080a] text-zinc-300';

  return (
    <div
      className={
        isInline
          ? `w-full ${themeBgClass} flex flex-col rounded-2xl overflow-hidden border border-zinc-900 ${fontClass} relative`
          : `fixed inset-0 z-[10000000] ${themeBgClass} flex flex-col overflow-hidden ${fontClass} pointer-events-auto`
      }
    >
      {storefrontMarquee && storefrontMarquee.trim().length > 0 && (
        <div
          className="w-full px-4 py-1.5 text-center text-[10px] font-mono font-black uppercase tracking-widest text-black shrink-0"
          style={{ backgroundColor: effectiveAccentColor || '#FF9900' }}
        >
          {storefrontMarquee}
        </div>
      )}
      {/* Top Storefront Navbar */}
      <div
        className={
          isInline
            ? 'bg-[#090a0f] border-b border-zinc-800/80 px-3 py-2.5 sm:px-4 flex flex-col gap-2.5 shrink-0'
            : 'bg-[#0b0d12] border-b border-zinc-900 px-4 py-3.5 md:px-6 flex items-center justify-between sticky top-0 z-30 shrink-0'
        }
      >
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {!isInline && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white cursor-pointer shrink-0"
                title="Close Storefront"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`p-2 rounded-xl border shrink-0 ${
                  isInline
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                }`}
                style={
                  effectiveAccentColor && !isInline
                    ? {
                        borderColor: `${effectiveAccentColor}55`,
                        color: effectiveAccentColor,
                        backgroundColor: `${effectiveAccentColor}18`,
                      }
                    : undefined
                }
              >
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xs sm:text-sm font-black tracking-wider text-white uppercase font-mono truncate">
                  {resolvedBandName} Store
                </h1>
                <p className="text-[10px] font-mono text-zinc-400 truncate tabular-nums">
                  Direct Artist Merch ·{' '}
                  {bandShippingSettings.free_shipping_enabled !== false
                    ? `Free Shipping at ${formatCurrency(effectiveFreeThreshold, activeCurrency)}+`
                    : `${formatCurrency(effectiveFlatShipping, activeCurrency)} Flat Shipping`}
                  {bandShippingSettings.digital_only_free ? ' · Digital $0' : ''}
                  {effectiveTaxRate > 0 ? ` · ${effectiveTaxRate}% Tax` : ''}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl border border-zinc-800 cursor-pointer flex items-center gap-2 shrink-0 whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4 text-zinc-300" />
            <span className="text-xs font-mono font-bold text-zinc-200">Cart</span>
            {cartTotalCount > 0 && (
              <span
                className={`text-[10px] font-black px-1.5 py-0.5 rounded font-mono tabular-nums ${
                  isInline ? 'bg-emerald-500 text-black' : 'bg-rose-600 text-white'
                }`}
                style={
                  effectiveAccentColor && !isInline
                    ? { backgroundColor: effectiveAccentColor, color: '#000' }
                    : undefined
                }
              >
                {cartTotalCount}
              </span>
            )}
          </button>
        </div>

        {/* Band-Owner Quick Actions (Inline Workspace Mode) */}
        {isInline && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-900/90">
            <button
              type="button"
              onClick={handleCopyStoreLink}
              className="px-2.5 py-1.5 rounded-lg bg-[#0d1117] hover:bg-zinc-900 border border-emerald-500/35 hover:border-emerald-400 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {copiedStoreLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Store Link</span>
                </>
              )}
            </button>

            {onOpenFullscreen && (
              <button
                type="button"
                onClick={onOpenFullscreen}
                className="px-2.5 py-1.5 rounded-lg bg-[#0d1117] hover:bg-zinc-900 border border-violet-500/35 hover:border-violet-400 text-violet-300 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Open Fullscreen</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsShippingConfigOpen((prev) => !prev)}
              aria-expanded={isShippingConfigOpen}
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                isShippingConfigOpen
                  ? 'bg-violet-500/15 border-violet-400 text-violet-200'
                  : 'bg-[#0d1117] hover:bg-zinc-900 border-zinc-800 hover:border-zinc-700 text-zinc-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Shipping &amp; Tax</span>
            </button>
          </div>
        )}

        {/* Inline Shipping & Tax Quick Drawer */}
        {isInline && isShippingConfigOpen && (
          <form
            onSubmit={handleSaveShippingTaxConfig}
            className="bg-[#0b0d13] border border-violet-500/30 rounded-xl p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-violet-300">
                Storefront Shipping Rules &amp; Tax ({activeCurrency})
              </span>
              <button
                type="button"
                onClick={handleResetShippingTaxDefaults}
                className="text-[10px] font-mono text-zinc-400 hover:text-emerald-300 underline cursor-pointer whitespace-nowrap"
              >
                Reset Defaults
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1 block">
                <span className="block text-[10px] font-mono text-zinc-400">
                  Base Flat Rate ({activeCurrency})
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={draftFlatShipping}
                  onChange={(e) => setDraftFlatShipping(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
              <label className="space-y-1 block">
                <div className="flex items-center justify-between gap-1">
                  <span className="block text-[10px] font-mono text-zinc-400">
                    Free Shipping At ({activeCurrency})
                  </span>
                  <label className="inline-flex items-center gap-1 text-[9px] font-mono text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftFreeShippingEnabled}
                      onChange={(e) => setDraftFreeShippingEnabled(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 accent-emerald-400"
                    />
                    <span>Enabled</span>
                  </label>
                </div>
                <input
                  type="number"
                  min={1}
                  step="any"
                  disabled={!draftFreeShippingEnabled}
                  value={draftFreeThreshold}
                  onChange={(e) => setDraftFreeThreshold(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 disabled:opacity-45 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
              <label className="space-y-1 block">
                <span className="block text-[10px] font-mono text-zinc-400">
                  Sales Tax Rate (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={40}
                  step="0.1"
                  value={draftTaxRate}
                  onChange={(e) => setDraftTaxRate(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="space-y-1 block">
                <span className="block text-[10px] font-mono text-zinc-400">
                  CD / Tape Surcharge ({activeCurrency})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={draftStandardSurcharge}
                  onChange={(e) => setDraftStandardSurcharge(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
              <label className="space-y-1 block">
                <span className="block text-[10px] font-mono text-zinc-400">
                  Heavy Vinyl / Hoodie (+{activeCurrency})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={draftHeavySurcharge}
                  onChange={(e) => setDraftHeavySurcharge(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
              <label className="space-y-1 block">
                <span className="block text-[10px] font-mono text-zinc-400">
                  International Flat ({activeCurrency})
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={draftInternationalFlat}
                  onChange={(e) => setDraftInternationalFlat(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white tabular-nums focus:outline-none"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-[10px] font-mono text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftDigitalOnlyFree}
                  onChange={(e) => setDraftDigitalOnlyFree(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-900 accent-emerald-400"
                />
                <span>Digital-only carts always ship free ($0.00)</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsShippingConfigOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono font-bold text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer"
                >
                  Save Rates
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Main Content */}
      <div
        className={
          isInline
            ? 'p-3 sm:p-4 max-w-5xl mx-auto w-full'
            : 'flex-1 overflow-y-auto px-4 py-6 pb-24 md:px-8 max-w-5xl mx-auto w-full'
        }
      >
        {/* Clean Artist Storefront Banner */}
        <div className={`w-full bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden ${isInline ? 'mb-4' : 'mb-6'}`}>
          {effectiveHeroBanner && (
            <div className={`w-full ${isInline ? 'h-28 sm:h-36' : 'h-36 sm:h-48'} overflow-hidden border-b border-zinc-800 relative`}>
              <img
                src={effectiveHeroBanner}
                alt={`${resolvedBandName} Banner`}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-transparent" />
            </div>
          )}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div
              className="text-[11px] font-mono uppercase tracking-widest text-rose-400"
              style={effectiveAccentColor ? { color: effectiveAccentColor } : undefined}
            >
              Official Storefront · Direct Support
            </div>
            <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white mt-1">
              {resolvedBandName}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Official merch, limited physical pressings with instant digital unlock, and tracked shipping.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Search merch..."
              value={shopSearchQuery}
              onChange={(e) => setShopSearchQuery(e.target.value)}
              className="w-full bg-[#090a0d] border border-zinc-800 focus:border-rose-500 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none font-mono"
            />
            {shopSearchQuery && (
              <button
                type="button"
                onClick={() => setShopSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          </div>
        </div>

        <div className="mb-3 flex items-center justify-between border-b border-zinc-900 pb-2">
          <span className="text-xs font-mono uppercase text-zinc-400 tracking-wider">
            Official Catalog ({filteredMerchItems.length})
          </span>
        </div>

        {/* Category Filter Buttons */}
        <div className={`flex items-center gap-2 ${isInline ? 'mb-3.5' : 'mb-6'} overflow-x-auto pb-1 no-scrollbar`}>
          {[
            { id: 'all', label: 'All' },
            { id: 'drops', label: 'Drops' },
            { id: 'apparel', label: 'Apparel' },
            { id: 'media', label: 'Media' },
          ].map((cat) => (
            <button
              type="button"
              key={`cat-btn-${cat.id}`}
              onClick={() => setShopCategory(cat.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
                shopCategory === cat.id
                  ? isInline
                    ? 'bg-emerald-500 text-black border-emerald-400'
                    : 'bg-rose-600 text-white border-rose-500'
                  : 'bg-[#0b0d13] text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Merch Grid */}
        <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 ${isInline ? 'mb-4' : 'mb-8'} items-stretch`}>
          {filteredMerchItems.map((item, itmIdx) => {
            const idKey = String(item.id || itmIdx);
            const itemCurrency = normalizeCurrencyCode(item.currency || activeCurrency);
            const enabledVariants = Array.isArray(item.variants)
              ? item.variants.filter((v: any) => v && v.enabled !== false && (v.format || v.size))
              : [];
            const isMusicRelease = isPhysicalMediaItem(item) || enabledVariants.some((v: any) => Boolean(v.format));
            const formatPillKeys: string[] = isMusicRelease
              ? enabledVariants.length > 0
                ? enabledVariants.map((v: any) => getVariantSelectionKey(v))
                : Array.isArray(item.sizes)
                ? item.sizes
                : []
              : [];
            const explicitSelection = selectedCardVariantById[idKey];
            const activePillKey =
              explicitSelection && formatPillKeys.includes(explicitSelection)
                ? explicitSelection
                : formatPillKeys[0] || undefined;

            const activeVariantStock = activePillKey
              ? getItemAvailableStock(item, activePillKey)
              : getItemAvailableStock(item);
            const cardOverallStock = getItemAvailableStock(item);
            const activeVariantPrice = activePillKey
              ? getItemFormatPrice(item, activePillKey)
              : Number(item.price || 0);
            const displayedPriceText = explicitSelection
              ? formatCurrency(activeVariantPrice, itemCurrency)
              : getItemFormatPriceRange(item, itemCurrency);
            const hasFailed = Boolean(brokenImgMap[idKey]);
            const imgSrc = item.thumbnail || item.fallbackThumbnail || getShopCategoryFallback(item);
            const isComingSoonItem = Boolean(item.comingSoon || item.isUnclaimedSeeded || isStorefrontComingSoon);

            return (
              <div
                key={`pub-item-${idKey}-${itmIdx}`}
                onClick={() => {
                  setSelectedShopItem(item);
                  if (explicitSelection) {
                    setSelectedSize(explicitSelection);
                  } else if (Array.isArray(item.sizes) && item.sizes.length > 0) {
                    const firstAvail = item.sizes.find((s: string) => !getItemAvailableStock(item, s).isVariantSoldOut);
                    setSelectedSize(firstAvail || item.sizes[0]);
                  }
                }}
                className="bg-[#0b0c10] border border-zinc-900 hover:border-zinc-700 rounded-xl overflow-hidden transition-colors flex flex-col h-full cursor-pointer group"
              >
                <div className="relative aspect-square bg-zinc-950 overflow-hidden flex items-center justify-center">
                  {!hasFailed && imgSrc ? (
                    <img
                      src={imgSrc}
                      onError={() => setBrokenImgMap((prev) => ({ ...prev, [idKey]: true }))}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-contain p-3 group-hover:scale-105 transition-transform duration-300 ${
                        cardOverallStock.isSoldOut ? 'opacity-40 grayscale' : ''
                      }`}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-700">
                      <ShoppingBag className="w-8 h-8" />
                    </div>
                  )}

                  {cardOverallStock.isSoldOut && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                      <span className="px-3 py-1 bg-zinc-950 border border-zinc-700 text-xs font-mono font-bold uppercase text-zinc-200 rounded">
                        Sold Out
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2 border-t border-zinc-900/80">
                  <div>
                    <div className="text-[11px] text-zinc-500 capitalize truncate">
                      {item.subcategory || item.category}
                      {isPhysicalMediaItem(item) ? ' · + Digital' : ''}
                    </div>
                    <h3 className="text-sm font-bold text-white mt-1 leading-snug line-clamp-2 group-hover:text-rose-400 transition-colors">
                      {item.name}
                    </h3>

                    {isMusicRelease && formatPillKeys.length > 0 && !isComingSoonItem && (
                      <div className="flex flex-wrap gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
                        {formatPillKeys.map((pillKey) => {
                          const vStock = getItemAvailableStock(item, pillKey);
                          const isSelectedPill =
                            explicitSelection === pillKey || (!explicitSelection && pillKey === formatPillKeys[0]);
                          const shortLabel = getCanonicalFormatPillLabel(pillKey);
                          const hasCustomEdition = pillKey.includes('·');
                          return (
                            <button
                              type="button"
                              key={`${idKey}-pill-${pillKey}`}
                              disabled={vStock.isVariantSoldOut}
                              title={pillKey}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCardVariantById((prev) => ({ ...prev, [idKey]: pillKey }));
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase transition-colors cursor-pointer disabled:opacity-35 disabled:line-through ${
                                isSelectedPill
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                  : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                              }`}
                            >
                              {hasCustomEdition ? pillKey : shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1 font-mono tabular-nums">
                    {isComingSoonItem ? (
                      <span className="w-full py-1 px-2 rounded-lg bg-[#09090b] border border-amber-500/35 text-amber-300 text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>Coming Soon</span>
                      </span>
                    ) : (
                      <>
                        <div className="flex items-baseline justify-between gap-1.5">
                          <span className="text-sm font-black text-white">
                            {displayedPriceText}
                          </span>
                          {activeVariantStock.isUnlimited ? (
                            <span className="text-[10px] text-emerald-400">Unlimited</span>
                          ) : activeVariantStock.isVariantSoldOut ? (
                            <span className="text-[10px] text-red-400">Sold out</span>
                          ) : activeVariantStock.variantStock !== null && activeVariantStock.variantStock <= 5 ? (
                            <span className="text-[10px] text-rose-400">Only {activeVariantStock.variantStock} left</span>
                          ) : !cardOverallStock.isUnlimited &&
                            cardOverallStock.totalStock !== null &&
                            cardOverallStock.totalStock > 0 &&
                            cardOverallStock.totalStock <= 5 ? (
                            <span className="text-[10px] text-rose-400">Only {cardOverallStock.totalStock} left</span>
                          ) : null}
                        </div>
                        {isMusicRelease && formatPillKeys.length > 0 && (
                          <button
                            type="button"
                            disabled={activeVariantStock.isVariantSoldOut}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddToCart(item, activePillKey);
                            }}
                            className="w-full py-1 rounded-lg bg-[#090a0f] hover:bg-emerald-500/15 border border-zinc-800 hover:border-emerald-400/60 disabled:opacity-35 text-[10px] font-mono font-bold uppercase text-emerald-300 cursor-pointer transition-colors"
                          >
                            + Add {activePillKey ? getCanonicalFormatPillLabel(activePillKey) : 'Item'}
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

        {/* Empty State */}
        {filteredMerchItems.length === 0 && (
          <div className={`text-center ${isInline ? 'py-8 mb-3' : 'py-14 mb-8'} px-4 bg-zinc-950/60 border border-zinc-900 rounded-2xl space-y-2.5`}>
            <ShoppingBag className="w-8 h-8 text-zinc-600 mx-auto" />
            {allShopItems.length === 0 ? (
              <>
                <p className="text-sm font-bold text-zinc-200 uppercase font-mono">
                  This artist has not uploaded any items yet
                </p>
                <p className="text-xs text-zinc-500 max-w-md mx-auto">
                  {resolvedBandName} hasn&apos;t published merchandise or physical releases to this storefront yet.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-zinc-300 uppercase font-mono">No matching items found</p>
                <button
                  type="button"
                  onClick={() => {
                    setShopCategory('all');
                    setShopSearchQuery('');
                  }}
                  className="mt-2 px-4 py-2 bg-zinc-900 border border-zinc-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              </>
            )}
          </div>
        )}

        {/* Storefront Footer */}
        {isInline ? (
          <div className="pt-3 border-t border-zinc-900 grid grid-cols-3 gap-1.5 sm:gap-2 text-left">
            <div className="flex items-center gap-1.5 sm:gap-2 bg-[#0b0d13] border border-zinc-800/90 px-2 py-1.5 sm:px-3 sm:py-2 rounded-lg min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-[9px] sm:text-[10px] font-bold text-white uppercase font-mono truncate">
                  Direct Support
                </h4>
                <p className="text-[9px] text-zinc-400 truncate">100% to artist</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 bg-[#0b0d13] border border-zinc-800/90 px-2 py-1.5 sm:px-3 sm:py-2 rounded-lg min-w-0">
              <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-[9px] sm:text-[10px] font-bold text-white uppercase font-mono truncate tabular-nums">
                  {bandShippingSettings.free_shipping_enabled !== false
                    ? `Free ${formatCurrency(effectiveFreeThreshold, activeCurrency)}+`
                    : `${formatCurrency(effectiveFlatShipping, activeCurrency)} Flat`}
                </h4>
                <p className="text-[9px] text-zinc-400 truncate tabular-nums">
                  {bandShippingSettings.digital_only_free
                    ? `Digital ${formatCurrency(0, activeCurrency)} · `
                    : ''}
                  {formatCurrency(effectiveFlatShipping, activeCurrency)} base
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 bg-[#0b0d13] border border-zinc-800/90 px-2 py-1.5 sm:px-3 sm:py-2 rounded-lg min-w-0">
              <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-violet-400 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-[9px] sm:text-[10px] font-bold text-white uppercase font-mono truncate">
                  SSL Checkout
                </h4>
                <p className="text-[9px] text-zinc-400 truncate">Encrypted pay</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="pt-8 border-t border-zinc-900 grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
            <div className="flex items-center gap-3 bg-zinc-950/60 border border-zinc-900 p-3.5 rounded-xl">
              <ShieldCheck className="w-5 h-5 text-rose-500 shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-white uppercase font-mono">Direct Artist Support</h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">Proceeds go directly to {resolvedBandName}.</p>
              </div>
            </div>

            <div className="flex items-center gap-3 bg-zinc-950/60 border border-zinc-900 p-3.5 rounded-xl">
              <Truck className="w-5 h-5 text-rose-500 shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-white uppercase font-mono">
                  {bandShippingSettings.free_shipping_enabled !== false
                    ? `Free Shipping at ${formatCurrency(effectiveFreeThreshold, activeCurrency)}+`
                    : `Flat Rate Shipping (${formatCurrency(effectiveFlatShipping, activeCurrency)})`}
                </h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  {bandShippingSettings.digital_only_free ? `Digital-only orders ship free · ` : ''}
                  {formatCurrency(effectiveFlatShipping, activeCurrency)} base shipping, or {formatCurrency(0, activeCurrency)} booth pickup.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 bg-zinc-950/60 border border-zinc-900 p-3.5 rounded-xl">
              <CreditCard className="w-5 h-5 text-rose-500 shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-white uppercase font-mono">Encrypted Checkout</h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">256-bit SSL secured checkout &amp; order receipts.</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Product Detail Modal */}
      <AnimatePresence>
        {selectedShopItem && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-[10000005] flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-[#0c0d10] border border-zinc-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl relative flex flex-col max-h-[90vh]"
            >
              <button
                type="button"
                onClick={() => setSelectedShopItem(null)}
                className="absolute top-4 right-4 z-20 bg-black/70 hover:bg-zinc-900 text-zinc-300 hover:text-white p-2 rounded-full border border-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="overflow-y-auto flex-1 p-5 space-y-5">
                {/* Multi-Image Frame */}
                <div className="relative w-full aspect-video bg-zinc-950 rounded-xl overflow-hidden flex items-center justify-center border border-zinc-900">
                  <img
                    src={pdpActiveImg}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = getShopCategoryFallback(selectedShopItem);
                    }}
                    alt={selectedShopItem.name}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain p-4"
                  />
                  {pdpImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPdpImageIdx((i) => (i - 1 + pdpImages.length) % pdpImages.length)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 border border-zinc-800 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPdpImageIdx((i) => (i + 1) % pdpImages.length)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/75 border border-zinc-800 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                <div>
                  <div className="text-xs text-zinc-400 font-mono">
                    {selectedShopItem.subcategory || selectedShopItem.category} · {resolvedBandName}
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <h3 className="text-lg font-black text-white">{selectedShopItem.name}</h3>
                    {selectedShopItem.comingSoon || selectedShopItem.isUnclaimedSeeded || isStorefrontComingSoon ? (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-300 text-xs font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0">
                        <Clock className="w-3.5 h-3.5" /> Coming Soon
                      </span>
                    ) : (
                      <span className="text-lg font-black text-rose-400 font-mono tabular-nums">
                        {formatCurrency(pdpActivePrice, normalizeCurrencyCode(selectedShopItem.currency || activeCurrency))}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed">{selectedShopItem.description}</p>
                  {(selectedShopItem.comingSoon || selectedShopItem.isUnclaimedSeeded || isStorefrontComingSoon) && (
                    <p className="text-[11px] text-amber-300/80 mt-2 font-mono">
                      Pricing and ordering will open once {resolvedBandName} claims this profile.
                    </p>
                  )}
                </div>

                {/* 30s Audio Previews for Physical Releases */}
                {isPhysicalMediaItem(selectedShopItem) && (
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <Music className="w-3.5 h-3.5 text-rose-400" /> Track Previews (30s)
                        {pdpTracks.length > 0 && (
                          <span className="text-[10px] font-mono text-zinc-500">({pdpTracks.length})</span>
                        )}
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400">+ Digital Unlock</span>
                    </div>
                    {pdpTracks.length > 0 ? (
                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {pdpTracks.map((trk) => {
                          const playing = previewTrackId === trk.id;
                          return (
                            <button
                              type="button"
                              key={trk.id}
                              onClick={() => handleTogglePreview(trk)}
                              className="w-full px-2.5 py-2 rounded-lg bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-200 flex items-center justify-between cursor-pointer hover:border-zinc-700"
                            >
                              <span className="flex items-center gap-2 truncate">
                                {playing ? <Pause className="w-3.5 h-3.5 text-rose-400 shrink-0" /> : <Play className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                                <span className="truncate">{trk.num}. {trk.title}</span>
                              </span>
                              <span className="font-mono text-[11px] text-zinc-400 shrink-0 ml-2">
                                {playing ? `${previewSecondsLeft}s` : trk.duration}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleTogglePreview({ id: `pub_${selectedShopItem.id}`, title: selectedShopItem.name })}
                        className="w-full px-2.5 py-2 rounded-lg bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-200 flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          {previewTrackId === `pub_${selectedShopItem.id}` ? (
                            <Pause className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <Play className="w-3.5 h-3.5 text-zinc-400" />
                          )}
                          <span>Preview 30s Audio Sample</span>
                        </span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {previewTrackId === `pub_${selectedShopItem.id}` ? `${previewSecondsLeft}s` : '0:30'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Size / Format Selector with Live Variant Stock & Format Price */}
                {Array.isArray(selectedShopItem.sizes) && selectedShopItem.sizes.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-[10px] font-mono uppercase text-zinc-400">Select Size / Format</label>
                      {pdpStock.isUnlimited ? (
                        <span className="text-[11px] font-mono text-emerald-400">Unlimited Stock</span>
                      ) : pdpStock.variantStock !== null ? (
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums">{pdpStock.variantStock} left</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedShopItem.sizes.map((s: string) => {
                        const vStock = getItemAvailableStock(selectedShopItem, s);
                        const fmtPrice = getItemFormatPrice(selectedShopItem, s);
                        const showFmtPrice = isPhysicalMediaItem(selectedShopItem) || Array.isArray(selectedShopItem.variants);
                        return (
                          <button
                            type="button"
                            key={`size-opt-${s}`}
                            disabled={vStock.isVariantSoldOut}
                            onClick={() => {
                              setSelectedSize(s);
                              if (!vStock.isUnlimited && vStock.variantStock !== null && vStock.variantStock > 0) {
                                setSelectedQty((prev) => Math.min(prev, vStock.variantStock!));
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold uppercase cursor-pointer disabled:opacity-35 disabled:line-through flex items-center gap-1.5 ${
                              selectedSize === s
                                ? 'bg-rose-600 text-white border border-rose-500'
                                : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-zinc-700'
                            }`}
                          >
                            <span>{s}</span>
                            {showFmtPrice && !(selectedShopItem.comingSoon || selectedShopItem.isUnclaimedSeeded || isStorefrontComingSoon) && (
                              <span className={`text-[10px] tabular-nums ${selectedSize === s ? 'text-rose-100' : 'text-zinc-400'}`}>
                                {formatCurrency(fmtPrice, normalizeCurrencyCode(selectedShopItem.currency || activeCurrency))}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedShopItem.comingSoon || selectedShopItem.isUnclaimedSeeded || isStorefrontComingSoon ? (
                  <div className="pt-2">
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 bg-[#121216] border border-amber-500/40 text-amber-300 text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-not-allowed font-mono"
                    >
                      <Clock className="w-4 h-4" /> Coming Soon — Not Yet Available
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Quantity Stepper capped at live stock */}
                    <div className="flex items-center gap-3 pt-1">
                      <span className="text-xs uppercase text-zinc-400 font-mono">Quantity:</span>
                      <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl p-1">
                        <button
                          type="button"
                          onClick={() => setSelectedQty(Math.max(1, selectedQty - 1))}
                          className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-3 text-xs font-mono font-bold text-white tabular-nums">{selectedQty}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const cap = pdpStock.isUnlimited
                              ? 8
                              : Math.max(1, pdpStock.variantStock ?? pdpStock.totalStock ?? 8);
                            setSelectedQty(Math.min(cap, selectedQty + 1));
                          }}
                          className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="pt-2 flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={pdpStock.isVariantSoldOut}
                        onClick={() => handleInstantCheckout(selectedShopItem, selectedSize)}
                        className="w-full py-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer font-mono"
                      >
                        <Zap className="w-4 h-4 fill-white" />{' '}
                        {pdpStock.isVariantSoldOut ? 'Sold Out' : '1-Tap Checkout'}
                      </button>
                      <button
                        type="button"
                        disabled={pdpStock.isVariantSoldOut}
                        onClick={() => {
                          handleAddToCart(selectedShopItem, selectedSize);
                          setSelectedShopItem(null);
                        }}
                        className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-zinc-200 text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 border border-zinc-800 cursor-pointer font-mono"
                      >
                        <ShoppingCart className="w-4 h-4" /> Add to Cart
                      </button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Slide-Over Cart & Checkout Drawer */}
      <AnimatePresence>
        {isCartOpen && (
          <div className="fixed inset-0 z-[10000010] flex justify-end bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="w-full max-w-md bg-[#0c0e12] border-l border-zinc-800 h-full flex flex-col shadow-2xl relative"
            >
              <div className="p-4 border-b border-zinc-900 flex items-center justify-between bg-zinc-950/50">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-rose-500" />
                  <h3 className="text-sm font-black text-white uppercase font-mono tabular-nums">
                    Your Bag ({cartTotalCount})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCartOpen(false);
                    setIsCheckingOut(false);
                    setCheckoutStep('review');
                  }}
                  className="p-1.5 bg-zinc-900 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white border border-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {checkoutStep === 'success' ? (
                  <div className="py-12 text-center space-y-4">
                    <div className="w-14 h-14 rounded-full bg-emerald-950/60 border border-emerald-500 flex items-center justify-center mx-auto text-emerald-400">
                      <CheckCircle2 className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-black text-white uppercase font-mono">Order Confirmed</h3>
                    <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                      Thank you for supporting {resolvedBandName}. Your receipt{fulfillmentMode === 'booth_pickup' ? ' and Booth Pickup barcode pass are' : ' is'} saved in My Collections & sent to <strong className="text-white">{buyerEmail}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCartItems([]);
                        setIsCartOpen(false);
                        setIsCheckingOut(false);
                        setCheckoutStep('review');
                      }}
                      className="px-6 py-2.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold uppercase rounded-xl font-mono cursor-pointer"
                    >
                      Continue Browsing
                    </button>
                  </div>
                ) : isCheckingOut ? (
                  <div className="space-y-4">
                    <div className="bg-zinc-950 p-3.5 rounded-xl border border-zinc-800 space-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex justify-between text-zinc-400">
                        <span>Subtotal</span>
                        <span className="text-white">{formatCurrency(cartTotalPrice, activeCurrency)}</span>
                      </div>
                      {discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-400">
                          <span>Promo ({appliedPromo?.code})</span>
                          <span>-{formatCurrency(discountAmount, activeCurrency)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-zinc-400">
                        <span>
                          {fulfillmentMode === 'booth_pickup'
                            ? 'Merch Booth Pickup'
                            : shippingSummary.shippingReason === 'digital_only_free'
                            ? 'Shipping (Digital Only)'
                            : shippingSummary.appliedSurcharge > 0
                            ? `Shipping (incl. +${formatCurrency(shippingSummary.appliedSurcharge, activeCurrency)} heavy/class)`
                            : 'Shipping'}
                        </span>
                        <span className={shippingFee === 0 ? 'text-emerald-400 font-bold' : 'text-white'}>
                          {shippingFee === 0 ? 'FREE' : formatCurrency(shippingFee, activeCurrency)}
                        </span>
                      </div>
                      {fulfillmentMode === 'ship' && !shippingSummary.isDigitalOnly && bandShippingSettings.international_flat > 0 && (
                        <label className="flex items-center justify-between text-[10px] text-zinc-400 pt-1 cursor-pointer">
                          <span>International Destination ({formatCurrency(bandShippingSettings.international_flat, activeCurrency)} flat)</span>
                          <input
                            type="checkbox"
                            checked={isInternationalShipping}
                            onChange={(e) => setIsInternationalShipping(e.target.checked)}
                            className="rounded border-zinc-700 bg-zinc-900 accent-violet-400"
                          />
                        </label>
                      )}
                      {estimatedTax > 0 && (
                        <div className="flex justify-between text-zinc-400">
                          <span>Tax ({effectiveTaxRate}%)</span>
                          <span className="text-white">{formatCurrency(estimatedTax, activeCurrency)}</span>
                        </div>
                      )}
                      <div className="flex justify-between pt-1.5 border-t border-zinc-800 text-sm font-black">
                        <span className="text-white">Total</span>
                        <span className="text-rose-400">{formatCurrency(cartGrandTotal, activeCurrency)}</span>
                      </div>
                    </div>

                    {promoCodes.length > 0 && (
                      <div className="space-y-1">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={promoInput}
                            onChange={(e) => setPromoInput(e.target.value)}
                            placeholder="Promo code"
                            className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-amber-500"
                          />
                          <button
                            type="button"
                            onClick={handleApplyPromoCode}
                            className="px-3 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-xl text-[10px] font-mono font-bold uppercase text-white cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                        {promoFeedback && (
                          <div className={`text-[10px] font-mono ${appliedPromo ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {promoFeedback}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-3">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-zinc-400 mb-1">
                          Contact Email *
                        </label>
                        <input
                          type="email"
                          required
                          value={buyerEmail}
                          onChange={(e) => setBuyerEmail(e.target.value)}
                          placeholder="fan@bandnexus.com"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono"
                        />
                      </div>

                      {fulfillmentMode === 'ship' && (
                        <div className="space-y-2">
                          <label className="block text-[10px] font-mono uppercase text-zinc-400 mb-1">
                            Shipping Street Address *
                          </label>
                          <textarea
                            rows={2}
                            value={buyerAddress}
                            onChange={(e) => setBuyerAddress(e.target.value)}
                            placeholder="123 Main St, Apt 4B, City, State, ZIP"
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono"
                          />
                          {userProfile?.id && (
                            <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={savePersonalShipping}
                                onChange={(e) => setSavePersonalShipping(e.target.checked)}
                                className="rounded border-zinc-700 bg-zinc-900 text-rose-500 focus:ring-rose-500"
                              />
                              <span>Save as my personal shipping address</span>
                            </label>
                          )}
                        </div>
                      )}

                      <div className="p-3 bg-zinc-950 border border-zinc-900 rounded-xl flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                        <Lock className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                        <span>Stripe Protected Payout Checkout</span>
                      </div>

                      {checkoutError && (
                        <div className="p-3 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/50 text-xs text-rose-200 font-mono">
                          {checkoutError}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isProcessingPayment}
                        onClick={handleProcessOrder}
                        className="w-full py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xl font-mono cursor-pointer"
                      >
                        {isProcessingPayment
                          ? 'Connecting to Stripe...'
                          : `Pay ${formatCurrency(cartGrandTotal, activeCurrency)} via Stripe`}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsCheckingOut(false)}
                        className="w-full py-2 text-zinc-400 hover:text-white text-xs font-mono cursor-pointer"
                      >
                        ← Back to Cart
                      </button>
                    </div>
                  </div>
                ) : cartItems.length === 0 ? (
                  <div className="py-16 text-center space-y-3">
                    <ShoppingBag className="w-10 h-10 text-zinc-700 mx-auto" />
                    <p className="text-xs font-mono uppercase text-zinc-500">Your cart is empty</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Free Shipping Threshold Progress */}
                    {fulfillmentMode === 'ship' && (
                      shippingSummary.isDigitalOnly ? (
                        <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-3 flex items-center justify-between text-[11px] font-mono">
                          <span className="text-emerald-300">Digital-only order · Always ships free</span>
                          <span className="text-emerald-400 font-bold">{formatCurrency(0, activeCurrency)}</span>
                        </div>
                      ) : bandShippingSettings.free_shipping_enabled !== false ? (
                        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                          <div className="flex justify-between text-[11px] font-mono">
                            <span className="text-zinc-300">
                              {amountToFreeShipping > 0
                                ? `Add ${formatCurrency(amountToFreeShipping, activeCurrency)} for FREE shipping`
                                : `Free shipping unlocked (${formatCurrency(effectiveFreeThreshold, activeCurrency)}+)`}
                            </span>
                            <span className="text-emerald-400 font-bold">{freeShippingProgress}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                amountToFreeShipping === 0 ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${freeShippingProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : null
                    )}

                    {/* Optional Merch Booth Pickup Selector */}
                    {upcomingShows.length > 0 && (
                      <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 space-y-2">
                        <div className="grid grid-cols-2 gap-1 bg-zinc-900 p-1 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setFulfillmentMode('ship')}
                            className={`py-1.5 text-[11px] font-bold rounded cursor-pointer ${
                              fulfillmentMode === 'ship' ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                            }`}
                          >
                            Ship ({shippingSummary.shippingCost === 0 ? 'Free' : formatCurrency(shippingSummary.shippingCost, activeCurrency)})
                          </button>
                          <button
                            type="button"
                            onClick={() => setFulfillmentMode('booth_pickup')}
                            className={`py-1.5 text-[11px] font-bold rounded cursor-pointer flex items-center justify-center gap-1 ${
                              fulfillmentMode === 'booth_pickup'
                                ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                                : 'text-zinc-400'
                            }`}
                          >
                            <MapPin className="w-3 h-3" /> Show Pickup ({formatCurrency(0, activeCurrency)})
                          </button>
                        </div>
                        {fulfillmentMode === 'booth_pickup' && (
                          <select
                            value={pickupShowId}
                            onChange={(e) => setPickupShowId(e.target.value)}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                          >
                            {upcomingShows.map((sh) => (
                              <option key={sh.id} value={sh.id}>
                                {sh.title} · {sh.venue} ({sh.date})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    {cartItems.map((c, cIdx) => (
                      <div
                        key={`cart-row-${c.id}-${c.size}-${cIdx}`}
                        className="bg-zinc-950 p-3 rounded-xl border border-zinc-900 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg bg-black border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center p-1">
                            <img
                              src={c.thumbnail || c.fallbackThumbnail}
                              alt={c.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-white truncate">{c.name}</h4>
                            <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                              <span>{c.size}</span>
                              <span>·</span>
                              <span className="text-rose-400">{formatCurrency(c.price, activeCurrency)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (c.quantity <= 1) {
                                  setCartItems((prev) => prev.filter((_, idx) => idx !== cIdx));
                                } else {
                                  setCartItems((prev) =>
                                    prev.map((item, idx) =>
                                      idx === cIdx ? { ...item, quantity: item.quantity - 1 } : item
                                    )
                                  );
                                }
                              }}
                              className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2 text-xs font-mono text-white font-bold tabular-nums">
                              {c.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={c.maxStock !== undefined && c.maxStock !== null && c.quantity >= c.maxStock}
                              onClick={() =>
                                setCartItems((prev) =>
                                  prev.map((item, idx) =>
                                    idx === cIdx
                                      ? {
                                          ...item,
                                          quantity:
                                            item.maxStock !== undefined && item.maxStock !== null
                                              ? Math.min(item.maxStock, item.quantity + 1)
                                              : item.quantity + 1,
                                        }
                                      : item
                                  )
                                )
                              }
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setCartItems((prev) => prev.filter((_, idx) => idx !== cIdx))}
                            className="p-1.5 text-zinc-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isCheckingOut && cartItems.length > 0 && checkoutStep !== 'success' && (
                <div className="p-4 border-t border-zinc-900 bg-zinc-950/90 space-y-2.5 font-mono tabular-nums">
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>Subtotal</span>
                    <span>{formatCurrency(cartTotalPrice, activeCurrency)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-zinc-400">
                    <span>
                      {fulfillmentMode === 'booth_pickup'
                        ? 'Merch Booth Pickup'
                        : shippingSummary.shippingReason === 'digital_only_free'
                        ? 'Shipping (Digital Only)'
                        : shippingSummary.appliedSurcharge > 0
                        ? `Shipping (+${formatCurrency(shippingSummary.appliedSurcharge, activeCurrency)} surcharge)`
                        : 'Shipping'}
                    </span>
                    <span className={shippingFee === 0 ? 'text-emerald-400 font-bold' : ''}>
                      {shippingFee === 0 ? 'FREE' : formatCurrency(shippingFee, activeCurrency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-black pt-1 border-t border-zinc-900">
                    <span className="text-white">Total</span>
                    <span className="text-rose-400">{formatCurrency(cartGrandTotal, activeCurrency)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCheckingOut(true)}
                    className="w-full py-3 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Zap className="w-4 h-4 fill-white" /> Proceed to Checkout ({formatCurrency(cartGrandTotal, activeCurrency)})
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default PublicStorefrontView;
