-- ============================================================================
-- NEXUS CORE — BLACK BOOK VENUE RESOLVER & 4-TIER CALENDAR SYNC COLUMNS
-- Safe, idempotent migration (run after Dec 10 egress reset)
-- ============================================================================

ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS calendar_source_url text,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'unclaimed';

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS venue_id text,
  ADD COLUMN IF NOT EXISTS external_event_key text,
  ADD COLUMN IF NOT EXISTS genre_bucket text DEFAULT 'extreme_metal';

CREATE INDEX IF NOT EXISTS idx_shows_venue_id
  ON public.shows (venue_id)
  WHERE venue_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_shows_external_event_key
  ON public.shows (external_event_key)
  WHERE external_event_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shows_genre_bucket_date
  ON public.shows (genre_bucket, date);
