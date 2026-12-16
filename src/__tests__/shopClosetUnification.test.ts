import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

type Row = Record<string, any>;

interface MockDbState {
  user_marketplace_items: Row[];
  profiles: Row[];
  orders: Row[];
  payout_ledger_entries: Row[];
  stripe_webhook_events: Row[];
  bands: Row[];
  promoters: Row[];
  labels: Row[];
  asset_revenue_splits: Row[];
  inventory: Row[];
  releases: Row[];
}

const mockDb: MockDbState = {
  user_marketplace_items: [],
  profiles: [],
  orders: [],
  payout_ledger_entries: [],
  stripe_webhook_events: [],
  bands: [],
  promoters: [],
  labels: [],
  asset_revenue_splits: [],
  inventory: [],
  releases: [],
};

function createTableBuilder(tableName: keyof MockDbState) {
  let filters: Array<(r: Row) => boolean> = [];
  let pendingUpdate: Row | null = null;
  let pendingInsert: Row[] | null = null;
  let pendingUpsert: { rows: Row[]; onConflict?: string } | null = null;
  let pendingDelete = false;
  let isSingle = false;
  let limitVal: number | null = null;

  const exec = () => {
    const table = mockDb[tableName] || [];
    if (pendingInsert) {
      const inserted = pendingInsert.map((item, idx) => ({
        id: item.id || `${tableName}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        created_at: item.created_at || new Date().toISOString(),
        ...item,
      }));
      table.push(...inserted);
      return { data: isSingle ? inserted[0] : inserted, error: null };
    }
    if (pendingUpsert) {
      const result: Row[] = [];
      for (const item of pendingUpsert.rows) {
        const idx = table.findIndex((existing) => existing.id && existing.id === item.id);
        if (idx >= 0) {
          table[idx] = { ...table[idx], ...item };
          result.push(table[idx]);
        } else {
          const created = {
            id: item.id || `${tableName}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            ...item,
          };
          table.push(created);
          result.push(created);
        }
      }
      return { data: isSingle ? result[0] : result, error: null };
    }

    let matched = table.filter((row) => filters.every((fn) => fn(row)));

    if (pendingDelete) {
      const idsToDelete = new Set(matched.map((m) => m.id));
      mockDb[tableName] = table.filter((r) => !idsToDelete.has(r.id));
      return { data: matched, error: null };
    }

    if (pendingUpdate) {
      const updatedRows: Row[] = [];
      for (const row of matched) {
        Object.assign(row, pendingUpdate);
        updatedRows.push({ ...row });
      }
      const sliced = limitVal ? updatedRows.slice(0, limitVal) : updatedRows;
      return { data: isSingle ? sliced[0] || null : sliced, error: null };
    }

    if (limitVal !== null) matched = matched.slice(0, limitVal);
    return { data: isSingle ? matched[0] || null : matched, error: null };
  };

  const builder: any = {
    select: () => builder,
    insert: (rows: Row | Row[]) => {
      pendingInsert = Array.isArray(rows) ? rows : [rows];
      return builder;
    },
    upsert: (rows: Row | Row[], opts?: { onConflict?: string }) => {
      pendingUpsert = { rows: Array.isArray(rows) ? rows : [rows], onConflict: opts?.onConflict };
      return builder;
    },
    update: (patch: Row) => {
      pendingUpdate = patch;
      return builder;
    },
    delete: () => {
      pendingDelete = true;
      return builder;
    },
    eq: (col: string, val: any) => {
      filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
      return builder;
    },
    in: (col: string, vals: any[]) => {
      const set = new Set(vals.map((v) => String(v)));
      filters.push((r) => set.has(String(r[col] ?? '')));
      return builder;
    },
    ilike: (col: string, val: string) => {
      const needle = String(val || '').replace(/%/g, '').toLowerCase();
      filters.push((r) => String(r[col] || '').toLowerCase().includes(needle));
      return builder;
    },
    or: (expr: string) => {
      const parts = expr.split(',').map((s) => s.trim());
      filters.push((r) =>
        parts.some((p) => {
          const [col, op, val] = p.split('.');
          if (op === 'eq') return String(r[col] ?? '') === String(val ?? '');
          return false;
        })
      );
      return builder;
    },
    order: () => builder,
    limit: (n: number) => {
      limitVal = n;
      return builder;
    },
    maybeSingle: () => {
      isSingle = true;
      return Promise.resolve(exec());
    },
    single: () => {
      isSingle = true;
      return Promise.resolve(exec());
    },
    then: (resolve: any, reject?: any) => Promise.resolve(exec()).then(resolve, reject),
  };

  return builder;
}

