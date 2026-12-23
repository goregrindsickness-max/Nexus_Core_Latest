import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

type Row = Record<string, any>;

interface MockDbState {
  street_team_gigs: Row[];
  creative_service_packages: Row[];
  creative_package_orders: Row[];
  creatives: Row[];
  profiles: Row[];
  orders: Row[];
  payout_ledger_entries: Row[];
  stripe_webhook_events: Row[];
  bands: Row[];
  promoters: Row[];
  labels: Row[];
}

const mockDb: MockDbState = {
  street_team_gigs: [],
  creative_service_packages: [],
  creative_package_orders: [],
  creatives: [],
  profiles: [],
  orders: [],
  payout_ledger_entries: [],
  stripe_webhook_events: [],
  bands: [],
  promoters: [],
  labels: [],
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
    const table = mockDb[tableName];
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
        id: `cs_test_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        url: `https://checkout.stripe.com/pay/${params?.metadata?.orderId || 'ok'}`,
      })),
    },
  },
  transfers: {
    create: vi.fn(async (params: any) => ({
      id: `tr_test_${Date.now()}`,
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
  sweepExpiredStreetTeamGigs,
} from '../../server/routes/payments';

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

describe('Street Team Flyer Runs & Productized Creative Service Packages', () => {
  beforeEach(() => {
    resetProcessedWebhookEvents();
    mockStripe.checkout.sessions.create.mockClear();
    mockStripe.transfers.create.mockClear();

    mockDb.street_team_gigs = [];
    mockDb.creative_service_packages = [];
    mockDb.creative_package_orders = [];
    mockDb.orders = [];
    mockDb.payout_ledger_entries = [];
    mockDb.stripe_webhook_events = [];
    mockDb.bands = [];
    mockDb.promoters = [];
    mockDb.labels = [];

    mockDb.creatives = [
      {
        id: 'creative_art_1',
        user_id: 'creative-user-1',
        display_name: 'Obsidian Ink Studio',
        stripe_account_id: 'acct_1CreativeLive001',
      },
    ];

    mockDb.profiles = [
      {
        id: 'promoter-1',
        display_name: 'Doom Booking',
        account_type: 'promoter',
      },
      {
        id: 'runner-1',
        display_name: 'Local Flyer Runner',
        account_type: 'fan',
        stripe_account_id: 'acct_1RunnerLive001',
      },
      {
        id: 'creative-user-1',
        display_name: 'Obsidian Ink Studio',
        account_type: 'creative',
        stripe_account_id: 'acct_1CreativeLive001',
      },
      {
        id: 'band-buyer-1',
        display_name: 'Crypt Lurker',
        account_type: 'band',
      },
    ];
  });

  it('funds a Street Team flyer gig via Stripe Checkout (creative_gig), locks 92.23% net in pending_confirmation, and activates on webhook', async () => {
    const app = createTestApp();

    const postRes = await request(app)
      .post('/api/street-team/gigs')
      .set('x-test-user-id', 'promoter-1')
      .send({
        title: 'East Austin Record Shops Run',
        city: 'Austin',
        stateProvince: 'TX',
        targetZone: 'Red River & East 6th',
        pickupAddress: 'Come and Take It Live Box Office',
        flyerCount: 300,
        payoutAmount: 100,
        perksDescription: '2x guest list + tour shirt',
      });

    expect(postRes.status).toBe(200);
    expect(postRes.body.url).toContain('checkout.stripe.com');
    expect(postRes.body.payoutSummary.grossCents).toBe(10000);
    expect(postRes.body.payoutSummary.platformFeeCents).toBe(777);
    expect(postRes.body.payoutSummary.runnerNetCents).toBe(9223);

    const gig = mockDb.street_team_gigs[0];
    expect(gig.status).toBe('awaiting_funding');
    const order = mockDb.orders[0];
    expect(order.order_type).toBe('creative_gig');
    const ledger = mockDb.payout_ledger_entries[0];
    expect(ledger.source_module).toBe('STREET_TEAM');
    expect(ledger.payout_status).toBe('pending_confirmation');
    expect(ledger.net_cents).toBe(9223);

    // Simulate checkout.session.completed webhook
    const webhookRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', 't=123,v1=sig')
      .send({
        id: 'evt_st_fund_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: postRes.body.sessionId,
            payment_intent: 'pi_st_1',
            metadata: {
              orderId: postRes.body.orderId,
              orderType: 'creative_gig',
              subType: 'street_team_gig',
              gigId: gig.id,
            },
          },
        },
      });

    expect(webhookRes.status).toBe(200);
    expect(mockDb.street_team_gigs[0].status).toBe('open');
    // Ledger stays locked in pending_confirmation until promoter approval or 48h auto-release
    expect(mockDb.payout_ledger_entries[0].payout_status).toBe('pending_confirmation');
    expect(mockDb.payout_ledger_entries[0].stripe_payment_intent_id).toBe('pi_st_1');
  });

  it('enforces self-claim block, 3-checkpoint timestamped geotagged proof ordering, promoter approval, 48h auto-release, and dispute halt', async () => {
    const app = createTestApp();

    // Seed funded open gig
    mockDb.street_team_gigs.push({
      id: 'gig_1',
      poster_user_id: 'promoter-1',
      poster_name: 'Doom Booking',
      title: 'Downtown Dive Bars Run',
      city: 'Austin',
      state_province: 'TX',
      target_zone: '6th St & Red River',
      pickup_address: 'Venue Box Office',
      flyer_count: 250,
      payout_amount_cents: 10000,
      status: 'open',
      order_id: 'STG-1',
      transfer_group: 'order_STG-1',
      checkpoints: {},
    });
    mockDb.payout_ledger_entries.push({
      id: 'led_st_1',
      order_id: 'STG-1',
      transfer_group: 'order_STG-1',
      recipient_entity_type: 'profile',
      recipient_entity_id: 'unclaimed_runner',
      recipient_name: 'Street Team Runner',
      payer_user_id: 'promoter-1',
      stripe_account_id: null,
      source_module: 'STREET_TEAM',
      payout_status: 'pending_confirmation',
      gross_cents: 10000,
      platform_fee_cents: 777,
      net_cents: 9223,
      currency: 'usd',
    });

    // Poster cannot claim own gig
    const selfClaim = await request(app)
      .post('/api/street-team/gigs/gig_1/claim')
      .set('x-test-user-id', 'promoter-1');
    expect(selfClaim.status).toBe(400);

    // Runner claims gig
    const claimRes = await request(app)
      .post('/api/street-team/gigs/gig_1/claim')
      .set('x-test-user-id', 'runner-1');
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.gig.status).toBe('claimed');
    expect(mockDb.payout_ledger_entries[0].stripe_account_id).toBe('acct_1RunnerLive001');

    // Completion rejected before pickup & hourly_progress
    const prematureCompletion = await request(app)
      .post('/api/street-team/gigs/gig_1/checkpoints')
      .set('x-test-user-id', 'runner-1')
      .send({
        checkpoint: 'completion',
        photoUrl: 'https://cdn.nexuscore.test/final.webp',
        lat: 30.2672,
        lng: -97.7431,
      });
    expect(prematureCompletion.status).toBe(400);

    // Upload Pickup + Hourly Progress + Completion with single-shot GPS coordinates
    const cp1 = await request(app)
      .post('/api/street-team/gigs/gig_1/checkpoints')
      .set('x-test-user-id', 'runner-1')
      .send({
        checkpoint: 'pickup',
        photoUrl: 'https://cdn.nexuscore.test/pickup.webp',
        lat: 30.2672,
        lng: -97.7431,
        capturedAt: '2026-12-01T18:00:00.000Z',
      });
    expect(cp1.status).toBe(200);
    expect(cp1.body.submitted).toBe(false);

    const cp2 = await request(app)
      .post('/api/street-team/gigs/gig_1/checkpoints')
      .set('x-test-user-id', 'runner-1')
      .send({
        checkpoint: 'hourly_progress',
        photoUrl: 'https://cdn.nexuscore.test/hourly.webp',
        lat: 30.2681,
        lng: -97.7412,
        capturedAt: '2026-12-01T19:00:00.000Z',
      });
    expect(cp2.status).toBe(200);

    const cp3 = await request(app)
      .post('/api/street-team/gigs/gig_1/checkpoints')
      .set('x-test-user-id', 'runner-1')
      .send({
        checkpoint: 'completion',
        photoUrl: 'https://cdn.nexuscore.test/done.webp',
        lat: 30.2705,
        lng: -97.7399,
        capturedAt: '2026-12-01T20:00:00.000Z',
      });
    expect(cp3.status).toBe(200);
    expect(cp3.body.submitted).toBe(true);
    expect(cp3.body.gig.status).toBe('submitted');
    expect(cp3.body.autoApproveAt).toBeTruthy();

    // Promoter approves & releases 92.23% payout via Stripe Connect transfer
    const approveRes = await request(app)
      .post('/api/street-team/gigs/gig_1/approve')
      .set('x-test-user-id', 'promoter-1');
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.payoutReleased).toBe(true);
    expect(mockDb.street_team_gigs[0].status).toBe('approved');
    expect(mockStripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 9223,
        destination: 'acct_1RunnerLive001',
      })
    );
  });

  it('auto-releases undisputed submitted gigs after 48 hours and skips disputed gigs', async () => {
    const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();

    mockDb.street_team_gigs.push(
      {
        id: 'gig_auto',
        poster_user_id: 'promoter-1',
        runner_user_id: 'runner-1',
        status: 'submitted',
        auto_approve_at: pastIso,
        disputed_at: null,
        order_id: 'STG-AUTO',
      },
      {
        id: 'gig_disputed',
        poster_user_id: 'promoter-1',
        runner_user_id: 'runner-1',
        status: 'submitted',
        auto_approve_at: pastIso,
        disputed_at: null,
        order_id: 'STG-DISP',
      }
    );
    mockDb.payout_ledger_entries.push(
      {
        id: 'led_auto',
        order_id: 'STG-AUTO',
        source_module: 'STREET_TEAM',
        stripe_account_id: 'acct_1RunnerLive001',
        payout_status: 'pending_confirmation',
        gross_cents: 5000,
        platform_fee_cents: 389,
        net_cents: 4611,
        currency: 'usd',
      },
      {
        id: 'led_disp',
        order_id: 'STG-DISP',
        source_module: 'STREET_TEAM',
        stripe_account_id: 'acct_1RunnerLive001',
        payout_status: 'pending_confirmation',
        gross_cents: 5000,
        platform_fee_cents: 389,
        net_cents: 4611,
        currency: 'usd',
      }
    );

    const app = createTestApp();
    // Dispute the second gig first
    const disputeRes = await request(app)
      .post('/api/street-team/gigs/gig_disputed/dispute')
      .set('x-test-user-id', 'promoter-1')
      .send({ reason: 'Missing completion location proof.' });
    expect(disputeRes.status).toBe(200);
    expect(mockDb.street_team_gigs.find((g) => g.id === 'gig_disputed')?.status).toBe('disputed');
    expect(mockDb.payout_ledger_entries.find((l) => l.id === 'led_disp')?.payout_status).toBe('disputed');

    // Sweep should auto-release gig_auto ONLY
    const released = await sweepExpiredStreetTeamGigs(mockSupabaseClient, mockStripe as any);
    expect(released).toBe(1);
    expect(mockDb.street_team_gigs.find((g) => g.id === 'gig_auto')?.status).toBe('approved');
    expect(mockDb.street_team_gigs.find((g) => g.id === 'gig_disputed')?.status).toBe('disputed');
  });

  it('publishes Creative Service Packages (verified creatives only), supports 1-click Checkout ordering, and releases 92.23% payout only after dual-side delivery confirmation', async () => {
    const app = createTestApp();

    // Non-creative rejected with 403
    const forbidden = await request(app)
      .post('/api/creative-packages')
      .set('x-test-user-id', 'band-buyer-1')
      .send({
        title: 'Unauthorized Package',
        category: 'Logo Design',
        price: 150,
        turnaroundDays: 5,
        revisionsIncluded: 2,
      });
    expect(forbidden.status).toBe(403);

    // Verified creative publishes package
    const createRes = await request(app)
      .post('/api/creative-packages')
      .set('x-test-user-id', 'creative-user-1')
      .send({
        title: 'Brutal Hand-Drawn Band Logo + Vector Pack',
        category: 'Logo Design',
        price: 200,
        turnaroundDays: 4,
        revisionsIncluded: 3,
        description: 'Delivering AI, SVG, and high-res PNG transparent packs.',
      });
    expect(createRes.status).toBe(200);
    const pkgId = createRes.body.package.id;
    expect(createRes.body.package.price_cents).toBe(20000);

    // Category filter returns matching package and excludes non-matching category
    const logoList = await request(app).get('/api/creative-packages?category=Logo%20Design');
    expect(logoList.status).toBe(200);
    expect(logoList.body.packages).toHaveLength(1);

    const videoList = await request(app).get('/api/creative-packages?category=Music%20Videos');
    expect(videoList.status).toBe(200);
    expect(videoList.body.packages).toHaveLength(0);

    // Band places 1-click order via Stripe Checkout
    const orderRes = await request(app)
      .post(`/api/creative-packages/${pkgId}/order`)
      .set('x-test-user-id', 'band-buyer-1')
      .send({
        projectBrief: 'Need illegible death metal logo for upcoming EP.',
        buyerName: 'Crypt Lurker',
      });
    expect(orderRes.status).toBe(200);
    expect(orderRes.body.url).toContain('checkout.stripe.com');
    expect(orderRes.body.payoutSummary.grossCents).toBe(20000);
    expect(orderRes.body.payoutSummary.platformFeeCents).toBe(1554);
    expect(orderRes.body.payoutSummary.creativeNetCents).toBe(18446);

    const pkgOrderId = orderRes.body.packageOrder.id;
    expect(mockDb.orders[0].order_type).toBe('creative_gig');
    expect(mockDb.payout_ledger_entries[0].source_module).toBe('CREATIVE_GIG');
    expect(mockDb.payout_ledger_entries[0].payout_status).toBe('pending_confirmation');

    // Webhook activates package order as funded while keeping ledger pending_confirmation
    const whRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', 't=123,v1=sig')
      .send({
        id: 'evt_cpk_fund_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: orderRes.body.sessionId,
            payment_intent: 'pi_cpk_1',
            metadata: {
              orderId: orderRes.body.orderId,
              orderType: 'creative_gig',
              subType: 'creative_package_order',
              packageId: pkgId,
              packageOrderId: pkgOrderId,
            },
          },
        },
      });
    expect(whRes.status).toBe(200);
    expect(mockDb.creative_package_orders[0].status).toBe('funded');
    expect(mockDb.payout_ledger_entries[0].payout_status).toBe('pending_confirmation');

    // Creative confirms delivery first (single-side -> still pending payout release)
    const creativeConfirm = await request(app)
      .post(`/api/creative-package-orders/${pkgOrderId}/confirm-delivery`)
      .set('x-test-user-id', 'creative-user-1')
      .send({ deliveryUrl: 'https://files.nexuscore.test/crypt-lurker-logo.zip' });
    expect(creativeConfirm.status).toBe(200);
    expect(creativeConfirm.body.bothConfirmed).toBe(false);
    expect(creativeConfirm.body.packageOrder.status).toBe('delivered');
    expect(mockStripe.transfers.create).not.toHaveBeenCalled();

    // Buyer confirms receipt -> bothConfirmed = true -> releases 92.23% net payout to creative
    const buyerConfirm = await request(app)
      .post(`/api/creative-package-orders/${pkgOrderId}/confirm-delivery`)
      .set('x-test-user-id', 'band-buyer-1')
      .send({});
    expect(buyerConfirm.status).toBe(200);
    expect(buyerConfirm.body.bothConfirmed).toBe(true);
    expect(buyerConfirm.body.released).toBe(true);
    expect(buyerConfirm.body.packageOrder.status).toBe('completed');
    expect(mockStripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 18446,
        destination: 'acct_1CreativeLive001',
      })
    );
  });

  it('persists maxActiveOrders + portfolio sampleItems and blocks new checkout when max_active_orders cap is reached', async () => {
    const app = createTestApp();

    const createRes = await request(app)
      .post('/api/creative-packages')
      .set('x-test-user-id', 'creative-user-1')
      .send({
        title: 'Limited Event Flyer Slot',
        category: 'Flyer Layout',
        price: 120,
        turnaroundDays: 3,
        revisionsIncluded: 2,
        maxActiveOrders: 1,
        sampleItems: [
          {
            id: 'port-1',
            title: 'Summer Tour Poster',
            imageUrl: 'https://cdn.nexuscore.test/portfolio/tour-poster.jpg',
          },
        ],
      });
    expect(createRes.status).toBe(200);
    const pkg = createRes.body.package;
    expect(pkg.max_active_orders).toBe(1);
    expect(pkg.sample_items).toHaveLength(1);
    expect(pkg.sample_items[0].title).toBe('Summer Tour Poster');

    // Seed 1 active funded order against this package
    mockDb.creative_package_orders.push({
      id: 'cpk_order_active_1',
      package_id: pkg.id,
      creative_id: pkg.creative_id,
      creative_user_id: 'creative-user-1',
      buyer_user_id: 'band-buyer-1',
      status: 'funded',
    });

    // Second buyer attempting checkout while cap is full receives 409
    const blockedRes = await request(app)
      .post(`/api/creative-packages/${pkg.id}/order`)
      .set('x-test-user-id', 'band-buyer-2')
      .send({ projectBrief: 'Need flyer for next weekend.' });
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.error).toMatch(/max active order cap/i);
  });
});
