import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyConversationRequest,
  isSenderArtistOrBand,
  readAcceptedRequestThreads,
  writeAcceptedRequestThreads,
  type MessageRequestEvaluationContext,
} from '../utils/inboxModerationHelpers';
import {
  aggregateInboxConversations,
  applyOptimisticReactionToggle,
  encodeRichMessagePayload,
  extractPersistedReactions,
  extractPersistedReactionEmojis,
  type ThreadReactionsMap,
} from '../utils/groupMessagingUtils';

const USER_ME = '11111111-1111-4111-8111-111111111111';
const SENDER_A = '22222222-2222-4222-8222-222222222222';
const SENDER_B = '33333333-3333-4333-8333-333333333333';
const SENDER_C = '44444444-4444-4444-8444-444444444444';

function baseCtx(
  overrides: Partial<MessageRequestEvaluationContext> = {}
): MessageRequestEvaluationContext {
  return {
    gatekeeperSetting: 'everyone',
    restrictedContacts: {},
    acceptedRequests: {},
    followedUserIds: new Set<string>(),
    artistOrBandUserIds: new Set<string>(),
    senderProfile: null,
    ...overrides,
  };
}

describe('Inbox Hardening Batch 2: Message Requests routing (gatekeeper + restricted)', () => {
  it('routes restricted senders to Requests even if followed, accepted, or previously replied to', () => {
    const res = classifyConversationRequest(
      {
        contactId: SENDER_A,
        recipientUserId: SENDER_A,
        hasOutboundFromMe: true,
      },
      baseCtx({
        gatekeeperSetting: 'everyone',
        restrictedContacts: { [SENDER_A]: true },
        acceptedRequests: { [SENDER_A]: true },
        followedUserIds: new Set([SENDER_A.toLowerCase()]),
      })
    );
    expect(res).toEqual({ isRequest: true, reason: 'restricted' });
  });

  it('routes unfollowed cold DMs to Requests when gatekeeper_setting is mutuals', () => {
    const res = classifyConversationRequest(
      {
        contactId: SENDER_A,
        recipientUserId: SENDER_A,
        hasOutboundFromMe: false,
      },
      baseCtx({
        gatekeeperSetting: 'mutuals',
      })
    );
    expect(res).toEqual({ isRequest: true, reason: 'gatekeeper_mutuals' });
  });

  it('keeps followed senders, accepted requests, and already-replied threads in the main inbox under mutuals', () => {
    expect(
      classifyConversationRequest(
        { contactId: SENDER_A, recipientUserId: SENDER_A, hasOutboundFromMe: false },
        baseCtx({
          gatekeeperSetting: 'mutuals',
          followedUserIds: new Set([SENDER_A.toLowerCase()]),
        })
      )
    ).toEqual({ isRequest: false, reason: null });

    expect(
      classifyConversationRequest(
        { contactId: SENDER_A, recipientUserId: SENDER_A, hasOutboundFromMe: false },
        baseCtx({
          gatekeeperSetting: 'mutuals',
          acceptedRequests: { [SENDER_A]: true },
        })
      )
    ).toEqual({ isRequest: false, reason: null });

    expect(
      classifyConversationRequest(
        { contactId: SENDER_A, recipientUserId: SENDER_A, hasOutboundFromMe: true },
        baseCtx({ gatekeeperSetting: 'mutuals' })
      )
    ).toEqual({ isRequest: false, reason: null });
  });

  it('allows band/artist senders under artists_bands gatekeeper and routes non-artist cold DMs to Requests', () => {
    const coldFan = classifyConversationRequest(
      {
        contactId: SENDER_A,
        recipientUserId: SENDER_A,
        hasOutboundFromMe: false,
        roleBadge: 'FAN',
        workspaceType: 'fan',
      },
      baseCtx({ gatekeeperSetting: 'artists_bands' })
    );
    expect(coldFan).toEqual({ isRequest: true, reason: 'gatekeeper_artists_bands' });

    const coldBandByWorkspace = classifyConversationRequest(
      {
        contactId: SENDER_B,
        recipientUserId: SENDER_B,
        hasOutboundFromMe: false,
        workspaceType: 'band',
      },
      baseCtx({ gatekeeperSetting: 'artists_bands' })
    );
    expect(coldBandByWorkspace).toEqual({ isRequest: false, reason: null });

    const coldBandByProfileHint = classifyConversationRequest(
      {
        contactId: SENDER_C,
        recipientUserId: SENDER_C,
        hasOutboundFromMe: false,
      },
      baseCtx({
        gatekeeperSetting: 'artists_bands',
        senderProfile: { active_workspace: 'band', band_id: 'band-123' },
      })
    );
    expect(coldBandByProfileHint).toEqual({ isRequest: false, reason: null });

    expect(
      isSenderArtistOrBand(
        { contactId: SENDER_A, roleBadge: 'BAND' },
        null,
        new Set()
      )
    ).toBe(true);
  });

  it('never routes group chats or internal cross-workspace threads to Requests', () => {
    expect(
      classifyConversationRequest(
        { contactId: 'grp_abc123', isGroup: true },
        baseCtx({ gatekeeperSetting: 'mutuals', restrictedContacts: { grp_abc123: true } })
      )
    ).toEqual({ isRequest: false, reason: null });

    expect(
      classifyConversationRequest(
        { contactId: `ws::band::b1::${SENDER_A}`, isInternalWorkspace: true },
        baseCtx({ gatekeeperSetting: 'mutuals' })
      )
    ).toEqual({ isRequest: false, reason: null });
  });

  it('allows non-restricted cold DMs into main inbox when gatekeeper_setting is everyone', () => {
    const res = classifyConversationRequest(
      { contactId: SENDER_A, recipientUserId: SENDER_A, hasOutboundFromMe: false },
      baseCtx({ gatekeeperSetting: 'everyone' })
    );
    expect(res).toEqual({ isRequest: false, reason: null });
  });

  it('persists accepted request threads in localStorage and promotes them out of Requests', () => {
    const storageMap = new Map<string, string>();
    const prevStorage = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    };

    try {
      writeAcceptedRequestThreads(USER_ME, { [SENDER_A]: true });
      const loaded = readAcceptedRequestThreads(USER_ME);
      expect(loaded[SENDER_A]).toBe(true);

      const afterAccept = classifyConversationRequest(
        { contactId: SENDER_A, recipientUserId: SENDER_A, hasOutboundFromMe: false },
        baseCtx({
          gatekeeperSetting: 'mutuals',
          acceptedRequests: loaded,
        })
      );
      expect(afterAccept).toEqual({ isRequest: false, reason: null });
    } finally {
      (globalThis as any).localStorage = prevStorage;
    }
  });

  it('sets hasOutboundFromMe accurately in aggregateInboxConversations', () => {
    const rows = [
      {
        id: 'm1',
        sender_id: SENDER_A,
        recipient_id: USER_ME,
        message: 'Cold DM from A',
        created_at: '2026-12-31T10:00:00.000Z',
        is_read: false,
      },
      {
        id: 'm2',
        sender_id: SENDER_B,
        recipient_id: USER_ME,
        message: 'Inbound from B',
        created_at: '2026-12-31T10:01:00.000Z',
        is_read: true,
      },
      {
        id: 'm3',
        sender_id: USER_ME,
        recipient_id: SENDER_B,
        message: 'Reply to B',
        created_at: '2026-12-31T10:02:00.000Z',
        is_read: true,
      },
    ];

    const convs = aggregateInboxConversations(rows, [USER_ME], new Map());
    const convA = convs.find((c) => c.contactId === SENDER_A);
    const convB = convs.find((c) => c.contactId === SENDER_B);

    expect(convA?.hasOutboundFromMe).toBe(false);
    expect(convB?.hasOutboundFromMe).toBe(true);
  });
});

