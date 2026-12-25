import React from 'react';
import { Search, X as ClearIcon, ArrowUpDown } from 'lucide-react';

export type FeedSortOption = 'latest' | 'hyped' | 'discussed';

export interface FeedFilterChip {
  id: string;
  label: string;
  emoji: string;
  count?: number;
}

export interface FeedFilterBarProps {
  portalRole?: string;
  activeWorkspace?: string;
  feedSearchQuery: string;
  onSearchChange: (value: string) => void;
  feedSortBy: FeedSortOption;
  onSortChange: (value: FeedSortOption) => void;
  activeCategoryFilter?: string;
  onCategoryChange?: (category: string) => void;
  savedCount: number;
  isFilterActive: boolean;
  filteredCount: number;
  onResetFilters: () => void;
}

export function getFeedFilterSelectedChipClass(
  portalRole?: string,
  activeWorkspace?: string
): string {
  if (portalRole === 'fan_only') {
    return 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/70 shadow-[0_0_12px_rgba(34,211,238,0.35)]';
  }
  if (portalRole === 'promoter') {
    return 'bg-yellow-500/25 text-yellow-300 border border-yellow-400/80 shadow-[0_0_12px_rgba(234,179,8,0.4)]';
  }
  if (portalRole === 'band' || activeWorkspace === 'band') {
    return 'bg-[#39ff14]/20 text-[#39ff14] border border-[#39ff14]/80 shadow-[0_0_12px_rgba(57,255,20,0.4)]';
  }
  if (portalRole === 'label') {
    return 'bg-orange-500/20 text-orange-300 border border-orange-400/80 shadow-[0_0_12px_rgba(249,115,22,0.4)]';
  }
  if (portalRole === 'creative') {
    return 'bg-pink-500/20 text-pink-300 border border-pink-400/80 shadow-[0_0_12px_rgba(236,72,153,0.42)]';
  }
  return 'bg-[#6601BB]/30 text-[#e9d5ff] border border-[#a855f7]/70 shadow-[0_0_12px_rgba(168,85,247,0.35)]';
}

function getSearchFocusClass(portalRole?: string): string {
  if (portalRole === 'label') return 'focus:border-orange-500/70';
  if (portalRole === 'creative') return 'focus:border-pink-500/70';
  return 'focus:border-purple-500/70';
}

function getEmptyStateEmoji(activeCategoryFilter?: string): string {
  if (activeCategoryFilter === 'followed' || activeCategoryFilter === 'following') return '⭐';
  if (activeCategoryFilter === 'saved') return '🔖';
  if (activeCategoryFilter === 'tour') return '🎟️';
  if (activeCategoryFilter === 'merch') return '👕';
  if (activeCategoryFilter === 'audio') return '🎙️';
  if (activeCategoryFilter === 'photos') return '📸';
  if (activeCategoryFilter === 'bulletin') return '📌';
  return '';
}

function getEmptyStateLabel(activeCategoryFilter?: string): string {
  if (activeCategoryFilter === 'followed' || activeCategoryFilter === 'following') return 'Followed Posts';
  if (activeCategoryFilter === 'saved') return 'Saved Posts';
  if (activeCategoryFilter === 'tour') return 'Tour Dates';
  if (activeCategoryFilter === 'merch') return 'Merch Drops';
  if (activeCategoryFilter === 'audio') return 'Demos & Tapes';
  if (activeCategoryFilter === 'bulletin') return 'Bulletin & Gear Notices';
  return 'Photo Pit Snaps';
}

function getEmptyStateBody(activeCategoryFilter?: string): string {
  if (activeCategoryFilter === 'saved') {
    return 'Tap the bookmark icon on any post in the feed to save it here for quick reference.';
  }
  if (activeCategoryFilter === 'followed' || activeCategoryFilter === 'following') {
    return 'Follow more bands, venues, labels, and scene members to see their posts exclusively here.';
  }
  return 'There are currently no active posts in the stream tagged with this category.';
}

