import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { capState, localPluginMocks } = vi.hoisted(() => ({
  capState: {
    isNative: false,
    platform: 'web' as 'android' | 'ios' | 'web',
    availablePlugins: new Set<string>(['LocalNotifications']),
  },
  localPluginMocks: {
    createChannel: vi.fn(async () => {}),
    checkPermissions: vi.fn(async () => ({ display: 'granted' })),
    requestPermissions: vi.fn(async () => ({ display: 'granted' })),
    schedule: vi.fn(async (_opts?: any) => ({ notifications: [] })),
    cancel: vi.fn(async (_opts?: any) => {}),
  },
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => capState.isNative,
    getPlatform: () => capState.platform,
    isPluginAvailable: (name: string) => capState.availablePlugins.has(name),
  },
}));

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: localPluginMocks,
}));

import {
  buildReadinessSchedulePlan,
  clearAllWebReadinessTimers,
  computeUrgentReadinessBanner,
  formatReadinessNotificationCopy,
  loadBandReadinessPrefs,
  saveBandReadinessPrefs,
  syncBandReadinessReminders,
  triggerTestReadinessAlert,
} from '../utils/showReadinessReminders';
import { ChecklistItem, Show } from '../types';

function makeLocalDateString(msFromNow: number, nowMs: number): { date: string; time: string } {
  const dt = new Date(nowMs + msFromNow);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  const hours = String(dt.getHours()).padStart(2, '0');
  const mins = String(dt.getMinutes()).padStart(2, '0');
  return { date: `${year}-${month}-${day}`, time: `${hours}:${mins}` };
}

