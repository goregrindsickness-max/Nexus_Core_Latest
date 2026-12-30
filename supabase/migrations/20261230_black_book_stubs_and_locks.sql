-- ============================================================================
-- Migration: Black Book Community Show Seed Stubs & Claim-Lock Permissions
-- Safe, idempotent ALTER TABLE ... ADD COLUMN IF NOT EXISTS
-- ============================================================================

ALTER TABLE IF EXISTS public.venues
  ADD COLUMN IF NOT EXISTS metal_friendly BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS needs_enrichment BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS locked_by TEXT,
  ADD COLUMN IF NOT EXISTS claimed_by TEXT,
  ADD COLUMN IF NOT EXISTS claim_status TEXT DEFAULT 'unclaimed';

CREATE INDEX IF NOT EXISTS idx_venues_is_locked
  ON public.venues (is_locked)
  WHERE is_locked = true;

CREATE INDEX IF NOT EXISTS idx_venues_claim_status
  ON public.venues (claim_status);

CREATE INDEX IF NOT EXISTS idx_venues_needs_enrichment
  ON public.venues (needs_enrichment)
  WHERE needs_enrichment = true;

CREATE INDEX IF NOT EXISTS idx_venues_normalized_lookup
  ON public.venues ((LOWER(TRIM(name))), (LOWER(TRIM(city))), (LOWER(TRIM(COALESCE(state_province, country, '')))));
