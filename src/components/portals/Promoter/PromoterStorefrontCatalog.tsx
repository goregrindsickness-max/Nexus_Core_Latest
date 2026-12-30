import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import {
  ShoppingBag,
  Ticket,
  Search,
  Plus,
  Edit2,
  X,
  Check,
  Trash2,
  Package,
  Copy,
  Upload,
  MapPin,
  Tag,
  Eye,
  EyeOff,
  Printer,
} from 'lucide-react';
import { StorefrontTicketItem } from '../../../types';
import { StorefrontSelectableEvent } from '../../sales/PublicStorefront';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';
import {
  formatCurrency,
  getCurrencySymbol,
  isZeroDecimalCurrency,
} from '../../../utils/localePreferences';
import { lazyWithRetry } from '../../../utils/lazyWithRetry';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import {
  extractUpcomingTourCities,
  normalizePromoterMerchToInventoryItems,
} from '../../../services/merchPrintersService';

const MerchandisePrintersView = lazyWithRetry(
  () => import('../Band/MerchandisePrintersView')
);

export interface PromoterMerchItem {
  id: string;
  name: string;
  category: 'apparel' | 'poster' | 'bundle' | 'accessory';
  price: number;
  stock: number;
  sizes: string[];
  description: string;
  includedMerch: string[];
  linkedEventId?: string;
  linkedEventName?: string;
  imageUrl?: string;
  isActive: boolean;
  updatedAt: string;
}

interface EventStorefrontMeta {
  description?: string;
  agePolicy?: string;
  flyerUrl?: string;
  isVisible?: boolean;
}

interface PromoterStorefrontCatalogProps {
  promoterName: string;
  storefrontScopeId: string;
  activeCurrency: string;
  availableEvents: StorefrontSelectableEvent[];
  shows?: any[];
  ticketingEventId: string;
  onSelectEventId?: (eventId: string) => void;
  onCreateShow?: () => void;
  onStorefrontUpdated: () => void;
  triggerNotification?: (msg: string) => void;
  playLocalBeep?: (freq?: number, type?: OscillatorType, duration?: number) => void;
}

const MERCH_STORAGE_KEY = 'nexus_promoter_storefront_merch_v1';
const EVENT_META_STORAGE_KEY = 'nexus_promoter_event_storefront_meta_v1';

const QUICK_INCLUDED_MERCH_PRESETS = [
  'Event T-Shirt',
  'Signed Show Poster',
  'VIP Lanyard & Laminate',
  'Early Entry',
  'Soundcheck Access',
  'Band Merch Voucher',
];

const CATEGORY_LABELS: Record<PromoterMerchItem['category'], string> = {
  apparel: 'Apparel',
  poster: 'Poster / Print',
  bundle: 'VIP Bundle',
  accessory: 'Accessory',
};

const DEFAULT_SIZES = ['S', 'M', 'L', 'XL', '2XL'];

