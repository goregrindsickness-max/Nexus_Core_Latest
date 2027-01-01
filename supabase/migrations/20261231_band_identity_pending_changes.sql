-- Two-tier Band Identity Editing & Admin Approval
-- Instant-live fields (bio, hometown, formed_year, scene_category, booking_email, social links, logo/cover)
-- update public.bands directly for verified band owners.
-- High-risk identity fields (name/band_name, custom_slug/handle, owner_id/creator_id)
-- are queued in public.pending_band_identity_changes until approved by a verified admin.

CREATE TABLE IF NOT EXISTS public.pending_band_identity_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  band_id text NOT NULL,
  submitted_by uuid NOT NULL,
  proposed_changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text DEFAULT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid DEFAULT NULL,
  reviewed_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pending_band_identity_band_status
  ON public.pending_band_identity_changes (band_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pending_band_identity_status_created
  ON public.pending_band_identity_changes (status, created_at DESC);

ALTER TABLE public.pending_band_identity_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pending_band_identity_select_owner_or_admin
  ON public.pending_band_identity_changes;
DROP POLICY IF EXISTS pending_band_identity_select_owner
  ON public.pending_band_identity_changes;
CREATE POLICY pending_band_identity_select_owner
  ON public.pending_band_identity_changes
  FOR SELECT
  TO authenticated
  USING (
    submitted_by::text = auth.uid()::text
    OR EXISTS (
      SELECT 1
      FROM public.bands b
      WHERE b.id::text = pending_band_identity_changes.band_id
        AND (
          b.owner_id::text = auth.uid()::text
          OR b.creator_id::text = auth.uid()::text
          OR b.user_id::text = auth.uid()::text
        )
    )
  );

DROP POLICY IF EXISTS pending_band_identity_insert_owner
  ON public.pending_band_identity_changes;
CREATE POLICY pending_band_identity_insert_owner
  ON public.pending_band_identity_changes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by::text = auth.uid()::text
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND jsonb_typeof(proposed_changes) = 'object'
    AND EXISTS (
      SELECT 1
      FROM public.bands b
      WHERE b.id::text = pending_band_identity_changes.band_id
        AND (
          b.owner_id::text = auth.uid()::text
          OR b.creator_id::text = auth.uid()::text
          OR b.user_id::text = auth.uid()::text
        )
    )
  );

-- No authenticated UPDATE policy: approvals and rejections run strictly
-- via service_role inside admin-gated server routes (public.profiles has
-- neither is_admin nor role).
DROP POLICY IF EXISTS pending_band_identity_update_admin_only
  ON public.pending_band_identity_changes;
