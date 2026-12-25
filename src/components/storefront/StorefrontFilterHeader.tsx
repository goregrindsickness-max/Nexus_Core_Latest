import React from 'react';
import {
  ArrowUpDown,
  Handshake,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react';
import type { ActiveShopLane, FulfillmentPill } from '../social/storefront/storefrontHelpers';

export type StorefrontSortBy = 'featured' | 'newest' | 'price_asc' | 'price_desc' | 'urgency';

export const STOREFRONT_WORKSPACE_ACCENT_HEX = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
} as const;

export function getStorefrontAccentClasses(workspaceRole?: string): {
  accentHex: string;
  filterActive: string;
  searchFocus: string;
  categoryActive: string;
  pillActive: string;
} {
  switch (workspaceRole) {
    case 'band':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.band,
        filterActive: 'bg-[#39ff14]/15 border-[#39ff14]/60 text-[#39ff14]',
        searchFocus: 'focus:border-[#39ff14]',
        categoryActive: 'bg-[#39ff14]/20 text-[#39ff14] border-[#39ff14]',
        pillActive: 'bg-[#39ff14]/15 text-[#39ff14] border-[#39ff14]/60',
      };
    case 'promoter':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.promoter,
        filterActive: 'bg-[#facc15]/15 border-[#facc15]/60 text-[#facc15]',
        searchFocus: 'focus:border-[#facc15]',
        categoryActive: 'bg-[#facc15]/20 text-[#facc15] border-[#facc15]',
        pillActive: 'bg-[#facc15]/15 text-[#facc15] border-[#facc15]/60',
      };
    case 'label':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.label,
        filterActive: 'bg-[#f97316]/15 border-[#f97316]/60 text-[#f97316]',
        searchFocus: 'focus:border-[#f97316]',
        categoryActive: 'bg-[#f97316]/20 text-[#f97316] border-[#f97316]',
        pillActive: 'bg-[#f97316]/15 text-[#f97316] border-[#f97316]/60',
      };
    case 'creative':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.creative,
        filterActive: 'bg-[#ec4899]/15 border-[#ec4899]/60 text-[#ec4899]',
        searchFocus: 'focus:border-[#ec4899]',
        categoryActive: 'bg-[#ec4899]/20 text-[#ec4899] border-[#ec4899]',
        pillActive: 'bg-[#ec4899]/15 text-[#ec4899] border-[#ec4899]/60',
      };
    case 'fan_only':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.fan_only,
        filterActive: 'bg-[#22d3ee]/15 border-[#22d3ee]/60 text-[#22d3ee]',
        searchFocus: 'focus:border-[#22d3ee]',
        categoryActive: 'bg-[#22d3ee]/20 text-[#22d3ee] border-[#22d3ee]',
        pillActive: 'bg-[#22d3ee]/15 text-[#22d3ee] border-[#22d3ee]/60',
      };
    case 'industry_pro':
      return {
        accentHex: STOREFRONT_WORKSPACE_ACCENT_HEX.industry_pro,
        filterActive: 'bg-[#a855f7]/15 border-[#a855f7]/60 text-[#a855f7]',
        searchFocus: 'focus:border-[#a855f7]',
        categoryActive: 'bg-purple-600 text-white border-[#a855f7]',
        pillActive: 'bg-[#a855f7]/15 text-[#a855f7] border-[#a855f7]/60',
      };
    default:
      return {
        accentHex: '#00ffcc',
        filterActive: 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc]',
        searchFocus: 'focus:border-[#A855F7]',
        categoryActive: 'bg-purple-600 text-white border-[#A855F7]',
        pillActive: 'bg-[#00ffcc]/15 text-[#00ffcc] border-[#00ffcc]/60',
      };
  }
}

export interface StorefrontFilterHeaderProps {
  portalRole?: string;
  workspaceRole?: string;
  shopBrandFilter: string | null;
  onClearBrandFilter: () => void;
  activeLane: ActiveShopLane;
  onSelectLane: (lane: ActiveShopLane) => void;
  officialCount: number;
  exchangeCount: number;
  shopSearchQuery: string;
  onSearchChange: (value: string) => void;
  sortBy: StorefrontSortBy;
  onSortChange: (value: StorefrontSortBy) => void;
  isFiltersOpen: boolean;
  onToggleFilters: () => void;
  advancedFilterCount: number;
  sizeFilter: string;
  onSizeFilterChange: (value: string) => void;
  hasAnyFilterActive: boolean;
  onResetAllFilters: () => void;
  activeFulfillmentPills: FulfillmentPill[];
  onToggleFulfillmentPill: (pill: FulfillmentPill) => void;
  subcategories: readonly string[];
  selectedSubcategory: string;
  onSelectSubcategory: (sub: string) => void;
}

