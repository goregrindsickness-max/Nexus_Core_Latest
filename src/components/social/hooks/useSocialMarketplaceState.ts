import { useState, useEffect } from 'react';
import {
  readStoredCart,
  writeStoredCart,
  getItemAvailableStock,
  getItemFormatPrice,
  type CartFulfillmentMap,
} from '../../../services/shopCommerceService';

export interface UseSocialMarketplaceStateParams {
  triggerNotification?: (msg: string) => void;
}

export function useSocialMarketplaceState({
  triggerNotification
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
  const [fulfillmentMap, setFulfillmentMap] = useState<CartFulfillmentMap>({});
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [showStripeCartCheckout, setShowStripeCartCheckout] = useState(false);

  useEffect(() => {
    writeStoredCart(cartItems);
  }, [cartItems]);

  const addToCart = (product: any, size?: string, qty: number = 1) => {
    const requestedQty = Math.max(1, Number(qty) || 1);
    const normalizedSize = size || product.size || undefined;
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
        item => item.productId === product.id && (item.size || '') === (normalizedSize || '')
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
    setCheckoutSuccess
  };
}
