import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Download,
  FileText,
  Receipt,
  Search,
  CheckCircle2,
  Clock,
  DollarSign,
  Users,
  Calendar,
  Wine,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Offer, EventLineup } from '../../../types';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import {
  buildCsvString,
  generateFinancialPdfBlob,
  triggerSafeFileDownload,
} from '../../../utils/financeExport';
import { ShowSettlementRecord } from './PromoterSettlementModal';
import {
  computeVenueBarPnL,
  resolvePromoterOperatingConfig,
  shouldShowVenueBarModule,
} from '../../../utils/promoterOperatingModel';

export interface LedgerShowRow {
  id: string;
  name: string;
  date: string;
  venueName: string;
  capacity: number;
  ticketsSold: number;
  sellThroughPct: number;
  grossRevenue: number;
  expenses: number;
  bandPayouts: number;
  coPromoterShare: number;
  netProfit: number;
  isSettled: boolean;
  hasSettlementRecord: boolean;
  currency: string;
  rawEvent: any;
  settlement?: ShowSettlementRecord | null;
}

interface PayoutLedgerRow {
  key: string;
  showId: string;
  showName: string;
  date: string;
  bandName: string;
  dealType: string;
  amount: number;
  paid: boolean;
  method: string;
  paidAt?: string;
  currency: string;
}

interface PromoterFinancialLedgerViewProps {
  shows?: any[];
  lineups?: EventLineup[];
  promoterOffers?: Offer[];
  localSalesList?: any[];
  promoterName?: string;
  userProfile?: any;
  defaultCurrency?: string;
  onOpenSettlement?: (eventObj: any) => void;
  triggerNotification?: (msg: string) => void;
}

type DateRangeFilter = 'all' | 'ytd' | 'last90' | 'upcoming' | 'settled';
type LedgerSubView = 'shows' | 'payouts';

