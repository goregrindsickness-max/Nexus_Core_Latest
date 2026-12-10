-- ============================================================================
-- NEXUS CORE — BOX OFFICE, ANTI-SCALP QR RESALE, DOOR SCANNER & AFFILIATES
-- ============================================================================
-- 1. Extend public.shows with extreme-metal discovery, attraction grouping,
--    tokenized door scanner links, and promoter-controlled Share & Earn settings.
-- 2. Create public.show_tickets for native QR ticketing & anti-scalp resale.
-- 3. Create public.affiliate_referrals for fan/street-team Share & Earn tracking.
-- ============================================================================

-- 1) EXTEND public.shows
ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS tour_group_slug TEXT,
  ADD COLUMN IF NOT EXISTS genre TEXT DEFAULT 'Brutal Death Metal',
  ADD COLUMN IF NOT EXISTS door_scan_token TEXT,
  ADD COLUMN IF NOT EXISTS door_scan_token_rotated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS share_earn_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS share_earn_commission_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
  ADD COLUMN IF NOT EXISTS tickets_sold INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS checked_in_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS external_source TEXT,
  ADD COLUMN IF NOT EXISTS external_event_id TEXT,
  ADD COLUMN IF NOT EXISTS face_value_cents INTEGER;

CREATE INDEX IF NOT EXISTS idx_shows_tour_group_slug
  ON public.shows (tour_group_slug)
  WHERE tour_group_slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_genre_date
  ON public.shows (genre, date);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shows_external_source_event_id
  ON public.shows (external_source, external_event_id)
  WHERE external_source IS NOT NULL AND external_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_share_earn_enabled
  ON public.shows (share_earn_enabled, date)
  WHERE share_earn_enabled = TRUE;

-- 2) NATIVE SHOW TICKETS & ANTI-SCALP QR RESALE (public.show_tickets)
CREATE TABLE IF NOT EXISTS public.show_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id TEXT NOT NULL,
  order_id TEXT,
  owner_user_id UUID NOT NULL,
  original_buyer_id UUID,
  attendee_name TEXT,
  attendee_email TEXT,
  tier_name TEXT NOT NULL DEFAULT 'General Admission',
  face_value_cents INTEGER NOT NULL DEFAULT 0 CHECK (face_value_cents >= 0),
  resale_price_cents INTEGER CHECK (resale_price_cents IS NULL OR resale_price_cents > 0),
  status TEXT NOT NULL DEFAULT 'valid'
    CHECK (status IN ('valid', 'listed_for_resale', 'checked_in', 'transferred', 'refunded')),
  qr_secret TEXT NOT NULL UNIQUE,
  resale_listed_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  checked_in_by TEXT,
  show_title TEXT,
  show_date TEXT,
  venue_name TEXT,
  city TEXT,
  band_id TEXT,
  promoter_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_show_tickets_show_id
  ON public.show_tickets (show_id, status);

CREATE INDEX IF NOT EXISTS idx_show_tickets_owner_user_id
  ON public.show_tickets (owner_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_show_tickets_order_id
  ON public.show_tickets (order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_show_tickets_resale_active
  ON public.show_tickets (status, resale_listed_at DESC)
  WHERE status = 'listed_for_resale';

ALTER TABLE public.show_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "show_tickets_owner_select" ON public.show_tickets;
CREATE POLICY "show_tickets_owner_select"
  ON public.show_tickets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_user_id);

-- Public/authenticated resale browsing goes through server API so qr_secret is never leaked.
-- All ticket issuance, resale transfers, and door check-ins execute via service-role backend routes.

-- 3) PROMOTER-CONTROLLED SHARE & EARN AFFILIATE REFERRALS (public.affiliate_referrals)
CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id TEXT NOT NULL,
  referrer_user_id UUID,
  referrer_handle TEXT NOT NULL,
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  tickets_sold_count INTEGER NOT NULL DEFAULT 0 CHECK (tickets_sold_count >= 0),
  total_earned_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_earned_cents >= 0),
  commission_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
  last_click_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT affiliate_referrals_show_handle_unique UNIQUE (show_id, referrer_handle)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_referrer_user
  ON public.affiliate_referrals (referrer_user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_show
  ON public.affiliate_referrals (show_id);

ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "affiliate_referrals_owner_select" ON public.affiliate_referrals;
CREATE POLICY "affiliate_referrals_owner_select"
  ON public.affiliate_referrals
  FOR SELECT
  TO authenticated
  USING (auth.uid() = referrer_user_id);
