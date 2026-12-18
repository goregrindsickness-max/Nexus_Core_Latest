import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MapPin,
  CreditCard,
  Truck,
  Check,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  AlertTriangle
} from 'lucide-react';
import { loadStripe } from '@stripe/stripe-js';
import { authFetch } from '../../../utils/apiConfig';
import {
  calculateCartShippingBreakdown,
  getCurrencyShippingDefaults,
  type CartFulfillmentMap,
} from '../../../services/shopCommerceService';
import {
  resolvePayoutRouteForItem,
} from '../../../services/payoutRoutingService';
import {
  resolvePersonalBuyerName,
  resolvePersonalBuyerEmail,
  getInitialPersonalShipping,
  fetchPersonalShippingFromProfile,
  savePersonalShippingToProfile,
  hasCompletePersonalShipping,
} from '../../../utils/buyerPersonalIdentity';
import { formatCurrency, normalizeCurrencyCode, useLocalePreferences } from '../../../utils/localePreferences';

const stripePublicKey = (import.meta.env.VITE_STRIPE_PUBLIC_KEY || '').trim();
const isRealStripeKey = typeof stripePublicKey === 'string' && stripePublicKey.startsWith('pk_') && !stripePublicKey.includes('placeholder');
const stripePromise = isRealStripeKey ? loadStripe(stripePublicKey) : null;

type NativeWalletKind = 'apple_pay' | 'google_pay' | null;

export function detectNativeExpressWallet(): NativeWalletKind {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  const capPlatform = (window as any).Capacitor?.getPlatform?.();
  const isAndroid = capPlatform === 'android' || /Android/i.test(ua);

  // Never show Apple Pay on Android or Android WebView
  if (!isAndroid) {
    const applePaySession = (window as any).ApplePaySession;
    if (applePaySession && typeof applePaySession.canMakePayments === 'function') {
      try {
        if (applePaySession.canMakePayments()) {
          return 'apple_pay';
        }
      } catch {
        // Ignore restricted ApplePaySession probes
      }
    }
  }

  // Native Google Pay / PaymentRequest on Android (Chrome / Android WebView) or Chromium desktop
  const hasPaymentRequest = typeof (window as any).PaymentRequest === 'function';
  const isChromiumOrAndroid = isAndroid || /Chrome|Chromium|Edg/i.test(ua);
  if (hasPaymentRequest && isChromiumOrAndroid) {
    return 'google_pay';
  }

  return null;
}

export interface StripeCartCheckoutModalProps {
  cartItems: any[];
  onClose: () => void;
  onClearCart?: () => void;
  userProfile?: any;
  fulfillmentMap?: CartFulfillmentMap;
  setMyCollections?: React.Dispatch<React.SetStateAction<any[]>>;
  inAppSongsList?: any[];
  bands?: any[];
}

