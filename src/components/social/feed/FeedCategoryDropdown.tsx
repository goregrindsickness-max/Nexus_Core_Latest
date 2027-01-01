import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { FeedFilterChip } from './FeedFilterBar';

export interface FeedCategoryDropdownProps {
  options: FeedFilterChip[];
  activeCategory?: string;
  onSelect: (category: string) => void;
  selectedClass: string;
  accentTextClass: string;
  isFilterActive?: boolean;
  onResetFilters?: () => void;
}

export const FeedCategoryDropdown: React.FC<FeedCategoryDropdownProps> = ({
  options,
  activeCategory,
  onSelect,
  selectedClass,
  accentTextClass,
  isFilterActive = false,
  onResetFilters,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const normalizedCategory =
    !activeCategory || activeCategory === 'all' || activeCategory === 'followed' || activeCategory === 'following'
      ? 'all'
      : activeCategory;

  const activeOption = options.find((opt) => opt.id === normalizedCategory) || null;

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleChoose = (id: string) => {
    if (id !== 'all' && id === normalizedCategory) {
      onSelect('all');
    } else {
      onSelect(id);
    }
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0" data-feed-category-dropdown="true">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={activeOption ? `Category filter: ${activeOption.label}` : 'Filter by category'}
        data-feed-category-trigger="true"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`min-h-[34px] max-w-[148px] sm:max-w-[180px] px-2.5 sm:px-3 rounded-xl text-[11px] font-bold tracking-tight whitespace-nowrap transition-all cursor-pointer inline-flex items-center gap-1.5 ${
          activeOption
            ? selectedClass
            : 'bg-[#0d0d11] text-zinc-300 hover:text-white hover:bg-[#111116] border border-white/[0.08]'
        }`}
      >
        {activeOption ? (
          <>
            <span className="text-xs leading-none shrink-0">{activeOption.emoji}</span>
            <span className="truncate">{activeOption.label}</span>
            {typeof activeOption.count === 'number' && activeOption.count > 0 && (
              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-black/50 text-amber-300 border border-amber-500/40 shrink-0">
                {activeOption.count}
              </span>
            )}
          </>
        ) : (
          <>
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>Filter</span>
          </>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label="Feed categories"
          data-feed-category-menu="true"
          className="absolute right-0 top-full mt-1.5 z-50 w-52 rounded-xl bg-[#0d0d11] border border-white/[0.10] shadow-2xl p-1 space-y-0.5"
        >
          <button
            type="button"
            role="option"
            aria-selected={normalizedCategory === 'all'}
            data-feed-category-option="all"
            onClick={() => handleChoose('all')}
            className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              normalizedCategory === 'all'
                ? 'bg-white/[0.06] text-white'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
            }`}
          >
            <span className="truncate">All Categories</span>
            {normalizedCategory === 'all' && <Check className={`w-3.5 h-3.5 shrink-0 ${accentTextClass}`} />}
          </button>

          <div className="h-px bg-white/[0.06] my-1 mx-1" />

          {options.map((option) => {
            const isSelected = normalizedCategory === option.id;
            return (
              <button
                key={`feed-category-option-${option.id}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-feed-category-option={option.id}
                onClick={() => handleChoose(option.id)}
                className={`w-full px-2.5 py-2 rounded-lg text-[11px] font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isSelected
                    ? selectedClass
                    : 'text-zinc-300 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-xs leading-none shrink-0">{option.emoji}</span>
                  <span className="truncate">{option.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {typeof option.count === 'number' && option.count > 0 && (
                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-black/50 text-amber-300 border border-amber-500/40">
                      {option.count}
                    </span>
                  )}
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </span>
              </button>
            );
          })}

          {isFilterActive && onResetFilters && (
            <>
              <div className="h-px bg-white/[0.06] my-1 mx-1" />
              <button
                type="button"
                onClick={() => {
                  onResetFilters();
                  setIsOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg text-[11px] font-semibold text-amber-300 hover:bg-amber-950/40 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset Filters</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