export default function PromoterStorefrontCatalog({
  promoterName,
  storefrontScopeId,
  activeCurrency,
  availableEvents,
  shows = [],
  ticketingEventId,
  onSelectEventId,
  onCreateShow,
  onStorefrontUpdated,
  triggerNotification = () => {},
  playLocalBeep = () => {},
}: PromoterStorefrontCatalogProps) {
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const isZeroDecimal = isZeroDecimalCurrency(activeCurrency);
  const promoterTheme = useMemo(
    () => resolveObsidianWorkspaceTheme('promoter', 'promoter'),
    []
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'events' | 'bundles' | 'merch'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isPrintersModalOpen, setIsPrintersModalOpen] = useState(false);

  // Local + cloud promoter merch catalog
  const [merchItems, setMerchItems] = useState<PromoterMerchItem[]>([]);
  // Per-event storefront overrides (description, agePolicy, flyerUrl)
  const [eventMetaMap, setEventMetaMap] = useState<Record<string, EventStorefrontMeta>>({});
  // All ticket tiers across all events for this promoter
  const [allTicketItems, setAllTicketItems] = useState<StorefrontTicketItem[]>([]);

  // Active Event Editor Modal state
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitleDraft, setEventTitleDraft] = useState('');
  const [eventVenueDraft, setEventVenueDraft] = useState('');
  const [eventDateDraft, setEventDateDraft] = useState('');
  const [eventDescDraft, setEventDescDraft] = useState('');
  const [eventAgeDraft, setEventAgeDraft] = useState('All Ages');
  const [eventFlyerDraft, setEventFlyerDraft] = useState('');
  const [eventVisibleDraft, setEventVisibleDraft] = useState(true);
  const [eventTiersDraft, setEventTiersDraft] = useState<StorefrontTicketItem[]>([]);
  const [customMerchDraftByTier, setCustomMerchDraftByTier] = useState<Record<string, string>>({});
  const [savingEvent, setSavingEvent] = useState(false);

  // Active Merch Editor Modal state
  const [merchModalOpen, setMerchModalOpen] = useState(false);
  const [editingMerchId, setEditingMerchId] = useState<string | null>(null);
  const [merchNameDraft, setMerchNameDraft] = useState('');
  const [merchCategoryDraft, setMerchCategoryDraft] = useState<PromoterMerchItem['category']>('apparel');
  const [merchPriceDraft, setMerchPriceDraft] = useState<number>(30);
  const [merchStockDraft, setMerchStockDraft] = useState<number>(50);
  const [merchSizesDraft, setMerchSizesDraft] = useState<string[]>(DEFAULT_SIZES);
  const [merchDescDraft, setMerchDescDraft] = useState('');
  const [merchIncludedDraft, setMerchIncludedDraft] = useState<string[]>([]);
  const [merchIncludedInput, setMerchIncludedInput] = useState('');
  const [merchLinkedEventDraft, setMerchLinkedEventDraft] = useState('');
  const [merchImageDraft, setMerchImageDraft] = useState('');
  const [merchActiveDraft, setMerchActiveDraft] = useState(true);
  const [savingMerch, setSavingMerch] = useState(false);

  const eventImageInputRef = useRef<HTMLInputElement>(null);
  const merchImageInputRef = useRef<HTMLInputElement>(null);

  const loadStorefrontState = () => {
    try {
      const rawMerch = readScopedStorageItem(MERCH_STORAGE_KEY, storefrontScopeId);
      setMerchItems(rawMerch ? JSON.parse(rawMerch) : []);
    } catch {
      setMerchItems([]);
    }
    try {
      const rawMeta = readScopedStorageItem(EVENT_META_STORAGE_KEY, storefrontScopeId);
      setEventMetaMap(rawMeta ? JSON.parse(rawMeta) : {});
    } catch {
      setEventMetaMap({});
    }
    try {
      const rawTickets = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const parsed: StorefrontTicketItem[] = rawTickets ? JSON.parse(rawTickets) : [];
      setAllTicketItems(parsed.filter((it) => !it.id?.startsWith('seed-')));
    } catch {
      setAllTicketItems([]);
    }
  };

  useEffect(() => {
    loadStorefrontState();
  }, [storefrontScopeId, availableEvents.length, ticketingEventId]);

  useEffect(() => {
    if (!isPrintersModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPrintersModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPrintersModalOpen]);

  const promoterPrinterInventory = useMemo(
    () => normalizePromoterMerchToInventoryItems(merchItems),
    [merchItems]
  );

  const promoterTourCities = useMemo(
    () => extractUpcomingTourCities(shows),
    [shows]
  );

  const showById = useMemo(() => {
    const map = new Map<string, any>();
    (shows || []).forEach((s: any) => {
      if (s?.id) map.set(String(s.id), s);
    });
    return map;
  }, [shows]);

  // Helper to resolve all ticket tiers for a given event
  const getTiersForEvent = (ev: StorefrontSelectableEvent): StorefrontTicketItem[] => {
    const localTiers = allTicketItems.filter((it) => it.show_id === ev.id);
    if (localTiers.length > 0) return localTiers;
    const rawShow = showById.get(ev.id);
    const sourceTiers = Array.isArray(ev.ticket_tiers) && ev.ticket_tiers.length > 0
      ? ev.ticket_tiers
      : Array.isArray(rawShow?.ticket_tiers)
        ? rawShow.ticket_tiers
        : [];
    return sourceTiers.map((t: any, idx: number) => ({
      id: String(t.id || `pkg-${ev.id.slice(0, 6)}-${idx}`),
      sku: t.sku || `SKU-${ev.id.slice(0, 5).toUpperCase()}-${idx + 1}`,
      name: t.name || 'General Admission',
      details: t.details || 'General admission entry with QR pass check-in.',
      price: Number(t.price ?? 0) || 0,
      capacity: Math.max(1, Number(t.capacity ?? 100) || 100),
      sold: Number(t.sold ?? 0) || 0,
      comped: Number(t.comped ?? 0) || 0,
      printed: Number(t.printed ?? 0) || 0,
      show_id: ev.id,
      lowStockThreshold: Number(t.lowStockThreshold ?? t.low_stock_threshold ?? 5) || 5,
      includedMerch: Array.isArray(t.includedMerch || t.included_merch)
        ? (t.includedMerch || t.included_merch)
        : [],
    }));
  };

  // Build unified event cards
  const eventCatalogCards = useMemo(() => {
    return availableEvents.map((ev) => {
      const rawShow = showById.get(ev.id);
      const meta = eventMetaMap[ev.id] || {};
      const tiers = getTiersForEvent(ev);
      const prices = tiers.map((t) => Number(t.price || 0)).filter((p) => p >= 0);
      const minPrice = prices.length > 0 ? Math.min(...prices) : Number(rawShow?.ticket_price || 0);
      const maxPrice = prices.length > 0 ? Math.max(...prices) : minPrice;
      const totalCap = tiers.reduce((s, t) => s + (t.capacity || 0), 0) || Number(ev.capacity || rawShow?.capacity || 0);
      const totalSold = tiers.reduce((s, t) => s + (t.sold || 0), 0);
      const includedMerchSet = new Set<string>();
      tiers.forEach((t) => {
        (t.includedMerch || []).forEach((m) => {
          if (m.trim()) includedMerchSet.add(m.trim());
        });
      });
      const flyerUrl =
        meta.flyerUrl ||
        rawShow?.flyer_url ||
        rawShow?.poster_url ||
        rawShow?.image_url ||
        '';
      return {
        event: ev,
        rawShow,
        meta,
        tiers,
        minPrice,
        maxPrice,
        totalCap,
        totalSold,
        includedMerch: Array.from(includedMerchSet),
        flyerUrl,
        isVisible: meta.isVisible !== false,
      };
    });
  }, [availableEvents, showById, eventMetaMap, allTicketItems]);

  const qLower = searchQuery.trim().toLowerCase();

  const filteredEvents = useMemo(() => {
    if (categoryFilter === 'merch') return [];
    return eventCatalogCards.filter((card) => {
      if (categoryFilter === 'bundles' && card.includedMerch.length === 0) return false;
      if (!qLower) return true;
      return (
        card.event.name.toLowerCase().includes(qLower) ||
        (card.event.venue_name || '').toLowerCase().includes(qLower) ||
        card.tiers.some((t) => t.name.toLowerCase().includes(qLower)) ||
        card.includedMerch.some((m) => m.toLowerCase().includes(qLower))
      );
    });
  }, [eventCatalogCards, categoryFilter, qLower]);

  const filteredMerch = useMemo(() => {
    if (categoryFilter === 'events') return [];
    return merchItems.filter((item) => {
      if (categoryFilter === 'bundles' && item.category !== 'bundle' && item.includedMerch.length === 0) {
        return false;
      }
      if (!qLower) return true;
      return (
        item.name.toLowerCase().includes(qLower) ||
        item.description.toLowerCase().includes(qLower) ||
        (item.linkedEventName || '').toLowerCase().includes(qLower) ||
        item.includedMerch.some((m) => m.toLowerCase().includes(qLower))
      );
    });
  }, [merchItems, categoryFilter, qLower]);

  const totalCatalogCount = filteredEvents.length + filteredMerch.length;

  // Compress uploaded image to safe data URL
  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    onLoaded: (dataUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          onLoaded(canvas.toDataURL('image/jpeg', 0.82));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  // Open Event Storefront Editor
  const openEventEditor = (card: (typeof eventCatalogCards)[number]) => {
    setEditingEventId(card.event.id);
    setEventTitleDraft(card.event.name || '');
    setEventVenueDraft(card.event.venue_name || '');
    setEventDateDraft(card.event.date || '');
    setEventDescDraft(
      card.meta.description ||
        card.rawShow?.description ||
        'Official box office passes with instant QR check-in at doors.'
    );
    setEventAgeDraft(card.meta.agePolicy || card.rawShow?.age_restriction || 'All Ages');
    setEventFlyerDraft(card.flyerUrl || '');
    setEventVisibleDraft(card.isVisible);
    const existingTiers = card.tiers.length > 0
      ? card.tiers.map((t) => ({ ...t, includedMerch: [...(t.includedMerch || [])] }))
      : [
          {
            id: `pkg-${Math.random().toString(36).slice(2, 9)}`,
            sku: `SKU-${card.event.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5)}-GA`,
            name: 'General Admission',
            details: 'Standard entry with QR pass check-in at doors.',
            price: Number(card.rawShow?.ticket_price || 25) || 25,
            capacity: Math.max(1, Number(card.event.capacity || card.rawShow?.capacity || 150) || 150),
            sold: 0,
            comped: 0,
            printed: 0,
            show_id: card.event.id,
            lowStockThreshold: 5,
            includedMerch: [],
          },
        ];
    setEventTiersDraft(existingTiers);
    setCustomMerchDraftByTier({});
    onSelectEventId?.(card.event.id);
    playLocalBeep(680, 'sine', 0.04);
  };

  const handleAddTierDraft = () => {
    if (!editingEventId) return;
    const cleanEv = editingEventId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5);
    const nextTier: StorefrontTicketItem = {
      id: `pkg-${Math.random().toString(36).slice(2, 9)}`,
      sku: `SKU-${cleanEv}-VIP-${Math.floor(100 + Math.random() * 899)}`,
      name: eventTiersDraft.length === 0 ? 'General Admission' : 'VIP + Merch Bundle',
      details: 'Includes priority entry and bundled event merch pickup at will-call.',
      price: eventTiersDraft.length === 0 ? 25 : 55,
      capacity: eventTiersDraft.length === 0 ? 150 : 35,
      sold: 0,
      comped: 0,
      printed: 0,
      show_id: editingEventId,
      lowStockThreshold: 5,
      includedMerch: eventTiersDraft.length === 0 ? [] : ['Event T-Shirt'],
    };
    setEventTiersDraft((prev) => [...prev, nextTier]);
  };

  const handleUpdateTierDraft = (tierId: string, patch: Partial<StorefrontTicketItem>) => {
    setEventTiersDraft((prev) => prev.map((t) => (t.id === tierId ? { ...t, ...patch } : t)));
  };

  const handleToggleTierMerch = (tierId: string, merchLabel: string) => {
    const clean = merchLabel.trim();
    if (!clean) return;
    setEventTiersDraft((prev) =>
      prev.map((t) => {
        if (t.id !== tierId) return t;
        const current = t.includedMerch || [];
        const exists = current.some((m) => m.toLowerCase() === clean.toLowerCase());
        return {
          ...t,
          includedMerch: exists
            ? current.filter((m) => m.toLowerCase() !== clean.toLowerCase())
            : [...current, clean],
        };
      })
    );
  };

  const handleRemoveTierDraft = (tierId: string) => {
    setEventTiersDraft((prev) => prev.filter((t) => t.id !== tierId));
  };

  const handleSaveEventStorefront = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEventId) return;
    setSavingEvent(true);

    try {
      const normalizedTiers: StorefrontTicketItem[] = eventTiersDraft
        .filter((t) => t.name.trim())
        .map((t) => ({
          ...t,
          name: t.name.trim(),
          details: t.details.trim() || 'Official box office pass.',
          price: Math.max(0, Number(t.price) || 0),
          capacity: Math.max(1, Number(t.capacity) || 1),
          show_id: editingEventId,
          includedMerch: Array.isArray(t.includedMerch) ? t.includedMerch : [],
        }));

      // 1. Save ticket tiers into scoped localStorage
      const savedStr = readScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId);
      const existingAll: StorefrontTicketItem[] = savedStr ? JSON.parse(savedStr) : [];
      const otherShowItems = existingAll.filter((it) => it.show_id !== editingEventId);
      const mergedTickets = [...otherShowItems, ...normalizedTiers];
      writeScopedStorageItem('nexus_storefront_tickets_list', storefrontScopeId, JSON.stringify(mergedTickets));
      setAllTicketItems(mergedTickets);

      // 2. Save event storefront metadata
      const nextMetaMap: Record<string, EventStorefrontMeta> = {
        ...eventMetaMap,
        [editingEventId]: {
          description: eventDescDraft.trim(),
          agePolicy: eventAgeDraft.trim(),
          flyerUrl: eventFlyerDraft.trim(),
          isVisible: eventVisibleDraft,
        },
      };
      setEventMetaMap(nextMetaMap);
      writeScopedStorageItem(EVENT_META_STORAGE_KEY, storefrontScopeId, JSON.stringify(nextMetaMap));

      // 3. Persist to Supabase `shows` with schema resilience
      const supabase = getSupabase();
      if (supabase && editingEventId !== 'demo-sandbox' && navigator.onLine) {
        try {
          const targetUuid = ensureUUID(editingEventId);
          await executeWithSchemaResilience(
            (clean) => supabase.from('shows').update(clean).eq('id', targetUuid),
            {
              name: eventTitleDraft.trim() || undefined,
              venue: eventVenueDraft.trim() || undefined,
              date: eventDateDraft.trim() || undefined,
              flyer_url: eventFlyerDraft.trim() || undefined,
              ticket_tiers: normalizedTiers,
            }
          );
          invalidateSupabaseQueryCache('shows:');
        } catch {
          // Schema resilience
        }
      }

      onStorefrontUpdated();
      setEditingEventId(null);
      triggerNotification(`Saved storefront updates for "${eventTitleDraft || 'Event'}" (${normalizedTiers.length} tier${normalizedTiers.length === 1 ? '' : 's'}).`);
      playLocalBeep(880, 'sine', 0.08);
    } finally {
      setSavingEvent(false);
    }
  };

  // Open Merch Editor Modal (Create or Edit)
  const openMerchEditor = (item?: PromoterMerchItem) => {
    if (item) {
      setEditingMerchId(item.id);
      setMerchNameDraft(item.name);
      setMerchCategoryDraft(item.category);
      setMerchPriceDraft(item.price);
      setMerchStockDraft(item.stock);
      setMerchSizesDraft(item.sizes.length > 0 ? [...item.sizes] : ['One Size']);
      setMerchDescDraft(item.description);
      setMerchIncludedDraft([...item.includedMerch]);
      setMerchLinkedEventDraft(item.linkedEventId || '');
      setMerchImageDraft(item.imageUrl || '');
      setMerchActiveDraft(item.isActive !== false);
    } else {
      setEditingMerchId(null);
      setMerchNameDraft('');
      setMerchCategoryDraft('apparel');
      setMerchPriceDraft(30);
      setMerchStockDraft(50);
      setMerchSizesDraft([...DEFAULT_SIZES]);
      setMerchDescDraft('');
      setMerchIncludedDraft([]);
      setMerchLinkedEventDraft(ticketingEventId || '');
      setMerchImageDraft('');
      setMerchActiveDraft(true);
    }
    setMerchIncludedInput('');
    setMerchModalOpen(true);
    playLocalBeep(680, 'sine', 0.04);
  };

  const handleSaveMerchItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchNameDraft.trim()) return;
    setSavingMerch(true);

    try {
      const linkedEv = availableEvents.find((ev) => ev.id === merchLinkedEventDraft);
      const nextItem: PromoterMerchItem = {
        id: editingMerchId || `pmerch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: merchNameDraft.trim(),
        category: merchCategoryDraft,
        price: Math.max(0, Number(merchPriceDraft) || 0),
        stock: Math.max(0, Number(merchStockDraft) || 0),
        sizes: merchSizesDraft.length > 0 ? merchSizesDraft : ['One Size'],
        description: merchDescDraft.trim() || 'Official promoter merchandise.',
        includedMerch: merchIncludedDraft,
        linkedEventId: linkedEv?.id || undefined,
        linkedEventName: linkedEv?.name || undefined,
        imageUrl: merchImageDraft.trim() || undefined,
        isActive: merchActiveDraft,
        updatedAt: new Date().toISOString(),
      };

      const nextList = editingMerchId
        ? merchItems.map((m) => (m.id === editingMerchId ? nextItem : m))
        : [nextItem, ...merchItems];

      setMerchItems(nextList);
      writeScopedStorageItem(MERCH_STORAGE_KEY, storefrontScopeId, JSON.stringify(nextList));

      const supabase = getSupabase();
      if (supabase && navigator.onLine) {
        try {
          await executeWithSchemaResilience(
            (clean) => supabase.from('merch_items').upsert(clean, { onConflict: 'id' }),
            {
              id: ensureUUID(nextItem.id),
              name: nextItem.name,
              category: nextItem.category,
              price: nextItem.price,
              stock: nextItem.stock,
              description: nextItem.description,
              image_url: nextItem.imageUrl || null,
              promoter_id: storefrontScopeId,
            }
          );
        } catch {
          // Schema resilience
        }
      }

      setMerchModalOpen(false);
      triggerNotification(editingMerchId ? `Updated "${nextItem.name}".` : `Added "${nextItem.name}" to Promoter Storefront.`);
      playLocalBeep(880, 'sine', 0.08);
    } finally {
      setSavingMerch(false);
    }
  };

  const handleDeleteMerchItem = (itemId: string) => {
    const target = merchItems.find((m) => m.id === itemId);
    const nextList = merchItems.filter((m) => m.id !== itemId);
    setMerchItems(nextList);
    writeScopedStorageItem(MERCH_STORAGE_KEY, storefrontScopeId, JSON.stringify(nextList));
    setMerchModalOpen(false);
    triggerNotification(`Removed "${target?.name || 'merch item'}" from storefront.`);
    playLocalBeep(340, 'sawtooth', 0.08);
  };

  const handleCopyStorefrontLink = () => {
    const slug = promoterName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'box-office';
    const base = `${window.location.origin}/pay?promoter=${encodeURIComponent(slug)}${
      ticketingEventId ? `&show_id=${encodeURIComponent(ticketingEventId)}` : ''
    }`;
    navigator.clipboard?.writeText(base).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    triggerNotification('Copied Promoter Storefront link to clipboard.');
    playLocalBeep(820, 'sine', 0.05);
  };

  const promoterMerchNames = useMemo(
    () => merchItems.map((m) => m.name).filter(Boolean),
    [merchItems]
  );

  return (
    <div className="space-y-3 animate-fadeIn">
      {/* Storefront Banner (Matching Band Storefront aesthetics in Promoter Obsidian + Amber) */}
      <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-4 shadow-2xl space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
              Official Box Office &amp; Merch Storefront
            </div>
            <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-white mt-0.5 truncate">
              {promoterName}
            </h2>
            <p className="text-[11px] text-zinc-400 font-sans mt-0.5">
              Click any event or merch card to edit details, included merch bundles, stock, and pricing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPrintersModalOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111116] hover:bg-amber-500/10 border ${promoterTheme.border} ${promoterTheme.hoverBorder} ${promoterTheme.text} font-mono text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap transition-colors`}
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span>Find Printer (Posters / Merch)</span>
            </button>
            <button
              type="button"
              onClick={handleCopyStorefrontLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d1017] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 text-zinc-200 font-mono text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap transition-colors"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-amber-400" />}
              <span>{copiedLink ? 'Copied' : 'Share Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => openMerchEditor()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-mono text-[10px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Merch</span>
            </button>
          </div>
        </div>

        {/* Search & Category Filter Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2.5 border-t border-zinc-800/80">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'all', label: `All (${eventCatalogCards.length + merchItems.length})` },
                { id: 'events', label: `Events (${eventCatalogCards.length})` },
                { id: 'bundles', label: 'VIP & Bundles' },
                { id: 'merch', label: `Merch (${merchItems.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-[10.5px] font-mono font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  categoryFilter === tab.id
                    ? 'bg-amber-400 text-black border-amber-300'
                    : 'bg-[#0d1017] text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search shows or merch..."
              className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-zinc-500 outline-none font-mono"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Storefront Product & Event Grid */}
      {totalCatalogCount === 0 ? (
        <div className="bg-[#090a0f] border border-dashed border-zinc-800 rounded-2xl py-10 px-4 text-center space-y-3">
          <ShoppingBag className="w-8 h-8 text-zinc-600 mx-auto" />
          <div className="text-xs font-mono font-bold uppercase text-zinc-200">
            {availableEvents.length === 0 && merchItems.length === 0
              ? 'Your Promoter Storefront is ready'
              : 'No matching events or merch found'}
          </div>
          <p className="text-[11px] text-zinc-500 max-w-md mx-auto font-sans">
            Create a show in Workspace or add promoter merch &amp; VIP bundles to start customizing prices and included items.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => openMerchEditor()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-mono text-[10px] font-black uppercase cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Merch Item
            </button>
            {onCreateShow && (
              <button
                type="button"
                onClick={onCreateShow}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono text-[10px] font-bold uppercase cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 text-amber-400" />
                Create Show
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-stretch">
          {/* Event & Ticket Package Cards */}
          {filteredEvents.map((card) => {
            const priceLabel =
              card.minPrice === card.maxPrice
                ? card.minPrice > 0
                  ? formatCurrency(card.minPrice, activeCurrency)
                  : 'Set Price'
                : `${formatCurrency(card.minPrice, activeCurrency)} – ${formatCurrency(card.maxPrice, activeCurrency)}`;
            const isSelectedEvent = card.event.id === ticketingEventId;

            return (
              <div
                key={`sf-ev-${card.event.id}`}
                onClick={() => openEventEditor(card)}
                className={`bg-[#090a0f] border rounded-xl overflow-hidden flex flex-col h-full cursor-pointer group transition-colors ${
                  isSelectedEvent
                    ? 'border-amber-500/60 hover:border-amber-400'
                    : 'border-zinc-800/90 hover:border-amber-500/45'
                }`}
              >
                {/* Artwork / Typographic Ticket Poster */}
                <div className="relative aspect-[4/3] bg-[#0d1017] overflow-hidden flex items-center justify-center border-b border-zinc-800/80">
                  {card.flyerUrl ? (
                    <img
                      src={card.flyerUrl}
                      alt={card.event.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full p-3 flex flex-col justify-between bg-gradient-to-br from-[#121621] via-[#0b0d14] to-[#08090d]">
                      <div className="flex items-center justify-between text-[9px] font-mono uppercase text-amber-400/90">
                        <span>EVENT PASS</span>
                        <span>{card.event.date || 'TBA'}</span>
                      </div>
                      <div className="text-xs font-black uppercase text-white line-clamp-2 leading-tight">
                        {card.event.name}
                      </div>
                      <div className="text-[9.5px] font-mono text-zinc-400 truncate">
                        {card.event.venue_name || 'Venue TBA'}
                      </div>
                    </div>
                  )}

                  {!card.isVisible && (
                    <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-zinc-700 text-[9px] font-mono uppercase text-zinc-300">
                      Hidden
                    </div>
                  )}

                  <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/80 border border-zinc-700/80 text-amber-400 opacity-90 group-hover:opacity-100">
                    <Edit2 className="w-3 h-3" />
                  </span>
                </div>

                {/* Event Details */}
                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono text-zinc-500 truncate">
                      Event · {card.event.date || 'Date TBA'}
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-white mt-0.5 line-clamp-2 leading-snug group-hover:text-amber-300 transition-colors">
                      {card.event.name}
                    </h3>
                    {card.event.venue_name && (
                      <div className="text-[10px] text-zinc-400 truncate mt-0.5 flex items-center gap-1">
                        <MapPin className="w-2.5 h-2.5 shrink-0 text-zinc-500" />
                        <span className="truncate">{card.event.venue_name}</span>
                      </div>
                    )}
                    {card.includedMerch.length > 0 && (
                      <div className="text-[9.5px] font-mono text-emerald-400 mt-1.5 line-clamp-1">
                        + {card.includedMerch.join(' · ')}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-zinc-800/70 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                    <span className="text-xs sm:text-sm font-black text-amber-300 truncate">
                      {priceLabel}
                    </span>
                    <span className="text-[9.5px] text-zinc-400 shrink-0">
                      {card.tiers.length} {card.tiers.length === 1 ? 'tier' : 'tiers'} · {card.totalSold}/{card.totalCap || '—'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Promoter Merch & Bundle Cards */}
          {filteredMerch.map((item) => (
            <div
              key={`sf-merch-${item.id}`}
              onClick={() => openMerchEditor(item)}
              className="bg-[#090a0f] border border-zinc-800/90 hover:border-amber-500/45 rounded-xl overflow-hidden flex flex-col h-full cursor-pointer group transition-colors"
            >
              <div className="relative aspect-[4/3] bg-[#0d1017] overflow-hidden flex items-center justify-center border-b border-zinc-800/80">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.name}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-contain p-2.5 group-hover:scale-105 transition-transform duration-300 ${
                      item.stock === 0 ? 'opacity-40 grayscale' : ''
                    }`}
                  />
                ) : (
                  <div className="w-full h-full p-3 flex flex-col justify-between bg-gradient-to-br from-[#141219] via-[#0d1017] to-[#08090d]">
                    <div className="text-[9px] font-mono uppercase text-zinc-400">
                      {CATEGORY_LABELS[item.category]}
                    </div>
                    <Package className="w-7 h-7 text-amber-400/75 mx-auto" />
                    <div className="text-[9.5px] font-mono text-zinc-500 truncate text-center">
                      {item.sizes.join(' / ')}
                    </div>
                  </div>
                )}

                {!item.isActive && (
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-zinc-700 text-[9px] font-mono uppercase text-zinc-300">
                    Hidden
                  </div>
                )}

                <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/80 border border-zinc-700/80 text-amber-400 opacity-90 group-hover:opacity-100">
                  <Edit2 className="w-3 h-3" />
                </span>
              </div>

              <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono text-zinc-500 truncate">
                    {CATEGORY_LABELS[item.category]}
                    {item.linkedEventName ? ` · ${item.linkedEventName}` : ''}
                  </div>
                  <h3 className="text-xs sm:text-sm font-bold text-white mt-0.5 line-clamp-2 leading-snug group-hover:text-amber-300 transition-colors">
                    {item.name}
                  </h3>
                  {item.includedMerch.length > 0 && (
                    <div className="text-[9.5px] font-mono text-emerald-400 mt-1 line-clamp-1">
                      Includes: {item.includedMerch.join(' · ')}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-zinc-800/70 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                  <span className="text-xs sm:text-sm font-black text-white">
                    {formatCurrency(item.price, activeCurrency)}
                  </span>
                  <span className={`text-[9.5px] shrink-0 ${item.stock <= 5 ? 'text-rose-400' : 'text-zinc-400'}`}>
                    {item.stock === 0 ? 'Sold out' : `${item.stock} in stock`}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* EVENT STOREFRONT EDITOR MODAL */}
      {editingEventId && (
        <div
          className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingEventId(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] bg-[#090a0f] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 bg-[#0d1017] border-b border-zinc-800 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
                  Edit Event Storefront Listing
                </div>
                <h3 className="text-sm font-black text-white truncate">
                  {eventTitleDraft || 'Event Listing'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingEventId(null)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEventStorefront} className="overflow-y-auto p-4 space-y-4">
              {/* Event Basics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Event Title
                  </label>
                  <input
                    type="text"
                    required
                    value={eventTitleDraft}
                    onChange={(e) => setEventTitleDraft(e.target.value)}
                    className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Venue
                  </label>
                  <input
                    type="text"
                    value={eventVenueDraft}
                    onChange={(e) => setEventVenueDraft(e.target.value)}
                    className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                      Date
                    </label>
                    <input
                      type="date"
                      value={eventDateDraft}
                      onChange={(e) => setEventDateDraft(e.target.value)}
                      className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none [color-scheme:dark]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                      Age Policy
                    </label>
                    <select
                      value={eventAgeDraft}
                      onChange={(e) => setEventAgeDraft(e.target.value)}
                      className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                    >
                      <option value="All Ages">All Ages</option>
                      <option value="18+">18+</option>
                      <option value="21+">21+</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Event Poster + Visibility */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Event Flyer / Poster Image
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={eventFlyerDraft}
                      onChange={(e) => setEventFlyerDraft(e.target.value)}
                      placeholder="Paste image URL or upload..."
                      className="flex-1 bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-mono outline-none"
                    />
                    <input
                      ref={eventImageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e, setEventFlyerDraft)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => eventImageInputRef.current?.click()}
                      className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-amber-400 text-zinc-200 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-400" />
                      Upload
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setEventVisibleDraft((v) => !v)}
                  className={`py-2 px-3 rounded-lg border text-[10.5px] font-mono font-bold uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    eventVisibleDraft
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  }`}
                >
                  {eventVisibleDraft ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {eventVisibleDraft ? 'Listed Publicly' : 'Hidden Draft'}
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Event Description &amp; Box Office Notes
                </label>
                <textarea
                  rows={2}
                  value={eventDescDraft}
                  onChange={(e) => setEventDescDraft(e.target.value)}
                  placeholder="Doors time, will-call pickup instructions, merch table notes..."
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-sans outline-none resize-none"
                />
              </div>

              {/* Ticket Tiers, Pricing & Included Merch */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-black uppercase tracking-wider text-amber-300">
                    Ticket Tiers, Prices &amp; Included Merch ({eventTiersDraft.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddTierDraft}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-black uppercase cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Tier / Bundle
                  </button>
                </div>

                <div className="space-y-3">
                  {eventTiersDraft.map((tier) => {
                    const included = tier.includedMerch || [];
                    const customInput = customMerchDraftByTier[tier.id] || '';
                    return (
                      <div
                        key={tier.id}
                        className="bg-[#0d1017] border border-zinc-800 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-12 sm:col-span-5 space-y-1">
                            <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">
                              Tier / Bundle Name
                            </label>
                            <input
                              type="text"
                              required
                              value={tier.name}
                              onChange={(e) => handleUpdateTierDraft(tier.id, { name: e.target.value })}
                              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                            />
                          </div>
                          <div className="col-span-5 sm:col-span-3 space-y-1">
                            <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">
                              Price ({currencySymbol})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step={isZeroDecimal ? '1' : '0.01'}
                              value={tier.price}
                              onChange={(e) =>
                                handleUpdateTierDraft(tier.id, { price: parseFloat(e.target.value) || 0 })
                              }
                              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-mono font-bold outline-none"
                            />
                          </div>
                          <div className="col-span-5 sm:col-span-3 space-y-1">
                            <label className="text-[9.5px] font-mono uppercase text-zinc-400 block">
                              Capacity
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={tier.capacity}
                              onChange={(e) =>
                                handleUpdateTierDraft(tier.id, { capacity: parseInt(e.target.value, 10) || 1 })
                              }
                              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveTierDraft(tier.id)}
                              title="Remove tier"
                              className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          value={tier.details}
                          onChange={(e) => handleUpdateTierDraft(tier.id, { details: e.target.value })}
                          placeholder="Tier perks & will-call instructions..."
                          className="w-full bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-300 font-sans outline-none"
                        />

                        {/* Included Merch Picker */}
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[9.5px] font-mono font-bold uppercase text-zinc-400 flex items-center gap-1">
                            <Tag className="w-3 h-3 text-emerald-400" />
                            Included Merch / Bundle Items
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[...QUICK_INCLUDED_MERCH_PRESETS, ...promoterMerchNames]
                              .filter((v, idx, arr) => arr.indexOf(v) === idx)
                              .map((preset) => {
                                const active = included.some((m) => m.toLowerCase() === preset.toLowerCase());
                                return (
                                  <button
                                    key={`${tier.id}-preset-${preset}`}
                                    type="button"
                                    onClick={() => handleToggleTierMerch(tier.id, preset)}
                                    className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                        : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                                    }`}
                                  >
                                    {active ? '✓ ' : '+ '}
                                    {preset}
                                  </button>
                                );
                              })}
                          </div>

                          {/* Custom included merch entry */}
                          <div className="flex gap-1.5 pt-1">
                            <input
                              type="text"
                              value={customInput}
                              onChange={(e) =>
                                setCustomMerchDraftByTier((prev) => ({ ...prev, [tier.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && customInput.trim()) {
                                  e.preventDefault();
                                  handleToggleTierMerch(tier.id, customInput);
                                  setCustomMerchDraftByTier((prev) => ({ ...prev, [tier.id]: '' }));
                                }
                              }}
                              placeholder="Add custom included merch (e.g. Limited Cassette)..."
                              className="flex-1 bg-[#090a0f] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 font-mono outline-none focus:border-emerald-400"
                            />
                            <button
                              type="button"
                              disabled={!customInput.trim()}
                              onClick={() => {
                                handleToggleTierMerch(tier.id, customInput);
                                setCustomMerchDraftByTier((prev) => ({ ...prev, [tier.id]: '' }));
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-mono font-bold uppercase text-emerald-300 disabled:opacity-40 cursor-pointer"
                            >
                              Add
                            </button>
                          </div>

                          {included.length > 0 && (
                            <div className="text-[10px] font-mono text-emerald-300 pt-0.5">
                              Bundled: {included.join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingEventId(null)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-mono font-bold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-mono font-black uppercase cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingEvent ? 'Saving...' : 'Save Event Storefront'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PROMOTER MERCH / BUNDLE EDITOR MODAL */}
      {merchModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setMerchModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] bg-[#090a0f] border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 bg-[#0d1017] border-b border-zinc-800 shrink-0">
              <div>
                <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
                  {editingMerchId ? 'Edit Promoter Merch Item' : 'Add Merch or Event Bundle'}
                </div>
                <h3 className="text-sm font-black text-white">
                  {merchNameDraft || 'New Storefront Item'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMerchModalOpen(false)}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMerchItem} className="overflow-y-auto p-4 space-y-3.5">
              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Item Name *
                </label>
                <input
                  type="text"
                  required
                  value={merchNameDraft}
                  onChange={(e) => setMerchNameDraft(e.target.value)}
                  placeholder="e.g. Nexus Live Fest Heavyweight Tee"
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Category
                  </label>
                  <select
                    value={merchCategoryDraft}
                    onChange={(e) => setMerchCategoryDraft(e.target.value as PromoterMerchItem['category'])}
                    className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  >
                    <option value="apparel">Apparel</option>
                    <option value="poster">Poster / Print</option>
                    <option value="bundle">VIP Bundle</option>
                    <option value="accessory">Accessory</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Price ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step={isZeroDecimal ? '1' : '0.01'}
                    required
                    value={merchPriceDraft}
                    onChange={(e) => setMerchPriceDraft(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-amber-300 font-mono font-bold outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                    Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={merchStockDraft}
                    onChange={(e) => setMerchStockDraft(parseInt(e.target.value, 10) || 0)}
                    className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
              </div>

              {/* Linked Event */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Link to Specific Show (Optional)
                </label>
                <select
                  value={merchLinkedEventDraft}
                  onChange={(e) => setMerchLinkedEventDraft(e.target.value)}
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-mono outline-none"
                >
                  <option value="">General Promoter Merch (All Shows)</option>
                  {availableEvents.map((ev) => (
                    <option key={`link-ev-${ev.id}`} value={ev.id}>
                      {ev.date || 'TBA'} — {ev.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Sizes */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Available Sizes / Options
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {['One Size', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'].map((sz) => {
                    const active = merchSizesDraft.includes(sz);
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          setMerchSizesDraft((prev) =>
                            prev.includes(sz) ? prev.filter((x) => x !== sz) : [...prev, sz]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border cursor-pointer ${
                          active
                            ? 'bg-amber-400 text-black border-amber-300'
                            : 'bg-[#0d1017] border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Included Merch / Bundle Contents */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Included Items / Bundle Contents
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={merchIncludedInput}
                    onChange={(e) => setMerchIncludedInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && merchIncludedInput.trim()) {
                        e.preventDefault();
                        setMerchIncludedDraft((prev) => [...prev, merchIncludedInput.trim()]);
                        setMerchIncludedInput('');
                      }
                    }}
                    placeholder="e.g. GA Ticket, Screenprint Poster, Enamel Pin..."
                    className="flex-1 bg-[#0d1017] border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  />
                  <button
                    type="button"
                    disabled={!merchIncludedInput.trim()}
                    onClick={() => {
                      setMerchIncludedDraft((prev) => [...prev, merchIncludedInput.trim()]);
                      setMerchIncludedInput('');
                    }}
                    className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-emerald-300 text-[10px] font-mono font-bold uppercase disabled:opacity-40 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                {merchIncludedDraft.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {merchIncludedDraft.map((inc, idx) => (
                      <span
                        key={`inc-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-[10px] font-mono"
                      >
                        <span>{inc}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setMerchIncludedDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-emerald-300 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Image URL / Upload */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Product Image
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={merchImageDraft}
                    onChange={(e) => setMerchImageDraft(e.target.value)}
                    placeholder="Paste image URL or upload photo..."
                    className="flex-1 bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-mono outline-none"
                  />
                  <input
                    ref={merchImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleImageUpload(e, setMerchImageDraft)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => merchImageInputRef.current?.click()}
                    className="px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-amber-400 text-zinc-200 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5 text-amber-400" />
                    Upload
                  </button>
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="text-[10px] font-mono font-bold uppercase text-zinc-400 block">
                  Item Details &amp; Pickup / Shipping Notes
                </label>
                <textarea
                  rows={2}
                  value={merchDescDraft}
                  onChange={(e) => setMerchDescDraft(e.target.value)}
                  placeholder="Garment weight, print details, will-call pickup or shipping notes..."
                  className="w-full bg-[#0d1017] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-sans outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-800">
                <div className="flex items-center gap-2">
                  {editingMerchId && (
                    <button
                      type="button"
                      onClick={() => handleDeleteMerchItem(editingMerchId)}
                      className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-[10.5px] font-mono font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMerchActiveDraft((v) => !v)}
                    className={`px-3 py-2 rounded-xl border text-[10px] font-mono font-bold uppercase cursor-pointer ${
                      merchActiveDraft
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    {merchActiveDraft ? 'Active' : 'Hidden'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMerchModalOpen(false)}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-300 text-xs font-mono font-bold uppercase cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingMerch}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-mono font-black uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingMerch ? 'Saving...' : editingMerchId ? 'Save Item' : 'Publish Item'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* PROMOTER MERCHANDISE & POSTER PRINTERS MODAL */}
      {isPrintersModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Promoter Merchandise and Poster Printers"
          className="fixed inset-0 z-[130] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
          onClick={() => setIsPrintersModalOpen(false)}
        >
          <div
            className="w-full max-w-5xl h-[90vh] bg-[#070709] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center text-xs font-mono uppercase tracking-wider text-zinc-400">
                  Loading Print Suppliers Directory...
                </div>
              }
            >
              <MerchandisePrintersView
                variant="promoter"
                onBack={() => setIsPrintersModalOpen(false)}
                inventory={promoterPrinterInventory}
                tourRouteCities={promoterTourCities}
                userId={storefrontScopeId}
                triggerNotification={triggerNotification}
                addLog={() => {}}
              />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}
