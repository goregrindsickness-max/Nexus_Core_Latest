-- ============================================================================
-- NEXUS CORE — PROMOTER SHOWS, INTERCONNECTED OPS, PROMOTERS & OFFERS SYNC
-- ============================================================================
-- Safe, idempotent reconciliation migration. Run in the Supabase SQL Editor.
-- Covers:
--   1. public.shows          — Promoter ownership, holds, embargo/visibility,
--                              lineup, cost_ledger, ticket_tiers, and all 5
--                              interconnected ops JSONB columns (day_sheet,
--                              guest_list_data, advancing_data, settlement_data,
--                              door_walkup_data) + updated RLS & indexes
--   2. public.promoters      — Unified non-destructive column reconciliation
--                              combining setup_promoters_table.sql and
--                              update_promoter_schema.sql + hardened RLS
--   3. public.booking_offers — Complete idempotent table + Promoter & Creative
--                              offer columns (including event_id) + participant RLS
--   4. PostgREST schema cache reload (`NOTIFY pgrst, 'reload schema'`)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Security Helper: Ensure is_nexus_admin, is_band_owner, & is_promoter_owner
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_nexus_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      auth.uid()::text = '5403162d-1947-43aa-b5f6-38a1bd2a1b80'
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN (
        'goregrindsickness@gmail.com',
        'admin@nexus.com',
        'admin@nexuscore.fm'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_band_owner(target_band_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  uid_text TEXT := auth.uid()::text;
  has_match BOOLEAN := false;
  band_owner_expr TEXT := '';
  col_rec RECORD;
BEGIN
  IF auth.uid() IS NULL OR target_band_id IS NULL OR length(trim(target_band_id)) = 0 THEN
    RETURN false;
  END IF;

  IF public.is_nexus_admin() THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'band_id'
  ) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id::text = $1 AND band_id::text = $2)'
      INTO has_match USING uid_text, target_band_id;
    IF has_match THEN
      RETURN true;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bands') THEN
    FOR col_rec IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'bands'
        AND column_name IN ('creator_id', 'user_id', 'owner_id', 'profile_id', 'admin_id')
    LOOP
      IF band_owner_expr <> '' THEN
        band_owner_expr := band_owner_expr || ' OR ';
      END IF;
      band_owner_expr := band_owner_expr || format('%I::text = $1', col_rec.column_name);
    END LOOP;

    IF band_owner_expr <> '' THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.bands WHERE id::text = $2 AND (%s))', band_owner_expr)
        INTO has_match USING uid_text, target_band_id;
      IF has_match THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_promoter_owner(target_promoter_id TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  uid_text TEXT := auth.uid()::text;
  has_match BOOLEAN := false;
  col_rec RECORD;
  owner_expr TEXT := '';
BEGIN
  IF auth.uid() IS NULL OR target_promoter_id IS NULL OR length(trim(target_promoter_id)) = 0 THEN
    RETURN false;
  END IF;

  IF public.is_nexus_admin() OR target_promoter_id = uid_text THEN
    RETURN true;
  END IF;

  -- Check user's profile promoter_id link
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'promoter_id'
  ) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id::text = $1 AND promoter_id::text = $2)'
      INTO has_match USING uid_text, target_promoter_id;
    IF has_match THEN
      RETURN true;
    END IF;
  END IF;

  -- Check public.promoters ownership columns dynamically
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'promoters'
  ) THEN
    FOR col_rec IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'promoters'
        AND column_name IN ('user_id', 'creator_id', 'owner_id')
    LOOP
      IF owner_expr <> '' THEN
        owner_expr := owner_expr || ' OR ';
      END IF;
      owner_expr := owner_expr || format('%I::text = $1', col_rec.column_name);
    END LOOP;

    IF owner_expr <> '' THEN
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM public.promoters WHERE id::text = $2 AND (%s))',
        owner_expr
      ) INTO has_match USING uid_text, target_promoter_id;
      IF has_match THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. public.shows — Promoter Ownership, Holds, Publishing & Interconnected Ops
-- ----------------------------------------------------------------------------