export default function PromoterFinancialLedgerView({
  shows = [],
  lineups = [],
  promoterOffers = [],
  localSalesList = [],
  promoterName = 'Promoter',
  userProfile,
  defaultCurrency,
  onOpenSettlement,
  triggerNotification,
}: PromoterFinancialLedgerViewProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const baseCurrency = normalizeCurrencyCode(defaultCurrency || localePrefs.currency);
  const [rangeFilter, setRangeFilter] = useState<DateRangeFilter>('all');
  const [subView, setSubView] = useState<LedgerSubView>('shows');
  const [searchQuery, setSearchQuery] = useState('');
  const [showVenueBarAnalytics, setShowVenueBarAnalytics] = useState(true);
  const [opModelRev, setOpModelRev] = useState(0);

  useEffect(() => {
    const onOpChanged = () => setOpModelRev((r) => r + 1);
    window.addEventListener('nexus_promoter_operating_model_changed', onOpChanged);
    return () => window.removeEventListener('nexus_promoter_operating_model_changed', onOpChanged);
  }, []);

  const operatingConfig = useMemo(
    () => resolvePromoterOperatingConfig(userProfile),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userProfile, opModelRev]
  );
  const showVenueBarAnalyticsModule =
    operatingConfig.operating_model === 'venue' || operatingConfig.operating_model === 'hybrid';

  const fmtMoney = (val: number, cur?: string) =>
    formatCurrency(val, normalizeCurrencyCode(cur || baseCurrency));

  const { showRows, payoutRows } = useMemo(() => {
    const eventMap = new Map<string, any>();

    // Collect lineups first (contain full promoter metadata, cost_ledger, ticket_tiers, settlement_data)
    (lineups || []).forEach((l: any) => {
      if (!l?.id) return;
      if (String(l.status || '').toLowerCase() === 'hold' || l.hold_tier) return;
      eventMap.set(String(l.id), { ...l, _source: 'lineup' });
    });

    // Merge shows table rows
    (shows || []).forEach((s: any) => {
      if (!s?.id) return;
      if (String(s.status || '').toLowerCase() === 'hold' || s.hold_tier) return;
      const key = String(s.id);
      const existing = eventMap.get(key);
      if (existing) {
        eventMap.set(key, {
          ...s,
          ...existing,
          settlement_data: existing.settlement_data || s.settlement_data,
          ticket_tiers: existing.ticket_tiers || s.ticket_tiers,
          cost_ledger: existing.cost_ledger || s.cost_ledger,
          door_walkup_data: s.door_walkup_data || existing.door_walkup_data,
        });
      } else {
        eventMap.set(key, { ...s, _source: 'show' });
      }
    });

    const compiledShows: LedgerShowRow[] = [];
    const compiledPayouts: PayoutLedgerRow[] = [];

    eventMap.forEach((ev, id) => {
      let savedSettlement: ShowSettlementRecord | null = ev.settlement_data || null;
      if (!savedSettlement) {
        try {
          const raw = localStorage.getItem(`nexus_show_settlement_${id}`);
          if (raw) savedSettlement = JSON.parse(raw);
        } catch {
          // ignore
        }
      }

      const evCurrency = normalizeCurrencyCode(
        ev.settlement_currency || ev.currency || baseCurrency
      );
      const name = ev.festival_name || ev.name || ev.title || 'Untitled Show';
      const date = ev.date || ev.dateString || '';
      const venueName = ev.venue_name || ev.venue || ev.venueName || 'Venue TBA';
      const tiers: any[] = Array.isArray(ev.ticket_tiers) ? ev.ticket_tiers : [];
      const tierCap = tiers.reduce((s, t) => s + (Number(t.capacity) || 0), 0);
      const tierSold = tiers.reduce((s, t) => s + (Number(t.sold) || 0), 0);
      const tierGross = tiers.reduce(
        (s, t) => s + (Number(t.price) || 0) * (Number(t.sold) || 0),
        0
      );

      const directSales = (localSalesList || []).filter(
        (s: any) => String(s.show_id || '') === id
      );
      const directQty = directSales.reduce((s, x) => s + (Number(x.quantity) || 1), 0);
      const directGross = directSales.reduce(
        (s, x) => s + (Number(x.amount || x.total || 0) || 0) * (Number(x.quantity) || 1),
        0
      );

      let walkupCount = Number(ev.door_walkup_data?.doorSales || 0) || 0;
      let walkupRev = Number(ev.door_walkup_data?.doorCashFloat || 0) || 0;
      if (walkupCount === 0) {
        try {
          const rawDoor = localStorage.getItem(`nexus_door_walkup_${id}`);
          if (rawDoor) {
            const parsed = JSON.parse(rawDoor);
            walkupCount = Number(parsed.doorSales || 0) || 0;
            walkupRev =
              Number(parsed.doorCashFloat || 0) ||
              walkupCount * (Number(parsed.doorCashPrice || ev.ticket_price || 25) || 25);
          }
        } catch {
          // ignore
        }
      }

      const capacity = Number(ev.capacity || tierCap || 0) || 0;
      const ticketsSold = Math.max(
        tierSold + walkupCount,
        directQty + walkupCount,
        savedSettlement?.walkup_door_count || 0
      );
      const sellThroughPct =
        capacity > 0 ? Math.min(100, Math.round((ticketsSold / capacity) * 100)) : 0;

      const ledgerExpenses = Array.isArray(ev.cost_ledger)
        ? ev.cost_ledger.reduce(
            (s: number, item: any) =>
              s + (Number(item.actual_cost || item.amount || item.estimated_cost || 0) || 0),
            0
          )
        : Number(ev.breakeven_expenses || 0) || 0;

      // Offers + Lineup guarantees fallback when no settlement exists
      const evOffers = (promoterOffers || []).filter(
        (o) =>
          (o.event_id === id || (o as any).show_id === id) && o.status !== 'declined'
      );
      const lineupActs: any[] = Array.isArray(ev.lineup) ? ev.lineup : [];

      let grossRevenue = Math.max(tierGross + directGross + walkupRev, Number(ev.revenue || 0) || 0);
      let expenses = ledgerExpenses;
      let bandPayouts = 0;
      let coPromoterShare = 0;
      let netProfit = 0;
      let isSettled = Boolean(ev.is_settled);

      if (savedSettlement) {
        grossRevenue =
          (Number(savedSettlement.gross_receipts) || 0) +
          (Number(savedSettlement.additional_revenue) || 0);
        expenses = Number(savedSettlement.total_expenses) || 0;
        bandPayouts = Number(savedSettlement.total_band_payouts) || 0;
        coPromoterShare = Number(savedSettlement.co_promoter_share) || 0;
        netProfit = Number(savedSettlement.promoter_net) || grossRevenue - expenses - bandPayouts - coPromoterShare;
        isSettled =
          isSettled ||
          (Array.isArray(savedSettlement.payouts) &&
            savedSettlement.payouts.length > 0 &&
            savedSettlement.payouts.every((p) => p.paid));

        (savedSettlement.payouts || []).forEach((p, idx) => {
          compiledPayouts.push({
            key: `${id}-${p.id || idx}`,
            showId: id,
            showName: name,
            date,
            bandName: p.band_name,
            dealType: p.deal_type,
            amount: Number(p.computed_payout) || 0,
            paid: Boolean(p.paid),
            method: p.paid_method || 'Pending',
            paidAt: p.paid_at,
            currency: evCurrency,
          });
        });
      } else {
        const seenBand = new Set<string>();
        evOffers.forEach((o) => {
          const bKey = String(o.band_id || o.band_name).toLowerCase();
          seenBand.add(bKey);
          const amt = Number(o.guarantee_amount) || 0;
          bandPayouts += amt;
          compiledPayouts.push({
            key: `${id}-offer-${o.id}`,
            showId: id,
            showName: name,
            date,
            bandName: o.band_name,
            dealType: o.deal_type || 'flat_guarantee',
            amount: amt,
            paid: false,
            method: 'Unsettled',
            currency: evCurrency,
          });
        });
        lineupActs.forEach((act, idx) => {
          const bName = act.band_name || act.custom_name || act.name || `Act ${idx + 1}`;
          const bKey = String(act.band_id || bName).toLowerCase();
          if (seenBand.has(bKey)) return;
          const amt = Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0;
          bandPayouts += amt;
          if (amt > 0 || bName) {
            compiledPayouts.push({
              key: `${id}-act-${act.id || idx}`,
              showId: id,
              showName: name,
              date,
              bandName: bName,
              dealType: act.deal_type || 'flat_guarantee',
              amount: amt,
              paid: false,
              method: 'Unsettled',
              currency: evCurrency,
            });
          }
        });
        netProfit = grossRevenue - expenses - bandPayouts;
      }

      compiledShows.push({
        id,
        name,
        date,
        venueName,
        capacity,
        ticketsSold,
        sellThroughPct,
        grossRevenue,
        expenses,
        bandPayouts,
        coPromoterShare,
        netProfit,
        isSettled,
        hasSettlementRecord: Boolean(savedSettlement),
        currency: evCurrency,
        rawEvent: {
          id,
          name,
          dateString: date,
          venueName,
          original: ev,
        },
        settlement: savedSettlement,
      });
    });

    compiledShows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    compiledPayouts.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    return { showRows: compiledShows, payoutRows: compiledPayouts };
  }, [shows, lineups, promoterOffers, localSalesList, baseCurrency]);

  const filteredShows = useMemo(() => {
    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const yearStart = `${now.getFullYear()}-01-01`;
    const ninetyAgo = new Date(now.getTime() - 90 * 86400000).toISOString().split('T')[0];
    const q = searchQuery.trim().toLowerCase();

    return showRows.filter((row) => {
      if (rangeFilter === 'ytd' && row.date && row.date < yearStart) return false;
      if (rangeFilter === 'last90' && row.date && (row.date < ninetyAgo || row.date > todayIso)) return false;
      if (rangeFilter === 'upcoming' && row.date && row.date < todayIso) return false;
      if (rangeFilter === 'settled' && !row.isSettled && !row.hasSettlementRecord) return false;

      if (q) {
        const hay = `${row.name} ${row.venueName} ${row.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [showRows, rangeFilter, searchQuery]);

  const filteredPayouts = useMemo(() => {
    const visibleShowIds = new Set(filteredShows.map((s) => s.id));
    const q = searchQuery.trim().toLowerCase();
    return payoutRows.filter((p) => {
      if (!visibleShowIds.has(p.showId)) return false;
      if (q) {
        const hay = `${p.bandName} ${p.showName} ${p.method} ${p.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payoutRows, filteredShows, searchQuery]);

  const kpis = useMemo(() => {
    const totalGross = filteredShows.reduce((s, r) => s + r.grossRevenue, 0);
    const totalExpenses = filteredShows.reduce((s, r) => s + r.expenses, 0);
    const totalPayouts = filteredShows.reduce((s, r) => s + r.bandPayouts, 0);
    const totalNet = filteredShows.reduce((s, r) => s + r.netProfit, 0);
    const cappedShows = filteredShows.filter((r) => r.capacity > 0);
    const avgSellThrough =
      cappedShows.length > 0
        ? Math.round(
            cappedShows.reduce((s, r) => s + r.sellThroughPct, 0) / cappedShows.length
          )
        : 0;
    const paidOutTotal = filteredPayouts
      .filter((p) => p.paid)
      .reduce((s, p) => s + p.amount, 0);
    const unpaidTotal = filteredPayouts
      .filter((p) => !p.paid)
      .reduce((s, p) => s + p.amount, 0);

    return {
      totalGross,
      totalExpenses,
      totalPayouts,
      totalNet,
      avgSellThrough,
      paidOutTotal,
      unpaidTotal,
      settledCount: filteredShows.filter((r) => r.isSettled).length,
    };
  }, [filteredShows, filteredPayouts]);

  // Progressive disclosure: In-House / Hybrid Home Venue Bar & Venue P&L rollup
  const venueBarRollup = useMemo(() => {
    if (!showVenueBarAnalyticsModule) {
      return {
        rows: [] as Array<{
          row: LedgerShowRow;
          barGross: number;
          perHead: number;
          barNet: number;
          miscIncome: number;
          houseCosts: number;
          trueNet: number;
          hasData: boolean;
        }>,
        totalBarGross: 0,
        avgPerHead: 0,
        totalBarNet: 0,
        totalMiscIncome: 0,
        totalHouseCosts: 0,
        totalTrueNet: 0,
        showsWithBarData: 0,
      };
    }

    const eligibleRows = filteredShows
      .filter((r) => shouldShowVenueBarModule(operatingConfig.operating_model, r.rawEvent))
      .map((row) => {
        const savedBarMetrics = row.settlement?.venue_bar_metrics || {
          bar_gross_sales: Number(row.settlement?.venue_bar_gross || 0) || 0,
        };
        const computed = computeVenueBarPnL(savedBarMetrics, row.netProfit, row.ticketsSold);
        return {
          row,
          barGross: computed.grossBarSales,
          perHead: computed.perHeadBarSpend,
          barNet: computed.barNet,
          miscIncome: computed.totalMiscIncome,
          houseCosts: computed.totalHouseOperatingCosts,
          trueNet: computed.trueNetNightlyProfit,
          hasData: computed.hasAnyData,
        };
      });

    const totalBarGross = eligibleRows.reduce((s, x) => s + x.barGross, 0);
    const totalBarNet = eligibleRows.reduce((s, x) => s + x.barNet, 0);
    const totalMiscIncome = eligibleRows.reduce((s, x) => s + x.miscIncome, 0);
    const totalHouseCosts = eligibleRows.reduce((s, x) => s + x.houseCosts, 0);
    const totalTrueNet = eligibleRows.reduce((s, x) => s + x.trueNet, 0);
    const withPerHead = eligibleRows.filter((x) => x.perHead > 0);
    const avgPerHead =
      withPerHead.length > 0
        ? Math.round((withPerHead.reduce((s, x) => s + x.perHead, 0) / withPerHead.length) * 100) / 100
        : 0;

    return {
      rows: eligibleRows,
      totalBarGross,
      avgPerHead,
      totalBarNet,
      totalMiscIncome,
      totalHouseCosts,
      totalTrueNet,
      showsWithBarData: eligibleRows.filter((x) => x.hasData).length,
    };
  }, [filteredShows, showVenueBarAnalyticsModule, operatingConfig.operating_model]);

  const handleExportPnlCsv = async () => {
    const includeVenueCols = showVenueBarAnalyticsModule && venueBarRollup.showsWithBarData > 0;
    const headers = [
      'Date',
      'Show Name',
      'Venue',
      'Capacity',
      'Tickets Sold',
      'Sell-Through %',
      'Gross Revenue',
      'Expenses',
      'Band Payouts',
      'Co-Promoter Split',
      'Promoter Net P/L',
      ...(includeVenueCols
        ? ['Bar Gross', 'Per-Head Bar Spend', 'Bar Net', 'Misc Venue Income', 'House Labor & Ops', 'True Net Nightly Profit']
        : []),
      'Status',
      'Currency',
    ];
    const barById = new Map(venueBarRollup.rows.map((x) => [x.row.id, x]));
    const rows = filteredShows.map((r) => {
      const vb = barById.get(r.id);
      return [
        r.date || 'TBA',
        r.name,
        r.venueName,
        r.capacity,
        r.ticketsSold,
        `${r.sellThroughPct}%`,
        r.grossRevenue.toFixed(2),
        r.expenses.toFixed(2),
        r.bandPayouts.toFixed(2),
        r.coPromoterShare.toFixed(2),
        r.netProfit.toFixed(2),
        ...(includeVenueCols
          ? [
              (vb?.barGross || 0).toFixed(2),
              (vb?.perHead || 0).toFixed(2),
              (vb?.barNet || 0).toFixed(2),
              (vb?.miscIncome || 0).toFixed(2),
              (vb?.houseCosts || 0).toFixed(2),
              (vb ? vb.trueNet : r.netProfit).toFixed(2),
            ]
          : []),
        r.isSettled ? 'Settled' : r.hasSettlementRecord ? 'In Progress' : 'Projected',
        r.currency,
      ];
    });
    const csv = buildCsvString(headers, rows);
    await triggerSafeFileDownload({
      content: csv,
      filename: `promoter_pnl_ledger_${new Date().toISOString().split('T')[0]}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      plainTextFallback: csv,
      triggerNotification,
    });
  };

  const handleExport1099Csv = async () => {
    const headers = [
      'Show Date',
      'Show Name',
      'Recipient / Artist',
      'Deal Structure',
      'Payout Amount',
      'Payment Status',
      'Payment Method',
      'Paid Timestamp',
      'Currency',
    ];
    const rows = filteredPayouts.map((p) => [
      p.date || 'TBA',
      p.showName,
      p.bandName,
      p.dealType,
      p.amount.toFixed(2),
      p.paid ? 'PAID' : 'UNPAID',
      p.method,
      p.paidAt ? new Date(p.paidAt).toISOString() : '',
      p.currency,
    ]);
    const csv = buildCsvString(headers, rows);
    await triggerSafeFileDownload({
      content: csv,
      filename: `band_payouts_1099_ledger_${new Date().toISOString().split('T')[0]}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      plainTextFallback: csv,
      triggerNotification,
    });
  };

  const handleExportPdf = async () => {
    const blob = generateFinancialPdfBlob({
      bandName: promoterName || 'Promoter Operations',
      reportType: 'PROMOTER_CROSS_SHOW_PNL',
      currency: baseCurrency,
      footerText: `${promoterName} • Promoter P&L & Payout Ledger`,
      sections: [
        {
          title: 'Executive Summary',
          lines: [
            `Shows Included: ${filteredShows.length} (${kpis.settledCount} settled)`,
            `Total Gross Revenue: ${fmtMoney(kpis.totalGross)}`,
            `Total Show Expenses: ${fmtMoney(kpis.totalExpenses)}`,
            `Total Artist Guarantees & Payouts: ${fmtMoney(kpis.totalPayouts)} (Paid: ${fmtMoney(kpis.paidOutTotal)} | Open: ${fmtMoney(kpis.unpaidTotal)})`,
            `Average Sell-Through: ${kpis.avgSellThrough}%`,
            `Net Promoter P/L: ${kpis.totalNet >= 0 ? '+' : '-'}${fmtMoney(Math.abs(kpis.totalNet))}`,
            ...(showVenueBarAnalyticsModule && venueBarRollup.showsWithBarData > 0
              ? [
                  `Gross Bar Sales (Home Venue): ${fmtMoney(venueBarRollup.totalBarGross)} (Avg Per-Head: ${fmtMoney(venueBarRollup.avgPerHead)})`,
                  `Bar Net (After COGS): ${fmtMoney(venueBarRollup.totalBarNet)} | Misc Income: ${fmtMoney(venueBarRollup.totalMiscIncome)} | House Labor & Ops: -${fmtMoney(venueBarRollup.totalHouseCosts)}`,
                  `TRUE NET NIGHTLY PROFIT ROLLUP: ${venueBarRollup.totalTrueNet >= 0 ? '+' : '-'}${fmtMoney(Math.abs(venueBarRollup.totalTrueNet))}`,
                ]
              : []),
          ],
        },
        {
          title: 'Show-by-Show P&L Breakdown',
          lines:
            filteredShows.length > 0
              ? filteredShows.map(
                  (r) =>
                    `${r.date || 'TBA'} | ${r.name} (${r.venueName}) | Gross ${fmtMoney(r.grossRevenue, r.currency)} | Exp ${fmtMoney(r.expenses, r.currency)} | Bands ${fmtMoney(r.bandPayouts, r.currency)} | Net ${r.netProfit >= 0 ? '+' : '-'}${fmtMoney(Math.abs(r.netProfit), r.currency)} [${r.isSettled ? 'SETTLED' : 'OPEN'}]`
                )
              : ['No shows match the active filter.'],
        },
        {
          title: 'Artist Payouts / 1099 Register',
          lines:
            filteredPayouts.length > 0
              ? filteredPayouts.map(
                  (p) =>
                    `${p.date || 'TBA'} | ${p.bandName} (${p.showName}) | ${fmtMoney(p.amount, p.currency)} | ${p.paid ? `PAID via ${p.method}` : 'UNPAID'}`
                )
              : ['No artist payouts recorded yet.'],
        },
      ],
    });
    await triggerSafeFileDownload({
      content: blob,
      filename: `promoter_pnl_report_${new Date().toISOString().split('T')[0]}.pdf`,
      mimeType: 'application/pdf',
      triggerNotification,
    });
  };

  return (
    <div className="space-y-4 text-left">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5">
          <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Total Gross</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg sm:text-xl font-mono font-black tabular-nums text-emerald-400 mt-1">
            {fmtMoney(kpis.totalGross)}
          </div>
          <div className="text-[10px] text-zinc-500 font-mono mt-0.5 tabular-nums">
            {filteredShows.length} {filteredShows.length === 1 ? 'show' : 'shows'} · {kpis.settledCount} settled
          </div>
        </div>

        <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5">
          <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Band Payouts</span>
            <Users className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-lg sm:text-xl font-mono font-black tabular-nums text-amber-300 mt-1">
            {fmtMoney(kpis.totalPayouts)}
          </div>
          <div className="text-[10px] text-zinc-500 font-mono mt-0.5 tabular-nums">
            {fmtMoney(kpis.paidOutTotal)} paid · {fmtMoney(kpis.unpaidTotal)} open
          </div>
        </div>

        <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5">
          <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Avg Sell-Through</span>
            <Calendar className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div className="text-lg sm:text-xl font-mono font-black tabular-nums text-white mt-1">
            {kpis.avgSellThrough}%
          </div>
          <div className="text-[10px] text-zinc-500 font-mono mt-0.5 tabular-nums">
            Expenses: {fmtMoney(kpis.totalExpenses)}
          </div>
        </div>

        <div
          className={`bg-[#090a0f] border rounded-2xl p-3.5 ${
            kpis.totalNet >= 0 ? 'border-emerald-500/40' : 'border-rose-500/40'
          }`}
        >
          <div className="text-[10px] font-mono font-bold text-zinc-400 uppercase tracking-wider flex items-center justify-between">
            <span>Net Promoter P/L</span>
            {kpis.totalNet >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
            )}
          </div>
          <div
            className={`text-lg sm:text-xl font-mono font-black tabular-nums mt-1 ${
              kpis.totalNet >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {kpis.totalNet >= 0 ? '+' : '-'}
            {fmtMoney(Math.abs(kpis.totalNet))}
          </div>
          <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
            {kpis.totalNet >= 0 ? 'Net profitable' : 'Net deficit'}
          </div>
        </div>
      </div>

      {/* Collapsible Venue Revenue & Bar Metrics Rollup (Hidden for Independent Promoters) */}
      {showVenueBarAnalyticsModule && (
        <div className="bg-[#090a0f] border border-amber-500/35 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowVenueBarAnalytics((prev) => !prev)}
            className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-zinc-900/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <Wine className="w-3.5 h-3.5" />
              </div>
              <div>
                <div className="text-[10.5px] font-mono font-black uppercase tracking-widest text-amber-400">
                  Venue Revenue &amp; Bar Metrics
                </div>
                <div className="text-[10px] text-zinc-500 font-mono">
                  {operatingConfig.operating_model === 'hybrid'
                    ? `Home Venue Shows Only (${venueBarRollup.rows.length} eligible · ${venueBarRollup.showsWithBarData} logged)`
                    : `In-House Room P&L Rollup (${venueBarRollup.showsWithBarData}/${venueBarRollup.rows.length} shows logged)`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span className="text-xs font-black text-emerald-300">
                True Net: {venueBarRollup.totalTrueNet >= 0 ? '+' : '-'}
                {fmtMoney(Math.abs(venueBarRollup.totalTrueNet))}
              </span>
              {showVenueBarAnalytics ? (
                <ChevronUp className="w-4 h-4 text-amber-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-amber-400" />
              )}
            </div>
          </button>

          {showVenueBarAnalytics && (
            <div className="px-4 pb-4 pt-3 border-t border-zinc-800/80 space-y-3.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <div className="bg-black border border-zinc-800/90 rounded-xl p-2.5">
                  <div className="text-[9px] font-mono text-zinc-500 uppercase">Gross Bar Ring</div>
                  <div className="text-sm font-mono font-black text-emerald-400 tabular-nums mt-0.5">
                    {fmtMoney(venueBarRollup.totalBarGross)}
                  </div>
                </div>
                <div className="bg-black border border-zinc-800/90 rounded-xl p-2.5">
                  <div className="text-[9px] font-mono text-zinc-500 uppercase">Avg Per-Head</div>
                  <div className="text-sm font-mono font-black text-amber-300 tabular-nums mt-0.5">
                    {fmtMoney(venueBarRollup.avgPerHead)}
                  </div>
                </div>
                <div className="bg-black border border-zinc-800/90 rounded-xl p-2.5">
                  <div className="text-[9px] font-mono text-zinc-500 uppercase">Bar Net</div>
                  <div className="text-sm font-mono font-black text-emerald-300 tabular-nums mt-0.5">
                    {fmtMoney(venueBarRollup.totalBarNet)}
                  </div>
                </div>
                <div className="bg-black border border-zinc-800/90 rounded-xl p-2.5">
                  <div className="text-[9px] font-mono text-zinc-500 uppercase">Misc Income</div>
                  <div className="text-sm font-mono font-black text-amber-200 tabular-nums mt-0.5">
                    {fmtMoney(venueBarRollup.totalMiscIncome)}
                  </div>
                </div>
                <div className="bg-black border border-zinc-800/90 rounded-xl p-2.5">
                  <div className="text-[9px] font-mono text-zinc-500 uppercase">House Labor &amp; Ops</div>
                  <div className="text-sm font-mono font-black text-rose-400 tabular-nums mt-0.5">
                    -{fmtMoney(venueBarRollup.totalHouseCosts)}
                  </div>
                </div>
                <div
                  className={`bg-black border rounded-xl p-2.5 ${
                    venueBarRollup.totalTrueNet >= 0 ? 'border-emerald-500/40' : 'border-rose-500/40'
                  }`}
                >
                  <div className="text-[9px] font-mono text-amber-400 uppercase font-bold">
                    True Net Profit
                  </div>
                  <div
                    className={`text-sm font-mono font-black tabular-nums mt-0.5 ${
                      venueBarRollup.totalTrueNet >= 0 ? 'text-emerald-300' : 'text-rose-400'
                    }`}
                  >
                    {venueBarRollup.totalTrueNet >= 0 ? '+' : '-'}
                    {fmtMoney(Math.abs(venueBarRollup.totalTrueNet))}
                  </div>
                </div>
              </div>

              {venueBarRollup.rows.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-zinc-800/80">
                  <table className="w-full text-left border-collapse font-mono text-[11px]">
                    <thead>
                      <tr className="bg-black/70 border-b border-zinc-800/90 text-[9px] uppercase tracking-wider text-zinc-400">
                        <th className="py-2 px-3">Home Show</th>
                        <th className="py-2 px-2.5 text-right">Bar Ring</th>
                        <th className="py-2 px-2.5 text-right">Per-Head</th>
                        <th className="py-2 px-2.5 text-right">Misc</th>
                        <th className="py-2 px-2.5 text-right">House Costs</th>
                        <th className="py-2 px-3 text-right">True Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {venueBarRollup.rows.map((item) => (
                        <tr
                          key={`vb-${item.row.id}`}
                          className="hover:bg-zinc-900/40 transition-colors"
                        >
                          <td className="py-2 px-3">
                            <div className="font-bold text-zinc-200 truncate max-w-[180px]">
                              {item.row.name}
                            </div>
                            <div className="text-[9.5px] text-zinc-500">
                              {item.row.date || 'TBA'} · Door Net {item.row.netProfit >= 0 ? '+' : '-'}
                              {fmtMoney(Math.abs(item.row.netProfit), item.row.currency)}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-emerald-400 whitespace-nowrap">
                            {item.barGross > 0 ? fmtMoney(item.barGross, item.row.currency) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-amber-300 whitespace-nowrap">
                            {item.perHead > 0 ? fmtMoney(item.perHead, item.row.currency) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-zinc-300 whitespace-nowrap">
                            {item.miscIncome > 0 ? fmtMoney(item.miscIncome, item.row.currency) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-rose-400 whitespace-nowrap">
                            {item.houseCosts > 0 ? `-${fmtMoney(item.houseCosts, item.row.currency)}` : '—'}
                          </td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums font-black whitespace-nowrap ${
                              item.trueNet >= 0 ? 'text-emerald-300' : 'text-rose-400'
                            }`}
                          >
                            {item.trueNet >= 0 ? '+' : '-'}
                            {fmtMoney(Math.abs(item.trueNet), item.row.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Controls Bar: Sub-view Switch, Date Range Filters, Search & Exports */}
      <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Sub-view segmented control */}
          <div className="inline-flex items-center p-1 bg-black border border-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => setSubView('shows')}
              className={`px-3 py-1.5 rounded-lg font-mono text-[10.5px] font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all ${
                subView === 'shows'
                  ? 'bg-amber-400 text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Show P&amp;L ({filteredShows.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('payouts')}
              className={`px-3 py-1.5 rounded-lg font-mono text-[10.5px] font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all ${
                subView === 'payouts'
                  ? 'bg-emerald-400 text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              1099 Payouts ({filteredPayouts.length})
            </button>
          </div>

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportPnlCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-3 h-3 text-amber-400" />
              P&amp;L CSV
            </button>
            <button
              type="button"
              onClick={handleExport1099Csv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-3 h-3 text-emerald-400" />
              1099 CSV
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-400 hover:text-black border border-amber-500/40 text-amber-300 font-mono text-[10px] font-black uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
            >
              <FileText className="w-3 h-3" />
              PDF Report
            </button>
          </div>
        </div>

        {/* Date Filter Pills + Search */}
        <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: 'ytd', label: 'This Year' },
                { id: 'last90', label: 'Last 90d' },
                { id: 'upcoming', label: 'Upcoming' },
                { id: 'settled', label: 'Settled' },
              ] as Array<{ id: DateRangeFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeFilter(opt.id)}
                className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-all border ${
                  rangeFilter === opt.id
                    ? 'bg-amber-400/15 border-amber-400/70 text-amber-300'
                    : 'bg-black border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search show, venue, or artist..."
              className="w-full bg-black border border-zinc-800 focus:border-amber-400/70 rounded-xl pl-8 pr-3 py-1.5 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Main Data View */}
      {subView === 'shows' ? (
        <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl overflow-hidden">
          {filteredShows.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <p className="text-xs font-mono font-bold text-zinc-300">
                No shows match this ledger view yet
              </p>
              <p className="text-[11px] text-zinc-500">
                Create shows in Workspace or settle past dates to build your season P&amp;L history.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/90 bg-black/60 text-[9.5px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                    <th className="py-2.5 px-3.5">Show &amp; Venue</th>
                    <th className="py-2.5 px-3 text-right">Sell-Thru</th>
                    <th className="py-2.5 px-3 text-right">Gross</th>
                    <th className="py-2.5 px-3 text-right">Expenses</th>
                    <th className="py-2.5 px-3 text-right">Payouts</th>
                    <th className="py-2.5 px-3 text-right">Net P/L</th>
                    <th className="py-2.5 px-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono text-xs">
                  {filteredShows.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-zinc-900/40 transition-colors"
                    >
                      <td className="py-3 px-3.5 min-w-[180px]">
                        <div className="font-bold text-white truncate max-w-[220px]">
                          {row.name}
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-0.5 truncate max-w-[220px]">
                          {row.date || 'Date TBA'} · {row.venueName} ·{' '}
                          <span
                            className={
                              row.isSettled
                                ? 'text-emerald-400'
                                : row.hasSettlementRecord
                                  ? 'text-amber-400'
                                  : 'text-zinc-500'
                            }
                          >
                            {row.isSettled
                              ? 'Settled'
                              : row.hasSettlementRecord
                                ? 'In Progress'
                                : 'Projected'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        <div className="text-zinc-200 font-bold">{row.sellThroughPct}%</div>
                        <div className="text-[10px] text-zinc-500">
                          {row.ticketsSold}/{row.capacity || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-emerald-400 font-bold whitespace-nowrap">
                        {fmtMoney(row.grossRevenue, row.currency)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-zinc-300 whitespace-nowrap">
                        {fmtMoney(row.expenses, row.currency)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-amber-300 whitespace-nowrap">
                        {fmtMoney(row.bandPayouts, row.currency)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right tabular-nums font-black whitespace-nowrap ${
                          row.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        {row.netProfit >= 0 ? '+' : '-'}
                        {fmtMoney(Math.abs(row.netProfit), row.currency)}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        {onOpenSettlement && (
                          <button
                            type="button"
                            onClick={() => onOpenSettlement(row.rawEvent)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-400 hover:text-black border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors"
                          >
                            <Receipt className="w-3 h-3" />
                            Settle
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[#090a0f] border border-zinc-800/90 rounded-2xl overflow-hidden">
          {filteredPayouts.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <p className="text-xs font-mono font-bold text-zinc-300">
                No artist payouts logged yet
              </p>
              <p className="text-[11px] text-zinc-500">
                Accept offers or mark bands paid in Show Settlement to build your 1099 payout register.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/90 bg-black/60 text-[9.5px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                    <th className="py-2.5 px-3.5">Artist / Payee</th>
                    <th className="py-2.5 px-3">Show &amp; Date</th>
                    <th className="py-2.5 px-3">Method</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono text-xs">
                  {filteredPayouts.map((p) => (
                    <tr key={p.key} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3 px-3.5 font-bold text-white whitespace-nowrap">
                        {p.bandName}
                      </td>
                      <td className="py-3 px-3 text-zinc-400">
                        <div className="text-zinc-200 truncate max-w-[200px]">{p.showName}</div>
                        <div className="text-[10px] text-zinc-500">{p.date || 'Date TBA'}</div>
                      </td>
                      <td className="py-3 px-3 text-zinc-300 whitespace-nowrap text-[11px]">
                        {p.method}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-black text-amber-300 whitespace-nowrap">
                        {fmtMoney(p.amount, p.currency)}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase ${
                            p.paid ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {p.paid ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Paid
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" /> Open
                            </>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
