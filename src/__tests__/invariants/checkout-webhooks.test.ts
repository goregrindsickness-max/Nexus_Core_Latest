import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  mockSupabaseClient,
  seedSupabaseTable,
  getSupabaseTableRows,
  resetSupabaseMockStore,
  mockStripeClient,
  resetStripeMock,
  createMockStripeSignature,
  TEST_STRIPE_WEBHOOK_SECRET,
} from '@/src/__tests__/mocks';

vi.mock('@/server/lib/supabaseAdmin', () => ({
  ADMIN_EMAILS: new Set(['admin@nexus.com', 'admin@nexuscore.fm']),
  getAuthClient: vi.fn(() => mockSupabaseClient),
  getSupabaseService: vi.fn(() => mockSupabaseClient),
  getVaultSecret: vi.fn(async (name: string) => {
    if (name === 'stripe_webhook_secret') return TEST_STRIPE_WEBHOOK_SECRET;
    return null;
  }),
  getUserOwnedEntityIds: vi.fn(async () => new Set<string>(['band_split_1', 'band_split_2'])),
  assertBandOrEntityOwner: vi.fn(async () => true),
  hasAnyOwnershipMatch: vi.fn(() => true),
  stripEntityPrefix: vi.fn((val: string) =>
    typeof val === 'string' ? val.replace(/^(band_|label_|promoter_|creative_|user_)/, '') : val
  ),
}));

vi.mock('@/server/lib/clients', () => ({
  getStripeAsync: vi.fn(async () => mockStripeClient),
  uploadsDir: '/tmp/nexus-test-uploads',
  dataDir: '/tmp/nexus-test-data',
  decodeValidatedBase64Image: vi.fn(() => ({ ok: true, ext: 'png', mime: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })),
}));

import {
  paymentsRouter,
  resetProcessedWebhookEvents,
} from '@/server/routes/payments';