-- Ensure legacy NOT NULL `name` column has a safe default so partial writes never fail with 23502
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shows' AND column_name = 'name'
  ) THEN
    ALTER TABLE public.shows ALTER COLUMN name SET DEFAULT 'Live Show';
  END IF;
END $$;

ALTER TABLE public.shows
  -- Ownership & identity
  ADD COLUMN IF NOT EXISTS creator_id UUID,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS promoter_id TEXT,
  ADD COLUMN IF NOT EXISTS promoter_email TEXT,
  ADD COLUMN IF NOT EXISTS venue_id TEXT,
  ADD COLUMN IF NOT EXISTS tour_id TEXT,
  ADD COLUMN IF NOT EXISTS source_offer_id TEXT,
  ADD COLUMN IF NOT EXISTS is_community_flyer BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_community_submitted BOOLEAN DEFAULT false,
  -- Core naming & dates
  ADD COLUMN IF NOT EXISTS show_name TEXT,
  ADD COLUMN IF NOT EXISTS show_date TEXT,
  ADD COLUMN IF NOT EXISTS headliner TEXT,
  ADD COLUMN IF NOT EXISTS venue TEXT,
  ADD COLUMN IF NOT EXISTS venue_name TEXT,
  -- Holds, embargo & publishing controls
  ADD COLUMN IF NOT EXISTS hold_tier TEXT,
  ADD COLUMN IF NOT EXISTS hold_agent_band TEXT,
  ADD COLUMN IF NOT EXISTS hold_expires_at TEXT,
  ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'private',
  ADD COLUMN IF NOT EXISTS announce_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS announced_post_id TEXT,
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS publication_status TEXT DEFAULT 'embargoed_private',
  -- Lineup, budget, pricing & ticketing
  ADD COLUMN IF NOT EXISTS lineup JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS support_lineup JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cost_ledger JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ticket_tiers JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS breakeven_expenses NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ticket_price NUMERIC,
  ADD COLUMN IF NOT EXISTS price TEXT,
  ADD COLUMN IF NOT EXISTS presale_price TEXT,
  ADD COLUMN IF NOT EXISTS day_of_show_price TEXT,
  ADD COLUMN IF NOT EXISTS ticket_url TEXT,
  ADD COLUMN IF NOT EXISTS external_ticket_url TEXT,
  ADD COLUMN IF NOT EXISTS ticketing_enabled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS ticket_capacity INTEGER,
  ADD COLUMN IF NOT EXISTS tickets_sold INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS capacity INTEGER,
  ADD COLUMN IF NOT EXISTS venue_capacity INTEGER,
  ADD COLUMN IF NOT EXISTS settlement_currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS flyer_url TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  -- Interconnected Promoter Ops JSONB columns (Day Sheet, Guest List, Advancing, Settlement, Door Mode)
  ADD COLUMN IF NOT EXISTS day_sheet JSONB,
  ADD COLUMN IF NOT EXISTS day_sheet_pushed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS guest_list JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS guest_list_data JSONB,
  ADD COLUMN IF NOT EXISTS advancing_data JSONB,
  ADD COLUMN IF NOT EXISTS settlement_data JSONB,
  ADD COLUMN IF NOT EXISTS door_walkup_data JSONB,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_shows_promoter_id
  ON public.shows (promoter_id)
  WHERE promoter_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_promoter_email
  ON public.shows (lower(promoter_email))
  WHERE promoter_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_created_by
  ON public.shows (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_visibility_date
  ON public.shows (visibility, date);

-- Hardened RLS for public.shows (Public browse; Authenticated Owner/Promoter/Band/Admin writes)
DO $$
DECLARE
  pol RECORD;
BEGIN
  ALTER TABLE public.shows ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'shows'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.shows', pol.policyname);
  END LOOP;

  CREATE POLICY "Hardened public read shows"
    ON public.shows
    FOR SELECT
    TO public
    USING (true);

  CREATE POLICY "Hardened authenticated insert shows"
    ON public.shows
    FOR INSERT
    TO authenticated
    WITH CHECK (
      auth.uid() IS NOT NULL
      AND (
        public.is_nexus_admin()
        OR creator_id::text = auth.uid()::text
        OR created_by::text = auth.uid()::text
        OR public.is_promoter_owner(promoter_id::text)
        OR (band_id IS NOT NULL AND (band_id::text = auth.uid()::text OR public.is_band_owner(band_id::text)))
      )
    );

  CREATE POLICY "Hardened owner update shows"
    ON public.shows
    FOR UPDATE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR creator_id::text = auth.uid()::text
      OR created_by::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (band_id IS NOT NULL AND (band_id::text = auth.uid()::text OR public.is_band_owner(band_id::text)))
    )
    WITH CHECK (
      public.is_nexus_admin()
      OR creator_id::text = auth.uid()::text
      OR created_by::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (band_id IS NOT NULL AND (band_id::text = auth.uid()::text OR public.is_band_owner(band_id::text)))
    );

  CREATE POLICY "Hardened owner delete shows"
    ON public.shows
    FOR DELETE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR creator_id::text = auth.uid()::text
      OR created_by::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (band_id IS NOT NULL AND (band_id::text = auth.uid()::text OR public.is_band_owner(band_id::text)))
    );
