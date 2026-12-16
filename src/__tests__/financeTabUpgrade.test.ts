import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  FX_TO_USD,
  convertCurrencyAmount,
  computeConvertedTotal,
  filterExpensesForBand,
  filterRecordsForBand,
  getExpensesStorageKey,
  getSalesGoalStorageKey,
  getTeamSplitsStorageKey,
  getScheduledExportsStorageKey,
  getLiveTodayDate,
  filterRecordsByTimeframe,
  deriveTeamSplitMembers,
  computeLocationYieldFromShows,
  computePromoterSplitsVarianceFromSettlements,
  computeStockVelocityRunway,
  safeFiniteNumber,
  safeDivide,
  safePercentage,
  clampSplitRate,
  sanitizeSupabaseUpdatePayload,
} from '../utils/financeHelpers';
import {
  escapeCsvCell,
  buildCsvString,
  buildExcelSpreadsheetXml,
  generateFinancialPdfBlob,
  triggerSafeFileDownload,
} from '../utils/financeExport';
import { BandExpense, InventoryItem, Sale, Show, ShowSettlementRecord } from '../types';

describe('financeTabUpgrade', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Multi-band scoping & storage keys', () => {
    it('generates distinct scoped storage keys per band ID', () => {
      expect(getExpensesStorageKey('band-1')).toBe('nexus_core_band-1_expenses');
      expect(getExpensesStorageKey('band-2')).toBe('nexus_core_band-2_expenses');
      expect(getSalesGoalStorageKey('band-1')).toBe('nexus_core_band-1_sales_goal');
      expect(getTeamSplitsStorageKey('band-1')).toBe('nexus_core_finance_team_splits_band-1');
      expect(getScheduledExportsStorageKey('band-1')).toBe('nexus_core_scheduled_exports_band-1');
    });

    it('filters expenses strictly to activeBandId while preserving untagged legacy records', () => {
      const expenses: BandExpense[] = [
        { id: 'e1', band_id: 'band-a', description: 'Gas', amount: 40, date: '2026-06-01' },
        { id: 'e2', band_id: 'band-b', description: 'Hotel', amount: 180, date: '2026-06-01' },
        { id: 'e3', description: 'Legacy Strings', amount: 25, date: '2026-06-01' },
      ];
      const scopedA = filterExpensesForBand(expenses, 'band-a');
      expect(scopedA.map((e) => e.id)).toEqual(['e1', 'e3']);

      const scopedB = filterExpensesForBand(expenses, 'band-b');
      expect(scopedB.map((e) => e.id)).toEqual(['e2', 'e3']);
    });
  });

  describe('FX-normalized cross-currency math', () => {
    it('prevents 1:1 USD + JPY summation by normalizing via FX_TO_USD', () => {
      expect(convertCurrencyAmount(100, 'USD', 'USD')).toBe(100);
      const jpyToUsd = convertCurrencyAmount(10000, 'JPY', 'USD');
      expect(jpyToUsd).toBeCloseTo(10000 * FX_TO_USD.JPY, 2);

      const summary = computeConvertedTotal(
        [
          { amount: 100, currency: 'USD' },
          { amount: 10000, currency: 'JPY' },
        ],
        'USD'
      );
      expect(summary.hasMixedCurrencies).toBe(true);
      expect(summary.buckets).toHaveLength(2);
      // Must NOT sum 100 + 10000 = 10100!
      expect(summary.convertedTotal).toBeCloseTo(100 + 10000 * FX_TO_USD.JPY, 2);
      expect(summary.convertedTotal).toBeLessThan(200);
    });
  });

  describe('Live clock timeframe filtering', () => {
    it('filters records relative to the live current clock instead of stale 2026-05-24', () => {
      const fakeNow = new Date('2026-12-12T12:00:00.000Z');
      const liveDate = getLiveTodayDate(fakeNow);
      expect(liveDate.getFullYear()).toBe(2026);
      expect(liveDate.getMonth()).toBe(11);

      const items = [
        { id: 'recent', created_at: '2026-12-10T10:00:00.000Z' },
        { id: 'old-may', created_at: '2026-05-23T10:00:00.000Z' },
      ];
      const last7 = filterRecordsByTimeframe(items, (i) => i.created_at, '7days', fakeNow);
      expect(last7.map((i) => i.id)).toEqual(['recent']);
    });
  });

  describe('Real team split derivation', () => {
    it('derives splits from bandLineup and crewMembers without Sarah or Alex stubs', () => {
      const members = deriveTeamSplitMembers({
        bandId: 'band-x',
        bandName: 'Virulent Excision',
        bandLineup: [
          { id: 'm1', name: 'Marcus', role: 'Vocals', commissionRate: 15 },
          { id: 'm2', name: 'Devon', role: 'Drums', commissionRate: 15 },
        ],
        crewMembers: [{ id: 'c1', name: 'Toby', role: 'TM / Merch', commissionRate: 10 }],
      });

      expect(members.some((m) => m.name.includes('Sarah') || m.name.includes('Alex'))).toBe(false);
      expect(members).toHaveLength(4); // 2 band + 1 crew + 1 band fund
      const fund = members.find((m) => m.isFund);
      expect(fund?.name).toBe('Virulent Excision Fund');
      expect(fund?.commissionRate).toBe(60); // 100 - (15 + 15 + 10)
    });

    it('respects persisted commission overrides in localStorage per band', () => {
      localStorage.setItem(
        getTeamSplitsStorageKey('band-override'),
        JSON.stringify([{ id: 'm1', commissionRate: 25 }])
      );
      const members = deriveTeamSplitMembers({
        bandId: 'band-override',
        bandName: 'Dethrone',
        bandLineup: [{ id: 'm1', name: 'Elena', role: 'Bass', commissionRate: 5 }],
      });
      expect(members[0].commissionRate).toBe(25);
    });
  });

  describe('Location yield, settlement variance, and stock velocity', () => {
    it('computes live location yield from shows and matched sales', () => {
      const shows: Show[] = [
        {
          id: 'sh-1',
          name: 'Club Chaos',
          city: 'Seattle',
          state_province: 'WA',
          date: '2026-12-01',
          revenue: 500,
          actual_attendance: 100,
          currency: 'USD',
          created_at: '2026-12-01T00:00:00Z',
          status: 'Confirmed',
        },
      ];
      const sales: Sale[] = [
        {
          id: 's1',
          show_id: 'sh-1',
          item_name: 'Tour Tee',
          item_type: 'Multiple',
          amount: 25,
          quantity: 4,
          payment_method: 'CASH',
          created_at: '2026-12-01T22:00:00Z',
          currency: 'USD',
        },
      ];
      const yieldRows = computeLocationYieldFromShows(shows, sales, 'USD');
      expect(yieldRows).toHaveLength(1);
      expect(yieldRows[0].city).toBe('SEATTLE, WA');
      expect(yieldRows[0].totalRevenueConverted).toBe(500);
      expect(yieldRows[0].yieldPerHead).toBe(5);
    });

    it('computes promoter splits variance from real settlements', () => {
      const settlements: ShowSettlementRecord[] = [
        {
          show_id: 'sh-1',
          show_name: 'Club Chaos',
          gross_merch_sales: 800,
          show_guarantee: 500,
          variance_penalty_total: 40,
          net_venue_cut: 160,
          band_net_payout: 600,
          currency: 'USD',
          created_at: '2026-12-01T23:00:00Z',
          status: 'Closed',
        },
      ];
      const audit = computePromoterSplitsVarianceFromSettlements([], settlements, 'USD');
      expect(audit.settledCount).toBe(1);
      expect(audit.varianceCount).toBe(1);
      expect(audit.totalGuarantees).toBe(500);
      expect(audit.totalVenueCut).toBe(160);
      expect(audit.totalNetPayout).toBe(600);
      expect(audit.flaggedShows[0].varianceAmount).toBe(40);
    });

    it('computes stock velocity runway and critical reorder status', () => {
      const inventory: InventoryItem[] = [
        {
          id: 'inv-1',
          name: 'Death Hoodie',
          item_type: 'Multiple',
          status: 'Critical',
          price: 55,
          table_stock: 4,
          van_stock: 2,
          low_threshold: 10,
        },
      ];
      const sales: Sale[] = [
        {
          id: 's1',
          item_name: 'Death Hoodie',
          item_type: 'Multiple',
          amount: 55,
          quantity: 14,
          payment_method: 'CARD',
          created_at: '2026-12-10T20:00:00Z',
        },
      ];
      const velocity = computeStockVelocityRunway(inventory, sales, '7days');
      expect(velocity).toHaveLength(1);
      expect(velocity[0].soldCount).toBe(14);
      expect(velocity[0].dailyVelocity).toBe(2);
      expect(velocity[0].daysRunway).toBe(3); // 6 remaining / 2 per day
      expect(velocity[0].status).toBe('Critical');
    });
  });

  describe('Real export builders (CSV, Excel XML, PDF)', () => {
    it('escapes CSV formulas/quotes safely with UTF-8 BOM', () => {
      expect(escapeCsvCell('Hello "World"')).toBe('"Hello ""World"""');
      const csv = buildCsvString(['Col A', 'Col B'], [['Row 1', 42.5]]);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('"Col A","Col B"');
      expect(csv).toContain('"Row 1","42.5"');
    });

    it('builds valid SpreadsheetML XML (.xls) workbook markup', () => {
      const xml = buildExcelSpreadsheetXml('Tour Ledger', ['Item', 'Amount'], [['Merch Tee', 30]]);
      expect(xml).toContain('<Workbook');
      expect(xml).toContain('ss:Name="Tour Ledger"');
      expect(xml).toContain('<Data ss:Type="Number">30</Data>');
      expect(xml).toContain('<Data ss:Type="String">Merch Tee</Data>');
    });

    it('generates a real non-empty application/pdf Blob via jsPDF', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const blob = generateFinancialPdfBlob({
        bandName: 'Virulent Excision',
        reportType: 'full_tour',
        currency: 'USD',
        footerText: 'Confidential',
        sections: [{ title: 'Summary', lines: ['Merch Revenue: $1,250.00'] }],
      });
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe('application/pdf');
      expect(blob.size).toBeGreaterThan(500);
    });

    it('routes Capacitor native WebView exports through native share/clipboard without broken <a download> anchor clicks', async () => {
      const originalWindow = (globalThis as any).window;
      const originalDocument = (globalThis as any).document;
      const writeFile = vi.fn().mockResolvedValue({ uri: 'file:///cache/tour_report.csv' });
      const share = vi.fn().mockResolvedValue(undefined);
      const createElement = vi.fn();
      const notify = vi.fn();

      (globalThis as any).window = {
        Capacitor: {
          isNativePlatform: () => true,
          Plugins: {
            Filesystem: { writeFile },
            Share: { share },
          },
        },
      };
      (globalThis as any).document = { createElement };

      try {
        const result = await triggerSafeFileDownload({
          content: 'Date,Revenue\n2026-12-01,250',
          filename: 'tour_report.csv',
          mimeType: 'text/csv;charset=utf-8;',
          triggerNotification: notify,
        });

        expect(result).toBe('shared');
        expect(writeFile).toHaveBeenCalledTimes(1);
        expect(share).toHaveBeenCalledWith(
          expect.objectContaining({
            url: 'file:///cache/tour_report.csv',
          })
        );
        expect(createElement).not.toHaveBeenCalledWith('a');
      } finally {
        if (originalWindow === undefined) {
          delete (globalThis as any).window;
        } else {
          (globalThis as any).window = originalWindow;
        }
        if (originalDocument === undefined) {
          delete (globalThis as any).document;
        } else {
          (globalThis as any).document = originalDocument;
        }
      }
    });
  });

  describe('Division-by-zero, NaN/null safety, and strict band isolation', () => {
    it('guards division, percentages, split clamping, and Supabase update payloads against NaN/Infinity/null', () => {
      expect(safeFiniteNumber(NaN, 0)).toBe(0);
      expect(safeFiniteNumber(Infinity, 5)).toBe(5);
      expect(safeFiniteNumber('42.5', 0)).toBe(42.5);

      expect(safeDivide(100, 0, 0)).toBe(0);
      expect(safeDivide(100, NaN, 0)).toBe(0);
      expect(safeDivide(75, 3, 0)).toBe(25);

      expect(safePercentage(50, 0)).toBeNull();
      expect(safePercentage(25, 100)).toBe(25);

      expect(clampSplitRate(-15)).toBe(0);
      expect(clampSplitRate(180)).toBe(100);
      expect(clampSplitRate(NaN)).toBe(0);
      expect(clampSplitRate(33.333)).toBe(33.33);

      const cleaned = sanitizeSupabaseUpdatePayload({
        band_id: 'band-1',
        amount: 45,
        stripe_account_id: null,
        notes: undefined,
        badNumber: NaN,
        infNumber: Infinity,
      });
      expect(cleaned).toEqual({
        band_id: 'band-1',
        amount: 45,
      });
    });

    it('rejects cross-band records strictly via filterRecordsForBand', () => {
      const records = [
        { id: 'r1', band_id: 'band-a' },
        { id: 'r2', band_id: 'band-b' },
        { id: 'r3', bandId: 'band-a' },
        { id: 'r4' },
      ];
      expect(filterRecordsForBand(records, 'band-a').map((r) => r.id)).toEqual(['r1', 'r3', 'r4']);
      expect(filterRecordsForBand(records, 'band-b').map((r) => r.id)).toEqual(['r2', 'r4']);
    });
  });
});
