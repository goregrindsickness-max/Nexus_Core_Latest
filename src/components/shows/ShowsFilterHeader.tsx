import React from 'react';
import { Lock, RefreshCw, Search, X } from 'lucide-react';

export type ShowsFilterTab = 'upcoming' | 'past' | 'embargoed' | 'all' | 'discovery';
export type ShowsSortBy = 'date' | 'revenue';

export interface ShowsFilterHeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  filterTab: ShowsFilterTab;
  pipelineStage: string;
  onSelectFilterTab: (tab: ShowsFilterTab) => void;
  embargoedCount: number;
  sortBy: ShowsSortBy;
  onSortChange: (sortBy: ShowsSortBy) => void;
  onRefresh: () => void;
  workspaceRole?: string;
}

export const SHOWS_WORKSPACE_ACCENT_HEX = {
  band: '#39ff14',
  promoter: '#facc15',
  label: '#f97316',
  creative: '#ec4899',
  fan_only: '#22d3ee',
  industry_pro: '#a855f7',
} as const;

export function getShowsAccentClasses(workspaceRole?: string): {
  activePill: string;
  discoverActivePill: string;
  searchFocus: string;
  accentHex: string;
} {
  switch (workspaceRole) {
    case 'promoter':
      return {
        activePill: 'bg-[#facc15] text-black font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#facc15]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.promoter,
      };
    case 'label':
      return {
        activePill: 'bg-[#f97316] text-black font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#f97316]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.label,
      };
    case 'creative':
      return {
        activePill: 'bg-[#ec4899] text-black font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#ec4899]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.creative,
      };
    case 'fan_only':
      return {
        activePill: 'bg-[#22d3ee] text-black font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#22d3ee]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.fan_only,
      };
    case 'industry_pro':
      return {
        activePill: 'bg-[#a855f7] text-white font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#a855f7]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.industry_pro,
      };
    case 'band':
    default:
      return {
        activePill: 'bg-emerald-400 text-black font-extrabold',
        discoverActivePill: 'bg-[#A855F7] text-white font-extrabold',
        searchFocus: 'focus:border-[#00ffcc]',
        accentHex: SHOWS_WORKSPACE_ACCENT_HEX.band,
      };
  }
}

export const ShowsFilterHeader: React.FC<ShowsFilterHeaderProps> = ({
  searchQuery,
  onSearchChange,
  filterTab,
  pipelineStage,
  onSelectFilterTab,
  embargoedCount,
  sortBy,
  onSortChange,
  onRefresh,
  workspaceRole,
}) => {
  const accent = getShowsAccentClasses(workspaceRole);
  const isAllStage = pipelineStage === 'all';

  return (
    <div className="bg-[#13161d] border border-zinc-800 rounded-xl p-4 space-y-3" id="filters-and-lists">
      <div className="flex flex-col gap-3">
        {/* Expanded Search Bar */}
        <div className="relative w-full">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className={`w-full bg-[#1c202a] border border-[#2e3444] text-white rounded p-1.5 pl-8 text-xs font-mono focus:outline-none ${accent.searchFocus}`}
            placeholder="Search venues or cities..."
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-2.5 h-3 w-3 text-zinc-500 hover:text-white"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Expanded Filter Selector directly under the search bar */}
        <div className="flex flex-col md:flex-row gap-2 w-full min-w-0 justify-between items-stretch">
          {/* Horizontally scrollable filter pill bar so Discover never clips on mobile */}
          <div className="w-full md:flex-1 min-w-0 overflow-x-auto scrollbar-none bg-[#1c1f26] border border-zinc-800 rounded-lg p-0.5">
            <div className="flex flex-nowrap gap-0.5 min-w-max sm:min-w-0 sm:w-full text-[9px] font-mono font-bold uppercase tracking-wider">
              <button
                type="button"
                onClick={() => onSelectFilterTab('upcoming')}
                className={`flex-1 whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  isAllStage && filterTab === 'upcoming' ? accent.activePill : 'text-zinc-400 hover:text-white'
                }`}
              >
                Upcoming
              </button>
              <button
                type="button"
                onClick={() => onSelectFilterTab('past')}
                className={`flex-1 whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  isAllStage && filterTab === 'past' ? accent.activePill : 'text-zinc-400 hover:text-white'
                }`}
              >
                Past / Archives
              </button>
              <button
                type="button"
                onClick={() => onSelectFilterTab('embargoed')}
                className={`flex-1 whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 rounded transition-colors cursor-pointer text-center flex items-center justify-center gap-1 ${
                  isAllStage && filterTab === 'embargoed'
                    ? 'bg-rose-500 text-black font-extrabold shadow-sm'
                    : embargoedCount > 0
                    ? 'text-rose-400 hover:text-rose-300'
                    : 'text-zinc-400 hover:text-white'
                }`}
                title="View confidential & embargoed tour stops"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Embargoed</span>
                {embargoedCount > 0 && (
                  <span className={`text-[8px] px-1 py-0.2 rounded font-black ${isAllStage && filterTab === 'embargoed' ? 'bg-black text-rose-400' : 'bg-rose-950 text-rose-300 border border-rose-800/60'}`}>
                    {embargoedCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onSelectFilterTab('all')}
                className={`flex-1 whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  isAllStage && filterTab === 'all' ? accent.activePill : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Stops
              </button>
              <button
                type="button"
                onClick={() => onSelectFilterTab('discovery')}
                className={`flex-1 whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  filterTab === 'discovery' ? accent.discoverActivePill : 'text-purple-300 hover:text-white'
                }`}
              >
                Discover
              </button>
            </div>
          </div>

          {/* Sort options/refresh controls stretched evenly */}
          <div className="flex gap-2 items-stretch flex-grow md:flex-grow-0">
            <div className="flex bg-[#1c1f26] border border-zinc-800 rounded p-0.5 gap-0.5 text-[9px] font-mono font-bold uppercase tracking-wider flex-grow justify-between md:justify-start">
              <button
                type="button"
                onClick={() => onSortChange('date')}
                className={`flex-grow px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  sortBy === 'date' ? 'bg-zinc-700 text-white' : 'text-zinc-450 hover:text-white'
                }`}
              >
                By Date
              </button>
              <button
                type="button"
                onClick={() => onSortChange('revenue')}
                className={`flex-grow px-3 py-1.5 rounded transition-colors cursor-pointer text-center ${
                  sortBy === 'revenue' ? 'bg-zinc-700 text-white' : 'text-zinc-450 hover:text-white'
                }`}
              >
                By Rev
              </button>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              className="px-3 py-1.5 rounded bg-zinc-850 hover:bg-zinc-700 text-zinc-400 border border-zinc-850 hover:text-white cursor-pointer flex items-center justify-center"
              title="Refresh stop feeds"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