END $$;

-- ----------------------------------------------------------------------------
-- 2. public.promoters — Unified Non-Destructive Schema Reconciliation & RLS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.promoters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID,
  creator_id UUID,
  owner_id UUID,
  name TEXT,
  entity_name TEXT,
  corporate_name TEXT,
  brand_name TEXT,
  agency_name TEXT,
  promoter_name TEXT,
  title TEXT,
  email TEXT,
  admin_email TEXT,
  booking_email TEXT,
  phone TEXT,
  location TEXT,
  region TEXT,
  target_region TEXT,
  street_address TEXT,
  city TEXT,
  state TEXT,
  state_province TEXT,
  country TEXT DEFAULT 'US',
  venue_class TEXT,
  capacity INTEGER,
  currency TEXT DEFAULT 'USD',
  pipeline TEXT,
  active_venues TEXT[] DEFAULT ARRAY[]::TEXT[],
  home_venue JSONB DEFAULT '{}'::jsonb,
  social_links JSONB DEFAULT '{}'::jsonb,
  instagram TEXT,
  twitter TEXT,
  website TEXT,
  bio TEXT,
  description TEXT,
  notes TEXT,
  genres TEXT[] DEFAULT ARRAY[]::TEXT[],
  tech_rider TEXT,
  security_map TEXT,
  defer_tech_specs BOOLEAN DEFAULT false,
  promoter_logo TEXT,
  logo_url TEXT,
  promoter_cover_image TEXT,
  cover_url TEXT,
  banner_url TEXT,
  top_song_url TEXT,
  featured_youtube_url TEXT,
  top_song_artist TEXT,
  top_song_title TEXT,
  update_ticker TEXT,
  is_verified BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Safely add any missing columns regardless of which earlier promoter SQL script created the table
ALTER TABLE public.promoters
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS creator_id TEXT,
  ADD COLUMN IF NOT EXISTS owner_id TEXT,
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS entity_name TEXT,
  ADD COLUMN IF NOT EXISTS corporate_name TEXT,
  ADD COLUMN IF NOT EXISTS brand_name TEXT,
  ADD COLUMN IF NOT EXISTS agency_name TEXT,
  ADD COLUMN IF NOT EXISTS promoter_name TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS admin_email TEXT,
  ADD COLUMN IF NOT EXISTS booking_email TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS region TEXT,
  ADD COLUMN IF NOT EXISTS target_region TEXT,
  ADD COLUMN IF NOT EXISTS street_address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS state_province TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'US',
  ADD COLUMN IF NOT EXISTS venue_class TEXT,
  ADD COLUMN IF NOT EXISTS capacity INTEGER,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS pipeline TEXT,
  ADD COLUMN IF NOT EXISTS active_venues TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS home_venue JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS social_links JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS instagram TEXT,
  ADD COLUMN IF NOT EXISTS twitter TEXT,
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS genres TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS tech_rider TEXT,
  ADD COLUMN IF NOT EXISTS security_map TEXT,
  ADD COLUMN IF NOT EXISTS defer_tech_specs BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS promoter_logo TEXT,
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS promoter_cover_image TEXT,
  ADD COLUMN IF NOT EXISTS cover_url TEXT,
  ADD COLUMN IF NOT EXISTS banner_url TEXT,
  ADD COLUMN IF NOT EXISTS top_song_url TEXT,
  ADD COLUMN IF NOT EXISTS featured_youtube_url TEXT,
  ADD COLUMN IF NOT EXISTS top_song_artist TEXT,
  ADD COLUMN IF NOT EXISTS top_song_title TEXT,
  ADD COLUMN IF NOT EXISTS update_ticker TEXT,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now());

