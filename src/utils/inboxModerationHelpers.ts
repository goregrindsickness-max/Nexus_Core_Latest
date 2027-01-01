/**
 * Shared Inbox Moderation & Profile Select Helpers
 *
 * Uses verified public.profiles columns (no non-existent `role_badge`) and
 * real Supabase moderation tables (`public.muted_conversations`, `public.hidden_conversations`).
 */

export const INBOX_PROFILE_SELECT_COLUMNS =
  'id, full_name, display_name, console_handle, avatar_url, account_type, active_workspace';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuidString(value: unknown): boolean {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Derives a human-readable role badge string from verified profile fields
 * without selecting the non-existent `role_badge` column.
 */
export function deriveProfileRoleLabel(profile: {
  active_workspace?: string | null;
  account_type?: string | null;
  role?: string | null;
} | null | undefined): string {
  if (!profile) return '';
  const ws = String(profile.active_workspace || '').trim().toLowerCase();
  if (ws === 'band') return 'Band';
  if (ws === 'promoter') return 'Promoter';
  if (ws === 'label') return 'Label';
  if (ws === 'creative') return 'Creative';
  if (ws === 'venue') return 'Venue';
  if (ws === 'fan' || ws === 'fan_only') return 'Fan';

  const acct = String(profile.account_type || profile.role || '').trim().toLowerCase();
  if (acct.includes('industry') || acct === 'pro') return 'Industry Pro';
  if (acct.includes('fan')) return 'Fan';
  return '';
}

export interface MutedConversationRow {
  thread_key: string;
  muted_until?: string | null;
}

export function isMuteEntryActive(
  row: { muted_until?: string | null } | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!row) return false;
  if (!row.muted_until) return true;
  const untilMs = Date.parse(row.muted_until);
  if (Number.isNaN(untilMs)) return true;
  return untilMs > nowMs;
}

export async function fetchMutedConversations(
  supabaseClient: any,
  userId: string
): Promise<Record<string, boolean>> {
  if (!supabaseClient || !isValidUuidString(userId)) return {};
  const { data, error } = await supabaseClient
    .from('muted_conversations')
    .select('thread_key, muted_until')
    .eq('user_id', userId);

  if (error || !Array.isArray(data)) return {};
  const nowMs = Date.now();
  const mutedMap: Record<string, boolean> = {};
  data.forEach((row: MutedConversationRow) => {
    const key = String(row?.thread_key || '').trim();
    if (key && isMuteEntryActive(row, nowMs)) {
      mutedMap[key] = true;
    }
  });
  return mutedMap;
}

export async function setConversationMuteState(
  supabaseClient: any,
  userId: string,
  threadKey: string,
  muted: boolean,
  mutedUntil: string | null = null
): Promise<{ error: any | null }> {
  const cleanKey = String(threadKey || '').trim();
  if (!supabaseClient || !isValidUuidString(userId) || !cleanKey) {
    return { error: null };
  }

  if (muted) {
    const { error } = await supabaseClient
      .from('muted_conversations')
      .upsert(
        {
          user_id: userId,
          thread_key: cleanKey,
          muted_until: mutedUntil,
        },
        { onConflict: 'user_id,thread_key' }
      );
    return { error: error || null };
  }

  const { error } = await supabaseClient
    .from('muted_conversations')
    .delete()
    .eq('user_id', userId)
    .eq('thread_key', cleanKey);
  return { error: error || null };
}

export async function fetchHiddenConversationIds(
  supabaseClient: any,
  userId: string
): Promise<{ ids: string[]; error: any | null }> {
  if (!supabaseClient || !isValidUuidString(userId)) {
    return { ids: [], error: null };
  }
  const { data, error } = await supabaseClient
    .from('hidden_conversations')
    .select('conversation_id')
    .eq('user_id', userId);

  if (error) return { ids: [], error };
  const ids = Array.isArray(data)
    ? data
        .map((row: any) => String(row?.conversation_id || '').trim())
        .filter(Boolean)
    : [];
  return { ids, error: null };
}

export async function unhideConversationRecord(
  supabaseClient: any,
  userId: string,
  conversationId: string
): Promise<{ error: any | null }> {
  const cleanId = String(conversationId || '').trim();
  if (!supabaseClient || !isValidUuidString(userId) || !cleanId) {
    return { error: null };
  }
  const { error } = await supabaseClient
    .from('hidden_conversations')
    .delete()
    .eq('user_id', userId)
    .eq('conversation_id', cleanId);
  return { error: error || null };
}

export type GatekeeperSetting = 'everyone' | 'artists_bands' | 'mutuals';

