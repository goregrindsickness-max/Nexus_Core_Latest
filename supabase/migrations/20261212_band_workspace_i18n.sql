-- Band Workspace Internationalization (Pass 3)
-- Idempotently adds per-show currency, VAT/GST tax-inclusive flag, venue timezone,
-- and per-record currency columns across sales, inventory, cash drawer, and expenses.

DO $$
BEGIN
  IF to_regclass('public.shows') IS NOT NULL THEN
    ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS currency text;
    ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS settlement_currency text;
    ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS tax_rate numeric;
    ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS tax_inclusive boolean DEFAULT false;
    ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS timezone text;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.sales') IS NOT NULL THEN
    ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS currency text;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.inventory') IS NOT NULL THEN
    ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS currency text;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.cash_drawer_transactions') IS NOT NULL THEN
    ALTER TABLE public.cash_drawer_transactions ADD COLUMN IF NOT EXISTS currency text;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.expenses') IS NOT NULL THEN
    ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS currency text;
  END IF;
END $$;
