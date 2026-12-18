export interface GroupMember {
  id: string;
  name: string;
  avatarUrl?: string;
  handle?: string;
  role?: string;
  email?: string;
}

export type GroupSystemAction = 'created' | 'renamed' | 'members_added' | 'member_left';

export interface ReplyReference {
  msgId: string;
  senderName: string;
  excerpt: string;
}

export interface AudioCardPayload {
  id: string;
  kind: 'demo' | 'voice';
  title: string;
  artist?: string;
  durationSec: number;
  audioUrl?: string;
  peaks?: number[];
}

export interface OfferCardPayload {
  id: string;
  type: 'tour_offer' | 'show_share' | 'offer_response';
  targetOfferId?: string;
  title: string;
  venue?: string;
  city?: string;
  date?: string;
  guarantee?: string;
  terms?: string;
  showId?: string;
  status?: 'pending' | 'accepted' | 'countered';
  respondedBy?: string;
}

export type InboxWorkspaceType = 'band' | 'personal' | 'industry_pro' | 'promoter';
export type InboxThreadType = 'booking' | 'promoter' | 'offer' | 'personal';

export interface InboxWorkspaceScope {
  workspaceType: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  scopeKey: string;
}

export interface FileAttachmentPayload {
  url: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface ReactionUpdatePayload {
  targetMsgId: string;
  emoji: string;
  action: 'add' | 'remove';
  userId: string;
}

export interface GroupEnvelope {
  v: 1;
  groupId: string;
  groupName: string;
  members: GroupMember[];
  msgId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  mediaUrl?: string;
  attachment?: FileAttachmentPayload;
  systemAction?: GroupSystemAction;
  replyTo?: ReplyReference;
  audioCard?: AudioCardPayload;
  offerCard?: OfferCardPayload;
  reactionUpdate?: ReactionUpdatePayload;
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  threadType?: InboxThreadType;
}

export interface MediaEnvelope {
  v: 1;
  text: string;
  mediaUrl?: string;
  attachment?: FileAttachmentPayload;
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  threadType?: InboxThreadType;
  senderName?: string;
  senderAvatar?: string;
}

export interface RichMessageEnvelope {
  v: 1;
  msgId?: string;
  text: string;
  mediaUrl?: string;
  attachment?: FileAttachmentPayload;
  replyTo?: ReplyReference;
  audioCard?: AudioCardPayload;
  offerCard?: OfferCardPayload;
  reactionUpdate?: ReactionUpdatePayload;
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  threadType?: InboxThreadType;
  senderName?: string;
  senderAvatar?: string;
}

export interface ParsedChatPayload {
  text: string;
  mediaUrl?: string;
  attachment?: FileAttachmentPayload;
  group?: GroupEnvelope;
  replyTo?: ReplyReference;
  audioCard?: AudioCardPayload;
  offerCard?: OfferCardPayload;
  reactionUpdate?: ReactionUpdatePayload;
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  threadType?: InboxThreadType;
  senderName?: string;
  senderAvatar?: string;
  isSystemEvent: boolean;
}

export interface InboxConversation {
  contactId: string;
  email?: string;
  profileName: string;
  handle?: string;
  avatarUrl?: string;
  lastMessage: string;
  lastSenderName?: string;
  timestamp: string;
  isRead: boolean;
  unreadCount?: number;
  unread?: number;
  roleBadge?: string;
  isMuted?: boolean;
  isPinned?: boolean;
  isBlocked?: boolean;
  isRestricted?: boolean;
  isArchived?: boolean;
  nickname?: string;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  members?: GroupMember[];
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  promoterId?: string | null;
  threadType?: InboxThreadType;
}

export const GROUP_PREFIX = '[[NX_GROUP_V1]]';
export const MEDIA_PREFIX = '[[NX_MEDIA_V1]]';
export const RICH_PREFIX = '[[NX_RICH_V1]]';

export function buildInboxScopeKey(
  portalRole?: string | null,
  activeBandId?: string | null,
  userId?: string | null,
  scopeOverride?: 'personal' | 'promoter' | null,
  promoterId?: string | null
): InboxWorkspaceScope {
  const normalizedRole = String(portalRole || '').toLowerCase().trim();
  const cleanBandId = activeBandId ? String(activeBandId).trim() : '';
  const cleanUserId = userId ? String(userId).trim().toLowerCase() : 'default';
  const cleanPromoterId = promoterId ? String(promoterId).trim() : '';

  if (scopeOverride === 'promoter') {
    const resolvedPromoterKey = (cleanPromoterId || cleanUserId).toLowerCase();
    return {
      workspaceType: 'promoter',
      bandId: null,
      promoterId: cleanPromoterId || (userId ? String(userId).trim() : null),
      scopeKey: `promoter:${resolvedPromoterKey}`,
    };
  }

  if (normalizedRole === 'band' && cleanBandId) {
    return {
      workspaceType: 'band',
      bandId: cleanBandId,
      promoterId: null,
      scopeKey: `band:${cleanBandId.toLowerCase()}`,
    };
  }

  const workspaceType: InboxWorkspaceType =
    normalizedRole === 'industry_pro' ||
    normalizedRole === 'promoter' ||
    normalizedRole === 'label' ||
    normalizedRole === 'creative' ||
    normalizedRole === 'venue'
      ? 'industry_pro'
      : 'personal';
  return {
    workspaceType,
    bandId: null,
    promoterId: null,
    scopeKey: `personal:${cleanUserId}`,
  };
}

export function doesRowMatchInboxScope(
  row: any,
  scope?: InboxWorkspaceScope | null
): boolean {
  if (!scope) return true;
  const parsed = parseChatMessagePayload(row);
  const rowBandId = parsed.bandId || row?.band_id || null;
  const rowWorkspace = parsed.workspaceType || row?.workspace_type || null;
  const rowPromoterId = parsed.promoterId || row?.promoter_id || null;
  const rowThreadType = String(parsed.threadType || row?.thread_type || '').toLowerCase().trim();
  const hasBookingOfferCard = Boolean(
    parsed.offerCard &&
      (parsed.offerCard.type === 'tour_offer' || parsed.offerCard.type === 'offer_response')
  );

  if (scope.workspaceType === 'promoter') {
    // Strictly isolate Promoter Booking Message Center from personal/fan/band DMs
    if (rowBandId || rowWorkspace === 'band') {
      return false;
    }

    const isTaggedPromoterThread =
      rowWorkspace === 'promoter' ||
      rowThreadType === 'booking' ||
      rowThreadType === 'promoter' ||
      rowThreadType === 'offer' ||
      hasBookingOfferCard ||
      Boolean(rowPromoterId);

    if (!isTaggedPromoterThread) {
      return false;
    }

    if (rowPromoterId && scope.promoterId) {
      return String(rowPromoterId).toLowerCase() === String(scope.promoterId).toLowerCase();
    }
    return true;
  }

  if (scope.workspaceType === 'band' && scope.bandId) {
    if (rowBandId) {
      return String(rowBandId).toLowerCase() === String(scope.bandId).toLowerCase();
    }
    return false;
  }

  // Personal / Industry Pro workspace excludes band-scoped and promoter-booking-only messages
  if (rowBandId || rowWorkspace === 'band' || rowWorkspace === 'promoter') {
    return false;
  }
  return true;
}

export function isValidUuid(str: string | undefined | null): boolean {
  if (!str || typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.trim());
}

export function createClientMsgId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createGroupId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `grp_${Date.now().toString(36)}_${rand}`;
}

