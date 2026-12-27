import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingCart,
  X,
  Trash2,
  Minus,
  Plus,
  CreditCard,
  Truck,
  MapPin,
  ShoppingBag,
  AlertTriangle,
  Bookmark,
  ArrowUpRight,
  TrendingDown,
  TrendingUp,
  Eye,
} from 'lucide-react';
import {
  calculateCartShippingBreakdown,
  evaluateSavedItemChanges,
  findUpcomingShowsForBand,
  isSameCartVariantLine,
  type CartFulfillmentMap,
  type SavedCartItem,
  type SavedItemChangeStatus,
} from '../../../services/shopCommerceService';
import {
  formatCurrency,
  normalizeCurrencyCode,
  useLocalePreferences,
} from '../../../utils/localePreferences';

export interface CartDrawerProps {
  isCartOpen: boolean;
  setIsCartOpen: (val: boolean) => void;
  cartItems: any[];
  setCartItems: React.Dispatch<React.SetStateAction<any[]>>;
  setShowStripeCartCheckout: (val: boolean) => void;
  liveEvents?: any[];
  fulfillmentMap?: CartFulfillmentMap;
  setFulfillmentMap?: React.Dispatch<React.SetStateAction<CartFulfillmentMap>>;
  bands?: any[];
  shopItems?: any[];
  savedForLaterItems?: SavedCartItem[];
  onSaveForLater?: (item: any) => void;
  onMoveSavedToCart?: (savedItem: SavedCartItem, status?: SavedItemChangeStatus) => void;
  onRemoveSavedItem?: (savedItem: SavedCartItem) => void;
  isFloatingCartDismissed?: boolean;
  onRestoreFloatingCart?: () => void;
}

