import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ChecklistItem, Show } from '../types';
import { ANDROID_CHANNEL_ID, initAndroidNotificationChannel } from '../lib/pushClient';

export type ReadinessTimingKey = '48h' | '24h' | '4h';

export const READINESS_TIMING_OPTIONS: Array<{
  key: ReadinessTimingKey;
  label: string;
  hoursBefore: number;
  shortLabel: string;
}> = [
  { key: '48h', label: '48h Before', hoursBefore: 48, shortLabel: '48h' },
  { key: '24h', label: '24h Before', hoursBefore: 24, shortLabel: '24h' },
  { key: '4h', label: 'Day-Of (4h Prior)', hoursBefore: 4, shortLabel: '4h' },
];

export interface BandReadinessPreferences {
  enabled: boolean;
  timings: ReadinessTimingKey[];
}

export const DEFAULT_READINESS_PREFS: BandReadinessPreferences = {
  enabled: false,
  timings: ['24h'],
};

export interface ShowReadinessCandidate {
  show: Show;
  showStartMs: number;
  msUntilShow: number;
  totalTasks: number;
  completedTasks: number;
  uncheckedTasks: number;
  completionPct: number;
  isStageReady: boolean;
  locationLabel: string;
}

export interface ScheduledReadinessPlanItem {
  notifId: number;
  showId: string;
  timing: ReadinessTimingKey;
  triggerAtMs: number;
  title: string;
  body: string;
  dedupeKey: string;
}

export function getReadinessPrefsStorageKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean
    ? `nexus_core_band_${clean}_checklist_readiness_prefs`
    : 'nexus_core_default_checklist_readiness_prefs';
}

export function getReadinessScheduledIdsKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean
    ? `nexus_core_band_${clean}_readiness_scheduled_ids`
    : 'nexus_core_default_readiness_scheduled_ids';
}

export function getReadinessFiredKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean
    ? `nexus_core_band_${clean}_readiness_fired_keys`
    : 'nexus_core_default_readiness_fired_keys';
}

export function loadBandReadinessPrefs(activeBandId?: string): BandReadinessPreferences {
  try {
    const raw = localStorage.getItem(getReadinessPrefsStorageKey(activeBandId));
    if (!raw) return { ...DEFAULT_READINESS_PREFS, timings: [...DEFAULT_READINESS_PREFS.timings] };
    const parsed = JSON.parse(raw);
    const validTimings = Array.isArray(parsed?.timings)
      ? parsed.timings.filter((t: any): t is ReadinessTimingKey =>
          t === '48h' || t === '24h' || t === '4h'
        )
      : [];
    return {
      enabled: Boolean(parsed?.enabled),
      timings: validTimings.length > 0 ? validTimings : ['24h'],
    };
  } catch (_) {
    return { ...DEFAULT_READINESS_PREFS, timings: [...DEFAULT_READINESS_PREFS.timings] };
  }
}

export function saveBandReadinessPrefs(
  activeBandId: string | undefined,
  prefs: BandReadinessPreferences
): void {
  try {
    localStorage.setItem(getReadinessPrefsStorageKey(activeBandId), JSON.stringify(prefs));
  } catch (_) {}
}

export function computeReadinessNotifId(seed: string): number {
  let hash = 5381;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) + hash) ^ seed.charCodeAt(i);
  }
  const positive = Math.abs(hash % 2147483000);
  return positive > 0 ? positive : 1;
}

function parseTimeParts(rawTime?: string): { hours: number; minutes: number } {
  const fallback = { hours: 18, minutes: 0 };
  if (!rawTime) return fallback;
  const trimmed = String(rawTime).trim();
  if (!trimmed) return fallback;

  const ampmMatch = trimmed.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    const meridiem = ampmMatch[3].toLowerCase();
    if (meridiem === 'pm' && h < 12) h += 12;
    if (meridiem === 'am' && h === 12) h = 0;
    if (!Number.isNaN(h) && !Number.isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return { hours: h, minutes: m };
    }
  }

  const h24Match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (!Number.isNaN(h) && !Number.isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return { hours: h, minutes: m };
    }
  }

  return fallback;
}

