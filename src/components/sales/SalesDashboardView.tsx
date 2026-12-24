import React, { useState, useMemo, useEffect } from 'react';
import { PayPalScriptProvider, PayPalButtons } from '@paypal/react-paypal-js';
import QRCode from 'react-qr-code';
import { 
  ChevronLeft, 
  Calendar, 
  ChevronDown, 
  ChevronUp,
  Plus, 
  Minus, 
  X, 
  Check, 
  AlertTriangle,
  ShoppingCart,
  Coins,
  QrCode,
  CreditCard,
  Sparkles,
  ChevronRight,
  Trash2,
  ArrowRightLeft,
  PackagePlus,
  Users,
  Copy
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Band, InventoryItem, Show, LoyaltyMember, UserProfile } from '../../types';
import { getSupabase, generateUUID } from '../../supabase';
import { authFetch, getApiEndpoint } from '../../utils/apiConfig';
import {
  formatCurrency,
  getCurrencySymbol,
  getQuickCashDenominations,
  isZeroDecimalCurrency,
  normalizeCurrencyCode,
  useLocalePreferences,
} from '../../utils/localePreferences';
import {
  BandVipOfferConfig,
  buildBandScopedStorageKey,
  calculatePosTotals,
  deductInventoryForCart,
  PosBundlePreset,
  readBandVipOfferConfig,
  resolveBandSalesReps,
  verifyVipVoucherCode,
  VIP_OFFER_CONFIG_EVENT,
} from '../../utils/salesPosHelpers';

const PAYPAL_CLIENT_ID = import.meta.env.VITE_PAYPAL_CLIENT_ID || '';

interface SalesDashboardViewProps {
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  shows: Show[];
  setShows: React.Dispatch<React.SetStateAction<Show[]>>;
  onSubmitSale: (type: 'sale' | 'show' | 'note', payload: any) => Promise<void>;
  onBack?: () => void;
  hideBackButton?: boolean;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId: string;
  activeBandName: string;
  activeBand?: Band | null;
  userProfile?: UserProfile | null;
  activeBandStripeAccountId?: string;
  onOpenTransferModal?: (itemId?: string) => void;
  onOpenCashDrawer?: () => void;
  onSettleShow?: (showId: string) => void;
  loyaltyMembers?: LoyaltyMember[];
  setLoyaltyMembers?: React.Dispatch<React.SetStateAction<LoyaltyMember[]>>;
  commitInventoryMutation?: (itemsData: InventoryItem | InventoryItem[]) => void;
  onAddFirstMerchItem?: () => void;
  onCartCountChange?: (count: number) => void;
}

// In-memory variant stocks mapped to items. This allows live tracking of specific sizes/colors!
interface Variant {
  name: string;
  stock: number;
  maxStock: number;
}