const isSameCartLine = (a: any, b: any) =>
  isSameCartVariantLine(a, b) || (a.id === b.id && (a.size || '') === (b.size || ''));

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isCartOpen,
  setIsCartOpen,
  cartItems,
  setCartItems,
  setShowStripeCartCheckout,
  liveEvents = [],
  fulfillmentMap: propFulfillmentMap,
  setFulfillmentMap: propSetFulfillmentMap,
  bands = [],
  shopItems = [],
  savedForLaterItems = [],
  onSaveForLater,
  onMoveSavedToCart,
  onRemoveSavedItem,
  isFloatingCartDismissed = false,
  onRestoreFloatingCart,
}) => {
  const [internalFulfillmentMap, setInternalFulfillmentMap] = useState<CartFulfillmentMap>({});
  const fulfillmentMap = propFulfillmentMap ?? internalFulfillmentMap;
  const setFulfillmentMap = propSetFulfillmentMap ?? setInternalFulfillmentMap;
  const [shippingTick, setShippingTick] = useState<number>(0);

  React.useEffect(() => {
    const onUpdated = () => setShippingTick((t) => t + 1);
    window.addEventListener('nexus_band_shipping_updated', onUpdated);
    window.addEventListener('nexus_shop_stock_updated', onUpdated);
    window.addEventListener('nexus_listing_status_updated', onUpdated);
    return () => {
      window.removeEventListener('nexus_band_shipping_updated', onUpdated);
      window.removeEventListener('nexus_shop_stock_updated', onUpdated);
      window.removeEventListener('nexus_listing_status_updated', onUpdated);
    };
  }, []);

  const { preferences: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(
    cartItems.find((i: any) => i?.currency)?.currency ||
      savedForLaterItems.find((i) => i?.currency)?.currency ||
      localePrefs.currency
  );

  // Active Cart totals strictly exclude Saved for Later items
  const { groups, subtotal, shippingTotal, grandTotal, currencies, hasMixedCurrencies } = useMemo(
    () =>
      calculateCartShippingBreakdown(cartItems, fulfillmentMap, activeCurrency, {
        bands,
      }),
    [cartItems, fulfillmentMap, activeCurrency, bands, shippingTick]
  );

  const activeItemCount = useMemo(
    () => cartItems.reduce((acc, i) => acc + Math.max(1, Number(i?.quantity) || 1), 0),
    [cartItems]
  );

  const evaluatedSavedItems = useMemo(() => {
    return (savedForLaterItems || []).map((item) => ({
      item,
      status: evaluateSavedItemChanges(item, shopItems),
    }));
  }, [savedForLaterItems, shopItems, shippingTick]);

  const savedItemCount = useMemo(
    () =>
      (savedForLaterItems || []).reduce(
        (acc, i) => acc + Math.max(1, Number(i?.quantity) || 1),
        0
      ),
    [savedForLaterItems]
  );

  const savedTotal = useMemo(() => {
    return evaluatedSavedItems.reduce((sum, { item, status }) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      return sum + status.currentPrice * qty;
    }, 0);
  }, [evaluatedSavedItems]);

  const savedCurrency = normalizeCurrencyCode(
    savedForLaterItems.find((i) => i?.currency)?.currency || activeCurrency
  );

  const drawerContent = (
    <AnimatePresence>
      {isCartOpen && (
        <motion.div
          key="cart-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[10070] flex justify-end"
          onClick={() => setIsCartOpen(false)}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 26, stiffness: 220 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-[100dvh] max-h-[100dvh] bg-[#090a0f] border-l border-zinc-800/90 shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] border-b border-zinc-800/90 bg-[#0d1017] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4 text-rose-400" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-black uppercase text-white tracking-wider flex items-center gap-2 font-display truncate">
                    Your Bag ({activeItemCount})
                  </span>
                  {savedForLaterItems.length > 0 && (
                    <span className="text-[10px] font-mono text-zinc-400 block leading-tight">
                      {savedItemCount} saved for later
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isFloatingCartDismissed && activeItemCount > 0 && onRestoreFloatingCart && (
                  <button
                    type="button"
                    onClick={onRestoreFloatingCart}
                    title="Show floating cart bubble again"
                    className="px-2 py-1 rounded-lg bg-[#0d0f17] hover:bg-white/[0.08] border border-white/10 text-[10px] font-mono text-zinc-300 hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span className="hidden sm:inline">Show Bubble</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCartOpen(false)}
                  className="p-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close cart"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body: Section 1 (Active Cart) + Section 2 (Saved for Later) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-6 scrollbar-thin">
              {cartItems.length === 0 && savedForLaterItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 space-y-4 py-12">
                  <ShoppingCart className="w-14 h-14 text-zinc-800" />
                  <div>
                    <p className="font-bold text-white text-sm">Your bag is empty</p>
                    <p className="text-xs text-zinc-400 mt-1">
                      Browse the store to support bands, labels, and creators.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* SECTION 1: ACTIVE CART */}
                  <section className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-800/80">
                      <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5 text-rose-400" />
                        <span>Active Cart</span>
                        <span className="text-zinc-500 font-normal">({activeItemCount})</span>
                      </h3>
                      {cartItems.length > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-zinc-300 font-semibold">
                          {formatCurrency(subtotal, activeCurrency)}
                        </span>
                      )}
                    </div>

                    {cartItems.length === 0 ? (
                      <div className="p-4 rounded-xl bg-[#0d1017] border border-zinc-800/80 text-center space-y-1">
                        <p className="text-xs font-bold text-zinc-200">No active checkout items</p>
                        <p className="text-[11px] text-zinc-500">
                          Move an item from Saved for Later below whenever you&apos;re ready to check out.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {hasMixedCurrencies && (
                          <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                            <span>
                              Your bag contains items priced in multiple currencies ({currencies.join(', ')}). Checkout supports one currency per order—save or remove conflicting currency items first.
                            </span>
                          </div>
                        )}

                        {groups.map((group) => {
                          const upcomingShows = findUpcomingShowsForBand(group.bandName, liveEvents);
                          const isBoothPickup = group.fulfillment.mode === 'booth_pickup';
                          const groupCurrency = normalizeCurrencyCode(group.currency || activeCurrency);

                          return (
                            <div
                              key={`band-group-${group.bandKey}`}
                              className="bg-[#0d1017] border border-zinc-800/90 rounded-xl overflow-hidden"
                            >
                              {/* Seller Header */}
                              <div className="bg-zinc-900/70 px-3.5 py-2.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase text-rose-400 tracking-wider truncate">
                                  {group.bandName}
                                </span>
                                <span className="text-xs font-mono tabular-nums text-zinc-300 font-semibold shrink-0">
                                  {formatCurrency(group.subtotal, groupCurrency)}
                                </span>
                              </div>

                              {/* Fulfillment & Free Shipping Bar */}
                              <div className="px-3.5 py-2.5 bg-[#090a0f]/70 border-b border-zinc-800/70 space-y-2">
                                {upcomingShows.length > 0 && (
                                  <div className="grid grid-cols-2 gap-1.5 bg-zinc-950 p-1 rounded-lg border border-zinc-800">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setFulfillmentMap((prev) => ({
                                          ...prev,
                                          [group.bandKey]: { mode: 'ship' },
                                        }))
                                      }
                                      className={`py-1 px-2 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                        !isBoothPickup
                                          ? 'bg-zinc-800 text-white'
                                          : 'text-zinc-400 hover:text-white'
                                      }`}
                                    >
                                      <Truck className="w-3 h-3" /> Ship Order
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const firstShow = upcomingShows[0];
                                        setFulfillmentMap((prev) => ({
                                          ...prev,
                                          [group.bandKey]: {
                                            mode: 'booth_pickup',
                                            showId: firstShow.id,
                                            showTitle: firstShow.title,
                                            venue: firstShow.venue,
                                            date: firstShow.date,
                                          },
                                        }));
                                      }}
                                      className={`py-1 px-2 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                        isBoothPickup
                                          ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                                          : 'text-zinc-400 hover:text-white'
                                      }`}
                                    >
                                      <MapPin className="w-3 h-3" /> Merch Booth Pickup
                                    </button>
                                  </div>
                                )}

                                {isBoothPickup && upcomingShows.length > 0 ? (
                                  <div className="space-y-1">
                                    <label className="block text-[10px] text-emerald-400 font-medium">
                                      Free Merch Booth Pickup ({formatCurrency(0, groupCurrency)} shipping)
                                    </label>
                                    <select
                                      value={group.fulfillment.showId || upcomingShows[0].id}
                                      onChange={(e) => {
                                        const chosen = upcomingShows.find((s) => s.id === e.target.value);
                                        if (!chosen) return;
                                        setFulfillmentMap((prev) => ({
                                          ...prev,
                                          [group.bandKey]: {
                                            mode: 'booth_pickup',
                                            showId: chosen.id,
                                            showTitle: chosen.title,
                                            venue: chosen.venue,
                                            date: chosen.date,
                                          },
                                        }));
                                      }}
                                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
                                    >
                                      {upcomingShows.map((sh) => (
                                        <option key={sh.id} value={sh.id}>
                                          {sh.venue} · {sh.date}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : group.shippingReason === 'digital_only_free' ? (
                                  <div className="flex items-center justify-between text-[10px] font-mono">
                                    <span className="text-emerald-300">Digital-only order · No shipping fee</span>
                                    <span className="text-emerald-400 font-bold">FREE</span>
                                  </div>
                                ) : group.freeShippingEnabled === false ? (
                                  <div className="flex items-center justify-between text-[10px] font-mono">
                                    <span className="text-zinc-400">
                                      {group.appliedSurcharge > 0
                                        ? `Flat shipping (incl. +${formatCurrency(group.appliedSurcharge, groupCurrency)} class surcharge)`
                                        : 'Band flat-rate shipping'}
                                    </span>
                                    <span className={group.shippingFee === 0 ? 'text-emerald-400 font-bold' : 'text-zinc-300'}>
                                      {group.shippingFee === 0 ? 'FREE' : formatCurrency(group.shippingFee, groupCurrency)}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[10px] font-mono">
                                      <span className="text-zinc-400">
                                        {group.amountToFreeShipping > 0
                                          ? `Add ${formatCurrency(group.amountToFreeShipping, groupCurrency)} more for free shipping`
                                          : `Free shipping unlocked (${formatCurrency(group.freeThreshold, groupCurrency)}+)`}
                                        {group.appliedSurcharge > 0 && group.shippingFee > 0
                                          ? ` (+${formatCurrency(group.appliedSurcharge, groupCurrency)} heavy/class)`
                                          : ''}
                                      </span>
                                      <span
                                        className={
                                          group.shippingFee === 0
                                            ? 'text-emerald-400 font-bold'
                                            : 'text-zinc-300'
                                        }
                                      >
                                        {group.shippingFee === 0 ? 'FREE' : formatCurrency(group.shippingFee, groupCurrency)}
                                      </span>
                                    </div>
                                    <div className="w-full h-1 bg-zinc-900 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full transition-all duration-300 ${
                                          group.amountToFreeShipping <= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                                        }`}
                                        style={{ width: `${group.freeShippingProgress}%` }}
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>

                              {/* Line Items */}
                              <div className="divide-y divide-zinc-800/60">
                                {group.items.map((item, itemIdx) => {
                                  const maxStock =
                                    typeof item.maxStock === 'number' && item.maxStock > 0
                                      ? item.maxStock
                                      : null;
                                  const variantSummary = [item.size || item.variant, item.color]
                                    .filter(Boolean)
                                    .join(' · ');

                                  return (
                                    <div
                                      key={
                                        item.id
                                          ? `cart-item-${item.id}-${item.size || 'std'}-${itemIdx}`
                                          : `cart-item-${itemIdx}`
                                      }
                                      className="p-3.5 flex gap-3"
                                    >
                                      <div className="w-16 h-16 rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-zinc-800 flex items-center justify-center">
                                        {item.image ? (
                                          <img
                                            src={item.image}
                                            alt={item?.name || 'Merch item'}
                                            referrerPolicy="no-referrer"
                                            onError={(e) => {
                                              e.currentTarget.style.display = 'none';
                                            }}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <ShoppingBag className="w-6 h-6 text-zinc-600" />
                                        )}
                                      </div>

                                      <div className="flex-1 flex flex-col min-w-0">
                                        <div className="flex justify-between items-start gap-2">
                                          <h4 className="text-xs font-bold text-white leading-tight line-clamp-2">
                                            {item?.name}
                                          </h4>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setCartItems((prev) =>
                                                prev.filter((i) => !isSameCartLine(i, item))
                                              )
                                            }
                                            className="text-zinc-500 hover:text-rose-400 transition-colors shrink-0 cursor-pointer p-0.5"
                                            title="Remove from cart"
                                            aria-label={`Remove ${item?.name || 'item'}`}
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>

                                        {variantSummary && (
                                          <span className="text-[11px] text-zinc-400 mt-0.5 truncate">
                                            Variant: {variantSummary}
                                          </span>
                                        )}

                                        <div className="mt-2.5 flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-2 border border-zinc-800 rounded-lg px-2 py-1 bg-[#090a0f]">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setCartItems((prev) =>
                                                  prev.map((i) =>
                                                    isSameCartLine(i, item)
                                                      ? { ...i, quantity: Math.max(1, i.quantity - 1) }
                                                      : i
                                                  )
                                                )
                                              }
                                              className="text-zinc-400 hover:text-white cursor-pointer"
                                              aria-label="Decrease quantity"
                                            >
                                              <Minus className="w-3 h-3" />
                                            </button>
                                            <span className="text-xs font-mono tabular-nums font-bold text-white w-5 text-center">
                                              {item.quantity}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={maxStock !== null && item.quantity >= maxStock}
                                              onClick={() =>
                                                setCartItems((prev) =>
                                                  prev.map((i) =>
                                                    isSameCartLine(i, item)
                                                      ? {
                                                          ...i,
                                                          quantity:
                                                            maxStock !== null
                                                              ? Math.min(maxStock, i.quantity + 1)
                                                              : i.quantity + 1,
                                                        }
                                                      : i
                                                  )
                                                )
                                              }
                                              className="text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                                              aria-label="Increase quantity"
                                            >
                                              <Plus className="w-3 h-3" />
                                            </button>
                                          </div>

                                          <span className="font-mono tabular-nums text-sm text-white font-bold">
                                            {formatCurrency(
                                              (Number(item.price) || 0) * (Number(item.quantity) || 1),
                                              item.currency || activeCurrency
                                            )}
                                          </span>
                                        </div>

                                        {onSaveForLater && (
                                          <div className="mt-2 pt-2 border-t border-zinc-800/50 flex items-center justify-end">
                                            <button
                                              type="button"
                                              onClick={() => onSaveForLater(item)}
                                              className="text-[11px] font-mono text-zinc-400 hover:text-amber-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                                            >
                                              <Bookmark className="w-3 h-3" />
                                              <span>Save for Later</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* SECTION 2: SAVED FOR LATER / WISHLIST (EXCLUDED FROM CHECKOUT TOTAL) */}
                  {evaluatedSavedItems.length > 0 && (
                    <section className="space-y-3 pt-1">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-800/80">
                        <div className="min-w-0">
                          <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                            <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                            <span>Saved for Later</span>
                            <span className="text-zinc-500 font-normal">({savedItemCount})</span>
                          </h3>
                          <span className="text-[10px] font-mono text-zinc-500 block mt-0.5">
                            Excluded from checkout total
                          </span>
                        </div>
                        <div className="text-right shrink-0 px-2.5 py-1 rounded-lg bg-[#0d1017] border border-zinc-800">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-zinc-500 block leading-none">
                            Saved Total
                          </span>
                          <span className="text-xs font-mono font-bold tabular-nums text-amber-300">
                            {formatCurrency(savedTotal, savedCurrency)}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {evaluatedSavedItems.map(({ item, status }, idx) => {
                          const itemCurrency = normalizeCurrencyCode(item.currency || savedCurrency);
                          const variantSummary = [item.size || item.variant, item.color]
                            .filter(Boolean)
                            .join(' · ');
                          const qty = Math.max(1, Number(item.quantity) || 1);
                          const liveLinePrice = status.currentPrice * qty;

                          return (
                            <div
                              key={`saved-item-${item.id || item.productId}-${item.size || 'std'}-${idx}`}
                              className={`p-3.5 rounded-xl bg-[#0d1017] border transition-colors ${
                                status.isOutOfStock
                                  ? 'border-rose-500/35 opacity-85'
                                  : 'border-zinc-800/90 hover:border-zinc-700'
                              }`}
                            >
                              <div className="flex gap-3">
                                <div className="w-14 h-14 rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-zinc-800 flex items-center justify-center relative">
                                  {item.image ? (
                                    <img
                                      src={item.image}
                                      alt={item.name}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                      }}
                                      className={`w-full h-full object-cover ${
                                        status.isOutOfStock ? 'grayscale opacity-60' : ''
                                      }`}
                                    />
                                  ) : (
                                    <ShoppingBag className="w-5 h-5 text-zinc-600" />
                                  )}
                                </div>

                                <div className="flex-1 min-w-0 flex flex-col">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 block truncate">
                                        {item.bandName || item.sellerName || 'Nexus Merchant'}
                                      </span>
                                      <h4 className="text-xs font-bold text-white leading-tight line-clamp-2">
                                        {item.name}
                                      </h4>
                                    </div>
                                    <span className="font-mono tabular-nums text-xs font-bold text-zinc-100 shrink-0">
                                      {formatCurrency(liveLinePrice, itemCurrency)}
                                    </span>
                                  </div>

                                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-zinc-400 font-mono">
                                    {variantSummary && <span>{variantSummary}</span>}
                                    <span>Qty: {qty}</span>
                                  </div>

                                  {/* Stock / Price Change Flags */}
                                  {(status.isOutOfStock || status.priceChanged) && (
                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                      {status.isOutOfStock && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/40 text-[10px] font-mono font-bold text-rose-300">
                                          <AlertTriangle className="w-3 h-3" />
                                          Out of Stock
                                        </span>
                                      )}
                                      {status.priceChanged && (
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                                            status.priceDirection === 'down'
                                              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                                              : 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                                          }`}
                                        >
                                          {status.priceDirection === 'down' ? (
                                            <TrendingDown className="w-3 h-3" />
                                          ) : (
                                            <TrendingUp className="w-3 h-3" />
                                          )}
                                          {status.priceDirection === 'down' ? 'Price dropped' : 'Price changed'} · was{' '}
                                          {formatCurrency(status.savedPrice, itemCurrency)}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {/* One-Tap Move to Cart / Remove Controls */}
                                  <div className="mt-2.5 pt-2 border-t border-zinc-800/60 flex items-center justify-between gap-2">
                                    {onMoveSavedToCart && (
                                      <button
                                        type="button"
                                        disabled={status.isOutOfStock}
                                        onClick={() => onMoveSavedToCart(item, status)}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:bg-zinc-900 disabled:text-zinc-500 disabled:border-zinc-800 disabled:cursor-not-allowed border border-emerald-400/45 text-emerald-300 text-[11px] font-mono font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                      >
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                        <span>{status.isOutOfStock ? 'Unavailable' : 'Move to Cart'}</span>
                                      </button>
                                    )}

                                    {onRemoveSavedItem && (
                                      <button
                                        type="button"
                                        onClick={() => onRemoveSavedItem(item)}
                                        className="px-2 py-1.5 rounded-lg text-[11px] font-mono text-zinc-500 hover:text-rose-400 hover:bg-zinc-900/70 flex items-center gap-1 transition-colors cursor-pointer ml-auto"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>Remove</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>

            {/* Checkout Footer (Strictly Active Cart Totals) */}
            {cartItems.length > 0 && (
              <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-[#0d1017] border-t border-zinc-800/90 shrink-0">
                <div className="space-y-1.5 mb-3.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-zinc-400">
                    <span>Active Cart Subtotal</span>
                    <span>{formatCurrency(subtotal, activeCurrency)}</span>
                  </div>
                  <div className="flex justify-between text-zinc-400">
                    <span>Shipping</span>
                    <span className={shippingTotal === 0 ? 'text-emerald-400 font-bold' : ''}>
                      {shippingTotal === 0 ? 'FREE' : formatCurrency(shippingTotal, activeCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-white font-bold text-sm pt-2 border-t border-zinc-800">
                    <span>Checkout Total</span>
                    <span className="text-rose-400">{formatCurrency(grandTotal, activeCurrency)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={hasMixedCurrencies}
                  onClick={() => {
                    setIsCartOpen(false);
                    setShowStripeCartCheckout(true);
                  }}
                  className="w-full py-3 bg-rose-600 hover:bg-rose-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all duration-200 flex items-center justify-center gap-2 shadow-lg shadow-rose-950/45 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />{' '}
                  {hasMixedCurrencies
                    ? 'Mixed Currencies in Bag'
                    : `Express Checkout (${formatCurrency(grandTotal, activeCurrency)})`}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return drawerContent;
  return createPortal(drawerContent, document.body);
};
