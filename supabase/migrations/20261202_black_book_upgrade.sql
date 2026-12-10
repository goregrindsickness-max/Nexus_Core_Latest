-- ============================================================================
-- Migration: Black Book Schema & Discovery Upgrade
-- Safe, idempotent ALTER TABLE ... ADD COLUMN IF NOT EXISTS & CREATE TABLE
-- ============================================================================

-- 1. public.venues — Full Black Book metadata, geolocation, standby, blacklist & soft delete
ALTER TABLE IF EXISTS public.venues
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS full_address TEXT,
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS booking_email TEXT,
  ADD COLUMN IF NOT EXISTS talent_buyer TEXT,
  ADD COLUMN IF NOT EXISTS sound_specs TEXT,
  ADD COLUMN IF NOT EXISTS load_in_notes TEXT,
  ADD COLUMN IF NOT EXISTS place_type TEXT DEFAULT 'venue',
  ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'MusicBrainz',
  ADD COLUMN IF NOT EXISTS lat NUMERIC,
  ADD COLUMN IF NOT EXISTS lng NUMERIC,
  ADD COLUMN IF NOT EXISTS is_standby_open BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS standby_notes TEXT,
  ADD COLUMN IF NOT EXISTS is_blacklisted BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS blacklist_reason TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS updated_by TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()),
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_venues_deleted_at ON public.venues (deleted_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_venues_place_type ON public.venues (place_type);
CREATE INDEX IF NOT EXISTS idx_venues_standby_open ON public.venues (is_standby_open) WHERE is_standby_open = true;
CREATE INDEX IF NOT EXISTS idx_venues_blacklisted ON public.venues (is_blacklisted) WHERE is_blacklisted = true;
CREATE INDEX IF NOT EXISTS idx_venues_city_lower ON public.venues ((LOWER(city)));
CREATE INDEX IF NOT EXISTS idx_venues_name_lower ON public.venues ((LOWER(name)));

-- 2. public.routing_beacons_v1 — Persist radius_miles and contact_local
ALTER TABLE IF EXISTS public.routing_beacons_v1
  ADD COLUMN IF NOT EXISTS radius_miles INTEGER DEFAULT 50,
  ADD COLUMN IF NOT EXISTS contact_local TEXT;

-- 3. public.venue_crew_roster — House tech, FOH, monitor & stagehand roster
CREATE TABLE IF NOT EXISTS public.venue_crew_roster (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id TEXT NOT NULL,
  venue_name TEXT NOT NULL,
  user_id UUID,
  crew_name TEXT NOT NULL,
  role TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  day_rate NUMERIC,
  availability_notes TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_venue_crew_roster_venue_id ON public.venue_crew_roster (venue_id);

ALTER TABLE public.venue_crew_roster ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'venue_crew_roster' AND policyname = 'Public read venue crew roster'
  ) THEN
    CREATE POLICY "Public read venue crew roster"
      ON public.venue_crew_roster
      FOR SELECT
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'venue_crew_roster' AND policyname = 'Authenticated insert venue crew roster'
  ) THEN
    CREATE POLICY "Authenticated insert venue crew roster"
      ON public.venue_crew_roster
      FOR INSERT
      WITH CHECK (auth.uid() IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'venue_crew_roster' AND policyname = 'Owner update venue crew roster'
  ) THEN
    CREATE POLICY "Owner update venue crew roster"
      ON public.venue_crew_roster
      FOR UPDATE
      USING (auth.uid() = user_id OR user_id IS NULL);
  END IF;
END $$;
