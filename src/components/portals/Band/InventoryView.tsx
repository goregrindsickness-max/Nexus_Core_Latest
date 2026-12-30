import React, { useState, useMemo } from 'react';
import { 
  ArrowLeft, 
  MoreVertical, 
  Maximize2, 
  CheckSquare, 
  Search, 
  Grid, 
  List, 
  SlidersHorizontal, 
  Plus, 
  ChevronLeft, 
  TrendingUp, 
  AlertTriangle,
  AlertCircle,
  Star,
  Minus,
  Printer,
  Settings,
  Trash2,
  ExternalLink,
  Disc,
  Music,
  Download,
  Upload,
  RefreshCw,
  Lock,
  Link2,
  Unlink,
  Database,
  Check,
  ShoppingBag,
  Package
} from 'lucide-react';
import { InventoryItem, InventoryAudit, StagedDistroItem } from '../../../types';
import { getSupabase, sanitizeInventoryItemForDb, executeWithSchemaResilience, generateUUID, resolveInventoryImageUrl } from '../../../supabase';
import { motion, AnimatePresence } from 'motion/react';
import { useLocalePreferences, formatCurrency, getCurrencySymbol, isZeroDecimalCurrency, groupAmountsByCurrency, formatMultiCurrencyTotals, formatTimeWithPreference } from '../../../utils/localePreferences';
import { getItemPriceRange, resolveItemShippingClass } from '../../../services/shopCommerceService';

const computeInventoryStatus = (tableStock: number, lowThreshold?: number): 'Critical' | 'Warning' | 'Healthy' => {
  const low = Math.max(1, Number(lowThreshold) || 10);
  const warn = Math.max(low + 5, Math.round(low * 1.5));
  if (tableStock <= low) return 'Critical';
  if (tableStock <= warn) return 'Warning';
  return 'Healthy';
};

interface InventoryViewProps {
  inventory: InventoryItem[];
  setInventory: React.Dispatch<React.SetStateAction<InventoryItem[]>>;
  commitInventoryMutation?: (itemsData: InventoryItem | InventoryItem[]) => void;
  inventoryAudits?: InventoryAudit[];
  setInventoryAudits?: React.Dispatch<React.SetStateAction<InventoryAudit[]>>;
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId?: string;
  activeBand?: any;
  onAddNew?: () => void;
  onEditItem?: (item: InventoryItem) => void;
  onOpenTransferModal?: (itemId?: string) => void;
  onNavigateToPrinters?: (reorderItem?: InventoryItem) => void;
  onGoToPublicStore?: () => void;
  stagedDistroItems: StagedDistroItem[];
  setStagedDistroItems: React.Dispatch<React.SetStateAction<StagedDistroItem[]>>;
  activeClearanceLevel?: number;
  bandViewMode?: 'simple' | 'full';
}

