import React, { useState, useEffect } from 'react';
import { 
  Ticket, Activity, Sliders, Users, Trash, Edit2, Copy, Check, Plus, AlertTriangle, Zap, Play 
} from 'lucide-react';
import { TicketTier, Offer, EventLineup, StorefrontTicketItem } from '../../types';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../supabase';
import { invalidateSupabaseQueryCache } from '../../lib/supabaseQueryCache';
import CrewTerminal from './CrewTerminal';
import DoorCrewWorkspace from '../portals/Promoter/DoorCrewWorkspace';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
  getCurrencySymbol,
  isZeroDecimalCurrency,
} from '../../utils/localePreferences';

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
  venueCapacity?: number;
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
  venueCapacity = 0,
}: PublicStorefrontProps) {

  // Active Tab state: 'sales', 'inventory', 'affiliate'
  const [activeTab, setActiveTab] = useState<'sales' | 'inventory' | 'affiliate'>('sales');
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
      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const cleanedItems = allItems.filter(item => !item.id?.startsWith('seed-'));
      if (cleanedItems.length !== allItems.length) {
        try { localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(cleanedItems)); } catch (_) {}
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

      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      
      if ((allItems || []).some(item => item.sku === newItem.sku)) {
        triggerNotification('🚨 SKU code already exists. Please input a unique SKU.');
        return;
      }

      const updated = [...allItems, newItem];
      localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(updated));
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
      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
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

        localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(allItems));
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
      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
      const allItems: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const filtered = allItems.filter(i => i.id !== itemId);
      localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(filtered));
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
      const savedStr = localStorage.getItem('nexus_storefront_tickets_list');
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

      localStorage.setItem('nexus_storefront_tickets_list', JSON.stringify(finalAll));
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

  return (
    <div className="w-full max-w-full text-left text-yellow-500 font-mono">
      <h1 className="text-2xl font-mono uppercase tracking-wider font-black text-yellow-500 mb-3 text-center pt-5">
        🎟️ TICKETING & SALES MANAGER
      </h1>

      {/* Active Event Selector Strip */}
      <div className="mb-3 bg-zinc-950/90 border border-zinc-900 rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_8px_#facc15]" />
          <span className="text-[10px] font-mono font-black uppercase tracking-widest text-zinc-400">
            ACTIVE EVENT:
          </span>
        </div>
        {availableEvents.length === 0 ? (
          <div className="flex-1 text-[11px] font-mono text-zinc-500 sm:text-right">
            No promoter shows yet — create a show in WORKSPACE to attach ticket tiers.
          </div>
        ) : (
          <select
            aria-label="Active Event Selector"
            value={ticketingEventId}
            onChange={(e) => {
              onSelectEventId?.(e.target.value);
              playLocalBeep(620, 'sine', 0.03);
            }}
            className="flex-1 sm:max-w-md bg-black border border-yellow-500/30 focus:border-yellow-400 rounded-lg px-3 py-2 text-xs font-mono font-bold text-yellow-400 outline-none cursor-pointer"
          >
            {availableEvents.map((ev, idx) => (
              <option key={`${ev.id}-${idx}`} value={ev.id} className="bg-zinc-950 text-white">
                {(ev.date || 'TBA')} — {ev.name}{ev.venue_name ? ` @ ${ev.venue_name}` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Sub-tab Navigation Switched Strip with Launch Crew Door on the right */}
      <div className="flex flex-col lg:flex-row w-full gap-2 justify-between items-stretch lg:items-center mb-1 select-none">
        <div className="flex flex-1 border border-zinc-900 bg-zinc-950 text-xs rounded-xl overflow-hidden shadow-2xl">
          <button
            onClick={() => setActiveTab('sales')}
            className={`flex-1 py-3 text-center transition-all cursor-pointer border-b ${
              activeTab === 'sales'
                ? 'border-yellow-400 text-yellow-400 font-bold bg-yellow-400/5'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            📊 Live Sales Tracking
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            className={`flex-1 py-3 text-center transition-all cursor-pointer border-b ${
              activeTab === 'inventory'
                ? 'border-yellow-400 text-yellow-400 font-bold bg-yellow-400/5'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            🛠️ Inventory Builder
          </button>
          {promoterViewMode !== 'simple' && (
            <button
              onClick={() => setActiveTab('affiliate')}
              className={`flex-1 py-3 text-center transition-all cursor-pointer border-b ${
                activeTab === 'affiliate'
                  ? 'border-yellow-400 text-yellow-400 font-bold bg-yellow-400/5'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              🤝 Affiliate Networks
            </button>
          )}
        </div>

        <button
          onClick={() => {
            setShowCrewTerminal(true);
            playLocalBeep(750, 'sine', 0.04);
          }}
          className="bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold font-mono text-[11px] py-2.5 px-5 rounded-xl uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(245,158,11,0.25)] shrink-0"
        >
          <span>🎟️ LAUNCH CREW DOOR WORKSPACE</span>
        </button>
      </div>

      {/* TAB 1: LIVE SALES TRACKING & BREAK EVEN ANALYTICS */}
      {activeTab === 'sales' && (
        <div className="space-y-2 animate-fadeIn">
          {/* Sales Monitoring Panel */}
          <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-3">
              <div className="flex justify-between items-center border-b border-zinc-900 pb-2">
                <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Live Storefront Package Metrics</span>
                <span className="text-[11px] text-yellow-400 font-bold">TOTAL SOLD: {totalTicketsSold} / {totalCapacity}</span>
              </div>
              
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] border-collapse font-mono">
                  <thead>
                    <tr className="border-b border-zinc-900 text-[10px] font-mono tracking-wider text-zinc-500 uppercase">
                      <th className="py-1.5 px-1.5">PACKAGE / SKU</th>
                      <th className="py-1.5 px-1.5 text-right">UNIT PRICE</th>
                      <th className="py-1.5 px-1.5 text-center">SOLD / CAP</th>
                      <th className="py-1.5 px-1.5 text-center">VELOCITY</th>
                      <th className="py-1.5 px-1.5 text-right">GROSS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-zinc-500">
                          <div className="flex flex-col items-center justify-center gap-3">
                            <span>No active ticket tiers created yet for this show.</span>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('inventory');
                                playLocalBeep(660, 'sine', 0.04);
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-yellow-400 hover:bg-yellow-300 text-black font-black text-[10px] uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_12px_rgba(234,179,8,0.25)]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Create First Ticket Tier
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      items.map((item, idx) => {
                        const isLowStock = (item.capacity - (item.sold || 0)) <= (item.lowStockThreshold || 5);
                        const percentSold = item.capacity > 0 ? Math.min(100, Math.round(((item.sold || 0) / item.capacity) * 100)) : 0;

                        return (
                          <tr key={item.id ? `pub-store-item-${item.id}-${idx}` : `pub-store-item-${idx}`} className="border-b border-zinc-900/60 hover:bg-zinc-950/45 transition-colors">
                            <td className="py-1.5 px-1.5">
                              <div className="flex flex-col">
                                <span className="font-bold text-zinc-300">{item?.name}</span>
                                <span className="text-[9px] text-zinc-550 uppercase tracking-wider mt-0.5">{item.sku}</span>
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-right font-bold text-yellow-400/90">{formatCurrency(item.price, activeCurrency)}</td>
                            <td className="py-1.5 px-1.5 text-center font-bold">
                              <div className="inline-flex items-center gap-1.5">
                                <span className="text-zinc-300">{item.sold || 0}</span>
                                <span className="text-zinc-600">/</span>
                                <span className="text-zinc-400">{item.capacity}</span>
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-center">
                              <div className="max-w-xs mx-auto flex items-center gap-2">
                                <div className="flex-1 bg-zinc-900 border border-zinc-850 h-2 rounded overflow-hidden">
                                  <div 
                                    className={`h-full transition-all duration-300 ${
                                      isLowStock ? 'bg-red-500' : 'bg-yellow-500'
                                    }`}
                                    style={{ width: `${percentSold}%` }}
                                  />
                                </div>
                                <span className="text-[9px] text-zinc-500 shrink-0">{percentSold}%</span>
                                {isLowStock && (
                                  <span className="text-red-400 text-[9px] font-bold uppercase tracking-wider animate-pulse shrink-0">LOW STOCK</span>
                                )}
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-right font-black text-yellow-500">{formatCurrency((item.sold || 0) * item.price, activeCurrency)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Break-Even Analysis Enclosure */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-2">
              <div className="flex justify-between items-center border-b border-zinc-900 pb-2">
                <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold">BREAK EVEN TRACKING PANEL</span>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                  !hasFinancialActivity
                    ? 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                    : isBreakedEven
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-500 border border-amber-500/30'
                }`}>
                  {!hasFinancialActivity ? '⚪ AWAITING BUDGET' : isBreakedEven ? '🟢 BREACH ACQUIRED' : '🔴 RECOVERY MODE'}
                </span>
              </div>

              {/* Expense Configuration Input Field */}
              <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center bg-black/60 border border-zinc-900/60 p-3 rounded-lg">
                <div className="space-y-0.5 flex-1 text-left">
                  <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold">Est. Venue Operations & Talent Guarantee Expenses</span>
                  <p className="text-[11px] text-zinc-400 font-sans leading-normal">
                    Enter your aggregated budget costs to calculate the exact payout amortization and check-in target boundaries.
                  </p>
                </div>
                <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-850 px-3 py-1.5 rounded font-mono">
                  <span className="text-zinc-500 text-xs font-bold">BUDGET {currencySymbol}</span>
                  <input 
                    type="number"
                    value={estExpenses || ''}
                    onChange={(e) => setEstExpenses(parseInt(e.target.value, 10) || 0)}
                    className="w-24 bg-transparent text-yellow-500 font-black text-center text-xs outline-none focus:ring-0"
                    placeholder="0"
                  />
                </div>
              </div>

              {promoterViewMode === 'simple' && (
                <div className="flex items-center justify-between text-[11px] font-mono bg-black/40 border border-zinc-900 rounded-lg px-3 py-2">
                  <span className="text-zinc-400">
                    Invoiced Receipts: <strong className="text-white">{formatCurrency(ticketRevenue, activeCurrency)}</strong>
                  </span>
                  <span className="text-zinc-400">
                    {isBreakedEven ? 'Net Profit:' : 'Remaining to Breakeven:'}{' '}
                    <strong className={isBreakedEven ? 'text-emerald-400' : 'text-amber-500'}>
                      {isBreakedEven ? `+${formatCurrency(surplusAmount, activeCurrency)}` : formatCurrency(Math.abs(surplusAmount), activeCurrency)}
                    </strong>
                  </span>
                </div>
              )}

              {/* Amortization Wheel Row (Full Command only) */}
              {promoterViewMode !== 'simple' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Visual Radial Gauge representation */}
                <div className="bg-black/40 border border-zinc-900 rounded-lg p-3 flex items-center gap-5">
                  <div className="relative w-16 h-16 shrink-0">
                    <svg className="w-full h-full transform -rotate-90">
                      <circle cx="32" cy="32" r="26" stroke="rgba(24, 24, 27, 0.8)" strokeWidth="6" fill="transparent" />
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
                    <div className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white">
                      {ratioPercent}%
                    </div>
                  </div>

                  <div className="text-left space-y-1 flex-grow">
                    <span className="text-[9px] text-zinc-500 uppercase tracking-wider font-mono block">Capital Amortization Ratio</span>
                    <div className="flex justify-between items-center text-[10px] text-zinc-400">
                      <span>Invoiced Receipts:</span>
                      <strong className="text-white">{formatCurrency(ticketRevenue, activeCurrency)}</strong>
                    </div>
                    <div className="flex justify-between items-center text-[10px] text-zinc-400">
                      <span>{isBreakedEven ? 'Net Profit:' : 'Remaining to Breakeven:'}</span>
                      <strong className={isBreakedEven ? 'text-emerald-400' : 'text-amber-500'}>
                        {isBreakedEven ? `+${formatCurrency(surplusAmount, activeCurrency)}` : `-${formatCurrency(Math.abs(surplusAmount), activeCurrency)}`}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Simulated Pricing Sensitivity Slider */}
                <div className="bg-black/40 border border-zinc-900 rounded-lg p-3 space-y-2.5">
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="text-zinc-500 uppercase tracking-wider font-mono">Pricing Sensitivity Simulator</span>
                    <strong className="text-yellow-400 font-bold">{formatCurrency(simulatedTicketPrice, activeCurrency)} {activeCurrency}</strong>
                  </div>
                  
                  <input
                    type="range"
                    min="5"
                    max="150"
                    value={simulatedTicketPrice}
                    onChange={(e) => setSimulatedTicketPrice(parseInt(e.target.value))}
                    className="w-full accent-yellow-500 h-1 bg-zinc-900 rounded-lg appearance-none cursor-pointer"
                  />

                  <div className="text-[10px] text-zinc-400 leading-normal font-sans">
                    {estExpenses > 0 ? (
                      <span>Requires selling <strong className="text-yellow-400 font-mono font-bold">{Math.ceil(estExpenses / simulatedTicketPrice)}</strong> tickets at this rate to offset event operating costs.</span>
                    ) : (
                      <span>Define operations expenses above to run calculations.</span>
                    )}
                  </div>
                </div>
              </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: INVENTORY BUILDER */}
        {activeTab === 'inventory' && (
          <div className="space-y-2 animate-fadeIn">
            {/* Intake Form Grid */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-2">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold block border-b border-zinc-900 pb-1.5">
                {editingId ? '📝 MODIFY TICKET OPTION SKU' : '➕ CREATE TICKET PACKAGE & ADMISSION STOCK'}
              </span>

              <form onSubmit={editingId ? handleSaveEdit : handleCreateItem} className="space-y-3 bg-zinc-950/30 p-3 border border-zinc-900 rounded-xl mb-2">
                {/* Row 1 Grid Layout (grid grid-cols-5 gap-2) */}
                <div className="grid grid-cols-5 gap-2">
                  <div className="space-y-1 col-span-3">
                    <label htmlFor="p_name" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block">Package Title</label>
                    <input 
                      id="p_name"
                      type="text"
                      placeholder="e.g. VIP Backstage Bundle"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono placeholder-zinc-700 focus:border-yellow-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1 col-span-2">
                    <label htmlFor="p_sku" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block truncate">Custom Sku identifier code</label>
                    <input 
                      id="p_sku"
                      type="text"
                      placeholder="e.g. SKU-CUSTOM-001"
                      value={customSku}
                      onChange={(e) => setCustomSku(e.target.value.toUpperCase())}
                      className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono placeholder-zinc-700 focus:border-yellow-500 outline-none"
                    />
                  </div>
                </div>

                {/* Row 2 Grid Layout (grid grid-cols-3 gap-2) */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1 col-span-1">
                    <label htmlFor="p_price" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block">Sale Price ({currencySymbol})</label>
                    <input 
                      id="p_price"
                      type="number"
                      min="0"
                      step={isZeroDecimal ? '1' : '0.01'}
                      value={price}
                      onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                      required
                      className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono focus:border-yellow-500 outline-none"
                    />
                  </div>
                  
                  <div className="space-y-1 col-span-1">
                    <label htmlFor="p_capacity" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block truncate">Starting Stock Limit</label>
                    <input 
                      id="p_capacity"
                      type="number"
                      min="1"
                      value={capacity}
                      onChange={(e) => setCapacity(parseInt(e.target.value) || 0)}
                      required
                      className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono focus:border-yellow-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1 col-span-1">
                    <label htmlFor="p_threshold" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block truncate">Low Stock Alert Info Threshold</label>
                    <input 
                      id="p_threshold"
                      type="number"
                      min="0"
                      value={lowStockThreshold}
                      onChange={(e) => setLowStockThreshold(parseInt(e.target.value) || 0)}
                      required
                      className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono focus:border-yellow-500 outline-none"
                    />
                  </div>
                </div>

                {/* Row 3 */}
                <div className="space-y-1">
                  <label htmlFor="p_details" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block">Package Inclusions & Will-Call Instructions</label>
                  <textarea 
                    id="p_details"
                    rows={3}
                    placeholder="Describe direct pass credential collection instructions at standard gate counters."
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-3 py-2 text-xs font-mono placeholder-zinc-700 focus:border-yellow-500 outline-none resize-none"
                  />
                </div>

                <div className="flex gap-2.5 pt-1.5">
                  <button
                    type="submit"
                    className="flex-grow py-2 bg-yellow-500 text-neutral-950 font-bold font-mono text-xs rounded uppercase tracking-wider hover:bg-yellow-400 transition-colors cursor-pointer"
                  >
                    {editingId ? '💾 SAVE PACKAGE MODIFICATIONS' : '➕ SAVE NEW PACKAGE SKU'}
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
                      className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 text-xs rounded font-mono uppercase cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Product Card Directory */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-3">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold block border-b border-zinc-900 pb-1.5">Active Catalog summary Cards</span>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {items.length === 0 ? (
                  <div className="col-span-2 py-8 text-center text-zinc-650 text-xs border border-dashed border-zinc-900 rounded-xl bg-black/20">
                    No active packages configured yet. Use the intake form above to add items.
                  </div>
                ) : (
                  items.map((item, idx) => (
                    <div 
                      key={item.id ? `pub-store-card-${item.id}-${idx}` : `pub-store-card-${idx}`} 
                      className="bg-black/60 border border-zinc-900 p-3 rounded-xl flex flex-col justify-between hover:border-yellow-500/35 transition-colors group relative"
                    >
                      <div className="space-y-2">
                        <div className="flex justify-between items-start gap-2">
                          <div className="text-left">
                            <h4 className="text-xs font-bold text-zinc-200 uppercase tracking-wide leading-tight">{item?.name}</h4>
                            <span className="text-[9px] text-zinc-500 uppercase tracking-wider block mt-0.5">{item.sku}</span>
                          </div>
                          <span className="text-xs font-black text-yellow-400 shrink-0 font-mono">{formatCurrency(item.price, activeCurrency)}</span>
                        </div>

                        <p className="text-[11px] text-zinc-400 font-sans leading-normal text-left line-clamp-2">
                          {item.details || 'Will-Call collection credentials included.'}
                        </p>

                        <div className="flex flex-wrap justify-between gap-2 text-[9px] text-zinc-500 font-mono pt-1.5 border-t border-zinc-900/60">
                          <span>STOCK LIMIT: <strong>{item.capacity} units</strong></span>
                          <span>THRESHOLD ALERT: <strong>{item.lowStockThreshold || 5} units</strong></span>
                          {((item.comped || 0) > 0 || (item.printed || 0) > 0) && (
                            <span className="text-yellow-500/80">
                              COMPS: <strong>{item.comped || 0}</strong> • PRINTED: <strong>{item.printed || 0}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Action Overlays */}
                      <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-zinc-900/50">
                        <button
                          type="button"
                          onClick={() => startEditing(item)}
                          className="p-1 px-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white rounded text-[10px] uppercase font-mono flex items-center gap-1 cursor-pointer transition-colors"
                          title="Modify item details"
                        >
                          <Edit2 className="w-3 h-3 text-yellow-500" />
                          <span>EDIT</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="p-1 px-2.5 bg-red-950/20 hover:bg-red-950/40 border border-red-900/40 text-red-400 hover:text-red-300 rounded text-[10px] uppercase font-mono flex items-center gap-1 cursor-pointer transition-colors"
                          title="Retire item"
                        >
                          <Trash className="w-3 h-3" />
                          <span>Retire</span>
                        </button>
                      </div>
                      <div className="flex items-center space-x-1 mt-2 pt-2 border-t border-zinc-900">
                        <span className="text-[10px] text-zinc-500 uppercase flex-1">Manual Override:</span>
                        <button
                          type="button"
                          onClick={() => handleManualOverride(item.id, 'comp')}
                          className="bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-yellow-400 text-[11px] px-2 py-1 rounded cursor-pointer hover:bg-zinc-800 transition-colors"
                        >
                          ➖ Comp{item.comped ? ` (${item.comped})` : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManualOverride(item.id, 'print')}
                          className="bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-yellow-400 text-[11px] px-2 py-1 rounded cursor-pointer hover:bg-zinc-800 transition-colors"
                        >
                          ➕ Print{item.printed ? ` (${item.printed})` : ''}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: AFFILIATE NETWORKS */}
        {activeTab === 'affiliate' && (
          <div className="space-y-2 animate-fadeIn">
            {/* Ledger Matrix Grid */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-2.5">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold block border-b border-zinc-900 pb-1.5">Affiliate partner & Brand direct payouts Ledger</span>
              
              <div className="overflow-x-auto border border-zinc-900 rounded-lg bg-black/40 p-1">
                <table className="w-full text-left text-[11px] border-collapse font-mono">
                  <thead>
                    <tr className="border-b border-zinc-900 text-zinc-500">
                      <th className="py-2 px-3">AFFILIATE</th>
                      <th className="py-2 px-3 text-center">TYPE</th>
                      <th className="py-2 px-3 text-center">UNITS</th>
                      <th className="py-2 px-3 text-right">GROSS</th>
                      <th className="py-2 px-3 text-right">PAYOUT CALCULATION</th>
                      <th className="py-2 px-3 text-right">STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {affiliateRows.map((row, rowIdx) => (
                      <tr key={row.id ? `aff-${row.id}-${rowIdx}` : `aff-${rowIdx}`} className="border-b border-zinc-900/60 hover:bg-zinc-950/20 transition-colors">
                        <td className="py-1.5 px-1.5 font-bold text-zinc-300">{row.name}</td>
                        <td className="py-1.5 px-1.5 text-center">
                          <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded ${
                            row.type === 'VENUE DIRECT' ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' : 'bg-zinc-800 text-zinc-400'
                          }`}>
                            {row.type}
                          </span>
                        </td>
                        <td className="py-1.5 px-1.5 text-center text-zinc-400 font-bold">{row.qty}</td>
                        <td className="py-1.5 px-1.5 text-right text-zinc-300">{formatCurrency(row.gross, activeCurrency)}</td>
                        <td className="py-1.5 px-1.5 text-right text-yellow-400/90 font-black">
                          {formatCurrency(row.payout, activeCurrency)}
                          {row.type !== 'VENUE DIRECT' && (
                            <span className="text-[8.5px] text-zinc-550 font-normal block">({artistCommissionSplit}% Split)</span>
                          )}
                        </td>
                        <td className="py-1.5 px-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSettledAffiliateIds((prev) => {
                                const next = new Set(prev);
                                next.add(row.id);
                                return next;
                              });
                              triggerNotification(`💸 Settlement cleared for ${row.name} (${formatCurrency(row.payout, activeCurrency)})`);
                              playLocalBeep(720, 'sine', 0.04);
                            }}
                            disabled={settledAffiliateIds.has(row.id)}
                            className={`text-[10px] font-mono font-bold px-2 py-1 rounded transition-all cursor-pointer ${
                              settledAffiliateIds.has(row.id)
                                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 cursor-default'
                                : 'bg-yellow-500/10 border border-yellow-500/20 hover:bg-yellow-500 hover:text-neutral-950 text-yellow-500'
                            }`}
                          >
                            {settledAffiliateIds.has(row.id) ? '✅ SETTLED' : '💸 CLEAR SETTLEMENT'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {/* Sum Totals */}
                    <tr className="bg-black/60 font-black">
                      <td colSpan={2} className="py-3 px-3 uppercase tracking-wider text-zinc-400 text-[10px]">Aggregated Ledger totals</td>
                      <td className="py-3 px-3 text-center text-white">
                        {affiliateRows.reduce((sum, r) => sum + r.qty, 0)} units
                      </td>
                      <td className="py-3 px-3 text-right text-white">{formatCurrency(totalGrossRevenue, activeCurrency)}</td>
                      <td className="py-3 px-3 text-right text-yellow-400">{formatCurrency(totalPayout, activeCurrency)}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Commission Percentage Adjuster */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-3 sm:p-4 shadow-2xl flex flex-col sm:flex-row gap-4 items-start sm:items-center">
              <div className="space-y-0.5 flex-1 text-left">
                <span className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold block">Commission Split rate</span>
                <p className="text-[11px] text-zinc-400 font-sans leading-normal">
                  Adjust the percentage paid directly to attributed referral bands for self-promoted ticket sales.
                </p>
              </div>
              <div className="flex items-center gap-2 bg-black border border-zinc-850 px-3 py-1.5 rounded font-mono">
                <span className="text-zinc-500 text-xs font-bold">SPLIT</span>
                <input 
                  type="number"
                  min="0"
                  max="100"
                  value={artistCommissionSplit}
                  onChange={(e) => setArtistCommissionSplit(Math.min(100, Math.max(0, parseInt(e.target.value) || 0)))}
                  className="w-12 bg-transparent text-yellow-500 font-black text-center text-xs outline-none focus:ring-0"
                />
                <span className="text-zinc-500 text-xs">%</span>
              </div>
            </div>

            {/* Affiliate Builder Link Module */}
            <div className="bg-neutral-950/80 border border-zinc-900 rounded-xl p-2 sm:p-3 shadow-2xl space-y-3">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold block border-b border-zinc-900 pb-1.5">Attributed Referral Partner Link builder</span>
              
              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="space-y-1">
                  <label htmlFor="aff_partner" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block truncate">1. Select Referral Partner (Band)</label>
                  <select
                    id="aff_partner"
                    value={selectedBandId}
                    onChange={(e) => setSelectedBandId(e.target.value)}
                    className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-2.5 py-2 text-xs font-mono outline-none focus:border-yellow-500"
                  >
                    <option value="">🏠 Direct / General</option>
                    {affiliateBands.map((b, bIdx) => (
                      <option key={b.band_id ? `band-${b.band_id}-${bIdx}` : `band-${bIdx}`} value={b.band_id}>🎸 {b.band_name} (Affiliate)</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="aff_package" className="text-[9.5px] text-zinc-400 font-bold uppercase font-mono block truncate">2. Select Target Stock Package</label>
                  <select
                    id="aff_package"
                    value={selectedSku}
                    onChange={(e) => setSelectedSku(e.target.value)}
                    className="w-full bg-black border border-zinc-900 text-yellow-500/90 rounded px-2.5 py-2 text-xs font-mono outline-none focus:border-yellow-500"
                  >
                    <option value="all">🎟️ All Packages (Storefront catalog)</option>
                    {items.map((it, itIdx) => (
                      <option key={it.id ? `it-${it.id}-${itIdx}` : `it-${itIdx}`} value={it.sku}>{it.name} ({it.sku})</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Direct copy action panel */}
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={handleCopyPartnerLink}
                  className="w-full py-2.5 bg-yellow-500 hover:bg-yellow-400 text-neutral-950 font-black font-mono text-xs rounded uppercase tracking-wider transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-[0_0_12px_rgba(234,179,8,0.2)]"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>📋 COPY ATTRIBUTED PARTNER LINK</span>
                </button>
                {copiedLink && (
                  <div className="p-2 bg-zinc-900 rounded border border-zinc-800 text-[10px] text-zinc-400 text-center break-all select-all font-mono">
                    {copiedLink}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

    </div>
  );
}
