-- Idempotent migration: Persistent transactional email dispatch logs & idempotency keys
-- Safe to re-run multiple times in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.email_dispatch_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  short_id text,
  template_type text NOT NULL,
  endpoint text NOT NULL,
  recipient_email text NOT NULL,
  sender_email text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL CHECK (status IN ('SUCCESS', 'SIMULATED', 'FAILED', 'SKIPPED')),
  resend_message_id text,
  idempotency_key text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_dispatch_logs_idempotency
  ON public.email_dispatch_logs (idempotency_key)
  WHERE idempotency_key IS NOT NULL AND length(trim(idempotency_key)) > 0;

CREATE INDEX IF NOT EXISTS idx_email_dispatch_logs_created_at
  ON public.email_dispatch_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_dispatch_logs_recipient
  ON public.email_dispatch_logs (lower(recipient_email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_dispatch_logs_template
  ON public.email_dispatch_logs (template_type, status, created_at DESC);

ALTER TABLE public.email_dispatch_logs ENABLE ROW LEVEL SECURITY;

-- Restrict direct client access; backend server writes & reads via service role key.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_dispatch_logs'
      AND policyname = 'email_dispatch_logs_service_only'
  ) THEN
    CREATE POLICY email_dispatch_logs_service_only
      ON public.email_dispatch_logs
      FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');
  END IF;
END $$;

COMMENT ON TABLE public.email_dispatch_logs IS
  'Persistent audit trail and idempotency ledger for transactional Resend email dispatches.';