export function deriveAudioPeaks(seedInput: string, barCount: number = 36): number[] {
  const seedStr = seedInput || 'nexus-demo';
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) | 0;
  }
  const peaks: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const pos = i / barCount;
    const envelope =
      pos < 0.12
        ? 0.35 + pos * 3
        : pos > 0.85
        ? Math.max(0.22, (1 - pos) * 5)
        : 0.55 + Math.sin(pos * Math.PI * 3) * 0.25;
    const pseudo = Math.abs(Math.sin(i * 19.37 + seed) * 43758.5453) % 1;
    const val = Math.max(0.18, Math.min(1, envelope * 0.72 + pseudo * 0.42));
    peaks.push(Number(val.toFixed(2)));
  }
  return peaks;
}

export function encodeGroupMessagePayload(envelope: GroupEnvelope): string {
  return `${GROUP_PREFIX}${JSON.stringify(envelope)}`;
}

export function encodeMediaMessagePayload(text: string, mediaUrl?: string | null): string {
  const cleanText = String(text || '').trim();
  if (!mediaUrl) return cleanText || 'Sent a message';
  const payload: MediaEnvelope = {
    v: 1,
    text: cleanText,
    mediaUrl,
  };
  return `${MEDIA_PREFIX}${JSON.stringify(payload)}`;
}

