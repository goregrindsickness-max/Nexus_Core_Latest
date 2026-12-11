import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeStagePacingSummary,
  formatDurationMMSS,
  formatSetlistForClipboard,
  getScopedRehearsalStorageKey,
  getScopedSetlistsStorageKey,
  getScopedSongBankStorageKey,
  readScopedMasterSongs,
  readScopedSetlistsMap,
} from '../utils/setlistHelpers';

describe('Setlist Manager upgrade & band scoping', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('computes Emerald (under), Amber (within 2:00), and Crimson (+MM:SS OVER) stage pacing states', () => {
    const under = computeStagePacingSummary(900, 1800); // 15:00 of 30:00
    expect(under.state).toBe('under');
    expect(under.percentUsed).toBe(50);
    expect(under.statusLabel).toBe('15:00 UNDER CAP');

    const warning = computeStagePacingSummary(1710, 1800); // 28:30 of 30:00 (1:30 left)
    expect(warning.state).toBe('warning');
    expect(warning.percentUsed).toBe(95);
    expect(warning.statusLabel).toBe('1:30 LEFT · NEAR CAP');

    const over = computeStagePacingSummary(1925, 1800); // 32:05 of 30:00 (+2:05 over)
    expect(over.state).toBe('over');
    expect(over.percentUsed).toBe(100);
    expect(over.overSeconds).toBe(125);
    expect(over.statusLabel).toBe('+2:05 OVER');
  });

  it('formats stage sheet clipboard export with tuning/BPM callouts and break markers', () => {
    const text = formatSetlistForClipboard({
      bandName: 'Apex Brutality',
      setlistTitle: '30-Min Support Set',
      dateLabel: '2026-12-15 • Austin',
      songs: [
        { id: '1', name: 'Crimson Horizon', minutes: 4, seconds: 15, vibe: 'opener', tuningBpm: 'Drop A · 190 BPM' },
        { id: '2', name: 'BREAK / INTERMISSION', minutes: 2, seconds: 0, vibe: 'break' },
        { id: '3', name: 'Dead Signal', minutes: 3, seconds: 45, vibe: 'closer' },
      ],
      totalSeconds: 600,
      allottedSecondsTotal: 1800,
    });

    expect(text).toContain('APEX BRUTALITY — 30-MIN SUPPORT SET');
    expect(text).toContain('RUNTIME: 10:00 / 30:00');
    expect(text).toContain('01. Crimson Horizon (Drop A · 190 BPM) [4:15]');
    expect(text).toContain('02. --- BREAK / INTERMISSION [2:00] ---');
    expect(text).toContain('03. Dead Signal [3:45]');
    expect(formatDurationMMSS(-75)).toBe('-1:15');
  });

  it('strictly isolates Song Bank, Setlists, and Rehearsal Templates by activeBandId', () => {
    expect(getScopedSongBankStorageKey('band-1')).not.toBe(getScopedSongBankStorageKey('band-2'));
    expect(getScopedSetlistsStorageKey('band-1')).not.toBe(getScopedSetlistsStorageKey('band-2'));
    expect(getScopedRehearsalStorageKey('band-1')).not.toBe(getScopedRehearsalStorageKey('band-2'));

    // Seed legacy unscoped song bank & setlist
    localStorage.setItem(
      'nexus_core_master_song_bank',
      JSON.stringify([{ id: 'm1', name: 'Track One', minutes: 4, seconds: 0 }])
    );
    localStorage.setItem(
      'nexus_core_setlists',
      JSON.stringify({
        show_1: { showId: 'show_1', allottedMinutes: 45, allottedSeconds: 0, songs: [] },
      })
    );

    // Band 1 claims legacy data cleanly; Band 2 starts clean without leaking Band 1's tracks
    const band1Songs = readScopedMasterSongs('band-1');
    expect(band1Songs).toHaveLength(1);
    expect(band1Songs[0].band_id).toBe('band-1');

    const band2Songs = readScopedMasterSongs('band-2');
    expect(band2Songs).toEqual([]);

    const band1Setlists = readScopedSetlistsMap('band-1');
    expect(Object.keys(band1Setlists)).toEqual(['show_1']);

    const band2Setlists = readScopedSetlistsMap('band-2');
    expect(band2Setlists).toEqual({});
  });
});
