import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  calculateCartShipping,
  calculateCartShippingBreakdown,
  calculateCartShippingWithCarrier,
  registerShippingCarrierProvider,
  resolveBandShippingSettings,
  saveBandShippingSettingsToSupabase,
  getNormalizedReleaseVariants,
  getVariantSelectionKey,
  getItemPriceRange,
  getItemFormatPrice,
  getItemAvailableStock,
  resolveItemShippingClass,
  type BandShippingSettings,
} from '../services/shopCommerceService';

const mockUpdate = vi.fn();
const mockEq = vi.fn();
const mockFrom = vi.fn();

vi.mock('../services/clientService', () => ({
  getSupabase: vi.fn(() => ({
    from: mockFrom,
  })),
}));

describe('Band-Configurable Shipping Rules & Carrier Plug-in Architecture', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockFrom.mockReturnValue({ update: mockUpdate });
  });

  it('uses band-specific shipping rules instead of hardcoded $5 / $75 defaults', () => {
    const bandA = {
      id: 'band_alpha',
      band_name: 'Obsidian Void',
      shipping_settings: {
        base_flat_rate: 8.5,
        free_shipping_threshold: 100,
        free_shipping_enabled: true,
        digital_only_free: true,
        standard_cd_tape_surcharge: 0,
        heavy_vinyl_hoodie_surcharge: 3,
        international_flat: 22,
        carrier_provider: 'flat_rules',
        tax_rate: 0,
      } satisfies BandShippingSettings,
    };

    const resultBelow = calculateCartShipping(
      [
        {
          id: 'cd_1',
          bandId: 'band_alpha',
          bandName: 'Obsidian Void',
          price: 15,
          quantity: 1,
          shipping_class: 'standard',
        },
      ],
      { bands: [bandA] }
    );

    expect(resultBelow.shippingTotal).toBe(8.5);
    expect(resultBelow.groups[0].freeThreshold).toBe(100);
    expect(resultBelow.groups[0].amountToFreeShipping).toBe(85);
    expect(resultBelow.groups[0].shippingReason).toBe('band_rules_flat');

    const resultAbove = calculateCartShipping(
      [
        {
          id: 'cd_1',
          bandId: 'band_alpha',
          bandName: 'Obsidian Void',
          price: 55,
          quantity: 2,
          shipping_class: 'standard',
        },
      ],
      { bands: [bandA] }
    );

    expect(resultAbove.shippingTotal).toBe(0);
    expect(resultAbove.groups[0].shippingReason).toBe('free_threshold_unlocked');
  });

  it('supports disabling free shipping threshold cleanly', () => {
    const bandNoFree = {
      id: 'band_nofree',
      band_name: 'No Free Distro',
      shipping_settings: {
        base_flat_rate: 6,
        free_shipping_threshold: 75,
        free_shipping_enabled: false,
        digital_only_free: true,
        standard_cd_tape_surcharge: 0,
        heavy_vinyl_hoodie_surcharge: 3,
        international_flat: 20,
        carrier_provider: 'flat_rules',
        tax_rate: 0,
      } satisfies BandShippingSettings,
    };

    const calc = calculateCartShipping(
      [
        {
          id: 'vinyl_lp',
          bandId: 'band_nofree',
          bandName: 'No Free Distro',
          price: 120,
          quantity: 1,
          shipping_class: 'heavy',
        },
      ],
      { bands: [bandNoFree] }
    );

    // Flat $6 + $3 heavy vinyl surcharge even though subtotal ($120) > $75
    expect(calc.shippingTotal).toBe(9);
    expect(calc.groups[0].freeShippingEnabled).toBe(false);
    expect(calc.groups[0].appliedSurcharge).toBe(3);
  });

  it('charges $0.00 shipping for digital-only orders by default, and respects heavy surcharges on mixed carts', () => {
    const band = {
      id: 'band_digi',
      band_name: 'Synth Tomb',
      shipping_settings: {
        base_flat_rate: 5,
        free_shipping_threshold: 75,
        free_shipping_enabled: true,
        digital_only_free: true,
        standard_cd_tape_surcharge: 1.5,
        heavy_vinyl_hoodie_surcharge: 3,
        international_flat: 18,
        carrier_provider: 'flat_rules',
        tax_rate: 0,
      } satisfies BandShippingSettings,
    };

    const digitalOnly = calculateCartShipping(
      [
        {
          id: 'rel_1',
          bandId: 'band_digi',
          bandName: 'Synth Tomb',
          price: 7,
          quantity: 1,
          size: 'Digital',
          shipping_class: 'digital',
        },
      ],
      { bands: [band] }
    );

    expect(digitalOnly.shippingTotal).toBe(0);
    expect(digitalOnly.groups[0].isDigitalOnly).toBe(true);
    expect(digitalOnly.groups[0].shippingReason).toBe('digital_only_free');

    // Mixing Digital + Heavy Vinyl charges flat + heavy surcharge once
    const mixed = calculateCartShipping(
      [
        {
          id: 'rel_1',
          bandId: 'band_digi',
          bandName: 'Synth Tomb',
          price: 7,
          quantity: 1,
          size: 'Digital',
          shipping_class: 'digital',
        },
        {
          id: 'rel_2',
          bandId: 'band_digi',
          bandName: 'Synth Tomb',
          price: 28,
          quantity: 1,
          size: 'Vinyl · Blood Splatter',
          shipping_class: 'heavy',
        },
      ],
      { bands: [band] }
    );

    expect(mixed.groups[0].isDigitalOnly).toBe(false);
    expect(mixed.groups[0].appliedSurcharge).toBe(3);
    expect(mixed.shippingTotal).toBe(8);
  });

  it('supports international flat rate and keeps per-band settings isolated in multi-band carts', () => {
    const band1 = {
      id: 'band_1',
      band_name: 'Band One',
      shipping_settings: {
        base_flat_rate: 4,
        free_shipping_threshold: 50,
        free_shipping_enabled: true,
        digital_only_free: true,
        standard_cd_tape_surcharge: 0,
        heavy_vinyl_hoodie_surcharge: 2,
        international_flat: 19,
        carrier_provider: 'flat_rules',
        tax_rate: 0,
      },
    };
    const band2 = {
      id: 'band_2',
      band_name: 'Band Two',
      shipping_settings: {
        base_flat_rate: 9,
        free_shipping_threshold: 120,
        free_shipping_enabled: true,
        digital_only_free: true,
        standard_cd_tape_surcharge: 1,
        heavy_vinyl_hoodie_surcharge: 4,
        international_flat: 25,
        carrier_provider: 'flat_rules',
        tax_rate: 0,
      },
    };

    const domestic = calculateCartShippingBreakdown(
      [
        { id: 'i1', bandId: 'band_1', bandName: 'Band One', price: 25, quantity: 1, shipping_class: 'heavy' },
        { id: 'i2', bandId: 'band_2', bandName: 'Band Two', price: 15, quantity: 1, shipping_class: 'standard' },
      ],
      {},
      'USD',
      { bands: [band1, band2], isInternational: false }
    );

    // Band 1: 4 + 2 = 6; Band 2: 9 + 1 = 10 -> Total 16
    expect(domestic.shippingTotal).toBe(16);

    const intl = calculateCartShippingBreakdown(
      [
        { id: 'i1', bandId: 'band_1', bandName: 'Band One', price: 25, quantity: 1, shipping_class: 'heavy' },
        { id: 'i2', bandId: 'band_2', bandName: 'Band Two', price: 15, quantity: 1, shipping_class: 'standard' },
      ],
      {},
      'USD',
      { bands: [band1, band2], isInternational: true }
    );

    // Band 1: 19 + 2 = 21; Band 2: 25 + 1 = 26 -> Total 47
    expect(intl.shippingTotal).toBe(47);
    expect(intl.groups.every((g) => g.shippingReason === 'international_flat')).toBe(true);
  });

  it('invokes custom carrier provider plugin (Shippo/EasyPost extensibility) when configured', async () => {
    registerShippingCarrierProvider({
      id: 'shippo',
      label: 'Shippo Live Rates',
      calculateRates: async ({ bandName, isInternational }) => [
        {
          provider: 'shippo',
          serviceLabel: `${bandName} USPS Media Mail`,
          amount: isInternational ? 24.5 : 4.75,
          estimatedDays: '3-5 business days',
        },
      ],
    });

    const res = await calculateCartShippingWithCarrier(
      [
        {
          id: 'vinyl_1',
          bandId: 'band_shippo',
          bandName: 'Carrier Test Band',
          price: 28,
          quantity: 1,
          shipping_class: 'heavy',
        },
      ],
      {
        bands: [
          {
            id: 'band_shippo',
            band_name: 'Carrier Test Band',
            shipping_settings: {
              carrier_provider: 'shippo',
            },
          },
        ],
      }
    );

    expect(res.carrierQuotesByBand['band test'] || res.carrierQuotesByBand['carrier test band']).toBeDefined();
    const quotes = Object.values(res.carrierQuotesByBand)[0];
    expect(quotes[0]).toMatchObject({
      provider: 'shippo',
      serviceLabel: 'Carrier Test Band USPS Media Mail',
      amount: 4.75,
    });
  });

  it('persists band shipping settings using partial Supabase update scoped to activeBand.id', async () => {
    const res = await saveBandShippingSettingsToSupabase('band_partial_99', {
      base_flat_rate: 7.5,
      free_shipping_threshold: 90,
      free_shipping_enabled: true,
      digital_only_free: true,
      standard_cd_tape_surcharge: 0.5,
      heavy_vinyl_hoodie_surcharge: 3.5,
      international_flat: 21,
      carrier_provider: 'flat_rules',
      tax_rate: 6.5,
    });

    expect(res.savedLocally).toBe(true);
    expect(res.syncedRemote).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith('bands');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const updatePayload = mockUpdate.mock.calls[0][0];
    expect(Object.keys(updatePayload)).toEqual(['shipping_settings', 'storefront_config']);
    expect(updatePayload.band_name).toBeUndefined();
    expect(mockEq).toHaveBeenCalledWith('id', 'band_partial_99');

    const resolved = resolveBandShippingSettings('band_partial_99');
    expect(resolved.base_flat_rate).toBe(7.5);
    expect(resolved.heavy_vinyl_hoodie_surcharge).toBe(3.5);
    expect(resolved.free_shipping_threshold).toBe(90);
  });
});

