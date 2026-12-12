-- Idempotent reconciliation migration for public.shows form persistence fields
-- Safe to run repeatedly on live Postgres / Supabase databases.

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS creator_id UUID,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS tour_id TEXT,
  ADD COLUMN IF NOT EXISTS source_offer_id TEXT,
  ADD COLUMN IF NOT EXISTS venue_id TEXT,
  ADD COLUMN IF NOT EXISTS show_name TEXT,
  ADD COLUMN IF NOT EXISTS show_date TEXT,
  ADD COLUMN IF NOT EXISTS headliner TEXT,
  ADD COLUMN IF NOT EXISTS venue TEXT,
  ADD COLUMN IF NOT EXISTS venue_name TEXT,
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS publication_status TEXT DEFAULT 'embargoed_private',
  ADD COLUMN IF NOT EXISTS price TEXT,
  ADD COLUMN IF NOT EXISTS presale_price TEXT,
  ADD COLUMN IF NOT EXISTS day_of_show_price TEXT,
  ADD COLUMN IF NOT EXISTS ticket_url TEXT,
  ADD COLUMN IF NOT EXISTS external_ticket_url TEXT,
  ADD COLUMN IF NOT EXISTS settlement_currency TEXT DEFAULT 'USD ($)',
  ADD COLUMN IF NOT EXISTS stage_name TEXT,
  ADD COLUMN IF NOT EXISTS time_slot TEXT DEFAULT 'all-day',
  ADD COLUMN IF NOT EXISTS audio_production_requirements TEXT,
  ADD COLUMN IF NOT EXISTS stage_backline_requirements TEXT,
  ADD COLUMN IF NOT EXISTS guest_list JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS support_lineup JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_time_24h BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_community_submitted BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS genre TEXT,
  ADD COLUMN IF NOT EXISTS tour_group_slug TEXT,
  ADD COLUMN IF NOT EXISTS share_earn_enabled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS share_earn_commission_pct NUMERIC DEFAULT 5,
  ADD COLUMN IF NOT EXISTS venue_capacity INTEGER,
  ADD COLUMN IF NOT EXISTS capacity INTEGER,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_managed_client_booking BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS tm_commission_rate NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS executive_contact_info TEXT,
  ADD COLUMN IF NOT EXISTS management_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_shows_band_id ON public.shows (band_id);
CREATE INDEX IF NOT EXISTS idx_shows_is_published ON public.shows (is_published);
CREATE INDEX IF NOT EXISTS idx_shows_tour_group_slug ON public.shows (tour_group_slug);
