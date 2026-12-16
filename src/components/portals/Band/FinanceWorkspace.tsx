import React, { useEffect, useMemo, useState } from 'react';
import { Landmark, ArrowUpRight, CheckCircle2, Clock, Download, Lock } from 'lucide-react';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import { DecoupledFinanceCards } from '../../dashboard/DecoupledFinanceCards';
import ReportsView from './ReportsView';
import { fetchBandSettlements } from '../../../services/financeService';
import {
  fetchPayoutLedgerFromServer,
  PayoutLedgerSummary,
} from '../../../services/payoutRoutingService';
import { BandExpense, InventoryItem, Sale, Show, ShowSettlementRecord } from '../../../types';
import {
  useLocalePreferences,
  formatCurrency,
  formatMinorCurrency,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import {
  filterExpensesForBand,
  filterRecordsForBand,
  safeFiniteNumber,
} from '../../../utils/financeHelpers';
import { buildCsvString, triggerSafeFileDownload } from '../../../utils/financeExport';

const EMPTY_LEDGER_SUMMARY: PayoutLedgerSummary = {
  pendingConfirmationCents: 0,
  clearingCents: 0,
  readyForPayoutCents: 0,
  paidToDateCents: 0,
};

export default function FinanceWorkspace(props: any) {
  const {
    activeBand,
    activeBandId: activeBandIdProp,
    addLog,
    expenses = [],
    inventory = [],
    sales = [],
    setExpenses,
    setShows,
    shows = [],
    triggerNotification,
    bandViewMode = 'simple',
    bandLineup = [],
    crewMembers = [],
    todayRevenue = 0,
    tourTotalRevenue = 0,
    dailySalesGoal = 250,
    totalSalesCount = 0,
    expensePerShow = 0,
    dailyExpensesTotal = 0,
    runningExpensesTotal = 0,
    topSellingItems = [],
    handleAddExpense,
    handleDeleteExpense,
    handleSaveSalesGoal,
    setDashboardV2ActiveNav,
    setActiveTab,
    isOnline = true,
    isWriteLocked = false,
    guardBandWriteAction,
    onOpenPlans,
  } = props;

  const resolvedBandId = activeBand?.id || activeBandIdProp || '';
  const { preferences: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(
    activeBand?.currency || localePrefs.currency,
    'USD'
  );

  // Strict defensive activeBand.id isolation so stale cross-band arrays can never leak into KPIs or accordions
  const scopedShows: Show[] = useMemo(
    () => filterRecordsForBand<Show>(shows, resolvedBandId, false),
    [shows, resolvedBandId]
  );
  const scopedSales: Sale[] = useMemo(
    () => filterRecordsForBand<Sale>(sales, resolvedBandId, false),
    [sales, resolvedBandId]
  );
  const scopedInventory: InventoryItem[] = useMemo(
    () => filterRecordsForBand<InventoryItem>(inventory, resolvedBandId, Boolean(resolvedBandId)),
    [inventory, resolvedBandId]
  );
  const scopedExpenses: BandExpense[] = useMemo(
    () => filterExpensesForBand(expenses, resolvedBandId),
    [expenses, resolvedBandId]
  );

  const [settlements, setSettlements] = useState<ShowSettlementRecord[]>([]);
  const [settlementsLoading, setSettlementsLoading] = useState(false);
  const [ledgerSummary, setLedgerSummary] = useState<PayoutLedgerSummary>(EMPTY_LEDGER_SUMMARY);

  // Immediately clear band-scoped async caches on activeBand.id switch before fetching new band data
  useEffect(() => {
    setSettlements([]);
    setLedgerSummary(EMPTY_LEDGER_SUMMARY);
  }, [resolvedBandId]);

  useEffect(() => {
    let cancelled = false;
    setSettlementsLoading(true);
    Promise.all([
      fetchBandSettlements(resolvedBandId, scopedShows),
      resolvedBandId
        ? fetchPayoutLedgerFromServer({ entityId: resolvedBandId })
        : Promise.resolve({
            entries: [],
            summary: EMPTY_LEDGER_SUMMARY,
          }),
    ])
      .then(([settledRows, ledgerRes]) => {
        if (cancelled) return;
        setSettlements(settledRows);
        setLedgerSummary(ledgerRes?.summary || EMPTY_LEDGER_SUMMARY);
      })
      .catch(() => {
        if (cancelled) return;
        setSettlements([]);
        setLedgerSummary(EMPTY_LEDGER_SUMMARY);
      })
      .finally(() => {
        if (!cancelled) setSettlementsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [resolvedBandId, scopedShows]);

  const handleOpenPayoutSettings = () => {
    if (setDashboardV2ActiveNav) {
      setDashboardV2ActiveNav('SETTINGS');
    } else if (setActiveTab) {
      setActiveTab('settings');
    }
  };

  const handleExportSettlementsCsv = () => {
    const headers = [
      'Show',
      'Date',
      'City',
      'Gross Merch',
      'Guarantee',
      'Venue Cut',
      'Variance Penalty',
      'Band Net Payout',
      'Currency',
      'Status',
    ];
    const rows = settlements.map((rec) => {
      const curr = normalizeCurrencyCode(rec.currency || activeCurrency, activeCurrency);
      return [
        rec.show_name || 'Settled Show',
        rec.date || 'TBA',
        rec.city || 'TBA',
        safeFiniteNumber(rec.gross_merch_sales, 0).toFixed(2),
        safeFiniteNumber(rec.show_guarantee, 0).toFixed(2),
        safeFiniteNumber(rec.net_venue_cut, 0).toFixed(2),
        safeFiniteNumber(rec.variance_penalty_total, 0).toFixed(2),
        safeFiniteNumber(rec.band_net_payout, 0).toFixed(2),
        curr,
        rec.status || 'Closed',
      ];
    });
    const bandSlug = (activeBand?.name || 'band').replace(/\s+/g, '_');
    const csv = buildCsvString(headers, rows);
    void triggerSafeFileDownload({
      content: csv,
      filename: `${bandSlug}_Show_Settlements.csv`,
      mimeType: 'text/csv;charset=utf-8;',
      plainTextFallback: csv,
      triggerNotification,
    });
    addLog?.(`Exported show settlements CSV for ${activeBand?.name || 'Active Band'}`);
  };

  const safeAddExpense = (desc: string, amt: number, category?: string) => {
    if (isWriteLocked) {
      guardBandWriteAction?.('Adding new tour expenses');
      return;
    }
    if (handleAddExpense) {
      handleAddExpense(desc, amt, category);
      return;
    }
    const cleanAmt = safeFiniteNumber(amt, 0);
    if (!desc.trim() || cleanAmt <= 0) return;
    const fallbackExp = {
      id: `exp-${Date.now()}`,
      band_id: resolvedBandId,
      description: desc.trim(),
      amount: cleanAmt,
      category: category || 'Gas/Travel',
      currency: activeCurrency,
      date: new Date().toISOString().split('T')[0],
    };
    setExpenses?.((prev: any[]) => [fallbackExp, ...prev]);
  };

  return (
    <div className="flex flex-col gap-0 bg-[#090a0f] w-full pb-28">
      {/* Header Banner */}
      <div className="px-5 py-5 bg-[#090a0f] border-b border-zinc-800/80 flex flex-col gap-1.5 select-none relative overflow-hidden text-center justify-center items-center w-full">
        <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[9px] font-mono font-bold uppercase tracking-widest text-[#00ffcc]">
          <span>Tour Ledger</span>
          <span className="text-zinc-600">/</span>
          <span className="text-purple-400">{activeBand?.name || 'Active Band'}</span>
        </div>

        <h2 className="text-xl md:text-2xl font-display font-black tracking-widest text-white uppercase select-text">
          Tour Financials &amp; Analytics
        </h2>
        <p className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider max-w-xl">
          Live revenue tracking, band-scoped expenses, settlements, and financial exports.
        </p>

        {isWriteLocked && (
          <div className="mt-2 w-full max-w-xl px-3.5 py-2.5 rounded-xl bg-violet-950/25 border border-violet-500/35 flex items-center justify-between gap-3 text-left">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span className="text-[10px] font-mono text-zinc-200 leading-snug">
                Free-Tier View Mode: All existing records &amp; CSV/PDF exports remain unlocked. Upgrade to log new expenses or edit splits.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onOpenPlans) {
                  onOpenPlans();
                } else {
                  guardBandWriteAction?.('Upgrading Band Workspace plan');
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-[#00ffcc] hover:bg-[#0fe5b8] text-black text-[9px] font-mono font-black uppercase tracking-wider shrink-0 cursor-pointer transition-colors"
            >
              Upgrade
            </button>
          </div>
        )}
      </div>

      {/* Live Decoupled Finance KPI Strip */}
      <div className="shrink-0 w-full bg-[#090a0f] pt-2 pb-4">
        <DecoupledFinanceCards
          todayRevenue={safeFiniteNumber(todayRevenue, 0)}
          runningRevenueTotal={safeFiniteNumber(tourTotalRevenue, 0)}
          dailySalesGoal={safeFiniteNumber(dailySalesGoal, 250)}
          totalSalesCount={safeFiniteNumber(totalSalesCount, 0)}
          expensePerShow={safeFiniteNumber(expensePerShow, 0)}
          dailyExpensesTotal={safeFiniteNumber(dailyExpensesTotal, 0)}
          runningExpensesTotal={safeFiniteNumber(runningExpensesTotal, 0)}
          expenses={scopedExpenses}
          setExpenses={setExpenses}
          handleAddExpense={safeAddExpense}
          onDeleteExpense={handleDeleteExpense}
          handleSaveSalesGoal={handleSaveSalesGoal || (() => {})}
          topSellingItems={topSellingItems}
          activeBandId={resolvedBandId}
          onlyFirstThree={true}
          noAccordions={true}
          triggerNotification={triggerNotification}
          isWriteLocked={isWriteLocked}
          guardBandWriteAction={guardBandWriteAction}
        />
      </div>

      {/* Compact Show Settlements & Payouts Panel */}
      <div className="bg-[#090a0f] w-full">
        <V2ExpandableCard
          theme="green"
          title={
            <span className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#00ffcc]" />
              <span>Show Settlements &amp; Payouts</span>
              <span className="text-[9px] font-mono bg-[#00ffcc]/10 text-[#00ffcc] border border-[#00ffcc]/25 px-1.5 py-0.5 rounded">
                {settlements.length} settled
              </span>
            </span>
          }
          defaultExpanded={false}
          headerActions={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleExportSettlementsCsv();
                }}
                className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-[#00ffcc]/50 text-[#00ffcc] hover:text-[#00ffd0] flex items-center justify-center cursor-pointer transition-colors"
                title="Export Settlements CSV"
                aria-label="Export Settlements CSV"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenPayoutSettings();
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 hover:border-[#00ffcc]/50 text-[9px] font-mono font-bold uppercase text-zinc-200 hover:text-[#00ffcc] flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>Payouts</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          }
        >
          <div className="p-4 space-y-4 bg-[#0e1117]">
            {/* Payout Clearing Buffer Strip */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-[#090a0f] border border-zinc-800/80">
                <span className="text-[8.5px] font-mono uppercase text-zinc-500 block">Pending Confirm</span>
                <span className="text-sm font-mono font-bold text-amber-400 block mt-1">
                  {formatMinorCurrency(safeFiniteNumber(ledgerSummary.pendingConfirmationCents, 0), activeCurrency)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#090a0f] border border-zinc-800/80">
                <span className="text-[8.5px] font-mono uppercase text-zinc-500 block">Clearing</span>
                <span className="text-sm font-mono font-bold text-purple-400 block mt-1">
                  {formatMinorCurrency(safeFiniteNumber(ledgerSummary.clearingCents, 0), activeCurrency)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[#090a0f] border border-emerald-500/25">
                <span className="text-[8.5px] font-mono uppercase text-zinc-500 block">Ready for Payout</span>
                <span className="text-sm font-mono font-bold text-[#00ffcc] block mt-1">
                  {formatMinorCurrency(safeFiniteNumber(ledgerSummary.readyForPayoutCents, 0), activeCurrency)}
                </span>
              </div>
            </div>

            {/* Settled Shows History */}
            {settlementsLoading ? (
              <div className="py-4 text-center text-[10px] font-mono text-zinc-500 uppercase">
                Loading settlement records...
              </div>
            ) : settlements.length === 0 ? (
              <div className="py-5 px-4 rounded-xl bg-[#090a0f] border border-dashed border-zinc-800 text-center space-y-1">
                <Clock className="w-4 h-4 text-zinc-500 mx-auto" />
                <p className="text-xs font-mono text-zinc-400">No closed show settlements recorded yet.</p>
                <p className="text-[10px] font-mono text-zinc-600">
                  Settle a show in the Events tab to track guarantees, venue cuts, and net payouts here.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {settlements.map((rec, idx) => {
                  const curr = normalizeCurrencyCode(rec.currency || activeCurrency, activeCurrency);
                  const guarantee = safeFiniteNumber(rec.show_guarantee, 0);
                  const venueCut = safeFiniteNumber(rec.net_venue_cut, 0);
                  const netPayout = safeFiniteNumber(rec.band_net_payout, 0);
                  return (
                    <div
                      key={`${rec.show_id}-${idx}`}
                      className="p-3 rounded-xl bg-[#090a0f] border border-zinc-800/80 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="text-xs font-bold text-white truncate">
                            {rec.show_name || 'Settled Show'}
                          </span>
                        </div>
                        <span className="text-[9.5px] font-mono text-zinc-500 block mt-0.5">
                          {rec.date || 'Date TBA'}
                          {rec.city ? ` • ${rec.city}` : ''}
                          {guarantee > 0 ? ` • Guarantee ${formatCurrency(guarantee, curr)}` : ''}
                          {venueCut > 0 ? ` • Venue Cut ${formatCurrency(venueCut, curr)}` : ''}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-bold text-[#00ffcc] block">
                          {formatCurrency(netPayout, curr)}
                        </span>
                        <span className="text-[8.5px] font-mono text-zinc-500 uppercase">Net Payout</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </V2ExpandableCard>
      </div>

      {/* Detailed Reports & Analytics Clusters */}
      <div className="bg-[#090a0f] pb-0 w-full">
        <ReportsView
          sales={scopedSales}
          shows={scopedShows}
          setShows={setShows}
          inventory={scopedInventory}
          expenses={scopedExpenses}
          setExpenses={setExpenses}
          activeBandId={resolvedBandId}
          bandLineup={bandLineup}
          crewMembers={crewMembers}
          settlements={settlements}
          handleAddExpenseProp={handleAddExpense}
          handleDeleteExpenseProp={handleDeleteExpense}
          isOnline={isOnline}
          isWriteLocked={isWriteLocked}
          guardBandWriteAction={guardBandWriteAction}
          onBack={() => {}}
          triggerNotification={triggerNotification}
          addLog={addLog}
          bandName={activeBand?.name || 'Artist'}
          isEmbeddedInline={true}
          bandViewMode={bandViewMode}
        />
      </div>
    </div>
  );
}
