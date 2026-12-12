-- ============================================================================
-- NEXUS CORE — PASS 4 PORTALS MULTI-CURRENCY & ZERO-DECIMAL RECONCILIATION
-- ============================================================================
-- Adds canonical ISO-4217 `currency` and ISO-3166 alpha-2 `country` support
-- to street_team_gigs, creative_service_packages, and creative_package_orders,
-- ensures minor-unit amount columns exist on legacy schemas, and relaxes
-- hardcoded USD-centric minor-unit CHECK constraints so zero-decimal currencies
-- (JPY, KRW, CLP, etc.) are supported cleanly without constraint errors.
-- ============================================================================

-- 1) public.street_team_gigs
DO $$
DECLARE
  con_name TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'street_team_gigs'
  ) THEN
    ALTER TABLE public.street_team_gigs
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS country TEXT,
      ADD COLUMN IF NOT EXISTS payout_amount_cents INTEGER;

    -- Relax legacy payout_amount_cents CHECK constraint for zero-decimal currencies
    FOR con_name IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'street_team_gigs'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%payout_amount_cents%'
    LOOP
      EXECUTE format('ALTER TABLE public.street_team_gigs DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;

    ALTER TABLE public.street_team_gigs
      ADD CONSTRAINT street_team_gigs_payout_amount_cents_check
      CHECK (payout_amount_cents IS NULL OR (payout_amount_cents >= 50 AND payout_amount_cents <= 50000000)) NOT VALID;
  END IF;
END $$;

-- 2) public.creative_service_packages
DO $$
DECLARE
  con_name TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'creative_service_packages'
  ) THEN
    ALTER TABLE public.creative_service_packages
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS price_cents INTEGER;

    -- Relax legacy price_cents CHECK constraint (was <= 2500000) for zero-decimal currencies
    FOR con_name IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'creative_service_packages'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%price_cents%'
    LOOP
      EXECUTE format('ALTER TABLE public.creative_service_packages DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;

    ALTER TABLE public.creative_service_packages
      ADD CONSTRAINT creative_service_packages_price_cents_check
      CHECK (price_cents IS NULL OR (price_cents >= 50 AND price_cents <= 50000000)) NOT VALID;
  END IF;
END $$;

-- 3) public.creative_package_orders
DO $$
DECLARE
  con_name TEXT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'creative_package_orders'
  ) THEN
    ALTER TABLE public.creative_package_orders
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS price_cents INTEGER;

    FOR con_name IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'creative_package_orders'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%price_cents%'
    LOOP
      EXECUTE format('ALTER TABLE public.creative_package_orders DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;

    ALTER TABLE public.creative_package_orders
      ADD CONSTRAINT creative_package_orders_price_cents_check
      CHECK (price_cents IS NULL OR (price_cents >= 50 AND price_cents <= 50000000)) NOT VALID;
  END IF;
END $$;
