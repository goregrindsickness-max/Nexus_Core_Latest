import { describe, it, expect, beforeEach } from 'vitest';
import {
  CHECKLIST_PHASES,
  SHOW_TEMPLATE_PACKS,
  computeCrewRadarAlerts,
  getSavedListsStorageKey,
  normalizeChecklistPhase,
  normalizeChecklistPriority,
} from '../components/portals/Band/CoreChecklistPanel';
import {
  readScopedChecklistBank,
  readScopedChecklistItems,
  resolveChecklistScopeKey,
} from '../hooks/useTourNotes';
import { Show } from '../types';

describe('CoreChecklistPanel & band-scoped checklist state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defines all 6 show phases and 5 curated Show Template Packs', () => {
    expect(CHECKLIST_PHASES).toEqual([
      'GENERAL',
      'TRANSIT',
      'LOAD-IN',
      'SOUNDCHECK',
      'MERCH / SHOW',
      'LOAD-OUT',
    ]);
    expect(SHOW_TEMPLATE_PACKS).toHaveLength(5);
    SHOW_TEMPLATE_PACKS.forEach((pack) => {
      expect(CHECKLIST_PHASES).toContain(pack.phase);
      expect(pack.items.length).toBeGreaterThanOrEqual(4);
      pack.items.forEach((item) => {
        expect(['HIGH', 'MED', 'LOW']).toContain(item.priority);
        expect(CHECKLIST_PHASES).toContain(item.phase);
      });
    });
  });

  it('produces no hardcoded fallback alerts when a band has zero shows', () => {
    const alerts = computeCrewRadarAlerts([], 'band-alpha');
    expect(alerts).toEqual([]);
  });

  it('computes Crew Intel Radar alerts strictly from the active band shows', () => {
    const shows: Show[] = [
      {
        id: 'show-1',
        created_at: '2026-01-01T00:00:00.000Z',
        name: 'The Echo',
        band_id: 'band-alpha',
        date: '2026-06-15',
        city: 'Los Angeles',
        venue_name: 'The Echo',
        load_in_time: '17:00',
        curfew_time: '23:30',
        status: 'Upcoming',
        expected_attendance: '100-300',
      },
      {
        id: 'show-2',
        created_at: '2026-01-01T00:00:00.000Z',
        name: 'Saint Vitus Bar',
        band_id: 'band-beta',
        date: '2026-06-16',
        city: 'Brooklyn',
        venue_name: 'Saint Vitus Bar',
        load_in_time: '18:00',
        status: 'Upcoming',
        expected_attendance: '100-300',
      },
    ];

    const alphaAlerts = computeCrewRadarAlerts(shows, 'band-alpha');
    expect(alphaAlerts.length).toBeGreaterThan(0);
    expect(alphaAlerts.every((a) => a.showId === 'show-1')).toBe(true);
    expect(alphaAlerts.some((a) => a.showName === 'Saint Vitus Bar')).toBe(false);
  });

  it('isolates saved lists, active tasks, and template bank strictly per band', () => {
    expect(getSavedListsStorageKey('band-1')).not.toBe(getSavedListsStorageKey('band-2'));
    expect(resolveChecklistScopeKey('band-1', 'user-1')).toBe('band_band-1');
    expect(resolveChecklistScopeKey('band-2', 'user-1')).toBe('band_band-2');

    // Legacy migration only applies to the first band that claims it, never leaking to a second band
    localStorage.setItem(
      'nexus_core_checklist_items',
      JSON.stringify([{ id: 'legacy_1', text: 'Legacy task', completed: false, created_at: '2026-01-01' }])
    );
    localStorage.setItem(
      'nexus_core_checklist_priorities',
      JSON.stringify({ legacy_1: 'HIGH' })
    );

    const band1Items = readScopedChecklistItems('band_band-1', 'band-1');
    expect(band1Items).toHaveLength(1);
    expect(band1Items[0].priority).toBe('HIGH');
    expect(band1Items[0].band_id).toBe('band-1');

    const band2Items = readScopedChecklistItems('band_band-2', 'band-2');
    expect(band2Items).toHaveLength(0);

    const band2Bank = readScopedChecklistBank('band_band-2', 'band-2');
    expect(band2Bank.length).toBeGreaterThan(0);
    expect(band2Bank.every((b) => b.band_id === 'band-2')).toBe(true);
  });

  it('normalizes unknown priority and phase values safely', () => {
    expect(normalizeChecklistPriority(undefined)).toBe('MED');
    expect(normalizeChecklistPriority('INVALID')).toBe('MED');
    expect(normalizeChecklistPriority('HIGH')).toBe('HIGH');
    expect(normalizeChecklistPhase(undefined)).toBe('GENERAL');
    expect(normalizeChecklistPhase('UNKNOWN')).toBe('GENERAL');
    expect(normalizeChecklistPhase('SOUNDCHECK')).toBe('SOUNDCHECK');
  });
});
