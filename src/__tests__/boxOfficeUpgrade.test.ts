import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  groupShowsByAttraction,
  matchesDiscoveryDateRange,
  normalizeExtremeMetalGenre,
  computeResaleBreakdownClient,
  parseDoorScanRouteFromLocation,
  parseShareLinkFromLocation,
} from '../utils/eventDiscoveryUtils';

// In-memory Supabase stub for full end-to-end route tests
type Row = Record<string, any>;
interface MockDbState {
  shows: Row[];
  show_tickets: Row[];
  affiliate_referrals: Row[];
  profiles: Row[];
  orders: Row[];
  payout_ledger_entries: Row[];
  stripe_webhook_events: Row[];
  bands: Row[];
  promoters: Row[];
}

const mockDb: MockDbState = {
  shows: [],
  show_tickets: [],
  affiliate_referrals: [],
  profiles: [],
  orders: [],
  payout_ledger_entries: [],
  stripe_webhook_events: [],
  bands: [],
  promoters: [],
};

function createTableBuilder(tableName: keyof MockDbState) {
  let filters: Array<(r: Row) => boolean> = [];
  let pendingUpdate: Row | null = null;
  let pendingInsert: Row[] | null = null;
  let pendingUpsert: { rows: Row[]; onConflict?: string } | null = null;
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
    eq: (col: string, val: any) => {
      filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
      return builder;
    },
    ilike: (col: string, val: string) => {
      const needle = String(val || '').replace(/%/g, '').toLowerCase();
      filters.push((r) => String(r[col] || '').toLowerCase() === needle);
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
        id: `cs_test_${Date.now()}`,
        url: `https://checkout.stripe.com/pay/cs_test_${params?.metadata?.orderId || 'ok'}`,
      })),
    },
  },
  transfers: {
    create: vi.fn(async () => ({ id: 'tr_test_123' })),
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
  getUserOwnedEntityIds: async (_sb: any, user: any) => {
    const uid = typeof user === 'string' ? user : user?.id;
    return uid === 'promoter-owner-1' ? ['promoter-owner-1', 'band-1'] : [uid];
  },
  assertBandOrEntityOwner: async () => true,
  hasAnyOwnershipMatch: (_user: any, owned: string[], targets: Array<string | null | undefined>) =>
    targets.some((t) => t && owned.includes(String(t))),
  stripEntityPrefix: (id: string) => String(id || '').replace(/^(band_|profile_|promoter_|label_)/, ''),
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
  requireAdmin: (req: any, res: any, next: any) => {
    const uid = req.headers['x-test-user-id'];
    if (!uid) return res.status(401).json({ error: 'Auth required' });
    req.authUser = { id: String(uid), email: `${uid}@nexuscore.test`, isAdmin: true };
    next();
  },
  optionalAuth: (req: any, _res: any, next: any) => {
    const uid = req.headers['x-test-user-id'];
    if (uid) {
      req.authUser = { id: String(uid), email: `${uid}@nexuscore.test` };
    }
    next();
  },
}));

import { showsRouter, isWithinDoorScannerWindow } from '../../server/routes/shows';
import {
  paymentsRouter,
  computeResaleSettlementBreakdown,
  resetProcessedWebhookEvents,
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
  app.use(showsRouter);
  app.use(paymentsRouter);
  return app;
}

