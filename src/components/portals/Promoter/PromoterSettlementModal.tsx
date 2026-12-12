import React, { useEffect, useMemo, useState } from 'react';
import { X, DollarSign, CheckCircle2, Receipt, Plus, Trash2, AlertTriangle } from 'lucide-react';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { Offer, UserProfile } from '../../../types';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
  formatTimeWithPreference,
} from '../../../utils/localePreferences';

export type DealTermsType = 'flat_guarantee' | 'door_split' | 'guarantee_vs_split';
export type SettlementPayMethod =
  | 'Cash'
  | 'Bank Transfer / SEPA'
  | 'PayPal'
  | 'Interac'
  | 'Venmo'
  | 'Stripe';

export interface SettlementBandPayout {
  id: string;
  band_id: string;
  band_name: string;
  deal_type: DealTermsType;
  guarantee: number;
  split_pct: number;
  computed_payout: number;
  paid: boolean;
  paid_method?: SettlementPayMethod;
  paid_at?: string;
}

export interface SettlementExpenseItem {
  id: string;
  label: string;
  category: 'Venue Room Fee' | 'Sound / Lighting Tech' | 'Security' | 'Hospitality' | 'Other';
  amount: number;
}

export interface ShowSettlementRecord {
  event_id: string;
  event_name: string;
  date: string;
  presale_revenue: number;
  walkup_door_revenue: number;
  walkup_door_count: number;
  gross_receipts: number;
  total_expenses: number;
  net_door: number;
  total_band_payouts: number;
  promoter_net: number;
  expenses: SettlementExpenseItem[];
  payouts: SettlementBandPayout[];
  updated_at: string;
}

interface PromoterSettlementModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  userProfile: UserProfile;
  offers?: Offer[];
  localSalesList?: any[];
  bands?: any[];
  onSettlementSaved?: (eventId: string, record: ShowSettlementRecord) => void;
  triggerNotification?: (msg: string) => void;
  currency?: string;
}

