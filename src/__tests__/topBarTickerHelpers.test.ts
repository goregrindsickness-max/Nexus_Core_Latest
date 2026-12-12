import { describe, expect, it } from 'vitest';
import { buildTopBarTickerItems } from '../utils/topBarTickerHelpers';
import { InventoryItem, Offer, Sale, Show } from '../types';

const makeShow = (overrides: Partial<Show> = {}): Show => ({
  id: 'show-1',
  created_at: '2026-06-01T00:00:00Z',
  band_id: 'band-1',
  name: 'The Cobalt',
  city: 'Vancouver',
  country: 'Canada',
  date: '2026-07-15',
  status: 'scheduled',
  ...overrides,
});

describe('buildTopBarTickerItems', () => {
  it('returns clean actionable onboarding briefing when workspace has no active operational alerts', () => {
    const items = buildTopBarTickerItems({
      bandName: 'VIRULENT EXCISION',
      referenceDate: new Date('2026-07-01T12:00:00Z'),
    });

    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe('BRIEFING');
    expect(items[0].text).toContain('VIRULENT EXCISION');
    expect(items[0].action).toBe('open_events');
  });

  it('orders critical operational alerts by priority from sync/settle/border down to roster requests', () => {
    const refDate = new Date(2026, 6, 1, 14, 0, 0); // 2026-07-01 local
    const usShow = makeShow({
      id: 'show-us',
      name: 'El Corazon',
      city: 'Seattle',
      country: 'United States',
      date: '2026-07-05',
      load_in_time: '16:00',
      soundcheck_time: '17:00',
    });
    const caShow = makeShow({
      id: 'show-ca',
      name: 'The Cobalt',
      city: 'Vancouver',
      country: 'Canada',
      date: '2026-07-08',
    });
    const pastUnsettled = makeShow({
      id: 'show-past',
      name: 'Dante’s',
      city: 'Portland',
      country: 'United States',
      date: '2026-06-29',
    });

    const inventory: InventoryItem[] = [
      {
        id: 'inv-1',
        band_id: 'band-1',
        name: 'Tour Hoodie XL',
        category: 'Apparel',
        price: 55,
        stock: 0,
        table_stock: 0,
        van_stock: 0,
      } as any,
      {
        id: 'inv-2',
        band_id: 'band-1',
        name: 'Logo Patch',
        category: 'Accessories',
        price: 8,
        stock: 10,
        table_stock: 1,
        van_stock: 2,
      } as any,
    ];

    const sales: Sale[] = [
      {
        id: 'sale-1',
        band_id: 'band-1',
        item_name: 'Tour Shirt L',
        item_type: 'Apparel',
        amount: 30,
        quantity: 2,
        payment_method: 'CASH',
        currency: 'USD',
        created_at: new Date(2026, 6, 1, 11, 30, 0).toISOString(),
      },
      {
        id: 'sale-2',
        band_id: 'band-1',
        item_name: 'Vinyl LP',
        item_type: 'Music',
        amount: 25,
        quantity: 1,
        payment_method: 'CARD',
        currency: 'CAD',
        created_at: new Date(2026, 6, 1, 12, 15, 0).toISOString(),
      },
      {
        id: 'sale-yesterday',
        band_id: 'band-1',
        item_name: 'CD',
        item_type: 'Music',
        amount: 15,
        quantity: 3,
        payment_method: 'CASH',
        currency: 'USD',
        created_at: new Date(2026, 5, 30, 22, 0, 0).toISOString(),
      },
    ];

    const offers: Offer[] = [
      {
        id: 'offer-1',
        status: 'pending',
        venue_name: 'Star Theater',
      } as any,
    ];

    const items = buildTopBarTickerItems({
      bandName: 'VIRULENT EXCISION',
      isOnline: true,
      pendingSyncCount: 2,
      shows: [usShow, caShow],
      currentOrNextShow: usShow,
      countdownString: '4d 2h',
      hasSettleReminder: true,
      firstShowToSettle: pastUnsettled,
      inventory,
      sales,
      offers,
      notifications: [
        { id: 'n1', title: 'Promoter updated load-in', is_read: false },
        { id: 'n2', title: 'Old read alert', is_read: true },
      ],
      bandJoinRequests: [{ id: 'jr1', status: 'pending' }],
      referenceDate: refDate,
    });

    expect(items.map((i) => i.tag)).toEqual([
      'SYNC',
      'SETTLE',
      'BORDER',
      'NEXT SHOW',
      'OFFERS',
      'STOCK OUT',
      'SALES TODAY',
      'ALERTS',
      'ROSTER',
    ]);

    expect(items[0].action).toBe('sync_queue');
    expect(items[1].text).toContain('Dante’s (Portland)');
    expect(items[2].text).toContain('Vancouver');
    expect(items[3].text).toContain('El Corazon');
    expect(items[3].text).toContain('4d 2h');
    expect(items[4].text).toContain('Star Theater');
    expect(items[5].text).toContain('1 merch item sold out (Tour Hoodie XL)');
    expect(items[5].text).toContain('2 total low-stock SKUs');
    expect(items[6].text).toContain('3 units');
    expect(items[6].text).toContain('2 orders');
    expect(items[6].text).toContain(' + ');
    expect(items[7].text).toContain('1 unread alert');
    expect(items[8].text).toContain('1 pending band member join request');
  });

  it('uses table_stock + van_stock totals for LOW MERCH warning when nothing is sold out', () => {
    const items = buildTopBarTickerItems({
      inventory: [
        {
          id: 'inv-ok',
          band_id: 'band-1',
          name: 'Beanie',
          category: 'Apparel',
          price: 20,
          stock: 2,
          table_stock: 4,
          van_stock: 6,
        } as any,
        {
          id: 'inv-low',
          band_id: 'band-1',
          name: 'Cassette Tape',
          category: 'Music',
          price: 12,
          stock: 15,
          table_stock: 2,
          van_stock: 1,
        } as any,
      ],
      referenceDate: new Date(2026, 6, 1, 12, 0, 0),
    });

    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe('LOW MERCH');
    expect(items[0].tone).toBe('warning');
    expect(items[0].text).toContain('Cassette Tape (3 left)');
    expect(items[0].action).toBe('open_merch');
  });

  it('ignores border crossings more than 30 days out and flags OFFLINE status cleanly', () => {
    const refDate = new Date(2026, 6, 1, 12, 0, 0);
    const items = buildTopBarTickerItems({
      isOnline: false,
      pendingSyncCount: 0,
      shows: [
        makeShow({ id: 's1', city: 'Seattle', country: 'United States', date: '2026-09-10' }),
        makeShow({ id: 's2', city: 'Vancouver', country: 'Canada', date: '2026-09-12' }),
      ],
      referenceDate: refDate,
    });

    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe('OFFLINE');
    expect(items[0].text).toContain('Local changes saved safely');
  });
});