export type MessageRequestReason =
  | 'restricted'
  | 'gatekeeper_mutuals'
  | 'gatekeeper_artists_bands'
  | null;

export interface RequestCandidateConversation {
  contactId: string;
  recipientUserId?: string;
  isGroup?: boolean;
  isInternalWorkspace?: boolean;
  hasOutboundFromMe?: boolean;
  roleBadge?: string;
  workspaceType?: string;
  targetWorkspaceType?: string;
  bandId?: string | null;
  targetBandId?: string | null;
}

export interface RequestSenderProfileHint {
  active_workspace?: string | null;
  account_type?: string | null;
  role?: string | null;
  band_id?: string | null;
}

export interface MessageRequestEvaluationContext {
  gatekeeperSetting: GatekeeperSetting;
  restrictedContacts: Record<string, boolean>;
  acceptedRequests: Record<string, boolean>;
  followedUserIds?: Set<string>;
  artistOrBandUserIds?: Set<string>;
  senderProfile?: RequestSenderProfileHint | null;
}

function extractDirectContactUuid(contactId?: string | null, recipientUserId?: string | null): string {
  if (recipientUserId && String(recipientUserId).trim()) {
    return String(recipientUserId).trim();
  }
  const raw = String(contactId || '').trim();
  if (raw.startsWith('ws::')) {
    const parts = raw.split('::');
    if (parts.length >= 4 && parts[3]) return parts[3].trim();
  }
  return raw;
}

export function isSenderArtistOrBand(
  conv: RequestCandidateConversation,
  senderProfile?: RequestSenderProfileHint | null,
  artistOrBandUserIds?: Set<string>
): boolean {
  const directIdLower = extractDirectContactUuid(conv.contactId, conv.recipientUserId).toLowerCase();
  if (directIdLower && artistOrBandUserIds?.has(directIdLower)) {
    return true;
  }

  const wsTypes = [conv.targetWorkspaceType, conv.workspaceType, senderProfile?.active_workspace]
    .map((v) => String(v || '').trim().toLowerCase());
  if (wsTypes.includes('band') || wsTypes.includes('artist')) {
    return true;
  }

  if (conv.bandId || conv.targetBandId || senderProfile?.band_id) {
    return true;
  }

  const badge = String(conv.roleBadge || '').toUpperCase();
  if (badge.includes('BAND') || badge.includes('ARTIST')) {
    return true;
  }

  const acct = String(senderProfile?.account_type || senderProfile?.role || '').toLowerCase();
  if (acct.includes('band') || acct.includes('artist')) {
    return true;
  }

  return false;
}

/**
 * Determines whether a conversation should be routed to the Message Requests tab
 * instead of the main inbox.
 *
 * Rules:
 *  - Groups and internal cross-workspace threads never enter Requests.
 *  - Restricted senders ALWAYS route to Requests (deferring read receipts & alerts).
 *  - Accepted threads or threads where the current user already replied stay in main inbox.
 *  - Otherwise, `gatekeeper_setting` (`mutuals` or `artists_bands`) routes cold DMs to Requests.
 */
export function classifyConversationRequest(
  conv: RequestCandidateConversation,
  ctx: MessageRequestEvaluationContext
): { isRequest: boolean; reason: MessageRequestReason } {
  if (!conv?.contactId) {
    return { isRequest: false, reason: null };
  }
  if (conv.isGroup || conv.isInternalWorkspace || conv.contactId.startsWith('ws::')) {
    return { isRequest: false, reason: null };
  }

  const contactId = String(conv.contactId).trim();
  const directId = extractDirectContactUuid(contactId, conv.recipientUserId);
  const directIdLower = directId.toLowerCase();

  // 1. Restricted profiles always route into Requests (even if previously followed/replied)
  const isRestricted = Boolean(
    ctx.restrictedContacts?.[contactId] ||
      (directId && ctx.restrictedContacts?.[directId]) ||
      (directIdLower && ctx.restrictedContacts?.[directIdLower])
  );
  if (isRestricted) {
    return { isRequest: true, reason: 'restricted' };
  }

  // 2. Explicitly accepted requests or threads with an existing reply stay in the main inbox
  const isAccepted = Boolean(
    ctx.acceptedRequests?.[contactId] ||
      (directId && ctx.acceptedRequests?.[directId]) ||
      (directIdLower && ctx.acceptedRequests?.[directIdLower])
  );
  if (isAccepted || conv.hasOutboundFromMe) {
    return { isRequest: false, reason: null };
  }

  // 3. Gatekeeper policy for cold inbound DMs
  const gatekeeper = ctx.gatekeeperSetting || 'everyone';
  if (gatekeeper === 'everyone') {
    return { isRequest: false, reason: null };
  }

  const isFollowed = Boolean(directIdLower && ctx.followedUserIds?.has(directIdLower));
  if (isFollowed) {
    return { isRequest: false, reason: null };
  }

  if (gatekeeper === 'mutuals') {
    return { isRequest: true, reason: 'gatekeeper_mutuals' };
  }

  if (gatekeeper === 'artists_bands') {
    if (isSenderArtistOrBand(conv, ctx.senderProfile, ctx.artistOrBandUserIds)) {
      return { isRequest: false, reason: null };
    }
    return { isRequest: true, reason: 'gatekeeper_artists_bands' };
  }

  return { isRequest: false, reason: null };
}

