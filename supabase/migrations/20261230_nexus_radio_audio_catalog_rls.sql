-- Idempotent migration: Nexus Radio & Band Audio Vault metadata + public read RLS grants
-- Safe to run multiple times.

BEGIN;

-- 1. Extend public.music_tracks with optional catalog linkage & metadata columns
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'music_tracks'
  ) THEN
    ALTER TABLE public.music_tracks ADD COLUMN IF NOT EXISTS release_id TEXT;
    ALTER TABLE public.music_tracks ADD COLUMN IF NOT EXISTS album TEXT;
    ALTER TABLE public.music_tracks ADD COLUMN IF NOT EXISTS cover_url TEXT;
    ALTER TABLE public.music_tracks ADD COLUMN IF NOT EXISTS band_name TEXT;
    ALTER TABLE public.music_tracks ADD COLUMN IF NOT EXISTS genre TEXT;

    CREATE INDEX IF NOT EXISTS idx_music_tracks_band_release
      ON public.music_tracks (band_id, release_id);
  END IF;
END $$;

-- 2. Ensure public / anon SELECT grants & read RLS policies exist for discovery tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['music_tracks', 'nexus_tracks', 'nexus_shop_items'] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon, authenticated;', tbl);
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

      -- Idempotent public SELECT policy
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = tbl
          AND policyname = 'Public read access for ' || tbl
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (true);',
          'Public read access for ' || tbl,
          tbl
        );
      END IF;
    END IF;
  END LOOP;

  -- Authenticated band/owner write policies on music_tracks (if missing)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'music_tracks'
  ) THEN
    EXECUTE 'GRANT INSERT, UPDATE, DELETE ON TABLE public.music_tracks TO authenticated;';

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'music_tracks'
        AND policyname = 'Authenticated insert music_tracks'
    ) THEN
      CREATE POLICY "Authenticated insert music_tracks"
        ON public.music_tracks
        FOR INSERT
        TO authenticated
        WITH CHECK (
          owner_id IS NULL
          OR owner_id = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.bands b
            WHERE b.id::text = music_tracks.band_id::text
              AND (b.user_id::text = auth.uid()::text OR b.owner_id::text = auth.uid()::text)
          )
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'music_tracks'
        AND policyname = 'Authenticated manage own music_tracks'
    ) THEN
      CREATE POLICY "Authenticated manage own music_tracks"
        ON public.music_tracks
        FOR UPDATE
        TO authenticated
        USING (
          owner_id = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.bands b
            WHERE b.id::text = music_tracks.band_id::text
              AND (b.user_id::text = auth.uid()::text OR b.owner_id::text = auth.uid()::text)
          )
        )
        WITH CHECK (
          owner_id = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.bands b
            WHERE b.id::text = music_tracks.band_id::text
              AND (b.user_id::text = auth.uid()::text OR b.owner_id::text = auth.uid()::text)
          )
        );
    END IF;
  END IF;
END $$;

COMMIT;
