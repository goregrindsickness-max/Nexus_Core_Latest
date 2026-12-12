import { BandExpense, InventoryItem, Sale, Show, ShowSettlementRecord } from '../types';
import { CurrencyCode, groupAmountsByCurrency, normalizeCurrencyCode } from './localePreferences';

/**
 * Static approximate FX rates relative to 1 USD for cross-currency summary estimation.
 * Native currency buckets are always kept intact alongside any FX-normalized estimate.
 */
export const FX_TO_USD: Record<CurrencyCode, number> = {
  USD: 1.0,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.73,
  AUD: 0.65,
  MXN: 0.052,
  JPY: 0.0067,
  CHF: 1.13,
  SEK: 0.095,
  BRL: 0.18,
  NZD: 0.6,
};

export function convertCurrencyAmount(
  amount: number,
  fromCurrency?: string | null,
  toCurrency?: string | null
): number {
  const safe = Number(amount);
  if (!Number.isFinite(safe)) return 0;
  const from = normalizeCurrencyCode(fromCurrency, 'USD');
  const to = normalizeCurrencyCode(toCurrency, 'USD');
  if (from === to) return safe;
  const fromRate = FX_TO_USD[from] ?? 1;
  const toRate = FX_TO_USD[to] ?? 1;
  const usdValue = safe * fromRate;
  return toRate > 0 ? usdValue / toRate : usdValue;
}

export function getExpensesStorageKey(bandOrUserId?: string | null): string {
  const suffix = String(bandOrUserId || '').trim() || 'offline';
  return `nexus_core_${suffix}_expenses`;
}

export function getSalesGoalStorageKey(bandOrUserId?: string | null): string {
  const suffix = String(bandOrUserId || '').trim() || 'offline';
  return `nexus_core_${suffix}_sales_goal`;
}

export function getTeamSplitsStorageKey(bandId?: string | null): string {
  const suffix = String(bandId || '').trim() || 'default';
  return `nexus_core_finance_team_splits_${suffix}`;
}

export function getScheduledExportsStorageKey(bandId?: string | null): string {
  const suffix = String(bandId || '').trim() || 'default';
  return `nexus_core_scheduled_exports_${suffix}`;
}

export function filterExpensesForBand(
  expenses: BandExpense[] = [],
  bandId?: string | null
): BandExpense[] {
  if (!Array.isArray(expenses)) return [];
  if (!bandId) {
    return expenses.filter((e) => !e?.band_id);
  }
  return expenses.filter((e) => !e?.band_id || e.band_id === bandId);
}

export function computeConvertedTotal(
  entries: Array<{ amount: number; currency?: string | null }>,
  targetCurrency: string
): {
  targetCurrency: CurrencyCode;
  convertedTotal: number;
  hasMixedCurrencies: boolean;
  buckets: ReturnType<typeof groupAmountsByCurrency>;
} {
  const normalizedTarget = normalizeCurrencyCode(targetCurrency, 'USD');
  const buckets = groupAmountsByCurrency(entries, normalizedTarget);
  const convertedTotal = (entries || []).reduce((sum, entry) => {
    const val = Number(entry?.amount) || 0;
    return sum + convertCurrencyAmount(val, entry?.currency || normalizedTarget, normalizedTarget);
  }, 0);
  const hasMixedCurrencies =
    buckets.length > 1 || (buckets.length === 1 && buckets[0].currency !== normalizedTarget);

  return {
    targetCurrency: normalizedTarget,
    convertedTotal,
    hasMixedCurrencies,
    buckets,
  };
}

export function getLiveTodayDate(nowInput?: Date): Date {
  return nowInput instanceof Date && !Number.isNaN(nowInput.getTime()) ? nowInput : new Date();
}

export function filterRecordsByTimeframe<T>(
  records: T[],
  getDateStr: (item: T) => string | undefined | null,
  timeframe: '7days' | '30days' | 'full',
  nowInput?: Date
): T[] {
  if (timeframe === 'full') return records || [];
  const today = getLiveTodayDate(nowInput);
  const daysLimit = timeframe === '7days' ? 7 : 30;
  const cutoffDate = new Date(today.getTime() - daysLimit * 24 * 60 * 60 * 1000);
  return (records || []).filter((item) => {
    const raw = getDateStr(item);
    if (!raw) return false;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return false;
    return d >= cutoffDate && d <= today;
  });
}