describe('Box Office Upgrade — Discovery, Anti-Scalp Resale, Door Scanner & Affiliates', () => {
  const todayIso = new Date().toISOString().slice(0, 10);

  beforeEach(() => {
    resetProcessedWebhookEvents();
    mockDb.shows = [
      {
        id: 'show-bdm-1',
        name: 'Saint Vitus Basement',
        headliner: 'Sanguisugabogg',
        date: todayIso,
        city: 'Brooklyn',
        state_province: 'NY',
        genre: 'Brutal Death Metal',
        tour_group_slug: 'sanguisugabogg-fall-run',
        band_id: 'band-1',
        user_id: 'promoter-owner-1',
        promoter_id: 'promoter-owner-1',
        share_earn_enabled: true,
        share_earn_commission_pct: 5,
        tickets_sold: 0,
        checked_in_count: 0,
        is_published: true,
        price: '$25',
        face_value_cents: 2500,
      },
      {
        id: 'show-bdm-2',
        name: 'Underground Arts',
        headliner: 'Sanguisugabogg',
        date: '2026-12-20',
        city: 'Philadelphia',
        state_province: 'PA',
        genre: 'Brutal Death Metal',
        tour_group_slug: 'sanguisugabogg-fall-run',
        band_id: 'band-1',
        user_id: 'promoter-owner-1',
        promoter_id: 'promoter-owner-1',
        share_earn_enabled: false,
        tickets_sold: 0,
        checked_in_count: 0,
        is_published: true,
        price: '$25',
        face_value_cents: 2500,
      },
      {
        id: 'show-far-future',
        name: 'Distant Crypt',
        headliner: 'Disgorge',
        date: '2028-06-15',
        city: 'Los Angeles',
        state_province: 'CA',
        genre: 'Brutal Death Metal',
        tour_group_slug: 'disgorge-2028',
        band_id: 'band-1',
        user_id: 'promoter-owner-1',
        door_scan_token: 'door_far_future_token',
        is_published: true,
      },
    ];
    mockDb.show_tickets = [];
    mockDb.affiliate_referrals = [];
    mockDb.orders = [];
    mockDb.payout_ledger_entries = [];
    mockDb.stripe_webhook_events = [];
    mockDb.bands = [{ id: 'band-1', name: 'Sanguisugabogg', stripe_account_id: 'acct_band1real' }];
    mockDb.promoters = [{ id: 'promoter-owner-1', name: 'Pit Promo', stripe_account_id: 'acct_promo1real' }];
    mockDb.profiles = [
      { id: 'fan-street-team', console_handle: 'pit_commander', display_name: 'Pit Commander', stripe_account_id: 'acct_fan1real' },
      { id: 'fan-buyer-1', console_handle: 'mosh_fan', display_name: 'Mosh Fan', stripe_account_id: 'acct_seller1real' },
      { id: 'fan-buyer-2', console_handle: 'slam_fan', display_name: 'Slam Fan' },
    ];
  });

  it('groups multi-city extreme metal runs with +X more dates and filters date ranges', () => {
    const groups = groupShowsByAttraction(mockDb.shows, new Date(`${todayIso}T12:00:00Z`));
    const boggGroup = groups.find((g) => g.tour_group_slug === 'sanguisugabogg-fall-run');
    expect(boggGroup).toBeDefined();
    expect(boggGroup!.totalDates).toBe(2);
    expect(boggGroup!.moreDatesCount).toBe(1);
    expect(boggGroup!.nextStop.id).toBe('show-bdm-1');
    expect(normalizeExtremeMetalGenre('Goregrind / Mincecore')).toBe('Grindcore');
    expect(matchesDiscoveryDateRange(todayIso, 'next_7_days', new Date(`${todayIso}T12:00:00Z`))).toBe(true);
    expect(matchesDiscoveryDateRange('2028-06-15', 'next_30_days', new Date(`${todayIso}T12:00:00Z`))).toBe(false);
    expect(parseDoorScanRouteFromLocation('/door-scan/show-bdm-1/door_abc')).toEqual({
      showId: 'show-bdm-1',
      token: 'door_abc',
    });
    expect(parseShareLinkFromLocation('/s/show-bdm-1', '?ref=pit_commander')).toEqual({
      showId: 'show-bdm-1',
      refHandle: 'pit_commander',
    });
  });

  it('computes 7.77% platform fee + 3% Artist / 2% Promoter cuts on above-face resale markup', () => {
    // Face $25.00 (2500c), Resale $65.00 (6500c) -> Markup $40.00 (4000c)
    const serverBreakdown = computeResaleSettlementBreakdown(2500, 6500);
    const clientBreakdown = computeResaleBreakdownClient(2500, 65);
    expect(serverBreakdown).toEqual(clientBreakdown);
    expect(serverBreakdown.platformFeeCents).toBe(Math.round(6500 * 0.0777)); // 505
    expect(serverBreakdown.markupCents).toBe(4000);
    expect(serverBreakdown.artistCutCents).toBe(120); // 3% of 4000
    expect(serverBreakdown.promoterCutCents).toBe(80); // 2% of 4000
    expect(serverBreakdown.sellerNetCents).toBe(6500 - 505 - 120 - 80);

    // At or below face value: zero artist/promoter markup cut
    const faceBreakdown = computeResaleSettlementBreakdown(2500, 2500);
    expect(faceBreakdown.markupCents).toBe(0);
    expect(faceBreakdown.artistCutCents).toBe(0);
    expect(faceBreakdown.promoterCutCents).toBe(0);
  });

  it('syncs discovery events via POST /api/shows/sync-discovery and groups attractions', async () => {
    const app = createTestApp();
    const unauthRes = await request(app).post('/api/shows/sync-discovery').send({});
    expect(unauthRes.status).toBe(401);

    const res = await request(app)
      .post('/api/shows/sync-discovery')
      .set('x-test-user-id', 'admin-1')
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const bogg = res.body.groups.find((g: any) => g.tour_group_slug === 'sanguisugabogg-fall-run');
    expect(bogg.moreDatesCount).toBe(1);
  });

  it('issues native QR tickets on checkout.session.completed and credits Share & Earn affiliate commission', async () => {
    const app = createTestApp();

    // 1. Track affiliate click first
    const clickRes = await request(app)
      .post('/api/affiliates/track-click')
      .send({ showId: 'show-bdm-1', refHandle: 'pit_commander' });
    expect(clickRes.status).toBe(200);
    expect(clickRes.body.tracked).toBe(true);
    expect(clickRes.body.clicksCount).toBe(1);

    // 2. Seed pending ticket order & fire verified Stripe webhook
    mockDb.orders.push({
      id: 'ORD-TKT-1',
      user_id: 'fan-buyer-1',
      order_type: 'ticket',
      status: 'pending',
      metadata: {
        showId: 'show-bdm-1',
        affiliateRef: 'pit_commander',
        ticketQty: 2,
        faceValueCents: 2500,
        showTitle: 'Sanguisugabogg Live',
        showDate: todayIso,
        venueName: 'Saint Vitus Basement',
        city: 'Brooklyn',
        bandId: 'band-1',
        promoterId: 'promoter-owner-1',
      },
    });

    const webhookRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', 't=1,v1=sig')
      .send({
        id: 'evt_tkt_issue_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_tkt_1',
            amount_total: 5000,
            payment_intent: 'pi_tkt_1',
            customer_details: { name: 'Mosh Fan', email: 'mosh@test.io' },
            metadata: {
              orderId: 'ORD-TKT-1',
              userId: 'fan-buyer-1',
              orderType: 'ticket',
              showId: 'show-bdm-1',
              affiliateRef: 'pit_commander',
              ticketQty: '2',
              faceValueCents: '2500',
              bandId: 'band-1',
              promoterId: 'promoter-owner-1',
            },
          },
        },
      });

    expect(webhookRes.status).toBe(200);
    expect(mockDb.show_tickets).toHaveLength(2);
    expect(mockDb.show_tickets[0].qr_secret).toMatch(/^nxs_tkt_/);
    expect(mockDb.show_tickets[0].qr_secret).not.toBe(mockDb.show_tickets[1].qr_secret);
    expect(mockDb.shows[0].tickets_sold).toBe(2);

    // Affiliate referral stats & clearing ledger entry (5% of $50 = $2.50 = 250c)
    const refRow = mockDb.affiliate_referrals.find((r) => r.referrer_handle === 'pit_commander');
    expect(refRow?.tickets_sold_count).toBe(2);
    expect(refRow?.total_earned_cents).toBe(250);

    const affLedger = mockDb.payout_ledger_entries.find((e) => e.source_module === 'AFFILIATE_SHARE');
    expect(affLedger).toBeDefined();
    expect(affLedger?.payout_status).toBe('clearing');
    expect(affLedger?.net_cents).toBe(250);

    // Affiliate dashboard returns accurate totals
    const dashRes = await request(app)
      .get('/api/affiliates/dashboard')
      .set('x-test-user-id', 'fan-street-team');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.totals.clicks).toBe(1);
    expect(dashRes.body.totals.ticketsSold).toBe(2);
    expect(dashRes.body.totals.totalEarnedCents).toBe(250);
  });

  it('enforces anti-scalp QR invalidation on resale listing, fair-share resale transfer, and tokenized Door Scanner check-in', async () => {
    const app = createTestApp();

    // Seed an active ticket owned by fan-buyer-1
    const originalQr = 'nxs_tkt_original_secret_abc';
    mockDb.show_tickets.push({
      id: 'tkt-resale-1',
      show_id: 'show-bdm-1',
      owner_user_id: 'fan-buyer-1',
      attendee_name: 'Mosh Fan',
      tier_name: 'GA',
      face_value_cents: 2500,
      status: 'valid',
      qr_secret: originalQr,
      show_title: 'Sanguisugabogg Live',
      show_date: todayIso,
      venue_name: 'Saint Vitus Basement',
      city: 'Brooklyn',
      band_id: 'band-1',
      promoter_id: 'promoter-owner-1',
    });

    // 1. Promoter generates Door Crew Scanner token
    const tokenRes = await request(app)
      .post('/api/shows/show-bdm-1/door-token')
      .set('x-test-user-id', 'promoter-owner-1')
      .send({ rotate: false });
    expect(tokenRes.status).toBe(200);
    const doorToken = tokenRes.body.token;
    expect(doorToken).toMatch(/^door_/);

    // Outside 24h window must be rejected
    expect(isWithinDoorScannerWindow('2028-06-15')).toBe(false);
    const farRes = await request(app).get('/api/door-scan/show-far-future/door_far_future_token');
    expect(farRes.status).toBe(403);
    expect(farRes.body.code).toBe('OUTSIDE_SHOW_WINDOW');

    // 2. Seller lists ticket for resale at $65 (above $25 face) -> original QR immediately rotated/invalidated
    const listRes = await request(app)
      .post('/api/tickets/tkt-resale-1/list-resale')
      .set('x-test-user-id', 'fan-buyer-1')
      .send({ resalePrice: 65 });
    expect(listRes.status).toBe(200);
    expect(listRes.body.qrInvalidated).toBe(true);
    expect(mockDb.show_tickets[0].qr_secret).not.toBe(originalQr);
    expect(mockDb.show_tickets[0].status).toBe('listed_for_resale');

    // 3. Attempting to scan the seller's old QR at the door is REJECTED
    const oldQrScan = await request(app)
      .post(`/api/door-scan/show-bdm-1/${doorToken}/check-in`)
      .send({ qrSecret: originalQr });
    expect(oldQrScan.status).toBe(404);
    expect(oldQrScan.body.valid).toBe(false);

    // Attempting manual check-in while listed_for_resale is also REJECTED
    const listedScan = await request(app)
      .post(`/api/door-scan/show-bdm-1/${doorToken}/check-in`)
      .send({ ticketId: 'tkt-resale-1' });
    expect(listedScan.status).toBe(409);
    expect(listedScan.body.headline).toContain('LISTED FOR RESALE');

    // 4. Buyer 2 initiates resale checkout & Stripe webhook completes transfer
    const checkoutRes = await request(app)
      .post('/api/payments/create-resale-checkout')
      .set('x-test-user-id', 'fan-buyer-2')
      .send({ ticketId: 'tkt-resale-1' });
    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.breakdown.artistCutCents).toBe(120);
    expect(checkoutRes.body.breakdown.promoterCutCents).toBe(80);
    const resaleOrderId = checkoutRes.body.orderId;

    const resaleWebhook = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', 't=2,v1=sig')
      .send({
        id: 'evt_resale_complete_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_resale_1',
            amount_total: 6500,
            payment_intent: 'pi_resale_1',
            customer_details: { name: 'Slam Fan', email: 'slam@test.io' },
            metadata: {
              orderId: resaleOrderId,
              userId: 'fan-buyer-2',
              orderType: 'ticket_resale',
              ticketId: 'tkt-resale-1',
            },
          },
        },
      });

    expect(resaleWebhook.status).toBe(200);
    expect(mockDb.show_tickets[0].owner_user_id).toBe('fan-buyer-2');
    expect(mockDb.show_tickets[0].status).toBe('valid');
    const newBuyerQr = mockDb.show_tickets[0].qr_secret;
    expect(newBuyerQr).toMatch(/^nxs_tkt_/);
    expect(newBuyerQr).not.toBe(originalQr);

    // Verify 3 TICKET_RESALE ledger entries created: Seller net + 3% Artist + 2% Promoter
    const resaleLedger = mockDb.payout_ledger_entries.filter((e) => e.source_module === 'TICKET_RESALE');
    expect(resaleLedger).toHaveLength(3);
    expect(resaleLedger.find((e) => e.recipient_entity_type === 'band')?.net_cents).toBe(120);
    expect(resaleLedger.find((e) => e.recipient_entity_type === 'promoter')?.net_cents).toBe(80);
    expect(resaleLedger.find((e) => e.recipient_entity_id === 'fan-buyer-1')?.net_cents).toBe(5795);

    // 5. Door Crew scans Buyer 2's fresh QR -> VALID — CHECKED IN; second scan -> ALREADY SCANNED
    const firstScan = await request(app)
      .post(`/api/door-scan/show-bdm-1/${doorToken}/check-in`)
      .send({ qrSecret: newBuyerQr });
    expect(firstScan.status).toBe(200);
    expect(firstScan.body.valid).toBe(true);
    expect(firstScan.body.headline).toBe('VALID — CHECKED IN');
    expect(firstScan.body.stats.checkedInCount).toBe(1);

    const secondScan = await request(app)
      .post(`/api/door-scan/show-bdm-1/${doorToken}/check-in`)
      .send({ qrSecret: newBuyerQr });
    expect(secondScan.status).toBe(409);
    expect(secondScan.body.valid).toBe(false);
    expect(secondScan.body.headline).toBe('ALREADY SCANNED');

    // 6. Rotating door token invalidates the old door scanner link
    const rotateRes = await request(app)
      .post('/api/shows/show-bdm-1/door-token')
      .set('x-test-user-id', 'promoter-owner-1')
      .send({ rotate: true });
    expect(rotateRes.status).toBe(200);
    expect(rotateRes.body.token).not.toBe(doorToken);

    const staleTokenRes = await request(app).get(`/api/door-scan/show-bdm-1/${doorToken}`);
    expect(staleTokenRes.status).toBe(403);
  });
});
