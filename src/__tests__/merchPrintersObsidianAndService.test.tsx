import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SEEDED_PRINTERS,
  PLACEHOLDER_PHONES,
  MERCH_PRINTERS_STORAGE_KEY,
  CREATIVE_ALLIANCES_STORAGE_BASE,
  VENDOR_PRINTERS_TABLE,
  VENDOR_PRINTERS_SELECT_COLUMNS,
  loadLocalMerchPrinters,
  saveLocalMerchPrinters,
  isPrinterOnTourRoute,
  buildVendorPrinterDbPayload,
  fetchCloudMerchPrinters,
  upsertMerchPrinterToCloud,
  deleteMerchPrinterFromCloud,
  loadScopedCreativeAlliances,
  loadStagedAlliancePrinters,
  persistStagedAlliancePrinterAssignment,
  extractUpcomingTourCities,
  resolveSpecialtyForInventoryItem,
  buildReorderQuoteBrief,
  normalizeLabelWarehouseToInventoryItems,
  normalizePromoterMerchToInventoryItems,
  stagePendingPrinterReorderIntent,
  consumePendingPrinterReorderIntent,
} from '../services/merchPrintersService';
import { writeScopedStorageItem } from '../utils/scopedStorage';
import MerchandisePrintersView, {
  type MerchandisePrintersVariant,
} from '../components/portals/Band/MerchandisePrintersView';
import InventoryView from '../components/portals/Band/InventoryView';
import PromoterStorefrontCatalog from '../components/portals/Promoter/PromoterStorefrontCatalog';
import { resolveObsidianWorkspaceTheme } from '../utils/obsidianWorkspaceTheme';

const createMemoryStorage = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };
};

