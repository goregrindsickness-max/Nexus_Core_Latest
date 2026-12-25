import React from 'react';
import { Plus, ShoppingBag } from 'lucide-react';
import type { ActiveShopLane } from '../social/storefront/storefrontHelpers';

export interface StorefrontEmptyStateProps {
  activeLane: ActiveShopLane;
  onListInCloset: () => void;
  onViewEverything: () => void;
}

export const StorefrontEmptyState: React.FC<StorefrontEmptyStateProps> = ({
  activeLane,
  onListInCloset,
  onViewEverything,
}) => {
  return (
    <div className="text-center py-14 px-6 bg-[#121216] border border-zinc-800 rounded-2xl my-6 max-w-xl mx-auto space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-[#18181b] border border-zinc-800 flex items-center justify-center mx-auto text-[#A855F7]">
        <ShoppingBag className="w-6 h-6" />
      </div>
      <h3 className="text-base font-black text-white uppercase tracking-wide">
        {activeLane === 'exchange'
          ? 'No Scene Exchange Listings Match'
          : 'No Live Listings Match Your Filters'}
      </h3>
      <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
        {activeLane === 'exchange'
          ? 'List vintage shirts, vinyl, pedals, or pro audio directly from your Closet to populate the Scene Exchange.'
          : 'Publish official drops from Band Distro / Inventory, switch to Scene Exchange, or list an item from your Closet.'}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={onListInCloset}
          className="px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4 text-[#00ffcc]" /> List in Closet
        </button>
        {activeLane !== 'everything' && (
          <button
            type="button"
            onClick={onViewEverything}
            className="px-4 py-2.5 bg-[#18181b] hover:bg-zinc-800 text-zinc-200 border border-zinc-700 text-xs font-bold rounded-xl cursor-pointer"
          >
            View Everything
          </button>
        )}
      </div>
    </div>
  );
};
