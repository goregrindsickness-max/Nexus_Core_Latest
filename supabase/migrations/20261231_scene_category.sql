-- Migration: 20261231_scene_category.sql
-- Purpose: Add optional primary scene_category to profiles, bands, and labels
--          for scene-scoped social feeds and multi-genre separation.
-- Notes:
--   * Idempotent: safe to re-run (uses IF NOT EXISTS).
--   * Existing genre_tags and micro_genres columns remain untouched.
--   * Backfill ONLY populates rows where scene_category IS NULL so explicit
--     user/band/label choices are never overwritten.

-- 1. Add nullable scene_category columns
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS scene_category text DEFAULT NULL;

ALTER TABLE public.bands
  ADD COLUMN IF NOT EXISTS scene_category text DEFAULT NULL;

ALTER TABLE public.labels
  ADD COLUMN IF NOT EXISTS scene_category text DEFAULT NULL;

-- 2. Lightweight partial btree indexes for fast scene-scoped queries
CREATE INDEX IF NOT EXISTS idx_profiles_scene_category
  ON public.profiles (scene_category)
  WHERE scene_category IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bands_scene_category
  ON public.bands (scene_category)
  WHERE scene_category IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_labels_scene_category
  ON public.labels (scene_category)
  WHERE scene_category IS NOT NULL;

-- 3. Safe backfill for existing metal / extreme metal rows (ONLY where scene_category IS NULL)
--    Inspects existing genre columns dynamically so this migration works cleanly
--    regardless of whether a deployment uses micro_genres, genre_tags, or genre.
DO $$
DECLARE
  v_extreme_pattern CONSTANT text := '(brutal death|death metal|black metal|grindcore|goregrind|pornogrind|slam|deathcore|war metal|mincecore|cybergrind|crustgrind|technical death|melodic death|old school death|osdm|blackened|powerviolence|noisecore|funeral doom|sludge)';
  v_metal_pattern   CONSTANT text := '(metal|thrash|doom|heavy metal|speed metal|stoner|prog metal|groove metal|nwobhm|hard rock|metalcore|djent)';
BEGIN
  -- Backfill public.bands where scene_category IS NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bands' AND column_name = 'micro_genres'
  ) THEN
    UPDATE public.bands
    SET scene_category = CASE
      WHEN COALESCE(micro_genres::text, '') ~* v_extreme_pattern THEN 'extreme_metal'
      WHEN COALESCE(micro_genres::text, '') ~* v_metal_pattern THEN 'metal'
      ELSE scene_category
    END
    WHERE scene_category IS NULL
      AND micro_genres IS NOT NULL;
  END IF;

  -- Backfill public.profiles where scene_category IS NULL (checks genre_tags & micro_genres)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'micro_genres'
  ) THEN
    UPDATE public.profiles
    SET scene_category = CASE
      WHEN COALESCE(micro_genres::text, '') ~* v_extreme_pattern THEN 'extreme_metal'
      WHEN COALESCE(micro_genres::text, '') ~* v_metal_pattern THEN 'metal'
      ELSE scene_category
    END
    WHERE scene_category IS NULL
      AND micro_genres IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'genre_tags'
  ) THEN
    UPDATE public.profiles
    SET scene_category = CASE
      WHEN COALESCE(genre_tags::text, '') ~* v_extreme_pattern THEN 'extreme_metal'
      WHEN COALESCE(genre_tags::text, '') ~* v_metal_pattern THEN 'metal'
      ELSE scene_category
    END
    WHERE scene_category IS NULL
      AND genre_tags IS NOT NULL;
  END IF;

  -- Backfill public.labels where scene_category IS NULL
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'labels' AND column_name = 'micro_genres'
  ) THEN
    UPDATE public.labels
    SET scene_category = CASE
      WHEN COALESCE(micro_genres::text, '') ~* v_extreme_pattern THEN 'extreme_metal'
      WHEN COALESCE(micro_genres::text, '') ~* v_metal_pattern THEN 'metal'
      ELSE scene_category
    END
    WHERE scene_category IS NULL
      AND micro_genres IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'labels' AND column_name = 'genre_tags'
  ) THEN
    UPDATE public.labels
    SET scene_category = CASE
      WHEN COALESCE(genre_tags::text, '') ~* v_extreme_pattern THEN 'extreme_metal'
      WHEN COALESCE(genre_tags::text, '') ~* v_metal_pattern THEN 'metal'
      ELSE scene_category
    END
    WHERE scene_category IS NULL
      AND genre_tags IS NOT NULL;
  END IF;
END $$;
