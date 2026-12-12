import { describe, expect, it } from 'vitest';
import {
  buildBandScopedStorageKey,
  buildVipKioskUrl,
  buildVipVoucherCode,
  calculatePosTotals,
  computeBoothHudMetrics,
  deductInventoryForCart,
  filterSalesFeed,
  getDeterministicMemberPassNumber,
  isCompSale,
  resolveBandSalesReps,
  verifyVipVoucherCode,
} from '../utils/salesPosHelpers';
import { CashTransaction, InventoryItem, LoyaltyMember, Sale } from '../types';

describe('salesPosHelpers', () => {
  describe('buildBandScopedStorageKey', () => {
    it('isolates storage keys cleanly per band ID', () => {
      expect(buildBandScopedStorageKey('nexus_pos_bundles', 'band-alpha')).toBe('nexus_pos_bundles_band-alpha');
      expect(buildBandScopedStorageKey('nexus_pos_bundles', 'band-beta')).toBe('nexus_pos_bundles_band-beta');
      expect(buildBandScopedStorageKey('nexus_pos_bundles', undefined)).toBe('nexus_pos_bundles_default');
    });
  });

  describe('calculatePosTotals', () => {
    it('computes additive tax on the POST-DISCOUNT taxable subtotal and adds tips', () => {
      const result = calculatePosTotals({
        cartSubtotal: 100,
        discountType: '%',
        discountValue: '10',
        loyaltyDiscountType: 'signup', // 20%
        addSalesTax: true,
        taxRatePct: 10,
        taxInclusiveMode: false,
        enableTipping: true,
        tipType: '15%',
        customTipValue: '',
        isGiveaway: false,
      });

      // Manual 10% ($10) + Loyalty 20% ($20) = $30 discount -> $70 taxable subtotal
      expect(result.manualDiscountAmount).toBe(10);
      expect(result.loyaltyDiscountAmount).toBe(20);
      expect(result.discountAmount).toBe(30);
      expect(result.taxableSubtotal).toBe(70);
      // 10% tax on $70 = $7 (NOT $10 on pre-discount $100)
      expect(result.taxAmount).toBe(7);
      // 15% tip on $70 = $10.50
      expect(result.tipAmount).toBe(10.5);
      // Total due = 70 + 7 + 10.50 = 87.50
      expect(result.totalDue).toBe(87.5);
    });

    it('extracts VAT-inclusive tax without inflating totalDue', () => {
      const result = calculatePosTotals({
        cartSubtotal: 120,
        discountType: 'fixed',
        discountValue: '',
        loyaltyDiscountType: 'none',
        addSalesTax: true,
        taxRatePct: 20,
        taxInclusiveMode: true,
        enableTipping: false,
        tipType: 'none',
        customTipValue: '',
        isGiveaway: false,
      });

      // 20% VAT included in 120 -> tax portion is 20, total remains 120
      expect(result.taxableSubtotal).toBe(120);
      expect(result.taxAmount).toBe(20);
      expect(result.totalDue).toBe(120);
    });

    it('zeros tax, tip, and totalDue on $0 comp giveaways', () => {
      const result = calculatePosTotals({
        cartSubtotal: 45,
        discountType: 'fixed',
        discountValue: '5',
        loyaltyDiscountType: 'none',
        addSalesTax: true,
        taxRatePct: 8.5,
        taxInclusiveMode: false,
        enableTipping: true,
        tipType: '20%',
        customTipValue: '',
        isGiveaway: true,
      });

      expect(result.taxAmount).toBe(0);
      expect(result.tipAmount).toBe(0);
      expect(result.totalDue).toBe(0);
    });

    it('honors configurable per-band welcome and lifetime VIP percentages', () => {
      const welcomeRes = calculatePosTotals({
        cartSubtotal: 100,
        discountType: 'fixed',
        discountValue: '',
        loyaltyDiscountType: 'signup',
        welcomeDiscountPct: 25,
        lifetimeDiscountPct: 15,
        addSalesTax: false,
        taxRatePct: 0,
        taxInclusiveMode: false,
        enableTipping: false,
        tipType: 'none',
        customTipValue: '',
        isGiveaway: false,
      });
      expect(welcomeRes.loyaltyDiscountAmount).toBe(25);
      expect(welcomeRes.totalDue).toBe(75);

      const lifetimeRes = calculatePosTotals({
        cartSubtotal: 100,
        discountType: 'fixed',
        discountValue: '',
        loyaltyDiscountType: 'lifetime',
        welcomeDiscountPct: 25,
        lifetimeDiscountPct: 15,
        addSalesTax: false,
        taxRatePct: 0,
        taxInclusiveMode: false,
        enableTipping: false,
        tipType: 'none',
        customTipValue: '',
        isGiveaway: false,
      });
      expect(lifetimeRes.loyaltyDiscountAmount).toBe(15);
      expect(lifetimeRes.totalDue).toBe(85);
    });
  });

  describe('deductInventoryForCart', () => {
    it('sums duplicate standalone and bundle cart lines for the same item and variant', () => {
      const inventory: InventoryItem[] = [
        {
          id: 'item-shirt',
          band_id: 'band-1',
          name: 'Tour Tee',
          item_type: 'Apparel',
          category: 'Apparel',
          price: 30,
          cost: 10,
          van_stock: 20,
          table_stock: 15,
          low_threshold: 5,
          status: 'Healthy',
          variants: [
            { id: 'v-m', size: 'M', stock: '6' },
            { id: 'v-l', size: 'L', stock: '9' },
          ],
        } as InventoryItem,
      ];

      const updated = deductInventoryForCart(inventory, [
        { itemId: 'item-shirt', name: 'Tour Tee', variantName: 'L', quantity: 2, price: 30 },
        { itemId: 'item-shirt', name: 'Tour Tee (Bundle)', variantName: 'L', quantity: 3, price: 25, isBundle: true },
        { itemId: 'item-shirt', name: 'Tour Tee', variantName: 'M', quantity: 1, price: 30 },
      ]);

      expect(updated).toHaveLength(1);
      // 15 - (2 + 3 + 1) = 9
      expect(updated[0].table_stock).toBe(9);
      // 9 <= low_threshold * 2 (10) -> Warning
      expect(updated[0].status).toBe('Warning');
      expect(updated[0].variants).toEqual([
        { id: 'v-m', size: 'M', stock: '5' },
        { id: 'v-l', size: 'L', stock: '4' },
      ]);
    });

    it('floors stock at 0 and sets Critical status when depleted', () => {
      const inventory: InventoryItem[] = [
        {
          id: 'item-patch',
          band_id: 'band-1',
          name: 'Logo Patch',
          item_type: 'Accessories',
          category: 'Accessories',
          price: 8,
          cost: 2,
          van_stock: 0,
          table_stock: 2,
          low_threshold: 5,
          status: 'Warning',
          variants: [{ id: 'v-base', size: 'Base', stock: '2' }],
        } as InventoryItem,
      ];

      const updated = deductInventoryForCart(inventory, [
        { itemId: 'item-patch', name: 'Logo Patch', variantName: 'Base', quantity: 5, price: 8 },
      ]);

      expect(updated[0].table_stock).toBe(0);
      expect(updated[0].status).toBe('Critical');
      expect(updated[0].variants?.[0].stock).toBe('0');
    });
  });

  describe('buildVipVoucherCode & verifyVipVoucherCode', () => {
    const members: LoyaltyMember[] = [
      {
        id: 'vip-1',
        band_id: 'band-a',
        created_at: '2026-07-01T00:00:00Z',
        name: 'Elena Rostova',
        city: 'Berlin',
        state: '',
        country: 'Germany',
        email: 'elena@example.com',
        phone: '491512345678',
        pin: '4829',
        opt_in_promotions: true,
        lifetime_discount_uses: 0,
      },
      {
        id: 'vip-2',
        band_id: 'band-b',
        created_at: '2026-07-01T00:00:00Z',
        name: 'Marcus Vance',
        city: 'Toronto',
        state: 'ON',
        country: 'Canada',
        email: 'marcus@example.com',
        phone: '4165550199',
        pin: '9001',
        opt_in_promotions: true,
        lifetime_discount_uses: 0,
      },
    ];

    it('generates and verifies 3-part VIP20-NAME-PIN vouchers strictly scoped to band_id', () => {
      const code = buildVipVoucherCode('Elena Rostova', '4829');
      expect(code).toBe('VIP20-ELENA-4829');

      const valid = verifyVipVoucherCode(code, members, 'band-a');
      expect(valid.matched).toBe(true);
      expect(valid.discountType).toBe('signup');
      expect(valid.member?.id).toBe('vip-1');

      // Cross-band isolation: band-a member must NOT validate inside band-b
      const crossBand = verifyVipVoucherCode(code, members, 'band-b');
      expect(crossBand.matched).toBe(false);
    });

    it('rejects 2-part codes and wrong PINs (no PIN bypass)', () => {
      expect(verifyVipVoucherCode('VIP20-ELENA', members, 'band-a').matched).toBe(false);
      expect(verifyVipVoucherCode('VIP20-ELENA-0000', members, 'band-a').matched).toBe(false);
    });

    it('accepts QUIZ50-PREFIX-PIN vouchers only when 4-digit PIN matches member', () => {
      const res = verifyVipVoucherCode('QUIZ50-ELE-4829', members, 'band-a');
      expect(res.matched).toBe(true);
      expect(res.discountType).toBe('quiz');
      expect(res.discountPct).toBe(25);
      expect(res.member?.id).toBe('vip-1');

      // Wrong PIN or 3-digit PIN must be rejected
      expect(verifyVipVoucherCode('QUIZ50-ELE-0000', members, 'band-a').matched).toBe(false);
      expect(verifyVipVoucherCode('QUIZ50-ELE-482', members, 'band-a').matched).toBe(false);
    });

    it('supports dynamic VIP15/VIP25 voucher codes and deterministic pass IDs', () => {
      const code15 = buildVipVoucherCode('Elena Rostova', '4829', 15);
      expect(code15).toBe('VIP15-ELENA-4829');
      const verified = verifyVipVoucherCode(code15, members, 'band-a');
      expect(verified.matched).toBe(true);
      expect(verified.discountType).toBe('signup');
      expect(verified.discountPct).toBe(15);

      expect(getDeterministicMemberPassNumber('vip-1')).toBe(getDeterministicMemberPassNumber('vip-1'));
      expect(Number(getDeterministicMemberPassNumber('vip-1'))).toBeGreaterThanOrEqual(100);
      expect(Number(getDeterministicMemberPassNumber('vip-1'))).toBeLessThanOrEqual(999);

      const url = buildVipKioskUrl('https://nexuscore.app/', {
        bandId: 'band-a',
        bandName: 'Virulent Excision',
        welcomeDiscountPct: 15,
        lifetimeDiscountPct: 5,
      });
      expect(url).toContain('signup=vip');
      expect(url).toContain('band_id=band-a');
      expect(url).toContain('vip_welcome=15');
      expect(url).toContain('vip_lifetime=5');
    });
  });

  describe('resolveBandSalesReps', () => {
    it('builds real sales reps from userProfile and activeBand members plus shared split', () => {
      const reps = resolveBandSalesReps(
        {
          id: 'band-1',
          name: 'Virulent Excision',
          members: [
            { id: 'u-1', name: 'Devon Brooks', role: 'Vocals' },
            { id: 'u-2', name: 'Kai Sato', role: 'Drums' },
          ],
        },
        { id: 'u-1', name: 'Devon Brooks' }
      );

      expect(reps.map((r) => r.name)).toEqual(['Devon', 'Kai', 'Band Split']);
      expect(reps[0].label).toBe('You');
    });
  });

  describe('computeBoothHudMetrics', () => {
    it('computes today-only gross excluding refunded sales and groups mixed currencies accurately', () => {
      const refDate = new Date(2026, 6, 10, 20, 0, 0);
      const sales: Sale[] = [
        {
          id: 's1',
          band_id: 'band-1',
          item_name: 'Hoodie',
          item_type: 'Apparel',
          amount: 50,
          quantity: 1,
          payment_method: 'CASH',
          currency: 'USD',
          created_at: new Date(2026, 6, 10, 18, 0, 0).toISOString(),
        },
        {
          id: 's2',
          band_id: 'band-1',
          item_name: 'LP',
          item_type: 'Music',
          amount: 30,
          quantity: 2,
          payment_method: 'CARD',
          currency: 'EUR',
          created_at: new Date(2026, 6, 10, 19, 0, 0).toISOString(),
        },
        {
          id: 's3-refunded',
          band_id: 'band-1',
          item_name: 'Tee',
          item_type: 'Apparel',
          amount: 25,
          quantity: 1,
          payment_method: 'CASH',
          currency: 'USD',
          refunded: true,
          created_at: new Date(2026, 6, 10, 19, 30, 0).toISOString(),
        },
        {
          id: 's4-yesterday',
          band_id: 'band-1',
          item_name: 'CD',
          item_type: 'Music',
          amount: 15,
          quantity: 4,
          payment_method: 'CASH',
          currency: 'USD',
          created_at: new Date(2026, 6, 9, 21, 0, 0).toISOString(),
        },
      ];

      const cashTransactions: CashTransaction[] = [
        { id: 'c1', type: 'starting_bank', amount: 100, description: 'Bank', created_at: refDate.toISOString(), currency: 'USD' },
        { id: 'c2', type: 'cash_sale', amount: 50, description: 'Hoodie', created_at: refDate.toISOString(), currency: 'USD' },
        { id: 'c3', type: 'expense', amount: 20, description: 'Ice', created_at: refDate.toISOString(), currency: 'USD' },
      ];

      const inventory: InventoryItem[] = [
        { id: 'i1', name: 'Tee', table_stock: 12, low_threshold: 5 } as InventoryItem,
        { id: 'i2', name: 'Patch', table_stock: 3, low_threshold: 5 } as InventoryItem,
      ];

      const hud = computeBoothHudMetrics({
        sales,
        cashTransactions,
        inventory,
        activeCurrency: 'USD',
        referenceDate: refDate,
      });

      expect(hud.unitsSoldTonight).toBe(3);
      expect(hud.grossTonightLabel).toContain('USD');
      expect(hud.grossTonightLabel).toContain('EUR');
      expect(hud.grossTonightLabel).toContain(' · ');
      expect(hud.cashDrawerLabel).toContain('130');
      expect(hud.tableStockTotal).toBe(15);
      expect(hud.lowStockSkuCount).toBe(1);
    });
  });

  describe('filterSalesFeed & isCompSale', () => {
    const sampleSales: Sale[] = [
      {
        id: 's-cash',
        band_id: 'band-1',
        item_name: 'Tour Tee',
        item_type: 'L',
        quantity: 1,
        amount: 25,
        currency: 'USD',
        payment_method: 'CASH',
        created_at: '2026-12-12T20:00:00Z',
      },
      {
        id: 's-card',
        band_id: 'band-1',
        item_name: 'LP Vinyl',
        item_type: '12"',
        quantity: 1,
        amount: 30,
        currency: 'USD',
        payment_method: 'CARD',
        created_at: '2026-12-12T20:05:00Z',
      },
      {
        id: 's-qr',
        band_id: 'band-1',
        item_name: 'Hoodie',
        item_type: 'XL',
        quantity: 1,
        amount: 55,
        currency: 'USD',
        payment_method: 'QR',
        created_at: '2026-12-12T20:10:00Z',
      },
      {
        id: 's-comp',
        band_id: 'band-1',
        item_name: 'Sticker Pack',
        item_type: 'One Size',
        quantity: 1,
        amount: 0,
        currency: 'USD',
        payment_method: 'CASH',
        created_at: '2026-12-12T20:15:00Z',
      },
      {
        id: 's-other-band',
        band_id: 'band-2',
        item_name: 'Other Band Tape',
        item_type: 'Cassette',
        quantity: 1,
        amount: 12,
        currency: 'USD',
        payment_method: 'CASH',
        created_at: '2026-12-12T20:20:00Z',
      },
    ];

    it('detects zero-amount giveaways and COMP payment methods as comps', () => {
      expect(isCompSale(sampleSales[3])).toBe(true);
      expect(isCompSale({ ...sampleSales[0], amount: 15 })).toBe(false);
      expect(isCompSale({ ...sampleSales[0], amount: 0 })).toBe(true);
      expect(isCompSale({ payment_method: 'COMP' as any, amount: 10 })).toBe(true);
    });

    it('scopes feed to activeBandId and partitions All / Cash / Card & QR / Comps cleanly', () => {
      expect(filterSalesFeed(sampleSales, 'all', 'band-1').map((s) => s.id)).toEqual([
        's-cash',
        's-card',
        's-qr',
        's-comp',
      ]);
      expect(filterSalesFeed(sampleSales, 'cash', 'band-1').map((s) => s.id)).toEqual(['s-cash']);
      expect(filterSalesFeed(sampleSales, 'card_qr', 'band-1').map((s) => s.id)).toEqual([
        's-card',
        's-qr',
      ]);
      expect(filterSalesFeed(sampleSales, 'comps', 'band-1').map((s) => s.id)).toEqual(['s-comp']);
    });
  });
});
