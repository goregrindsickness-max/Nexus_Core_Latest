import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateCartShippingBreakdown,
  extractReleaseFormatMeta,
  getItemFormatPrice,
  getItemFormatPriceRange,
  FLAT_SHIPPING_PER_BAND,
  FREE_SHIPPING_THRESHOLD_PER_BAND,
} from '../services/shopCommerceService';

describe('Cart Shipping Breakdown & Per-Variant Release Pricing', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('calculateCartShippingBreakdown', () => {
    it('returns $0.00 shipping for digital-only carts via digital_only_free', () => {
      const result = calculateCartShippingBreakdown([
        {
          id: 'rel_digi_1',
          bandName: 'Crypt Rot',
          price: 7,
          quantity: 1,
          currency: 'USD',
          shipping_class: 'digital',
        },
        {
          id: 'rel_digi_2',
          bandName: 'Crypt Rot',
          price: 10,
          quantity: 1,
          currency: 'USD',
          size: 'Digital Master',
        },
      ]);

      expect(result.subtotal).toBe(17);
      expect(result.shippingTotal).toBe(0);
      expect(result.grandTotal).toBe(17);
      expect(result.groups[0].isDigitalOnly).toBe(true);
      expect(result.groups[0].digitalOnlyFree).toBe(true);
      expect(result.groups[0].shippingReason).toBe('digital_only_free');
    });

    it('applies flat-rate shipping per band when subtotal is below the free-shipping threshold', () => {
      const result = calculateCartShippingBreakdown([
        {
          id: 'rel_1',
          bandName: 'Crypt Rot',
          price: 25,
          quantity: 1,
          currency: 'USD',
          shipping_class: 'standard',
        },
      ]);

      expect(result.subtotal).toBe(25);
      expect(result.shippingTotal).toBe(FLAT_SHIPPING_PER_BAND);
      expect(result.grandTotal).toBe(25 + FLAT_SHIPPING_PER_BAND);
      expect(result.groups[0].freeThreshold).toBe(FREE_SHIPPING_THRESHOLD_PER_BAND);
      expect(result.groups[0].amountToFreeShipping).toBe(FREE_SHIPPING_THRESHOLD_PER_BAND - 25);
    });

    it('waives shipping when band subtotal meets or exceeds the free-shipping threshold', () => {
      const result = calculateCartShippingBreakdown([
        {
          id: 'rel_2',
          bandName: 'Crypt Rot',
          price: 25,
          quantity: 3,
          currency: 'USD',
          shipping_class: 'standard',
        },
      ]);

      expect(result.subtotal).toBe(75);
      expect(result.shippingTotal).toBe(0);
      expect(result.grandTotal).toBe(75);
      expect(result.groups[0].amountToFreeShipping).toBe(0);
      expect(result.groups[0].freeShippingProgress).toBe(100);
    });

    it('applies band-level heavy_surcharge and international_flat overrides for heavy/international carts', () => {
      const bandSettingsByBand = {
        'crypt rot': {
          base_flat_rate: 6,
          free_shipping_threshold: 100,
          free_shipping_enabled: true,
          digital_only_free: true,
          heavy_surcharge: 4,
          international_flat: 22,
        },
      };

      const domesticHeavy = calculateCartShippingBreakdown(
        [
          {
            id: 'rel_vinyl',
            bandName: 'Crypt Rot',
            price: 28,
            quantity: 1,
            currency: 'USD',
            shipping_class: 'heavy',
          },
        ],
        {},
        'USD',
        { bandSettingsByBand, isInternational: false }
      );

      expect(domesticHeavy.shippingTotal).toBe(10);
      expect(domesticHeavy.groups[0].appliedSurcharge).toBe(4);
      expect(domesticHeavy.groups[0].shippingReason).toBe('band_rules_flat');

      const internationalHeavy = calculateCartShippingBreakdown(
        [
          {
            id: 'rel_vinyl',
            bandName: 'Crypt Rot',
            price: 28,
            quantity: 1,
            currency: 'USD',
            shipping_class: 'heavy',
          },
        ],
        {},
        'USD',
        { bandSettingsByBand, isInternational: true }
      );

      expect(internationalHeavy.shippingTotal).toBe(26);
      expect(internationalHeavy.groups[0].isInternational).toBe(true);
      expect(internationalHeavy.groups[0].shippingReason).toBe('international_flat');
    });

    it('evaluates free-shipping thresholds independently per band in multi-band carts', () => {
      const result = calculateCartShippingBreakdown([
        {
          id: 'item_a',
          bandName: 'Band Alpha',
          price: 80,
          quantity: 1,
          currency: 'USD',
          shipping_class: 'standard',
        },
        {
          id: 'item_b',
          bandName: 'Band Beta',
          price: 20,
          quantity: 1,
          currency: 'USD',
          shipping_class: 'standard',
        },
      ]);

      expect(result.groups).toHaveLength(2);
      expect(result.subtotal).toBe(100);
      expect(result.shippingTotal).toBe(FLAT_SHIPPING_PER_BAND);
      expect(result.grandTotal).toBe(105);
    });

    it('charges $0 shipping when booth_pickup fulfillment is selected for a band', () => {
      const result = calculateCartShippingBreakdown(
        [
          {
            id: 'item_pickup',
            bandName: 'Crypt Rot',
            price: 20,
            quantity: 1,
            currency: 'USD',
            shipping_class: 'heavy',
          },
        ],
        {
          'crypt rot': { mode: 'booth_pickup', showId: 'show_1' },
        }
      );

      expect(result.shippingTotal).toBe(0);
      expect(result.grandTotal).toBe(20);
      expect(result.groups[0].shippingReason).toBe('booth_pickup');
    });
  });

  describe('Per-variant release pricing & getItemFormatPriceRange', () => {
    it('uses explicit per-variant format prices (Digital, Cassette, CD, Vinyl) when provided', () => {
      const release = {
        id: 'rel_multi',
        title: 'Necrotic Resonance',
        category: 'media',
        price: 99,
        formats: {
          digital: { price: 8 },
          cassette: { price: 11, warehouse_qty: 50 },
          cd: { price: 16, warehouse_qty: 100 },
          vinyl: { price: 28, warehouse_qty: 75 },
        },
      };

      const meta = extractReleaseFormatMeta(release);
      expect(meta.formatPrices).toMatchObject({
        'Digital Master': 8,
        'Cassette Tape': 11,
        'CD Digipak': 16,
        'Vinyl LP': 28,
      });
      expect(meta.basePrice).toBe(28);

      const item = { ...release, formatPrices: meta.formatPrices, price: meta.basePrice };
      expect(getItemFormatPrice(item, 'Digital Master')).toBe(8);
      expect(getItemFormatPrice(item, 'Cassette Tape')).toBe(11);
      expect(getItemFormatPrice(item, 'CD Digipak')).toBe(16);
      expect(getItemFormatPrice(item, 'Vinyl LP')).toBe(28);
    });

    it('returns min/max display string for multi-variant releases and falls back to single price otherwise', () => {
      const multiVariantRelease = {
        id: 'rel_range',
        title: 'Severed Cadence',
        category: 'media',
        currency: 'USD',
        price: 20,
        variants: [
          { id: 'v_digi', format: 'Digital', price: 7, stock: null, shipping_class: 'digital', enabled: true },
          { id: 'v_cd', format: 'CD', price: 15, stock: 50, shipping_class: 'standard', enabled: true },
          { id: 'v_vinyl', format: 'Vinyl', price: 28, stock: 25, shipping_class: 'heavy', enabled: true },
          { id: 'v_disabled', format: 'Cassette', price: 50, stock: 5, shipping_class: 'standard', enabled: false },
        ],
      };

      expect(getItemFormatPriceRange(multiVariantRelease)).toBe('$7.00 – $28.00');

      const singleVariantRelease = {
        id: 'rel_single_var',
        title: 'Single Format Tape',
        category: 'media',
        currency: 'USD',
        variants: [
          { id: 'v_tape', format: 'Cassette', price: 12, stock: 30, shipping_class: 'standard', enabled: true },
        ],
      };
      expect(getItemFormatPriceRange(singleVariantRelease)).toBe('$12.00');

      const legacySinglePriceItem = {
        id: 'rel_legacy_single',
        title: 'Demo 1998',
        category: 'merch',
        currency: 'USD',
        price: 18,
      };
      expect(getItemFormatPriceRange(legacySinglePriceItem)).toBe('$18.00');
    });

    it('falls back to legacy single price field when no per-variant format prices are defined', () => {
      const legacyRelease = {
        id: 'rel_legacy',
        title: 'Demo 1998',
        category: 'media',
        price: 18,
      };

      const meta = extractReleaseFormatMeta(legacyRelease);
      expect(meta.basePrice).toBe(18);
      expect(meta.formatPrices['Vinyl LP']).toBe(18);
      expect(meta.formatPrices['CD Digipak']).toBe(10.8);
      expect(meta.formatPrices['Cassette Tape']).toBe(8.64);
      expect(meta.formatPrices['Digital Master']).toBe(10);

      expect(getItemFormatPrice(legacyRelease)).toBe(18);
      expect(getItemFormatPrice({ id: 'tee_legacy', category: 'apparel', price: 22 }, 'L')).toBe(22);
    });
  });
});
