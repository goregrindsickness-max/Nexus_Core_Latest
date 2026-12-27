import {
  normalizeScopeId,
  readScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';

export type RadioPlayerMode = 'video_vault' | 'nexus_radio';

export const RADIO_MODE_STORAGE_KEY = 'nexus_scene_radio_mode_v1';

/**
 * 10-Band Launch Gate for Nexus Radio.
 *
 * IMPORTANT BEFORE GOING LIVE:
 * Flip NEXUS_RADIO_DEV_PREVIEW to `false` before production launch so that
 * only users on a network with `verifiedBandCount >= NEXUS_RADIO_MIN_VERIFIED_BANDS`
 * (or platform admin `@bdmCEO`) see the Nexus Radio tab.
 */
export const NEXUS_RADIO_MIN_VERIFIED_BANDS = 10;
export const NEXUS_RADIO_DEV_PREVIEW = true;

export const NEXUS_RADIO_ADMIN_HANDLES = ['bdmceo', '@bdmceo'] as const;

export interface NexusRadioTrack {
  id: string;
  title: string;
  bandId: string;
  bandName: string;
  releaseTitle: string;
  releaseId: string;
  genreKey: string;
  artworkUrl: string;
  audioUrl: string;
  durationSec: number;
  verified: boolean;
  releaseYear?: string;
  labelName?: string;
  isDevPreview?: boolean;
}

export interface NexusRadioGateOptions {
  verifiedBandCount: number;
  userHandle?: string | null;
  isAdmin?: boolean;
  devPreview?: boolean;
}

export function isNexusRadioAdminHandle(handle?: string | null): boolean {
  const normalized = String(handle || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  if (!normalized) return false;
  return normalized === 'bdmceo';
}

export function shouldShowNexusRadioTab({
  verifiedBandCount,
  userHandle,
  isAdmin = false,
  devPreview = NEXUS_RADIO_DEV_PREVIEW,
}: NexusRadioGateOptions): boolean {
  if (devPreview) return true;
  if (isAdmin || isNexusRadioAdminHandle(userHandle)) return true;
  return Number.isFinite(verifiedBandCount) && verifiedBandCount >= NEXUS_RADIO_MIN_VERIFIED_BANDS;
}

function resolveModeStorageScope(userId?: string | null): string | null {
  return userId !== undefined ? normalizeScopeId(userId) : resolveActiveAuthScopeId();
}

export function readSavedRadioMode(userId?: string | null): RadioPlayerMode {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return 'video_vault';
  }
  try {
    const scopeId = resolveModeStorageScope(userId);
    const raw = scopeId
      ? readScopedStorageItem(RADIO_MODE_STORAGE_KEY, scopeId)
      : localStorage.getItem(RADIO_MODE_STORAGE_KEY);
    if (raw === 'nexus_radio' || raw === 'video_vault') {
      return raw;
    }
  } catch {
    // Ignore malformed or blocked storage reads
  }
  return 'video_vault';
}

export function writeSavedRadioMode(mode: RadioPlayerMode, userId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  if (mode !== 'video_vault' && mode !== 'nexus_radio') return;
  try {
    const scopeId = resolveModeStorageScope(userId);
    if (scopeId) {
      writeScopedStorageItem(RADIO_MODE_STORAGE_KEY, scopeId, mode);
    } else {
      localStorage.setItem(RADIO_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore quota or blocked storage writes
  }
}

/**
 * Namespaced metric/like key so Nexus Radio stats share the existing storage maps
 * without ever colliding with YouTube Video Vault videoIds.
 */
export function getNexusRadioMetricKey(trackId: string): string {
  return `nexus_radio:${String(trackId || '').trim()}`;
}
