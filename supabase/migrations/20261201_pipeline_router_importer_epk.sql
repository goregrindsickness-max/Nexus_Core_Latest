-- ============================================================================
-- Migration: 5-Stage Pipeline, Constrained Tour Router, Smart Importer & EPK
-- Safe, idempotent ALTER TABLE ... ADD COLUMN IF NOT EXISTS statements
-- ============================================================================

-- 1. public.shows — Advancing checkpoints, Show Radar, & Offer Handoff
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS show_date DATE;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS band_id UUID;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS tour_id TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS source_offer_id TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS load_in_time TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS curfew_time TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS doors_time TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS set_time TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS tables_provided BOOLEAN DEFAULT false;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS shore_power BOOLEAN DEFAULT false;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS wifi_network TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS wifi_password TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS emergency_medical_info TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS promoter_contact TEXT;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false;
ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_shows_show_date ON public.shows (show_date);
CREATE INDEX IF NOT EXISTS idx_shows_status_date ON public.shows (status, date);
CREATE INDEX IF NOT EXISTS idx_shows_source_offer_id ON public.shows (source_offer_id);

-- 2. public.booking_offers — Side-by-side counter history, linked show, & advancing fields
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS show_date DATE;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS venue_id UUID;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS show_id UUID;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS tour_package_id TEXT;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS counter_history JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS renegotiation_notes TEXT;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS last_action_by TEXT;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS tables_provided BOOLEAN;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS shore_power BOOLEAN;
ALTER TABLE public.booking_offers ADD COLUMN IF NOT EXISTS wifi_network TEXT;

CREATE INDEX IF NOT EXISTS idx_booking_offers_status ON public.booking_offers (status);
CREATE INDEX IF NOT EXISTS idx_booking_offers_band_id ON public.booking_offers (band_id);

-- 3. public.tour_packages — Constraint-based router config & leg validation metadata
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS tour_shape TEXT DEFAULT 'circle';
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS start_city TEXT;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS fly_out_city TEXT;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS ideal_min_miles INTEGER DEFAULT 250;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS ideal_max_miles INTEGER DEFAULT 310;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS ceiling_miles INTEGER DEFAULT 400;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS off_day_policy TEXT DEFAULT 'max_1_per_week';
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS must_visit_cities JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.tour_packages ADD COLUMN IF NOT EXISTS route_config JSONB DEFAULT '{}'::jsonb;

-- 4. public.bands — Structured Tech & Hospitality Rider JSON + EPK metadata
ALTER TABLE public.bands ADD COLUMN IF NOT EXISTS tech_rider_json JSONB;
ALTER TABLE public.bands ADD COLUMN IF NOT EXISTS tech_rider_url TEXT;

-- 5. public.itineraries — Day-of-show schedule & advancing checkpoints
ALTER TABLE public.itineraries ADD COLUMN IF NOT EXISTS show_id UUID;
ALTER TABLE public.itineraries ADD COLUMN IF NOT EXISTS time TEXT;
ALTER TABLE public.itineraries ADD COLUMN IF NOT EXISTS activity TEXT;
ALTER TABLE public.itineraries ADD COLUMN IF NOT EXISTS notes TEXT;
CREATE INDEX IF NOT EXISTS idx_itineraries_show_id ON public.itineraries (show_id);