describe('merchPrintersService (Phase B — Deduplication, Schema Alignment & Bug Fixes)', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
  });

  it('provides one canonical seed dataset including p5 Cascade Pressing with zero placeholder phone leaks', () => {
    expect(DEFAULT_SEEDED_PRINTERS.length).toBeGreaterThanOrEqual(5);
    const cascade = DEFAULT_SEEDED_PRINTERS.find((p) => p.id === 'p5');
    expect(cascade).toBeDefined();
    expect(cascade?.name).toContain('Cascade Pressing');

    for (const printer of DEFAULT_SEEDED_PRINTERS) {
      expect(PLACEHOLDER_PHONES.has(printer.phone)).toBe(false);
    }
  });

  it('scrubs placeholder phones and backfills p5 Cascade Pressing when loading legacy localStorage', () => {
    localStorage.setItem(
      MERCH_PRINTERS_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'p1',
          name: 'Apex Screenprinting & Stitch',
          company_name: 'Apex Merch Co.',
          email: 'orders@apexprints.com',
          phone: '+1-800-555-0199',
          specialties: ['Tees'],
        },
        {
          id: 'p2',
          name: 'Classic Merch Press Ltd.',
          company_name: 'Classic Merch Ltd.',
          email: 'sales@classicmerchpress.co.uk',
          phone: '+44-20-7946-0192',
          specialties: ['Patches'],
        },
      ])
    );

    const loaded = loadLocalMerchPrinters();
    const p1 = loaded.find((p) => p.id === 'p1');
    const p2 = loaded.find((p) => p.id === 'p2');
    const p5 = loaded.find((p) => p.id === 'p5');

    expect(p1?.phone).toBe('');
    expect(p2?.phone).toBe('');
    expect(p2?.specialties).toContain('Vinyl Pressing');
    expect(p5).toBeDefined();
    expect(p5?.company_name).toBe('Cascade Wax Works');

    saveLocalMerchPrinters(loaded);
    const persisted = JSON.parse(localStorage.getItem(MERCH_PRINTERS_STORAGE_KEY) || '[]');
    expect(persisted.some((p: any) => p.id === 'p5')).toBe(true);
  });

  it('targets public.vendor_printers with only verified columns and never selects nonexistent columns', () => {
    expect(VENDOR_PRINTERS_TABLE).toBe('vendor_printers');
    const cols = VENDOR_PRINTERS_SELECT_COLUMNS.split(',').map((c) => c.trim());
    expect(cols).toEqual([
      'id',
      'company_name',
      'email',
      'phone',
      'notes',
      'rating',
      'price_range',
      'region',
      'specialties',
      'is_blacklisted',
      'blacklist_reason',
      'created_at',
      'creator_id',
    ]);
    expect(cols).not.toContain('location');
    expect(cols).not.toContain('website');
    expect(cols).not.toContain('specialty');
    expect(cols).not.toContain('turnaround');
  });

  it('fetches, upserts, and deletes against vendor_printers with safe payload column mapping', async () => {
    const selectMock = vi.fn().mockReturnThis();
    const orderMock = vi.fn().mockReturnThis();
    const limitMock = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'cloud_1',
          company_name: 'Iron Press Studio',
          email: 'shop@ironpress.io',
          phone: '+1-512-555-8821',
          notes: 'Heavyweight blanks',
          rating: 4.9,
          price_range: 'moderate',
          region: 'Austin, TX',
          specialties: ['T-Shirts, Hoodies, Shorts (Screen-print)'],
          is_blacklisted: false,
          blacklist_reason: null,
        },
      ],
      error: null,
    });
    const upsertMock = vi.fn().mockResolvedValue({ data: null, error: null });
    const eqMock = vi.fn().mockResolvedValue({ data: null, error: null });
    const deleteMock = vi.fn(() => ({ eq: eqMock }));
    const fromMock = vi.fn(() => ({
      select: selectMock,
      order: orderMock,
      limit: limitMock,
      upsert: upsertMock,
      delete: deleteMock,
    }));

    const supabaseMock = {
      from: fromMock,
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: 'user_abc' } } },
        }),
      },
    };

    const fetchRes = await fetchCloudMerchPrinters(supabaseMock);
    expect(fetchRes.connected).toBe(true);
    expect(fetchRes.rows).toHaveLength(1);
    expect(fromMock).toHaveBeenCalledWith('vendor_printers');
    expect(selectMock).toHaveBeenCalledWith(VENDOR_PRINTERS_SELECT_COLUMNS);

    const payload = buildVendorPrinterDbPayload(
      {
        ...DEFAULT_SEEDED_PRINTERS[0],
        blacklisted: true,
        blacklist_reason: 'Late shipment',
      },
      'user_abc'
    );
    expect(payload.is_blacklisted).toBe(true);
    expect(payload.blacklist_reason).toBe('Late shipment');
    expect(payload.creator_id).toBe('user_abc');
    expect((payload as any).location).toBeUndefined();

    const upserted = await upsertMerchPrinterToCloud(DEFAULT_SEEDED_PRINTERS[0], supabaseMock);
    expect(upserted).toBe(true);
    expect(upsertMock).toHaveBeenCalledTimes(1);

    const deleted = await deleteMerchPrinterFromCloud('cloud_1', supabaseMock);
    expect(deleted).toBe(true);
    expect(eqMock).toHaveBeenCalledWith('id', 'cloud_1');
  });

  it('guards blank and whitespace-only regions from falsely matching tour routes', () => {
    const tourRoute = ['Austin, TX', 'Portland, OR', 'Seattle, WA'];
    expect(isPrinterOnTourRoute('', tourRoute)).toBe(false);
    expect(isPrinterOnTourRoute('   ', tourRoute)).toBe(false);
    expect(isPrinterOnTourRoute(null, tourRoute)).toBe(false);
    expect(isPrinterOnTourRoute(undefined, tourRoute)).toBe(false);
    expect(isPrinterOnTourRoute('Austin, TX', [])).toBe(false);
    expect(isPrinterOnTourRoute('Austin, TX', ['   '])).toBe(false);
    expect(isPrinterOnTourRoute('Austin, TX', tourRoute)).toBe(true);
    expect(isPrinterOnTourRoute('Portland', tourRoute)).toBe(true);
    expect(isPrinterOnTourRoute('London, UK', tourRoute)).toBe(false);
  });

  it('reads Creative Alliances from scoped storage and persists staged printer assignments', () => {
    const userId = 'usr_creative_77';
    writeScopedStorageItem(
      CREATIVE_ALLIANCES_STORAGE_BASE,
      userId,
      JSON.stringify([
        { id: 'ally_1', studio_name: 'Obsidian Ink Collective' },
        { id: 'ally_2', studio_name: 'Graveyard Graphics' },
      ])
    );

    const alliances = loadScopedCreativeAlliances(userId);
    expect(alliances).toHaveLength(2);
    expect(alliances[0].studio_name).toBe('Obsidian Ink Collective');

    const { assignment, allAssignments } = persistStagedAlliancePrinterAssignment(
      {
        allianceId: 'ally_1',
        allianceName: 'Obsidian Ink Collective',
        printer: DEFAULT_SEEDED_PRINTERS[0],
      },
      userId
    );

    expect(assignment.alliance_id).toBe('ally_1');
    expect(assignment.printer_id).toBe('p1');
    expect(allAssignments).toHaveLength(1);

    const reloadedAssignments = loadStagedAlliancePrinters(userId);
    expect(reloadedAssignments).toHaveLength(1);
    expect(reloadedAssignments[0].printer_name).toBe('Apex Merch Co.');

    const updatedAlliances = loadScopedCreativeAlliances(userId);
    expect(updatedAlliances[0].staged_printer?.printer_id).toBe('p1');
    expect(updatedAlliances[1].staged_printer).toBeUndefined();
  });
});

