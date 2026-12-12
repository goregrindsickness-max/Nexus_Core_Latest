import React, { useEffect, useMemo, useState } from 'react';
import { Receipt } from 'lucide-react';
import { Band, InventoryItem, Sale } from '../../../types';
import AlbumArt from '../../AlbumArt';
import { useLocalePreferences, formatCurrency } from '../../../utils/localePreferences';
import { useModalStore } from '../../../store/useModalStore';
import {
  SalesFeedFilter,
  filterSalesFeed,
  isCompSale,
} from '../../../utils/salesPosHelpers';

interface RecentSalesFeedProps {
  sales: Sale[];
  inventory: InventoryItem[];
  setSales: React.Dispatch<React.SetStateAction<Sale[]>>;
  addLog: (log: string) => void;
  setSelectedSaleReceipt?: (sale: Sale) => void;
  setIsGlobalHoverPaused?: (paused: boolean) => void;
  activeBandId?: string;
  activeBand?: Band | null;
}

const FILTER_OPTIONS: { id: SalesFeedFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'cash', label: 'Cash' },
  { id: 'card_qr', label: 'Card / QR' },
  { id: 'comps', label: 'Comps' },
];

export default function RecentSalesFeed({
  sales,
  inventory,
  setSales,
  addLog,
  setSelectedSaleReceipt,
  setIsGlobalHoverPaused = () => {},
  activeBandId,
  activeBand,
}: RecentSalesFeedProps) {
  const resolvedBandId = activeBandId || activeBand?.id || undefined;
  const { preferences: localePrefs } = useLocalePreferences(activeBand);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [activeFilter, setActiveFilter] = useState<SalesFeedFilter>('all');

  useEffect(() => {
    setActiveFilter('all');
    setConfirmingClear(false);
  }, [resolvedBandId]);

  const scopedSales = useMemo(
    () => filterSalesFeed(sales || [], 'all', resolvedBandId),
    [sales, resolvedBandId]
  );

  const filterCounts = useMemo(
    () => ({
      all: scopedSales.length,
      cash: filterSalesFeed(scopedSales, 'cash').length,
      card_qr: filterSalesFeed(scopedSales, 'card_qr').length,
      comps: filterSalesFeed(scopedSales, 'comps').length,
    }),
    [scopedSales]
  );

  const visibleSales = useMemo(
    () => filterSalesFeed(scopedSales, activeFilter),
    [scopedSales, activeFilter]
  );

  const timeFormatter = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: localePrefs.timeFormat !== '24h',
        timeZone: localePrefs.timezone,
      });
    } catch {
      return new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: localePrefs.timeFormat !== '24h',
      });
    }
  }, [localePrefs.timeFormat, localePrefs.timezone]);

  const handleOpenReceipt = (sale: Sale) => {
    if (setSelectedSaleReceipt) {
      setSelectedSaleReceipt(sale);
    } else {
      useModalStore.getState().setSelectedSaleReceipt(sale);
    }
  };

  const activeFilterLabel =
    FILTER_OPTIONS.find((opt) => opt.id === activeFilter)?.label || 'All';

  return (
    <div
      onMouseEnter={() => setIsGlobalHoverPaused(true)}
      onMouseLeave={() => setIsGlobalHoverPaused(false)}
      className="px-5 py-4 space-y-3"
    >
      <div className="flex flex-wrap justify-between items-center border-b border-zinc-800/80 pb-2.5 gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#11141c] border border-zinc-800/90 text-[10px] font-mono font-bold uppercase tracking-widest text-[#00ffcc] tabular-nums">
            {visibleSales.length}{' '}
            {visibleSales.length === 1 ? 'TRANSACTION' : 'TRANSACTIONS'}
          </span>
        </div>

        {scopedSales.length > 0 && (
          confirmingClear ? (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <span className="text-[8.5px] font-mono text-zinc-400">
                Hides local view only (cloud synced sales stay saved)
              </span>
              <button
                type="button"
                onClick={() => {
                  setSales((prev) =>
                    resolvedBandId
                      ? prev.filter(
                          (s) => Boolean(s.band_id) && s.band_id !== resolvedBandId
                        )
                      : []
                  );
                  setConfirmingClear(false);
                  addLog(
                    'Cleared active band local sales feed view (cloud database records preserved).'
                  );
                }}
                className="text-[9.5px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 hover:bg-rose-500 hover:text-white cursor-pointer transition-colors"
              >
                Confirm Clear?
              </button>
              <button
                type="button"
                onClick={() => setConfirmingClear(false)}
                className="text-[9.5px] font-mono uppercase text-zinc-500 hover:text-zinc-300 px-1.5 py-0.5 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              className="text-[10px] font-mono text-zinc-500 hover:text-white cursor-pointer transition-colors"
            >
              Clear Feed View
            </button>
          )
        )}
      </div>

      {/* Quick Filter Pills */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Filter recent sales"
      >
        {FILTER_OPTIONS.map((opt) => {
          const isActive = activeFilter === opt.id;
          const count = filterCounts[opt.id];
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setActiveFilter(opt.id)}
              aria-pressed={isActive}
              className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                isActive
                  ? 'bg-emerald-500/15 border-[#00ffcc]/50 text-[#00ffcc] shadow-[0_0_10px_rgba(0,255,204,0.12)]'
                  : 'bg-[#11141c] border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
              }`}
            >
              <span>{opt.label}</span>
              {count > 0 && (
                <span
                  className={`text-[9px] tabular-nums ${
                    isActive ? 'text-[#00ffcc]/80' : 'text-zinc-500'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
        {visibleSales.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs text-zinc-500 font-mono">
              {scopedSales.length === 0
                ? 'No recent transactions recorded. Feed is empty.'
                : `No ${activeFilterLabel} transactions in this feed.`}
            </p>
            {scopedSales.length > 0 && activeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className="px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-[10px] font-mono uppercase tracking-wider text-zinc-300 hover:text-[#00ffcc] hover:border-[#00ffcc]/40 transition-colors cursor-pointer"
              >
                Show All
              </button>
            )}
          </div>
        ) : (
          visibleSales.map((sale, idx) => {
            const firstName = sale.item_name.includes(' + ')
              ? sale.item_name.split(' + ')[0]
              : sale.item_name;

            const matchedInventoryItem = inventory.find((i) => i.name === firstName);
            const displayImageUrl = sale.image_url || matchedInventoryItem?.image_url;
            const comp = isCompSale(sale);
            const createdDate = sale.created_at ? new Date(sale.created_at) : null;
            const formattedTime =
              createdDate && !Number.isNaN(createdDate.getTime())
                ? timeFormatter.format(createdDate)
                : '';

            return (
              <button
                key={`${sale.id}-${idx}`}
                type="button"
                onClick={() => handleOpenReceipt(sale)}
                aria-label={`Open digital receipt for ${sale.item_name}`}
                className={`w-full text-left flex justify-between items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-all active:scale-[0.99] group relative ${
                  sale.refunded
                    ? 'bg-rose-950/15 border-rose-500/25 opacity-80 hover:opacity-100 hover:border-rose-400/50'
                    : 'bg-[#13161d]/45 hover:bg-[#1a1d26] border-zinc-800/50 hover:border-[#00ffcc]/35'
                }`}
              >
                <div className="flex items-center gap-3 overflow-hidden min-w-0">
                  {displayImageUrl ? (
                    <div className="w-10 h-10 rounded-md overflow-hidden bg-zinc-950 border border-zinc-800 shrink-0">
                      <img
                        src={displayImageUrl}
                        alt=""
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  ) : (
                    <AlbumArt type="dark" size="sm" />
                  )}
                  <div className="text-left overflow-hidden min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-xs font-semibold text-zinc-200 truncate">
                        {sale.item_name}
                      </h4>
                      {sale.refunded && (
                        <span className="text-[8px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 shrink-0">
                          REFUNDED
                        </span>
                      )}
                      {!sale.refunded && comp && (
                        <span className="text-[8px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30 shrink-0">
                          COMP
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-zinc-500 font-mono truncate">
                      {sale.item_type} • {sale.quantity} unit
                      {sale.quantity > 1 ? 's' : ''}
                      {formattedTime ? ` • ${formattedTime}` : ''}
                    </p>
                    {sale.is_synced === false ? (
                      <span className="text-[8.5px] font-mono font-bold text-amber-500 tracking-tight block mt-0.5 animate-pulse">
                        [ ▰ OFFLINE CACHED ]
                      </span>
                    ) : (
                      <span className="text-[8.5px] font-mono font-bold text-emerald-500/80 tracking-tight block mt-0.5 transition-all">
                        [ ✓ SYNCED ]
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <span
                      className={`text-xs font-mono font-bold tabular-nums ${
                        sale.refunded
                          ? 'text-rose-400 line-through'
                          : comp
                            ? 'text-violet-300'
                            : 'text-teal-400'
                      }`}
                    >
                      {formatCurrency(
                        sale.amount ?? 0,
                        sale.currency || localePrefs.currency
                      )}
                    </span>
                    <p className="text-[8.5px] font-mono text-zinc-500 leading-none mt-1 uppercase">
                      {comp ? 'COMP' : sale.payment_method}
                    </p>
                  </div>
                  <Receipt
                    className="w-3.5 h-3.5 text-zinc-600 group-hover:text-[#00ffcc] transition-colors shrink-0"
                    aria-hidden="true"
                  />
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
