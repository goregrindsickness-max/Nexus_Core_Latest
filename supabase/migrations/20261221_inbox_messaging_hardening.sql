-- ============================================================================
-- NEXUS INBOX / MESSENGER HARDENING MIGRATION (BATCHES 1–3)
-- ============================================================================
-- Idempotent migration for execution in Supabase SQL Editor.
-- Covers:
--   1. Relational columns, performance indexes & realtime DELETE replica
--      identity on public.nexus_chats
--   2. Strict participant-only RLS policies on public.nexus_chats
--   3. Missing Inbox preference columns on public.profiles
--   4. Moderation / privacy tables: blocks, restricted_profiles,
--      hidden_conversations, message_reports (with owner-scoped RLS)
--   5. Auth-verified RPCs: mark_thread_as_read (1:1 + grp_* group threads) &
--      mark_all_chats_and_notifications_read
-- ============================================================================

-- 1. Ensure relational messaging columns & indexes exist on public.nexus_chats
ALTER TABLE IF EXISTS public.nexus_chats
  ADD COLUMN IF NOT EXISTS sender_id TEXT,
  ADD COLUMN IF NOT EXISTS receiver_id TEXT,
  ADD COLUMN IF NOT EXISTS recipient_id TEXT,
  ADD COLUMN IF NOT EXISTS message TEXT,
  ADD COLUMN IF NOT EXISTS content TEXT,
  ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_nexus_chats_sender_created
  ON public.nexus_chats (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nexus_chats_receiver_created
  ON public.nexus_chats (receiver_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nexus_chats_recipient_created
  ON public.nexus_chats (recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nexus_chats_receiver_unread
  ON public.nexus_chats (receiver_id)
  WHERE is_read = false;

CREATE INDEX IF NOT EXISTS idx_nexus_chats_recipient_unread
  ON public.nexus_chats (recipient_id)
  WHERE COALESCE(is_read, false) = false;

-- Ensure realtime DELETE events carry participant columns & nexus_chats is published
ALTER TABLE IF EXISTS public.nexus_chats REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF to_regclass('public.nexus_chats') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'nexus_chats'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.nexus_chats;
  END IF;
END $$;

-- 2. Replace permissive nexus_chats policies with strict participant-only RLS
ALTER TABLE IF EXISTS public.nexus_chats ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.nexus_chats') IS NOT NULL THEN
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'nexus_chats'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.nexus_chats', pol.policyname);
    END LOOP;
  END IF;
END $$;

CREATE POLICY "nexus_chats_participant_select"
  ON public.nexus_chats
  FOR SELECT
  TO authenticated
  USING (
    auth.uid()::text = sender_id::text
    OR auth.uid()::text = receiver_id::text
    OR auth.uid()::text = recipient_id::text
  );

CREATE POLICY "nexus_chats_sender_insert"
  ON public.nexus_chats
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid()::text = sender_id::text
    AND (receiver_id IS NOT NULL OR recipient_id IS NOT NULL)
  );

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
    OR auth.uid()::text = receiver_id::text
    OR auth.uid()::text = recipient_id::text
  );

CREATE POLICY "nexus_chats_sender_delete"
  ON public.nexus_chats
  FOR DELETE
  TO authenticated
  USING (auth.uid()::text = sender_id::text);

-- 3. Add missing Inbox preference columns on public.profiles
ALTER TABLE IF EXISTS public.profiles
  ADD COLUMN IF NOT EXISTS show_active_status BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS read_receipts_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS gatekeeper_setting TEXT NOT NULL DEFAULT 'everyone',
  ADD COLUMN IF NOT EXISTS sound_effects_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_download_media BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS autoplay_audio BOOLEAN NOT NULL DEFAULT false;

-- 4. Privacy & moderation tables with strict owner-scoped RLS

-- 4a. public.blocks
CREATE TABLE IF NOT EXISTS public.blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL,
  blocked_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT blocks_unique_pair UNIQUE (blocker_id, blocked_id),
  CONSTRAINT blocks_no_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_blocks_blocker_id ON public.blocks (blocker_id);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked_id ON public.blocks (blocked_id);

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "blocks_owner_select" ON public.blocks;
CREATE POLICY "blocks_owner_select"
  ON public.blocks FOR SELECT TO authenticated
  USING (auth.uid() = blocker_id);

DROP POLICY IF EXISTS "blocks_owner_insert" ON public.blocks;
CREATE POLICY "blocks_owner_insert"
  ON public.blocks FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = blocker_id);

DROP POLICY IF EXISTS "blocks_owner_update" ON public.blocks;
CREATE POLICY "blocks_owner_update"
  ON public.blocks FOR UPDATE TO authenticated
  USING (auth.uid() = blocker_id)
  WITH CHECK (auth.uid() = blocker_id);

DROP POLICY IF EXISTS "blocks_owner_delete" ON public.blocks;
CREATE POLICY "blocks_owner_delete"
  ON public.blocks FOR DELETE TO authenticated
  USING (auth.uid() = blocker_id);

-- 4b. public.restricted_profiles
CREATE TABLE IF NOT EXISTS public.restricted_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restricting_id UUID NOT NULL,
  restricted_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT restricted_profiles_unique_pair UNIQUE (restricting_id, restricted_id),
  CONSTRAINT restricted_profiles_no_self CHECK (restricting_id <> restricted_id)
);

CREATE INDEX IF NOT EXISTS idx_restricted_profiles_restricting
  ON public.restricted_profiles (restricting_id);

