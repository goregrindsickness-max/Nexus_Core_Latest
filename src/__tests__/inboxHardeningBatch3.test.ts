import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  tokenizeMessageTextWithLinks,
  parseNexusSmartLinkPreview,
  extractNexusSmartPreviewsFromText,
} from '../utils/chatLinkPreviewUtils';
import {
  buildCanonicalThreadPinKey,
  buildPinnedMessageSnippet,
  upsertThreadPinList,
  removeThreadPinFromList,
  type ThreadPinRecord,
} from '../utils/inboxModerationHelpers';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('Inbox Hardening Batch 3: URL sanitization & auto-linkifying', () => {
  it('tokenizes http/https URLs cleanly while stripping trailing prose punctuation', () => {
    const segs = tokenizeMessageTextWithLinks(
      'Load-in is 6pm at https://nexus-core.app/show/fest-2026! Flyer: http://example.com/flyer.png, see you there.'
    );
    expect(segs).toEqual([
      { type: 'text', value: 'Load-in is 6pm at ' },
      {
        type: 'link',
        label: 'https://nexus-core.app/show/fest-2026',
        href: 'https://nexus-core.app/show/fest-2026',
      },
      { type: 'text', value: '! Flyer: ' },
      {
        type: 'link',
        label: 'http://example.com/flyer.png',
        href: 'http://example.com/flyer.png',
      },
      { type: 'text', value: ', see you there.' },
    ]);
  });

  it('preserves balanced parentheses inside URLs and strips unbalanced closing parens', () => {
    const segs = tokenizeMessageTextWithLinks(
      '(Check https://en.wikipedia.org/wiki/Death_metal_(music))'
    );
    expect(segs).toEqual([
      { type: 'text', value: '(Check ' },
      {
        type: 'link',
        label: 'https://en.wikipedia.org/wiki/Death_metal_(music)',
        href: 'https://en.wikipedia.org/wiki/Death_metal_(music)',
      },
      { type: 'text', value: ')' },
    ]);
  });

  it('never linkifies javascript:, data:, or vbscript: payloads', () => {
    const text = 'Try javascript:alert(1) or data:text/html,<script>alert(1)</script> or vbscript:msgbox(1)';
    const segs = tokenizeMessageTextWithLinks(text);
    expect(segs.every((s) => s.type === 'text')).toBe(true);
    expect(segs.map((s) => (s.type === 'text' ? s.value : '')).join('')).toBe(text);
  });
});

describe('Inbox Hardening Batch 3: Internal Nexus Core smart link previews', () => {
  it('detects shows/events and enriches title/subtitle from in-memory cached shows', () => {
    const preview = parseNexusSmartLinkPreview(
      'https://nexus-core.app/pay?show_id=show-99',
      {
        shows: [
          {
            id: 'show-99',
            title: 'Brutal Fest LA',
            venue: '1720 Warehouse',
            city: 'Los Angeles, CA',
            date: '2026-10-31',
          },
        ],
      }
    );
    expect(preview).toEqual({
      kind: 'show',
      badge: 'Show / Event',
      title: 'Brutal Fest LA',
      subtitle: '1720 Warehouse · Los Angeles, CA · 2026-10-31',
      href: 'https://nexus-core.app/pay?show_id=show-99',
      entityId: 'show-99',
      slug: 'show-99',
    });
  });

  it('detects band, label, and merch drop Nexus Core links purely client-side', () => {
    const band = parseNexusSmartLinkPreview('https://nexus-core.app/band/cranial-impalement');
    expect(band?.kind).toBe('band');
    expect(band?.badge).toBe('Band');
    expect(band?.title).toBe('Cranial Impalement');

    const label = parseNexusSmartLinkPreview('https://nexus-core.app/label/brutal-mind');
    expect(label?.kind).toBe('label');
    expect(label?.badge).toBe('Label');
    expect(label?.title).toBe('Brutal Mind');

    const merch = parseNexusSmartLinkPreview(
      'https://app.nexus-core.app/pay?checkout_mode=merch&item_name=Tour+Hoodie&band_name=Goregrinder',
      { appOrigin: 'https://app.nexus-core.app' }
    );
    expect(merch?.kind).toBe('merch');
    expect(merch?.badge).toBe('Merch Drop');
    expect(merch?.title).toBe('Tour Hoodie');
    expect(merch?.subtitle).toContain('Goregrinder');
  });

  it('ignores external non-Nexus URLs and deduplicates/caps extracted previews', () => {
    const text = [
      'External https://bandcamp.com/album/demo',
      'Show https://nexus-core.app/show/underground-slam',
      'Dup https://nexus-core.app/show/underground-slam',
      'Band https://nexus-core.app/band/flesh-protocol',
      'Merch https://nexus-core.app/merch/limited-longsleeve',
    ].join('\n');

    const previews = extractNexusSmartPreviewsFromText(text, undefined, 2);
    expect(previews).toHaveLength(2);
    expect(previews[0].kind).toBe('show');
    expect(previews[1].kind).toBe('band');
  });
});