export function encodeRichMessagePayload(envelope: RichMessageEnvelope): string {
  const hasRichFields = Boolean(
    envelope.replyTo ||
      envelope.audioCard ||
      envelope.offerCard ||
      envelope.attachment ||
      envelope.reactionUpdate ||
      envelope.bandId ||
      envelope.promoterId ||
      envelope.threadType ||
      envelope.workspaceType ||
      envelope.senderName ||
      envelope.senderAvatar
  );
  if (!hasRichFields) {
    return encodeMediaMessagePayload(envelope.text, envelope.mediaUrl);
  }
  return `${RICH_PREFIX}${JSON.stringify(envelope)}`;
}

/**
 * Automatically upgrades legacy quick-template demo/offer plain text strings
 * into structured interactive cards so existing messages look great too.
 */
function inferLegacyCards(rawText: string, fallbackId: string): {
  audioCard?: AudioCardPayload;
  offerCard?: OfferCardPayload;
} {
  const text = rawText.trim();
  if (!text) return {};

  if (text.includes('🎵 DEMO TRACK ATTACHMENT')) {
    const cleanedTitle = text
      .replace(/^🎵\s*DEMO TRACK ATTACHMENT:\s*/i, '')
      .replace(/^Check out our unreleased master track\.?/i, '')
      .trim();
    return {
      audioCard: {
        id: `legacy_demo_${fallbackId}`,
        kind: 'demo',
        title: cleanedTitle || 'Unreleased Master Demo',
        artist: 'Band Demo Signal',
        durationSec: 168,
        peaks: deriveAudioPeaks(cleanedTitle || fallbackId, 36),
      },
    };
  }

  if (text.includes('📋 TOUR BOOKING OFFER')) {
    const body = text.replace(/^📋\s*TOUR BOOKING OFFER:\s*/i, '').trim();
    return {
      offerCard: {
        id: `legacy_offer_${fallbackId}`,
        type: 'tour_offer',
        title: 'Tour Routing Slot Offer',
        venue: 'Venue TBA',
        date: 'Upcoming Date',
        guarantee: 'Guarantee + Backline',
        terms: body || 'Requesting routing slot for upcoming tour date.',
        status: 'pending',
      },
    };
  }

  return {};
}

export function parseChatMessagePayload(rawMessage: any): ParsedChatPayload {
  const rawStrOriginal =
    typeof rawMessage === 'string'
      ? rawMessage
      : String(rawMessage?.message || rawMessage?.content || '');
  const rawStr = rawStrOriginal.trimStart();

  const rowMedia =
    typeof rawMessage === 'object' && rawMessage
      ? rawMessage.media_url || rawMessage.attachment_url || rawMessage.image || undefined
      : undefined;

  const fallbackId = String(rawMessage?.id || rawStr.slice(0, 24) || 'msg');

  if (rawStr.startsWith(GROUP_PREFIX)) {
    try {
      const jsonStr = rawStr.slice(GROUP_PREFIX.length);
      const parsed = JSON.parse(jsonStr) as GroupEnvelope;
      if (parsed && parsed.groupId) {
        const legacy =
          !parsed.audioCard && !parsed.offerCard
            ? inferLegacyCards(String(parsed.text || ''), parsed.msgId || fallbackId)
            : {};
        return {
          text: String(parsed.text || ''),
          mediaUrl: parsed.mediaUrl || rowMedia,
          attachment: parsed.attachment,
          group: parsed,
          replyTo: parsed.replyTo,
          audioCard: parsed.audioCard || legacy.audioCard,
          offerCard: parsed.offerCard || legacy.offerCard,
          reactionUpdate: parsed.reactionUpdate,
          workspaceType: parsed.workspaceType,
          bandId: parsed.bandId ?? null,
          promoterId: parsed.promoterId ?? null,
          threadType: parsed.threadType,
          senderName: parsed.senderName,
          senderAvatar: parsed.senderAvatar,
          isSystemEvent: Boolean(parsed.systemAction || parsed.reactionUpdate),
        };
      }
    } catch {
      // Fall through to plain text if malformed
    }
  }

  if (rawStr.startsWith(RICH_PREFIX)) {
    try {
      const jsonStr = rawStr.slice(RICH_PREFIX.length);
      const parsed = JSON.parse(jsonStr) as RichMessageEnvelope;
      if (parsed) {
        return {
          text: String(parsed.text || ''),
          mediaUrl: parsed.mediaUrl || rowMedia,
          attachment: parsed.attachment,
          replyTo: parsed.replyTo,
          audioCard: parsed.audioCard,
          offerCard: parsed.offerCard,
          reactionUpdate: parsed.reactionUpdate,
          workspaceType: parsed.workspaceType,
          bandId: parsed.bandId ?? null,
          promoterId: parsed.promoterId ?? null,
          threadType: parsed.threadType,
          senderName: parsed.senderName,
          senderAvatar: parsed.senderAvatar,
          isSystemEvent: Boolean(parsed.reactionUpdate),
        };
      }
    } catch {
      // Fall through to plain text if malformed
    }
  }

  if (rawStr.startsWith(MEDIA_PREFIX)) {
    try {
      const jsonStr = rawStr.slice(MEDIA_PREFIX.length);
      const parsed = JSON.parse(jsonStr) as MediaEnvelope;
      const legacy = inferLegacyCards(String(parsed?.text || ''), fallbackId);
      return {
        text: String(parsed?.text || ''),
        mediaUrl: parsed?.mediaUrl || rowMedia,
        attachment: parsed?.attachment,
        audioCard: legacy.audioCard,
        offerCard: legacy.offerCard,
        workspaceType: parsed?.workspaceType,
        bandId: parsed?.bandId ?? null,
        promoterId: parsed?.promoterId ?? null,
        threadType: parsed?.threadType,
        senderName: parsed?.senderName,
        senderAvatar: parsed?.senderAvatar,
        isSystemEvent: false,
      };
    } catch {
      // Fall through to plain text
    }
  }

  const legacy = inferLegacyCards(rawStr, fallbackId);
  return {
    text: rawStr,
    mediaUrl: rowMedia,
    audioCard: legacy.audioCard,
    offerCard: legacy.offerCard,
    isSystemEvent: false,
  };
}

