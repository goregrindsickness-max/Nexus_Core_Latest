import { describe, it, expect, beforeEach } from 'vitest';
import {
  deduplicateStorefrontItems,
  decrementPurchasedInventory,
  extractReleaseFormatMeta,
  getItemAvailableStock,
  getItemFormatPrice,
  matchesStorefrontCategory,
  buildBandPublicStorefrontUrl,
  readBandStorefrontConfig,
  writeBandStorefrontConfig,
  calculateCartShippingBreakdown,
  getWishlistIds,
  toggleWishlistItem,
  getWishlistStorageKey,
  getListingStatus,
  setListingStatus,
} from '../services/shopCommerceService';
import {
  deduplicateCatalogReleases,
  normalizeReleaseTitleKey,
} from '../services/releasesService';

describe('Storefront Deduplication & Linked Band Inventory Sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('collapses 3x duplicate items across shop_merch, feed merch_drop, and nexus_shop_items into 1 card', () => {
    const supabaseDropItem = {
      id: 'merch_1731880000_abc12',
      name: 'Virulent Excision - Xenomorph TS',
      price: 25,
      category: 'apparel',
      subcategory: 't-shirts',
      seller: 'bdmCEO',
      brand: 'bdmCEO',
      artist: 'bdmCEO',
      thumbnail: '',
      sizes: ['S', 'M', 'L', 'XL', '2XL'],
      stock: 50,
      is_real_account: true,
    };

    const feedDropItem = {
      id: 'drop_post_uuid_999',
      name: 'Virulent Excision - Xenomorph TS',
      price: 25,
      category: 'apparel',
      subcategory: 'Apparel',
      seller: 'bdmCEO',
      brand: 'bdmCEO',
      artist: 'bdmCEO',
      thumbnail: 'https://example.com/xenomorph-shirt.jpg',
      images: ['https://example.com/xenomorph-shirt.jpg'],
      sizes: ['S', 'M', 'L', 'XL'],
      stock: 50,
      is_real_account: true,
    };

    const baseNexusShopItem = {
      id: 'nexus_shop_row_777',
      name: 'Virulent Excision - Xenomorph TS',
      price: 25,
      category: 'OFFICIAL MERCH DROP',
      subcategory: 'OFFICIAL MERCH DROP',
      seller: 'bdmCEO',
      brand: 'Generic',
      thumbnail: 'https://example.com/xenomorph-shirt.jpg',
      is_real_account: true,
    };

    const deduped = deduplicateStorefrontItems<any>([
      supabaseDropItem,
      feedDropItem,
      baseNexusShopItem,
    ]);

    expect(deduped).toHaveLength(1);
    expect(deduped[0].name).toBe('Virulent Excision - Xenomorph TS');
    expect(deduped[0].thumbnail).toBe('https://example.com/xenomorph-shirt.jpg');
    expect(deduped[0].images).toEqual(['https://example.com/xenomorph-shirt.jpg']);
  });

  it('merges an Industry Pro merch drop with a linked Band Inventory SKU into a single card', () => {
    const bandInventoryItem = {
      id: 'inv_ve_xeno_01',
      name: 'Virulent Excision - Xenomorph TS',
      price: 25,
      category: 'apparel',
      subcategory: 't-shirts',
      seller: 'Virulent Excision',
      artist: 'Virulent Excision',
      brand: 'Virulent Excision',
      band_id: 'band_ve_1',
      stock: 30,
      sizes: ['M', 'L', 'XL'],
      variantStocks: { M: 10, L: 10, XL: 10 },
      is_real_account: true,
    };

    const proFeedDropLinked = {
      id: 'merch_1731880555_xyz',
      dropId: 'merch_1731880555_xyz',
      inventory_id: 'inv_ve_xeno_01',
      band_id: 'band_ve_1',
      bandName: 'Virulent Excision',
      name: 'Virulent Excision - Xenomorph TS',
      price: 25,
      category: 'apparel',
      subcategory: 't-shirts',
      seller: 'bdmCEO',
      artist: 'Virulent Excision',
      brand: 'Virulent Excision',
      is_real_account: true,
    };

    const deduped = deduplicateStorefrontItems<any>([bandInventoryItem, proFeedDropLinked]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe('inv_ve_xeno_01');
    expect(deduped[0].dropId).toBe('merch_1731880555_xyz');
    expect(deduped[0].variantStocks).toEqual({ M: 10, L: 10, XL: 10 });
  });

  it('keeps distinct items with different names or prices separate', () => {
    const items = [
      {
        id: 'merch_1',
        name: 'Virulent Excision - Xenomorph TS',
        price: 25,
        category: 'apparel',
        seller: 'bdmCEO',
      },
      {
        id: 'merch_2',
        name: 'Virulent Excision - Promo Tour Hoodie',
        price: 55,
        category: 'apparel',
        seller: 'bdmCEO',
      },
    ];

    const deduped = deduplicateStorefrontItems(items);
    expect(deduped).toHaveLength(2);
  });

  it('collapses suffixed release titles (- EP, (EP), artist-prefixed) across discography and master releases into 1 card', () => {
    const primaryRelease = {
      id: 'rel_100',
      name: 'Drug-Induced Psychosis',
      price: 25,
      category: 'media',
      subcategory: 'Vinyl LP / CD',
      seller: 'Virulent Excision',
      artist: 'Virulent Excision',
      bandName: 'Virulent Excision',
      formatPrices: { 'Vinyl LP': 25, 'CD Digipak': 15 },
      variantStocks: { 'Vinyl LP': 100 },
      tracks: [
        { id: 't1', num: '1', title: 'Track 1', duration: '3:10' },
        { id: 't2', num: '2', title: 'Track 2', duration: '3:20' },
      ],
    };

    const suffixedEp = {
      id: 'rel_101',
      name: 'Drug-Induced Psychosis - EP',
      price: 15,
      category: 'media',
      subcategory: 'EP',
      seller: 'Virulent Excision',
      artist: 'Virulent Excision',
      formatPrices: { 'Cassette Tape': 12 },
      variantStocks: { 'CD Digipak': 200, 'Cassette Tape': 150 },
      tracks: [
        { id: 't1', num: '1', title: 'Track 1', duration: '3:10' },
        { id: 't2', num: '2', title: 'Track 2', duration: '3:20' },
        { id: 't3', num: '3', title: 'Track 3', duration: '4:05' },
        { id: 't4', num: '4', title: 'Track 4', duration: '3:45' },
        { id: 't5', num: '5', title: 'Track 5', duration: '5:00' },
      ],
    };

    const artistPrefixedEp = {
      id: 'inv_102',
      name: 'Virulent Excision - Drug-Induced Psychosis (EP)',
      price: 18,
      category: 'media',
      subcategory: 'Cassette',
      seller: 'Virulent Excision',
      bandName: 'Virulent Excision',
    };

    const deduped = deduplicateStorefrontItems<any>([
      primaryRelease,
      suffixedEp,
      artistPrefixedEp,
    ]);

    expect(deduped).toHaveLength(1);
    expect(deduped[0].tracks).toHaveLength(5);
    expect(deduped[0].formatPrices).toMatchObject({
      'Vinyl LP': 25,
      'CD Digipak': 15,
      'Cassette Tape': 12,
    });
    expect(deduped[0].variantStocks).toMatchObject({
      'Vinyl LP': 100,
      'CD Digipak': 200,
      'Cassette Tape': 150,
    });
  });

  it('extracts format prices & per-format warehouse stock from release formats', () => {
    const release = {
      id: 'rel_format_test',
      title: 'Drug-Induced Psychosis',
      category: 'media',
      formats: {
        vinyl: { price: 25, warehouse_qty: 100 },
        cd: { price: 15, warehouse_qty: 200 },
        cassette: { price: 12, warehouse_qty: 150 },
        digital: { price: 10 },
      },
    };

    const meta = extractReleaseFormatMeta(release);
    expect(meta.basePrice).toBe(25);
    expect(meta.totalPhysicalStock).toBe(450);
    expect(meta.variantStocks).toEqual({
      'Vinyl LP': 100,
      'CD Digipak': 200,
      'Cassette Tape': 150,
    });

    const storefrontItem = {
      ...release,
      name: release.title,
      price: meta.basePrice,
      stock: meta.totalPhysicalStock,
      variantStocks: meta.variantStocks,
      formatPrices: meta.formatPrices,
      sizes: ['Vinyl LP', 'CD Digipak', 'Cassette Tape'],
    };

    expect(getItemFormatPrice(storefrontItem, 'Vinyl LP')).toBe(25);
    expect(getItemFormatPrice(storefrontItem, 'CD Digipak')).toBe(15);
    expect(getItemFormatPrice(storefrontItem, 'Cassette Tape')).toBe(12);
    expect(getItemFormatPrice(storefrontItem, 'Digital Master')).toBe(10);

    expect(getItemAvailableStock(storefrontItem, 'Vinyl LP').variantStock).toBe(100);
    expect(getItemAvailableStock(storefrontItem, 'CD Digipak').variantStock).toBe(200);
    expect(getItemAvailableStock(storefrontItem, 'Cassette Tape').variantStock).toBe(150);
  });

  it('decrements linked Band Inventory SKU when a pro-posted merch drop is purchased', async () => {
    const initialInventory = [
      {
        id: 'inv_ve_xeno_01',
        band_id: 'band_ve_1',
        artist: 'Virulent Excision',
        name: 'Virulent Excision - Xenomorph TS',
        price: 25,
        table_stock: 10,
        van_stock: 15,
        stock: 25,
        variants: [
          { size: 'L', stock: '12' },
          { size: 'XL', stock: '13' },
        ],
        status: 'Healthy',
      },
    ];
    localStorage.setItem('nexus_master_inventory', JSON.stringify(initialInventory));

    await decrementPurchasedInventory([
      {
        id: 'merch_drop_999',
        productId: 'merch_drop_999',
        inventoryId: 'inv_ve_xeno_01',
        bandId: 'band_ve_1',
        name: 'Virulent Excision - Xenomorph TS (Feed Drop)',
        size: 'L',
        quantity: 3,
        stock: 25,
      },
    ]);

    const updatedInv = JSON.parse(localStorage.getItem('nexus_master_inventory') || '[]');
    expect(updatedInv).toHaveLength(1);
    expect(updatedInv[0].stock).toBe(22);
    expect(updatedInv[0].table_stock).toBe(7);
    expect(updatedInv[0].van_stock).toBe(15);
    const sizeL = updatedInv[0].variants.find((v: any) => v.size === 'L');
    expect(sizeL.stock).toBe('9');

    // Also verify override applies to both drop ID and inventory SKU ID
    const stockCheckDrop = getItemAvailableStock({ id: 'merch_drop_999', stock: 25 }, 'L');
    expect(stockCheckDrop.totalStock).toBe(22);
    expect(stockCheckDrop.variantStock).toBe(9);
  });

  it('collapses 10x duplicate Physical Release Inventory records of the same album into 1 canonical entry and returns superseded duplicate IDs', () => {
    const bandId = 'cbddb810-259b-4230-9968-3d402dfdb872';
    const richWinnerId = '7a1cbe50-f294-46d8-8a1c-be50f29436d8';
    const dupEntries: any[] = [
      {
        id: 'rel_sync_1',
        band_id: bandId,
        title: 'Drug-Induced Psychosis',
        formats: { vinyl: { warehouse_qty: 0 }, cd: { warehouse_qty: 0 }, cassette: { warehouse_qty: 0 } },
        tracks: [],
      },
      {
        id: '98ea99b0-36fc-4e5f-8256-4963e0d389f8',
        band_id: bandId,
        title: 'Drug-Induced Psychosis - EP',
        catalog_id: 'IT-1523193776',
        cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/art.jpg',
        tracks: [{ id: 't1', title: 'Ephemeral Eradication', duration: '3:35' }],
      },
      {
        id: richWinnerId,
        band_id: bandId,
        band_name: 'Virulent Excision',
        title: 'Drug-Induced Psychosis',
        cover_url: 'https://cyjnpuneruonskfzpmqo.supabase.co/storage/v1/object/public/audio-vault/cover.jpg',
        formats: {
          vinyl: { warehouse_qty: 100 },
          cd: { warehouse_qty: 200 },
          cassette: { warehouse_qty: 150 },
        },
        tracks: [
          { id: 'trk-1', title: 'Ephemeral Eradication', duration: '3:35', audioUrl: 'https://cdn.example.com/1.wav' },
          { id: 'trk-2', title: 'Psychoactive Pathogenesis', duration: '2:50', audioUrl: 'https://cdn.example.com/2.wav' },
          { id: 'trk-3', title: 'Visceral Hallucinations', duration: '3:34' },
          { id: 'trk-4', title: 'Deranged Rampage', duration: '2:32' },
          { id: 'trk-5', title: 'Apocalyptic Transcendence', duration: '3:42' },
        ],
      },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `release_${bandId}_170000000${i}`,
        band_id: bandId,
        title: i % 2 === 0 ? 'Virulent Excision - Drug-Induced Psychosis (EP)' : 'Drug-Induced Psychosis - EP',
        formats: {},
        tracks: [],
      })),
    ];

    expect(dupEntries).toHaveLength(10);
    expect(normalizeReleaseTitleKey('Virulent Excision - Drug-Induced Psychosis (EP)', 'Virulent Excision')).toBe(
      'druginducedpsychosis'
    );

    const { deduped, duplicateIds } = deduplicateCatalogReleases(dupEntries, {
      bandName: 'Virulent Excision',
    });

    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe(richWinnerId);
    expect(deduped[0].formats.vinyl.warehouse_qty).toBe(100);
    expect(deduped[0].tracks).toHaveLength(5);
    expect(deduped[0].cover_url).toContain('audio-vault');
    expect(duplicateIds).toHaveLength(9);
    expect(duplicateIds).not.toContain(richWinnerId);
  });

  it('filters storefront items cleanly across All, Drops, Apparel, and Media categories', () => {
    const shirt = {
      id: 'item_shirt',
      name: 'Xenomorph Tour Tee',
      category: 'apparel',
      subcategory: 't-shirts',
      stock: 40,
      isLimited: false,
    };
    const hoodieDrop = {
      id: 'item_drop',
      name: 'Blood Moon Limited Hoodie',
      category: 'apparel',
      subcategory: 'hoodies',
      stock: 8,
      isLimited: true,
    };
    const vinylRelease = {
      id: 'item_vinyl',
      name: 'Drug-Induced Psychosis',
      category: 'media',
      subcategory: 'vinyl',
      stock: 100,
      isLimited: true,
    };

    expect(matchesStorefrontCategory(shirt, 'all')).toBe(true);
    expect(matchesStorefrontCategory(shirt, 'apparel')).toBe(true);
    expect(matchesStorefrontCategory(shirt, 'media')).toBe(false);
    expect(matchesStorefrontCategory(shirt, 'drops')).toBe(false);

    expect(matchesStorefrontCategory(hoodieDrop, 'drops')).toBe(true);
    expect(matchesStorefrontCategory(hoodieDrop, 'apparel')).toBe(true);
    expect(matchesStorefrontCategory(hoodieDrop, 'media')).toBe(false);

    expect(matchesStorefrontCategory(vinylRelease, 'media')).toBe(true);
    expect(matchesStorefrontCategory(vinylRelease, 'drops')).toBe(true);
    expect(matchesStorefrontCategory(vinylRelease, 'apparel')).toBe(false);
  });

  it('builds shareable public storefront URLs and scopes shipping/tax config per activeBand.id', () => {
    const url = buildBandPublicStorefrontUrl(
      'https://nexuscore.app',
      { id: 'band_ve_1', custom_slug: 'virulent-excision' },
      'band_ve_1'
    );
    expect(url).toBe('https://nexuscore.app/?store=1&band=virulent-excision&band_id=band_ve_1');

    writeBandStorefrontConfig('band_ve_1', {
      freeShippingThreshold: 100,
      flatShippingRate: 8,
      taxRate: 8.25,
    });
    writeBandStorefrontConfig('band_other_2', {
      freeShippingThreshold: 50,
      flatShippingRate: 4,
      taxRate: 0,
    });

    expect(readBandStorefrontConfig('band_ve_1')).toEqual({
      freeShippingThreshold: 100,
      flatShippingRate: 8,
      taxRate: 8.25,
    });
    expect(readBandStorefrontConfig('band_other_2')).toEqual({
      freeShippingThreshold: 50,
      flatShippingRate: 4,
      taxRate: 0,
    });
  });

  it('scopes wishlist IDs per userId without cross-account leakage', () => {
    expect(getWishlistStorageKey('user_alpha')).toBe('nexus_shop_wishlist_user_alpha');
    expect(getWishlistStorageKey('user_beta')).toBe('nexus_shop_wishlist_user_beta');

    const resA1 = toggleWishlistItem('item_101', 'user_alpha');
    const resA2 = toggleWishlistItem('item_202', 'user_alpha');
    expect(resA1.added).toBe(true);
    expect(resA2.ids).toEqual(['item_202', 'item_101']);

    const resB = toggleWishlistItem('item_999', 'user_beta');
    expect(resB.ids).toEqual(['item_999']);

    expect(getWishlistIds('user_alpha')).toEqual(['item_202', 'item_101']);
    expect(getWishlistIds('user_beta')).toEqual(['item_999']);

    const toggledOff = toggleWishlistItem('item_101', 'user_alpha');
    expect(toggledOff.added).toBe(false);
    expect(getWishlistIds('user_alpha')).toEqual(['item_202']);
  });

  it('computes currency-aware free shipping thresholds and flags mixed-currency carts', () => {
    const jpyBreakdown = calculateCartShippingBreakdown(
      [
        {
          id: 'jp_tee',
          bandName: 'Tokyo Noise',
          price: 4500,
          quantity: 1,
          currency: 'JPY',
        },
      ],
      {},
      'JPY'
    );
    expect(jpyBreakdown.primaryCurrency).toBe('JPY');
    expect(jpyBreakdown.hasMixedCurrencies).toBe(false);
    expect(jpyBreakdown.groups[0].freeThreshold).toBe(10000);
    expect(jpyBreakdown.shippingTotal).toBe(700);
    expect(jpyBreakdown.grandTotal).toBe(5200);

    const mixedBreakdown = calculateCartShippingBreakdown([
      { id: 'us_1', bandName: 'US Band', price: 30, quantity: 1, currency: 'USD' },
      { id: 'eu_1', bandName: 'EU Band', price: 25, quantity: 1, currency: 'EUR' },
    ]);
    expect(mixedBreakdown.hasMixedCurrencies).toBe(true);
    expect(mixedBreakdown.currencies).toEqual(['USD', 'EUR']);
  });

  it('persists listing status changes and immediately marks sold items out of stock', async () => {
    const item = { id: 'closet_status_1', price: 85, stock: 1 };
    expect(getListingStatus(item.id)).toBe('available');
    expect(getItemAvailableStock(item).isSoldOut).toBe(false);

    await setListingStatus(item.id, 'pending', 'user_marketplace_items');
    expect(getListingStatus(item.id)).toBe('pending');
    expect(getItemAvailableStock(item).isSoldOut).toBe(false);

    await setListingStatus(item.id, 'sold', 'user_marketplace_items');
    expect(getListingStatus(item.id)).toBe('sold');
    expect(getItemAvailableStock(item).isSoldOut).toBe(true);
  });
});