describe('Inbox Hardening Batch 2: Reaction counts & per-user ownership', () => {
  it('aggregates multi-user counts per emoji and preserves other users on single-user remove', () => {
    const makeReactionRow = (
      id: string,
      senderId: string,
      targetMsgId: string,
      emoji: string,
      action: 'add' | 'remove',
      createdAt: string
    ) => ({
      id,
      sender_id: senderId,
      recipient_id: USER_ME,
      created_at: createdAt,
      message: encodeRichMessagePayload({
        v: 1,
        text: '',
        reactionUpdate: { targetMsgId, emoji, action, userId: senderId },
      }),
    });

    const rows = [
      makeReactionRow('r1', SENDER_A, 'msg-1', '🔥', 'add', '2026-12-31T10:00:01Z'),
      makeReactionRow('r2', SENDER_B, 'msg-1', '🔥', 'add', '2026-12-31T10:00:02Z'),
      makeReactionRow('r3', SENDER_C, 'msg-1', '🔥', 'add', '2026-12-31T10:00:03Z'),
      // Duplicate add by SENDER_A should stay deduplicated
      makeReactionRow('r4', SENDER_A, 'msg-1', '🔥', 'add', '2026-12-31T10:00:04Z'),
      // Different emoji by SENDER_B
      makeReactionRow('r5', SENDER_B, 'msg-1', '🤘', 'add', '2026-12-31T10:00:05Z'),
    ];

    const aggregated = extractPersistedReactions(rows);
    expect(aggregated['msg-1']['🔥'].count).toBe(3);
    expect(aggregated['msg-1']['🔥'].userIds).toEqual(
      expect.arrayContaining([
        SENDER_A.toLowerCase(),
        SENDER_B.toLowerCase(),
        SENDER_C.toLowerCase(),
      ])
    );
    expect(aggregated['msg-1']['🤘']).toEqual({
      count: 1,
      userIds: [SENDER_B.toLowerCase()],
    });

    // Now SENDER_B removes 🔥 -> count drops to 2, SENDER_A & SENDER_C remain
    const afterRemove = extractPersistedReactions([
      ...rows,
      makeReactionRow('r6', SENDER_B, 'msg-1', '🔥', 'remove', '2026-12-31T10:00:06Z'),
      // SENDER_B removes sole 🤘 -> 🤘 disappears completely
      makeReactionRow('r7', SENDER_B, 'msg-1', '🤘', 'remove', '2026-12-31T10:00:07Z'),
    ]);

    expect(afterRemove['msg-1']['🔥'].count).toBe(2);
    expect(afterRemove['msg-1']['🔥'].userIds).not.toContain(SENDER_B.toLowerCase());
    expect(afterRemove['msg-1']['🤘']).toBeUndefined();

    // Backwards-compatible flat emoji helper still works
    expect(extractPersistedReactionEmojis(rows)['msg-1']).toEqual(
      expect.arrayContaining(['🔥', '🤘'])
    );
  });

  it('emits add when tapping another user emoji and remove only when current user already reacted', () => {
    const initial: ThreadReactionsMap = {
      'msg-42': {
        '🔥': { count: 1, userIds: [SENDER_A.toLowerCase()] },
      },
    };

    // Current user taps 🔥 that only SENDER_A had added -> emits 'add' and count becomes 2
    const step1 = applyOptimisticReactionToggle(initial, 'msg-42', '🔥', USER_ME);
    expect(step1.action).toBe('add');
    expect(step1.nextReactions['msg-42']['🔥'].count).toBe(2);
    expect(step1.nextReactions['msg-42']['🔥'].userIds).toEqual(
      expect.arrayContaining([SENDER_A.toLowerCase(), USER_ME.toLowerCase()])
    );

    // Current user taps 🔥 again -> emits 'remove' and count drops back to 1 (SENDER_A kept)
    const step2 = applyOptimisticReactionToggle(step1.nextReactions, 'msg-42', '🔥', USER_ME);
    expect(step2.action).toBe('remove');
    expect(step2.nextReactions['msg-42']['🔥'].count).toBe(1);
    expect(step2.nextReactions['msg-42']['🔥'].userIds).toEqual([SENDER_A.toLowerCase()]);

    // SENDER_A removes the sole remaining 🔥 -> emoji entry is deleted
    const step3 = applyOptimisticReactionToggle(step2.nextReactions, 'msg-42', '🔥', SENDER_A);
    expect(step3.action).toBe('remove');
    expect(step3.nextReactions['msg-42']['🔥']).toBeUndefined();
  });
});

