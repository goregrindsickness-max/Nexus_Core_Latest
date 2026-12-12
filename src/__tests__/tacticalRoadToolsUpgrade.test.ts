import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateMerchSettlement,
  formatMerchSettlementSummary,
  summarizeTodaysPosSales,
  extractRealBandEmergencyContacts,
  loadBandEmergencyContacts,
  saveBandEmergencyContacts,
  getEmergencyContactsStorageKey,
  formatGpsClipboardPayload,
} from '../utils/tacticalRoadToolsHelpers';
import type { Band, Sale, Show } from '../types';

describe('Tactical Road Tools helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('calculateMerchSettlement', () => {
    it('applies CC processing strictly to card volume rather than cash sales', () => {
      const mixed = calculateMerchSettlement({
        merchGross: 1000,
        cardMixPct: 65,
        venueSplitPct: 20,
        localTaxRate: 0,
        cardProcessingPct: 3,
        venueCutBasis: 'net',
      });

      expect(mixed.cardVolume).toBeCloseTo(650, 2);
      expect(mixed.cashVolume).toBeCloseTo(350, 2);
      expect(mixed.creditCardDeduction).toBeCloseTo(19.5, 2);
      expect(mixed.adjustedPool).toBeCloseTo(980.5, 2);
      expect(mixed.venueShare).toBeCloseTo(196.1, 2);
      expect(mixed.artistPayoutShare).toBeCloseTo(784.4, 2);

      const allCash = calculateMerchSettlement({
        merchGross: 1000,
        cardMixPct: 0,
        venueSplitPct: 20,
        localTaxRate: 0,
        cardProcessingPct: 3,
        venueCutBasis: 'net',
      });
      expect(allCash.cardVolume).toBe(0);
      expect(allCash.cashVolume).toBe(1000);
      expect(allCash.creditCardDeduction).toBe(0);
      expect(allCash.artistPayoutShare).toBeCloseTo(800, 2);

      const allCard = calculateMerchSettlement({
        merchGross: 1000,
        cardMixPct: 100,
        venueSplitPct: 20,
        localTaxRate: 0,
        cardProcessingPct: 3,
        venueCutBasis: 'net',
      });
      expect(allCard.creditCardDeduction).toBeCloseTo(30, 2);
      expect(allCard.artistPayoutShare).toBeCloseTo(776, 2);
    });

    it('calculates venue cut differently for Net of Tax & Fees vs Gross basis', () => {
      const base = {
        merchGross: 1082.5,
        cardMixPct: 65,
        venueSplitPct: 20,
        localTaxRate: 8.25,
        cardProcessingPct: 2.9,
      };

      const netRes = calculateMerchSettlement({ ...base, venueCutBasis: 'net' });
      const grossRes = calculateMerchSettlement({ ...base, venueCutBasis: 'gross' });

      expect(grossRes.venueShare).toBeCloseTo(1082.5 * 0.2, 2);
      expect(netRes.venueShare).toBeCloseTo(netRes.adjustedPool * 0.2, 2);
      expect(grossRes.venueShare).toBeGreaterThan(netRes.venueShare);
      expect(netRes.artistPayoutShare).toBeGreaterThan(grossRes.artistPayoutShare);
    });
  });

  describe('formatMerchSettlementSummary', () => {
    it('outputs itemized settlement summary with basis label and artist payout', () => {
      const input = {
        merchGross: 1250,
        cardMixPct: 65,
        venueSplitPct: 20,
        localTaxRate: 8.25,
        cardProcessingPct: 2.9,
        venueCutBasis: 'net' as const,
      };
      const result = calculateMerchSettlement(input);
      const summary = formatMerchSettlementSummary({
        bandName: 'Neon Void',
        dateLabel: 'Dec 11, 2026',
        input,
        result,
      });

      expect(summary).toContain('MERCH SETTLEMENT — Neon Void (Dec 11, 2026)');
      expect(summary).toContain('Gross Merch Sales: $1,250.00');
      expect(summary).toContain('65% Card ($812.50) / 35% Cash ($437.50)');
      expect(summary).toContain('CC Processing (2.9% on Card Vol)');
      expect(summary).toContain('Net of Tax & CC Fees');
      expect(summary).toContain(`Artist Take-Home Payout: $${result.artistPayoutShare.toFixed(2)}`);
    });
  });

  describe('summarizeTodaysPosSales', () => {
    it('filters strictly by activeBandId and current local date and computes card mix', () => {
      const ref = new Date(2026, 11, 11, 20, 0, 0); // Dec 11, 2026 8:00 PM local
      const todayIso = new Date(2026, 11, 11, 18, 30, 0).toISOString();
      const yesterdayIso = new Date(2026, 11, 10, 21, 0, 0).toISOString();

      const sales: Sale[] = [
        {
          id: 's1',
          band_id: 'band-a',
          amount: 75,
          payment_method: 'CARD',
          created_at: todayIso,
          item_name: '2x Tee',
          quantity: 2,
          item_type: 'Apparel',
        },
        {
          id: 's2',
          band_id: 'band-a',
          amount: 25,
          payment_method: 'CASH',
          created_at: todayIso,
          item_name: '1x Patch',
          quantity: 1,
          item_type: 'Patch',
        },
        {
          id: 's3',
          band_id: 'band-a',
          amount: 500,
          payment_method: 'CASH',
          created_at: yesterdayIso,
          item_name: 'Yesterday Show',
          quantity: 10,
          item_type: 'Multiple',
        },
        {
          id: 's4',
          band_id: 'band-b',
          amount: 900,
          payment_method: 'CARD',
          created_at: todayIso,
          item_name: 'Other Band Sale',
          quantity: 5,
          item_type: 'Multiple',
        },
      ];

      const res = summarizeTodaysPosSales(sales, 'band-a', ref);
      expect(res.salesCount).toBe(2);
      expect(res.totalGross).toBe(100);
      expect(res.cardVolume).toBe(75);
      expect(res.cashVolume).toBe(25);
      expect(res.cardMixPct).toBe(75);
    });
  });

  describe('Band-scoped emergency contacts & fake number filtering', () => {
    it('rejects fabricated 555 numbers and auto-populates real band TM/Booking numbers', () => {
      const band = {
        id: 'band-1',
        name: 'Crypt Signal',
        executive_contact_name: 'Alex Rivera',
        executive_contact_phone: '+1 (512) 555-0199', // placeholder 555-01xx -> rejected
        booking_phone: '(512) 488-9021', // real number -> kept
      } as Partial<Band>;

      const shows = [
        {
          id: 'show-1',
          tour_manager_name: 'Sam Lee',
          tour_manager_phone: '1-800-555-7623', // fake 1-800-555 -> rejected
        },
        {
          id: 'show-2',
          tour_manager_name: 'Dana Cruz',
          tour_manager_phone: '(214) 774-3310', // real TM -> kept
        },
      ] as Show[];

      const extracted = extractRealBandEmergencyContacts(band, shows);
      expect(extracted).toHaveLength(2);
      expect(extracted.map((c) => c.phone)).toEqual(['(512) 488-9021', '(214) 774-3310']);
      expect(extracted.some((c) => c.phone.includes('555'))).toBe(false);
    });

    it('isolates saved emergency contacts per activeBandId in localStorage', () => {
      saveBandEmergencyContacts('band-alpha', [
        { id: 'c1', name: 'Alpha Tow', phone: '512-900-1111', type: 'RIG TOWING' },
      ]);
      saveBandEmergencyContacts('band-beta', [
        { id: 'c2', name: 'Beta Insurance', phone: '312-900-2222', type: 'INSURANCE' },
      ]);

      expect(getEmergencyContactsStorageKey('band-alpha')).not.toBe(
        getEmergencyContactsStorageKey('band-beta')
      );

      const alphaContacts = loadBandEmergencyContacts('band-alpha');
      const betaContacts = loadBandEmergencyContacts('band-beta');

      expect(alphaContacts).toHaveLength(1);
      expect(alphaContacts[0].name).toBe('Alpha Tow');
      expect(betaContacts).toHaveLength(1);
      expect(betaContacts[0].name).toBe('Beta Insurance');
    });
  });

  describe('formatGpsClipboardPayload', () => {
    it('formats exact coordinates and a Google Maps dispatch link', () => {
      const payload = formatGpsClipboardPayload(30.267153, -97.743057);
      expect(payload).toContain('GPS: 30.267153, -97.743057');
      expect(payload).toContain('https://maps.google.com/?q=30.267153,-97.743057');
    });
  });
});
