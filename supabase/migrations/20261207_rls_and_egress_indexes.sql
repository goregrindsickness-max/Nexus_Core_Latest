-- ============================================================================
-- NEXUS CORE: RLS Hardening for New Modules + Egress-Saving Composite Indexes
-- ============================================================================
-- Safe, idempotent migration designed to run in the Supabase SQL Editor right
-- after running:
--   1. supabase/migrations/20261203_stripe_connect_payout_pipeline.sql
--   2. supabase/migrations/20261204_box_office_resale_door_scan_affiliates.sql
--   3. supabase/migrations/20261205_street_team_and_creative_packages.sql
--   4. supabase/migrations/20261206_unify_shop_and_closet.sql
--   5. supabase/harden_rls_policies.sql
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Ensure POS Webhook Settlement Columns Exist on sales & payout_ledger_entries
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.payout_ledger_entries
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT;

ALTER TABLE IF EXISTS public.sales
  ADD COLUMN IF NOT EXISTS show_id TEXT,
  ADD COLUMN IF NOT EXISTS platform_fee NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_amount NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stripe_session_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'completed';

-- ----------------------------------------------------------------------------
-- 1. Hardened RLS Policies for Newer Production Tables (Exact Column Names)
-- ----------------------------------------------------------------------------

-- A) stripe_webhook_events — strictly server service_role / admin only
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'stripe_webhook_events') THEN
    ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Admins read stripe_webhook_events" ON public.stripe_webhook_events;
    DROP POLICY IF EXISTS "Admins manage stripe_webhook_events" ON public.stripe_webhook_events;
    CREATE POLICY "Admins manage stripe_webhook_events"
      ON public.stripe_webhook_events FOR ALL TO authenticated
      USING (public.is_nexus_admin())
      WITH CHECK (public.is_nexus_admin());
  END IF;
END $$;

-- B) payout_ledger_entries — users may read their own incoming/outgoing rows;
--    all inserts/updates happen via Express Stripe webhook / service_role only
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payout_ledger_entries') THEN
    ALTER TABLE public.payout_ledger_entries ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Users read own payout ledger entries" ON public.payout_ledger_entries;
    DROP POLICY IF EXISTS "Admins write payout ledger entries" ON public.payout_ledger_entries;
    CREATE POLICY "Users read own payout ledger entries"
      ON public.payout_ledger_entries FOR SELECT TO authenticated
      USING (
        public.is_nexus_admin()
        OR payer_user_id::text = auth.uid()::text
        OR recipient_entity_id::text = auth.uid()::text
        OR public.is_band_owner(recipient_entity_id::text)
      );
    CREATE POLICY "Admins write payout ledger entries"
      ON public.payout_ledger_entries FOR ALL TO authenticated
      USING (public.is_nexus_admin())
      WITH CHECK (public.is_nexus_admin());
  END IF;
END $$;

-- C) show_tickets — ticket owner, original buyer, or admin only (protects qr_secret)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'show_tickets') THEN
    ALTER TABLE public.show_tickets ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "show_tickets_owner_select" ON public.show_tickets;
    DROP POLICY IF EXISTS "Owners read show_tickets" ON public.show_tickets;
    DROP POLICY IF EXISTS "Admins write show_tickets" ON public.show_tickets;
    CREATE POLICY "Owners read show_tickets"
      ON public.show_tickets FOR SELECT TO authenticated
      USING (
        public.is_nexus_admin()
        OR owner_user_id::text = auth.uid()::text
        OR original_buyer_id::text = auth.uid()::text
      );
    CREATE POLICY "Admins write show_tickets"
      ON public.show_tickets FOR ALL TO authenticated
      USING (public.is_nexus_admin())
      WITH CHECK (public.is_nexus_admin());
  END IF;
END $$;

-- D) affiliate_referrals — referrer or admin read; service_role/admin write
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'affiliate_referrals') THEN
    ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "affiliate_referrals_owner_select" ON public.affiliate_referrals;
    DROP POLICY IF EXISTS "Affiliates read own referrals" ON public.affiliate_referrals;
    DROP POLICY IF EXISTS "Admins manage affiliate_referrals" ON public.affiliate_referrals;
    CREATE POLICY "Affiliates read own referrals"
      ON public.affiliate_referrals FOR SELECT TO authenticated
      USING (
        public.is_nexus_admin()
        OR referrer_user_id::text = auth.uid()::text
      );
    CREATE POLICY "Admins manage affiliate_referrals"
      ON public.affiliate_referrals FOR ALL TO authenticated
      USING (public.is_nexus_admin())
      WITH CHECK (public.is_nexus_admin());
  END IF;
END $$;

