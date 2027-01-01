-- ============================================================================
-- NEXUS INBOX HARDENING MIGRATION — BATCH 1
-- ============================================================================
-- Idempotent migration for execution in Supabase SQL Editor.
-- Covers:
--   1. public.muted_conversations table with owner-only RLS
--   2. Bidirectional block check helper + tightened nexus_chats_sender_insert RLS
--   3. Tightened nexus_chats_participant_update RLS + immutable column guard
--      trigger so recipients can only toggle is_read and cannot tamper with
--      message body, participants, or timestamps
--   4. Partial unread indexes accelerating mark_thread_as_read (including grp_%)
-- ============================================================================

-- 1. public.muted_conversations (per-user thread mute state)
CREATE TABLE IF NOT EXISTS public.muted_conversations (
  user_id UUID NOT NULL,
  thread_key TEXT NOT NULL,
  muted_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, thread_key)
);

CREATE INDEX IF NOT EXISTS idx_muted_conversations_user_id
  ON public.muted_conversations (user_id);

CREATE INDEX IF NOT EXISTS idx_muted_conversations_thread_key
  ON public.muted_conversations (thread_key);

ALTER TABLE public.muted_conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "muted_conversations_owner_select" ON public.muted_conversations;
CREATE POLICY "muted_conversations_owner_select"
  ON public.muted_conversations
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = user_id::text);

DROP POLICY IF EXISTS "muted_conversations_owner_insert" ON public.muted_conversations;
CREATE POLICY "muted_conversations_owner_insert"
  ON public.muted_conversations
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = user_id::text);

DROP POLICY IF EXISTS "muted_conversations_owner_update" ON public.muted_conversations;
CREATE POLICY "muted_conversations_owner_update"
  ON public.muted_conversations
  FOR UPDATE
  TO authenticated
  USING (auth.uid()::text = user_id::text)
  WITH CHECK (auth.uid()::text = user_id::text);

DROP POLICY IF EXISTS "muted_conversations_owner_delete" ON public.muted_conversations;
CREATE POLICY "muted_conversations_owner_delete"
  ON public.muted_conversations
  FOR DELETE
  TO authenticated
  USING (auth.uid()::text = user_id::text);

-- 2. Bidirectional block enforcement on nexus_chats INSERT
-- Because public.blocks SELECT RLS is owner-only (blocker_id = auth.uid()),
-- a SECURITY DEFINER helper restricted to pairs involving auth.uid() lets
-- nexus_chats_sender_insert reject inserts blocked in either direction without
-- exposing arbitrary third-party block relationships.
CREATE OR REPLACE FUNCTION public.is_chat_pair_blocked(
  p_user_a TEXT,
  p_user_b TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid TEXT := auth.uid()::text;
  v_a TEXT := trim(COALESCE(p_user_a, ''));
  v_b TEXT := trim(COALESCE(p_user_b, ''));
BEGIN
  IF length(v_a) = 0 OR length(v_b) = 0 OR v_a = v_b THEN
    RETURN false;
  END IF;

  -- Prevent authenticated clients from probing block relationships of unrelated users
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_a AND v_auth_uid <> v_b THEN
    RETURN false;
  END IF;

  IF to_regclass('public.blocks') IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.blocks b
    WHERE (b.blocker_id::text = v_a AND b.blocked_id::text = v_b)
       OR (b.blocker_id::text = v_b AND b.blocked_id::text = v_a)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_chat_pair_blocked(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_chat_pair_blocked(TEXT, TEXT) TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.nexus_chats') IS NOT NULL THEN
    DROP POLICY IF EXISTS "nexus_chats_sender_insert" ON public.nexus_chats;
    CREATE POLICY "nexus_chats_sender_insert"
      ON public.nexus_chats
      FOR INSERT
      TO authenticated
      WITH CHECK (
        auth.uid()::text = sender_id::text
        AND (receiver_id IS NOT NULL OR recipient_id IS NOT NULL)
        AND NOT public.is_chat_pair_blocked(sender_id::text, COALESCE(receiver_id::text, recipient_id::text))
        AND NOT public.is_chat_pair_blocked(sender_id::text, COALESCE(recipient_id::text, receiver_id::text))
      );
  END IF;
END $$;

-- 3. Tighten nexus_chats_participant_update RLS + column immutability guard
-- Recipients may only mark incoming rows as read (is_read) and may never mutate
-- message, content, sender_id, receiver_id, recipient_id, or created_at.
CREATE OR REPLACE FUNCTION public.enforce_nexus_chats_update_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid TEXT := auth.uid()::text;
BEGIN
  -- Service-role / SQL admin updates have auth.uid() IS NULL and bypass client restriction
  IF v_auth_uid IS NULL THEN
    RETURN NEW;
  END IF;

  -- Immutable identity & audit columns for all authenticated clients
  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.receiver_id IS DISTINCT FROM OLD.receiver_id
     OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Forbidden: immutable chat columns cannot be modified';
  END IF;

  -- Recipients (non-senders) can only toggle is_read and cannot modify message/content
  IF v_auth_uid <> COALESCE(OLD.sender_id::text, '') THEN
    IF NEW.message IS DISTINCT FROM OLD.message
       OR NEW.content IS DISTINCT FROM OLD.content THEN
      RAISE EXCEPTION 'Forbidden: recipients may only update read state on incoming messages';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.nexus_chats') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_enforce_nexus_chats_update_guard ON public.nexus_chats;
    CREATE TRIGGER trg_enforce_nexus_chats_update_guard
      BEFORE UPDATE ON public.nexus_chats
      FOR EACH ROW
      EXECUTE FUNCTION public.enforce_nexus_chats_update_guard();

    DROP POLICY IF EXISTS "nexus_chats_participant_update" ON public.nexus_chats;
    CREATE POLICY "nexus_chats_participant_update"
      ON public.nexus_chats
      FOR UPDATE
      TO authenticated
      USING (
        auth.uid()::text = sender_id::text
        OR auth.uid()::text = receiver_id::text
        OR auth.uid()::text = recipient_id::text
      )
      WITH CHECK (
        auth.uid()::text = sender_id::text
        OR (
          (auth.uid()::text = receiver_id::text OR auth.uid()::text = recipient_id::text)
          AND auth.uid()::text <> COALESCE(sender_id::text, '')
        )
      );
  END IF;
END $$;

-- 4. Partial unread indexes accelerating mark_thread_as_read (1:1 & grp_% threads)
CREATE INDEX IF NOT EXISTS idx_nexus_chats_unread_receiver_created
  ON public.nexus_chats (receiver_id, sender_id, created_at DESC)
  WHERE is_read IS NOT TRUE;

CREATE INDEX IF NOT EXISTS idx_nexus_chats_unread_recipient_created
  ON public.nexus_chats (recipient_id, sender_id, created_at DESC)
  WHERE is_read IS NOT TRUE;