export function formatDefaultGroupName(
  members: GroupMember[],
  excludeUserIds: string[] = []
): string {
  const excluded = new Set(excludeUserIds.map((id) => String(id).toLowerCase()));
  const others = members.filter((m) => !excluded.has(String(m.id).toLowerCase()));
  const source = others.length > 0 ? others : members;
  if (source.length === 0) return 'Group Thread';
  const firstNames = source.map((m) => (m.name || 'Member').trim().split(/\s+/)[0]);
  if (firstNames.length <= 3) {
    return firstNames.join(', ');
  }
  return `${firstNames.slice(0, 2).join(', ')} +${firstNames.length - 2}`;
}

export function getDisplayPreviewForMessage(rawRow: any): {
  preview: string;
  senderName?: string;
  group?: GroupEnvelope;
  isSystemEvent: boolean;
} {
  const parsed = parseChatMessagePayload(rawRow);
  let preview = parsed.text.trim();
  if (!preview) {
    if (parsed.reactionUpdate) {
      preview = `Reacted ${parsed.reactionUpdate.emoji}`;
    } else if (parsed.audioCard) {
      preview =
        parsed.audioCard.kind === 'voice'
          ? '🎤 Voice note'
          : `🎵 Demo: ${parsed.audioCard.title}`;
    } else if (parsed.offerCard) {
      preview =
        parsed.offerCard.type === 'show_share'
          ? `🎟 Show: ${parsed.offerCard.title}`
          : `📋 Offer: ${parsed.offerCard.title}`;
    } else if (parsed.attachment) {
      preview = `📎 ${parsed.attachment.name}`;
    } else if (parsed.mediaUrl) {
      preview = 'Sent an attachment';
    } else {
      preview = 'New message';
    }
  }
  return {
    preview,
    senderName: parsed.group?.senderName || parsed.senderName,
    group: parsed.group,
    isSystemEvent: parsed.isSystemEvent,
  };
}

export interface HydratedThreadMessage {
  id: string;
  sender_id: string;
  receiver_id?: string;
  recipient_id?: string;
  created_at: string;
  is_read: boolean;
  textContent: string;
  mediaUrl?: string;
  attachment?: FileAttachmentPayload;
  group?: GroupEnvelope;
  replyTo?: ReplyReference;
  audioCard?: AudioCardPayload;
  offerCard?: OfferCardPayload;
  senderName?: string;
  senderAvatar?: string;
  workspaceType?: InboxWorkspaceType;
  bandId?: string | null;
  deliveryStatus?: 'sending' | 'sent' | 'failed';
  deliveryError?: string;
  retryPayload?: {
    text: string;
    mediaUrl?: string;
    attachment?: FileAttachmentPayload;
    replyTo?: ReplyReference;
    audioCard?: AudioCardPayload;
    offerCard?: OfferCardPayload;
    isGroup?: boolean;
  };
  isSystemEvent: boolean;
  raw: any;
}

/**
 * Extracts persisted per-message emoji reactions from chronological reactionUpdate envelopes.
 */
