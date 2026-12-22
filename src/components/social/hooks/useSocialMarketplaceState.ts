import { useState, useEffect, useCallback } from 'react';
import {
  readStoredCart,
  writeStoredCart,
  getItemAvailableStock,
  getItemFormatPrice,
  isSameCartVariantLine,
  readSavedForLaterItems,
  writeSavedForLaterItems,
  syncSavedForLaterFromSupabase,
  type CartFulfillmentMap,
  type SavedCartItem,
  type SavedItemChangeStatus,
} from '../../../services/shopCommerceService';
import {
  normalizeScopeId,
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

const FLOATING_CART_DISMISSED_SCOPE_BASE = 'nexus_floating_cart_dismissed_v1';
const FLOATING_CART_DISMISSED_GUEST_KEY = 'nexus_floating_cart_dismissed_guest_v1';

function readFloatingCartDismissed(userId?: string | null): boolean {
  try {
    const cleanUid = normalizeScopeId(userId);
    const raw = cleanUid
      ? readScopedStorageItem(FLOATING_CART_DISMISSED_SCOPE_BASE, cleanUid)
      : typeof window !== 'undefined'
        ? localStorage.getItem(FLOATING_CART_DISMISSED_GUEST_KEY)
        : null;
    return raw === 'true';
  } catch {
    return false;
  }
}

function writeFloatingCartDismissed(dismissed: boolean, userId?: string | null): void {
  const val = dismissed ? 'true' : 'false';
  const cleanUid = normalizeScopeId(userId);
  try {
    if (cleanUid) {
      writeScopedStorageItem(FLOATING_CART_DISMISSED_SCOPE_BASE, cleanUid, val);
    } else if (typeof window !== 'undefined') {
      localStorage.setItem(FLOATING_CART_DISMISSED_GUEST_KEY, val);
    }
  } catch {
    // ignore storage errors
  }
}

export interface UseSocialMarketplaceStateParams {
  userId?: string | null;
  triggerNotification?: (msg: string) => void;
}

export function useSocialMarketplaceState({
  userId,
  triggerNotification,
}: UseSocialMarketplaceStateParams) {
  // Checkout & Purchasing
  const [checkoutItem, setCheckoutItem] = useState<{ type: 'merch' | 'ticket' | 'music' | 'cart'; data: any } | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<any | null>(null);
  const [selectedSize, setSelectedSize] = useState('M');
  const [quantity, setQuantity] = useState(1);
  const [purchaseStep, setPurchaseStep] = useState<'details' | 'processing' | 'success'>('details');
  const [shippingName, setShippingName] = useState('');
  const [shippingStreet, setShippingStreet] = useState('');
  const [shippingCity, setShippingCity] = useState('');
  const [shippingState, setShippingState] = useState('');
  const [shippingZip, setShippingZip] = useState('');
  const [shippingPhone, setShippingPhone] = useState('');
  const [shippingErrors, setShippingErrors] = useState<any>({});

  // Song Share Modal
  const [showSongShareModal, setShowSongShareModal] = useState(false);
  const [songShareTitle, setSongShareTitle] = useState('');
  const [songShareArtist, setSongShareArtist] = useState('');
  const [songShareAlbum, setSongShareAlbum] = useState('');
  const [songShareSpotifyUrl, setSongShareSpotifyUrl] = useState('');
  const [songShareCoverUrl, setSongShareCoverUrl] = useState('');

  // Cart & Stripe Checkout (Persistent)
  const [cartItems, setCartItems] = useState<{
    id: string;
    productId: string;
    name: string;
    price: number;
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
  }[]>(() => readStoredCart());

  // Saved for Later / Wishlist items (Supabase + scopedStorage fallback)
  const [savedForLaterItems, setSavedForLaterItems] = useState<SavedCartItem[]>(() =>
    readSavedForLaterItems(userId)
  );

  // Floating Cart Bubble dismissal preference (persisted per user)
  const [isFloatingCartDismissed, setIsFloatingCartDismissed] = useState<boolean>(() =>
    readFloatingCartDismissed(userId)
  );

  const [fulfillmentMap, setFulfillmentMap] = useState<CartFulfillmentMap>({});
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [showStripeCartCheckout, setShowStripeCartCheckout] = useState(false);

  useEffect(() => {
    writeStoredCart(cartItems);
  }, [cartItems]);

  // Sync Saved for Later & Bubble dismissal whenever authenticated userId changes
  useEffect(() => {
    let active = true;
    setSavedForLaterItems(readSavedForLaterItems(userId));
    setIsFloatingCartDismissed(readFloatingCartDismissed(userId));

    const cleanUid = normalizeScopeId(userId);
    if (cleanUid) {
      syncSavedForLaterFromSupabase(cleanUid)
        .then((synced) => {
          if (active) setSavedForLaterItems(synced);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [userId]);

  const dismissFloatingCart = useCallback(() => {
    setIsFloatingCartDismissed(true);
    writeFloatingCartDismissed(true, userId);
    triggerNotification?.('Floating cart hidden. Your bag stays accessible in the header.');
  }, [userId, triggerNotification]);

  const restoreFloatingCart = useCallback(() => {
    setIsFloatingCartDismissed(false);
    writeFloatingCartDismissed(false, userId);
  }, [userId]);

  const saveCartItemForLater = useCallback(
    (item: any) => {
      if (!item) return;
      setCartItems((prev) => prev.filter((i) => !isSameCartVariantLine(i, item) && i.id !== item.id));
      setSavedForLaterItems((prev) => {
        const snapshotPrice = Number(item.price) || 0;
        const entry: SavedCartItem = {
          ...item,
          id: item.id || `saved_${item.productId || Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          productId: String(item.productId || item.id || ''),
          name: item.name || 'Item',
          price: snapshotPrice,
          savedPrice: snapshotPrice,
          image: item.image || '',
          bandName: item.bandName || item.sellerName || 'Nexus Merchant',
          quantity: Math.max(1, Number(item.quantity) || 1),
          size: item.size || item.variant || undefined,
          color: item.color || undefined,
          savedAt: new Date().toISOString(),
        };
        const existingIdx = prev.findIndex((s) => isSameCartVariantLine(s, entry));
        const next =
          existingIdx >= 0
            ? prev.map((s, idx) =>
                idx === existingIdx
                  ? {
                      ...entry,
                      quantity: Math.max(1, Number(entry.quantity) || 1),
                    }
                  : s
              )
            : [entry, ...prev];
        writeSavedForLaterItems(next, userId);
        return next;
      });
      triggerNotification?.(`Saved "${item.name || 'Item'}" for later.`);
    },
    [userId, triggerNotification]
  );

  const moveSavedItemToCart = useCallback(
    (savedItem: SavedCartItem, status?: SavedItemChangeStatus) => {
      if (!savedItem) return;
      if (status?.isOutOfStock) {
        triggerNotification?.(`"${savedItem.name}" is currently out of stock.`);
        return;
      }

      const liveUnitPrice =
        status && Number.isFinite(status.currentPrice) && status.currentPrice >= 0
          ? status.currentPrice
          : Number(savedItem.price) || 0;
      const availableStock =
        status && typeof status.availableStock === 'number'
          ? status.availableStock
          : typeof savedItem.maxStock === 'number'
            ? savedItem.maxStock
            : null;
      const desiredQty = Math.max(1, Number(savedItem.quantity) || 1);

      setCartItems((prev) => {
        const existing = prev.find((i) => isSameCartVariantLine(i, savedItem));
        if (existing) {
          const nextQty = existing.quantity + desiredQty;
          const clampedQty =
            availableStock !== null ? Math.min(availableStock, nextQty) : nextQty;
          return prev.map((i) =>
            isSameCartVariantLine(i, savedItem)
              ? {
                  ...i,
                  quantity: Math.max(1, clampedQty),
                  price: liveUnitPrice,
                  maxStock: availableStock,
                }
              : i
          );
        }

        const clampedQty =
          availableStock !== null ? Math.min(availableStock, desiredQty) : desiredQty;

        return [
          ...prev,
          {
            ...savedItem,
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
            productId: savedItem.productId || savedItem.id,
            price: liveUnitPrice,
            quantity: Math.max(1, clampedQty),
            maxStock: availableStock,
          },
        ];
      });

      setSavedForLaterItems((prev) => {
        const next = prev.filter(
          (s) => !isSameCartVariantLine(s, savedItem) && s.id !== savedItem.id
        );
        writeSavedForLaterItems(next, userId);
        return next;
      });

      triggerNotification?.(
        status?.priceChanged
          ? `Moved "${savedItem.name}" to cart at updated price.`
          : `Moved "${savedItem.name}" back to your active cart.`
      );
    },
    [userId, triggerNotification]
  );

  const removeSavedItem = useCallback(
    (savedItem: SavedCartItem) => {
      if (!savedItem) return;
      setSavedForLaterItems((prev) => {
        const next = prev.filter(
          (s) => !isSameCartVariantLine(s, savedItem) && s.id !== savedItem.id
        );
        writeSavedForLaterItems(next, userId);
        return next;
      });
      triggerNotification?.(`Removed "${savedItem.name}" from Saved for Later.`);
    },
    [userId, triggerNotification]
  );

  const addToCart = (product: any, size?: string, qty: number = 1) => {
    const requestedQty = Math.max(1, Number(qty) || 1);
    const normalizedSize = size || product.size || undefined;
    const normalizedColor = product.color || undefined;
    const stockCheck = getItemAvailableStock(product, normalizedSize);

    if (stockCheck.isSoldOut || stockCheck.isVariantSoldOut || product.is_sold || product.status === 'sold') {
      triggerNotification?.(
        normalizedSize
          ? `Sorry, "${product.name}" (${normalizedSize}) is currently sold out.`
          : `Sorry, "${product.name}" is currently sold out.`
      );
      return;
    }

    const isClosetP2P = product.sourceTable === 'user_marketplace_items';
    const maxAvailable = isClosetP2P
      ? 1
      : stockCheck.isUnlimited
        ? null
        : (stockCheck.variantStock ?? stockCheck.totalStock);
    const resolvedUnitPrice = getItemFormatPrice(product, normalizedSize);
    const resolvedCurrency = product.currency ? String(product.currency).trim().toUpperCase() : undefined;

    setCartItems(prev => {
      const existing = prev.find(
        item =>
          item.productId === product.id &&
          (item.size || '') === (normalizedSize || '') &&
          (item.color || '') === (normalizedColor || '')
      );
      if (existing) {
        const nextQty = existing.quantity + requestedQty;
        const clampedQty = maxAvailable !== null ? Math.min(maxAvailable, nextQty) : nextQty;
        if (maxAvailable !== null && nextQty > maxAvailable) {
          triggerNotification?.(`Only ${maxAvailable} available in stock for ${product.name}.`);
        }
        return prev.map(item =>
          item.id === existing.id
            ? {
                ...item,
                quantity: clampedQty,
                maxStock: maxAvailable,
                price: resolvedUnitPrice,
                ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
              }
            : item
        );
      }

      const initialQty = maxAvailable !== null ? Math.min(maxAvailable, requestedQty) : requestedQty;
      const linkedInvId = product.inventory_id || product.inventoryId;
      const linkedBandId = product.band_id || product.bandId;
      const resolvedSellerId = product.sellerId || product.seller_id || linkedBandId || undefined;
      const resolvedSellerName =
        product.sellerName ||
        product.seller_name ||
        product.bandName ||
        product.artist ||
        product.band ||
        product.seller ||
        product.brand ||
        'Nexus Merchant';
      const resolvedShippingPrice =
        product.shippingPrice !== undefined
          ? Number(product.shippingPrice)
          : product.shipping_price !== undefined
            ? Number(product.shipping_price)
            : undefined;

      return [
        ...prev,
        {
          id: `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          productId: product.id,
          name: product.name || product.title || 'Item',
          price: resolvedUnitPrice,
          currency: resolvedCurrency,
          image: product.thumbnail || product.image || product.image_url || product.fallbackThumbnail,
          bandName: resolvedSellerName,
          quantity: initialQty,
          size: normalizedSize,
          color: normalizedColor,
          category: product.category,
          subcategory: product.subcategory,
          stock: isClosetP2P ? 1 : product.stock,
          maxStock: maxAvailable,
          tracks: product.tracks,
          formatPrices: product.formatPrices,
          formats: product.formats,
          inventoryId: linkedInvId,
          inventory_id: linkedInvId,
          bandId: linkedBandId,
          band_id: linkedBandId,
          dropId: product.dropId,
          sellerId: resolvedSellerId,
          sellerName: resolvedSellerName,
          sourceTable: product.sourceTable,
          marketplaceItemId: isClosetP2P ? product.marketplaceItemId || product.id : undefined,
          shippingPrice: Number.isFinite(resolvedShippingPrice as number) ? resolvedShippingPrice : undefined,
          shippingScope: product.shippingScope || product.shipping_scope,
          allowLocalPickup: Boolean(product.allowLocalPickup ?? product.allow_local_pickup),
        },
      ];
    });
    setIsCartOpen(true);
    triggerNotification?.(`Added ${product.name || product.title}${normalizedSize ? ` (${normalizedSize})` : ''} to cart.`);
  };

  // Direct Merch Checkout
  const [selectedMerchSize, setSelectedMerchSize] = useState('M');
  const [selectedMerchQty, setSelectedMerchQty] = useState(1);
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
  const [checkoutSuccess, setCheckoutSuccess] = useState(false);

  return {
    checkoutItem,
    setCheckoutItem,
    selectedAlbum,
    setSelectedAlbum,
    selectedSize,
    setSelectedSize,
    quantity,
    setQuantity,
    purchaseStep,
    setPurchaseStep,
    shippingName,
    setShippingName,
    shippingStreet,
    setShippingStreet,
    shippingCity,
    setShippingCity,
    shippingState,
    setShippingState,
    shippingZip,
    setShippingZip,
    shippingPhone,
    setShippingPhone,
    shippingErrors,
    setShippingErrors,

    showSongShareModal,
    setShowSongShareModal,
    songShareTitle,
    setSongShareTitle,
    songShareArtist,
    setSongShareArtist,
    songShareAlbum,
    setSongShareAlbum,
    songShareSpotifyUrl,
    setSongShareSpotifyUrl,
    songShareCoverUrl,
    setSongShareCoverUrl,

    cartItems,
    setCartItems,
    savedForLaterItems,
    setSavedForLaterItems,
    saveCartItemForLater,
    moveSavedItemToCart,
    removeSavedItem,
    isFloatingCartDismissed,
    dismissFloatingCart,
    restoreFloatingCart,
    fulfillmentMap,
    setFulfillmentMap,
    isCartOpen,
    setIsCartOpen,
    showStripeCartCheckout,
    setShowStripeCartCheckout,
    addToCart,

    selectedMerchSize,
    setSelectedMerchSize,
    selectedMerchQty,
    setSelectedMerchQty,
    isCheckoutModalOpen,
    setIsCheckoutModalOpen,
    checkoutSuccess,
    setCheckoutSuccess,
  };
}
