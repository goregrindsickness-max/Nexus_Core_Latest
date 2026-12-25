import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { InventoryItem, Show } from '../../types';

export interface SalesPosAlertBannersProps {
  inventory: InventoryItem[];
  isPastShowCutoff: boolean;
  activeShow?: Show | null;
  onOpenTransferModal?: (itemId?: string) => void;
  onSettleShow?: (showId: string) => void;
}

export const SalesPosAlertBanners: React.FC<SalesPosAlertBannersProps> = ({
  inventory,
  isPastShowCutoff,
  activeShow,
  onOpenTransferModal,
  onSettleShow,
}) => {
  const criticalItems = (inventory || []).filter((item) => item.status === 'Critical');

  return (
    <>
      {criticalItems.length > 0 && (
        <div className="mx-4 mt-3 text-[10.5px] p-2 rounded-xl bg-red-950/20 border border-red-500/30 flex flex-col gap-1.5">
          {criticalItems.map((item, idx) => (
            <button
              type="button"
              key={item.id ? `crit-${item.id}-${idx}` : `crit-${idx}`}
              onClick={() => onOpenTransferModal?.(item.id)}
              className="w-full flex items-center justify-between gap-2 p-2 rounded-lg bg-red-950/40 hover:bg-red-900/40 border border-red-500/20 hover:border-red-400/50 transition-all text-left group cursor-pointer"
            >
              <div className="flex items-center gap-2 text-red-400 font-mono font-black tracking-wider text-[9px] uppercase min-w-0 tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping inline-block shrink-0" />
                <span className="truncate">
                  LOW STOCK: {item?.name} ({item.table_stock} left)
                </span>
              </div>
              <span className="text-[8px] bg-red-500/20 text-red-300 font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded border border-red-500/30 group-hover:bg-red-500 group-hover:text-white transition-all shrink-0">
                RESTOCK
              </span>
            </button>
          ))}
        </div>
      )}

      {isPastShowCutoff && (
        <button
          type="button"
          onClick={() => activeShow && onSettleShow?.(activeShow.id)}
          className="mx-4 mt-3 text-[10.5px] py-2 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/35 hover:border-amber-400 transition-all flex items-center justify-between gap-3 text-left w-[calc(100%-32px)] group cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="font-sans font-medium text-amber-400 text-[10.5px] truncate">
              Past 4:00 AM cutoff for ({activeShow?.date || 'this show'}). Settle show & cash drawer.
            </span>
          </div>
          <span className="text-[8px] bg-amber-500/20 text-amber-300 font-mono font-black uppercase tracking-wider px-2 py-0.5 rounded border border-amber-500/30 group-hover:bg-amber-500 group-hover:text-black transition-all shrink-0">
            SETTLE
          </span>
        </button>
      )}
    </>
  );
};