describe('Show Readiness Reminder System', () => {
  const originalNotification = (globalThis as any).Notification;
  const originalWindowNotification = (globalThis as any).window?.Notification;

  beforeEach(() => {
    localStorage.clear();
    clearAllWebReadinessTimers();
    capState.isNative = false;
    capState.platform = 'web';
    capState.availablePlugins = new Set(['LocalNotifications']);
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearAllWebReadinessTimers();
    if (originalNotification === undefined) {
      delete (globalThis as any).Notification;
    } else {
      (globalThis as any).Notification = originalNotification;
    }
    if ((globalThis as any).window) {
      if (originalWindowNotification === undefined) {
        delete (globalThis as any).window.Notification;
      } else {
        (globalThis as any).window.Notification = originalWindowNotification;
      }
    }
  });

  it('persists reminder preferences independently per band', () => {
    saveBandReadinessPrefs('band-a', { enabled: true, timings: ['48h', '24h'] });
    saveBandReadinessPrefs('band-b', { enabled: false, timings: ['4h'] });

    expect(loadBandReadinessPrefs('band-a')).toEqual({ enabled: true, timings: ['48h', '24h'] });
    expect(loadBandReadinessPrefs('band-b')).toEqual({ enabled: false, timings: ['4h'] });
    expect(loadBandReadinessPrefs('band-c')).toEqual({ enabled: false, timings: ['24h'] });
  });

  it('formats readiness notification copy cleanly with band, timing, location, and unchecked count', () => {
    const copy = formatReadinessNotificationCopy({
      bandName: 'Void Echo',
      timingLabel: '24h',
      locationLabel: 'Austin, TX',
      uncheckedCount: 3,
    });
    expect(copy.title).toBe('Void Echo · Show in 24h (Austin, TX)');
    expect(copy.body).toBe('You have 3 unchecked tasks left on your Core Checklist before load-in.');

    const singular = formatReadinessNotificationCopy({
      bandName: 'Void Echo',
      timingLabel: '4h',
      locationLabel: 'Denver, CO',
      uncheckedCount: 1,
    });
    expect(singular.body).toBe('You have 1 unchecked task left on your Core Checklist before load-in.');
  });

  it('schedules native LocalNotifications for incomplete shows and cancels automatically upon 100% STAGE READY', async () => {
    capState.isNative = true;
    capState.platform = 'android';

    const nowMs = new Date(2026, 6, 10, 12, 0, 0).getTime();
    const in30h = makeLocalDateString(30 * 3600 * 1000, nowMs);
    const in50h = makeLocalDateString(50 * 3600 * 1000, nowMs);

    const shows: Show[] = [
      {
        id: 'show-band-1',
        created_at: '2026-07-01T00:00:00.000Z',
        name: 'Mohawk',
        venue_name: 'Mohawk',
        city: 'Austin',
        state_province: 'TX',
        date: in30h.date,
        load_in_time: in30h.time,
        status: 'Upcoming',
        band_id: 'band-1',
      },
      {
        id: 'show-other-band',
        created_at: '2026-07-01T00:00:00.000Z',
        name: 'Other Venue',
        venue_name: 'Other Venue',
        city: 'Dallas',
        state_province: 'TX',
        date: in50h.date,
        load_in_time: in50h.time,
        status: 'Upcoming',
        band_id: 'band-2',
      },
    ];

    const incompleteItems: ChecklistItem[] = [
      {
        id: 'c1',
        text: 'Check IEM packs',
        completed: false,
        created_at: '2026-07-01T00:00:00.000Z',
        band_id: 'band-1',
      },
      {
        id: 'c2',
        text: 'Pack merch float',
        completed: true,
        created_at: '2026-07-01T00:00:00.000Z',
        band_id: 'band-1',
      },
    ];

    const firstSync = await syncBandReadinessReminders({
      shows,
      checklistItems: incompleteItems,
      activeBandId: 'band-1',
      bandName: 'Neon Crypt',
      prefs: { enabled: true, timings: ['24h', '4h'] },
      nowMs,
    });

    expect(firstSync.mode).toBe('native');
    expect(firstSync.scheduledCount).toBe(2);
    expect(localPluginMocks.schedule).toHaveBeenCalledTimes(1);
    const scheduledBatch = (localPluginMocks.schedule.mock.calls[0][0] as any).notifications;
    expect(scheduledBatch).toHaveLength(2);
    expect(scheduledBatch[0].title).toBe('Neon Crypt · Show in 24h (Austin, TX)');
    expect(scheduledBatch[0].body).toBe(
      'You have 1 unchecked task left on your Core Checklist before load-in.'
    );

    // Mark all tasks completed -> 100% STAGE READY -> cancels scheduled reminders automatically
    const completedItems = incompleteItems.map((i) => ({ ...i, completed: true }));
    const secondSync = await syncBandReadinessReminders({
      shows,
      checklistItems: completedItems,
      activeBandId: 'band-1',
      bandName: 'Neon Crypt',
      prefs: { enabled: true, timings: ['24h', '4h'] },
      nowMs,
    });

    expect(secondSync.scheduledCount).toBe(0);
    expect(secondSync.cancelledCount).toBe(2);
    expect(localPluginMocks.cancel).toHaveBeenCalledTimes(1);
  });

  it('falls back safely when Web Notification permissions are denied or unsupported', async () => {
    capState.isNative = false;
    delete (globalThis as any).Notification;
    if ((globalThis as any).window) {
      delete (globalThis as any).window.Notification;
    }

    const nowMs = new Date(2026, 6, 10, 12, 0, 0).getTime();
    const in12h = makeLocalDateString(12 * 3600 * 1000, nowMs);
    const shows: Show[] = [
      {
        id: 'show-1',
        created_at: '2026-07-01T00:00:00.000Z',
        name: 'The Echo',
        venue_name: 'The Echo',
        city: 'Los Angeles',
        state_province: 'CA',
        date: in12h.date,
        load_in_time: in12h.time,
        status: 'Upcoming',
        band_id: 'band-1',
      },
    ];
    const items: ChecklistItem[] = [
      { id: 't1', text: 'Load amp heads', completed: false, created_at: '2026-07-01', band_id: 'band-1' },
    ];

    const resUnsupported = await syncBandReadinessReminders({
      shows,
      checklistItems: items,
      activeBandId: 'band-1',
      bandName: 'Riot Static',
      prefs: { enabled: true, timings: ['24h'] },
      nowMs,
    });
    expect(resUnsupported.mode).toBe('none');
    expect(resUnsupported.scheduledCount).toBe(0);

    // Now simulate denied Web Notification permission
    const DeniedNotificationMock: any = vi.fn();
    DeniedNotificationMock.permission = 'denied';
    DeniedNotificationMock.requestPermission = vi.fn(async () => 'denied');
    (globalThis as any).Notification = DeniedNotificationMock;
    (globalThis as any).window.Notification = DeniedNotificationMock;

    const resDenied = await syncBandReadinessReminders({
      shows,
      checklistItems: items,
      activeBandId: 'band-1',
      bandName: 'Riot Static',
      prefs: { enabled: true, timings: ['24h'] },
      nowMs,
    });
    expect(resDenied.mode).toBe('web');
    expect(resDenied.scheduledCount).toBe(0);

    // Test alert preview also falls back cleanly to in-app
    const preview = await triggerTestReadinessAlert({
      shows,
      checklistItems: items,
      activeBandId: 'band-1',
      bandName: 'Riot Static',
    });
    expect(preview.deliveredVia).toBe('in-app');
    expect(preview.title).toBe('Riot Static · Show in 24h (Los Angeles, CA)');
  });

  it('triggers Web Notification when granted and suppresses urgent banner once Stage Ready', async () => {
    const NotificationMock: any = vi.fn();
    NotificationMock.permission = 'granted';
    NotificationMock.requestPermission = vi.fn(async () => 'granted');
    (globalThis as any).Notification = NotificationMock;
    (globalThis as any).window.Notification = NotificationMock;

    const nowMs = new Date(2026, 6, 10, 12, 0, 0).getTime();
    const in18h = makeLocalDateString(18 * 3600 * 1000, nowMs);

    const shows: Show[] = [
      {
        id: 'show-18h',
        created_at: '2026-07-01T00:00:00.000Z',
        name: 'Neumos',
        venue_name: 'Neumos',
        city: 'Seattle',
        state_province: 'WA',
        date: in18h.date,
        load_in_time: in18h.time,
        status: 'Upcoming',
        band_id: 'band-1',
      },
    ];
    const items: ChecklistItem[] = [
      { id: 't1', text: 'Print setlists', completed: false, created_at: '2026-07-01', band_id: 'band-1' },
      { id: 't2', text: 'Check merch POS', completed: true, created_at: '2026-07-01', band_id: 'band-1' },
    ];

    // Urgent banner is active within 48h while < 100% cleared
    const bannerActive = computeUrgentReadinessBanner({
      shows,
      checklistItems: items,
      activeBandId: 'band-1',
      nowMs,
    });
    expect(bannerActive).not.toBeNull();
    expect(bannerActive?.uncheckedTasks).toBe(1);

    // 24h window is already active since show is 18h away -> dispatches Web Notification once
    const syncRes = await syncBandReadinessReminders({
      shows,
      checklistItems: items,
      activeBandId: 'band-1',
      bandName: 'Riot Static',
      prefs: { enabled: true, timings: ['24h'] },
      nowMs,
    });
    expect(syncRes.mode).toBe('web');
    expect(syncRes.scheduledCount).toBe(1);
    expect(NotificationMock).toHaveBeenCalledTimes(1);
    expect(NotificationMock).toHaveBeenCalledWith(
      'Riot Static · Show in 24h (Seattle, WA)',
      expect.objectContaining({
        body: 'You have 1 unchecked task left on your Core Checklist before load-in.',
      })
    );

    // Once all items are completed, urgent banner disappears and schedule plan yields 0 notifications
    const allDone = items.map((i) => ({ ...i, completed: true }));
    expect(
      computeUrgentReadinessBanner({
        shows,
        checklistItems: allDone,
        activeBandId: 'band-1',
        nowMs,
      })
    ).toBeNull();

    const plan = buildReadinessSchedulePlan({
      shows,
      checklistItems: allDone,
      activeBandId: 'band-1',
      bandName: 'Riot Static',
      prefs: { enabled: true, timings: ['48h', '24h', '4h'] },
      nowMs,
    });
    expect(plan.scheduled).toHaveLength(0);
    expect(plan.suppressedShowIds).toContain('show-18h');
  });
});