export function StripeCartCheckoutModal({
  cartItems = [],
  onClose,
  userProfile,
  fulfillmentMap = {},
  bands = [],
}: StripeCartCheckoutModalProps) {
  const [checkoutStep] = useState<'confirm' | 'success'>('confirm');
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMethod, setProcessingMethod] = useState<'STRIPE' | 'APPLE_PAY' | 'GOOGLE_WALLET' | null>(null);
  const [checkoutError, setCheckoutError] = useState<string>('');
  const [confirmedOrderId] = useState<string>('');
  const [nativeWallet, setNativeWallet] = useState<NativeWalletKind>(() => detectNativeExpressWallet());

  // Personal Shipping Configuration (always hydrated from personal profiles row, never business/label addresses)
  const initialPersonalShipping = getInitialPersonalShipping(userProfile);
  const personalBuyerName = resolvePersonalBuyerName(userProfile);
  const personalBuyerEmail = resolvePersonalBuyerEmail(userProfile);
  const [contactEmail, setContactEmail] = useState<string>(() => personalBuyerEmail || '');
  const [useWalletAddress, setUseWalletAddress] = useState<boolean>(!hasCompletePersonalShipping(initialPersonalShipping));
  const [shippingName, setShippingName] = useState<string>(initialPersonalShipping.name || personalBuyerName);
  const [shippingStreet, setShippingStreet] = useState<string>(initialPersonalShipping.street);
  const [shippingCity, setShippingCity] = useState<string>(initialPersonalShipping.city);
  const [shippingState, setShippingState] = useState<string>(initialPersonalShipping.state);
  const [shippingZip, setShippingZip] = useState<string>(initialPersonalShipping.zip);
  const [shippingPhone, setShippingPhone] = useState<string>(initialPersonalShipping.phone);
  const [saveShippingToProfile, setSaveShippingToProfile] = useState<boolean>(true);
  const [addressErrors, setAddressErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (personalBuyerEmail && !contactEmail) {
      setContactEmail(personalBuyerEmail);
    }
  }, [personalBuyerEmail, contactEmail]);

  useEffect(() => {
    let active = true;
    fetchPersonalShippingFromProfile(userProfile).then((hydrated) => {
      if (!active) return;
      if (hydrated.name) setShippingName((prev) => prev || hydrated.name);
      if (hydrated.street) setShippingStreet((prev) => prev || hydrated.street);
      if (hydrated.city) setShippingCity((prev) => prev || hydrated.city);
      if (hydrated.state) setShippingState((prev) => prev || hydrated.state);
      if (hydrated.zip) setShippingZip((prev) => prev || hydrated.zip);
      if (hydrated.phone) setShippingPhone((prev) => prev || hydrated.phone);
      if (hasCompletePersonalShipping(hydrated)) {
        setUseWalletAddress(false);
      }
    });
    return () => {
      active = false;
    };
  }, [userProfile?.id]);

  const [shippingTick, setShippingTick] = useState<number>(0);
  const [isInternationalShipping, setIsInternationalShipping] = useState<boolean>(false);

  useEffect(() => {
    const onShippingUpdated = () => setShippingTick((t) => t + 1);
    window.addEventListener('nexus_band_shipping_updated', onShippingUpdated);
    return () => window.removeEventListener('nexus_band_shipping_updated', onShippingUpdated);
  }, []);

  const { preferences: localePrefs } = useLocalePreferences(null, userProfile);
  const activeCurrency = normalizeCurrencyCode(
    cartItems.find((item: any) => item?.currency)?.currency || localePrefs.currency,
    'USD'
  );
  const stripeCurrency = activeCurrency.toLowerCase();
  const fmtMoney = (amt: number) => formatCurrency(amt, activeCurrency);
  const { freeThreshold: currencyFreeThreshold } = getCurrencyShippingDefaults(activeCurrency);

  const { groups, subtotal, shippingTotal, grandTotal, currencies, hasMixedCurrencies } = React.useMemo(
    () =>
      calculateCartShippingBreakdown(cartItems, fulfillmentMap, activeCurrency, {
        bands,
        isInternational: isInternationalShipping,
      }),
    [cartItems, fulfillmentMap, activeCurrency, bands, isInternationalShipping, shippingTick]
  );
  const hasOnlyDigitalOrders = groups.length > 0 && groups.every((g) => g.isDigitalOnly);
  const hasInternationalOption = groups.some((g) => (g.bandSettings?.international_flat || 0) > 0 && !g.isDigitalOnly && g.fulfillment.mode !== 'booth_pickup');
  const totalSurchargeApplied = groups.reduce((acc, g) => acc + (g.shippingFee > 0 ? g.appliedSurcharge || 0 : 0), 0);
  const requiresShipping = groups.some((g) => g.fulfillment.mode !== 'booth_pickup' && !g.isDigitalOnly);
  const totalAmount = grandTotal;

  const primaryPayoutRoute = React.useMemo(() => {
    const firstItem = cartItems[0];
    return resolvePayoutRouteForItem(firstItem, { bands, userProfile });
  }, [cartItems, bands, userProfile]);

  useEffect(() => {
    let active = true;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const capPlatform = typeof window !== 'undefined' ? (window as any).Capacitor?.getPlatform?.() : undefined;
    const isAndroid = capPlatform === 'android' || /Android/i.test(ua);

    if (!stripePromise || totalAmount <= 0) {
      setNativeWallet(detectNativeExpressWallet());
      return;
    }

    stripePromise
      .then((stripe) => {
        if (!active || !stripe) return;
        const country = activeCurrency === 'GBP' ? 'GB' : activeCurrency === 'EUR' ? 'DE' : activeCurrency === 'CAD' ? 'CA' : activeCurrency === 'AUD' ? 'AU' : 'US';
        const pr = stripe.paymentRequest({
          country,
          currency: stripeCurrency,
          total: { label: 'Nexus Core Order', amount: Math.max(50, Math.round(totalAmount * 100)) },
          requestPayerName: true,
          requestPayerEmail: true,
        });
        return pr.canMakePayment();
      })
      .then((result) => {
        if (!active || !result) return;
        if (result.applePay && !isAndroid) {
          setNativeWallet('apple_pay');
        } else if (result.googlePay) {
          setNativeWallet('google_pay');
        } else {
          setNativeWallet(null);
        }
      })
      .catch(() => {
        if (active) setNativeWallet(detectNativeExpressWallet());
      });

    return () => {
      active = false;
    };
  }, [totalAmount, stripeCurrency, activeCurrency]);

  const validateCustomAddress = (): boolean => {
    if (!requiresShipping || useWalletAddress) return true;
    const errors: Record<string, string> = {};
    if (!shippingName.trim()) errors.name = 'Full name is required';
    if (!shippingStreet.trim()) errors.street = 'Street address is required';
    if (!shippingCity.trim()) errors.city = 'City is required';
    if (!shippingState.trim()) errors.state = 'State is required';
    if (!shippingZip.trim()) errors.zip = 'ZIP code is required';

    setAddressErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handlePay = async (method: 'STRIPE' | 'APPLE_PAY' | 'GOOGLE_WALLET' = 'STRIPE') => {
    if (hasMixedCurrencies) {
      setCheckoutError(`Your cart mixes currencies (${currencies.join(', ')}). Please keep one currency per checkout.`);
      return;
    }
    const resolvedContactEmail = (personalBuyerEmail || contactEmail).trim();
    if (!personalBuyerEmail && (!resolvedContactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedContactEmail))) {
      setCheckoutError('Please enter a valid contact email address for receipt & order updates.');
      return;
    }
    if (!validateCustomAddress()) return;

    setCheckoutError('');
    setIsProcessing(true);
    setProcessingMethod(method);

    try {
      const enrichedCartItems = cartItems.map((item: any) => {
        const isCloset =
          item.sourceTable === 'user_marketplace_items' ||
          Boolean(item.marketplaceItemId);
        const itemRoute = resolvePayoutRouteForItem(item, { bands, userProfile });
        return {
          ...item,
          sourceTable: isCloset ? 'user_marketplace_items' : item.sourceTable,
          marketplaceItemId: isCloset ? (item.marketplaceItemId || item.id) : undefined,
          shippingPrice: isCloset ? Number(item.shippingPrice ?? item.shipping_price ?? 0) : item.shippingPrice,
          shippingScope: item.shippingScope || item.shipping_scope,
          bandId: isCloset
            ? undefined
            : (item.bandId || item.band_id || (itemRoute.entityType === 'band' ? itemRoute.entityId : undefined)),
          bandName: isCloset
            ? undefined
            : (item.bandName || item.band || (itemRoute.entityType === 'band' ? itemRoute.entityName : undefined)),
          sellerId: item.sellerId || item.seller_id || (itemRoute.entityType === 'profile' ? itemRoute.entityId : undefined),
          sellerName: item.sellerName || item.seller_name || item.seller || itemRoute.entityName,
          labelId: isCloset
            ? undefined
            : (item.labelId || item.label_id || (itemRoute.entityType === 'label' ? itemRoute.entityId : undefined)),
          stripeAccountId: item.stripeAccountId || item.stripe_account_id || itemRoute.stripeAccountId,
        };
      });

      const isAllCloset =
        enrichedCartItems.length > 0 &&
        enrichedCartItems.every((i) => i.sourceTable === 'user_marketplace_items');

      const resolvedShippingPayload = requiresShipping
        ? {
            name: shippingName.trim() || personalBuyerName || 'Customer',
            street: shippingStreet.trim(),
            city: shippingCity.trim(),
            state: shippingState.trim(),
            zip: shippingZip.trim(),
            phone: shippingPhone.trim(),
          }
        : undefined;

      if (requiresShipping && !useWalletAddress && saveShippingToProfile && resolvedShippingPayload?.street) {
        savePersonalShippingToProfile(userProfile, resolvedShippingPayload).catch(() => {});
      }

      const response = await authFetch('/api/payments/create-cart-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cartItems: enrichedCartItems,
          currency: stripeCurrency,
          shippingCost: shippingTotal,
          payoutRoute: primaryPayoutRoute,
          stripeAccountId: primaryPayoutRoute.stripeAccountId,
          paymentMethodPreference: method,
          shippingAddress: resolvedShippingPayload,
          customerEmail: resolvedContactEmail || undefined,
          orderType: isAllCloset ? 'closet' : 'cart',
          metadata: {
            customerName: shippingName.trim() || personalBuyerName || 'Customer',
            customerEmail: resolvedContactEmail,
            paymentMethodPreference: method,
            currency: stripeCurrency,
            shippingCost: String(shippingTotal),
            totalAmount: String(totalAmount),
            recipientName: primaryPayoutRoute.entityName,
            payoutMethod: primaryPayoutRoute.preferredMethod,
            payoutDestination: primaryPayoutRoute.destinationLabel,
          },
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.url || data?.simulated) {
        setCheckoutError(
          data?.error ||
            data?.message ||
            'Unable to initialize Stripe Checkout session. Please verify sign-in and try again.'
        );
        return;
      }

      localStorage.setItem(
        'nexus_pending_cart_order',
        JSON.stringify({
          cartItems: enrichedCartItems,
          shippingTotal,
          totalAmount,
          shippingAddress: requiresShipping
            ? {
                name: shippingName,
                street: shippingStreet,
                city: shippingCity,
                state: shippingState,
                zip: shippingZip,
                phone: shippingPhone,
              }
            : undefined,
        })
      );
      window.location.href = data.url;
    } catch (err: any) {
      console.error('Checkout error', err);
      setCheckoutError(err?.message || 'Could not initialize payment session.');
    } finally {
      setIsProcessing(false);
      setProcessingMethod(null);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[10080] bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-y-auto animate-in fade-in">
      <div className="bg-[#090a0f] border border-emerald-500/35 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-[0_0_55px_rgba(16,185,129,0.16),0_0_30px_rgba(139,92,246,0.14)] space-y-4 relative overflow-hidden my-auto text-zinc-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800/90 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-white font-mono font-black text-xs uppercase tracking-wide truncate">
                EXPRESS CART CHECKOUT
              </h3>
              <p className="text-[10px] text-zinc-400 font-mono truncate">Encrypted Stripe Checkout • Protected Payout</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer border border-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {checkoutStep === 'confirm' ? (
          <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 custom-scrollbar">
            {/* Cart Items List */}
            <div className="flex flex-col gap-2 bg-zinc-950/80 p-3 rounded-2xl border border-zinc-800/90 max-h-44 overflow-y-auto">
              {cartItems.map((item: any, idx: number) => (
                <div key={item.id ? `cart-item-${item.id}-${idx}` : `cart-item-${idx}`} className="flex gap-3 items-center p-1.5 bg-zinc-900/40 rounded-xl border border-zinc-800/50">
                  <img
                    src={item.image || item.thumbnail || 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?w=300'}
                    alt={item.name}
                    className="w-12 h-12 object-contain bg-zinc-900 rounded-lg p-1 shrink-0 border border-zinc-800"
                  />
                  <div className="flex-1 min-w-0">
                    <h4 className="text-white font-mono font-bold text-xs truncate">
                      {item.name}
                    </h4>
                    <p className="text-zinc-400 font-mono text-[9px] uppercase mt-0.5">
                      BY {item.bandName || 'Official Band'} {item.size ? `• SIZE: ${item.size}` : ''} • QTY: {item.quantity || 1}
                    </p>
                  </div>
                  <div className="text-emerald-400 font-mono font-black text-xs shrink-0">
                    {fmtMoney((item.price || 0) * (item.quantity || 1))}
                  </div>
                </div>
              ))}
            </div>

            {/* Total breakdown */}
            <div className="space-y-1.5 py-2.5 px-3.5 bg-zinc-950 rounded-xl border border-zinc-800/80 font-mono tabular-nums text-xs">
              <div className="flex justify-between items-center text-zinc-400">
                <span>Subtotal</span>
                <span>{fmtMoney(subtotal)}</span>
              </div>
              <div className="flex justify-between items-center text-zinc-400 gap-2">
                <span>
                  {totalSurchargeApplied > 0
                    ? `Shipping (incl. +${fmtMoney(totalSurchargeApplied)} heavy/class)`
                    : 'Shipping'}
                </span>
                <span className={shippingTotal === 0 ? 'text-emerald-400 font-bold shrink-0' : 'text-zinc-200 shrink-0'}>
                  {shippingTotal === 0
                    ? hasOnlyDigitalOrders
                      ? 'FREE (Digital Only)'
                      : requiresShipping
                        ? `FREE (${fmtMoney(groups[0]?.freeThreshold ?? currencyFreeThreshold)}+ Unlocked)`
                        : 'FREE (Merch Booth Pickup)'
                    : fmtMoney(shippingTotal)}
                </span>
              </div>
              {hasInternationalOption && (
                <label className="flex items-center justify-between text-[10px] text-zinc-400 pt-1 cursor-pointer">
                  <span>International Destination</span>
                  <input
                    type="checkbox"
                    checked={isInternationalShipping}
                    onChange={(e) => setIsInternationalShipping(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900 accent-violet-400"
                  />
                </label>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-zinc-800/80">
                <span className="text-white uppercase font-bold">Total Amount</span>
                <span className="text-emerald-400 text-base font-black">{fmtMoney(totalAmount)}</span>
              </div>
              <div className="pt-2 border-t border-zinc-800/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2 text-[10px]">
                <span className="text-zinc-400 leading-relaxed break-words">
                  Direct Artist Payout (92.23%):{' '}
                  <strong className="text-emerald-400 break-words">{primaryPayoutRoute.entityName}</strong>
                </span>
                <span
                  className="text-zinc-300 leading-relaxed break-words sm:text-right sm:truncate sm:max-w-[200px]"
                  title={primaryPayoutRoute.destinationLabel}
                >
                  → {primaryPayoutRoute.destinationLabel}
                </span>
              </div>
            </div>

            {!personalBuyerEmail && (
              <div className="p-3 bg-zinc-950/80 rounded-2xl border border-zinc-800/90 space-y-1.5">
                <label className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 block">
                  Contact Email (for Receipt &amp; Tracking) *
                </label>
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full bg-zinc-900 border border-zinc-800 focus:border-[#00ffcc] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
                />
              </div>
            )}

            {/* Merch Booth Pickup Notice if selected */}
            {groups.some((g) => g.fulfillment.mode === 'booth_pickup') && (
              <div className="p-3 bg-emerald-950/25 border border-emerald-500/30 rounded-2xl space-y-1.5">
                <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wide flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" /> Merch Booth Pickup Scheduled
                </div>
                {groups
                  .filter((g) => g.fulfillment.mode === 'booth_pickup')
                  .map((g) => (
                    <p key={g.bandKey} className="text-[10px] font-mono text-zinc-300">
                      {g.bandName}: {g.fulfillment.venue || 'Show Merch Table'} ({g.fulfillment.date || 'Show Night'}) — Pickup pass issued after checkout.
                    </p>
                  ))}
              </div>
            )}

            {/* Shipping & Address Capture Section */}
            {requiresShipping && (
            <div className="p-3.5 bg-zinc-950/80 rounded-2xl border border-zinc-800/90 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-white">
                  <Truck className="w-3.5 h-3.5 text-sky-400" />
                  <span>Shipping & Address</span>
                </div>
                <span className="text-[9px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/30">
                  Tracked Dispatch
                </span>
              </div>

              {/* Option 1: Provide Address at Stripe Checkout (Default) */}
              <div
                onClick={() => setUseWalletAddress(true)}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                  useWalletAddress
                    ? 'bg-emerald-950/25 border-emerald-500/50 text-white'
                    : 'bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:bg-zinc-900'
                }`}
              >
                <input
                  type="radio"
                  checked={useWalletAddress}
                  onChange={() => setUseWalletAddress(true)}
                  className="mt-0.5 accent-emerald-400 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-zinc-200 flex items-center justify-between gap-2">
                    <span>Enter or Autofill at Stripe Checkout</span>
                    <span className="text-[9px] font-mono text-emerald-400 font-bold shrink-0">Default</span>
                  </div>
                  <p className="text-[10px] text-zinc-400 font-mono mt-0.5 leading-relaxed">
                    Enter your shipping address on Stripe Checkout or autofill with Link, Google Pay, or Apple Pay.
                  </p>
                </div>
              </div>

              {/* Option 2: Ship to a Different Address */}
              <div
                onClick={() => setUseWalletAddress(false)}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2.5 ${
                  !useWalletAddress
                    ? 'bg-violet-950/30 border-violet-500/60 text-white'
                    : 'bg-zinc-900/50 border-zinc-800 text-zinc-400 hover:bg-zinc-900'
                }`}
              >
                <input
                  type="radio"
                  checked={!useWalletAddress}
                  onChange={() => setUseWalletAddress(false)}
                  className="mt-0.5 accent-violet-400 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-zinc-200">
                    Ship to a Different Address
                  </div>
                  <p className="text-[10px] text-zinc-400 font-mono mt-0.5 leading-relaxed">
                    Provide a custom destination address before continuing to payment.
                  </p>
                </div>
              </div>

              {/* Address Capture Form */}
              {!useWalletAddress && (
                <div className="space-y-2 pt-2 border-t border-zinc-800/80 animate-in fade-in">
                  <div>
                    <label className="text-[9px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                      Recipient Full Name *
                    </label>
                    <input
                      type="text"
                      value={shippingName}
                      onChange={(e) => setShippingName(e.target.value)}
                      placeholder="Full Name"
                      className={`w-full bg-zinc-900 border rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none ${
                        addressErrors.name ? 'border-red-500' : 'border-zinc-800 focus:border-violet-400'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="text-[9px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                      Street Address *
                    </label>
                    <input
                      type="text"
                      value={shippingStreet}
                      onChange={(e) => setShippingStreet(e.target.value)}
                      placeholder="1234 Street Name, Apt 4"
                      className={`w-full bg-zinc-900 border rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none ${
                        addressErrors.street ? 'border-red-500' : 'border-zinc-800 focus:border-violet-400'
                      }`}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[9px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                        City *
                      </label>
                      <input
                        type="text"
                        value={shippingCity}
                        onChange={(e) => setShippingCity(e.target.value)}
                        placeholder="City"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-violet-400"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                        State *
                      </label>
                      <input
                        type="text"
                        value={shippingState}
                        onChange={(e) => setShippingState(e.target.value)}
                        placeholder="State"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-violet-400"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-mono uppercase tracking-wider text-zinc-400 block mb-1">
                        ZIP *
                      </label>
                      <input
                        type="text"
                        value={shippingZip}
                        onChange={(e) => setShippingZip(e.target.value)}
                        placeholder="ZIP"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-violet-400"
                      />
                    </div>
                  </div>
                  {userProfile?.id && (
                    <label className="flex items-center gap-2 pt-1 text-[10px] font-mono text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveShippingToProfile}
                        onChange={(e) => setSaveShippingToProfile(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-900 accent-violet-400"
                      />
                      <span>Save as my personal shipping address</span>
                    </label>
                  )}
                </div>
              )}
            </div>
            )}

            {checkoutError && (
              <div className="p-3 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/50 text-xs text-rose-200 font-mono flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Unified Stripe + Optional Express Native Wallet CTA */}
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => handlePay('STRIPE')}
                disabled={isProcessing}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-emerald-500/20 via-violet-500/20 to-emerald-500/20 hover:from-emerald-500/30 hover:via-violet-500/30 hover:to-emerald-500/30 border border-emerald-400/65 hover:border-emerald-300 text-white rounded-2xl shadow-[0_0_24px_rgba(16,185,129,0.18)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-all active:scale-[0.99] disabled:opacity-50"
              >
                {isProcessing && processingMethod === 'STRIPE' ? (
                  <div className="flex items-center justify-center gap-2 font-mono font-black text-xs uppercase tracking-wider">
                    <span className="w-4 h-4 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                    <span>OPENING STRIPE CHECKOUT...</span>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-center gap-2 font-mono font-black text-xs uppercase tracking-wider text-center leading-snug">
                      <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>PAY WITH STRIPE — {fmtMoney(totalAmount)}</span>
                    </div>
                    <span className="text-[10px] font-mono font-normal text-zinc-400 text-center leading-tight">
                      Cards • Google Pay • Apple Pay • Link
                    </span>
                  </>
                )}
              </button>

              {nativeWallet && (
                <button
                  type="button"
                  onClick={() => handlePay(nativeWallet === 'apple_pay' ? 'APPLE_PAY' : 'GOOGLE_WALLET')}
                  disabled={isProcessing}
                  className="w-full py-3 px-4 bg-zinc-950 hover:bg-zinc-900 border border-violet-500/45 hover:border-violet-400 text-zinc-100 font-mono font-bold text-xs uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99] disabled:opacity-50 text-center"
                >
                  {isProcessing && (processingMethod === 'APPLE_PAY' || processingMethod === 'GOOGLE_WALLET') ? (
                    <>
                      <span className="w-4 h-4 border-2 border-violet-400 border-t-transparent rounded-full animate-spin shrink-0" />
                      <span>OPENING EXPRESS WALLET...</span>
                    </>
                  ) : nativeWallet === 'google_pay' ? (
                    <>
                      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                        <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                        <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                      </svg>
                      <span>Express Native Wallet • Google Pay</span>
                    </>
                  ) : (
                    <>
                      <Smartphone className="w-4 h-4 text-violet-300 shrink-0" />
                      <span>Express Native Wallet • Apple Pay</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Security Badges */}
            <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono pt-2 border-t border-zinc-900">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> 256-Bit SSL Encrypted
              </span>
              <span className="flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-violet-400" /> Protected Payout
              </span>
            </div>
          </div>
        ) : (
          /* SUCCESS VIEW */
          <div className="text-center py-4 space-y-3 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-full bg-emerald-950 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto shadow-lg">
              <Check className="w-6 h-6" />
            </div>
            <h3 className="text-white font-mono font-black text-base uppercase tracking-wider">
              ORDER CONFIRMED #{confirmedOrderId || 'SLM-777'}!
            </h3>
            <p className="text-zinc-400 font-mono text-xs max-w-xs mx-auto">
              Your order has been authorized via Stripe Checkout. Receipts and tracking updates have been synchronized to your collections.
            </p>
            <button
              onClick={onClose}
              className="w-full py-2.5 bg-zinc-800 hover:bg-zinc-700 text-white font-mono font-bold text-xs uppercase rounded-xl transition-colors cursor-pointer"
            >
              CLOSE
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}

export default StripeCartCheckoutModal;
