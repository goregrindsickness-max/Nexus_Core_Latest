-- Idempotent schema migration: Global Locale Preferences & International Buyer Shipping Country
-- Adds persisted currency, distance unit, time format, timezone, and shipping_country
-- to public.profiles and default_currency / locale overrides to public.bands.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS distance_unit TEXT DEFAULT 'mi',
  ADD COLUMN IF NOT EXISTS time_format TEXT DEFAULT '12h',
  ADD COLUMN IF NOT EXISTS timezone TEXT,
  ADD COLUMN IF NOT EXISTS shipping_country TEXT DEFAULT 'US';

ALTER TABLE public.bands
  ADD COLUMN IF NOT EXISTS default_currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS distance_unit TEXT,
  ADD COLUMN IF NOT EXISTS time_format TEXT,
  ADD COLUMN IF NOT EXISTS timezone TEXT;
