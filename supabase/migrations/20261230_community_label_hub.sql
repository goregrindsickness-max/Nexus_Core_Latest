-- Idempotent migration: Community Label Hub (public.labels + public.bands.label_id)
-- Safe to re-run multiple times in Supabase SQL Editor.

-- 1. Ensure public.labels exists with full Community Label Hub schema.
CREATE TABLE IF NOT EXISTS public.labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid,
  name text,
  company_name text,
  label_name text,
  slug text,
  custom_slug text,
  handle text,
  logo_url text,
  avatar_url text,
  cover_url text,
  banner_url text,
  bio text,
  founded_year integer,
  location text,
  headquarters text,
  city text,
  state_province text,
  country text,
  contact_email text,
  website text,
  bandcamp text,
  instagram text,
  spotify text,
  genres text[] DEFAULT '{}'::text[],
  verification_status text NOT NULL DEFAULT 'community_archive',
  is_verified boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Add any missing columns on existing public.labels tables.
ALTER TABLE public.labels
  ADD COLUMN IF NOT EXISTS owner_id uuid,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS label_name text,
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS custom_slug text,
  ADD COLUMN IF NOT EXISTS handle text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS cover_url text,
  ADD COLUMN IF NOT EXISTS banner_url text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS founded_year integer,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS headquarters text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state_province text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS website text,
  ADD COLUMN IF NOT EXISTS bandcamp text,
  ADD COLUMN IF NOT EXISTS instagram text,
  ADD COLUMN IF NOT EXISTS spotify text,
  ADD COLUMN IF NOT EXISTS genres text[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'community_archive',
  ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 3. Backfill alias columns on existing rows so label_name/custom_slug/cover_url stay consistent.
UPDATE public.labels
SET
  label_name = coalesce(nullif(trim(label_name), ''), nullif(trim(company_name), ''), nullif(trim(name), '')),
  name = coalesce(nullif(trim(name), ''), nullif(trim(label_name), ''), nullif(trim(company_name), '')),
  company_name = coalesce(nullif(trim(company_name), ''), nullif(trim(label_name), ''), nullif(trim(name), '')),
  custom_slug = coalesce(nullif(trim(custom_slug), ''), nullif(trim(slug), '')),
  cover_url = coalesce(nullif(trim(cover_url), ''), nullif(trim(banner_url), '')),
  location = coalesce(nullif(trim(location), ''), nullif(trim(headquarters), ''))
WHERE
  label_name IS NULL
  OR name IS NULL
  OR company_name IS NULL
  OR custom_slug IS NULL
  OR cover_url IS NULL
  OR location IS NULL;

-- 4. Add nullable label_id foreign key on public.bands so bands link directly to public.labels.
ALTER TABLE public.bands
  ADD COLUMN IF NOT EXISTS label_id uuid REFERENCES public.labels(id) ON DELETE SET NULL;

-- 5. Indexes for fast roster lookups and slug/name resolution.
CREATE INDEX IF NOT EXISTS idx_bands_label_id
  ON public.bands (label_id);

CREATE INDEX IF NOT EXISTS idx_bands_record_label_lower
  ON public.bands (lower(coalesce(record_label, '')));

CREATE UNIQUE INDEX IF NOT EXISTS idx_labels_custom_slug_unique
  ON public.labels (lower(custom_slug))
  WHERE custom_slug IS NOT NULL AND length(trim(custom_slug)) > 0;

CREATE INDEX IF NOT EXISTS idx_labels_label_name_lower
  ON public.labels (lower(coalesce(label_name, name, '')));

-- 6. Ensure public read access so unclaimed/community label pages render for all visitors.
ALTER TABLE public.labels ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'labels'
      AND policyname = 'labels_public_select'
  ) THEN
    CREATE POLICY labels_public_select
      ON public.labels
      FOR SELECT
      USING (true);
  END IF;
END $$;

COMMENT ON COLUMN public.bands.label_id IS
  'Nullable foreign key referencing public.labels(id) for Community Label Hub roster linking.';