-- Ensure profiles has promoter linkage columns too
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS promoter_metadata JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS promoter_id TEXT,
  ADD COLUMN IF NOT EXISTS creative_metadata JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_promoters_user_id ON public.promoters (user_id);
CREATE INDEX IF NOT EXISTS idx_promoters_creator_id ON public.promoters (creator_id);
CREATE INDEX IF NOT EXISTS idx_promoters_brand_name ON public.promoters (brand_name);
CREATE INDEX IF NOT EXISTS idx_promoters_entity_name ON public.promoters (entity_name);
CREATE INDEX IF NOT EXISTS idx_profiles_promoter_id ON public.profiles (promoter_id);

-- Hardened RLS for public.promoters (Public card reads; Authenticated owner/admin writes)
DO $$
DECLARE
  pol RECORD;
BEGIN
  ALTER TABLE public.promoters ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'promoters'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.promoters', pol.policyname);
  END LOOP;

  CREATE POLICY "Hardened public read promoters"
    ON public.promoters
    FOR SELECT
    TO public
    USING (true);

  CREATE POLICY "Hardened owner insert promoters"
    ON public.promoters
    FOR INSERT
    TO authenticated
    WITH CHECK (
      auth.uid() IS NOT NULL
      AND (
        public.is_nexus_admin()
        OR id::text = auth.uid()::text
        OR user_id::text = auth.uid()::text
        OR creator_id::text = auth.uid()::text
        OR owner_id::text = auth.uid()::text
      )
    );

  CREATE POLICY "Hardened owner update promoters"
    ON public.promoters
    FOR UPDATE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR id::text = auth.uid()::text
      OR user_id::text = auth.uid()::text
      OR creator_id::text = auth.uid()::text
      OR owner_id::text = auth.uid()::text
    )
    WITH CHECK (
      public.is_nexus_admin()
      OR id::text = auth.uid()::text
      OR user_id::text = auth.uid()::text
      OR creator_id::text = auth.uid()::text
      OR owner_id::text = auth.uid()::text
    );

  CREATE POLICY "Hardened owner delete promoters"
    ON public.promoters
    FOR DELETE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR id::text = auth.uid()::text
      OR user_id::text = auth.uid()::text
      OR creator_id::text = auth.uid()::text
      OR owner_id::text = auth.uid()::text
    );
END $$;