export function extractPersistedReactions(
  rows: any[],
  options?: { groupId?: string; contactId?: string; myIds?: string[]; scope?: InboxWorkspaceScope | null }
): Record<string, string[]> {
  const myIdSet = new Set((options?.myIds || []).map((id) => String(id).toLowerCase()));
  const byMsgAndEmoji = new Map<string, Set<string>>();

  const sorted = [...(rows || [])].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
  );

  for (const row of sorted) {
    if (options?.scope && !doesRowMatchInboxScope(row, options.scope)) continue;
    const parsed = parseChatMessagePayload(row);
    if (!parsed.reactionUpdate) continue;

    if (options?.groupId) {
      if (!parsed.group || parsed.group.groupId !== options.groupId) continue;
    } else if (options?.contactId) {
      if (parsed.group) continue;
      const targetLower = options.contactId.toLowerCase();
      const senderLower = String(row.sender_id || '').toLowerCase();
      const recLower = String(row.receiver_id || row.recipient_id || '').toLowerCase();
      const involvesTarget = senderLower === targetLower || recLower === targetLower;
      const involvesMe =
        myIdSet.size === 0 || myIdSet.has(senderLower) || myIdSet.has(recLower);
      if (!involvesTarget || !involvesMe) continue;
    }

    const { targetMsgId, emoji, action, userId } = parsed.reactionUpdate;
    if (!targetMsgId || !emoji) continue;
    const key = `${targetMsgId}:::${emoji}`;
    const actor = String(userId || row.sender_id || 'anon').toLowerCase();
    if (!byMsgAndEmoji.has(key)) byMsgAndEmoji.set(key, new Set());
    const set = byMsgAndEmoji.get(key)!;
    if (action === 'remove') {
      set.delete(actor);
    } else {
      set.add(actor);
    }
  }

  const result: Record<string, string[]> = {};
  for (const [key, users] of byMsgAndEmoji.entries()) {
    if (users.size === 0) continue;
    const [msgId, emoji] = key.split(':::');
    if (!result[msgId]) result[msgId] = [];
    if (!result[msgId].includes(emoji)) {
      result[msgId].push(emoji);
    }
  }
  return result;
}

/**
 * Collapses fanned-out group rows that share the same `group.msgId` into one
 * chronological timeline and normalizes text, media, attachments, replies, audio, and offers.
 */
export function buildThreadTimeline(
  rows: any[],
  options?: {
    groupId?: string;
    contactId?: string;
    myIds?: string[];
    scope?: InboxWorkspaceScope | null;
  }
): HydratedThreadMessage[] {
  const myIdSet = new Set((options?.myIds || []).map((id) => String(id).toLowerCase()));
  const seenMsgKeys = new Set<string>();
  const normalized: HydratedThreadMessage[] = [];

  const sorted = [...(rows || [])].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()
  );

  for (const row of sorted) {
    if (options?.scope && !doesRowMatchInboxScope(row, options.scope)) continue;

    const parsed = parseChatMessagePayload(row);
    // Reaction sync rows fold into reactions map instead of rendering as visible chat bubbles
    if (parsed.reactionUpdate) continue;

    if (options?.groupId) {
      if (!parsed.group || parsed.group.groupId !== options.groupId) continue;
    } else if (options?.contactId) {
      // 1-on-1 thread must exclude group envelopes so group chats don't leak into DMs
      if (parsed.group) continue;
      const targetLower = options.contactId.toLowerCase();
      const senderLower = String(row.sender_id || '').toLowerCase();
      const recLower = String(row.receiver_id || row.recipient_id || '').toLowerCase();
      const involvesTarget = senderLower === targetLower || recLower === targetLower;
      const involvesMe =
        myIdSet.size === 0 || myIdSet.has(senderLower) || myIdSet.has(recLower);
      if (!involvesTarget || !involvesMe) continue;
    }

    const dedupeKey = parsed.group?.msgId ? `grp:${parsed.group.msgId}` : `id:${row.id}`;
    if (seenMsgKeys.has(dedupeKey)) continue;
    seenMsgKeys.add(dedupeKey);

    normalized.push({
      id: String(row.id || dedupeKey),
      sender_id: String(row.sender_id || ''),
      receiver_id: row.receiver_id,
      recipient_id: row.recipient_id,
      created_at: row.created_at || new Date().toISOString(),
      is_read: Boolean(row.is_read),
      textContent: parsed.text,
      mediaUrl: parsed.mediaUrl,
      attachment: parsed.attachment,
      group: parsed.group,
      replyTo: parsed.replyTo,
      audioCard: parsed.audioCard,
      offerCard: parsed.offerCard,
      senderName: parsed.senderName || parsed.group?.senderName,
      senderAvatar: parsed.senderAvatar || parsed.group?.senderAvatar,
      workspaceType: parsed.workspaceType,
      bandId: parsed.bandId ?? null,
      deliveryStatus: 'sent',
      isSystemEvent: parsed.isSystemEvent,
      raw: row,
    });
  }

  return normalized;
}