export default function PromoterSettlementModal({
  isOpen,
  onClose,
  eventData,
  userProfile,
  offers = [],
  localSalesList = [],
  bands = [],
  onSettlementSaved,
  triggerNotification,
  currency,
}: PromoterSettlementModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const [presaleRevenue, setPresaleRevenue] = useState<number>(0);
  const [walkupCount, setWalkupCount] = useState<number>(0);
  const [walkupPrice, setWalkupPrice] = useState<number>(25);
  const [expenses, setExpenses] = useState<SettlementExpenseItem[]>([]);
  const [bandRows, setBandRows] = useState<Omit<SettlementBandPayout, 'computed_payout'>[]>([]);
  const [newExpLabel, setNewExpLabel] = useState('');
  const [newExpCat, setNewExpCat] = useState<SettlementExpenseItem['category']>('Sound / Lighting Tech');
  const [newExpAmount, setNewExpAmount] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedPayMethod, setSelectedPayMethod] = useState<Record<string, SettlementPayMethod>>({});

  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const eventName = eventData?.name || orig?.festival_name || orig?.name || 'Show Settlement';
  const eventDate = eventData?.dateString || orig?.date || new Date().toISOString().split('T')[0];
  const settlementCurrency = normalizeCurrencyCode(
    currency || orig?.settlement_currency || orig?.currency || eventData?.currency || localePrefs.currency
  );
  const currencySymbol = getCurrencySymbol(settlementCurrency);
  const fmtMoney = (amount: number) => formatCurrency(amount, settlementCurrency);

  // Hydrate live receipts, expenses, and band deal terms whenever modal opens for an event
  useEffect(() => {
    if (!isOpen || !eventId) return;

    const storageKey = `nexus_show_settlement_${eventId}`;
    let savedRecord: ShowSettlementRecord | null = null;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) savedRecord = JSON.parse(raw);
    } catch (_) {}
    if (!savedRecord && orig?.settlement_data) {
      savedRecord = orig.settlement_data;
    }

    // 1. Pre-sale revenue from SALES tiers + localSalesList
    let computedPresale = 0;
    try {
      const ticketsStr = localStorage.getItem('nexus_storefront_tickets_list');
      const allTiers = ticketsStr ? JSON.parse(ticketsStr) : [];
      const matchingTiers = Array.isArray(allTiers)
        ? allTiers.filter((t: any) => t.eventId === eventId || t.eventId === ensureUUID(eventId))
        : [];
      matchingTiers.forEach((t: any) => {
        computedPresale += (Number(t.price) || 0) * (Number(t.sold) || 0);
      });
    } catch (_) {}

    if (Array.isArray(orig?.ticket_tiers)) {
      const tierSum = orig.ticket_tiers.reduce(
        (sum: number, t: any) => sum + (Number(t.price) || 0) * (Number(t.sold) || 0),
        0
      );
      if (tierSum > computedPresale) computedPresale = tierSum;
    }

    const directSalesSum = (localSalesList || [])
      .filter((s: any) => s.show_id === eventId || s.show_id === ensureUUID(eventId))
      .reduce((sum: number, s: any) => sum + (Number(s.amount || s.total || 0) || 0), 0);
    computedPresale += directSalesSum;

    // 2. Walk-up door sales from DoorCrewWorkspace localStorage sync
    let computedWalkupCount = 0;
    let computedWalkupPrice = Number(orig?.ticket_price || 25) || 25;
    try {
      const doorRaw =
        localStorage.getItem(`nexus_door_walkup_${eventId}`) ||
        localStorage.getItem(`nexus_door_walkup_${ensureUUID(eventId)}`);
      if (doorRaw) {
        const parsedDoor = JSON.parse(doorRaw);
        computedWalkupCount = Number(parsedDoor.doorSales || 0) || 0;
        if (Number(parsedDoor.doorCashPrice) > 0) {
          computedWalkupPrice = Number(parsedDoor.doorCashPrice);
        }
      }
    } catch (_) {}

    setPresaleRevenue(savedRecord?.presale_revenue ?? computedPresale);
    setWalkupCount(savedRecord?.walkup_door_count ?? computedWalkupCount);
    setWalkupPrice(
      savedRecord && savedRecord.walkup_door_count > 0
        ? Math.round((savedRecord.walkup_door_revenue / savedRecord.walkup_door_count) * 100) / 100
        : computedWalkupPrice
    );

    // 3. Expenses from saved record OR event cost_ledger / breakeven_expenses
    if (savedRecord && Array.isArray(savedRecord.expenses) && savedRecord.expenses.length > 0) {
      setExpenses(savedRecord.expenses);
    } else {
      const ledger: any[] = Array.isArray(orig?.cost_ledger) ? orig.cost_ledger : [];
      if (ledger.length > 0) {
        setExpenses(
          ledger.map((item: any, idx: number) => {
            const rawCat = String(item.category || '').toLowerCase();
            let category: SettlementExpenseItem['category'] = 'Other';
            if (rawCat.includes('venue') || rawCat.includes('room')) category = 'Venue Room Fee';
            else if (rawCat.includes('sound') || rawCat.includes('light') || rawCat.includes('audio')) category = 'Sound / Lighting Tech';
            else if (rawCat.includes('security')) category = 'Security';
            else if (rawCat.includes('hospit') || rawCat.includes('cater') || rawCat.includes('lodg')) category = 'Hospitality';
            return {
              id: item.id || `exp-${idx}`,
              label: item.name || item.description || category,
              category,
              amount: Number(item.actual_cost || item.amount || item.estimated_cost || 0) || 0,
            };
          })
        );
      } else {
        let savedBreakeven = 0;
        try {
          const beRaw = localStorage.getItem(`nexus_breakeven_expenses_${eventId}`);
          if (beRaw) savedBreakeven = Number(beRaw) || 0;
        } catch (_) {}
        const fallbackExp = Number(orig?.breakeven_expenses || orig?.proposed_budget || savedBreakeven || 0) || 0;
        setExpenses([
          { id: 'exp-room', label: 'Venue Room Fee', category: 'Venue Room Fee', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.4) : 0 },
          { id: 'exp-tech', label: 'Sound & Lighting Tech', category: 'Sound / Lighting Tech', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.3) : 0 },
          { id: 'exp-sec', label: 'Security Detail', category: 'Security', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.2) : 0 },
          { id: 'exp-hosp', label: 'Band Hospitality / Buyouts', category: 'Hospitality', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.1) : 0 },
        ]);
      }
    }

    // 4. Band payouts from saved record OR offers + lineup
    if (savedRecord && Array.isArray(savedRecord.payouts) && savedRecord.payouts.length > 0) {
      setBandRows(
        savedRecord.payouts.map(({ computed_payout: _cp, ...rest }) => rest)
      );
      const methodMap: Record<string, SettlementPayMethod> = {};
      savedRecord.payouts.forEach((p) => {
        methodMap[p.id] = p.paid_method || 'Cash';
      });
      setSelectedPayMethod(methodMap);
    } else {
      const matchingOffers = (offers || []).filter((o) => {
        if (o.event_id && o.event_id === eventId) return true;
        if (o.date && o.date === eventDate && eventData?.venueName && (o.venue_name || '').toLowerCase().includes(String(eventData.venueName).toLowerCase())) return true;
        return false;
      });
      const rawLineup: any[] = Array.isArray(orig?.lineup) ? orig.lineup : [];
      const rowMap = new Map<string, Omit<SettlementBandPayout, 'computed_payout'>>();

      rawLineup.forEach((act: any, idx: number) => {
        const bName = act.band_name || act.custom_name || act.name || `Act ${idx + 1}`;
        const key = String(act.band_id || bName).toLowerCase();
        const guaranteeVal = Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0;
        rowMap.set(key, {
          id: act.id || `band-${idx}`,
          band_id: act.band_id || '',
          band_name: bName,
          deal_type: act.deal_type || 'flat_guarantee',
          guarantee: guaranteeVal,
          split_pct: Number(act.door_split_percentage || 0) || 0,
          paid: false,
        });
      });

      matchingOffers.forEach((o) => {
        if (o.status === 'declined') return;
        const key = String(o.band_id || o.band_name).toLowerCase();
        const splitPct = Number(o.door_split_percentage ?? (o.venue_cut_percentage ? Math.max(0, 100 - o.venue_cut_percentage) : 0)) || 0;
        const dealType: DealTermsType =
          o.deal_type ||
          (o.guarantee_amount > 0 && splitPct > 0
            ? 'guarantee_vs_split'
            : o.guarantee_amount === 0 && splitPct > 0
              ? 'door_split'
              : 'flat_guarantee');
        rowMap.set(key, {
          id: o.id,
          band_id: o.band_id,
          band_name: o.band_name,
          deal_type: dealType,
          guarantee: Number(o.guarantee_amount || 0) || 0,
          split_pct: splitPct,
          paid: false,
        });
      });

      if (rowMap.size === 0 && orig?.band_name) {
        rowMap.set(String(orig.band_id || orig.band_name).toLowerCase(), {
          id: `band-primary`,
          band_id: orig.band_id || '',
          band_name: orig.band_name,
          deal_type: 'flat_guarantee',
          guarantee: Number(orig.guarantee_amount || eventData?.guarantee || 0) || 0,
          split_pct: 0,
          paid: false,
        });
      }

      const initialRows = Array.from(rowMap.values());
      setBandRows(initialRows);
      const methodMap: Record<string, SettlementPayMethod> = {};
      initialRows.forEach((r) => {
        methodMap[r.id] = 'Cash';
      });
      setSelectedPayMethod(methodMap);
    }
  }, [isOpen, eventId]);

  const walkupRevenue = useMemo(() => Math.max(0, walkupCount * walkupPrice), [walkupCount, walkupPrice]);
  const grossReceipts = useMemo(() => Math.max(0, presaleRevenue + walkupRevenue), [presaleRevenue, walkupRevenue]);
  const totalExpenses = useMemo(
    () => expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [expenses]
  );
  const netDoor = useMemo(() => Math.max(0, grossReceipts - totalExpenses), [grossReceipts, totalExpenses]);

  const computedPayouts = useMemo<SettlementBandPayout[]>(() => {
    return bandRows.map((row) => {
      const splitDollar = Math.round(((netDoor * (Number(row.split_pct) || 0)) / 100) * 100) / 100;
      let payout = Number(row.guarantee) || 0;
      if (row.deal_type === 'door_split') {
        payout = splitDollar;
      } else if (row.deal_type === 'guarantee_vs_split') {
        payout = Math.max(Number(row.guarantee) || 0, splitDollar);
      }
      return {
        ...row,
        computed_payout: payout,
      };
    });
  }, [bandRows, netDoor]);

  const totalBandPayouts = useMemo(
    () => computedPayouts.reduce((sum, p) => sum + p.computed_payout, 0),
    [computedPayouts]
  );

  const promoterNet = useMemo(
    () => grossReceipts - totalExpenses - totalBandPayouts,
    [grossReceipts, totalExpenses, totalBandPayouts]
  );

  if (!isOpen || !eventData) return null;

  const persistSettlementRecord = async (nextPayouts: SettlementBandPayout[], notifyBand?: SettlementBandPayout) => {
    const record: ShowSettlementRecord = {
      event_id: eventId,
      event_name: eventName,
      date: eventDate,
      presale_revenue: presaleRevenue,
      walkup_door_revenue: walkupRevenue,
      walkup_door_count: walkupCount,
      gross_receipts: grossReceipts,
      total_expenses: totalExpenses,
      net_door: netDoor,
      total_band_payouts: nextPayouts.reduce((s, p) => s + p.computed_payout, 0),
      promoter_net: grossReceipts - totalExpenses - nextPayouts.reduce((s, p) => s + p.computed_payout, 0),
      expenses,
      payouts: nextPayouts,
      updated_at: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`nexus_show_settlement_${eventId}`, JSON.stringify(record));
    } catch (_) {}

    const allPaid = nextPayouts.length > 0 && nextPayouts.every((p) => p.paid);
    const supabase = getSupabase();
    if (supabase) {
      const showUuid = ensureUUID(eventId);
      try {
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', showUuid),
          {
            settlement_data: record,
            revenue: grossReceipts,
            is_settled: allPaid,
            settled_at: allPaid ? record.updated_at : undefined,
          }
        );
        invalidateSupabaseQueryCache('shows:');
      } catch (err) {
        console.warn('[Settlement] Supabase shows update note:', err);
      }

      // Notify band when marked paid
      if (notifyBand && notifyBand.paid) {
        const matchedBand = bands.find(
          (b) =>
            (notifyBand.band_id && String(b.id) === String(notifyBand.band_id)) ||
            (b.name && b.name.toLowerCase() === notifyBand.band_name.toLowerCase())
        );
        const recipientId = matchedBand?.user_id || matchedBand?.owner_id || notifyBand.band_id;
        if (recipientId && !String(recipientId).startsWith('external_')) {
          try {
            await executeWithSchemaResilience(
              (payload) => supabase.from('nexus_notifications').insert([payload]),
              {
                id: ensureUUID(`settle-${eventId}-${notifyBand.id}-${Date.now()}`),
                user_id: ensureUUID(String(recipientId)),
                recipient_id: ensureUUID(String(recipientId)),
                band_id: notifyBand.band_id ? ensureUUID(String(notifyBand.band_id)) : undefined,
                category: 'SETTLEMENT',
                type: 'settlement_paid',
                title: `Settlement Paid: ${eventName}`,
                message: `Your payout of ${fmtMoney(notifyBand.computed_payout)} for ${eventName} (${eventDate}) was marked PAID via ${notifyBand.paid_method || 'Cash'} by ${userProfile?.name || 'Promoter'}.`,
                reference_id: showUuid,
                data: {
                  event_id: eventId,
                  event_name: eventName,
                  payout: notifyBand.computed_payout,
                  currency: settlementCurrency,
                  method: notifyBand.paid_method,
                  paid_at: notifyBand.paid_at,
                },
                is_read: false,
                requires_push: true,
                created_at: notifyBand.paid_at || new Date().toISOString(),
              }
            );
          } catch (notifErr) {
            console.warn('[Settlement] Band notification note:', notifErr);
          }
        }
      }
    }

    onSettlementSaved?.(eventId, record);
    return record;
  };

  const handleToggleMarkPaid = async (rowId: string) => {
    setSavingId(rowId);
    try {
      const method = selectedPayMethod[rowId] || 'Cash';
      const nowIso = new Date().toISOString();
      let toggledTarget: SettlementBandPayout | undefined;

      const updatedBase = bandRows.map((row) => {
        if (row.id !== rowId) return row;
        const nextPaid = !row.paid;
        return {
          ...row,
          paid: nextPaid,
          paid_method: nextPaid ? method : undefined,
          paid_at: nextPaid ? nowIso : undefined,
        };
      });
      setBandRows(updatedBase);

      const updatedComputed: SettlementBandPayout[] = updatedBase.map((row) => {
        const splitDollar = Math.round(((netDoor * (Number(row.split_pct) || 0)) / 100) * 100) / 100;
        const payout =
          row.deal_type === 'door_split'
            ? splitDollar
            : row.deal_type === 'guarantee_vs_split'
              ? Math.max(Number(row.guarantee) || 0, splitDollar)
              : Number(row.guarantee) || 0;
        const full = { ...row, computed_payout: payout };
        if (row.id === rowId) toggledTarget = full;
        return full;
      });

      await persistSettlementRecord(updatedComputed, toggledTarget);
      if (toggledTarget?.paid) {
        triggerNotification?.(
          `✅ Paid ${fmtMoney(toggledTarget.computed_payout)} to ${toggledTarget.band_name} via ${toggledTarget.paid_method} — receipt saved & band notified.`
        );
      } else if (toggledTarget) {
        triggerNotification?.(`Marked ${toggledTarget.band_name} payout as unpaid.`);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleAddExpense = () => {
    if (!newExpLabel.trim() || !newExpAmount) return;
    setExpenses((prev) => [
      ...prev,
      {
        id: `exp-${Date.now()}`,
        label: newExpLabel.trim(),
        category: newExpCat,
        amount: Math.max(0, Number(newExpAmount) || 0),
      },
    ]);
    setNewExpLabel('');
    setNewExpAmount('');
  };

  const handleSaveSnapshot = async () => {
    setSavingId('snapshot');
    try {
      await persistSettlementRecord(computedPayouts);
      triggerNotification?.(`🧾 Night-of-Show Settlement saved for ${eventName}.`);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090b0e] border-2 border-yellow-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="h-1 bg-gradient-to-r from-emerald-500 via-yellow-400 to-amber-500" />

        {/* Header */}
        <div className="px-5 py-4 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] text-yellow-500 uppercase tracking-widest font-black block">
                AUTOMATED NIGHT-OF-SHOW SETTLEMENT
              </span>
              <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider truncate">
                {eventName} <span className="text-zinc-500 text-xs">• {eventDate}</span>
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5 text-left flex-1">
          {/* Top KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-black border border-zinc-800 rounded-xl p-3">
              <div className="text-[8.5px] text-zinc-500 uppercase font-bold">Gross Receipts</div>
              <div className="text-base sm:text-lg font-black text-emerald-400 mt-0.5">{fmtMoney(grossReceipts)}</div>
            </div>
            <div className="bg-black border border-zinc-800 rounded-xl p-3">
              <div className="text-[8.5px] text-zinc-500 uppercase font-bold">Show Expenses</div>
              <div className="text-base sm:text-lg font-black text-amber-400 mt-0.5">-{fmtMoney(totalExpenses)}</div>
            </div>
            <div className="bg-black border border-zinc-800 rounded-xl p-3">
              <div className="text-[8.5px] text-zinc-500 uppercase font-bold">Band Payouts</div>
              <div className="text-base sm:text-lg font-black text-yellow-400 mt-0.5">-{fmtMoney(totalBandPayouts)}</div>
            </div>
            <div className={`bg-black border rounded-xl p-3 ${promoterNet >= 0 ? 'border-emerald-500/40' : 'border-rose-500/40'}`}>
              <div className="text-[8.5px] text-zinc-500 uppercase font-bold">Promoter Net P/L</div>
              <div className={`text-base sm:text-lg font-black mt-0.5 ${promoterNet >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                {promoterNet >= 0 ? '+' : '-'}{fmtMoney(Math.abs(promoterNet))}
              </div>
            </div>
          </div>

          {/* 1. Gross Receipts Reconciliation */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-yellow-400 uppercase tracking-widest font-black flex items-center justify-between">
              <span className="flex items-center gap-1.5"><DollarSign className="w-3.5 h-3.5" /> 1. GROSS RECEIPTS (PRE-SALE + WALK-UP DOOR) • {settlementCurrency}</span>
              <span className="text-emerald-400">Net Door Pool: {fmtMoney(netDoor)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[9px] text-zinc-500 uppercase font-bold block mb-1">Pre-Sale Ticket Revenue ({currencySymbol})</label>
                <input
                  type="number"
                  min={0}
                  value={presaleRevenue}
                  onChange={(e) => setPresaleRevenue(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-emerald-400 font-bold"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-500 uppercase font-bold block mb-1">Walk-Up Door Count</label>
                <input
                  type="number"
                  min={0}
                  value={walkupCount}
                  onChange={(e) => setWalkupCount(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-yellow-400 font-bold"
                />
              </div>
              <div>
                <label className="text-[9px] text-zinc-500 uppercase font-bold block mb-1">Door Price ({currencySymbol} / Ticket)</label>
                <input
                  type="number"
                  min={0}
                  value={walkupPrice}
                  onChange={(e) => setWalkupPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-xs text-yellow-400 font-bold"
                />
              </div>
            </div>
            <div className="text-[10px] text-zinc-500 flex flex-wrap justify-between gap-2 pt-1 border-t border-zinc-900">
              <span>Walk-Up Door Gross: <strong className="text-zinc-200">{fmtMoney(walkupRevenue)}</strong> ({walkupCount} @ {fmtMoney(walkupPrice)})</span>
              <span>Auto-synced from SALES tiers &amp; Door Crew Terminal</span>
            </div>
          </div>

          {/* 2. Show Expenses */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-amber-400 uppercase tracking-widest font-black">
              2. SHOW EXPENSES &amp; PRODUCTION DEDUCTIONS
            </div>
            <div className="space-y-2">
              {expenses.map((exp) => (
                <div key={exp.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-black border border-zinc-900 rounded-lg p-2">
                  <span className="text-[9px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 uppercase shrink-0">
                    {exp.category}
                  </span>
                  <input
                    type="text"
                    value={exp.label}
                    onChange={(e) =>
                      setExpenses((prev) => prev.map((x) => (x.id === exp.id ? { ...x, label: e.target.value } : x)))
                    }
                    className="flex-1 min-w-[120px] bg-transparent text-xs text-zinc-200 focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-500 text-xs">{currencySymbol}</span>
                    <input
                      type="number"
                      min={0}
                      value={exp.amount}
                      onChange={(e) =>
                        setExpenses((prev) =>
                          prev.map((x) => (x.id === exp.id ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x))
                        )
                      }
                      className="w-24 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-amber-300 text-right font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setExpenses((prev) => prev.filter((x) => x.id !== exp.id))}
                      className="p-1 text-zinc-600 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2 border-t border-zinc-900">
              <input
                type="text"
                value={newExpLabel}
                onChange={(e) => setNewExpLabel(e.target.value)}
                placeholder="Add deduction (e.g., Lighting Tech)..."
                className="flex-1 bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={newExpCat}
                onChange={(e) => setNewExpCat(e.target.value as any)}
                className="bg-black border border-zinc-800 rounded-lg px-2 py-1.5 text-[10px] text-zinc-300"
              >
                <option value="Venue Room Fee">Venue Room Fee</option>
                <option value="Sound / Lighting Tech">Sound / Lighting Tech</option>
                <option value="Security">Security</option>
                <option value="Hospitality">Hospitality</option>
                <option value="Other">Other</option>
              </select>
              <input
                type="number"
                min={0}
                value={newExpAmount}
                onChange={(e) => setNewExpAmount(e.target.value)}
                placeholder={`${currencySymbol}0`}
                className="w-24 bg-black border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-yellow-400"
              />
              <button
                type="button"
                onClick={handleAddExpense}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            </div>
          </div>

          {/* 3. Band Payout Reconciliation */}
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black">
              3. BAND PAYOUTS &amp; RECEIPT DISBURSEMENT
            </div>
            {computedPayouts.length === 0 ? (
              <div className="text-center py-6 text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl flex flex-col items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>No confirmed bands found on this bill yet. Add acts in Workspace Step 2 or Contracts Hub.</span>
              </div>
            ) : (
              <div className="space-y-3">
                {computedPayouts.map((band) => {
                  const chosenMethod = selectedPayMethod[band.id] || band.paid_method || 'Cash';
                  return (
                    <div
                      key={band.id}
                      className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                        band.paid
                          ? 'bg-emerald-950/20 border-emerald-500/40'
                          : 'bg-black border-zinc-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-white uppercase flex items-center gap-2">
                            <span>{band.band_name}</span>
                            {band.paid && (
                              <span className="text-[9px] px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> PAID ({band.paid_method})
                              </span>
                            )}
                          </div>
                          {band.paid && band.paid_at && (
                            <div className="text-[9px] text-zinc-500 mt-0.5">
                              Receipt stamped: {new Date(band.paid_at).toLocaleDateString()} • {formatTimeWithPreference(band.paid_at, localePrefs.timeFormat, orig?.timezone || localePrefs.timezone)}
                            </div>
                          )}
                        </div>
                        <div className="text-right">
                          <div className="text-[8.5px] text-zinc-500 uppercase">COMPUTED PAYOUT</div>
                          <div className="text-base font-black text-yellow-400">
                            {fmtMoney(band.computed_payout)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-900">
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">Deal Terms</label>
                          <select
                            value={band.deal_type}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) => (r.id === band.id ? { ...r, deal_type: e.target.value as DealTermsType } : r))
                              )
                            }
                            className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[10px] text-zinc-200"
                          >
                            <option value="flat_guarantee">Flat Guarantee</option>
                            <option value="door_split">Door Split %</option>
                            <option value="guarantee_vs_split">Guarantee vs. % Net Door</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">Guarantee ({currencySymbol})</label>
                          <input
                            type="number"
                            min={0}
                            disabled={band.deal_type === 'door_split'}
                            value={band.guarantee}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) => (r.id === band.id ? { ...r, guarantee: Math.max(0, Number(e.target.value) || 0) } : r))
                              )
                            }
                            className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[10px] text-yellow-300 disabled:opacity-40"
                          />
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">Net Door Split (%)</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={band.deal_type === 'flat_guarantee'}
                            value={band.split_pct}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) =>
                                  r.id === band.id ? { ...r, split_pct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } : r
                                )
                              )
                            }
                            className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[10px] text-emerald-300 disabled:opacity-40"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-900">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(['Cash', 'Bank Transfer / SEPA', 'PayPal', 'Interac', 'Venmo', 'Stripe'] as SettlementPayMethod[]).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setSelectedPayMethod((prev) => ({ ...prev, [band.id]: m }))}
                              className={`px-2 py-1 rounded text-[9px] font-black uppercase border cursor-pointer transition-all ${
                                chosenMethod === m
                                  ? 'bg-yellow-500/20 border-yellow-400 text-yellow-300'
                                  : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={savingId === band.id}
                          onClick={() => handleToggleMarkPaid(band.id)}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition-all ${
                            band.paid
                              ? 'bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-rose-500/40 hover:text-rose-300'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                          }`}
                        >
                          {savingId === band.id
                            ? 'Recording...'
                            : band.paid
                              ? 'Undo Paid'
                              : `Mark Paid (${chosenMethod})`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-zinc-950 border-t border-zinc-900 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[10px] text-zinc-500">
            {computedPayouts.filter((p) => p.paid).length} / {computedPayouts.length} bands settled
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-black uppercase cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={savingId === 'snapshot'}
              onClick={handleSaveSnapshot}
              className="px-4 py-2 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-black text-[10px] font-black uppercase tracking-widest cursor-pointer transition-all"
            >
              {savingId === 'snapshot' ? 'Saving...' : 'Save Settlement Sheet'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