export default function SalesDashboardView({
  inventory,
  setInventory,
  shows,
  setShows,
  onSubmitSale,
  onBack,
  hideBackButton = false,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName,
  activeBand,
  userProfile,
  activeBandStripeAccountId,
  onOpenTransferModal,
  onOpenCashDrawer,
  onSettleShow,
  loyaltyMembers = [],
  setLoyaltyMembers,
  commitInventoryMutation,
  onAddFirstMerchItem,
  onCartCountChange
}: SalesDashboardViewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const salesReps = useMemo(
    () => resolveBandSalesReps(activeBand, userProfile),
    [activeBand, userProfile]
  );
  const bandScopedLoyaltyMembers = useMemo(
    () =>
      (loyaltyMembers || []).filter(
        (m) => !activeBandId || !m.band_id || m.band_id === activeBandId
      ),
    [loyaltyMembers, activeBandId]
  );
  // Filter out community shows unless the band created them or was explicitly added to them
  const eligibleShows = useMemo(() => {
    const currentBandName = (activeBandName || '').trim().toLowerCase();
    const currentBandId = (activeBandId || '').trim();

    return shows.filter(show => {
      // 1. Explicit match on band_id for the active band
      if (currentBandId && show.band_id === currentBandId) {
        return true;
      }

      // 2. Check if the band is added to this show (lineup, support, headliner, acts, collaborators, or title)
      const isBandAddedToShow = (() => {
        // Check collaborator IDs
        if (currentBandId && Array.isArray(show.collaborator_ids) && show.collaborator_ids.includes(currentBandId)) {
          return true;
        }

        if (!currentBandName) return false;

        // Check title / name / festival
        const title = (show.name || '').toLowerCase();
        const festival = (show.festival_name || '').toLowerCase();
        if (title.includes(currentBandName) || festival.includes(currentBandName)) {
          return true;
        }

        // Check support_bands string
        if (typeof show.support_bands === 'string' && show.support_bands.toLowerCase().includes(currentBandName)) {
          return true;
        }

        // Check support_lineup array
        if (Array.isArray(show.support_lineup)) {
          const matchInSupport = show.support_lineup.some((item: any) => {
            if (typeof item === 'string') return item.toLowerCase().includes(currentBandName);
            if (item && typeof item === 'object') {
              const nameStr = (item.name || item.band_name || item.act || '').toLowerCase();
              return nameStr.includes(currentBandName);
            }
            return false;
          });
          if (matchInSupport) return true;
        }

        // Check acts / lineup if present
        const anyShow = show as any;
        if (Array.isArray(anyShow.acts)) {
          const matchActs = anyShow.acts.some((act: any) => {
            if (typeof act === 'string') return act.toLowerCase().includes(currentBandName);
            if (act && typeof act === 'object') {
              const nameStr = (act.name || act.band_name || act.title || '').toLowerCase();
              return nameStr.includes(currentBandName);
            }
            return false;
          });
          if (matchActs) return true;
        }

        if (typeof anyShow.lineup === 'string' && anyShow.lineup.toLowerCase().includes(currentBandName)) {
          return true;
        }

        if (typeof anyShow.headliner === 'string' && anyShow.headliner.toLowerCase().includes(currentBandName)) {
          return true;
        }

        return false;
      })();

      if (isBandAddedToShow) {
        return true;
      }

      // 3. Identify if this is a community show
      const isCommunityOnly = show.is_community_submitted === true || 
        (typeof show.id === 'string' && show.id.startsWith('sh_comm_')) || 
        (show.band_id && (show.band_id === 'community_hub' || show.band_id.startsWith('community')));

      // If it is a community show and band is NOT added to it, strictly exclude
      if (isCommunityOnly) {
        return false;
      }

      // 4. Regular band shows: belong to this band or legacy show without band_id
      return !show.band_id || show.band_id === currentBandId;
    });
  }, [shows, activeBandName, activeBandId]);

  // Navigation & Filtering State
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | 'APPAREL' | 'MEDIA' | 'ACCESSORIES' | 'BUNDLES'>('ALL');
  const [isCartExpanded, setIsCartExpanded] = useState(false);
  
  // Show Dropdown Selector States
  const [isShowDropdownOpen, setIsShowDropdownOpen] = useState(false);
  const [selectedShowId, setSelectedShowId] = useState<string>(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const upcoming = eligibleShows.find(s => s.date >= todayStr) || eligibleShows[0];
    return upcoming ? upcoming.id : '';
  });

  // Keep selectedShowId synced if eligibleShows changes
  useEffect(() => {
    if (eligibleShows && eligibleShows.length > 0) {
      if (!selectedShowId || !eligibleShows.some(s => s.id === selectedShowId)) {
        const todayStr = new Date().toISOString().split('T')[0];
        const upcoming = eligibleShows.find(s => s.date >= todayStr) || eligibleShows[0];
        setSelectedShowId(upcoming ? upcoming.id : '');
      }
    } else if (selectedShowId) {
      setSelectedShowId('');
    }
  }, [eligibleShows, selectedShowId]);

  const activeShow = useMemo(() => {
    return eligibleShows.find(s => s.id === selectedShowId) || eligibleShows[0] || null;
  }, [eligibleShows, selectedShowId]);

  const activeCurrency = normalizeCurrencyCode(
    activeShow?.settlement_currency || activeShow?.currency || localePrefs.currency
  );
  const stripeCurrency = activeCurrency.toLowerCase();
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const quickCashDenominations = useMemo(
    () => getQuickCashDenominations(activeCurrency),
    [activeCurrency]
  );
  const isCashAppSupported =
    activeCurrency === 'USD' ||
    activeCurrency === 'GBP' ||
    localePrefs.country === 'US' ||
    localePrefs.country === 'GB';
  const formatPayPalValue = (val: number) =>
    isZeroDecimalCurrency(activeCurrency) ? String(Math.round(val)) : val.toFixed(2);

  // Size Picker popup state
  const [pickerItem, setPickerItem] = useState<InventoryItem | null>(null);
  
  // We model size-level live stocks for selected items dynamically and persist them in temporary view state.
  const [itemVariants, setItemVariants] = useState<Record<string, Variant[]>>({});

  // Safe getter & generator for variant structures with realistic weight distribution (no hardcoded zero sizes unless general stock is exhausted)
  const generateVariantsForProduct = (item: InventoryItem): Variant[] => {
    // If the item actually has real variants saved in the database, use those!
    if (item.variants && item.variants.length > 0) {
      return item.variants.map(v => ({
        name: v.size || v.format || v.label || 'Base',
        stock: parseInt(String(v.stock ?? 0), 10) || 0,
        maxStock: parseInt(String(v.stock ?? 0), 10) || 0
      }));
    }

    // Fallback: Create automatic variants based on general category if none saved
    const isApparel = item?.name.toLowerCase().includes('tee') || 
                      item?.name.toLowerCase().includes('shirt') || 
                      item?.name.toLowerCase().includes('hoodie') ||
                      item?.name.toLowerCase().includes('longsleeve') || 
                      item.item_type === 'Multiple' ||
                      item.item_type === 'APPAREL';

    if (isApparel) {
      // Divide table_stock across S, M, L, XL, 2XL sizes based on real merch booth frequencies
      const total = item.table_stock;
      const weights = [0.15, 0.30, 0.30, 0.15, 0.10]; // S=15%, M=30%, L=30%, XL=15%, 2XL=10%
      const names = ['Small', 'Medium', 'Large', 'XL', '2XL'];
      
      let allocated = names.map(() => 0);
      let remaining = total;
      
      // Pass 1: Floor assignment
      names.forEach((_, idx) => {
        const share = Math.floor(total * weights[idx]);
        allocated[idx] = share;
        remaining -= share;
      });
      
      // Pass 2: Leftover distribution to fast-moving sizes
      const priorityOrder = [1, 2, 0, 3, 4]; // Medium, Large, Small, XL, 2XL
      let pIdx = 0;
      while (remaining > 0) {
        const targetIdx = priorityOrder[pIdx % priorityOrder.length];
        allocated[targetIdx] += 1;
        remaining -= 1;
        pIdx++;
      }

      return names.map((name, idx) => ({
        name,
        stock: allocated[idx],
        maxStock: allocated[idx] + 15
      }));
    } else if (item.item_type === 'ACCESSORIES' && (item?.name.toLowerCase().includes('patch') || item?.name.toLowerCase().includes('hat'))) {
      const split = Math.floor(item.table_stock / 2);
      return [
        { name: 'Variant A', stock: split, maxStock: split + 10 },
        { name: 'Variant B', stock: item.table_stock - split, maxStock: split + 10 },
      ];
    } else {
      // Standard item
      return [
        { name: 'Universal', stock: item.table_stock, maxStock: item.table_stock + 30 }
      ];
    }
  };

  const getVariantsForProduct = (item: InventoryItem): Variant[] => {
    const cached = itemVariants[item.id];
    if (cached) {
      // Self-healing: cross-check if cached size quantities sum up to the parent's current table_stock.
      // If someone audited, restocked, or synchronized, total cached stock won't match. Re-allocate!
      const totalCachedStock = cached.reduce((sum, v) => sum + v.stock, 0);
      if (totalCachedStock === item.table_stock) {
        return cached;
      }
    }
    return generateVariantsForProduct(item);
  };

  // Temp selected state inside variant picking popup
  const [quantitiesState, setQuantitiesState] = useState<Record<string, number>>({});

  // Active Cart State (storing item_id, name, type/size, qty, unit price, image_url)
  const [cart, setCart] = useState<Array<{
    itemId: string;
    name: string;
    variantName: string;
    quantity: number;
    price: number;
    image_url?: string;
  }>>([]);

  const isActiveShowCashless = useMemo(() => {
    if (!activeShow) return false;
    if (activeShow.is_cashless) return true;
    if (typeof activeShow.additional_notes === 'string' && activeShow.additional_notes.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(activeShow.additional_notes);
        return Boolean(parsed?.is_cashless);
      } catch {
        return false;
      }
    }
    return false;
  }, [activeShow]);

  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'QR' | 'CARD' | 'PAYPAL'>(() =>
    isActiveShowCashless ? 'CARD' : 'CASH'
  );
  const [showSoldOutSizes, setShowSoldOutSizes] = useState<boolean>(false);
  const [selectedTeamMemberId, setSelectedTeamMemberId] = useState<string>(
    () => salesReps[0]?.id || 'general-split'
  );
  const [isCheckoutDrawerOpen, setIsCheckoutDrawerOpen] = useState(false);
  const [paypalCheckoutMode, setPaypalCheckoutMode] = useState<'SELF' | 'MERCHANT'>('SELF');
  const [currentPaypalOrderId, setCurrentPaypalOrderId] = useState<string>('');

  useEffect(() => {
    if (!salesReps.some((r) => r.id === selectedTeamMemberId)) {
      setSelectedTeamMemberId(salesReps[0]?.id || 'general-split');
    }
  }, [salesReps, selectedTeamMemberId]);
  const [addSalesTax, setAddSalesTax] = useState<boolean>(() => Number(activeShow?.tax_rate ?? 0) > 0);
  const [taxRateOverridePct, setTaxRateOverridePct] = useState<number>(() => Number(activeShow?.tax_rate ?? 0));
  const [taxInclusiveMode, setTaxInclusiveMode] = useState<boolean>(() => Boolean(activeShow?.tax_inclusive));
  const [isGiveaway, setIsGiveaway] = useState(false);
  const [discountType, setDiscountType] = useState<'fixed' | '%'>('fixed');
  const [discountValue, setDiscountValue] = useState<string>('');

  // Sync POS tax & cashless defaults whenever the active show changes
  useEffect(() => {
    const showTaxPct = Number(activeShow?.tax_rate ?? 0);
    setTaxRateOverridePct(Number.isFinite(showTaxPct) && showTaxPct >= 0 ? showTaxPct : 0);
    setTaxInclusiveMode(Boolean(activeShow?.tax_inclusive));
    setAddSalesTax(showTaxPct > 0);
    if (isActiveShowCashless) {
      setPaymentMethod('CARD');
    }
  }, [activeShow?.id, activeShow?.tax_rate, activeShow?.tax_inclusive, isActiveShowCashless]);

  // Guard: never allow CASH to stay selected on a cashless show
  useEffect(() => {
    if (isActiveShowCashless && paymentMethod === 'CASH') {
      setPaymentMethod('CARD');
    }
  }, [isActiveShowCashless, paymentMethod]);

  // Tipping and crew support states (optional toggle for non-tipping regions)
  const [enableTipping, setEnableTipping] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('nexus_pos_enable_tipping');
      if (stored !== null) return stored === 'true';
    } catch (_) {}
    return true;
  });
  const [tipType, setTipType] = useState<'none' | '10%' | '15%' | '20%' | 'custom'>('none');
  const [customTipValue, setCustomTipValue] = useState<string>('');

  const handleToggleTippingEnabled = () => {
    setEnableTipping((prev) => {
      const next = !prev;
      if (!next) {
        setTipType('none');
        setCustomTipValue('');
      }
      try {
        localStorage.setItem('nexus_pos_enable_tipping', String(next));
      } catch (_) {}
      return next;
    });
  };
  
  // HARDWARE ECO-MODE: CPU & BACKGROUND THROTTLING
  const [isPosTerminalEngaged, setIsPosTerminalEngaged] = useState(false);

  // Sync this state with the checkout drawer opening
  React.useEffect(() => {
    setIsPosTerminalEngaged(isCheckoutDrawerOpen);
  }, [isCheckoutDrawerOpen]);

  // REAL-TIME MULTI-DEVICE SESSION SYNCING (Strictly scoped to activeBandId on inventory)
  React.useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !activeBandId) return;

    const channel = supabase
      .channel(`pos-sync-inventory-${activeBandId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'inventory',
          filter: `band_id=eq.${activeBandId}`,
        },
        (payload) => {
          const incoming = payload.new as InventoryItem | undefined;
          if (!incoming || incoming.band_id !== activeBandId) return;
          setInventory((prev) => {
            if (prev.some((p) => p.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'inventory',
          filter: `band_id=eq.${activeBandId}`,
        },
        (payload) => {
          const updated = payload.new as InventoryItem | undefined;
          if (!updated || updated.band_id !== activeBandId) return;
          setInventory((prev) =>
            prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel).then();
    };
  }, [setInventory, activeBandId]);

  // Cutoff calculation: Past 4:00 AM local time on the morning after the active show date
  const isPastShowCutoff = useMemo(() => {
    if (!activeShow || !activeShow.date) return false;
    try {
      const showParts = activeShow.date.split('-');
      if (showParts.length !== 3) return false;
      const year = parseInt(showParts[0], 10);
      const month = parseInt(showParts[1], 10) - 1;
      const day = parseInt(showParts[2], 10);
      
      const showDateObj = new Date(year, month, day);
      const cutoffDateObj = new Date(showDateObj);
      cutoffDateObj.setDate(cutoffDateObj.getDate() + 1);
      cutoffDateObj.setHours(4, 0, 0, 0);
      
      const now = new Date();
      return now.getTime() > cutoffDateObj.getTime();
    } catch (e) {
      console.error("Error calculating show cutoff time", e);
      return false;
    }
  }, [activeShow]);

  // Loyalty checkout integration states
  const [vipOfferConfig, setVipOfferConfig] = useState<BandVipOfferConfig>(() =>
    readBandVipOfferConfig(activeBandId, activeBand)
  );
  const [appliedLoyaltyMember, setAppliedLoyaltyMember] = useState<LoyaltyMember | null>(null);
  const [appliedLoyaltyDiscountType, setAppliedLoyaltyDiscountType] = useState<'none' | 'lifetime' | 'signup' | 'quiz'>('none');

  useEffect(() => {
    setVipOfferConfig(readBandVipOfferConfig(activeBandId, activeBand));
  }, [activeBandId, activeBand?.vip_welcome_discount_pct, activeBand?.vip_lifetime_discount_pct]);

  useEffect(() => {
    const handleConfigEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ bandId?: string; config?: BandVipOfferConfig }>).detail;
      if (!detail || !detail.config) return;
      if (!activeBandId || detail.bandId === activeBandId || detail.bandId === 'default') {
        setVipOfferConfig(detail.config);
      }
    };
    window.addEventListener(VIP_OFFER_CONFIG_EVENT, handleConfigEvent);
    return () => window.removeEventListener(VIP_OFFER_CONFIG_EVENT, handleConfigEvent);
  }, [activeBandId]);
  const [loyaltySearchPhone, setLoyaltySearchPhone] = useState('');
  const [loyaltySearchPin, setLoyaltySearchPin] = useState('');
  const [loyaltyPromoInput, setLoyaltyPromoInput] = useState('');
  const [isLoyaltyExpanded, setIsLoyaltyExpanded] = useState(false);
  const [cashAppCashtag, setCashAppCashtag] = useState<string>(() => {
    try {
      const scopedKey = buildBandScopedStorageKey('nexus_cashapp_cashtag', activeBandId);
      const stored = localStorage.getItem(scopedKey);
      if (stored !== null) return stored;
      return isCashAppSupported ? 'bandmerch' : '';
    } catch (_) {
      return isCashAppSupported ? 'bandmerch' : '';
    }
  });

  const handleCashtagChange = (val: string) => {
    let clean = val.trim();
    if (clean.startsWith('$')) {
      clean = clean.substring(1);
    }
    setCashAppCashtag(clean);
    try {
      localStorage.setItem(buildBandScopedStorageKey('nexus_cashapp_cashtag', activeBandId), clean);
    } catch (_) {}
  };

  // Cash exact / bill denomination state
  const [cashGivenOption, setCashGivenOption] = useState<string | null>(null);
  const [customCashValue, setCustomCashValue] = useState<string>('');

  // Card payment integrated Stripe Checkout states
  const [cardCheckoutTab, setCardCheckoutTab] = useState<'NFC' | 'READER'>('NFC');
  const [isCardProcessing, setIsCardProcessing] = useState<boolean>(false);
  const [stripePosCheckoutUrl, setStripePosCheckoutUrl] = useState<string>('');
  const [stripePosOrderId, setStripePosOrderId] = useState<string>('');
  const [stripePosError, setStripePosError] = useState<string>('');

  // Bundle Modal & Band-Scoped Saved Presets State
  const [isBundleModalOpen, setIsBundleModalOpen] = useState(false);
  const [bundleItems, setBundleItems] = useState<Array<{ item: InventoryItem, variantName: string, quantity: number }>>([]);
  const [bundlePrice, setBundlePrice] = useState<string>('');
  const [bundleName, setBundleName] = useState<string>('Custom Bundle');
  const [saveBundleAsPreset, setSaveBundleAsPreset] = useState<boolean>(true);
  const [savedBundles, setSavedBundles] = useState<PosBundlePreset[]>(() => {
    try {
      const raw = localStorage.getItem(buildBandScopedStorageKey('nexus_pos_bundles', activeBandId));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  });

  // Strict multi-band isolation: reset transient POS state & reload band-scoped settings whenever activeBandId changes
  useEffect(() => {
    setCart([]);
    setIsCartExpanded(false);
    setItemVariants({});
    setBundleItems([]);
    setBundlePrice('');
    setBundleName('Custom Bundle');
    setAppliedLoyaltyMember(null);
    setAppliedLoyaltyDiscountType('none');
    setLoyaltySearchPhone('');
    setLoyaltySearchPin('');
    setLoyaltyPromoInput('');
    setDiscountValue('');
    setTipType('none');
    setCustomTipValue('');
    setCashGivenOption(null);
    setCustomCashValue('');
    setStripePosCheckoutUrl('');
    setStripePosOrderId('');
    setStripePosError('');
    setIsCheckoutDrawerOpen(false);
    try {
      const storedTag = localStorage.getItem(
        buildBandScopedStorageKey('nexus_cashapp_cashtag', activeBandId)
      );
      setCashAppCashtag(storedTag !== null ? storedTag : isCashAppSupported ? 'bandmerch' : '');
      const rawBundles = localStorage.getItem(
        buildBandScopedStorageKey('nexus_pos_bundles', activeBandId)
      );
      const parsedBundles = rawBundles ? JSON.parse(rawBundles) : [];
      setSavedBundles(Array.isArray(parsedBundles) ? parsedBundles : []);
    } catch (_) {}
  }, [activeBandId]);

  // Checkout success & celebration states
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [lastSaleDetails, setLastSaleDetails] = useState<{ amount: number; paymentMethod: string; itemCount: number } | null>(null);

  // Computed Values (post-discount tax calculation + VAT-inclusive extraction + giveaway handling)
  const cartTotalItemCount = useMemo(() => {
    return cart.reduce((sum, c) => sum + c.quantity, 0);
  }, [cart]);

  useEffect(() => {
    onCartCountChange?.(cart.length);
  }, [cart.length, onCartCountChange]);

  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, c) => sum + c.price * c.quantity, 0);
  }, [cart]);

  const posTotals = useMemo(
    () =>
      calculatePosTotals({
        cartSubtotal,
        addSalesTax,
        taxRatePct: taxRateOverridePct,
        taxInclusiveMode,
        discountType,
        discountValue,
        loyaltyDiscountType: appliedLoyaltyDiscountType,
        welcomeDiscountPct: vipOfferConfig.welcomeDiscountPct,
        lifetimeDiscountPct: vipOfferConfig.lifetimeDiscountPct,
        enableTipping,
        tipType,
        customTipValue,
        isGiveaway,
      }),
    [
      cartSubtotal,
      addSalesTax,
      taxRateOverridePct,
      taxInclusiveMode,
      discountType,
      discountValue,
      appliedLoyaltyDiscountType,
      vipOfferConfig.welcomeDiscountPct,
      vipOfferConfig.lifetimeDiscountPct,
      enableTipping,
      tipType,
      customTipValue,
      isGiveaway,
    ]
  );

  const taxAmount = posTotals.taxAmount;
  const discountAmount = posTotals.discountAmount;
  const calculatedTipAmount = posTotals.tipAmount;
  const cartTotalValue = posTotals.totalDue;


  const cashReceived = useMemo(() => {
    if (cashGivenOption === 'exact') return cartTotalValue;
    if (cashGivenOption === 'custom' && customCashValue) return Number(customCashValue);
    if (cashGivenOption && /^\d+(\.\d+)?$/.test(cashGivenOption)) return Number(cashGivenOption);
    return null;
  }, [cashGivenOption, customCashValue, cartTotalValue]);

  const changeDue = useMemo(() => {
    return cashReceived !== null ? Math.max(0, cashReceived - cartTotalValue) : 0;
  }, [cashReceived, cartTotalValue]);

  // Handle open size/variant picker or add directly
  const handleItemClick = (item: InventoryItem) => {
    const list = getVariantsForProduct(item);
    
    // Ensure the variants are cached for consistent in-memory deductions
    if (!itemVariants[item.id]) {
      setItemVariants(prev => ({
        ...prev,
        [item.id]: list
      }));
    }
    
    if (list.length === 1) {
      // Direct add to cart
      const variantName = list[0].name;
      const existing = cart.find(c => c.itemId === item.id && c.variantName === variantName);
      
      // Stock check
      const currentStock = list[0].stock;
      const proposedQty = existing ? existing.quantity + 1 : 1;
      if (proposedQty > currentStock) {
        triggerNotification(`Cannot exceed table stock (${currentStock} available).`);
        return;
      }

      if (existing) {
        setCart(prev => prev.map(c => 
          (c.itemId === item.id && c.variantName === variantName) 
            ? { ...c, quantity: c.quantity + 1 }
            : c
        ));
      } else {
        setCart(prev => [...prev, {
          itemId: item.id,
          name: item?.name,
          variantName: variantName,
          quantity: 1,
          price: item.price,
          image_url: item.image_url
        }]);
      }
      triggerNotification(`Added ${item?.name} to basket.`);
      return;
    }

    // Initialize picker counters with current quantities in cart if any
    const initialQtys: Record<string, number> = {};
    list.forEach(v => {
      const existing = cart.find(c => c.itemId === item.id && c.variantName === v.name);
      initialQtys[v.name] = existing ? existing.quantity : 0;
    });

    setQuantitiesState(initialQtys);
    setPickerItem(item);
  };

  // Update counter in modal
  const handleModifyModalQty = (variantName: string, delta: number, stockAvailable: number) => {
    setQuantitiesState(prev => {
      const current = prev[variantName] || 0;
      const next = current + delta;
      
      // Boundaries
      if (next < 0) return prev;
      if (next > stockAvailable) {
        triggerNotification(`Cannot exceed table stock limits (${stockAvailable} available).`);
        return prev;
      }
      return { ...prev, [variantName]: next };
    });
  };

  // Commit selected sizes to cart
  const handleConfirmVariants = () => {
    if (!pickerItem) return;

    // Filter non-zero items
    const selectedList = Object.entries(quantitiesState).filter(([_, qty]) => Number(qty) > 0);

    // Filter current product's other sizes from cart first to overwrite
    let updatedCart = cart.filter(c => c.itemId !== pickerItem.id);

    selectedList.forEach(([variantName, qty]) => {
      updatedCart.push({
        itemId: pickerItem.id,
        name: pickerItem.name,
        variantName,
        quantity: Number(qty),
        price: pickerItem.price,
        image_url: pickerItem.image_url
      });
    });

    setCart(updatedCart);
    setPickerItem(null);
    triggerNotification(`Updated cart with: ${pickerItem.name}`);
  };

  const persistSavedBundles = (next: PosBundlePreset[]) => {
    setSavedBundles(next);
    try {
      localStorage.setItem(
        buildBandScopedStorageKey('nexus_pos_bundles', activeBandId),
        JSON.stringify(next)
      );
    } catch (_) {}
  };

  const handleConfirmBundle = () => {
    if (bundleItems.length < 2) {
      triggerNotification("A bundle needs at least 2 items.");
      return;
    }
    const finalPrice = parseFloat(bundlePrice);
    if (isNaN(finalPrice) || finalPrice < 0) {
      triggerNotification("Please enter a valid bundle price.");
      return;
    }

    // Validate live table stock before adding bundle to basket
    for (const bi of bundleItems) {
      const variants = getVariantsForProduct(bi.item);
      const matched = variants.find((v) => v.name === bi.variantName);
      const available = matched ? matched.stock : bi.item.table_stock;
      const alreadyInCart = cart
        .filter((c) => c.itemId === bi.item.id && c.variantName === bi.variantName)
        .reduce((sum, c) => sum + c.quantity, 0);
      if (alreadyInCart + bi.quantity > available) {
        triggerNotification(`Insufficient table stock for ${bi.item.name} (${bi.variantName}).`);
        return;
      }
    }

    const totalItems = bundleItems.reduce((acc, curr) => acc + curr.quantity, 0);
    const pricePerItem = finalPrice / totalItems;
    const cleanBundleLabel = (bundleName || '').trim() || 'Bundle';

    const newCartItems = bundleItems.map(bi => ({
      itemId: bi.item.id,
      name: `${bi.item?.name} (${cleanBundleLabel})`,
      variantName: bi.variantName,
      quantity: bi.quantity,
      price: pricePerItem,
      image_url: bi.item.image_url
    }));

    if (saveBundleAsPreset) {
      const newPreset: PosBundlePreset = {
        id: `bundle_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanBundleLabel,
        price: finalPrice,
        currency: activeCurrency,
        items: bundleItems.map((bi) => ({
          itemId: bi.item.id,
          name: bi.item.name,
          variantName: bi.variantName,
          quantity: bi.quantity,
          image_url: bi.item.image_url,
        })),
      };
      persistSavedBundles([newPreset, ...savedBundles]);
    }

    setCart(prev => [...prev, ...newCartItems]);
    setIsBundleModalOpen(false);
    setBundleItems([]);
    setBundlePrice('');
    setBundleName('Custom Bundle');
    triggerNotification(`Added ${cleanBundleLabel} for ${formatCurrency(finalPrice, activeCurrency)} to basket.`);
  };

  const handleApplySavedBundle = (preset: PosBundlePreset) => {
    const resolvedItems: Array<{ item: InventoryItem; variantName: string; quantity: number }> = [];
    for (const pItem of preset.items) {
      const inv = inventory.find((i) => i.id === pItem.itemId);
      if (!inv) {
        triggerNotification(`Item "${pItem.name}" is no longer in inventory.`);
        return;
      }
      const variants = getVariantsForProduct(inv);
      const matched = variants.find((v) => v.name === pItem.variantName);
      const available = matched ? matched.stock : inv.table_stock;
      const alreadyInCart = cart
        .filter((c) => c.itemId === inv.id && c.variantName === pItem.variantName)
        .reduce((sum, c) => sum + c.quantity, 0);
      if (alreadyInCart + pItem.quantity > available) {
        triggerNotification(`Not enough stock for ${inv.name} (${pItem.variantName}).`);
        return;
      }
      resolvedItems.push({ item: inv, variantName: pItem.variantName, quantity: pItem.quantity });
    }
    const totalUnits = resolvedItems.reduce((sum, r) => sum + r.quantity, 0) || 1;
    const unitPrice = preset.price / totalUnits;
    setCart((prev) => [
      ...prev,
      ...resolvedItems.map((r) => ({
        itemId: r.item.id,
        name: `${r.item.name} (${preset.name})`,
        variantName: r.variantName,
        quantity: r.quantity,
        price: unitPrice,
        image_url: r.item.image_url,
      })),
    ]);
    triggerNotification(`Added "${preset.name}" bundle (${formatCurrency(preset.price, activeCurrency)}) to basket.`);
  };

  const handleDeleteSavedBundle = (presetId: string) => {
    persistSavedBundles(savedBundles.filter((b) => b.id !== presetId));
    triggerNotification('Removed saved bundle preset.');
  };

  const handleToggleBundleItem = (item: InventoryItem, variantName: string, stockAvailable: number) => {
    if (stockAvailable <= 0) {
      triggerNotification(`${item.name} (${variantName}) is sold out on the merch table.`);
      return;
    }
    setBundleItems(prev => {
      const exists = prev.find(p => p.item.id === item.id && p.variantName === variantName);
      if (exists) {
        return prev.filter(p => !(p.item.id === item.id && p.variantName === variantName));
      } else {
        return [...prev, { item, variantName, quantity: 1 }];
      }
    });
  };

  // Categories lists logic
  const filteredInventory = useMemo(() => {
    return inventory.filter(item => {
      // Primary category check
      if (selectedCategory !== 'ALL') {
        const type = item.item_type.toUpperCase();
        const nameLower = item?.name.toLowerCase();
        
        if (selectedCategory === 'APPAREL') {
          const isApparel = type === 'MULTIPLE' || 
                            nameLower.includes('tee') || 
                            nameLower.includes('shirt') || 
                            nameLower.includes('hoodie') || 
                            nameLower.includes('longsleeve');
          if (!isApparel) return false;
        }

        if (selectedCategory === 'MEDIA') {
          const isMedia = type === 'CD' || 
                          type === 'VINYL' || 
                          nameLower.includes('cd') || 
                          nameLower.includes('album') || 
                          nameLower.includes('cassette');
          if (!isMedia) return false;
        }

        if (selectedCategory === 'ACCESSORIES') {
          const isAccessory = type === 'STICKER' || 
                              type === 'WALL FLAG' || 
                              type === 'ONE SIZE' || 
                              nameLower.includes('sticker') || 
                              nameLower.includes('patch') || 
                              nameLower.includes('flag') ||
                              nameLower.includes('hat');
          if (!isAccessory) return false;
        }
      }
      return true;
    });
  }, [inventory, selectedCategory]);

  // Split products into Featured vs Grid remaining
  const featuredProduct = useMemo(() => {
    if (filteredInventory.length === 0) return null;
    
    // Prioritize an 'Apparel' or 'Multiple' type item with highest price as featured
    const apparelItems = filteredInventory.filter(i => 
      i.item_type === 'Multiple' || 
      i.item_type === 'APPAREL' || 
      i.name.toLowerCase().includes('shirt') || 
      i.name.toLowerCase().includes('hoodie') ||
      i.name.toLowerCase().includes('tee') ||
      i.name.toLowerCase().includes('longsleeve')
    );
    
    if (apparelItems.length > 0) {
      // Sort to get the most expensive one
      const sortedApparel = [...apparelItems].sort((a, b) => b.price - a.price);
      return sortedApparel[0];
    }
    
    // Fallback to highest price item overall
    const sortedAll = [...filteredInventory].sort((a, b) => b.price - a.price);
    return sortedAll[0];
  }, [filteredInventory]);

  const gridProducts = useMemo(() => {
    if (!featuredProduct) return filteredInventory;
    return filteredInventory.filter(i => i.id !== featuredProduct.id);
  }, [filteredInventory, featuredProduct]);

  // Create or refresh Order ID when PayPal method becomes active
  React.useEffect(() => {
    if (isCheckoutDrawerOpen && paymentMethod === 'PAYPAL') {
      if (!currentPaypalOrderId) {
        setCurrentPaypalOrderId('NC-PAY-' + Math.random().toString(36).substring(2, 9).toUpperCase());
      }
    } else if (!isCheckoutDrawerOpen) {
      setCurrentPaypalOrderId('');
    }
  }, [isCheckoutDrawerOpen, paymentMethod]);

  const getAuthTokenHeader = React.useCallback(async (): Promise<Record<string, string>> => {
    const supabase = getSupabase();
    if (!supabase) return { 'Content-Type': 'application/json' };
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        return {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        };
      }
    } catch (_) {}
    return { 'Content-Type': 'application/json' };
  }, []);

  const syncPosSaleToLedger = React.useCallback(
    async (opts: {
      orderId?: string;
      itemName: string;
      itemType: string;
      quantity: number;
      amount: number;
      paymentMethod: string;
      cartItems: typeof cart;
      teamMemberId?: string | null;
      loyaltyMemberId?: string | null;
      loyaltyDiscountType?: string | null;
    }): Promise<boolean> => {
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
        const headers = await getAuthTokenHeader();
        const res = await authFetch(getApiEndpoint('/api/pos/record-sale'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            orderId: opts.orderId,
            bandId: activeBandId,
            bandName: activeBandName,
            showId: selectedShowId || null,
            itemName: opts.itemName,
            itemType: opts.itemType,
            quantity: opts.quantity,
            amount: opts.amount,
            currency: stripeCurrency,
            paymentMethod: opts.paymentMethod,
            cartItems: opts.cartItems,
            teamMemberId: opts.teamMemberId || null,
            loyaltyMemberId: opts.loyaltyMemberId || null,
            loyaltyDiscountType: opts.loyaltyDiscountType || null,
          }),
        });
        return res.ok;
      } catch (err) {
        console.warn('[POS LEDGER SYNC WARNING]:', err);
        return false;
      }
    },
    [activeBandId, activeBandName, selectedShowId, stripeCurrency, getAuthTokenHeader]
  );

  const handleLaunchStripePosCheckout = React.useCallback(async () => {
    if (cart.length === 0 || cartTotalValue <= 0) {
      triggerNotification('Add priced items to the basket before launching Stripe checkout.');
      return;
    }
    setIsCardProcessing(true);
    setStripePosError('');
    try {
      const headers = await getAuthTokenHeader();
      const res = await authFetch(getApiEndpoint('/api/pos/create-checkout'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: cart.map((c) => ({
            itemId: c.itemId,
            name: c.name,
            variantName: c.variantName,
            quantity: c.quantity,
            price: c.price,
          })),
          bandId: activeBandId,
          bandName: activeBandName,
          showId: selectedShowId || null,
          currency: stripeCurrency,
          taxAmount: taxInclusiveMode ? 0 : taxAmount,
          tipAmount: calculatedTipAmount,
          discountAmount,
          stripeAccountId: activeBandStripeAccountId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || 'Could not initialize Stripe POS checkout session.');
      }
      setStripePosCheckoutUrl(data.url);
      setStripePosOrderId(data.orderId || '');
      addLog(`Stripe POS checkout session created (${data.orderId}). Ready for customer card or QR scan.`);
      triggerNotification('Stripe POS checkout link ready — scan QR or open secure Stripe page.');
    } catch (err: any) {
      const msg = err?.message || 'Failed to initialize Stripe checkout.';
      setStripePosError(msg);
      triggerNotification(msg);
    } finally {
      setIsCardProcessing(false);
    }
  }, [
    cart,
    cartTotalValue,
    activeBandId,
    activeBandName,
    selectedShowId,
    stripeCurrency,
    taxAmount,
    calculatedTipAmount,
    discountAmount,
    activeBandStripeAccountId,
    getAuthTokenHeader,
    addLog,
    triggerNotification,
  ]);

  // Reset Stripe POS link when drawer closes or cart changes
  React.useEffect(() => {
    if (!isCheckoutDrawerOpen) {
      setStripePosCheckoutUrl('');
      setStripePosOrderId('');
      setStripePosError('');
    }
  }, [isCheckoutDrawerOpen, cartSubtotal]);

  // Complete Transaction locally after contactless customer payment confirmation
  const handleCustomerPaidSelfCheckout = React.useCallback(async (forcedId?: string, methodLabel: 'PAYPAL' | 'CARD' = 'PAYPAL') => {
    try {
      const activeId = forcedId || stripePosOrderId || currentPaypalOrderId || generateUUID();
      addLog(`Customer contactless payment confirmed for ID [${activeId}]. Syncing inventory...`);

      // Update live variant stocks in this panel's memory (summing all matching rows including bundles)
      const qtyByItemVariant = new Map<string, number>();
      for (const cartItem of cart) {
        const key = `${cartItem.itemId}::${cartItem.variantName}`;
        qtyByItemVariant.set(key, (qtyByItemVariant.get(key) || 0) + cartItem.quantity);
      }
      setItemVariants(prev => {
        const next = { ...prev };
        for (const [key, qty] of qtyByItemVariant.entries()) {
          const [itemId, variantName] = key.split('::');
          const existing = next[itemId];
          if (!existing) continue;
          next[itemId] = existing.map(v =>
            v.name === variantName
              ? { ...v, stock: Math.max(0, v.stock - qty) }
              : v
          );
        }
        return next;
      });

      const mutatedItems = deductInventoryForCart(inventory, cart);

      if (commitInventoryMutation && mutatedItems.length > 0) {
        commitInventoryMutation(mutatedItems);
      } else if (mutatedItems.length > 0) {
        const mutatedMap = new Map(mutatedItems.map(m => [m.id, m]));
        setInventory(prev => prev.map(invItem => mutatedMap.get(invItem.id) || invItem));
      }

      const saleItemName =
        cart.length === 1
          ? cart[0].name
          : cart.length > 1
          ? `${cart[0].name} + ${cartTotalItemCount - cart[0].quantity} item(s)`
          : 'POS Contactless Sale';
      const saleItemType = cart.length === 1 ? cart[0].variantName : 'Multiple Items';

      const serverRecorded = await syncPosSaleToLedger({
        orderId: activeId,
        itemName: saleItemName,
        itemType: saleItemType,
        quantity: Math.max(1, cartTotalItemCount),
        amount: cartTotalValue,
        paymentMethod: methodLabel,
        cartItems: cart,
        teamMemberId: selectedTeamMemberId,
        loyaltyMemberId: appliedLoyaltyMember?.id || null,
        loyaltyDiscountType: appliedLoyaltyDiscountType !== 'none' ? appliedLoyaltyDiscountType : null,
      });

      await onSubmitSale('sale', {
        id: activeId,
        item_name: saleItemName,
        quantity: Math.max(1, cartTotalItemCount),
        item_type: saleItemType,
        amount: cartTotalValue,
        currency: activeCurrency,
        show_id: selectedShowId || undefined,
        payment_method: methodLabel,
        image_url: cart[0]?.image_url,
        cart_items: cart,
        team_member_id: selectedTeamMemberId,
        loyalty_member_id: appliedLoyaltyMember?.id || undefined,
        loyalty_discount_type: appliedLoyaltyDiscountType !== 'none' ? appliedLoyaltyDiscountType : undefined,
        _skipRemoteDbWrite: serverRecorded,
      });

      const finalAmount = cartTotalValue;
      const finalCount = cartTotalItemCount;

      // Clear Cart & preserve active show's configured tax rate
      setCart([]);
      setIsCartExpanded(false);
      setCashGivenOption(null);
      setCustomCashValue('');
      setAddSalesTax(Number(activeShow?.tax_rate ?? 0) > 0);
      setIsGiveaway(false);
      setDiscountValue('');
      setTipType('none');
      setCustomTipValue('');
      setAppliedLoyaltyMember(null);
      setAppliedLoyaltyDiscountType('none');
      setLoyaltySearchPhone('');
      setLoyaltySearchPin('');
      setLoyaltyPromoInput('');
      setStripePosCheckoutUrl('');
      setStripePosOrderId('');
      setIsCheckoutDrawerOpen(false);

      // Trigger Celebration Overlay
      setLastSaleDetails({ amount: finalAmount, paymentMethod: methodLabel, itemCount: finalCount });
      setShowSuccessModal(true);

      setTimeout(() => {
        setShowSuccessModal(false);
        setLastSaleDetails(null);
      }, 3000);

      triggerNotification(`Contactless Checkout Success: ${formatCurrency(finalAmount, activeCurrency)} payment received.`);
      addLog(`Checkout completed via customer device. Stocks synchronized.`);
    } catch (err: any) {
      console.error("Error confirming contactless payment completion:", err);
      triggerNotification("Error synchronizing contactless checkout.");
    }
  }, [
    cart,
    inventory,
    cartTotalValue,
    cartTotalItemCount,
    currentPaypalOrderId,
    stripePosOrderId,
    selectedTeamMemberId,
    appliedLoyaltyMember?.id,
    appliedLoyaltyDiscountType,
    selectedShowId,
    activeCurrency,
    activeShow?.tax_rate,
    commitInventoryMutation,
    setInventory,
    setItemVariants,
    syncPosSaleToLedger,
    onSubmitSale,
    triggerNotification,
    addLog,
  ]);

  // Poll Supabase backend for active PayPal or Stripe POS order payment matches
  React.useEffect(() => {
    const watchingPaypal =
      paymentMethod === 'PAYPAL' && isCheckoutDrawerOpen && Boolean(currentPaypalOrderId) && paypalCheckoutMode === 'SELF';
    const watchingStripe =
      paymentMethod === 'CARD' && isCheckoutDrawerOpen && Boolean(stripePosOrderId);
    if (!watchingPaypal && !watchingStripe) return;

    let isSubscribed = true;
    let settled = false;
    const interval = setInterval(async () => {
      if (!isSubscribed || settled) return;
      if (typeof document !== 'undefined' && document.hidden) return;

      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          if (watchingPaypal) {
            const { data, error } = await supabase
              .from('sales')
              .select('id')
              .eq('id', currentPaypalOrderId)
              .maybeSingle();

            if (data && !error && isSubscribed && !settled) {
              settled = true;
              clearInterval(interval);
              handleCustomerPaidSelfCheckout(currentPaypalOrderId, 'PAYPAL');
            }
          } else if (watchingStripe) {
            const { data, error } = await supabase
              .from('payout_ledger_entries')
              .select('order_id, payout_status')
              .eq('order_id', stripePosOrderId)
              .in('payout_status', ['released', 'paid', 'pending_payout', 'in_payout'])
              .maybeSingle();

            if (data && !error && isSubscribed && !settled) {
              settled = true;
              clearInterval(interval);
              handleCustomerPaidSelfCheckout(stripePosOrderId, 'CARD');
            }
          }
        } catch (e) {
          console.error("Supabase polling error:", e);
        }
      }
    }, 2500);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [
    paymentMethod,
    isCheckoutDrawerOpen,
    currentPaypalOrderId,
    paypalCheckoutMode,
    stripePosOrderId,
    handleCustomerPaidSelfCheckout,
  ]);

  // Complete Transaction & update real states (single canonical UUID — zero duplicate DB rows)
  const handleCheckoutSubmit = async (methodOverride?: 'CASH' | 'CARD' | 'QR' | 'PAYPAL') => {
    if (cart.length === 0) {
      triggerNotification("Your cart is empty.");
      return;
    }

    const finalMethod = methodOverride || paymentMethod;

    try {
      addLog(`Initiating checkout process for ${cartTotalItemCount} items (${formatCurrency(cartTotalValue, activeCurrency)} total)...`);

      let saleItemName = "Mixed Basket";
      let saleItemType = "Multiple Items";

      if (cart.length === 1) {
        saleItemName = cart[0].name;
        saleItemType = cart[0].variantName;
      } else if (cart.length > 1) {
        const firstItem = cart[0];
        const remainingItems = cartTotalItemCount - firstItem.quantity;
        if (remainingItems > 0) {
          saleItemName = `${firstItem.name} + ${remainingItems} item${remainingItems > 1 ? 's' : ''}`;
        } else {
          saleItemName = firstItem.name;
        }
      }

      const canonicalSaleId = generateUUID();

      // 1. Authoritative server POS ledger & sales write (when online); falls back to offline sync queue if unavailable
      const serverRecorded = await syncPosSaleToLedger({
        orderId: canonicalSaleId,
        itemName: saleItemName,
        itemType: saleItemType,
        quantity: cartTotalItemCount,
        amount: cartTotalValue,
        paymentMethod: finalMethod,
        cartItems: cart,
        teamMemberId: selectedTeamMemberId,
        loyaltyMemberId: appliedLoyaltyMember?.id || null,
        loyaltyDiscountType: appliedLoyaltyDiscountType !== 'none' ? appliedLoyaltyDiscountType : null,
      });

      // 2. Commit canonical sale into local state + cash drawer (skipping duplicate remote insert if server already wrote it)
      await onSubmitSale('sale', {
        id: canonicalSaleId,
        item_name: saleItemName,
        quantity: cartTotalItemCount,
        item_type: saleItemType,
        amount: cartTotalValue,
        currency: activeCurrency,
        show_id: selectedShowId || undefined,
        payment_method: finalMethod,
        image_url: cart[0]?.image_url,
        cart_items: cart,
        team_member_id: selectedTeamMemberId,
        loyalty_member_id: appliedLoyaltyMember?.id || undefined,
        loyalty_discount_type: appliedLoyaltyDiscountType !== 'none' ? appliedLoyaltyDiscountType : undefined,
        _skipRemoteDbWrite: serverRecorded,
      });

      // 3. Update live variant stocks in this panel's memory (summing all matching rows including bundles)
      const qtyByItemVariant = new Map<string, number>();
      for (const cartItem of cart) {
        const key = `${cartItem.itemId}::${cartItem.variantName}`;
        qtyByItemVariant.set(key, (qtyByItemVariant.get(key) || 0) + cartItem.quantity);
      }
      setItemVariants(prev => {
        const next = { ...prev };
        for (const [key, qty] of qtyByItemVariant.entries()) {
          const [itemId, variantName] = key.split('::');
          const existing = next[itemId];
          if (!existing) continue;
          next[itemId] = existing.map(v =>
            v.name === variantName
              ? { ...v, stock: Math.max(0, v.stock - qty) }
              : v
          );
        }
        return next;
      });

      // 4. Decrement real parent inventory quantities state (honoring per-item low_threshold & summing bundle rows)
      const mutatedItems = deductInventoryForCart(inventory, cart);

      if (commitInventoryMutation && mutatedItems.length > 0) {
        commitInventoryMutation(mutatedItems);
      } else if (mutatedItems.length > 0) {
        const mutatedMap = new Map(mutatedItems.map(m => [m.id, m]));
        setInventory(prev => prev.map(invItem => mutatedMap.get(invItem.id) || invItem));
      }

      // Increment Loyalty Member Count if applied
      if (appliedLoyaltyMember) {
        const nextUses = (appliedLoyaltyMember.lifetime_discount_uses || 0) + 1;
        if (setLoyaltyMembers) {
          setLoyaltyMembers(prev => prev.map(m => m.id === appliedLoyaltyMember.id ? { ...m, lifetime_discount_uses: nextUses } : m));
        }

        const supabase = getSupabase();
        if (supabase && navigator.onLine) {
          try {
            await supabase.from('loyalty_members').update({ lifetime_discount_uses: nextUses }).eq('id', appliedLoyaltyMember.id);
          } catch (e) {
            console.error('Failed to update member uses in db:', e);
          }
        }
        addLog(`Registered loyalty VIP discount usage for member "${appliedLoyaltyMember.name}".`);
      }

      // Capture totals for showing on the successful modal celebration
      const finalAmount = cartTotalValue;
      const finalCount = cartTotalItemCount;

      // Clear Cart & preserve active show's configured tax rate
      setCart([]);
      setIsCartExpanded(false);
      setCashGivenOption(null);
      setCustomCashValue('');
      setAddSalesTax(Number(activeShow?.tax_rate ?? 0) > 0);
      setIsGiveaway(false);
      setDiscountValue('');
      setTipType('none');
      setCustomTipValue('');
      setAppliedLoyaltyMember(null);
      setAppliedLoyaltyDiscountType('none');
      setLoyaltySearchPhone('');
      setLoyaltySearchPin('');
      setLoyaltyPromoInput('');
      setIsCheckoutDrawerOpen(false);

      // Trigger Celebration Overlay
      setLastSaleDetails({ amount: finalAmount, paymentMethod: finalMethod, itemCount: finalCount });
      setShowSuccessModal(true);

      setTimeout(() => {
        setShowSuccessModal(false);
        setLastSaleDetails(null);
      }, 3000);

      triggerNotification(`Completed Checkout: ${formatCurrency(finalAmount, activeCurrency)} recorded using ${finalMethod}!`);
      addLog(`Checkout completed. Stocks updated.`);
    } catch (err: any) {
      addLog(`Checkout compilation error: ${err.message}`);
      triggerNotification("Failure during transaction commit.");
    }
  };

  // Remove individual cart row
  const handleRemoveFromCart = (itemId: string, variantName: string) => {
    setCart(prev => prev.filter(c => !(c.itemId === itemId && c.variantName === variantName)));
    triggerNotification("Item removed from basket.");
  };

  const handleModifyCartQty = (itemId: string, variantName: string, delta: number) => {
    if (delta > 0) {
      const invItem = inventory.find(i => i.id === itemId);
      if (invItem) {
        const variants = getVariantsForProduct(invItem);
        const matched = variants.find(v => v.name === variantName);
        const maxStock = matched ? matched.stock : invItem.table_stock;
        const currentTotalInCart = cart
          .filter(c => c.itemId === itemId && c.variantName === variantName)
          .reduce((sum, c) => sum + c.quantity, 0);
        if (currentTotalInCart + delta > maxStock) {
          triggerNotification(`Cannot exceed table stock (${maxStock} available).`);
          return;
        }
      }
    }

    setCart(prev => {
      const existing = prev.find(c => c.itemId === itemId && c.variantName === variantName);
      if (!existing) return prev;

      const newQty = existing.quantity + delta;
      if (newQty <= 0) {
        return prev.filter(c => !(c.itemId === itemId && c.variantName === variantName));
      }

      return prev.map(c =>
        (c.itemId === itemId && c.variantName === variantName)
          ? { ...c, quantity: newQty }
          : c
      );
    });
  };

  return (
    <div className={`bg-[#090a0f] ${cart.length > 0 ? "pb-28" : "pb-6"} flex flex-col font-sans select-none text-white relative`}>

      {/* Floating Back Button (Standalone POS route only) */}
      {!hideBackButton && onBack && (
        <div className="fixed top-4 left-4 md:top-6 md:left-6 z-[100]">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full border border-red-500/20 hover:border-red-500/50 bg-black/85 flex items-center justify-center transition-all hover:bg-zinc-900 text-red-500 hover:shadow-[0_0_15px_rgba(239,68,68,0.3)] cursor-pointer group"
            title="Go Back"
            aria-label="Go Back"
          >
            <ChevronLeft className="w-6 h-6 text-red-500 group-hover:scale-110 transition-transform stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* High-Priority Critical Stock Alert Banner */}
      {inventory && inventory.filter(item => item.status === 'Critical').length > 0 && (
        <div className="mx-4 mt-3 text-[10.5px] p-2 rounded-xl bg-red-950/20 border border-red-500/30 flex flex-col gap-1.5">
          {inventory.filter(item => item.status === 'Critical').map((item, idx) => (
            <button
              type="button"
              key={item.id ? `crit-${item.id}-${idx}` : `crit-${idx}`}
              onClick={() => onOpenTransferModal?.(item.id)}
              className="w-full flex items-center justify-between gap-2 p-2 rounded-lg bg-red-950/40 hover:bg-red-900/40 border border-red-500/20 hover:border-red-400/50 transition-all text-left group cursor-pointer"
            >
              <div className="flex items-center gap-2 text-red-400 font-mono font-black tracking-wider text-[9px] uppercase min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping inline-block shrink-0" />
                <span className="truncate">LOW STOCK: {item?.name} ({item.table_stock} left)</span>
              </div>
              <span className="text-[8px] bg-red-500/20 text-red-300 font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded border border-red-500/30 group-hover:bg-red-500 group-hover:text-white transition-all shrink-0">
                RESTOCK
              </span>
            </button>
          ))}
        </div>
      )}

      {isPastShowCutoff && (
        <button
          type="button"
          onClick={() => activeShow && onSettleShow?.(activeShow.id)}
          className="mx-4 mt-3 text-[10.5px] py-2 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/35 hover:border-amber-400 transition-all flex items-center justify-between gap-3 text-left w-[calc(100%-32px)] group cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="font-sans font-medium text-amber-400 text-[10.5px] truncate">
              Past 4:00 AM cutoff for ({activeShow?.date || 'this show'}). Settle show & cash drawer.
            </span>
          </div>
          <span className="text-[8px] bg-amber-500/20 text-amber-300 font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded border border-amber-500/30 group-hover:bg-amber-500 group-hover:text-black transition-all shrink-0">
            SETTLE
          </span>
        </button>
      )}

      {/* COMPACT BOOTH CONTROL BAR: Active Show Selector + Inline Quick Actions */}
      <div className="px-4 py-3 bg-[#090a0f] border-b border-zinc-900/80 space-y-2.5">
        <div className="relative w-full">
          <button
            type="button"
            onClick={() => setIsShowDropdownOpen(!isShowDropdownOpen)}
            className="w-full bg-[#0e1117] border border-zinc-800 hover:border-zinc-700 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer"
            id="campaign-location-dropdown-toggle"
          >
            <div className="flex items-center gap-2.5 flex-grow min-w-0">
              <Calendar className="w-4 h-4 text-[#00ffcc] shrink-0" />
              <div className="truncate">
                <p className="text-[11px] font-bold text-white uppercase tracking-wider truncate">
                  {activeShow ? activeShow.festival_name || activeShow.name : 'Select Active Venue'}
                </p>
                <div className="text-[8.5px] font-mono text-zinc-400 tracking-wide mt-0.5 flex flex-wrap items-center gap-2">
                  <span>{activeShow ? new Date(activeShow.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No dates scheduled'}</span>
                  {activeShow && (activeShow.city || activeShow.venue_address) && (
                    <span className="text-zinc-500">• {activeShow.city || activeShow.venue_address}</span>
                  )}
                  <span className="text-[#00ffcc] font-bold">• {activeCurrency}</span>
                </div>
              </div>
            </div>
            <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform duration-200 shrink-0 ${isShowDropdownOpen ? 'rotate-180' : ''}`} />
          </button>

          <AnimatePresence>
            {isShowDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="absolute left-0 right-0 mt-1 z-40 bg-[#0e1117] border border-zinc-800 rounded-xl overflow-hidden shadow-2xl max-h-56 overflow-y-auto"
              >
                {eligibleShows.length === 0 ? (
                  <div className="p-3 text-xs text-zinc-500 font-mono italic text-center">
                    No registered band shows scheduled
                  </div>
                ) : (
                  eligibleShows.map((s, idx) => (
                    <button
                      type="button"
                      key={s.id ? `show-drop-${s.id}-${idx}` : `show-drop-${idx}`}
                      onClick={() => {
                        setSelectedShowId(s.id);
                        setIsShowDropdownOpen(false);
                        addLog(`Campaign checkout location swapped to: ${s.name}`);
                      }}
                      className={`w-full p-3 text-left border-b border-zinc-800/60 last:border-b-0 flex flex-col justify-center hover:bg-zinc-800/80 transition-colors cursor-pointer ${
                        selectedShowId === s.id ? 'bg-[#171d29] text-white' : 'text-zinc-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-bold text-white uppercase tracking-wider truncate">{s.festival_name || s.name}</span>
                        <span className="text-[8.5px] font-mono text-[#00ffcc] shrink-0">{s.date}</span>
                      </div>
                      {(s.city || s.venue_address) && (
                        <span className="text-[8.5px] font-mono text-zinc-500 mt-0.5 truncate block">
                          {s.city || s.venue_address}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Inline Booth Quick-Action Strip */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onOpenCashDrawer?.()}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#0e1117] hover:bg-[#131823] border border-[#00ffcc]/30 hover:border-[#00ffcc]/70 text-[#00ffcc] text-[9.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            <Coins className="w-3.5 h-3.5 shrink-0" />
            <span>Drawer</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenTransferModal?.()}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#0e1117] hover:bg-[#131823] border border-emerald-500/30 hover:border-emerald-400/70 text-emerald-300 text-[9.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Restock</span>
          </button>

          <button
            type="button"
            onClick={() => setIsBundleModalOpen(true)}
            className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#0e1117] hover:bg-[#131823] border border-violet-500/35 hover:border-violet-400/70 text-violet-300 text-[9.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
          >
            <PackagePlus className="w-3.5 h-3.5 shrink-0" />
            <span>Bundle</span>
          </button>
        </div>
      </div>

      {/* FILTER CATEGORY HORIZONTAL BAR (shrink-0 whitespace-nowrap prevents label clipping) */}
      <div className="px-4 py-3 flex items-center gap-2 overflow-x-auto scrollbar-none bg-[#090a0f]">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider transition-all cursor-pointer border ${
            selectedCategory === 'ALL'
              ? 'bg-[#00ffcc] text-black border-[#00ffcc]'
              : 'bg-[#0e1117] border-zinc-800 text-zinc-400 hover:text-white'
          }`}
        >
          All Items
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('APPAREL')}
          className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border transition-all cursor-pointer ${
            selectedCategory === 'APPAREL'
              ? 'bg-[#fcd34d] text-black border-[#fcd34d]'
              : 'bg-[#0e1117] border-zinc-800 hover:border-[#fcd34d]/50 text-[#fcd34d]/85 hover:text-white'
          }`}
        >
          Apparel
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('MEDIA')}
          className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border transition-all cursor-pointer ${
            selectedCategory === 'MEDIA'
              ? 'bg-[#c084fc] text-black border-[#c084fc]'
              : 'bg-[#0e1117] border-zinc-800 hover:border-[#c084fc]/50 text-[#c084fc]/85 hover:text-white'
          }`}
        >
          Vinyl / Media
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('ACCESSORIES')}
          className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border transition-all cursor-pointer ${
            selectedCategory === 'ACCESSORIES'
              ? 'bg-[#2dd4bf] text-black border-[#2dd4bf]'
              : 'bg-[#0e1117] border-zinc-800 hover:border-[#2dd4bf]/50 text-[#2dd4bf]/85 hover:text-white'
          }`}
        >
          Merch / Misc
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('BUNDLES')}
          className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border transition-all cursor-pointer ${
            selectedCategory === 'BUNDLES'
              ? 'bg-violet-500 text-white border-violet-400'
              : 'bg-[#0e1117] border-zinc-800 hover:border-violet-500/50 text-violet-300 hover:text-white'
          }`}
        >
          Bundles ({savedBundles.length})
        </button>
      </div>

      {/* RENDER PRODUCTS GRID OR SAVED BUNDLES */}
      <div className="px-4 space-y-4 pt-1">
        {selectedCategory === 'BUNDLES' ? (
          <div className="space-y-3 pb-4">
            {savedBundles.length === 0 ? (
              <div className="py-10 border border-dashed border-zinc-800 rounded-2xl flex flex-col items-center justify-center text-center p-5 gap-3 bg-[#0e1117]/50">
                <PackagePlus className="w-7 h-7 text-violet-400" />
                <p className="text-xs text-zinc-400 font-mono">No saved bundle presets for this band yet.</p>
                <button
                  type="button"
                  onClick={() => setIsBundleModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Create Bundle Preset
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {savedBundles.map((preset) => (
                  <div
                    key={preset.id}
                    className="bg-[#0e1117] border border-violet-500/30 rounded-xl p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold uppercase font-display text-white truncate">
                          {preset.name}
                        </h4>
                        <p className="text-[9.5px] font-mono text-zinc-400 mt-1 leading-relaxed">
                          {preset.items.map((it) => `${it.name} (${it.variantName})`).join(' + ')}
                        </p>
                      </div>
                      <span className="text-xs font-mono font-black text-[#00ffcc] tabular-nums shrink-0">
                        {formatCurrency(preset.price, activeCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleApplySavedBundle(preset)}
                        className="flex-1 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-mono font-bold text-[10px] uppercase tracking-wider cursor-pointer transition-colors"
                      >
                        + Add Bundle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedBundle(preset.id)}
                        className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-500 hover:text-rose-400 hover:border-rose-500/40 cursor-pointer transition-colors"
                        aria-label={`Delete ${preset.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : filteredInventory.length === 0 ? (
          <div className="py-12 border-2 border-dashed border-zinc-850 rounded-2xl flex flex-col items-center justify-center text-center p-5 gap-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 animate-pulse" />
            <p className="text-xs text-zinc-400 font-mono">No inventory records matching active filter</p>
            {onAddFirstMerchItem && (
              <button
                type="button"
                onClick={onAddFirstMerchItem}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 border border-[#00ffcc]/40 text-[#00ffcc] font-mono font-black text-[10.5px] uppercase tracking-wider transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Merch Item
              </button>
            )}
          </div>
        ) : (
          <>
            {/* GIANT FEATURED CARD (Matches top of screenshot) */}
            {featuredProduct && (
              <div 
                className="bg-[#111319] border border-zinc-850 rounded-2xl overflow-hidden shadow-2xl transition-transform hover:scale-[1.01]"
                id={`featured-${featuredProduct.id}`}
              >
                {/* Visual Image container banner style */}
                <div className="relative h-64 bg-zinc-950 flex items-center justify-center overflow-hidden border-b border-zinc-900/60">
                  <div className="absolute inset-0 bg-black/20 z-0" />
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0e1015] to-transparent z-10" />
                  
                  {/* Featured Badge */}
                  <span className="absolute top-4 left-4 bg-[#0fd9ae] text-black text-[9px] font-sans font-bold uppercase tracking-wider px-2.5 py-1 rounded flex items-center gap-1.5 shadow-md z-20">
                    ★ FEATURED
                  </span>

                  {/* Price Tag */}
                  <span className="absolute top-4 right-4 bg-[#1a1d26]/85 border border-zinc-800 text-[#00ffcc] font-mono font-bold text-xs px-3 py-1 rounded-lg z-20">
                    {formatCurrency(featuredProduct.price, activeCurrency)}
                  </span>

                  {/* Graphic Product image */}
                  <img 
                    src={featuredProduct.image_url} 
                    alt={featuredProduct.name} 
                    className="absolute inset-0 w-full h-full object-cover object-top hover:scale-105 transition-transform duration-500 opacity-90"
                    referrerPolicy="no-referrer"
                  />
                </div>

                {/* Info and action button */}
                <div className="p-4.5 space-y-3.5 bg-[#0e1015] relative z-20">
                  <div>
                    <h3 className="text-base font-bold tracking-tight text-white font-display uppercase">
                      {featuredProduct.name}
                    </h3>

                    {/* Dynamic Variant info line (hides sold-out sizes by default) */}
                    <div className="flex items-center gap-1 mt-1 font-mono text-[10px] text-zinc-500 overflow-x-auto whitespace-nowrap">
                      {(() => {
                        const allVariants = getVariantsForProduct(featuredProduct);
                        const displayedVariants = showSoldOutSizes
                          ? allVariants
                          : allVariants.filter((v) => v.stock > 0);
                        if (displayedVariants.length === 0) {
                          return (
                            <span className="text-red-500 font-semibold uppercase tracking-wider">
                              Sold Out
                            </span>
                          );
                        }
                        return displayedVariants.map((v, idx, arr) => {
                          const isSoldOut = v.stock <= 0;
                          return (
                            <span key={`variant-${v.name}-${idx}`} className="flex items-center gap-1">
                              <span className={isSoldOut ? 'text-red-500 line-through font-semibold' : 'text-[#00ffcc] font-medium'}>
                                {v.name}
                              </span>
                              {idx < arr.length - 1 && <span className="text-zinc-700 font-bold">,</span>}
                            </span>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* Add To Cart Big Neon button */}
                  {getVariantsForProduct(featuredProduct).length === 1 ? (
                    (() => {
                      const singleVariant = getVariantsForProduct(featuredProduct)[0];
                      const cartItem = cart.find(c => c.itemId === featuredProduct.id && c.variantName === singleVariant.name);
                      const cartQty = cartItem ? cartItem.quantity : 0;
                      
                      return cartQty > 0 ? (
                        <div className="w-full flex relative items-center justify-between rounded-xl overflow-hidden border border-[#00ffcc]/40 bg-[#0e1015] h-11 transition-all shadow-lg shadow-[#00ffcc]/10">
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleModifyCartQty(featuredProduct.id, singleVariant.name, -1); }}
                            className="h-full w-14 flex items-center justify-center text-[#00ffcc] hover:text-white bg-[#13161d] hover:bg-[#1a1d26] transition-colors cursor-pointer border-r border-[#00ffcc]/40"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="text-sm flex-1 text-center font-mono text-[#00ffcc] font-black">{cartQty} ADDED</span>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleItemClick(featuredProduct); }}
                            className="h-full w-14 flex items-center justify-center text-[#00ffcc] hover:text-white bg-[#13161d] hover:bg-[#1a1d26] transition-colors cursor-pointer border-l border-[#00ffcc]/40"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleItemClick(featuredProduct)}
                          className="w-full py-3 bg-gradient-to-tr from-[#00ffd2] to-[#12b295] hover:to-[#57ffd9] text-black font-sans font-bold uppercase text-xs tracking-widest rounded-xl flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all shadow-lg shadow-[#00ffcc]/10 cursor-pointer"
                        >
                          + Add to Basket
                        </button>
                      );
                    })()
                  ) : (
                    <button
                      onClick={() => handleItemClick(featuredProduct)}
                      className="w-full py-3 bg-gradient-to-tr from-[#00ffd2] to-[#12b295] hover:to-[#57ffd9] text-black font-sans font-bold uppercase text-xs tracking-widest rounded-xl flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all shadow-lg shadow-[#00ffcc]/10 cursor-pointer"
                    >
                      Select Size Options
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TWO COLUMN GRID BELOW */}
            {gridProducts.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 pb-6">
                {gridProducts.map((product, idx) => {
                  const variants = getVariantsForProduct(product);
                  const totalLiveQty = variants.reduce((sum, v) => sum + v.stock, 0);
                  const isLow = totalLiveQty <= 10;
                  
                  return (
                    <div 
                      key={product.id ? `grid-prod-${product.id}-${idx}` : `grid-prod-${idx}`}
                      className="bg-[#111319] border border-zinc-850/80 rounded-xl overflow-hidden flex flex-col justify-between shadow-lg"
                    >
                      {/* Grid Item Photo Section */}
                      <div className="relative h-40 bg-zinc-950 flex items-center justify-center p-0 border-b border-zinc-900/40 overflow-hidden group">
                        {isLow && (
                          <span className="absolute top-2 left-2 z-10 bg-red-950/90 backdrop-blur-sm text-red-500 border border-red-900 text-[8px] font-mono uppercase font-black px-1.5 py-0.5 rounded flex items-center gap-1 shadow-md">
                            ⚠️ Low
                          </span>
                        )}

                        <span className="absolute top-2 right-2 z-10 bg-black/80 backdrop-blur border border-zinc-800 text-[#00ffcc] font-mono font-bold text-xs px-2 py-0.5 rounded-md shadow-md">
                          {formatCurrency(product.price, activeCurrency)}
                        </span>

                        <img 
                          src={product.image_url} 
                          alt={product.name} 
                          className="w-full h-full object-cover filter brightness-[0.80] group-hover:brightness-100 group-hover:scale-105 transition-all duration-500"
                          referrerPolicy="no-referrer"
                        />
                      </div>

                      {/* Info & action block */}
                      <div className="p-3 flex flex-col justify-between flex-grow space-y-2.5 bg-[#0e1015]">
                        <div className="min-h-[46px]">
                          <h4 className="text-[11px] font-bold tracking-wide text-white uppercase font-display line-clamp-2">
                            {product.name}
                          </h4>
                          
                          {/* Sizes / Subtext */}
                          <p className="text-[8px] font-mono text-zinc-500 mt-1 uppercase tracking-wide truncate">
                            {product.item_type === 'CD' || product.item_type === 'Vinyl' 
                              ? product.item_type 
                              : variants.map(v => v.name).join(', ')
                            }
                          </p>
                        </div>

                        {/* Button */}
                        <div className="flex items-center gap-1 mt-1">
                          {variants.length === 1 ? (
                            (() => {
                              const singleVariantCartItem = cart.find(c => c.itemId === product.id && c.variantName === variants[0].name);
                              const cartQty = singleVariantCartItem ? singleVariantCartItem.quantity : 0;
                              return (
                                <div className="w-full flex relative items-center justify-between rounded-lg overflow-hidden border border-zinc-900 bg-zinc-950 h-7 transition-all">
                                  {cartQty > 0 ? (
                                    <>
                                      <button 
                                        onClick={(e) => { e.stopPropagation(); handleModifyCartQty(product.id, variants[0].name, -1); }}
                                        className="h-full w-8 flex items-center justify-center text-zinc-400 hover:text-white bg-[#1a1d26] hover:bg-[#252830] transition-colors cursor-pointer"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <span className="text-[10px] font-mono text-[#00ffcc] font-black">{cartQty}</span>
                                      <button 
                                        onClick={(e) => { e.stopPropagation(); handleItemClick(product); }}
                                        className="h-full w-8 flex items-center justify-center text-zinc-400 hover:text-[#00ffcc] bg-[#1a1d26] hover:bg-[#252830] transition-colors cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      onClick={() => handleItemClick(product)}
                                      className="flex-1 h-full py-1.5 bg-[#00ffcc] hover:bg-[#0fd9ae] text-black font-sans font-bold uppercase text-[9px] tracking-wider flex items-center justify-center transition-all cursor-pointer w-full"
                                    >
                                      + Add
                                    </button>
                                  )}
                                </div>
                              );
                            })()
                          ) : (
                            <button
                              onClick={() => handleItemClick(product)}
                              className="w-full py-1.5 bg-[#1f2330] hover:bg-[#2a3040] text-zinc-300 hover:text-white font-sans font-bold uppercase text-[9px] tracking-wider rounded-lg flex items-center justify-center transition-all cursor-pointer border border-zinc-700"
                            >
                              Select Size
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* COLLAPSIBLE 1-ROW STICKY CHECKOUT BAR (Anchored cleanly above bottom nav) */}
      <AnimatePresence>
        {cart.length > 0 && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", damping: 26, stiffness: 260 }}
            className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-16px)] max-w-[600px] z-40 bg-[#0b0d13]/98 backdrop-blur-md border border-zinc-800 rounded-2xl shadow-[0_-12px_36px_rgba(0,0,0,0.9)] overflow-hidden"
          >
            {/* Expandable Basket Drawer */}
            <AnimatePresence>
              {isCartExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden border-b border-zinc-800/80"
                >
                  <div className="px-4 py-3 max-h-48 overflow-y-auto">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-mono text-[#00ffcc] uppercase tracking-widest font-bold flex items-center gap-1.5">
                        <ShoppingCart className="w-3.5 h-3.5" />
                        Basket ({cartTotalItemCount})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCart([]);
                          setIsCartExpanded(false);
                        }}
                        className="text-[9px] font-mono uppercase bg-rose-950/40 text-rose-300 hover:bg-rose-900/60 px-2 py-0.5 rounded cursor-pointer transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {cart.map((c, i) => (
                        <div key={`cart-row-${c.itemId}-${c.variantName}-${i}`} className="flex items-center justify-between bg-[#13161d] p-1.5 rounded-lg border border-zinc-800/80 gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {c.image_url && (
                              <div className="w-7 h-7 rounded bg-zinc-900 shrink-0 border border-zinc-800 overflow-hidden">
                                <img src={c.image_url} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              </div>
                            )}
                            <div className="flex flex-col min-w-0">
                              <span className="text-[10px] font-bold text-white truncate leading-tight uppercase font-display">{c.name}</span>
                              <span className="text-[8.5px] font-mono text-zinc-500 uppercase">{c.variantName}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[9px] font-mono text-zinc-400">x{c.quantity}</span>
                            <span className="text-[10px] font-mono text-[#00ffcc] font-bold tabular-nums">{formatCurrency(c.price * c.quantity, activeCurrency)}</span>
                            <button
                              type="button"
                              onClick={() => handleModifyCartQty(c.itemId, c.variantName, -c.quantity)}
                              className="text-zinc-500 hover:text-rose-400 cursor-pointer p-0.5"
                              aria-label="Remove item"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Compact 1-Row Checkout Summary Bar */}
            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsCartExpanded((prev) => !prev)}
                className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
              >
                <div className="w-8 h-8 rounded-xl bg-[#00ffcc]/15 border border-[#00ffcc]/30 flex items-center justify-center text-[#00ffcc] shrink-0">
                  {isCartExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <span className="text-[9.5px] text-zinc-400 font-mono uppercase tracking-wider block leading-none">
                    {cartTotalItemCount} item{cartTotalItemCount === 1 ? '' : 's'} • tap to {isCartExpanded ? 'hide' : 'edit'}
                  </span>
                  <span className="text-lg font-mono text-white font-black tabular-nums leading-tight">
                    {formatCurrency(cartTotalValue, activeCurrency)}
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setIsCheckoutDrawerOpen(true)}
                className="px-6 py-2.5 bg-gradient-to-r from-[#00ffd2] to-[#12b295] hover:brightness-110 text-black font-sans font-bold uppercase text-xs tracking-widest rounded-xl transition-all shadow-lg shadow-[#00ffd2]/15 active:scale-95 flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                Checkout <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* BUNDLE CREATOR OVERLAY MODAL */}
      <AnimatePresence>
        {isBundleModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="bg-[#0e1015] border border-[#252830] rounded-2xl w-full max-w-sm overflow-hidden flex flex-col shadow-2xl relative"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-violet-500 to-indigo-500" />

              <button
                type="button"
                onClick={() => setIsBundleModalOpen(false)}
                className="absolute top-3.5 right-3.5 text-zinc-500 hover:text-white transition-colors z-20 cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="p-5 flex flex-col min-h-[420px] justify-between relative z-10">
                {(() => {
                  const bundleEntries = inventory.flatMap((item, itemIdx) =>
                    getVariantsForProduct(item).map((variant, vIdx) => ({
                      item,
                      itemIdx,
                      variant,
                      vIdx,
                      isSoldOut: variant.stock <= 0,
                    }))
                  );
                  const soldOutBundleCount = bundleEntries.filter((e) => e.isSoldOut).length;
                  const visibleBundleEntries = showSoldOutSizes
                    ? bundleEntries
                    : bundleEntries.filter((e) => !e.isSoldOut);

                  return (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[8.5px] font-mono text-violet-400 uppercase tracking-widest font-black flex items-center gap-1.5">
                            <PackagePlus className="w-3 h-3" /> Bundle Creator
                          </span>
                          <h3 className="text-xs font-bold font-display text-white uppercase tracking-wider mt-0.5 pr-6">
                            Select In-Stock Items For Bundle
                          </h3>
                        </div>
                        {soldOutBundleCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowSoldOutSizes((prev) => !prev)}
                            className={`mt-1 mr-6 shrink-0 px-2 py-1 rounded-lg border text-[9px] font-mono uppercase font-bold tracking-wider transition-colors cursor-pointer ${
                              showSoldOutSizes
                                ? 'bg-fuchsia-500/15 border-fuchsia-500/50 text-fuchsia-300'
                                : 'bg-zinc-900/90 border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {showSoldOutSizes ? 'Hide Sold Out' : `Show Sold Out (${soldOutBundleCount})`}
                          </button>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto my-3 space-y-2 max-h-[250px] pr-1">
                        {visibleBundleEntries.length === 0 ? (
                          <div className="py-8 px-4 text-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60">
                            <p className="text-[11px] font-mono text-zinc-400">
                              No in-stock variants available on the table.
                            </p>
                          </div>
                        ) : (
                          visibleBundleEntries.map(({ item, itemIdx, variant, vIdx, isSoldOut }) => {
                            const isSelected = (bundleItems || []).some(
                              (bi) => bi.item.id === item.id && bi.variantName === variant.name
                            );
                            return (
                              <button
                                type="button"
                                disabled={isSoldOut}
                                key={`bundle-item-${item.id || itemIdx}-${itemIdx}-${variant.name || vIdx}-${vIdx}`}
                                onClick={() => handleToggleBundleItem(item, variant.name, variant.stock)}
                                className={`w-full flex items-center justify-between p-2.5 rounded-xl border transition-all text-left ${
                                  isSoldOut
                                    ? 'bg-zinc-950/60 border-zinc-900 text-zinc-600 cursor-not-allowed opacity-50'
                                    : isSelected
                                    ? 'bg-violet-500/15 border-violet-500 text-violet-100 cursor-pointer'
                                    : 'bg-[#111319] border-zinc-800 text-zinc-300 hover:border-zinc-600 cursor-pointer'
                                }`}
                              >
                                <div className="flex flex-col min-w-0">
                                  <span className="text-[11px] font-bold uppercase font-display leading-tight truncate">{item?.name}</span>
                                  <span className="text-[9px] font-mono opacity-75">
                                    {variant.name} • {isSoldOut ? 'SOLD OUT' : `${variant.stock} left`}
                                  </span>
                                </div>
                                {isSelected && <Check className="w-4 h-4 text-violet-400 shrink-0" />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </>
                  );
                })()}

                <div className="space-y-3">
                  <input
                    type="text"
                    value={bundleName}
                    onChange={(e) => setBundleName(e.target.value)}
                    placeholder="Bundle name (e.g. Tee + Vinyl Pack)"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-violet-500 placeholder:text-zinc-600"
                  />

                  <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 overflow-hidden">
                    <span className="text-zinc-500 font-mono text-sm mr-2">{currencySymbol}</span>
                    <input
                      type="number"
                      value={bundlePrice}
                      onChange={(e) => setBundlePrice(e.target.value)}
                      placeholder="Bundle total price..."
                      className="bg-transparent border-none text-sm font-mono text-white focus:outline-none w-full placeholder:text-zinc-600"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveBundleAsPreset}
                      onChange={(e) => setSaveBundleAsPreset(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 accent-violet-500"
                    />
                    Save as reusable band preset
                  </label>

                  <button
                    type="button"
                    onClick={handleConfirmBundle}
                    className="w-full py-3 bg-gradient-to-tr from-violet-500 to-indigo-500 hover:brightness-110 text-white font-sans font-bold uppercase text-xs tracking-widest rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                  >
                    Add Bundle To Cart
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SIZE / VARIANT PICKER MODAL POPUP (Matching second screenshot design meticulously) */}
      <AnimatePresence>
        {pickerItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="bg-[#0b0d13] border-2 border-[#1f2330] rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl relative"
              id="size-variant-picker-modal"
            >
              <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#00ffcc_1px,transparent_1px)] [background-size:12px_12px] pointer-events-none" />
              
              {/* Close Button UI upper right */}
              <button 
                onClick={() => setPickerItem(null)}
                className="absolute top-4 right-4 text-red-500 hover:text-white bg-[#100305]/80 border border-red-800 rounded-lg p-1 transition-colors z-50 cursor-pointer"
              >
                <X className="w-4 h-4 text-red-400" />
              </button>

              <div className="p-5 flex flex-col min-h-[300px] justify-between relative z-10">
                {(() => {
                  const allPickerVariants = getVariantsForProduct(pickerItem);
                  const soldOutCount = allPickerVariants.filter((v) => v.stock <= 0).length;
                  const visiblePickerVariants = showSoldOutSizes
                    ? allPickerVariants
                    : allPickerVariants.filter((v) => v.stock > 0);

                  return (
                    <>
                      {/* Title + Compact Show Sold Out Toggle */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[8px] font-mono text-[#00ffcc] uppercase tracking-widest font-black block">Live Stock Panel</span>
                          <h3 className="text-xs font-bold font-display text-white uppercase tracking-wider mt-0.5 pr-8 truncate">
                            {pickerItem.name}
                          </h3>
                        </div>
                      </div>

                      {soldOutCount > 0 && (
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider">
                            {showSoldOutSizes
                              ? `Showing all ${allPickerVariants.length} sizes`
                              : `${soldOutCount} sold-out ${soldOutCount === 1 ? 'size' : 'sizes'} hidden`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowSoldOutSizes((prev) => !prev)}
                            className={`px-2 py-0.5 rounded-md border text-[9px] font-mono uppercase font-bold tracking-wider transition-colors cursor-pointer ${
                              showSoldOutSizes
                                ? 'bg-fuchsia-500/15 border-fuchsia-500/50 text-fuchsia-300'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {showSoldOutSizes ? 'Hide Sold Out' : 'Show Sold Out'}
                          </button>
                        </div>
                      )}

                      {/* Body: Variants List */}
                      <div className="space-y-2 py-4">
                        {visiblePickerVariants.length === 0 ? (
                          <div className="py-5 px-3 text-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 space-y-2">
                            <p className="text-[11px] font-mono text-zinc-400 uppercase font-bold">
                              All sizes sold out on table
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowSoldOutSizes(true)}
                              className="text-[10px] font-mono text-fuchsia-300 hover:text-fuchsia-200 underline cursor-pointer"
                            >
                              Show sold-out sizes ({soldOutCount})
                            </button>
                          </div>
                        ) : (
                          visiblePickerVariants.map((variant, index) => {
                            const activeQty = quantitiesState[variant.name] || 0;
                            const isSoldOut = variant.stock <= 0;

                            return (
                              <div key={`sales-stat-${variant.name}-${index}`} className="flex items-center justify-between gap-3 text-sm py-1">
                                {/* 1. Decrement / Increment group */}
                                <div className="flex items-center gap-1.5 bg-[#12151e]/90 border border-zinc-800 rounded-lg p-1 text-center font-mono">
                                  <button
                                    type="button"
                                    disabled={isSoldOut}
                                    onClick={() => handleModifyModalQty(variant.name, -1, variant.stock)}
                                    className={`w-5 h-5 flex items-center justify-center rounded transition-colors text-xs ${
                                      isSoldOut ? 'opacity-30 cursor-not-allowed' : 'hover:bg-zinc-800 text-zinc-400 cursor-pointer'
                                    }`}
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>

                                  <span className={`w-5 text-center text-xs font-black ${activeQty > 0 ? 'text-[#00ffcc]' : 'text-zinc-500'}`}>
                                    {activeQty}
                                  </span>

                                  <button
                                    type="button"
                                    disabled={isSoldOut}
                                    onClick={() => handleModifyModalQty(variant.name, 1, variant.stock)}
                                    className={`w-5 h-5 flex items-center justify-center rounded transition-colors text-xs ${
                                      isSoldOut ? 'opacity-30 cursor-not-allowed' : 'hover:bg-[#00ffcc]/20 text-[#00ffcc] cursor-pointer'
                                    }`}
                                  >
                                    <Plus className="w-3 h-3 text-[#00ffcc]" />
                                  </button>
                                </div>

                                {/* 2. Size Button tag */}
                                <div className="flex-grow">
                                  <span className={`inline-block px-3 py-1 rounded-lg text-xs font-mono border uppercase tracking-wider ${
                                    isSoldOut
                                      ? 'border-red-950/60 bg-red-950/15 text-red-500/50 line-through'
                                      : activeQty > 0
                                        ? 'border-[#fcd34d] text-[#fcd34d] bg-[#fcd34d]/5 font-black'
                                        : 'border-zinc-850 bg-zinc-900 text-zinc-350'
                                  }`}>
                                    {variant.name}
                                  </span>
                                </div>

                                {/* 3. Availability Text */}
                                <div className="text-right shrink-0">
                                  {isSoldOut ? (
                                    <span className="text-[10px] font-mono font-bold text-red-500 uppercase tracking-widest bg-red-950/20 px-1.5 py-0.5 rounded border border-red-950">
                                      Sold Out!
                                    </span>
                                  ) : (
                                    <span className={`text-[10px] font-mono ${variant.stock <= 5 ? 'text-amber-400 font-bold animate-pulse' : 'text-zinc-400'}`}>
                                      {variant.stock} Left
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </>
                  );
                })()}

                {/* Footer Solid button */}
                <button
                  type="button"
                  onClick={handleConfirmVariants}
                  className="w-full py-2.5 bg-[#00ffcc] hover:bg-[#0fd9ae] text-black font-mono font-bold uppercase text-[10px] tracking-widest rounded-lg flex items-center justify-center shadow-lg cursor-pointer mt-1"
                >
                  SELECT SIZES
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DETAILED CHECKOUT AND PAYMENT TYPE SLIDE DRAWER */}
      <AnimatePresence>
        {isCheckoutDrawerOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 backdrop-blur-md">
            <motion.div 
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="bg-[#0b0d13] border-t-2 border-zinc-800 rounded-t-3xl w-full max-w-sm max-h-[90vh] flex flex-col shadow-2xl overflow-hidden pb-8"
              id="payment-checkout-drawer"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-zinc-900 flex justify-between items-center bg-[#07080a]">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-[#00ffcc]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white font-display">
                    Basket Summary / Checkout
                  </h3>
                </div>
                <button 
                  onClick={() => setIsCheckoutDrawerOpen(false)}
                  className="p-1 hover:bg-zinc-800 rounded transition-colors text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="flex-grow overflow-y-auto p-5 pb-20 space-y-6">

                {/* Sales Representative Selector (Real Band Roster / Crew / General Split) */}
                <div className="space-y-2.5">
                  <span className="text-[10px] font-bold uppercase text-amber-500 tracking-widest flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-amber-500" /> SALES REPRESENTATIVE
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {salesReps.map((rep, rIdx) => (
                      <button
                        key={`rep-${rep.id}-${rIdx}`}
                        type="button"
                        onClick={() => setSelectedTeamMemberId(rep.id)}
                        className={`py-1.5 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                          selectedTeamMemberId === rep.id
                            ? 'bg-amber-500/10 border-amber-500/80 text-amber-400 font-bold shadow-[0_0_8px_rgba(245,158,11,0.15)]'
                            : 'bg-[#111319]/90 border-zinc-850 text-zinc-400 hover:border-zinc-700 hover:text-white'
                        }`}
                      >
                        <div className="text-[11px] truncate leading-tight font-sans">{rep.name}</div>
                        <div className="text-[8.5px] font-mono opacity-60 truncate mt-0.5">{rep.label}</div>
                      </button>
                    ))}
                  </div>
                </div>
                
                {/* 1. Order Summary Items */}
                <div className="space-y-3">
                  <span className="text-[10px] font-bold uppercase text-[#00ffcc] tracking-widest flex items-center gap-2">
                    <ShoppingCart className="w-3.5 h-3.5" /> ORDER SUMMARY
                  </span>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1 scrollbar-barely-visible">
                    {cart.map((cartItem, idx) => (
                      <div key={`${cartItem.itemId}-${cartItem.variantName}-${idx}`} className="bg-[#111319] border border-zinc-800 p-3 rounded-xl flex items-center justify-between shadow-sm">
                        <div className="flex items-center gap-3 min-w-0">
                          <img src={cartItem.image_url} className="w-10 h-10 rounded bg-zinc-900 border border-zinc-800 object-cover shrink-0" referrerPolicy="no-referrer" />
                          <div className="flex flex-col truncate">
                            <span className="text-[11px] font-bold text-white font-display truncate leading-tight">{cartItem.name} ({cartItem.variantName})</span>
                            <span className="text-[10px] font-mono text-zinc-400 mt-1">Qty: {cartItem.quantity} • {formatCurrency(cartItem.price, activeCurrency)} ea</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-[11px] font-mono font-bold text-white">{formatCurrency(cartItem.price * cartItem.quantity, activeCurrency)}</span>
                          <button 
                            onClick={() => handleRemoveFromCart(cartItem.itemId, cartItem.variantName)}
                            className="bg-red-500/10 hover:bg-red-500/20 text-red-400 p-1.5 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Order Adjustments */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !addSalesTax;
                        setAddSalesTax(next);
                        if (next && taxRateOverridePct <= 0) {
                          setTaxRateOverridePct(Number(activeShow?.tax_rate) > 0 ? Number(activeShow?.tax_rate) : 10);
                        }
                      }}
                      className={`p-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                        addSalesTax 
                          ? 'bg-blue-500/10 border-blue-500/40 text-blue-400' 
                          : 'bg-[#111319]/90 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      <div className="flex flex-col text-left">
                        <span className="text-[10px] font-bold uppercase tracking-wider font-display">Tax / VAT</span>
                        <span className="text-[8px] font-mono opacity-80 mt-0.5">
                          {taxRateOverridePct > 0
                            ? `${taxRateOverridePct}% ${taxInclusiveMode ? 'incl.' : 'added'}`
                            : 'Show rate (0%)'}
                        </span>
                      </div>
                      <div className={`w-3.5 h-3.5 rounded-full border transition-all flex items-center justify-center shrink-0 ${addSalesTax ? 'border-blue-400 bg-blue-500' : 'border-zinc-750'}`}>
                        {addSalesTax && <div className="w-1.5 h-1.5 rounded-full bg-white animate-scale-in" />}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsGiveaway(!isGiveaway)}
                      className={`p-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                        isGiveaway 
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-[#00ffcc]' 
                          : 'bg-[#111319]/90 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      <div className="flex flex-col text-left">
                        <span className="text-[10px] font-bold uppercase tracking-wider font-display">Giveaway</span>
                        <span className="text-[8px] font-mono opacity-80 mt-0.5">Zero due</span>
                      </div>
                      <div className={`w-3.5 h-3.5 rounded-full border transition-all flex items-center justify-center shrink-0 ${isGiveaway ? 'border-[#00ffcc] bg-[#00ffcc]' : 'border-zinc-750'}`}>
                        {isGiveaway && <div className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />}
                      </div>
                    </button>
                  </div>

                  {addSalesTax && (
                    <div className="bg-[#111319]/90 border border-blue-500/25 p-2.5 rounded-xl flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-mono uppercase text-blue-300 font-bold">Rate %</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          value={taxRateOverridePct}
                          onChange={(e) => setTaxRateOverridePct(Math.max(0, parseFloat(e.target.value) || 0))}
                          className="w-16 bg-black/50 border border-zinc-800 rounded px-2 py-0.5 text-xs font-mono text-white text-right focus:outline-none focus:border-blue-400"
                        />
                      </div>
                      <div className="flex bg-zinc-900 rounded-md overflow-hidden border border-zinc-800 shrink-0">
                        <button
                          type="button"
                          onClick={() => setTaxInclusiveMode(false)}
                          className={`px-2 py-1 text-[8.5px] font-mono font-bold uppercase cursor-pointer ${!taxInclusiveMode ? 'bg-blue-500 text-white' : 'text-zinc-500 hover:text-zinc-300'}`}
                        >
                          +Tax
                        </button>
                        <button
                          type="button"
                          onClick={() => setTaxInclusiveMode(true)}
                          className={`px-2 py-1 text-[8.5px] font-mono font-bold uppercase cursor-pointer ${taxInclusiveMode ? 'bg-emerald-500 text-black' : 'text-zinc-500 hover:text-zinc-300'}`}
                        >
                          VAT Incl.
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="bg-[#111319]/90 border border-zinc-800 p-2.5 rounded-xl flex items-center justify-between gap-3">
                    <div className="flex flex-col text-left">
                      <span className="text-[10px] font-bold text-zinc-300 font-display uppercase tracking-wider">Apply Discount</span>
                      <span className="text-[8px] font-mono text-zinc-500 mt-0.5">Custom reduction</span>
                    </div>
                    <div className="flex items-center gap-1.5 border border-zinc-800 bg-black/45 rounded-lg px-2 py-1 min-w-0 max-w-[150px] shrink-0">
                      <input 
                        type="number" 
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder={isZeroDecimalCurrency(activeCurrency) ? '0' : '0.00'}
                        className="bg-transparent border-none text-xs font-mono text-right text-white focus:outline-none w-full placeholder-zinc-850"
                      />
                      <div className="flex bg-zinc-900 rounded-md overflow-hidden border border-zinc-800 shrink-0">
                        <button 
                          type="button"
                          onClick={() => setDiscountType('fixed')}
                          className={`px-1.5 py-0.5 text-[9px] font-mono font-bold transition-colors cursor-pointer ${discountType === 'fixed' ? 'bg-blue-500 text-white' : 'text-zinc-600 hover:text-zinc-400'}`}
                        >
                          {currencySymbol}
                        </button>
                        <button 
                          type="button"
                          onClick={() => setDiscountType('%')}
                          className={`px-1.5 py-0.5 text-[9px] font-mono font-bold transition-colors cursor-pointer ${discountType === '%' ? 'bg-blue-500 text-white' : 'text-zinc-600 hover:text-zinc-400'}`}
                        >
                          %
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* TIPPING SECTION: SUPPORT THE CREW (Optional toggle for global regions) */}
                  <div className="bg-[#15191f]/95 border border-zinc-800/80 p-3 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col text-left">
                        <span className="text-[10px] font-bold text-[#00ffcc] font-display uppercase tracking-wider">Add Tip (Optional)</span>
                        <span className="text-[8px] font-mono text-zinc-500 mt-0.5">
                          {enableTipping ? 'Direct merchant gratitude' : 'Tipping presets hidden'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {calculatedTipAmount > 0 && (
                          <span className="text-[10px] font-mono font-bold text-[#00ffcc] bg-[#00ffcc]/10 px-2 py-0.5 rounded-lg">
                            +{formatCurrency(calculatedTipAmount, activeCurrency)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={handleToggleTippingEnabled}
                          className="text-[8.5px] font-mono uppercase font-bold px-2 py-0.5 rounded border border-zinc-700 text-zinc-400 hover:text-white hover:border-zinc-500 cursor-pointer"
                        >
                          {enableTipping ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>
                    {enableTipping && (
                      <>
                        <div className="grid grid-cols-5 gap-1.5">
                          {[
                            { label: 'None', value: 'none' },
                            { label: '10%', value: '10%' },
                            { label: '15%', value: '15%' },
                            { label: '20%', value: '20%' },
                            { label: 'Custom', value: 'custom' }
                          ].map((opt, optIdx) => (
                            <button
                              key={`tip-opt-${opt.value}-${optIdx}`}
                              type="button"
                              onClick={() => {
                                setTipType(opt.value as any);
                                if (opt.value !== 'custom') setCustomTipValue('');
                              }}
                              className={`py-1.5 px-1 rounded-lg text-[9px] font-mono font-bold uppercase transition-all cursor-pointer text-center ${
                                tipType === opt.value
                                  ? 'bg-[#00ffcc] text-black shadow-lg shadow-[#00ffcc]/15'
                                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {tipType === 'custom' && (
                          <div className="flex items-center gap-2 border border-zinc-800 bg-black/45 rounded-lg px-2.5 py-1.5">
                            <span className="text-[10px] font-mono text-zinc-500 font-bold">{currencySymbol}</span>
                            <input
                              type="number"
                              value={customTipValue}
                              onChange={(e) => setCustomTipValue(e.target.value)}
                              placeholder="Enter tip"
                              className="bg-transparent border-none text-xs font-mono text-white focus:outline-none w-full"
                              min="0"
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* 2.5 CUSTOMER LOYALTY CARD DISCOUNT INTEGRATION */}
                  <div className="bg-[#1c122e]/40 border border-purple-900/50 p-4 rounded-xl space-y-3 transition-colors duration-200">
                    <button
                      type="button"
                      onClick={() => setIsLoyaltyExpanded(!isLoyaltyExpanded)}
                      className="w-full flex items-center justify-between text-left focus:outline-none cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <QrCode className="w-4 h-4 text-purple-400 font-bold" />
                        <div className="flex flex-col">
                          <span className="text-[11px] font-bold text-purple-300 font-display uppercase tracking-wider">
                            VIP Loyalty Checkout
                          </span>
                          {!isLoyaltyExpanded && (
                            <span className="text-[9px] text-zinc-500 font-mono mt-0.5">
                              {appliedLoyaltyMember 
                                ? `Active: ${appliedLoyaltyMember.name} (${
                                    appliedLoyaltyDiscountType === 'quiz'
                                      ? '25%'
                                      : appliedLoyaltyDiscountType === 'signup'
                                        ? `${vipOfferConfig.welcomeDiscountPct}%`
                                        : `${vipOfferConfig.lifetimeDiscountPct}%`
                                  } Off)`
                                : 'Tap to expand member lookup / voucher'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {appliedLoyaltyMember && !isLoyaltyExpanded && (
                          <span className="bg-[#00ffcc]/10 border border-[#00ffcc]/20 text-[#00ffcc] text-[8px] font-mono font-bold px-1.5 py-0.5 rounded uppercase">
                            Applied
                          </span>
                        )}
                        <ChevronDown className={`w-3.5 h-3.5 text-purple-400 transition-transform duration-200 ${isLoyaltyExpanded ? 'rotate-180' : ''}`} />
                      </div>
                    </button>

                    {isLoyaltyExpanded && (
                      <div className="pt-2 border-t border-purple-950/30 space-y-3">
                        {!appliedLoyaltyMember ? (
                          <div className="space-y-3 font-mono text-[10px]">
                            
                            {/* Selector/Phone query inputs */}
                            <div className="space-y-2">
                              <p className="text-[9px] text-zinc-400 font-sans leading-none">
                                Enter the member's details or their printed loyalty card's promo code:
                              </p>

                              <div className="grid grid-cols-2 gap-2">
                                <input
                                  type="tel"
                                  value={loyaltySearchPhone}
                                  onChange={(e) => setLoyaltySearchPhone(e.target.value.replace(/\D/g, ''))}
                                  placeholder="Phone Lookup"
                                  className="w-full bg-black/40 border border-purple-950 p-2 rounded text-[10px] text-white focus:outline-none focus:border-purple-500 text-center"
                                />
                                <input
                                  type="text"
                                  maxLength={4}
                                  value={loyaltySearchPin}
                                  onChange={(e) => setLoyaltySearchPin(e.target.value.replace(/\D/g, ''))}
                                  placeholder="4-Digit PIN"
                                  className="w-full bg-black/40 border border-purple-950 p-2 rounded text-[10px] text-white focus:outline-none focus:border-purple-500 text-center"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  const cleanPhone = loyaltySearchPhone.replace(/\D/g, '');
                                  if (!cleanPhone || loyaltySearchPin.length !== 4) {
                                    triggerNotification('Enter phone and 4-digit PIN first!');
                                    return;
                                  }
                                  const matched = bandScopedLoyaltyMembers.find(
                                    m => m.phone.replace(/\D/g, '') === cleanPhone && m.pin === loyaltySearchPin
                                  );
                                  if (matched) {
                                    setAppliedLoyaltyMember(matched);
                                    setAppliedLoyaltyDiscountType('lifetime');
                                    triggerNotification(`${vipOfferConfig.lifetimeDiscountPct}% Lifetime VIP discount active for ${matched.name}!`);
                                    addLog(`Applied ${vipOfferConfig.lifetimeDiscountPct}% lifetime VIP discount at checkout for ${matched.name}`);
                                  } else {
                                    triggerNotification('No matching registered VIP profile found!');
                                  }
                                }}
                                className="w-full bg-purple-900/35 hover:bg-purple-900/50 border border-purple-800 text-purple-200 py-1.5 rounded text-[9px] uppercase font-bold tracking-wider cursor-pointer"
                              >
                                Verify & Apply {vipOfferConfig.lifetimeDiscountPct}% Lifetime OFF
                              </button>
                            </div>

                            {/* Promo / barcode vouchers integration (strict PIN verification for VIP<pct> & QUIZ50) */}
                            <div className="space-y-2 pt-2 border-t border-purple-950/50">
                              <p className="text-[9px] text-zinc-400 font-sans leading-none">
                                OR Enter {vipOfferConfig.welcomeDiscountPct}% Off VIP / 25% Quiz Voucher Code:
                              </p>
                              <div className="flex gap-1">
                                <input
                                  type="text"
                                  value={loyaltyPromoInput}
                                  onChange={(e) => setLoyaltyPromoInput(e.target.value)}
                                  placeholder={`VIP${vipOfferConfig.welcomeDiscountPct}-NAME-PIN or QUIZ50-...`}
                                  className="flex-grow bg-black/40 border border-purple-950 p-2 rounded text-[10px] text-white focus:outline-none focus:border-purple-500 uppercase font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const result = verifyVipVoucherCode(
                                      loyaltyPromoInput,
                                      bandScopedLoyaltyMembers,
                                      activeBandId
                                    );
                                    if (!result.matched || !result.member) {
                                      triggerNotification(result.error || 'Voucher code could not be verified.');
                                      return;
                                    }
                                    const resolvedType = result.discountType || 'signup';
                                    setAppliedLoyaltyMember(result.member);
                                    setAppliedLoyaltyDiscountType(resolvedType);
                                    const pctApplied =
                                      resolvedType === 'quiz'
                                        ? 25
                                        : result.discountPct ?? vipOfferConfig.welcomeDiscountPct;
                                    triggerNotification(
                                      `${pctApplied}% ${resolvedType === 'quiz' ? 'Quiz' : 'VIP'} voucher verified for ${result.member.name}!`
                                    );
                                    addLog(`Applied verified ${resolvedType} voucher (${pctApplied}% off) at checkout for ${result.member.name}`);
                                  }}
                                  className="bg-purple-600 hover:bg-purple-500 text-white px-3 py-2 rounded text-[9px] uppercase font-bold tracking-wider shrink-0 cursor-pointer"
                                >
                                  Verify
                                </button>
                              </div>
                            </div>

                          </div>
                        ) : (
                          <div className="bg-purple-950/30 border border-purple-900 p-3 rounded-xl flex items-center justify-between text-[10px] font-mono">
                            <div className="space-y-1">
                              <span className="text-zinc-500 block uppercase font-bold">Applied VIP Account</span>
                              <span className="text-sm font-black text-white block uppercase leading-none">{appliedLoyaltyMember.name}</span>
                              <span className="text-purple-300 block font-bold">
                                {appliedLoyaltyDiscountType === 'quiz'
                                  ? '25% off quiz reward voucher'
                                  : appliedLoyaltyDiscountType === 'signup'
                                    ? `${vipOfferConfig.welcomeDiscountPct}% off signup voucher`
                                    : `${vipOfferConfig.lifetimeDiscountPct}% lifetime VIP discount`}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setAppliedLoyaltyMember(null);
                                setAppliedLoyaltyDiscountType('none');
                                triggerNotification('Loyalty VIP benefits removed');
                              }}
                              className="bg-red-500/10 hover:bg-red-500/20 text-red-400 p-2 rounded text-[9px] uppercase font-bold tracking-wider font-mono border border-red-950/50 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Payment Method block */}
                <div className="space-y-2">
                  {isActiveShowCashless && (
                    <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/35 text-[10px] font-mono uppercase tracking-wider text-fuchsia-300 font-bold">
                      <span>Cashless Venue Active</span>
                      <span className="text-zinc-400">Card / Digital Only</span>
                    </div>
                  )}
                  <div className={`grid ${isActiveShowCashless ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                    {!isActiveShowCashless && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('CASH')}
                        className={`p-4 rounded-xl border flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                          paymentMethod === 'CASH'
                            ? 'bg-[#181d26] border-[#00ffcc] text-[#00ffcc]'
                            : 'bg-[#111319]/80 border-zinc-850 text-emerald-500/50 hover:border-[#00ffcc]/50 hover:text-[#00ffcc]'
                        }`}
                      >
                        <Coins className="w-6 h-6" />
                        <span className="text-[11px] font-display font-bold uppercase tracking-wider">CASH</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setPaymentMethod('CARD')}
                      className={`p-4 rounded-xl border flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer ${
                        paymentMethod === 'CARD'
                          ? 'bg-[#181d26] border-[#00ffcc] text-zinc-100'
                          : 'bg-[#111319]/80 border-[#252830] text-zinc-400 hover:border-zinc-500 hover:text-white'
                      }`}
                    >
                      <CreditCard className="w-6 h-6" />
                      <span className="text-[11px] font-display font-bold uppercase tracking-wider">CARD</span>
                    </button>
                  </div>
                  
                  <div className={`grid ${isCashAppSupported ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('PAYPAL')}
                      className={`p-3 rounded-xl border flex items-center gap-3 transition-colors cursor-pointer ${
                        paymentMethod === 'PAYPAL'
                          ? 'bg-amber-950/20 border-amber-500/80 text-white'
                          : 'bg-[#111319]/80 border-[#252830] text-zinc-400 hover:border-zinc-500 hover:text-white'
                      }`}
                    >
                      <div className="bg-amber-500/20 p-2 rounded-lg text-amber-500">
                        <Sparkles className="w-5 h-5 text-amber-400" />
                      </div>
                      <div className="flex flex-col text-left">
                        <span className="text-[11px] font-display font-bold uppercase text-white">PayPal</span>
                        <span className="text-[9px] font-mono text-amber-500/80">Live Smart Pay</span>
                      </div>
                    </button>

                    {isCashAppSupported && (
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('QR')}
                        className={`p-3 rounded-xl border flex items-center gap-3 transition-colors cursor-pointer ${
                          paymentMethod === 'QR'
                            ? 'bg-emerald-950/20 border-emerald-500/80 text-white'
                            : 'bg-[#111319]/80 border-[#252830] text-zinc-400 hover:border-zinc-500 hover:text-white'
                        }`}
                      >
                        <div className="bg-emerald-500/20 p-2 rounded-lg text-emerald-400">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <div className="flex flex-col text-left">
                          <span className="text-[11px] font-display font-bold uppercase text-white">Cash App</span>
                          <span className="text-[9px] font-mono text-emerald-400/80">US / UK Scan & Pay</span>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Cash Quick Options */}
                  <AnimatePresence>
                    {paymentMethod === 'CASH' && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="bg-[#111319]/80 border border-zinc-800 rounded-xl p-3 mt-2 flex flex-col gap-2">
                          <span className="text-[10px] font-bold text-white uppercase tracking-wider block">Cash Received</span>
                          <div className="grid grid-cols-4 gap-2">
                            {['exact', ...quickCashDenominations.slice(0, 3).map(String)].map((opt, optIdx) => (
                              <button
                                key={`cash-opt-${opt}-${optIdx}`}
                                onClick={() => setCashGivenOption(opt)}
                                className={`py-2 px-1 text-[11px] font-mono rounded-lg transition-colors border ${
                                  cashGivenOption === opt
                                    ? 'bg-[#00ffcc]/10 border-[#00ffcc] text-[#00ffcc]'
                                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600'
                                }`}
                              >
                                {opt === 'exact' ? 'Exact' : `${currencySymbol}${Number(opt).toLocaleString()}`}
                              </button>
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <button
                                onClick={() => setCashGivenOption('custom')}
                                className={`py-2 px-3 text-[11px] font-mono rounded-lg transition-colors border flex-shrink-0 ${
                                  cashGivenOption === 'custom'
                                    ? 'bg-[#00ffcc]/10 border-[#00ffcc] text-[#00ffcc]'
                                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600'
                                }`}
                            >
                              Custom
                            </button>
                            {cashGivenOption === 'custom' && (
                              <div className="flex items-center gap-1 bg-zinc-900 border border-[#00ffcc]/50 rounded-lg px-2 flex-grow overflow-hidden">
                                <span className="text-zinc-500 font-mono text-sm">{currencySymbol}</span>
                                <input
                                  type="number"
                                  value={customCashValue}
                                  onChange={(e) => setCustomCashValue(e.target.value)}
                                  placeholder={isZeroDecimalCurrency(activeCurrency) ? '0' : '0.00'}
                                  className="bg-transparent border-none text-sm font-mono text-white focus:outline-none w-full"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* 4. Order Total block */}
                <div className="bg-[#0e1015] border border-zinc-900 rounded-xl p-4 space-y-2">
                  <span className="text-[10px] font-bold uppercase text-[#00ffcc] tracking-widest flex items-center gap-2 border-b border-zinc-800/80 pb-2 mb-3">
                    <ShoppingCart className="w-3.5 h-3.5" /> ORDER TOTAL ({activeCurrency})
                  </span>
                  
                  <div className="flex justify-between items-center text-[11px] text-zinc-400 font-sans">
                    <span>Subtotal</span>
                    <span className="font-bold text-white">{formatCurrency(cartSubtotal, activeCurrency)}</span>
                  </div>
                  
                  {addSalesTax && taxAmount > 0 && (
                    <div className="flex justify-between items-center text-[11px] text-zinc-400 font-sans">
                      <div className="flex flex-col">
                        <span>{taxInclusiveMode ? 'Included VAT / GST' : 'Tax / VAT'}</span>
                        <span className="text-[9px] font-mono">
                          ({taxRateOverridePct}%{taxInclusiveMode ? ' incl.' : ''})
                        </span>
                      </div>
                      <span className="font-bold text-white">
                        {taxInclusiveMode ? `(${formatCurrency(taxAmount, activeCurrency)})` : formatCurrency(taxAmount, activeCurrency)}
                      </span>
                    </div>
                  )}
                  
                  {discountAmount > 0 && !isGiveaway && (
                    <div className="flex justify-between items-center text-[11px] text-zinc-400 font-sans">
                      <span>Discount</span>
                      <span className="font-bold text-red-400">-{formatCurrency(discountAmount, activeCurrency)}</span>
                    </div>
                  )}

                  {isGiveaway && (
                    <div className="flex justify-between items-center text-[11px] text-[#00ffcc] font-sans">
                      <span>Giveaway Comp</span>
                      <span className="font-bold">-{formatCurrency(cartSubtotal, activeCurrency)}</span>
                    </div>
                  )}

                  {calculatedTipAmount > 0 && (
                    <div className="flex justify-between items-center text-[11px] text-zinc-400 font-sans">
                      <span>Gratuity (Tip)</span>
                      <span className="font-bold text-[#00ffcc]">+{formatCurrency(calculatedTipAmount, activeCurrency)}</span>
                    </div>
                  )}
                  
                  <div className="border-t border-zinc-800 pt-3 mt-2 mb-1 flex justify-between items-center">
                    <span className="text-sm font-display uppercase font-bold text-white tracking-wide">Total Due</span>
                    <span className="text-2xl font-display font-bold text-[#00ffcc]">{formatCurrency(cartTotalValue, activeCurrency)}</span>
                  </div>

                  {paymentMethod === 'CASH' && cashReceived !== null && (
                    <>
                      <div className="flex justify-between items-center text-[11px] text-zinc-400 font-sans pt-1">
                        <span>Cash Received</span>
                        <span className="font-bold text-white">{formatCurrency(cashReceived, activeCurrency)}</span>
                      </div>
                      <div className="flex justify-between items-center text-[13px] text-[#00ffcc] font-sans font-bold pt-1">
                        <span>Change Due</span>
                        <span>{formatCurrency(changeDue, activeCurrency)}</span>
                      </div>
                    </>
                  )}
                </div>

                {/* Live PayPal & Card integrated fields directly in the scroll container */}
                {paymentMethod === 'PAYPAL' && (
                  <div className="space-y-4 bg-[#0e1015] border border-amber-500/25 rounded-2xl p-4 shadow-xl">
                    <div className="flex items-center justify-between border-b border-zinc-800/85 pb-2 mb-1">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest flex items-center gap-1.5 animate-pulse">
                          ⚡ PAYPAL GATEWAY OPTIONS
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500">
                          Active Code: {currentPaypalOrderId || 'GENERATING...'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('CASH');
                          triggerNotification("Switched back to Cash payment.");
                        }}
                        className="bg-zinc-900 border border-zinc-850 text-[9px] text-zinc-400 font-mono py-1 px-2 rounded-md hover:text-white hover:border-zinc-500 transition-all cursor-pointer"
                      >
                        CLOSE
                      </button>
                    </div>

                    {/* Dual Mode Select Tab Bar */}
                    <div className="grid grid-cols-2 gap-1 bg-[#151821] p-1 rounded-xl border border-zinc-850">
                      <button
                        type="button"
                        onClick={() => setPaypalCheckoutMode('SELF')}
                        className={`py-2 text-[9.5px] uppercase font-mono font-bold tracking-wider rounded-lg transition duration-150 cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                          paypalCheckoutMode === 'SELF'
                            ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400 font-black'
                            : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                        }`}
                      >
                        <span>Scan QR Code</span>
                        <span className="text-[7.5px] opacity-60">Customer's Phone</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaypalCheckoutMode('MERCHANT')}
                        className={`py-2 text-[9.5px] uppercase font-mono font-bold tracking-wider rounded-lg transition duration-150 cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                          paypalCheckoutMode === 'MERCHANT'
                            ? 'bg-zinc-850 border border-zinc-700 text-white font-black'
                            : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                        }`}
                      >
                        <span>POS Register</span>
                        <span className="text-[7.5px] opacity-60">Backup Screen</span>
                      </button>
                    </div>

                    {/* Path A: Customer Self-Pay QR Code display */}
                    {paypalCheckoutMode === 'SELF' ? (
                      <div className="space-y-4 pt-1 flex flex-col items-center text-center">
                        <div className="text-zinc-300 font-mono text-[10px] leading-relaxed max-w-[240px]">
                          Point camera at this code to finalize payment securely on <span className="text-amber-400 font-semibold">your phone</span>.
                        </div>

                        {/* Bundled offline-capable QR Code block */}
                        {currentPaypalOrderId && (() => {
                          const compactCart = cart.map(c => ({
                            itemId: c.itemId,
                            name: c.name,
                            variantName: c.variantName,
                            quantity: c.quantity,
                            price: c.price
                          }));
                          const safeImageUrl = (cart[0]?.image_url && !cart[0].image_url.startsWith('data:'))
                            ? cart[0].image_url
                            : '';

                          const payLink = `${window.location.origin}/pay?checkout_mode=merch&id=${currentPaypalOrderId}&amount=${formatPayPalValue(cartTotalValue)}&currency=${encodeURIComponent(activeCurrency)}&item_name=${encodeURIComponent(cart[0]?.name || 'Basket')}${cart.length > 1 ? ` + ${cartTotalItemCount - cart[0].quantity} item(s)` : ''}&item_type=${encodeURIComponent(cart[0]?.variantName || 'Multiple')}&quantity=${cartTotalItemCount}&show_id=${selectedShowId || 'unlinked'}&band_id=${activeBandId || 'unlinked'}&band_name=${encodeURIComponent(activeBandName || 'Band')}&image_url=${encodeURIComponent(safeImageUrl)}&cart_items=${encodeURIComponent(JSON.stringify(compactCart))}`;

                          return (
                            <div className="relative p-3.5 bg-white border border-zinc-700 rounded-2xl shadow-xl flex flex-col items-center">
                              <QRCode value={payLink} size={172} bgColor="#ffffff" fgColor="#090a0f" />
                            </div>
                          );
                        })()}

                        {/* Polling live feedback status indicator */}
                        <div className="flex items-center gap-1.5 py-0.5 px-3 bg-amber-500/5 rounded-full border border-amber-500/10">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          <span className="text-[9px] font-mono text-amber-300 uppercase tracking-wider">
                            Listening for confirmed customer checkout...
                          </span>
                        </div>

                        <div className="w-full pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentMethod('CASH');
                              triggerNotification("Switched back to Cash payment.");
                            }}
                            className="w-full py-2 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-400 hover:text-white font-mono text-[9px] uppercase font-bold tracking-wider rounded-xl transition cursor-pointer"
                          >
                            Cancel Transaction
                          </button>
                        </div>
                      </div>
                    ) : !PAYPAL_CLIENT_ID ? (
                      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center space-y-2">
                        <p className="text-[10px] font-mono text-zinc-300 uppercase font-bold">
                          PayPal Client ID Not Configured
                        </p>
                        <p className="text-[10px] font-sans text-zinc-500">
                          Set `VITE_PAYPAL_CLIENT_ID` in environment settings, or switch to Stripe Card checkout.
                        </p>
                      </div>
                    ) : (
                      /* Path B: Merchant Backup Traditional popup checkout buttons */
                      <PayPalScriptProvider options={{ clientId: PAYPAL_CLIENT_ID, currency: activeCurrency }}>
                        <div className="space-y-3">
                          <p className="text-[10px] font-sans text-zinc-400 text-center">
                            Process payment directly on the merchant tablet using PayPal/Cards.
                          </p>
                          <div className="paypal-button-container min-h-[50px] relative z-[100] overflow-y-visible">
                            <PayPalButtons
                              style={{ layout: "vertical", color: "gold", shape: "rect", label: "paypal" }}
                              createOrder={(data, actions) => {
                                if (cartTotalValue <= 0) {
                                  triggerNotification("Cannot process zero-amount transactions with PayPal.");
                                  throw new Error("Zero-amount transaction");
                                }
                                return actions.order.create({
                                  intent: "CAPTURE",
                                  purchase_units: [
                                    {
                                      amount: {
                                        currency_code: activeCurrency,
                                        value: formatPayPalValue(cartTotalValue),
                                      },
                                      description: `Nexus Core - ${cartTotalItemCount} items`
                                    },
                                  ],
                                });
                              }}
                              onApprove={async (data, actions) => {
                                if (actions.order) {
                                  try {
                                    const details = await actions.order.capture();
                                    const payerName = details.payer?.name?.given_name || 'Customer';
                                    const paymentId = details.id || 'N/A';
                                    addLog(`PayPal Payment Captured. ID: ${paymentId}. Buyer: ${payerName}`);
                                    triggerNotification(`PayPal payment authorization success! Thank you ${payerName}.`);
                                    await handleCheckoutSubmit('PAYPAL');
                                  } catch (err) {
                                    console.error("Error capturing PayPal order:", err);
                                    triggerNotification("Failed to capture PayPal token. Try again.");
                                  }
                                }
                              }}
                              onError={(err) => {
                                console.error("PayPal Smart Button Error:", err);
                                triggerNotification("PayPal transaction error. Please check card or connection.");
                              }}
                              onCancel={() => {
                                addLog("User canceled PayPal payment popup.");
                                triggerNotification("PayPal payment was canceled.");
                              }}
                            />
                          </div>

                          <div className="border-t border-zinc-800/65 pt-3">
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentMethod('CASH');
                                triggerNotification("Switched back to Cash payment.");
                              }}
                              className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-zinc-400 hover:text-white font-mono text-[10px] uppercase font-bold tracking-wider rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
                            >
                              <X className="w-3.5 h-3.5" />
                              Pay another way
                            </button>
                          </div>
                        </div>
                      </PayPalScriptProvider>
                    )}
                  </div>
                )}

                {/* Integrated Stripe Card POS Register */}
                {paymentMethod === 'CARD' && (
                  <div className="space-y-4 bg-[#0e1015] border border-purple-500/25 rounded-2xl p-4 shadow-xl">
                    <div className="flex items-center justify-between border-b border-zinc-800/85 pb-2 mb-1">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-[#A855F7] uppercase tracking-widest flex items-center gap-1.5">
                          STRIPE CARD POS REGISTER
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500">
                          92.23% Artist Payout • 7.77% Platform Fee
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('CASH');
                          triggerNotification("Switched back to Cash payment.");
                        }}
                        className="bg-zinc-900 border border-zinc-800 text-[9px] text-zinc-400 font-mono py-1 px-2 rounded-md hover:text-white hover:border-zinc-500 transition-all cursor-pointer"
                      >
                        CLOSE
                      </button>
                    </div>

                    {/* 2 Mode selectors: Customer QR Checkout vs Direct Stripe Page */}
                    <div className="grid grid-cols-2 gap-2 bg-black/40 p-1 rounded-xl border border-zinc-900">
                      <button
                        type="button"
                        onClick={() => setCardCheckoutTab('NFC')}
                        className={`py-2 px-3 rounded-lg flex items-center justify-center gap-2 text-[10px] font-sans font-bold uppercase tracking-wider transition-all cursor-pointer ${
                          cardCheckoutTab === 'NFC'
                            ? 'bg-purple-500/15 border border-purple-500/40 text-purple-300 font-black'
                            : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                        }`}
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#A855F7]" />
                        <div className="flex flex-col text-left">
                          <span>Stripe QR</span>
                          <span className="text-[7.5px] opacity-60 font-mono">Apple / Google Pay</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCardCheckoutTab('READER')}
                        className={`py-2 px-3 rounded-lg flex items-center justify-center gap-2 text-[10px] font-sans font-bold uppercase tracking-wider transition-all cursor-pointer ${
                          cardCheckoutTab === 'READER'
                            ? 'bg-purple-500/15 border border-purple-500/40 text-purple-300 font-black'
                            : 'text-zinc-500 hover:text-zinc-300 border border-transparent'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5 text-[#A855F7]" />
                        <div className="flex flex-col text-left">
                          <span>Card Reader</span>
                          <span className="text-[7.5px] opacity-60 font-mono">POS Register</span>
                        </div>
                      </button>
                    </div>

                    {stripePosError && (
                      <div className="bg-rose-950/40 border border-rose-500/40 rounded-xl p-2.5 text-[10px] font-mono text-rose-300">
                        {stripePosError}
                      </div>
                    )}

                    {/* Real Stripe Checkout generation & QR display */}
                    <div className="space-y-3 pt-1 flex flex-col items-center text-center">
                      {!stripePosCheckoutUrl ? (
                        <div className="w-full py-5 px-4 bg-zinc-950/60 border border-zinc-800 rounded-2xl flex flex-col items-center gap-3">
                          <div className="w-11 h-11 rounded-full bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-[#A855F7]">
                            {cardCheckoutTab === 'NFC' ? <QrCode className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
                          </div>
                          <div className="space-y-1">
                            <p className="text-zinc-200 font-sans font-bold text-xs">
                              {cardCheckoutTab === 'NFC'
                                ? 'Generate Stripe Contactless QR'
                                : 'Start Live Stripe Card Checkout'}
                            </p>
                            <p className="text-[10px] text-zinc-500 leading-normal max-w-[240px] mx-auto">
                              Creates a live Stripe Connect checkout for <span className="text-[#00ffcc] font-mono font-bold">{formatCurrency(cartTotalValue, activeCurrency)}</span> routed to your connected payout account.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isCardProcessing || cartTotalValue <= 0}
                            onClick={handleLaunchStripePosCheckout}
                            className="w-full py-2.5 px-4 bg-[#A855F7] hover:bg-purple-500 disabled:opacity-50 text-white font-mono text-[10px] font-black uppercase tracking-wider rounded-xl cursor-pointer transition-all"
                          >
                            {isCardProcessing ? 'CREATING STRIPE SESSION...' : `CREATE STRIPE CHECKOUT (${formatCurrency(cartTotalValue, activeCurrency)})`}
                          </button>
                        </div>
                      ) : (
                        <div className="w-full py-4 px-4 bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-2xl flex flex-col items-center gap-3">
                          <div className="text-[10px] font-mono text-zinc-300">
                            Scan with customer phone for Apple Pay, Google Pay, or Card
                          </div>
                          <div className="relative p-3.5 bg-white border border-zinc-700 rounded-2xl shadow-xl">
                            <QRCode value={stripePosCheckoutUrl} size={172} bgColor="#ffffff" fgColor="#090a0f" />
                          </div>
                          <div className="text-[9px] font-mono text-[#00ffcc] uppercase tracking-wider">
                            Order {stripePosOrderId} • Listening for Stripe payment...
                          </div>
                          <div className="grid grid-cols-2 gap-2 w-full">
                            <button
                              type="button"
                              onClick={() => {
                                if (navigator.clipboard?.writeText) {
                                  navigator.clipboard.writeText(stripePosCheckoutUrl).then(() => {
                                    triggerNotification('Copied Stripe checkout link to clipboard.');
                                  }).catch(() => {
                                    triggerNotification('Could not copy link — scan QR directly.');
                                  });
                                }
                              }}
                              className="py-2 px-3 bg-[#A855F7] hover:bg-purple-500 text-white font-mono text-[9.5px] font-black uppercase tracking-wider rounded-xl text-center transition flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Copy Link
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setStripePosCheckoutUrl('');
                                setStripePosOrderId('');
                              }}
                              className="py-2 px-3 bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white font-mono text-[9.5px] uppercase font-bold rounded-xl cursor-pointer transition"
                            >
                              Reset Session
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Payout routing notice */}
                    <div className="bg-zinc-950/70 border border-zinc-800 p-2.5 rounded-xl font-mono text-[8.5px] text-zinc-400 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#A855F7] shrink-0 mt-0.5" />
                      <p className="leading-relaxed text-zinc-400">
                        Verified Stripe Connect charges automatically sync to your sales log and payout ledger when payment settles.
                      </p>
                    </div>
                  </div>
                )}

                {/* Live Cash App QR payment details (US / UK only) */}
                {paymentMethod === 'QR' && isCashAppSupported && (
                  <div className="space-y-4 bg-[#0e1015] border border-emerald-500/25 rounded-2xl p-4 shadow-xl">
                    <div className="flex items-center justify-between border-b border-zinc-800/85 pb-2 mb-1">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-1.5 animate-pulse">
                          🟢 CASH APP QR REGISTER
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500">
                          Scan & Pay Instantly
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('CASH');
                          triggerNotification("Switched back to Cash payment.");
                        }}
                        className="bg-zinc-900 border border-zinc-850 text-[9px] text-zinc-400 font-mono py-1 px-2 rounded-md hover:text-white hover:border-zinc-500 transition-all cursor-pointer"
                      >
                        CLOSE
                      </button>
                    </div>

                    {/* Cashtag settings row */}
                    <div className="bg-zinc-950/60 border border-zinc-900 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[9.5px] font-mono text-zinc-400 uppercase tracking-wide">
                          Merchant $Cashtag
                        </label>
                        <span className="text-[8px] text-emerald-400 font-mono bg-[#00D632]/10 px-1 py-0.5 rounded">
                          Saved locally
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 bg-black/55 border border-emerald-500/30 rounded-lg px-3 py-1.5 focus-within:border-emerald-500 transition">
                        <span className="text-zinc-500 font-bold text-sm">$</span>
                        <input
                          type="text"
                          value={cashAppCashtag}
                          onChange={(e) => handleCashtagChange(e.target.value)}
                          placeholder="yourcashtag"
                          className="bg-transparent border-none text-sm font-mono text-white focus:outline-none w-full placeholder-zinc-700"
                        />
                      </div>
                      <p className="text-[8.5px] text-zinc-500 leading-normal">
                        The QR code dynamically generates a link to <span className="font-mono text-zinc-400">cash.app/${cashAppCashtag.trim().replace(/^\$/, '')}/{cartTotalValue.toFixed(2)}</span> prefilled.
                      </p>
                    </div>

                    {/* QR Code and Instructions */}
                    <div className="space-y-4 pt-1 flex flex-col items-center text-center">
                      <div className="text-zinc-300 font-mono text-[10px] leading-relaxed max-w-[240px]">
                        Point customer phone's camera at this code to pay <span className="text-emerald-400 font-semibold">{formatCurrency(cartTotalValue, activeCurrency)}</span> instantly.
                      </div>

                      {/* Cash App bundled offline-capable QR code */}
                      {(() => {
                        const cleanCashtag = cashAppCashtag.trim().replace(/^\$/, '');
                        const payLink = `https://cash.app/$${cleanCashtag}/${cartTotalValue.toFixed(2)}`;

                        return (
                          <div className="relative p-3.5 bg-white border border-zinc-700 rounded-2xl shadow-xl flex flex-col items-center">
                            <QRCode value={payLink} size={172} bgColor="#ffffff" fgColor="#090a0f" />
                          </div>
                        );
                      })()}

                      {/* Completing verified Cash App transaction */}
                      <div className="w-full flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            handleCheckoutSubmit('QR');
                          }}
                          className="w-full py-3 bg-[#00D632] hover:brightness-110 text-black font-sans font-black text-[11px] uppercase tracking-wider rounded-xl transition duration-150-all cursor-pointer shadow-lg shadow-emerald-500/10"
                        >
                          💸 Confirm Cash App Payment
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod('CASH');
                            triggerNotification("Switched back to Cash payment.");
                          }}
                          className="w-full py-2 bg-zinc-900 border border-zinc-850 hover:bg-[#181a21] text-zinc-500 hover:text-zinc-400 font-mono text-[9px] uppercase tracking-wider rounded-lg transition cursor-pointer"
                        >
                          Cancel / Pay Cash
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              </div>

              {/* Checkout bottom action button with safe-area bottom clearance */}
              <div className="px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {paymentMethod !== 'PAYPAL' && paymentMethod !== 'QR' && paymentMethod !== 'CARD' && (
                  <button
                    type="button"
                    onClick={() => handleCheckoutSubmit()}
                    className="w-full py-4 bg-gradient-to-r from-[#00ffd2] to-[#12b295] hover:brightness-110 text-black font-sans font-bold uppercase text-xs tracking-widest rounded-xl transition-all shadow-lg shadow-[#00ffd2]/10 active:scale-95 flex items-center justify-center cursor-pointer"
                  >
                    COMPLETE TRANSACTION
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SUCCESS CELEBRATION MODAL */}
      <AnimatePresence>
        {showSuccessModal && lastSaleDetails && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            {/* Custom Confetti Emitter Particle System */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden z-50">
              {Array.from({ length: 90 }).map((_, i) => {
                const colors = ['#00ffcc', '#00ffd2', '#12b295', '#ff0055', '#ffcc00', '#0099ff', '#ff00ff'];
                const color = colors[i % colors.length];
                const size = Math.random() * 8 + 6;
                const startX = Math.random() * 100;
                const duration = Math.random() * 1.8 + 1.2;
                const delay = Math.random() * 0.4;
                const rotateSpeed = Math.random() * 720 - 360;
                const shape = i % 3 === 0 ? 'circle' : i % 3 === 1 ? 'square' : 'triangle';
                const driftX = Math.random() * 40 - 20;

                return (
                  <motion.div
                    key={`sales-dash-item-${i}`}
                    initial={{ 
                      opacity: 1, 
                      y: '-10vh', 
                      x: `${startX}vw`,
                      rotate: 0 
                    }}
                    animate={{ 
                      opacity: [1, 1, 0.8, 0],
                      y: '110vh',
                      x: `${startX + driftX}vw`,
                      rotate: rotateSpeed 
                    }}
                    transition={{ 
                      duration: duration, 
                      delay: delay, 
                      ease: "linear" 
                    }}
                    style={{
                      position: 'absolute',
                      width: shape === 'triangle' ? 0 : size,
                      height: shape === 'triangle' ? 0 : size,
                      backgroundColor: shape !== 'triangle' ? color : undefined,
                      borderRadius: shape === 'circle' ? '50%' : undefined,
                      borderLeft: shape === 'triangle' ? `${size / 2}px solid transparent` : undefined,
                      borderRight: shape === 'triangle' ? `${size / 2}px solid transparent` : undefined,
                      borderBottom: shape === 'triangle' ? `${size}px solid ${color}` : undefined,
                    }}
                  />
                );
              })}
            </div>

            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 30 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -20 }}
              transition={{ type: "spring", damping: 25, stiffness: 350 }}
              className="w-full max-w-sm bg-[#0d0f15] border border-emerald-500/30 rounded-[32px] p-8 text-center shadow-[0_0_50px_rgba(16,185,129,0.15)] relative overflow-hidden"
            >
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-48 bg-emerald-500/10 rounded-full blur-[65px] pointer-events-none" />

              {/* Animated check ring */}
              <div className="flex justify-center mb-6">
                <motion.div
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: [0.5, 1.1, 1], opacity: 1 }}
                  transition={{ duration: 0.4, delay: 0.1 }}
                  className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center relative"
                >
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.25, type: "spring", stiffness: 300 }}
                  >
                    <Check className="w-8 h-8 text-emerald-400 stroke-[3]" />
                  </motion.div>
                  <span className="absolute inset-0 rounded-full border border-emerald-500/40 animate-ping opacity-25 pointer-events-none" />
                </motion.div>
              </div>

              <h3 className="text-xl font-bold font-sans text-white tracking-tight uppercase">
                Payment Confirmed
              </h3>
              <p className="text-[10px] font-mono text-zinc-500 tracking-wider mt-1 uppercase">
                SECURE TRANSACTION COMPLETE
              </p>

              {/* Amount detail panel */}
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 }}
                className="mt-6 p-4 bg-zinc-950/65 border border-zinc-900 rounded-2xl flex flex-col items-center justify-center"
              >
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest">
                  RECEIVED via {lastSaleDetails.paymentMethod}
                </span>
                <span className="text-4xl font-mono font-black text-[#00ffcc] mt-1.5">
                  {formatCurrency(lastSaleDetails.amount, activeCurrency)}
                </span>
                <span className="text-[9px] font-mono text-emerald-300 font-bold mt-2.5 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded uppercase tracking-wider">
                  {lastSaleDetails.itemCount} Item{lastSaleDetails.itemCount > 1 ? 's' : ''} Dispatched
                </span>
              </motion.div>

              <div className="mt-8 flex items-center justify-center gap-2 text-zinc-500 font-mono text-[10px]">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Synchronizing database registers...</span>
              </div>

              <p className="text-[9px] font-mono text-zinc-600 mt-2.5">
                Automatically returning to register dashboard
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