export const StorefrontFilterHeader: React.FC<StorefrontFilterHeaderProps> = ({
  portalRole,
  workspaceRole,
  shopBrandFilter,
  onClearBrandFilter,
  activeLane,
  onSelectLane,
  officialCount,
  exchangeCount,
  shopSearchQuery,
  onSearchChange,
  sortBy,
  onSortChange,
  isFiltersOpen,
  onToggleFilters,
  advancedFilterCount,
  sizeFilter,
  onSizeFilterChange,
  hasAnyFilterActive,
  onResetAllFilters,
  activeFulfillmentPills,
  onToggleFulfillmentPill,
  subcategories,
  selectedSubcategory,
  onSelectSubcategory,
}) => {
  const accent = getStorefrontAccentClasses(workspaceRole);
  const laneTabs = [
    {
      id: 'official' as const,
      label: 'Official Drops',
      count: officialCount,
      activeClass: 'bg-[#18181b] text-white border-[#00ffcc]/50',
      badgeClass: 'bg-[#00ffcc]/15 text-[#00ffcc]',
    },
    {
      id: 'exchange' as const,
      label: 'Scene Exchange',
      count: exchangeCount,
      activeClass: 'bg-[#18181b] text-white border-[#A855F7]/60',
      badgeClass: 'bg-purple-500/15 text-[#A855F7]',
    },
    {
      id: 'everything' as const,
      label: 'All',
      count: officialCount + exchangeCount,
      activeClass: 'bg-[#18181b] text-white border-zinc-600',
      badgeClass: 'bg-zinc-800 text-zinc-200',
    },
  ];

  return (
    <>
      {/* Dedicated Artist / Brand Filter Banner */}
      {shopBrandFilter && (
        <div className="w-full bg-[#121216] border border-zinc-800 rounded-2xl p-4 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#A855F7]">
              Active Storefront Filter
            </div>
            <h2 className="text-lg font-black uppercase tracking-tight text-white mt-0.5">
              {shopBrandFilter}
            </h2>
          </div>
          {portalRole !== 'label' && (
            <button
              type="button"
              onClick={onClearBrandFilter}
              className="self-start sm:self-auto px-3.5 py-2 bg-[#18181b] hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Show All Sellers
            </button>
          )}
        </div>
      )}

      {/* Compact Segmented Lane Switcher + Single-Row Search, Sort & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
        <div className="inline-flex items-center p-1 bg-[#09090b] border border-zinc-800 rounded-xl overflow-x-auto no-scrollbar shrink-0">
          {laneTabs.map((laneTab) => {
            const isActive = activeLane === laneTab.id;
            return (
              <button
                key={laneTab.id}
                type="button"
                onClick={() => onSelectLane(laneTab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? laneTab.activeClass
                    : 'border-transparent text-zinc-400 hover:text-white'
                }`}
              >
                <span>{laneTab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                    isActive ? laneTab.badgeClass : 'bg-zinc-900 text-zinc-500'
                  }`}
                >
                  {laneTab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-1 items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={shopSearchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search drops, vinyl, amps, city, or seller..."
              className={`w-full bg-[#121216] border border-zinc-800 ${accent.searchFocus} rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none transition-colors`}
            />
            {shopSearchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 bg-[#121216] border border-zinc-800 rounded-xl px-2.5 shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as StorefrontSortBy)}
              className="bg-transparent py-2 text-xs text-zinc-200 focus:outline-none cursor-pointer"
              aria-label="Sort products"
            >
              <option value="featured" className="bg-[#09090b]">Featured</option>
              <option value="newest" className="bg-[#09090b]">Newest</option>
              <option value="price_asc" className="bg-[#09090b]">Price: Low–High</option>
              <option value="price_desc" className="bg-[#09090b]">Price: High–Low</option>
              <option value="urgency" className="bg-[#09090b]">Low Stock</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleFilters}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
              isFiltersOpen || advancedFilterCount > 0
                ? accent.filterActive
                : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Filters Popover Panel */}
      {isFiltersOpen && (
        <div className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 mb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 whitespace-nowrap">
                Size / Format:
              </span>
              <select
                value={sizeFilter}
                onChange={(e) => onSizeFilterChange(e.target.value)}
                className="bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none cursor-pointer"
                aria-label="Filter by size or format"
              >
                <option value="all" className="bg-[#09090b]">All Sizes / Formats</option>
                <option value="S" className="bg-[#09090b]">Size S</option>
                <option value="M" className="bg-[#09090b]">Size M</option>
                <option value="L" className="bg-[#09090b]">Size L</option>
                <option value="XL" className="bg-[#09090b]">Size XL</option>
                <option value="2XL" className="bg-[#09090b]">Size 2XL</option>
                <option value="Vinyl" className="bg-[#09090b]">Vinyl LP</option>
                <option value="CD" className="bg-[#09090b]">CD Digipak</option>
                <option value="Cassette" className="bg-[#09090b]">Cassette Tape</option>
              </select>
            </div>

            {hasAnyFilterActive && (
              <button
                type="button"
                onClick={onResetAllFilters}
                className="self-start sm:self-auto text-xs font-mono text-[#E11D48] hover:text-rose-300 font-bold cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
              Fulfillment:
            </span>
            {(
              [
                { id: 'near_me', label: 'Near Me / Tour Stop', icon: MapPin },
                { id: 'ships_to_me', label: 'Ships to Me', icon: Truck },
                { id: 'free_shipping', label: 'Free Shipping', icon: ShieldCheck },
                { id: 'local_pickup', label: 'Local Pickup', icon: Handshake },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = activeFulfillmentPills.includes(id);
              return (
                <button
                  key={`fulfill-${id}`}
                  type="button"
                  onClick={() => onToggleFulfillmentPill(id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? accent.pillActive
                      : 'bg-[#09090b] text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Single Horizontal Category Strip */}
      <div className="flex items-center gap-1.5 mb-5 overflow-x-auto pb-1 no-scrollbar">
        {(['All', ...subcategories] as const).map((sub) => (
          <button
            type="button"
            key={`subcat-${sub}`}
            onClick={() => onSelectSubcategory(sub)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wide border transition-colors shrink-0 cursor-pointer ${
              selectedSubcategory === sub
                ? accent.categoryActive
                : 'bg-[#121216] text-zinc-400 border-zinc-800 hover:text-white hover:border-zinc-700'
            }`}
          >
            {sub}
          </button>
        ))}
        {!isFiltersOpen && hasAnyFilterActive && (
          <button
            type="button"
            onClick={onResetAllFilters}
            className="ml-auto px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-[#E11D48] hover:text-rose-300 font-bold shrink-0 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
    </>
  );
};
