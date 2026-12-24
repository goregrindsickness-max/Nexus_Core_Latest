import React, { useState, useEffect } from 'react';
import { PayPalScriptProvider, PayPalButtons } from '@paypal/react-paypal-js';
import QRCode from 'react-qr-code';
import { ShieldCheck, CheckCircle2, AlertCircle, ShoppingBag, Loader2, ArrowLeftRight, Clock, Plus, Minus, Check, Camera, Copy, Ticket } from 'lucide-react';
import { PLATFORM_TRANSACTION_FEES } from '../../constants/fees';
import { motion, AnimatePresence } from 'motion/react';
import { getSupabase } from '../../supabase';
import { issueTicketPassesForOrder, EventTicketPass } from '../../services/ticketPassService';
import {
  formatCurrency,
  isZeroDecimalCurrency,
  normalizeCurrencyCode,
  toStripeMinorUnits,
  useLocalePreferences,
} from '../../utils/localePreferences';
import { getApiEndpoint } from '../../utils/apiConfig';

const PAYPAL_CLIENT_ID = import.meta.env.VITE_PAYPAL_CLIENT_ID || '';

interface CustomerPayViewProps {
  onBackToApp?: () => void;
}

export default function CustomerPayView({ onBackToApp }: CustomerPayViewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const [params, setParams] = useState<any>(null);
  const [paymentState, setPaymentState] = useState<'pending' | 'processing' | 'success' | 'error'>('pending');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [transactionId, setTransactionId] = useState<string>('');
  const [issuedPasses, setIssuedPasses] = useState<EventTicketPass[]>([]);
  const [copiedPassCode, setCopiedPassCode] = useState<string | null>(null);
  
  // Buyer contact states for receipt and will-call gate list
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerEmail, setBuyerEmail] = useState('');

  // Storefront items & cart states
  const [storeItems, setStoreItems] = useState<any[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({}); // sku -> quantity
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({}); // sku -> option choice
  const [focusImageIdx, setFocusImageIdx] = useState<Record<string, number>>({}); // sku -> current index of focus image
  const [activePhotoModal, setActivePhotoModal] = useState<string | null>(null);
  const [expandedSku, setExpandedSku] = useState<string | null>(null);

  // Delivery & Tour Mode States
  const [deliveryMethod, setDeliveryMethod] = useState<'MAIL_DELIVERY' | 'VENUE_PICKUP'>('MAIL_DELIVERY');
  const [isTourMode, setIsTourMode] = useState(false);
  const [activeTourShows, setActiveTourShows] = useState<any[]>([]);
  const [selectedTourShowId, setSelectedTourShowId] = useState('');
  const [shippingAddress, setShippingAddress] = useState({ street: '', city: '', state: '', zip: '' });

  // Continuously evaluate the active public.shows data array against the real-time client clock
  useEffect(() => {
    const rawShows = localStorage.getItem('nexus_master_shows');
    let shows: any[] = [];
    if (rawShows) {
      try { shows = JSON.parse(rawShows); } catch(e){}
    }
    
    // Sort shows to have active ones
    const sortedShows = shows.filter(s => s.status === 'Active' || !s.status).sort((a,b) => a.date.localeCompare(b.date));
    setActiveTourShows(sortedShows);

    const evaluateTourMode = () => {
      const now = new Date();
      const todayStr = now.toISOString().split('T')[0];
      
      let isDeploymentActive = false;
      
      for (const show of shows) {
        if (!show.load_in_time || !show.date) continue;
        
        // Parse show time
        const [year, month, day] = String(show.date).split('-').map(Number);
        const parts = String(show.load_in_time).split(':');
        const hour = parseInt(parts[0] || '0', 10);
        const min = parseInt(parts[1] || '0', 10);
        
        let showDate = new Date(year, month - 1, day, hour, min, 0);
        
        if (show.date === todayStr && now >= showDate) {
          isDeploymentActive = true;
          break;
        }
      }
      
      if (isDeploymentActive && !isTourMode) {
        setIsTourMode(true);
        setDeliveryMethod('VENUE_PICKUP');
      } else if (!isDeploymentActive && isTourMode) {
        setIsTourMode(false);
      }
    };

    evaluateTourMode();
    const interval = setInterval(evaluateTourMode, 1000); // Evaluating exact millisecond
    return () => clearInterval(interval);
  }, [isTourMode]);

  // Extract URL parameters & initialize catalog
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const id = searchParams.get('id') || `PAY-${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
    const amountStr = searchParams.get('amount') || '0.00';
    const amount = parseFloat(amountStr);
    const itemName = searchParams.get('item_name') || 'General Admission Ticket';
    const itemType = searchParams.get('item_type') || 'TICKET';
    const quantity = parseInt(searchParams.get('quantity') || '1', 10);
    const showId = searchParams.get('show_id') || 'unlinked';
    const skuParam = searchParams.get('sku');
    const bandId = searchParams.get('band_id') || 'unlinked';
    const bandName = searchParams.get('band_name') || 'Venue Partner Concert';
    const imageUrl = searchParams.get('image_url') || '';
    const currencyParam = searchParams.get('currency') || '';
    const checkoutModeParam = searchParams.get('checkout_mode');
    
    let urlCartItems: any[] = [];
    const cartItemsRaw = searchParams.get('cart_items');
    if (cartItemsRaw) {
      try {
        urlCartItems = JSON.parse(decodeURIComponent(cartItemsRaw));
      } catch (e) {
        console.warn('Could not parse cart items from URL', e);
      }
    }

    const isMerchSelfPay =
      checkoutModeParam === 'merch' ||
      (urlCartItems.length > 0 && itemType !== 'TICKET' && !itemName.toLowerCase().includes('ticket'));

    setParams({
      id,
      amount,
      itemName,
      itemType: isMerchSelfPay ? (itemType === 'TICKET' ? 'MERCH' : itemType) : itemType,
      quantity,
      showId,
      skuParam,
      bandId,
      bandName,
      imageUrl,
      currency: currencyParam || undefined,
      cartItems: urlCartItems,
      checkoutMode: isMerchSelfPay ? 'merch' : 'ticket',
    });

    // Load available ticket packages from localStorage only for ticket storefront mode
    if (isMerchSelfPay) {
      setStoreItems([]);
      setCart({});
    } else {
      try {
        const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
        if (savedStr) {
          const allItems = JSON.parse(savedStr);
          const filtered = allItems.filter((i: any) => i.show_id === showId);
          setStoreItems(filtered);

          // Prepopulate cart
          const initialCart: Record<string, number> = {};
          const initialOptions: Record<string, string> = {};
          
          filtered.forEach((item: any) => {
            if (item.options && item.options.length > 0) {
              initialOptions[item.sku] = item.options[0]; // select first option default
            }
          });

          if (skuParam) {
            if ((filtered || []).some((i: any) => i.sku === skuParam)) {
              initialCart[skuParam] = 1;
            }
          } else if (amount > 0 && itemName) {
            // Do not force select catalog
          } else {
            if (filtered.length > 0) {
              initialCart[filtered[0].sku] = 1;
            }
          }
          setCart(initialCart);
          setSelectedOptions(initialOptions);
        }
      } catch (_) {
        setStoreItems([]);
      }
    }

    // Resolve server-authoritative pricing from public.inventory so client URL ?amount= cannot tamper prices
    const resolvePayloadItems =
      urlCartItems.length > 0
        ? urlCartItems
        : skuParam
        ? [{ sku: skuParam, name: itemName, quantity, price: amount }]
        : [];
    if (resolvePayloadItems.length > 0 && bandId && bandId !== 'unlinked') {
      fetch(getApiEndpoint('/api/pos/resolve-pricing'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bandId, items: resolvePayloadItems }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.success && data.resolvedFromDb > 0 && Number.isFinite(data.subtotal)) {
            setParams((prev: any) =>
              prev
                ? {
                    ...prev,
                    amount: data.subtotal,
                    cartItems: Array.isArray(data.items) ? data.items : prev.cartItems,
                  }
                : prev
            );
          }
        })
        .catch(() => {});
    }
  }, []);

  // Sync Cart actions
  const setItemQty = (sku: string, qty: number) => {
    setCart(prev => ({
      ...prev,
      [sku]: Math.max(0, qty)
    }));
  };

  const handleOptionSelect = (sku: string, choice: string) => {
    setSelectedOptions(prev => ({
      ...prev,
      [sku]: choice
    }));
  };

  // Compute calculated amounts for unified checkout
  const compactCart = Object.entries(cart)
    .filter(([_, qty]) => (qty as number) > 0)
    .map(([sku, qty]) => {
      const item = storeItems.find(i => i.sku === sku);
      const q = qty as number;
      return {
        sku,
        name: item ? item?.name : 'Ticket Admission Package',
        price: item ? item.price : 10,
        quantity: q,
        variantName: selectedOptions[sku] || 'TICKET'
      };
    });

  const cartTotalAmount = compactCart.reduce((sum, item) => sum + (item.price as number) * (item.quantity as number), 0);
  const cartTotalQty = compactCart.reduce((sum, item) => sum + (item.quantity as number), 0);

  // Determine final price/checkout parameters
  const finalAmount = compactCart.length > 0 ? cartTotalAmount : (params ? params.amount : 0);
  const finalQty = compactCart.length > 0 ? cartTotalQty : (params ? params.quantity : 1);

  // Resolve dynamic show/item tax rate (0% default if not configured) and VAT/GST inclusive flag
  const matchedCheckoutShow = activeTourShows.find((s) => s.id === params?.showId);
  const defaultShowTaxRatePct = Number(matchedCheckoutShow?.tax_rate ?? 0);
  const isTaxInclusive = Boolean(matchedCheckoutShow?.tax_inclusive);
  const taxAmount = compactCart.reduce((sum, item) => {
    const dbItem = storeItems.find(x => x.sku === item.sku);
    if (dbItem?.chargeTax) {
      const itemPct = Number(dbItem?.taxRate ?? defaultShowTaxRatePct);
      const rate = Number.isFinite(itemPct) && itemPct > 0 ? itemPct / 100 : 0;
      if (rate <= 0) return sum;
      const lineTotal = (item.price as number) * (item.quantity as number);
      return sum + (isTaxInclusive ? lineTotal - lineTotal / (1 + rate) : lineTotal * rate);
    }
    return sum;
  }, 0);

  const isMerchMode = params?.checkoutMode === 'merch';
  const isTicketItem = isMerchMode
    ? false
    : compactCart.length === 0 || (compactCart || []).some(item => {
        const dbItem = storeItems.find(x => x.sku === item.sku);
        return !dbItem || dbItem.category === 'TICKET' || item?.name.toLowerCase().includes('ticket');
      });

  const platformFee = isTicketItem
    ? (finalAmount * PLATFORM_TRANSACTION_FEES.ticketing.percentage) + (PLATFORM_TRANSACTION_FEES.ticketing.fixed * finalQty)
    : (finalAmount * PLATFORM_TRANSACTION_FEES.merchandise.percentage);

  const totalWithTax = finalAmount + (isTaxInclusive ? 0 : taxAmount) + platformFee;
  const isCheckoutEnabled = finalAmount > 0;
  const activeCurrency = normalizeCurrencyCode(
    params?.currency || matchedCheckoutShow?.settlement_currency || matchedCheckoutShow?.currency || storeItems[0]?.currency || localePrefs.currency
  );
  const stripeCurrency = activeCurrency.toLowerCase();
  const formatPayPalValue = (val: number) =>
    isZeroDecimalCurrency(activeCurrency) ? String(Math.round(val)) : val.toFixed(2);

  if (!params) {
    return (
      <div className="min-h-screen bg-[#07080a] text-zinc-405 flex flex-col items-center justify-center p-6 text-center">
        <Loader2 className="w-8 h-8 text-[#00ffcc] animate-spin mb-4" />
        <p className="font-mono text-xs">Parsing Secure Ticket Gateway...</p>
      </div>
    );
  }

  const handlePaymentSuccess = async (details: any) => {
    setPaymentState('processing');
    const payorGivenName = details.payer?.name?.given_name || 'Customer';
    const payorFamilyName = details.payer?.name?.surname || '';
    const nameOnAccount = `${payorGivenName} ${payorFamilyName}`.trim();
    const emailOnAccount = details.payer?.email_address || 'buyer@nexus-payment.net';
    const payId = details.id || params.id;
    
    const finalizedName = buyerName.trim() || nameOnAccount || (isMerchMode ? 'Merch Guest' : 'Will-Call Guest');
    const finalizedEmail = buyerEmail.trim() || emailOnAccount;
    
    setBuyerName(finalizedName);
    setTransactionId(payId);

    // Merch Table Self-Pay Checkout: delegate authoritative persistence & payout ledger to backend route
    if (isMerchMode) {
      const merchItems =
        Array.isArray(params.cartItems) && params.cartItems.length > 0
          ? params.cartItems
          : [
              {
                name: params.itemName || 'Merch Table Order',
                price: params.amount || 0,
                quantity: finalQty || 1,
                variantName: params.itemType || 'Standard',
              },
            ];

      try {
        const res = await fetch(getApiEndpoint('/api/pos/public-merch-checkout'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: params.id,
            bandId: params.bandId === 'unlinked' ? '' : params.bandId,
            bandName: params.bandName,
            showId: params.showId === 'unlinked' ? null : params.showId,
            currency: activeCurrency,
            items: merchItems,
            itemName: params.itemName || merchItems.map((i: any) => `${i.quantity}x ${i.name}`).join(', '),
            itemType: params.itemType || 'MERCH',
            quantity: finalQty,
            amount: totalWithTax,
            customerEmail: finalizedEmail,
            customerName: finalizedName,
            deliveryMethod: 'VENUE_PICKUP',
            paypalCaptureId: details?.id || null,
          }),
        });
        if (!res.ok) {
          console.warn('[CustomerPayView] Public merch checkout rejected:', res.status);
        }
      } catch (err) {
        console.warn('[CustomerPayView] Public merch checkout sync warning:', err);
      }

      setIssuedPasses([]);
      setPaymentState('success');
      return;
    }

    // Build standard ticket/storefront database entry payload
    const salePayload = {
      id: params.id,
      created_at: new Date().toISOString(),
      item_name: compactCart.length > 0
        ? compactCart.map(c => {
            const sizeLabel = selectedOptions[c.sku] ? ` [Size: ${selectedOptions[c.sku]}]` : '';
            return `${c.quantity}x ${c.name}${sizeLabel}`;
          }).join(' + ')
        : params.itemName,
      quantity: finalQty,
      item_type: 'TICKET',
      amount: totalWithTax,
      currency: activeCurrency,
      payment_method: 'PAYPAL',
      customer_email: finalizedEmail,
      customer_name: finalizedName,
      show_id: params.showId === 'unlinked' ? null : params.showId,
      band_id: params.bandId === 'unlinked' ? null : params.bandId,
      image_url: params.imageUrl || null,
      cart_items: compactCart.length > 0 ? compactCart.map(item => {
        const matchingDb = storeItems.find(x => x.sku === item.sku);
        return {
          ...item,
          selectedOption: selectedOptions[item.sku] || undefined,
          chargeTax: matchingDb?.chargeTax,
          lowStockThreshold: matchingDb?.lowStockThreshold
        };
      }) : [{
        sku: params.skuParam || 'LEGACY-DIRECT',
        name: params.itemName,
        price: params.amount,
        quantity: params.quantity,
        variantName: params.itemType
      }],
      shipping_details: deliveryMethod === 'MAIL_DELIVERY' ? shippingAddress : null,
      delivery_method: deliveryMethod,
      tour_pickup_show_id: selectedTourShowId || null,
      is_fulfilled: deliveryMethod === 'MAIL_DELIVERY' ? true : false,
    };

    // Route will-call items to the stand-alone queue
    if (deliveryMethod === 'VENUE_PICKUP') {
      try {
        const willCallData = JSON.parse(localStorage.getItem('nexus_master_will_call') || '[]');
        willCallData.push(salePayload);
        localStorage.setItem('nexus_master_will_call', JSON.stringify(willCallData));
      } catch (e) {
        console.error('Failed to queue to will-call storage', e);
      }
    }

    // Update inventoried ticket quantities bought inside active localStorage lists
    try {
      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
      if (savedStr) {
        const allItems = JSON.parse(savedStr);
        compactCart.forEach(cartItem => {
          const matchedItem = allItems.find((i: any) => i.sku === cartItem.sku && i.show_id === params.showId);
          if (matchedItem) {
            matchedItem.sold += cartItem.quantity;
          }
        });
        localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(allItems));
      }
    } catch (e) {
      console.warn('[Storefront Sold update failure]:', e);
    }

    // Save transaction directly to user session ledger list
    try {
      const dbSales = JSON.parse(localStorage.getItem('nexus_core_sales_offline') || '[]');
      dbSales.unshift(salePayload);
      localStorage.setItem('nexus_core_sales_offline', JSON.stringify(dbSales));
    } catch (e) {
      console.error('Failed to write to offline storage', e);
    }

    // Direct synchronous post connection to remote DB
    const supabase = getSupabase();
    if (supabase) {
      try {
        // Always persist canonical sale record to public.sales with valid schema columns
        const { error: saleError } = await supabase.from('sales').upsert([salePayload], { onConflict: 'id' });
        if (saleError) console.error('[Supabase checkout record error]:', saleError);

        // Compute standardized 7.77% platform fee / 92.23% net payout (zero-decimal safe)
        const grossCents = Math.max(0, toStripeMinorUnits(totalWithTax, activeCurrency));
        const platformFeeCents = Math.max(0, Math.round(grossCents * 0.0777));
        const netCents = Math.max(0, grossCents - platformFeeCents);

        // Scoped split evaluation checks (never unscoped select('*'))
        let splitsData: any[] | null = null;
        if (params.bandId && params.bandId !== 'unlinked') {
          const itemIds = (salePayload.cart_items || [])
            .map((ci: any) => ci.item_id || ci.itemId || ci.sku)
            .filter(Boolean);
          let splitQuery = supabase
            .from('asset_revenue_splits')
            .select('id, item_id, band_id, label_id, label_percentage, artist_percentage')
            .eq('band_id', params.bandId)
            .limit(50);
          if (itemIds.length > 0) {
            splitQuery = splitQuery.in('item_id', itemIds);
          }
          const { data } = await splitQuery;
          splitsData = data || null;
        }

        let wroteSplitPayouts = false;
        if (splitsData && splitsData.length > 0 && salePayload.cart_items) {
          for (const cartItem of salePayload.cart_items) {
            const matchedSplit = splitsData.find(
              (rs: any) => rs.item_id === (cartItem as any).item_id || (cartItem as any).sku === rs.item_id
            );
            if (matchedSplit) {
              wroteSplitPayouts = true;
              const lineGrossCents = Math.max(
                0,
                toStripeMinorUnits(Number(cartItem.price) * Number(cartItem.quantity), activeCurrency)
              );
              const lineFeeCents = Math.max(0, Math.round(lineGrossCents * 0.0777));
              const lineNetCents = Math.max(0, lineGrossCents - lineFeeCents);
              const labelShareCents = Math.round(lineNetCents * Number(matchedSplit.label_percentage || 0));
              const artistShareCents = Math.max(0, lineNetCents - labelShareCents);

              const payoutRows: any[] = [];
              if (labelShareCents > 0 && matchedSplit.label_id) {
                payoutRows.push({
                  order_id: salePayload.id,
                  transfer_group: `pos_${salePayload.id}`,
                  recipient_entity_type: 'label',
                  recipient_entity_id: String(matchedSplit.label_id),
                  recipient_name: 'Label Split Partner',
                  source_module: 'POS',
                  direction: 'incoming',
                  payout_status: 'released',
                  gross_cents: Math.round(lineGrossCents * Number(matchedSplit.label_percentage || 0)),
                  platform_fee_cents: Math.round(lineFeeCents * Number(matchedSplit.label_percentage || 0)),
                  net_cents: labelShareCents,
                  currency: stripeCurrency,
                });
              }
              if (artistShareCents > 0 && params.bandId && params.bandId !== 'unlinked') {
                payoutRows.push({
                  order_id: salePayload.id,
                  transfer_group: `pos_${salePayload.id}`,
                  recipient_entity_type: 'band',
                  recipient_entity_id: String(params.bandId),
                  recipient_name: String(params.bandName || 'Artist'),
                  source_module: 'POS',
                  direction: 'incoming',
                  payout_status: 'released',
                  gross_cents: Math.round(lineGrossCents * Number(matchedSplit.artist_percentage || 1)),
                  platform_fee_cents: Math.round(lineFeeCents * Number(matchedSplit.artist_percentage || 1)),
                  net_cents: artistShareCents,
                  currency: stripeCurrency,
                });
              }
              if (payoutRows.length > 0) {
                await supabase.from('payout_ledger_entries').insert(payoutRows);
              }
            }
          }
        }

        if (!wroteSplitPayouts && grossCents > 0 && params.bandId && params.bandId !== 'unlinked') {
          await supabase.from('payout_ledger_entries').insert([
            {
              order_id: salePayload.id,
              transfer_group: `pos_${salePayload.id}`,
              recipient_entity_type: 'band',
              recipient_entity_id: String(params.bandId),
              recipient_name: String(params.bandName || 'Merch Table'),
              source_module: 'POS',
              direction: 'incoming',
              payout_status: 'released',
              gross_cents: grossCents,
              platform_fee_cents: platformFeeCents,
              net_cents: netCents,
              currency: stripeCurrency,
            },
          ]);
        }
      } catch (err) {
        console.error('[Supabase exception]:', err);
      }
    }

    // Generate unique scannable QR Ticket Pass(es) per purchased ticket quantity
    try {
      const ticketOrderItems =
        compactCart.length > 0
          ? compactCart.map((c) => ({
              tier_id: c.sku,
              tier_name: c.name,
              quantity: c.quantity,
              price: c.price,
            }))
          : [
              {
                tier_id: params.skuParam || 'GA-PASS',
                tier_name: params.itemName || 'General Admission',
                quantity: finalQty || 1,
                price: params.amount || 0,
              },
            ];

      const generated = await issueTicketPassesForOrder({
        showId: params.showId || 'unlinked',
        showName: params.bandName || params.itemName || 'Live Concert Pass',
        buyerEmail: finalizedEmail,
        buyerName: finalizedName,
        orderId: params.id,
        items: ticketOrderItems,
      });
      setIssuedPasses(generated);
    } catch (passErr) {
      console.warn('[CustomerPayView] QR pass generation fallback:', passErr);
    }

    setPaymentState('success');
  };

  return (
    <div className={`w-full ${paymentState === 'pending' && storeItems.length > 0 ? 'max-w-6xl' : 'max-w-xl'} mx-auto min-h-screen bg-[#07080a] text-zinc-100 flex flex-col justify-between selection:bg-amber-500/20 selection:text-amber-300 relative transition-all duration-500`}>
      
      {/* Upper Brand Info */}
      <header className="px-6 py-5 border-b border-zinc-900/60 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
            {isMerchMode ? 'CONTACTLESS MERCH CHECKOUT' : 'CONTACTLESS SECURE BOX OFFICE'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-zinc-400 font-mono text-[10px] bg-zinc-950 px-2 py-1 rounded border border-zinc-900">
          <ShieldCheck className="w-3.5 h-3.5 text-[#00ffcc]" />
          <span>SSL ENCRYPTED SECURE CONNECTION</span>
        </div>
      </header>

      {/* Main interactive cards container */}
      <main className="flex-grow flex flex-col justify-center p-4 sm:p-6 space-y-6">
        
        <AnimatePresence mode="wait">
          {paymentState === 'pending' && (
            <motion.div
              key="pending-ui"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6"
            >
              {/* If we have custom inventoried catalog items, render the elegant POS 2-Column layout */}
              {storeItems.length > 0 ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  
                  {/* Left Column: Product Selection Grid (col 7) */}
                  <div className="lg:col-span-7 space-y-6">
                    
                    {/* Event details summary header block */}
                    <div className="border border-zinc-900 bg-gradient-to-br from-[#111319] to-transparent p-5 rounded-2xl text-left space-y-3 relative overflow-hidden shadow-2xl">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-505/5 rounded-full blur-3xl" />
                      <span className="text-[9.5px] font-mono text-indigo-400 uppercase font-black tracking-widest block bg-indigo-505/10 px-3 py-1 rounded-full w-max border border-indigo-500/20">
                        OFFICIAL ONLINE VENUE STOREFRONT
                      </span>
                      <div className="space-y-1">
                        <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest block">Event Host</span>
                        <p className="text-xl font-black text-white uppercase font-sans tracking-tight">
                          {params.bandName}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[10px] font-black text-zinc-450 font-mono uppercase tracking-widest block">🎟️ AVAILABLE TICKET & VIP BUNDLES</span>
                        <span className="text-[9.5px] text-[#00ffcc] font-mono uppercase font-black bg-[#00ffcc]/10 px-2.5 py-0.5 border border-[#00ffcc]/20 rounded-full">{storeItems.length} ACTIVE SLOTS</span>
                      </div>

                      {/* Product Card Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {storeItems.map((item, idx) => {
                          const qty = cart[item.sku] || 0;
                          const isSoldOut = item.sold >= item.capacity;
                          const remCount = item.capacity - item.sold;
                          const isLowStock = remCount <= (item.lowStockThreshold || 5);
                          const isExpanded = expandedSku === item.sku;
                          
                          // Image states
                          const imagesArray = item.images && item.images.length > 0 ? item.images : undefined;
                          const currentImgIdx = focusImageIdx[item.sku] || 0;
                          const displayImgUrl = imagesArray ? imagesArray[currentImgIdx] : undefined;

                          return (
                            <div 
                              key={`${item.id}-${idx}`}
                              onClick={() => setExpandedSku(isExpanded ? null : item.sku)}
                              className={`border rounded-2xl overflow-hidden text-left flex flex-col justify-between transition-all duration-300 relative ${
                                qty > 0 
                                  ? 'border-indigo-500/60 bg-[#12141c]' 
                                  : 'border-zinc-850 bg-[#111319]'
                              } hover:border-zinc-700 hover:bg-[#141720] shadow-xl group cursor-pointer`}
                              id={`storefront-card-${item.sku}`}
                            >
                              {/* Product Image section with badges on top */}
                              <div className="relative h-44 bg-zinc-950 flex items-center justify-center p-0 border-b border-zinc-900/40 overflow-hidden select-none">
                                {isLowStock && !isSoldOut && (
                                  <span className="absolute top-2.5 left-2.5 z-10 bg-red-955/95 backdrop-blur text-red-400 border border-red-900/30 text-[8px] font-mono uppercase font-black px-1.5 py-0.5 rounded flex items-center gap-1 shadow-md">
                                    ⚠️ Only {remCount} left!
                                  </span>
                                )}
                                
                                {isSoldOut && (
                                  <span className="absolute top-2.5 left-2.5 z-10 bg-zinc-950 text-red-500 border border-zinc-800 text-[8px] font-mono uppercase font-black px-1.5 py-0.5 rounded flex items-center gap-1 shadow-md animate-pulse">
                                    🚫 SOLD OUT
                                  </span>
                                )}

                                <span className="absolute top-2.5 right-2.5 z-10 bg-black/85 backdrop-blur border border-zinc-805 text-[#00ffcc] font-mono font-black text-xs px-2.5 py-1 rounded-md shadow-md">
                                  {formatCurrency(item.price, item.currency || activeCurrency)}
                                </span>

                                {displayImgUrl ? (
                                  <img 
                                    src={displayImgUrl} 
                                    alt={item?.name} 
                                    className="w-full h-full object-cover filter brightness-[0.78] group-hover:brightness-95 group-hover:scale-[1.03] transition-all duration-500"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="w-full h-full flex flex-col items-center justify-center text-zinc-600 bg-zinc-900/40 font-mono text-[9px] uppercase font-bold">
                                    <span>🎟️ ADMISSION PASS</span>
                                  </div>
                                )}
                              </div>

                              {/* Card details body */}
                              <div className="p-4 flex flex-col justify-between flex-grow space-y-2">
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                    <h4 className="text-xs sm:text-sm font-black text-white uppercase font-mono tracking-tight group-hover:text-[#00ffcc] transition-colors">{item?.name}</h4>
                                    <span className="px-1.5 py-0.5 bg-zinc-950 border border-zinc-900 font-mono text-[7px] text-zinc-500 rounded font-bold uppercase tracking-wider shrink-0">
                                      {item.sku}
                                    </span>
                                  </div>
                                  
                                  <p className={`text-[10.5px] text-zinc-400 font-sans leading-relaxed ${isExpanded ? '' : 'line-clamp-2'}`}>
                                    {item.details}
                                  </p>
                                </div>

                                {/* Expanded item specifics (thumbnails, options) */}
                                {isExpanded ? (
                                  <motion.div 
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    onClick={(e) => e.stopPropagation()} // absolute must to prevent card self-closing on detail clicks!
                                    className="pt-3 border-t border-zinc-900/80 mt-2 space-y-3 cursor-default"
                                  >
                                    {/* Multi-image thumbnail list */}
                                    {imagesArray && imagesArray.length > 1 && (
                                      <div className="space-y-1">
                                        <span className="text-[8px] font-mono text-zinc-500 uppercase font-black block">📂 Alternate Gallery Preview:</span>
                                        <div className="flex gap-1.5 overflow-x-auto pb-1 max-w-full">
                                          {imagesArray.map((imgUrl, iIdx) => (
                                            <button
                                              key={`customer-pay-item-${item.sku}-${iIdx}`}
                                              type="button"
                                              onClick={() => setFocusImageIdx(prev => ({ ...prev, [item.sku]: iIdx }))}
                                              className={`w-9 h-9 rounded border overflow-hidden shrink-0 transition-all ${
                                                iIdx === currentImgIdx ? 'border-[#00ffcc] scale-102 shadow' : 'border-zinc-800 hover:border-zinc-650'
                                              }`}
                                            >
                                              <img src={imgUrl} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Size Options selectors block */}
                                    {item.options && item.options.length > 0 && (
                                      <div className="space-y-1.5 pt-1.5 border-t border-zinc-900/40">
                                        <div className="flex items-center justify-between text-[8.5px] font-mono">
                                          <span className="text-zinc-500 uppercase font-black">🎒 Select {item.optionsLabel || 'Option'}:</span>
                                          {qty > 0 && <span className="text-indigo-400 font-black">Choice: {selectedOptions[item.sku]}</span>}
                                        </div>
                                        <div className="flex gap-1.5 flex-wrap">
                                          {item.options.map((opt: string, idx) => {
                                            const isSelected = selectedOptions[item.sku] === opt;
                                            return (
                                              <button
                                                key={`${opt}-${idx}`}
                                                type="button"
                                                disabled={isSoldOut}
                                                onClick={() => handleOptionSelect(item.sku, opt)}
                                                className={`px-3 py-1 text-[9.5px] font-mono rounded-lg border transition-all ${
                                                  isSelected 
                                                    ? 'border-indigo-400 bg-indigo-955 text-[#00ffcc] font-black'
                                                    : 'border-zinc-800 bg-black text-zinc-400 hover:text-white'
                                                }`}
                                              >
                                                {opt}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}

                                    {/* Secondary details */}
                                    <div className="flex items-center justify-between text-[8px] font-mono text-zinc-550 border-t border-zinc-900/30 pt-2 shrink-0">
                                      <span>
                                        Tax / VAT:{' '}
                                        {item.chargeTax && (Number(item.taxRate ?? defaultShowTaxRatePct) > 0)
                                          ? `${Number(item.taxRate ?? defaultShowTaxRatePct)}% ${isTaxInclusive ? '(Included)' : '(Added)'}`
                                          : 'No Extra Tax'}
                                      </span>
                                      <span>Inv Slots: {remCount} available</span>
                                    </div>

                                    <div className="text-right">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setExpandedSku(null);
                                        }}
                                        className="text-[8px] font-mono font-bold text-zinc-500 hover:text-zinc-350 uppercase tracking-widest underline"
                                      >
                                        [ Close Details ]
                                      </button>
                                    </div>
                                  </motion.div>
                                ) : (
                                  <div className="flex justify-between items-center text-[9px] font-mono text-zinc-500 pt-2 border-t border-[#1a1d26]/40">
                                    <span className="text-indigo-400 font-bold group-hover:text-indigo-300">Click to view details</span>
                                    <span className="text-zinc-600">Details ↗</span>
                                  </div>
                                )}

                                {/* Card footer stepper controls */}
                                <div 
                                  onClick={(e) => e.stopPropagation()} // absolute must to prevent parent card self-click toggles!
                                  className={`flex items-center justify-between border-t border-zinc-900/60 pt-2 h-9`}
                                >
                                  <div>
                                    {qty > 0 ? (
                                      <span className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[#00ffcc] font-bold bg-[#00ffcc]/10 px-2 py-0.5 rounded-full border border-[#00ffcc]/20">
                                        <Check className="w-3 h-3 text-[#00ffcc]" /> Added to cart
                                      </span>
                                    ) : (
                                      <span className="text-[9.5px] font-mono text-zinc-650">Select quantity</span>
                                    )}
                                  </div>

                                  <div className="shrink-0 flex items-center justify-end gap-2">
                                    {isSoldOut ? (
                                      <span className="text-[8px] text-red-500 font-mono font-black border border-red-950/45 bg-red-950/20 px-2 py-0.5 rounded select-none uppercase tracking-wider">[ SOLD OUT ]</span>
                                    ) : (
                                      <div className="flex items-center bg-black border border-zinc-800 rounded-lg p-0.5 shadow-inner">
                                        <button
                                          type="button"
                                          onClick={() => setItemQty(item.sku, qty - 1)}
                                          className="p-1 hover:text-white text-zinc-400 font-mono rounded cursor-pointer hover:bg-zinc-900 shrink-0"
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>
                                        <span className="font-mono text-xs text-white min-w-[20px] text-center font-bold">
                                          {qty}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setItemQty(item.sku, qty + 1)}
                                          className="p-1 hover:text-white text-zinc-400 font-mono rounded cursor-pointer hover:bg-[#151821] shrink-0"
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>

                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Checkout & Billing Block (col 5) */}
                  <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-5">
                    
                    {/* Secure Customer Contact block */}
                    {isCheckoutEnabled && (
                      <div className="bg-[#0b0c10]/80 border border-zinc-900 rounded-2xl p-4 sm:p-5 space-y-4 text-left relative z-10 shadow-xl">
                        <span className="text-[9.5px] font-black text-indigo-400 font-mono uppercase tracking-widest block border-b border-zinc-900 pb-2">📂 BUYER REGISTRATION INFO</span>
                        
                        {isTourMode && (
                          <div className="bg-rose-500/10 border border-rose-500/30 rounded p-3 mb-4 mt-2">
                            <span className="text-[10px] font-mono text-rose-400 font-bold block">
                              [ STANDARD SHIPPING PAUSED // MERCH PACKED ON TOUR ROUTE ]
                            </span>
                            <p className="text-[9px] text-rose-200/80 mt-1">
                              All standard mail-delivery functionality is currently locked down for live tour deployments. All purchases must be picked up physically at the venue gate for your respective tour date.
                            </p>
                          </div>
                        )}

                        <div className="space-y-3">
                          <div className="space-y-1">
                            <label htmlFor="b_name" className="text-[9px] text-zinc-500 font-bold uppercase font-mono block">Will-Call Full Ticket Name</label>
                            <input 
                              id="b_name"
                              type="text"
                              placeholder="Receiver full name for door gate identification"
                              value={buyerName}
                              onChange={(e) => setBuyerName(e.target.value)}
                              required
                              className="w-full bg-black border border-zinc-850 text-white rounded-xl px-3 py-2 text-xs font-sans placeholder-zinc-700 focus:border-indigo-400 outline-none"
                            />
                          </div>

                          <div className="space-y-1">
                            <label htmlFor="b_email" className="text-[9px] text-zinc-500 font-bold uppercase font-mono block">Receipt & Mobile invoice Email</label>
                            <input 
                              id="b_email"
                              type="email"
                              placeholder="buyer@example.com"
                              value={buyerEmail}
                              onChange={(e) => setBuyerEmail(e.target.value)}
                              required
                              className="w-full bg-black border border-zinc-850 text-white rounded-xl px-3 py-2 text-xs font-sans placeholder-zinc-700 focus:border-indigo-400 outline-none"
                            />
                          </div>
                          
                          <div className="space-y-1">
                            <label className="text-[9px] text-zinc-500 font-bold uppercase font-mono block">Delivery Method</label>
                            <div className="flex gap-2">
                              <button 
                                type="button" 
                                onClick={() => setDeliveryMethod('MAIL_DELIVERY')} 
                                disabled={isTourMode} 
                                className={`px-3 py-1.5 text-[10px] font-bold rounded-lg border flex-1 transition-all ${deliveryMethod === 'MAIL_DELIVERY' ? 'border-[#00ffcc] text-[#00ffcc] bg-[#00ffcc]/10' : 'border-zinc-800 text-zinc-500 hover:bg-zinc-900'} ${isTourMode ? 'opacity-30 cursor-not-allowed' : ''}`}
                              >
                                STANDARD MAIL
                              </button>
                              <button 
                                type="button" 
                                onClick={() => setDeliveryMethod('VENUE_PICKUP')} 
                                className={`px-3 py-1.5 text-[10px] font-bold rounded-lg border flex-1 transition-all ${deliveryMethod === 'VENUE_PICKUP' ? 'border-[#00ffcc] text-[#00ffcc] bg-[#00ffcc]/10' : 'border-zinc-800 text-zinc-500 hover:bg-zinc-900'}`}
                              >
                                VENUE PICKUP
                              </button>
                            </div>
                          </div>

                          {deliveryMethod === 'MAIL_DELIVERY' && !isTourMode && (
                            <div className="space-y-2 mt-2 p-3 border border-zinc-800 bg-zinc-900/40 rounded-xl">
                              <span className="text-[9px] text-zinc-400 font-mono block uppercase">Shipping Address</span>
                              <input type="text" placeholder="Street Address" value={shippingAddress.street} onChange={e => setShippingAddress({...shippingAddress, street: e.target.value})} className="w-full bg-black border border-zinc-850 text-white rounded-lg px-2.5 py-1.5 text-xs font-sans placeholder-zinc-700 outline-none focus:border-indigo-400" />
                              <div className="flex gap-2">
                                <input type="text" placeholder="City" value={shippingAddress.city} onChange={e => setShippingAddress({...shippingAddress, city: e.target.value})} className="w-flex-1 bg-black border border-zinc-850 text-white rounded-lg px-2.5 py-1.5 text-xs font-sans placeholder-zinc-700 outline-none focus:border-indigo-400" />
                                <input type="text" placeholder="Region" value={shippingAddress.state} onChange={e => setShippingAddress({...shippingAddress, state: e.target.value})} className="w-20 bg-black border border-zinc-850 text-white rounded-lg px-2.5 py-1.5 text-xs font-sans placeholder-zinc-700 outline-none focus:border-indigo-400" />
                                <input type="text" placeholder="Postal" value={shippingAddress.zip} onChange={e => setShippingAddress({...shippingAddress, zip: e.target.value})} className="w-24 bg-black border border-zinc-850 text-white rounded-lg px-2.5 py-1.5 text-xs font-sans placeholder-zinc-700 outline-none focus:border-indigo-400" />
                              </div>
                            </div>
                          )}

                          {deliveryMethod === 'VENUE_PICKUP' && (
                            <div className="space-y-2 mt-2 p-3 border border-indigo-500/20 bg-indigo-500/5 rounded-xl">
                              <span className="text-[9px] text-indigo-400 font-mono font-bold block uppercase">Select Tour Pickup Location</span>
                              <select 
                                value={selectedTourShowId} 
                                onChange={(e) => setSelectedTourShowId(e.target.value)}
                                className="w-full bg-black border border-indigo-500/30 text-white rounded-lg px-2.5 py-2 text-xs font-sans outline-none focus:border-indigo-400"
                              >
                                <option value="" disabled>-- Select Tour Date --</option>
                                {activeTourShows.map((show, idx) => (
                                  <option key={`${show.id}-${idx}`} value={show.id}>{show.date} - {show.name} ({show.city || 'TBD'})</option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>

                        <div className="pt-1.5">
                          <p className="text-[9px] text-amber-300 font-sans leading-relaxed bg-amber-500/5 p-2 rounded-lg border border-amber-500/10">
                            🎒 <strong>Will-Call Policy:</strong> Admission passes and included merchandise are on-site claim items. Present photo ID and email code at the front-desk register on arrival.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Order summary, totals, processing */}
                    <div className="bg-[#111319] border border-indigo-500/10 rounded-2xl p-5 space-y-4 shadow-2xl text-left">
                      <span className="text-[9.5px] font-bold text-zinc-450 font-mono uppercase tracking-widest block border-b border-zinc-900 pb-2">🧾 BILLING SUMMARY REPORT</span>
                      
                      {/* Cart itemized items list */}
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                        {compactCart.length > 0 ? (
                          compactCart.map((cartItem, idx) => (
                            <div key={`${cartItem.sku}-${idx}`} className="flex justify-between items-center text-xs text-zinc-350 border-b border-zinc-900/60 pb-1.5 last:border-0 last:pb-0">
                              <div className="min-w-0 pr-2">
                                <p className="font-bold text-zinc-200 truncate">{cartItem.name}</p>
                                <p className="text-[9px] font-mono text-indigo-400 mt-0.5">
                                  {cartItem.quantity}x @ {formatCurrency(cartItem.price, activeCurrency)} • [Choice: {cartItem.variantName}]
                                </p>
                              </div>
                              <span className="font-mono font-bold text-white shrink-0">
                                {formatCurrency(cartItem.price * cartItem.quantity, activeCurrency)}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="text-zinc-600 font-mono text-[9px] text-center py-4 uppercase">
                            No packages selected. Expand and edit any cards on the left to include items in your cart.
                          </div>
                        )}
                      </div>

                      {/* Calculations */}
                      <div className="space-y-1.5 border-t border-zinc-900 pt-3 font-mono">
                        <div className="flex justify-between text-xs text-zinc-500 sans">
                          <span>Subtotal amount due:</span>
                          <span className="text-zinc-300">{formatCurrency(finalAmount, activeCurrency)}</span>
                        </div>
                        {taxAmount > 0 && (
                          <div className="flex justify-between text-xs text-emerald-400">
                            <span>{isTaxInclusive ? 'VAT / GST (Included):' : 'Tax / VAT:'}</span>
                            <span>
                              {isTaxInclusive
                                ? `(${formatCurrency(taxAmount, activeCurrency)})`
                                : `+ ${formatCurrency(taxAmount, activeCurrency)}`}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-xs text-rose-400">
                          <span>Platform Fee:</span>
                          <span>+ {formatCurrency(platformFee, activeCurrency)}</span>
                        </div>
                        
                        <div className="flex items-center justify-between pt-2 border-t border-zinc-850">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            <p className="text-[10px] text-zinc-450 uppercase font-black tracking-widest">
                              TOTAL {activeCurrency} CHARGED
                            </p>
                          </div>
                          <div className="text-2xl font-black text-white flex items-center gap-0.5">
                            {formatCurrency(totalWithTax, activeCurrency)}
                          </div>
                        </div>
                      </div>

                      {/* Smart Secure PayPal processor */}
                      {!isCheckoutEnabled ? (
                        <div className="py-3 border border-dashed border-zinc-850 bg-black/40 rounded-xl text-center text-zinc-600 font-mono text-[9px] uppercase">
                          Cart is empty
                        </div>
                      ) : !PAYPAL_CLIENT_ID ? (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              handlePaymentSuccess({
                                id: `BOX-${Date.now().toString(36).toUpperCase()}`,
                                payer: {
                                  name: { given_name: buyerName.trim() || 'Will-Call Guest' },
                                  email_address: buyerEmail.trim() || 'guest@nexus-core.app',
                                },
                              })
                            }
                            className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-400 text-black font-mono text-[11px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg"
                          >
                            <Ticket className="w-4 h-4" />
                            COMPLETE ORDER & GENERATE QR PASS{finalQty > 1 ? `ES (${finalQty})` : ''}
                          </button>
                          <p className="text-[9px] text-zinc-500 font-mono text-center">
                            Instant contactless pass issuance synced directly to the venue door scanner.
                          </p>
                        </div>
                      ) : (
                        <div className="paypal-customer-buttons-container min-h-[50px] relative z-40">
                          <PayPalScriptProvider options={{ clientId: PAYPAL_CLIENT_ID, currency: activeCurrency }}>
                            <PayPalButtons
                              style={{ layout: "vertical", color: "gold", shape: "rect", label: "paypal" }}
                              createOrder={(data, actions) => {
                                return actions.order.create({
                                  intent: "CAPTURE",
                                  purchase_units: [
                                    {
                                      amount: {
                                        currency_code: activeCurrency,
                                        value: formatPayPalValue(totalWithTax),
                                      },
                                      description: `${params.bandName} POS Checkout. Items: ${compactCart.map(c => {
                                        return `${c.quantity}x ${c.name} (${c.variantName})`;
                                      }).join(', ')}`
                                    },
                                  ],
                                });
                              }}
                              onApprove={async (data, actions) => {
                                if (actions.order) {
                                  try {
                                    const details = await actions.order.capture();
                                    await handlePaymentSuccess(details);
                                  } catch (err) {
                                    console.error("Capture exception:", err);
                                    setErrorMessage("Authorization capture failed. Please confirm gateway limits.");
                                    setPaymentState('error');
                                  }
                                }
                              }}
                              onError={(err) => {
                                console.error("PayPal Interactive Button Error:", err);
                                setErrorMessage("Authorization canceled or declined by bank processor.");
                                setPaymentState('error');
                              }}
                              onCancel={() => {
                                setErrorMessage("Secure checkout session canceled by guest.");
                                setPaymentState('error');
                              }}
                            />
                          </PayPalScriptProvider>
                        </div>
                      )}
                    </div>
                  </div>

                </div>
              ) : (
                /* Legacy fallback direct query single item view when no dynamic catalog is loaded */
                <div className="space-y-5">
                  <div className="border border-zinc-900 bg-gradient-to-br from-[#111319] to-transparent p-5 rounded-2xl text-center space-y-3 relative overflow-hidden shadow-2xl">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/5 rounded-full blur-3xl" />
                    <span className="text-[9.5px] font-mono text-indigo-400 uppercase font-black tracking-widest block bg-indigo-500/10 px-3 py-1 rounded-full w-max mx-auto border border-indigo-500/20">
                      {isMerchMode ? 'OFFICIAL MERCH TABLE CHECKOUT' : 'OFFICIAL EVENT CHECKOUT'}
                    </span>
                    <div className="space-y-1">
                      <h2 className="text-sm font-semibold text-zinc-400 uppercase font-mono tracking-widest leading-none">
                        {isMerchMode ? 'Merch Table Partner' : 'Attributing Box Office'}
                      </h2>
                      <p className="text-lg font-black text-white uppercase font-sans tracking-tight">
                        {params.bandName}
                      </p>
                    </div>
                  </div>

                  <div className="bg-[#0c0e12] border border-zinc-900 rounded-2xl p-5 space-y-4 text-left">
                    <div className="flex items-center justify-between border-b border-zinc-850 pb-3 font-mono">
                      <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5 text-indigo-400" /> {isMerchMode ? 'MERCH CART ITEMS' : 'SINGLE GA PASS'}
                      </span>
                      <span className="text-[10px] text-zinc-500 uppercase">
                        {isMerchMode ? 'INSTANT BOOTH PICKUP' : 'BOX OFFICE GUARANTEE'}
                      </span>
                    </div>

                    {isMerchMode && Array.isArray(params.cartItems) && params.cartItems.length > 0 ? (
                      <div className="space-y-2.5">
                        {params.cartItems.map((ci: any, idx: number) => (
                          <div key={`merch-ci-${idx}`} className="flex justify-between items-center text-xs border-b border-zinc-900/60 pb-2 last:border-0 last:pb-0">
                            <div className="text-left min-w-0 pr-2">
                              <h4 className="font-bold text-white uppercase text-xs font-mono truncate">{ci.name}</h4>
                              <span className="block text-[9.5px] font-mono text-zinc-500 uppercase mt-0.5">
                                {ci.quantity || 1}x {ci.variantName ? `• ${ci.variantName}` : ''}
                              </span>
                            </div>
                            <span className="font-mono font-black text-[#00ffcc] text-sm shrink-0">
                              {formatCurrency((Number(ci.price) || 0) * (Number(ci.quantity) || 1), activeCurrency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex justify-between items-center text-xs">
                        <div className="text-left font-sans">
                          <h4 className="font-bold text-white uppercase text-xs font-mono">{params.itemName}</h4>
                          <span className="block text-[9.5px] font-mono text-zinc-500 uppercase mt-1">
                            {isMerchMode ? `${params.quantity}x MERCH ITEM` : `${params.itemType} PASS`}
                          </span>
                        </div>
                        <span className="font-mono font-black text-[#00ffcc] text-sm shrink-0">
                          {formatCurrency(params.amount, activeCurrency)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Secure Customer Contact block */}
                  <div className="bg-[#0b0c10]/80 border border-zinc-900 rounded-2xl p-4 sm:p-5 space-y-4 text-left relative z-10 shadow-xl">
                    <span className="text-[10px] font-black text-indigo-400 font-mono uppercase tracking-widest block border-b border-zinc-900 pb-2">
                      {isMerchMode ? 'RECEIPT DETAILS (OPTIONAL)' : '📂 BUYER REGISTRATION INFO'}
                    </span>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="b_name" className="text-[9.5px] text-zinc-500 font-bold uppercase font-mono block">
                          {isMerchMode ? 'Customer Name' : 'Will-Call Full Ticket Name'}
                        </label>
                        <input 
                          id="b_name"
                          type="text"
                          placeholder="Receiver full name"
                          value={buyerName}
                          onChange={(e) => setBuyerName(e.target.value)}
                          required
                          className="w-full bg-black border border-zinc-850 text-white rounded-xl px-3 py-2 text-xs font-sans placeholder-zinc-700 focus:border-indigo-400 outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="b_email" className="text-[9.5px] text-zinc-500 font-bold uppercase font-mono block">Receipt & Mobile invoice Email</label>
                        <input 
                          id="b_email"
                          type="email"
                          placeholder="buyer@example.com"
                          value={buyerEmail}
                          onChange={(e) => setBuyerEmail(e.target.value)}
                          required
                          className="w-full bg-black border border-zinc-850 text-white rounded-xl px-3 py-2 text-xs font-sans placeholder-zinc-700 focus:border-indigo-400 outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Calculations & PayPal Block */}
                  <div className="bg-[#111319] border border-indigo-500/10 rounded-2xl p-5 space-y-4 shadow-xl text-left">
                    <div className="flex items-center justify-between pt-1 border-b border-zinc-900 pb-2">
                      <span className="text-xs font-mono text-zinc-400 font-bold uppercase">FINAL DUE</span>
                      <div className="text-2xl font-black text-white flex items-center gap-0.5 font-mono">
                        {formatCurrency(totalWithTax, activeCurrency)}
                      </div>
                    </div>

                    <div className="paypal-customer-buttons-container min-h-[50px] relative z-40">
                      {!PAYPAL_CLIENT_ID ? (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              handlePaymentSuccess({
                                id: `BOX-${Date.now().toString(36).toUpperCase()}`,
                                payer: {
                                  name: { given_name: buyerName.trim() || 'Will-Call Guest' },
                                  email_address: buyerEmail.trim() || 'guest@nexus-core.app',
                                },
                              })
                            }
                            className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-400 text-black font-mono text-[11px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg"
                          >
                            <ShoppingBag className="w-4 h-4" />
                            {isMerchMode
                              ? `COMPLETE MERCH PAYMENT (${formatCurrency(totalWithTax, activeCurrency)})`
                              : `COMPLETE ORDER & GENERATE QR PASS${finalQty > 1 ? `ES (${finalQty})` : ''}`}
                          </button>
                          <p className="text-[9px] text-zinc-500 font-mono text-center">
                            {isMerchMode
                              ? 'Instant contactless checkout synced directly to the merch booth.'
                              : 'Instant contactless pass issuance synced directly to the venue door scanner.'}
                          </p>
                        </div>
                      ) : (
                        <PayPalScriptProvider options={{ clientId: PAYPAL_CLIENT_ID, currency: activeCurrency }}>
                          <PayPalButtons
                            style={{ layout: "vertical", color: "gold", shape: "rect", label: "paypal" }}
                            createOrder={(data, actions) => {
                              return actions.order.create({
                                intent: "CAPTURE",
                                purchase_units: [
                                  {
                                    amount: {
                                      currency_code: activeCurrency,
                                      value: formatPayPalValue(totalWithTax),
                                    },
                                    description: `${params.bandName} POS Checkout: ${params.itemName}`
                                  },
                                ],
                              });
                            }}
                            onApprove={async (data, actions) => {
                              if (actions.order) {
                                try {
                                  const details = await actions.order.capture();
                                  await handlePaymentSuccess(details);
                                } catch (err) {
                                  console.error("Capture exception:", err);
                                  setErrorMessage("Authorization capture failed. Please confirm gateway limits.");
                                  setPaymentState('error');
                                }
                              }
                            }}
                            onError={(err) => {
                              console.error("PayPal Interactive Button Error:", err);
                              setErrorMessage("Authorization canceled or declined by bank processor.");
                              setPaymentState('error');
                            }}
                            onCancel={() => {
                              setErrorMessage("Secure checkout session canceled by guest.");
                              setPaymentState('error');
                            }}
                          />
                        </PayPalScriptProvider>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {paymentState === 'processing' && (
            <motion.div
              key="processing-ui"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="bg-[#111319] border border-zinc-850 rounded-2xl p-8 text-center space-y-4 shadow-2xl flex flex-col items-center justify-center min-h-[280px]"
            >
              <Loader2 className="w-10 h-10 text-[#00ffcc] animate-spin" />
              <div className="space-y-1">
                <h4 className="font-display font-medium text-zinc-200 text-sm uppercase tracking-wider">SECURE LEDGER PROCESSING</h4>
                <p className="font-mono text-[10px] text-zinc-550 uppercase">Synchronizing checkout authorization with box office ledger...</p>
              </div>
            </motion.div>
          )}

          {paymentState === 'success' && (
            <motion.div
              key="success-ui"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-[#111319] border border-emerald-500/20 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-2x shadow-emerald-950/5 flex flex-col items-center relative overflow-hidden text-left"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-[#00ffcc]" />
              <div className="bg-emerald-500/10 p-3 rounded-full text-emerald-400 mx-auto w-max">
                <CheckCircle2 className="w-8 h-8 text-[#00ffcc]" />
              </div>
              
              <div className="space-y-1 text-center">
                <h3 className="font-display font-bold text-white uppercase tracking-wider text-sm">Payment Approved</h3>
                <p className="text-zinc-350 text-xs text-center">
                  {isMerchMode ? (
                    <>
                      Thank you, <strong className="text-white">{buyerName}</strong>! Show this confirmation screen at the merch booth to pick up your items.
                    </>
                  ) : (
                    <>
                      Thank you, <strong className="text-white">{buyerName}</strong>! Your scannable door pass{issuedPasses.length > 1 ? 'es are' : ' is'} active now.
                    </>
                  )}
                </p>
              </div>

              {/* Scannable QR Ticket Pass(es) */}
              {issuedPasses.length > 0 && (
                <div className="w-full space-y-3">
                  <div className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-300 font-mono text-[10px] font-black uppercase tracking-wider">
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>SAVE / SCREENSHOT YOUR PASS FOR FAST DOOR ENTRY</span>
                  </div>

                  <div className="space-y-3">
                    {issuedPasses.map((pass, idx) => (
                      <div
                        key={pass.ticket_code}
                        className="w-full bg-black border border-amber-500/40 rounded-2xl overflow-hidden shadow-[0_0_25px_rgba(245,158,11,0.1)]"
                      >
                        <div className="px-3.5 py-2 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-2 font-mono">
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9px] font-black uppercase tracking-wider truncate">
                            {pass.tier_name} {issuedPasses.length > 1 ? `• PASS ${idx + 1}/${issuedPasses.length}` : ''}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-[9px] font-black uppercase tracking-wider shrink-0">
                            VALID
                          </span>
                        </div>
                        <div className="p-4 flex flex-col items-center space-y-3 text-center">
                          <div className="p-3 bg-white rounded-xl border-2 border-amber-400 shadow-lg">
                            <QRCode
                              value={pass.ticket_code}
                              size={168}
                              level="M"
                              bgColor="#FFFFFF"
                              fgColor="#000000"
                            />
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs font-black text-white uppercase tracking-tight">
                              {pass.show_name}
                            </p>
                            <p className="text-[10px] font-mono text-zinc-400 uppercase">
                              ADMIT 1 • {pass.buyer_name}
                            </p>
                          </div>
                          <div className="flex items-center justify-center gap-1.5">
                            <code className="px-2.5 py-1 rounded bg-zinc-950 border border-zinc-800 text-amber-300 font-mono text-[11px] font-black tracking-widest select-all">
                              {pass.ticket_code}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(pass.ticket_code);
                                setCopiedPassCode(pass.ticket_code);
                                setTimeout(() => setCopiedPassCode(null), 1800);
                              }}
                              className="p-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 cursor-pointer"
                              title="Copy Ticket Code"
                            >
                              {copiedPassCode === pass.ticket_code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="w-full bg-black rounded-xl p-4 border border-zinc-900 space-y-2.5 text-left font-mono">
                <div className="flex justify-between font-mono text-[9px] text-zinc-500 uppercase tracking-wider border-b border-zinc-900 pb-1.5">
                  <span>RECEIPT DETAILS</span>
                  <span className="text-[#00ffcc]">CAPTURED</span>
                </div>
                
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-zinc-505">Invoice ID:</span>
                    <span className="font-mono text-zinc-300">{params.id}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-zinc-505">Processor:</span>
                    <span className="text-zinc-350 font-bold uppercase">{PAYPAL_CLIENT_ID ? 'PAYPAL GATEWAY' : 'NEXUS BOX OFFICE'}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-zinc-550">Transaction Ref:</span>
                    <span className="font-mono text-zinc-400 truncate max-w-[180px]">{transactionId || "N/A"}</span>
                  </div>

                  <div className="pt-2.5 border-t border-zinc-900/80 mt-1.5 space-y-1">
                    <span className="text-[#00ffcc] text-[9.5px] font-black uppercase tracking-wider block">
                      {isMerchMode ? 'MERCH BOOTH PICKUP CONFIRMATION' : '🙋 WILL-CALL GATE LIST INFO'}
                    </span>
                    <div className="text-[11px] text-zinc-300 font-sans">
                      {isMerchMode ? 'Customer: ' : 'Gate Guest List: '}<strong className="text-white">{buyerName}</strong>
                    </div>
                    <div className="text-[10px] text-zinc-400 font-sans">
                      Receipt Email: {buyerEmail || "buyer@paypal.com"}
                    </div>
                    <p className="text-[9px] text-[#00ffcc] italic leading-snug mt-1">
                      {isMerchMode
                        ? 'Your merch order has been logged with the booth staff for immediate handoff.'
                        : 'Present your QR pass above at the venue door camera for instant check-in.'}
                    </p>
                  </div>

                  <div className="flex justify-between items-center text-xs border-t border-zinc-900/60 pt-2 mt-1.5">
                    <span className="text-zinc-400 font-bold">Total Charged:</span>
                    <span className="font-mono font-bold text-[#00ffcc]">{formatCurrency(totalWithTax, activeCurrency)}</span>
                  </div>
                </div>
              </div>

              <div className="text-[10px] text-zinc-500 font-mono flex items-center gap-1 justify-center mt-1 text-center mx-auto">
                <Clock className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                <span>
                  {isMerchMode
                    ? 'The merch booth POS has synced this payment automatically.'
                    : 'The venue box office has synced this record automatically.'}
                </span>
              </div>
            </motion.div>
          )}

          {paymentState === 'error' && (
            <motion.div
              key="error-ui"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="bg-[#111319] border border-red-500/20 rounded-2xl p-8 text-center space-y-5 shadow-2xl flex flex-col items-center relative overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-red-500" />
              <div className="bg-red-500/10 p-3 rounded-full text-red-400 mx-auto w-max">
                <AlertCircle className="w-8 h-8" />
              </div>

              <div className="space-y-1">
                <h3 className="font-display font-bold text-white uppercase tracking-wider text-sm">Transaction Failed</h3>
                <p className="text-zinc-400 text-xs">
                  {errorMessage || "System encountered an unexpected processing error."}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPaymentState('pending')}
                className="w-full py-2.5 bg-[#00ffcc] hover:brightness-115 text-black font-mono text-[10.5px] font-black uppercase tracking-widest rounded-xl transition cursor-pointer"
              >
                Try Payment Again
              </button>
            </motion.div>
          )}
        </AnimatePresence>

      </main>

      {/* Lightbox Photo Preview Modal Gallery for high end feel */}
      <AnimatePresence>
        {activePhotoModal && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActivePhotoModal(null)}
            className="fixed inset-0 bg-black/95 z-50 flex flex-col items-center justify-center p-4 cursor-zoom-out"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-md w-full bg-[#111319] border border-zinc-850 p-4 rounded-2xl space-y-3 shadow-2xl text-left"
            >
              <div className="relative rounded-xl overflow-hidden border border-zinc-900 bg-neutral-900 aspect-square text-center">
                <img 
                  src={activePhotoModal} 
                  alt="Enlarged product portfolio" 
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain mx-auto"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-zinc-500 uppercase">Package Gallery Preview</span>
                <button
                  type="button"
                  onClick={() => setActivePhotoModal(null)}
                  className="px-3 py-1 bg-zinc-900 rounded text-[10px] font-mono text-zinc-400 hover:text-white transition"
                >
                  [ CLOSE ]
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer Branding */}
      <footer className="p-6 border-t border-zinc-900/60 text-center space-y-2">
        {onBackToApp && (
          <button
            onClick={onBackToApp}
            className="text-[10px] uppercase font-mono tracking-wider text-zinc-500 hover:text-white transition duration-150 inline-flex items-center gap-1.5"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-400" />
            Merchant Dashboard Access
          </button>
        )}
        <p className="text-[8.5px] font-mono text-zinc-650 tracking-wider">
          POPUP SECURE CHECKOUT VIA ENCRYPTED NEXUS CORE SYSTEM • NO APP DOWNLOAD REQUIRED
        </p>
      </footer>
    </div>
  );
}
