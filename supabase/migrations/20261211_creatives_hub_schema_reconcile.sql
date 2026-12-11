-- =============================================================================
-- Migration: Reconcile Creatives Hub, Lookbook Feed, Contracts & Service Packages
-- =============================================================================
-- Safe, idempotent SQL migration reconciling schema mismatches between client
-- CreativesHubView / CreativeServicePackagesView and Supabase tables.
-- =============================================================================

-- 1. Ensure public.creatives has all columns expected by CreativesHubView & creativeService
ALTER TABLE IF EXISTS public.creatives
  ADD COLUMN IF NOT EXISTS title_block TEXT,
  ADD COLUMN IF NOT EXISTS audio_url TEXT,
  ADD COLUMN IF NOT EXISTS top_song_title TEXT,
  ADD COLUMN IF NOT EXISTS top_song_artist TEXT,
  ADD COLUMN IF NOT EXISTS top_song_url TEXT,
  ADD COLUMN IF NOT EXISTS live_update_ticker TEXT,
  ADD COLUMN IF NOT EXISTS broadcast_bulletin TEXT,
  ADD COLUMN IF NOT EXISTS turnaround_estimate TEXT,
  ADD COLUMN IF NOT EXISTS max_active_slots INTEGER DEFAULT 3,
  ADD COLUMN IF NOT EXISTS gallery_items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS portfolio_items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS blocked_dates JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pitch_templates JSONB DEFAULT '[]'::jsonb;

-- 2. Ensure public.creative_lookbook_feed exists and has extended metadata columns
CREATE TABLE IF NOT EXISTS public.creative_lookbook_feed (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  talent_id TEXT NOT NULL,
  asset_id TEXT,
  image_url TEXT NOT NULL,
  media_type TEXT DEFAULT 'image'::text,
  external_url TEXT,
  is_boosted BOOLEAN DEFAULT false,
  boost_expires_at TIMESTAMPTZ
);

ALTER TABLE IF EXISTS public.creative_lookbook_feed
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS creative_id TEXT,
  ADD COLUMN IF NOT EXISTS creative_name TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS description TEXT;

CREATE INDEX IF NOT EXISTS idx_creative_lookbook_feed_created
  ON public.creative_lookbook_feed (created_at DESC);

ALTER TABLE public.creative_lookbook_feed ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creative_lookbook_feed_public_read" ON public.creative_lookbook_feed;
CREATE POLICY "creative_lookbook_feed_public_read"
  ON public.creative_lookbook_feed
  FOR SELECT
  USING (true);

-- 3. Reconcile public.creative_contracts_v1 for strict band scoping, milestones & dry-hire rentals
ALTER TABLE IF EXISTS public.creative_contracts_v1
  ADD COLUMN IF NOT EXISTS band_id TEXT,
  ADD COLUMN IF NOT EXISTS client_id TEXT,
  ADD COLUMN IF NOT EXISTS payer_id TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS payout_funded_amount NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS use_milestones BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS milestones JSONB,
  ADD COLUMN IF NOT EXISTS service_tier TEXT,
  ADD COLUMN IF NOT EXISTS is_rental BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS rental_details JSONB,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_creative_contracts_band_created
  ON public.creative_contracts_v1 (band_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creative_contracts_client
  ON public.creative_contracts_v1 (client_id, created_at DESC);

-- 4. Idempotently ensure public.creative_service_packages & public.creative_package_orders exist
CREATE TABLE IF NOT EXISTS public.creative_service_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creative_id TEXT NOT NULL,
  owner_user_id UUID NOT NULL,
  creative_name TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 500 AND price_cents <= 2500000),
  turnaround_days INTEGER NOT NULL DEFAULT 5 CHECK (turnaround_days >= 1 AND turnaround_days <= 90),
  revisions_included INTEGER NOT NULL DEFAULT 2 CHECK (revisions_included >= 0 AND revisions_included <= 20),
  cover_image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_creative_packages_active_category
  ON public.creative_service_packages (is_active, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creative_packages_owner
  ON public.creative_service_packages (owner_user_id, created_at DESC);

ALTER TABLE public.creative_service_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creative_service_packages_select" ON public.creative_service_packages;
CREATE POLICY "creative_service_packages_select"
  ON public.creative_service_packages
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE OR auth.uid() = owner_user_id);

CREATE TABLE IF NOT EXISTS public.creative_package_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id UUID NOT NULL REFERENCES public.creative_service_packages(id) ON DELETE CASCADE,
  creative_id TEXT NOT NULL,
  creative_user_id UUID NOT NULL,
  buyer_user_id UUID NOT NULL,
  buyer_name TEXT,
  band_id TEXT,
  package_title TEXT NOT NULL,
  category TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 500),
  order_id TEXT NOT NULL UNIQUE,
  stripe_session_id TEXT,
  transfer_group TEXT,
  project_brief TEXT,
  delivery_url TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment', 'funded', 'delivered', 'completed', 'disputed', 'cancelled')),
  creative_confirmed_delivery_at TIMESTAMPTZ,
  buyer_confirmed_delivery_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE IF EXISTS public.creative_package_orders
  ADD COLUMN IF NOT EXISTS band_id TEXT;

CREATE INDEX IF NOT EXISTS idx_creative_package_orders_buyer
  ON public.creative_package_orders (buyer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creative_package_orders_creative
  ON public.creative_package_orders (creative_user_id, created_at DESC);

ALTER TABLE public.creative_package_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creative_package_orders_participant_select" ON public.creative_package_orders;
CREATE POLICY "creative_package_orders_participant_select"
  ON public.creative_package_orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = buyer_user_id OR auth.uid() = creative_user_id);