describe('Invariant 5: Checkout Webhooks Signature Verification, Idempotency & Order Transitions', () => {
  const app = express();
  app.use(paymentsRouter);

  const USER_ID = '88888888-9999-4000-8111-222222222222';
  const ORDER_ID = 'order_merch_001';
  const ESCROW_ID = 'contract_escrow_001';

  beforeEach(() => {
    resetProcessedWebhookEvents();
    resetStripeMock();
    resetSupabaseMockStore();
  });

  it('rejects missing or invalid Stripe webhook signatures with 400 and makes zero database mutations', async () => {
    seedSupabaseTable('orders', [
      { id: ORDER_ID, user_id: USER_ID, status: 'pending', credited_amount: 0 },
    ]);

    const rawBody = JSON.stringify({
      id: 'evt_tampered_001',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_tampered_001',
          amount_total: 5500,
          metadata: { userId: USER_ID, orderId: ORDER_ID },
        },
      },
    });

    // 1. Missing stripe-signature header
    const missingSigRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(missingSigRes.status).toBe(400);

    // 2. Tampered / invalid stripe-signature header
    const invalidSigRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=1770000000,v1=deadbeef0000invalid')
      .send(rawBody);

    expect(invalidSigRes.status).toBe(400);
    expect(invalidSigRes.text).toContain('Webhook Error:');

    // Order must remain untouched in 'pending' state with 0 credited_amount
    const orders = getSupabaseTableRows('orders');
    expect(orders[0].status).toBe('pending');
    expect(orders[0].credited_amount).toBe(0);
  });

  it('transitions order and escrow records cleanly on valid signature and handles duplicate webhook deliveries idempotently without double-crediting', async () => {
    seedSupabaseTable('profiles', [
      {
        id: USER_ID,
        email: 'buyer@nexuscore.app',
        subscription_tier: 'free',
        subscription_status: 'inactive',
      },
    ]);
    seedSupabaseTable('orders', [
      {
        id: ORDER_ID,
        user_id: USER_ID,
        status: 'pending',
        credited_amount: 0,
      },
    ]);
    seedSupabaseTable('creative_contracts_v1', [
      {
        id: ESCROW_ID,
        client_id: USER_ID,
        status: 'pending',
        escrow_credited_amount: 0,
      },
    ]);

    const eventPayload = JSON.stringify({
      id: 'evt_valid_checkout_001',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_live_001',
          customer: 'cus_live_001',
          subscription: 'sub_live_001',
          amount_total: 7500,
          metadata: {
            userId: USER_ID,
            tier: 'band_pro',
            orderId: ORDER_ID,
            escrowId: ESCROW_ID,
          },
        },
      },
    });

    const validSignature = createMockStripeSignature(
      eventPayload,
      TEST_STRIPE_WEBHOOK_SECRET
    );

    // First delivery: processes normally
    const firstRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', validSignature)
      .send(eventPayload);

    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toEqual({ received: true });

    // Verify order, escrow, and profile transitioned properly
    expect(getSupabaseTableRows('orders')[0]).toMatchObject({
      id: ORDER_ID,
      status: 'paid',
      credited_amount: 7500,
    });
    expect(getSupabaseTableRows('creative_contracts_v1')[0]).toMatchObject({
      id: ESCROW_ID,
      status: 'escrow_funded',
      escrow_credited_amount: 7500,
    });
    expect(getSupabaseTableRows('profiles')[0]).toMatchObject({
      id: USER_ID,
      subscription_tier: 'band_pro',
      subscription_status: 'active',
    });

    // Second delivery of the exact same event ID: idempotently acknowledged without crediting twice
    const duplicateEventRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', validSignature)
      .send(eventPayload);

    expect(duplicateEventRes.status).toBe(200);
    expect(duplicateEventRes.body).toEqual({ received: true, duplicate: true });

    // Third delivery with a different event ID (e.g. payment_intent.succeeded for the same orderId & escrowId):
    // Record-level status guard prevents double-crediting an already-paid order or already-funded escrow
    const secondEventPayload = JSON.stringify({
      id: 'evt_payment_intent_for_same_order_002',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_live_001',
          amount: 7500,
          metadata: {
            orderId: ORDER_ID,
            escrowId: ESCROW_ID,
          },
        },
      },
    });
    const secondSig = createMockStripeSignature(
      secondEventPayload,
      TEST_STRIPE_WEBHOOK_SECRET
    );

    const retryOrderRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', secondSig)
      .send(secondEventPayload);

    expect(retryOrderRes.status).toBe(200);
    // Credited amounts remain strictly 7500 (never 15000)
    expect(getSupabaseTableRows('orders')[0].credited_amount).toBe(7500);
    expect(
      getSupabaseTableRows('creative_contracts_v1')[0].escrow_credited_amount
    ).toBe(7500);
  });

  it('transitions orders and subscriptions accurately on payment failure, session expiration, and subscription cancellation', async () => {
    seedSupabaseTable('orders', [
      { id: 'order_fail_01', status: 'pending', credited_amount: 0 },
      { id: 'order_exp_01', status: 'pending', credited_amount: 0 },
    ]);
    seedSupabaseTable('profiles', [
      {
        id: USER_ID,
        stripe_customer_id: 'cus_cancel_01',
        subscription_tier: 'pro',
        subscription_status: 'active',
      },
    ]);

    // 1. payment_intent.payment_failed -> order status becomes 'failed'
    const failPayload = JSON.stringify({
      id: 'evt_fail_01',
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          id: 'pi_fail_01',
          metadata: { orderId: 'order_fail_01' },
        },
      },
    });
    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set(
        'stripe-signature',
        createMockStripeSignature(failPayload, TEST_STRIPE_WEBHOOK_SECRET)
      )
      .send(failPayload)
      .expect(200);

    // 2. checkout.session.expired -> order status becomes 'expired'
    const expirePayload = JSON.stringify({
      id: 'evt_exp_01',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_exp_01',
          metadata: { orderId: 'order_exp_01' },
        },
      },
    });
    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set(
        'stripe-signature',
        createMockStripeSignature(expirePayload, TEST_STRIPE_WEBHOOK_SECRET)
      )
      .send(expirePayload)
      .expect(200);

    // 3. customer.subscription.deleted -> profile downgrades to 'free' & 'canceled'
    const cancelSubPayload = JSON.stringify({
      id: 'evt_sub_del_01',
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_del_01',
          customer: 'cus_cancel_01',
          status: 'canceled',
        },
      },
    });
    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set(
        'stripe-signature',
        createMockStripeSignature(cancelSubPayload, TEST_STRIPE_WEBHOOK_SECRET)
      )
      .send(cancelSubPayload)
      .expect(200);

    const orders = getSupabaseTableRows('orders');
    expect(orders.find((o) => o.id === 'order_fail_01')?.status).toBe('failed');
    expect(orders.find((o) => o.id === 'order_exp_01')?.status).toBe('expired');

    const profile = getSupabaseTableRows('profiles')[0];
    expect(profile.subscription_status).toBe('canceled');
    expect(profile.subscription_tier).toBe('free');
  });

  it('handles account.updated, transfer.created, payout.paid, charge.dispute.created, and charge.refunded webhook events', async () => {
    seedSupabaseTable('bands', [
      {
        id: 'band_connect_sync',
        stripe_account_id: 'acct_connect_sync_1',
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
        stripe_details_submitted: false,
      },
    ]);
    seedSupabaseTable('orders', [
      { id: 'order_disp_1', payment_intent_id: 'pi_disp_1', status: 'paid' },
      { id: 'order_ref_1', payment_intent_id: 'pi_ref_1', status: 'paid' },
    ]);
    seedSupabaseTable('payout_ledger_entries', [
      {
        id: 'ledger_xfer_1',
        order_id: 'order_xfer_1',
        stripe_account_id: 'acct_connect_sync_1',
        payout_status: 'ready_for_payout',
        net_cents: 4611,
      },
      {
        id: 'ledger_disp_1',
        order_id: 'order_disp_1',
        stripe_payment_intent_id: 'pi_disp_1',
        payout_status: 'clearing',
        net_cents: 2500,
      },
      {
        id: 'ledger_ref_1',
        order_id: 'order_ref_1',
        stripe_payment_intent_id: 'pi_ref_1',
        payout_status: 'clearing',
        net_cents: 1800,
      },
    ]);

    const sendSignedWebhook = async (evt: Record<string, any>) => {
      const payload = JSON.stringify(evt);
      return request(app)
        .post('/api/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', createMockStripeSignature(payload, TEST_STRIPE_WEBHOOK_SECRET))
        .send(payload)
        .expect(200);
    };

    await sendSignedWebhook({
      id: 'evt_acct_upd_1',
      type: 'account.updated',
      data: {
        object: {
          id: 'acct_connect_sync_1',
          charges_enabled: true,
          payouts_enabled: true,
          details_submitted: true,
        },
      },
    });

    await sendSignedWebhook({
      id: 'evt_xfer_cr_1',
      type: 'transfer.created',
      data: {
        object: {
          id: 'tr_sync_1',
          destination: 'acct_connect_sync_1',
          metadata: { ledgerEntryId: 'ledger_xfer_1', orderId: 'order_xfer_1' },
        },
      },
    });

    await sendSignedWebhook({
      id: 'evt_dispute_1',
      type: 'charge.dispute.created',
      data: {
        object: {
          id: 'dp_1',
          payment_intent: 'pi_disp_1',
        },
      },
    });

    await sendSignedWebhook({
      id: 'evt_refund_1',
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_1',
          payment_intent: 'pi_ref_1',
        },
      },
    });

    // Also test payout.paid clearing ready_for_payout entries for an account
    seedSupabaseTable('payout_ledger_entries', [
      ...getSupabaseTableRows('payout_ledger_entries'),
      {
        id: 'ledger_payout_paid_1',
        order_id: 'order_pp_1',
        stripe_account_id: 'acct_payout_paid_1',
        payout_status: 'ready_for_payout',
        net_cents: 9223,
      },
    ]);
    await sendSignedWebhook({
      id: 'evt_payout_paid_1',
      type: 'payout.paid',
      account: 'acct_payout_paid_1',
      data: { object: { id: 'po_1', amount: 9223 } },
    });

    const band = getSupabaseTableRows('bands').find((b) => b.id === 'band_connect_sync');
    expect(band).toMatchObject({
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
      stripe_details_submitted: true,
    });

    const orders = getSupabaseTableRows('orders');
    expect(orders.find((o) => o.id === 'order_disp_1')?.status).toBe('disputed');
    expect(orders.find((o) => o.id === 'order_ref_1')?.status).toBe('refunded');

    const ledger = getSupabaseTableRows('payout_ledger_entries');
    expect(ledger.find((l) => l.id === 'ledger_xfer_1')).toMatchObject({
      stripe_transfer_id: 'tr_sync_1',
      payout_status: 'paid',
    });
    expect(ledger.find((l) => l.id === 'ledger_disp_1')?.payout_status).toBe('disputed');
    expect(ledger.find((l) => l.id === 'ledger_ref_1')?.payout_status).toBe('refunded');
    expect(ledger.find((l) => l.id === 'ledger_payout_paid_1')?.payout_status).toBe('paid');
  });

  it('enforces server-side billing catalog prices in create-billing-checkout and rejects unknown tiers', async () => {
    const authApp = express();
    authApp.use(express.json());
    authApp.use(paymentsRouter);

    const checkTierPrice = async (tierId: string, expectedCents: number) => {
      vi.mocked(mockStripeClient.checkout.sessions.create).mockClear();
      const res = await request(authApp)
        .post('/api/payments/create-billing-checkout')
        .set('Authorization', 'Bearer mock-access-token')
        .send({ tierId, billingCycle: 'monthly', amount: 1 }); // tampered client amount ignored
      expect(res.status).toBe(200);
      const createArg = vi.mocked(mockStripeClient.checkout.sessions.create).mock.calls[0][0];
      expect(createArg.line_items[0].price_data.unit_amount).toBe(expectedCents);
    };

    await checkTierPrice('touring_pro', 1899);
    await checkTierPrice('local_booking_agent', 1999);
    await checkTierPrice('promoter_power', 4900);
    await checkTierPrice('promoter_enterprise', 9900);

    const badRes = await request(authApp)
      .post('/api/payments/create-billing-checkout')
      .set('Authorization', 'Bearer mock-access-token')
      .send({ tierId: 'nonexistent_free_hack' });
    expect(badRes.status).toBe(400);
  });

  it('creates multi-seller cart checkout with transfer_group and 7.77% platform fee ledger splits, then executes Stripe transfers on release & disbursement', async () => {
    const authApp = express();
    authApp.use(express.json());
    authApp.use(paymentsRouter);

    seedSupabaseTable('bands', [
      { id: 'split_1', name: 'Virulent Excision', stripe_account_id: 'acct_seller_one_real' },
      { id: 'split_2', name: 'PeelingFlesh', stripe_account_id: 'acct_seller_two_real' },
    ]);

    const cartRes = await request(authApp)
      .post('/api/payments/create-cart-checkout')
      .set('Authorization', 'Bearer mock-access-token')
      .send({
        orderType: 'cart',
        cartItems: [
          { id: 'm1', name: 'Tee 1', bandId: 'band_split_1', bandName: 'Virulent Excision', price: 25, quantity: 2 },
          { id: 'm2', name: 'Hoodie', bandId: 'band_split_2', bandName: 'PeelingFlesh', price: 100, quantity: 1 },
        ],
      });

    expect(cartRes.status).toBe(200);
    expect(cartRes.body.transferGroup).toMatch(/^order_ORD-/);
    expect(cartRes.body.splits).toHaveLength(2);
    // $50 gross -> 7.77% fee = 389 cents -> net = 4611 cents
    expect(cartRes.body.splits[0]).toMatchObject({
      grossCents: 5000,
      platformFeeCents: 389,
      netCents: 4611,
      stripeAccountId: 'acct_seller_one_real',
    });
    // $100 gross -> 7.77% fee = 777 cents -> net = 9223 cents
    expect(cartRes.body.splits[1]).toMatchObject({
      grossCents: 10000,
      platformFeeCents: 777,
      netCents: 9223,
      stripeAccountId: 'acct_seller_two_real',
    });

    const createdOrders = getSupabaseTableRows('orders');
    expect(createdOrders).toHaveLength(1);
    expect(createdOrders[0].transfer_group).toBe(cartRes.body.transferGroup);

    // Seed a ready_for_payout ledger row and test disburse-ledger + release-payout
    seedSupabaseTable('payout_ledger_entries', [
      {
        id: 'ledger_ready_1',
        order_id: cartRes.body.orderId,
        transfer_group: cartRes.body.transferGroup,
        recipient_entity_type: 'band',
        recipient_entity_id: 'split_1',
        payer_user_id: '00000000-0000-4000-8000-000000000001',
        stripe_account_id: 'acct_seller_one_real',
        payout_status: 'ready_for_payout',
        net_cents: 4611,
        currency: 'usd',
      },
    ]);

    const disburseRes = await request(authApp)
      .post('/api/payments/disburse-ledger')
      .set('Authorization', 'Bearer mock-access-token')
      .send({ ledgerIds: ['ledger_ready_1'] });

    expect(disburseRes.status).toBe(200);
    expect(disburseRes.body.disbursedCount).toBe(1);
    expect(disburseRes.body.totalNetCents).toBe(4611);
    expect(mockStripeClient.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 4611,
        destination: 'acct_seller_one_real',
      })
    );

    vi.mocked(mockStripeClient.transfers.create).mockClear();
    seedSupabaseTable('creatives', [
      {
        id: '99',
        stripe_account_id: 'acct_creative_real_99',
      },
    ]);
    seedSupabaseTable('creative_contracts_v1', [
      {
        id: 'contract_payout_99',
        client_id: '00000000-0000-4000-8000-000000000001',
        creative_id: 'creative_99',
        agreed_price: 200,
        status: 'escrow_funded',
      },
    ]);

    const releaseRes = await request(authApp)
      .post('/api/payments/release-payout')
      .set('Authorization', 'Bearer mock-access-token')
      .send({
        contractId: 'contract_payout_99',
      });

    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body.success).toBe(true);
    expect(releaseRes.body.platformFeeCents).toBe(1554); // 20000 * 0.0777
    expect(releaseRes.body.netPayoutCents).toBe(18446);
    expect(mockStripeClient.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 18446,
        destination: 'acct_creative_real_99',
      })
    );
    expect(getSupabaseTableRows('creative_contracts_v1')[0].status).toBe('released');
  });

  it('writes both sub_tier and subscription_tier on webhook upgrade/cancellation and serves authenticated Stripe Customer Portal, cancel, and session sync routes', async () => {
    const authApp = express();
    authApp.use(express.json());
    authApp.use(paymentsRouter);

    const AUTH_USER_ID = '00000000-0000-4000-8000-000000000001';
    seedSupabaseTable('profiles', [
      {
        id: AUTH_USER_ID,
        email: 'owner@nexuscore.app',
        sub_tier: 'free_for_life',
        subscription_tier: 'free',
        subscription_status: 'inactive',
        stripe_customer_id: 'cus_portal_owner_001',
        stripe_subscription_id: 'sub_portal_owner_001',
      },
    ]);

    // 1. Webhook checkout.session.completed writes BOTH sub_tier and subscription_tier
    const upgradePayload = JSON.stringify({
      id: 'evt_dual_col_upgrade_001',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_dual_001',
          customer: 'cus_portal_owner_001',
          subscription: 'sub_portal_owner_001',
          metadata: {
            userId: AUTH_USER_ID,
            tier: 'touring_pro_plus',
          },
        },
      },
    });
    await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', createMockStripeSignature(upgradePayload, TEST_STRIPE_WEBHOOK_SECRET))
      .send(upgradePayload)
      .expect(200);

    expect(getSupabaseTableRows('profiles')[0]).toMatchObject({
      id: AUTH_USER_ID,
      sub_tier: 'touring_pro_plus',
      subscription_tier: 'touring_pro_plus',
      subscription_status: 'active',
    });

    // 2. Customer portal creates a session using DB stripe_customer_id (never trusts arbitrary client IDs)
    const portalRes = await request(authApp)
      .post('/api/stripe/customer-portal')
      .set('Authorization', 'Bearer mock-access-token')
      .send({ returnUrl: 'http://localhost:3000/' });

    expect(portalRes.status).toBe(200);
    expect(portalRes.body.url).toContain('cus_portal_owner_001');
    expect(mockStripeClient.billingPortal.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: 'cus_portal_owner_001',
      })
    );

    // 3. Direct subscription cancellation cancels Stripe sub and resets both columns
    const cancelRes = await request(authApp)
      .post('/api/stripe/cancel-subscription')
      .set('Authorization', 'Bearer mock-access-token')
      .send({});

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body).toMatchObject({
      canceled: true,
      stripeCanceled: true,
      sub_tier: 'free_for_life',
      subscription_tier: 'free',
    });
    expect(mockStripeClient.subscriptions.cancel).toHaveBeenCalledWith('sub_portal_owner_001');
    expect(getSupabaseTableRows('profiles')[0]).toMatchObject({
      sub_tier: 'free_for_life',
      subscription_tier: 'free',
      subscription_status: 'canceled',
    });

    // 4. Verified session sync endpoint unlocks both columns immediately on return
    vi.mocked(mockStripeClient.checkout.sessions.retrieve).mockResolvedValueOnce({
      id: 'cs_return_sync_001',
      payment_status: 'paid',
      status: 'complete',
      client_reference_id: AUTH_USER_ID,
      customer: 'cus_portal_owner_001',
      subscription: 'sub_return_sync_001',
      metadata: {
        userId: AUTH_USER_ID,
        canonicalTier: 'touring_pro',
      },
    });

    const syncRes = await request(authApp)
      .post('/api/stripe/sync-billing-session')
      .set('Authorization', 'Bearer mock-access-token')
      .send({ sessionId: 'cs_return_sync_001' });

    expect(syncRes.status).toBe(200);
    expect(syncRes.body).toMatchObject({
      synced: true,
      sub_tier: 'touring_pro',
      subscription_tier: 'touring_pro',
    });
    expect(getSupabaseTableRows('profiles')[0]).toMatchObject({
      sub_tier: 'touring_pro',
      subscription_tier: 'touring_pro',
      subscription_status: 'active',
    });
  });
});