-- E) street_team_gigs — public read of open gigs + poster/runner read; poster/admin manage
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'street_team_gigs') THEN
    ALTER TABLE public.street_team_gigs ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "street_team_gigs_read" ON public.street_team_gigs;
    DROP POLICY IF EXISTS "Public read open street_team_gigs" ON public.street_team_gigs;
    DROP POLICY IF EXISTS "Owners manage street_team_gigs" ON public.street_team_gigs;
    CREATE POLICY "Public read open street_team_gigs"
      ON public.street_team_gigs FOR SELECT TO public
      USING (
        status = 'open'
        OR (
          auth.uid() IS NOT NULL AND (
            poster_user_id::text = auth.uid()::text
            OR runner_user_id::text = auth.uid()::text
            OR public.is_nexus_admin()
          )
        )
      );
    CREATE POLICY "Owners manage street_team_gigs"
      ON public.street_team_gigs FOR ALL TO authenticated
      USING (poster_user_id::text = auth.uid()::text OR public.is_nexus_admin())
      WITH CHECK (poster_user_id::text = auth.uid()::text OR public.is_nexus_admin());
  END IF;
END $$;

-- F) creative_service_packages — public catalog browse of active packages; creative owner manages
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'creative_service_packages') THEN
    ALTER TABLE public.creative_service_packages ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "creative_service_packages_select" ON public.creative_service_packages;
    DROP POLICY IF EXISTS "Public read active creative_service_packages" ON public.creative_service_packages;
    DROP POLICY IF EXISTS "Owners manage creative_service_packages" ON public.creative_service_packages;
    CREATE POLICY "Public read active creative_service_packages"
      ON public.creative_service_packages FOR SELECT TO public
      USING (
        is_active = true
        OR (auth.uid() IS NOT NULL AND (owner_user_id::text = auth.uid()::text OR public.is_nexus_admin()))
      );
    CREATE POLICY "Owners manage creative_service_packages"
      ON public.creative_service_packages FOR ALL TO authenticated
      USING (owner_user_id::text = auth.uid()::text OR public.is_nexus_admin())
      WITH CHECK (owner_user_id::text = auth.uid()::text OR public.is_nexus_admin());
  END IF;
END $$;

-- G) creative_package_orders — buyer, creative, or admin read; service_role/admin write
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'creative_package_orders') THEN
    ALTER TABLE public.creative_package_orders ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "creative_package_orders_participant_select" ON public.creative_package_orders;
    DROP POLICY IF EXISTS "Participants read creative_package_orders" ON public.creative_package_orders;
    DROP POLICY IF EXISTS "Admins manage creative_package_orders" ON public.creative_package_orders;
    CREATE POLICY "Participants read creative_package_orders"
      ON public.creative_package_orders FOR SELECT TO authenticated
      USING (
        public.is_nexus_admin()
        OR buyer_user_id::text = auth.uid()::text
        OR creative_user_id::text = auth.uid()::text
      );
    CREATE POLICY "Admins manage creative_package_orders"
      ON public.creative_package_orders FOR ALL TO authenticated
      USING (public.is_nexus_admin())
      WITH CHECK (public.is_nexus_admin());
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Egress-Saving & Query-Speed Composite Indexes (Safe Conditional Creation)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  idx_spec RECORD;
BEGIN
  FOR idx_spec IN
    SELECT * FROM (VALUES
      ('idx_sales_band_created', 'sales', 'band_id', 'created_at', 'band_id, created_at DESC'),
      ('idx_inventory_band_updated', 'inventory', 'band_id', 'updated_at', 'band_id, updated_at DESC'),
      ('idx_nexus_notifications_user_created', 'nexus_notifications', 'user_id', 'created_at', 'user_id, created_at DESC'),
      ('idx_nexus_chats_receiver_created', 'nexus_chats', 'receiver_id', 'created_at', 'receiver_id, created_at DESC'),
      ('idx_nexus_chats_sender_created', 'nexus_chats', 'sender_id', 'created_at', 'sender_id, created_at DESC'),
      ('idx_nexus_stories_expires', 'nexus_stories', 'expires_at', 'expires_at', 'expires_at DESC'),
      ('idx_follows_followed_id', 'follows', 'followed_id', 'followed_id', 'followed_id'),
      ('idx_follows_follower_id', 'follows', 'follower_id', 'follower_id', 'follower_id'),
      ('idx_payout_ledger_recipient_created', 'payout_ledger_entries', 'recipient_entity_id', 'created_at', 'recipient_entity_id, created_at DESC'),
      ('idx_payout_ledger_order_id', 'payout_ledger_entries', 'order_id', 'order_id', 'order_id'),
      ('idx_payout_ledger_checkout_session', 'payout_ledger_entries', 'stripe_checkout_session_id', 'stripe_checkout_session_id', 'stripe_checkout_session_id'),
      ('idx_marketplace_seller_sold', 'user_marketplace_items', 'seller_id', 'is_sold', 'seller_id, is_sold'),
      ('idx_shows_date_band', 'shows', 'date', 'band_id', 'date, band_id'),
      ('idx_show_tickets_owner_show', 'show_tickets', 'owner_user_id', 'show_id', 'owner_user_id, show_id')
    ) AS t(idx_name, tbl_name, col1, col2, expr)
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = idx_spec.tbl_name AND column_name = idx_spec.col1
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = idx_spec.tbl_name AND column_name = idx_spec.col2
    ) THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (%s)', idx_spec.idx_name, idx_spec.tbl_name, idx_spec.expr);
    END IF;
  END LOOP;
END $$;

COMMIT;