-- ----------------------------------------------------------------------------
-- 3. public.booking_offers — Complete Table, Columns & Participant-Only RLS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.booking_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  promoter_id TEXT,
  promoter_name TEXT,
  promoter_email TEXT,
  promoter_phone TEXT,
  band_id TEXT,
  band_name TEXT,
  recipient_id TEXT,
  creative_id TEXT,
  sender_name TEXT,
  project_type TEXT,
  title TEXT,
  deadline TEXT,
  event_date TEXT,
  description TEXT,
  offer_amount NUMERIC,
  venue_id TEXT,
  venue_name TEXT,
  venue_address TEXT,
  city TEXT,
  state_province TEXT,
  country TEXT DEFAULT 'US',
  show_id TEXT,
  event_id TEXT,
  event_name TEXT,
  stage_name TEXT,
  show_type TEXT DEFAULT 'standard',
  tour_package_id TEXT,
  date TEXT,
  show_date TEXT,
  guarantee_amount NUMERIC DEFAULT 0,
  deposit_amount NUMERIC,
  deposit_due_date TEXT,
  currency TEXT DEFAULT 'USD',
  deal_type TEXT,
  door_split_percentage NUMERIC,
  venue_cut_percentage NUMERIC,
  merch_cut_percentage NUMERIC,
  radius_clause TEXT,
  offer_expiration TEXT,
  show_lineup JSONB,
  load_in_time TEXT,
  soundcheck_time TEXT,
  merch_call_time TEXT,
  doors_time TEXT,
  set_time TEXT,
  curfew_time TEXT,
  expected_attendance TEXT,
  age_restriction TEXT,
  dinner_arrangements TEXT,
  travel_arrangements TEXT,
  tables_provided BOOLEAN,
  shore_power BOOLEAN,
  wifi_network TEXT,
  details_completed BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'pending',
  notes TEXT,
  additional_notes TEXT,
  renegotiation_notes TEXT,
  last_action_by TEXT DEFAULT 'promoter',
  counter_history JSONB DEFAULT '[]'::jsonb,
  vat_gst_percent NUMERIC,
  withholding_tax_percent NUMERIC,
  performance_rights_fee NUMERIC,
  performance_rights_society TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.booking_offers
  ADD COLUMN IF NOT EXISTS promoter_id TEXT,
  ADD COLUMN IF NOT EXISTS promoter_name TEXT,
  ADD COLUMN IF NOT EXISTS promoter_email TEXT,
  ADD COLUMN IF NOT EXISTS promoter_phone TEXT,
  ADD COLUMN IF NOT EXISTS band_id TEXT,
  ADD COLUMN IF NOT EXISTS band_name TEXT,
  ADD COLUMN IF NOT EXISTS recipient_id TEXT,
  ADD COLUMN IF NOT EXISTS creative_id TEXT,
  ADD COLUMN IF NOT EXISTS sender_name TEXT,
  ADD COLUMN IF NOT EXISTS project_type TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS deadline TEXT,
  ADD COLUMN IF NOT EXISTS event_date TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS offer_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS venue_id TEXT,
  ADD COLUMN IF NOT EXISTS venue_name TEXT,
  ADD COLUMN IF NOT EXISTS venue_address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state_province TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'US',
  ADD COLUMN IF NOT EXISTS show_id TEXT,
  ADD COLUMN IF NOT EXISTS event_id TEXT,
  ADD COLUMN IF NOT EXISTS event_name TEXT,
  ADD COLUMN IF NOT EXISTS stage_name TEXT,
  ADD COLUMN IF NOT EXISTS show_type TEXT DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS tour_package_id TEXT,
  ADD COLUMN IF NOT EXISTS date TEXT,
  ADD COLUMN IF NOT EXISTS show_date TEXT,
  ADD COLUMN IF NOT EXISTS guarantee_amount NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deposit_amount NUMERIC,
  ADD COLUMN IF NOT EXISTS deposit_due_date TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS deal_type TEXT,
  ADD COLUMN IF NOT EXISTS door_split_percentage NUMERIC,
  ADD COLUMN IF NOT EXISTS venue_cut_percentage NUMERIC,
  ADD COLUMN IF NOT EXISTS merch_cut_percentage NUMERIC,
  ADD COLUMN IF NOT EXISTS radius_clause TEXT,
  ADD COLUMN IF NOT EXISTS offer_expiration TEXT,
  ADD COLUMN IF NOT EXISTS show_lineup JSONB,
  ADD COLUMN IF NOT EXISTS load_in_time TEXT,
  ADD COLUMN IF NOT EXISTS soundcheck_time TEXT,
  ADD COLUMN IF NOT EXISTS merch_call_time TEXT,
  ADD COLUMN IF NOT EXISTS doors_time TEXT,
  ADD COLUMN IF NOT EXISTS set_time TEXT,
  ADD COLUMN IF NOT EXISTS curfew_time TEXT,
  ADD COLUMN IF NOT EXISTS expected_attendance TEXT,
  ADD COLUMN IF NOT EXISTS age_restriction TEXT,
  ADD COLUMN IF NOT EXISTS dinner_arrangements TEXT,
  ADD COLUMN IF NOT EXISTS travel_arrangements TEXT,
  ADD COLUMN IF NOT EXISTS tables_provided BOOLEAN,
  ADD COLUMN IF NOT EXISTS shore_power BOOLEAN,
  ADD COLUMN IF NOT EXISTS wifi_network TEXT,
  ADD COLUMN IF NOT EXISTS details_completed BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS additional_notes TEXT,
  ADD COLUMN IF NOT EXISTS renegotiation_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_action_by TEXT DEFAULT 'promoter',
  ADD COLUMN IF NOT EXISTS counter_history JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS vat_gst_percent NUMERIC,
  ADD COLUMN IF NOT EXISTS withholding_tax_percent NUMERIC,
  ADD COLUMN IF NOT EXISTS performance_rights_fee NUMERIC,
  ADD COLUMN IF NOT EXISTS performance_rights_society TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now());