const mockSupabaseClient = {
  from: (table: keyof MockDbState) => createTableBuilder(table),
};

const mockStripe = {
  checkout: {
    sessions: {
      create: vi.fn(async (params: any) => ({
        id: `cs_closet_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        url: `https://checkout.stripe.com/pay/${params?.metadata?.orderId || 'ok'}`,
      })),
    },
  },
  transfers: {
    create: vi.fn(async (params: any) => ({
      id: `tr_closet_${Date.now()}`,
      amount: params.amount,
      destination: params.destination,
    })),
  },
  webhooks: {
    constructEvent: vi.fn((rawBody: any) => {
      if (Buffer.isBuffer(rawBody)) return JSON.parse(rawBody.toString('utf8'));
      if (typeof rawBody === 'string') return JSON.parse(rawBody);
      return rawBody;
    }),
  },
};

vi.mock('../../server/lib/supabaseAdmin', () => ({
  getSupabaseService: () => mockSupabaseClient,
  getVaultSecret: async () => 'whsec_test_secret',
  getUserOwnedEntityIds: async (_sb: any, user: any) => [typeof user === 'string' ? user : user?.id],
  assertBandOrEntityOwner: async () => true,
  hasAnyOwnershipMatch: (_user: any, owned: string[], targets: Array<string | null | undefined>) =>
    targets.some((t) => t && owned.includes(String(t))),
  stripEntityPrefix: (id: string) => String(id || '').replace(/^(band_|profile_|promoter_|label_|creative_)/, ''),
}));

vi.mock('../../server/lib/clients', () => ({
  getStripeAsync: async () => mockStripe,
  getGemini: async () => null,
  uploadsDir: '/tmp',
  dataDir: '/tmp',
  decodeValidatedBase64Image: () => ({ ok: true, ext: 'png', mime: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }),
  enrichVenueWithBlackBook: async () => {},
  readShowRsvps: () => [],
  writeShowRsvps: () => {},
  syncRsvpToSupabase: async () => {},
  loadPushSubscriptionsAsync: async () => [],
  writePushSubscriptions: () => {},
}));

vi.mock('../../server/middleware/auth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const uid = req.headers['x-test-user-id'];
    if (!uid) return res.status(401).json({ error: 'Auth required' });
    req.authUser = { id: String(uid), email: `${uid}@nexuscore.test` };
    next();
  },
  optionalAuth: (req: any, _res: any, next: any) => {
    const uid = req.headers['x-test-user-id'];
    if (uid) {
      req.authUser = { id: String(uid), email: `${uid}@nexuscore.test` };
    }
    next();
  },
  requireAdmin: (req: any, res: any, next: any) => {
    const uid = req.headers['x-test-user-id'];
    if (!uid) return res.status(401).json({ error: 'Auth required' });
    req.authUser = { id: String(uid), email: `${uid}@nexuscore.test` };
    next();
  },
}));

import {
  paymentsRouter,
  resetProcessedWebhookEvents,
  sweepExpiredShopOrders,
} from '../../server/routes/payments';
import { calculateCartShippingBreakdown } from '../services/shopCommerceService';

