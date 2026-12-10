-- ============================================================================
-- NEXUS CORE — STREET TEAM FLYER RUNS & PRODUCTIZED CREATIVE SERVICE PACKAGES
-- ============================================================================
-- 1. public.street_team_gigs: Funded flyer run gigs with 3-checkpoint
--    timestamped/geotagged photo proof and 48-hour auto-release protection.
-- 2. public.creative_service_packages: Fixed-scope creative packages published
--    by verified creatives (public.creatives).
-- 3. public.creative_package_orders: Tracks funded package orders & dual-party
--    file delivery confirmation releasing 92.23% net to the creative's Stripe.
-- ============================================================================

-- 1) STREET TEAM FLYER RUNS
CREATE TABLE IF NOT EXISTS public.street_team_gigs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_user_id UUID NOT NULL,
  poster_entity_type TEXT NOT NULL DEFAULT 'promoter'
    CHECK (poster_entity_type IN ('promoter', 'band', 'profile')),
  poster_entity_id TEXT,
  poster_name TEXT,
  show_id TEXT,
  title TEXT NOT NULL,
  city TEXT NOT NULL,
  state_province TEXT,
  target_zone TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  flyer_count INTEGER NOT NULL CHECK (flyer_count > 0 AND flyer_count <= 50000),
  payout_amount_cents INTEGER NOT NULL CHECK (payout_amount_cents >= 500),
  perks_description TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_funding'
    CHECK (status IN ('awaiting_funding', 'open', 'claimed', 'submitted', 'approved', 'disputed', 'cancelled')),
  order_id TEXT UNIQUE,
  stripe_session_id TEXT,
  transfer_group TEXT,
  runner_user_id UUID,
  runner_name TEXT,
  claimed_at TIMESTAMPTZ,
  checkpoints JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ,
  auto_approve_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  disputed_at TIMESTAMPTZ,
  dispute_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_street_team_gigs_status_city
  ON public.street_team_gigs (status, city);

CREATE INDEX IF NOT EXISTS idx_street_team_gigs_poster
  ON public.street_team_gigs (poster_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_street_team_gigs_runner
  ON public.street_team_gigs (runner_user_id, status);

CREATE INDEX IF NOT EXISTS idx_street_team_gigs_auto_approve
  ON public.street_team_gigs (status, auto_approve_at)
  WHERE status = 'submitted';

ALTER TABLE public.street_team_gigs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "street_team_gigs_read" ON public.street_team_gigs;
CREATE POLICY "street_team_gigs_read"
  ON public.street_team_gigs
  FOR SELECT
  TO authenticated
  USING (
    status = 'open'
    OR auth.uid() = poster_user_id
    OR auth.uid() = runner_user_id
  );

-- 2) PRODUCTIZED CREATIVE SERVICE PACKAGES
CREATE TABLE IF NOT EXISTS public.creative_service_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creative_id TEXT NOT NULL,
  owner_user_id UUID NOT NULL,
  creative_name TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL
    CHECK (category IN (
      'Logo Design',
      'Album Covers',
      'Merch Design',
      'Flyer Layout',
      'Lyric Videos',
      'Music Videos',
      'Mix / Master / Stems',
      'Social Promo'
    )),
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

CREATE INDEX IF NOT EXISTS idx_creative_packages_creative
  ON public.creative_service_packages (creative_id);

ALTER TABLE public.creative_service_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creative_service_packages_select" ON public.creative_service_packages;
CREATE POLICY "creative_service_packages_select"
  ON public.creative_service_packages
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE OR auth.uid() = owner_user_id);

-- 3) CREATIVE PACKAGE ORDERS (DUAL-CONFIRMATION DELIVERY & PAYOUT RELEASE)
CREATE TABLE IF NOT EXISTS public.creative_package_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  package_id UUID NOT NULL REFERENCES public.creative_service_packages(id) ON DELETE CASCADE,
  creative_id TEXT NOT NULL,
  creative_user_id UUID NOT NULL,
  buyer_user_id UUID NOT NULL,
  buyer_name TEXT,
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

CREATE INDEX IF NOT EXISTS idx_creative_package_orders_buyer
  ON public.creative_package_orders (buyer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creative_package_orders_creative
  ON public.creative_package_orders (creative_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_creative_package_orders_order_id
  ON public.creative_package_orders (order_id);

ALTER TABLE public.creative_package_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "creative_package_orders_participant_select" ON public.creative_package_orders;
CREATE POLICY "creative_package_orders_participant_select"
  ON public.creative_package_orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = buyer_user_id OR auth.uid() = creative_user_id);
