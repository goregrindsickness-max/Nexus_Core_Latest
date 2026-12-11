-- Idempotent schema alignment for buyer identity, orders, and personal shipping addresses
-- Ensures public.orders has buyer_id, total_cents, and shipping_address,
-- and public.profiles has personal shipping columns strictly isolated from label/business addresses.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS buyer_id UUID,
  ADD COLUMN IF NOT EXISTS total_cents INTEGER,
  ADD COLUMN IF NOT EXISTS shipping_address JSONB;

UPDATE public.orders
SET total_cents = amount_cents
WHERE total_cents IS NULL AND amount_cents IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_buyer_id ON public.orders (buyer_id, created_at DESC);

DROP POLICY IF EXISTS "Users read own orders" ON public.orders;
CREATE POLICY "Users read own orders"
  ON public.orders
  FOR SELECT TO authenticated
  USING (
    user_id::text = auth.uid()::text
    OR buyer_id = auth.uid()
  );

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS shipping_street TEXT,
  ADD COLUMN IF NOT EXISTS shipping_city TEXT,
  ADD COLUMN IF NOT EXISTS shipping_state TEXT,
  ADD COLUMN IF NOT EXISTS shipping_zip TEXT;
