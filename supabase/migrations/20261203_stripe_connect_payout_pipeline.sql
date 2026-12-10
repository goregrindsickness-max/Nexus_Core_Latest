-- =============================================================================
-- Migration: Unified Stripe Connect, Orders, Webhooks & 3-State Payout Ledger
-- =============================================================================
-- Safe, idempotent SQL migration for Nexus Core's unified payment/payout pipeline.
-- =============================================================================

-- 1. Persistent Stripe Webhook Event Deduplication
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  livemode BOOLEAN DEFAULT false,
  payload JSONB DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_type
  ON public.stripe_webhook_events (event_type, processed_at DESC);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

-- Service-role only by default; block anonymous & non-admin direct writes
DROP POLICY IF EXISTS "Admins read stripe_webhook_events" ON public.stripe_webhook_events;
CREATE POLICY "Admins read stripe_webhook_events"
  ON public.stripe_webhook_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id::text = auth.uid()::text
        AND lower(coalesce(p.role, '')) IN ('admin', 'super_admin')
    )
  );

-- 2. Unified Orders Table
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  buyer_email TEXT,
  order_type TEXT DEFAULT 'cart',
  status TEXT NOT NULL DEFAULT 'pending',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  credited_amount INTEGER NOT NULL DEFAULT 0,
  platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  seller_net_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  stripe_session_id TEXT,
  payment_intent_id TEXT,
  transfer_group TEXT,
  payout_route JSONB DEFAULT '{}'::jsonb,
  line_items JSONB DEFAULT '[]'::jsonb,
  shipping_address JSONB,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure columns exist if public.orders already existed from an earlier schema
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS buyer_email TEXT,
  ADD COLUMN IF NOT EXISTS order_type TEXT DEFAULT 'cart',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS amount_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credited_amount INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS seller_net_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'usd',
  ADD COLUMN IF NOT EXISTS stripe_session_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS transfer_group TEXT,
  ADD COLUMN IF NOT EXISTS payout_route JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS line_items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS shipping_address JSONB,
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_payment_intent ON public.orders (payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_orders_session_id ON public.orders (stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_orders_transfer_group ON public.orders (transfer_group);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own orders" ON public.orders;
CREATE POLICY "Users read own orders"
  ON public.orders
  FOR SELECT TO authenticated
  USING (user_id::text = auth.uid()::text);

-- 3. Unified 3-State Payout Ledger Entries Table
CREATE TABLE IF NOT EXISTS public.payout_ledger_entries (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  contract_id TEXT,
  show_id TEXT,
  transfer_group TEXT,
  direction TEXT NOT NULL DEFAULT 'incoming',
  source_module TEXT NOT NULL DEFAULT 'distro_shop',
  recipient_entity_type TEXT NOT NULL DEFAULT 'profile',
  recipient_entity_id TEXT,
  recipient_name TEXT NOT NULL,
  payer_user_id TEXT,
  payer_name TEXT,
  payout_method TEXT NOT NULL DEFAULT 'stripe',
  destination_label TEXT,
  stripe_account_id TEXT,
  stripe_checkout_session_id TEXT,
  stripe_payment_intent_id TEXT,
  stripe_charge_id TEXT,
  stripe_transfer_id TEXT,
  stripe_payout_id TEXT,
  gross_cents INTEGER NOT NULL DEFAULT 0,
  platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  shipping_credit_cents INTEGER NOT NULL DEFAULT 0,
  net_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  payout_status TEXT NOT NULL DEFAULT 'pending_confirmation',
  buyer_confirmed_at TIMESTAMPTZ,
  recipient_confirmed_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  unlocks_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  paid_out_at TIMESTAMPTZ,
  disputed_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  label_id TEXT,
  band_id TEXT,
  items JSONB DEFAULT '[]'::jsonb,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure columns exist if public.payout_ledger_entries already existed
ALTER TABLE public.payout_ledger_entries
  ADD COLUMN IF NOT EXISTS order_id TEXT,
  ADD COLUMN IF NOT EXISTS contract_id TEXT,
  ADD COLUMN IF NOT EXISTS show_id TEXT,
  ADD COLUMN IF NOT EXISTS transfer_group TEXT,
  ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'incoming',
  ADD COLUMN IF NOT EXISTS source_module TEXT NOT NULL DEFAULT 'distro_shop',
  ADD COLUMN IF NOT EXISTS recipient_entity_type TEXT NOT NULL DEFAULT 'profile',
  ADD COLUMN IF NOT EXISTS recipient_entity_id TEXT,
  ADD COLUMN IF NOT EXISTS recipient_name TEXT DEFAULT 'Recipient',
  ADD COLUMN IF NOT EXISTS payer_user_id TEXT,
  ADD COLUMN IF NOT EXISTS payer_name TEXT,
  ADD COLUMN IF NOT EXISTS payout_method TEXT NOT NULL DEFAULT 'stripe',
  ADD COLUMN IF NOT EXISTS destination_label TEXT,
  ADD COLUMN IF NOT EXISTS stripe_account_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_charge_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_transfer_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payout_id TEXT,
  ADD COLUMN IF NOT EXISTS gross_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shipping_credit_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'usd',
  ADD COLUMN IF NOT EXISTS payout_status TEXT NOT NULL DEFAULT 'pending_confirmation',
  ADD COLUMN IF NOT EXISTS buyer_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recipient_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS unlocks_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS disputed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS label_id TEXT,
  ADD COLUMN IF NOT EXISTS band_id TEXT,
  ADD COLUMN IF NOT EXISTS items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_payout_ledger_recipient
  ON public.payout_ledger_entries (recipient_entity_id, payout_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_payer
  ON public.payout_ledger_entries (payer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_order
  ON public.payout_ledger_entries (order_id);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_pi
  ON public.payout_ledger_entries (stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_transfer
  ON public.payout_ledger_entries (stripe_transfer_id);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_label
  ON public.payout_ledger_entries (label_id, payout_status);
CREATE INDEX IF NOT EXISTS idx_payout_ledger_status_unlocks
  ON public.payout_ledger_entries (payout_status, unlocks_at);

ALTER TABLE public.payout_ledger_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own payout ledger entries" ON public.payout_ledger_entries;
CREATE POLICY "Users read own payout ledger entries"
  ON public.payout_ledger_entries
  FOR SELECT TO authenticated
  USING (
    payer_user_id = auth.uid()::text
    OR recipient_entity_id = auth.uid()::text
    OR recipient_entity_id IN (
      SELECT id::text FROM public.bands
      WHERE coalesce(owner_id::text, '') = auth.uid()::text
         OR coalesce(created_by::text, '') = auth.uid()::text
         OR coalesce(user_id::text, '') = auth.uid()::text
    )
  );

-- 4. Unify Connect Account Columns Across Profiles, Bands, Promoters, Labels, Creatives
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS stripe_details_submitted BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'stripe';
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS stripe_details_submitted BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS payment_routing JSONB DEFAULT '{}'::jsonb;
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'stripe';
ALTER TABLE IF EXISTS public.bands ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS stripe_details_submitted BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'stripe';
ALTER TABLE IF EXISTS public.promoters ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS owner_id TEXT;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS user_id TEXT;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS stripe_details_submitted BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'stripe';
ALTER TABLE IF EXISTS public.labels ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS stripe_details_submitted BOOLEAN DEFAULT false;
ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'stripe';
ALTER TABLE IF EXISTS public.creatives ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 5. Asset Revenue Splits & Creative Contracts Extensions
ALTER TABLE IF EXISTS public.asset_revenue_splits ADD COLUMN IF NOT EXISTS label_id TEXT;
ALTER TABLE IF EXISTS public.asset_revenue_splits ADD COLUMN IF NOT EXISTS band_id TEXT;
ALTER TABLE IF EXISTS public.asset_revenue_splits ADD COLUMN IF NOT EXISTS recipient_stripe_account_id TEXT;
ALTER TABLE IF EXISTS public.asset_revenue_splits ADD COLUMN IF NOT EXISTS stripe_transfer_id TEXT;

ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS band_id TEXT;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS payer_id TEXT;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS payout_funded_amount NUMERIC DEFAULT 0;
ALTER TABLE IF EXISTS public.creative_contracts_v1 ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