function createTestApp() {
  const app = express();
  app.use(
    express.json({
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(paymentsRouter);
  return app;
}

describe('Shop & Profile Closet Unification (One Roof, Two Lanes)', () => {
  beforeEach(() => {
    resetProcessedWebhookEvents();
    mockStripe.checkout.sessions.create.mockClear();
    mockStripe.transfers.create.mockClear();

    mockDb.user_marketplace_items = [];
    mockDb.profiles = [
      {
        id: 'seller_u1',
        display_name: 'RiffMaster Gear',
        stripe_account_id: 'acct_1SellerConnectReal1234',
      },
      {
        id: 'buyer_u2',
        display_name: 'Underground Fan',
        stripe_account_id: null,
      },
    ];
    mockDb.orders = [];
    mockDb.payout_ledger_entries = [];
    mockDb.stripe_webhook_events = [];
    mockDb.bands = [];
    mockDb.promoters = [];
    mockDb.labels = [];
    mockDb.asset_revenue_splits = [];
    mockDb.inventory = [];
    mockDb.releases = [];
  });

  it('rejects checkout with 409 if a Closet listing is already sold', async () => {
    mockDb.user_marketplace_items.push({
      id: 'closet_sold_1',
      seller_id: 'seller_u1',
      seller_name: 'RiffMaster Gear',
      title: 'Sold Mesa 4x12 Cab',
      price: 650,
      shipping_price: 45,
      shipping_scope: 'Domestic (US)',
      is_sold: true,
      status: 'sold',
    });

    const app = createTestApp();
    const res = await request(app)
      .post('/api/payments/create-cart-checkout')
      .set('x-test-user-id', 'buyer_u2')
      .send({
        orderType: 'closet',
        cartItems: [
          {
            id: 'closet_sold_1',
            marketplaceItemId: 'closet_sold_1',
            sourceTable: 'user_marketplace_items',
            name: 'Sold Mesa 4x12 Cab',
            price: 650,
            quantity: 1,
          },
        ],
      });

    expect(res.status).toBe(409);
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('rejects self-purchase of a Closet listing with 400', async () => {
    mockDb.user_marketplace_items.push({
      id: 'closet_own_1',
      seller_id: 'seller_u1',
      seller_name: 'RiffMaster Gear',
      title: 'HM-2W Waza Craft Pedal',
      price: 160,
      shipping_price: 12,
      shipping_scope: 'Domestic (US)',
      is_sold: false,
      status: 'active',
    });

    const app = createTestApp();
    const res = await request(app)
      .post('/api/payments/create-cart-checkout')
      .set('x-test-user-id', 'seller_u1')
      .send({
        orderType: 'closet',
        cartItems: [
          {
            id: 'closet_own_1',
            marketplaceItemId: 'closet_own_1',
            sourceTable: 'user_marketplace_items',
            name: 'HM-2W Waza Craft Pedal',
            price: 160,
            quantity: 1,
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('hydrates authoritative Closet seller/price/shipping, marks item sold on webhook, and releases 92.23% payout only after two-sided confirmation', async () => {
    mockDb.user_marketplace_items.push({
      id: 'closet_amp_1',
      seller_id: 'seller_u1',
      seller_name: 'RiffMaster Gear',
      title: 'Peavey 5150 Block Letter Head',
      price: 1000,
      shipping_price: 50,
      shipping_scope: 'Domestic (US)',
      is_sold: false,
      status: 'active',
    });

    const app = createTestApp();

    // 1) Buyer initiates Checkout (even if client sends tampered price/seller, server uses DB values)
    const checkoutRes = await request(app)
      .post('/api/payments/create-cart-checkout')
      .set('x-test-user-id', 'buyer_u2')
      .send({
        orderType: 'closet',
        shippingCost: 50,
        cartItems: [
          {
            id: 'closet_amp_1',
            marketplaceItemId: 'closet_amp_1',
            sourceTable: 'user_marketplace_items',
            name: 'Peavey 5150 Block Letter Head',
            price: 1, // tampered client price — server must override with $1000
            sellerId: 'wrong_seller', // tampered seller — server must override with seller_u1
            quantity: 1,
          },
        ],
      });

    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.url).toContain('https://checkout.stripe.com/pay/');
    const orderId = checkoutRes.body.orderId;
    expect(orderId).toBeTruthy();

    // Verify Stripe Checkout Session received authoritative $1000 item + $50 shipping line item
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    const stripeSessionArgs = mockStripe.checkout.sessions.create.mock.calls[0][0];
    expect(stripeSessionArgs.line_items).toHaveLength(2);
    expect(stripeSessionArgs.line_items[0].price_data.unit_amount).toBe(100000);
    expect(stripeSessionArgs.line_items[1].price_data.product_data.name).toBe('Standard Shipping & Handling');
    expect(stripeSessionArgs.line_items[1].price_data.unit_amount).toBe(5000);
    expect(stripeSessionArgs.metadata.marketplaceItemIds).toBe('closet_amp_1');

    // Verify ledger entry created in pending_confirmation with 7.77% platform fee / 92.23% net
    expect(mockDb.payout_ledger_entries).toHaveLength(1);
    const ledgerRow = mockDb.payout_ledger_entries[0];
    expect(ledgerRow.source_module).toBe('CLOSET_P2P');
    expect(ledgerRow.recipient_entity_id).toBe('seller_u1');
    expect(ledgerRow.payer_user_id).toBe('buyer_u2');
    expect(ledgerRow.payout_status).toBe('pending_confirmation');
    expect(ledgerRow.gross_cents).toBe(100000);
    expect(ledgerRow.platform_fee_cents).toBe(7770);
    expect(ledgerRow.net_cents).toBe(92230);

    // 2) Stripe Webhook fires checkout.session.completed
    const webhookRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', 't=1,v1=valid')
      .send({
        id: 'evt_closet_paid_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: checkoutRes.body.sessionId,
            payment_intent: 'pi_closet_1',
            amount_total: 105000,
            metadata: {
              orderId,
              userId: 'buyer_u2',
              orderType: 'closet',
              marketplaceItemIds: 'closet_amp_1',
            },
          },
        },
      });

    expect(webhookRes.status).toBe(200);
    // Closet item atomically marked sold
    expect(mockDb.user_marketplace_items[0].is_sold).toBe(true);
    expect(mockDb.user_marketplace_items[0].status).toBe('sold');
    expect(mockDb.user_marketplace_items[0].buyer_id).toBe('buyer_u2');
    expect(mockDb.user_marketplace_items[0].order_id).toBe(orderId);
    expect(mockDb.user_marketplace_items[0].sold_at).toBeTruthy();

    // Ledger MUST remain in pending_confirmation awaiting two-sided confirmation
    expect(mockDb.payout_ledger_entries[0].payout_status).toBe('pending_confirmation');
    expect(mockStripe.transfers.create).not.toHaveBeenCalled();

    // 3) Unauthorized third party cannot confirm delivery
    const unauthRes = await request(app)
      .post(`/api/shop/orders/${ledgerRow.id}/confirm-delivery`)
      .set('x-test-user-id', 'random_stranger')
      .send({});
    expect(unauthRes.status).toBe(403);

    // 4) Buyer confirms delivery first -> stays pending_confirmation, no transfer yet
    const buyerConfirm = await request(app)
      .post(`/api/shop/orders/${ledgerRow.id}/confirm-delivery`)
      .set('x-test-user-id', 'buyer_u2')
      .send({});
    expect(buyerConfirm.status).toBe(200);
    expect(buyerConfirm.body.bothConfirmed).toBe(false);
    expect(buyerConfirm.body.released).toBe(false);
    expect(buyerConfirm.body.entry.buyer_confirmed_at).toBeTruthy();
    expect(buyerConfirm.body.entry.recipient_confirmed_at).toBeNull();
    expect(buyerConfirm.body.entry.payout_status).toBe('pending_confirmation');
    expect(mockStripe.transfers.create).not.toHaveBeenCalled();

    // 5) Seller confirms delivery/pickup -> bothConfirmed === true, executes 92.23% Stripe Transfer
    const sellerConfirm = await request(app)
      .post(`/api/shop/orders/${ledgerRow.id}/confirm-delivery`)
      .set('x-test-user-id', 'seller_u1')
      .send({});
    expect(sellerConfirm.status).toBe(200);
    expect(sellerConfirm.body.bothConfirmed).toBe(true);
    expect(sellerConfirm.body.released).toBe(true);
    expect(mockStripe.transfers.create).toHaveBeenCalledTimes(1);
    expect(mockStripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 92230,
        destination: 'acct_1SellerConnectReal1234',
        currency: 'usd',
      })
    );
    expect(mockDb.payout_ledger_entries[0].payout_status).toBe('paid');
  });

  it('auto-advances undisputed Shop/Closet orders past 7 days via sweepExpiredShopOrders and skips disputed/unexpired ones', async () => {
    const pastIso = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const futureIso = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    mockDb.payout_ledger_entries.push(
      {
        id: 'led_expired_ok',
        order_id: 'ord_exp_1',
        transfer_group: 'order_ord_exp_1',
        source_module: 'CLOSET_P2P',
        recipient_entity_type: 'profile',
        recipient_entity_id: 'seller_u1',
        payer_user_id: 'buyer_u2',
        stripe_account_id: 'acct_1SellerConnectReal1234',
        payout_status: 'pending_confirmation',
        gross_cents: 10000,
        platform_fee_cents: 777,
        net_cents: 9223,
        currency: 'usd',
        unlocks_at: pastIso,
        disputed_at: null,
      },
      {
        id: 'led_expired_disputed',
        order_id: 'ord_disp_2',
        transfer_group: 'order_ord_disp_2',
        source_module: 'distro_shop',
        recipient_entity_type: 'profile',
        recipient_entity_id: 'seller_u1',
        payer_user_id: 'buyer_u2',
        stripe_account_id: 'acct_1SellerConnectReal1234',
        payout_status: 'pending_confirmation',
        gross_cents: 10000,
        platform_fee_cents: 777,
        net_cents: 9223,
        currency: 'usd',
        unlocks_at: pastIso,
        disputed_at: pastIso,
      },
      {
        id: 'led_not_due',
        order_id: 'ord_future_3',
        transfer_group: 'order_ord_future_3',
        source_module: 'CLOSET_P2P',
        recipient_entity_type: 'profile',
        recipient_entity_id: 'seller_u1',
        payer_user_id: 'buyer_u2',
        stripe_account_id: 'acct_1SellerConnectReal1234',
        payout_status: 'pending_confirmation',
        gross_cents: 10000,
        platform_fee_cents: 777,
        net_cents: 9223,
        currency: 'usd',
        unlocks_at: futureIso,
        disputed_at: null,
      }
    );

    const advanced = await sweepExpiredShopOrders(mockSupabaseClient, mockStripe as any);
    expect(advanced).toBe(1);
    expect(mockStripe.transfers.create).toHaveBeenCalledTimes(1);
    expect(mockStripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 9223,
        destination: 'acct_1SellerConnectReal1234',
      })
    );
    expect(mockDb.payout_ledger_entries.find((r) => r.id === 'led_expired_ok')?.payout_status).toBe('paid');
    expect(mockDb.payout_ledger_entries.find((r) => r.id === 'led_expired_disputed')?.payout_status).toBe('pending_confirmation');
    expect(mockDb.payout_ledger_entries.find((r) => r.id === 'led_not_due')?.payout_status).toBe('pending_confirmation');
  });

  it('lists visible Shop/Closet orders for buyer & seller via GET /api/shop/orders', async () => {
    mockDb.payout_ledger_entries.push({
      id: 'led_vis_1',
      order_id: 'ord_vis_1',
      source_module: 'CLOSET_P2P',
      recipient_entity_type: 'profile',
      recipient_entity_id: 'seller_u1',
      recipient_name: 'RiffMaster Gear',
      payer_user_id: 'buyer_u2',
      payout_status: 'pending_confirmation',
      gross_cents: 20000,
      platform_fee_cents: 1554,
      net_cents: 18446,
      currency: 'usd',
      unlocks_at: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
    });

    const app = createTestApp();
    const buyerRes = await request(app)
      .get('/api/shop/orders')
      .set('x-test-user-id', 'buyer_u2');
    expect(buyerRes.status).toBe(200);
    expect(buyerRes.body.orders).toHaveLength(1);
    expect(buyerRes.body.orders[0].caller_role).toBe('buyer');

    const sellerRes = await request(app)
      .get('/api/shop/orders')
      .set('x-test-user-id', 'seller_u1');
    expect(sellerRes.status).toBe(200);
    expect(sellerRes.body.orders).toHaveLength(1);
    expect(sellerRes.body.orders[0].caller_role).toBe('seller');
  });

  it('calculates per-item shipping accurately for Closet P2P vs Official Shop items', () => {
    const breakdown = calculateCartShippingBreakdown([
      {
        id: 'closet_1',
        sourceTable: 'user_marketplace_items',
        sellerId: 'seller_u1',
        sellerName: 'RiffMaster Gear',
        price: 120,
        quantity: 1,
        shippingPrice: 18,
        shippingScope: 'Domestic (US)',
      },
      {
        id: 'closet_pickup_2',
        sourceTable: 'user_marketplace_items',
        sellerId: 'seller_u3',
        sellerName: 'Local Cab Guy',
        price: 400,
        quantity: 1,
        shippingPrice: 40,
        shippingScope: 'Local Pick-up Only',
      },
      {
        id: 'official_1',
        bandName: 'Vortex Ritual',
        price: 30,
        quantity: 1,
      },
    ]);

    expect(breakdown.subtotal).toBe(550);
    // $18 (Closet 1) + $0 (Local Pick-up Only) + $5 (Official flat rate under $75)
    expect(breakdown.shippingTotal).toBe(23);
    expect(breakdown.grandTotal).toBe(573);
  });

  it('resolves authoritative per-format pricing for releases (CD Digipak $15 / Cassette Tape $12) on cart checkout', async () => {
    const releaseUuid = '11111111-2222-4333-8444-555555555555';
    mockDb.releases.push({
      id: releaseUuid,
      band_id: 'band_ve_1',
      title: 'Drug-Induced Psychosis',
      price: 25,
      formats: {
        vinyl: { price: 25, warehouse_qty: 100 },
        cd: { price: 15, warehouse_qty: 200 },
        cassette: { price: 12, warehouse_qty: 150 },
      },
    });
    mockDb.bands.push({
      id: 'band_ve_1',
      band_name: 'Virulent Excision',
      stripe_account_id: 'acct_1SellerConnectReal1234',
    });

    const app = createTestApp();
    const res = await request(app)
      .post('/api/payments/create-cart-checkout')
      .set('x-test-user-id', 'buyer_u2')
      .send({
        cartItems: [
          {
            id: releaseUuid,
            productId: releaseUuid,
            bandId: 'band_ve_1',
            bandName: 'Virulent Excision',
            name: 'Drug-Induced Psychosis',
            selectedSize: 'CD Digipak',
            price: 1, // tampered client price — server must enforce $15 for CD Digipak
            quantity: 1,
          },
          {
            id: releaseUuid,
            productId: releaseUuid,
            bandId: 'band_ve_1',
            bandName: 'Virulent Excision',
            name: 'Drug-Induced Psychosis',
            selectedSize: 'Cassette Tape',
            price: 1, // tampered client price — server must enforce $12 for Cassette Tape
            quantity: 1,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    const args = mockStripe.checkout.sessions.create.mock.calls[0][0];
    expect(args.line_items[0].price_data.unit_amount).toBe(1500);
    expect(args.line_items[1].price_data.unit_amount).toBe(1200);
  });
});