export interface FinanceTeamSplitMember {
  id: string;
  name: string;
  role: string;
  commissionRate: number;
  isFund?: boolean;
}

export function deriveTeamSplitMembers({
  bandId,
  bandName,
  bandLineup,
  crewMembers,
  lineupText,
}: {
  bandId?: string | null;
  bandName?: string;
  bandLineup?: Array<{ id?: string; name?: string; role?: string; commissionRate?: number }>;
  crewMembers?: Array<{ id?: string; name?: string; role?: string; commissionRate?: number }>;
  lineupText?: string;
}): FinanceTeamSplitMember[] {
  const storageKey = getTeamSplitsStorageKey(bandId);
  let savedMap = new Map<string, number>();
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((entry: any) => {
            if (entry?.id && Number.isFinite(Number(entry.commissionRate))) {
              savedMap.set(String(entry.id), Number(entry.commissionRate));
            }
          });
        }
      }
    } catch {
      // ignore invalid cache
    }
  }

  const seenIds = new Set<string>();
  const roster: FinanceTeamSplitMember[] = [];

  const pushMember = (raw: any, defaultRole: string, prefix: string, idx: number) => {
    const cleanName = String(raw?.name || '').trim();
    if (!cleanName) return;
    const id = String(raw?.id || `${prefix}-${idx}-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
    if (seenIds.has(id)) return;
    seenIds.add(id);
    const savedRate = savedMap.get(id);
    roster.push({
      id,
      name: cleanName,
      role: String(raw?.role || defaultRole).trim() || defaultRole,
      commissionRate:
        savedRate !== undefined
          ? savedRate
          : Number.isFinite(Number(raw?.commissionRate))
            ? Number(raw.commissionRate)
            : 0,
    });
  };

  (bandLineup || []).forEach((m, i) => pushMember(m, 'Band Member', 'member', i));
  (crewMembers || []).forEach((c, i) => pushMember(c, 'Tour Crew', 'crew', i));

  if (roster.length === 0 && lineupText && lineupText.trim()) {
    lineupText
      .split(/[\n,;]+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 8)
      .forEach((entry, i) => {
        const [namePart, rolePart] = entry.split(/[-–—:()]/).map((s) => s.trim());
        if (namePart) {
          pushMember({ name: namePart, role: rolePart || 'Lineup Member' }, 'Lineup Member', 'lineup', i);
        }
      });
  }

  const fundId = `band-fund-${bandId || 'default'}`;
  const assignedPct = roster.reduce((sum, m) => sum + (m.commissionRate || 0), 0);
  const savedFundRate = savedMap.get(fundId);
  const fundRate =
    savedFundRate !== undefined
      ? savedFundRate
      : Math.max(0, Math.min(100, Number((100 - assignedPct).toFixed(1))));

  roster.push({
    id: fundId,
    name: `${bandName?.trim() || 'Band'} Fund`,
    role: 'Primary Operating Split',
    commissionRate: roster.length === 0 && savedFundRate === undefined ? 100 : fundRate,
    isFund: true,
  });

  return roster;
}

export interface LocationYieldNode {
  city: string;
  showCount: number;
  totalRevenueConverted: number;
  yieldPerShow: number;
  yieldPerHead: number | null;
  currency: CurrencyCode;
}

export function computeLocationYieldFromShows(
  shows: Show[] = [],
  sales: Sale[] = [],
  targetCurrency: string = 'USD'
): LocationYieldNode[] {
  const normTarget = normalizeCurrencyCode(targetCurrency, 'USD');
  const cityMap = new Map<
    string,
    { city: string; showCount: number; revenue: number; attendance: number }
  >();

  (shows || []).forEach((show) => {
    const cityLabel = [show.city, show.state_province]
      .filter((p) => typeof p === 'string' && p.trim().length > 0)
      .join(', ')
      .trim() || show.venue_name || show.name || 'Location TBA';
    const key = cityLabel.toUpperCase();

    const showDate = (show.date || show.show_date || '').split('T')[0];
    const matchingSales = (sales || []).filter((s) => {
      if (s.show_id && s.show_id === show.id) return true;
      const sDate = (s.created_at || '').split('T')[0];
      return Boolean(showDate && sDate === showDate);
    });

    const merchTotal = matchingSales.reduce((sum, s) => {
      const amt = (Number(s.amount) || 0) * (Number(s.quantity) || 1);
      return sum + convertCurrencyAmount(amt, s.currency || normTarget, normTarget);
    }, 0);
    const showRev = Number(show.revenue || show.guarantee_amount || 0);
    const showRevConverted = convertCurrencyAmount(
      showRev,
      show.settlement_currency || show.currency || normTarget,
      normTarget
    );
    const combined = Math.max(merchTotal, showRevConverted) || merchTotal;
    const attn = Number(show.actual_attendance || 0);

    const existing = cityMap.get(key) || {
      city: key,
      showCount: 0,
      revenue: 0,
      attendance: 0,
    };
    existing.showCount += 1;
    existing.revenue += combined;
    existing.attendance += attn;
    cityMap.set(key, existing);
  });

  return Array.from(cityMap.values())
    .map((entry) => ({
      city: entry.city,
      showCount: entry.showCount,
      totalRevenueConverted: Number(entry.revenue.toFixed(2)),
      yieldPerShow: Number((entry.revenue / Math.max(1, entry.showCount)).toFixed(2)),
      yieldPerHead:
        entry.attendance > 0 ? Number((entry.revenue / entry.attendance).toFixed(2)) : null,
      currency: normTarget,
    }))
    .sort((a, b) => b.totalRevenueConverted - a.totalRevenueConverted)
    .slice(0, 6);
}

export interface PromoterSplitAuditResult {
  settledCount: number;
  validatedCount: number;
  varianceCount: number;
  totalGuarantees: number;
  totalVenueCut: number;
  totalNetPayout: number;
  currency: CurrencyCode;
  flaggedShows: Array<{
    showId: string;
    label: string;
    varianceAmount: number;
    currency: CurrencyCode;
  }>;
}

export function computePromoterSplitsVarianceFromSettlements(
  shows: Show[] = [],
  settlements: ShowSettlementRecord[] = [],
  targetCurrency: string = 'USD'
): PromoterSplitAuditResult {
  const normTarget = normalizeCurrencyCode(targetCurrency, 'USD');
  const showById = new Map<string, Show>();
  (shows || []).forEach((s) => {
    if (s?.id) showById.set(s.id, s);
  });

  const combinedRecords: ShowSettlementRecord[] = [...(settlements || [])];
  const coveredShowIds = new Set(combinedRecords.map((r) => r.show_id));

  (shows || []).forEach((show) => {
    if (!coveredShowIds.has(show.id) && (show.status === 'Closed' || show.is_settled || show.settlement_data)) {
      const sd = show.settlement_data || {};
      combinedRecords.push({
        show_id: show.id,
        created_at: show.settled_at || show.date || show.created_at,
        gross_merch_sales: Number(sd.gross_merch_sales || 0),
        show_guarantee: Number(sd.show_guarantee ?? show.guarantee_amount ?? 0),
        variance_penalty_total: Number(sd.variance_penalty_total || 0),
        net_venue_cut: Number(sd.net_venue_cut || 0),
        band_net_payout: Number(sd.band_net_payout ?? show.revenue ?? 0),
        currency: sd.currency || show.settlement_currency || show.currency || normTarget,
        status: show.status || 'Closed',
        show_name: show.festival_name || show.name,
        city: show.city,
        date: show.date,
      });
    }
  });

  let validatedCount = 0;
  let varianceCount = 0;
  let totalGuarantees = 0;
  let totalVenueCut = 0;
  let totalNetPayout = 0;
  const flaggedShows: PromoterSplitAuditResult['flaggedShows'] = [];

  combinedRecords.forEach((rec) => {
    const linked = showById.get(rec.show_id);
    const recCurrency = normalizeCurrencyCode(
      rec.currency || linked?.settlement_currency || linked?.currency,
      normTarget
    );
    const guarantee = convertCurrencyAmount(rec.show_guarantee || 0, recCurrency, normTarget);
    const venueCut = convertCurrencyAmount(rec.net_venue_cut || 0, recCurrency, normTarget);
    const netPayout = convertCurrencyAmount(rec.band_net_payout || 0, recCurrency, normTarget);
    const penalty = convertCurrencyAmount(rec.variance_penalty_total || 0, recCurrency, normTarget);

    totalGuarantees += guarantee;
    totalVenueCut += venueCut;
    totalNetPayout += netPayout;

    if (penalty > 0) {
      varianceCount += 1;
      flaggedShows.push({
        showId: rec.show_id,
        label: rec.show_name || linked?.name || rec.city || 'Settled Show',
        varianceAmount: Number(penalty.toFixed(2)),
        currency: normTarget,
      });
    } else {
      validatedCount += 1;
    }
  });

  return {
    settledCount: combinedRecords.length,
    validatedCount,
    varianceCount,
    totalGuarantees: Number(totalGuarantees.toFixed(2)),
    totalVenueCut: Number(totalVenueCut.toFixed(2)),
    totalNetPayout: Number(totalNetPayout.toFixed(2)),
    currency: normTarget,
    flaggedShows,
  };
}

export interface StockVelocityItem {
  id: string;
  name: string;
  tableStock: number;
  vanStock: number;
  totalStock: number;
  soldCount: number;
  dailyVelocity: number;
  daysRunway: number | null;
  status: 'Critical' | 'Warning' | 'Healthy';
  runwayFillPct: number;
}

export function computeStockVelocityRunway(
  inventory: InventoryItem[] = [],
  sales: Sale[] = [],
  timeframe: '7days' | '30days' | 'full' = '30days'
): StockVelocityItem[] {
  const daysWindow = timeframe === '7days' ? 7 : timeframe === '30days' ? 30 : 60;

  return (inventory || [])
    .map((item) => {
      const soldCount = (sales || []).reduce((sum, s) => {
        if (s.refunded) return sum;
        if (s.item_name === item.name) {
          return sum + (Number(s.quantity) || 1);
        }
        if (Array.isArray(s.cart_items)) {
          const matched = s.cart_items
            .filter((ci) => ci.item_id === item.id || ci.name === item.name)
            .reduce((acc, ci) => acc + (Number(ci.quantity) || 1), 0);
          return sum + matched;
        }
        return sum;
      }, 0);

      const tableStock = Number(item.table_stock) || 0;
      const vanStock = Number(item.van_stock) || 0;
      const totalStock = tableStock + vanStock;
      const dailyVelocity = Number((soldCount / daysWindow).toFixed(2));
      const daysRunway = dailyVelocity > 0 ? Math.max(0, Math.round(totalStock / dailyVelocity)) : null;

      let status: 'Critical' | 'Warning' | 'Healthy' = 'Healthy';
      const lowThreshold = Number(item.low_threshold) || 25;
      if (tableStock <= 10 || (daysRunway !== null && daysRunway <= 3)) {
        status = 'Critical';
      } else if (tableStock <= lowThreshold || (daysRunway !== null && daysRunway <= 7)) {
        status = 'Warning';
      }

      const runwayFillPct =
        daysRunway !== null
          ? Math.max(5, Math.min(100, Math.round((daysRunway / 30) * 100)))
          : Math.max(10, Math.min(100, Math.round((totalStock / Math.max(1, item.initial_batch_size || 50)) * 100)));

      return {
        id: item.id,
        name: item.name,
        tableStock,
        vanStock,
        totalStock,
        soldCount,
        dailyVelocity,
        daysRunway,
        status,
        runwayFillPct,
      };
    })
    .sort((a, b) => {
      if (a.daysRunway !== null && b.daysRunway !== null) {
        return a.daysRunway - b.daysRunway;
      }
      if (a.daysRunway !== null) return -1;
      if (b.daysRunway !== null) return 1;
      return b.soldCount - a.soldCount;
    });
}