export interface OfferStatusEntry {
  status: 'pending' | 'accepted' | 'countered';
  guarantee?: string;
  respondedBy?: string;
  updatedAt?: string;
}

const OFFER_STATUS_STORAGE_PREFIX = 'nexus_inbox_offer_statuses_';

export function readPersistedOfferStatuses(
  scopeKey?: string
): Record<string, OfferStatusEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${OFFER_STATUS_STORAGE_PREFIX}${scopeKey || 'default'}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writePersistedOfferStatus(
  offerId: string,
  entry: OfferStatusEntry,
  scopeKey?: string
): void {
  if (typeof localStorage === 'undefined' || !offerId) return;
  try {
    const key = `${OFFER_STATUS_STORAGE_PREFIX}${scopeKey || 'default'}`;
    const existing = readPersistedOfferStatuses(scopeKey);
    existing[offerId] = { ...entry, updatedAt: entry.updatedAt || new Date().toISOString() };
    localStorage.setItem(key, JSON.stringify(existing));
  } catch {
    // ignore quota errors
  }
}

/**
 * Resolves latest offer acceptance/counter state across chronological thread messages,
 * merged with persisted offer status cache so offers survive past the 50-message window.
 */
export function computeOfferStatuses(
  timeline: HydratedThreadMessage[],
  scopeKey?: string
): Record<string, OfferStatusEntry> {
  const persisted = readPersistedOfferStatuses(scopeKey);
  const statuses: Record<string, OfferStatusEntry> = { ...persisted };

  for (const msg of timeline) {
    const card = msg.offerCard;
    if (!card) continue;
    if (card.type === 'tour_offer') {
      if (!statuses[card.id]) {
        statuses[card.id] = {
          status: card.status || 'pending',
          guarantee: card.guarantee,
          respondedBy: card.respondedBy,
        };
      }
    } else if (card.type === 'offer_response' && card.targetOfferId) {
      statuses[card.targetOfferId] = {
        status: card.status || 'countered',
        guarantee: card.guarantee || statuses[card.targetOfferId]?.guarantee,
        respondedBy: card.respondedBy,
        updatedAt: msg.created_at,
      };
    }
  }
  return statuses;
}

export interface SharedThreadLink {
  msgId: string;
  url: string;
  createdAt: string;
}

/**
 * Extracts HTTP/HTTPS links shared inside thread messages for In-Thread Search.
 */