ALTER TABLE public.restricted_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "restricted_profiles_owner_select" ON public.restricted_profiles;
CREATE POLICY "restricted_profiles_owner_select"
  ON public.restricted_profiles FOR SELECT TO authenticated
  USING (auth.uid() = restricting_id);

DROP POLICY IF EXISTS "restricted_profiles_owner_insert" ON public.restricted_profiles;
CREATE POLICY "restricted_profiles_owner_insert"
  ON public.restricted_profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = restricting_id);

DROP POLICY IF EXISTS "restricted_profiles_owner_update" ON public.restricted_profiles;
CREATE POLICY "restricted_profiles_owner_update"
  ON public.restricted_profiles FOR UPDATE TO authenticated
  USING (auth.uid() = restricting_id)
  WITH CHECK (auth.uid() = restricting_id);

DROP POLICY IF EXISTS "restricted_profiles_owner_delete" ON public.restricted_profiles;
CREATE POLICY "restricted_profiles_owner_delete"
  ON public.restricted_profiles FOR DELETE TO authenticated
  USING (auth.uid() = restricting_id);

-- 4c. public.hidden_conversations
CREATE TABLE IF NOT EXISTS public.hidden_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  conversation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hidden_conversations_unique_pair UNIQUE (user_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_hidden_conversations_user
  ON public.hidden_conversations (user_id);

ALTER TABLE public.hidden_conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hidden_conversations_owner_select" ON public.hidden_conversations;
CREATE POLICY "hidden_conversations_owner_select"
  ON public.hidden_conversations FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "hidden_conversations_owner_insert" ON public.hidden_conversations;
CREATE POLICY "hidden_conversations_owner_insert"
  ON public.hidden_conversations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "hidden_conversations_owner_update" ON public.hidden_conversations;
CREATE POLICY "hidden_conversations_owner_update"
  ON public.hidden_conversations FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "hidden_conversations_owner_delete" ON public.hidden_conversations;
CREATE POLICY "hidden_conversations_owner_delete"
  ON public.hidden_conversations FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- 4d. public.message_reports
CREATE TABLE IF NOT EXISTS public.message_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL,
  reported_user_id TEXT,
  message_id TEXT,
  conversation_id TEXT,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_message_reports_reporter
  ON public.message_reports (reporter_id, created_at DESC);

ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reports_reporter_select" ON public.message_reports;
CREATE POLICY "message_reports_reporter_select"
  ON public.message_reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id);

DROP POLICY IF EXISTS "message_reports_reporter_insert" ON public.message_reports;
CREATE POLICY "message_reports_reporter_insert"
  ON public.message_reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

-- 5. Auth-verified Read Receipt RPCs
-- Strictly enforces auth.uid() so callers can never mark another user's inbox read.

CREATE OR REPLACE FUNCTION public.mark_thread_as_read(
  p_chat_id TEXT,
  p_profile_id TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid TEXT := auth.uid()::text;
  v_chat_id TEXT := trim(COALESCE(p_chat_id, ''));
BEGIN
  IF v_auth_uid IS NULL OR length(v_chat_id) = 0 THEN
    RETURN false;
  END IF;

  -- Reject mismatched profile spoofing
  IF p_profile_id IS NOT NULL AND length(trim(p_profile_id)) > 0 AND trim(p_profile_id) <> v_auth_uid THEN
    RAISE EXCEPTION 'Forbidden: caller does not match target profile';
  END IF;

  IF v_chat_id LIKE 'grp_%' THEN
    UPDATE public.nexus_chats
    SET is_read = true
    WHERE (receiver_id::text = v_auth_uid OR recipient_id::text = v_auth_uid)
      AND COALESCE(is_read, false) = false
      AND (
        message ILIKE '%"groupId":"' || v_chat_id || '"%'
        OR content ILIKE '%"groupId":"' || v_chat_id || '"%'
      );
  ELSE
    UPDATE public.nexus_chats
    SET is_read = true
    WHERE sender_id::text = v_chat_id
      AND (receiver_id::text = v_auth_uid OR recipient_id::text = v_auth_uid)
      AND COALESCE(is_read, false) = false;

    IF to_regclass('public.nexus_notifications') IS NOT NULL THEN
      UPDATE public.nexus_notifications
      SET is_read = true
      WHERE user_id::text = v_auth_uid
        AND actor_id::text = v_chat_id
        AND COALESCE(is_read, false) = false;
    END IF;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_thread_as_read(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_thread_as_read(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_all_chats_and_notifications_read(
  p_profile_id TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_auth_uid TEXT := auth.uid()::text;
BEGIN
  IF v_auth_uid IS NULL THEN
    RETURN false;
  END IF;

  -- Reject mismatched profile spoofing
  IF p_profile_id IS NOT NULL AND length(trim(p_profile_id)) > 0 AND trim(p_profile_id) <> v_auth_uid THEN
    RAISE EXCEPTION 'Forbidden: caller does not match target profile';
  END IF;

  UPDATE public.nexus_chats
  SET is_read = true
  WHERE (receiver_id::text = v_auth_uid OR recipient_id::text = v_auth_uid)
    AND COALESCE(is_read, false) = false;

  IF to_regclass('public.nexus_notifications') IS NOT NULL THEN
    UPDATE public.nexus_notifications
    SET is_read = true
    WHERE user_id::text = v_auth_uid
      AND COALESCE(is_read, false) = false;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_all_chats_and_notifications_read(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_all_chats_and_notifications_read(TEXT) TO authenticated;
