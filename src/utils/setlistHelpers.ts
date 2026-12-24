export interface ScopedSetlistSong {
  id: string;
  name: string;
  minutes: number;
  seconds: number;
  vibe?: string;
  tuningBpm?: string;
  stageNotes?: string;
  guestTag?: string;
}

export interface ScopedSetlist {
  showId: string;
  band_id?: string;
  allottedMinutes: number;
  allottedSeconds: number;
  songs: ScopedSetlistSong[];
  client_id?: string;
  is_synced?: boolean;
}

export interface ScopedMasterSong {
  id: string;
  band_id?: string;
  name: string;
  minutes: number;
  seconds: number;
  vibe?: string;
  tuningBpm?: string;
}

export type StagePacingState = 'under' | 'warning' | 'over';

export interface StagePacingSummary {
  state: StagePacingState;
  percentUsed: number;
  remainingSeconds: number;
  overSeconds: number;
  statusLabel: string;
}

export function resolveSetlistBandScopeKey(activeBandId?: string): string {
  const clean = String(activeBandId || '').trim();
  return clean ? `band_${clean}` : 'default';
}

export function getScopedSongBankStorageKey(activeBandId?: string): string {
  return `nexus_core_master_song_bank_${resolveSetlistBandScopeKey(activeBandId)}`;
}

export function getScopedSetlistsStorageKey(activeBandId?: string): string {
  return `nexus_core_setlists_${resolveSetlistBandScopeKey(activeBandId)}`;
}

export function getScopedRehearsalStorageKey(activeBandId?: string): string {
  return `nexus_core_rehearsal_setlists_${resolveSetlistBandScopeKey(activeBandId)}`;
}

export function readScopedMasterSongs(activeBandId?: string): ScopedMasterSong[] {
  const scopeKey = resolveSetlistBandScopeKey(activeBandId);
  const scopedKey = getScopedSongBankStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (m: ScopedMasterSong) => !activeBandId || !m.band_id || String(m.band_id) === String(activeBandId)
        );
      }
    }

    // One-time safe migration from legacy unscoped key for the first active band only
    const claimedBy = localStorage.getItem('nexus_core_song_bank_legacy_claimed_by');
    if (!claimedBy || claimedBy === scopeKey) {
      const legacyRaw = localStorage.getItem('nexus_core_master_song_bank');
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
          const migrated = legacyParsed
            .filter(
              (m: any) => !activeBandId || !m?.band_id || String(m.band_id) === String(activeBandId)
            )
            .map((m: any) => ({
              ...m,
              ...(activeBandId ? { band_id: activeBandId } : {}),
            }));
          localStorage.setItem('nexus_core_song_bank_legacy_claimed_by', scopeKey);
          localStorage.setItem(scopedKey, JSON.stringify(migrated));
          return migrated;
        }
      }
    }
  } catch (_) {}

  return [];
}

export function readScopedSetlistsMap(activeBandId?: string): Record<string, ScopedSetlist> {
  const scopeKey = resolveSetlistBandScopeKey(activeBandId);
  const scopedKey = getScopedSetlistsStorageKey(activeBandId);
  try {
    const raw = localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const filtered: Record<string, ScopedSetlist> = {};
        Object.entries(parsed).forEach(([k, v]: [string, any]) => {
          if (v && (!activeBandId || !v.band_id || String(v.band_id) === String(activeBandId))) {
            filtered[k] = v;
          }
        });
        return filtered;
      }
    }

    const claimedBy = localStorage.getItem('nexus_core_setlists_legacy_claimed_by');
    if (!claimedBy || claimedBy === scopeKey) {
      const legacyRaw =
        localStorage.getItem('nexus_master_setlists') ||
        localStorage.getItem('nexus_core_setlists');
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (legacyParsed && typeof legacyParsed === 'object' && Object.keys(legacyParsed).length > 0) {
          const migrated: Record<string, ScopedSetlist> = {};
          Object.entries(legacyParsed).forEach(([k, v]: [string, any]) => {
            if (v && (!activeBandId || !v.band_id || String(v.band_id) === String(activeBandId))) {
              migrated[k] = {
                ...v,
                ...(activeBandId ? { band_id: activeBandId } : {}),
              };
            }
          });
          localStorage.setItem('nexus_core_setlists_legacy_claimed_by', scopeKey);
          localStorage.setItem(scopedKey, JSON.stringify(migrated));
          return migrated;
        }
      }
    }
  } catch (_) {}

  return {};
}

export function formatDurationMMSS(totalSeconds: number): string {
  const abs = Math.abs(Math.round(totalSeconds));
  const mins = Math.floor(abs / 60);
  const secs = abs % 60;
  return `${totalSeconds < 0 ? '-' : ''}${mins}:${secs.toString().padStart(2, '0')}`;
}

export function computeStagePacingSummary(
  totalSeconds: number,
  allottedSecondsTotal: number
): StagePacingSummary {
  const safeAllotted = Math.max(0, allottedSecondsTotal);
  const remainingSeconds = safeAllotted - totalSeconds;

  if (remainingSeconds < 0) {
    const overSeconds = Math.abs(remainingSeconds);
    return {
      state: 'over',
      percentUsed: 100,
      remainingSeconds,
      overSeconds,
      statusLabel: `+${formatDurationMMSS(overSeconds)} OVER`,
    };
  }

  const percentUsed =
    safeAllotted > 0 ? Math.min(100, Math.round((totalSeconds / safeAllotted) * 100)) : 0;

  if (safeAllotted > 0 && remainingSeconds <= 120) {
    return {
      state: 'warning',
      percentUsed,
      remainingSeconds,
      overSeconds: 0,
      statusLabel: `${formatDurationMMSS(remainingSeconds)} LEFT · NEAR CAP`,
    };
  }

  return {
    state: 'under',
    percentUsed,
    remainingSeconds,
    overSeconds: 0,
    statusLabel: `${formatDurationMMSS(remainingSeconds)} UNDER CAP`,
  };
}

export function formatSetlistForClipboard(params: {
  bandName: string;
  setlistTitle: string;
  dateLabel?: string;
  songs: ScopedSetlistSong[];
  totalSeconds: number;
  allottedSecondsTotal: number;
}): string {
  const { bandName, setlistTitle, dateLabel, songs, totalSeconds, allottedSecondsTotal } = params;
  const headerParts = [
    `${(bandName || 'ARTIST').toUpperCase()} — ${setlistTitle.toUpperCase()}`,
    dateLabel ? dateLabel : null,
    `RUNTIME: ${formatDurationMMSS(totalSeconds)} / ${formatDurationMMSS(allottedSecondsTotal)}`,
  ].filter(Boolean);

  const lines = songs.map((song, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const isBreak = song.vibe === 'break' || song.name.toLowerCase().includes('break');
    const dur = `${song.minutes}:${song.seconds.toString().padStart(2, '0')}`;
    if (isBreak) {
      return `${num}. --- BREAK / INTERMISSION [${dur}] ---`;
    }
    const tuning = song.tuningBpm ? ` (${song.tuningBpm})` : '';
    const guest = song.guestTag ? ` [GUEST: ${song.guestTag}]` : '';
    const notes = song.stageNotes ? `\n    ↳ Stage/FOH: ${song.stageNotes}` : '';
    return `${num}. ${song.name}${tuning}${guest} [${dur}]${notes}`;
  });

  return [...headerParts, '', ...lines].join('\n');
}