describe('MerchandisePrintersView (Phase A — Obsidian 2.0 & Accessibility Hygiene)', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
  });

  const variantExpectations: Array<{ variant: MerchandisePrintersVariant; expectedHex: string }> = [
    { variant: 'band', expectedHex: '#39ff14' },
    { variant: 'label', expectedHex: '#f97316' },
    { variant: 'promoter', expectedHex: '#f59e0b' },
    { variant: 'creative', expectedHex: '#ec4899' },
  ];

  for (const { variant, expectedHex } of variantExpectations) {
    it(`renders ${variant} workspace with Obsidian 2.0 theme (${expectedHex}), ARIA tabs, proximity sort, and zero legacy neon slop`, () => {
      const theme = resolveObsidianWorkspaceTheme(variant, variant);
      expect(theme.hex).toBe(expectedHex);

      const html = renderToStaticMarkup(
        <MerchandisePrintersView
          inventory={[]}
          triggerNotification={() => {}}
          addLog={() => {}}
          variant={variant}
          onBack={() => {}}
          userId="usr_test_1"
        />
      );

      // Canonical workspace theme tokens present
      expect(html).toContain(theme.text);
      expect(html).toContain(theme.bgSoft);

      // Matte Obsidian surfaces & hairline borders
      expect(html).toContain('bg-[#0a0a0d]');
      expect(html).toContain('border-white/[0.08]');
      expect(html).toContain('tabular-nums');

      // Accessibility semantics & Back button
      expect(html).toContain('role="tablist"');
      expect(html).toContain('role="tab"');
      expect(html).toContain('aria-selected="true"');
      expect(html).toContain('value="proximity"');
      expect(html).toContain('>Back<');

      // Zero legacy colors, invalid Tailwind classes, pulse/ping animations, or sync telemetry pills
      expect(html).not.toContain('#00ffcc');
      expect(html).not.toContain('#57ffd9');
      expect(html).not.toContain('#df55ff');
      expect(html).not.toContain('#A855F7');
      expect(html).not.toContain('animate-pulse');
      expect(html).not.toContain('animate-ping');
      expect(html).not.toContain('animate-slide-down');
      expect(html).not.toContain('animate-fade-in');
      expect(html).not.toContain('zinc-850');
      expect(html).not.toContain('zinc-550');
      expect(html).not.toContain('zinc-650');
      expect(html).not.toContain('zinc-350');
      expect(html).not.toContain('zinc-355');
      expect(html).not.toContain('text-red-00');
      expect(html).not.toContain('Live Cloud Pool');
      expect(html).not.toContain('Offline Resilient');
      expect(html).not.toContain('Local Cache');
    });
  }

  it('has removed duplicated printer modals from InventoryView and dead {false && ...} mount from HomeV2DashboardView', () => {
    const invSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/InventoryView.tsx'),
      'utf8'
    );
    expect(invSource).not.toContain('community_printers_v1');
    expect(invSource).not.toContain('isPrintersModalOpen');
    expect(invSource).not.toContain('Community Production Printers');
    expect(invSource).not.toContain('setSelectedPrinterForReorder');

    const homeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/dashboard/HomeV2DashboardView.tsx'),
      'utf8'
    );
    expect(homeSource).not.toContain('MerchandisePrintersView');
    expect(homeSource).not.toContain('{false && (');
  });
});

