-- Idempotent migration: Add first-class Split release metadata & proportional payout routing
-- Safe to re-run multiple times in Supabase SQL Editor.

-- 1. Add split_shares (JSONB array of { band_id, band_name, share_percent, is_primary, is_external })
--    and collaborator_band_ids (indexed UUID[] for fast cross-band discography queries) to public.releases.
ALTER TABLE public.releases
  ADD COLUMN IF NOT EXISTS split_shares jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS collaborator_band_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

-- 2. Ensure split_shares is always a JSON array.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'releases_split_shares_is_array'
      AND conrelid = 'public.releases'::regclass
  ) THEN
    ALTER TABLE public.releases
      ADD CONSTRAINT releases_split_shares_is_array
      CHECK (jsonb_typeof(split_shares) = 'array');
  END IF;
END $$;

-- 3. Indexes for fast participating-band lookups (public band discographies & payout views).
CREATE INDEX IF NOT EXISTS idx_releases_collaborator_band_ids
  ON public.releases USING gin (collaborator_band_ids);

CREATE INDEX IF NOT EXISTS idx_releases_split_shares
  ON public.releases USING gin (split_shares);

CREATE INDEX IF NOT EXISTS idx_releases_type_lower
  ON public.releases (lower(coalesce(type, '')));

-- 4. Backfill any existing split releases whose metadata may have been stored inside formats->'split_shares'
--    or ensure primary band_id is recorded when type is 'Split' and split_shares is still empty.
UPDATE public.releases r
SET
  split_shares = CASE
    WHEN jsonb_typeof(r.formats -> 'split_shares') = 'array'
      AND jsonb_array_length(r.formats -> 'split_shares') > 0
      THEN r.formats -> 'split_shares'
    WHEN lower(coalesce(r.type, '')) = 'split'
      AND r.band_id IS NOT NULL
      THEN jsonb_build_array(
        jsonb_build_object(
          'band_id', r.band_id::text,
          'band_name', coalesce(nullif(trim(r.band), ''), 'Primary Artist'),
          'share_percent', 100,
          'is_primary', true,
          'is_external', false
        )
      )
    ELSE r.split_shares
  END
WHERE
  jsonb_array_length(coalesce(r.split_shares, '[]'::jsonb)) = 0
  AND (
    (jsonb_typeof(r.formats -> 'split_shares') = 'array' AND jsonb_array_length(r.formats -> 'split_shares') > 0)
    OR (lower(coalesce(r.type, '')) = 'split' AND r.band_id IS NOT NULL)
  );

-- 5. Sync collaborator_band_ids from valid UUID band_ids inside split_shares.
UPDATE public.releases r
SET collaborator_band_ids = COALESCE(
  (
    SELECT array_agg(DISTINCT (elem ->> 'band_id')::uuid)
    FROM jsonb_array_elements(r.split_shares) AS elem
    WHERE elem ? 'band_id'
      AND (elem ->> 'band_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  '{}'::uuid[]
)
WHERE jsonb_array_length(coalesce(r.split_shares, '[]'::jsonb)) > 0
  AND (
    coalesce(array_length(r.collaborator_band_ids, 1), 0) = 0
    OR r.collaborator_band_ids IS NULL
  );

-- 6. Read-only proportional payout view for digital sales and future stream payouts.
--    Falls back to 100% for the primary band_id when split_shares is empty.
CREATE OR REPLACE VIEW public.release_payout_splits AS
SELECT
  r.id AS release_id,
  r.title AS release_title,
  coalesce(nullif(trim(r.type), ''), 'Album') AS release_type,
  CASE
    WHEN (elem ->> 'band_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (elem ->> 'band_id')::uuid
    ELSE NULL
  END AS band_id,
  coalesce(nullif(trim(elem ->> 'band_name'), ''), nullif(trim(r.band), ''), 'Artist') AS band_name,
  coalesce((elem ->> 'share_percent')::numeric(6,2), 0)::numeric(6,2) AS share_percent,
  coalesce((elem ->> 'is_primary')::boolean, false) AS is_primary,
  coalesce((elem ->> 'is_external')::boolean, false) AS is_external
FROM public.releases r,
LATERAL jsonb_array_elements(r.split_shares) AS elem
WHERE jsonb_array_length(coalesce(r.split_shares, '[]'::jsonb)) > 0

UNION ALL

SELECT
  r.id AS release_id,
  r.title AS release_title,
  coalesce(nullif(trim(r.type), ''), 'Album') AS release_type,
  r.band_id,
  coalesce(nullif(trim(r.band), ''), 'Artist') AS band_name,
  100.00::numeric(6,2) AS share_percent,
  true AS is_primary,
  false AS is_external
FROM public.releases r
WHERE jsonb_array_length(coalesce(r.split_shares, '[]'::jsonb)) = 0
  AND r.band_id IS NOT NULL;

COMMENT ON COLUMN public.releases.split_shares IS
  'JSONB array of { band_id, band_name, share_percent, is_primary, is_external } for equal/custom Split release payouts.';
COMMENT ON COLUMN public.releases.collaborator_band_ids IS
  'GIN-indexed array of participating platform band UUIDs so Split releases appear across every linked band discography.';
COMMENT ON VIEW public.release_payout_splits IS
  'Normalized per-band payout percentages (defaults to 100% primary band when split_shares is empty) for digital sales and stream payouts.';
