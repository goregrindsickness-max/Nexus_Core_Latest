import React from 'react';
import { Trash, Volume2, Megaphone, Shield, Coffee, Music } from 'lucide-react';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode } from '../../../utils/localePreferences';

interface CostItem {
  id: string;
  name?: string;
  description?: string;
  amount?: string | number;
  estimated_cost?: number;
  actual_cost?: number;
  category?: string;
}

interface LineupItem {
  id: string;
  custom_name?: string;
  band_name?: string;
  name?: string;
  guarantee?: string | number;
  guarantee_amount?: string | number;
}

interface PromoterFinancialsProps {
  items?: CostItem[];
  plannerLineup?: LineupItem[];
  handleRemoveCost?: (id: string) => void;
  currency?: string;
}

const SETTLEMENT_CATEGORIES = [
  { key: 'Sound/Audio', label: 'Sound/Audio', Icon: Volume2 },
  { key: 'Marketing', label: 'Marketing', Icon: Megaphone },
  { key: 'Security', label: 'Security', Icon: Shield },
  { key: 'Hospitality', label: 'Hospitality', Icon: Coffee },
] as const;

function normalizeSettlementCategory(raw?: string): string {
  const v = String(raw || '').toLowerCase().trim();
  if (v.includes('sound') || v.includes('audio') || v.includes('light')) return 'Sound/Audio';
  if (v.includes('market') || v.includes('promo') || v.includes('flyer')) return 'Marketing';
  if (v.includes('secur') || v.includes('staff')) return 'Security';
  if (v.includes('hospit') || v.includes('cater') || v.includes('lodg')) return 'Hospitality';
  return raw || 'Other';
}

function getItemAmount(cost: CostItem): number {
  const raw = cost.amount ?? cost.actual_cost ?? cost.estimated_cost ?? 0;
  const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function PromoterFinancials({
  items = [],
  plannerLineup = [],
  handleRemoveCost = () => {},
  currency,
}: PromoterFinancialsProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(currency || localePrefs.currency);

  return (
    <div className="bg-[#090a0f] border border-zinc-800/80 rounded-xl p-3">
      <div className="text-[10px] font-mono font-bold tracking-widest text-zinc-400 uppercase mb-3 border-b border-zinc-800 pb-2">
        SETTLEMENT CHECKLIST
      </div>

      <div id="settlement-checklist" className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar pr-1">
        {/* Core 4 Settlement Category Rows (Always Visible with Labels) */}
        {SETTLEMENT_CATEGORIES.map(({ key, label, Icon }) => {
          const catTotal = items
            .filter((c) => normalizeSettlementCategory(c.category) === key)
            .reduce((sum, c) => sum + getItemAmount(c), 0);

          return (
            <div
              key={key}
              className="flex justify-between items-center gap-2 bg-black/70 border border-zinc-800/80 px-2.5 py-2 rounded-lg text-[11px] font-mono"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Icon className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
                <span className="text-zinc-200 font-semibold truncate">{label}</span>
              </div>
              <span
                className={`font-bold tabular-nums whitespace-nowrap shrink-0 ${
                  catTotal > 0 ? 'text-amber-300' : 'text-zinc-400'
                }`}
              >
                {formatCurrency(catTotal, activeCurrency)}
              </span>
            </div>
          );
        })}

        {/* Booked Lineup Guarantees */}
        {plannerLineup && plannerLineup.length > 0 && (
          <div className="pt-2 mt-2 border-t border-zinc-800/70 space-y-1.5">
            <div className="text-[9px] font-mono uppercase tracking-widest text-zinc-500 font-bold">
              Artist Guarantees
            </div>
            {plannerLineup.map((act, idx) => {
              const actLabel = act.band_name || act.custom_name || act.name || 'Unnamed Act';
              const actFee = Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0;
              return (
                <div
                  key={`implicit-${act.id}-${idx}`}
                  className="flex justify-between items-center gap-2 bg-zinc-950 border border-zinc-800/70 px-2.5 py-2 rounded-lg text-[10px] font-mono"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="text-zinc-200 truncate">{actLabel}</span>
                  </div>
                  <span className="text-emerald-300 font-bold tabular-nums whitespace-nowrap shrink-0">
                    {formatCurrency(actFee, activeCurrency)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Explicit Production Ledger Items */}
        {items.length > 0 && (
          <div className="pt-2 mt-2 border-t border-zinc-800/70 space-y-1.5">
            <div className="text-[9px] font-mono uppercase tracking-widest text-zinc-500 font-bold">
              Itemized Expenses
            </div>
            {items.map((cost, idx) => {
              const itemCategory = normalizeSettlementCategory(cost.category);
              const itemLabel = (cost.name || cost.description || itemCategory || 'Expense').trim();
              const itemAmount = getItemAmount(cost);
              return (
                <div
                  key={`${cost.id}-${idx}`}
                  className="flex justify-between items-center gap-2 bg-zinc-950 border border-zinc-800 px-2.5 py-2 rounded-lg text-[10px] font-mono hover:border-amber-500/40 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-zinc-200 font-semibold truncate">{itemLabel}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 whitespace-nowrap shrink-0">
                      {itemCategory}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-amber-300 font-bold tabular-nums whitespace-nowrap">
                      {formatCurrency(itemAmount, activeCurrency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCost(cost.id)}
                      aria-label={`Remove ${itemLabel}`}
                      className="text-zinc-500 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </button>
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