export function extractSharedLinks(timeline: HydratedThreadMessage[]): SharedThreadLink[] {
  const links: SharedThreadLink[] = [];
  const urlRegex = /https?:\/\/[^\s<>"']+/gi;
  for (const msg of timeline) {
    const matches = (msg.textContent || '').match(urlRegex) || [];
    for (const url of matches) {
      links.push({
        msgId: msg.id,
        url,
        createdAt: msg.created_at,
      });
    }
  }
  return links;
}

/**
 * Resolves a clean human-readable display label (display_name, band_name, agency,
 * full_name, or @handle) instead of leaking raw UUIDs or generic placeholders.
 */
export function resolveInboxDisplayName(
  profile?: any,
  parsedSenderName?: string | null,
  fallbackId?: string | null
): string {
  const cleanParsed = String(parsedSenderName || '').trim();
  if (cleanParsed && !isValidUuid(cleanParsed)) {
    return cleanParsed;
  }

  const candidateNames = [
    profile?.display_name,
    profile?.band_name,
    profile?.promoter_metadata?.brand_name,
    profile?.promoter_metadata?.agency_name,
    profile?.promoter_metadata?.business_name,
    profile?.promoter_agency,
    profile?.creative_name,
    profile?.label_name,
    profile?.full_name,
    profile?.name,
  ];

  for (const cand of candidateNames) {
    const trimmed = String(cand || '').trim();
    if (trimmed && !isValidUuid(trimmed)) {
      return trimmed;
    }
  }

  const rawHandle = String(profile?.console_handle || profile?.handle || '').trim();
  if (rawHandle && !isValidUuid(rawHandle)) {
    return rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  }

  const cleanFallback = String(fallbackId || '').trim();
  if (cleanFallback && !isValidUuid(cleanFallback)) {
    return cleanFallback;
  }

  return 'Nexus Member';
}

/**
 * Aggregates raw `nexus_chats` rows across active user identifiers & workspace scope
 * into unified 1-on-1 and Group conversation headers, deduplicating fanned-out messages.
 */
export function aggregateInboxConversations(
  rows: any[],
  myIdentifiers: string[],
  profileLookup: Map<string, any>,
  scope?: InboxWorkspaceScope | null
): InboxConversation[] {
  const myIdSet = new Set(
    (myIdentifiers || []).map((id) => String(id || '').toLowerCase().trim()).filter(Boolean)
  );

  const dmMap = new Map<string, InboxConversation>();
  const groupMap = new Map<
    string,
    {
      conv: InboxConversation;
      seenMsgIds: Set<string>;
      memberMap: Map<string, GroupMember>;
      latestNameTs: number;
    }
  >();

  const sortedDesc = [...(rows || [])].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  for (const row of sortedDesc) {
    if (scope && !doesRowMatchInboxScope(row, scope)) continue;

    const senderLower = String(row.sender_id || '').toLowerCase().trim();
    const isMe = myIdSet.has(senderLower);
    const parsed = parseChatMessagePayload(row);
    // Skip pure reaction sync envelopes from replacing conversation preview / unread counts
    if (parsed.reactionUpdate) continue;

    const displayMeta = getDisplayPreviewForMessage(row);
    const msgUnread = !isMe && (row.is_read === false || row.is_read === null || row.is_read === undefined);

    if (parsed.group) {
      const grp = parsed.group;
      const gId = grp.groupId;
      const tsMs = new Date(row.created_at || 0).getTime() || 0;

      if (!groupMap.has(gId)) {
        const memberMap = new Map<string, GroupMember>();
        (grp.members || []).forEach((m) => {
          if (m?.id) memberMap.set(String(m.id).toLowerCase(), m);
        });

        const formattedLast =
          parsed.isSystemEvent || !grp.senderName
            ? displayMeta.preview
            : `${isMe ? 'You' : grp.senderName.split(' ')[0]}: ${displayMeta.preview}`;

        groupMap.set(gId, {
          conv: {
            contactId: gId,
            groupId: gId,
            isGroup: true,
            groupName: grp.groupName,
            profileName: grp.groupName || formatDefaultGroupName(grp.members || [], myIdentifiers),
            lastMessage: formattedLast,
            lastSenderName: grp.senderName,
            timestamp: row.created_at || new Date().toISOString(),
            isRead: !msgUnread,
            unreadCount: msgUnread ? 1 : 0,
            unread: msgUnread ? 1 : 0,
            roleBadge: `GROUP · ${Math.max(2, memberMap.size || (grp.members || []).length)}`,
            members: Array.from(memberMap.values()),
            workspaceType: parsed.workspaceType,
            bandId: parsed.bandId ?? null,
            promoterId: parsed.promoterId ?? row?.promoter_id ?? null,
            threadType: parsed.threadType ?? row?.thread_type,
          },
          seenMsgIds: new Set(grp.msgId ? [grp.msgId] : []),
          memberMap,
          latestNameTs: tsMs,
        });
      } else {
        const entry = groupMap.get(gId)!;
        (grp.members || []).forEach((m) => {
          if (m?.id && !entry.memberMap.has(String(m.id).toLowerCase())) {
            entry.memberMap.set(String(m.id).toLowerCase(), m);
          }
        });
        if (tsMs >= entry.latestNameTs && grp.groupName) {
          entry.conv.groupName = grp.groupName;
          entry.conv.profileName = grp.groupName;
          entry.latestNameTs = tsMs;
        }
        entry.conv.members = Array.from(entry.memberMap.values());
        entry.conv.roleBadge = `GROUP · ${Math.max(2, entry.conv.members.length)}`;

        const dedupeKey = grp.msgId || String(row.id);
        if (!entry.seenMsgIds.has(dedupeKey)) {
          entry.seenMsgIds.add(dedupeKey);
          if (msgUnread) {
            entry.conv.unreadCount = (entry.conv.unreadCount || 0) + 1;
            entry.conv.unread = entry.conv.unreadCount;
            entry.conv.isRead = false;
          }
        }
      }
      continue;
    }

    // Standard 1-on-1 DM
    const otherId = isMe ? row.receiver_id || row.recipient_id : row.sender_id;
    if (!otherId) continue;

    const otherKey = String(otherId).trim();
    const otherLower = otherKey.toLowerCase();
    if (isMe && myIdSet.has(otherLower)) continue;

    if (!dmMap.has(otherLower)) {
      const profile = profileLookup.get(otherKey) || profileLookup.get(otherLower);
      const nameStr = resolveInboxDisplayName(
        profile,
        !isMe ? parsed.senderName : null,
        otherKey
      );
      const rawHandle = String(profile?.console_handle || profile?.handle || '').trim();
      const formattedHandle = rawHandle
        ? rawHandle.startsWith('@')
          ? rawHandle
          : `@${rawHandle}`
        : undefined;

      dmMap.set(otherLower, {
        contactId: otherKey,
        email: profile?.email || (otherKey.includes('@') ? otherKey : undefined),
        profileName: nameStr,
        handle: formattedHandle,
        avatarUrl:
          (!isMe && parsed.senderAvatar) ||
          profile?.avatar_url ||
          profile?.logo_url ||
          profile?.avatar ||
          undefined,
        lastMessage: displayMeta.preview,
        timestamp: row.created_at || new Date().toISOString(),
        isRead: !msgUnread,
        unreadCount: msgUnread ? 1 : 0,
        unread: msgUnread ? 1 : 0,
        roleBadge: (profile?.account_type || profile?.role || 'USER').toUpperCase(),
        isGroup: false,
        workspaceType: parsed.workspaceType,
        bandId: parsed.bandId ?? null,
        promoterId: parsed.promoterId ?? row?.promoter_id ?? null,
        threadType: parsed.threadType ?? row?.thread_type,
      });
    } else if (msgUnread) {
      const existing = dmMap.get(otherLower)!;
      existing.unreadCount = (existing.unreadCount || 0) + 1;
      existing.unread = existing.unreadCount;
      existing.isRead = false;
    }
  }

  return [...Array.from(groupMap.values()).map((g) => g.conv), ...Array.from(dmMap.values())].sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
}

export function getInboxCacheKey(identifiers: string[], scopeKey?: string): string {
  const primary = (identifiers || []).find((id) => Boolean(id && String(id).trim()));
  const normScope = scopeKey ? `${String(scopeKey).toLowerCase().trim()}_` : '';
  return `nexus_inbox_threads_${normScope}${String(primary || 'default').toLowerCase().trim()}`;
}

export function readCachedConversations(
  identifiers: string[],
  scopeKey?: string
): InboxConversation[] {
  if (typeof localStorage === 'undefined') return [];
  const normScope = scopeKey ? `${String(scopeKey).toLowerCase().trim()}_` : '';
  const keys = Array.from(
    new Set(
      (identifiers || [])
        .filter(Boolean)
        .map((id) => `nexus_inbox_threads_${normScope}${String(id).toLowerCase().trim()}`)
    )
  );
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore malformed cache
    }
  }
  return [];
}