export default function InventoryView({
  inventory,
  setInventory,
  commitInventoryMutation,
  inventoryAudits = [],
  setInventoryAudits,
  onBack,
  triggerNotification,
  addLog,
  activeBandId,
  activeBand,
  onAddNew,
  onEditItem,
  onOpenTransferModal,
  onNavigateToPrinters,
  onGoToPublicStore,
  stagedDistroItems = [],
  setStagedDistroItems,
  activeClearanceLevel = 5,
  bandViewMode = 'full',
}: InventoryViewProps) {
  const resolvedBandId = activeBandId || activeBand?.id;
  const { preferences: localePrefs } = useLocalePreferences(activeBand);
  const defaultCurrency = localePrefs.currency || 'USD';
  const currencySymbol = getCurrencySymbol(defaultCurrency);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list' | 'audit'>('grid');
  const [sortBy, setSortBy] = useState<'name-asc' | 'name-desc' | 'price-asc' | 'price-desc' | 'stock-asc' | 'stock-desc'>('name-asc');
  const [showFilters, setShowFilters] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'Healthy' | 'Warning' | 'Critical'>('all');

  const scopedAudits = useMemo(() => {
    if (!resolvedBandId) return inventoryAudits || [];
    return (inventoryAudits || []).filter(a => a?.band_id === resolvedBandId);
  }, [inventoryAudits, resolvedBandId]);

  const handleCopyToMerchShop = (item: InventoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const exists = (stagedDistroItems || []).some(
        (i: StagedDistroItem) => i.inventory_id === item.id && (!resolvedBandId || i.band_id === resolvedBandId)
      );
      if (exists) {
        triggerNotification(`⚠️ "${item?.name}" is already in the Public Merch storefront!`);
        return;
      }

      const priceRange = getItemPriceRange(item);
      const newItem: StagedDistroItem = {
        id: `distro_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        inventory_id: item.id,
        band_id: resolvedBandId || item.band_id,
        currency: item.currency || defaultCurrency,
        name: item?.name,
        original_item_type: item.item_type || 'Merch',
        storefront_price: priceRange.minPrice > 0 ? priceRange.minPrice : (item.price ?? 0),
        shipping_class: resolveItemShippingClass(item),
        ...(Array.isArray(item.variants) && item.variants.length > 0 ? { variants: item.variants } : {}),
        public_description: `Official tour merch variant: ${item?.name}. Premium tailored grade. Available for public order now!`,
        product_image_url: resolveInventoryImageUrl(item, ''),
        image_path: item.image_path || undefined,
        visibility_status: true
      };

      const updated = [newItem, ...stagedDistroItems];
      setStagedDistroItems(updated);
      triggerNotification(`🚀 Successfully copy-synced "${item?.name}" to the Public Merch Shop!`);
      if (addLog) addLog(`User copy-synced physical inventory node ${item.id} to public distro storefront.`);
    } catch (err) {
      console.warn("Local storage check or parsing failed:", err);
    }
  };

  // Inline "Add New Merch" form state

  const [showAddNewInline, setShowAddNewInline] = useState(false);
  const [newItemForm, setNewItemForm] = useState({
    name: '',
    item_type: 'Multiple',
    price: 15.0,
    table_stock: 0,
    van_stock: 100,
    border_color: '#3b82f6'
  });

  // Inline "Audit" state
  const [showAuditInline, setShowAuditInline] = useState(false);
  const [auditForm, setAuditForm] = useState({
    item_id: '',
    stock_type: 'table_stock' as 'table_stock' | 'van_stock',
    quantity_lost: 1,
    reason: 'misprint' as InventoryAudit['reason'],
    notes: ''
  });

  // Dynamic calculations using unified thresholds
  const stats = useMemo(() => {
    const totalValue = inventory.reduce((sum, item) => sum + ((item.table_stock || 0) + (item.van_stock || 0)) * (item.price || 0), 0);
    const valueByCurrency = groupAmountsByCurrency(
      inventory,
      (item) => ((item.table_stock || 0) + (item.van_stock || 0)) * (item.price || 0),
      (item) => item.currency || defaultCurrency
    );
    const lowStockCount = inventory.filter(item => computeInventoryStatus(item.table_stock || 0, item.low_threshold) === 'Warning').length;
    const criticalCount = inventory.filter(item => computeInventoryStatus(item.table_stock || 0, item.low_threshold) === 'Critical').length;
    const totalItemsCount = inventory.length;

    // Find top item based on total stock value or name
    let topItem = 'None';
    let maxVal = 0;
    inventory.forEach(item => {
      const val = ((item.table_stock || 0) + (item.van_stock || 0)) * (item.price || 0);
      if (val > maxVal) {
        maxVal = val;
        topItem = item?.name;
      }
    });

    return {
      totalValue,
      valueByCurrency,
      lowStockCount,
      criticalCount,
      totalItemsCount,
      topItem
    };
  }, [inventory, defaultCurrency]);

  // Handle stock step update atomically via commitInventoryMutation
  const handleStockStep = async (itemId: string, info: 'inc' | 'dec') => {
    const target = inventory.find(item => item.id === itemId);
    if (!target) return;

    const diff = info === 'inc' ? 1 : -1;
    const newTableStock = Math.max(0, (target.table_stock || 0) + diff);
    const newStatus = computeInventoryStatus(newTableStock, target.low_threshold);
    const updatedItem: InventoryItem = {
      ...target,
      table_stock: newTableStock,
      status: newStatus,
    };

    addLog(`Adjusted Table Stock of "${target?.name}" from ${target.table_stock} to ${newTableStock}. Status of item is now ${newStatus}.`);

    if (commitInventoryMutation) {
      commitInventoryMutation([updatedItem]);
      return;
    }

    setInventory(prev => prev.map(item => (item.id === itemId ? updatedItem : item)));
    const supabase = getSupabase();
    if (supabase) {
      try {
        const { error } = await supabase.from('inventory').update({
          table_stock: newTableStock,
          status: newStatus
        }).eq('id', itemId);
        if (error) throw error;
      } catch (e: any) {
        console.error('Failed to update stock in DB:', e);
        triggerNotification('Database connection error during stock update');
      }
    }
  };

  // Filter & Sort inventory
  const filteredAndSortedInventory = useMemo(() => {
    let result = [...inventory];

    // Query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(item => 
        item?.name.toLowerCase().includes(q) || 
        item.item_type.toLowerCase().includes(q)
      );
    }

    // Status filter (using unified threshold computation)
    if (statusFilter !== 'all') {
      result = result.filter(item => computeInventoryStatus(item.table_stock || 0, item.low_threshold) === statusFilter);
    }

    // Sorting
    result.sort((a, b) => {
      switch (sortBy) {
        case 'name-asc':
          return a.name.localeCompare(b.name);
        case 'name-desc':
          return b.name.localeCompare(a.name);
        case 'price-asc':
          return a.price - b.price;
        case 'price-desc':
          return b.price - a.price;
        case 'stock-asc':
          return a.table_stock - b.table_stock;
        case 'stock-desc':
          return b.table_stock - a.table_stock;
        default:
          return 0;
      }
    });

    return result;
  }, [inventory, searchQuery, sortBy, statusFilter]);

  // Add item action
  const handleCreateNewItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemForm.name.trim()) {
      triggerNotification('Please provide a valid merchandise name');
      return;
    }

    const initialTableStock = Math.max(0, Number(newItemForm.table_stock) || 0);
    const initialVanStock = Math.max(0, Number(newItemForm.van_stock) || 0);
    const defaultThreshold = 10;

    const brandNew: InventoryItem = {
      id: generateUUID(),
      name: newItemForm.name,
      item_type: newItemForm.item_type,
      price: Math.max(0, Number(newItemForm.price) || 0),
      currency: defaultCurrency,
      table_stock: initialTableStock,
      van_stock: initialVanStock,
      low_threshold: defaultThreshold,
      status: computeInventoryStatus(initialTableStock, defaultThreshold),
      border_color: newItemForm.border_color,
      image_url: '',
      band_id: resolvedBandId
    };

    addLog(`Added brand new merchandise asset to catalog: ${brandNew.name} (${formatCurrency(brandNew.price, defaultCurrency)})`);

    if (commitInventoryMutation) {
      commitInventoryMutation([brandNew]);
    } else {
      setInventory(prev => [...prev, brandNew]);
      const supabase = getSupabase();
      if (supabase) {
        (async () => {
          try {
            const dbItem = sanitizeInventoryItemForDb(brandNew);
            const { error } = await executeWithSchemaResilience(async (payload) => {
              return await supabase.from('inventory').insert([payload]);
            }, dbItem);
            if (error) {
              console.error("Insertion error:", error);
              triggerNotification('Warning: Database connection issue. Item saved locally.');
            }
          } catch (err) {
            console.error(err);
          }
        })();
      }
    }

    triggerNotification(`Created merchandise: ${brandNew.name}`);
    setShowAddNewInline(false);
    setNewItemForm({
      name: '',
      item_type: 'Multiple',
      price: 15.0,
      table_stock: 0,
      van_stock: 100,
      border_color: '#3b82f6'
    });
  };

  const handlePerformAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auditForm.item_id) {
      triggerNotification('Please select an item to audit.');
      return;
    }
    if (auditForm.quantity_lost <= 0) {
      triggerNotification('Quantity must be greater than zero.');
      return;
    }

    const itemToUpdate = inventory.find(
      i => i.id === auditForm.item_id && (!resolvedBandId || i.band_id === resolvedBandId)
    );
    if (!itemToUpdate) {
      triggerNotification('Selected item is not in the active band catalog.');
      return;
    }

    if (auditForm.stock_type === 'table_stock' && itemToUpdate.table_stock < auditForm.quantity_lost) {
      triggerNotification('Cannot deduct more than available table stock.');
      return;
    }
    if (auditForm.stock_type === 'van_stock' && itemToUpdate.van_stock < auditForm.quantity_lost) {
      triggerNotification('Cannot deduct more than available van stock.');
      return;
    }

    const newTable = auditForm.stock_type === 'table_stock' ? itemToUpdate.table_stock - auditForm.quantity_lost : itemToUpdate.table_stock;
    const newVan = auditForm.stock_type === 'van_stock' ? itemToUpdate.van_stock - auditForm.quantity_lost : itemToUpdate.van_stock;
    const newStatus = computeInventoryStatus(newTable, itemToUpdate.low_threshold);

    // Keep variants array synchronized when stock is deducted via audit
    let updatedVariants = itemToUpdate.variants;
    if (Array.isArray(itemToUpdate.variants) && itemToUpdate.variants.length > 0) {
      let remainingToDeduct = auditForm.quantity_lost;
      updatedVariants = itemToUpdate.variants.map((v: any) => {
        if (remainingToDeduct <= 0) return v;
        if (auditForm.stock_type === 'table_stock') {
          const curT = Math.max(0, Number(v.table_stock ?? 0) || 0);
          const take = Math.min(curT, remainingToDeduct);
          remainingToDeduct -= take;
          return { ...v, table_stock: curT - take };
        } else {
          const curV = Math.max(0, Number(v.van_stock ?? v.stock ?? 0) || 0);
          const take = Math.min(curV, remainingToDeduct);
          remainingToDeduct -= take;
          const nextV = curV - take;
          return { ...v, van_stock: nextV, stock: String(nextV) };
        }
      });
    }

    const updatedItem: InventoryItem = {
      ...itemToUpdate,
      table_stock: newTable,
      van_stock: newVan,
      status: newStatus,
      variants: updatedVariants,
    };

    const newAudit: InventoryAudit = {
      id: generateUUID(),
      created_at: new Date().toISOString(),
      item_id: itemToUpdate.id,
      item_name: itemToUpdate.name,
      quantity_change: -Math.abs(auditForm.quantity_lost),
      reason: auditForm.reason,
      notes: auditForm.notes,
      band_id: resolvedBandId || itemToUpdate.band_id
    };

    if (setInventoryAudits) {
      setInventoryAudits(prev => [newAudit, ...prev]);
    }

    if (commitInventoryMutation) {
      commitInventoryMutation([updatedItem]);
    } else {
      setInventory(prev => prev.map(item => (item.id === itemToUpdate.id ? updatedItem : item)));
      const supabase = getSupabase();
      if (supabase) {
        (async () => {
          try {
            await supabase.from('inventory').update({
              table_stock: newTable,
              van_stock: newVan,
              status: newStatus,
              variants: updatedVariants
            }).eq('id', itemToUpdate.id);
          } catch (err) {
            console.error("Audit inventory update error:", err);
          }
        })();
      }
    }

    const supabase = getSupabase();
    if (supabase) {
      (async () => {
        try {
          const { error: auditErr } = await executeWithSchemaResilience(
            async (payload) => supabase.from('inventory_audits').insert([payload]),
            newAudit
          );
          if (auditErr) {
            console.error("Audit write DB error:", auditErr);
            triggerNotification('Warning: Database connection issue. Audit saved locally.');
          }
        } catch (err) {
          console.error("Audit write DB error:", err);
          triggerNotification('Warning: Database connection issue. Audit saved locally.');
        }
      })();
    }

    addLog(`Audit Logged: Reduced ${itemToUpdate.name} by ${auditForm.quantity_lost} (${auditForm.reason}).`);
    triggerNotification('Inventory audit recorded successfully.');
    setShowAuditInline(false);
    setAuditForm(prev => ({ ...prev, quantity_lost: 1, notes: '' }));
  };

  return (
    <div className="w-full flex flex-col text-[#f3f4f6] relative z-10">
      
      {/* COMPACT MOBILE-FRIENDLY HEADER */}
      <div className="relative border-b border-[#1b1e25] px-4 py-3 flex flex-col items-center justify-center text-center bg-[#0c0e12]/90 backdrop-blur-md sticky top-0 z-40 gap-1">
        <h1 
          className="text-xl sm:text-3xl font-display font-black tracking-wider text-white uppercase text-center leading-tight"
          style={{
            textShadow: '0 0 12px rgba(139, 92, 246, 0.4), 0 0 25px rgba(109, 40, 217, 0.3)',
          }}
        >
          Inventory Manager
        </h1>
        {bandViewMode === 'full' && (
          <p className="text-[11px] text-zinc-400 font-mono tracking-wide text-center">
            Van-to-table stock, size matrices &amp; storefront sync
          </p>
        )}
      </div>

      {/* STATS TILES ROW - RESPONSIVE GRID (NO CLIPPING ON NARROW MOBILE) */}
      <div className="w-full">
        <div className="px-4 sm:px-5 py-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
          {/* TOTAL VALUE STAT CARD */}
          <div className="bg-[#121c16]/70 border border-[#00d195]/30 rounded-xl p-3 flex flex-col justify-between relative group hover:border-[#00d195]/60 transition-all min-w-0">
            <div>
              <span className="text-[9.5px] sm:text-[10px] font-mono text-emerald-400 font-bold uppercase tracking-widest flex items-center gap-1 whitespace-nowrap">
                <span className="text-emerald-400 text-xs font-bold">{currencySymbol}</span> TOTAL VALUE
              </span>
              <div className="flex items-baseline mt-1 gap-2">
                <span className="text-[18px] sm:text-[20px] font-bold font-display text-white tracking-tight break-words">
                  {Object.keys(stats.valueByCurrency).length > 0
                    ? formatMultiCurrencyTotals(stats.valueByCurrency)
                    : formatCurrency(0, defaultCurrency, { maximumFractionDigits: 0 })}
                </span>
              </div>
            </div>
            <span className="text-[9px] text-emerald-400/75 font-mono mt-2 block truncate">
              {stats.totalItemsCount > 0 ? 'Van + Table retail value' : 'No active stock'}
            </span>
          </div>

          {/* LOW STOCK CARD */}
          <div 
            onClick={() => setStatusFilter(statusFilter === 'Warning' ? 'all' : 'Warning')}
            className={`cursor-pointer hover:scale-[1.02] active:scale-95 bg-[#241c0e]/70 rounded-xl p-3 flex flex-col justify-between relative transition-all min-w-0 border ${
              statusFilter === 'Warning' 
                ? 'border-amber-400 ring-4 ring-amber-400/20 shadow-[0_0_20px_rgba(245,158,11,0.35)] font-bold' 
                : 'border-amber-600/30 hover:border-amber-500/60'
            }`}
          >
            <div>
              <span className="text-[9.5px] sm:text-[10px] font-mono text-amber-500 font-bold uppercase tracking-widest flex items-center gap-1 whitespace-nowrap">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" /> LOW STOCK
              </span>
              <div className="flex items-baseline mt-1 whitespace-nowrap">
                <span className="text-[20px] sm:text-[22px] font-bold font-display text-white tracking-tight whitespace-nowrap">
                  {stats.lowStockCount}
                </span>
              </div>
            </div>
            <span className="text-[9px] text-amber-400 font-mono mt-2 block truncate">
              {stats.lowStockCount} items need reorder {statusFilter === 'Warning' ? '• ACTIVE' : ''}
            </span>
          </div>

          {/* CRITICAL CARD */}
          <div 
            onClick={() => setStatusFilter(statusFilter === 'Critical' ? 'all' : 'Critical')}
            className={`cursor-pointer hover:scale-[1.02] active:scale-95 bg-[#2a1315]/70 rounded-xl p-3 flex flex-col justify-between relative transition-all min-w-0 border ${
              statusFilter === 'Critical' 
                ? 'border-red-500 ring-4 ring-red-500/20 shadow-[0_0_20px_rgba(239,68,68,0.35)] font-bold' 
                : 'border-red-600/30 hover:border-red-500/60'
            }`}
          >
            <div>
              <span className="text-[9.5px] sm:text-[10px] font-mono text-red-400 font-bold uppercase tracking-widest flex items-center gap-1 whitespace-nowrap">
                <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" /> CRITICAL
              </span>
              <div className="flex items-baseline mt-1 whitespace-nowrap">
                <span className="text-[20px] sm:text-[22px] font-bold font-display text-white tracking-tight whitespace-nowrap">
                  {stats.criticalCount}
                </span>
              </div>
            </div>
            <span className="text-[9px] text-red-400 font-mono mt-2 block truncate">
              {stats.criticalCount} items urgent {statusFilter === 'Critical' ? '• ACTIVE' : ''}
            </span>
          </div>

          {/* TOTAL ITEMS CARD */}
          <div className="bg-[#13161d]/70 border border-zinc-800 rounded-xl p-3 flex flex-col justify-between hover:border-zinc-700 transition-all min-w-0">
            <div>
              <span className="text-[9.5px] sm:text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-widest flex items-center gap-1 whitespace-nowrap">
                <Star className="w-3.5 h-3.5 text-zinc-400 shrink-0" /> TOTAL ITEMS
              </span>
              <div className="flex items-baseline mt-1 whitespace-nowrap">
                <span className="text-[20px] sm:text-[22px] font-bold font-display text-white tracking-tight whitespace-nowrap">
                  {stats.totalItemsCount}
                </span>
              </div>
            </div>
            <span className="text-[9px] text-zinc-400 font-mono mt-2 truncate block" title={stats.topItem}>
              Top: {stats.topItem.substring(0, 15)}{stats.topItem.length > 15 ? '...' : ''}
            </span>
          </div>
        </div>
      </div>

      {/* SEARCH MERCHANDISE INPUT FIELD */}
      <div className="px-5 py-2">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input 
            type="text" 
            placeholder="Search Merchandise..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#13161d] border-2 border-[#252830] focus:border-[#00ffcc]/80 rounded-xl py-2.5 pl-10 pr-4 text-sm text-white focus:outline-none placeholder-zinc-500 font-mono transition-all"
          />
        </div>
      </div>

      {/* FILTER VIEW CONTROLS & GRID DROPDOWN */}
      <div className="px-5 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* List and Grid view toggler buttons */}
          <button 
            type="button" 
            onClick={() => setViewMode('list')}
            className={`p-2 rounded-lg border transition-all ${
              viewMode === 'list' 
                ? 'bg-[#00ffcc] text-black border-[#00ffcc]' 
                : 'bg-[#13161d] border-[#252830] text-zinc-400 hover:text-white'
            }`}
            title="List view"
          >
            <List className="w-4 h-4" />
          </button>
          
          <button 
            type="button" 
            onClick={() => setViewMode('grid')}
            className={`p-2 rounded-lg border transition-all ${
              viewMode === 'grid' 
                ? 'bg-[#00ffcc] text-black border-[#00ffcc]' 
                : 'bg-[#13161d] border-[#252830] text-zinc-400 hover:text-white'
            }`}
            title="Grid view"
          >
            <Grid className="w-4 h-4" />
          </button>

          <button 
            type="button" 
            onClick={() => setViewMode('audit')}
            className={`p-2 rounded-lg border transition-all ${
              viewMode === 'audit' 
                ? 'bg-[#00ffcc] text-black border-[#00ffcc]' 
                : 'bg-[#13161d] border-[#252830] text-zinc-400 hover:text-white'
            }`}
            title="Audit Log"
          >
            <AlertTriangle className="w-4 h-4" />
          </button>

          {/* Filter toggle button */}
          <button 
            type="button"
            onClick={() => setShowFilters(!showFilters)}
            className={`p-2 rounded-lg border flex items-center justify-center transition-all ${
              showFilters || statusFilter !== 'all'
                ? 'bg-teal-500/10 border-teal-500 text-teal-400' 
                : 'bg-[#13161d] border-[#252830] text-zinc-400 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Sort Select matching modern dropdown visuals */}
        <div className="relative flex-1 max-w-[140px]">
          <select 
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="w-full bg-[#181a21]/90 border border-zinc-700/80 rounded px-2.5 py-1 text-xs font-mono font-bold text-zinc-300 focus:outline-none cursor-pointer appearance-none text-center block"
          >
            <option value="name-asc">Name (A-Z)</option>
            <option value="name-desc">Name (Z-A)</option>
            <option value="price-asc">Price: Low-High</option>
            <option value="price-desc">Price: High-Low</option>
            <option value="stock-asc">Stock: Low-High</option>
            <option value="stock-desc">Stock: High-Low</option>
          </select>
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] pointer-events-none text-zinc-500">▼</span>
        </div>
      </div>

      {/* FILTER BUTTON DRAWER ITEMS COLLAPSIBLE */}
      <AnimatePresence>
        {showFilters && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-5 overflow-hidden"
          >
            <div className="bg-[#13161d] border border-[#252830] rounded-xl p-3 flex flex-wrap gap-1.5 items-center mt-2">
              <span className="text-xs font-mono text-zinc-400 block mr-2 w-full mb-1">Filter by Health:</span>
              {(['all', 'Healthy', 'Warning', 'Critical'] as const).map((status, idx) => (
                <button
                  key={`${status}-${idx}`}
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1 rounded text-[10px] font-mono font-bold uppercase transition-all ${
                    statusFilter === status 
                      ? 'bg-teal-400 text-black' 
                      : 'bg-[#181d26] text-zinc-400 border border-zinc-800'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CORE CONTROL ACTION BUTTONS: COMPACT 2x2 PRIMARY GRID + REORDER PILL */}
      <div className="px-4 sm:px-5 py-2.5 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button 
            type="button"
            onClick={() => {
              if (onAddNew) onAddNew();
              else {
                setShowAddNewInline(!showAddNewInline);
                setShowAuditInline(false);
              }
            }}
            className="w-full bg-[#00ffd2]/10 border border-[#00ffd2]/30 hover:bg-[#00ffd2]/20 hover:border-[#00ffd2]/60 hover:shadow-[0_0_18px_rgba(0,253,210,0.2)] active:scale-95 transition-all text-[#00ffd2] font-semibold rounded-xl py-2.5 px-3 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="text-[11px] uppercase tracking-wider font-bold truncate">Add Item</span>
          </button>

          {bandViewMode === 'full' && (
            <button 
              type="button"
              onClick={() => {
                if (onOpenTransferModal) {
                  onOpenTransferModal();
                }
              }}
              className="w-full bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/60 active:scale-95 transition-all font-semibold rounded-xl py-2.5 px-3 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <TrendingUp className="w-4 h-4 shrink-0" />
              <span className="text-[11px] uppercase tracking-wider font-bold truncate">Van Transfer</span>
            </button>
          )}

          {bandViewMode === 'full' && (
            <button 
              type="button"
              onClick={() => { setShowAuditInline(!showAuditInline); setShowAddNewInline(false); }}
              className="w-full bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 hover:border-red-500/50 active:scale-95 transition-all font-semibold rounded-xl py-2.5 px-3 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="text-[11px] uppercase tracking-wider font-bold truncate">Stock Audit</span>
            </button>
          )}

          <button 
            type="button"
            onClick={() => {
              if (onGoToPublicStore) {
                onGoToPublicStore();
              }
            }}
            className="w-full bg-purple-500/10 border border-purple-500/30 text-purple-300 hover:bg-purple-500/20 hover:border-purple-500/50 active:scale-95 transition-all font-semibold rounded-xl py-2.5 px-3 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 text-purple-400 shrink-0" />
            <span className="text-[11px] uppercase tracking-wider font-bold truncate">Public Storefront</span>
          </button>
        </div>

        {bandViewMode === 'full' && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (onNavigateToPrinters) {
                  onNavigateToPrinters();
                } else {
                  triggerNotification('Open Print Suppliers from the Merch hub to manage production partners.');
                }
              }}
              className="w-full sm:w-auto bg-[#111116] border border-[#39ff14]/35 text-[#39ff14] hover:bg-[#39ff14]/10 hover:border-[#39ff14]/60 active:scale-95 transition-colors font-semibold rounded-xl py-2 px-4 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[10.5px] uppercase tracking-wider font-mono font-bold">Reorder / Print Suppliers</span>
            </button>
          </div>
        )}
      </div>

      {/* INLINE ACTION PANEL: ADD NEW MERCHANDISE */}
      <AnimatePresence>
        {showAddNewInline && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-5 overflow-hidden"
          >
            <form onSubmit={handleCreateNewItemSubmit} className="bg-[#181d26] border border-teal-500/20 rounded-2xl p-4 mt-2 mb-4 space-y-3.5">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="text-xs font-mono font-bold text-teal-400 uppercase tracking-widest">Create New Merchandise</span>
                <button type="button" onClick={() => setShowAddNewInline(false)} className="text-xs text-zinc-500 hover:text-white">✕</button>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Product Title</label>
                <input 
                  type="text" 
                  value={newItemForm.name}
                  onChange={(e) => setNewItemForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Acts of Sadistic Cruelty CD" 
                  className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-teal-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Category type</label>
                  <select 
                    value={newItemForm.item_type} 
                    onChange={(e) => setNewItemForm(prev => ({ ...prev, item_type: e.target.value }))}
                    className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none"
                  >
                    <option value="CD">CD</option>
                    <option value="Multiple">Multiple (T-shirt)</option>
                    <option value="One Size">One Size</option>
                    <option value="Wall Flag">Wall Flag</option>
                    <option value="Sticker">Sticker</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Selling Price ({currencySymbol})</label>
                  <input 
                    type="number" 
                    step={isZeroDecimalCurrency(defaultCurrency) ? '1' : '0.01'}
                    min="0"
                    value={newItemForm.price}
                    onChange={(e) => setNewItemForm(prev => ({ ...prev, price: parseFloat(e.target.value) || 0 }))}
                    className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Table Stock</label>
                  <input 
                    type="number" 
                    value={0}
                    disabled
                    className="w-full bg-[#13161d]/50 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-500 focus:outline-none cursor-not-allowed font-mono"
                  />
                  <span className="text-[9px] text-zinc-500 font-mono italic block mt-0.5">*Starts empty. Move via Van Transfer prior to show.</span>
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Van Stock (Initial Quantity)</label>
                  <input 
                    type="number" 
                    value={newItemForm.van_stock}
                    onChange={(e) => setNewItemForm(prev => ({ ...prev, van_stock: parseInt(e.target.value, 10) || 0 }))}
                    className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Border Tint Accent</label>
                <div className="flex gap-2.5 pt-1">
                  {['#a855f7', '#3b82f6', '#eab308', '#10b981', '#ef4444'].map((c, cIdx) => (
                    <button
                      key={`${c}-${cIdx}`}
                      type="button"
                      onClick={() => setNewItemForm(prev => ({ ...prev, border_color: c }))}
                      className={`w-6 h-6 rounded-full border-2 transition-all ${
                        newItemForm.border_color === c ? 'border-white scale-110 shadow-lg' : 'border-black/50'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <button 
                type="submit"
                className="w-full bg-teal-400 text-black py-2 rounded-lg font-bold text-xs uppercase tracking-wide hover:bg-teal-300 transition-colors"
              >
                Create Product Row
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* INLINE ACTION PANEL: AUDIT */}
      <AnimatePresence>
        {showAuditInline && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-5 overflow-hidden"
          >
            <form onSubmit={handlePerformAudit} className="bg-[#1f1515] border border-red-600/30 rounded-2xl p-4 mt-2 mb-4 space-y-3.5">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="text-xs font-mono font-bold text-red-400 uppercase tracking-widest flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" /> Log Discrepancy
                </span>
                <button type="button" onClick={() => setShowAuditInline(false)} className="text-xs text-zinc-500 hover:text-white">✕</button>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Select Item</label>
                <select 
                  value={auditForm.item_id}
                  onChange={(e) => setAuditForm(prev => ({ ...prev, item_id: e.target.value }))}
                  className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-red-400"
                >
                  <option value="">-- Choose Merchandise --</option>
                  {inventory.map((item, idx) => (
                    <option key={`${item.id}-${idx}`} value={item.id}>{item?.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Stock Location</label>
                  <select 
                    value={auditForm.stock_type}
                    onChange={(e) => setAuditForm(prev => ({ ...prev, stock_type: e.target.value as any }))}
                    className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-red-400"
                  >
                    <option value="table_stock">Table Stock</option>
                    <option value="van_stock">Van Stock</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Qty Reduced By</label>
                  <input 
                    type="number"
                    min="1"
                    value={auditForm.quantity_lost}
                    onChange={(e) => setAuditForm(prev => ({ ...prev, quantity_lost: parseInt(e.target.value, 10) || 1 }))}
                    className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-red-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Reason</label>
                <select 
                  value={auditForm.reason}
                  onChange={(e) => setAuditForm(prev => ({ ...prev, reason: e.target.value as any }))}
                  className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-red-400"
                >
                  <option value="misprint">Misprint / Defective</option>
                  <option value="damaged">Damaged in Transit</option>
                  <option value="giveaway">Promo / Giveaway</option>
                  <option value="trade">Band Trade</option>
                  <option value="lost">Lost / Stolen</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-zinc-400 uppercase tracking-wider mb-1">Optional Notes</label>
                <input 
                  type="text"
                  placeholder="e.g. Gave to sound guy"
                  value={auditForm.notes}
                  onChange={(e) => setAuditForm(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full bg-[#13161d] border border-zinc-700 rounded-lg p-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-red-400"
                />
              </div>

              <button 
                type="submit"
                className="w-full bg-red-500 text-white py-2 rounded-lg font-bold text-xs uppercase tracking-wide hover:bg-red-400 transition-colors shadow-[0_0_15px_rgba(239,68,68,0.3)]"
              >
                Confirm Inventory Reduction
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PRIMARY GRID / LIST CONTAINER */}
      <div className="px-5 pb-12 mt-2">
        {viewMode === 'audit' ? (
          <div className="space-y-2">
            {scopedAudits.length === 0 ? (
              <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/10 flex flex-col items-center justify-center space-y-2">
                <AlertTriangle className="w-8 h-8 text-zinc-600" />
                <p className="text-zinc-500 font-mono text-[11px] uppercase tracking-wider">No audits logged yet</p>
              </div>
            ) : (
              scopedAudits.map((audit, idx) => (
                <div key={`${audit.id}-${idx}`} className="bg-[#1f1515] border border-red-500/20 rounded-xl p-3 flex flex-col gap-2 relative">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-white max-w-[60%] truncate">{audit.item_name}</span>
                    <span className="text-[10px] bg-red-500 text-white font-mono font-bold px-1.5 py-0.5 rounded shadow">
                      {audit.quantity_change > 0 ? `+${audit.quantity_change}` : audit.quantity_change}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-zinc-400 capitalize bg-black/40 px-1.5 py-0.5 rounded border border-zinc-800">
                      Reason: {audit.reason}
                    </span>
                    <span className="text-[9px] font-mono text-zinc-600">
                      {new Date(audit.created_at).toLocaleDateString()} {formatTimeWithPreference(new Date(audit.created_at), localePrefs.timeFormat)}
                    </span>
                  </div>
                  {audit.notes && (
                    <p className="text-[10px] text-zinc-500 font-mono bg-black/20 p-1.5 rounded mt-0.5">
                      "{audit.notes}"
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        ) : filteredAndSortedInventory.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/10 flex flex-col items-center justify-center space-y-2">
            <span className="text-2xl">📦</span>
            <p className="text-zinc-400 font-mono text-xs">No merchandise matches your current view filters.</p>
            <p className="text-zinc-500 font-sans text-[11px] max-w-xs">
              Items added here automatically populate your live POS &amp; Public Storefront.
            </p>
          </div>
        ) : viewMode === 'grid' ? (
          
          /* GRID VIEW - BENTO DOUBLE-BORDERED PANEL ARTWORKS */
          <div className="grid grid-cols-2 gap-3.5">
            {filteredAndSortedInventory.map((item, idx) => {
              const effectiveStatus = computeInventoryStatus(item.table_stock || 0, item.low_threshold);
              let healthStateColor = 'bg-emerald-400';
              if (effectiveStatus === 'Warning') healthStateColor = 'bg-amber-400 animate-pulse';
              if (effectiveStatus === 'Critical') healthStateColor = 'bg-red-400 animate-pulse';

              const resolvedImg = resolveInventoryImageUrl(item, '');
              const colorTint = item.border_color || '#3b82f6';
              const isWarningActive = statusFilter === 'Warning' && effectiveStatus === 'Warning';
              const isCriticalActive = statusFilter === 'Critical' && effectiveStatus === 'Critical';
              const isHighlighted = isWarningActive || isCriticalActive;

              return (
                <div 
                  key={`${item.id}-${idx}`} 
                  onClick={() => onEditItem?.(item)}
                  className={`bg-[#0b0c0f] rounded-2xl relative overflow-hidden transition-all duration-300 group hover:-translate-y-1 hover:shadow-2xl flex flex-col justify-between cursor-pointer ${
                    isHighlighted ? 'ring-2 ring-offset-2 ring-offset-black animate-pulse' : ''
                  }`}
                  style={{ 
                    border: isHighlighted
                      ? `2px solid ${effectiveStatus === 'Warning' ? '#f59e0b' : '#ef4444'}`
                      : `1.5px solid ${colorTint}44`,
                    boxShadow: isHighlighted
                      ? `0 0 25px ${effectiveStatus === 'Warning' ? 'rgba(245,158,11,0.5)' : 'rgba(239,68,68,0.5)'}`
                      : `0 4px 20px -5px ${colorTint}15`,
                    borderColor: isHighlighted
                      ? (effectiveStatus === 'Warning' ? '#f59e0b' : '#ef4444')
                      : undefined
                  }}
                >
                  {/* Subtle neon drop line */}
                  <div 
                    className="absolute top-0 inset-x-0 h-1 pointer-events-none" 
                    style={{ backgroundColor: isHighlighted ? (effectiveStatus === 'Warning' ? '#f59e0b' : '#ef4444') : colorTint }}
                  />

                  {/* Artwork / Image block */}
                  <div className="w-full h-32 relative bg-zinc-900 overflow-hidden select-none">
                    {resolvedImg ? (
                      <img 
                        src={resolvedImg} 
                        alt={item?.name} 
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-zinc-950 text-zinc-700">
                        <Package className="w-8 h-8" />
                      </div>
                    )}
                    
                    {/* Gradient shading */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />

                    {/* Active Health dot indicator upper right */}
                    <span className={`absolute top-2 right-2 flex h-2.5 w-2.5 rounded-full ring-2 ring-black ${healthStateColor}`} />

                    {/* Price tag in turquoise text layered in the grid */}
                    {(() => {
                      const pr = getItemPriceRange(item);
                      const cur = item.currency || defaultCurrency;
                      return (
                        <span className="absolute bottom-2 left-2 text-md font-sans font-black text-[#00ffcc] tracking-tight bg-black/60 px-1.5 py-0.5 rounded backdrop-blur-xs tabular-nums">
                          {pr.hasRange
                            ? `${formatCurrency(pr.minPrice, cur)} – ${formatCurrency(pr.maxPrice, cur)}`
                            : formatCurrency(pr.minPrice || item.price || 0, cur)}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Detail Body */}
                  <div className="p-3 flex-1 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-semibold text-white leading-tight font-sans tracking-tight min-h-[32px] line-clamp-2">
                        {item?.name}
                        {item.is_synced === false ? (
                          <span className="ml-1.5 inline-block text-[8px] bg-amber-500 text-black px-1 py-0.5 rounded-sm uppercase font-mono tracking-widest font-black leading-none drop-shadow-md align-middle">[ ▰ OFFLINE CACHED ]</span>
                        ) : item.is_synced === true ? (
                          <span className="ml-1.5 inline-block text-[8px] bg-[#00ffcc] text-black px-1 py-0.5 rounded-sm uppercase font-mono tracking-widest font-black leading-none drop-shadow-md align-middle shadow-[0_0_10px_rgba(0,255,204,0.3)]">[ ✓ SYNCED ]</span>
                        ) : null}
                      </h4>
                      <p className="text-[10px] font-mono text-zinc-500 mt-0.5 uppercase tracking-wider">{item.item_type}</p>
                    </div>

                    <div className="flex items-center justify-between mt-3 bg-zinc-950/40 p-2 rounded-lg border border-zinc-900/60">
                      <span className="text-[10px] text-zinc-500 font-mono text-left block">
                        Table Stock: <span className="text-white font-bold">{item.table_stock}</span> <br/>
                        Van Stock: <span className="text-zinc-300 font-bold">{item.van_stock}</span>
                      </span>
                    </div>

                    <div className="space-y-1.5 mt-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTransferModal?.(item.id);
                        }}
                        className="w-full py-1.5 px-2 bg-orange-600 hover:bg-orange-500 text-white text-[9px] font-mono font-black uppercase rounded-lg transition-all text-center block cursor-pointer select-none"
                      >
                        Add item to merch table
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleCopyToMerchShop(item, e)}
                        className="w-full py-1.5 px-2 bg-zinc-900/80 hover:bg-[#39ff14]/10 border border-zinc-850 hover:border-[#39ff14]/30 text-[#39ff14] text-[8.5px] font-mono font-black uppercase rounded-lg transition-all text-center block cursor-pointer select-none"
                      >
                        🚀 Copy to Merch Shop
                      </button>

                      {(effectiveStatus === 'Critical' || effectiveStatus === 'Warning') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onNavigateToPrinters) {
                              onNavigateToPrinters(item);
                            } else {
                              triggerNotification('Open Print Suppliers from the Merch hub to restock.');
                            }
                          }}
                          className={`w-full py-1.5 px-2 bg-[#111116] hover:bg-[#39ff14]/10 border text-[8.5px] font-mono font-bold uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer select-none ${
                            effectiveStatus === 'Critical'
                              ? 'border-red-500/45 text-red-300 hover:border-[#39ff14]/60 hover:text-[#39ff14]'
                              : 'border-amber-500/45 text-amber-300 hover:border-[#39ff14]/60 hover:text-[#39ff14]'
                          }`}
                        >
                          <Printer className="w-3 h-3 shrink-0" />
                          <span>Find Printer / Reorder</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );   })}
          </div>
        ) : (
          /* LIST VIEW - DETAILED COMPACT ROWS (STACKS CLEANLY ON NARROW MOBILE) */
          <div className="space-y-2">
            {filteredAndSortedInventory.map((item, idx) => {
              const effectiveStatus = computeInventoryStatus(item.table_stock || 0, item.low_threshold);
              let healthBadgeStyle = 'border-emerald-500/30 text-emerald-400 bg-emerald-500/5';
              if (effectiveStatus === 'Warning') healthBadgeStyle = 'border-amber-500/30 text-amber-400 bg-amber-500/5';
              if (effectiveStatus === 'Critical') healthBadgeStyle = 'border-red-500/30 text-red-400 bg-red-500/5';

              const resolvedImg = resolveInventoryImageUrl(item, '');
              const isWarningActive = statusFilter === 'Warning' && effectiveStatus === 'Warning';
              const isCriticalActive = statusFilter === 'Critical' && effectiveStatus === 'Critical';
              const isHighlighted = isWarningActive || isCriticalActive;

              return (
                <div 
                  key={`${item.id}-${idx}`}
                  onClick={() => onEditItem?.(item)}
                  className={`bg-[#13161d] border rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all cursor-pointer ${
                    isHighlighted 
                    ? 'ring-2 ring-offset-2 ring-offset-black animate-pulse' 
                    : 'border-[#252830] hover:border-zinc-700/80'
                  }`}
                  style={{
                    borderColor: isHighlighted
                      ? (effectiveStatus === 'Warning' ? '#f59e0b' : '#ef4444')
                      : undefined,
                    boxShadow: isHighlighted
                      ? `0 0 20px ${effectiveStatus === 'Warning' ? 'rgba(245,158,11,0.4)' : 'rgba(239,68,68,0.4)'}`
                      : undefined
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-zinc-800 shrink-0 border border-zinc-800 flex items-center justify-center">
                      {resolvedImg ? (
                        <img 
                          src={resolvedImg} 
                          alt={item?.name} 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover shrink-0"
                        />
                      ) : (
                        <Package className="w-5 h-5 text-zinc-600" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-semibold text-white truncate leading-tight font-sans tracking-tight">
                        {item?.name}
                        {item.is_synced === false ? (
                          <span className="ml-2 inline-block text-[8px] bg-amber-500 text-black px-1 py-0.5 rounded-sm uppercase font-mono tracking-widest font-black leading-none drop-shadow-md align-middle">[ ▰ OFFLINE CACHED ]</span>
                        ) : item.is_synced === true ? (
                          <span className="ml-2 inline-block text-[8px] bg-[#00ffcc] text-black px-1 py-0.5 rounded-sm uppercase font-mono tracking-widest font-black leading-none drop-shadow-md align-middle shadow-[0_0_10px_rgba(0,255,204,0.3)]">[ ✓ SYNCED ]</span>
                        ) : null}
                      </h4>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[9px] font-mono text-zinc-500 bg-zinc-900 px-1 py-0.5 rounded uppercase leading-none">{item.item_type}</span>
                        <span className="text-xs font-mono font-bold text-[#00ffcc] tabular-nums">
                          {(() => {
                            const pr = getItemPriceRange(item);
                            const cur = item.currency || defaultCurrency;
                            return pr.hasRange
                              ? `${formatCurrency(pr.minPrice, cur)} – ${formatCurrency(pr.maxPrice, cur)}`
                              : formatCurrency(pr.minPrice || item.price || 0, cur);
                          })()}
                        </span>
                        <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border sm:hidden ${healthBadgeStyle}`}>
                          {effectiveStatus}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2.5 sm:pl-2">
                    <span className={`hidden sm:inline-block text-[9px] font-mono px-1.5 py-0.5 rounded border ${healthBadgeStyle}`}>
                      {effectiveStatus}
                    </span>

                    <div className="flex sm:flex-col items-center sm:items-end gap-3 sm:gap-0 border border-zinc-800 rounded px-2 py-1.5 bg-zinc-950/40 sm:min-w-[110px]">
                      <span className="text-[10px] font-mono font-bold text-white leading-none text-right">
                        Table: {item.table_stock}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-400 leading-none text-right sm:mt-1">
                        Van: {item.van_stock}
                      </span>
                    </div>

                    <div className="flex sm:flex-col gap-1.5 flex-1 sm:flex-initial justify-end">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTransferModal?.(item.id);
                        }}
                        className="py-1.5 sm:py-1 px-2.5 bg-orange-600 hover:bg-orange-500 text-white text-[9px] font-mono font-black uppercase rounded-lg transition-all cursor-pointer select-none text-center"
                      >
                        To Table
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleCopyToMerchShop(item, e)}
                        className="py-1.5 sm:py-1 px-2.5 bg-zinc-900 hover:bg-[#39ff14]/15 border border-zinc-850 hover:border-[#39ff14]/40 text-[#39ff14] text-[8.5px] font-mono font-black uppercase rounded-lg transition-all cursor-pointer select-none text-center"
                      >
                        🚀 Storefront
                      </button>

                      {(effectiveStatus === 'Critical' || effectiveStatus === 'Warning') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onNavigateToPrinters) {
                              onNavigateToPrinters(item);
                            } else {
                              triggerNotification('Open Print Suppliers from the Merch hub to restock.');
                            }
                          }}
                          className={`py-1.5 sm:py-1 px-2.5 bg-[#111116] hover:bg-[#39ff14]/10 border text-[8.5px] font-mono font-bold uppercase rounded-lg transition-colors cursor-pointer select-none inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                            effectiveStatus === 'Critical'
                              ? 'border-red-500/45 text-red-300 hover:border-[#39ff14]/60 hover:text-[#39ff14]'
                              : 'border-amber-500/45 text-amber-300 hover:border-[#39ff14]/60 hover:text-[#39ff14]'
                          }`}
                        >
                          <Printer className="w-3 h-3 shrink-0" />
                          <span>Find Printer / Reorder</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
