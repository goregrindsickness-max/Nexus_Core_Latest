-- =============================================================================
-- Migration: Unify Main Shop ("One Roof, Two Lanes") & Profile Closet
-- =============================================================================
-- Adds complete listing, location, fulfillment, multi-photo, and sold-state
-- columns to public.user_marketplace_items, ensures shop tables/indexes exist,
-- and supports two-sided Buyer + Seller delivery/pickup confirmation.
-- =============================================================================

-- 1. Upgrade public.user_marketplace_items (Profile Closet + Scene Exchange Lane)
ALTER TABLE public.user_marketplace_items
  ADD COLUMN IF NOT EXISTS subcategory TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state_province TEXT,
  ADD COLUMN IF NOT EXISTS allow_local_pickup BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_offers BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS seller_name TEXT,
  ADD COLUMN IF NOT EXISTS seller_role TEXT DEFAULT 'fan',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS buyer_id TEXT,
  ADD COLUMN IF NOT EXISTS order_id TEXT,
  ADD COLUMN IF NOT EXISTS sold_at TIMESTAMPTZ;

-- Backfill status and images for any legacy rows
UPDATE public.user_marketplace_items
SET status = CASE WHEN is_sold = true THEN 'sold' ELSE 'active' END
WHERE status IS NULL OR status = '';

UPDATE public.user_marketplace_items
SET images = jsonb_build_array(image_url)
WHERE image_url IS NOT NULL
  AND image_url <> ''
  AND (images IS NULL OR jsonb_array_length(images) = 0);

UPDATE public.user_marketplace_items
SET allow_local_pickup = true
WHERE lower(coalesce(shipping_scope, '')) LIKE '%local%';

-- Indexes for fast Shop Scene Exchange lane & Profile Closet queries
CREATE INDEX IF NOT EXISTS idx_user_marketplace_active_created
  ON public.user_marketplace_items (status, is_sold, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_marketplace_seller_created
  ON public.user_marketplace_items (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_marketplace_city_state
  ON public.user_marketplace_items (lower(city), lower(state_province))
  WHERE status = 'active' AND is_sold = false;

CREATE INDEX IF NOT EXISTS idx_user_marketplace_subcategory
  ON public.user_marketplace_items (subcategory)
  WHERE status = 'active' AND is_sold = false;

-- 2. Ensure two-sided confirmation columns exist on public.payout_ledger_entries
ALTER TABLE public.payout_ledger_entries
  ADD COLUMN IF NOT EXISTS buyer_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recipient_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS unlocks_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS shipping_credit_cents INTEGER NOT NULL DEFAULT 0;

-- 3. Ensure shop_merch & nexus_shop_items indexes exist when tables are present
DO $$
BEGIN
  IF to_regclass('public.shop_merch') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_shop_merch_created ON public.shop_merch (created_at DESC)';
  END IF;
  IF to_regclass('public.nexus_shop_items') IS NOT NULL THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_nexus_shop_items_created ON public.nexus_shop_items (created_at DESC)';
  END IF;
END $$;