CREATE INDEX IF NOT EXISTS idx_booking_offers_promoter_id ON public.booking_offers (promoter_id);
CREATE INDEX IF NOT EXISTS idx_booking_offers_band_id ON public.booking_offers (band_id);
CREATE INDEX IF NOT EXISTS idx_booking_offers_event_id ON public.booking_offers (event_id);
CREATE INDEX IF NOT EXISTS idx_booking_offers_show_id ON public.booking_offers (show_id);
CREATE INDEX IF NOT EXISTS idx_booking_offers_status ON public.booking_offers (status);
CREATE INDEX IF NOT EXISTS idx_booking_offers_recipient_creative ON public.booking_offers (recipient_id, creative_id);

-- Hardened RLS for public.booking_offers (ZERO anon access; participants & admins only)
DO $$
DECLARE
  pol RECORD;
BEGIN
  ALTER TABLE public.booking_offers ENABLE ROW LEVEL SECURITY;

  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'booking_offers'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.booking_offers', pol.policyname);
  END LOOP;

  CREATE POLICY "Hardened participant read booking_offers"
    ON public.booking_offers
    FOR SELECT
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR promoter_id::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (coalesce(promoter_email, '') <> '' AND lower(promoter_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
      OR band_id::text = auth.uid()::text
      OR public.is_band_owner(band_id::text)
      OR recipient_id::text = auth.uid()::text
      OR creative_id::text = auth.uid()::text
    );

  CREATE POLICY "Hardened participant insert booking_offers"
    ON public.booking_offers
    FOR INSERT
    TO authenticated
    WITH CHECK (
      auth.uid() IS NOT NULL
      AND (
        public.is_nexus_admin()
        OR promoter_id::text = auth.uid()::text
        OR public.is_promoter_owner(promoter_id::text)
        OR (coalesce(promoter_email, '') <> '' AND lower(promoter_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
        OR band_id::text = auth.uid()::text
        OR public.is_band_owner(band_id::text)
        OR recipient_id::text = auth.uid()::text
        OR creative_id::text = auth.uid()::text
      )
    );

  CREATE POLICY "Hardened participant update booking_offers"
    ON public.booking_offers
    FOR UPDATE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR promoter_id::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (coalesce(promoter_email, '') <> '' AND lower(promoter_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
      OR band_id::text = auth.uid()::text
      OR public.is_band_owner(band_id::text)
      OR recipient_id::text = auth.uid()::text
      OR creative_id::text = auth.uid()::text
    )
    WITH CHECK (
      public.is_nexus_admin()
      OR promoter_id::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (coalesce(promoter_email, '') <> '' AND lower(promoter_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
      OR band_id::text = auth.uid()::text
      OR public.is_band_owner(band_id::text)
      OR recipient_id::text = auth.uid()::text
      OR creative_id::text = auth.uid()::text
    );

  CREATE POLICY "Hardened participant delete booking_offers"
    ON public.booking_offers
    FOR DELETE
    TO authenticated
    USING (
      public.is_nexus_admin()
      OR promoter_id::text = auth.uid()::text
      OR public.is_promoter_owner(promoter_id::text)
      OR (coalesce(promoter_email, '') <> '' AND lower(promoter_email) = lower(coalesce(auth.jwt() ->> 'email', '')))
      OR band_id::text = auth.uid()::text
      OR public.is_band_owner(band_id::text)
      OR recipient_id::text = auth.uid()::text
      OR creative_id::text = auth.uid()::text
    );
END $$;

-- ----------------------------------------------------------------------------
-- 4. Refresh PostgREST Schema Cache
-- ----------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';

COMMIT;
