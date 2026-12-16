export const PTT_MAX_DURATION_SEC = 15;
export const PTT_MAX_DURATION_MS = PTT_MAX_DURATION_SEC * 1000;
export const PTT_HISTORY_LIMIT = 20;

export interface PttTransmissionLog {
  id: string;
  band_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  sender_avatar?: string;
  type: 'voice' | 'text';
  text: string;
  audio_url?: string;
  duration_ms: number;
  created_at: string;
  autoplayBlocked?: boolean;
}

export interface PttCodecSelection {
  mimeType: string;
  ext: 'm4a' | 'webm' | 'ogg';
}

export function sanitizePttBandId(bandId?: string | null): string {
  const cleaned = String(bandId || '').trim();
  return cleaned || 'unscoped';
}

export function getPttChannelName(bandId?: string | null): string {
  return `ptt-radio:${sanitizePttBandId(bandId)}`;
}

export function getPttHistoryStorageKey(bandId?: string | null): string {
  return `nexus_ptt_history_${sanitizePttBandId(bandId)}`;
}

export function selectSupportedPttMimeType(
  isTypeSupportedFn?: (mime: string) => boolean,
  userAgent?: string
): PttCodecSelection {
  const checkSupport =
    isTypeSupportedFn ||
    ((mime: string) =>
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(mime));

  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');

  const isAppleWebKit =
    (/iPad|iPhone|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua))) &&
    !/CriOS|FxiOS/i.test(ua);

  const candidates: Array<{ mimeType: string; ext: 'm4a' | 'webm' | 'ogg' }> = isAppleWebKit
    ? [
        { mimeType: 'audio/mp4', ext: 'm4a' },
        { mimeType: 'audio/aac', ext: 'm4a' },
        { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
        { mimeType: 'audio/webm', ext: 'webm' },
      ]
    : [
        { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
        { mimeType: 'audio/webm', ext: 'webm' },
        { mimeType: 'audio/mp4', ext: 'm4a' },
        { mimeType: 'audio/aac', ext: 'm4a' },
        { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
      ];

  for (const candidate of candidates) {
    try {
      if (checkSupport(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // Ignore individual codec probe errors
    }
  }

  return isAppleWebKit
    ? { mimeType: 'audio/mp4', ext: 'm4a' }
    : { mimeType: 'audio/webm', ext: 'webm' };
}

export function shouldAcceptIncomingPttPayload(
  payload: any,
  activeBandId?: string | null
): payload is PttTransmissionLog {
  if (!payload || typeof payload !== 'object') return false;
  const expectedBand = String(activeBandId || '').trim();
  const incomingBand = String(payload.band_id || '').trim();
  if (!expectedBand || !incomingBand) return false;
  if (incomingBand !== expectedBand) return false;
  if (!payload.id) return false;
  return true;
}

export function isOwnPttPayload(payload: any, userProfile?: any): boolean {
  if (!payload || !userProfile) return false;
  const uid = String(userProfile.id || userProfile.user_id || '').trim();
  const senderId = String(payload.sender_id || '').trim();
  if (uid && senderId) {
    return uid === senderId;
  }
  const myName = String(userProfile.name || userProfile.full_name || '').trim().toLowerCase();
  const senderName = String(payload.sender_name || payload.sender || '').trim().toLowerCase();
  return Boolean(myName && senderName && myName === senderName);
}

export function sanitizePttLogForStorage(
  entry: Partial<PttTransmissionLog> & Record<string, any>
): PttTransmissionLog | null {
  if (!entry || !entry.id || !entry.band_id) return null;
  const rawAudioUrl = typeof entry.audio_url === 'string' ? entry.audio_url.trim() : '';
  const safeAudioUrl =
    rawAudioUrl && !rawAudioUrl.startsWith('data:') ? rawAudioUrl : undefined;

  return {
    id: String(entry.id),
    band_id: String(entry.band_id),
    sender_id: String(entry.sender_id || ''),
    sender_name: String(entry.sender_name || entry.sender || 'Crew Member'),
    sender_role: String(entry.sender_role || entry.role || 'Crew'),
    sender_avatar:
      typeof entry.sender_avatar === 'string' && !entry.sender_avatar.startsWith('data:')
        ? entry.sender_avatar
        : undefined,
    type: entry.type === 'voice' ? 'voice' : 'text',
    text: String(entry.text || ''),
    audio_url: safeAudioUrl,
    duration_ms:
      typeof entry.duration_ms === 'number' && Number.isFinite(entry.duration_ms)
        ? Math.max(0, Math.round(entry.duration_ms))
        : 0,
    created_at: String(entry.created_at || entry.timestamp || new Date().toISOString()),
    autoplayBlocked: Boolean(entry.autoplayBlocked),
  };
}

export function loadBandPttHistory(bandId?: string | null): PttTransmissionLog[] {
  if (typeof window === 'undefined') return [];
  const cleanBandId = String(bandId || '').trim();
  if (!cleanBandId) return [];
  try {
    const raw = localStorage.getItem(getPttHistoryStorageKey(cleanBandId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => sanitizePttLogForStorage(item))
      .filter(
        (item): item is PttTransmissionLog =>
          Boolean(item && item.band_id === cleanBandId)
      )
      .slice(0, PTT_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function saveBandPttHistory(
  bandId: string | null | undefined,
  logs: PttTransmissionLog[]
): PttTransmissionLog[] {
  const cleanBandId = String(bandId || '').trim();
  if (!cleanBandId) return [];
  const sanitized = (Array.isArray(logs) ? logs : [])
    .map((item) => sanitizePttLogForStorage(item))
    .filter(
      (item): item is PttTransmissionLog =>
        Boolean(item && item.band_id === cleanBandId)
    )
    .slice(0, PTT_HISTORY_LIMIT);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(getPttHistoryStorageKey(cleanBandId), JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return sanitized;
}