export const FeedFilterBar: React.FC<FeedFilterBarProps> = ({
  portalRole,
  activeWorkspace,
  feedSearchQuery,
  onSearchChange,
  feedSortBy,
  onSortChange,
  activeCategoryFilter,
  onCategoryChange,
  savedCount,
  isFilterActive,
  filteredCount,
  onResetFilters,
}) => {
  const chips: FeedFilterChip[] = [
    { id: 'all', label: 'All Stream', emoji: '🔥' },
    { id: 'followed', label: 'Followed', emoji: '⭐' },
    { id: 'saved', label: 'Saved', emoji: '🔖', count: savedCount },
    { id: 'bulletin', label: 'Bulletin & Gear', emoji: '📌' },
    { id: 'tour', label: 'Tour Dates', emoji: '🎟️' },
    { id: 'merch', label: 'Merch Drops', emoji: '👕' },
    { id: 'audio', label: 'Demos & Tapes', emoji: '🎙️' },
    { id: 'photos', label: 'Photo Pit', emoji: '📸' },
  ];

  const selectedChipClass = getFeedFilterSelectedChipClass(portalRole, activeWorkspace);
  const trimmedSearch = feedSearchQuery.trim();

  return (
    <>
      {/* Category Filter Bar, Search, & Sort positioned right above the feed stream */}
      <div className="max-w-2xl mx-auto px-4 pt-3 pb-1 sm:px-4 text-left space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={feedSearchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search posts, bands, venues, gear..."
              className={`w-full min-h-[40px] pl-8 pr-8 py-1.5 rounded-xl bg-zinc-900/90 border border-zinc-800 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none transition-colors ${getSearchFocusClass(portalRole)}`}
            />
            {feedSearchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear feed search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-zinc-400 hover:text-white cursor-pointer"
              >
                <ClearIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-xl bg-zinc-900/90 border border-zinc-800 text-xs font-mono text-zinc-300">
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <select
                value={feedSortBy}
                onChange={(e) => onSortChange(e.target.value as FeedSortOption)}
                aria-label="Sort feed"
                className="bg-transparent text-xs font-mono font-bold text-zinc-200 focus:outline-none cursor-pointer"
              >
                <option value="latest" className="bg-zinc-950 text-white">Latest</option>
                <option value="hyped" className="bg-zinc-950 text-white">Most Hyped</option>
                <option value="discussed" className="bg-zinc-950 text-white">Most Discussed</option>
              </select>
            </div>

            {isFilterActive && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[40px] px-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-300 hover:text-amber-200 uppercase tracking-wider cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 select-none">
          {chips.map((chip) => {
            const isSelected =
              (activeCategoryFilter || 'all') === chip.id ||
              (chip.id === 'followed' && activeCategoryFilter === 'following');
            return (
              <button
                key={`feed-filter-chip-${chip.id}`}
                type="button"
                onClick={() => onCategoryChange?.(chip.id)}
                className={`min-h-[40px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold tracking-tight whitespace-nowrap transition-all cursor-pointer ${
                  isSelected
                    ? selectedChipClass
                    : 'bg-zinc-900/90 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80 border border-zinc-800/80'
                }`}
              >
                <span className="text-sm">{chip.emoji}</span>
                <span>{chip.label}</span>
                {typeof chip.count === 'number' && chip.count > 0 && (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-black/50 text-amber-300 border border-amber-500/40">
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty state for active category filter or search */}
      {isFilterActive && filteredCount === 0 && (
        <div className="bg-[#0b0b0d] border border-zinc-800/80 rounded-2xl p-8 text-center my-4 space-y-3 shadow-xl animate-in fade-in duration-200">
          <div className="w-12 h-12 mx-auto rounded-full bg-zinc-900/90 border border-zinc-800 flex items-center justify-center text-xl shadow-inner">
            {trimmedSearch ? '🔍' : getEmptyStateEmoji(activeCategoryFilter)}
          </div>
          <div>
            <h3 className="text-sm font-black text-white uppercase tracking-wider">
              {trimmedSearch
                ? `No Results for "${trimmedSearch}"`
                : `No ${getEmptyStateLabel(activeCategoryFilter)} Yet`}
            </h3>
            <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
              {trimmedSearch
                ? 'Try another band name, venue, or keyword.'
                : getEmptyStateBody(activeCategoryFilter)}
            </p>
          </div>
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-full text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 transition-all cursor-pointer shadow"
          >
            🔥 Show All Stream
          </button>
        </div>
      )}
    </>
  );
};