describe('Inbox Hardening Batch 3: Pin banner state helpers', () => {
  it('computes identical symmetric canonical pin keys for both DM participants', () => {
    const keyFromA = buildCanonicalThreadPinKey({ contactId: USER_B }, USER_A);
    const keyFromB = buildCanonicalThreadPinKey({ contactId: USER_A }, USER_B);
    expect(keyFromA).toBe(`dm:${USER_A}:${USER_B}`);
    expect(keyFromB).toBe(keyFromA);

    expect(
      buildCanonicalThreadPinKey({ contactId: 'grp_tour_bus_01', isGroup: true }, USER_A)
    ).toBe('grp_tour_bus_01');

    expect(
      buildCanonicalThreadPinKey(
        { contactId: `ws::band::b1::${USER_A}`, isInternalWorkspace: true },
        USER_A
      )
    ).toBe(`ws:${USER_A}:ws::band::b1::${USER_A}`);
  });

  it('builds clean snippets for text, offers, audio, attachments, and flyers', () => {
    expect(
      buildPinnedMessageSnippet({ textContent: '  Load-in 5:30 PM\nDoor split 80/20  ' })
    ).toBe('Load-in 5:30 PM Door split 80/20');

    const longText = 'A'.repeat(180);
    const truncated = buildPinnedMessageSnippet({ textContent: longText });
    expect(truncated.length).toBe(140);
    expect(truncated.endsWith('...')).toBe(true);

    expect(
      buildPinnedMessageSnippet({ offerCard: { title: 'Weekend Routing', venue: 'The Echoplex' } })
    ).toBe('Weekend Routing · The Echoplex');
    expect(buildPinnedMessageSnippet({ audioCard: { title: 'Master_v3' } })).toBe('Audio: Master_v3');
    expect(buildPinnedMessageSnippet({ attachment: { name: 'stage_plot.pdf' } })).toBe(
      'File: stage_plot.pdf'
    );
    expect(buildPinnedMessageSnippet({ mediaUrl: 'https://cdn.example/flyer.jpg' })).toBe(
      'Shared photo / flyer'
    );
  });

  it('upserts and removes thread pins cleanly without duplicates', () => {
    const pin1: ThreadPinRecord = {
      thread_key: `dm:${USER_A}:${USER_B}`,
      message_id: 'msg-1',
      pinned_by: USER_A,
      snippet: 'Load-in 5pm',
      created_at: '2026-12-31T10:00:00Z',
    };
    const pin2: ThreadPinRecord = {
      thread_key: `dm:${USER_A}:${USER_B}`,
      message_id: 'msg-2',
      pinned_by: USER_B,
      snippet: 'Door split 80/20',
      created_at: '2026-12-31T10:05:00Z',
    };

    const list1 = upsertThreadPinList([], pin1);
    const list2 = upsertThreadPinList(list1, pin2);
    expect(list2.map((p) => p.message_id)).toEqual(['msg-2', 'msg-1']);

    // Re-pinning msg-1 promotes it to the top without duplicating
    const list3 = upsertThreadPinList(list2, { ...pin1, snippet: 'Load-in 6pm' });
    expect(list3.map((p) => p.message_id)).toEqual(['msg-1', 'msg-2']);
    expect(list3[0].snippet).toBe('Load-in 6pm');

    const list4 = removeThreadPinFromList(list3, 'msg-1');
    expect(list4.map((p) => p.message_id)).toEqual(['msg-2']);
  });
});

describe('Inbox Hardening Batch 3: SQL migration & UI integration contracts', () => {
  it('defines idempotent public.thread_pins migration with participant-scoped RLS', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261231_inbox_thread_pins.sql'),
      'utf8'
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.thread_pins');
    expect(sql).toContain('UNIQUE (thread_key, message_id)');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('is_thread_pin_participant');
    expect(sql).toContain('auth.uid()::text = pinned_by::text');
  });

  it('wires safe auto-linkification, Nexus previews, pinning, and real audio duration in InboxTerminal', () => {
    const inboxSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/messaging/InboxTerminal.tsx'),
      'utf8'
    );
    const overlaysSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/messaging/InboxMessageOverlays.tsx'),
      'utf8'
    );

    expect(inboxSource).not.toContain('dangerouslySetInnerHTML');
    expect(inboxSource).not.toContain('durationSec: 120');
    expect(inboxSource).toContain('readAudioFileDurationSec');
    expect(inboxSource).toContain('renderAutoLinkifiedText');
    expect(inboxSource).toContain('extractNexusSmartPreviewsFromText');
    expect(inboxSource).toContain('handleTogglePinMessage');
    expect(inboxSource).toContain('handleJumpToPinnedMessage');
    expect(inboxSource).toContain('rel="noopener noreferrer"');

    expect(overlaysSource).toContain('Pin message');
    expect(overlaysSource).toContain('Unpin message');
  });
});