export function writeCachedConversations(
  identifiers: string[],
  conversations: InboxConversation[],
  scopeKey?: string
): void {
  if (typeof localStorage === 'undefined') return;
  const key = getInboxCacheKey(identifiers, scopeKey);
  try {
    localStorage.setItem(key, JSON.stringify(conversations.slice(0, 80)));
  } catch {
    // ignore storage quota errors
  }
}

export function hasCustomProfileImage(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (
    trimmed.includes('placeholder') ||
    trimmed.includes('default-avatar') ||
    trimmed.includes('default_avatar') ||
    trimmed === 'default'
  ) {
    return false;
  }
  return true;
}

function seededSceneWeight(key: string, seed: number): number {
  let h = Math.floor(seed * 1000003) | 0;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 2654435761) | 0;
  }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Places profiles with real avatar images up front and randomizes order within
 * both the image-backed group and the initials-only group using a stable seed.
 */
export function prioritizeAndRandomizeSceneNotes<
  T extends { id?: string; profileName?: string; handle?: string; avatarUrl?: string }
>(items: T[], seed: number): T[] {
  const withImages: T[] = [];
  const withoutImages: T[] = [];

  for (const item of items) {
    if (hasCustomProfileImage(item.avatarUrl)) {
      withImages.push(item);
    } else {
      withoutImages.push(item);
    }
  }

  const compareBySeed = (a: T, b: T) => {
    const keyA = String(a.id || a.handle || a.profileName || '');
    const keyB = String(b.id || b.handle || b.profileName || '');
    return seededSceneWeight(keyA, seed) - seededSceneWeight(keyB, seed);
  };

  withImages.sort(compareBySeed);
  withoutImages.sort(compareBySeed);

  return [...withImages, ...withoutImages];
}