describe('Phase C — Discoverability, Real Data Plumbing & Quick Quote Copy', () => {
  beforeEach(() => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
  });

  it('extracts deduplicated upcoming show cities while skipping past and canceled dates', () => {
    const cities = extractUpcomingTourCities(
      [
        { date: '2026-01-01', city: 'Past City', state: 'CA' },
        { date: '2027-02-12', city: 'Toronto', state: 'ON' },
        { date: '2027-02-14', city: 'Toronto', state: 'ON' },
        { date: '2027-02-16', city: 'Chicago', state: 'IL', is_canceled: true },
        { date: '2027-03-01', location: 'Portland, OR' },
        { date: '2027-03-05', venue_city: 'Austin', venue_state: 'TX', status: 'Confirmed' },
      ],
      '2026-12-30'
    );
    expect(cities).toEqual(['Toronto, ON', 'Portland, OR', 'Austin, TX']);
  });

  it('infers matching printer specialty and builds complete Quick Quote Briefs with specs', () => {
    expect(resolveSpecialtyForInventoryItem({ name: 'Splatter 12" LP', item_type: 'Vinyl / LP' })).toBe(
      'Vinyl Pressing'
    );
    expect(resolveSpecialtyForInventoryItem({ name: 'Debut Digipak', item_type: 'CD' })).toBe(
      'CD / Cassette Duplication'
    );
    expect(resolveSpecialtyForInventoryItem({ name: 'Tour Heavyweight Tee', item_type: 'Apparel' })).toBe(
      'T-Shirts, Hoodies, Shorts (Screen-print)'
    );

    const brief = buildReorderQuoteBrief({
      itemName: 'Logo Hoodie',
      remainingStock: 4,
      quantity: 100,
      supplierName: 'Apex Merch Co.',
      formatSpec: 'Heavyweight 14oz Pullover',
      printColors: '3-color front + sleeve hit',
      deadlineDate: '2027-04-01',
    });
    expect(brief).toContain('Hi Apex Merch Co. team,');
    expect(brief).toContain('Logo Hoodie');
    expect(brief).toContain('4 units remaining');
    expect(brief).toContain('100 units');
    expect(brief).toContain('Garment / Format: Heavyweight 14oz Pullover');
    expect(brief).toContain('Print Colors / Finish: 3-color front + sleeve hit');
    expect(brief).toContain('Target Deadline: 2027-04-01');
  });

  it('stages and consumes pending low-stock reorder intents cleanly via sessionStorage', () => {
    stagePendingPrinterReorderIntent({ id: 'inv_low_1', name: 'Tour Tee', table_stock: 3, van_stock: 0 });
    const consumed = consumePendingPrinterReorderIntent();
    expect(consumed?.id).toBe('inv_low_1');
    expect(consumePendingPrinterReorderIntent()).toBeNull();
  });

  it('normalizes Label warehouse releases & apparel (excluding POD) and Promoter merch to InventoryItem[]', () => {
    const labelItems = normalizeLabelWarehouseToInventoryItems({
      catalogReleases: {
        b1: [
          {
            id: 'rel_vinyl',
            title: 'Oblivion LP',
            price: 28,
            formats: { vinyl: { warehouse_qty: 6 } },
          },
          {
            id: 'rel_pod',
            title: 'POD Only Tape',
            price: 12,
            formats: { cassette: { warehouse_qty: 0 } },
          },
        ],
      },
      catalogApparel: {
        b1: [
          { id: 'app_1', title: 'Label Crewneck', price: 45, warehouse_qty: 8 },
        ],
      },
      labelRosterData: [{ id: 'b1', name: 'Necro Forge' }],
      labelDisplayName: 'Iron Crypt Records',
      podItems: { rel_pod: true },
    });

    expect(labelItems).toHaveLength(2);
    expect(labelItems[0].item_type).toBe('Vinyl / LP');
    expect(labelItems[0].van_stock).toBe(6);
    expect(labelItems[0].status).toBe('Critical');
    expect(labelItems[1].item_type).toBe('Apparel');
    expect(labelItems[1].van_stock).toBe(8);

    const promoterItems = normalizePromoterMerchToInventoryItems([
      { id: 'pm_1', name: '18x24 Foil Gig Poster', category: 'poster', price: 25, stock: 5 },
    ]);
    expect(promoterItems).toHaveLength(1);
    expect(promoterItems[0].item_type).toBe('Poster / Print');
    expect(promoterItems[0].table_stock).toBe(5);
    expect(promoterItems[0].status).toBe('Critical');
  });

  it('renders Quick Quote Copy button and optional spec inputs inside Reorder modal and removes hardcoded ACTIVE_TOUR_ROUTE', () => {
    const printersSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Band/MerchandisePrintersView.tsx'),
      'utf8'
    );
    expect(printersSource).not.toContain('ACTIVE_TOUR_ROUTE');

    const html = renderToStaticMarkup(
      <MerchandisePrintersView
        inventory={[]}
        triggerNotification={() => {}}
        addLog={() => {}}
        variant="band"
        tourRouteCities={['Portland, OR', 'Seattle, WA']}
        initialReorderItem={{
          id: 'inv_1',
          name: 'Death Tour Tee',
          item_type: 'T-Shirt',
          price: 30,
          table_stock: 4,
          van_stock: 2,
          initial_batch_size: 100,
          status: 'Critical',
        }}
      />
    );

    expect(html).toContain('Copy Quote Brief');
    expect(html).toContain('Open Mail App');
    expect(html).toContain('Garment / Format (Optional)');
    expect(html).toContain('Print Colors (Optional)');
    expect(html).toContain('Target Deadline (Optional)');
    expect(html).toContain('Sort by Tour Route Proximity (2)');
  });

  it('renders contextual Find Printer / Reorder trigger on Critical/Warning cards in both Full and Simple Band modes', () => {
    const items = [
      {
        id: 'low_1',
        name: 'Critical Tee',
        item_type: 'Apparel',
        price: 25,
        table_stock: 3,
        van_stock: 0,
        low_threshold: 10,
        status: 'Critical' as const,
      },
      {
        id: 'ok_1',
        name: 'Healthy Vinyl',
        item_type: 'Vinyl',
        price: 30,
        table_stock: 50,
        van_stock: 50,
        low_threshold: 10,
        status: 'Healthy' as const,
      },
    ];

    for (const mode of ['full', 'simple'] as const) {
      const html = renderToStaticMarkup(
        <InventoryView
          inventory={items}
          setInventory={() => {}}
          onBack={() => {}}
          triggerNotification={() => {}}
          addLog={() => {}}
          stagedDistroItems={[]}
          setStagedDistroItems={() => {}}
          bandViewMode={mode}
          onNavigateToPrinters={() => {}}
        />
      );
      expect(html).toContain('Find Printer / Reorder');
      const triggerCount = (html.match(/Find Printer \/ Reorder/g) || []).length;
      expect(triggerCount).toBe(1);
    }
  });

  it('renders Promoter Find Printer (Posters / Merch) button with canonical #f59e0b amber tokens and leaves Creative untouched', () => {
    const html = renderToStaticMarkup(
      <PromoterStorefrontCatalog
        promoterName="Black Spire Live"
        storefrontScopeId="promo_1"
        activeCurrency="USD"
        availableEvents={[]}
        shows={[{ id: 's1', date: '2027-05-01', city: 'Portland', state: 'OR' }]}
        ticketingEventId=""
        onStorefrontUpdated={() => {}}
      />
    );
    expect(html).toContain('Find Printer (Posters / Merch)');
    expect(html).toContain('text-amber-400');
    expect(html).toContain('border-amber-500/35');

    const labelSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Label/LabelDashboardViewV2.tsx'),
      'utf8'
    );
    expect(labelSource).toContain('normalizeLabelWarehouseToInventoryItems');
    expect(labelSource).not.toContain('inventory={[]}');

    const creativeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portals/Creative/CreativeDashboardViewV2.tsx'),
      'utf8'
    );
    expect(creativeSource).not.toContain('MerchandisePrintersView');
  });
});
