import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { useChatStore } from '../store/useChatStore';
import { useSessionStore } from '../store/useSessionStore';
import { getComposerRoleTheme } from '../components/social/composer/composerThemes';

const ROOT = process.cwd();

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('nexus_chat_read retirement -> useChatStore', () => {
  beforeEach(() => {
    useChatStore.getState().resetForLogout();
  });

  it('has zero remaining nexus_chat_read references in src/ or server/ production code', () => {
    const files = [
      ...collectSourceFiles(path.join(ROOT, 'src')),
      ...collectSourceFiles(path.join(ROOT, 'server')),
    ];
    const offending: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('nexus_chat_read')) {
        offending.push(path.relative(ROOT, file));
      }
    }
    expect(offending).toEqual([]);
  });

  it('markThreadReadLocal updates lastReadEvent, clears matching unread badges, and notifies subscribers without window.dispatchEvent', () => {
    const dispatchSpy = typeof window !== 'undefined' ? vi.spyOn(window, 'dispatchEvent') : null;
    const seenEvents: Array<{ chatId: string; scopeKey?: string | null; at: number } | null> = [];

    const unsub = useChatStore.subscribe((state, prev) => {
      if (state.lastReadEvent && state.lastReadEvent !== prev.lastReadEvent) {
        seenEvents.push(state.lastReadEvent);
      }
    });

    const threadA = '11111111-1111-1111-1111-111111111111';
    const threadB = '22222222-2222-2222-2222-222222222222';
    const me = '99999999-9999-9999-9999-999999999999';

    useChatStore.setState({
      messages: [
        { id: 'm1', sender_id: threadA, recipient_id: me, receiver_id: me, message: 'hi', is_read: false } as any,
        { id: 'm2', sender_id: threadB, recipient_id: me, receiver_id: me, message: 'yo', is_read: false } as any,
      ],
      allMessages: [
        { id: 'm1', sender_id: threadA, recipient_id: me, receiver_id: me, message: 'hi', is_read: false } as any,
        { id: 'm2', sender_id: threadB, recipient_id: me, receiver_id: me, message: 'yo', is_read: false } as any,
      ],
      unreadMessageIds: ['m1', 'm2'],
      totalUnreadCount: 2,
    });

    useChatStore.getState().markThreadReadLocal(threadA, 'band::test');
    unsub();

    const state = useChatStore.getState();
    expect(state.lastReadEvent).not.toBeNull();
    expect(state.lastReadEvent?.chatId).toBe(threadA);
    expect(state.lastReadEvent?.scopeKey).toBe('band::test');
    expect(typeof state.lastReadEvent?.at).toBe('number');
    expect(state.unreadMessageIds).toEqual(['m2']);
    expect(state.totalUnreadCount).toBe(1);
    expect(state.allMessages.find((m) => m.id === 'm1')?.is_read).toBe(true);
    expect(state.allMessages.find((m) => m.id === 'm2')?.is_read).toBe(false);
    expect(seenEvents).toHaveLength(1);
    expect(seenEvents[0]?.chatId).toBe(threadA);
    if (dispatchSpy) {
      expect(dispatchSpy).not.toHaveBeenCalled();
      dispatchSpy.mockRestore();
    }
  });

  it('resetForLogout clears lastReadEvent, unreadMessageIds, and totalUnreadCount cleanly', () => {
    useChatStore.setState({
      unreadMessageIds: ['m1', 'm2'],
      totalUnreadCount: 2,
      lastReadEvent: { chatId: 'thread-x', scopeKey: 'fan_only', at: Date.now() },
    });

    useChatStore.getState().resetForLogout(42);

    const state = useChatStore.getState();
    expect(state.lastReadEvent).toBeNull();
    expect(state.unreadMessageIds).toEqual([]);
    expect(state.totalUnreadCount).toBe(0);
    expect(state.activeSessionEpoch).toBe(42);
  });

  it('session logout automatically clears chat read-tracking state via subscription', () => {
    useSessionStore.setState({
      isLoggedOut: false,
      userProfile: { id: 'user-abc', email: 'test@example.com' } as any,
    });
    useChatStore.setState({
      unreadMessageIds: ['m9'],
      totalUnreadCount: 1,
      lastReadEvent: { chatId: 'partner-1', scopeKey: null, at: Date.now() },
    });

    useSessionStore.getState().logout();

    const chatState = useChatStore.getState();
    expect(chatState.lastReadEvent).toBeNull();
    expect(chatState.unreadMessageIds).toEqual([]);
    expect(chatState.totalUnreadCount).toBe(0);
  });
});

describe('CreatePostCard stateless extraction -> ComposerAttachmentsBar', () => {
  const barPath = path.join(ROOT, 'src/components/social/composer/ComposerAttachmentsBar.tsx');
  const cardPath = path.join(ROOT, 'src/components/social/CreatePostCard.tsx');

  it('exists as a stateless presentational component with no hooks or Supabase calls', () => {
    expect(fs.existsSync(barPath)).toBe(true);
    const barSource = fs.readFileSync(barPath, 'utf8');

    expect(barSource).toContain('export const ComposerAttachmentsBar');
    expect(barSource).toContain('ComposerThemeConfig');
    expect(barSource).not.toMatch(/\buse(State|Effect|Ref|Memo|Callback)\b/);
    expect(barSource).not.toMatch(/getSupabase|supabase/i);
  });

  it('is imported and rendered inside CreatePostCard.tsx with explicit theme prop', () => {
    const cardSource = fs.readFileSync(cardPath, 'utf8');
    expect(cardSource).toContain("import { ComposerAttachmentsBar } from './composer/ComposerAttachmentsBar';");
    expect(cardSource).toContain('<ComposerAttachmentsBar');
    expect(cardSource).toContain('theme={theme}');
  });

  it('preserves all 6 canonical workspace accents in composerThemes', () => {
    expect(getComposerRoleTheme('band').glowHex).toBe('#39ff14');
    expect(getComposerRoleTheme('promoter').glowHex).toBe('#facc15');
    expect(getComposerRoleTheme('label').glowHex).toBe('#f97316');
    expect(getComposerRoleTheme('creative').glowHex).toBe('#ec4899');
    expect(getComposerRoleTheme('fan_only').glowHex).toBe('#22d3ee');
    expect(getComposerRoleTheme('industry_pro').glowHex).toBe('#a855f7');
  });
});
