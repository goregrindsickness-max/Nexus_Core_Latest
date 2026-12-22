import React, { useState, useEffect } from 'react';
import { 
  Ticket, Activity, Sliders, Users, Trash, Edit2, Copy, Check, Plus, AlertTriangle, Zap, Play, ScanLine, ArrowRight, TrendingUp, ShoppingBag
} from 'lucide-react';
import { TicketTier, Offer, EventLineup, StorefrontTicketItem } from '../../types';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../supabase';
import { invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import CrewTerminal from './CrewTerminal';
import DoorCrewWorkspace from '../portals/Promoter/DoorCrewWorkspace';
import PromoterFinancialLedgerView from '../portals/Promoter/PromoterFinancialLedgerView';
import PromoterStorefrontCatalog from '../portals/Promoter/PromoterStorefrontCatalog';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
  getCurrencySymbol,
  isZeroDecimalCurrency,
} from '../../utils/localePreferences';
import {
  normalizeScopeId,
  readScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../utils/scopedStorage';

export interface StorefrontSelectableEvent {
  id: string;
  name: string;
  date?: string;
  venue_name?: string;
  capacity?: number;
  breakeven_expenses?: number;
  ticket_tiers?: any[];
}

interface PublicStorefrontProps {
  ticketingEventId: string;
  availableEvents?: StorefrontSelectableEvent[];
  onSelectEventId?: (eventId: string) => void;
  sandboxTiers: TicketTier[];
  setSandboxTiers: React.Dispatch<React.SetStateAction<TicketTier[]>>;
  lineups: EventLineup[];
  promoterOffers: Offer[];
  localSalesList: any[];
  setLocalSalesList: React.Dispatch<React.SetStateAction<any[]>>;
  handleUpdateTicketTierSold: (eventId: string, tierId: string, currentSold: number) => void;
  triggerNotification?: (msg: string) => void;
  playLocalBeep?: (freq?: number, type?: OscillatorType, duration?: number) => void;
  promoterViewMode?: 'simple' | 'full';
  openCrewTerminalInitially?: boolean;
  onCrewTerminalClose?: () => void;
  onCreateShow?: () => void;
  venueCapacity?: number;
  userId?: string;
  userProfile?: any;
  shows?: any[];
  promoterName?: string;
  onOpenSettlement?: (ev: any) => void;
}

export default function PublicStorefront({
  ticketingEventId,
  availableEvents = [],
  onSelectEventId,
  sandboxTiers,
  setSandboxTiers,
  lineups,
  promoterOffers,
  localSalesList,
  setLocalSalesList,
  handleUpdateTicketTierSold,
  triggerNotification = (msg) => console.log(msg),
  playLocalBeep = () => {},
  promoterViewMode = 'full',
  openCrewTerminalInitially = false,
  onCrewTerminalClose,
  onCreateShow,
  venueCapacity = 0,
  userId,
  userProfile,
  shows = [],
  promoterName = 'Promoter',
  onOpenSettlement,
}: PublicStorefrontProps) {
  const storefrontScopeId = normalizeScopeId(userId) || resolveActiveAuthScopeId();

  // Active Tab state: 'storefront', 'sales', 'inventory', 'affiliate', 'ledger'
  const [activeTab, setActiveTab] = useState<'storefront' | 'sales' | 'inventory' | 'affiliate' | 'ledger'>('storefront');
  const [settledAffiliateIds, setSettledAffiliateIds] = useState<Set<string>>(new Set());
  
  // Door Crew mode modal launcher
  const [showCrewTerminal, setShowCrewTerminal] = useState<boolean>(Boolean(openCrewTerminalInitially));

  useEffect(() => {
    if (openCrewTerminalInitially) {
      setShowCrewTerminal(true);
    }
  }, [openCrewTerminalInitially]);

  useEffect(() => {
    if (promoterViewMode === 'simple' && activeTab === 'affiliate') {
      setActiveTab('sales');
    }
  }, [promoterViewMode, activeTab]);

  // Core ticketing state loaded from localStorage
  const [items, setItems] = useState<StorefrontTicketItem[]>([]);

  // Forms states
  const [name, setName] = useState('');
  const [details, setDetails] = useState('');
  const [price, setPrice] = useState<number>(25);
  const [capacity, setCapacity] = useState<number>(100);
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(5);
  const [customSku, setCustomSku] = useState('');

  // Editing state
  const [editingId, setEditingId] = useState<string | null>(null);

  // Break-even states
  const [estExpenses, setEstExpenses] = useState<number>(() => {
    if (!ticketingEventId) return 0;
    const saved = localStorage.getItem(`nexus_breakeven_expenses_${ticketingEventId}`);
    return saved ? parseInt(saved, 10) || 0 : 0;
  });
  const [simulatedTicketPrice, setSimulatedTicketPrice] = useState<number>(25);

  // Affiliate states
  const [artistCommissionSplit, setArtistCommissionSplit] = useState<number>(15);
  const [selectedBandId, setSelectedBandId] = useState<string>('');
  const [selectedSku, setSelectedSku] = useState<string>('all');
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const selectedEventObj = availableEvents.find((ev) => ev.id === ticketingEventId) || null;
  const localePrefs = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode((selectedEventObj as any)?.currency || localePrefs.currency);
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const isZeroDecimal = isZeroDecimalCurrency(activeCurrency);

  // Persist event ticket tiers & breakeven expenses to Supabase (schema-resilient)
  const persistEventTicketingToSupabase = async (
    eventId: string,
    showItems: StorefrontTicketItem[],
    expensesVal: number
  ) => {
    if (!eventId || eventId === 'demo-sandbox' || !navigator.onLine) return;
    const supabase = getSupabase();
    if (!supabase) return;

    const normalizedTiers = showItems.map((it) => ({
      id: it.id,
      sku: it.sku,
      name: it.name,
      details: it.details,
      price: it.price,
      capacity: it.capacity,
      sold: it.sold || 0,
      comped: it.comped || 0,
      printed: it.printed || 0,
      lowStockThreshold: it.lowStockThreshold || 5,
      show_id: eventId,
    }));

    // 1. Sync to public.shows metadata columns if row exists
    try {
      const targetShowUuid = ensureUUID(eventId);
      await executeWithSchemaResilience(
        async (clean) => await supabase.from('shows').update(clean).eq('id', targetShowUuid),
        {
          ticket_tiers: normalizedTiers,
          breakeven_expenses: expensesVal,
        }
      );
      invalidateSupabaseQueryCache('shows:');
    } catch (_) {}

    // 2. Sync to dedicated event_ticket_tiers table if provisioned
    try {
      if (normalizedTiers.length > 0) {
        const rows = normalizedTiers.map((t) => ({
          id: ensureUUID(t.id),
          event_id: eventId,
          show_id: ensureUUID(eventId),
          sku: t.sku,
          name: t.name,
          details: t.details,
          price: t.price,
          capacity: t.capacity,
          sold: t.sold,
          comped: t.comped,
          printed: t.printed,
          low_stock_threshold: t.lowStockThreshold,
        }));
        await executeWithSchemaResilience(
          async (clean) => await supabase.from('event_ticket_tiers').upsert(clean, { onConflict: 'id' }),
          rows
        );
      }
    } catch (_) {}
  };

  // Auto-generate SKU from name
  useEffect(() => {
    if (name && !customSku && ticketingEventId) {
      const cleanName = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 5);
      const cleanEvent = ticketingEventId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 5);
      const randomSfx = Math.floor(100 + Math.random() * 900);
      setCustomSku(`SKU-${cleanEvent}-${cleanName}-${randomSfx}`);
    }
  }, [name, ticketingEventId]);

  // Load items from localStorage + Supabase (no auto-seeded demo inventory)
  const loadItems = () => {
    if (!ticketingEventId) {
      setItems([]);
      return;
    }
    try {
      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const cleanedItems = allItems.filter(item => !item.id?.startsWith('seed-'));
      if (cleanedItems.length !== allItems.length) {
        try { writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(cleanedItems)); } catch (_) {}
      }
      const showItems = cleanedItems.filter(item => item.show_id === ticketingEventId);
      if (showItems.length > 0) {
        setItems(showItems);
      } else if (Array.isArray(selectedEventObj?.ticket_tiers) && selectedEventObj!.ticket_tiers!.length > 0) {
        const mapped: StorefrontTicketItem[] = selectedEventObj!.ticket_tiers!.map((t: any, idx: number) => ({
          id: String(t.id || `pkg-${idx}`),
          sku: t.sku || `SKU-${ticketingEventId.slice(0, 5).toUpperCase()}-${idx + 1}`,
          name: t.name || 'General Admission',
          details: t.details || 'General admission credential package included with immediate check-in.',
          price: Number(t.price ?? 0) || 0,
          capacity: Math.max(1, Number(t.capacity ?? 100) || 100),
          sold: Number(t.sold ?? 0) || 0,
          comped: Number(t.comped ?? 0) || 0,
          printed: Number(t.printed ?? 0) || 0,
          show_id: ticketingEventId,
          lowStockThreshold: Number(t.lowStockThreshold ?? t.low_stock_threshold ?? 5) || 5,
        }));
        setItems(mapped);
      } else {
        setItems([]);
      }
    } catch (e) {
      console.error('Error loading ticketing items:', e);
      setItems([]);
    }
  };

  useEffect(() => {
    loadItems();
    if (!ticketingEventId) {
      setEstExpenses(0);
      return;
    }
    const savedExp = localStorage.getItem(`nexus_breakeven_expenses_${ticketingEventId}`);
    if (savedExp !== null) {
      setEstExpenses(parseInt(savedExp, 10) || 0);
    } else if (selectedEventObj?.breakeven_expenses !== undefined) {
      setEstExpenses(Number(selectedEventObj.breakeven_expenses) || 0);
    } else {
      setEstExpenses(0);
    }

    // Hydrate from Supabase if online
    let cancelled = false;
    const hydrateFromSupabase = async () => {
      if (ticketingEventId === 'demo-sandbox' || !navigator.onLine) return;
      const supabase = getSupabase();
      if (!supabase) return;
      try {
        const targetUuid = ensureUUID(ticketingEventId);
        const { data: showRow } = await supabase
          .from('shows')
          .select('ticket_tiers, breakeven_expenses')
          .eq('id', targetUuid)
          .maybeSingle();
        if (cancelled) return;
        if (showRow) {
          if (typeof (showRow as any).breakeven_expenses === 'number' && !savedExp) {
            setEstExpenses((showRow as any).breakeven_expenses);
          }
          if (Array.isArray((showRow as any).ticket_tiers) && (showRow as any).ticket_tiers.length > 0) {
            const dbItems: StorefrontTicketItem[] = (showRow as any).ticket_tiers.map((t: any, idx: number) => ({
              id: String(t.id || `pkg-${idx}`),
              sku: t.sku || `SKU-${ticketingEventId.slice(0, 5).toUpperCase()}-${idx + 1}`,
              name: t.name || 'General Admission',
              details: t.details || 'General admission credential package included with immediate check-in.',
              price: Number(t.price ?? 0) || 0,
              capacity: Math.max(1, Number(t.capacity ?? 100) || 100),
              sold: Number(t.sold ?? 0) || 0,
              comped: Number(t.comped ?? 0) || 0,
              printed: Number(t.printed ?? 0) || 0,
              show_id: ticketingEventId,
              lowStockThreshold: Number(t.lowStockThreshold ?? 5) || 5,
            }));
            setItems((prev) => (prev.length > 0 ? prev : dbItems));
          }
        }
      } catch (_) {}
    };
    void hydrateFromSupabase();
    return () => {
      cancelled = true;
    };
  }, [ticketingEventId]);

  // Save expenses when changed
  useEffect(() => {
    if (!ticketingEventId) return;
    localStorage.setItem(`nexus_breakeven_expenses_${ticketingEventId}`, estExpenses.toString());
    const timer = setTimeout(() => {
      void persistEventTicketingToSupabase(ticketingEventId, items, estExpenses);
    }, 600);
    return () => clearTimeout(timer);
  }, [estExpenses, ticketingEventId]);

  // Handle Create Package
  const handleCreateItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketingEventId) {
      triggerNotification('⚠️ Select or create an event first before adding ticket tiers.');
      return;
    }
    if (!name.trim()) return;

    try {
      const newItem: StorefrontTicketItem = {
        id: 'pkg-' + Math.random().toString(36).substr(2, 9),
        sku: customSku.trim() || `SKU-${ticketingEventId.toUpperCase().slice(0, 6)}-${Math.floor(1000 + Math.random() * 9000)}`,
        name: name.trim(),
        details: details.trim() || 'General admission credential package included with immediate check-in.',
        price: Math.max(0, price),
        capacity: Math.max(1, capacity),
        sold: 0,
        comped: 0,
        printed: 0,
        show_id: ticketingEventId,
        lowStockThreshold: Math.max(0, lowStockThreshold)
      };

      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      
      if ((allItems || []).some(item => item.sku === newItem.sku)) {
        triggerNotification('🚨 SKU code already exists. Please input a unique SKU.');
        return;
      }

      const updated = [...allItems, newItem];
      writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(updated));
      const updatedForShow = updated.filter((it) => it.show_id === ticketingEventId);
      setItems(updatedForShow);
      void persistEventTicketingToSupabase(ticketingEventId, updatedForShow, estExpenses);
      
      // Reset form
      setName('');
      setDetails('');
      setPrice(25);
      setCapacity(100);
      setLowStockThreshold(5);
      setCustomSku('');
      
      triggerNotification('🎟️ Ticket package created & synced to active event!');
      playLocalBeep(880, 'sine', 0.05);
    } catch (err) {
      console.error(err);
    }
  };

  // Start Editing
  const startEditing = (item: StorefrontTicketItem) => {
    setEditingId(item.id);
    setName(item?.name);
    setDetails(item.details);
    setPrice(item.price);
    setCapacity(item.capacity);
    setLowStockThreshold(item.lowStockThreshold || 5);
    setCustomSku(item.sku);
    triggerNotification(`✏️ Loaded package ${item?.name} into the builder.`);
  };

  // Save Edits
  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;

    try {
      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const targetIdx = allItems.findIndex(i => i.id === editingId);
      
      if (targetIdx !== -1) {
        allItems[targetIdx] = {
          ...allItems[targetIdx],
          name: name.trim(),
          details: details.trim(),
          price: Math.max(0, price),
          capacity: Math.max(1, capacity),
          sku: customSku.trim() || allItems[targetIdx].sku,
          lowStockThreshold: Math.max(0, lowStockThreshold)
        };

        writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(allItems));
        const updatedForShow = allItems.filter((it) => it.show_id === ticketingEventId);
        setItems(updatedForShow);
        void persistEventTicketingToSupabase(ticketingEventId, updatedForShow, estExpenses);
        setEditingId(null);
        
        // Reset forms
        setName('');
        setDetails('');
        setPrice(25);
        setCapacity(100);
        setLowStockThreshold(5);
        setCustomSku('');

        triggerNotification('💾 Ticket package details saved & synced!');
        playLocalBeep(660, 'sine', 0.04);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Delete Package
  const handleDeleteItem = (itemId: string) => {
    try {
      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const filtered = allItems.filter(i => i.id !== itemId);
      writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(filtered));
      const updatedForShow = filtered.filter((it) => it.show_id === ticketingEventId);
      setItems(updatedForShow);
      void persistEventTicketingToSupabase(ticketingEventId, updatedForShow, estExpenses);
      
      triggerNotification('🗑️ Ticket package retired and removed!');
      playLocalBeep(330, 'sawtooth', 0.08);
    } catch (e) {
      console.error(e);
    }
  };

  // Manual Override: Comp & Print counts
  const handleManualOverride = (itemId: string, action: 'comp' | 'print') => {
    try {
      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      let updatedTarget: StorefrontTicketItem | null = null;
      const nextAll = allItems.map((it) => {
        if (it.id !== itemId) return it;
        if (action === 'comp') {
          const nextComped = (it.comped || 0) + 1;
          const nextSold = Math.min(it.capacity, (it.sold || 0) + 1);
          updatedTarget = { ...it, comped: nextComped, sold: nextSold };
          return updatedTarget;
        } else {
          const nextPrinted = (it.printed || 0) + 1;
          updatedTarget = { ...it, printed: nextPrinted };
          return updatedTarget;
        }
      });

      // If item came from Supabase hydrate and wasn't in localStorage yet, update local state & store
      const finalAll = updatedTarget
        ? nextAll
        : [
            ...allItems,
            ...items
              .filter((it) => it.id === itemId)
              .map((it) => {
                updatedTarget =
                  action === 'comp'
                    ? { ...it, comped: (it.comped || 0) + 1, sold: Math.min(it.capacity, (it.sold || 0) + 1) }
                    : { ...it, printed: (it.printed || 0) + 1 };
                return updatedTarget;
              }),
          ];

      writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(finalAll));
      const updatedForShow = finalAll.filter((it) => it.show_id === ticketingEventId);
      setItems(updatedForShow);
      void persistEventTicketingToSupabase(ticketingEventId, updatedForShow, estExpenses);

      if (updatedTarget) {
        if (action === 'comp') {
          handleUpdateTicketTierSold(ticketingEventId, itemId, (updatedTarget as StorefrontTicketItem).sold || 0);
          triggerNotification(
            `🎟️ Issued 1 Comp for "${(updatedTarget as StorefrontTicketItem).name}" (Comps: ${(updatedTarget as StorefrontTicketItem).comped || 1})`
          );
        } else {
          triggerNotification(
            `🖨️ Logged +1 Printed ticket for "${(updatedTarget as StorefrontTicketItem).name}" (Printed: ${(updatedTarget as StorefrontTicketItem).printed || 1})`
          );
        }
        playLocalBeep(action === 'comp' ? 620 : 780, 'sine', 0.04);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Math calculations for live sales & break-even analytics
  const totalTicketsSold = items.reduce((sum, item) => sum + (item.sold || 0), 0);
  const totalCapacity = items.reduce((sum, item) => sum + (item.capacity || 0), 0);
  const ticketRevenue = items.reduce((sum, item) => sum + ((item.sold || 0) * item.price), 0);
  
  const ratio = estExpenses > 0 ? (ticketRevenue / estExpenses) : 0;
  const ratioPercent = Math.min(Math.round(ratio * 100), 100);
  const hasFinancialActivity = estExpenses > 0 || ticketRevenue > 0;
  const isBreakedEven = estExpenses > 0 && ticketRevenue >= estExpenses;
  const surplusAmount = ticketRevenue - estExpenses;
  const safeSurplusAmount = Math.abs(surplusAmount) < 0.005 ? 0 : surplusAmount;
  const remainingToBreakeven = Math.max(0, estExpenses - ticketRevenue);

  // Affiliate network calculations
  const directSales = localSalesList.filter(s => s.show_id === ticketingEventId);
  const bandAttributionsMap: Record<string, { name: string; qty: number; gross: number }> = {};
  
  // Populate from active event offers & lineup records
  const attachedOffers = promoterOffers.filter(
    o => o.event_id === ticketingEventId || o.show_id === ticketingEventId
  );
  attachedOffers.forEach(o => {
    if (o.band_id) {
      bandAttributionsMap[o.band_id] = { name: o.band_name, qty: 0, gross: 0 };
    }
  });
  const matchedLineup = lineups.find((l) => l.id === ticketingEventId);
  (matchedLineup?.lineup || []).forEach((act: any) => {
    const bId = String(act?.band_id || act?.id || '');
    const bName = act?.band_name || act?.custom_name || act?.name;
    if (bId && bName && !bandAttributionsMap[bId]) {
      bandAttributionsMap[bId] = { name: bName, qty: 0, gross: 0 };
    }
  });

  let directVenueQty = 0;
  let directVenueGross = 0;

  directSales.forEach(s => {
    const qty = parseInt(s.quantity) || 1;
    const value = (parseFloat(s.amount) || 0) * qty;
    if (s.band_id) {
      if (!bandAttributionsMap[s.band_id]) {
        bandAttributionsMap[s.band_id] = { name: s.band_name || 'Affiliate', qty: 0, gross: 0 };
      }
      bandAttributionsMap[s.band_id].qty += qty;
      bandAttributionsMap[s.band_id].gross += value;
    } else {
      directVenueQty += qty;
      directVenueGross += value;
    }
  });

  const affiliateRows = Object.entries(bandAttributionsMap).map(([id, meta]) => ({
    id,
    type: 'ARTIST AFFILIATE',
    name: meta.name,
    qty: meta.qty,
    gross: meta.gross,
    payout: Math.ceil(meta.gross * (artistCommissionSplit / 100))
  }));

  affiliateRows.push({
    id: 'venue-direct',
    type: 'VENUE DIRECT',
    name: 'VENUE GENERAL POOL (Direct Storefront)',
    qty: directVenueQty,
    gross: directVenueGross,
    payout: directVenueGross
  });

  const totalGrossRevenue = affiliateRows.reduce((sum, r) => sum + r.gross, 0);
  const totalPayout = affiliateRows.reduce((sum, r) => sum + r.payout, 0);

  // Band list for affiliate referral link generator (real event lineup & offers only)
  const affiliateBands = Object.entries(bandAttributionsMap).map(([band_id, meta]) => ({
    band_id,
    band_name: meta.name,
  }));

  const handleCopyPartnerLink = () => {
    if (!ticketingEventId) {
      triggerNotification('⚠️ Select an active event first to generate a partner link.');
      return;
    }
    const band = affiliateBands.find(b => b.band_id === selectedBandId);
    let link = `${window.location.origin}/pay?show_id=${ticketingEventId}&currency=${encodeURIComponent(activeCurrency.toLowerCase())}`;
    if (band) {
      link += `&band_id=${band.band_id}&band_name=${encodeURIComponent(band.band_name)}`;
    }
    if (selectedSku && selectedSku !== 'all') {
      link += `&sku=${selectedSku}`;
    }

    navigator.clipboard.writeText(link);
    setCopiedLink(link);
    setTimeout(() => setCopiedLink(null), 2000);
    triggerNotification(`📋 Copied attributed link for ${band?.band_name || 'Direct Vendor'}!`);
    playLocalBeep(880, 'sine', 0.05);
  };

  if (showCrewTerminal) {
    const crewTickets = directSales.map((s: any, idx: number) => ({
      id: String(s.id || `sale-${idx}`),
      name: s.buyer_name || s.customer_name || s.name || 'Ticket Holder',
      sku: s.sku || s.ticket_sku || `SKU-${(ticketingEventId || 'EVENT').toUpperCase().slice(0, 6)}`,
      variant: s.tier_name || s.variant || 'General Admission',
      scanned: Boolean(s.scanned)
    }));
    const derivedCap = totalCapacity > 0 ? totalCapacity : (selectedEventObj?.capacity || venueCapacity || 0);
    const derivedDoorPrice = items.length > 0 ? items[0].price : 25;
    return (
      <div className="w-full flex-grow animate-fadeIn flex flex-col">
        <DoorCrewWorkspace 
          onClose={() => {
            setShowCrewTerminal(false);
            onCrewTerminalClose?.();
          }} 
          triggerNotification={triggerNotification}
          playLocalBeep={playLocalBeep}
          initialTickets={crewTickets}
          venueCapacity={derivedCap}
          doorTicketPrice={derivedDoorPrice}
          eventId={ticketingEventId}
          showName={selectedEventObj?.name || ''}
        />
      </div>
    );
  }

  const totalAffiliateUnits = affiliateRows.reduce((sum, r) => sum + r.qty, 0);

  return (
    <div className="w-full max-w-full text-left text-zinc-100 space-y-3">
      {/* Compact Obsidian Header Card: Title + Door Mode + Active Event + Single-Line Sub-Tabs */}
      <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
        {/* Top Row: Title & Compact Door Mode Action */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-mono font-black uppercase tracking-wider text-white truncate">
                TICKETING &amp; SALES
              </h1>
              <p className="text-[11px] text-zinc-400 truncate">
                Live storefront telemetry, tiers &amp; door operations
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowCrewTerminal(true);
              playLocalBeep(750, 'sine', 0.04);
            }}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 hover:text-emerald-200 font-mono font-black text-[10px] sm:text-[11px] uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_14px_rgba(16,185,129,0.16)]"
          >
            <ScanLine className="w-3.5 h-3.5 shrink-0" />
            <span>DOOR MODE</span>
          </button>
        </div>

        {/* Active Event Bar */}
        <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]" />
            <span className="text-[10px] font-mono font-black uppercase tracking-widest text-zinc-400 whitespace-nowrap">
              ACTIVE EVENT
            </span>
          </div>

          {availableEvents.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 flex-1">
              <span className="text-[11px] text-zinc-400">
                No promoter shows yet.
              </span>
              {onCreateShow && (
                <button
                  type="button"
                  onClick={() => {
                    playLocalBeep(660, 'sine', 0.04);
                    onCreateShow();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[10px] font-mono font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Create Show in Workspace</span>
                  <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
              )}
            </div>
          ) : (
            <select
              aria-label="Active Event Selector"
              value={ticketingEventId}
              onChange={(e) => {
                onSelectEventId?.(e.target.value);
                playLocalBeep(620, 'sine', 0.03);
              }}
              className="flex-1 sm:max-w-md bg-[#090a0f] border border-amber-500/30 focus:border-amber-400 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-amber-300 outline-none cursor-pointer"
            >
              {availableEvents.map((ev, idx) => (
                <option key={`${ev.id}-${idx}`} value={ev.id} className="bg-[#090a0f] text-white">
                  {(ev.date || 'TBA')} — {ev.name}{ev.venue_name ? ` @ ${ev.venue_name}` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Crisp Single-Line Sub-Tab Bar */}
        <div className="flex items-center gap-1 bg-[#0d1017] border border-zinc-800/90 rounded-xl p-1 select-none overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('storefront')}
            className={`flex-1 min-w-[92px] py-2 px-2 rounded-lg text-[9.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'storefront'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span>STOREFRONT</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sales')}
            className={`flex-1 min-w-[82px] py-2 px-2 rounded-lg text-[9.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'sales'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span>LIVE SALES</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`flex-1 min-w-[68px] py-2 px-2 rounded-lg text-[9.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'inventory'
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span>TIERS</span>
          </button>

          {promoterViewMode !== 'simple' && (
            <button
              type="button"
              onClick={() => setActiveTab('affiliate')}
              className={`flex-1 min-w-[84px] py-2 px-2 rounded-lg text-[9.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'affiliate'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.12)]'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>AFFILIATES</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`flex-1 min-w-[86px] py-2 px-2 rounded-lg text-[9.5px] sm:text-[11px] font-mono font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === 'ledger'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span>P&amp;L LEDGER</span>
          </button>
        </div>
      </div>

      {/* TAB 0: INTERACTIVE PROMOTER STOREFRONT (EVENTS + MERCH EDITOR) */}
      {activeTab === 'storefront' && (
        <PromoterStorefrontCatalog
          promoterName={promoterName}
          storefrontScopeId={storefrontScopeId}
          activeCurrency={activeCurrency}
          availableEvents={availableEvents}
          shows={shows}
          ticketingEventId={ticketingEventId}
          onSelectEventId={onSelectEventId}
          onCreateShow={onCreateShow}
          onStorefrontUpdated={loadItems}
          triggerNotification={triggerNotification}
          playLocalBeep={playLocalBeep}
        />
      )}

      {/* TAB 1: LIVE SALES & BREAK-EVEN */}
      {activeTab === 'sales' && (
        <div className="space-y-3 animate-fadeIn">
          {/* Live Ticket Sales Panel */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300">
                LIVE TICKET SALES
              </span>
              <span className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono font-black uppercase tracking-wider text-amber-300 whitespace-nowrap">
                {totalTicketsSold} / {totalCapacity} SOLD
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] border-collapse font-mono">
                <thead>
                  <tr className="border-b border-zinc-800/80 text-[10px] font-mono tracking-wider text-zinc-500 uppercase">
                    <th className="py-2 px-2">TIER / SKU</th>
                    <th className="py-2 px-2 text-right">PRICE</th>
                    <th className="py-2 px-2 text-center">SOLD / CAP</th>
                    <th className="py-2 px-2 text-center">VELOCITY</th>
                    <th className="py-2 px-2 text-right">GROSS</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-zinc-400">
                        <div className="flex flex-col items-center justify-center gap-3">
                          <span className="text-xs font-sans text-zinc-400">
                            No active ticket tiers created yet for this show.
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('inventory');
                              playLocalBeep(660, 'sine', 0.04);
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-neutral-950 font-mono font-black text-[10px] uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_12px_rgba(251,191,36,0.22)]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Create First Ticket Tier</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    items.map((item, idx) => {
                      const isLowStock = (item.capacity - (item.sold || 0)) <= (item.lowStockThreshold || 5);
                      const percentSold = item.capacity > 0 ? Math.min(100, Math.round(((item.sold || 0) / item.capacity) * 100)) : 0;

                      return (
                        <tr
                          key={item.id ? `pub-store-item-${item.id}-${idx}` : `pub-store-item-${idx}`}
                          className="border-b border-zinc-800/60 hover:bg-[#0d1017] transition-colors"
                        >
                          <td className="py-2.5 px-2">
                            <div className="flex flex-col">
                              <span className="font-bold text-zinc-100">{item?.name}</span>
                              <span className="text-[9px] text-zinc-500 uppercase tracking-wider mt-0.5">{item.sku}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-bold text-amber-300 whitespace-nowrap">
                            {formatCurrency(item.price, activeCurrency)}
                          </td>
                          <td className="py-2.5 px-2 text-center font-bold whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <span className="text-zinc-100">{item.sold || 0}</span>
                              <span className="text-zinc-600">/</span>
                              <span className="text-zinc-400">{item.capacity}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-center min-w-[110px]">
                            <div className="max-w-xs mx-auto flex items-center gap-2">
                              <div className="flex-1 bg-zinc-900 border border-zinc-800 h-2 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all duration-300 ${
                                    isLowStock ? 'bg-rose-500' : 'bg-amber-400'
                                  }`}
                                  style={{ width: `${percentSold}%` }}
                                />
                              </div>
                              <span className="text-[9px] text-zinc-400 shrink-0">{percentSold}%</span>
                              {isLowStock && (
                                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[8.5px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
                                  LOW
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-black text-amber-400 whitespace-nowrap">
                            {formatCurrency((item.sold || 0) * item.price, activeCurrency)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Break-Even Panel */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300">
                BREAK-EVEN
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider px-2.5 py-1 rounded-full whitespace-nowrap ${
                  !hasFinancialActivity
                    ? 'bg-zinc-900 text-zinc-400 border border-zinc-700/80'
                    : isBreakedEven
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !hasFinancialActivity
                      ? 'bg-zinc-500'
                      : isBreakedEven
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                  }`}
                />
                <span>
                  {!hasFinancialActivity ? 'AWAITING BUDGET' : isBreakedEven ? 'BREAKEVEN REACHED' : 'RECOVERY MODE'}
                </span>
              </span>
            </div>

            {/* Budget Input Row */}
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-[#0d1017] border border-zinc-800/90 p-3 rounded-xl">
              <div className="space-y-0.5 flex-1 text-left">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-300 font-bold block">
                  Event Operating Budget
                </span>
                <p className="text-[11px] text-zinc-400 font-sans leading-snug">
                  Enter total venue, production, and talent costs to track break-even progress.
                </p>
              </div>
              <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#090a0f] border border-zinc-700/80 focus-within:border-amber-400/70 px-3 py-2 rounded-lg font-mono shrink-0">
                <span className="text-zinc-400 text-[11px] font-bold whitespace-nowrap">BUDGET {currencySymbol}</span>
                <input
                  type="number"
                  value={estExpenses || ''}
                  onChange={(e) => setEstExpenses(parseInt(e.target.value, 10) || 0)}
                  className="w-24 bg-transparent text-amber-300 font-black text-right sm:text-center text-xs outline-none focus:ring-0"
                  placeholder="0"
                />
              </div>
            </div>

            {promoterViewMode === 'simple' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-[#0d1017] border border-zinc-800/90 rounded-xl px-3.5 py-2.5">
                <span className="text-zinc-400">
                  Gross Sales:{' '}
                  <strong className="text-white">{formatCurrency(ticketRevenue, activeCurrency)}</strong>
                </span>
                <span className="text-zinc-400">
                  {isBreakedEven ? 'Net Profit:' : 'Remaining:'}{' '}
                  <strong className={isBreakedEven ? 'text-emerald-400' : 'text-amber-400'}>
                    {isBreakedEven
                      ? `+${formatCurrency(safeSurplusAmount, activeCurrency)}`
                      : formatCurrency(remainingToBreakeven, activeCurrency)}
                  </strong>
                </span>
              </div>
            )}

            {/* Break-Even Progress + Ticket Price Simulator (Full Command) */}
            {promoterViewMode !== 'simple' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Break-Even Progress Gauge */}
                <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3.5 flex items-center gap-4">
                  <div className="relative w-16 h-16 shrink-0">
                    <svg className="w-full h-full transform -rotate-90">
                      <circle cx="32" cy="32" r="26" stroke="rgba(39, 39, 42, 0.9)" strokeWidth="6" fill="transparent" />
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        stroke={isBreakedEven ? '#10b981' : '#f59e0b'}
                        strokeWidth="6"
                        fill="transparent"
                        strokeDasharray={2 * Math.PI * 26}
                        strokeDashoffset={2 * Math.PI * 26 * (1 - (ratioPercent / 100))}
                      />
                    </svg>
                    <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono font-black text-white">
                      {ratioPercent}%
                    </div>
                  </div>

                  <div className="text-left space-y-1.5 flex-grow min-w-0 font-mono">
                    <span className="text-[10px] text-zinc-400 uppercase tracking-wider font-bold block">
                      BREAK-EVEN PROGRESS
                    </span>
                    <div className="flex justify-between items-center gap-2 text-[11px] text-zinc-400">
                      <span>Gross Sales</span>
                      <strong className="text-white whitespace-nowrap">
                        {formatCurrency(ticketRevenue, activeCurrency)}
                      </strong>
                    </div>
                    <div className="flex justify-between items-center gap-2 text-[11px] text-zinc-400">
                      <span>{isBreakedEven ? 'Net Profit' : 'Remaining'}</span>
                      <strong className={`whitespace-nowrap ${isBreakedEven ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {isBreakedEven
                          ? `+${formatCurrency(safeSurplusAmount, activeCurrency)}`
                          : formatCurrency(remainingToBreakeven, activeCurrency)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Ticket Price Simulator */}
                <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3.5 space-y-2.5 flex flex-col justify-center">
                  <div className="flex justify-between items-center gap-2 text-[10px] font-mono">
                    <span className="text-zinc-400 uppercase tracking-wider font-bold">TICKET PRICE SIMULATOR</span>
                    <strong className="text-amber-300 font-black whitespace-nowrap">
                      {formatCurrency(simulatedTicketPrice, activeCurrency)} {activeCurrency}
                    </strong>
                  </div>

                  <input
                    type="range"
                    min="5"
                    max="150"
                    value={simulatedTicketPrice}
                    onChange={(e) => setSimulatedTicketPrice(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-400 h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                  />

                  <div className="text-[11px] text-zinc-400 leading-snug font-sans">
                    {estExpenses > 0 ? (
                      <span>
                        Sell{' '}
                        <strong className="text-amber-300 font-mono font-bold">
                          {Math.ceil(estExpenses / simulatedTicketPrice)}
                        </strong>{' '}
                        tickets at this price to reach break-even.
                      </span>
                    ) : (
                      <span>Set an event budget above to simulate break-even ticket volume.</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TICKET TIERS */}
      {activeTab === 'inventory' && (
        <div className="space-y-3 animate-fadeIn">
          {/* Ticket Tier Builder Form */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300">
                {editingId ? 'EDIT TICKET TIER' : 'CREATE TICKET TIER'}
              </span>
              {editingId && (
                <span className="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/35 text-[9.5px] font-mono font-bold uppercase text-violet-300">
                  EDITING
                </span>
              )}
            </div>

            <form
              onSubmit={editingId ? handleSaveEdit : handleCreateItem}
              className="space-y-3 bg-[#0d1017] p-3.5 border border-zinc-800/90 rounded-xl"
            >
              {/* Row 1: Full-width Package Title */}
              <div className="space-y-1.5">
                <label htmlFor="p_name" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                  PACKAGE TITLE
                </label>
                <input
                  id="p_name"
                  type="text"
                  placeholder="e.g. VIP Backstage Bundle"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-100 rounded-lg px-3 py-2.5 text-xs font-mono placeholder-zinc-600 focus:border-amber-400 outline-none transition-colors"
                />
              </div>

              {/* Row 2: SKU (OPTIONAL) + PRICE ($) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label htmlFor="p_sku" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                    SKU (OPTIONAL)
                  </label>
                  <input
                    id="p_sku"
                    type="text"
                    placeholder="e.g. VIP-001"
                    value={customSku}
                    onChange={(e) => setCustomSku(e.target.value.toUpperCase())}
                    className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-100 rounded-lg px-3 py-2.5 text-xs font-mono placeholder-zinc-600 focus:border-amber-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="p_price" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                    PRICE ({currencySymbol})
                  </label>
                  <input
                    id="p_price"
                    type="number"
                    min="0"
                    step={isZeroDecimal ? '1' : '0.01'}
                    value={price}
                    onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                    required
                    className="w-full bg-[#090a0f] border border-zinc-800 text-amber-300 font-bold rounded-lg px-3 py-2.5 text-xs font-mono focus:border-amber-400 outline-none transition-colors"
                  />
                </div>
              </div>

              {/* Row 3: CAPACITY + LOW ALERT */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label htmlFor="p_capacity" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                    CAPACITY
                  </label>
                  <input
                    id="p_capacity"
                    type="number"
                    min="1"
                    value={capacity}
                    onChange={(e) => setCapacity(parseInt(e.target.value, 10) || 0)}
                    required
                    className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-100 rounded-lg px-3 py-2.5 text-xs font-mono focus:border-amber-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="p_threshold" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                    LOW ALERT
                  </label>
                  <input
                    id="p_threshold"
                    type="number"
                    min="0"
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(parseInt(e.target.value, 10) || 0)}
                    required
                    className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-100 rounded-lg px-3 py-2.5 text-xs font-mono focus:border-amber-400 outline-none transition-colors"
                  />
                </div>
              </div>

              {/* Row 4: Inclusions & Will-Call Notes */}
              <div className="space-y-1.5">
                <label htmlFor="p_details" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                  INCLUSIONS &amp; WILL-CALL NOTES
                </label>
                <textarea
                  id="p_details"
                  rows={2}
                  placeholder="Gate entry details, VIP perks, or will-call pickup instructions..."
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  className="w-full bg-[#090a0f] border border-zinc-800 text-zinc-200 rounded-lg px-3 py-2 text-xs font-mono placeholder-zinc-600 focus:border-amber-400 outline-none resize-none transition-colors"
                />
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="submit"
                  className="flex-grow py-2.5 px-4 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-black font-mono text-xs rounded-xl uppercase tracking-wider transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-[0_0_14px_rgba(251,191,36,0.2)]"
                >
                  {editingId ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>SAVE TIER CHANGES</span>
                    </>
                  ) : (
                    <span>+ SAVE TICKET TIER</span>
                  )}
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setName('');
                      setDetails('');
                      setPrice(25);
                      setCapacity(100);
                      setLowStockThreshold(5);
                      setCustomSku('');
                    }}
                    className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs rounded-xl font-mono font-bold uppercase cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Active Ticket Tiers Directory */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300">
                ACTIVE TICKET TIERS
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-[10px] font-mono font-bold text-zinc-400">
                {items.length} {items.length === 1 ? 'TIER' : 'TIERS'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {items.length === 0 ? (
                <div className="col-span-full py-8 text-center text-zinc-500 text-xs border border-dashed border-zinc-800 rounded-xl bg-[#0d1017]/60">
                  No ticket tiers configured yet. Add your first tier above.
                </div>
              ) : (
                items.map((item, idx) => (
                  <div
                    key={item.id ? `pub-store-card-${item.id}-${idx}` : `pub-store-card-${idx}`}
                    className="bg-[#0d1017] border border-zinc-800/90 p-3.5 rounded-xl flex flex-col justify-between hover:border-amber-500/40 transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex justify-between items-start gap-2">
                        <div className="text-left min-w-0">
                          <h4 className="text-xs font-mono font-bold text-zinc-100 uppercase tracking-wide leading-tight truncate">
                            {item?.name}
                          </h4>
                          <span className="text-[9.5px] font-mono text-zinc-500 uppercase tracking-wider block mt-0.5">
                            {item.sku}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-black text-amber-300 shrink-0 font-mono whitespace-nowrap">
                          {formatCurrency(item.price, activeCurrency)}
                        </span>
                      </div>

                      <p className="text-[11px] text-zinc-400 font-sans leading-snug text-left line-clamp-2">
                        {item.details || 'Will-Call collection credentials included.'}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-400 font-mono pt-2 border-t border-zinc-800/70">
                        <span>
                          CAP: <strong className="text-zinc-200">{item.capacity}</strong>
                        </span>
                        <span>
                          LOW ALERT: <strong className="text-zinc-200">{item.lowStockThreshold || 5}</strong>
                        </span>
                        {((item.comped || 0) > 0 || (item.printed || 0) > 0) && (
                          <span className="text-amber-300/90">
                            COMPS: <strong>{item.comped || 0}</strong> • PRINTED: <strong>{item.printed || 0}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="mt-3 pt-2.5 border-t border-zinc-800/70 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleManualOverride(item.id, 'comp')}
                          className="bg-[#090a0f] border border-zinc-800 text-zinc-300 hover:text-amber-300 hover:border-amber-500/40 text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
                        >
                          Comp{item.comped ? ` (${item.comped})` : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManualOverride(item.id, 'print')}
                          className="bg-[#090a0f] border border-zinc-800 text-zinc-300 hover:text-amber-300 hover:border-amber-500/40 text-[10px] font-mono font-bold uppercase px-2.5 py-1 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
                        >
                          Print{item.printed ? ` (${item.printed})` : ''}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditing(item)}
                          className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 rounded-lg text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition-colors"
                          title="Edit ticket tier"
                        >
                          <Edit2 className="w-3 h-3 text-amber-400" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 rounded-lg text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition-colors"
                          title="Retire ticket tier"
                        >
                          <Trash className="w-3 h-3" />
                          <span>Retire</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AFFILIATES */}
      {activeTab === 'affiliate' && (
        <div className="space-y-3 animate-fadeIn">
          {/* Affiliate Payouts Panel */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300">
                AFFILIATE PAYOUTS
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-[10px] font-mono font-bold text-violet-300 whitespace-nowrap">
                {totalAffiliateUnits} {totalAffiliateUnits === 1 ? 'UNIT' : 'UNITS'}
              </span>
            </div>

            {/* Mobile Card Rows (prevents clipping & awkward unit wrapping) */}
            <div className="sm:hidden space-y-2.5">
              {affiliateRows.map((row, rowIdx) => {
                const isSettled = settledAffiliateIds.has(row.id);
                return (
                  <div
                    key={row.id ? `aff-mob-${row.id}-${rowIdx}` : `aff-mob-${rowIdx}`}
                    className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-zinc-100 leading-snug">
                        {row.name}
                      </span>
                      <span
                        className={`text-[9px] font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                          row.type === 'VENUE DIRECT'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
                        }`}
                      >
                        {row.type}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-800/70 font-mono">
                      <div>
                        <span className="text-[9px] text-zinc-500 uppercase block">UNITS</span>
                        <span className="text-xs font-bold text-zinc-200 whitespace-nowrap">
                          {row.qty} {row.qty === 1 ? 'unit' : 'units'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-zinc-500 uppercase block">GROSS</span>
                        <span className="text-xs font-bold text-zinc-200 whitespace-nowrap">
                          {formatCurrency(row.gross, activeCurrency)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[9px] text-zinc-500 uppercase block">PAYOUT</span>
                        <span className="text-xs font-black text-amber-300 whitespace-nowrap block">
                          {formatCurrency(row.payout, activeCurrency)}
                        </span>
                        {row.type !== 'VENUE DIRECT' && (
                          <span className="text-[9px] text-zinc-500">{artistCommissionSplit}% split</span>
                        )}
                      </div>
                    </div>

                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSettledAffiliateIds((prev) => {
                            const next = new Set(prev);
                            next.add(row.id);
                            return next;
                          });
                          triggerNotification(`Settlement cleared for ${row.name} (${formatCurrency(row.payout, activeCurrency)})`);
                          playLocalBeep(720, 'sine', 0.04);
                        }}
                        disabled={isSettled}
                        className={`w-full py-2 px-3 rounded-lg text-[10px] font-mono font-black uppercase tracking-wider transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          isSettled
                            ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 cursor-default'
                            : 'bg-amber-500/15 border border-amber-500/35 hover:bg-amber-400 hover:text-neutral-950 text-amber-300 cursor-pointer'
                        }`}
                      >
                        {isSettled ? (
                          <>
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>SETTLED</span>
                          </>
                        ) : (
                          <span>CLEAR SETTLEMENT</span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Mobile Totals Summary Bar */}
              <div className="bg-[#0d1017] border border-zinc-700/80 rounded-xl p-3 flex items-center justify-between gap-2 font-mono">
                <div>
                  <span className="text-[9px] text-zinc-400 uppercase tracking-wider font-bold block">
                    LEDGER TOTALS
                  </span>
                  <span className="text-xs font-black text-white whitespace-nowrap">
                    {totalAffiliateUnits} {totalAffiliateUnits === 1 ? 'unit' : 'units'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-zinc-400 block whitespace-nowrap">
                    Gross: <strong className="text-white">{formatCurrency(totalGrossRevenue, activeCurrency)}</strong>
                  </span>
                  <span className="text-xs font-black text-amber-300 whitespace-nowrap">
                    Payout: {formatCurrency(totalPayout, activeCurrency)}
                  </span>
                </div>
              </div>
            </div>

            {/* Desktop Table (sm+) */}
            <div className="hidden sm:block overflow-x-auto border border-zinc-800/90 rounded-xl bg-[#0d1017]">
              <table className="w-full text-left text-[11px] border-collapse font-mono">
                <thead>
                  <tr className="border-b border-zinc-800/90 text-[10px] text-zinc-500 uppercase tracking-wider">
                    <th className="py-2.5 px-3">AFFILIATE</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">TYPE</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">UNITS</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">GROSS</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">PAYOUT</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {affiliateRows.map((row, rowIdx) => {
                    const isSettled = settledAffiliateIds.has(row.id);
                    return (
                      <tr
                        key={row.id ? `aff-${row.id}-${rowIdx}` : `aff-${rowIdx}`}
                        className="border-b border-zinc-800/60 hover:bg-[#090a0f]/60 transition-colors"
                      >
                        <td className="py-2.5 px-3 font-bold text-zinc-200">{row.name}</td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span
                            className={`inline-block text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap ${
                              row.type === 'VENUE DIRECT'
                                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                : 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
                            }`}
                          >
                            {row.type}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center text-zinc-300 font-bold whitespace-nowrap">
                          {row.qty} {row.qty === 1 ? 'unit' : 'units'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-zinc-200 whitespace-nowrap">
                          {formatCurrency(row.gross, activeCurrency)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-amber-300 font-black whitespace-nowrap">
                          {formatCurrency(row.payout, activeCurrency)}
                          {row.type !== 'VENUE DIRECT' && (
                            <span className="text-[9px] text-zinc-500 font-normal block">
                              ({artistCommissionSplit}% split)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSettledAffiliateIds((prev) => {
                                const next = new Set(prev);
                                next.add(row.id);
                                return next;
                              });
                              triggerNotification(`Settlement cleared for ${row.name} (${formatCurrency(row.payout, activeCurrency)})`);
                              playLocalBeep(720, 'sine', 0.04);
                            }}
                            disabled={isSettled}
                            className={`text-[10px] font-mono font-black uppercase tracking-wider px-2.5 py-1 rounded-lg transition-all inline-flex items-center gap-1 whitespace-nowrap ${
                              isSettled
                                ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 cursor-default'
                                : 'bg-amber-500/15 border border-amber-500/35 hover:bg-amber-400 hover:text-neutral-950 text-amber-300 cursor-pointer'
                            }`}
                          >
                            {isSettled ? (
                              <>
                                <Check className="w-3 h-3 shrink-0" />
                                <span>SETTLED</span>
                              </>
                            ) : (
                              <span>CLEAR</span>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {/* Sum Totals */}
                  <tr className="bg-[#090a0f]/80 font-black">
                    <td colSpan={2} className="py-3 px-3 uppercase tracking-wider text-zinc-400 text-[10px]">
                      AGGREGATED LEDGER TOTALS
                    </td>
                    <td className="py-3 px-3 text-center text-white whitespace-nowrap">
                      {totalAffiliateUnits} {totalAffiliateUnits === 1 ? 'unit' : 'units'}
                    </td>
                    <td className="py-3 px-3 text-right text-white whitespace-nowrap">
                      {formatCurrency(totalGrossRevenue, activeCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right text-amber-300 whitespace-nowrap">
                      {formatCurrency(totalPayout, activeCurrency)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Commission Split Card */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="space-y-0.5 flex-1 text-left">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-300 font-bold block">
                COMMISSION SPLIT RATE
              </span>
              <p className="text-[11px] text-zinc-400 font-sans leading-snug">
                Percentage paid directly to attributed bands for self-promoted ticket sales.
              </p>
            </div>
            <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#0d1017] border border-zinc-700/80 focus-within:border-amber-400/70 px-3 py-2 rounded-lg font-mono shrink-0">
              <span className="text-zinc-400 text-[11px] font-bold">SPLIT</span>
              <input
                type="number"
                min="0"
                max="100"
                value={artistCommissionSplit}
                onChange={(e) => setArtistCommissionSplit(Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)))}
                className="w-12 bg-transparent text-amber-300 font-black text-center text-xs outline-none focus:ring-0"
              />
              <span className="text-zinc-400 text-xs font-bold">%</span>
            </div>
          </div>

          {/* Referral Link Builder */}
          <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 sm:p-4 shadow-2xl space-y-3">
            <span className="text-[11px] font-mono font-black uppercase tracking-widest text-zinc-300 block border-b border-zinc-800/80 pb-2.5">
              REFERRAL LINK BUILDER
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="aff_partner" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                  REFERRAL PARTNER
                </label>
                <select
                  id="aff_partner"
                  value={selectedBandId}
                  onChange={(e) => setSelectedBandId(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 text-amber-300 rounded-lg px-3 py-2.5 text-xs font-mono outline-none focus:border-amber-400 cursor-pointer"
                >
                  <option value="" className="bg-[#090a0f] text-white">Direct / General Storefront</option>
                  {affiliateBands.map((b, bIdx) => (
                    <option
                      key={b.band_id ? `band-${b.band_id}-${bIdx}` : `band-${bIdx}`}
                      value={b.band_id}
                      className="bg-[#090a0f] text-white"
                    >
                      {b.band_name} (Affiliate)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="aff_package" className="text-[10px] text-zinc-300 font-bold uppercase tracking-wider font-mono block">
                  TICKET TIER
                </label>
                <select
                  id="aff_package"
                  value={selectedSku}
                  onChange={(e) => setSelectedSku(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 text-amber-300 rounded-lg px-3 py-2.5 text-xs font-mono outline-none focus:border-amber-400 cursor-pointer"
                >
                  <option value="all" className="bg-[#090a0f] text-white">All Ticket Tiers</option>
                  {items.map((it, itIdx) => (
                    <option
                      key={it.id ? `it-${it.id}-${itIdx}` : `it-${itIdx}`}
                      value={it.sku}
                      className="bg-[#090a0f] text-white"
                    >
                      {it.name} ({it.sku})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Direct Copy Action */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleCopyPartnerLink}
                className="w-full py-2.5 px-4 bg-amber-400 hover:bg-amber-300 text-neutral-950 font-black font-mono text-xs rounded-xl uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-[0_0_14px_rgba(251,191,36,0.2)]"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>REFERRAL LINK COPIED</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>COPY REFERRAL LINK</span>
                  </>
                )}
              </button>
              {copiedLink && (
                <div className="p-2.5 bg-[#0d1017] rounded-xl border border-zinc-800 text-[10px] text-zinc-400 text-center break-all select-all font-mono">
                  {copiedLink}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CROSS-SHOW P&L & 1099 PAYOUT LEDGER */}
      {activeTab === 'ledger' && (
        <div className="animate-fadeIn">
          <PromoterFinancialLedgerView
            shows={shows}
            lineups={lineups}
            promoterOffers={promoterOffers}
            localSalesList={localSalesList}
            promoterName={promoterName}
            userProfile={userProfile}
            defaultCurrency={activeCurrency}
            onOpenSettlement={onOpenSettlement}
            triggerNotification={triggerNotification}
          />
        </div>
      )}
    </div>
  );
}
