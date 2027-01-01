-- ============================================================================
-- NEXUS INBOX HARDENING MIGRATION — BATCH 3 (MESSAGE-LEVEL THREAD PINS)
-- ============================================================================
-- Idempotent migration for execution in Supabase SQL Editor.
-- Covers:
--   1. public.thread_pins table for pinned messages per DM or group thread
--   2. Participant-scoped helper function public.is_thread_pin_participant(text)
--   3. Authenticated RLS policies (SELECT / INSERT / UPDATE / DELETE) scoped
--      to active thread participants with ::text casts matching existing schema
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.thread_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_key TEXT NOT NULL,
  message_id TEXT NOT NULL,
  pinned_by UUID NOT NULL,
  snippet TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT thread_pins_thread_key_message_id_key UNIQUE (thread_key, message_id)
);

CREATE INDEX IF NOT EXISTS idx_thread_pins_thread_key_created
  ON public.thread_pins (thread_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_thread_pins_pinned_by
  ON public.thread_pins (pinned_by);

-- Participant verification helper so authenticated users can only view, pin,
-- or unpin messages inside threads they actively participate in.
CREATE OR REPLACE FUNCTION public.is_thread_pin_participant(
  p_thread_key TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := lower(trim(COALESCE(auth.uid()::text, '')));
  v_key TEXT := lower(trim(COALESCE(p_thread_key, '')));
  v_pair TEXT;
  v_part_a TEXT;
  v_part_b TEXT;
  v_group_id TEXT;
BEGIN
  IF length(v_uid) = 0 OR length(v_key) = 0 THEN
    RETURN false;
  END IF;

  -- 1. 1:1 DM canonical keys: dm:<uuid_a>:<uuid_b> or dm:<uuid_a>_<uuid_b>
  IF v_key LIKE 'dm:%' THEN
    v_pair := substr(v_key, 4);
    IF position(':' IN v_pair) > 0 THEN
      v_part_a := split_part(v_pair, ':', 1);
      v_part_b := split_part(v_pair, ':', 2);
    ELSIF position('_' IN v_pair) > 0 THEN
      v_part_a := split_part(v_pair, '_', 1);
      v_part_b := split_part(v_pair, '_', 2);
    ELSE
      RETURN false;
    END IF;
    RETURN (v_uid = v_part_a OR v_uid = v_part_b);
  END IF;

  -- 2. Internal same-user cross-workspace thread keys: ws:<owner_uuid>:...
  IF v_key LIKE 'ws:%' THEN
    RETURN split_part(v_key, ':', 2) = v_uid;
  END IF;

  -- 3. Group thread keys: grp_<id> or grp:<id>
  IF v_key LIKE 'grp_%' OR v_key LIKE 'grp:%' THEN
    v_group_id := CASE
      WHEN v_key LIKE 'grp:%' THEN substr(v_key, 5)
      ELSE v_key
    END;
    IF length(v_group_id) = 0 THEN
      RETURN false;
    END IF;
    IF to_regclass('public.nexus_chats') IS NULL THEN
      RETURN false;
    END IF;
    RETURN EXISTS (
      SELECT 1
      FROM public.nexus_chats c
      WHERE (
        lower(COALESCE(c.sender_id::text, '')) = v_uid
        OR lower(COALESCE(c.receiver_id::text, '')) = v_uid
        OR lower(COALESCE(c.recipient_id::text, '')) = v_uid
      )
      AND (
        lower(COALESCE(c.message, '')) LIKE '%' || v_group_id || '%'
        OR lower(COALESCE(c.content, '')) LIKE '%' || v_group_id || '%'
      )
    );
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.is_thread_pin_participant(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_thread_pin_participant(TEXT) TO authenticated;

ALTER TABLE public.thread_pins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "thread_pins_participant_select" ON public.thread_pins;
CREATE POLICY "thread_pins_participant_select"
  ON public.thread_pins
  FOR SELECT
  TO authenticated
  USING (
    auth.uid()::text = pinned_by::text
    OR public.is_thread_pin_participant(thread_key)
  );

DROP POLICY IF EXISTS "thread_pins_participant_insert" ON public.thread_pins;
CREATE POLICY "thread_pins_participant_insert"
  ON public.thread_pins
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid()::text = pinned_by::text
    AND public.is_thread_pin_participant(thread_key)
  );

DROP POLICY IF EXISTS "thread_pins_participant_update" ON public.thread_pins;
CREATE POLICY "thread_pins_participant_update"
  ON public.thread_pins
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid()::text = pinned_by::text
    OR public.is_thread_pin_participant(thread_key)
  )
  WITH CHECK (
    auth.uid()::text = pinned_by::text
    AND public.is_thread_pin_participant(thread_key)
  );

DROP POLICY IF EXISTS "thread_pins_participant_delete" ON public.thread_pins;
CREATE POLICY "thread_pins_participant_delete"
  ON public.thread_pins
  FOR DELETE
  TO authenticated
  USING (
    auth.uid()::text = pinned_by::text
    OR public.is_thread_pin_participant(thread_key)
  );