export function resolveShowStartTimestamp(show: Show): number | null {
  const rawDate = String(show.date || show.show_date || '').trim();
  if (!rawDate) return null;

  // Handle YYYY-MM-DD cleanly in local time so 48h/24h/4h calculations match user's local clock
  const ymd = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const timeStr = show.load_in_time || show.doors_time || show.set_time;
  const { hours, minutes } = parseTimeParts(timeStr);

  if (ymd) {
    const year = parseInt(ymd[1], 10);
    const month = parseInt(ymd[2], 10) - 1;
    const day = parseInt(ymd[3], 10);
    const dt = new Date(year, month, day, hours, minutes, 0, 0);
    const ts = dt.getTime();
    return Number.isFinite(ts) ? ts : null;
  }

  const parsed = Date.parse(rawDate);
  if (!Number.isFinite(parsed)) return null;
  const dt = new Date(parsed);
  dt.setHours(hours, minutes, 0, 0);
  return dt.getTime();
}

export function formatShowLocationLabel(show?: Show | null): string {
  if (!show) return 'Venue TBD';
  const city = String(show.city || '').trim();
  const state = String(show.state_province || '').trim();
  if (city && state) return `${city}, ${state}`;
  if (city) return city;
  if (state) return state;
  return String(show.venue_name || show.name || 'Venue TBD').trim() || 'Venue TBD';
}