describe('Per-Variant Pricing & Inventory for Music Releases', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('computes price ranges, variant prices, unlimited Digital stock, and shipping_class from variants JSONB', () => {
    const release = {
      id: 'rel_variants_1',
      title: 'Necrotic Resonance',
      price: 28,
      category: 'media',
      variants: [
        {
          id: 'v_digi',
          format: 'Digital',
          label: 'FLAC / WAV Master',
          price: 7,
          stock: null,
          shipping_class: 'digital',
          enabled: true,
        },
        {
          id: 'v_cd',
          format: 'CD',
          label: '6-Panel Digipak',
          price: 15,
          stock: 100,
          shipping_class: 'standard',
          enabled: true,
        },
        {
          id: 'v_vinyl_black',
          format: 'Vinyl',
          label: 'Standard Black',
          price: 24,
          stock: 50,
          shipping_class: 'heavy',
          enabled: true,
        },
        {
          id: 'v_vinyl_splatter',
          format: 'Vinyl',
          label: 'Blood Splatter',
          price: 28,
          stock: 3,
          shipping_class: 'heavy',
          enabled: true,
        },
        {
          id: 'v_disabled',
          format: 'Cassette',
          label: 'Test Shell',
          price: 12,
          stock: 10,
          shipping_class: 'standard',
          enabled: false,
        },
      ],
    };

    const enabled = getNormalizedReleaseVariants(release);
    expect(enabled).toHaveLength(4);
    expect(enabled.some((v) => v.format === 'Cassette')).toBe(false);

    const range = getItemPriceRange(release);
    expect(range.hasRange).toBe(true);
    expect(range.minPrice).toBe(7);
    expect(range.maxPrice).toBe(28);

    const splatterKey = getVariantSelectionKey(enabled[3]);
    expect(splatterKey).toBe('Vinyl · Blood Splatter');
    expect(getItemFormatPrice(release, splatterKey)).toBe(28);
    expect(getItemFormatPrice(release, 'Digital · FLAC / WAV Master')).toBe(7);
    expect(getItemFormatPrice(release, 'Vinyl · Standard Black')).toBe(24);
    expect(getItemFormatPrice(release, 'CD · 6-Panel Digipak')).toBe(15);

    const digiStock = getItemAvailableStock(release, 'Digital · FLAC / WAV Master');
    expect(digiStock.isUnlimited).toBe(true);
    expect(digiStock.isVariantSoldOut).toBe(false);

    const splatterStock = getItemAvailableStock(release, splatterKey);
    expect(splatterStock.isUnlimited).toBe(false);
    expect(splatterStock.variantStock).toBe(3);

    expect(resolveItemShippingClass(release, 'Digital · FLAC / WAV Master')).toBe('digital');
    expect(resolveItemShippingClass(release, 'CD · 6-Panel Digipak')).toBe('standard');
    expect(resolveItemShippingClass(release, splatterKey)).toBe('heavy');
  });

  it('falls back seamlessly to legacy single price & formats columns when variants JSONB is absent', () => {
    const legacyRelease = {
      id: 'rel_legacy_1',
      title: 'Old School Demo',
      price: 18,
      category: 'media',
      formats: {
        vinyl: { warehouse_qty: 20 },
        cd: { warehouse_qty: 40 },
        cassette: { warehouse_qty: 0 },
      },
    };

    const variants = getNormalizedReleaseVariants(legacyRelease);
    expect(variants.map((v) => v.format)).toEqual(['Vinyl LP', 'CD Digipak', 'Cassette Tape']);
    expect(variants[0].price).toBe(18);
    expect(variants[0].stock).toBe(20);
    expect(variants[0].shipping_class).toBe('heavy');
    expect(variants[1].stock).toBe(40);
    expect(variants[2].stock).toBe(0);
    expect(getItemAvailableStock(legacyRelease, 'Cassette Tape').isVariantSoldOut).toBe(true);
    const range = getItemPriceRange(legacyRelease);
    expect(range.hasRange).toBe(true);
    expect(range.minPrice).toBe(8.64);
    expect(range.maxPrice).toBe(18);
    expect(getItemFormatPrice(legacyRelease, 'Vinyl LP')).toBe(18);
    expect(getItemFormatPrice(legacyRelease, 'CD Digipak')).toBe(10.8);
    expect(getItemFormatPrice(legacyRelease, 'Cassette Tape')).toBe(8.64);

    const singlePriceItem = { id: 'legacy_single', title: 'Tour Poster', price: 18, category: 'merch' };
    const singleRange = getItemPriceRange(singlePriceItem);
    expect(singleRange.hasRange).toBe(false);
    expect(singleRange.minPrice).toBe(18);
    expect(singleRange.maxPrice).toBe(18);
  });
});