export async function fetchFollowedUserIds(
  supabaseClient: any,
  userId: string
): Promise<Set<string>> {
  const followed = new Set<string>();
  if (!supabaseClient || !isValidUuidString(userId)) return followed;
  try {
    const { data, error } = await supabaseClient
      .from('follows')
      .select('followed_id')
      .eq('follower_id', userId);
    if (!error && Array.isArray(data)) {
      data.forEach((row: any) => {
        const fid = String(row?.followed_id || '').trim().toLowerCase();
        if (fid) followed.add(fid);
      });
    }
  } catch {
    // non-fatal follow lookup fallback
  }
  return followed;
}

const ACCEPTED_REQUESTS_STORAGE_PREFIX = 'nexus_inbox_accepted_requests_';

export function readAcceptedRequestThreads(userId?: string | null): Record<string, boolean> {
  if (typeof localStorage === 'undefined' || !userId) return {};
  try {
    const raw = localStorage.getItem(`${ACCEPTED_REQUESTS_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeAcceptedRequestThreads(
  userId: string | null | undefined,
  accepted: Record<string, boolean>
): void {
  if (typeof localStorage === 'undefined' || !userId) return;
  try {
    localStorage.setItem(`${ACCEPTED_REQUESTS_STORAGE_PREFIX}${userId}`, JSON.stringify(accepted));
  } catch {
    // ignore storage quota errors
  }
}

// ============================================================================
// Message-level Thread Pins (public.thread_pins)
// ============================================================================

export interface ThreadPinRecord {
  id?: string;
  thread_key: string;
  message_id: string;
  pinned_by: string;
  snippet: string;
  created_at: string;
}

/**
 * Computes a deterministic, participant-scoped canonical thread key shared by
 * both DM participants or all group members.
 *   - 1:1 DM: dm:<min_uuid>:<max_uuid>
 *   - Group:  grp_<id>
 *   - Internal same-user workspace handoff: ws:<user_uuid>:<contact_key>
 */
export function buildCanonicalThreadPinKey(
  contact: {
    contactId?: string | null;
    recipientUserId?: string | null;
    isGroup?: boolean;
    isInternalWorkspace?: boolean;
  } | null | undefined,
  currentUserId?: string | null
): string | null {
  if (!contact?.contactId) return null;
  const rawContactId = String(contact.contactId).trim();
  if (!rawContactId) return null;

  if (contact.isGroup || rawContactId.toLowerCase().startsWith('grp_')) {
    const cleanGroup = rawContactId.toLowerCase();
    return cleanGroup.startsWith('grp_') ? cleanGroup : `grp_${cleanGroup}`;
  }

  const meLower = String(currentUserId || '').trim().toLowerCase();
  if (!meLower) return null;

  if (contact.isInternalWorkspace || rawContactId.startsWith('ws::')) {
    return `ws:${meLower}:${rawContactId.toLowerCase()}`;
  }

  const peerId = extractDirectContactUuid(rawContactId, contact.recipientUserId).toLowerCase();
  if (!peerId) return null;

  const [first, second] = [meLower, peerId].sort();
  return `dm:${first}:${second}`;
}

/**
 * Derives a compact, human-readable snippet for the sticky pinned message banner
 * (e.g., load-in times, venue address, door split, audio/offer title, or attachment name).
 */
export function buildPinnedMessageSnippet(msg: {
  textContent?: string | null;
  audioCard?: { title?: string } | null;
  offerCard?: { title?: string; venue?: string } | null;
  attachment?: { name?: string } | null;
  mediaUrl?: string | null;
} | null | undefined): string {
  if (!msg) return 'Pinned message';
  const cleanText = String(msg.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanText) {
    return cleanText.length > 140 ? `${cleanText.slice(0, 137)}...` : cleanText;
  }
  if (msg.offerCard?.title) {
    const extra = msg.offerCard.venue ? ` · ${msg.offerCard.venue}` : '';
    return `${msg.offerCard.title}${extra}`.slice(0, 140);
  }
  if (msg.audioCard?.title) {
    return `Audio: ${msg.audioCard.title}`.slice(0, 140);
  }
  if (msg.attachment?.name) {
    return `File: ${msg.attachment.name}`.slice(0, 140);
  }
  if (msg.mediaUrl) {
    return 'Shared photo / flyer';
  }
  return 'Pinned message';
}

/**
 * Pure reducer that inserts or updates a pin at the front of the active pin list
 * (most recently pinned first, deduplicated by message_id).
 */
export function upsertThreadPinList(
  pins: ThreadPinRecord[],
  nextPin: ThreadPinRecord
): ThreadPinRecord[] {
  const cleanMsgId = String(nextPin.message_id || '').trim();
  if (!cleanMsgId) return pins;
  const filtered = (pins || []).filter((p) => String(p.message_id) !== cleanMsgId);
  return [nextPin, ...filtered];
}

/**
 * Pure reducer that removes a pin by message_id.
 */
export function removeThreadPinFromList(
  pins: ThreadPinRecord[],
  messageId: string
): ThreadPinRecord[] {
  const cleanMsgId = String(messageId || '').trim();
  if (!cleanMsgId) return pins;
  return (pins || []).filter((p) => String(p.message_id) !== cleanMsgId);
}

export async function fetchThreadPins(
  supabaseClient: any,
  threadKey: string | null
): Promise<{ pins: ThreadPinRecord[]; error: any | null }> {
  const cleanKey = String(threadKey || '').trim();
  if (!supabaseClient || !cleanKey) {
    return { pins: [], error: null };
  }
  const { data, error } = await supabaseClient
    .from('thread_pins')
    .select('id, thread_key, message_id, pinned_by, snippet, created_at')
    .eq('thread_key', cleanKey)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) {
    return { pins: [], error };
  }
  const pins: ThreadPinRecord[] = Array.isArray(data)
    ? data
        .filter((row: any) => row && row.message_id)
        .map((row: any) => ({
          id: row.id ? String(row.id) : undefined,
          thread_key: String(row.thread_key || cleanKey),
          message_id: String(row.message_id),
          pinned_by: String(row.pinned_by || ''),
          snippet: String(row.snippet || 'Pinned message'),
          created_at: String(row.created_at || new Date().toISOString()),
        }))
    : [];
  return { pins, error: null };
}

export async function pinThreadMessage(
  supabaseClient: any,
  params: {
    threadKey: string;
    messageId: string;
    pinnedBy: string;
    snippet: string;
  }
): Promise<{ pin: ThreadPinRecord | null; error: any | null }> {
  const cleanKey = String(params.threadKey || '').trim();
  const cleanMsgId = String(params.messageId || '').trim();
  const cleanUserId = String(params.pinnedBy || '').trim();
  const cleanSnippet = String(params.snippet || 'Pinned message').slice(0, 160);

  if (!supabaseClient || !cleanKey || !cleanMsgId || !isValidUuidString(cleanUserId)) {
    return { pin: null, error: null };
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabaseClient
    .from('thread_pins')
    .upsert(
      {
        thread_key: cleanKey,
        message_id: cleanMsgId,
        pinned_by: cleanUserId,
        snippet: cleanSnippet,
        created_at: nowIso,
      },
      { onConflict: 'thread_key,message_id' }
    )
    .select('id, thread_key, message_id, pinned_by, snippet, created_at')
    .maybeSingle();

  if (error) {
    return { pin: null, error };
  }

  const pin: ThreadPinRecord = data
    ? {
        id: data.id ? String(data.id) : undefined,
        thread_key: String(data.thread_key || cleanKey),
        message_id: String(data.message_id || cleanMsgId),
        pinned_by: String(data.pinned_by || cleanUserId),
        snippet: String(data.snippet || cleanSnippet),
        created_at: String(data.created_at || nowIso),
      }
    : {
        thread_key: cleanKey,
        message_id: cleanMsgId,
        pinned_by: cleanUserId,
        snippet: cleanSnippet,
        created_at: nowIso,
      };

  return { pin, error: null };
}

export async function unpinThreadMessage(
  supabaseClient: any,
  threadKey: string,
  messageId: string
): Promise<{ error: any | null }> {
  const cleanKey = String(threadKey || '').trim();
  const cleanMsgId = String(messageId || '').trim();
  if (!supabaseClient || !cleanKey || !cleanMsgId) {
    return { error: null };
  }
  const { error } = await supabaseClient
    .from('thread_pins')
    .delete()
    .eq('thread_key', cleanKey)
    .eq('message_id', cleanMsgId);

  return { error: error || null };
}