export function formatTimeRemainingLabel(msUntilShow: number): string {
  if (msUntilShow <= 0) return 'Showtime now';
  const totalMinutes = Math.max(1, Math.round(msUntilShow / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days}d`;
  }
  if (hours >= 1) {
    return mins > 0 ? `in ${hours}h ${mins}m` : `in ${hours}h`;
  }
  return `in ${mins}m`;
}

export function formatReadinessNotificationCopy(params: {
  bandName: string;
  timingLabel: string;
  locationLabel: string;
  uncheckedCount: number;
}): { title: string; body: string } {
  const band = String(params.bandName || 'Artist').trim() || 'Artist';
  const timing = String(params.timingLabel || '24h').trim();
  const loc = String(params.locationLabel || 'Venue TBD').trim();
  const count = Math.max(0, params.uncheckedCount);
  const taskWord = count === 1 ? 'task' : 'tasks';

  return {
    title: `${band} · Show in ${timing} (${loc})`,
    body: `You have ${count} unchecked ${taskWord} left on your Core Checklist before load-in.`,
  };
}

export function isShowCancelledOrClosed(show: Show): boolean {
  if (show.is_settled) return true;
  const status = String(show.status || '').trim().toLowerCase();
  return (
    status === 'cancelled' ||
    status === 'canceled' ||
    status === 'closed' ||
    status === 'completed' ||
    status === 'archived' ||
    status === 'past'
  );
}

export function evaluateUpcomingShowsReadiness(params: {
  shows: Show[];
  checklistItems: ChecklistItem[];
  activeBandId?: string;
  nowMs?: number;
}): ShowReadinessCandidate[] {
  const { shows, checklistItems, activeBandId, nowMs = Date.now() } = params;
  const bandItems = (checklistItems || []).filter(
    (item) => !activeBandId || !item.band_id || String(item.band_id) === String(activeBandId)
  );

  const candidates: ShowReadinessCandidate[] = [];

  (shows || []).forEach((show) => {
    if (activeBandId && show.band_id && String(show.band_id) !== String(activeBandId)) {
      return;
    }
    if (isShowCancelledOrClosed(show)) return;

    const showStartMs = resolveShowStartTimestamp(show);
    if (showStartMs === null) return;
    const msUntilShow = showStartMs - nowMs;
    if (msUntilShow <= 0) return;

    const applicableItems = bandItems.filter(
      (item) => !item.show_id || String(item.show_id) === String(show.id)
    );
    const totalTasks = applicableItems.length;
    const completedTasks = applicableItems.filter((i) => i.completed).length;
    const uncheckedTasks = Math.max(0, totalTasks - completedTasks);
    const completionPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const isStageReady = totalTasks > 0 && completedTasks === totalTasks;

    candidates.push({
      show,
      showStartMs,
      msUntilShow,
      totalTasks,
      completedTasks,
      uncheckedTasks,
      completionPct,
      isStageReady,
      locationLabel: formatShowLocationLabel(show),
    });
  });

  candidates.sort((a, b) => a.showStartMs - b.showStartMs);
  return candidates;
}

export function computeUrgentReadinessBanner(params: {
  shows: Show[];
  checklistItems: ChecklistItem[];
  activeBandId?: string;
  nowMs?: number;
}): ShowReadinessCandidate | null {
  const candidates = evaluateUpcomingShowsReadiness(params);
  const fortyEightHoursMs = 48 * 60 * 60 * 1000;

  return (
    candidates.find(
      (c) => c.msUntilShow > 0 && c.msUntilShow <= fortyEightHoursMs && !c.isStageReady
    ) || null
  );
}

export function buildReadinessSchedulePlan(params: {
  shows: Show[];
  checklistItems: ChecklistItem[];
  activeBandId?: string;
  bandName: string;
  prefs: BandReadinessPreferences;
  nowMs?: number;
}): {
  scheduled: ScheduledReadinessPlanItem[];
  suppressedShowIds: string[];
} {
  const { shows, checklistItems, activeBandId, bandName, prefs, nowMs = Date.now() } = params;
  const candidates = evaluateUpcomingShowsReadiness({
    shows,
    checklistItems,
    activeBandId,
    nowMs,
  });

  const suppressedShowIds: string[] = [];
  const scheduled: ScheduledReadinessPlanItem[] = [];

  if (!prefs.enabled || prefs.timings.length === 0) {
    return {
      scheduled,
      suppressedShowIds: candidates.map((c) => c.show.id),
    };
  }

  candidates.forEach((candidate) => {
    // Suppress / cancel reminders automatically once 100% STAGE READY (or when zero unchecked tasks remain)
    if (candidate.isStageReady || candidate.uncheckedTasks <= 0) {
      suppressedShowIds.push(candidate.show.id);
      return;
    }

    prefs.timings.forEach((timingKey) => {
      const option = READINESS_TIMING_OPTIONS.find((o) => o.key === timingKey);
      if (!option) return;

      const offsetMs = option.hoursBefore * 60 * 60 * 1000;
      const triggerAtMs = candidate.showStartMs - offsetMs;
      // Skip windows whose show has already started
      if (candidate.showStartMs <= nowMs) return;

      const copy = formatReadinessNotificationCopy({
        bandName,
        timingLabel: option.shortLabel,
        locationLabel: candidate.locationLabel,
        uncheckedCount: candidate.uncheckedTasks,
      });

      const dedupeKey = `${activeBandId || 'default'}_${candidate.show.id}_${timingKey}`;
      scheduled.push({
        notifId: computeReadinessNotifId(`readiness_${dedupeKey}`),
        showId: candidate.show.id,
        timing: timingKey,
        triggerAtMs,
        title: copy.title,
        body: copy.body,
        dedupeKey,
      });
    });
  });

  return { scheduled, suppressedShowIds };
}

// Track active web setTimeout timers so re-syncing cancels stale timers cleanly
const activeWebTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function clearAllWebReadinessTimers(): void {
  for (const timer of activeWebTimers.values()) {
    clearTimeout(timer);
  }
  activeWebTimers.clear();
}

function readStoredIds(key: string): number[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : [];
  } catch (_) {
    return [];
  }
}

function writeStoredIds(key: string, ids: number[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch (_) {}
}

function readFiredKeys(activeBandId?: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(getReadinessFiredKey(activeBandId));
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function markKeyFired(activeBandId: string | undefined, dedupeKey: string): void {
  try {
    const existing = readFiredKeys(activeBandId);
    existing[dedupeKey] = true;
    localStorage.setItem(getReadinessFiredKey(activeBandId), JSON.stringify(existing));
  } catch (_) {}
}

export async function requestReadinessNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')) {
    try {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        perm = await LocalNotifications.requestPermissions();
      }
      return perm.display === 'granted' ? 'granted' : 'denied';
    } catch (_) {
      return 'denied';
    }
  }

  if ('Notification' in window) {
    try {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
      const result = await Notification.requestPermission();
      return result === 'granted' ? 'granted' : 'denied';
    } catch (_) {
      return 'denied';
    }
  }

  return 'unsupported';
}

export function getWebNotificationSupportStatus(): 'granted' | 'denied' | 'default' | 'native' | 'unsupported' {
  if (typeof window === 'undefined') return 'unsupported';
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')) {
    return 'native';
  }
  if ('Notification' in window) {
    return Notification.permission;
  }
  return 'unsupported';
}

function dispatchWebNotificationSafe(title: string, body: string, tag: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      icon: '/icon-192.png',
      tag,
    });
    return true;
  } catch (_) {
    return false;
  }
}

export async function syncBandReadinessReminders(params: {
  shows: Show[];
  checklistItems: ChecklistItem[];
  activeBandId?: string;
  bandName: string;
  prefs: BandReadinessPreferences;
  nowMs?: number;
}): Promise<{ scheduledCount: number; cancelledCount: number; mode: 'native' | 'web' | 'none' }> {
  const { shows, checklistItems, activeBandId, bandName, prefs, nowMs = Date.now() } = params;
  const { scheduled } = buildReadinessSchedulePlan({
    shows,
    checklistItems,
    activeBandId,
    bandName,
    prefs,
    nowMs,
  });

  // Always clear stale web timers before re-scheduling
  clearAllWebReadinessTimers();

  const scheduledKey = getReadinessScheduledIdsKey(activeBandId);
  const previousIds = readStoredIds(scheduledKey);

  // 1. Native Capacitor LocalNotifications path
  if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('LocalNotifications')
  ) {
    let cancelledCount = 0;
    try {
      const nextIdsSet = new Set(scheduled.map((s) => s.notifId));
      const idsToCancel = prefs.enabled
        ? previousIds.filter((id) => !nextIdsSet.has(id))
        : previousIds;

      if (idsToCancel.length > 0) {
        await LocalNotifications.cancel({
          notifications: idsToCancel.map((id) => ({ id })),
        });
        cancelledCount = idsToCancel.length;
      }

      if (!prefs.enabled || scheduled.length === 0) {
        writeStoredIds(scheduledKey, []);
        return { scheduledCount: 0, cancelledCount, mode: 'native' };
      }

      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        writeStoredIds(scheduledKey, []);
        return { scheduledCount: 0, cancelledCount, mode: 'native' };
      }

      await initAndroidNotificationChannel();

      const futureNotifications = scheduled.map((item) => ({
        id: item.notifId,
        title: item.title,
        body: item.body,
        channelId: ANDROID_CHANNEL_ID,
        schedule: {
          at: new Date(Math.max(nowMs + 1000, item.triggerAtMs)),
        },
        extra: {
          targetTab: 'home-v2',
          category: 'show_readiness',
          bandId: activeBandId || '',
          showId: item.showId,
          timing: item.timing,
        },
      }));

      await LocalNotifications.schedule({ notifications: futureNotifications });
      writeStoredIds(
        scheduledKey,
        scheduled.map((s) => s.notifId)
      );
      return { scheduledCount: futureNotifications.length, cancelledCount, mode: 'native' };
    } catch (_) {
      return { scheduledCount: 0, cancelledCount, mode: 'native' };
    }
  }

  // 2. Web Notification fallback path
  if (typeof window === 'undefined' || !('Notification' in window)) {
    writeStoredIds(scheduledKey, []);
    return { scheduledCount: 0, cancelledCount: previousIds.length, mode: 'none' };
  }

  if (!prefs.enabled || scheduled.length === 0 || Notification.permission !== 'granted') {
    writeStoredIds(scheduledKey, []);
    return { scheduledCount: 0, cancelledCount: previousIds.length, mode: 'web' };
  }

  const firedKeys = readFiredKeys(activeBandId);
  let scheduledCount = 0;
  const MAX_TIMEOUT_MS = 2147483647;

  scheduled.forEach((item) => {
    const delayMs = item.triggerAtMs - nowMs;
    if (delayMs <= 0) {
      // Reminder window is already open right now; fire once per (band, show, timing)
      if (!firedKeys[item.dedupeKey]) {
        const sent = dispatchWebNotificationSafe(item.title, item.body, item.dedupeKey);
        if (sent) {
          markKeyFired(activeBandId, item.dedupeKey);
          scheduledCount++;
        }
      }
      return;
    }

    if (delayMs <= MAX_TIMEOUT_MS) {
      const timer = setTimeout(() => {
        dispatchWebNotificationSafe(item.title, item.body, item.dedupeKey);
        markKeyFired(activeBandId, item.dedupeKey);
        activeWebTimers.delete(item.dedupeKey);
      }, delayMs);
      activeWebTimers.set(item.dedupeKey, timer);
      scheduledCount++;
    }
  });

  writeStoredIds(
    scheduledKey,
    scheduled.map((s) => s.notifId)
  );
  return { scheduledCount, cancelledCount: 0, mode: 'web' };
}

export async function triggerTestReadinessAlert(params: {
  shows: Show[];
  checklistItems: ChecklistItem[];
  activeBandId?: string;
  bandName: string;
}): Promise<{ title: string; body: string; deliveredVia: 'native' | 'web' | 'in-app' }> {
  const candidates = evaluateUpcomingShowsReadiness({
    shows: params.shows,
    checklistItems: params.checklistItems,
    activeBandId: params.activeBandId,
  });
  const next = candidates[0];
  const bandChecklistCount = (params.checklistItems || []).filter(
    (item) =>
      (!params.activeBandId || !item.band_id || String(item.band_id) === String(params.activeBandId)) &&
      !item.completed
  ).length;

  const copy = formatReadinessNotificationCopy({
    bandName: params.bandName,
    timingLabel: '24h',
    locationLabel: next ? next.locationLabel : 'Los Angeles, CA',
    uncheckedCount: next ? next.uncheckedTasks : Math.max(1, bandChecklistCount),
  });

  if (
    typeof window !== 'undefined' &&
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable('LocalNotifications')
  ) {
    try {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        perm = await LocalNotifications.requestPermissions();
      }
      if (perm.display === 'granted') {
        await initAndroidNotificationChannel();
        await LocalNotifications.schedule({
          notifications: [
            {
              id: computeReadinessNotifId(`readiness_test_${params.activeBandId || 'default'}`),
              title: copy.title,
              body: copy.body,
              channelId: ANDROID_CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 100) },
              extra: { targetTab: 'home-v2', category: 'show_readiness_test' },
            },
          ],
        });
        return { ...copy, deliveredVia: 'native' };
      }
    } catch (_) {}
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      if (Notification.permission === 'granted') {
        const sent = dispatchWebNotificationSafe(
          copy.title,
          copy.body,
          `readiness_test_${params.activeBandId || 'default'}`
        );
        if (sent) {
          return { ...copy, deliveredVia: 'web' };
        }
      }
    } catch (_) {}
  }

  return { ...copy, deliveredVia: 'in-app' };
}
