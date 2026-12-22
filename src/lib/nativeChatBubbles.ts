import { Capacitor } from '@capacitor/core';
import {
  readScopedStorageItem,
  writeScopedStorageItem,
  resolveActiveAuthScopeId,
} from '../utils/scopedStorage';

export interface NativeBubbleStatus {
  isNativeAndroid: boolean;
  supported: boolean;
  apiLevel: number;
  notificationsEnabled: boolean;
  bubblesAllowed: boolean;
  bubblePreference: 'all' | 'selected' | 'none' | 'unsupported';
  channelCanBubble: boolean;
  userEnabledPref: boolean;
}

export interface PendingNativeDirectReply {
  threadId: string;
  senderId?: string;
  groupId?: string;
  groupName?: string;
  replyText: string;
  workspaceType?: string;
  bandId?: string;
  promoterId?: string;
  recipientWorkspaceType?: string;
  recipientEntityId?: string;
  timestamp: number;
}

interface AndroidChatBubbleBridge {
  getBubbleStatusJson?: () => string;
  openBubbleSettings?: () => boolean;
  openChannelSettings?: () => boolean;
  triggerTestBubble?: (senderName: string, messageText: string, workspaceType: string) => boolean;
  clearThreadBubble?: (threadId: string) => void;
  setBubblesEnabledPref?: (enabled: boolean) => void;
  isBubblesEnabledPref?: () => boolean;
  consumePendingDirectRepliesJson?: () => string;
}

interface AndroidBubbleWindowBridge {
  expandToMainApp?: (payloadJson: string) => boolean;
  closeBubble?: () => void;
}

const BUBBLE_PREF_STORAGE_BASE = 'nexus_android_bubbles_enabled';

function getBubbleBridge(): AndroidChatBubbleBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).NexusNativeChatBubble;
  return bridge && typeof bridge === 'object' ? (bridge as AndroidChatBubbleBridge) : null;
}

function getBubbleWindowBridge(): AndroidBubbleWindowBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).NexusNativeBubbleWindow;
  return bridge && typeof bridge === 'object' ? (bridge as AndroidBubbleWindowBridge) : null;
}

export function isNativeAndroidPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return Boolean(getBubbleBridge());
  }
}

export function isRunningInAndroidBubbleWindow(): boolean {
  if (typeof window === 'undefined') return false;
  if (getBubbleWindowBridge()) return true;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('bubbleMode') === '1' || (window as any).__NEXUS_BUBBLE_MODE === true;
  } catch {
    return (window as any).__NEXUS_BUBBLE_MODE === true;
  }
}

export function getStoredBubbleEnabledPref(): boolean {
  const bridge = getBubbleBridge();
  if (bridge?.isBubblesEnabledPref) {
    try {
      return Boolean(bridge.isBubblesEnabledPref());
    } catch {
      // fall through to scopedStorage
    }
  }
  const scopeId = resolveActiveAuthScopeId();
  const raw = readScopedStorageItem(BUBBLE_PREF_STORAGE_BASE, scopeId);
  if (raw === 'false') return false;
  return true;
}

export function setNativeBubblesEnabled(enabled: boolean): boolean {
  const scopeId = resolveActiveAuthScopeId();
  writeScopedStorageItem(BUBBLE_PREF_STORAGE_BASE, enabled ? 'true' : 'false', scopeId);
  const bridge = getBubbleBridge();
  if (bridge?.setBubblesEnabledPref) {
    try {
      bridge.setBubblesEnabledPref(Boolean(enabled));
    } catch (err) {
      console.warn('[NativeChatBubbles] Failed updating native bubble preference:', err);
    }
  }
  return Boolean(enabled);
}