describe('Inbox Hardening Batch 2: Static integration contracts', () => {
  let inboxSource = '';
  let socialRouteSource = '';

  beforeEach(() => {
    if (!inboxSource) {
      inboxSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/messaging/InboxTerminal.tsx'),
        'utf8'
      );
      socialRouteSource = fs.readFileSync(
        path.resolve(process.cwd(), 'server/routes/social.ts'),
        'utf8'
      );
    }
  });

  it('wires Requests filter tab, Accept/Ignore/Block actions, and deferred read receipts in InboxTerminal', () => {
    expect(inboxSource).toContain("id: 'requests'");
    expect(inboxSource).toContain('handleAcceptRequest');
    expect(inboxSource).toContain('handleIgnoreRequest');
    expect(inboxSource).toContain('handleBlockRequest');
    expect(inboxSource).toContain('applyOptimisticReactionToggle');
    expect(inboxSource).toContain('isSelectedPendingRequest');
  });

  it('suppresses notifications and push alerts on restricted/cold gatekeeper DMs in server/routes/social.ts', () => {
    expect(socialRouteSource).toContain('evaluateRecipientRequestOrRestricted');
    expect(socialRouteSource).toContain('restricted_profiles');
    expect(socialRouteSource).toContain('gatekeeper_setting');
    expect(socialRouteSource).toContain('!recipientDeliveryGate.isRestricted');
    expect(socialRouteSource).toContain('!recipientDeliveryGate.isColdRequest');
  });
});