export function getNativeBubbleStatus(): NativeBubbleStatus {
  const isAndroid = isNativeAndroidPlatform();
  const userPref = getStoredBubbleEnabledPref();
  const bridge = getBubbleBridge();

  if (!isAndroid || !bridge?.getBubbleStatusJson) {
    return {
      isNativeAndroid: isAndroid,
      supported: false,
      apiLevel: 0,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'unsupported',
      channelCanBubble: false,
      userEnabledPref: userPref,
    };
  }

  try {
    const raw = bridge.getBubbleStatusJson();
    const parsed = raw ? JSON.parse(raw) : {};
    const prefRaw = String(parsed.bubblePreference || 'unsupported').toLowerCase();
    const bubblePreference: NativeBubbleStatus['bubblePreference'] =
      prefRaw === 'all' || prefRaw === 'selected' || prefRaw === 'none'
        ? prefRaw
        : 'unsupported';

    return {
      isNativeAndroid: true,
      supported: Boolean(parsed.supported),
      apiLevel: Number(parsed.apiLevel || 0),
      notificationsEnabled: Boolean(parsed.notificationsEnabled),
      bubblesAllowed: Boolean(parsed.bubblesAllowed),
      bubblePreference,
      channelCanBubble: Boolean(parsed.channelCanBubble),
      userEnabledPref:
        typeof parsed.userEnabledPref === 'boolean' ? parsed.userEnabledPref : userPref,
    };
  } catch (err) {
    console.warn('[NativeChatBubbles] Failed reading native bubble status:', err);
    return {
      isNativeAndroid: isAndroid,
      supported: false,
      apiLevel: 0,
      notificationsEnabled: false,
      bubblesAllowed: false,
      bubblePreference: 'unsupported',
      channelCanBubble: false,
      userEnabledPref: userPref,
    };
  }
}

export function openAndroidBubbleSettings(): boolean {
  const bridge = getBubbleBridge();
  if (!bridge?.openBubbleSettings) return false;
  try {
    return Boolean(bridge.openBubbleSettings());
  } catch (err) {
    console.warn('[NativeChatBubbles] Failed opening Android bubble settings:', err);
    return false;
  }
}

export function openAndroidBubbleChannelSettings(): boolean {
  const bridge = getBubbleBridge();
  if (!bridge?.openChannelSettings) return false;
  try {
    return Boolean(bridge.openChannelSettings());
  } catch (err) {
    console.warn('[NativeChatBubbles] Failed opening Android bubble channel settings:', err);
    return false;
  }
}

export function triggerNativeTestBubble(options?: {
  senderName?: string;
  message?: string;
  workspaceType?: string;
}): boolean {
  const bridge = getBubbleBridge();
  if (!bridge?.triggerTestBubble) return false;
  try {
    const sender = String(options?.senderName || 'Nexus Dispatch').slice(0, 60);
    const msg = String(
      options?.message || 'Floating chat bubble active. Tap to reply or expand into Inbox.'
    ).slice(0, 180);
    const ws = String(options?.workspaceType || 'personal').slice(0, 32);
    return Boolean(bridge.triggerTestBubble(sender, msg, ws));
  } catch (err) {
    console.warn('[NativeChatBubbles] Failed triggering test bubble:', err);
    return false;
  }
}

export function clearNativeThreadBubble(threadId?: string | null): void {
  if (!threadId) return;
  const bridge = getBubbleBridge();
  if (!bridge?.clearThreadBubble) return;
  try {
    bridge.clearThreadBubble(String(threadId).trim());
  } catch {
    // non-fatal
  }
}

export function expandBubbleWindowToMainApp(payload?: Record<string, any>): boolean {
  const windowBridge = getBubbleWindowBridge();
  if (!windowBridge?.expandToMainApp) return false;
  try {
    return Boolean(windowBridge.expandToMainApp(JSON.stringify(payload || {})));
  } catch (err) {
    console.warn('[NativeChatBubbles] Failed expanding bubble to main app:', err);
    return false;
  }
}

export function consumePendingNativeDirectReplies(): PendingNativeDirectReply[] {
  const bridge = getBubbleBridge();
  if (!bridge?.consumePendingDirectRepliesJson) return [];
  try {
    const raw = bridge.consumePendingDirectRepliesJson();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) =>
        item &&
        typeof item === 'object' &&
        typeof item.replyText === 'string' &&
        item.replyText.trim().length > 0 &&
        (typeof item.threadId === 'string' || typeof item.senderId === 'string')
    );
  } catch {
    return [];
  }
}
